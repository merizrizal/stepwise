package rules

import (
	"reflect"
	"testing"
)

// The programs of the result tests, in the compact form that ParseProgram reads.
const (
	fourMoveProgram     = `{"blocks":[{"type":"move"},{"type":"move"},{"type":"move"},{"type":"move"}]}`
	sixBlockProgram     = `{"blocks":[{"type":"move"},{"type":"move"},{"type":"move"},{"type":"move"},{"type":"turn_left"},{"type":"move"}]}`
	nestedRepeatProgram = `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]}]}`
)

// fourMoveSteps is the steps array of the four-move run on the explorer level, which
// reaches the goal on its fourth move. It is written out in full, not computed.
const fourMoveSteps = `[{"step":1,"block":[0],"event":"moved","position":{"x":1,"y":0},"direction":"east"},{"step":2,"block":[1],"event":"moved","position":{"x":2,"y":0},"direction":"east"},{"step":3,"block":[2],"event":"moved","position":{"x":3,"y":0},"direction":"east"},{"step":4,"block":[3],"event":"reached_goal","position":{"x":4,"y":0},"direction":"east"}]`

// wallAheadLevel returns the explorer level with a wall at (1, 0), directly ahead of
// the start at (0, 0), which faces east.
func wallAheadLevel(t *testing.T) Level {
	t.Helper()
	return mustValidLevel(t, levelDocument(t, `"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 1, "y": 0 } ]`))
}

// resultOf validates input against level, which must pass, runs it with ComputeResult
// and returns the result. It fails the test on any error.
func resultOf(t *testing.T, level Level, input string) Result {
	t.Helper()
	validated := expectAccepted(t, level, input)
	res, err := ComputeResult(validated, level)
	if err != nil {
		t.Fatalf("ComputeResult returned an error: %v", err)
	}
	return res
}

// encodedOf encodes res and fails the test on any error.
func encodedOf(t *testing.T, res Result) []byte {
	t.Helper()
	data, err := EncodeResult(res)
	if err != nil {
		t.Fatalf("EncodeResult returned an error: %v", err)
	}
	return data
}

// expectEncoded checks that res encodes to want, byte for byte.
func expectEncoded(t *testing.T, res Result, want string) {
	t.Helper()
	got := string(encodedOf(t, res))
	if got != want {
		t.Fatalf("encoded result differs\n got: %s\nwant: %s", got, want)
	}
}

// expectResultBytes checks that the run of input on level encodes to want, byte for byte.
func expectResultBytes(t *testing.T, level Level, input, want string) {
	t.Helper()
	expectEncoded(t, resultOf(t, level, input), want)
}

// expectEncodeRefused checks that EncodeResult returns an error and nil bytes for res.
func expectEncodeRefused(t *testing.T, res Result) {
	t.Helper()
	data, err := EncodeResult(res)
	if err == nil {
		t.Fatalf("EncodeResult returned no error, want one")
	}
	if data != nil {
		t.Fatalf("EncodeResult returned bytes together with an error: %s", data)
	}
}

// expectResultRefused checks that ComputeResult refused the run: it returned an error
// and the zero Result.
func expectResultRefused(t *testing.T, res Result, err error) {
	t.Helper()
	if err == nil {
		t.Fatalf("ComputeResult returned no error, want one")
	}
	if !reflect.DeepEqual(res, Result{}) {
		t.Fatalf("a refused ComputeResult returned a non-zero result: %+v", res)
	}
}

func TestResultStarFollowsTargetCount(t *testing.T) {
	t.Run("count equal to the target earns a star", func(t *testing.T) {
		expectResultBytes(t, explorerLevel(t), fourMoveProgram,
			`{"outcome":"reached_goal","star":true,"block_count":4,"steps":`+fourMoveSteps+`}`)
	})
	t.Run("count below the target earns a star", func(t *testing.T) {
		level := mustValidLevel(t, levelDocument(t, `"star_target": 4`, `"star_target": 5`))
		expectResultBytes(t, level, fourMoveProgram,
			`{"outcome":"reached_goal","star":true,"block_count":4,"steps":`+fourMoveSteps+`}`)
	})
	t.Run("count above the target earns no star", func(t *testing.T) {
		level := mustValidLevel(t, levelDocument(t, `"star_target": 4`, `"star_target": 3`))
		expectResultBytes(t, level, fourMoveProgram,
			`{"outcome":"reached_goal","star":false,"block_count":4,"steps":`+fourMoveSteps+`}`)
	})
	t.Run("a level without a star target earns no star", func(t *testing.T) {
		level := mustValidLevel(t, levelDocument(t, `"star_target": 4,`, ``))
		expectResultBytes(t, level, fourMoveProgram,
			`{"outcome":"reached_goal","star":false,"block_count":4,"steps":`+fourMoveSteps+`}`)
	})
}

