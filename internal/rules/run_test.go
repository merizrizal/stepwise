package rules

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

// runProgram validates input against level, which must pass, and runs the validated
// program. It fails the test on any error.
func runProgram(t *testing.T, level Level, input string) Trace {
	t.Helper()
	validated := expectAccepted(t, level, input)
	trace, err := Run(validated, level)
	if err != nil {
		t.Fatalf("Run returned an error: %v", err)
	}
	return trace
}

// expectRun checks the outcome and the steps of a trace against literal expectations.
// The steps must be a non-nil slice.
func expectRun(t *testing.T, got Trace, outcome Outcome, want []TraceEntry) {
	t.Helper()
	if got.Outcome != outcome {
		t.Fatalf("outcome = %q, want %q", got.Outcome, outcome)
	}
	if got.Steps == nil {
		t.Fatalf("steps is nil, want a non-nil slice")
	}
	if !reflect.DeepEqual(got.Steps, want) {
		t.Fatalf("steps differ\n got: %+v\nwant: %+v", got.Steps, want)
	}
}

// expectRefused checks that a run was refused: it returned an error and the zero trace.
func expectRefused(t *testing.T, trace Trace, err error) {
	t.Helper()
	if err == nil {
		t.Fatalf("Run returned no error, want one")
	}
	if !reflect.DeepEqual(trace, Trace{}) {
		t.Fatalf("a refused run returned a non-zero trace: %+v", trace)
	}
}

// nestingBuilderLevel returns the Builder level with nesting that the run tests use: a
// 6 by 6 grid, max_blocks 20, and every block allowed.
func nestingBuilderLevel(t *testing.T) Level {
	t.Helper()
	return builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
}

// goalBelowStartLevel returns the Builder level with nesting whose goal is the cell
// below the start, at (0, 1). Its other members are those of nestingBuilderLevel.
func goalBelowStartLevel(t *testing.T) Level {
	t.Helper()
	return mustValidLevel(t, levelDocument(t,
		`"pathway": "explorer"`, `"pathway": "builder"`,
		`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
		`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["move", "turn_left", "turn_right", "repeat"]`,
		`"max_blocks": 12`, `"max_blocks": 20`,
		`"nesting_allowed": false`, `"nesting_allowed": true`,
		`"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 0, "y": 1 }`,
	))
}

// explorerStartLevel returns the explorer level with its start at (x, y), facing
// direction.
func explorerStartLevel(t *testing.T, x, y int, direction string) Level {
	t.Helper()
	start := fmt.Sprintf(`"start": { "x": %d, "y": %d, "direction": %q }`, x, y, direction)
	return mustValidLevel(t, levelDocument(t, `"start": { "x": 0, "y": 0, "direction": "east" }`, start))
}

// turnLeftBlocks returns n turn_left blocks separated by commas, for use inside a
// JSON array.
func turnLeftBlocks(n int) string {
	return strings.TrimSuffix(strings.Repeat(`{"type":"turn_left"},`, n), ",")
}

// nestedTurnBlock returns the block repeat 8 { repeat 5 { turn_left, five times } }
// as JSON. It holds 200 left turns and no moves.
func nestedTurnBlock() string {
	return `{"type":"repeat","count":8,"body":[{"type":"repeat","count":5,"body":[` + turnLeftBlocks(5) + `]}]}`
}

// nestedMovesProgram returns the program repeat 2 { repeat 2 { move } } as JSON.
func nestedMovesProgram() string {
	return repeatProgram(2, `{"type":"repeat","count":2,"body":[{"type":"move"}]}`)
}

