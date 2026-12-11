package rules

import "errors"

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
// order: the blocks in document order, with each block's type checked before the
// blocks in its body, and the block count checked last.
//
// A nil error means that the program passes the rules for this level. It does
// not mean that the program reaches the goal, and it does not run the program.
// The level must have passed the level rules, as ParseLevel checks them. A level
// that has not passed is refused with a plain error, which is not a
// ValidationErrors value. The program must be a tree as produced by
// ParseProgram: no body may share its slice with one of its ancestors.
func ValidateProgram(p Program, level Level) (ValidatedProgram, error) {
	if problems := validateLevel(level); len(problems) > 0 {
		return ValidatedProgram{}, errors.New("the level has not passed the level rules")
	}
	problems := checkProgramBlocks(nil, p.Blocks, "blocks", false, level)
	if CountBlocks(p) > level.MaxBlocks {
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
// and inRepeat reports whether list is the body of a repeat block. Each block is
// checked for its type first. A repeat inside a repeat is checked for nesting only
// when its own type is allowed, so each block reports at most one problem of these
// two kinds. The body of a repeat is then checked, one level deeper.
func checkProgramBlocks(problems ValidationErrors, list []Block, path string, inRepeat bool, level Level) ValidationErrors {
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
		case block.Type == BlockRepeat && inRepeat && !level.NestingAllowed:
			problems = append(problems, ValidationError{
				Code:    CodeInvalidValue,
				Path:    typePath,
				Message: "a repeat may not contain a repeat on this level",
			})
		}
		if block.Type == BlockRepeat {
			problems = checkProgramBlocks(problems, block.Body, joinPath(blockPath, "body"), true, level)
		}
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
