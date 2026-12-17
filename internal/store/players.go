package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"time"
)

// Player operations (task 02 SR-P1 to SR-P5, SR-R3, SR-R4, SR-S5, SR-X5; plan 02
// Chunk 10; ADR 0002 sections 3.8 and 3.9). The store has no operation that
// changes a nickname or an avatar, and none that takes one from the caller
// (SR-P3). Nothing here logs or reads the environment (SR-X5).

// ErrPlayerNotFound is returned when no player has the given ID (SR-P2, SR-P3,
// SR-P4). Callers compare it with errors.Is.
var ErrPlayerNotFound = errors.New("store: player not found")

// ErrInvalidLanguage is returned for a language other than id and en (SR-P1,
// SR-P3). Nothing is written when it is returned.
var ErrInvalidLanguage = errors.New("store: invalid language")

// errRecoveryDrawsExhausted is returned when every bounded draw of a recovery
// code collided with a stored hash (SR-R4). Nothing is written when it is
// returned.
var errRecoveryDrawsExhausted = errors.New("store: recovery code draws exhausted")

const (
	// playerIDBytes is the size of a player ID before hex encoding (SR-P1, 128 bits).
	playerIDBytes = 16
	// recoveryDrawAttempts is the most recovery codes CreatePlayer draws for one
	// player (SR-R4, DA-12, Level 1).
	recoveryDrawAttempts = 5
	// languageID and languageEN are the two accepted languages (SR-P1, SR-P3).
	languageID = "id"
	languageEN = "en"
)

// SQL of the player operations. Every value is a bound parameter.
const (
	insertPlayerSQL    = `INSERT INTO players (id, nickname, avatar, recovery_code_hash, language, created_at) VALUES (?, ?, ?, ?, ?, ?)`
	selectHashTakenSQL = `SELECT 1 FROM players WHERE recovery_code_hash = ? LIMIT 1`
	selectPlayerSQL    = `SELECT id, nickname, avatar, language, created_at FROM players WHERE id = ?`
	updateLanguageSQL  = `UPDATE players SET language = ? WHERE id = ?`
	deleteProgressSQL  = `DELETE FROM progress WHERE player_id = ?`
	deletePlayerSQL    = `DELETE FROM players WHERE id = ?`
)

// Player is a stored player profile. It never carries the recovery code or its
// hash (SR-R3).
type Player struct {
	// ID is 32 lowercase hexadecimal characters (SR-P1).
	ID string
	// Nickname is a stable key from nicknameKeys (D-19). It is a key, not a word.
	Nickname string
	// Avatar is a stable key from avatarKeys (D-19). It is a key, not a picture.
	Avatar string
	// Language is "id" or "en" (SR-P1, SR-P3).
	Language string
	// CreatedAt is the injected clock's time in Unix seconds (SR-S5, Level 1).
	CreatedAt int64
}

// PlayerOption configures CreatePlayer (DA-14, SR-S5). The defaults are the
// system clock and crypto/rand.Reader. A nil value is ignored.
type PlayerOption func(*playerOptions)

// playerOptions holds the values that PlayerOption functions change.
type playerOptions struct {
	now    func() time.Time
	random io.Reader
}

// WithClock sets the clock that stamps CreatedAt.
func WithClock(now func() time.Time) PlayerOption {
	return func(o *playerOptions) {
		if now != nil {
			o.now = now
		}
	}
}

// WithRandomSource sets the random source for player IDs, key choices and
// recovery codes.
func WithRandomSource(random io.Reader) PlayerOption {
	return func(o *playerOptions) {
		if random != nil {
			o.random = random
		}
	}
}

// newPlayerOptions applies opts to the defaults.
func newPlayerOptions(opts []PlayerOption) playerOptions {
	cfg := playerOptions{now: time.Now, random: rand.Reader}
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}
	return cfg
}

// supportedLanguage reports whether language is id or en (SR-P3).
func supportedLanguage(language string) bool {
	return language == languageID || language == languageEN
}

// newPlayerID reads a 128-bit player ID from r and returns it as 32 lowercase
// hexadecimal characters (SR-P1). io.ReadFull makes the read complete or fail.
func newPlayerID(r io.Reader) (string, error) {
	var raw [playerIDBytes]byte
	if _, err := io.ReadFull(r, raw[:]); err != nil {
		return "", fmt.Errorf("store: read player ID: %w", err)
	}
	return hex.EncodeToString(raw[:]), nil
}

// drawKey picks one entry of keys from one byte of r (D-19, SR-P1). len(keys)
// must be a power of two: then the low bits of a uniform byte are uniform, and
// no modulo bias arises. A test checks the lengths of the key lists.
func drawKey(r io.Reader, keys []string) (string, error) {
	var b [1]byte
	if _, err := io.ReadFull(r, b[:]); err != nil {
		return "", fmt.Errorf("store: read key index: %w", err)
	}
	return keys[int(b[0])&(len(keys)-1)], nil
}

