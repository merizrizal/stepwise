package api

import (
	"bufio"
	"bytes"
	"cmp"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// The contract suite: the behaviour that spans the endpoints, held against a
// real http.Server on a loopback port, with a real store and a fixture level
// tree (ADR 0003 section 3.13). Every answer of the handler that the suite reads
// is held against contractServer.check.

// contractWaitLimit bounds every exchange with the server. It is far above what
// the tests need, so that a slow machine does not fail them.
const contractWaitLimit = 10 * time.Second

// The origin that every request of the suite names, which is not that of the
// server, and the path of the health route.
const (
	contractOrigin  = "https://origin.example"
	contractHealthz = "/healthz"
)

// contractBuffer collects what net/http reports through the error log of a
// server, which it does from goroutines of its own.
type contractBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *contractBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *contractBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// contractServer is the handler of the API behind a real http.Server, and one
// client of it.
type contractServer struct {
	addr   string
	client *http.Client
	// ids holds the player IDs that the server has given out and those that a
	// test has seeded. No other answer may hold one of them (HR-E7).
	ids map[string]bool
}

// contractServe starts a server with the handler of New(opts) on a free loopback
// port. It is closed when the test ends, before the store is, and the test fails
// if net/http then has reported anything, such as a second status written by a
// handler. OPTIONS * reaches the handler, as it does in the server command.
func contractServe(t *testing.T, opts Options) *contractServer {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	reports := &contractBuffer{}
	server := &http.Server{
		Handler:                      New(opts),
		DisableGeneralOptionsHandler: true,
		ErrorLog:                     applog.ErrorLog(applog.New(reports)),
	}
	served := make(chan error, 1)
	go func() { served <- server.Serve(ln) }()
	t.Cleanup(func() {
		if err := server.Close(); err != nil {
			t.Error(err)
		}
		if err := <-served; !errors.Is(err, http.ErrServerClosed) {
			t.Error(err)
		}
		if got := reports.String(); got != "" {
			t.Errorf("net/http reports: %s", got)
		}
	})
	return &contractServer{addr: ln.Addr().String(), client: contractNewClient(t), ids: map[string]bool{}}
}

// contractNewClient returns a client with connections of its own. It follows no
// redirect and asks for no compression, so that it shows what was sent.
func contractNewClient(t *testing.T) *http.Client {
	t.Helper()
	transport := &http.Transport{DisableCompression: true}
	t.Cleanup(transport.CloseIdleConnections)
	return &http.Client{
		Transport: transport,
		Timeout:   contractWaitLimit,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

// device returns a second client of the same server, as a second device is.
func (s *contractServer) device(t *testing.T) *contractServer {
	t.Helper()
	other := *s
	other.client = contractNewClient(t)
	return &other
}

// contractCall is one request of a test. player is sent as the bearer when it is
// not empty. A body is sent as application/json unless contentType says
// otherwise.
type contractCall struct {
	method      string
	target      string
	player      string
	body        string
	contentType string
}

// contractAnswer is one answer as the client got it.
type contractAnswer struct {
	status int
	header http.Header
	body   []byte
}

// request returns c as a page of another origin would send it, with a cookie, so
// that a CORS header or a cookie in the answer would show.
func (s *contractServer) request(t *testing.T, c contractCall) *http.Request {
	t.Helper()
	var body io.Reader
	if c.body != "" {
		body = strings.NewReader(c.body)
	}
	req, err := http.NewRequest(c.method, "http://"+s.addr+c.target, body)
	if err != nil {
		t.Fatal(err)
	}
	if c.body != "" {
		req.Header.Set("Content-Type", cmp.Or(c.contentType, "application/json"))
	}
	if c.player != "" {
		req.Header.Set("Authorization", "Bearer "+c.player)
	}
	req.Header.Set("Origin", contractOrigin)
	req.Header.Set("Cookie", "session=cookie-marker")
	return req
}

// send sends req, holds the answer against check and returns it.
func (s *contractServer) send(t *testing.T, req *http.Request) contractAnswer {
	t.Helper()
	resp, err := s.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	answer := contractAnswer{status: resp.StatusCode, header: resp.Header, body: body}
	s.check(t, req.Method, req.URL.Path, answer)
	return answer
}

// do sends c and returns the answer.
func (s *contractServer) do(t *testing.T, c contractCall) contractAnswer {
	t.Helper()
	return s.send(t, s.request(t, c))
}

// check holds one answer against what every answer of the handler has to,
// whatever was asked (HR-E1, HR-E2, HR-E4, HR-E7): the two headers of every
// response, no CORS header, cookie or redirect, a JSON body with the documented
// members, and no player ID outside the two answers that carry one.
func (s *contractServer) check(t *testing.T, method, path string, a contractAnswer) {
	t.Helper()
	where := fmt.Sprintf("%s %s: status %d", method, path, a.status)
	for name, want := range map[string]string{"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"} {
		if got := a.header.Values(name); !slices.Equal(got, []string{want}) {
			t.Errorf("%s: %s %q, want %q", where, name, got, want)
		}
	}
	for name := range a.header {
		if strings.HasPrefix(name, "Access-Control-") || name == "Set-Cookie" || name == "Location" {
			t.Errorf("%s: the header %s is set", where, name)
		}
	}
	if a.status >= 300 && a.status < 400 {
		t.Errorf("%s: a redirect", where)
	}

	contentType := a.header.Values("Content-Type")
	switch {
	case a.status == http.StatusNoContent:
		if len(contentType) != 0 || len(a.body) != 0 {
			t.Errorf("%s: Content-Type %q and body %q, want none", where, contentType, a.body)
		}
	default:
		if !slices.Equal(contentType, []string{"application/json"}) {
			t.Errorf("%s: Content-Type %q, want application/json", where, contentType)
		}
		if method == http.MethodHead {
			if len(a.body) != 0 {
				t.Errorf("%s: body %q on a HEAD", where, a.body)
			}
		} else if !json.Valid(a.body) {
			t.Errorf("%s: body %q is not JSON", where, a.body)
		}
	}

	if a.status == http.StatusTooManyRequests {
		values := a.header.Values("Retry-After")
		if len(values) != 1 {
			t.Errorf("%s: Retry-After %q, want one value", where, values)
		} else if seconds, err := strconv.Atoi(values[0]); err != nil || seconds < 1 {
			t.Errorf("%s: Retry-After %q, want whole seconds", where, values[0])
		}
	}
	if a.status == http.StatusMethodNotAllowed && len(a.header.Values("Allow")) != 1 {
		t.Errorf("%s: Allow %q, want one value", where, a.header.Values("Allow"))
	}
	if a.status >= http.StatusBadRequest && method != http.MethodHead {
		contractCheckError(t, where, path, a)
	}
	s.checkNoID(t, method, path, where, a)
}

// contractCheckError checks the body of a refusal: the error envelope with the
// members of its code and no other (HR-E2), or the body of an unhealthy server,
// which is not an envelope (HR-S7). The statuses are those of respondCodeTable.
func contractCheckError(t *testing.T, where, path string, a contractAnswer) {
	t.Helper()
	if a.status == http.StatusServiceUnavailable && path == contractHealthz {
		if got := string(a.body); got != `{"status":"unavailable"}`+"\n" {
			t.Errorf("%s: body %q", where, got)
		}
		return
	}
	envelope := respondObject(t, a.body)
	if keys := respondKeys(envelope); !slices.Equal(keys, []string{"error"}) {
		t.Errorf("%s: members %q, want error", where, keys)
	}
	object := respondErrorObject(t, envelope)
	code, _ := object["code"].(string)
	want := []string{"code"}
	switch code {
	case "rate_limited":
		want = []string{"code", "limit"}
	case "invalid_program":
		want = []string{"code", "details"}
		details, ok := object["details"].([]any)
		if !ok {
			t.Errorf("%s: details %v is not a list", where, object["details"])
		}
		for _, detail := range details {
			members, ok := detail.(map[string]any)
			if !ok || !slices.Equal(respondKeys(members), []string{"code", "path"}) {
				t.Errorf("%s: detail %v, want code and path only", where, detail)
			}
		}
	}
	if keys := respondKeys(object); !slices.Equal(keys, want) {
		t.Errorf("%s: members of the error %q, want %q", where, keys, want)
	}
	known := false
	for _, row := range respondCodeTable {
		known = known || row.name == code && row.status == a.status
	}
	if !known {
		t.Errorf("%s: code %q does not belong to this status", where, code)
	}
}

// checkNoID holds an answer against HR-E7: a player ID, and the member that
// names one, is in the answer to a creation or to a recovery and in no other.
// The ID of such an answer is recorded for the answers that follow.
func (s *contractServer) checkNoID(t *testing.T, method, path, where string, a contractAnswer) {
	t.Helper()
	gives := method == http.MethodPost &&
		(path == playersCreatePath && a.status == http.StatusCreated ||
			path == playersRecoverPath && a.status == http.StatusOK)
	if gives {
		var given struct {
			PlayerID string `json:"player_id"`
		}
		if err := json.Unmarshal(a.body, &given); err != nil || given.PlayerID == "" {
			t.Errorf("%s: no player ID in %q", where, a.body)
			return
		}
		s.ids[given.PlayerID] = true
		return
	}
	var sent strings.Builder
	sent.Write(a.body)
	for name, values := range a.header {
		sent.WriteString("\n" + name + ": " + strings.Join(values, ", "))
	}
	if strings.Contains(sent.String(), "player_id") {
		t.Errorf("%s: the answer names a player ID: %q", where, sent.String())
	}
	for id := range s.ids {
		if strings.Contains(sent.String(), id) {
			t.Errorf("%s: the answer holds a player ID: %q", where, sent.String())
		}
	}
}

// dial opens a connection of its own to the server, for what a client does not
// send or does not show.
func (s *contractServer) dial(t *testing.T) (net.Conn, *bufio.Reader) {
	t.Helper()
	conn, err := net.DialTimeout("tcp", s.addr, contractWaitLimit)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	if err := conn.SetDeadline(time.Now().Add(contractWaitLimit)); err != nil {
		t.Fatal(err)
	}
	return conn, bufio.NewReader(conn)
}

// read reads from r the answer to a request with method for path and holds it
// against check. closing says that the server announced that it closes the
// connection.
func (s *contractServer) read(t *testing.T, r *bufio.Reader, method, path string) (answer contractAnswer, closing bool) {
	t.Helper()
	resp, err := http.ReadResponse(r, &http.Request{Method: method})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	answer = contractAnswer{status: resp.StatusCode, header: resp.Header, body: body}
	s.check(t, method, path, answer)
	return answer, resp.Close
}

// contractWrite writes text to conn.
func contractWrite(t *testing.T, conn net.Conn, text string) {
	t.Helper()
	if _, err := io.WriteString(conn, text); err != nil {
		t.Fatal(err)
	}
}

// contractCreated is what the answer to a creation holds.
type contractCreated struct {
	PlayerID     string `json:"player_id"`
	Nickname     string `json:"nickname"`
	Avatar       string `json:"avatar"`
	RecoveryCode string `json:"recovery_code"`
}

// create creates a player through the API.
func (s *contractServer) create(t *testing.T, body string) contractCreated {
	t.Helper()
	answer := s.do(t, contractCall{method: http.MethodPost, target: playersCreatePath, body: body})
	if answer.status != http.StatusCreated {
		t.Fatalf("creation: status %d, body %q", answer.status, answer.body)
	}
	var created contractCreated
	if err := json.Unmarshal(answer.body, &created); err != nil {
		t.Fatal(err)
	}
	return created
}

// run submits program for one version of a level with the bearer of player.
func (s *contractServer) run(t *testing.T, player, level string, version int, program string) contractAnswer {
	t.Helper()
	return s.do(t, contractCall{
		method: http.MethodPost, target: runsTarget, player: player, body: runsBody(level, version, program),
	})
}

// contractWant checks the status and the exact body of an answer.
func contractWant(t *testing.T, a contractAnswer, status int, body string) {
	t.Helper()
	if a.status != status || string(a.body) != body {
		t.Errorf("status %d body %q, want %d %q", a.status, a.body, status, body)
	}
}

// contractRefusal is the body of an error that has no member besides its code.
func contractRefusal(code string) string { return `{"error":{"code":"` + code + `"}}` + "\n" }

// contractLimited is the body of a request that the limit called name refuses.
func contractLimited(name string) string {
	return `{"error":{"code":"rate_limited","limit":"` + name + `"}}` + "\n"
}

// contractBadProgram is the body of a program with one problem, at path.
func contractBadProgram(path string) string {
	return `{"error":{"code":"invalid_program","details":[{"code":"invalid_value","path":"` + path + `"}]}}` + "\n"
}

// contractList is the body of a pathway list with the entries of rows.
func contractList(rows ...string) string {
	return `{"pathway":"explorer","levels":[` + strings.Join(rows, ",") + "]}\n"
}

// contractProfile is the profile body of a created player with language.
func contractProfile(created contractCreated, language string) string {
	return fmt.Sprintf(`{"nickname":%q,"avatar":%q,"language":%q}`+"\n", created.Nickname, created.Avatar, language)
}

// contractClientForm returns the body that a read of the latest version of level
// id has to be: the client form of it as st reads it back.
func contractClientForm(t *testing.T, st *store.Store, id string) string {
	t.Helper()
	level, err := st.LevelByID(id)
	if err != nil {
		t.Fatal(err)
	}
	client, err := rules.ToClient(level)
	if err != nil {
		t.Fatal(err)
	}
	body, err := rules.EncodeClientLevel(client)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

// The level of serverTable's level read.
const contractFirst = "explorer-straight-run"

// contractSeeded returns a store with a tree of three explorer levels and one
// builder level, and the path of its database. The first explorer level is the
// one that serverTable reads.
func contractSeeded(t *testing.T) (*store.Store, string) {
	t.Helper()
	st, path := fixtureOpenStore(t)
	explorer := []string{contractFirst, "explorer-second", "explorer-third"}
	builder := []string{"builder-straight-run"}
	documents := append(fixtureLevels(t, levelsExplorer, explorer...), fixtureLevels(t, levelsBuilder, builder...)...)
	fixtureImport(t, st, documents, fixtureOrder{levelsExplorer: explorer, levelsBuilder: builder}, nil)
	return st, path
}

// contractBody returns a body that the route of pattern accepts. code is the
// recovery code for the recovery route. A route that defines no body gets none.
func contractBody(pattern, code string) string {
	switch pattern {
	case playersCreateRoute:
		return `{}`
	case playersRecoverRoute:
		return `{"code":"` + code + `"}`
	case "PATCH " + playersMePath:
		return `{"language":"en"}`
	case runsRoute:
		return runsBody(contractFirst, 1, runsMoves(4))
	}
	return ""
}

// contractOpenRoutes is HR-A3 written out: the only routes that need no bearer.
var contractOpenRoutes = []string{"GET /healthz", playersCreateRoute, playersRecoverRoute}

// contractSuccess is the status of a request that a route accepts.
var contractSuccess = map[string]int{
	playersCreateRoute:        http.StatusCreated,
	playersRecoverRoute:       http.StatusOK,
	"POST " + playersCodePath: http.StatusOK,
	"GET " + playersMePath:    http.StatusOK,
	"PATCH " + playersMePath:  http.StatusOK,
	"DELETE " + playersMePath: http.StatusNoContent,
	levelsListRoute:           http.StatusOK,
	levelsReadRoute:           http.StatusOK,
	runsRoute:                 http.StatusOK,
	"GET " + contractHealthz:  http.StatusOK,
}

// HR-A2, HR-A3: every route of the table on a running server, with and without a
// bearer. A route that is added to serverTable needs its status in
// contractSuccess.
func TestContractEveryRouteWithAndWithoutABearer(t *testing.T) {
	var open []string
	for _, row := range serverTable {
		if !row.bearer {
			open = append(open, row.pattern)
		}
	}
	slices.Sort(open)
	if !slices.Equal(open, contractOpenRoutes) {
		t.Fatalf("routes without a bearer %q, want %q", open, contractOpenRoutes)
	}

	st, _ := contractSeeded(t)
	s := contractServe(t, Options{Store: st})

	known := authCreate(t, st, middlewareID)
	s.ids[known] = true
	gone := s.create(t, `{}`).PlayerID
	contractWant(t, s.do(t, contractCall{method: http.MethodDelete, target: playersMePath, player: gone}),
		http.StatusNoContent, "")

	refusals := []struct {
		name   string
		fields []string
		query  string
	}{
		{"no Authorization field", nil, ""},
		{"the ID in the query only", nil, "?bearer=" + known},
		{"another scheme", []string{"Basic " + known}, ""},
		{"31 characters", []string{"Bearer " + known[:31]}, ""},
		{"33 characters", []string{"Bearer " + known + "0"}, ""},
		{"upper case", []string{"Bearer " + strings.ToUpper(known)}, ""},
		{"not hexadecimal", []string{"Bearer " + known[:31] + "g"}, ""},
		{"an unknown ID", []string{"Bearer " + authUnknownID}, ""},
		{"a deleted ID", []string{"Bearer " + gone}, ""},
		{"two fields", []string{"Bearer " + known, "Bearer " + known}, ""},
	}
	// Besides the two that net/http adds, these are all the headers of a 401.
	unauthorized := http.Header{
		"Cache-Control":          {"no-store"},
		"Content-Type":           {"application/json"},
		"X-Content-Type-Options": {"nosniff"},
	}

	for _, row := range serverTable {
		t.Run(row.pattern, func(t *testing.T) {
			status, ok := contractSuccess[row.pattern]
			if !ok {
				t.Fatal("the route has no case in contractSuccess")
			}
			call := func(t *testing.T) contractCall {
				code := ""
				if row.pattern == playersRecoverRoute {
					code = s.create(t, `{}`).RecoveryCode
				}
				return contractCall{method: row.method, target: row.target, body: contractBody(row.pattern, code)}
			}

			if !row.bearer {
				for _, fields := range [][]string{nil, {"Bearer " + authUnknownID}, {"Basic " + known}} {
					req := s.request(t, call(t))
					for _, field := range fields {
						req.Header.Add("Authorization", field)
					}
					if answer := s.send(t, req); answer.status != status {
						t.Errorf("Authorization %q: status %d, want %d, body %q", fields, answer.status, status, answer.body)
					}
				}
				return
			}

			for _, refusal := range refusals {
				c := call(t)
				c.target += refusal.query
				req := s.request(t, c)
				for _, field := range refusal.fields {
					req.Header.Add("Authorization", field)
				}
				answer := s.send(t, req)
				if answer.status != http.StatusUnauthorized || string(answer.body) != contractRefusal("unauthorized") {
					t.Errorf("%s: status %d body %q, want the one 401", refusal.name, answer.status, answer.body)
				}
				header := answer.header.Clone()
				header.Del("Date")
				header.Del("Content-Length")
				if !maps.EqualFunc(header, unauthorized, slices.Equal[[]string]) {
					t.Errorf("%s: headers %v, want %v", refusal.name, header, unauthorized)
				}
			}
			c := call(t)
			c.player = s.create(t, `{}`).PlayerID
			if answer := s.do(t, c); answer.status != status {
				t.Errorf("with a bearer: status %d, want %d, body %q", answer.status, status, answer.body)
			}
		})
	}

	// No refused request had an effect on the player that it named.
	player, err := st.FindPlayer(known)
	if err != nil || player.Language != "id" {
		t.Errorf("the refused requests changed the player: language %q, error %v", player.Language, err)
	}
}

// HR-E3, HR-E4: what the route layer answers by itself on a running server is
// the JSON envelope with the headers of every answer. The paths and methods are
// those of serverTable. No route takes PUT or OPTIONS.
func TestContractTheRoutersOwnAnswersCarryTheHeaders(t *testing.T) {
	st := authOpenStore(t)
	s := contractServe(t, Options{Store: st})
	player := s.create(t, `{}`).PlayerID

	t.Run("an unknown or unclean path", func(t *testing.T) {
		paths := []string{
			"/", "/api", "/api/v1", "/api/v1/unknown", "/api/v2/runs", "/healthz/",
			"/api/v1/players/", "/api/v1/players/me/", "/api/v1/levels", "/api/v1/runs/1",
			"/api/v1/levels/" + authUnknownID + "/extra",
			"//healthz", "/api//v1/runs", "/api/v1/levels/../players/me",
		}
		for _, method := range []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodOptions} {
			for _, path := range paths {
				contractWant(t, s.do(t, contractCall{method: method, target: path, player: player}),
					http.StatusNotFound, contractRefusal("not_found"))
			}
		}
	})

	t.Run("a wrong method and a preflight", func(t *testing.T) {
		methods := map[string][]string{}
		for _, row := range serverTable {
			methods[row.target] = append(methods[row.target], row.method)
			if row.method == http.MethodGet {
				methods[row.target] = append(methods[row.target], http.MethodHead)
			}
		}
		for target, allowed := range methods {
			slices.Sort(allowed)
			allow := strings.Join(allowed, ", ")
			for _, method := range []string{http.MethodPut, http.MethodOptions} {
				req := s.request(t, contractCall{method: method, target: target})
				if method == http.MethodOptions {
					req.Header.Set("Access-Control-Request-Method", allowed[0])
				}
				answer := s.send(t, req)
				contractWant(t, answer, http.StatusMethodNotAllowed, contractRefusal("method_not_allowed"))
				if got := answer.header.Get("Allow"); got != allow {
					t.Errorf("%s %s: Allow %q, want %q", method, target, got, allow)
				}
			}
		}
	})

	t.Run("HEAD", func(t *testing.T) {
		cases := []struct {
			target string
			player string
			status int
		}{
			{contractHealthz, "", http.StatusOK},
			{playersMePath, "", http.StatusUnauthorized},
			{playersMePath, player, http.StatusOK},
			{runsTarget, player, http.StatusMethodNotAllowed},
			{"/api/v1/unknown", player, http.StatusNotFound},
		}
		for _, tc := range cases {
			answer := s.do(t, contractCall{method: http.MethodHead, target: tc.target, player: tc.player})
			if answer.status != tc.status {
				t.Errorf("HEAD %s: status %d, want %d", tc.target, answer.status, tc.status)
			}
		}
	})

	t.Run("a target that is not a path", func(t *testing.T) {
		cases := []struct {
			method string
			target string
			host   string
			path   string
			status int
			code   string
		}{
			{http.MethodOptions, "*", s.addr, "*", http.StatusBadRequest, "invalid_request"},
			{http.MethodGet, "*", s.addr, "*", http.StatusBadRequest, "invalid_request"},
			{http.MethodConnect, "example.invalid:1", "example.invalid:1", "", http.StatusNotFound, "not_found"},
		}
		for _, tc := range cases {
			conn, r := s.dial(t)
			contractWrite(t, conn, tc.method+" "+tc.target+" HTTP/1.1\r\nHost: "+tc.host+"\r\n\r\n")
			answer, _ := s.read(t, r, tc.method, tc.path)
			contractWant(t, answer, tc.status, contractRefusal(tc.code))
		}
	})
}

// errContractBroken is the failure of contractBrokenStore. No answer may hold
// its text.
var errContractBroken = errors.New("contract: a detail of the failure, file stepwise.db")

// contractBrokenStore is a store in which one method fails. The lookup of
// authentication, the first FindPlayer of a request, still succeeds; the test
// sends one request to each.
type contractBrokenStore struct {
	Store
	method  string
	lookups atomic.Int32
}

func (s *contractBrokenStore) FindPlayer(id string) (store.Player, error) {
	if s.lookups.Add(1) > 1 && s.method == "FindPlayer" {
		return store.Player{}, errContractBroken
	}
	return s.Store.FindPlayer(id)
}

func (s *contractBrokenStore) CreatePlayer(language string, opts ...store.PlayerOption) (store.Player, string, error) {
	if s.method == "CreatePlayer" {
		return store.Player{}, "", errContractBroken
	}
	return s.Store.CreatePlayer(language, opts...)
}

func (s *contractBrokenStore) RecoverPlayer(code string) (string, error) {
	if s.method == "RecoverPlayer" {
		return "", errContractBroken
	}
	return s.Store.RecoverPlayer(code)
}

func (s *contractBrokenStore) ReplaceRecoveryCode(id string, opts ...store.PlayerOption) (string, error) {
	if s.method == "ReplaceRecoveryCode" {
		return "", errContractBroken
	}
	return s.Store.ReplaceRecoveryCode(id, opts...)
}

func (s *contractBrokenStore) SetLanguage(id, language string) error {
	if s.method == "SetLanguage" {
		return errContractBroken
	}
	return s.Store.SetLanguage(id, language)
}

func (s *contractBrokenStore) DeletePlayer(id string) error {
	if s.method == "DeletePlayer" {
		return errContractBroken
	}
	return s.Store.DeletePlayer(id)
}

func (s *contractBrokenStore) SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...store.PlayerOption) error {
	if s.method == "SaveResult" {
		return errContractBroken
	}
	return s.Store.SaveResult(playerID, levelID, levelVersion, blocks, star, opts...)
}

func (s *contractBrokenStore) ListProgress(playerID, pathway string) ([]store.Progress, error) {
	if s.method == "ListProgress" {
		return nil, errContractBroken
	}
	return s.Store.ListProgress(playerID, pathway)
}

func (s *contractBrokenStore) PathwayLevels(pathway string) ([]rules.Level, error) {
	if s.method == "PathwayLevels" {
		return nil, errContractBroken
	}
	return s.Store.PathwayLevels(pathway)
}

func (s *contractBrokenStore) LevelByID(id string) (rules.Level, error) {
	if s.method == "LevelByID" {
		return rules.Level{}, errContractBroken
	}
	return s.Store.LevelByID(id)
}

func (s *contractBrokenStore) LevelByIDVersion(id string, version int) (rules.Level, error) {
	if s.method == "LevelByIDVersion" {
		return rules.Level{}, errContractBroken
	}
	return s.Store.LevelByIDVersion(id, version)
}

// HR-E7, HR-S7: a failure gives 500 internal_error with nothing of the error,
// and 503 with its own body on the health route.
func TestContractAFailureAnswersWithoutDetail(t *testing.T) {
	t.Run("a closed database, every route", func(t *testing.T) {
		st := authOpenStore(t)
		player, _, err := st.CreatePlayer("")
		if err != nil {
			t.Fatal(err)
		}
		s := contractServe(t, Options{Store: st})
		s.ids[player.ID] = true
		if err := st.Close(); err != nil {
			t.Fatal(err)
		}
		for _, row := range serverTable {
			c := contractCall{method: row.method, target: row.target, body: contractBody(row.pattern, "ABC123")}
			if row.bearer {
				c.player = player.ID
			}
			if row.pattern == "GET "+contractHealthz {
				contractWant(t, s.do(t, c), http.StatusServiceUnavailable, `{"status":"unavailable"}`+"\n")
				continue
			}
			contractWant(t, s.do(t, c), http.StatusInternalServerError, contractRefusal("internal_error"))
		}
	})

	t.Run("one store call fails", func(t *testing.T) {
		st, path := contractSeeded(t)
		db := runsOpenDB(t, path)
		player, code, err := st.CreatePlayer("")
		if err != nil {
			t.Fatal(err)
		}
		recoverBody := contractBody(playersRecoverRoute, code)
		run := runsBody(contractFirst, 1, runsMoves(4))
		cases := []struct {
			method string
			call   contractCall
		}{
			{"CreatePlayer", contractCall{method: "POST", target: playersCreatePath, body: `{}`}},
			{"RecoverPlayer", contractCall{method: "POST", target: playersRecoverPath, body: recoverBody}},
			{"ReplaceRecoveryCode", contractCall{method: "POST", target: playersCodePath, player: player.ID}},
			{"FindPlayer", contractCall{method: "GET", target: playersMePath, player: player.ID}},
			{"SetLanguage", contractCall{method: "PATCH", target: playersMePath, player: player.ID, body: `{"language":"en"}`}},
			{"FindPlayer", contractCall{method: "PATCH", target: playersMePath, player: player.ID, body: `{"language":"en"}`}},
			{"DeletePlayer", contractCall{method: "DELETE", target: playersMePath, player: player.ID}},
			{"PathwayLevels", contractCall{method: "GET", target: levelsListTarget(levelsExplorer), player: player.ID}},
			{"ListProgress", contractCall{method: "GET", target: levelsListTarget(levelsExplorer), player: player.ID}},
			{"LevelByID", contractCall{method: "GET", target: levelsReadTarget(contractFirst), player: player.ID}},
			{"PathwayLevels", contractCall{method: "GET", target: levelsReadTarget(contractFirst), player: player.ID}},
			{"LevelByID", contractCall{method: "POST", target: runsTarget, player: player.ID, body: run}},
			{"LevelByIDVersion", contractCall{method: "POST", target: runsTarget, player: player.ID, body: runsBody(contractFirst, 2, runsMoves(4))}},
			{"PathwayLevels", contractCall{method: "POST", target: runsTarget, player: player.ID, body: run}},
			{"ListProgress", contractCall{method: "POST", target: runsTarget, player: player.ID, body: run}},
			{"SaveResult", contractCall{method: "POST", target: runsTarget, player: player.ID, body: run}},
		}
		for _, tc := range cases {
			t.Run(tc.method+" "+tc.call.method+" "+tc.call.target, func(t *testing.T) {
				s := contractServe(t, Options{Store: &contractBrokenStore{Store: st, method: tc.method}})
				s.ids[player.ID] = true
				contractWant(t, s.do(t, tc.call), http.StatusInternalServerError, contractRefusal("internal_error"))
			})
		}
		// A run whose save fails stores nothing.
		runsCheckRows(t, db)
	})

	t.Run("a panic", func(t *testing.T) {
		s := contractServe(t, Options{ExtraRoutes: middlewareHandle("GET /contract/panic",
			func(http.ResponseWriter, *http.Request) { panic("contract: a detail of the panic") })})
		contractWant(t, s.do(t, contractCall{method: http.MethodGet, target: "/contract/panic"}),
			http.StatusInternalServerError, contractRefusal("internal_error"))
	})
}

// HR-E1, HR-E2: every code of the vocabulary as a running server sends it, with
// its status and the exact bytes of its body. The codes that are reached are
// compared with respondCodeTable, so a new code has to be reached here too.
func TestContractEveryCodeHasItsStatusAndOnlyItsMembers(t *testing.T) {
	st, _ := contractSeeded(t)
	explorer := []string{contractFirst, "explorer-second", "explorer-third"}
	documents := append(fixtureLevels(t, levelsExplorer, explorer...), fixtureLevels(t, levelsBuilder, "builder-straight-run")...)
	documents = append(documents, fixtureDocument(t, levelsExplorer, "explorer-second", 2))
	fixtureImport(t, st, documents, fixtureOrder{levelsExplorer: explorer, levelsBuilder: {"builder-straight-run"}}, nil)

	reached := map[string]bool{}
	want := func(t *testing.T, a contractAnswer, status int, code, body string) {
		t.Helper()
		contractWant(t, a, status, body)
		reached[code] = true
	}
	plain := func(t *testing.T, a contractAnswer, status int, code string) {
		t.Helper()
		want(t, a, status, code, contractRefusal(code))
	}

	s := contractServe(t, Options{Store: st, LimitConfig: runsAmple()})
	player := s.create(t, `{}`).PlayerID
	create := func(body, contentType string) contractAnswer {
		return s.do(t, contractCall{method: "POST", target: playersCreatePath, body: body, contentType: contentType})
	}
	get := func(target string) contractAnswer {
		return s.do(t, contractCall{method: "GET", target: target, player: player})
	}
	plain(t, create(`{"x":1}`, ""), 400, "invalid_request")
	plain(t, s.do(t, contractCall{method: "GET", target: playersMePath}), 401, "unauthorized")
	plain(t, s.run(t, player, "explorer-third", 1, runsMoves(4)), 403, "level_locked")
	plain(t, get("/api/v1/unknown"), 404, "not_found")
	plain(t, get(levelsListTarget("other")), 404, "unknown_pathway")
	plain(t, get(levelsReadTarget("no-such-level")), 404, "unknown_level")
	plain(t, s.do(t, contractCall{method: "POST", target: playersRecoverPath, body: `{"code":"ABCDEF"}`}), 404, "recovery_failed")
	plain(t, get(runsTarget), 405, "method_not_allowed")
	plain(t, s.run(t, player, "explorer-second", 1, runsMoves(4)), 409, "level_version_outdated")
	plain(t, create(playersOversized("language"), ""), 413, "request_too_large")
	plain(t, create(`{}`, "text/plain"), 415, "unsupported_media_type")
	plain(t, create(`{"language":"fr"}`, ""), 422, "invalid_language")
	want(t, s.run(t, player, contractFirst, 1, runsProgram(runsRepeat(2, runsMove))), 422,
		"invalid_program", contractBadProgram("blocks[0].type"))

	// One server for each limit, so that no two cases share a bucket.
	one := limitsHourly(1)
	t.Run("profile_create_ip", func(t *testing.T) {
		s := contractServe(t, Options{Store: st, LimitConfig: limit.Config{ProfileCreateIP: one}})
		s.create(t, `{}`)
		want(t, s.do(t, contractCall{method: "POST", target: playersCreatePath, body: `{}`}), 429,
			"rate_limited", contractLimited("profile_create_ip"))
	})
	for name, cfg := range map[string]limit.Config{
		"run_player": {RunPlayer: one},
		"run_ip":     {RunIP: one},
	} {
		t.Run(name, func(t *testing.T) {
			s := contractServe(t, Options{Store: st, LimitConfig: cfg})
			player := s.create(t, `{}`).PlayerID
			if a := s.run(t, player, contractFirst, 1, runsMoves(1)); a.status != http.StatusOK {
				t.Fatalf("the first run: status %d", a.status)
			}
			want(t, s.run(t, player, contractFirst, 1, runsMoves(1)), 429, "rate_limited", contractLimited(name))
		})
	}
	recovery := contractCall{method: "POST", target: playersRecoverPath, body: `{"code":"ABCDEF"}`}
	t.Run("recovery_ip", func(t *testing.T) {
		s := contractServe(t, Options{Store: st, LimitConfig: limit.Config{RecoveryIP: one}})
		plain(t, s.do(t, recovery), 404, "recovery_failed")
		want(t, s.do(t, recovery), 429, "rate_limited", contractLimited("recovery_ip"))
	})
	t.Run("recovery_blocked", func(t *testing.T) {
		s := contractServe(t, Options{Store: st, CapConfig: limit.CapConfig{Threshold: 1}})
		plain(t, s.do(t, recovery), 404, "recovery_failed")
		plain(t, s.do(t, recovery), 429, "recovery_blocked")
	})
	t.Run("internal_error", func(t *testing.T) {
		closed := authOpenStore(t)
		s := contractServe(t, Options{Store: closed})
		if err := closed.Close(); err != nil {
			t.Fatal(err)
		}
		plain(t, s.do(t, contractCall{method: "GET", target: playersMePath, player: authUnknownID}), 500, "internal_error")
	})

	var codes []string
	for _, row := range respondCodeTable {
		codes = append(codes, row.name)
	}
	slices.Sort(codes)
	if got := slices.Sorted(maps.Keys(reached)); !slices.Equal(got, codes) {
		t.Errorf("codes reached %q, want %q", got, codes)
	}
}

// contractPair is a request that fails two checks, with the answer of the
// earlier one, and a request that fails only the later one, which shows that the
// later failure is real (HR-L9).
type contractPair struct {
	name        string
	both        contractCall
	status      int
	body        string
	later       contractCall
	laterStatus int
	laterBody   string
}

// contractCheckOrder sends the two requests of each pair.
func contractCheckOrder(t *testing.T, s *contractServer, pairs []contractPair) {
	t.Helper()
	for _, pair := range pairs {
		t.Run(pair.name, func(t *testing.T) {
			contractWant(t, s.do(t, pair.both), pair.status, pair.body)
			contractWant(t, s.do(t, pair.later), pair.laterStatus, pair.laterBody)
		})
	}
}

// contractNotJSON is a body over the cap that is not JSON either.
func contractNotJSON() string { return "{" + strings.Repeat("a", decodeBodyCap) }

// HR-L9, the run route: route or method, bearer, body size, content type,
// envelope, program, unknown level or version, outdated version, lock, the
// program against the level. The limits have their own test.
func TestContractPrecedenceOfARun(t *testing.T) {
	st, path := fixtureOpenStore(t)
	db := runsOpenDB(t, path)
	// "second" and "gone" get a second version; "gone" is then retired.
	v1 := fixtureLevels(t, levelsExplorer, "first", "second", "third", "gone")
	v2 := append(slices.Clone(v1),
		fixtureDocument(t, levelsExplorer, "second", 2), fixtureDocument(t, levelsExplorer, "gone", 2))
	all := fixtureOrder{levelsExplorer: {"first", "second", "third", "gone"}}
	fixtureImport(t, st, v1, all, nil)
	fixtureImport(t, st, v2, all, nil)
	fixtureImport(t, st, v2, fixtureOrder{levelsExplorer: {"first", "second", "third"}},
		fixtureOrder{levelsExplorer: {"gone"}})

	s := contractServe(t, Options{Store: st, LimitConfig: runsAmple()})
	player := s.create(t, `{}`).PlayerID

	post := func(player, body string) contractCall {
		return contractCall{method: "POST", target: runsTarget, player: player, body: body}
	}
	typed := func(player, body string) contractCall {
		c := post(player, body)
		c.contentType = "text/plain"
		return c
	}
	run := func(level string, version int, program string) contractCall {
		return post(player, runsBody(level, version, program))
	}
	good := runsMoves(4)
	// A problem that the parsing of the program finds, and one that only the
	// rules of the level find: one block more than max_blocks.
	unparsable := runsProgram(`{"type":"dance"}`)
	tooLong := runsMoves(13)
	extra := `{"level_id":"first","level_version":1,"program":` + unparsable + `,"outcome":"reached_goal"}`
	oversized := runsBody("first", 1, runsMoves(1100))

	var (
		unauthorized = contractRefusal("unauthorized")
		tooLarge     = contractRefusal("request_too_large")
		media        = contractRefusal("unsupported_media_type")
		envelope     = contractRefusal("invalid_request")
		unparsed     = contractBadProgram("blocks[0].type")
		unknown      = contractRefusal("unknown_level")
		outdated     = contractRefusal("level_version_outdated")
		locked       = contractRefusal("level_locked")
		overMax      = contractBadProgram("blocks")
	)
	contractCheckOrder(t, s, []contractPair{
		{"no route before the bearer",
			contractCall{method: "POST", target: runsTarget + "/1"}, 404, contractRefusal("not_found"),
			post("", runsBody("first", 1, good)), 401, unauthorized},
		{"the method before the bearer",
			contractCall{method: "PUT", target: runsTarget}, 405, contractRefusal("method_not_allowed"),
			post("", runsBody("first", 1, good)), 401, unauthorized},
		{"the bearer before the size of the body",
			post("", oversized), 401, unauthorized,
			post(player, oversized), 413, tooLarge},
		{"the bearer before the content type",
			typed("", runsBody("first", 1, good)), 401, unauthorized,
			typed(player, runsBody("first", 1, good)), 415, media},
		{"the bearer before the envelope",
			post("", `{`), 401, unauthorized,
			post(player, `{`), 400, envelope},
		{"the size before the content type",
			typed(player, oversized), 413, tooLarge,
			typed(player, `{}`), 415, media},
		{"the size before the envelope",
			post(player, contractNotJSON()), 413, tooLarge,
			post(player, `{`), 400, envelope},
		{"the content type before the envelope",
			typed(player, `{`), 415, media,
			post(player, `{`), 400, envelope},
		{"the envelope before the program",
			post(player, extra), 400, envelope,
			run("first", 1, unparsable), 422, unparsed},
		{"the program before an unknown level",
			run("no-such-level", 1, unparsable), 422, unparsed,
			run("no-such-level", 1, good), 404, unknown},
		{"the program before the version",
			run("second", 1, unparsable), 422, unparsed,
			run("second", 1, good), 409, outdated},
		{"the program before the lock",
			run("third", 1, unparsable), 422, unparsed,
			run("third", 1, good), 403, locked},
		{"a retired level before the version",
			run("gone", 1, good), 404, unknown,
			run("second", 1, good), 409, outdated},
		{"an unknown version before the version check",
			run("second", 9, good), 404, unknown,
			run("second", 1, good), 409, outdated},
		{"the version before the lock",
			run("second", 1, good), 409, outdated,
			run("second", 2, good), 403, locked},
		{"the version before the rules of the level",
			run("second", 1, tooLong), 409, outdated,
			run("first", 1, tooLong), 422, overMax},
		{"the lock before the rules of the level",
			run("third", 1, tooLong), 403, locked,
			run("first", 1, tooLong), 422, overMax},
	})
	// Nothing that was refused was saved.
	runsCheckRows(t, db)
}

// HR-L9, the run route: the bearer, then the limit of the address, then that of
// the player, then the body.
func TestContractPrecedenceOfTheRunLimits(t *testing.T) {
	st, _ := contractSeeded(t)
	// spent returns a server with the limits of cfg and a player whose one run
	// has taken the token.
	spent := func(t *testing.T, cfg limit.Config) (*contractServer, contractCall) {
		t.Helper()
		s := contractServe(t, Options{Store: st, LimitConfig: cfg})
		c := contractCall{
			method: "POST", target: runsTarget, player: s.create(t, `{}`).PlayerID,
			body: runsBody(contractFirst, 1, runsMoves(1)),
		}
		if a := s.do(t, c); a.status != http.StatusOK {
			t.Fatalf("the first run: status %d, body %q", a.status, a.body)
		}
		return s, c
	}

	t.Run("the bearer before the limits", func(t *testing.T) {
		s, c := spent(t, limit.Config{RunIP: limitsHourly(1)})
		without := c
		without.player = ""
		contractWant(t, s.do(t, without), 401, contractRefusal("unauthorized"))
		contractWant(t, s.do(t, c), 429, contractLimited("run_ip"))
	})
	t.Run("the address before the player", func(t *testing.T) {
		s, c := spent(t, limit.Config{RunIP: limitsHourly(1), RunPlayer: limitsHourly(1)})
		contractWant(t, s.do(t, c), 429, contractLimited("run_ip"))
	})
	t.Run("the limits before the body and the level", func(t *testing.T) {
		s, c := spent(t, limit.Config{RunPlayer: limitsHourly(1)})
		for _, change := range []func(*contractCall){
			func(c *contractCall) { c.body = runsBody(contractFirst, 1, runsMoves(1100)) },
			func(c *contractCall) { c.contentType = "text/plain" },
			func(c *contractCall) { c.body = `{` },
			func(c *contractCall) { c.body = runsBody("explorer-third", 1, runsMoves(4)) },
		} {
			refused := c
			change(&refused)
			contractWant(t, s.do(t, refused), 429, contractLimited("run_player"))
		}
	})
}

// HR-L9, HR-R8, the recovery route: route or method, the block of the cap, the
// limit of the address, the body, the code.
func TestContractPrecedenceOfARecovery(t *testing.T) {
	st := authOpenStore(t)
	_, code := playersSeed(t, st, 10)
	post := func(body, contentType string) contractCall {
		return contractCall{method: "POST", target: playersRecoverPath, body: body, contentType: contentType}
	}
	right := post(contractBody(playersRecoverRoute, code), "")
	wrong := post(`{"code":"000000"}`, "")
	bad := []contractCall{post(playersOversized("code"), ""), post(`{}`, "text/plain"), post(`{`, "")}

	t.Run("the method and the body", func(t *testing.T) {
		s := contractServe(t, Options{Store: st})
		contractWant(t, s.do(t, contractCall{method: "GET", target: playersRecoverPath}),
			405, contractRefusal("method_not_allowed"))
		contractWant(t, s.do(t, post(playersOversized("code"), "text/plain")), 413, contractRefusal("request_too_large"))
		contractWant(t, s.do(t, post(contractNotJSON(), "")), 413, contractRefusal("request_too_large"))
		contractWant(t, s.do(t, post(`{`, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, post(`{`, "")), 400, contractRefusal("invalid_request"))
	})

	t.Run("the limit before the body", func(t *testing.T) {
		s := contractServe(t, Options{Store: st, LimitConfig: limit.Config{RecoveryIP: limitsHourly(1)}})
		contractWant(t, s.do(t, wrong), 404, contractRefusal("recovery_failed"))
		for _, c := range append(slices.Clone(bad), right) {
			contractWant(t, s.do(t, c), 429, contractLimited("recovery_ip"))
		}
	})

	t.Run("a refused body takes a token", func(t *testing.T) {
		s := contractServe(t, Options{Store: st, LimitConfig: limit.Config{RecoveryIP: limitsHourly(2)}})
		contractWant(t, s.do(t, post(`{`, "")), 400, contractRefusal("invalid_request"))
		contractWant(t, s.do(t, post(`{}`, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, wrong), 429, contractLimited("recovery_ip"))
	})

	// The cap trips at one failure, so a refused body that counted as one would
	// block the request after it.
	t.Run("a refused body is no failed attempt", func(t *testing.T) {
		s := contractServe(t, Options{Store: st, CapConfig: limit.CapConfig{Threshold: 1}})
		contractWant(t, s.do(t, post(`{`, "")), 400, contractRefusal("invalid_request"))
		contractWant(t, s.do(t, post(`{}`, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, wrong), 404, contractRefusal("recovery_failed"))
		contractWant(t, s.do(t, wrong), 429, contractRefusal("recovery_blocked"))
	})

	t.Run("the block before the limit and the body", func(t *testing.T) {
		s := contractServe(t, Options{
			Store:       st,
			LimitConfig: limit.Config{RecoveryIP: limitsHourly(1)},
			CapConfig:   limit.CapConfig{Threshold: 1},
		})
		contractWant(t, s.do(t, wrong), 404, contractRefusal("recovery_failed"))
		for _, c := range append(slices.Clone(bad), right) {
			contractWant(t, s.do(t, c), 429, contractRefusal("recovery_blocked"))
		}
		contractWant(t, s.do(t, contractCall{method: "GET", target: playersRecoverPath}),
			405, contractRefusal("method_not_allowed"))
		// The right code was refused while blocked and was not used up.
		if _, err := st.RecoverPlayer(code); err != nil {
			t.Errorf("the code after a blocked request: %v", err)
		}
	})
}

// HR-L9, the other routes: a creation checks its limit, the body and then the
// language; a change of the profile checks the bearer, the body and then the
// language; a route that defines no body does not read one.
func TestContractPrecedenceOfTheOtherRoutes(t *testing.T) {
	st, path := contractSeeded(t)
	db := runsOpenDB(t, path)
	s := contractServe(t, Options{Store: st})
	french := `{"language":"fr"}`
	unknownMember := `{"language":"fr","x":1}`

	t.Run("a creation", func(t *testing.T) {
		post := func(body, contentType string) contractCall {
			return contractCall{method: "POST", target: playersCreatePath, body: body, contentType: contentType}
		}
		contractWant(t, s.do(t, contractCall{method: "GET", target: playersCreatePath}),
			405, contractRefusal("method_not_allowed"))
		contractWant(t, s.do(t, post(playersOversized("language"), "text/plain")), 413, contractRefusal("request_too_large"))
		contractWant(t, s.do(t, post(`{`, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, post(french, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, post(unknownMember, "")), 400, contractRefusal("invalid_request"))
		contractWant(t, s.do(t, post(french, "")), 422, contractRefusal("invalid_language"))
		if n := playersRows(t, db); n != 0 {
			t.Errorf("%d players after refused creations, want none", n)
		}

		limited := contractServe(t, Options{Store: st, LimitConfig: limit.Config{ProfileCreateIP: limitsHourly(1)}})
		limited.create(t, `{}`)
		for _, c := range []contractCall{
			post(playersOversized("language"), ""), post(`{}`, "text/plain"), post(`{`, ""), post(french, ""),
		} {
			contractWant(t, limited.do(t, c), 429, contractLimited("profile_create_ip"))
		}
	})

	t.Run("a change of the profile", func(t *testing.T) {
		player := s.create(t, `{}`).PlayerID
		patch := func(player, body, contentType string) contractCall {
			return contractCall{method: "PATCH", target: playersMePath, player: player, body: body, contentType: contentType}
		}
		for _, c := range []contractCall{
			patch("", playersOversized("language"), ""), patch("", french, "text/plain"),
			patch("", `{`, ""), patch("", french, ""),
		} {
			contractWant(t, s.do(t, c), 401, contractRefusal("unauthorized"))
		}
		contractWant(t, s.do(t, patch(player, playersOversized("language"), "text/plain")),
			413, contractRefusal("request_too_large"))
		contractWant(t, s.do(t, patch(player, `{`, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, patch(player, french, "text/plain")), 415, contractRefusal("unsupported_media_type"))
		contractWant(t, s.do(t, patch(player, unknownMember, "")), 400, contractRefusal("invalid_request"))
		contractWant(t, s.do(t, patch(player, french, "")), 422, contractRefusal("invalid_language"))
		if row := playersReadRow(t, db, player); row.language != "id" {
			t.Errorf("language %q after refused changes, want id", row.language)
		}
	})

	t.Run("a route without a body", func(t *testing.T) {
		player := s.create(t, `{}`).PlayerID
		cases := []struct {
			method string
			target string
			status int
		}{
			{"GET", playersMePath, 200},
			{"GET", levelsListTarget(levelsExplorer), 200},
			{"GET", levelsReadTarget(contractFirst), 200},
			{"GET", contractHealthz, 200},
			{"POST", playersCodePath, 200},
			{"DELETE", playersMePath, 204},
		}
		for _, tc := range cases {
			c := contractCall{
				method: tc.method, target: tc.target, player: player,
				body: contractNotJSON(), contentType: "text/plain",
			}
			if a := s.do(t, c); a.status != tc.status {
				t.Errorf("%s %s: status %d, want %d, body %q", tc.method, tc.target, a.status, tc.status, a.body)
			}
		}
	})
}

// HR-L8, HR-S4, HR-S6, HR-U2: an import through a second connection is served by
// the running server, which needs no level directory. A solved level and every
// level before one stay unlocked after a new version and after a reorder.
func TestContractAnImportIsServedWithoutARestart(t *testing.T) {
	st, path := fixtureOpenStore(t)
	db := runsOpenDB(t, path)
	documents := fixtureLevels(t, levelsExplorer, "alpha", "bravo", "charlie", "delta")
	// importTree imports documents in the order of ids and removes the tree
	// again, so that no request after it can read the directory.
	importTree := func(t *testing.T, into *store.Store, ids ...string) {
		t.Helper()
		tree := fixtureWriteTree(t, documents, fixtureOrder{levelsExplorer: ids}, nil)
		if _, err := into.Import(os.DirFS(tree)); err != nil {
			t.Fatal(err)
		}
		if err := os.RemoveAll(tree); err != nil {
			t.Fatal(err)
		}
	}
	importTree(t, st, "alpha", "bravo", "charlie", "delta")

	s := contractServe(t, Options{Store: st, LimitConfig: runsAmple()})
	player := s.create(t, `{}`).PlayerID
	list := func(t *testing.T, rows ...string) {
		t.Helper()
		a := s.do(t, contractCall{method: "GET", target: levelsListTarget(levelsExplorer), player: player})
		contractWant(t, a, 200, contractList(rows...))
	}
	read := func(t *testing.T, id string) string {
		t.Helper()
		a := s.do(t, contractCall{method: "GET", target: levelsReadTarget(id), player: player})
		if a.status != http.StatusOK {
			t.Errorf("read of %s: status %d", id, a.status)
		}
		return string(a.body)
	}
	// runs submits program and expects the result that rules computes from the
	// level as the importing connection reads it back.
	second := fixtureOpenAt(t, path)
	runs := func(t *testing.T, level string, version int, program string, outcome rules.Outcome) {
		t.Helper()
		body, result := runsComputed(t, second, level, version, program)
		if result.Outcome != outcome {
			t.Fatalf("%s v%d: rules give %q, want %q", level, version, result.Outcome, outcome)
		}
		contractWant(t, s.run(t, player, level, version, program), 200, string(body))
	}

	runs(t, "alpha", 1, runsMoves(4), rules.OutcomeReachedGoal)
	runs(t, "bravo", 1, runsMoves(4), rules.OutcomeReachedGoal)
	list(t,
		levelsRow("alpha", 1, 1, "solved", false, "4"),
		levelsRow("bravo", 1, 2, "solved", false, "4"),
		levelsRow("charlie", 1, 3, "current", false, "null"),
		levelsRow("delta", 1, 4, "locked", false, "null"))
	before := read(t, "bravo")

	// A new level, "echo", and a new version of a solved level, whose goal is one
	// move nearer.
	nearer := []any{map[string]any{"type": "move"}, map[string]any{"type": "move"}, map[string]any{"type": "move"}}
	documents = append(documents,
		fixtureDocument(t, levelsExplorer, "bravo", 2,
			fixtureMember("goal", map[string]any{"x": 3, "y": 0}),
			fixtureMember("solution", map[string]any{"blocks": nearer})),
		fixtureDocument(t, levelsExplorer, "echo", 1))
	importTree(t, second, "alpha", "echo", "bravo", "charlie", "delta")

	list(t,
		levelsRow("alpha", 1, 1, "solved", false, "4"),
		levelsRow("echo", 1, 2, "current", false, "null"),
		levelsRow("bravo", 2, 3, "solved", false, "4"),
		levelsRow("charlie", 1, 4, "current", false, "null"),
		levelsRow("delta", 1, 5, "locked", false, "null"))
	after := read(t, "bravo")
	if want := contractClientForm(t, second, "bravo"); after != want || after == before {
		t.Errorf("read of bravo after the import %q, want %q, which differs from %q", after, want, before)
	}
	contractWant(t, s.run(t, player, "bravo", 1, runsMoves(4)), 409, contractRefusal("level_version_outdated"))
	runs(t, "echo", 1, runsMoves(4), rules.OutcomeReachedGoal)
	runs(t, "bravo", 2, runsMoves(3), rules.OutcomeReachedGoal)

	// A reorder that puts levels that were not solved, one of them locked, in
	// front of solved ones. "charlie" is open only because a later level is
	// solved.
	importTree(t, second, "delta", "charlie", "alpha", "echo", "bravo")
	list(t,
		levelsRow("delta", 1, 1, "current", false, "null"),
		levelsRow("charlie", 1, 2, "current", false, "null"),
		levelsRow("alpha", 1, 3, "solved", false, "4"),
		levelsRow("echo", 1, 4, "solved", false, "4"),
		levelsRow("bravo", 2, 5, "solved", false, "3"))
	// A run that ends short of the goal is judged and saves nothing.
	runs(t, "delta", 1, runsMoves(1), rules.OutcomeEndedShort)
	runs(t, "charlie", 1, runsMoves(1), rules.OutcomeEndedShort)
	runs(t, "bravo", 2, runsMoves(3), rules.OutcomeReachedGoal)

	// A reorder that puts the open level "charlie" behind the last solved one
	// and one more level: it is locked again, which HR-U1 records. The solved
	// levels and the ones before them stay unlocked.
	importTree(t, second, "alpha", "echo", "bravo", "delta", "charlie")
	list(t,
		levelsRow("alpha", 1, 1, "solved", false, "4"),
		levelsRow("echo", 1, 2, "solved", false, "4"),
		levelsRow("bravo", 2, 3, "solved", false, "3"),
		levelsRow("delta", 1, 4, "current", false, "null"),
		levelsRow("charlie", 1, 5, "locked", false, "null"))
	contractWant(t, s.run(t, player, "charlie", 1, runsMoves(1)), 403, contractRefusal("level_locked"))
	runs(t, "alpha", 1, runsMoves(4), rules.OutcomeReachedGoal)

	runsCheckRows(t, db,
		runsRow(player, "alpha", 1, 4, false),
		runsRow(player, "bravo", 2, 3, false),
		runsRow(player, "echo", 1, 4, false))
}

// HR-P6 and the definition of done: one client from the creation of a profile to
// its deletion, and a second device that restores it with the recovery code.
func TestContractOneClientPlaysTheWholeLoop(t *testing.T) {
	st, path := fixtureOpenStore(t)
	db := runsOpenDB(t, path)
	documents := append([][]byte{fixtureDocument(t, levelsExplorer, "first", 1, fixtureMember("star_target", 4))},
		fixtureLevels(t, levelsExplorer, "second", "third")...)
	fixtureImport(t, st, documents, fixtureOrder{levelsExplorer: {"first", "second", "third"}}, nil)

	// The limits and the cap are those of a server that sets none.
	s := contractServe(t, Options{Store: st})
	created := s.create(t, `{"language":"en"}`)
	player := created.PlayerID

	profile := contractCall{method: "GET", target: playersMePath, player: player}
	list := contractCall{method: "GET", target: levelsListTarget(levelsExplorer), player: player}
	contractWant(t, s.do(t, profile), 200, contractProfile(created, "en"))
	contractWant(t, s.do(t, list), 200, contractList(
		levelsRow("first", 1, 1, "current", false, "null"),
		levelsRow("second", 1, 2, "locked", false, "null"),
		levelsRow("third", 1, 3, "locked", false, "null")))
	contractWant(t, s.do(t, contractCall{method: "GET", target: levelsReadTarget("first"), player: player}),
		200, contractClientForm(t, st, "first"))

	want, result := runsComputed(t, st, "first", 1, runsMoves(4))
	if result.Outcome != rules.OutcomeReachedGoal || !result.Star {
		t.Fatalf("rules give %q with star %t", result.Outcome, result.Star)
	}
	contractWant(t, s.run(t, player, "first", 1, runsMoves(4)), 200, string(want))

	saved := contractList(
		levelsRow("first", 1, 1, "solved", true, "4"),
		levelsRow("second", 1, 2, "current", false, "null"),
		levelsRow("third", 1, 3, "locked", false, "null"))
	contractWant(t, s.do(t, list), 200, saved)
	runsCheckRows(t, db, runsRow(player, "first", 1, 4, true))

	// The second device has the code and nothing else.
	other := s.device(t)
	recovery := func(code string) contractCall {
		return contractCall{method: "POST", target: playersRecoverPath, body: contractBody(playersRecoverRoute, code)}
	}
	contractWant(t, other.do(t, recovery(created.RecoveryCode)), 200, `{"player_id":"`+player+`"}`+"\n")
	contractWant(t, other.do(t, profile), 200, contractProfile(created, "en"))
	contractWant(t, other.do(t, list), 200, saved)

	// A code that is still unused when the profile is deleted.
	replaced := s.do(t, contractCall{method: "POST", target: playersCodePath, player: player})
	var pending struct {
		RecoveryCode string `json:"recovery_code"`
	}
	if err := json.Unmarshal(replaced.body, &pending); replaced.status != 200 || err != nil || pending.RecoveryCode == "" {
		t.Fatalf("a new code: status %d, body %q", replaced.status, replaced.body)
	}
	contractWant(t, s.do(t, contractCall{method: "DELETE", target: playersMePath, player: player}), 204, "")

	for _, device := range []*contractServer{s, other} {
		for _, c := range []contractCall{
			profile, list,
			{method: "GET", target: levelsReadTarget("first"), player: player},
			{method: "POST", target: runsTarget, player: player, body: runsBody("first", 1, runsMoves(4))},
			{method: "PATCH", target: playersMePath, player: player, body: `{"language":"id"}`},
			{method: "POST", target: playersCodePath, player: player},
			{method: "DELETE", target: playersMePath, player: player},
		} {
			contractWant(t, device.do(t, c), 401, contractRefusal("unauthorized"))
		}
	}
	contractCheckNoPlayerRows(t, db, player)
	contractWant(t, other.do(t, recovery(pending.RecoveryCode)), 404, contractRefusal("recovery_failed"))
}

// contractCheckNoPlayerRows checks that the database, in which player was the
// only one, holds no row of a player.
func contractCheckNoPlayerRows(t *testing.T, db *sql.DB, player string) {
	t.Helper()
	if n := playersRows(t, db); n != 0 {
		t.Errorf("%d players, want none", n)
	}
	runsCheckRows(t, db)
	if found := playersRowsHolding(t, db, player); len(found) != 0 {
		t.Errorf("rows that still hold the ID: %v", found)
	}
}

// HR-P7: no request changes a nickname or an avatar.
func TestContractNoRequestChangesTheNicknameOrTheAvatar(t *testing.T) {
	st, path := contractSeeded(t)
	db := runsOpenDB(t, path)
	s := contractServe(t, Options{Store: st})
	created := s.create(t, `{}`)
	player := created.PlayerID
	before := playersReadRow(t, db, player)

	run := strings.TrimSuffix(runsBody(contractFirst, 1, runsMoves(4)), "}") + `,"avatar":"mine"}`
	for _, c := range []contractCall{
		{method: "POST", target: playersCreatePath, body: `{"nickname":"mine"}`},
		{method: "POST", target: playersCreatePath, body: `{"language":"en","avatar":"mine"}`},
		{method: "POST", target: playersRecoverPath, body: `{"code":"` + created.RecoveryCode + `","nickname":"mine"}`},
		{method: "PATCH", target: playersMePath, player: player, body: `{"nickname":"mine"}`},
		{method: "PATCH", target: playersMePath, player: player, body: `{"language":"en","avatar":"mine"}`},
		{method: "POST", target: runsTarget, player: player, body: run},
	} {
		contractWant(t, s.do(t, c), 400, contractRefusal("invalid_request"))
	}
	contractWant(t, s.do(t, contractCall{method: "PUT", target: playersMePath, player: player, body: `{"nickname":"mine"}`}),
		405, contractRefusal("method_not_allowed"))
	if after := playersReadRow(t, db, player); after != before {
		t.Errorf("row %+v after refused requests, want %+v", after, before)
	}

	// A query is not read: the one change is that of the language.
	patch := contractCall{
		method: "PATCH", target: playersMePath + "?nickname=mine&avatar=mine", player: player,
		body: `{"language":"en"}`,
	}
	contractWant(t, s.do(t, patch), 200, contractProfile(created, "en"))
	contractWant(t, s.do(t, contractCall{method: "GET", target: playersMePath, player: player}),
		200, contractProfile(created, "en"))
	want := before
	want.language = "en"
	if after := playersReadRow(t, db, player); after != want {
		t.Errorf("row %+v, want %+v", after, want)
	}
	if n := playersRows(t, db); n != 1 {
		t.Errorf("%d players, want 1", n)
	}
}

// HR-E7: a request that holds a player ID gets no answer that holds it. A detail
// of invalid_program can name a member that the client chose, so no ID is sent
// here as the name of a member of a program.
func TestContractNoAnswerCarriesAPlayerIDOfTheRequest(t *testing.T) {
	st, _ := contractSeeded(t)
	s := contractServe(t, Options{Store: st, LimitConfig: runsAmple()})
	id := s.create(t, `{}`).PlayerID
	other := s.create(t, `{}`).PlayerID
	quoted := `"` + id + `"`

	cases := []struct {
		call   contractCall
		status int
	}{
		{contractCall{method: "GET", target: playersMePath + "?player_id=" + id, player: id}, 200},
		{contractCall{method: "GET", target: levelsListTarget(levelsExplorer) + "?player=" + id, player: id}, 200},
		{contractCall{method: "GET", target: contractHealthz + "?" + id}, 200},
		{contractCall{method: "GET", target: levelsReadTarget(id), player: other}, 404},
		{contractCall{method: "GET", target: levelsListTarget(id), player: other}, 404},
		{contractCall{method: "GET", target: "/api/v1/players/" + id, player: other}, 404},
		{contractCall{method: "PUT", target: playersMePath + "?" + id, player: id}, 405},
		{contractCall{method: "POST", target: playersCreatePath, body: `{"player_id":` + quoted + `}`}, 400},
		{contractCall{method: "POST", target: playersCreatePath, body: `{` + quoted + `:1}`}, 400},
		{contractCall{method: "POST", target: playersCreatePath, body: `{"language":` + quoted + `}`}, 422},
		{contractCall{method: "POST", target: playersRecoverPath, body: `{"code":` + quoted + `}`}, 404},
		{contractCall{method: "PATCH", target: playersMePath, player: id, body: `{"language":` + quoted + `}`}, 422},
		{contractCall{method: "PATCH", target: playersMePath, player: id, body: id, contentType: "text/plain"}, 415},
		{contractCall{method: "POST", target: runsTarget, player: id, body: runsBody(id, 1, runsMoves(4))}, 404},
		{contractCall{method: "POST", target: runsTarget, player: id,
			body: runsBody(contractFirst, 1, runsProgram(`{"type":`+quoted+`}`))}, 422},
		{contractCall{method: "POST", target: runsTarget, player: id,
			body: runsBody(contractFirst, 1, `{"blocks":`+quoted+`}`)}, 422},
	}
	for _, tc := range cases {
		if a := s.do(t, tc.call); a.status != tc.status {
			t.Errorf("%s %s %s: status %d, want %d", tc.call.method, tc.call.target, tc.call.body, a.status, tc.status)
		}
	}
}

// HR-R1: a body over the cap is answered 413 on a running server, and what is
// left of it is never read as a request. A small rest is skipped and the
// connection is used again; after a large one the server closes it.
func TestContractABodyOverTheCapAndItsConnection(t *testing.T) {
	s := contractServe(t, Options{Store: authOpenStore(t)})
	post := func(size int) string {
		return fmt.Sprintf("POST %s HTTP/1.1\r\nHost: %s\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s",
			playersCreatePath, s.addr, size, strings.Repeat("a", size))
	}
	health := "GET " + contractHealthz + " HTTP/1.1\r\nHost: " + s.addr + "\r\n\r\n"

	for _, size := range []int{decodeBodyCap + 1, 20000} {
		t.Run(fmt.Sprintf("%d bytes", size), func(t *testing.T) {
			conn, r := s.dial(t)
			contractWrite(t, conn, post(size))
			answer, closing := s.read(t, r, "POST", playersCreatePath)
			contractWant(t, answer, 413, contractRefusal("request_too_large"))
			if closing {
				t.Error("the server closes the connection")
			}
			contractWrite(t, conn, health)
			answer, _ = s.read(t, r, "GET", contractHealthz)
			contractWant(t, answer, 200, `{"status":"ok"}`+"\n")
		})
	}

	t.Run("300000 bytes", func(t *testing.T) {
		conn, r := s.dial(t)
		sent := make(chan struct{})
		go func() {
			defer close(sent)
			// A second request follows the body. The server closes while this
			// is written, so the write may fail.
			_, _ = io.WriteString(conn, post(300000)+health)
		}()
		answer, closing := s.read(t, r, "POST", playersCreatePath)
		contractWant(t, answer, 413, contractRefusal("request_too_large"))
		if !closing {
			t.Error("the server does not announce that it closes the connection")
		}
		rest, err := io.ReadAll(r)
		if len(rest) != 0 {
			t.Errorf("an answer after the 413: %q", rest)
		}
		if err != nil && !errors.Is(err, syscall.ECONNRESET) {
			t.Errorf("the connection is not closed: %v", err)
		}
		_ = conn.Close()
		<-sent
	})
}
