package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
	"github.com/merizrizal/stepwise/internal/store"
)

const (
	playersCreatePath   = "/api/v1/players"
	playersRecoverPath  = "/api/v1/players/recover"
	playersCreateRoute  = "POST " + playersCreatePath
	playersRecoverRoute = "POST " + playersRecoverPath
)

// The two lines of the recovery endpoint besides the access line.
const (
	playersFailureMessage = "recovery failed"
	playersAlertMessage   = "failed recovery cap reached"
)

// playersFailedBody is the one body of every failed recovery (HR-P2).
const playersFailedBody = `{"error":{"code":"recovery_failed"}}` + "\n"

// playersBlockedBody is the body of every request made while recovery is
// blocked.
const playersBlockedBody = `{"error":{"code":"recovery_blocked"}}` + "\n"

// playersPeer returns the peer address of the n-th client of a test.
func playersPeer(n int) string {
	return fmt.Sprintf("198.51.100.%d:4000", n+1)
}

// playersOpenStore returns a migrated store and a second connection to its
// database file, to read what the store holds.
func playersOpenStore(t *testing.T) (*store.Store, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "stepwise.db")
	st, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := st.Close(); err != nil {
			t.Error(err)
		}
	})
	if err := st.Migrate(); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	return st, db
}

// playersRows returns the number of players in the database.
func playersRows(t *testing.T, db *sql.DB) int {
	t.Helper()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM players").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// playersSeed creates a player whose recovery code is known and is made of
// letters, so that a search of a log for it cannot match a time or a number by
// chance. The six code characters are the alphabet entries from first on.
func playersSeed(t *testing.T, st *store.Store, first byte) (id, code string) {
	t.Helper()
	random := make([]byte, 0, 24)
	for range 16 {
		random = append(random, first)
	}
	random = append(random, 0, 0)
	for n := range byte(6) {
		random = append(random, first+n)
	}
	player, code, err := st.CreatePlayer("", store.WithRandomSource(bytes.NewReader(random)))
	if err != nil {
		t.Fatal(err)
	}
	return player.ID, code
}

// playersPost returns a POST request with a JSON body from the client at peer.
// An empty body gives a request without a body and without a Content-Type.
func playersPost(target, peer, body string) *http.Request {
	req := serverRequest("POST", target, body)
	req.RemoteAddr = peer
	return req
}

// playersCodeBody returns the body of a recovery with code.
func playersCodeBody(t *testing.T, code string) string {
	t.Helper()
	raw, err := json.Marshal(map[string]string{"code": code})
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// playersObject checks the status and the headers of a success and returns its
// body as an object. The body is one JSON value and a newline.
func playersObject(t *testing.T, rec *httptest.ResponseRecorder, status int) map[string]any {
	t.Helper()
	if rec.Code != status {
		t.Fatalf("status %d, want %d, body %q", rec.Code, status, rec.Body.String())
	}
	serverCheckHeaders(t, rec)
	body := rec.Body.String()
	if !strings.HasSuffix(body, "}\n") || strings.Count(body, "\n") != 1 {
		t.Errorf("body %q, want one object and one newline", body)
	}
	var object map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &object); err != nil {
		t.Fatalf("body %q: %v", body, err)
	}
	return object
}

// playersCheckKeys checks the exact member set of an object.
func playersCheckKeys(t *testing.T, object map[string]any, want ...string) {
	t.Helper()
	slices.Sort(want)
	if got := slices.Sorted(maps.Keys(object)); !slices.Equal(got, want) {
		t.Errorf("members %q, want %q", got, want)
	}
}

// playersCheckFailed checks the whole answer of a failed recovery: the status,
// the bytes of the body and the exact header set.
func playersCheckFailed(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if rec.Code != http.StatusNotFound {
		t.Errorf("status %d, want 404", rec.Code)
	}
	if got := rec.Body.String(); got != playersFailedBody {
		t.Errorf("body %q, want %q", got, playersFailedBody)
	}
	want := http.Header{
		"Cache-Control":          {"no-store"},
		"Content-Type":           {"application/json"},
		"X-Content-Type-Options": {"nosniff"},
	}
	if got := rec.Result().Header; !maps.EqualFunc(got, want, slices.Equal[[]string]) {
		t.Errorf("headers %v, want exactly %v", got, want)
	}
}

// playersLines returns the lines of the log that have the message msg.
func playersLines(t *testing.T, logs *bytes.Buffer, msg string) []map[string]any {
	t.Helper()
	var found []map[string]any
	for _, line := range middlewareLines(t, logs) {
		if line["msg"] == msg {
			found = append(found, line)
		}
	}
	return found
}

// playersWatchedBody is a request body that records that it was read.
type playersWatchedBody struct {
	body io.Reader
	read bool
}

func (b *playersWatchedBody) Read(p []byte) (int, error) {
	b.read = true
	return b.body.Read(p)
}

// playersSend sends body to target and reports whether the handler read any of
// it.
func playersSend(h http.Handler, target, peer, contentType, body string) (rec *httptest.ResponseRecorder, read bool) {
	watched := &playersWatchedBody{body: strings.NewReader(body)}
	req := httptest.NewRequest("POST", target, watched)
	req.RemoteAddr = peer
	req.Header.Set("Content-Type", contentType)
	return serverDo(h, req), watched.read
}

// playersOversized is a well-formed body one byte over the cap.
func playersOversized(member string) string {
	frame := len(`{"":""}`) + len(member)
	return `{"` + member + `":"` + strings.Repeat("a", decodeBodyCap+1-frame) + `"}`
}

// playersFailingStore is a store whose creation and recovery fail with err.
type playersFailingStore struct {
	Store
	err error
}

func (s playersFailingStore) CreatePlayer(string, ...store.PlayerOption) (store.Player, string, error) {
	return store.Player{}, "", s.err
}

func (s playersFailingStore) RecoverPlayer(string) (string, error) {
	return "", s.err
}

// HR-P1: the four members of the answer, the stored language, and the returned
// code is the one that recovers the player.
func TestPlayersCreateStoresTheLanguageAndAnswersFourMembers(t *testing.T) {
	cases := []struct {
		name     string
		body     string
		language string
	}{
		{"no body", "", "id"},
		{"empty object", `{}`, "id"},
		{"empty language", `{"language":""}`, "id"},
		{"id", `{"language":"id"}`, "id"},
		{"en", `{"language":"en"}`, "en"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, db := playersOpenStore(t)
			logs := &bytes.Buffer{}
			h := New(Options{Store: st, Logger: applog.New(logs)})

			rec := serverDo(h, playersPost(playersCreatePath, limitsPeer, tc.body))
			object := playersObject(t, rec, http.StatusCreated)
			playersCheckKeys(t, object, "player_id", "nickname", "avatar", "recovery_code")
			id, _ := object["player_id"].(string)
			code, _ := object["recovery_code"].(string)
			if !regexp.MustCompile(`^[0-9a-f]{32}$`).MatchString(id) {
				t.Errorf("player_id %q is not 32 lowercase hexadecimal characters", id)
			}

			player, err := st.FindPlayer(id)
			if err != nil {
				t.Fatal(err)
			}
			if player.Language != tc.language {
				t.Errorf("language %q, want %q", player.Language, tc.language)
			}
			if object["nickname"] != player.Nickname || object["avatar"] != player.Avatar {
				t.Errorf("keys %v and %v, the store holds %q and %q",
					object["nickname"], object["avatar"], player.Nickname, player.Avatar)
			}
			if got := playersRows(t, db); got != 1 {
				t.Errorf("%d players, want 1", got)
			}
			if got, err := st.RecoverPlayer(code); err != nil || got != id {
				t.Errorf("the returned code recovers %q, %v, want %q", got, err, id)
			}
			middlewareCheckRequest(t, middlewareOneLine(t, logs), playersCreateRoute, "POST", http.StatusCreated, "")
			middlewareAbsent(t, logs, id, code)
		})
	}
}

