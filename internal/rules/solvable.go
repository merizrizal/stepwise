package rules

import "errors"

// SolvabilityReason names one way in which the reference solution of a level fails
// the replay check. The values are stable strings, so callers can compare them and
// report them.
type SolvabilityReason string

const (
	// SolvabilityInvalidSolution reports a solution that is not valid for the level.
	// Its problems are the program errors, in the order ValidateProgram reports them,
	// except the block-count error, which SolvabilityOverMaxBlocks reports.
	SolvabilityInvalidSolution SolvabilityReason = "invalid_solution"

	// SolvabilityOverMaxBlocks reports a solution whose block count exceeds max_blocks.
	SolvabilityOverMaxBlocks SolvabilityReason = "over_max_blocks"

	// SolvabilityNotReachedGoal reports a run of the solution that does not end with
	// reached_goal. Its outcome is the actual outcome of the run. A solution that is
	// not valid for the level is not run, so this reason is never reported for it.
	SolvabilityNotReachedGoal SolvabilityReason = "not_reached_goal"

	// SolvabilityOverStarTarget reports a level with a star target whose solution has
	// a block count above that target.
	SolvabilityOverStarTarget SolvabilityReason = "over_star_target"
)

// SolvabilityFailure is one reason why a level fails the replay check. Only the
// fields named for its Reason are set.
type SolvabilityFailure struct {
	Reason SolvabilityReason

	// Problems is set for SolvabilityInvalidSolution.
	Problems ValidationErrors

	// Outcome is set for SolvabilityNotReachedGoal.
	Outcome Outcome

	// BlockCount is set for SolvabilityOverMaxBlocks and SolvabilityOverStarTarget.
	BlockCount int

	// Limit is max_blocks for SolvabilityOverMaxBlocks, and the star target for
	// SolvabilityOverStarTarget.
	Limit int
}

// CheckSolvable replays the reference solution of level. The solution is checked
// against the program rules of the level, and then run on the level. The reasons
// are reported in this fixed order, so the same level always gives the same list:
// SolvabilityInvalidSolution, SolvabilityOverMaxBlocks, SolvabilityNotReachedGoal
// and SolvabilityOverStarTarget. A level can fail for several of them at once.
//
// A nil list with a nil error means that the replay passes. A solution that is not
// valid for the level is not run, so it has no outcome and gets no
// SolvabilityNotReachedGoal reason. A level that has not passed the level rules is
// refused with a plain error, as ValidateProgram refuses it, and no reason is returned.
//
// When the replay passes and the level has a star target, the advisory search for a
// shorter program runs too. Its result is returned as warnings, never as failures. A
// level without a star target is not searched, and neither is a level that fails the
// replay.
func CheckSolvable(level Level) ([]SolvabilityFailure, []SearchWarning, error) {
	return checkSolvableWith(level, searchShorter)
}

// searchShorter is the advisory search that CheckSolvable runs, with the package budget.
func searchShorter(level Level) (SearchWarning, bool, error) {
	return findShorterProgram(level, SearchBudget)
}

// checkSolvableWith is CheckSolvable with the search passed in. A test passes its own
// search to see whether the search was invoked.
func checkSolvableWith(level Level, search func(Level) (SearchWarning, bool, error)) ([]SolvabilityFailure, []SearchWarning, error) {
	validated, err := ValidateProgram(level.Solution, level)
	var problems ValidationErrors
	if err != nil && !errors.As(err, &problems) {
		return nil, nil, err
	}
	blockCount := CountBlocks(level.Solution)

	// ValidateProgram reports the block count as the only problem with the path
	// "blocks". That problem is separated here, so it is reported once, as its own
	// reason, and not again among the program errors.
	var programProblems ValidationErrors
	for _, problem := range problems {
		if problem.Path != "blocks" {
			programProblems = append(programProblems, problem)
		}
	}

	var failures []SolvabilityFailure
	if len(programProblems) > 0 {
		failures = append(failures, SolvabilityFailure{Reason: SolvabilityInvalidSolution, Problems: programProblems})
	}
	if blockCount > level.MaxBlocks {
		failures = append(failures, SolvabilityFailure{Reason: SolvabilityOverMaxBlocks, BlockCount: blockCount, Limit: level.MaxBlocks})
	}
	if err == nil {
		trace, runErr := Run(validated, level)
		if runErr != nil {
			return nil, nil, runErr
		}
		if trace.Outcome != OutcomeReachedGoal {
			failures = append(failures, SolvabilityFailure{Reason: SolvabilityNotReachedGoal, Outcome: trace.Outcome})
		}
	}
	if level.StarTarget != nil && blockCount > *level.StarTarget {
		failures = append(failures, SolvabilityFailure{Reason: SolvabilityOverStarTarget, BlockCount: blockCount, Limit: *level.StarTarget})
	}

	// The search runs only after the replay passes. Its warning is kept apart from the
	// failures, so a warning can never fail the level.
	var warnings []SearchWarning
	if len(failures) == 0 && level.StarTarget != nil {
		warning, found, searchErr := search(level)
		if searchErr != nil {
			return nil, nil, searchErr
		}
		if found {
			warnings = append(warnings, warning)
		}
	}
	return failures, warnings, nil
}

// DuplicateLevel names one level of a checked set that shares its ID and Version
// with another level of the same set.
type DuplicateLevel struct {
	// Index is the position of the level in the set.
	Index int

	ID string

	Version int
}

// CheckDuplicates reports every level of a checked set whose ID and Version are also
// those of another level of the same set. Both levels of a duplicate pair are
// reported. The result is in set order, so the same set always gives the same
// result, and a nil result means that no two levels share an ID and a Version. The
// levels are compared as given; they are expected to have passed ParseLevel.
func CheckDuplicates(levels []Level) []DuplicateLevel {
	type pair struct {
		id      string
		version int
	}
	// The map is only counted and looked up, never ranged over, so map order cannot
	// decide the output.
	counts := make(map[pair]int, len(levels))
	for _, level := range levels {
		counts[pair{id: level.ID, version: level.Version}]++
	}
	var duplicates []DuplicateLevel
	for i, level := range levels {
		if counts[pair{id: level.ID, version: level.Version}] > 1 {
			duplicates = append(duplicates, DuplicateLevel{Index: i, ID: level.ID, Version: level.Version})
		}
	}
	return duplicates
}
