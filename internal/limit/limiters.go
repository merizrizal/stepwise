package limit

import "time"

// Limit holds the numbers of one keyed limiter: a bucket of Capacity tokens
// that refills Refill tokens per Period, with at most MaxEntries tracked keys.
type Limit struct {
	Capacity   int
	Refill     int
	Period     time.Duration
	MaxEntries int
}

// Config holds the numbers of the four HTTP API limiters (ADR 0003 section
// 3.7) and the idle sweep period that every limiter map shares. Tests inject
// other values through NewLimiters.
type Config struct {
	ProfileCreateIP Limit
	RunPlayer       Limit
	RunIP           Limit
	RecoveryIP      Limit
	SweepEvery      time.Duration
}

// The limit keys are the values of the limit member of a 429 response
// (ADR 0003 section 3.7).
const (
	LimitProfileCreateIP = "profile_create_ip"
	LimitRunPlayer       = "run_player"
	LimitRunIP           = "run_ip"
	LimitRecoveryIP      = "recovery_ip"
)

// DefaultConfig returns the numbers of ADR 0003 section 3.7: profile creation
// 60 and 1 per minute, runs per player 20 and 1 per second, runs per IP 300
// and 25 per second, recovery per IP 30 and 3 per minute, an entry cap of
// 100,000 per map, and an idle sweep every minute.
func DefaultConfig() Config {
	const entryCap = 100000
	return Config{
		ProfileCreateIP: Limit{Capacity: 60, Refill: 1, Period: time.Minute, MaxEntries: entryCap},
		RunPlayer:       Limit{Capacity: 20, Refill: 1, Period: time.Second, MaxEntries: entryCap},
		RunIP:           Limit{Capacity: 300, Refill: 25, Period: time.Second, MaxEntries: entryCap},
		RecoveryIP:      Limit{Capacity: 30, Refill: 3, Period: time.Minute, MaxEntries: entryCap},
		SweepEvery:      time.Minute,
	}
}

// Limiters holds the four keyed limiters of the HTTP API. Each field is keyed
// by the limit key constant of the same meaning.
type Limiters struct {
	ProfileCreateIP *Limiter
	RunPlayer       *Limiter
	RunIP           *Limiter
	RecoveryIP      *Limiter
}

// NewLimiters builds the four limiters from cfg. They read time only through
// clock. Like NewLimiter, it panics on an invalid limit or a nil clock.
func NewLimiters(cfg Config, clock Clock) *Limiters {
	return &Limiters{
		ProfileCreateIP: NewLimiter(cfg.spec(cfg.ProfileCreateIP), clock),
		RunPlayer:       NewLimiter(cfg.spec(cfg.RunPlayer), clock),
		RunIP:           NewLimiter(cfg.spec(cfg.RunIP), clock),
		RecoveryIP:      NewLimiter(cfg.spec(cfg.RecoveryIP), clock),
	}
}

// spec converts one limit of cfg to the bucket Spec, with the shared sweep period.
func (cfg Config) spec(l Limit) Spec {
	return Spec{
		Capacity:   l.Capacity,
		Refill:     l.Refill,
		Period:     l.Period,
		MaxEntries: l.MaxEntries,
		SweepEvery: cfg.SweepEvery,
	}
}
