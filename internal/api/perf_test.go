package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// The measurement tests of NFR-02 and D-10 (ADR 0003 section 3.13): the time of
// a run at the step limit, and a class of 30 behind one address. Both take real
// time and depend on the machine, so they run only when perfVariable is "1" and
// are reported as skipped otherwise. Run them alone, with nothing else busy.

// perfVariable is the environment variable that runs the measurement tests.
const perfVariable = "STEPWISE_PERF_TESTS"

// The values of the HTTP server (HR-E6; ADR 0003 section 3.9), for the server
// that takes the load. The server command holds its own copy in a package that
// nothing may import.
const (
	perfReadHeaderTimeout = 5 * time.Second
	perfReadTimeout       = 10 * time.Second
	perfWriteTimeout      = 20 * time.Second
	perfIdleTimeout       = 60 * time.Second
	perfMaxHeaderBytes    = 8 << 10
)

// The measurement of one run (NFR-02): perfSamples runs of each program, one
// after another, whose 95th percentile is at most perfRunLimit.
const (
	perfSamples  = 500
	perfRunLimit = 100 * time.Millisecond
)

// The classroom (D-10): perfClients clients behind one address, each sending
// perfRequests requests with no two closer than perfPace. That is at most 40
// requests a minute for a client, and the requests of one client span a minute.
const (
	perfClients  = 30
	perfRequests = 40
	perfPace     = 1500 * time.Millisecond
)

// The levels of the measurements: a builder pathway of perfLevels straight
// runs. Repeat is allowed from position perfRepeatFrom and nesting from
// position perfNestingFrom, the earliest positions that the rules of the
// pathway allow.
const (
	perfLevels      = 15
	perfRepeatFrom  = 4
	perfNestingFrom = 9
)

// The kinds of request that the classroom sends.
const (
	perfCreation = "creation"
	perfRun      = "run"
	perfRecovery = "recovery"
)

// perfRequire skips the test unless perfVariable is "1".
func perfRequire(t *testing.T) {
	t.Helper()
	if os.Getenv(perfVariable) != "1" {
		t.Skip("a measurement test: it runs only with " + perfVariable + "=1")
	}
}

// perfLogMachine logs what the program can tell about the machine. The rest of
// its description belongs in the report of a measurement.
func perfLogMachine(t *testing.T) {
	t.Helper()
	t.Logf("cpus=%d gomaxprocs=%d go=%s os=%s arch=%s",
		runtime.NumCPU(), runtime.GOMAXPROCS(0), runtime.Version(), runtime.GOOS, runtime.GOARCH)
}

// perfLevelID is the ID of the level at position.
func perfLevelID(position int) string { return fmt.Sprintf("level-%02d", position) }

// perfSeeded returns a store that holds the builder pathway of the
// measurements, and the path of its database.
func perfSeeded(t *testing.T) (*store.Store, string) {
	t.Helper()
	st, path := fixtureOpenStore(t)
	documents := make([][]byte, 0, perfLevels)
	order := make([]string, 0, perfLevels)
	for position := 1; position <= perfLevels; position++ {
		allowed := []string{"move", "turn_left", "turn_right"}
		if position >= perfRepeatFrom {
			allowed = append(allowed, "repeat")
		}
		id := perfLevelID(position)
		documents = append(documents, fixtureDocument(t, levelsBuilder, id, 1,
			fixtureMember("allowed_blocks", allowed),
			fixtureMember("nesting_allowed", position >= perfNestingFrom)))
		order = append(order, id)
	}
	fixtureImport(t, st, documents, fixtureOrder{levelsBuilder: order}, nil)
	return st, path
}

// perfSolveProgram is the program that reaches the goal of every level of the
// measurements.
func perfSolveProgram() string { return runsMoves(5) }

// perfStepProgram is a program of 201 turns in 8 blocks, so the step limit ends
// its run after rules.MaxSteps of them.
func perfStepProgram() string {
	turns := slices.Repeat([]string{runsLeft}, 5)
	return runsProgram(runsRepeat(8, runsRepeat(5, turns...)), runsLeft)
}

