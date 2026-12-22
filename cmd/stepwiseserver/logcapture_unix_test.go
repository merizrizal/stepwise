//go:build unix

package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/merizrizal/stepwise/internal/api"
	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
	"github.com/merizrizal/stepwise/internal/store"
)

// Log capture over a scripted session against a server process (HR-G1 to HR-G6,
// HR-A4, HR-R10, HR-S7; ADR 0003 sections 3.5 and 3.8). The parent hands a
// listener that it has bound to a child, plays the client, and reads all that
// the child writes. It then checks two things apart from each other: that the
// lines are exactly the expected ones, member by member, and that no byte holds
// a value of the session. The IDs, codes, addresses, header values and bodies
// of a session are each searched. The other texts that the test makes up hold
// "zq7", as the configured paths do, so that one searched value finds any of
// them.

const (
	// The cases of the two children. A cap that has tripped blocks every later
	// recovery, so the trip has a child of its own.
	captureSessionCase = "capture-session"
	captureCapCase     = "capture-cap"
	// captureListenerFD is the descriptor of the listener in a child: the
	// first of the extra files.
	captureListenerFD = 3
	// captureMarker marks the texts that the test makes up.
	captureMarker = "zq7"
	// captureThreshold is the number of failed recoveries that trips the cap
	// of the second child. Its window and cooldown are captureCapTime.
	captureThreshold = 3
	captureCapTime   = time.Hour
	// captureLevel is the level of the explorer pathway of the fixture tree.
	captureLevel = "explorer-straight-run"
	// captureReport starts what net/http reports about a second status. What
	// follows it names a source position.
	captureReport = "http: superfluous response.WriteHeader call from "
	// captureWindow is the length of the parts of a player ID that are
	// searched, so that a shortened ID is found too. No time of a log line has
	// as many digits in a row.
	captureWindow = 12
)

func init() {
	processCases[captureSessionCase] = func() int { return captureChild(captureSessionOptions()) }
	processCases[captureCapCase] = func() int { return captureChild(captureCapOptions()) }
}

// captureSessionOptions holds the small limits of the first child. Nothing in
// the command reads a limit from a flag or a variable. Each bucket gets one
// token an hour, so that the session meets its limit at a fixed request.
func captureSessionOptions() api.Options {
	hourly := func(capacity int) limit.Limit {
		return limit.Limit{Capacity: capacity, Refill: 1, Period: time.Hour, MaxEntries: 10}
	}
	return api.Options{LimitConfig: limit.Config{ProfileCreateIP: hourly(4), RunPlayer: hourly(4), RecoveryIP: hourly(4)}}
}

// captureCapOptions holds the small cap of the second child.
func captureCapOptions() api.Options {
	return api.Options{CapConfig: limit.CapConfig{Threshold: captureThreshold, Window: captureCapTime, Cooldown: captureCapTime}}
}

// captureChild is what a child runs: the startup of the command, with the
// listener of the parent in place of a bound address, the numbers of opts and
// the test routes. As in run, stdout is for the log only.
func captureChild(opts api.Options) int {
	return start(os.Args[1:], os.Stderr, func(_ config, db *store.Store) error {
		stop, abort, release := serveSignals()
		defer release()
		file := os.NewFile(captureListenerFD, "listener")
		ln, err := net.FileListener(file)
		if err != nil {
			return errors.Join(err, file.Close())
		}
		if err := file.Close(); err != nil {
			return errors.Join(err, ln.Close())
		}
		opts.Logger = applog.New(os.Stdout)
		opts.ExtraRoutes = captureRoutes(db)
		return serve(stop, abort, ln, db, opts)
	})
}

// captureRoutes are the routes that only a child has.
func captureRoutes(db *store.Store) func(*http.ServeMux) {
	// The value of a panic holds what no log line may hold: the address of
	// the client, its bearer and the text of an error.
	value := func(r *http.Request) error {
		return fmt.Errorf("%s-panic for %s with %s", captureMarker, r.RemoteAddr, r.Header.Get("Authorization"))
	}
	return func(mux *http.ServeMux) {
		mux.HandleFunc("POST /capture/panic", func(_ http.ResponseWriter, r *http.Request) {
			panic(value(r))
		})
		mux.HandleFunc("POST /capture/panic-after-status", func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_ = http.NewResponseController(w).Flush()
			panic(value(r))
		})
		// net/http reports the second status through Server.ErrorLog.
		mux.HandleFunc("POST /capture/report", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
			w.WriteHeader(http.StatusNoContent)
		})
		// From here on every store call of the server fails.
		mux.HandleFunc("POST /capture/end-store", func(w http.ResponseWriter, _ *http.Request) {
			if db.Close() != nil {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		})
	}
}