// HR-P1, HR-P7, HR-E5: a refused body writes nothing, and no member for a
// nickname or an avatar is accepted.
func TestPlayersCreateRefusedBodyWritesNothing(t *testing.T) {
	const invalid, language = `{"error":{"code":"invalid_request"}}`, `{"error":{"code":"invalid_language"}}`
	cases := []struct {
		name        string
		contentType string
		body        string
		status      int
		want        string
		calls       []string
	}{
		{"fr", "application/json", `{"language":"fr"}`, 422, language, []string{"CreatePlayer"}},
		{"upper case", "application/json", `{"language":"EN"}`, 422, language, []string{"CreatePlayer"}},
		{"with a space", "application/json", `{"language":" id"}`, 422, language, []string{"CreatePlayer"}},
		{"extra member", "application/json", `{"language":"en","extra":1}`, 400, invalid, nil},
		{"nickname", "application/json", `{"language":"en","nickname":"sunny"}`, 400, invalid, nil},
		{"avatar", "application/json", `{"avatar":"fox"}`, 400, invalid, nil},
		{"nickname and avatar", "application/json", `{"nickname":"free text","avatar":"fox"}`, 400, invalid, nil},
		{"member in another case", "application/json", `{"Language":"en"}`, 400, invalid, nil},
		{"null language", "application/json", `{"language":null}`, 400, invalid, nil},
		{"number", "application/json", `{"language":1}`, 400, invalid, nil},
		{"duplicate", "application/json", `{"language":"en","language":"id"}`, 400, invalid, nil},
		{"array", "application/json", `[]`, 400, invalid, nil},
		{"null", "application/json", `null`, 400, invalid, nil},
		{"not JSON", "application/json", `{`, 400, invalid, nil},
		{"trailing data", "application/json", `{} {}`, 400, invalid, nil},
		{"text", "text/plain", `{}`, 415, `{"error":{"code":"unsupported_media_type"}}`, nil},
		{"too large", "application/json", playersOversized("language"), 413, `{"error":{"code":"request_too_large"}}`, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, db := playersOpenStore(t)
			spy := &authSpy{Store: st, t: t}
			h := New(Options{Store: spy})

			rec, _ := playersSend(h, playersCreatePath, limitsPeer, tc.contentType, tc.body)
			if rec.Code != tc.status {
				t.Errorf("status %d, want %d", rec.Code, tc.status)
			}
			if got, want := rec.Body.String(), tc.want+"\n"; got != want {
				t.Errorf("body %q, want %q", got, want)
			}
			serverCheckHeaders(t, rec)
			if got := playersRows(t, db); got != 0 {
				t.Errorf("%d players, want none", got)
			}
			if !slices.Equal(spy.calls, tc.calls) {
				t.Errorf("store calls %q, want %q", spy.calls, tc.calls)
			}
		})
	}
}

// HR-L9: route or method, the limit of the address, 413, 415, 400, the language.
func TestPlayersCreateOrderOfChecks(t *testing.T) {
	st, db := playersOpenStore(t)
	h := New(Options{
		Store:       st,
		Clock:       limitsNewClock().read,
		LimitConfig: limit.Config{ProfileCreateIP: limitsHourly(5)},
	})
	send := func(contentType, body string, status int, code string) {
		t.Helper()
		rec, _ := playersSend(h, playersCreatePath, limitsPeer, contentType, body)
		serverCheckError(t, rec, status, code)
	}
	// Each of these has two faults, and the earlier one answers. Each uses a
	// token, also the refused ones.
	send("text/plain", playersOversized("language"), 413, "request_too_large")
	send("text/plain", `{`, 415, "unsupported_media_type")
	send("application/json", `{"language":"fr","x":1}`, 400, "invalid_request")
	send("application/json", `{"language":"fr"}`, 422, "invalid_language")
	if rec := serverDo(h, playersPost(playersCreatePath, limitsPeer, `{}`)); rec.Code != http.StatusCreated {
		t.Fatalf("status %d, want 201", rec.Code)
	}

	// The limit is used up: it answers before the body is read.
	rec, read := playersSend(h, playersCreatePath, limitsPeer, "text/plain", playersOversized("language"))
	limitsCheck429(t, rec, `{"error":{"code":"rate_limited","limit":"profile_create_ip"}}`+"\n", "3600")
	if read {
		t.Error("the body of a refused request was read")
	}
	// The method answers before the limit.
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		req := serverRequest(method, playersCreatePath, "")
		req.RemoteAddr = limitsPeer
		serverCheckError(t, serverDo(h, req), http.StatusMethodNotAllowed, "method_not_allowed")
	}
	if got := playersRows(t, db); got != 1 {
		t.Errorf("%d players, want 1", got)
	}
	// Another address has its own allowance.
	if rec := serverDo(h, playersPost(playersCreatePath, "203.0.113.7:1", "")); rec.Code != http.StatusCreated {
		t.Errorf("status %d, want 201", rec.Code)
	}
}

// V-4: a new client with the code gets the ID of the player and nothing else
// (D-20). The code is taken as the store reads it, so lower case works.
func TestPlayersRecoverOnASecondDeviceReturnsTheSameID(t *testing.T) {
	st, _ := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})

	created := playersObject(t, serverDo(h, playersPost(playersCreatePath, playersPeer(1), `{"language":"en"}`)), http.StatusCreated)
	id, _ := created["player_id"].(string)
	code, _ := created["recovery_code"].(string)
	logs.Reset()

	second := httptest.NewRequest("POST", playersRecoverPath, strings.NewReader(playersCodeBody(t, code)))
	second.Header.Set("Content-Type", "application/json; charset=utf-8")
	second.RemoteAddr = playersPeer(2)
	object := playersObject(t, serverDo(h, second), http.StatusOK)
	playersCheckKeys(t, object, "player_id")
	if object["player_id"] != id {
		t.Errorf("player_id %v, want %q", object["player_id"], id)
	}
	middlewareCheckRequest(t, middlewareOneLine(t, logs), playersRecoverRoute, "POST", http.StatusOK, "")
	middlewareAbsent(t, logs, id, code)

	// The code is used up, and the player is still there.
	playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(3), playersCodeBody(t, code))))
	if _, err := st.FindPlayer(id); err != nil {
		t.Error(err)
	}

	seededID, seeded := playersSeed(t, st, 10)
	lower := strings.ToLower(seeded)
	object = playersObject(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(4), playersCodeBody(t, lower))), http.StatusOK)
	if object["player_id"] != seededID {
		t.Errorf("player_id %v, want %q", object["player_id"], seededID)
	}
}

