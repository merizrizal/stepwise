package rules

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

// mustValidLevel parses data with ParseLevel and fails the test if any problem is
// reported. The levels used by the program tests therefore have passed the level
// rules.
func mustValidLevel(t *testing.T, data []byte) Level {
	t.Helper()
	level, err := ParseLevel(data)
	if err != nil {
		t.Fatalf("ParseLevel returned an error: %v", err)
	}
	return level
}

// explorerLevel returns the explorer level of the program tests.
func explorerLevel(t *testing.T) Level {
	t.Helper()
	return mustValidLevel(t, levelDocument(t))
}

// builderLevel returns a Builder level built from the explorer level: a 6 by 6
// grid and max_blocks 20. allowed is the JSON array of allowed blocks, and nesting
// sets nesting_allowed.
func builderLevel(t *testing.T, allowed string, nesting bool) Level {
	t.Helper()
	pairs := []string{
		`"pathway": "explorer"`, `"pathway": "builder"`,
		`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
		`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ` + allowed,
		`"max_blocks": 12`, `"max_blocks": 20`,
	}
	if nesting {
		pairs = append(pairs, `"nesting_allowed": false`, `"nesting_allowed": true`)
	}
	return mustValidLevel(t, levelDocument(t, pairs...))
}

// readAgainstLevelProblems checks the program in input against level and returns
// the problems reported. It returns nil when the check passes. It fails the test
// when the input does not parse, when the error is not a ValidationErrors value,
// or when a failed check returns anything other than the zero ValidatedProgram.
func readAgainstLevelProblems(t *testing.T, level Level, input string) ValidationErrors {
	t.Helper()
	validated, err := ValidateProgram(mustParse(t, input), level)
	if err == nil {
		if !validated.valid {
			t.Errorf("a passing ValidateProgram returned a value that is not valid")
		}
		return nil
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

// expectAccepted checks the program in input against level, fails the test unless
// the check passes, and returns the validated program.
func expectAccepted(t *testing.T, level Level, input string) ValidatedProgram {
	t.Helper()
	validated, err := ValidateProgram(mustParse(t, input), level)
	if err != nil {
		t.Fatalf("ValidateProgram returned an error: %v", err)
	}
	if !validated.valid {
		t.Fatalf("a passing ValidateProgram returned a value that is not valid")
	}
	return validated
}

// moveList returns n move blocks separated by commas, for use inside a JSON array.
func moveList(n int) string {
	return strings.TrimSuffix(strings.Repeat(`{"type":"move"},`, n), ",")
}

// flatProgram returns a program document whose top-level blocks are n moves.
func flatProgram(n int) string {
	return `{"blocks":[` + moveList(n) + `]}`
}

// repeatProgram returns a program document with one repeat block. body holds the
// elements of the repeat's body, for use inside a JSON array.
func repeatProgram(count int, body string) string {
	return fmt.Sprintf(`{"blocks":[{"type":"repeat","count":%d,"body":[%s]}]}`, count, body)
}

func TestProgramValidateRejectsDisallowedBlocks(t *testing.T) {
	t.Run("repeat is not allowed on an explorer level", func(t *testing.T) {
		got := readAgainstLevelProblems(t, explorerLevel(t),
			`{"blocks":[{"type":"move"},{"type":"repeat","count":2,"body":[{"type":"move"}]}]}`)
		expectProblems(t, got, invalidAt("blocks[1].type"))
	})
	t.Run("turn_left is not allowed on this builder level", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_right", "repeat"]`, false)
		got := readAgainstLevelProblems(t, level,
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"},{"type":"turn_left"}]}]}`)
		expectProblems(t, got, invalidAt("blocks[0].body[1].type"))
	})
}

