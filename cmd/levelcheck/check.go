package main

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/merizrizal/stepwise/internal/rules"
)

// usageText is the line written to stderr when the command has no arguments.
const usageText = "usage: levelcheck <file-or-directory>..."

// Exit codes. A warning never changes the exit code.
const (
	exitOK    = 0
	exitFail  = 1
	exitUsage = 2
)

// checkedFile is one level file and the lines the checker produces for it.
type checkedFile struct {
	path string
	data []byte

	// parsed is true when the file passed the level rules. Only such a file takes
	// part in the set check.
	parsed bool
	level  rules.Level

	// failures holds the reasons printed after "FAIL <path>: ". warnings holds the
	// messages printed after "WARN <path>: ".
	failures []string
	warnings []string
}

// runCheck checks the files named by args. It writes the report to stdout and
// usage errors to stderr, and it returns the exit code: 0 when no level fails, 1
// when a level fails, and 2 for a usage error. Every file is read before the report
// is written, so a usage error leaves stdout empty.
func runCheck(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, usageText)
		return exitUsage
	}
	paths, err := collectPaths(args)
	if err != nil {
		fmt.Fprintf(stderr, "levelcheck: %v\n", err)
		return exitUsage
	}
	files := make([]checkedFile, 0, len(paths))
	for _, path := range paths {
		data, err := os.ReadFile(path)
		if err != nil {
			fmt.Fprintf(stderr, "levelcheck: %v\n", err)
			return exitUsage
		}
		files = append(files, checkedFile{path: path, data: data})
	}
	for i := range files {
		checkFile(&files[i])
	}
	checkSet(files)
	report, failed := formatReport(files)
	if _, err := io.WriteString(stdout, report); err != nil {
		fmt.Fprintf(stderr, "levelcheck: cannot write the report: %v\n", err)
		return exitUsage
	}
	if failed > 0 {
		return exitFail
	}
	return exitOK
}

// collectPaths turns the arguments into the sorted list of files to check. A file
// argument is taken as it is. A directory argument contributes the entries directly
// inside it whose names end in ".json" and whose type is a regular file or a symbolic
// link; subdirectories are not entered. Other entries, such as named pipes, sockets
// and devices, are skipped and never opened. A symbolic link is read like a file, so
// a link that is dangling or that points to a directory fails when it is read, and
// the run is a usage error. A directory that contributes no such file is a usage
// error, so an empty set cannot pass. A file given more than once, in any spelling, is
// checked once: see dedupeByAbs.
func collectPaths(args []string) ([]string, error) {
	var paths []string
	for _, arg := range args {
		info, err := os.Stat(arg)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			paths = append(paths, filepath.Clean(arg))
			continue
		}
		entries, err := os.ReadDir(arg)
		if err != nil {
			return nil, err
		}
		found := 0
		for _, entry := range entries {
			if !isLevelEntry(entry) {
				continue
			}
			paths = append(paths, filepath.Join(arg, entry.Name()))
			found++
		}
		if found == 0 {
			return nil, fmt.Errorf("no level file found in %s", arg)
		}
	}
	slices.Sort(paths)
	return dedupeByAbs(paths)
}

// isLevelEntry reports whether a directory entry is a candidate level file. Its name
// must end in ".json", and its type must be a regular file or a symbolic link. A
// directory and every other special type are not candidates.
func isLevelEntry(entry fs.DirEntry) bool {
	if !strings.HasSuffix(entry.Name(), ".json") {
		return false
	}
	return entry.Type()&^fs.ModeSymlink == 0
}

// dedupeByAbs keeps the first path of each absolute path in the sorted list, so a file
// given as "one.json" and as its absolute path is checked once, and the path kept does
// not depend on the order of the arguments. The absolute path is taken after the path
// has been cleaned.
func dedupeByAbs(sorted []string) ([]string, error) {
	seen := make(map[string]bool, len(sorted))
	var kept []string
	for _, path := range sorted {
		abs, err := filepath.Abs(path)
		if err != nil {
			return nil, err
		}
		if seen[abs] {
			continue
		}
		seen[abs] = true
		kept = append(kept, path)
	}
	return kept, nil
}

// checkFile runs the per-file checks. A file that fails the level rules reports every
// problem and is not replayed. Otherwise the replay runs, and then the advisory
// search when the replay passes and the level has a star target.
func checkFile(f *checkedFile) {
	level, err := rules.ParseLevel(f.data)
	if err != nil {
		f.failures = append(f.failures, parseReasons(err)...)
		return
	}
	f.level = level
	f.parsed = true
	failures, warnings, err := rules.CheckSolvable(level)
	if err != nil {
		f.failures = append(f.failures, "internal error: "+err.Error())
		return
	}
	for _, failure := range failures {
		f.failures = append(f.failures, solvabilityReasons(failure)...)
	}
	target := 0
	if level.StarTarget != nil {
		target = *level.StarTarget
	}
	for _, warning := range warnings {
		f.warnings = append(f.warnings, fmt.Sprintf("star target %d can be beaten by a program of %d blocks: %s",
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

// checkSet runs the duplicate check over the files that passed the level rules. A
// file that failed them is not part of the set, so it cannot make another file a
// duplicate. Each duplicate is added to the failures of its own file.
func checkSet(files []checkedFile) {
	var levels []rules.Level
	var owners []int
	for i := range files {
		if files[i].parsed {
			levels = append(levels, files[i].level)
			owners = append(owners, i)
		}
	}
	for _, duplicate := range rules.CheckDuplicates(levels) {
		owner := &files[owners[duplicate.Index]]
		owner.failures = append(owner.failures,
			fmt.Sprintf("duplicate id %q version %d in the set", duplicate.ID, duplicate.Version))
	}
}

// formatReport writes the FAIL lines of every file, then the WARN lines of every
// file, then one summary line. Files are in sorted path order, so the report is the
// same on every run. It returns the report and the number of files with a failure.
func formatReport(files []checkedFile) (string, int) {
	var b strings.Builder
	failed := 0
	for _, f := range files {
		if len(f.failures) > 0 {
			failed++
		}
		for _, reason := range f.failures {
			fmt.Fprintf(&b, "FAIL %s: %s\n", f.path, reason)
		}
	}
	warned := 0
	for _, f := range files {
		for _, message := range f.warnings {
			warned++
			fmt.Fprintf(&b, "WARN %s: %s\n", f.path, message)
		}
	}
	fmt.Fprintf(&b, "summary: files=%d failed=%d warnings=%d\n", len(files), failed, warned)
	return b.String(), failed
}
