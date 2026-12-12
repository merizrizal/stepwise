package rules

import (
	"bytes"
	"flag"
	"os"
	"path/filepath"
	"testing"
)

// TestMain registers the -update flag before the tests run. updateRequested reads the
// flag from the flag set, so no package-level variable holds it.
//
// -update rewrites the golden files from the current encoding. Use it only locally, after
// a deliberate change to the encoding. It rewrites the golden files, and CI never passes
// it: CI runs go test ./... with no flags. One working invocation, from the repository
// root, is:
//
//	go test -count=1 -v -run Golden ./internal/rules/ -args -update
//
// Review every change it makes with git diff --text. .gitattributes marks the golden files
// -text, so a plain git diff does not show their content.
func TestMain(m *testing.M) {
	flag.Bool("update", false, "rewrite the golden files from the current encoding; local use only, never in CI")
	os.Exit(m.Run())
}

// updateRequested reports whether the test binary was run with -update.
func updateRequested() bool {
	f := flag.Lookup("update")
	return f != nil && f.Value.String() == "true"
}

// goldenCase is one run whose encoding is committed. The name is also the name of the
// golden file, testdata/golden/<name>.golden.json. The outcome and the number of steps
// are checked before any byte comparison. literal is the expected encoding without its
// final newline, copied from the literal expectations of the result tests. It is empty
// when the result tests have no literal for the run.
type goldenCase struct {
	name    string
	level   func(t *testing.T) Level
	program string
	outcome Outcome
	steps   int
	literal string
}

// goldenCases returns the golden cases. The inputs are written here, next to their
// expectations, so that each golden file can be read against them.
func goldenCases() []goldenCase {
	return []goldenCase{
		{
			name:    "reached_goal",
			level:   explorerLevel,
			program: fourMoveProgram,
			outcome: OutcomeReachedGoal,
			steps:   4,
			literal: `{"outcome":"reached_goal","star":true,"block_count":4,"steps":` + fourMoveSteps + `}`,
		},
		{
			name:    "hit_wall",
			level:   wallAheadLevel,
			program: `{"blocks":[{"type":"move"},{"type":"turn_left"}]}`,
			outcome: OutcomeHitWall,
			steps:   1,
			literal: `{"outcome":"hit_wall","star":false,"block_count":2,"steps":[{"step":1,"block":[0],"event":"hit_wall","position":{"x":0,"y":0},"direction":"east"}]}`,
		},
		{
			name:    "left_grid",
			level:   explorerLevel,
			program: `{"blocks":[{"type":"turn_left"},{"type":"move"}]}`,
			outcome: OutcomeLeftGrid,
			steps:   2,
			literal: `{"outcome":"left_grid","star":false,"block_count":2,"steps":[{"step":1,"block":[0],"event":"turned_left","position":{"x":0,"y":0},"direction":"north"},{"step":2,"block":[1],"event":"left_grid","position":{"x":0,"y":0},"direction":"north"}]}`,
		},
		{
			name:    "ended_short",
			level:   explorerLevel,
			program: `{"blocks":[]}`,
			outcome: OutcomeEndedShort,
			steps:   0,
			literal: `{"outcome":"ended_short","star":false,"block_count":0,"steps":[]}`,
		},
		{
			name:    "step_limit",
			level:   nestingBuilderLevel,
			program: `{"blocks":[` + nestedTurnBlock() + `,{"type":"turn_left"}]}`,
			outcome: OutcomeStepLimit,
			steps:   MaxSteps,
		},
		{
			name:    "nested_repeat_reaches_goal",
			level:   nestingBuilderLevel,
			program: nestedRepeatProgram,
			outcome: OutcomeReachedGoal,
			steps:   4,
			literal: `{"outcome":"reached_goal","star":true,"block_count":3,"steps":[{"step":1,"block":[0,0,0],"event":"moved","position":{"x":1,"y":0},"direction":"east"},{"step":2,"block":[0,0,0],"event":"moved","position":{"x":2,"y":0},"direction":"east"},{"step":3,"block":[0,0,0],"event":"moved","position":{"x":3,"y":0},"direction":"east"},{"step":4,"block":[0,0,0],"event":"reached_goal","position":{"x":4,"y":0},"direction":"east"}]}`,
		},
		{
			name:    "goal_with_blocks_left",
			level:   explorerLevel,
			program: sixBlockProgram,
			outcome: OutcomeReachedGoal,
			steps:   4,
			literal: `{"outcome":"reached_goal","star":false,"block_count":6,"steps":` + fourMoveSteps + `}`,
		},
	}
}

// TestGoldenOutcomesMatchCommittedFiles runs each golden case, encodes its result,
// appends one newline and compares the bytes with the committed golden file. The
// outcome, the number of steps and any literal expectation are checked first. A golden
// file is written only with -update, and only after those checks pass. A missing golden
// file fails its case, and a normal run never creates one.
func TestGoldenOutcomesMatchCommittedFiles(t *testing.T) {
	for _, c := range goldenCases() {
		t.Run(c.name, func(t *testing.T) {
			level := c.level(t)
			res, err := ComputeResult(expectAccepted(t, level, c.program), level)
			if err != nil {
				t.Fatalf("ComputeResult returned an error: %v", err)
			}
			if res.Outcome != c.outcome {
				t.Fatalf("outcome = %q, want %q", res.Outcome, c.outcome)
			}
			if len(res.Steps) != c.steps {
				t.Fatalf("len(steps) = %d, want %d", len(res.Steps), c.steps)
			}
			data, err := EncodeResult(res)
			if err != nil {
				t.Fatalf("EncodeResult returned an error: %v", err)
			}
			got := append(data, '\n')
			if c.literal != "" && string(got) != c.literal+"\n" {
				t.Fatalf("encoding differs from the literal expectation\n got: %s\nwant: %s", got, c.literal+"\n")
			}
			path := filepath.Join("testdata", "golden", c.name+".golden.json")
			if updateRequested() {
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatalf("creating the golden directory: %v", err)
				}
				if err := os.WriteFile(path, got, 0o644); err != nil {
					t.Fatalf("writing %s: %v", path, err)
				}
				t.Logf("wrote %s", path)
				return
			}
			want, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("golden file %s: %v; a normal run never creates it", path, err)
			}
			if !bytes.Equal(got, want) {
				t.Fatalf("encoding differs from %s\n got: %s\nwant: %s", path, got, want)
			}
		})
	}
}

// TestGoldenCasesCoverEveryOutcome checks that the golden cases include every outcome of
// a run, so that each outcome has a committed golden file.
func TestGoldenCasesCoverEveryOutcome(t *testing.T) {
	covered := make(map[Outcome]bool)
	for _, c := range goldenCases() {
		covered[c.outcome] = true
	}
	for _, outcome := range []Outcome{OutcomeReachedGoal, OutcomeHitWall, OutcomeLeftGrid, OutcomeEndedShort, OutcomeStepLimit} {
		if !covered[outcome] {
			t.Errorf("no golden case for outcome %q", outcome)
		}
	}
}
