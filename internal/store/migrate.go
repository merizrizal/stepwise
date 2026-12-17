package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"regexp"
	"sort"
	"strconv"
)

// embeddedMigrations holds the default migration set: the files under
// migrations/ (DA-9). The runner takes an fs.FS, so tests inject other sets.
//
//go:embed migrations/*.sql
var embeddedMigrations embed.FS

// defaultMigrations returns the embedded set with its files at the root.
func defaultMigrations() (fs.FS, error) {
	return fs.Sub(embeddedMigrations, "migrations")
}

// migrationName matches NNNN_<name>.sql: a four-digit version, an underscore and
// a lower-case name. It is the Level 1 naming rule of DA-9.
var migrationName = regexp.MustCompile(`^([0-9]{4})_([a-z][a-z0-9_]*)\.sql$`)

// migration is one forward-only file of a migration set.
type migration struct {
	version int
	name    string
}

// migrationSet reads the file names of migrations and returns them in version
// order. A name that does not match, a directory, version 0, a duplicate
// version, a gap and an empty set are all errors (fail closed, not a skip).
func migrationSet(migrations fs.FS) ([]migration, error) {
	entries, err := fs.ReadDir(migrations, ".")
	if err != nil {
		return nil, fmt.Errorf("store: read migrations: %w", err)
	}
	var set []migration
	seen := make(map[int]string)
	for _, entry := range entries {
		match := migrationName.FindStringSubmatch(entry.Name())
		if match == nil || entry.IsDir() {
			return nil, fmt.Errorf("store: migration %q is not named NNNN_<name>.sql", entry.Name())
		}
		version, err := strconv.Atoi(match[1])
		if err != nil || version == 0 {
			return nil, fmt.Errorf("store: migration %q has no version 1 or higher", entry.Name())
		}
		if other, dup := seen[version]; dup {
			return nil, fmt.Errorf("store: migrations %q and %q share version %d", other, entry.Name(), version)
		}
		seen[version] = entry.Name()
		set = append(set, migration{version: version, name: entry.Name()})
	}
	if len(set) == 0 {
		return nil, fmt.Errorf("store: no migrations found")
	}
	sort.Slice(set, func(i, j int) bool { return set[i].version < set[j].version })
	for i, m := range set {
		if m.version != i+1 {
			return nil, fmt.Errorf("store: migration versions have a gap: want %d, found %d (%s)", i+1, m.version, m.name)
		}
	}
	return set, nil
}

// migrate applies the migrations of the set that the database has not yet
// applied. The version is read, the pending files are applied in order, and the
// new version is stored, all in one transaction. BeginTx takes the write lock
// at its start, because the DSN sets _txlock=immediate (SR-M5). PRAGMA
// user_version is part of the transaction, so a failed run leaves the version
// unchanged (SR-M3). A stored version newer than the highest known one is an
// error, and nothing changes.
func migrate(db *sql.DB, migrations fs.FS) error {
	set, err := migrationSet(migrations)
	if err != nil {
		return err
	}
	highest := set[len(set)-1].version

	ctx := context.Background()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("store: begin migration: %w", err)
	}
	// Rollback after a successful Commit returns sql.ErrTxDone, which is ignored.
	defer func() { _ = tx.Rollback() }()

	var current int
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&current); err != nil {
		return fmt.Errorf("store: read schema version: %w", err)
	}
	if current > highest {
		return fmt.Errorf("store: schema version %d is newer than the highest known version %d", current, highest)
	}
	for _, m := range set {
		if m.version <= current {
			continue
		}
		body, err := fs.ReadFile(migrations, m.name)
		if err != nil {
			return fmt.Errorf("store: read migration %s: %w", m.name, err)
		}
		if _, err := tx.ExecContext(ctx, string(body)); err != nil {
			return fmt.Errorf("store: apply migration %s: %w", m.name, err)
		}
	}
	if current < highest {
		if _, err := tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", highest)); err != nil {
			return fmt.Errorf("store: write schema version: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("store: commit migration: %w", err)
	}
	return nil
}

// Migrate applies the pending forward migrations of the embedded set to the
// database, in version order, inside one immediate transaction. The write lock
// is taken when the transaction begins, so a concurrent migration or import
// waits and then finds the schema current (SR-M5). A failed migration leaves
// the stored version unchanged and returns an error. A database whose schema
// version is newer than the highest embedded version is refused with an error
// and is not changed (SR-M3). A second call on a current database changes
// nothing. Migrate imports no level, runs no drift guard and writes no output
// (SR-L10, SR-X5). Open does not call it; the caller decides when to migrate
// (ADR 0002 section 3.4).
func (s *Store) Migrate() error {
	set, err := defaultMigrations()
	if err != nil {
		return err
	}
	return migrate(s.db, set)
}
