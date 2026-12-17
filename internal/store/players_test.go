package store

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"
)

// Player tests (task 02 SR-P1 to SR-P5, SR-R3, SR-R4, SR-S5, SR-X5; V-4, V-5
// collisions, V-6, V-8, V-19 error texts; plan 02 Chunk 10). The random source
// and the clock are scripted by the test where the test needs known draws. The
// tests use only the cryptographic source by default, and no test logs.

// scriptedSource is a random source with an exact byte script: data is returned
// first, and then fill is returned forever. A test uses it to force an ID, a key
// index or a recovery code, or to make every code draw collide.
type scriptedSource struct {
	data []byte
	fill byte
	pos  int
}

func (s *scriptedSource) Read(p []byte) (int, error) {
	for i := range p {
		if s.pos < len(s.data) {
			p[i] = s.data[s.pos]
		} else {
			p[i] = s.fill
		}
		s.pos++
	}
	return len(p), nil
}

// joinBytes concatenates byte slices into one script.
func joinBytes(parts ...[]byte) []byte {
	var out []byte
	for _, p := range parts {
		out = append(out, p...)
	}
	return out
}

// idBytes returns the bytes that a source gives for player number k: k in
// big-endian form in the first four bytes, then zeros. Different k give
// different IDs.
func idBytes(k int) []byte {
	b := make([]byte, playerIDBytes)
	b[0] = byte(k >> 24)
	b[1] = byte(k >> 16)
	b[2] = byte(k >> 8)
	b[3] = byte(k)
	return b
}

// codeBytes returns the six bytes that a source gives for the recovery code
// code. Each byte is the alphabet index of its symbol, so its low five bits
// select that symbol (SR-R1). code must consist of alphabet symbols.
func codeBytes(code string) []byte {
	b := make([]byte, recoveryCodeLen)
	for i := 0; i < recoveryCodeLen; i++ {
		b[i] = byte(strings.IndexByte(recoveryAlphabet, code[i]))
	}
	return b
}

// expectedCodeFor returns the code that the bytes of player number k spell in
// TestPlayerCreateCoversEveryKeyAndKeepsKeysInLists.
func expectedCodeFor(k int) string {
	b := make([]byte, recoveryCodeLen)
	for i := range b {
		b[i] = recoveryAlphabet[(k>>(5*i))&0x1f]
	}
	return string(b)
}

