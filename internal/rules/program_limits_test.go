package rules

import (
	"errors"
	"fmt"
	"reflect"
	"testing"
	"time"
)

// guardLimit bounds how long one check may run. A regression that loops or recurses
// without end fails its test at this limit instead of hanging the test run.
const guardLimit = 10 * time.Second

// mustReturnWithin runs f in its own goroutine and fails the test unless f returns
// within guardLimit. f must not call methods of t: it stores its results in
// variables that the caller reads after mustReturnWithin returns.
func mustReturnWithin(t *testing.T, f func()) {
	t.Helper()
	done := make(chan struct{})
	go func() {
		defer close(done)
		f()
	}()
	select {
	case <-done:
	case <-time.After(guardLimit):
		t.Fatalf("the call did not return within %v", guardLimit)
	}
}

// handBuiltProblems validates p, a program that the test builds by hand, against
// level. It fails the test unless the call returns in time, reports an error that is
// a ValidationErrors value, and returns the zero ValidatedProgram. It returns the
// problems reported.
func handBuiltProblems(t *testing.T, p Program, level Level) ValidationErrors {
	t.Helper()
	var validated ValidatedProgram
	var err error
	mustReturnWithin(t, func() {
		validated, err = ValidateProgram(p, level)
	})
	if err == nil {
		t.Fatal("ValidateProgram accepted a hand-built program that breaks the program rules")
	}
	var problems ValidationErrors
	if !errors.As(err, &problems) {
		t.Fatalf("ValidateProgram returned %T, want ValidationErrors", err)
	}
	if !reflect.DeepEqual(validated, ValidatedProgram{}) {
		t.Errorf("a failed ValidateProgram returned a non-zero value: %+v", validated)
	}
	return problems
}

// handBuiltRepeat returns a program whose only top-level block is a repeat with the
// given count and body. The body is used as it is, so a test can pass an empty body.
func handBuiltRepeat(count int, body []Block) Program {
	return Program{Blocks: []Block{{Type: BlockRepeat, Count: count, Body: body}}}
}

// nestedRepeats returns a program of depth repeat blocks, each with count 2, where
// each repeat holds the next one. The innermost repeat holds one move. The outermost
// repeat is blocks[0].
func nestedRepeats(depth int) Program {
	block := Block{Type: BlockMove}
	for i := 0; i < depth; i++ {
		block = Block{Type: BlockRepeat, Count: 2, Body: []Block{block}}
	}
	return Program{Blocks: []Block{block}}
}

// TestProgramValidateRejectsCountOutsideTwoToNine checks the count limits of a repeat
// that is built by hand. The same document, read by ParseProgram, gives the same
// problem, so the parser and the validator apply one definition of the limit.
func TestProgramValidateRejectsCountOutsideTwoToNine(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	for _, count := range []int{1 << 40, 10, 1, 0, -5} {
		t.Run(fmt.Sprintf("count %d with an empty body", count), func(t *testing.T) {
			doc := fmt.Sprintf(`{"blocks":[{"type":"repeat","count":%d,"body":[]}]}`, count)
			want := []wantProblem{{CodeInvalidValue, "blocks[0].count"}}
			expectProblems(t, readProblems(t, []byte(doc)), want)
			expectProblems(t, handBuiltProblems(t, handBuiltRepeat(count, []Block{}), level), want)
		})
	}
}

// TestProgramValidateAcceptsCountsTwoAndNine is a boundary guard: the smallest and the
// largest allowed counts still pass the validator.
func TestProgramValidateAcceptsCountsTwoAndNine(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	for _, count := range []int{2, 9} {
		t.Run(fmt.Sprintf("count %d", count), func(t *testing.T) {
			var err error
			mustReturnWithin(t, func() {
				_, err = ValidateProgram(handBuiltRepeat(count, []Block{{Type: BlockMove}}), level)
			})
			if err != nil {
				t.Errorf("ValidateProgram returned an error for count %d: %v", count, err)
			}
		})
	}
}

// TestRunRefusesHandBuiltRepeatsOutsideTwoToNine checks that Run refuses a validated
// program whose repeat count is outside 2 to 9, instead of running it. The program
// is built by hand inside the package, the only way to hold a ValidatedProgram that
// was not checked by ValidateProgram.
func TestRunRefusesHandBuiltRepeatsOutsideTwoToNine(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	for _, count := range []int{1 << 40, 10, 1, 0, -5} {
		t.Run(fmt.Sprintf("count %d with an empty body", count), func(t *testing.T) {
			forged := ValidatedProgram{program: handBuiltRepeat(count, []Block{}), valid: true}
			var trace Trace
			var err error
			mustReturnWithin(t, func() {
				trace, err = Run(forged, level)
			})
			if err == nil {
				t.Fatal("Run accepted a program whose repeat count is outside 2 to 9")
			}
			if !reflect.DeepEqual(trace, Trace{}) {
				t.Errorf("a failed Run returned a non-zero trace: %+v", trace)
			}
		})
	}
}

