package limit

import "time"

// Clock reports the current time. Every limiter reads time only through a
// Clock, so tests step time with a fake clock and never sleep (HR-R6).
type Clock func() time.Time

// SystemClock is the default Clock: the operating system's wall clock.
func SystemClock() time.Time {
	return time.Now()
}
