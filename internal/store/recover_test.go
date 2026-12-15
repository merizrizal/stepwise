package store

import (
	"database/sql"
	"errors"
	"io"
	"strings"
	"sync"
	"testing"
	"time"
)

// Recovery and replacement tests (task 02 SR-R2, SR-R5, SR-R6, SR-X5; V-5, V-14
// stored-value scan, V-19 error texts; D-05, D-06). The random source is scripted
// by each test, so every code is known. No test logs.

// Codes used by the tests. recoverTestCode contains 0 and 1, so the entry rules
// for O, I and L can be checked against it.
const (
	recoverTestCode    = "W0K1QZ"
	recoverTestOther   = "2345NP"
	recoverTestNew     = "A2B3C4"
	recoverTestUnknown = "PPPPPP"
	recoverTestNoID    = "00000000000000000000000000000000"
)

// recoverTestNow is the injected clock. Its value is fixed, so every created_at
// can be checked.
func recoverTestNow() time.Time {
	return time.Unix(1800000000, 0)
}

// codeOnlySource returns a scripted source whose only draw is the given code. It
// is the random source of ReplaceRecoveryCode, which draws nothing else.
func codeOnlySource(code string) *scriptedSource {
	return &scriptedSource{data: codeBytes(code)}
}

// createPlayerWithCode creates a player whose ID is number k and whose recovery
// code is code. The scripted source gives the draws of CreatePlayer in their
// order: the ID, the nickname key index, the avatar key index, then the code.
func createPlayerWithCode(t *testing.T, s *Store, k int, code string) Player {
	t.Helper()
	src := &scriptedSource{data: joinBytes(idBytes(k), []byte{0, 0}, codeBytes(code))}
	p, got, err := s.CreatePlayer("id", WithRandomSource(src), WithClock(recoverTestNow))
	if err != nil {
		t.Fatalf("CreatePlayer %d: %v", k, err)
	}
	if got != code {
		t.Fatalf("CreatePlayer %d code = %q; want %q", k, got, code)
	}
	return p
}

// isLowerHex64 reports whether s is 64 lowercase hexadecimal characters, the form
// of a stored recovery hash (SR-R3).
func isLowerHex64(s string) bool {
	if len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !('0' <= c && c <= '9' || 'a' <= c && c <= 'f') {
			return false
		}
	}
	return true
}