// fourMoveEntries returns the entries of four moves along the top row. The fourth
// move lands on the goal of the explorer level.
func fourMoveEntries() []TraceEntry {
	return []TraceEntry{
		{Step: 1, Block: []int{0}, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: DirectionEast},
		{Step: 2, Block: []int{1}, Event: EventMoved, Position: Position{X: 2, Y: 0}, Direction: DirectionEast},
		{Step: 3, Block: []int{2}, Event: EventMoved, Position: Position{X: 3, Y: 0}, Direction: DirectionEast},
		{Step: 4, Block: []int{3}, Event: EventReachedGoal, Position: Position{X: 4, Y: 0}, Direction: DirectionEast},
	}
}

// checkNestedTurnSteps checks the 200 steps of the nested turn block, which turns
// left without moving. Step k faces north, west, south and east in turn, and its
// block path is [0, 0, j], where j is k-1 modulo 5.
func checkNestedTurnSteps(t *testing.T, steps []TraceEntry) {
	t.Helper()
	faces := []Direction{DirectionNorth, DirectionWest, DirectionSouth, DirectionEast}
	for i, got := range steps {
		want := TraceEntry{
			Step:      i + 1,
			Block:     []int{0, 0, i % 5},
			Event:     EventTurnedLeft,
			Position:  Position{X: 0, Y: 0},
			Direction: faces[i%4],
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("step %d = %+v, want %+v", i+1, got, want)
		}
	}
}

func TestRunReachesGoalAndStopsThere(t *testing.T) {
	trace := runProgram(t, explorerLevel(t), `{"blocks":[{"type":"move"},{"type":"move"},{"type":"move"},{"type":"move"}]}`)
	expectRun(t, trace, OutcomeReachedGoal, fourMoveEntries())
}

func TestRunGoalMidProgramLeavesBlocksUnrun(t *testing.T) {
	input := `{"blocks":[{"type":"move"},{"type":"move"},{"type":"move"},{"type":"move"},{"type":"turn_left"},{"type":"move"}]}`
	trace := runProgram(t, explorerLevel(t), input)
	expectRun(t, trace, OutcomeReachedGoal, fourMoveEntries())
}

func TestRunPassingBesideGoalEndsShort(t *testing.T) {
	input := `{"blocks":[{"type":"move"},{"type":"move"},{"type":"move"},{"type":"turn_right"},{"type":"move"}]}`
	trace := runProgram(t, explorerLevel(t), input)
	expectRun(t, trace, OutcomeEndedShort, []TraceEntry{
		{Step: 1, Block: []int{0}, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: DirectionEast},
		{Step: 2, Block: []int{1}, Event: EventMoved, Position: Position{X: 2, Y: 0}, Direction: DirectionEast},
		{Step: 3, Block: []int{2}, Event: EventMoved, Position: Position{X: 3, Y: 0}, Direction: DirectionEast},
		{Step: 4, Block: []int{3}, Event: EventTurnedRight, Position: Position{X: 3, Y: 0}, Direction: DirectionSouth},
		{Step: 5, Block: []int{4}, Event: EventMoved, Position: Position{X: 3, Y: 1}, Direction: DirectionSouth},
	})
}

func TestRunHitsInteriorWall(t *testing.T) {
	input := `{"blocks":[{"type":"turn_right"},{"type":"move"},{"type":"turn_left"},{"type":"move"},{"type":"move"}]}`
	trace := runProgram(t, explorerLevel(t), input)
	expectRun(t, trace, OutcomeHitWall, []TraceEntry{
		{Step: 1, Block: []int{0}, Event: EventTurnedRight, Position: Position{X: 0, Y: 0}, Direction: DirectionSouth},
		{Step: 2, Block: []int{1}, Event: EventMoved, Position: Position{X: 0, Y: 1}, Direction: DirectionSouth},
		{Step: 3, Block: []int{2}, Event: EventTurnedLeft, Position: Position{X: 0, Y: 1}, Direction: DirectionEast},
		{Step: 4, Block: []int{3}, Event: EventMoved, Position: Position{X: 1, Y: 1}, Direction: DirectionEast},
		{Step: 5, Block: []int{4}, Event: EventHitWall, Position: Position{X: 1, Y: 1}, Direction: DirectionEast},
	})
}