func TestProgramValidateNestingOnNoNestingLevel(t *testing.T) {
	nested := `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]}]}`
	t.Run("repeat inside a repeat on a level that forbids nesting", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, false)
		got := readAgainstLevelProblems(t, level, nested)
		expectProblems(t, got, invalidAt("blocks[0].body[0].type"))
	})
	t.Run("the same program on a level that allows nesting", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
		expectAccepted(t, level, nested)
	})
	t.Run("nesting error and disallowed block are each reported once, in order", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_right", "repeat"]`, false)
		got := readAgainstLevelProblems(t, level,
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"turn_left"}]}]}]}`)
		expectProblems(t, got, invalidAt("blocks[0].body[0].type", "blocks[0].body[0].body[0].type"))
	})
	t.Run("a disallowed repeat inside a repeat reports its type only", func(t *testing.T) {
		got := readAgainstLevelProblems(t, explorerLevel(t), nested)
		expectProblems(t, got, invalidAt("blocks[0].type", "blocks[0].body[0].type"))
	})
}

func TestProgramValidateCountLimitBoundary(t *testing.T) {
	t.Run("12 blocks are accepted on an explorer level", func(t *testing.T) {
		expectAccepted(t, explorerLevel(t), flatProgram(12))
	})
	t.Run("13 blocks are rejected on an explorer level", func(t *testing.T) {
		got := readAgainstLevelProblems(t, explorerLevel(t), flatProgram(13))
		expectProblems(t, got, invalidAt("blocks"))
	})
	t.Run("a repeat that makes 21 blocks is rejected on a builder level", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
		got := readAgainstLevelProblems(t, level, repeatProgram(9, moveList(20)))
		expectProblems(t, got, invalidAt("blocks"))
	})
}

func TestProgramValidateBuilderTwentyAndTwentyOne(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, false)
	t.Run("20 flat blocks are valid", func(t *testing.T) {
		expectAccepted(t, level, flatProgram(20))
	})
	t.Run("21 flat blocks are rejected", func(t *testing.T) {
		got := readAgainstLevelProblems(t, level, flatProgram(21))
		expectProblems(t, got, invalidAt("blocks"))
	})
}

func TestProgramValidateCountIsNotMultipliedByRepeatCount(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	input := repeatProgram(9, moveList(19))
	if got := CountBlocks(mustParse(t, input)); got != 20 {
		t.Fatalf("CountBlocks = %d, want 20", got)
	}
	expectAccepted(t, level, input)
}

func TestProgramValidateAcceptsEmptyProgramAndEmptyRepeat(t *testing.T) {
	t.Run("empty program on an explorer level", func(t *testing.T) {
		expectAccepted(t, explorerLevel(t), `{"blocks":[]}`)
	})
	t.Run("empty repeat body counts one block", func(t *testing.T) {
		level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, false)
		input := `{"blocks":[{"type":"repeat","count":2,"body":[]}]}`
		if got := CountBlocks(mustParse(t, input)); got != 1 {
			t.Fatalf("CountBlocks = %d, want 1", got)
		}
		expectAccepted(t, level, input)
	})
}

func TestProgramValidateReportsSeveralErrorsInStableOrder(t *testing.T) {
	level := builderLevel(t, `["move", "turn_right", "repeat"]`, false)
	input := `{"blocks":[{"type":"turn_left"},` +
		`{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]},` +
		moveList(18) + `]}`
	want := invalidAt("blocks[0].type", "blocks[1].body[0].type", "blocks")
	for run := 0; run < 20; run++ {
		expectProblems(t, readAgainstLevelProblems(t, level, input), want)
	}
}

func TestProgramValidateFailureReturnsNoValidatedProgram(t *testing.T) {
	explorer := explorerLevel(t)
	builderNoTurnLeft := builderLevel(t, `["move", "turn_right", "repeat"]`, false)
	builderNoNesting := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, false)
	builderNesting := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	cases := []struct {
		name  string
		level Level
		input string
	}{
		{"repeat on explorer", explorer,
			`{"blocks":[{"type":"move"},{"type":"repeat","count":2,"body":[{"type":"move"}]}]}`},
		{"turn_left not allowed", builderNoTurnLeft,
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"},{"type":"turn_left"}]}]}`},
		{"nested repeat", builderNoNesting,
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]}]}`},
		{"nested disallowed block", builderNoTurnLeft,
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"turn_left"}]}]}]}`},
		{"13 blocks on explorer", explorer, flatProgram(13)},
		{"21 blocks on builder", builderNoNesting, flatProgram(21)},
		{"repeat with 21 blocks", builderNesting, repeatProgram(9, moveList(20))},
		{"several problems", builderNoTurnLeft,
			`{"blocks":[{"type":"turn_left"},` +
				`{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]},` +
				moveList(18) + `]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			validated, err := ValidateProgram(mustParse(t, tc.input), tc.level)
			if err == nil {
				t.Fatal("ValidateProgram accepted a program that should fail")
			}
			if !reflect.DeepEqual(validated, ValidatedProgram{}) {
				t.Errorf("a failed ValidateProgram returned a non-zero value: %+v", validated)
			}
		})
	}
}

func TestProgramValidateRefusesLevelThatFailedLevelRules(t *testing.T) {
	level := explorerLevel(t)
	level.MaxBlocks = 0
	for _, input := range []string{
		`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]}`,
		flatProgram(1),
	} {
		validated, err := ValidateProgram(mustParse(t, input), level)
		if err == nil {
			t.Fatalf("ValidateProgram(%s) accepted a level that failed the level rules", input)
		}
		var problems ValidationErrors
		if errors.As(err, &problems) {
			t.Errorf("a level refusal was reported as program problems: %v", problems)
		}
		if !reflect.DeepEqual(validated, ValidatedProgram{}) {
			t.Errorf("a refused ValidateProgram returned a non-zero value: %+v", validated)
		}
	}
}

func TestProgramValidateResultIsNotChangedByLaterEdits(t *testing.T) {
	level := builderLevel(t, `["move", "turn_left", "turn_right", "repeat"]`, true)
	program := mustParse(t, `{"blocks":[{"type":"move"},{"type":"repeat","count":2,"body":[{"type":"move"},{"type":"turn_right"}]}]}`)
	validated, err := ValidateProgram(program, level)
	if err != nil {
		t.Fatalf("ValidateProgram returned an error: %v", err)
	}
	before := renderBlocks(validated.program.Blocks)
	if before != "move,repeat(2){move,turn_right}" {
		t.Fatalf("validated program is %q, want the program as written", before)
	}
	program.Blocks[0].Type = BlockTurnLeft
	program.Blocks[1].Body[0] = Block{Type: BlockTurnRight}
	if after := renderBlocks(validated.program.Blocks); after != before {
		t.Errorf("validated program changed from %q to %q after the caller edited its program", before, after)
	}
}

func TestProgramValidateZeroValueIsNotAValidProgram(t *testing.T) {
	var zero ValidatedProgram
	if zero.valid {
		t.Error("the zero ValidatedProgram is marked valid")
	}
	validated := expectAccepted(t, explorerLevel(t), `{"blocks":[]}`)
	if !validated.valid {
		t.Error("a valid empty program is not marked valid")
	}
}