// checkStoredPlayerRows reads every column of every players row and checks the
// form of each value (V-14, PF-03): the ID is 32 lowercase hexadecimal characters,
// the nickname and avatar are keys from their lists, the language is id or en,
// the hash is NULL or 64 lowercase hexadecimal characters, and created_at is the
// injected clock. It returns the number of rows read.
func checkStoredPlayerRows(t *testing.T, db *sql.DB, wantCreatedAt int64) int {
	t.Helper()
	rows, err := db.Query(`SELECT id, nickname, avatar, recovery_code_hash, language, created_at FROM players`)
	if err != nil {
		t.Fatalf("read players: %v", err)
	}
	defer func() { _ = rows.Close() }()
	n := 0
	for rows.Next() {
		var id, nickname, avatar, language string
		var hash sql.NullString
		var createdAt int64
		if err := rows.Scan(&id, &nickname, &avatar, &hash, &language, &createdAt); err != nil {
			t.Fatalf("scan players: %v", err)
		}
		n++
		if !isLowerHex32(id) {
			t.Errorf("row %d: id %q is not 32 lowercase hexadecimal characters", n, id)
		}
		if !inList(nickname, nicknameKeys) {
			t.Errorf("row %d: nickname %q is not a key of nicknameKeys", n, nickname)
		}
		if !inList(avatar, avatarKeys) {
			t.Errorf("row %d: avatar %q is not a key of avatarKeys", n, avatar)
		}
		if language != languageID && language != languageEN {
			t.Errorf("row %d: language %q is neither id nor en", n, language)
		}
		if hash.Valid && !isLowerHex64(hash.String) {
			t.Errorf("row %d: recovery_code_hash %q is not NULL or 64 lowercase hexadecimal characters", n, hash.String)
		}
		if createdAt != wantCreatedAt {
			t.Errorf("row %d: created_at = %d; want %d", n, createdAt, wantCreatedAt)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate players: %v", err)
	}
	return n
}

// TestRecoverCorrectCodeReturnsPlayerID checks SR-R5: the correct code returns
// the ID of the player that holds it.
func TestRecoverCorrectCodeReturnsPlayerID(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	id, err := s.RecoverPlayer(recoverTestCode)
	if err != nil {
		t.Fatalf("RecoverPlayer: %v", err)
	}
	if id != p.ID {
		t.Errorf("RecoverPlayer id = %q; want %q", id, p.ID)
	}
}

// TestRecoverEntryVariantsSucceed checks SR-R2 and V-5: lower-case o, i and l,
// and upper-case O and I, are read as 0, 1 and 1. Each variant uses its own
// player, because a code is single-use.
func TestRecoverEntryVariantsSucceed(t *testing.T) {
	for _, entry := range []string{"wokiqz", "W0KlQZ", "WOKIQZ"} {
		t.Run(entry, func(t *testing.T) {
			s := openPlayerStore(t)
			p := createPlayerWithCode(t, s, 1, recoverTestCode)
			id, err := s.RecoverPlayer(entry)
			if err != nil {
				t.Fatalf("RecoverPlayer(%q): %v", entry, err)
			}
			if id != p.ID {
				t.Errorf("RecoverPlayer(%q) id = %q; want %q", entry, id, p.ID)
			}
		})
	}
}

// TestRecoverRejectsEntriesOutsideTheRules checks SR-R2: a character outside the
// alphabet after canonicalization, a length other than six, a space (no trimming)
// and a separator are all rejected with ErrRecoveryFailed. A rejected entry
// writes nothing and does not use the code: the correct code still recovers.
func TestRecoverRejectsEntriesOutsideTheRules(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	before := tableDump(t, s.db)
	for _, entry := range []string{"W0K1QU", "W0K1Q", "W0K1QZZ", " W0K1Q", "W0K1Q ", "W0K1-Q", "", "W0K1Q#"} {
		id, err := s.RecoverPlayer(entry)
		if err != ErrRecoveryFailed {
			t.Errorf("RecoverPlayer(%q): err = %v; want ErrRecoveryFailed", entry, err)
		}
		if id != "" {
			t.Errorf("RecoverPlayer(%q) returned id %q on failure", entry, id)
		}
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("rejected entries changed the database")
	}
	if id, err := s.RecoverPlayer(recoverTestCode); err != nil || id != p.ID {
		t.Errorf("correct code after rejected entries: id %q, err %v; want %q", id, err, p.ID)
	}
}

// TestRecoverSameErrorForEveryFailure checks SR-R5 and V-19: a used, a replaced,
// an unknown and two malformed codes return one error value. The test compares it
// with ==, with errors.Is and with the text.
func TestRecoverSameErrorForEveryFailure(t *testing.T) {
	s := openPlayerStore(t)
	createPlayerWithCode(t, s, 1, recoverTestCode)
	if _, err := s.RecoverPlayer(recoverTestCode); err != nil {
		t.Fatalf("setup recovery: %v", err)
	}
	p2 := createPlayerWithCode(t, s, 2, recoverTestOther)
	if _, err := s.ReplaceRecoveryCode(p2.ID, WithRandomSource(codeOnlySource(recoverTestNew))); err != nil {
		t.Fatalf("setup replacement: %v", err)
	}

	cases := []struct {
		name string
		code string
	}{
		{"used", recoverTestCode},
		{"replaced", recoverTestOther},
		{"unknown", recoverTestUnknown},
		{"malformed length 5", "W0K1Q"},
		{"malformed character", "W0K1QU"},
	}
	var want string
	for i, c := range cases {
		id, err := s.RecoverPlayer(c.code)
		if id != "" {
			t.Errorf("%s: id %q on failure; want empty", c.name, id)
		}
		if err == nil {
			t.Errorf("%s: no error", c.name)
			continue
		}
		if err != ErrRecoveryFailed {
			t.Errorf("%s: err = %v; want the sentinel ErrRecoveryFailed (==)", c.name, err)
		}
		if !errors.Is(err, ErrRecoveryFailed) {
			t.Errorf("%s: errors.Is(err, ErrRecoveryFailed) = false", c.name)
		}
		if i == 0 {
			want = err.Error()
		} else if err.Error() != want {
			t.Errorf("%s: text %q differs from %q", c.name, err.Error(), want)
		}
	}
}

// TestRecoverLeavesProfileUnchanged checks SR-R5: after a recovery the ID,
// nickname, avatar, language and created_at are the same, and the stored hash is
// NULL.
func TestRecoverLeavesProfileUnchanged(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	before := mustFind(t, s, p.ID)
	if _, err := s.RecoverPlayer(recoverTestCode); err != nil {
		t.Fatalf("RecoverPlayer: %v", err)
	}
	if after := mustFind(t, s, p.ID); after != before {
		t.Errorf("profile changed by recovery: before %+v, after %+v", before, after)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM players WHERE id = ? AND recovery_code_hash IS NULL", p.ID); n != 1 {
		t.Errorf("stored hash is not NULL after recovery")
	}
}

// TestRecoverAndReplaceOnClosedDatabase checks SR-R5, SR-R6 and V-19: a malformed
// entry returns the sentinel before any database call, so it does not depend on
// the database. A well-formed entry returns a database error that is not the
// sentinel, and so does a replacement.
func TestRecoverAndReplaceOnClosedDatabase(t *testing.T) {
	s := openPlayerStore(t)
	createPlayerWithCode(t, s, 1, recoverTestCode)
	if err := s.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	if _, err := s.RecoverPlayer("W0K1Q"); err != ErrRecoveryFailed {
		t.Errorf("malformed entry on closed database: err = %v; want ErrRecoveryFailed", err)
	}
	_, err := s.RecoverPlayer(recoverTestUnknown)
	if err == nil || errors.Is(err, ErrRecoveryFailed) {
		t.Errorf("well-formed entry on closed database: err = %v; want a database error", err)
	}
	if err != nil && strings.Contains(err.Error(), recoverTestUnknown) {
		t.Errorf("database error text contains the entered code")
	}

	_, err = s.ReplaceRecoveryCode(strings.Repeat("0", 32), WithRandomSource(codeOnlySource(recoverTestNew)))
	if err == nil || errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("replace on closed database: err = %v; want a database error", err)
	}
}