// isLowerHex32 reports whether s is 32 lowercase hexadecimal characters.
func isLowerHex32(s string) bool {
	if len(s) != 32 {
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

// inList reports whether v is an element of list.
func inList(v string, list []string) bool {
	for _, k := range list {
		if k == v {
			return true
		}
	}
	return false
}

// openPlayerStore returns a migrated store on a new database in t.TempDir().
func openPlayerStore(t *testing.T) *Store {
	t.Helper()
	s := openTempDB(t)
	if err := migrate(s.db, embeddedSet(t)); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return s
}

// countRows returns the single integer result of a COUNT query.
func countRows(t *testing.T, db *sql.DB, query string, args ...any) int {
	t.Helper()
	var n int
	if err := db.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

// storedHash returns the recovery_code_hash column of a player, or "" when it
// is NULL.
func storedHash(t *testing.T, s *Store, id string) string {
	t.Helper()
	var h sql.NullString
	if err := s.db.QueryRow("SELECT recovery_code_hash FROM players WHERE id = ?", id).Scan(&h); err != nil {
		t.Fatalf("read recovery_code_hash: %v", err)
	}
	return h.String
}

// mustFind returns the player with the given ID, which must exist.
func mustFind(t *testing.T, s *Store, id string) Player {
	t.Helper()
	p, err := s.FindPlayer(id)
	if err != nil {
		t.Fatalf("FindPlayer: %v", err)
	}
	return p
}

// dumpTable appends every row of one table, in rowid order, to b.
func dumpTable(b *strings.Builder, db *sql.DB, table string) error {
	rows, err := db.Query("SELECT * FROM " + table + " ORDER BY rowid")
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	cols, err := rows.Columns()
	if err != nil {
		return err
	}
	fmt.Fprintf(b, "%s %v\n", table, cols)
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return err
		}
		fmt.Fprintf(b, "%v\n", vals)
	}
	return rows.Err()
}

// tableDump returns every row of every table as text. Two equal dumps mean that
// the database is unchanged (V-5, V-8).
func tableDump(t *testing.T, db *sql.DB) string {
	t.Helper()
	var b strings.Builder
	for _, table := range []string{"levels", "players", "progress"} {
		if err := dumpTable(&b, db, table); err != nil {
			t.Fatalf("dump %s: %v", table, err)
		}
	}
	return b.String()
}

// TestPlayerCreateWithDefaultSourceHasFormats uses the default random source and
// the default clock. It checks the ID format (SR-P1), the key membership (SR-P5),
// the recovery code format (SR-R1), the stored hash (SR-R3), and that CreatedAt
// is the system clock's time in Unix seconds (SR-S5).
func TestPlayerCreateWithDefaultSourceHasFormats(t *testing.T) {
	s := openPlayerStore(t)
	before := time.Now().Unix()
	p, code, err := s.CreatePlayer("")
	after := time.Now().Unix()
	if err != nil {
		t.Fatalf("CreatePlayer: %v", err)
	}
	if !isLowerHex32(p.ID) {
		t.Errorf("ID %q is not 32 lowercase hexadecimal characters", p.ID)
	}
	if p.Language != languageID {
		t.Errorf("Language = %q; want %q for an empty language", p.Language, languageID)
	}
	if !inList(p.Nickname, nicknameKeys) || !inList(p.Avatar, avatarKeys) {
		t.Errorf("keys (%q, %q) are not elements of the key lists", p.Nickname, p.Avatar)
	}
	if p.CreatedAt < before || p.CreatedAt > after {
		t.Errorf("CreatedAt = %d; want a system clock value in [%d, %d]", p.CreatedAt, before, after)
	}
	if c, ok := canonicalRecoveryCode(code); !ok || c != code || len(code) != recoveryCodeLen {
		t.Errorf("returned code %q is not a canonical recovery code", code)
	}
	if got := storedHash(t, s, p.ID); got != recoveryCodeHash(code) {
		t.Errorf("stored recovery_code_hash does not equal the hash of the returned code")
	}
	if got := mustFind(t, s, p.ID); got != p {
		t.Errorf("FindPlayer = %+v; want %+v", got, p)
	}
}

// TestPlayerCreateCoversEveryKeyAndKeepsKeysInLists creates 64 players from a
// script that covers every nickname and avatar key, with distinct
// IDs and codes. It checks that every stored value is an element of its list
// (V-4, SR-P5), that IDs are unique (V-4), that each stored hash is the hash of
// the returned code (SR-R3), and that the script is consumed exactly: 16 bytes
// for the ID, one byte per key and six bytes for the code, per player.
func TestPlayerCreateCoversEveryKeyAndKeepsKeysInLists(t *testing.T) {
	s := openPlayerStore(t)
	const players = 64
	if players < len(nicknameKeys) || players < len(avatarKeys) {
		t.Fatalf("players = %d; want at least the length of each key list (%d, %d)", players, len(nicknameKeys), len(avatarKeys))
	}
	var data []byte
	for k := 0; k < players; k++ {
		data = append(data, idBytes(k)...)
		data = append(data, byte(k%len(nicknameKeys)), byte(k%len(avatarKeys)))
		for i := 0; i < recoveryCodeLen; i++ {
			data = append(data, byte(k>>(5*i))&0x1f)
		}
	}
	src := &scriptedSource{data: data}

	seenID := map[string]bool{}
	seenNick := map[string]bool{}
	seenAvatar := map[string]bool{}
	for k := 0; k < players; k++ {
		p, code, err := s.CreatePlayer("en", WithRandomSource(src))
		if err != nil {
			t.Fatalf("CreatePlayer %d: %v", k, err)
		}
		if !isLowerHex32(p.ID) || seenID[p.ID] {
			t.Errorf("player %d: ID is not a new 32-character lowercase hex value", k)
		}
		seenID[p.ID] = true
		if !inList(p.Nickname, nicknameKeys) || !inList(p.Avatar, avatarKeys) {
			t.Errorf("player %d: keys (%q, %q) are not elements of the lists", k, p.Nickname, p.Avatar)
		}
		seenNick[p.Nickname] = true
		seenAvatar[p.Avatar] = true
		if p.Language != languageEN {
			t.Errorf("player %d: Language = %q; want en", k, p.Language)
		}
		if want := expectedCodeFor(k); code != want {
			t.Errorf("player %d: code = %q; want %q", k, code, want)
		}
		if got := storedHash(t, s, p.ID); got != recoveryCodeHash(code) {
			t.Errorf("player %d: stored hash is not the hash of the returned code", k)
		}
		if got := mustFind(t, s, p.ID); got != p {
			t.Errorf("player %d: FindPlayer = %+v; want %+v", k, got, p)
		}
	}
	for _, key := range nicknameKeys {
		if !seenNick[key] {
			t.Errorf("nickname key %q was never stored", key)
		}
	}
	for _, key := range avatarKeys {
		if !seenAvatar[key] {
			t.Errorf("avatar key %q was never stored", key)
		}
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM players"); n != players {
		t.Errorf("players = %d; want %d", n, players)
	}
	if src.pos != len(data) {
		t.Errorf("source consumed %d bytes; want %d (16 ID, 2 keys, 6 code per player)", src.pos, len(data))
	}
}

// TestPlayerCreatedAtEqualsInjectedClock checks SR-S5 and V-4: the stored
// created_at equals the injected clock's value in Unix seconds, and the
// fractional second is dropped (Level 1 unit).
func TestPlayerCreatedAtEqualsInjectedClock(t *testing.T) {
	s := openPlayerStore(t)
	at := time.Date(2026, time.December, 13, 9, 30, 15, 500000000, time.UTC)
	src := &scriptedSource{data: joinBytes(idBytes(1), []byte{0, 0}, codeBytes("234567"))}
	p, _, err := s.CreatePlayer("id", WithClock(func() time.Time { return at }), WithRandomSource(src))
	if err != nil {
		t.Fatalf("CreatePlayer: %v", err)
	}
	if p.CreatedAt != at.Unix() {
		t.Errorf("CreatedAt = %d; want %d", p.CreatedAt, at.Unix())
	}
	if got := mustFind(t, s, p.ID).CreatedAt; got != at.Unix() {
		t.Errorf("stored CreatedAt = %d; want %d", got, at.Unix())
	}
}

// TestPlayerCreateLanguageRules checks SR-P1 and V-4: empty means id, id and en
// are accepted, and any other value is rejected with nothing written.
func TestPlayerCreateLanguageRules(t *testing.T) {
	s := openPlayerStore(t)
	for _, c := range []struct{ in, want string }{{"", "id"}, {"id", "id"}, {"en", "en"}} {
		p, code, err := s.CreatePlayer(c.in)
		if err != nil {
			t.Fatalf("CreatePlayer(%q): %v", c.in, err)
		}
		if p.Language != c.want {
			t.Errorf("CreatePlayer(%q): Language = %q; want %q", c.in, p.Language, c.want)
		}
		if code == "" {
			t.Errorf("CreatePlayer(%q): no recovery code returned", c.in)
		}
	}
	for _, in := range []string{"fr", "EN", "ID"} {
		before := tableDump(t, s.db)
		if _, _, err := s.CreatePlayer(in); !errors.Is(err, ErrInvalidLanguage) {
			t.Errorf("CreatePlayer(%q): err = %v; want ErrInvalidLanguage", in, err)
		}
		if after := tableDump(t, s.db); after != before {
			t.Errorf("CreatePlayer(%q) changed the database", in)
		}
	}
}

// TestPlayerFindKnownAndUnknown checks SR-P2: find returns the stored profile,
// and an unknown ID returns ErrPlayerNotFound.
func TestPlayerFindKnownAndUnknown(t *testing.T) {
	s := openPlayerStore(t)
	p, _, err := s.CreatePlayer("en")
	if err != nil {
		t.Fatalf("CreatePlayer: %v", err)
	}
	got, err := s.FindPlayer(p.ID)
	if err != nil {
		t.Fatalf("FindPlayer: %v", err)
	}
	if got != p {
		t.Errorf("FindPlayer = %+v; want %+v", got, p)
	}
	if _, err := s.FindPlayer(strings.Repeat("0", 32)); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("FindPlayer(unknown): err = %v; want ErrPlayerNotFound", err)
	}
}