// TestProgramValidateRejectsRepeatDeeperThanTwoLevels checks the depth limit of a
// program built by hand. A repeat at depth three is one problem, at its own path. The
// same document, read by ParseProgram, gives the same problem.
func TestProgramValidateRejectsRepeatDeeperThanTwoLevels(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	doc := `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]}]}]}`
	want := []wantProblem{{CodeTooDeep, "blocks[0].body[0].body[0]"}}
	expectProblems(t, readProblems(t, []byte(doc)), want)
	expectProblems(t, handBuiltProblems(t, nestedRepeats(3), level), want)
}

// TestProgramValidateDoesNotInspectBodyOfTooDeepRepeat checks that nothing inside the
// body of a repeat at depth three is reported, as ParseProgram does not report it.
func TestProgramValidateDoesNotInspectBodyOfTooDeepRepeat(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	doc := `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"jump"},{"type":"repeat","count":1,"body":[{"type":"move"}]}]}]}]}]}`
	want := []wantProblem{{CodeTooDeep, "blocks[0].body[0].body[0]"}}
	expectProblems(t, readProblems(t, []byte(doc)), want)
	inner := Block{Type: BlockRepeat, Count: 1, Body: []Block{{Type: BlockMove}}}
	deepest := Block{Type: BlockRepeat, Count: 2, Body: []Block{{Type: "jump"}, inner}}
	middle := Block{Type: BlockRepeat, Count: 2, Body: []Block{deepest}}
	outer := Block{Type: BlockRepeat, Count: 2, Body: []Block{middle}}
	expectProblems(t, handBuiltProblems(t, Program{Blocks: []Block{outer}}, level), want)
}

// TestProgramValidateChecksEachBlockInOrder checks the order of the problems of one
// block, which is the type, then the nesting, then the count, then the depth, and
// the order of the blocks in document order.
func TestProgramValidateChecksEachBlockInOrder(t *testing.T) {
	t.Run("type before count", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_left", "turn_right"]`, false)
		got := handBuiltProblems(t, handBuiltRepeat(1, []Block{}), level)
		expectProblems(t, got, []wantProblem{
			{CodeInvalidValue, "blocks[0].type"},
			{CodeInvalidValue, "blocks[0].count"},
		})
	})
	t.Run("nesting, count and depth in a repeat of depth three", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, false)
		deepest := Block{Type: BlockRepeat, Count: 1, Body: []Block{{Type: BlockMove}}}
		middle := Block{Type: BlockRepeat, Count: 2, Body: []Block{deepest}}
		outer := Block{Type: BlockRepeat, Count: 2, Body: []Block{middle}}
		want := []wantProblem{
			{CodeInvalidValue, "blocks[0].body[0].type"},
			{CodeInvalidValue, "blocks[0].body[0].body[0].type"},
			{CodeInvalidValue, "blocks[0].body[0].body[0].count"},
			{CodeTooDeep, "blocks[0].body[0].body[0]"},
		}
		for run := 0; run < 20; run++ {
			expectProblems(t, handBuiltProblems(t, Program{Blocks: []Block{outer}}, level), want)
		}
	})
}

// TestProgramValidateDeepProgramTerminates checks a program nested 100000 levels deep,
// and a program whose repeat body is its own slice. Each must give one problem, at the
// depth limit, and return. The validator must not recurse past the limit, and must not
// count the blocks of a tree it has found too deep.
func TestProgramValidateDeepProgramTerminates(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	want := []wantProblem{{CodeTooDeep, "blocks[0].body[0].body[0]"}}
	t.Run("100000 levels", func(t *testing.T) {
		p := nestedRepeats(100000)
		expectProblems(t, handBuiltProblems(t, p, level), want)
		var trace Trace
		var err error
		forged := ValidatedProgram{program: p, valid: true}
		mustReturnWithin(t, func() {
			trace, err = Run(forged, level)
		})
		if err == nil {
			t.Error("Run accepted a program nested beyond the depth limit")
		}
		if !reflect.DeepEqual(trace, Trace{}) {
			t.Errorf("a failed Run returned a non-zero trace")
		}
	})
	t.Run("a body that is its own ancestor", func(t *testing.T) {
		loop := make([]Block, 1)
		loop[0] = Block{Type: BlockRepeat, Count: 2, Body: loop}
		expectProblems(t, handBuiltProblems(t, Program{Blocks: loop}, level), want)
	})
}
