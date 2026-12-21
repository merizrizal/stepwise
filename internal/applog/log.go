package applog

import (
	"io"
	"log"
	"log/slog"
	"time"
)

// Fixed messages. They are the operator's log contract (ADR 0003 §3.5);
// a change to one of them is a contract change.
const (
	msgRequest        = "request"
	msgRecoveryFailed = "recovery failed"
	msgPanic          = "handler panic recovered"
	msgAlert          = "failed recovery cap reached"
)

// routeUnmatched is written in place of an empty route pattern, so a 404 or
// 405 that matched no pattern never reaches a line as a raw path.
const routeUnmatched = "unmatched"

// Member names of the fixed lines. They are the operator's log contract.
const (
	keyRoute           = "route"
	keyMethod          = "method"
	keyStatus          = "status"
	keyDurationMS      = "duration_ms"
	keyTag             = "tag"
	keyCount           = "count"
	keyThreshold       = "threshold"
	keyWindowSeconds   = "window_seconds"
	keyCooldownSeconds = "cooldown_seconds"
)

// New returns a logger that writes one JSON object per line to w, with the
// standard time, level and msg members.
func New(w io.Writer) *slog.Logger {
	return slog.New(slog.NewJSONHandler(w, nil))
}

// ErrorLog returns the standard logger for http.Server.ErrorLog. Each line it
// prints goes through l as an error-level JSON line.
func ErrorLog(l *slog.Logger) *log.Logger {
	return slog.NewLogLogger(l.Handler(), slog.LevelError)
}

// RequestLine writes the access line of one request. An empty pattern is
// written as "unmatched". The tag member is omitted when tag is empty. The
// helper takes no ID, address, query, header or body, so none can be logged
// through it (ADR 0003 §3.5).
func RequestLine(l *slog.Logger, pattern, method string, status int, duration time.Duration, tag string) {
	if pattern == "" {
		pattern = routeUnmatched
	}
	attrs := []any{
		slog.String(keyRoute, pattern),
		slog.String(keyMethod, method),
		slog.Int(keyStatus, status),
		slog.Int64(keyDurationMS, duration.Milliseconds()),
	}
	if tag != "" {
		attrs = append(attrs, slog.String(keyTag, tag))
	}
	l.Info(msgRequest, attrs...)
}

// AlertLine writes the one alert line of a trip of the failed-recovery cap.
// It carries the count, the threshold, the window and the cooldown in seconds,
// and nothing else (ADR 0003 §3.8, rule 6).
func AlertLine(l *slog.Logger, count, threshold, windowSeconds, cooldownSeconds int) {
	l.Error(msgAlert,
		slog.Int(keyCount, count),
		slog.Int(keyThreshold, threshold),
		slog.Int(keyWindowSeconds, windowSeconds),
		slog.Int(keyCooldownSeconds, cooldownSeconds),
	)
}

// RecoveryFailureLine writes the line of one failed recovery attempt. It has
// the fixed message and no other member.
func RecoveryFailureLine(l *slog.Logger) {
	l.Info(msgRecoveryFailed)
}

// PanicLine writes the line of a recovered handler panic. It has the fixed
// message and no other member, so the panic value and the stack text never
// reach the log (ADR 0003 §3.5).
func PanicLine(l *slog.Logger) {
	l.Error(msgPanic)
}