// TestLanguageSetAcceptsIdAndEnOnly checks SR-P3 and V-6: id and en are stored,
// fr and the empty value are rejected with nothing written, and an unknown
// player is not found. The language is checked first, so fr with an unknown
// player returns ErrInvalidLanguage.
func TestLanguageSetAcceptsIdAndEnOnly(t *testing.T) {
	s := openPlayerStore(t)
	p, _, err := s.CreatePlayer("id")
	if err != nil {
		t.Fatalf("CreatePlayer: %v", err)
	}
	for _, lang := range []string{languageEN, languageID} {
		if err := s.SetLanguage(p.ID, lang); err != nil {
			t.Fatalf("SetLanguage(%q): %v", lang, err)
		}
		if got := mustFind(t, s, p.ID).Language; got != lang {
			t.Errorf("Language after SetLanguage(%q) = %q", lang, got)
		}
	}
	// The profile already has id (the loop ends with id). Setting the value it
	// already has matches the row and is accepted, not reported as not found.
	if err := s.SetLanguage(p.ID, languageID); err != nil {
		t.Errorf("SetLanguage to the current value: %v", err)
	}
	before := tableDump(t, s.db)
	for _, lang := range []string{"fr", ""} {
		if err := s.SetLanguage(p.ID, lang); !errors.Is(err, ErrInvalidLanguage) {
			t.Errorf("SetLanguage(%q): err = %v; want ErrInvalidLanguage", lang, err)
		}
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("rejected SetLanguage changed the database")
	}
	unknown := strings.Repeat("0", 32)
	if err := s.SetLanguage(unknown, "en"); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("SetLanguage(unknown, en): err = %v; want ErrPlayerNotFound", err)
	}
	if err := s.SetLanguage(unknown, "fr"); !errors.Is(err, ErrInvalidLanguage) {
		t.Errorf("SetLanguage(unknown, fr): err = %v; want ErrInvalidLanguage (language is checked first)", err)
	}
}