// HR-P2: a used, a replaced, an unknown and a malformed code give one answer,
// and each leaves one failure line that holds nothing of the request.
func TestPlayersRecoverEveryFailureGivesTheSameAnswer(t *testing.T) {
	st, _ := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})

	usedID, used := playersSeed(t, st, 10)
	if _, err := st.RecoverPlayer(used); err != nil {
		t.Fatal(err)
	}
	replacedID, replaced := playersSeed(t, st, 16)
	if _, err := st.ReplaceRecoveryCode(replacedID); err != nil {
		t.Fatal(err)
	}
	pendingID, pending := playersSeed(t, st, 22)

	codes := []struct {
		name string
		code string
	}{
		{"used", used},
		{"replaced", replaced},
		{"unknown", "ZZZZZZ"},
		{"empty", ""},
		{"short", "QRSTV"},
		{"long", "QRSTVWX"},
		{"letter outside the alphabet", "QRSTVU"},
		{"punctuation", "QRS-TV"},
		{"pending code after a space", " " + pending},
		{"pending code before a space", pending + " "},
		{"not ASCII", "QRSTÉ"},
		{"very long", strings.Repeat("Q", 4000)},
	}
	var first *httptest.ResponseRecorder
	for n, tc := range codes {
		t.Run(tc.name, func(t *testing.T) {
			logs.Reset()
			rec := serverDo(h, playersPost(playersRecoverPath, playersPeer(n), playersCodeBody(t, tc.code)))
			playersCheckFailed(t, rec)
			if first == nil {
				first = rec
			} else if rec.Code != first.Code || rec.Body.String() != first.Body.String() ||
				!maps.EqualFunc(rec.Result().Header, first.Result().Header, slices.Equal[[]string]) {
				t.Errorf("answer %d %v %q differs from the first one", rec.Code, rec.Result().Header, rec.Body.String())
			}

			lines := middlewareLines(t, logs)
			if len(lines) != 2 {
				t.Fatalf("%d log lines, want the failure and the access line: %q", len(lines), logs.String())
			}
			if lines[0]["msg"] != playersFailureMessage || lines[0]["level"] != "INFO" {
				t.Errorf("line %v is not the failure line", lines[0])
			}
			playersCheckKeys(t, lines[0], "level", "msg", "time")
			middlewareCheckRequest(t, lines[1], playersRecoverRoute, "POST", http.StatusNotFound, "")
			middlewareAbsent(t, logs, usedID, replacedID, pendingID, used, replaced, pending, "ZZZZZZ", "QRS", "198.51.100.")
		})
	}
	// None of the failures used the pending code.
	if got, err := st.RecoverPlayer(pending); err != nil || got != pendingID {
		t.Errorf("the pending code recovers %q, %v, want %q", got, err, pendingID)
	}
}

// HR-P2: of two recoveries with one code at the same time, one succeeds.
func TestPlayersRecoverTwoConcurrentRequestsSucceedOnce(t *testing.T) {
	st, _ := playersOpenStore(t)
	h := New(Options{Store: st})
	for round := range 20 {
		player, code, err := st.CreatePlayer("")
		if err != nil {
			t.Fatal(err)
		}
		body := playersCodeBody(t, code)
		var answers [2]*httptest.ResponseRecorder
		start := make(chan struct{})
		var wg sync.WaitGroup
		for n := range answers {
			req := playersPost(playersRecoverPath, playersPeer(round+n), body)
			wg.Go(func() {
				<-start
				answers[n] = serverDo(h, req)
			})
		}
		close(start)
		wg.Wait()

		winner, loser := answers[0], answers[1]
		if winner.Code != http.StatusOK {
			winner, loser = loser, winner
		}
		if object := playersObject(t, winner, http.StatusOK); object["player_id"] != player.ID {
			t.Errorf("round %d: player_id %v, want %q", round, object["player_id"], player.ID)
		}
		playersCheckFailed(t, loser)
	}
}

// HR-R8, HR-L9: a body that is refused uses the allowance of the address and is
// not a failed attempt. With a threshold of one, a counted one would block.
func TestPlayersRecoverRefusedBodyUsesTheAllowanceAndIsNoFailedAttempt(t *testing.T) {
	st, _ := playersOpenStore(t)
	id, code := playersSeed(t, st, 10)
	spy := &authSpy{Store: st, t: t}
	logs := &bytes.Buffer{}
	cases := []struct {
		contentType string
		body        string
		status      int
		code        string
	}{
		{"application/json", playersOversized("code"), 413, "request_too_large"},
		{"text/plain", playersCodeBody(t, code), 415, "unsupported_media_type"},
		{"application/json", `{`, 400, "invalid_request"},
		{"application/json", ``, 400, "invalid_request"},
		{"application/json", `{}`, 400, "invalid_request"},
		{"application/json", `{"code":null}`, 400, "invalid_request"},
		{"application/json", `{"code":123456}`, 400, "invalid_request"},
		{"application/json", `{"code":["ABCDEF"]}`, 400, "invalid_request"},
		{"application/json", `{"code":"ZZZZZZ","code":"ZZZZZZ"}`, 400, "invalid_request"},
		{"application/json", `{"code":"ZZZZZZ","extra":1}`, 400, "invalid_request"},
		{"application/json", `{"Code":"ZZZZZZ"}`, 400, "invalid_request"},
	}
	h := New(Options{
		Store:       spy,
		Logger:      applog.New(logs),
		Clock:       limitsNewClock().read,
		LimitConfig: limit.Config{RecoveryIP: limitsHourly(len(cases))},
		CapConfig:   limit.CapConfig{Threshold: 1},
	})
	for _, tc := range cases {
		rec, _ := playersSend(h, playersRecoverPath, playersPeer(1), tc.contentType, tc.body)
		serverCheckError(t, rec, tc.status, tc.code)
	}
	rec, _ := playersSend(h, playersRecoverPath, playersPeer(1), "application/json", playersCodeBody(t, code))
	limitsCheck429(t, rec, `{"error":{"code":"rate_limited","limit":"recovery_ip"}}`+"\n", "3600")
	if len(spy.calls) != 0 {
		t.Errorf("store calls %q, want none", spy.calls)
	}

	object := playersObject(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(2), playersCodeBody(t, code))), http.StatusOK)
	if object["player_id"] != id {
		t.Errorf("player_id %v, want %q", object["player_id"], id)
	}
	for _, msg := range []string{playersFailureMessage, playersAlertMessage} {
		if lines := playersLines(t, logs, msg); len(lines) != 0 {
			t.Errorf("%d lines %q, want none", len(lines), msg)
		}
	}
}

// HR-R8: an empty or malformed code is a failed attempt like any wrong code.
func TestPlayersRecoverEmptyAndMalformedCodesAreFailedAttempts(t *testing.T) {
	st, _ := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs), CapConfig: limit.CapConfig{Threshold: 3}})
	for n, code := range []string{"", "abc", "!!!!!!"} {
		if got := len(playersLines(t, logs, playersAlertMessage)); got != 0 {
			t.Fatalf("%d alert lines before attempt %d", got, n+1)
		}
		playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(n), playersCodeBody(t, code))))
	}
	if got := len(playersLines(t, logs, playersAlertMessage)); got != 1 {
		t.Errorf("%d alert lines, want 1", got)
	}
	rec := serverDo(h, playersPost(playersRecoverPath, playersPeer(9), playersCodeBody(t, "")))
	limitsCheck429(t, rec, playersBlockedBody, "600")
}

// HR-R8: a request that the limit of the address refuses is not a failed
// attempt.
func TestPlayersRecoverRateLimitedRequestIsNoFailedAttempt(t *testing.T) {
	st, _ := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{
		Store:       st,
		Logger:      applog.New(logs),
		Clock:       limitsNewClock().read,
		LimitConfig: limit.Config{RecoveryIP: limitsHourly(2)},
		CapConfig:   limit.CapConfig{Threshold: 3},
	})
	wrong := playersCodeBody(t, "ZZZZZZ")
	for range 2 {
		playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(1), wrong)))
	}
	for range 3 {
		rec := serverDo(h, playersPost(playersRecoverPath, playersPeer(1), wrong))
		limitsCheck429(t, rec, `{"error":{"code":"rate_limited","limit":"recovery_ip"}}`+"\n", "3600")
	}
	if got := len(playersLines(t, logs, playersAlertMessage)); got != 0 {
		t.Fatalf("%d alert lines, want none yet", got)
	}
	// The third counted failure trips.
	playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(2), wrong)))
	if got := len(playersLines(t, logs, playersAlertMessage)); got != 1 {
		t.Errorf("%d alert lines, want 1", got)
	}
}

// playersHeldBody is a request body that is held back: the first read reports
// that the handler asks for the body, and waits for release.
type playersHeldBody struct {
	io.Reader
	asked   func()
	release <-chan struct{}
}

func (b *playersHeldBody) Read(p []byte) (int, error) {
	if b.asked != nil {
		b.asked()
		b.asked = nil
	}
	<-b.release
	return b.Reader.Read(p)
}

// playersGateStore counts the codes that reach the store. When gate is set, it
// is called for each code before the store checks it.
type playersGateStore struct {
	Store
	checked atomic.Int64
	gate    func()
}