// capturePlayer is a player that the parent creates before the start, so that
// its ID, its code and the tag of its ID are known.
type capturePlayer struct {
	id, code, tag string
	draw          []byte // gives the nickname key, the avatar key and the code
}

// The two known players. Their tags are the two known answers of ADR 0003
// section 3.5 (HR-G4).
var (
	captureFirst = capturePlayer{
		id: "00112233445566778899aabbccddeeff", code: "ABCDEF", tag: "2ece5d2ec678",
		draw: []byte{0, 0, 10, 11, 12, 13, 14, 15},
	}
	captureSecond = capturePlayer{
		id: "000102030405060708090a0b0c0d0e0f", code: "GHJKMN", tag: "8370c5e904ef",
		draw: []byte{1, 1, 16, 17, 18, 19, 20, 21},
	}
)

// captureValue is a text that no captured byte may hold. A quoted value is
// short and can be part of a word, so it counts as a complete JSON string only:
// the key of a nickname or of an avatar, and a member name of a body.
type captureValue struct {
	text   string
	quoted bool
}

// captureLine is one expected log line without its time, and with a duration
// of 0.
type captureLine map[string]any

// captureAccess is the access line of a request. An empty tag is a line
// without one.
func captureAccess(route, method string, status int, tag string) captureLine {
	line := captureLine{"level": "INFO", "msg": "request", "route": route, "method": method, "status": status, "duration_ms": 0}
	if tag != "" {
		line["tag"] = tag
	}
	return line
}

// The lines that have a fixed text and no other member.
var (
	captureFailureLine = captureLine{"level": "INFO", "msg": "recovery failed"}
	capturePanicLine   = captureLine{"level": "ERROR", "msg": "handler panic recovered"}
	captureReportLine  = captureLine{"level": "ERROR", "msg": captureReport}
)

// captureRun is a child that serves, and the client side of its session.
type captureRun struct {
	t        *testing.T
	child    *processChild
	addr     string
	client   *http.Client
	requests int
	values   []captureValue // what no captured byte may hold
	seen     map[captureValue]bool
	want     []captureLine // the lines that the child must write, in order
}

// forbid adds texts to the values that are searched. An empty text is left out.
func (s *captureRun) forbid(texts ...string) {
	for _, text := range texts {
		s.add(captureValue{text: text})
	}
}

// forbidQuoted adds texts that are searched as complete JSON strings.
func (s *captureRun) forbidQuoted(texts ...string) {
	for _, text := range texts {
		s.add(captureValue{text: text, quoted: true})
	}
}

func (s *captureRun) add(value captureValue) {
	if value.text == "" || s.seen[value] {
		return
	}
	s.seen[value] = true
	s.values = append(s.values, value)
}

// forbidPlayer adds an ID and every part of it of captureWindow characters.
func (s *captureRun) forbidPlayer(id string) {
	s.forbid(id)
	for i := 0; i+captureWindow <= len(id); i++ {
		s.forbid(id[i : i+captureWindow])
	}
}

