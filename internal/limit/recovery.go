package limit

import (
	"context"
	"time"
)

// Verdict is the answer of Recovery.Admit to one recovery attempt.
type Verdict int

const (
	// Admitted means the attempt may go on to its code, which is checked inside
	// Recovery.Check.
	Admitted Verdict = iota

	// RateLimited means the per-IP recovery bucket of the key is empty. The
	// retry-after is the wait for its next token. It answers the ordinary 429
	// with code rate_limited and limit recovery_ip (ADR 0003 section 3.7).
	RateLimited

	// RecoveryBlocked means the server-wide cap is blocking recovery. The
	// retry-after is the time left in the block, the same for every key. It
	// answers the 429 with code recovery_blocked (ADR 0003 section 3.8).
	RecoveryBlocked
)

// String names the verdict for messages.
func (v Verdict) String() string {
	switch v {
	case Admitted:
		return "admitted"
	case RateLimited:
		return "rate limited"
	case RecoveryBlocked:
		return "recovery blocked"
	}
	return "unknown verdict"
}

// Recovery is the admission guard of the recovery endpoint (ADR 0003 sections
// 3.7 and 3.8). Admit checks, in this order: the server-wide block of the cap,
// then the per-IP recovery bucket of the key. Check runs the check of a code
// within the cap. Fail records a failed attempt in the cap.
//
// The guard is built from the recovery per-IP limiter and the cap, not from
// Limiters, so it stays decoupled from the other limiters. It reads time only
// through the clocks of those two.
type Recovery struct {
	ip *Limiter
	c  *Cap
}

// NewRecovery returns the guard over the recovery per-IP limiter ip and the cap
// c. It panics on a nil argument, as the other constructors do.
func NewRecovery(ip *Limiter, c *Cap) *Recovery {
	if ip == nil || c == nil {
		panic("limit: nil recovery limiter or cap")
	}
	return &Recovery{ip: ip, c: c}
}

// Admit decides one recovery attempt for key. The block is checked first, before
// the bucket is read. A blocked request therefore takes no token, creates no
// entry in the bucket and is not counted as a failure, and every key in a block
// gets the same retry-after. A request that is admitted then checks its code
// inside Check. A request that the bucket refuses is not a failed attempt.
//
// The block check and the bucket read are not one step, and the body of the
// request is read after both. The cap can trip in between, so Check looks at the
// block again (ADR 0003 section 3.8, rule 8).
func (r *Recovery) Admit(key string) (v Verdict, retryAfter time.Duration) {
	if wait, blocked := r.c.Blocked(); blocked {
		return RecoveryBlocked, wait
	}
	if ok, wait := r.ip.Allow(key); !ok {
		return RateLimited, wait
	}
	return Admitted, 0
}

// Check runs check, which checks the code of an admitted request and reports
// whether it was wrong. A wrong code is recorded as by Fail. When recovery is
// blocked by now, check is not run and Check returns the time left in the block.
//
// The caller reads the whole request before Check, so that a slow client holds
// up no other one. No more codes are checked at the same time than failures are
// left before the cap trips; an attempt beyond that waits (Cap.Reserve). When ctx
// is done before check has started, check is not run and Check returns the error
// of ctx. A check that has started is not ended by ctx. A panic of check passes
// through and records no failure.
func (r *Recovery) Check(ctx context.Context, check func() (wrong bool)) (retryAfter time.Duration, blocked bool, err error) {
	if retryAfter, blocked, err = r.c.Reserve(ctx); blocked || err != nil {
		return retryAfter, blocked, err
	}
	defer r.c.Release()
	if check() {
		r.Fail()
	}
	return 0, false, nil
}

// Fail records one failed recovery attempt, the attempt of an admitted request
// whose code was wrong. The cap decides the trip and the alert. A failure that
// arrives during a block is not counted.
func (r *Recovery) Fail() {
	r.c.RecordFailure()
}
