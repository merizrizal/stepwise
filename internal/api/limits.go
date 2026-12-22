package api

import (
	"cmp"
	"net/http"
	"strconv"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
)

// limitsUnparsedKey is the key of every request whose peer address
// limit.ClientKey cannot read. Those requests share one bucket. The key of a
// real address is an IPv4 address or an IPv6 /64 prefix, and this word is
// neither, so it is the key of no real client.
const limitsUnparsedKey = "unparsed"

// limitsSet holds the rate limits of one handler: the four keyed limiters and
// the guard of recovery over the failed-recovery cap (ADR 0003 sections 3.7
// and 3.8). Its members do not change after limitsNew, and what they point to
// is safe for concurrent use, so every request of the handler shares it.
//
// allowProfileCreate, allowRun and admitRecovery are the steps that a handler
// takes before its work, in the order of ADR 0003 section 3.9. Each one returns
// true when the request may go on. When it returns false it has written the
// whole answer, and the handler returns. No step reads the body.
type limitsSet struct {
	limiters *limit.Limiters
	recovery *limit.Recovery
}

// limitsNew builds the limits that opts describes. A number of opts that is set
// and is not valid makes it panic, as the constructors of package limit do.
//
// The cap calls its alert from inside its lock (HR-R8), so the alert only
// writes the one line of HR-R10 to the logger of opts.
func limitsNew(opts Options) *limitsSet {
	clock := limitsClock(opts)
	logger := serverLogger(opts)
	limiters := limit.NewLimiters(limitsConfig(opts.LimitConfig), clock)
	failures := limit.NewCap(limitsCapConfig(opts.CapConfig), clock,
		func(count, threshold int, window, cooldown time.Duration) {
			applog.AlertLine(logger, count, threshold, int(window/time.Second), int(cooldown/time.Second))
		})
	return &limitsSet{limiters: limiters, recovery: limit.NewRecovery(limiters.RecoveryIP, failures)}
}

// limitsClock returns the clock of opts, or the system clock when opts has
// none.
func limitsClock(opts Options) limit.Clock {
	if opts.Clock == nil {
		return limit.SystemClock
	}
	return opts.Clock
}

// limitsConfig returns cfg with each member that is at its zero value taken
// from limit.DefaultConfig. A member that is set is kept as it is, also when
// it is not valid: a limit is not completed field by field, and none is ever
// left out.
func limitsConfig(cfg limit.Config) limit.Config {
	defaults := limit.DefaultConfig()
	cfg.ProfileCreateIP = cmp.Or(cfg.ProfileCreateIP, defaults.ProfileCreateIP)
	cfg.RunPlayer = cmp.Or(cfg.RunPlayer, defaults.RunPlayer)
	cfg.RunIP = cmp.Or(cfg.RunIP, defaults.RunIP)
	cfg.RecoveryIP = cmp.Or(cfg.RecoveryIP, defaults.RecoveryIP)
	cfg.SweepEvery = cmp.Or(cfg.SweepEvery, defaults.SweepEvery)
	return cfg
}

// limitsCapConfig returns cfg with each member that is at its zero value taken
// from limit.DefaultCapConfig. A member that is set is kept as it is.
func limitsCapConfig(cfg limit.CapConfig) limit.CapConfig {
	defaults := limit.DefaultCapConfig()
	cfg.Threshold = cmp.Or(cfg.Threshold, defaults.Threshold)
	cfg.Window = cmp.Or(cfg.Window, defaults.Window)
	cfg.Cooldown = cmp.Or(cfg.Cooldown, defaults.Cooldown)
	return cfg
}

// limitsClientKey returns the key of the client of r for the limits by address.
// It is made from the peer address alone. No header is read, so a forwarded
// header cannot move a request to another key (HR-R3, HR-R4). Behind a reverse
// proxy every client therefore has the key of the proxy.
func limitsClientKey(r *http.Request) string {
	if key, ok := limit.ClientKey(r.RemoteAddr); ok {
		return key
	}
	return limitsUnparsedKey
}

// allowProfileCreate checks the limit of profile creation for the client
// address (HR-R2).
func (l *limitsSet) allowProfileCreate(w http.ResponseWriter, r *http.Request) bool {
	return limitsAllow(w, l.limiters.ProfileCreateIP, limitsClientKey(r), limit.LimitProfileCreateIP)
}

// allowRun checks the two limits of a run submission: the ceiling of the client
// address and then the limit of the player. A request that the first one
// refuses does not reach the second.
//
// It goes behind authRequire. The player is the one on the request context, so
// an ID that no player has does not enter the per-player map (HR-R5). Without a
// player on the context it answers 500 and admits nothing.
func (l *limitsSet) allowRun(w http.ResponseWriter, r *http.Request) bool {
	if !limitsAllow(w, l.limiters.RunIP, limitsClientKey(r), limit.LimitRunIP) {
		return false
	}
	player, ok := authPlayerOf(r.Context())
	if !ok {
		writeError(w, codeInternalError)
		return false
	}
	return limitsAllow(w, l.limiters.RunPlayer, player.id, limit.LimitRunPlayer)
}

// admitRecovery decides one recovery attempt (HR-R8; ADR 0003 sections 3.8 and
// 3.9). While the cap blocks, every client gets recovery_blocked and no token
// is taken. Otherwise a token of the client address is taken.
//
// This step counts no failure. A handler that it admits, and that then finds
// the code to be wrong, records that with l.recovery.Fail.
func (l *limitsSet) admitRecovery(w http.ResponseWriter, r *http.Request) bool {
	switch verdict, retryAfter := l.recovery.Admit(limitsClientKey(r)); verdict {
	case limit.Admitted:
		return true
	case limit.RecoveryBlocked:
		limitsRefuseBlocked(w, retryAfter)
	default:
		limitsRefuse(w, limit.LimitRecoveryIP, retryAfter)
	}
	return false
}

// limitsAllow takes a token of key from limiter. When there is none it answers
// rate_limited, naming name, and returns false.
func limitsAllow(w http.ResponseWriter, limiter *limit.Limiter, key, name string) bool {
	ok, retryAfter := limiter.Allow(key)
	if !ok {
		limitsRefuse(w, name, retryAfter)
	}
	return ok
}

// limitsRefuse answers 429 rate_limited for the limit called name, with
// Retry-After (HR-R2).
func limitsRefuse(w http.ResponseWriter, name string, retryAfter time.Duration) {
	limitsSetRetryAfter(w.Header(), retryAfter)
	writeError(w, codeRateLimited, withLimit(name))
}

// limitsRefuseBlocked answers 429 recovery_blocked with Retry-After, the time
// left in the block. The error names no limit (HR-R8).
func limitsRefuseBlocked(w http.ResponseWriter, retryAfter time.Duration) {
	limitsSetRetryAfter(w.Header(), retryAfter)
	writeError(w, codeRecoveryBlocked)
}

// limitsSetRetryAfter sets Retry-After in whole seconds. retryAfter is a whole
// number of seconds, at least one, as Limiter.Allow and Recovery.Admit return
// it. It has to be set before the error is written.
func limitsSetRetryAfter(h http.Header, retryAfter time.Duration) {
	h.Set("Retry-After", strconv.FormatInt(int64(retryAfter/time.Second), 10))
}
