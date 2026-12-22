package api

import (
	"log/slog"
	"net/http"
	"path"
	"strings"

	"github.com/merizrizal/stepwise/internal/limit"
	"github.com/merizrizal/stepwise/internal/store"
)

// Options is what the handler of the API is built from. The zero value is
// valid. A member added to it has a default that applies when it is left
// empty.
type Options struct {
	// Logger receives the log lines of the handler. When it is nil they are
	// discarded.
	Logger *slog.Logger
	// ExtraRoutes adds routes to the route layer, inside every middleware. It
	// is for tests, for example for a route that panics; a server leaves it
	// nil. When it is nil no route is added.
	ExtraRoutes func(mux *http.ServeMux)
	// Store holds the players and their progress. When it is nil, or a nil
	// *store.Store, no request is authenticated: a route that needs a bearer
	// answers 500 to a well-formed one, and GET /healthz answers 503.
	Store Store
	// Clock is the clock of the rate limits and of the failed-recovery cap.
	// When it is nil, limit.SystemClock is used.
	Clock limit.Clock
	// LimitConfig holds the numbers of the four rate limits (ADR 0003 section
	// 3.7). A member left at its zero value has the value of
	// limit.DefaultConfig. A member that is set and is not valid makes New
	// panic.
	LimitConfig limit.Config
	// CapConfig holds the numbers of the failed-recovery cap (ADR 0003 section
	// 3.8). A member left at its zero value has the value of
	// limit.DefaultCapConfig. A member that is set and is not valid makes New
	// panic.
	CapConfig limit.CapConfig

	// limits holds the limiters and the cap of one handler. New builds them
	// when it is nil. A test sets it first, to look at those of the handler.
	limits *limitsSet
}

// New returns the handler of the API: from the outermost layer inwards, panic
// recovery, the access line and the route layer of serverRouter (HR-G2,
// HR-G6). Every response carries the headers of setResponseHeaders (HR-E4). An
// unknown route, a wrong method and an unclean path are answered with the JSON
// error envelope (HR-E3). The routes that need a bearer are behind authRequire,
// inside the route layer (HR-A3). One set of limiters and one cap is built for
// the handler, and every request of it shares them.
func New(opts Options) http.Handler {
	opts.limits = serverLimits(opts)
	logger := serverLogger(opts)
	logged := middlewareAccessLog(logger, limit.SystemClock, serverRouter(opts))
	return middlewareRecover(logger, logged)
}

// serverLogger returns the logger of opts, or one that discards every line when
// opts has none.
func serverLogger(opts Options) *slog.Logger {
	if opts.Logger == nil {
		return slog.New(slog.DiscardHandler)
	}
	return opts.Logger
}

// serverStore returns the store of opts, or nil when opts has none. A nil
// *store.Store counts as none: the interface that holds it is not nil, and a
// call on it would panic.
func serverStore(opts Options) Store {
	if s, ok := opts.Store.(*store.Store); ok && s == nil {
		return nil
	}
	return opts.Store
}

// serverLimits returns the limiters and the cap of opts, or builds them when
// opts has none. New puts them on opts, so that all routes of one handler use
// the same ones.
func serverLimits(opts Options) *limitsSet {
	if opts.limits == nil {
		return limitsNew(opts)
	}
	return opts.limits
}

// serverRoute is one entry of the route table.
type serverRoute struct {
	// pattern is the ServeMux pattern, a method and a path. ServeMux records
	// it as Request.Pattern of a request that matches.
	pattern string
	handler http.Handler
}