// TestRecoverConcurrentWithOneCodeSucceedsOnce checks SR-R5: eight callers
// recover one code at once. Exactly one succeeds and returns the player's ID; the
// others get ErrRecoveryFailed. Half of the callers enter a variant of the code.
func TestRecoverConcurrentWithOneCodeSucceedsOnce(t *testing.T) {
	const callers = 8
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)

	start := make(chan struct{})
	var wg sync.WaitGroup
	ids := make([]string, callers)
	errs := make([]error, callers)
	for i := 0; i < callers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			entry := recoverTestCode
			if i%2 == 1 {
				entry = "wokiqz"
			}
			<-start
			ids[i], errs[i] = s.RecoverPlayer(entry)
		}()
	}
	close(start)
	wg.Wait()

	successes := 0
	for i := range errs {
		switch {
		case errs[i] == nil:
			successes++
			if ids[i] != p.ID {
				t.Errorf("caller %d: id = %q; want %q", i, ids[i], p.ID)
			}
		case errs[i] == ErrRecoveryFailed:
		default:
			t.Errorf("caller %d: err = %v; want nil or ErrRecoveryFailed", i, errs[i])
		}
	}
	if successes != 1 {
		t.Errorf("successes = %d; want exactly 1", successes)
	}
}

// TestReplaceNewCodeWorksAndOldCodeFails checks SR-R6 and D-05: replacement returns
// the new code once, stores its hash in place of the old one, the new code
// recovers the player, and the old code then fails.
func TestReplaceNewCodeWorksAndOldCodeFails(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	code, err := s.ReplaceRecoveryCode(p.ID, WithRandomSource(codeOnlySource(recoverTestNew)))
	if err != nil {
		t.Fatalf("ReplaceRecoveryCode: %v", err)
	}
	if code != recoverTestNew {
		t.Errorf("ReplaceRecoveryCode code = %q; want %q", code, recoverTestNew)
	}
	if h := storedHash(t, s, p.ID); h != recoveryCodeHash(recoverTestNew) {
		t.Errorf("stored hash is not the hash of the new code")
	}
	if _, err := s.RecoverPlayer(recoverTestCode); err != ErrRecoveryFailed {
		t.Errorf("old code after replace: err = %v; want ErrRecoveryFailed", err)
	}
	if id, err := s.RecoverPlayer(recoverTestNew); err != nil || id != p.ID {
		t.Errorf("new code: id %q, err %v; want %q", id, err, p.ID)
	}
}

// TestReplaceAfterRecoverGivesWorkingCode checks SR-R6: a player whose code was
// used gets a new code that works, once.
func TestReplaceAfterRecoverGivesWorkingCode(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	if _, err := s.RecoverPlayer(recoverTestCode); err != nil {
		t.Fatalf("RecoverPlayer: %v", err)
	}
	code, err := s.ReplaceRecoveryCode(p.ID, WithRandomSource(codeOnlySource(recoverTestNew)))
	if err != nil {
		t.Fatalf("ReplaceRecoveryCode after recovery: %v", err)
	}
	if id, err := s.RecoverPlayer(code); err != nil || id != p.ID {
		t.Errorf("new code after recovery: id %q, err %v; want %q", id, err, p.ID)
	}
	if _, err := s.RecoverPlayer(code); err != ErrRecoveryFailed {
		t.Errorf("new code used twice: err = %v; want ErrRecoveryFailed", err)
	}
}