func (s *playersGateStore) RecoverPlayer(code string) (string, error) {
	s.checked.Add(1)
	if s.gate != nil {
		s.gate()
	}
	return s.Store.RecoverPlayer(code)
}

// playersHeld sends body from count clients, each with its own address, and
// holds every body back until the handler has asked for all of them. It returns
// the answers.
func playersHeld(h http.Handler, count int, body func(n int) string) []*httptest.ResponseRecorder {
	answers := make([]*httptest.ResponseRecorder, count)
	release := make(chan struct{})
	var asked, done sync.WaitGroup
	asked.Add(count)
	for n := range answers {
		held := &playersHeldBody{Reader: strings.NewReader(body(n)), asked: asked.Done, release: release}
		req := httptest.NewRequest("POST", playersRecoverPath, held)
		req.RemoteAddr = playersPeer(n)
		req.Header.Set("Content-Type", "application/json")
		done.Go(func() { answers[n] = serverDo(h, req) })
	}
	asked.Wait()
	close(release)
	done.Wait()
	return answers
}

// HR-R8, D-06: requests that passed the first check of the block, and whose
// bodies arrive together, do not get more codes checked than the threshold. The
// others are answered like every request in the block.
func TestPlayersRecoverHeldRequestsDoNotPassTheCap(t *testing.T) {
	const threshold, count = 5, 60
	st, _ := playersOpenStore(t)
	gate := &playersGateStore{Store: st}
	logs := &bytes.Buffer{}
	h := New(Options{
		Store:     gate,
		Logger:    applog.New(logs),
		Clock:     limitsNewClock().read,
		CapConfig: limit.CapConfig{Threshold: threshold, Window: 7 * time.Minute, Cooldown: 90 * time.Second},
	})

	failed := 0
	for _, rec := range playersHeld(h, count, func(int) string { return playersCodeBody(t, "ZZZZZZ") }) {
		if rec.Code == http.StatusNotFound {
			playersCheckFailed(t, rec)
			failed++
			continue
		}
		limitsCheck429(t, rec, playersBlockedBody, "90")
	}

	if got := gate.checked.Load(); got != threshold || failed != threshold {
		t.Errorf("%d codes checked and %d failures answered, want %d of both", got, failed, threshold)
	}
	if got := len(playersLines(t, logs, playersAlertMessage)); got != 1 {
		t.Errorf("%d alert lines, want 1", got)
	}
	if got := len(playersLines(t, logs, playersFailureMessage)); got != threshold {
		t.Errorf("%d failure lines, want %d", got, threshold)
	}
}

// HR-R8: a trip while the body arrives keeps the code: it is not checked, and it
// works after the block.
func TestPlayersRecoverTripBeforeTheCheckKeepsTheCode(t *testing.T) {
	st, _ := playersOpenStore(t)
	id, code := playersSeed(t, st, 10)
	gate := &playersGateStore{Store: st}
	clock := limitsNewClock()
	opts := Options{
		Store:     gate,
		Clock:     clock.read,
		CapConfig: limit.CapConfig{Threshold: 1, Window: 7 * time.Minute, Cooldown: 90 * time.Second},
	}
	opts.limits = limitsNew(opts)
	h := New(opts)
	right := playersCodeBody(t, code)

	release := make(chan struct{})
	held := &playersHeldBody{Reader: strings.NewReader(right), release: release, asked: func() {
		// The request is past the first check of the block. The body of this one
		// is still on its way, and holds up no other request.
		playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(1), playersCodeBody(t, "ZZZZZZ"))))
		clock.advance(30 * time.Second)
		close(release)
	}}
	req := httptest.NewRequest("POST", playersRecoverPath, held)
	req.RemoteAddr = playersPeer(0)
	req.Header.Set("Content-Type", "application/json")
	limitsCheck429(t, serverDo(h, req), playersBlockedBody, "60")
	if got := gate.checked.Load(); got != 1 {
		t.Errorf("%d codes checked, want 1", got)
	}

	clock.advance(time.Minute)
	rec := serverDo(h, playersPost(playersRecoverPath, playersPeer(0), right))
	if object := playersObject(t, rec, http.StatusOK); object["player_id"] != id {
		t.Errorf("player_id %v, want %q", object["player_id"], id)
	}
}

// D-10: with the default numbers a class of 30 that recovers at the same moment
// is in the store at the same time. No check waits for another one.
func TestPlayersRecoverClassIsCheckedSideBySide(t *testing.T) {
	const class = 30
	st, _ := playersOpenStore(t)
	var arrived atomic.Int64
	all := make(chan struct{})
	open := sync.OnceFunc(func() { close(all) })
	gate := &playersGateStore{Store: st, gate: func() {
		if arrived.Add(1) == class {
			open()
		}
		select {
		case <-all:
		case <-time.After(10 * time.Second):
			t.Error("a check waits for another one")
			open()
		}
	}}
	h := New(Options{Store: gate, Clock: limitsNewClock().read})
	bodies := make([]string, class)
	for n := range bodies {
		_, code, err := st.CreatePlayer("")
		if err != nil {
			t.Fatal(err)
		}
		bodies[n] = playersCodeBody(t, code)
	}

	for _, rec := range playersHeld(h, class, func(n int) string { return bodies[n] }) {
		playersObject(t, rec, http.StatusOK)
	}
}

// playersStuckStore holds every check of a code until free is closed, like a
// database that is locked, and answers that the code is right.
type playersStuckStore struct {
	Store
	checked atomic.Int64
	free    chan struct{}
}

func (s *playersStuckStore) RecoverPlayer(string) (string, error) {
	s.checked.Add(1)
	<-s.free
	return "0123456789abcdef0123456789abcdef", nil
}

// HR-R8: next to the cap a recovery waits for the check before it, but not when
// its client has left and not for longer than 5 s, the time that the contract
// gives. Its code does not reach the store.
func TestPlayersRecoverWaitForATurnEnds(t *testing.T) {
	for _, tc := range []struct {
		name  string
		leave time.Duration // 0 when the client stays
		want  time.Duration
	}{
		{"the client stays", 0, 5 * time.Second},
		{"the client leaves", time.Second, time.Second},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				stuck := &playersStuckStore{free: make(chan struct{})}
				h := New(Options{
					Store:     stuck,
					CapConfig: limit.CapConfig{Threshold: 1, Window: 7 * time.Minute, Cooldown: 90 * time.Second},
				})
				body := playersCodeBody(t, "ZZZZZZ")
				first := make(chan *httptest.ResponseRecorder, 1)
				go func() { first <- serverDo(h, playersPost(playersRecoverPath, playersPeer(0), body)) }()
				synctest.Wait()

				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				if tc.leave > 0 {
					time.AfterFunc(tc.leave, cancel)
				}
				begin := time.Now()
				rec := serverDo(h, playersPost(playersRecoverPath, playersPeer(1), body).WithContext(ctx))
				if got := time.Since(begin); got != tc.want {
					t.Errorf("the wait took %v, want %v", got, tc.want)
				}
				serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
				if got := stuck.checked.Load(); got != 1 {
					t.Errorf("%d codes reached the store, want 1", got)
				}

				close(stuck.free)
				playersObject(t, <-first, http.StatusOK)
				playersObject(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(1), body)), http.StatusOK)
			})
		})
	}
}

