package main

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/merizrizal/stepwise/internal/levelset"
)

// usageText is the line written to stderr when the command has no arguments.
const usageText = "usage: levelcheck <file-or-directory>..."

// Exit codes. A warning never changes the exit code.
const (
	exitOK    = 0
	exitFail  = 1
	exitUsage = 2
)

// runCheck checks the files named by args. It writes the report to stdout and
// usage errors to stderr, and it returns the exit code: 0 when no level fails, 1
// when a level fails, and 2 for a usage error. Every file is read before the report
// is written, so a usage error leaves stdout empty.
func runCheck(args []string, stdout, stderr io.Writer) int {
	if len(args) == 2 && args[0] == treeFlag {
		return runTree(args[1], stdout, stderr)
	}
	if len(args) == 0 {
		fmt.Fprintln(stderr, usageText)
		return exitUsage
	}
	paths, err := collectPaths(args)
	if err != nil {
		fmt.Fprintf(stderr, "levelcheck: %v\n", err)
		return exitUsage
	}
	files := make([]levelset.File, 0, len(paths))
	for _, path := range paths {
		data, err := os.ReadFile(path)
		if err != nil {
			fmt.Fprintf(stderr, "levelcheck: %v\n", err)
			return exitUsage
		}
		files = append(files, levelset.File{Path: path, Data: data})
	}
	for i := range files {
		levelset.CheckFile(&files[i])
	}
	levelset.CheckSet(files)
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

// formatReport writes the FAIL lines of every file, then the WARN lines of every
// file, then one summary line. Files are in sorted path order, so the report is the
// same on every run. It returns the report and the number of files with a failure.
func formatReport(files []levelset.File) (string, int) {
	var b strings.Builder
	failed := 0
	for _, f := range files {
		if len(f.Failures) > 0 {
			failed++
		}
		for _, reason := range f.Failures {
			fmt.Fprintf(&b, "FAIL %s: %s\n", f.Path, reason)
		}
	}
	warned := 0
	for _, f := range files {
		for _, message := range f.Warnings {
			warned++
			fmt.Fprintf(&b, "WARN %s: %s\n", f.Path, message)
		}
	}
	fmt.Fprintf(&b, "summary: files=%d failed=%d warnings=%d\n", len(files), failed, warned)
	return b.String(), failed
}
