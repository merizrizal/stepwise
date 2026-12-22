package api

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
)

// middlewareMethodOther is logged in place of a method that is not one of the
// methods net/http names. The method is text that the client chooses, so any
// other one is never written as received (HR-G3).
const middlewareMethodOther = "other"

// middlewareRecover catches a panic of next (HR-G6; ADR 0003 section 3.5). It
// is the outermost layer, so that no panic reaches net/http, whose own report
// names the client address.
//
// It writes one fixed log line that holds neither the panic value nor the
// stack. When no status has been written, it drops the headers that next had
// set and answers 500 internal_error. When a status has been written, the
// answer cannot be changed, so it panics with http.ErrAbortHandler: net/http
// then cuts the response off, so that a partial body does not look complete,
// and reports nothing. A panic that already is http.ErrAbortHandler is passed
// on untouched, with no line.
func middlewareRecover(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tracked := &middlewareWriter{ResponseWriter: w}
		defer func() {
			recovered := recover()
			if recovered == nil {
				return
			}
			if recovered == http.ErrAbortHandler {
				panic(http.ErrAbortHandler)
			}
			applog.PanicLine(logger)
			if tracked.status != 0 {
				panic(http.ErrAbortHandler)
			}
			clear(tracked.Header())
			writeError(tracked, codeInternalError)
		}()
		next.ServeHTTP(tracked, r)
	})
}

// middlewareAccessLog writes the access line of each request that next answers
// (HR-G2). The line holds the route pattern, the method, the status, the
// duration by clock and, when one was set, the tag. It holds nothing else of
// the request (HR-G3).
//
// Request.Pattern is read from the pointer that is handed to next, because
// ServeMux records the pattern on that pointer. The holder of the tag is on the
// context of that request before next is called: a value that an inner layer
// adds to a derived context is not visible here.
//
// A panic of next passes through without an access line, so that the line of
// middlewareRecover is the only one for that request.
func middlewareAccessLog(logger *slog.Logger, clock limit.Clock, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := clock()
		holder := &middlewareTagHolder{}
		passed := r.WithContext(context.WithValue(r.Context(), middlewareTagKey{}, holder))
		recorder := &middlewareWriter{ResponseWriter: w}
		next.ServeHTTP(recorder, passed)
		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		applog.RequestLine(logger, passed.Pattern, middlewareMethod(passed.Method), status, clock().Sub(start), holder.tag)
	})
}

// middlewareMethod returns the text that the access line holds for method: the
// method itself when net/http names it, compared exactly, and
// middlewareMethodOther for any other text.
func middlewareMethod(method string) string {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch,
		http.MethodDelete, http.MethodConnect, http.MethodOptions, http.MethodTrace:
		return method
	}
	return middlewareMethodOther
}

// middlewareTagKey is the context key of the tag holder.
type middlewareTagKey struct{}

// middlewareTagHolder carries the log tag of a request from an inner layer out
// to the access line.
type middlewareTagHolder struct {
	tag string
}

// middlewareSetTag records, for the access line, the tag of the player of the
// request whose context is ctx. tag is a result of applog.Tag, never a player
// ID. It is called on the goroutine of the request, before the handler returns.
// Without a holder on ctx it does nothing.
func middlewareSetTag(ctx context.Context, tag string) {
	if holder, ok := ctx.Value(middlewareTagKey{}).(*middlewareTagHolder); ok {
		holder.tag = tag
	}
}

// middlewareWriter passes a response through and keeps its status. status is
// zero until a final status is committed.
//
// It hides the unexported method by which http.MaxBytesReader asks net/http to
// close the connection after a body over the cap.
type middlewareWriter struct {
	http.ResponseWriter
	status int
}

// WriteHeader passes status on and keeps the first final one. An
// informational status, other than 101, is not final.
func (m *middlewareWriter) WriteHeader(status int) {
	m.ResponseWriter.WriteHeader(status)
	final := status >= http.StatusOK || status == http.StatusSwitchingProtocols
	if m.status == 0 && final {
		m.status = status
	}
}

// Write passes p on. A write without a status commits 200.
func (m *middlewareWriter) Write(p []byte) (int, error) {
	if m.status == 0 {
		m.status = http.StatusOK
	}
	return m.ResponseWriter.Write(p)
}

// FlushError flushes the writer below. A flush without a status commits 200.
func (m *middlewareWriter) FlushError() error {
	err := http.NewResponseController(m.ResponseWriter).Flush()
	if err == nil && m.status == 0 {
		m.status = http.StatusOK
	}
	return err
}

// Unwrap gives http.ResponseController the writer below.
func (m *middlewareWriter) Unwrap() http.ResponseWriter {
	return m.ResponseWriter
}