// perfWant returns the body of the answer to program on the level with id. The
// test fails unless rules gives outcome, and unless a run that the step limit
// ends has all of its rules.MaxSteps steps.
func perfWant(t *testing.T, st *store.Store, id, program string, outcome rules.Outcome) []byte {
	t.Helper()
	body, result := runsComputed(t, st, id, 1, program)
	if result.Outcome != outcome {
		t.Fatalf("level %s: outcome %v, want %v", id, result.Outcome, outcome)
	}
	if outcome == rules.OutcomeStepLimit && len(result.Steps) != rules.MaxSteps {
		t.Fatalf("level %s: %d steps, want %d", id, len(result.Steps), rules.MaxSteps)
	}
	return body
}

// perfServe starts the handler of New(opts) behind a real http.Server with the
// values above, on a free loopback port. It returns the URL of the server and
// the path of the file that takes its log, as standard output takes that of the
// command. The server is closed when the test ends, before the store is, and
// the test fails if net/http then has reported anything.
func perfServe(t *testing.T, opts Options) (url, logPath string) {
	t.Helper()
	logPath = filepath.Join(t.TempDir(), "server.log")
	logFile, err := os.Create(logPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := logFile.Close(); err != nil {
			t.Error(err)
		}
	})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	opts.Logger = applog.New(logFile)
	reports := &contractBuffer{}
	server := &http.Server{
		Handler:                      New(opts),
		DisableGeneralOptionsHandler: true,
		ReadHeaderTimeout:            perfReadHeaderTimeout,
		ReadTimeout:                  perfReadTimeout,
		WriteTimeout:                 perfWriteTimeout,
		IdleTimeout:                  perfIdleTimeout,
		MaxHeaderBytes:               perfMaxHeaderBytes,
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
	return "http://" + ln.Addr().String(), logPath
}

// perfPost sends body to url, with the bearer of player when there is one. It
// returns the answer and the time from the sending of the request to the last
// byte of the answer.
func perfPost(client *http.Client, url, player, body string) (contractAnswer, time.Duration, error) {
	req, err := http.NewRequest(http.MethodPost, url, strings.NewReader(body))
	if err != nil {
		return contractAnswer{}, 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	if player != "" {
		req.Header.Set("Authorization", "Bearer "+player)
	}
	began := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return contractAnswer{}, time.Since(began), err
	}
	defer func() { _ = resp.Body.Close() }()
	got, err := io.ReadAll(resp.Body)
	took := time.Since(began)
	return contractAnswer{status: resp.StatusCode, header: resp.Header, body: got}, took, err
}

// perfSummary logs the figures of samples, of which there is at least one, and
// returns their 95th percentile by the nearest-rank method: of n samples in
// rising order, the one at rank 0.95 n rounded up. Every sample counts.
func perfSummary(t *testing.T, name string, samples []time.Duration) (p95 time.Duration) {
	t.Helper()
	sorted := slices.Sorted(slices.Values(samples))
	rank := func(percent int) time.Duration { return sorted[(percent*len(sorted)+99)/100-1] }
	t.Logf("%s: n=%d p50=%v p95=%v max=%v (nearest rank)",
		name, len(sorted), rank(50), rank(95), sorted[len(sorted)-1])
	return rank(95)
}

// NFR-02, HR-R2: at the step limit, the 95th percentile of the time of
// POST /api/v1/runs is at most 100 ms, for a run that is not saved and for a
// solving run, which is saved. The player has solved every level before the one
// that is run, so a request reads a whole pathway and a full list of progress.
// Every sample counts, the first one, which opens the connection, included.
func TestPerfRunP95AtTheStepLimit(t *testing.T) {
	perfRequire(t)
	perfLogMachine(t)
	st, _ := perfSeeded(t)
	player, _, err := st.CreatePlayer("")
	if err != nil {
		t.Fatal(err)
	}
	for position := 1; position < perfLevels; position++ {
		levelsSolve(t, st, player.ID, perfLevelID(position), 1, 5, true)
	}
	level := perfLevelID(perfLevels)
	// The limits of a server would refuse most of the samples, which all come
	// from one player at one address.
	ample := limitsHourly(2 * perfSamples)
	url, _ := perfServe(t, Options{Store: st, LimitConfig: limit.Config{RunPlayer: ample, RunIP: ample}})

	for _, measured := range []struct {
		name    string
		program string
		outcome rules.Outcome
	}{
		{"a run at the step limit", perfStepProgram(), rules.OutcomeStepLimit},
		{"a solving run that is saved", perfSolveProgram(), rules.OutcomeReachedGoal},
	} {
		t.Run(measured.name, func(t *testing.T) {
			want := perfWant(t, st, level, measured.program, measured.outcome)
			body := runsBody(level, 1, measured.program)
			client := contractNewClient(t)
			samples := make([]time.Duration, perfSamples)
			for i := range samples {
				answer, took, err := perfPost(client, url+runsTarget, player.ID, body)
				if err != nil {
					t.Fatalf("sample %d: %v", i, err)
				}
				if answer.status != http.StatusOK || !bytes.Equal(answer.body, want) {
					t.Fatalf("sample %d: status %d body %.200q", i, answer.status, answer.body)
				}
				samples[i] = took
			}
			t.Logf("answer of %d bytes", len(want))
			if p95 := perfSummary(t, "POST "+runsTarget, samples); p95 > perfRunLimit {
				t.Errorf("p95 %v, want at most %v", p95, perfRunLimit)
			}
		})
	}

	// The solving run was saved: the player now has a row for every level.
	progress, err := st.ListProgress(player.ID, levelsBuilder)
	if err != nil {
		t.Fatal(err)
	}
	if len(progress) != perfLevels {
		t.Errorf("%d progress rows, want %d", len(progress), perfLevels)
	}
}

