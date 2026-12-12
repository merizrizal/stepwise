// Package levelset holds the checks that run over level files and over a set of
// levels: the per-file checks (the level rules, the solution replay and the advisory
// star-target search) and the set check (no duplicate id and version). It reads only
// the values it is given and does no input or output of its own, so every caller runs
// the same checks.
package levelset

import (
	"errors"
	"fmt"

	"github.com/merizrizal/stepwise/internal/rules"
)

// File is one level file and the lines the checker produces for it.
type File struct {
	// Path is the display path used in the FAIL and WARN lines.
	Path string
	// Data is the exact bytes read from the file.
	Data []byte

	// Parsed is true when the file passed the level rules. Only such a file takes
	// part in the set check. Level is valid only when Parsed is true.
	Parsed bool
	Level  rules.Level

	// Failures holds the reasons printed after "FAIL <path>: ". Warnings holds the
	// messages printed after "WARN <path>: ".
	Failures []string
	Warnings []string
}

// CheckFile runs the per-file checks. A file that fails the level rules reports every
// problem and is not replayed. Otherwise the replay runs, and then the advisory
// search when the replay passes and the level has a star target.
func CheckFile(f *File) {
	level, err := rules.ParseLevel(f.Data)
	if err != nil {
		f.Failures = append(f.Failures, parseReasons(err)...)
		return
	}
	f.Level = level
	f.Parsed = true
	failures, warnings, err := rules.CheckSolvable(level)
	if err != nil {
		f.Failures = append(f.Failures, "internal error: "+err.Error())
		return
	}
	for _, failure := range failures {
		f.Failures = append(f.Failures, solvabilityReasons(failure)...)
	}
	target := 0
	if level.StarTarget != nil {
		target = *level.StarTarget
	}
	for _, warning := range warnings {
		f.Warnings = append(f.Warnings, fmt.Sprintf("star target %d can be beaten by a program of %d blocks: %s",
			target, warning.BlockCount, warning.Program))
	}
}

// parseReasons lists every problem of a document that failed the level rules, one
// reason each, in the order the rules found them.
func parseReasons(err error) []string {
	var problems rules.ValidationErrors
	if !errors.As(err, &problems) {
		return []string{err.Error()}
	}
	reasons := make([]string, 0, len(problems))
	for _, problem := range problems {
		reasons = append(reasons, problem.Error())
	}
	return reasons
}

// solvabilityReasons lists the reasons of one failed replay check. Every program
// problem of an invalid solution is listed on its own line.
func solvabilityReasons(failure rules.SolvabilityFailure) []string {
	switch failure.Reason {
	case rules.SolvabilityInvalidSolution:
		reasons := make([]string, 0, len(failure.Problems))
		for _, problem := range failure.Problems {
			reasons = append(reasons, "solution: "+problem.Error())
		}
		return reasons
	case rules.SolvabilityOverMaxBlocks:
		return []string{fmt.Sprintf("solution has %d blocks, above max_blocks %d", failure.BlockCount, failure.Limit)}
	case rules.SolvabilityNotReachedGoal:
		return []string{fmt.Sprintf("replay ends with %s, not reached_goal", failure.Outcome)}
	case rules.SolvabilityOverStarTarget:
		return []string{fmt.Sprintf("solution has %d blocks, above star_target %d", failure.BlockCount, failure.Limit)}
	default:
		return []string{fmt.Sprintf("unknown solvability reason %s", failure.Reason)}
	}
}

// CheckSet runs the duplicate check over the files that passed the level rules. A
// file that failed them is not part of the set, so it cannot make another file a
// duplicate. Each duplicate is added to the failures of its own file, after the
// failures the per-file checks added.
func CheckSet(files []File) {
	var levels []rules.Level
	var owners []int
	for i := range files {
		if files[i].Parsed {
			levels = append(levels, files[i].Level)
			owners = append(owners, i)
		}
	}
	for _, duplicate := range rules.CheckDuplicates(levels) {
		owner := &files[owners[duplicate.Index]]
		owner.Failures = append(owner.Failures,
			fmt.Sprintf("duplicate id %q version %d in the set", duplicate.ID, duplicate.Version))
	}
}