// drawRecoveryCode draws a recovery code whose hash no stored player has, at
// most recoveryDrawAttempts times (SR-R4, DA-12). The check runs inside the
// caller's write transaction, so no other writer can store the hash between the
// check and the insert. It returns the plain code and its stored form. The plain
// code never appears in an error text (SR-R3, SR-X5).
func drawRecoveryCode(tx *sql.Tx, r io.Reader) (string, string, error) {
	for attempt := 0; attempt < recoveryDrawAttempts; attempt++ {
		code, err := generateRecoveryCode(r)
		if err != nil {
			return "", "", fmt.Errorf("store: draw recovery code: %w", err)
		}
		hash := recoveryCodeHash(code)
		var found int
		err = tx.QueryRow(selectHashTakenSQL, hash).Scan(&found)
		if errors.Is(err, sql.ErrNoRows) {
			return code, hash, nil
		}
		if err != nil {
			return "", "", fmt.Errorf("store: check recovery code: %w", err)
		}
		// The hash is taken: draw again.
	}
	return "", "", errRecoveryDrawsExhausted
}

// CreatePlayer creates a player (SR-P1). language is "" (which means id), id or
// en; any other value returns ErrInvalidLanguage and writes nothing. The ID, the
// nickname key, the avatar key and the recovery code are drawn from the random
// source in that order, inside one write transaction. The plain recovery code is
// returned once, with the player; only its hash is stored (SR-R3). If every
// bounded draw collides with a stored hash, the transaction is rolled back, the
// database is unchanged, and an error is returned (SR-R4).
func (s *Store) CreatePlayer(language string, opts ...PlayerOption) (Player, string, error) {
	cfg := newPlayerOptions(opts)
	if language == "" {
		language = languageID
	}
	if !supportedLanguage(language) {
		return Player{}, "", ErrInvalidLanguage
	}

	tx, err := s.db.Begin()
	if err != nil {
		return Player{}, "", fmt.Errorf("store: begin player transaction: %w", err)
	}
	// Rollback after a successful Commit returns sql.ErrTxDone, which is ignored.
	defer func() { _ = tx.Rollback() }()

	id, err := newPlayerID(cfg.random)
	if err != nil {
		return Player{}, "", err
	}
	nickname, err := drawKey(cfg.random, nicknameKeys)
	if err != nil {
		return Player{}, "", err
	}
	avatar, err := drawKey(cfg.random, avatarKeys)
	if err != nil {
		return Player{}, "", err
	}
	code, hash, err := drawRecoveryCode(tx, cfg.random)
	if err != nil {
		return Player{}, "", err
	}
	p := Player{
		ID:        id,
		Nickname:  nickname,
		Avatar:    avatar,
		Language:  language,
		CreatedAt: cfg.now().Unix(),
	}
	if _, err := tx.Exec(insertPlayerSQL, p.ID, p.Nickname, p.Avatar, hash, p.Language, p.CreatedAt); err != nil {
		return Player{}, "", fmt.Errorf("store: insert player: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return Player{}, "", fmt.Errorf("store: commit player: %w", err)
	}
	return p, code, nil
}

// FindPlayer returns the player with the given ID (SR-P2). An unknown ID returns
// ErrPlayerNotFound.
func (s *Store) FindPlayer(id string) (Player, error) {
	var p Player
	err := s.db.QueryRow(selectPlayerSQL, id).Scan(&p.ID, &p.Nickname, &p.Avatar, &p.Language, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Player{}, ErrPlayerNotFound
	}
	if err != nil {
		return Player{}, fmt.Errorf("store: find player: %w", err)
	}
	return p, nil
}

// SetLanguage sets the language of a player. Only id and en are accepted (SR-P3);
// the language is checked before the database is read, so another value returns
// ErrInvalidLanguage even for an unknown player. An unknown player returns
// ErrPlayerNotFound. No other profile field can be changed: the store has no
// nickname or avatar operation.
func (s *Store) SetLanguage(id, language string) error {
	if !supportedLanguage(language) {
		return ErrInvalidLanguage
	}
	res, err := s.db.Exec(updateLanguageSQL, language, id)
	if err != nil {
		return fmt.Errorf("store: set language: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("store: set language: rows affected: %w", err)
	}
	if n == 0 {
		return ErrPlayerNotFound
	}
	return nil
}

// DeletePlayer removes a player and all of its progress in one write transaction
// (SR-P4). Other players are untouched. An unknown ID returns ErrPlayerNotFound
// and changes nothing.
func (s *Store) DeletePlayer(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("store: begin delete transaction: %w", err)
	}
	// Rollback after a successful Commit returns sql.ErrTxDone, which is ignored.
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(deleteProgressSQL, id); err != nil {
		return fmt.Errorf("store: delete progress: %w", err)
	}
	res, err := tx.Exec(deletePlayerSQL, id)
	if err != nil {
		return fmt.Errorf("store: delete player: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("store: delete player: rows affected: %w", err)
	}
	if n == 0 {
		return ErrPlayerNotFound
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("store: commit delete: %w", err)
	}
	return nil
}