// captureSeed creates the known players in database and records their values.
func captureSeed(s *captureRun, database string) {
	t := s.t
	t.Helper()
	db, err := store.Open(database)
	if err != nil {
		t.Fatal(err)
	}
	for _, known := range []capturePlayer{captureFirst, captureSecond} {
		id, err := hex.DecodeString(known.id)
		if err != nil {
			t.Fatal(err)
		}
		player, code, err := db.CreatePlayer("id", store.WithRandomSource(bytes.NewReader(append(id, known.draw...))))
		if err != nil {
			t.Fatal(err)
		}
		if player.ID != known.id || code != known.code {
			t.Fatalf("the seeded player has the ID %q and the code %q", player.ID, code)
		}
		s.forbidPlayer(player.ID)
		s.forbid(code)
		s.forbidQuoted(player.Nickname, player.Avatar)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
}

// captureErrorTexts returns the texts of the errors that the server can meet
// in a session, and words that such texts hold (HR-G3).
func captureErrorTexts(t *testing.T) []string {
	t.Helper()
	texts := []string{
		"store:", "sql:", "sqlite", "database is closed", "applog:", "request body:", "request body too large",
		"invalid character", "unexpected EOF", "unknown block type", "runtime error", "goroutine ",
	}
	closed, _ := serveOpenStore(t)
	if err := closed.Close(); err != nil {
		t.Fatal(err)
	}
	_, find := closed.FindPlayer(captureFirst.id)
	_, _, create := closed.CreatePlayer("id")
	_, recovery := closed.RecoverPlayer(captureFirst.code)
	for _, err := range []error{
		find, create, recovery, store.ErrPlayerNotFound, store.ErrRecoveryFailed,
		store.ErrInvalidLanguage, store.ErrLevelNotFound, applog.ErrInvalidPlayerID,
	} {
		if err == nil {
			t.Fatal("a call on a closed store gave no error")
		}
		texts = append(texts, err.Error())
	}
	return texts
}

// captureStart seeds a database and starts a child of the case name on a
// listener that the parent has bound, so that no other process can take the
// port.
func captureStart(t *testing.T, name string) *captureRun {
	t.Helper()
	s := &captureRun{
		t:      t,
		seen:   map[captureValue]bool{},
		client: &http.Client{Timeout: serveWaitLimit, Transport: &http.Transport{DisableKeepAlives: true, DisableCompression: true}},
	}
	in := runNewInputs(t)
	runSeed(t, in)
	captureSeed(s, in.database)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	file, err := ln.(*net.TCPListener).File()
	if err != nil {
		t.Fatal(err)
	}
	s.addr = ln.Addr().String()
	in.addr = s.addr
	cmd := processCommand(t, name, in.args()...)
	cmd.ExtraFiles = []*os.File{file}
	s.child = processStart(t, cmd)
	if err := errors.Join(file.Close(), ln.Close()); err != nil {
		t.Fatal(err)
	}

	host, port, err := net.SplitHostPort(s.addr)
	if err != nil {
		t.Fatal(err)
	}
	s.forbid(s.addr, host, ":"+port, runMarker, captureMarker, in.database, in.levels,
		filepath.Dir(in.database), filepath.Dir(in.levels))
	s.forbid(captureErrorTexts(t)...)
	// The words of the bodies. "status", "error" and "level" are words of the
	// log lines themselves, so the bodies that hold them are searched whole.
	s.forbidQuoted("player_id", "recovery_code", "nickname", "avatar", "language", "code", "level_id",
		"level_version", "program", "blocks", "levels", "best_blocks", "details", "outcome")
	s.forbid("bearer", "close", captureLevel, "explorer")
	return s
}

// captureHeader returns a header with the given fields, each a name followed
// by its value.
func captureHeader(fields ...string) http.Header {
	header := http.Header{}
	for i := 0; i+1 < len(fields); i += 2 {
		header.Add(fields[i], fields[i+1])
	}
	return header
}

// captureBearer is the header of a request of the player with id.
func captureBearer(id string) http.Header {
	return captureHeader("Authorization", "Bearer "+id)
}

// request returns a request of the session. Every one has a query with a
// bearer and a code, and header fields that the server has no use for. It
// records each value of the request.
func (s *captureRun) request(method, path, body string, header http.Header) *http.Request {
	t := s.t
	t.Helper()
	s.requests++
	query := fmt.Sprintf("%sq=%d&access_token=%s&code=%s", captureMarker, s.requests, captureFirst.id, captureFirst.code)
	req, err := http.NewRequest(method, "http://"+s.addr+path+"?"+query, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	for name, values := range captureHeader(
		"User-Agent", "zq7-agent/1.0",
		"X-Forwarded-For", "203.0.113.7",
		"X-Real-IP", "198.51.100.23",
		"Forwarded", "for=192.0.2.60;proto=https",
		"Cookie", "zq7session=zq7cookie",
		"Referer", "https://zq7referer.invalid/zq7page",
		"Origin", "https://zq7origin.invalid",
		"X-Zq7-Header", "zq7headervalue",
	) {
		req.Header[name] = values
	}
	for name, values := range header {
		req.Header[name] = values
	}
	if body != "" && req.Header.Get("Content-Type") == "" {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Host = "zq7host.invalid"
	s.forbid(query, body, req.Host, "203.0.113.7", "198.51.100.23", "192.0.2.60")
	for _, values := range req.Header {
		s.forbid(values...)
	}
	return req
}

// record adds what an answer holds to the searched values. A number is left
// out, because a time of a log line has digits too.
func (s *captureRun) record(header http.Header, body string) {
	for _, values := range header {
		for _, value := range values {
			if _, err := strconv.Atoi(value); err != nil {
				s.forbid(value)
			}
		}
	}
	s.forbid(strings.TrimSuffix(body, "\n"))
}

// send makes one request and returns the body of the answer, which must have
// status. lines are the log lines that the request must give, in order.
func (s *captureRun) send(method, path, body string, header http.Header, status int, lines ...captureLine) string {
	t := s.t
	t.Helper()
	resp, err := s.client.Do(s.request(method, path, body, header))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	answer, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	s.record(resp.Header, string(answer))
	if resp.StatusCode != status {
		t.Fatalf("request %d: want %d from %s, got %d %q\nstderr: %s",
			s.requests, status, method, resp.StatusCode, answer, s.child.stderr.String())
	}
	s.want = append(s.want, lines...)
	return string(answer)
}

// refused is send for a request that is answered with exactly the error object
// errorObject.
func (s *captureRun) refused(method, path, body string, header http.Header, status int, errorObject string, lines ...captureLine) {
	s.t.Helper()
	got := s.send(method, path, body, header, status, lines...)
	if !strings.HasPrefix(got, `{"error":`+errorObject) {
		s.t.Errorf("request %d: want the error %s, got %q", s.requests, errorObject, got)
	}
}

// stop ends the child with SIGTERM and returns what it wrote. The stop must be
// clean and leave stderr empty (HR-G1).
func (s *captureRun) stop() (stdout, stderr string) {
	t := s.t
	t.Helper()
	s.child.signal(t, syscall.SIGTERM)
	code := s.child.wait(t)
	stdout, stderr = s.child.stdout.String(), s.child.stderr.String()
	if code != exitOK {
		t.Errorf("want exit %d, got %d", exitOK, code)
	}
	if stderr != "" {
		t.Errorf("want nothing on stderr, got %q", stderr)
	}
	return stdout, stderr
}

// check stops the child and checks all that it wrote.
func (s *captureRun) check() {
	t := s.t
	t.Helper()
	stdout, stderr := s.stop()
	captured := stdout + stderr
	t.Logf("%d requests, %d lines, %d bytes, %d values searched",
		s.requests, strings.Count(captured, "\n"), len(captured), len(s.values))

	t.Run("the lines are exactly the expected ones", func(t *testing.T) {
		got := captureParse(t, stdout)
		want := make([]string, len(s.want))
		for i, line := range s.want {
			want[i] = captureText(t, line)
		}
		for i := range max(len(got), len(want)) {
			switch {
			case i >= len(got):
				t.Fatalf("line %d is missing: want %s", i+1, want[i])
			case i >= len(want):
				t.Fatalf("line %d is not expected: %s", i+1, got[i])
			case got[i] != want[i]:
				t.Fatalf("line %d: want %s, got %s", i+1, want[i], got[i])
			}
		}
	})
	t.Run("no byte holds a value of the session", func(t *testing.T) {
		for _, value := range captureSearch(captured, s.values) {
			t.Errorf("the output holds %q", value.text)
		}
	})
	t.Run("the search finds each value when it is planted", func(t *testing.T) {
		captureCheckSearch(t, captured, s.values)
	})
}

// captureParse checks that every line of output is one JSON object with a time,
// and returns each line without it, as captureText writes it. A duration must
// be a whole number that is not negative, and counts as 0. Of a report of
// net/http only the fixed start of the message is kept.
func captureParse(t *testing.T, output string) []string {
	t.Helper()
	var texts []string
	for _, line := range serveLines(t, output) {
		written, _ := line["time"].(string)
		if _, err := time.Parse(time.RFC3339Nano, written); err != nil {
			t.Errorf("a line has no time: %v", line)
		}
		delete(line, "time")
		if duration, ok := line["duration_ms"]; ok {
			if ms, isNumber := duration.(float64); !isNumber || ms < 0 || ms != float64(int64(ms)) {
				t.Errorf("a line has the duration %v", duration)
			}
			line["duration_ms"] = 0
		}
		if message, _ := line["msg"].(string); strings.HasPrefix(message, captureReport) {
			line["msg"] = captureReport
		}
		texts = append(texts, captureText(t, line))
	}
	return texts
}

// captureText writes a line with its member names in order.
func captureText(t *testing.T, line map[string]any) string {
	t.Helper()
	text, err := json.Marshal(line)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

// captureSearch returns the values that output holds. Letter case is ignored.
// A value is searched in the bytes as they were captured, in every member name
// and string of each JSON line, which undoes the escaping of a text inside a
// line, and in base64, which is how slog writes bytes.
func captureSearch(output string, values []captureValue) []captureValue {
	var decoded []string
	for _, line := range strings.Split(output, "\n") {
		var parsed any
		if json.Unmarshal([]byte(line), &parsed) == nil {
			decoded = captureStrings(decoded, parsed)
		}
	}
	lower := strings.ToLower(output)
	var found []captureValue
	for _, value := range values {
		text := strings.ToLower(value.text)
		var held bool
		if value.quoted {
			held = strings.Contains(lower, `"`+text+`"`) || strings.Contains(lower, `\"`+text+`\"`) ||
				slices.Contains(decoded, text)
		} else {
			held = strings.Contains(lower, text) ||
				slices.ContainsFunc(decoded, func(s string) bool { return strings.Contains(s, text) }) ||
				strings.Contains(output, base64.StdEncoding.EncodeToString([]byte(value.text)))
		}
		if held {
			found = append(found, value)
		}
	}
	return found
}

// captureStrings appends every member name and string of parsed to into, in
// lower case.
func captureStrings(into []string, parsed any) []string {
	switch value := parsed.(type) {
	case string:
		into = append(into, strings.ToLower(value))
	case []any:
		for _, element := range value {
			into = captureStrings(into, element)
		}
	case map[string]any:
		for name, member := range value {
			into = captureStrings(append(into, strings.ToLower(name)), member)
		}
	}
	return into
}

// captureCheckSearch proves that the search is not empty-handed: each value is
// found in a copy of output that has it planted in one of the forms a leak
// could take.
func captureCheckSearch(t *testing.T, output string, values []captureValue) {
	t.Helper()
	for _, value := range values {
		member := value.text
		bare := value.text
		if value.quoted {
			bare = `"` + value.text + `"`
		}
		inside := "a " + bare + " b"
		plants := []string{
			captureText(t, captureLine{"msg": member}), // a member of its own
			captureText(t, captureLine{"msg": inside}), // part of a text, escaped
			strings.ToUpper(bare),                      // bare bytes, as on stderr
		}
		if !value.quoted {
			plants = append(plants, base64.StdEncoding.EncodeToString([]byte(value.text)))
		}
		for i, plant := range plants {
			if len(captureSearch(output+plant+"\n", []captureValue{value})) != 1 {
				t.Errorf("the search misses %q planted in form %d", value.text, i)
			}
		}
	}
}

// captureTag derives the tag of a player ID by its definition (HR-G4), apart
// from package applog.
func captureTag(t *testing.T, id string) string {
	t.Helper()
	raw, err := hex.DecodeString(id)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(append([]byte("stepwise-log-tag-v1\x00"), raw...))
	return hex.EncodeToString(sum[:])[:12]
}

// A scripted session over every endpoint and every kind of refusal writes only
// the expected JSON lines, and no byte of them holds a value of the session
// (HR-G1 to HR-G3, HR-G6, HR-A4). The tag is on the lines of authenticated
// requests only and has the known answers (HR-G4).
func TestLogCaptureSecrecyOfAScriptedSession(t *testing.T) {
	s := captureStart(t, captureSessionCase)
	first, second := captureFirst, captureSecond
	const (
		players  = "/api/v1/players"
		recovery = "/api/v1/players/recover"
		me       = "/api/v1/players/me"
		newCode  = "/api/v1/players/me/recovery-code"
		runs     = "/api/v1/runs"
		solve    = `{"level_id":"` + captureLevel + `","level_version":1,"program":{"blocks":[{"type":"move"},{"type":"move"},{"type":"move"},{"type":"move"}]}}`
		badBlock = `{"level_id":"` + captureLevel + `","level_version":1,"program":{"blocks":[{"type":"zq7jump"}]}}`

		createRoute  = "POST " + players
		recoverRoute = "POST " + recovery
		readRoute    = "GET " + me
		patchRoute   = "PATCH " + me
		listRoute    = "GET /api/v1/pathways/{pathway}/levels"
		levelRoute   = "GET /api/v1/levels/{id}"
		runRoute     = "POST " + runs
		unmatched    = "unmatched"
	)
	ok, created, noContent := http.StatusOK, http.StatusCreated, http.StatusNoContent
	codeOf := func(code string) string { return `{"code":"` + code + `"}` }
	limitOf := func(name string) string { return `{"code":"rate_limited","limit":"` + name + `"}` }

	// The health check and the routes without a bearer. A bearer that is sent
	// to one of them gives no tag.
	if got := s.send("GET", "/healthz", "", captureBearer(first.id), ok, captureAccess("GET /healthz", "GET", ok, "")); got != `{"status":"ok"}`+"\n" {
		t.Errorf("want a healthy server, got %q", got)
	}
	var third struct {
		PlayerID     string `json:"player_id"`
		Nickname     string `json:"nickname"`
		Avatar       string `json:"avatar"`
		RecoveryCode string `json:"recovery_code"`
	}
	got := s.send("POST", players, `{"language":"en"}`, captureBearer(first.id), created, captureAccess(createRoute, "POST", created, ""))
	if err := json.Unmarshal([]byte(got), &third); err != nil || len(third.PlayerID) != 32 || len(third.RecoveryCode) != 6 {
		t.Fatalf("want a created player, got %q: %v", got, err)
	}
	s.forbidPlayer(third.PlayerID)
	s.forbid(third.RecoveryCode)
	s.forbidQuoted(third.Nickname, third.Avatar)
	s.refused("POST", players, `{"language":"zq7lang"}`, nil, 422, codeOf("invalid_language"), captureAccess(createRoute, "POST", 422, ""))
	s.refused("POST", players, `{"language":"id"}`, captureHeader("Content-Type", "text/zq7-plain"), 415,
		codeOf("unsupported_media_type"), captureAccess(createRoute, "POST", 415, ""))

	// Recovery: with the code as a player may type it, with it again, and with
	// a text that is no code.
	entered := strings.ToLower(first.code)
	s.forbid(entered)
	if got := s.send("POST", recovery, `{"code":"`+entered+`"}`, nil, ok, captureAccess(recoverRoute, "POST", ok, "")); got != `{"player_id":"`+first.id+`"}`+"\n" {
		t.Errorf("want the ID of the first player, got %q", got)
	}
	for _, code := range []string{entered, "zq7-bad-code"} {
		s.forbid(code)
		s.refused("POST", recovery, `{"code":"`+code+`"}`, nil, 404, codeOf("recovery_failed"),
			captureFailureLine, captureAccess(recoverRoute, "POST", 404, ""))
	}

	// The profile, the levels and the runs.
	s.send("GET", me, "", captureBearer(first.id), ok, captureAccess(readRoute, "GET", ok, first.tag))
	s.send("GET", me, "", captureBearer(third.PlayerID), ok, captureAccess(readRoute, "GET", ok, captureTag(t, third.PlayerID)))
	s.send("PATCH", me, `{"language":"en"}`, captureBearer(second.id), ok, captureAccess(patchRoute, "PATCH", ok, second.tag))
	s.refused("PATCH", me, `{"language":"zq7"}`, captureBearer(second.id), 422, codeOf("invalid_language"),
		captureAccess(patchRoute, "PATCH", 422, second.tag))
	s.refused("PATCH", me, `{"nickname":"zq7name"}`, captureBearer(second.id), 400, codeOf("invalid_request"),
		captureAccess(patchRoute, "PATCH", 400, second.tag))
	s.send("GET", "/api/v1/pathways/explorer/levels", "", captureBearer(first.id), ok, captureAccess(listRoute, "GET", ok, first.tag))
	s.forbid("zq7pathway")
	s.refused("GET", "/api/v1/pathways/zq7pathway/levels", "", captureBearer(first.id), 404, codeOf("unknown_pathway"),
		captureAccess(listRoute, "GET", 404, first.tag))
	s.send("GET", "/api/v1/levels/"+captureLevel, "", captureBearer(second.id), ok, captureAccess(levelRoute, "GET", ok, second.tag))
	s.refused("GET", "/api/v1/levels/"+first.id, "", captureBearer(second.id), 404, codeOf("unknown_level"),
		captureAccess(levelRoute, "GET", 404, second.tag))
	if got := s.send("POST", runs, solve, captureBearer(first.id), ok, captureAccess(runRoute, "POST", ok, first.tag)); !strings.HasPrefix(got, `{"outcome":"reached_goal"`) {
		t.Errorf("want a solved level, got %q", got)
	}
	s.refused("POST", runs, badBlock, captureBearer(first.id), 422, `{"code":"invalid_program"`,
		captureAccess(runRoute, "POST", 422, first.tag))
	s.refused("POST", runs, `{"zq7big":"`+strings.Repeat("a", 20000)+`"}`, captureBearer(first.id), 413,
		codeOf("request_too_large"), captureAccess(runRoute, "POST", 413, first.tag))
	s.refused("POST", runs, `{"zq7broken":`, captureBearer(first.id), 400, codeOf("invalid_request"),
		captureAccess(runRoute, "POST", 400, first.tag))
	s.refused("POST", runs, solve, captureBearer(first.id), 429, limitOf("run_player"),
		captureAccess(runRoute, "POST", 429, first.tag))

	var replaced struct {
		RecoveryCode string `json:"recovery_code"`
	}
	got = s.send("POST", newCode, "", captureBearer(second.id), ok, captureAccess("POST "+newCode, "POST", ok, second.tag))
	if err := json.Unmarshal([]byte(got), &replaced); err != nil || len(replaced.RecoveryCode) != 6 {
		t.Fatalf("want a new code, got %q: %v", got, err)
	}
	s.forbid(replaced.RecoveryCode)
	s.send("DELETE", me, "", captureBearer(second.id), noContent, captureAccess("DELETE "+me, "DELETE", noContent, second.tag))

	// Every kind of 401. No line of one has a tag.
	unknown := strings.Repeat("f", 32)
	s.forbidPlayer(unknown)
	for _, header := range []http.Header{
		nil,
		captureHeader("Authorization", "Basic zq7basic"),
		captureHeader("Authorization", "bearer "+first.id),
		captureHeader("Authorization", "Bearer "),
		captureBearer(first.id[:31]),
		captureBearer(first.id + "0"),
		captureBearer(strings.ToUpper(first.id)),
		captureBearer("zq7" + first.id[3:]),
		captureBearer(unknown),
		captureBearer(second.id), // deleted above
		captureHeader("Authorization", "Bearer "+first.id, "Authorization", "Bearer "+first.id),
	} {
		s.refused("GET", me, "", header, 401, codeOf("unauthorized"), captureAccess(readRoute, "GET", 401, ""))
	}
	// The bearer in the query of every request is not read (HR-A4), and a body
	// is not read before the 401.
	s.refused("POST", runs, solve, nil, 401, codeOf("unauthorized"), captureAccess(runRoute, "POST", 401, ""))

	// The answers of the router. The raw path is never logged.
	s.refused("GET", players+"/"+first.id, "", captureBearer(first.id), 404, codeOf("not_found"),
		captureAccess(unmatched, "GET", 404, ""))
	s.refused("GET", "/api/v1//players/"+first.id, "", captureBearer(first.id), 404, codeOf("not_found"),
		captureAccess(unmatched, "GET", 404, ""))
	s.refused("PUT", me, `{"language":"id"}`, captureBearer(first.id), 405, codeOf("method_not_allowed"),
		captureAccess(unmatched, "PUT", 405, ""))
	s.refused("ZQ7METHOD", "/healthz", "", nil, 405, codeOf("method_not_allowed"),
		captureAccess(unmatched, "other", 405, ""))

	// net/http answers a request without a Host itself and logs nothing.
	raw := serveRaw(t, s.addr, "GET "+players+"/"+first.id+" HTTP/1.1\r\nAuthorization: Bearer "+first.id+"\r\n\r\n")
	if raw.status != http.StatusBadRequest {
		t.Errorf("want 400 without a Host, got %d %q", raw.status, raw.body)
	}
	s.record(raw.header, raw.body)

	// What net/http reports by itself, and two panics: one before a status and
	// one after it. No panic has an access line (HR-G6).
	s.send("POST", "/capture/report", "", captureBearer(first.id), noContent,
		captureReportLine, captureAccess("POST /capture/report", "POST", noContent, ""))
	s.refused("POST", "/capture/panic", "", captureBearer(first.id), 500, codeOf("internal_error"), capturePanicLine)
	s.cut("/capture/panic-after-status", captureBearer(first.id), capturePanicLine)

	// With a closed store every call fails with an error text that must not be
	// logged, and the health check says no more than its state (HR-S7).
	s.send("POST", "/capture/end-store", "", nil, noContent, captureAccess("POST /capture/end-store", "POST", noContent, ""))
	s.refused("GET", me, "", captureBearer(first.id), 500, codeOf("internal_error"), captureAccess(readRoute, "GET", 500, ""))
	s.refused("POST", players, `{"language":"id"}`, nil, 500, codeOf("internal_error"), captureAccess(createRoute, "POST", 500, ""))
	s.forbid(second.code)
	s.refused("POST", recovery, `{"code":"`+second.code+`"}`, nil, 500, codeOf("internal_error"), captureAccess(recoverRoute, "POST", 500, ""))
	if got := s.send("GET", "/healthz", "", nil, 503, captureAccess("GET /healthz", "GET", 503, "")); got != `{"status":"unavailable"}`+"\n" {
		t.Errorf("want an unavailable server, got %q", got)
	}

	// The limits of the two routes without a bearer are used up by now.
	s.refused("POST", players, `{"language":"id"}`, nil, 429, limitOf("profile_create_ip"), captureAccess(createRoute, "POST", 429, ""))
	s.refused("POST", recovery, `{"code":"`+second.code+`"}`, nil, 429, limitOf("recovery_ip"), captureAccess(recoverRoute, "POST", 429, ""))

	s.check()
}

// cut makes a POST whose answer the server breaks off after its status.
func (s *captureRun) cut(path string, header http.Header, lines ...captureLine) {
	t := s.t
	t.Helper()
	resp, err := s.client.Do(s.request("POST", path, "", header))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || err == nil {
		t.Errorf("want a broken answer after 200, got %d %q %v", resp.StatusCode, body, err)
	}
	s.record(resp.Header, string(body))
	s.want = append(s.want, lines...)
}

// A trip of the failed-recovery cap writes one alert line, which holds the
// count, the threshold, the window and the cooldown and nothing else (HR-R10).
// No line of a failed or a blocked recovery holds an ID, a tag or a code.
func TestLogCaptureSecrecyOfACapTrip(t *testing.T) {
	s := captureStart(t, captureCapCase)
	const (
		recovery = "/api/v1/players/recover"
		route    = "POST " + recovery
		me       = "/api/v1/players/me"
	)
	seconds := int(captureCapTime / time.Second)
	alert := captureLine{
		"level": "ERROR", "msg": "failed recovery cap reached", "count": captureThreshold,
		"threshold": captureThreshold, "window_seconds": seconds, "cooldown_seconds": seconds,
	}

	for i := range captureThreshold {
		code := fmt.Sprintf("WRQNG%d", i+1)
		s.forbid(code)
		lines := []captureLine{captureFailureLine, captureAccess(route, "POST", 404, "")}
		if i == captureThreshold-1 {
			lines = append([]captureLine{alert}, lines...)
		}
		s.refused("POST", recovery, `{"code":"`+code+`"}`, nil, 404, `{"code":"recovery_failed"}`, lines...)
	}
	// While the cap blocks, the right code, a wrong one and a broken body all
	// get the same answer.
	const blocked = "WRQNG9"
	s.forbid(blocked)
	for _, body := range []string{`{"code":"` + captureFirst.code + `"}`, `{"code":"` + blocked + `"}`, `{"zq7broken":`} {
		s.refused("POST", recovery, body, nil, 429, `{"code":"recovery_blocked"}`, captureAccess(route, "POST", 429, ""))
	}
	// Other routes still answer, with the tag.
	s.send("GET", me, "", captureBearer(captureFirst.id), 200, captureAccess("GET "+me, "GET", 200, captureFirst.tag))

	s.check()
}

// The tag is derived from a player ID only. A recovery code and every other
// text is refused and gets no tag (HR-G5, N-01).
func TestTagRejectsWhatIsNotAPlayerID(t *testing.T) {
	id := captureFirst.id
	for _, input := range []string{
		captureFirst.code, strings.ToLower(captureFirst.code), captureSecond.code, "", id[:31], id + "0",
		strings.ToUpper(id), "g" + id[1:], "Bearer " + id, " " + id, id + "\n", "127.0.0.1",
	} {
		tag, err := applog.Tag(input)
		if tag != "" || !errors.Is(err, applog.ErrInvalidPlayerID) {
			t.Errorf("Tag(%q) = %q, %v; want no tag and ErrInvalidPlayerID", input, tag, err)
		}
	}
	// The derivation that the session uses for a drawn ID gives the known
	// answers, and so does applog.
	for _, known := range []capturePlayer{captureFirst, captureSecond} {
		if got := captureTag(t, known.id); got != known.tag {
			t.Errorf("the definition gives %q for %q, want %q", got, known.id, known.tag)
		}
		if got, err := applog.Tag(known.id); err != nil || got != known.tag {
			t.Errorf("Tag(%q) = %q, %v; want %q", known.id, got, err, known.tag)
		}
	}
}
