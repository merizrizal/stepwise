package store

import (
	"database/sql"
	"errors"
	"fmt"
)

// Recovery operations (task 02 SR-R2, SR-R5, SR-R6, SR-X5; V-5, V-19; D-05, D-06;
// ADR 0002 section 3.8). Each operation that writes runs in one
// immediate write transaction (the DSN sets _txlock=immediate, so s.db.Begin()
// takes the write lock at once). Nothing here logs or reads the environment.

// ErrRecoveryFailed is the one error returned for every recovery failure: an
// unknown, used, replaced or malformed code (SR-R5). It is returned
// unwrapped, so errors.Is, == and Error() give the same result in every case.
// Its text never contains a code.
var ErrRecoveryFailed = errors.New("store: recovery failed")

// SQL of the recovery operations. Every value is a bound parameter.
const (
	// clearRecoveryHashSQL finds the player that holds a stored hash, clears that
	// hash and returns the player's ID, in one statement (SR-R5). The unique
	// partial index on recovery_code_hash means at most one row matches.
	clearRecoveryHashSQL = `UPDATE players SET recovery_code_hash = NULL WHERE recovery_code_hash = ? RETURNING id`
	// selectPlayerExistsSQL checks that a player exists before a replacement.
	selectPlayerExistsSQL = `SELECT 1 FROM players WHERE id = ?`
	// setRecoveryHashSQL stores the hash of a new recovery code for one player.
	setRecoveryHashSQL = `UPDATE players SET recovery_code_hash = ? WHERE id = ?`
)

// RecoverPlayer uses a recovery code once and returns the ID of the player that
// holds it (SR-R5, D-06). The entry is canonicalized by canonicalRecoveryCode
// (SR-R2). An entry that is not a code returns ErrRecoveryFailed before any
// database call. Otherwise the hash is found and cleared in one UPDATE ... RETURNING
// statement inside an immediate transaction: two callers with one code cannot both
// clear it, because the second write sees the hash already gone and returns no row.
// The player's ID, profile and creation time do not change. A code that is unknown,
// used or replaced also returns ErrRecoveryFailed. A database failure is returned
// wrapped, and its text does not contain the entered code.
func (s *Store) RecoverPlayer(code string) (string, error) {
	canonical, ok := canonicalRecoveryCode(code)
	if !ok {
		return "", ErrRecoveryFailed
	}
	hash := recoveryCodeHash(canonical)

	tx, err := s.db.Begin()
	if err != nil {
		return "", fmt.Errorf("store: begin recovery transaction: %w", err)
	}
	// Rollback after a successful Commit returns sql.ErrTxDone, which is ignored.
	defer func() { _ = tx.Rollback() }()

	var id string
	err = tx.QueryRow(clearRecoveryHashSQL, hash).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrRecoveryFailed
	}
	if err != nil {
		return "", fmt.Errorf("store: recover player: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return "", fmt.Errorf("store: commit recovery: %w", err)
	}
	return id, nil
}

// ReplaceRecoveryCode gives a player a new recovery code (SR-R6, D-05). The new
// code is drawn by drawRecoveryCode, with the bounded collision retry, and only
// its hash is stored, in place of the old hash. The plain code is returned once,
// and the old code then fails as in RecoverPlayer. A player whose code was already
// used gets a working new code. An unknown player returns ErrPlayerNotFound and
// nothing is written. The random source comes from WithRandomSource; the clock
// option is not used by this operation.
func (s *Store) ReplaceRecoveryCode(id string, opts ...PlayerOption) (string, error) {
	cfg := newPlayerOptions(opts)

	tx, err := s.db.Begin()
	if err != nil {
		return "", fmt.Errorf("store: begin replace transaction: %w", err)
	}
	// Rollback after a successful Commit returns sql.ErrTxDone, which is ignored.
	defer func() { _ = tx.Rollback() }()

	var found int
	err = tx.QueryRow(selectPlayerExistsSQL, id).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrPlayerNotFound
	}
	if err != nil {
		return "", fmt.Errorf("store: find player for replace: %w", err)
	}
	code, hash, err := drawRecoveryCode(tx, cfg.random)
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(setRecoveryHashSQL, hash, id); err != nil {
		return "", fmt.Errorf("store: replace recovery code: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return "", fmt.Errorf("store: commit replacement: %w", err)
	}
	return code, nil
}