// TestCollisionForcedDrawRedraws checks SR-R4 and V-5: player 2's first code
// equals player 1's, so its hash is taken and the draw repeats; its second code
// is new and is stored.
func TestCollisionForcedDrawRedraws(t *testing.T) {
	s := openPlayerStore(t)
	src1 := &scriptedSource{data: joinBytes(idBytes(1), []byte{0, 0}, codeBytes("A1B2C3"))}
	p1, code1, err := s.CreatePlayer("id", WithRandomSource(src1))
	if err != nil {
		t.Fatalf("player 1: %v", err)
	}
	if code1 != "A1B2C3" {
		t.Fatalf("player 1 code = %q; want A1B2C3", code1)
	}

	src2 := &scriptedSource{data: joinBytes(idBytes(2), []byte{0, 0}, codeBytes("A1B2C3"), codeBytes("234567"))}
	p2, code2, err := s.CreatePlayer("id", WithRandomSource(src2))
	if err != nil {
		t.Fatalf("player 2: %v", err)
	}
	if code2 != "234567" {
		t.Errorf("player 2 code = %q; want 234567 (the redraw)", code2)
	}
	if want := playerIDBytes + 2 + 2*recoveryCodeLen; src2.pos != want {
		t.Errorf("player 2 drew %d bytes; want %d (two code draws)", src2.pos, want)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM players"); n != 2 {
		t.Errorf("players = %d; want 2", n)
	}
	h1, h2 := storedHash(t, s, p1.ID), storedHash(t, s, p2.ID)
	if h1 != recoveryCodeHash(code1) || h2 != recoveryCodeHash(code2) {
		t.Errorf("stored hashes do not match the returned codes")
	}
	if h1 == h2 {
		t.Errorf("stored hashes are equal; want a different code for player 2")
	}
}

