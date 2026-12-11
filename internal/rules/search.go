package rules

// SearchBudget is the largest number of candidate programs that the advisory search
// generates for one level. Each candidate costs one validation and at most one run,
// so the budget also bounds the work of a search. The candidates come in a fixed
// order, so the same level gives the same result on every run. The budget is not a
// time limit.
const SearchBudget = 10000

// SearchWarning reports a program that reaches the goal with a block count below the
// star target of its level. It is a warning: it never fails a level, and it is never
// reported as a SolvabilityFailure.
type SearchWarning struct {
	// Program is the program in canonical JSON, as EncodeProgram writes it.
	Program string

	// BlockCount is the block count of Program, as CountBlocks counts it.
	BlockCount int
}

// findShorterProgram searches for a program that is valid for level, has a block count
// strictly below the star target of level, and ends with reached_goal. It makes at most
// budget candidate runs, and it counts every candidate it generates against the budget.
// It returns the first such program in the order of the search, with true. When the
// budget ends the search first, it returns false and no error. It returns an error only
// when a generated candidate is refused, which would be a fault in the generator.
//
// Candidates are generated in order of block count, from 0 upward. Within one count they
// follow blockLists. A shorter program is therefore found before a longer one.
//
// The caller must check that level has a star target and that it has passed the level
// rules. The search reads level and changes nothing.
func findShorterProgram(level Level, budget int) (SearchWarning, bool, error) {
	limit := *level.StarTarget - 1
	if level.MaxBlocks < limit {
		limit = level.MaxBlocks
	}
	depth := candidateDepth(level)

	var (
		found SearchWarning
		ok    bool
		err   error
		tried int
	)
	visit := func(blocks []Block) bool {
		if tried >= budget {
			return false
		}
		tried++
		program := Program{Blocks: blocks}
		validated, validateErr := ValidateProgram(program, level)
		if validateErr != nil {
			err = validateErr
			return false
		}
		trace, runErr := Run(validated, level)
		if runErr != nil {
			err = runErr
			return false
		}
		if trace.Outcome != OutcomeReachedGoal {
			return true
		}
		encoded, encodeErr := EncodeProgram(program)
		if encodeErr != nil {
			err = encodeErr
			return false
		}
		found = SearchWarning{Program: string(encoded), BlockCount: CountBlocks(program)}
		ok = true
		return false
	}
	for count := 0; count <= limit; count++ {
		if !blockLists(level, count, depth, visit) {
			break
		}
	}
	if err != nil {
		return SearchWarning{}, false, err
	}
	return found, ok, nil
}

// candidateDepth returns the number of repeat levels that a candidate may open at its top
// level. The program rules allow two levels of repeat when the level allows nesting, and
// one level when it does not.
func candidateDepth(level Level) int {
	if level.NestingAllowed {
		return maxRepeatDepth
	}
	return 1
}

// blockLists calls visit with each list of blocks whose block count is exactly n and
// whose blocks the level allows. depth is the number of further repeat levels that a
// repeat in this list may open. The lists come in a fixed order: the first block is
// chosen by block count from 1 upward, and then the blocks of the rest of the list
// follow the same rule. blockLists returns false as soon as visit returns false, and
// true otherwise.
func blockLists(level Level, n, depth int, visit func([]Block) bool) bool {
	if n == 0 {
		return visit(nil)
	}
	for first := 1; first <= n; first++ {
		more := blockOfCount(level, first, depth, func(block Block) bool {
			return blockLists(level, n-first, depth, func(rest []Block) bool {
				return visit(append([]Block{block}, rest...))
			})
		})
		if !more {
			return false
		}
	}
	return true
}

// blockOfCount calls visit with each block whose block count is exactly k and that the
// level allows, and returns false as soon as visit does. A move or a turn has count 1.
// A repeat has count 1 plus the count of its body. Within one count, the primitive
// blocks come in the order move, turn_left, turn_right, and then the repeat blocks
// come by repeat count, from minRepeatCount to maxRepeatCount.
//
// A repeat's body is never empty, so a repeat has count 2 or more here. An empty
// repeat does nothing, and removing it from a program gives a program with the same
// run and a lower count. So the first program that reaches the goal never holds one,
// and leaving such programs out does not change which program is found first.
func blockOfCount(level Level, k, depth int, visit func(Block) bool) bool {
	if k == 1 {
		for _, typ := range []BlockType{BlockMove, BlockTurnLeft, BlockTurnRight} {
			if listContains(level.AllowedBlocks, string(typ)) && !visit(Block{Type: typ}) {
				return false
			}
		}
		return true
	}
	if depth < 1 || !listContains(level.AllowedBlocks, string(BlockRepeat)) {
		return true
	}
	for count := minRepeatCount; count <= maxRepeatCount; count++ {
		more := blockLists(level, k-1, depth-1, func(body []Block) bool {
			return visit(Block{Type: BlockRepeat, Count: count, Body: body})
		})
		if !more {
			return false
		}
	}
	return true
}