// perfStep is one request of a client of the classroom after the creation of
// its player: a run of program on level, whose answer has to be want. A step
// without a program is the recovery of the player.
type perfStep struct {
	level   string
	program string
	want    []byte
}

// perfClassroomSteps returns the steps of a client, the same for each one. It
// solves the levels one after another, sends a program at the step limit on
// each level that allows nesting before it solves it, recovers its player, and
// goes on with the last level until it has sent perfRequests requests, its
// creation included.
func perfClassroomSteps(t *testing.T, st *store.Store) []perfStep {
	t.Helper()
	run := func(position int, program string, outcome rules.Outcome) perfStep {
		level := perfLevelID(position)
		return perfStep{level: level, program: program, want: perfWant(t, st, level, program, outcome)}
	}
	solve := func(position int) perfStep { return run(position, perfSolveProgram(), rules.OutcomeReachedGoal) }
	atLimit := func(position int) perfStep { return run(position, perfStepProgram(), rules.OutcomeStepLimit) }

	var steps []perfStep
	for position := 1; position < perfNestingFrom; position++ {
		steps = append(steps, solve(position))
	}
	for position := perfNestingFrom; position <= perfLevels; position++ {
		steps = append(steps, atLimit(position), solve(position))
	}
	steps = append(steps, perfStep{})
	for len(steps) < perfRequests-1 {
		steps = append(steps, atLimit(perfLevels), solve(perfLevels))
	}
	return steps[:perfRequests-1]
}

// perfSent is what one request of the classroom gave.
type perfSent struct {
	kind   string
	began  time.Time
	status int
	took   time.Duration
}

// perfStudent sends the requests of one client of the classroom, no two of them
// closer than perfPace, and returns what it sent. The first one creates its
// player, and the others are those of steps. From the recovery on they come
// from second, a device that had nothing but the recovery code. A client whose
// creation fails sends nothing more.
func perfStudent(t *testing.T, url string, first, second *http.Client, steps []perfStep) (sent []perfSent) {
	client := first
	post := func(kind, target, player, body string) contractAnswer {
		if len(sent) > 0 {
			// This is the pace of the client, not a wait for the server.
			<-time.After(time.Until(sent[len(sent)-1].began.Add(perfPace)))
		}
		began := time.Now()
		answer, took, err := perfPost(client, url+target, player, body)
		if err != nil {
			t.Errorf("%s, request %d: %v", kind, len(sent)+1, err)
		}
		sent = append(sent, perfSent{kind: kind, began: began, status: answer.status, took: took})
		return answer
	}

	answer := post(perfCreation, playersCreatePath, "", `{}`)
	var created contractCreated
	if answer.status != http.StatusCreated || json.Unmarshal(answer.body, &created) != nil {
		t.Errorf("creation: status %d body %.200q", answer.status, answer.body)
		return sent
	}
	for _, step := range steps {
		if step.program == "" {
			client = second
			answer = post(perfRecovery, playersRecoverPath, "", `{"code":"`+created.RecoveryCode+`"}`)
			var recovered playersRecovered
			if answer.status != http.StatusOK || json.Unmarshal(answer.body, &recovered) != nil ||
				recovered.PlayerID != created.PlayerID {
				t.Errorf("recovery: status %d body %.200q", answer.status, answer.body)
			}
			continue
		}
		answer = post(perfRun, runsTarget, created.PlayerID, runsBody(step.level, 1, step.program))
		if answer.status != http.StatusOK || !bytes.Equal(answer.body, step.want) {
			t.Errorf("request %d, a run on %s: status %d body %.200q",
				len(sent), step.level, answer.status, answer.body)
		}
	}
	return sent
}