func TestRunLeavesGridOnEachEdge(t *testing.T) {
	cases := []struct {
		name           string
		startX, startY int
		direction      string
		wantPos        Position
		wantDir        Direction
	}{
		{name: "north edge", startX: 0, startY: 0, direction: "north", wantPos: Position{X: 0, Y: 0}, wantDir: DirectionNorth},
		{name: "west edge", startX: 0, startY: 0, direction: "west", wantPos: Position{X: 0, Y: 0}, wantDir: DirectionWest},
		{name: "south edge", startX: 0, startY: 4, direction: "south", wantPos: Position{X: 0, Y: 4}, wantDir: DirectionSouth},
		{name: "east edge", startX: 4, startY: 4, direction: "east", wantPos: Position{X: 4, Y: 4}, wantDir: DirectionEast},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			level := explorerStartLevel(t, tc.startX, tc.startY, tc.direction)
			trace := runProgram(t, level, `{"blocks":[{"type":"move"}]}`)
			expectRun(t, trace, OutcomeLeftGrid, []TraceEntry{
				{Step: 1, Block: []int{0}, Event: EventLeftGrid, Position: tc.wantPos, Direction: tc.wantDir},
			})
		})
	}
}

func TestRunTurnsCycleBothWays(t *testing.T) {
	t.Run("turn_left four times", func(t *testing.T) {
		trace := runProgram(t, explorerLevel(t), `{"blocks":[{"type":"turn_left"},{"type":"turn_left"},{"type":"turn_left"},{"type":"turn_left"}]}`)
		expectRun(t, trace, OutcomeEndedShort, []TraceEntry{
			{Step: 1, Block: []int{0}, Event: EventTurnedLeft, Position: Position{X: 0, Y: 0}, Direction: DirectionNorth},
			{Step: 2, Block: []int{1}, Event: EventTurnedLeft, Position: Position{X: 0, Y: 0}, Direction: DirectionWest},
			{Step: 3, Block: []int{2}, Event: EventTurnedLeft, Position: Position{X: 0, Y: 0}, Direction: DirectionSouth},
			{Step: 4, Block: []int{3}, Event: EventTurnedLeft, Position: Position{X: 0, Y: 0}, Direction: DirectionEast},
		})
	})
	t.Run("turn_right four times", func(t *testing.T) {
		trace := runProgram(t, explorerLevel(t), `{"blocks":[{"type":"turn_right"},{"type":"turn_right"},{"type":"turn_right"},{"type":"turn_right"}]}`)
		expectRun(t, trace, OutcomeEndedShort, []TraceEntry{
			{Step: 1, Block: []int{0}, Event: EventTurnedRight, Position: Position{X: 0, Y: 0}, Direction: DirectionSouth},
			{Step: 2, Block: []int{1}, Event: EventTurnedRight, Position: Position{X: 0, Y: 0}, Direction: DirectionWest},
			{Step: 3, Block: []int{2}, Event: EventTurnedRight, Position: Position{X: 0, Y: 0}, Direction: DirectionNorth},
			{Step: 4, Block: []int{3}, Event: EventTurnedRight, Position: Position{X: 0, Y: 0}, Direction: DirectionEast},
		})
	})
}

func TestRunEmptyProgramAndEmptyRepeatEndShort(t *testing.T) {
	t.Run("empty program", func(t *testing.T) {
		trace := runProgram(t, explorerLevel(t), `{"blocks":[]}`)
		expectRun(t, trace, OutcomeEndedShort, []TraceEntry{})
	})
	t.Run("empty repeat", func(t *testing.T) {
		trace := runProgram(t, nestingBuilderLevel(t), repeatProgram(2, ""))
		expectRun(t, trace, OutcomeEndedShort, []TraceEntry{})
	})
}