// TestReplaceUnknownPlayerWritesNothing checks SR-R6: an unknown player returns
// ErrPlayerNotFound and the database is unchanged.
func TestReplaceUnknownPlayerWritesNothing(t *testing.T) {
	s := openPlayerStore(t)
	createPlayerWithCode(t, s, 1, recoverTestCode)
	before := tableDump(t, s.db)
	code, err := s.ReplaceRecoveryCode(recoverTestNoID, WithRandomSource(codeOnlySource(recoverTestNew)))
	if !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("unknown player: err = %v; want ErrPlayerNotFound", err)
	}
	if code != "" {
		t.Errorf("unknown player returned code %q", code)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("replace for an unknown player changed the database")
	}
}

// TestReplaceForcedCollisionRedraws checks SR-R4 and SR-R6: a drawn code whose
// hash another player holds is drawn again, and the second draw is stored.
func TestReplaceForcedCollisionRedraws(t *testing.T) {
	s := openPlayerStore(t)
	p1 := createPlayerWithCode(t, s, 1, recoverTestCode)
	createPlayerWithCode(t, s, 2, recoverTestOther)
	src := &scriptedSource{data: joinBytes(codeBytes(recoverTestOther), codeBytes(recoverTestNew))}
	code, err := s.ReplaceRecoveryCode(p1.ID, WithRandomSource(src))
	if err != nil {
		t.Fatalf("ReplaceRecoveryCode: %v", err)
	}
	if code != recoverTestNew {
		t.Errorf("code = %q; want %q (the redraw)", code, recoverTestNew)
	}
	if want := 2 * recoveryCodeLen; src.pos != want {
		t.Errorf("drew %d bytes; want %d (two code draws)", src.pos, want)
	}
	if h := storedHash(t, s, p1.ID); h != recoveryCodeHash(recoverTestNew) {
		t.Errorf("stored hash is not the hash of the redrawn code")
	}
}

// TestReplaceAlwaysCollidingErrorsWithDatabaseUnchanged checks SR-R4: when every
// bounded draw collides, replacement returns errRecoveryDrawsExhausted, returns no
// code, and changes nothing.
func TestReplaceAlwaysCollidingErrorsWithDatabaseUnchanged(t *testing.T) {
	s := openPlayerStore(t)
	// Fill 31 is the alphabet symbol Z, so every draw of this source is ZZZZZZ.
	createPlayerWithCode(t, s, 1, "ZZZZZZ")
	p2 := createPlayerWithCode(t, s, 2, recoverTestOther)
	before := tableDump(t, s.db)

	src := &scriptedSource{fill: 31}
	code, err := s.ReplaceRecoveryCode(p2.ID, WithRandomSource(src))
	if !errors.Is(err, errRecoveryDrawsExhausted) {
		t.Fatalf("err = %v; want errRecoveryDrawsExhausted", err)
	}
	if code != "" {
		t.Errorf("returned code %q on failure", code)
	}
	if want := recoveryDrawAttempts * recoveryCodeLen; src.pos != want {
		t.Errorf("drew %d bytes; want %d (exactly recoveryDrawAttempts code draws)", src.pos, want)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("the failed replacement changed the database")
	}
}

// TestRecoveryDumpHoldsNoPlainCode checks SR-R3 and V-5: after create, recover and
// replace, a dump of every column of every row contains neither the generated
// code nor any entered variant of it.
func TestRecoveryDumpHoldsNoPlainCode(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	forbidden := []string{recoverTestCode, "wokiqz", "W0KlQZ", "WOKIQZ"}
	checkDump := func(stage string) {
		t.Helper()
		dump := tableDump(t, s.db)
		for _, f := range forbidden {
			if strings.Contains(dump, f) {
				t.Errorf("%s: dump contains %q", stage, f)
			}
		}
	}
	checkDump("after create")

	if id, err := s.RecoverPlayer("wokiqz"); err != nil || id != p.ID {
		t.Fatalf("recover: id %q, err %v", id, err)
	}
	checkDump("after recover")

	code, err := s.ReplaceRecoveryCode(p.ID, WithRandomSource(codeOnlySource(recoverTestNew)))
	if err != nil {
		t.Fatalf("replace: %v", err)
	}
	forbidden = append(forbidden, code)
	checkDump("after replace")
}

