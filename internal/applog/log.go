package applog

import (
	"io"
	"log"
	"log/slog"
	"regexp"
	"strings"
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

// ErrorLog returns the standard logger for http.Server.ErrorLog. Each report
// that net/http prints to it becomes one error-level JSON line of l, whose
// message is a text of reportMessage and not the report itself.
func ErrorLog(l *slog.Logger) *log.Logger {
	return log.New(reportWriter{l}, "", 0)
}

// reportWriter turns each write of a log.Logger, which is one report, into one
// line of l.
type reportWriter struct {
	l *slog.Logger
}

func (w reportWriter) Write(p []byte) (int, error) {
	w.l.Error(reportMessage(string(p)))
	return len(p), nil
}

// reportOther is the message of a report of no known kind, such as one that a
// later Go version adds.
const reportOther = "http server: a report without a known kind"

// reportKinds gives the message of each kind of report that the server can
// make: the first entry whose start begins the report and whose part is in it.
var reportKinds = []struct{ start, part, message string }{
	{"http: Accept error: ", "too many open files", "http server: a connection cannot be accepted, too many open files; retrying"},
	{"http: Accept error: ", "", "http server: a connection cannot be accepted; retrying"},
	{"http: panic serving ", "", "http server: a panic ended a connection"},
	{"http: invalid Content-Length of ", "", "http server: a handler set an invalid Content-Length"},
	{"http: WriteHeader called with both ", "", "http server: a handler set both Transfer-Encoding and Content-Length"},
}

// reportPosition matches the whole of a report about a wrong use of a response
// writer. It names the function and the source line of the caller, which are
// fixed when the program is built, and nothing of a request or a connection.
var reportPosition = regexp.MustCompile(`^http: (superfluous response\.WriteHeader call|response\.WriteHeader on hijacked connection|response\.Write on hijacked connection)` +
	` from [A-Za-z_][\w./%~()*\[\]-]* \([A-Za-z_][\w.-]*\.go:[0-9]+\)$`)

// reportMessage returns the message that is logged for a report of net/http.
// Most reports hold a value of the running server: the listen address, the
// address of a client, a panic value or a header value. None of these may reach
// the log (HR-G3), so the message is one of the fixed texts above. Only a report
// that matches reportPosition is kept as it is.
func reportMessage(report string) string {
	report = strings.TrimSuffix(report, "\n")
	if reportPosition.MatchString(report) {
		return report
	}
	for _, kind := range reportKinds {
		if strings.HasPrefix(report, kind.start) && strings.Contains(report, kind.part) {
			return kind.message
		}
	}
	return reportOther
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