// TestCollisionAlwaysCollidingErrorsWithDatabaseUnchanged checks SR-R4 and V-5:
// a source whose codes always collide makes the second create draw exactly
// recoveryDrawAttempts times, return errRecoveryDrawsExhausted with no code,
// and leave every table exactly as it was.
func TestCollisionAlwaysCollidingErrorsWithDatabaseUnchanged(t *testing.T) {
	s := openPlayerStore(t)
	// Fill 31 is the alphabet symbol Z, so every code drawn from this source
	// is ZZZZZZ.
	src1 := &scriptedSource{data: joinBytes(idBytes(1), []byte{0, 0}), fill: 31}
	p1, code1, err := s.CreatePlayer("id", WithRandomSource(src1))
	if err != nil {
		t.Fatalf("player 1: %v", err)
	}
	if code1 != "ZZZZZZ" {
		t.Fatalf("player 1 code = %q; want ZZZZZZ", code1)
	}
	before := tableDump(t, s.db)

	src2 := &scriptedSource{data: joinBytes(idBytes(2), []byte{0, 0}), fill: 31}
	_, code2, err := s.CreatePlayer("id", WithRandomSource(src2))
	if !errors.Is(err, errRecoveryDrawsExhausted) {
		t.Fatalf("player 2: err = %v; want errRecoveryDrawsExhausted", err)
	}
	if code2 != "" {
		t.Errorf("player 2 returned a code %q on failure", code2)
	}
	if want := playerIDBytes + 2 + recoveryDrawAttempts*recoveryCodeLen; src2.pos != want {
		t.Errorf("player 2 drew %d bytes; want %d (exactly recoveryDrawAttempts code draws)", src2.pos, want)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("the failed create changed the database")
	}
	if _, err := s.FindPlayer(p1.ID); err != nil {
		t.Errorf("player 1 is no longer found: %v", err)
	}
}

// TestDeletePlayerRemovesProgressAndKeepsOther checks SR-P4 and V-8: deleting a
// player removes its profile and every progress row, keeps another player and
// all levels, and an unknown or already deleted ID returns ErrPlayerNotFound.
func TestDeletePlayerRemovesProgressAndKeepsOther(t *testing.T) {
	s := openPlayerStore(t)
	p1, _, err := s.CreatePlayer("id")
	if err != nil {
		t.Fatalf("player 1: %v", err)
	}
	p2, _, err := s.CreatePlayer("en")
	if err != nil {
		t.Fatalf("player 2: %v", err)
	}
	mustExecSchema(t, s.db, schemaInsertLevel, "l1", 1, "explorer", 1, []byte{0x00})
	mustExecSchema(t, s.db, schemaInsertLevel, "l2", 1, "builder", 2, []byte{0x01})
	mustExecSchema(t, s.db, schemaInsertProgress, p1.ID, "explorer", "l1", 1, 3, 1, 0)
	mustExecSchema(t, s.db, schemaInsertProgress, p1.ID, "builder", "l2", 1, 2, 0, 0)
	mustExecSchema(t, s.db, schemaInsertProgress, p2.ID, "explorer", "l1", 1, 4, 1, 0)

	if err := s.DeletePlayer(p1.ID); err != nil {
		t.Fatalf("DeletePlayer: %v", err)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM players WHERE id = ?", p1.ID); n != 0 {
		t.Errorf("players rows of deleted player = %d; want 0", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE player_id = ?", p1.ID); n != 0 {
		t.Errorf("progress rows of deleted player = %d; want 0", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE player_id = ?", p2.ID); n != 1 {
		t.Errorf("progress rows of other player = %d; want 1", n)
	}
	if got := mustFind(t, s, p2.ID); got != p2 {
		t.Errorf("other player changed: %+v; want %+v", got, p2)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels"); n != 2 {
		t.Errorf("levels rows = %d; want 2 (deleting a player must not touch levels)", n)
	}
	if _, err := s.FindPlayer(p1.ID); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("FindPlayer(deleted): err = %v; want ErrPlayerNotFound", err)
	}
	if err := s.DeletePlayer(p1.ID); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("DeletePlayer(deleted): err = %v; want ErrPlayerNotFound", err)
	}
	if err := s.DeletePlayer(strings.Repeat("0", 32)); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("DeletePlayer(unknown): err = %v; want ErrPlayerNotFound", err)
	}
}