func TestResultStarNeedsReachedGoal(t *testing.T) {
	t.Run("ended short within the target earns no star", func(t *testing.T) {
		expectResultBytes(t, explorerLevel(t), `{"blocks":[{"type":"turn_left"}]}`,
			`{"outcome":"ended_short","star":false,"block_count":1,"steps":[{"step":1,"block":[0],"event":"turned_left","position":{"x":0,"y":0},"direction":"north"}]}`)
	})
	t.Run("hit wall within the target earns no star", func(t *testing.T) {
		expectResultBytes(t, wallAheadLevel(t), `{"blocks":[{"type":"move"},{"type":"turn_left"}]}`,
			`{"outcome":"hit_wall","star":false,"block_count":2,"steps":[{"step":1,"block":[0],"event":"hit_wall","position":{"x":0,"y":0},"direction":"east"}]}`)
	})
	t.Run("left grid within the target earns no star", func(t *testing.T) {
		expectResultBytes(t, explorerLevel(t), `{"blocks":[{"type":"turn_left"},{"type":"move"}]}`,
			`{"outcome":"left_grid","star":false,"block_count":2,"steps":[{"step":1,"block":[0],"event":"turned_left","position":{"x":0,"y":0},"direction":"north"},{"step":2,"block":[1],"event":"left_grid","position":{"x":0,"y":0},"direction":"north"}]}`)
	})
}

func TestResultCountsWholeProgramAsWritten(t *testing.T) {
	t.Run("goal reached with two blocks left over is counted at target four", func(t *testing.T) {
		expectResultBytes(t, explorerLevel(t), sixBlockProgram,
			`{"outcome":"reached_goal","star":false,"block_count":6,"steps":`+fourMoveSteps+`}`)
	})
	t.Run("goal reached with two blocks left over earns a star at target six", func(t *testing.T) {
		level := mustValidLevel(t, levelDocument(t, `"star_target": 4`, `"star_target": 6`))
		expectResultBytes(t, level, sixBlockProgram,
			`{"outcome":"reached_goal","star":true,"block_count":6,"steps":`+fourMoveSteps+`}`)
	})
}

func TestResultEmptyTraceEncodesEmptySteps(t *testing.T) {
	const emptyBytes = `{"outcome":"ended_short","star":false,"block_count":0,"steps":[]}`
	t.Run("empty program", func(t *testing.T) {
		expectResultBytes(t, explorerLevel(t), `{"blocks":[]}`, emptyBytes)
	})
	t.Run("nil steps", func(t *testing.T) {
		expectEncoded(t, Result{Outcome: OutcomeEndedShort, Star: false, BlockCount: 0, Steps: nil}, emptyBytes)
	})
	t.Run("empty steps", func(t *testing.T) {
		expectEncoded(t, Result{Outcome: OutcomeEndedShort, Star: false, BlockCount: 0, Steps: []TraceEntry{}}, emptyBytes)
	})
	t.Run("nil block path encodes as an empty array", func(t *testing.T) {
		expectEncoded(t, Result{
			Outcome: OutcomeEndedShort,
			Steps: []TraceEntry{
				{Step: 1, Block: nil, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: DirectionEast},
			},
		}, `{"outcome":"ended_short","star":false,"block_count":0,"steps":[{"step":1,"block":[],"event":"moved","position":{"x":1,"y":0},"direction":"east"}]}`)
	})
}

func TestResultOneStepExampleMatchesSpecBytes(t *testing.T) {
	const want = `{"outcome":"hit_wall","star":false,"block_count":2,"steps":[{"step":1,"block":[0],"event":"hit_wall","position":{"x":0,"y":0},"direction":"east"}]}`
	t.Run("through a run", func(t *testing.T) {
		expectResultBytes(t, wallAheadLevel(t), `{"blocks":[{"type":"move"},{"type":"turn_left"}]}`, want)
	})
	t.Run("from a hand-built result", func(t *testing.T) {
		expectEncoded(t, Result{
			Outcome:    OutcomeHitWall,
			Star:       false,
			BlockCount: 2,
			Steps: []TraceEntry{
				{Step: 1, Block: []int{0}, Event: EventHitWall, Position: Position{X: 0, Y: 0}, Direction: DirectionEast},
			},
		}, want)
	})
}