// HR-R8, HR-R10: the cap trips through the route with one alert line. While it
// blocks, every client gets one answer before its body is read, no code is
// checked or used, and no token is taken. The block ends at its fixed time.
func TestPlayersRecoverBlockedCapDecidesBeforeTheBodyAndKeepsTheCode(t *testing.T) {
	st, _ := playersOpenStore(t)
	id, code := playersSeed(t, st, 10)
	spy := &authSpy{Store: st, t: t}
	logs := &bytes.Buffer{}
	clock := limitsNewClock()
	h := New(Options{
		Store:       spy,
		Logger:      applog.New(logs),
		Clock:       clock.read,
		LimitConfig: limit.Config{RecoveryIP: limitsHourly(4)},
		CapConfig:   limit.CapConfig{Threshold: 3, Window: 7 * time.Minute, Cooldown: 90 * time.Second},
	})
	right, wrong := playersCodeBody(t, code), playersCodeBody(t, "ZZZZZZ")
	const peer = "192.0.2.1:1234"

	for n := range 3 {
		rec, read := playersSend(h, playersRecoverPath, peer, "application/json", wrong)
		playersCheckFailed(t, rec)
		if !read {
			t.Fatal("the body of an admitted request was not read")
		}
		want := 0
		if n == 2 {
			want = 1
		}
		if got := len(playersLines(t, logs, playersAlertMessage)); got != want {
			t.Fatalf("%d alert lines after %d failures, want %d", got, n+1, want)
		}
	}
	spy.calls = nil

	blocked := func(retryAfter string) {
		t.Helper()
		var first *httptest.ResponseRecorder
		for _, request := range []struct{ peer, contentType, body string }{
			{peer, "application/json", right},
			{peer, "application/json", wrong},
			{"203.0.113.5:1", "application/json", right},
			{"[2001:db8::1]:1", "application/json", `{`},
			{"203.0.113.6:1", "text/plain", right},
			{"203.0.113.7:1", "application/json", playersOversized("code")},
			{"not-an-address", "application/json", `{"code":1}`},
		} {
			rec, read := playersSend(h, playersRecoverPath, request.peer, request.contentType, request.body)
			limitsCheck429(t, rec, playersBlockedBody, retryAfter)
			if read {
				t.Errorf("%s: the body of a blocked request was read", request.peer)
			}
			if first == nil {
				first = rec
			} else if rec.Body.String() != first.Body.String() ||
				!maps.EqualFunc(rec.Result().Header, first.Result().Header, slices.Equal[[]string]) {
				t.Errorf("%s: answer %v %q differs from the first one", request.peer, rec.Result().Header, rec.Body.String())
			}
		}
		// The method answers before the block.
		serverCheckError(t, serverDo(h, serverRequest("GET", playersRecoverPath, "")),
			http.StatusMethodNotAllowed, "method_not_allowed")
	}
	blocked("90")
	clock.advance(45 * time.Second)
	blocked("45")
	clock.advance(44 * time.Second)
	blocked("1")
	if len(spy.calls) != 0 {
		t.Errorf("store calls while blocked: %q", spy.calls)
	}

	// The requests of the block did not extend it, and took no token: peer has
	// one token left of four.
	clock.advance(time.Second)
	rec, _ := playersSend(h, playersRecoverPath, peer, "application/json", right)
	if object := playersObject(t, rec, http.StatusOK); object["player_id"] != id {
		t.Errorf("player_id %v, want %q", object["player_id"], id)
	}
	rec, _ = playersSend(h, playersRecoverPath, peer, "application/json", right)
	limitsCheck429(t, rec, `{"error":{"code":"rate_limited","limit":"recovery_ip"}}`+"\n", "3510")

	alerts := playersLines(t, logs, playersAlertMessage)
	if len(alerts) != 1 {
		t.Fatalf("%d alert lines, want 1", len(alerts))
	}
	want := map[string]any{
		"level":            "ERROR",
		"msg":              playersAlertMessage,
		"count":            float64(3),
		"threshold":        float64(3),
		"window_seconds":   float64(420),
		"cooldown_seconds": float64(90),
		"time":             alerts[0]["time"],
	}
	if !maps.Equal(alerts[0], want) {
		t.Errorf("alert line %v, want %v", alerts[0], want)
	}
	if got := len(playersLines(t, logs, playersFailureMessage)); got != 3 {
		t.Errorf("%d failure lines, want 3", got)
	}
	middlewareAbsent(t, logs, id, code, "ZZZZZZ", "192.0.2.1", "203.0.113.", "2001:db8")
}

// HR-L9: route or method, the block, the limit of the address, 413, 415, 400,
// then the store.
func TestPlayersRecoverOrderOfChecks(t *testing.T) {
	st, _ := playersOpenStore(t)
	h := New(Options{
		Store:       st,
		Clock:       limitsNewClock().read,
		LimitConfig: limit.Config{RecoveryIP: limitsHourly(3)},
		CapConfig:   limit.CapConfig{Threshold: 1},
	})
	oversized := playersOversized("code")
	// Each of these has two faults, and the earlier one answers.
	for _, tc := range []struct {
		contentType string
		body        string
		status      int
		code        string
	}{
		{"text/plain", oversized, 413, "request_too_large"},
		{"text/plain", `{`, 415, "unsupported_media_type"},
		{"application/json", `{"code":"","x":1}`, 400, "invalid_request"},
	} {
		rec, _ := playersSend(h, playersRecoverPath, playersPeer(1), tc.contentType, tc.body)
		serverCheckError(t, rec, tc.status, tc.code)
	}
	// The limit is used up: it answers before the body is read.
	rec, read := playersSend(h, playersRecoverPath, playersPeer(1), "text/plain", oversized)
	limitsCheck429(t, rec, `{"error":{"code":"rate_limited","limit":"recovery_ip"}}`+"\n", "3600")
	if read {
		t.Error("the body of a rate-limited request was read")
	}

	playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(2), playersCodeBody(t, "ZZZZZZ"))))
	// The block answers before the used-up limit and before the body checks.
	rec, read = playersSend(h, playersRecoverPath, playersPeer(1), "text/plain", oversized)
	limitsCheck429(t, rec, playersBlockedBody, "600")
	if read {
		t.Error("the body of a blocked request was read")
	}
}

// HR-E7, HR-G3: another failure of the store is a 500 without detail, and it is
// not a failed attempt.
func TestPlayersCreateAndRecoverStoreFailureIsAnInternalError(t *testing.T) {
	st, _ := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{
		Store:     playersFailingStore{Store: st, err: errors.New("marker-of-the-store-error")},
		Logger:    applog.New(logs),
		CapConfig: limit.CapConfig{Threshold: 1},
	})
	for _, tc := range []struct{ route, path, body string }{
		{playersCreateRoute, playersCreatePath, `{}`},
		{playersRecoverRoute, playersRecoverPath, `{"code":"ZZZZZZ"}`},
		{playersRecoverRoute, playersRecoverPath, `{"code":"ZZZZZZ"}`},
	} {
		logs.Reset()
		rec := serverDo(h, playersPost(tc.path, limitsPeer, tc.body))
		serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
		middlewareCheckRequest(t, middlewareOneLine(t, logs), tc.route, "POST", http.StatusInternalServerError, "")
		middlewareAbsent(t, logs, "marker-of-the-store-error", "ZZZZZZ")
	}
}

// Without a store both routes answer 500 and do not panic.
func TestPlayersCreateAndRecoverWithoutAStoreAreInternalErrors(t *testing.T) {
	for _, tc := range []struct {
		name  string
		store Store
	}{
		{"no store", nil},
		{"nil *store.Store", (*store.Store)(nil)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			logs := &bytes.Buffer{}
			h := New(Options{Store: tc.store, Logger: applog.New(logs)})
			for _, request := range []struct{ route, path, body string }{
				{playersCreateRoute, playersCreatePath, `{}`},
				{playersRecoverRoute, playersRecoverPath, `{"code":"ZZZZZZ"}`},
			} {
				logs.Reset()
				rec := serverDo(h, playersPost(request.path, limitsPeer, request.body))
				serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
				middlewareCheckRequest(t, middlewareOneLine(t, logs), request.route, "POST", http.StatusInternalServerError, "")
			}
		})
	}
}

// The two paths of the profile of the caller.
const (
	playersMePath   = "/api/v1/players/me"
	playersCodePath = "/api/v1/players/me/recovery-code"
)

// playersTreeDir is a level tree with one level in each pathway, which the
// import tests of the store read too.
const playersTreeDir = "../levelset/testdata/trees/valid"

