package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/merizrizal/stepwise/internal/api"
	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// The values of the HTTP server (HR-E6; ADR 0003 section 3.9).
const (
	serveReadHeaderTimeout = 5 * time.Second
	serveReadTimeout       = 10 * time.Second
	// serveWriteTimeout is above the 5 s busy timeout of the store, because a
	// store call takes no context.
	serveWriteTimeout   = 20 * time.Second
	serveIdleTimeout    = 60 * time.Second
	serveMaxHeaderBytes = 8 << 10
)

// serveDrainTime is how long a stop waits for the requests in flight (HR-S5;
// ADR 0003 section 3.4).
const serveDrainTime = 15 * time.Second

// serveSignals turns SIGINT and SIGTERM into two contexts: stop ends at the
// first of these signals and abort at the second. Until release is called,
// none of them ends the process by itself.
func serveSignals() (stop, abort context.Context, release func()) {
	signals := make(chan os.Signal, 2)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM)
	stop, endStop := context.WithCancel(context.Background())
	abort, endAbort := context.WithCancel(context.Background())
	released := make(chan struct{})
	go func() {
		for _, end := range []context.CancelFunc{endStop, endAbort} {
			select {
			case <-signals:
				end()
			case <-released:
				return
			}
		}
	}()
	return stop, abort, func() {
		signal.Stop(signals)
		close(released)
		endStop()
		endAbort()
	}
}

// serveNewServer returns the HTTP server of the command around handler. What
// net/http reports by itself goes to logger, without the addresses that it names
// (HR-G1, HR-G3). "OPTIONS *" reaches handler, so that it is answered and logged
// like every other request.
func serveNewServer(handler http.Handler, logger *slog.Logger) *http.Server {
	return &http.Server{
		Handler:                      handler,
		DisableGeneralOptionsHandler: true,
		ReadHeaderTimeout:            serveReadHeaderTimeout,
		ReadTimeout:                  serveReadTimeout,
		WriteTimeout:                 serveWriteTimeout,
		IdleTimeout:                  serveIdleTimeout,
		MaxHeaderBytes:               serveMaxHeaderBytes,
		ErrorLog:                     applog.ErrorLog(logger),
	}
}

// serve answers the API on ln until ctx ends, and then drains (HR-S1, HR-S5;
// ADR 0003 section 3.4). The handler is api.New of opts with db as its store;
// opts also gives the logger and the clock of the limits.
//
// When ctx ends, serve stops accepting and waits for the requests in flight.
// The wait ends early when serveDrainTime has passed or when abort ends: the
// connections that are left are then closed. A request that is still in its
// handler at that moment is not waited for.
//
// serve closes ln and db before it returns. It returns nil only after a clean
// drain with db closed.
func serve(ctx, abort context.Context, ln net.Listener, db *store.Store, opts api.Options) error {
	return serveDraining(ctx, abort, ln, db, opts, serveDrainTime)
}

// serveDraining is serve with the drain time as an argument.
func serveDraining(ctx, abort context.Context, ln net.Listener, db *store.Store, opts api.Options, drain time.Duration) error {
	if opts.Logger == nil {
		opts.Logger = slog.New(slog.DiscardHandler)
	}
	opts.Store = db
	server := serveNewServer(api.New(opts), opts.Logger)

	served := make(chan error, 1)
	go func() { served <- server.Serve(ln) }()
	select {
	case err := <-served:
		// The listener failed: no stop was asked for.
		return errors.Join(err, server.Close(), db.Close())
	case <-ctx.Done():
	}

	// Serve returns as soon as Shutdown starts, so it is the return of Shutdown,
	// not of Serve, that says the drain is over and the store can be closed.
	limited, cancel := context.WithTimeout(abort, drain)
	defer cancel()
	err := server.Shutdown(limited)
	if err != nil {
		err = errors.Join(err, server.Close())
	}
	<-served
	return errors.Join(err, db.Close())
}