func TestResultEncodingMatchesLiteralBytes(t *testing.T) {
	t.Run("four moves reaching the goal", func(t *testing.T) {
		expectResultBytes(t, explorerLevel(t), fourMoveProgram,
			`{"outcome":"reached_goal","star":true,"block_count":4,"steps":[{"step":1,"block":[0],"event":"moved","position":{"x":1,"y":0},"direction":"east"},{"step":2,"block":[1],"event":"moved","position":{"x":2,"y":0},"direction":"east"},{"step":3,"block":[2],"event":"moved","position":{"x":3,"y":0},"direction":"east"},{"step":4,"block":[3],"event":"reached_goal","position":{"x":4,"y":0},"direction":"east"}]}`)
	})
	t.Run("nested repeat keeps the block path of each step", func(t *testing.T) {
		expectResultBytes(t, nestingBuilderLevel(t), nestedRepeatProgram,
			`{"outcome":"reached_goal","star":true,"block_count":3,"steps":[{"step":1,"block":[0,0,0],"event":"moved","position":{"x":1,"y":0},"direction":"east"},{"step":2,"block":[0,0,0],"event":"moved","position":{"x":2,"y":0},"direction":"east"},{"step":3,"block":[0,0,0],"event":"moved","position":{"x":3,"y":0},"direction":"east"},{"step":4,"block":[0,0,0],"event":"reached_goal","position":{"x":4,"y":0},"direction":"east"}]}`)
	})
}

func TestResultEncodingRejectsUnknownValues(t *testing.T) {
	t.Run("unknown outcome", func(t *testing.T) {
		expectEncodeRefused(t, Result{Outcome: Outcome("jumped")})
	})
	t.Run("unknown event", func(t *testing.T) {
		expectEncodeRefused(t, Result{
			Outcome: OutcomeEndedShort,
			Steps: []TraceEntry{
				{Step: 1, Block: []int{0}, Event: Event("teleported"), Position: Position{X: 0, Y: 0}, Direction: DirectionEast},
			},
		})
	})
	t.Run("unknown direction", func(t *testing.T) {
		expectEncodeRefused(t, Result{
			Outcome: OutcomeEndedShort,
			Steps: []TraceEntry{
				{Step: 1, Block: []int{0}, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: Direction("up")},
			},
		})
	})
	t.Run("unknown event after a valid step gives no partial document", func(t *testing.T) {
		expectEncodeRefused(t, Result{
			Outcome: OutcomeEndedShort,
			Steps: []TraceEntry{
				{Step: 1, Block: []int{0}, Event: EventMoved, Position: Position{X: 1, Y: 0}, Direction: DirectionEast},
				{Step: 2, Block: []int{1}, Event: Event("teleported"), Position: Position{X: 2, Y: 0}, Direction: DirectionEast},
			},
		})
	})
}

func TestResultRefusesUnvalidatedOrMismatchedProgram(t *testing.T) {
	t.Run("zero value program", func(t *testing.T) {
		res, err := ComputeResult(ValidatedProgram{}, explorerLevel(t))
		expectResultRefused(t, res, err)
	})
	t.Run("program validated on a nesting level, run on an explorer level", func(t *testing.T) {
		validated := expectAccepted(t, nestingBuilderLevel(t), nestedMovesProgram())
		res, err := ComputeResult(validated, explorerLevel(t))
		expectResultRefused(t, res, err)
	})
}

func TestResultIsDeterministic(t *testing.T) {
	t.Run("the same result encodes to the same bytes", func(t *testing.T) {
		res := resultOf(t, explorerLevel(t), fourMoveProgram)
		const want = `{"outcome":"reached_goal","star":true,"block_count":4,"steps":[{"step":1,"block":[0],"event":"moved","position":{"x":1,"y":0},"direction":"east"},{"step":2,"block":[1],"event":"moved","position":{"x":2,"y":0},"direction":"east"},{"step":3,"block":[2],"event":"moved","position":{"x":3,"y":0},"direction":"east"},{"step":4,"block":[3],"event":"reached_goal","position":{"x":4,"y":0},"direction":"east"}]}`
		expectEncoded(t, res, want)
		expectEncoded(t, res, want)
	})
	t.Run("the same input gives the same result every time", func(t *testing.T) {
		level := explorerLevel(t)
		validated := expectAccepted(t, level, fourMoveProgram)
		first, err := ComputeResult(validated, level)
		if err != nil {
			t.Fatalf("ComputeResult returned an error: %v", err)
		}
		for i := 0; i < 20; i++ {
			again, err := ComputeResult(validated, level)
			if err != nil {
				t.Fatalf("ComputeResult returned an error on call %d: %v", i+2, err)
			}
			if !reflect.DeepEqual(again, first) {
				t.Fatalf("call %d gave %+v, want %+v", i+2, again, first)
			}
		}
	})
}