// playersMeRoute is one of the four routes of the profile of the caller, with a
// body that it accepts, the status of its success and the store call that it
// makes after authentication.
type playersMeRoute struct {
	method string
	path   string
	body   string
	status int
	call   string
}

var playersMeRoutes = []playersMeRoute{
	{"POST", playersCodePath, "", http.StatusOK, "ReplaceRecoveryCode"},
	{"GET", playersMePath, "", http.StatusOK, "FindPlayer"},
	{"PATCH", playersMePath, `{"language":"en"}`, http.StatusOK, "SetLanguage"},
	{"DELETE", playersMePath, "", http.StatusNoContent, "DeletePlayer"},
}

func (r playersMeRoute) pattern() string { return r.method + " " + r.path }

// playersBearer returns a request of the player with id. An empty body gives a
// request without a body and without a Content-Type.
func playersBearer(method, target, id, body string) *http.Request {
	req := serverRequest(method, target, body)
	req.Header.Set("Authorization", "Bearer "+id)
	return req
}

// playersTag returns the log tag of the player with id.
func playersTag(t *testing.T, id string) string {
	t.Helper()
	tag, err := applog.Tag(id)
	if err != nil {
		t.Fatal(err)
	}
	return tag
}

// playersStored is the stored row of a player, without its ID.
type playersStored struct {
	nickname, avatar, hash, language string
	createdAt                        int64
}

// playersReadRow reads the row of the player with id from the database.
func playersReadRow(t *testing.T, db *sql.DB, id string) playersStored {
	t.Helper()
	var row playersStored
	err := db.QueryRow("SELECT nickname, avatar, recovery_code_hash, language, created_at FROM players WHERE id = ?", id).
		Scan(&row.nickname, &row.avatar, &row.hash, &row.language, &row.createdAt)
	if err != nil {
		t.Fatal(err)
	}
	return row
}

// playersRowsHolding returns, for each table of the database that has any, the
// number of its rows that hold value in some column.
func playersRowsHolding(t *testing.T, db *sql.DB, value string) map[string]int {
	t.Helper()
	// query calls scan for each row of a statement.
	query := func(statement string, scan func(*sql.Rows) error) {
		t.Helper()
		rows, err := db.Query(statement)
		if err != nil {
			t.Fatal(err)
		}
		defer func() {
			if err := rows.Close(); err != nil {
				t.Error(err)
			}
		}()
		for rows.Next() {
			if err := scan(rows); err != nil {
				t.Fatal(err)
			}
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
	}
	var tables []string
	query("SELECT name FROM sqlite_master WHERE type = 'table'", func(rows *sql.Rows) error {
		var name string
		err := rows.Scan(&name)
		tables = append(tables, name)
		return err
	})
	found := map[string]int{}
	for _, table := range tables {
		query(`SELECT * FROM "`+table+`"`, func(rows *sql.Rows) error {
			columns, err := rows.Columns()
			if err != nil {
				return err
			}
			values := make([]any, len(columns))
			targets := make([]any, len(columns))
			for n := range values {
				targets[n] = &values[n]
			}
			if err := rows.Scan(targets...); err != nil {
				return err
			}
			holds := func(v any) bool {
				if raw, ok := v.([]byte); ok {
					return string(raw) == value
				}
				return v == value
			}
			if slices.ContainsFunc(values, holds) {
				found[table]++
			}
			return nil
		})
	}
	return found
}

// playersSeedProgress saves one result in each pathway for the player with id,
// in the levels of playersTreeDir.
func playersSeedProgress(t *testing.T, st *store.Store, id string) {
	t.Helper()
	for _, level := range []string{"explorer-straight-run", "builder-straight-run"} {
		if err := st.SaveResult(id, level, 1, 5, false); err != nil {
			t.Fatal(err)
		}
	}
}

// playersCheckNoContent checks the whole answer of a deletion: the status, no
// body and the exact header set, which has no Content-Type.
func playersCheckNoContent(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if rec.Code != http.StatusNoContent {
		t.Errorf("status %d, want 204, body %q", rec.Code, rec.Body.String())
	}
	if rec.Body.Len() != 0 {
		t.Errorf("body %q, want none", rec.Body.String())
	}
	want := http.Header{
		"Cache-Control":          {"no-store"},
		"X-Content-Type-Options": {"nosniff"},
	}
	if got := rec.Result().Header; !maps.EqualFunc(got, want, slices.Equal[[]string]) {
		t.Errorf("headers %v, want exactly %v", got, want)
	}
}

// playersPatchedThenGoneStore deletes the player right after a change of its
// language, so that the read of the answer finds nobody (HR-A5).
type playersPatchedThenGoneStore struct{ Store }

func (s playersPatchedThenGoneStore) SetLanguage(id, language string) error {
	if err := s.Store.SetLanguage(id, language); err != nil {
		return err
	}
	return s.DeletePlayer(id)
}

// playersGatedStore holds each request after its lookup until all of them have
// made theirs, so that each is authenticated before any of them writes. It
// counts the deletions that reach the store.
type playersGatedStore struct {
	Store
	looked  *sync.WaitGroup
	deletes *atomic.Int32
}

func (s playersGatedStore) FindPlayer(id string) (store.Player, error) {
	player, err := s.Store.FindPlayer(id)
	s.looked.Done()
	s.looked.Wait()
	return player, err
}

func (s playersGatedStore) DeletePlayer(id string) error {
	s.deletes.Add(1)
	return s.Store.DeletePlayer(id)
}

// playersLaterFailingStore answers the lookup of authentication and fails every
// call after it with err. With writes set, the writes go through and only the
// later lookups fail.
type playersLaterFailingStore struct {
	Store
	err     error
	lookups *int
	writes  bool
}

func (s playersLaterFailingStore) FindPlayer(id string) (store.Player, error) {
	*s.lookups++
	if *s.lookups > 1 {
		return store.Player{}, s.err
	}
	return s.Store.FindPlayer(id)
}

func (s playersLaterFailingStore) ReplaceRecoveryCode(id string, opts ...store.PlayerOption) (string, error) {
	if s.writes {
		return s.Store.ReplaceRecoveryCode(id, opts...)
	}
	return "", s.err
}

func (s playersLaterFailingStore) SetLanguage(id, language string) error {
	if s.writes {
		return s.Store.SetLanguage(id, language)
	}
	return s.err
}

func (s playersLaterFailingStore) DeletePlayer(id string) error {
	if s.writes {
		return s.Store.DeletePlayer(id)
	}
	return s.err
}

// HR-P3, D-05: after a replacement the old code fails as any refused code does
// and the new one recovers the player. A code that was used up is replaced too.
func TestPlayersRecoveryCodeReplacementStopsTheOldCode(t *testing.T) {
	st, db := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})
	id, old := playersSeed(t, st, 10)
	before := playersReadRow(t, db, id)

	replace := func() string {
		t.Helper()
		logs.Reset()
		object := playersObject(t, serverDo(h, playersBearer("POST", playersCodePath, id, "")), http.StatusOK)
		playersCheckKeys(t, object, "recovery_code")
		code, _ := object["recovery_code"].(string)
		if len(code) != len(old) {
			t.Fatalf("recovery_code %q, want %d characters", code, len(old))
		}
		middlewareCheckRequest(t, middlewareOneLine(t, logs),
			"POST "+playersCodePath, "POST", http.StatusOK, playersTag(t, id))
		middlewareAbsent(t, logs, id, old, code)
		return code
	}
	recovery := func(peer int, code string) *httptest.ResponseRecorder {
		t.Helper()
		return serverDo(h, playersPost(playersRecoverPath, playersPeer(peer), playersCodeBody(t, code)))
	}

	first := replace()
	after := playersReadRow(t, db, id)
	if after.hash == before.hash {
		t.Error("the stored hash did not change")
	}
	before.hash = after.hash
	if after != before {
		t.Errorf("row %+v, want only the hash changed from %+v", after, before)
	}
	playersCheckFailed(t, recovery(1, old))
	if object := playersObject(t, recovery(2, first), http.StatusOK); object["player_id"] != id {
		t.Errorf("player_id %v, want %q", object["player_id"], id)
	}

	second := replace()
	playersCheckFailed(t, recovery(3, first))
	if object := playersObject(t, recovery(4, second), http.StatusOK); object["player_id"] != id {
		t.Errorf("player_id %v, want %q", object["player_id"], id)
	}
}