// TestPlayerErrorTextsOmitPlainCode checks SR-X5 and V-19 (error texts): each
// error path returns an error whose text does not contain the plain code. The
// always-colliding source generates ZZZZZZ, so that code is the one searched
// for. The read-failure paths generate no code.
func TestPlayerErrorTextsOmitPlainCode(t *testing.T) {
	s := openPlayerStore(t)
	const plain = "ZZZZZZ"
	if _, got, err := s.CreatePlayer("id", WithRandomSource(&scriptedSource{data: joinBytes(idBytes(1), []byte{0, 0}), fill: 31})); err != nil || got != plain {
		t.Fatalf("setup player: code %q, err %v; want %q", got, err, plain)
	}
	unknown := strings.Repeat("0", 32)

	_, _, eLang := s.CreatePlayer("fr")
	_, _, eExhausted := s.CreatePlayer("id", WithRandomSource(&scriptedSource{data: joinBytes(idBytes(2), []byte{0, 0}), fill: 31}))
	_, eFind := s.FindPlayer(unknown)
	eSet := s.SetLanguage(unknown, languageEN)
	eDelete := s.DeletePlayer(unknown)
	_, _, eCodeRead := s.CreatePlayer("id", WithRandomSource(&failingReader{data: joinBytes(idBytes(3), []byte{0, 0}), err: io.ErrUnexpectedEOF}))
	_, _, eIDRead := s.CreatePlayer("id", WithRandomSource(&failingReader{err: io.ErrUnexpectedEOF}))

	if !errors.Is(eLang, ErrInvalidLanguage) {
		t.Errorf("invalid language: err = %v; want ErrInvalidLanguage", eLang)
	}
	if !errors.Is(eExhausted, errRecoveryDrawsExhausted) {
		t.Errorf("exhausted draws: err = %v; want errRecoveryDrawsExhausted", eExhausted)
	}
	checks := []struct {
		name string
		err  error
	}{
		{"invalid language", eLang},
		{"exhausted draws", eExhausted},
		{"find unknown", eFind},
		{"set language unknown", eSet},
		{"delete unknown", eDelete},
		{"recovery code read failure", eCodeRead},
		{"player ID read failure", eIDRead},
	}
	for _, c := range checks {
		if c.err == nil {
			t.Errorf("%s: no error", c.name)
			continue
		}
		if strings.Contains(c.err.Error(), plain) {
			t.Errorf("%s: error text contains the plain code", c.name)
		}
	}
}

// TestPlayerNoNicknameOrAvatarOperation checks SR-P3 and V-4: no exported method
// of *Store has a nickname or avatar in its name, so none can set or take one.
func TestPlayerNoNicknameOrAvatarOperation(t *testing.T) {
	typ := reflect.TypeOf(&Store{})
	for i := 0; i < typ.NumMethod(); i++ {
		name := typ.Method(i).Name
		if strings.Contains(name, "Nickname") || strings.Contains(name, "Avatar") {
			t.Errorf("method %s sets or takes a nickname or avatar", name)
		}
	}
}

// TestPlayerKeyListsArePowersOfTwoWithoutRepeats checks SR-P5 and the draw
// method of drawKey: each key list has a power-of-two length, so the mask
// gives no modulo bias, and no key repeats.
func TestPlayerKeyListsArePowersOfTwoWithoutRepeats(t *testing.T) {
	lists := map[string][]string{"nicknameKeys": nicknameKeys, "avatarKeys": avatarKeys}
	for name, list := range lists {
		n := len(list)
		if n == 0 || n&(n-1) != 0 {
			t.Errorf("%s has %d entries; want a power of two", name, n)
		}
		seen := map[string]bool{}
		for _, k := range list {
			if seen[k] {
				t.Errorf("%s repeats %q", name, k)
			}
			seen[k] = true
		}
	}
}
