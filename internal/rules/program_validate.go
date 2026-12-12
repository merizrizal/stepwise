package rules

import (
	"errors"
	"fmt"
	"slices"
)

// ValidatedProgram is a program that has passed ValidateProgram against a level.
// Its fields are unexported, so a caller outside this package cannot build a
// value that looks valid. The zero value is not a valid program. The program is
// a private copy, so later edits to the caller's program do not change it.
type ValidatedProgram struct {
	program Program
	valid   bool
}

// ValidateProgram checks p against the rules of level. When the program passes,
// it returns a ValidatedProgram and a nil error. When it does not, it returns the
// zero ValidatedProgram and every problem found, each with its path, in a fixed
// order: the blocks in document order. For each block, its type is checked first,
// then whether it is a repeat inside a repeat that the level does not allow, then
// its count, then its depth. The blocks of a repeat's body come after the repeat.
// The block count is checked last.
//
// A count outside 2 to 9, and a repeat nested deeper than two levels, are reported
// with the codes and paths that ParseProgram gives them. The check does not descend
// into a repeat that is too deep, so a program of repeats nested very deep, or a
// repeat body that shares its slice with one of its ancestors, is reported at the
// first too-deep repeat and the call returns.
//
// The program must still be a tree as produced by ParseProgram: no body of any block
// may share its slice with one of its ancestors. A shared body on a block that is not
// a repeat is not visited by the check and is not detected. The copy that a passing
// call makes follows every body, so it would overflow the stack for such a program.
//
// A nil error means that the program passes the rules for this level. It does
// not mean that the program reaches the goal, and it does not run the program.
// The level must have passed the level rules, as ParseLevel checks them. A level
// that has not passed is refused with a plain error, which is not a
// ValidationErrors value.
func ValidateProgram(p Program, level Level) (ValidatedProgram, error) {
	if problems := validateLevel(level); len(problems) > 0 {
		return ValidatedProgram{}, errors.New("the level has not passed the level rules")
	}
	problems := checkProgramBlocks(nil, p.Blocks, "blocks", 0, level)
	// CountBlocks has no bound on the depth of its input, so it is not called on a
	// program that has a repeat too deep.
	tooDeep := slices.ContainsFunc(problems, func(problem ValidationError) bool {
		return problem.Code == CodeTooDeep
	})
	if !tooDeep && CountBlocks(p) > level.MaxBlocks {
		problems = append(problems, ValidationError{
			Code:    CodeInvalidValue,
			Path:    "blocks",
			Message: "block count must not exceed max_blocks",
		})
	}
	if len(problems) > 0 {
		return ValidatedProgram{}, problems
	}
	return ValidatedProgram{program: Program{Blocks: copyBlocks(p.Blocks)}, valid: true}, nil
}

// checkProgramBlocks appends the problems of list to problems. path locates list,
// and nesting is the number of repeat blocks that enclose list. Each block is checked
// for its type first. A repeat inside a repeat is checked for nesting only when its
// own type is allowed, so a block reports at most one problem of these two kinds. A
// repeat is then checked for its count, and for its depth. A repeat at the depth limit
// is reported once, and its body is not visited. Any other repeat has its body checked
// one level deeper.
func checkProgramBlocks(problems ValidationErrors, list []Block, path string, nesting int, level Level) ValidationErrors {
	for i, block := range list {
		blockPath := indexPath(path, i)
		typePath := joinPath(blockPath, "type")
		switch {
		case !listContains(level.AllowedBlocks, string(block.Type)):
			problems = append(problems, ValidationError{
				Code:    CodeInvalidValue,
				Path:    typePath,
				Message: "block type is not in allowed_blocks",
			})
		case block.Type == BlockRepeat && nesting > 0 && !level.NestingAllowed:
			problems = append(problems, ValidationError{
				Code:    CodeInvalidValue,
				Path:    typePath,
				Message: "a repeat may not contain a repeat on this level",
			})
		}
		if block.Type != BlockRepeat {
			continue
		}
		if block.Count < minRepeatCount || block.Count > maxRepeatCount {
			problems = append(problems, ValidationError{
				Code:    CodeInvalidValue,
				Path:    joinPath(blockPath, "count"),
				Message: fmt.Sprintf("must be an integer from %d to %d", minRepeatCount, maxRepeatCount),
			})
		}
		if nesting >= maxRepeatDepth {
			problems = append(problems, ValidationError{
				Code:    CodeTooDeep,
				Path:    blockPath,
				Message: fmt.Sprintf("a repeat may nest at most %d levels deep", maxRepeatDepth),
			})
			continue
		}
		problems = checkProgramBlocks(problems, block.Body, joinPath(blockPath, "body"), nesting+1, level)
	}
	return problems
}

// copyBlocks returns a deep copy of list. A nil list stays nil and an empty list
// stays empty, so the copy has the same shape as the original.
func copyBlocks(list []Block) []Block {
	if list == nil {
		return nil
	}
	out := make([]Block, len(list))
	for i, block := range list {
		out[i] = block
		out[i].Body = copyBlocks(block.Body)
	}
	return out
}