// HR-P4, D-20: the profile object has the nickname, the avatar and the language
// of the caller and nothing else, on the read and on the change. A member added
// to it fails this test.
func TestPlayersProfileAllowlistHasExactlyThreeMembers(t *testing.T) {
	st, db := playersOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})
	id, code := playersSeed(t, st, 10)
	row := playersReadRow(t, db, id)

	for _, tc := range []struct{ method, body, language string }{
		{"GET", "", "id"},
		{"PATCH", `{"language":"en"}`, "en"},
		{"GET", "", "en"},
	} {
		logs.Reset()
		rec := serverDo(h, playersBearer(tc.method, playersMePath, id, tc.body))
		playersCheckKeys(t, playersObject(t, rec, http.StatusOK), "nickname", "avatar", "language")
		want := fmt.Sprintf(`{"nickname":%q,"avatar":%q,"language":%q}`+"\n", row.nickname, row.avatar, tc.language)
		if got := rec.Body.String(); got != want {
			t.Errorf("%s: body %q, want %q", tc.method, got, want)
		}
		middlewareCheckRequest(t, middlewareOneLine(t, logs),
			tc.method+" "+playersMePath, tc.method, http.StatusOK, playersTag(t, id))
		middlewareAbsent(t, logs, id, code, row.hash)
	}
	authCheckUnauthorized(t, serverDo(h, playersBearer("GET", playersMePath, authUnknownID, "")))
}

// HR-P5, D-11: a change sets the language of the caller and nothing else, and
// its answer is what the next read gives.
func TestPlayersPatchChangesOnlyTheLanguage(t *testing.T) {
	st, db := playersOpenStore(t)
	h := New(Options{Store: st})
	id, _ := playersSeed(t, st, 10)
	other, _ := playersSeed(t, st, 16)
	want, untouched := playersReadRow(t, db, id), playersReadRow(t, db, other)

	// The second change sets the language that the player already has.
	for _, language := range []string{"en", "en", "id"} {
		patched := serverDo(h, playersBearer("PATCH", playersMePath, id, `{"language":"`+language+`"}`))
		if object := playersObject(t, patched, http.StatusOK); object["language"] != language {
			t.Errorf("language %v, want %q", object["language"], language)
		}
		read := serverDo(h, playersBearer("GET", playersMePath, id, ""))
		playersObject(t, read, http.StatusOK)
		if patched.Body.String() != read.Body.String() {
			t.Errorf("the change answers %q and the next read %q", patched.Body.String(), read.Body.String())
		}
		want.language = language
		if got := playersReadRow(t, db, id); got != want {
			t.Errorf("row %+v, want %+v", got, want)
		}
		if got := playersReadRow(t, db, other); got != untouched {
			t.Errorf("row of another player %+v, want %+v", got, untouched)
		}
	}
}

// HR-P5, HR-P7, HR-E5: a refused change changes nothing. No member for a
// nickname or an avatar is accepted, also beside a valid language.
func TestPlayersPatchRefusedBodyChangesNothing(t *testing.T) {
	const invalid = `{"error":{"code":"invalid_request"}}`
	const language = `{"error":{"code":"invalid_language"}}`
	refused := []string{"FindPlayer"}
	valued := []string{"FindPlayer", "SetLanguage"}
	cases := []struct {
		name        string
		contentType string
		body        string
		status      int
		want        string
		calls       []string
	}{
		{"nickname", "application/json", `{"language":"en","nickname":"sunny"}`, 400, invalid, refused},
		{"nickname alone", "application/json", `{"nickname":"free text"}`, 400, invalid, refused},
		{"avatar", "application/json", `{"language":"en","avatar":"fox"}`, 400, invalid, refused},
		{"extra member", "application/json", `{"language":"en","extra":1}`, 400, invalid, refused},
		{"member in another case", "application/json", `{"Language":"en"}`, 400, invalid, refused},
		{"no body", "application/json", "", 400, invalid, refused},
		{"empty object", "application/json", `{}`, 400, invalid, refused},
		{"null language", "application/json", `{"language":null}`, 400, invalid, refused},
		{"number", "application/json", `{"language":1}`, 400, invalid, refused},
		{"duplicate", "application/json", `{"language":"en","language":"en"}`, 400, invalid, refused},
		{"array", "application/json", `[]`, 400, invalid, refused},
		{"null", "application/json", `null`, 400, invalid, refused},
		{"not JSON", "application/json", `{`, 400, invalid, refused},
		{"trailing data", "application/json", `{"language":"en"} {}`, 400, invalid, refused},
		{"text", "text/plain", `{"language":"en"}`, 415, `{"error":{"code":"unsupported_media_type"}}`, refused},
		{"too large", "application/json", playersOversized("language"), 413, `{"error":{"code":"request_too_large"}}`, refused},
		{"fr", "application/json", `{"language":"fr"}`, 422, language, valued},
		{"empty language", "application/json", `{"language":""}`, 422, language, valued},
		{"upper case", "application/json", `{"language":"EN"}`, 422, language, valued},
		{"with a space", "application/json", `{"language":" en"}`, 422, language, valued},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, db := playersOpenStore(t)
			spy := &authSpy{Store: st, t: t}
			h := New(Options{Store: spy})
			id, _ := playersSeed(t, st, 10)
			before := playersReadRow(t, db, id)

			req := playersBearer("PATCH", playersMePath, id, tc.body)
			req.Header.Set("Content-Type", tc.contentType)
			rec := serverDo(h, req)
			if rec.Code != tc.status {
				t.Errorf("status %d, want %d", rec.Code, tc.status)
			}
			if got, want := rec.Body.String(), tc.want+"\n"; got != want {
				t.Errorf("body %q, want %q", got, want)
			}
			serverCheckHeaders(t, rec)
			if got := playersReadRow(t, db, id); got != before {
				t.Errorf("row %+v, want it unchanged from %+v", got, before)
			}
			if !slices.Equal(spy.calls, tc.calls) {
				t.Errorf("store calls %q, want %q", spy.calls, tc.calls)
			}
		})
	}
}

// HR-L9: the bearer, then 413, 415 and 400, then the language.
func TestPlayersPatchOrderOfChecks(t *testing.T) {
	st, _ := playersOpenStore(t)
	h := New(Options{Store: st})
	id := authCreate(t, st, "")
	send := func(bearer, contentType, body string) (*httptest.ResponseRecorder, bool) {
		watched := &playersWatchedBody{body: strings.NewReader(body)}
		req := httptest.NewRequest("PATCH", playersMePath, watched)
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		}
		req.Header.Set("Content-Type", contentType)
		return serverDo(h, req), watched.read
	}

	// Each of these has two faults, and the earlier one answers.
	rec, read := send("", "text/plain", playersOversized("language"))
	authCheckUnauthorized(t, rec)
	if read {
		t.Error("the body of a request without a bearer was read")
	}
	for _, tc := range []struct {
		contentType string
		body        string
		status      int
		code        string
	}{
		{"text/plain", playersOversized("language"), 413, "request_too_large"},
		{"text/plain", `{`, 415, "unsupported_media_type"},
		{"application/json", `{"language":"fr","x":1}`, 400, "invalid_request"},
		{"application/json", `{"language":"fr"}`, 422, "invalid_language"},
	} {
		rec, _ := send(id, tc.contentType, tc.body)
		serverCheckError(t, rec, tc.status, tc.code)
	}
}

