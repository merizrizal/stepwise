package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/merizrizal/stepwise/internal/levelset"
)

// treeFlag selects tree mode. It is recognised only as the first of exactly two
// arguments, so every other argument list, including a file named "-tree" given
// alone or with other paths, is read as before.
const treeFlag = "-tree"

// runTree checks the level tree rooted at dir with the shared tree check. It writes
// the FAIL lines, then the WARN lines, then one summary line to stdout, and it
// returns 0 when no level fails, 1 when any check fails, and 2 for a usage or read
// error. A usage or read error is written to stderr and leaves stdout empty. A path
// in the report is dir joined with the finding's path.
func runTree(dir string, stdout, stderr io.Writer) int {
	info, err := os.Stat(dir)
	if err != nil {
		fmt.Fprintf(stderr, "levelcheck: %v\n", err)
		return exitUsage
	}
	if !info.IsDir() {
		fmt.Fprintf(stderr, "levelcheck: %s is not a directory\n", dir)
		return exitUsage
	}
	report, err := levelset.CheckTree(os.DirFS(dir))
	if errors.Is(err, levelset.ErrNoLevelFile) {
		fmt.Fprintf(stderr, "levelcheck: no level file found in %s\n", dir)
		return exitUsage
	}
	if err != nil {
		fmt.Fprintf(stderr, "levelcheck: %v\n", err)
		return exitUsage
	}
	var b strings.Builder
	failedPaths := make(map[string]bool)
	for _, f := range report.Failures {
		display := filepath.Join(dir, filepath.FromSlash(f.Path))
		failedPaths[display] = true
		fmt.Fprintf(&b, "FAIL %s: %s\n", display, f.Reason)
	}
	for _, w := range report.Warnings {
		display := filepath.Join(dir, filepath.FromSlash(w.Path))
		fmt.Fprintf(&b, "WARN %s: %s\n", display, w.Reason)
	}
	fmt.Fprintf(&b, "summary: files=%d failed=%d warnings=%d\n", report.Levels, len(failedPaths), len(report.Warnings))
	if _, err := io.WriteString(stdout, b.String()); err != nil {
		fmt.Fprintf(stderr, "levelcheck: cannot write the report: %v\n", err)
		return exitUsage
	}
	if len(report.Failures) > 0 {
		return exitFail
	}
	return exitOK
}