func TestRunNestedRepeatReachesGoal(t *testing.T) {
	trace := runProgram(t, nestingBuilderLevel(t), nestedMovesProgram())
	expectRun(t, trace, OutcomeReachedGoal, []TraceEntry{
		{Step: 1, Block: []int{0, 0, 0}, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: DirectionEast},
		{Step: 2, Block: []int{0, 0, 0}, Event: EventMoved, Position: Position{X: 2, Y: 0}, Direction: DirectionEast},
		{Step: 3, Block: []int{0, 0, 0}, Event: EventMoved, Position: Position{X: 3, Y: 0}, Direction: DirectionEast},
		{Step: 4, Block: []int{0, 0, 0}, Event: EventReachedGoal, Position: Position{X: 4, Y: 0}, Direction: DirectionEast},
	})
}

func TestRunGoalInsideRepeatStopsTheRepeat(t *testing.T) {
	trace := runProgram(t, nestingBuilderLevel(t), `{"blocks":[{"type":"repeat","count":9,"body":[{"type":"move"}]}]}`)
	expectRun(t, trace, OutcomeReachedGoal, []TraceEntry{
		{Step: 1, Block: []int{0, 0}, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: DirectionEast},
		{Step: 2, Block: []int{0, 0}, Event: EventMoved, Position: Position{X: 2, Y: 0}, Direction: DirectionEast},
		{Step: 3, Block: []int{0, 0}, Event: EventMoved, Position: Position{X: 3, Y: 0}, Direction: DirectionEast},
		{Step: 4, Block: []int{0, 0}, Event: EventReachedGoal, Position: Position{X: 4, Y: 0}, Direction: DirectionEast},
	})
}

func TestRunStepLimitBoundary(t *testing.T) {
	if MaxSteps != 200 {
		t.Fatalf("MaxSteps = %d, want 200", MaxSteps)
	}
	level := nestingBuilderLevel(t)

	t.Run("200 steps, then the program ends", func(t *testing.T) {
		trace := runProgram(t, level, `{"blocks":[`+nestedTurnBlock()+`]}`)
		if trace.Outcome != OutcomeEndedShort {
			t.Fatalf("outcome = %q, want %q", trace.Outcome, OutcomeEndedShort)
		}
		if len(trace.Steps) != MaxSteps {
			t.Fatalf("len(steps) = %d, want MaxSteps (%d)", len(trace.Steps), MaxSteps)
		}
		checkNestedTurnSteps(t, trace.Steps)
	})

	t.Run("a 201st step is not executed", func(t *testing.T) {
		trace := runProgram(t, level, `{"blocks":[`+nestedTurnBlock()+`,{"type":"turn_left"}]}`)
		if trace.Outcome != OutcomeStepLimit {
			t.Fatalf("outcome = %q, want %q", trace.Outcome, OutcomeStepLimit)
		}
		if len(trace.Steps) != MaxSteps {
			t.Fatalf("len(steps) = %d, want MaxSteps (%d)", len(trace.Steps), MaxSteps)
		}
		checkNestedTurnSteps(t, trace.Steps)
		if last := trace.Steps[len(trace.Steps)-1]; !reflect.DeepEqual(last.Block, []int{0, 0, 4}) {
			t.Fatalf("last entry block = %v, want [0 0 4]", last.Block)
		}
	})
}