// HR-P6, SP-06: a deletion answers 204 with no body, after which no table holds
// the ID of the player, its bearer and its code work no more and another player
// is as it was.
func TestPlayersDeleteLeavesNoRowOfThePlayer(t *testing.T) {
	st, db := playersOpenStore(t)
	if _, err := st.Import(os.DirFS(playersTreeDir)); err != nil {
		t.Fatal(err)
	}
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})
	id, code := playersSeed(t, st, 10)
	other, _ := playersSeed(t, st, 16)
	playersSeedProgress(t, st, id)
	playersSeedProgress(t, st, other)
	held := map[string]int{"players": 1, "progress": 2}
	for _, player := range []string{id, other} {
		if got := playersRowsHolding(t, db, player); !maps.Equal(got, held) {
			t.Fatalf("rows before the deletion %v, want %v", got, held)
		}
	}
	otherRow := playersReadRow(t, db, other)

	playersCheckNoContent(t, serverDo(h, playersBearer("DELETE", playersMePath, id, "")))
	middlewareCheckRequest(t, middlewareOneLine(t, logs),
		"DELETE "+playersMePath, "DELETE", http.StatusNoContent, playersTag(t, id))
	middlewareAbsent(t, logs, id, code)
	if got := playersRowsHolding(t, db, id); len(got) != 0 {
		t.Errorf("rows of the deleted player %v, want none", got)
	}
	if got := playersRowsHolding(t, db, other); !maps.Equal(got, held) {
		t.Errorf("rows of the other player %v, want %v", got, held)
	}
	if got := playersReadRow(t, db, other); got != otherRow {
		t.Errorf("row of the other player %+v, want %+v", got, otherRow)
	}

	for _, route := range playersMeRoutes {
		authCheckUnauthorized(t, serverDo(h, playersBearer(route.method, route.path, id, route.body)))
	}
	playersCheckFailed(t, serverDo(h, playersPost(playersRecoverPath, playersPeer(1), playersCodeBody(t, code))))
	playersObject(t, serverDo(h, playersBearer("GET", playersMePath, other, "")), http.StatusOK)
}

// HR-A5: a player that is deleted after authentication gets the one 401 from
// every route of its profile, with no result and no tag on the access line.
func TestPlayersProfileRoutesForAPlayerDeletedAfterAuthenticationAreUnauthorized(t *testing.T) {
	check := func(t *testing.T, route playersMeRoute, wrap func(Store) Store, calls ...string) {
		t.Helper()
		st, db := playersOpenStore(t)
		spy := &authSpy{Store: st, t: t}
		logs := &bytes.Buffer{}
		h := New(Options{Store: wrap(spy), Logger: applog.New(logs)})
		id := authCreate(t, st, "")

		authCheckUnauthorized(t, serverDo(h, playersBearer(route.method, route.path, id, route.body)))
		if !slices.Equal(spy.calls, calls) {
			t.Errorf("store calls %q, want %q", spy.calls, calls)
		}
		middlewareCheckRequest(t, middlewareOneLine(t, logs),
			route.pattern(), route.method, http.StatusUnauthorized, "")
		middlewareAbsent(t, logs, id)
		if got := playersRows(t, db); got != 0 {
			t.Errorf("%d players, want none", got)
		}
	}
	vanishing := func(s Store) Store { return authVanishingStore{s} }
	for _, route := range playersMeRoutes {
		t.Run(route.pattern(), func(t *testing.T) {
			check(t, route, vanishing, "FindPlayer", "DeletePlayer", route.call)
		})
	}
	// The change succeeds and the player is gone at the read of the answer.
	t.Run("PATCH deleted before the read", func(t *testing.T) {
		patch := playersMeRoute{"PATCH", playersMePath, `{"language":"en"}`, http.StatusOK, "SetLanguage"}
		gone := func(s Store) Store { return playersPatchedThenGoneStore{s} }
		check(t, patch, gone, "FindPlayer", "SetLanguage", "DeletePlayer", "FindPlayer")
	})
}

// HR-A5: of two deletions that are both authenticated before either writes, one
// answers 204 and the other finds no player and answers 401.
func TestPlayersConcurrentDeleteGivesOneNoContentAndOneUnauthorized(t *testing.T) {
	st, db := playersOpenStore(t)
	id := authCreate(t, st, "")
	logs := &bytes.Buffer{}
	looked := &sync.WaitGroup{}
	looked.Add(2)
	var deletes atomic.Int32
	h := New(Options{
		Store:  playersGatedStore{Store: st, looked: looked, deletes: &deletes},
		Logger: applog.New(logs),
	})

	var answers [2]*httptest.ResponseRecorder
	var wg sync.WaitGroup
	for n := range answers {
		req := playersBearer("DELETE", playersMePath, id, "")
		wg.Go(func() { answers[n] = serverDo(h, req) })
	}
	wg.Wait()

	deleted, refused := answers[0], answers[1]
	if deleted.Code != http.StatusNoContent {
		deleted, refused = refused, deleted
	}
	playersCheckNoContent(t, deleted)
	authCheckUnauthorized(t, refused)
	if got := deletes.Load(); got != 2 {
		t.Errorf("%d deletions reached the store, want 2", got)
	}
	if got := playersRows(t, db); got != 0 {
		t.Errorf("%d players, want none", got)
	}
	tags := map[float64]any{}
	for _, line := range middlewareLines(t, logs) {
		status, _ := line["status"].(float64)
		tags[status] = line["tag"]
	}
	want := map[float64]any{http.StatusNoContent: playersTag(t, id), http.StatusUnauthorized: nil}
	if !maps.Equal(tags, want) {
		t.Errorf("tags by status %v, want %v", tags, want)
	}
}

// HR-E7, HR-G3: another failure of a later call is a 500, and the text of the
// error goes nowhere.
func TestPlayersProfileStoreFailureIsAnInternalError(t *testing.T) {
	check := func(t *testing.T, route playersMeRoute, writes bool) {
		t.Helper()
		st, _ := playersOpenStore(t)
		logs := &bytes.Buffer{}
		h := New(Options{
			Store: playersLaterFailingStore{
				Store: st, err: errors.New("marker-of-the-store-error"), lookups: new(int), writes: writes,
			},
			Logger: applog.New(logs),
		})
		id := authCreate(t, st, "")

		rec := serverDo(h, playersBearer(route.method, route.path, id, route.body))
		serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
		middlewareCheckRequest(t, middlewareOneLine(t, logs),
			route.pattern(), route.method, http.StatusInternalServerError, playersTag(t, id))
		middlewareAbsent(t, logs, "marker-of-the-store-error", id)
	}
	for _, route := range playersMeRoutes {
		t.Run(route.pattern(), func(t *testing.T) { check(t, route, false) })
	}
	t.Run("PATCH read after the change", func(t *testing.T) {
		check(t, playersMeRoute{"PATCH", playersMePath, `{"language":"en"}`, http.StatusOK, "SetLanguage"}, true)
	})
}

// The replacement, the read and the deletion define no body, so one that is
// sent is not read and neither its type nor its size changes the answer.
func TestPlayersProfileRoutesThatDefineNoBodyDoNotReadOne(t *testing.T) {
	for _, route := range playersMeRoutes {
		if route.method == "PATCH" {
			continue
		}
		t.Run(route.pattern(), func(t *testing.T) {
			st, _ := playersOpenStore(t)
			h := New(Options{Store: st})
			id := authCreate(t, st, "")
			watched := &playersWatchedBody{body: strings.NewReader(playersOversized("language"))}
			req := httptest.NewRequest(route.method, route.path, watched)
			req.Header.Set("Authorization", "Bearer "+id)
			req.Header.Set("Content-Type", "text/plain")

			if rec := serverDo(h, req); rec.Code != route.status {
				t.Errorf("status %d, want %d, body %q", rec.Code, route.status, rec.Body.String())
			}
			if watched.read {
				t.Error("the body was read")
			}
		})
	}
}
