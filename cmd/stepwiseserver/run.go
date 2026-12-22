package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"

	"github.com/merizrizal/stepwise/internal/api"
	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// Exit codes, as cmd/levelimport has them: 0 for a clean end, 1 for a start or a
// run that fails, and 2 for a configuration that is refused.
const (
	exitOK    = 0
	exitFail  = 1
	exitUsage = 2
)

// usageText is written to stderr after a configuration error and for -h.
const usageText = "usage: stepwiseserver [-addr host:port] -db database-file -levels level-directory\n" +
	"The variables STEPWISE_ADDR, STEPWISE_DB and STEPWISE_LEVELS give the same values; a flag wins."

// run starts the server with the command-line arguments args, serves until
// SIGINT or SIGTERM and returns the exit code. Only the log lines of the server
// go to stdout; a refused start writes nothing there.
func run(args []string, stdout, stderr io.Writer) int {
	return start(args, stderr, func(cfg config, db *store.Store) error {
		// The signals are caught before the address is bound, so that none of
		// them ends the process by itself while connections are accepted.
		stop, abort, release := serveSignals()
		defer release()
		ln, err := net.Listen("tcp", cfg.addr)
		if err != nil {
			return err
		}
		// Only the logger is set, so the limits have their default numbers.
		return serve(stop, abort, ln, db, api.Options{Logger: applog.New(stdout)})
	})
}

// start runs the startup order of ADR 0003 section 3.4: the configuration, then
// Open, Migrate and CheckDrift of the store, and only then handOff. Every earlier
// failure exits non-zero without calling handOff, and the database is closed on
// every path after Open. A message names the failed stage in fixed text. It holds
// no value of the configuration and no text of an Open or Migrate error, which
// can hold a path.
func start(args []string, stderr io.Writer, handOff func(config, *store.Store) error) (code int) {
	cfg, err := loadConfig(args)
	switch {
	case errors.Is(err, flag.ErrHelp):
		fmt.Fprintln(stderr, usageText)
		return exitUsage
	case err != nil:
		// The error is one of the fixed texts of loadConfig.
		report(stderr, err.Error())
		fmt.Fprintln(stderr, usageText)
		return exitUsage
	}

	db, err := store.Open(cfg.database)
	if err != nil {
		report(stderr, "cannot open the database")
		return exitFail
	}
	defer func() {
		if db.Close() != nil {
			report(stderr, "cannot close the database")
			code = exitFail
		}
	}()
	if db.Migrate() != nil {
		report(stderr, "cannot migrate the database; it may be newer than this program")
		return exitFail
	}

	// This is the only read of the level directory (HR-S4). The server imports no
	// level: levelimport does that before the first start (D-17).
	err = db.CheckDrift(os.DirFS(cfg.levels))
	var drift *store.DriftError
	switch {
	case errors.As(err, &drift):
		report(stderr, "the level check refused the start; a new database needs levelimport first")
		// The text names level files relative to the level directory, level IDs
		// and versions. It holds no value of the configuration.
		fmt.Fprintln(stderr, drift.Error())
		return exitFail
	case err != nil:
		report(stderr, "cannot run the level check")
		return exitFail
	}

	// The text of the error can hold the listen address, so it is not written.
	if handOff(cfg, db) != nil {
		report(stderr, "the server stopped with an error")
		return exitFail
	}
	return exitOK
}

// report writes one line of fixed text to stderr.
func report(stderr io.Writer, text string) {
	fmt.Fprintf(stderr, "stepwiseserver: %s\n", text)
}