// serverRoutes returns the route table of ADR 0003 section 3.9: the nine
// endpoints of the PRD and GET /healthz. A route that needs a bearer is wrapped
// by bearer; the three that are not wrapped are the only ones that need none
// (HR-A3). Creation and recovery of a player and a run use the limits of opts,
// and recovery also its logger. Every route of the table has its handler. There
// is no catch-all "/" route: it would be recorded as the pattern of every
// unknown path.
func serverRoutes(opts Options) []serverRoute {
	players := serverStore(opts)
	limits := serverLimits(opts)
	bearer := func(next http.Handler) http.Handler {
		return authRequire(players, next)
	}
	return []serverRoute{
		{"POST /api/v1/players", playersCreateHandler(players, limits)},
		{"POST /api/v1/players/recover", playersRecoverHandler(players, limits, serverLogger(opts))},
		{"POST /api/v1/players/me/recovery-code", bearer(playersReplaceCodeHandler(players))},
		{"GET /api/v1/players/me", bearer(playersReadHandler(players))},
		{"PATCH /api/v1/players/me", bearer(playersPatchHandler(players))},
		{"DELETE /api/v1/players/me", bearer(playersDeleteHandler(players))},
		{"GET /api/v1/pathways/{pathway}/levels", bearer(levelsPathwayHandler(players))},
		{"GET /api/v1/levels/{id}", bearer(levelsReadHandler(players))},
		{"POST /api/v1/runs", bearer(runsHandler(players, limits))},
		{"GET /healthz", healthHandler(players)},
	}
}

// serverRouter builds the route layer: a ServeMux over the route table and the
// routes of Options.ExtraRoutes, behind serverWrapMux. Middleware goes around
// this handler, and reads Request.Pattern from the same request pointer that it
// hands to it.
func serverRouter(opts Options) http.Handler {
	mux := http.NewServeMux()
	for _, route := range serverRoutes(opts) {
		mux.Handle(route.pattern, route.handler)
	}
	if opts.ExtraRoutes != nil {
		opts.ExtraRoutes(mux)
	}
	return serverWrapMux(mux)
}

// serverWrapMux puts the headers of setResponseHeaders on every response of
// mux and gives the answers that mux makes by itself the JSON envelope (HR-E3,
// HR-E4):
//
//   - A path that is not in its clean form, such as one with a doubled slash or
//     a "." or ".." segment, is answered 404 not_found. mux would redirect it;
//     no redirect is issued, so no part of the requested URL is written back.
//   - A request that matches no route is answered not_found, or
//     method_not_allowed with the Allow header that mux sets.
//
// Request.Pattern stays empty for both. A request that matches a route reaches
// its handler with the writer and the request pointer unchanged: mux records
// Request.Pattern on the caller's request, and the handler's own status and
// body pass through. The request target "*" is answered invalid_request here,
// because mux would answer it with no body; Request.Pattern stays empty for it
// too.
func serverWrapMux(mux *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		setResponseHeaders(w.Header())
		if r.RequestURI == "*" {
			writeError(w, codeInvalidRequest)
			return
		}
		requested := r.URL.EscapedPath()
		if serverCleanPath(requested) != requested {
			writeError(w, codeNotFound)
			return
		}
		if _, pattern := mux.Handler(r); pattern == "" {
			mux.ServeHTTP(serverUnrouted{w}, r)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// serverCleanPath returns the form of an escaped path that ServeMux serves
// without a redirect: rooted, with no empty, "." or ".." segment, and with a
// trailing slash kept. It restates the rule of net/http; a test compares the
// two.
func serverCleanPath(escaped string) string {
	if !strings.HasPrefix(escaped, "/") {
		escaped = "/" + escaped
	}
	clean := path.Clean(escaped)
	if clean != "/" && strings.HasSuffix(escaped, "/") {
		clean += "/"
	}
	return clean
}

// serverUnrouted is the writer that mux gets for a request that matches no
// route. It writes the envelope in place of the plain text of mux's 404 and
// 405. Headers that mux has set, such as Allow, stay.
type serverUnrouted struct {
	http.ResponseWriter
}

// WriteHeader writes the envelope for 404 and 405 and passes any other status
// on.
func (u serverUnrouted) WriteHeader(status int) {
	switch status {
	case http.StatusNotFound:
		writeError(u.ResponseWriter, codeNotFound)
	case http.StatusMethodNotAllowed:
		writeError(u.ResponseWriter, codeMethodNotAllowed)
	default:
		u.ResponseWriter.WriteHeader(status)
	}
}

// Write drops what mux writes after the status. Where there is an envelope,
// it is already written.
func (u serverUnrouted) Write(p []byte) (int, error) {
	return len(p), nil
}

// serverStub answers a route whose handler is not built yet: 500
// internal_error, never a success.
func serverStub(w http.ResponseWriter, _ *http.Request) {
	writeError(w, codeInternalError)
}