// D-10, HR-R2, NFR-05, HR-E6: a class of 30 behind one address, with the limits
// and the cap that a server has when it is given none. The clients start
// together. Each one creates its player, solves the levels one after another,
// sends programs at the step limit from the level that allows nesting, and once
// recovers its player with its code on a second device, all 30 at about the
// same moment. No request is answered 429 or 5xx, and the cap does not trip.
// The times are logged and are held to no limit: the limit of NFR-02 is that of
// TestPerfRunP95AtTheStepLimit.
func TestClassroomThirtyClients(t *testing.T) {
	perfRequire(t)
	perfLogMachine(t)
	st, path := perfSeeded(t)
	steps := perfClassroomSteps(t, st)
	url, logPath := perfServe(t, Options{Store: st})

	begin := make(chan struct{})
	records := make([][]perfSent, perfClients)
	var class sync.WaitGroup
	for i := range records {
		first, second := contractNewClient(t), contractNewClient(t)
		class.Go(func() {
			<-begin
			records[i] = perfStudent(t, url, first, second, steps)
		})
	}
	started := time.Now()
	close(begin)
	class.Wait()
	elapsed := time.Since(started)

	times := map[string][]time.Duration{}
	statuses := map[int]int{}
	var gaps []time.Duration
	var recoveries []time.Time
	total, refused, failed := 0, 0, 0
	for _, sent := range records {
		for n, request := range sent {
			total++
			statuses[request.status]++
			if request.status == http.StatusTooManyRequests {
				refused++
			}
			if request.status >= http.StatusInternalServerError {
				failed++
			}
			times[request.kind] = append(times[request.kind], request.took)
			if request.kind == perfRecovery {
				recoveries = append(recoveries, request.began)
			}
			if n > 0 {
				gaps = append(gaps, request.began.Sub(sent[n-1].began))
			}
		}
	}
	t.Logf("%d clients, %d requests in %v, statuses %v, 429: %d, 5xx: %d",
		perfClients, total, elapsed, statuses, refused, failed)
	for _, kind := range []string{perfCreation, perfRun, perfRecovery} {
		if len(times[kind]) > 0 {
			perfSummary(t, "under the classroom load, "+kind, times[kind])
		}
	}
	if total != perfClients*perfRequests {
		t.Errorf("%d requests sent, want %d", total, perfClients*perfRequests)
	}
	if refused != 0 || failed != 0 {
		t.Errorf("%d answers 429 and %d answers 5xx, want none", refused, failed)
	}
	if len(gaps) > 0 {
		t.Logf("shortest time between two requests of one client: %v", slices.Min(gaps))
		if slices.Min(gaps) < perfPace {
			t.Errorf("a client sent two requests %v apart, want at least %v", slices.Min(gaps), perfPace)
		}
	}
	if len(recoveries) != perfClients {
		t.Errorf("%d recoveries, want %d", len(recoveries), perfClients)
	} else {
		slices.SortFunc(recoveries, time.Time.Compare)
		t.Logf("the %d recoveries began within %v", perfClients, recoveries[perfClients-1].Sub(recoveries[0]))
	}

	// What the server holds: one player for each client, with a row for every
	// level, and no line of a failed recovery, of the cap or of a panic.
	db := runsOpenDB(t, path)
	if got := playersRows(t, db); got != perfClients {
		t.Errorf("%d players, want %d", got, perfClients)
	}
	if got := len(runsRows(t, db)); got != perfClients*perfLevels {
		t.Errorf("%d progress rows, want %d", got, perfClients*perfLevels)
	}
	logged, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(logged) == 0 {
		t.Error("the log is empty")
	}
	for _, message := range []string{"recovery failed", "failed recovery cap reached", "handler panic recovered"} {
		if bytes.Contains(logged, []byte(message)) {
			t.Errorf("the log has the line %q", message)
		}
	}
}