func TestRunGoalLandedOnTwoHundredthStep(t *testing.T) {
	program := `{"blocks":[` +
		`{"type":"repeat","count":9,"body":[{"type":"repeat","count":9,"body":[{"type":"turn_left"},{"type":"turn_left"}]}]},` +
		`{"type":"repeat","count":9,"body":[{"type":"repeat","count":4,"body":[{"type":"turn_left"}]}]},` +
		`{"type":"turn_left"},` +
		`{"type":"move"}` +
		`]}`
	trace := runProgram(t, goalBelowStartLevel(t), program)
	if trace.Outcome != OutcomeReachedGoal {
		t.Fatalf("outcome = %q, want %q", trace.Outcome, OutcomeReachedGoal)
	}
	if len(trace.Steps) != 200 {
		t.Fatalf("len(steps) = %d, want 200", len(trace.Steps))
	}
	faces := []Direction{DirectionNorth, DirectionWest, DirectionSouth, DirectionEast}
	for i, got := range trace.Steps[:199] {
		if got.Step != i+1 || got.Event != EventTurnedLeft || got.Position != (Position{X: 0, Y: 0}) || got.Direction != faces[i%4] {
			t.Fatalf("step %d = %+v, want a left turn at (0, 0) facing %s", i+1, got, faces[i%4])
		}
	}
	want := TraceEntry{Step: 200, Block: []int{3}, Event: EventReachedGoal, Position: Position{X: 0, Y: 1}, Direction: DirectionSouth}
	if got := trace.Steps[199]; !reflect.DeepEqual(got, want) {
		t.Fatalf("step 200 = %+v, want %+v", got, want)
	}
}

func TestRunIsDeterministic(t *testing.T) {
	level := nestingBuilderLevel(t)
	validated := expectAccepted(t, level, nestedMovesProgram())
	first, err := Run(validated, level)
	if err != nil {
		t.Fatalf("Run returned an error: %v", err)
	}
	for i := 0; i < 20; i++ {
		again, err := Run(validated, level)
		if err != nil {
			t.Fatalf("run %d returned an error: %v", i+2, err)
		}
		if !reflect.DeepEqual(again, first) {
			t.Fatalf("run %d differs from the first run:\n got: %+v\nwant: %+v", i+2, again, first)
		}
	}
}

func TestRunRejectsUnvalidatedOrMismatchedProgram(t *testing.T) {
	t.Run("zero value", func(t *testing.T) {
		trace, err := Run(ValidatedProgram{}, explorerLevel(t))
		expectRefused(t, trace, err)
	})
	t.Run("program validated for a level that allows nesting, run on a level that does not", func(t *testing.T) {
		validated := expectAccepted(t, nestingBuilderLevel(t), nestedMovesProgram())
		trace, err := Run(validated, explorerLevel(t))
		expectRefused(t, trace, err)
	})
	t.Run("level whose max_blocks is zero", func(t *testing.T) {
		validated := expectAccepted(t, explorerLevel(t), flatProgram(4))
		narrower := explorerLevel(t)
		narrower.MaxBlocks = 0
		trace, err := Run(validated, narrower)
		expectRefused(t, trace, err)
	})
}

func TestRunLeavesValidatedProgramUnchanged(t *testing.T) {
	level := nestingBuilderLevel(t)
	validated := expectAccepted(t, level, nestedMovesProgram())
	before := renderBlocks(validated.program.Blocks)
	if before != "repeat(2){repeat(2){move}}" {
		t.Fatalf("validated program renders as %q, want %q", before, "repeat(2){repeat(2){move}}")
	}
	if _, err := Run(validated, level); err != nil {
		t.Fatalf("Run returned an error: %v", err)
	}
	if after := renderBlocks(validated.program.Blocks); after != before {
		t.Fatalf("a run changed the validated program: %q became %q", before, after)
	}
}

func TestRunTraceBlockPathsAreIndependent(t *testing.T) {
	trace := runProgram(t, nestingBuilderLevel(t), nestedMovesProgram())
	if len(trace.Steps) != 4 {
		t.Fatalf("len(steps) = %d, want 4", len(trace.Steps))
	}
	trace.Steps[0].Block[0] = 9
	want := []int{0, 0, 0}
	for i := 1; i < len(trace.Steps); i++ {
		if !reflect.DeepEqual(trace.Steps[i].Block, want) {
			t.Fatalf("entry %d changed when entry 1 was edited: %v", i+1, trace.Steps[i].Block)
		}
	}
}