// TestRecoveryAndReplaceErrorTextsOmitCodes checks SR-X5 and V-19: every error
// path of recover and replace, including the closed-database and read-failure
// paths, returns a text that contains neither the code the store generated nor
// the code the caller entered.
func TestRecoveryAndReplaceErrorTextsOmitCodes(t *testing.T) {
	s := openPlayerStore(t)
	createPlayerWithCode(t, s, 1, recoverTestCode)
	if _, err := s.RecoverPlayer(recoverTestCode); err != nil {
		t.Fatalf("setup recovery: %v", err)
	}
	// Player 2 holds ZZZZZZ, so a source that always draws ZZZZZZ collides.
	createPlayerWithCode(t, s, 2, "ZZZZZZ")
	p3 := createPlayerWithCode(t, s, 3, recoverTestOther)

	closed := openPlayerStore(t)
	if err := closed.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	type failure struct {
		name    string
		err     error
		secrets []string
	}
	var failures []failure
	_, e := s.RecoverPlayer("wokiqz")
	failures = append(failures, failure{"recover used code, lower-case entry", e, []string{recoverTestCode, "wokiqz"}})
	_, e = s.RecoverPlayer("W0K1QU")
	failures = append(failures, failure{"recover malformed entry", e, []string{"W0K1QU"}})
	_, e = closed.RecoverPlayer("W0K1Q")
	failures = append(failures, failure{"recover malformed on closed database", e, []string{"W0K1Q"}})
	_, e = closed.RecoverPlayer("W0KlQZ")
	failures = append(failures, failure{"recover well-formed on closed database", e, []string{recoverTestCode, "W0KlQZ"}})
	_, e = s.ReplaceRecoveryCode(recoverTestNoID, WithRandomSource(codeOnlySource(recoverTestNew)))
	failures = append(failures, failure{"replace unknown player", e, []string{recoverTestNew}})
	_, e = s.ReplaceRecoveryCode(p3.ID, WithRandomSource(&scriptedSource{fill: 31}))
	failures = append(failures, failure{"replace exhausted draws", e, []string{"ZZZZZZ"}})
	_, e = s.ReplaceRecoveryCode(p3.ID, WithRandomSource(&failingReader{data: codeBytes("ABCDEF")[:3], err: io.ErrUnexpectedEOF}))
	failures = append(failures, failure{"replace read failure", e, []string{"ABCDEF"}})
	_, e = closed.ReplaceRecoveryCode(p3.ID, WithRandomSource(codeOnlySource(recoverTestNew)))
	failures = append(failures, failure{"replace on closed database", e, []string{recoverTestNew}})

	for _, f := range failures {
		if f.err == nil {
			t.Errorf("%s: no error", f.name)
			continue
		}
		for _, secret := range f.secrets {
			if strings.Contains(f.err.Error(), secret) {
				t.Errorf("%s: error text contains %q", f.name, secret)
			}
		}
	}
}

// TestRecoveryStoredValuesScanAfterMixedOperations checks V-14 (PF-03) and
// INV-5: after creates, recoveries and replacements, every column of every
// players row has the stored form that the schema and the key lists allow.
func TestRecoveryStoredValuesScanAfterMixedOperations(t *testing.T) {
	s := openPlayerStore(t)
	p1 := createPlayerWithCode(t, s, 1, recoverTestCode)
	p2 := createPlayerWithCode(t, s, 2, recoverTestOther)
	createPlayerWithCode(t, s, 3, "ABCDEF")
	if _, err := s.RecoverPlayer("wokiqz"); err != nil {
		t.Fatalf("recover p1: %v", err)
	}
	if _, err := s.ReplaceRecoveryCode(p2.ID, WithRandomSource(codeOnlySource(recoverTestNew))); err != nil {
		t.Fatalf("replace p2: %v", err)
	}
	if _, err := s.RecoverPlayer(recoverTestNew); err != nil {
		t.Fatalf("recover p2 with new code: %v", err)
	}
	if _, err := s.ReplaceRecoveryCode(p1.ID, WithRandomSource(codeOnlySource("K2M3N4"))); err != nil {
		t.Fatalf("replace p1 after recovery: %v", err)
	}
	if _, _, err := s.CreatePlayer("en", WithClock(recoverTestNow)); err != nil {
		t.Fatalf("CreatePlayer with default source: %v", err)
	}
	if n := checkStoredPlayerRows(t, s.db, recoverTestNow().Unix()); n != 4 {
		t.Errorf("players rows = %d; want 4", n)
	}
}
