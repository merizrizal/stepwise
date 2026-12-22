package main

import (
	"cmp"
	"errors"
	"flag"
	"io"
	"net"
	"os"
	"strconv"
)

// The environment variables of the three inputs (ADR 0003 section 3.3). A flag
// wins over its variable, and a variable wins over the default. An empty
// variable counts as unset.
const (
	envAddr     = "STEPWISE_ADDR"
	envDatabase = "STEPWISE_DB"
	envLevels   = "STEPWISE_LEVELS"
)

// defaultAddr is the listen address when no flag and no variable give one. The
// database path and the level directory have no default.
const defaultAddr = ":8080"

// The configuration errors. Their texts are fixed and hold no value of the
// command line or the environment, so they can be printed as they are.
var (
	errCommandLine = errors.New("invalid command line")
	errNoDatabase  = errors.New("the database path is required (-db or STEPWISE_DB)")
	errNoLevels    = errors.New("the level directory is required (-levels or STEPWISE_LEVELS)")
	errLevels      = errors.New("the level directory does not exist or is not a directory")
	errAddress     = errors.New("the listen address must be host:port with a numeric port (-addr or STEPWISE_ADDR)")
)

// config holds the three inputs of the server. None of them is a secret.
type config struct {
	addr     string
	database string
	levels   string
}

// loadConfig reads the configuration from args and the environment, and checks
// it. It opens, creates and binds nothing, and of the level directory it reads
// only the file information. Its error is flag.ErrHelp or one of the errors
// above.
func loadConfig(args []string) (config, error) {
	var cfg config
	flags := flag.NewFlagSet("stepwiseserver", flag.ContinueOnError)
	// The flag package prints the values that it rejects, so its output is dropped.
	flags.SetOutput(io.Discard)
	flags.StringVar(&cfg.addr, "addr", cmp.Or(os.Getenv(envAddr), defaultAddr), "")
	flags.StringVar(&cfg.database, "db", os.Getenv(envDatabase), "")
	flags.StringVar(&cfg.levels, "levels", os.Getenv(envLevels), "")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return config{}, flag.ErrHelp
		}
		return config{}, errCommandLine
	}
	switch {
	case flags.NArg() > 0:
		return config{}, errCommandLine
	case cfg.database == "":
		return config{}, errNoDatabase
	case cfg.levels == "":
		return config{}, errNoLevels
	}
	if info, err := os.Stat(cfg.levels); err != nil || !info.IsDir() {
		return config{}, errLevels
	}
	if !validAddr(cfg.addr) {
		return config{}, errAddress
	}
	return cfg, nil
}

// validAddr reports whether addr has the form host:port with a port number from
// 0 to 65535. The host is not resolved and nothing is bound: an address that the
// machine cannot listen on passes this check and fails at the listener.
func validAddr(addr string) bool {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	_, err = strconv.ParseUint(port, 10, 16)
	return err == nil
}
