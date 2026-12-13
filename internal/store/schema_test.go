package store

import (
	"context"
	"database/sql"
	"slices"
	"strings"
	"testing"
)

// Schema constraint tests (task 02 SR-S1, SR-S2, INV-5, V-3, V-14; plan 02
// P2-DSR-13; ADR 0002 section 3.8). Each test opens a new database in
// t.TempDir(), applies the embedded migrations and writes with direct SQL, so
// that the database itself must refuse each invalid row.

// Parameterised statements shared by the schema tests.
const (
	schemaInsertPlayer   = `INSERT INTO players (id, nickname, avatar, recovery_code_hash, language, created_at) VALUES (?, ?, ?, ?, ?, ?)`
	schemaInsertLevel    = `INSERT INTO levels (id, version, pathway, position, definition) VALUES (?, ?, ?, ?, ?)`
	schemaInsertProgress = `INSERT INTO progress (player_id, pathway, level_id, level_version, best_blocks, star, solved_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
)

// schemaExecer is the part of *sql.DB and *sql.Conn that the schema tests use.
type schemaExecer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// openSchemaDB opens a new database in t.TempDir() and applies the embedded
// migrations. It returns the pool, whose connections all have foreign keys on.
func openSchemaDB(t *testing.T) *sql.DB {
	t.Helper()
	s := openTempDB(t)
	if err := migrate(s.db, embeddedSet(t)); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return s.db
}

// mustExecSchema runs a setup statement, which must succeed.
func mustExecSchema(t *testing.T, db schemaExecer, query string, args ...any) {
	t.Helper()
	if _, err := db.ExecContext(t.Context(), query, args...); err != nil {
		t.Fatalf("setup %q: %v", query, err)
	}
}

// seedValidRows inserts player p1 (language id) and level l1 (explorer, version
// 1, position 1). A negative test changes one value from this valid base.
func seedValidRows(t *testing.T, db schemaExecer) {
	t.Helper()
	mustExecSchema(t, db, schemaInsertPlayer, "p1", "nick", "avatar", nil, "id", 0)
	mustExecSchema(t, db, schemaInsertLevel, "l1", 1, "explorer", 1, []byte{0x00})
}

// wantConstraintError fails t unless err is a SQLite error of the given class
// (for example "CHECK constraint failed"). The class is part of the check, so an
// insert that fails for another reason does not pass.
func wantConstraintError(t *testing.T, err error, class string) {
	t.Helper()
	if err == nil {
		t.Fatalf("insert succeeded; want a %q error", class)
	}
	if !strings.Contains(err.Error(), class) {
		t.Fatalf("insert failed with %q; want a %q error", err, class)
	}
}

// TestSchemaRejectsConstraintViolations inserts one invalid row per case and
// requires the database to refuse it with the expected SQLite constraint class
// (SR-S2, V-3, P2-DSR-13).
func TestSchemaRejectsConstraintViolations(t *testing.T) {
	t.Run("language fr in players", func(t *testing.T) {
		db := openSchemaDB(t)
		_, err := db.ExecContext(t.Context(), schemaInsertPlayer, "p1", "nick", "avatar", nil, "fr", 0)
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("pathway x in levels", func(t *testing.T) {
		db := openSchemaDB(t)
		_, err := db.ExecContext(t.Context(), schemaInsertLevel, "l1", 1, "x", 1, []byte{0x00})
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("pathway x in progress", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "x", "l1", 1, 3, 1, 0)
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("duplicate progress row", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		mustExecSchema(t, db, schemaInsertProgress, "p1", "explorer", "l1", 1, 3, 1, 0)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "explorer", "l1", 1, 5, 0, 1)
		wantConstraintError(t, err, "UNIQUE constraint failed")
	})
	t.Run("progress for a missing level", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "explorer", "missing", 1, 3, 1, 0)
		wantConstraintError(t, err, "FOREIGN KEY constraint failed")
	})
	t.Run("progress for a missing level version", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "explorer", "l1", 2, 3, 1, 0)
		wantConstraintError(t, err, "FOREIGN KEY constraint failed")
	})
	t.Run("progress for a missing player", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "nobody", "explorer", "l1", 1, 3, 1, 0)
		wantConstraintError(t, err, "FOREIGN KEY constraint failed")
	})
	t.Run("duplicate recovery code hash", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		mustExecSchema(t, db, schemaInsertPlayer, "p2", "nick", "avatar", "hash-1", "en", 0)
		_, err := db.ExecContext(t.Context(), schemaInsertPlayer, "p3", "nick", "avatar", "hash-1", "id", 0)
		wantConstraintError(t, err, "UNIQUE constraint failed")
	})
	t.Run("best_blocks 0", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "explorer", "l1", 1, 0, 1, 0)
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("star 2", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "explorer", "l1", 1, 3, 2, 0)
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("star as text 2", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertProgress, "p1", "explorer", "l1", 1, 3, "2", 0)
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("position 0", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertLevel, "l2", 1, "explorer", 0, []byte{0x01})
		wantConstraintError(t, err, "CHECK constraint failed")
	})
	t.Run("duplicate levels id and version", func(t *testing.T) {
		db := openSchemaDB(t)
		seedValidRows(t, db)
		_, err := db.ExecContext(t.Context(), schemaInsertLevel, "l1", 1, "explorer", 2, []byte{0x01})
		wantConstraintError(t, err, "UNIQUE constraint failed")
	})
}

// TestSchemaAcceptsValidEdgeCases checks that valid edge cases are accepted: a
// NULL level position, and several players with a NULL recovery code hash (SR-S2).
func TestSchemaAcceptsValidEdgeCases(t *testing.T) {
	t.Run("position NULL", func(t *testing.T) {
		db := openSchemaDB(t)
		mustExecSchema(t, db, schemaInsertLevel, "l1", 1, "builder", nil, []byte{0x00})
		var nulls int
		if err := db.QueryRowContext(t.Context(),
			"SELECT COUNT(*) FROM levels WHERE id = 'l1' AND position IS NULL").Scan(&nulls); err != nil {
			t.Fatalf("count NULL positions: %v", err)
		}
		if nulls != 1 {
			t.Fatalf("levels rows with NULL position = %d; want 1", nulls)
		}
	})
	t.Run("two players with NULL recovery code hash", func(t *testing.T) {
		db := openSchemaDB(t)
		mustExecSchema(t, db, schemaInsertPlayer, "p1", "nick", "avatar", nil, "id", 0)
		mustExecSchema(t, db, schemaInsertPlayer, "p2", "nick", "avatar", nil, "en", 0)
		var nulls int
		if err := db.QueryRowContext(t.Context(),
			"SELECT COUNT(*) FROM players WHERE recovery_code_hash IS NULL").Scan(&nulls); err != nil {
			t.Fatalf("count NULL hashes: %v", err)
		}
		if nulls != 2 {
			t.Fatalf("players with NULL recovery_code_hash = %d; want 2", nulls)
		}
	})
}

// TestSchemaDeletePlayerCascadesProgress deletes one player on a single
// connection and checks that its progress rows go with it, while another
// player's rows and all levels stay (SR-S2, V-3). The connection must have
// foreign keys on, or the cascade would prove nothing.
func TestSchemaDeletePlayerCascadesProgress(t *testing.T) {
	db := openSchemaDB(t)
	conn, err := db.Conn(t.Context())
	if err != nil {
		t.Fatalf("Conn: %v", err)
	}
	defer conn.Close()

	var fk int
	if err := conn.QueryRowContext(t.Context(), "PRAGMA foreign_keys").Scan(&fk); err != nil {
		t.Fatalf("read foreign_keys: %v", err)
	}
	if fk != 1 {
		t.Fatalf("PRAGMA foreign_keys = %d; want 1", fk)
	}

	mustExecSchema(t, conn, schemaInsertPlayer, "p1", "nick", "avatar", nil, "id", 0)
	mustExecSchema(t, conn, schemaInsertPlayer, "p2", "nick", "avatar", nil, "en", 0)
	mustExecSchema(t, conn, schemaInsertLevel, "l1", 1, "explorer", 1, []byte{0x00})
	mustExecSchema(t, conn, schemaInsertLevel, "l2", 1, "builder", 2, []byte{0x01})
	mustExecSchema(t, conn, schemaInsertProgress, "p1", "explorer", "l1", 1, 3, 1, 0)
	mustExecSchema(t, conn, schemaInsertProgress, "p1", "builder", "l2", 1, 2, 0, 0)
	mustExecSchema(t, conn, schemaInsertProgress, "p2", "explorer", "l1", 1, 4, 1, 0)

	mustExecSchema(t, conn, "DELETE FROM players WHERE id = ?", "p1")

	count := func(query string, args ...any) int {
		t.Helper()
		var n int
		if err := conn.QueryRowContext(t.Context(), query, args...).Scan(&n); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		return n
	}
	if n := count("SELECT COUNT(*) FROM progress WHERE player_id = ?", "p1"); n != 0 {
		t.Errorf("progress rows of deleted player = %d; want 0", n)
	}
	if n := count("SELECT COUNT(*) FROM progress WHERE player_id = ?", "p2"); n != 1 {
		t.Errorf("progress rows of other player = %d; want 1", n)
	}
	if n := count("SELECT COUNT(*) FROM levels"); n != 2 {
		t.Errorf("levels rows = %d; want 2 (deleting a player must not touch levels)", n)
	}
}

// TestSchemaColumnSetMatchesSR1 checks that the three tables have exactly the
// SR-S1 columns and that no other table exists. levels has neither "order" nor
// "created_at" (SR-S1, INV-5, V-14).
func TestSchemaColumnSetMatchesSR1(t *testing.T) {
	db := openSchemaDB(t)
	want := map[string][]string{
		"players":  {"id", "nickname", "avatar", "recovery_code_hash", "language", "created_at"},
		"progress": {"player_id", "pathway", "level_id", "level_version", "best_blocks", "star", "solved_at"},
		"levels":   {"id", "version", "pathway", "position", "definition"},
	}
	for table, cols := range want {
		got := columnNames(t, db, table)
		if !slices.Equal(sortedCopy(got), sortedCopy(cols)) {
			t.Errorf("%s columns = %v, want %v", table, got, cols)
		}
	}
	levelCols := columnNames(t, db, "levels")
	for _, banned := range []string{"order", "created_at"} {
		if slices.Contains(levelCols, banned) {
			t.Errorf("levels has column %q; SR-S1 forbids it", banned)
		}
	}
	if got, wantTables := tableNames(t, db), []string{"levels", "players", "progress"}; !slices.Equal(got, wantTables) {
		t.Errorf("tables = %v, want %v", got, wantTables)
	}
}
