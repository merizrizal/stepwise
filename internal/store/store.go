// Package store opens the SQLite database. It is the only package that imports
// the SQLite driver (ADR 0002 §3.1, SR-D4). It creates the database file with
// owner-only modes, applies the connection settings of SR-M4 on every pooled
// connection, and returns errors without logging them (SR-X5).
package store

import (
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"modernc.org/sqlite"
)

// driverName is the name the modernc.org/sqlite driver registers (its sqlite.go).
const driverName = "sqlite"

// Level 1 values (ADR 0002 §3.9, SR-M4), recorded in the completion report.
const (
	// poolSize is the maximum number of open connections. It is at least four
	// so that the pool test can hold four connections at once.
	poolSize = 4
	// busyTimeoutMillis is how long a connection waits for a lock before it fails.
	busyTimeoutMillis = 5000
	// dirMode is the mode of a directory the store creates (SR-X3).
	dirMode = 0o700
	// fileMode is the mode of a database file the store creates (SR-X3). The
	// driver gives the -wal and -shm files the database file's mode.
	fileMode = 0o600
	// openAttempts is the most times Open connects to a busy database (Level 1).
	openAttempts = 20
	// openRetryPause is the wait between two connection attempts (Level 1).
	openRetryPause = 25 * time.Millisecond
	// openRetryLimit is the most time Open spends retrying a busy database (Level 1).
	openRetryLimit = 5 * time.Second
	// sqliteBusy and sqliteLocked are the primary SQLite result codes SQLITE_BUSY
	// (5) and SQLITE_LOCKED (6).
	sqliteBusy   = 5
	sqliteLocked = 6
)

// Option configures Open. Chunk 6 defines no options. The type gives Open the
// signature that ADR 0002 and plan 02 name, so later settings can be added
// without changing callers.
type Option func(*options)

// options holds the settings that Option values change. It has no fields yet.
type options struct{}

// Store is an open database. Close it when it is no longer needed.
type Store struct {
	db *sql.DB
}

// Open returns a Store for the database file at path. A missing directory is
// created with mode 0700, and a missing database file is created with mode
// 0600 before the driver opens it. An existing directory or file is not
// changed. Every pooled connection has foreign keys on, WAL journalling, a busy
// timeout and synchronous=NORMAL, and never an exclusive lock (SR-M4). Open
// does not migrate the schema, and it reads no environment variable (SR-X4).
func Open(path string, opts ...Option) (*Store, error) {
	var cfg options
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}
	if path == "" {
		return nil, errors.New("store: database path is empty")
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, fmt.Errorf("store: resolve database path: %w", err)
	}
	// MkdirAll leaves an existing directory unchanged. It creates a missing one
	// with mode 0700, and any missing parent with the same mode.
	if err := os.MkdirAll(filepath.Dir(abs), dirMode); err != nil {
		return nil, fmt.Errorf("store: create database directory: %w", err)
	}
	// O_EXCL makes this a no-op for an existing file, which keeps its mode. The
	// file is created here, before the driver opens it, so that the driver does
	// not create it with the process umask.
	file, err := os.OpenFile(abs, os.O_CREATE|os.O_EXCL|os.O_WRONLY, fileMode)
	if err == nil {
		if err := file.Close(); err != nil {
			return nil, fmt.Errorf("store: close new database file: %w", err)
		}
	} else if !errors.Is(err, fs.ErrExist) {
		return nil, fmt.Errorf("store: create database file: %w", err)
	}

	// The path is escaped as a file: URI, so that characters such as a space, a
	// question mark or a percent sign in the path reach the driver unchanged.
	// The settings are part of the connection string, so every pooled connection
	// receives them. _txlock=immediate makes each transaction take the write lock
	// when it begins.
	dsn := fmt.Sprintf(
		"file:%s?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(%d)&_pragma=synchronous(NORMAL)&_txlock=immediate",
		(&url.URL{Path: abs}).EscapedPath(), busyTimeoutMillis,
	)
	db, err := connect(dsn)
	if err != nil {
		return nil, err
	}
	return &Store{db: db}, nil
}

// connect returns a pool for dsn whose first connection is open, so that a
// failure to open the database is returned by Open and not by the first query.
// The first connection of a new database converts it to WAL. When two processes
// open a new database at once, one of them can fail at once with a busy result,
// which busy_timeout did not prevent (observed; the exact SQLite path is not
// verified). Such a busy result is retried: each failed pool is closed, then the
// next attempt follows after openRetryPause, up to openAttempts attempts and
// openRetryLimit. Any other error, and the last busy error after the bounds, is
// returned.
func connect(dsn string) (*sql.DB, error) {
	deadline := time.Now().Add(openRetryLimit)
	for attempt := 1; ; attempt++ {
		db, err := sql.Open(driverName, dsn)
		if err != nil {
			return nil, fmt.Errorf("store: open database: %w", err)
		}
		db.SetMaxOpenConns(poolSize)
		db.SetMaxIdleConns(poolSize)
		// Ping makes the driver open a connection now.
		err = db.Ping()
		if err == nil {
			return db, nil
		}
		_ = db.Close()
		if !isBusy(err) || attempt >= openAttempts || !time.Now().Before(deadline) {
			return nil, fmt.Errorf("store: connect to database: %w", err)
		}
		time.Sleep(openRetryPause)
	}
}

// isBusy reports whether err is a SQLite busy or locked result. The driver
// returns such a result as *sqlite.Error, whose Code holds the primary result
// code in its low eight bits; extended codes add to the primary code.
func isBusy(err error) bool {
	var sqliteErr *sqlite.Error
	if !errors.As(err, &sqliteErr) {
		return false
	}
	code := sqliteErr.Code() & 0xff
	return code == sqliteBusy || code == sqliteLocked
}

// Close closes the database and all of its pooled connections.
func (s *Store) Close() error {
	return s.db.Close()
}
