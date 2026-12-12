package main

import (
	"path/filepath"
	"strings"
	"testing"
)

// fixtureSpellings returns one valid fixture named name, as a path relative to this
// package and as the absolute path of the same file.
func fixtureSpellings(t *testing.T, name string) (rel, abs string) {
	t.Helper()
	rel = filepath.Join(validDir, name)
	abs, err := filepath.Abs(rel)
	if err != nil {
		t.Fatal(err)
	}
	return rel, abs
}

// A file given as a relative path and as an absolute path is one file, so it is
// checked once and counted once.
func TestCheckerFileGivenAsRelativeAndAbsolutePathIsCheckedOnce(t *testing.T) {
	rel, abs := fixtureSpellings(t, "explorer-straight-run.json")
	checkerExpect(t, []string{rel, abs}, 0, lines("summary: files=1 failed=0 warnings=0"), "")
}

// The printed path of a deduplicated file does not depend on the order of the
// arguments: the first spelling in sorted order is the one kept.
func TestCheckerDeduplicatedFileGivesTheSameOutputForEitherArgumentOrder(t *testing.T) {
	rel, abs := fixtureSpellings(t, "explorer-star-beatable.json")
	codeA, outA, errA := checkerRun(rel, abs)
	codeB, outB, errB := checkerRun(abs, rel)
	if codeA != 0 || codeB != 0 {
		t.Fatalf("exit codes = %d and %d, want 0 and 0", codeA, codeB)
	}
	if errA != "" || errB != "" {
		t.Fatalf("stderr = %q and %q, want empty", errA, errB)
	}
	if outA != outB {
		t.Errorf("argument order changes the output:\n%s\nand\n%s", outA, outB)
	}
	if n := strings.Count(outA, "WARN "); n != 1 {
		t.Errorf("got %d WARN lines, want 1:\n%s", n, outA)
	}
	if !strings.HasSuffix(outA, "summary: files=1 failed=0 warnings=1\n") {
		t.Errorf("summary line is wrong:\n%s", outA)
	}
}

// A directory argument and a file argument that name the same file check it once. The
// output is the same as for the directory alone.
func TestCheckerDirectoryAndFileNamingTheSameFileChecksItOnce(t *testing.T) {
	_, abs := fixtureSpellings(t, "explorer-straight-run.json")
	dirCode, dirOut, dirErr := checkerRun(validDir)
	code, out, stderr := checkerRun(validDir, abs)
	if dirCode != 0 || code != 0 {
		t.Fatalf("exit codes = %d and %d, want 0 and 0", dirCode, code)
	}
	if dirErr != "" || stderr != "" {
		t.Fatalf("stderr = %q and %q, want empty", dirErr, stderr)
	}
	if out != dirOut {
		t.Errorf("the file named twice changes the output:\n%s\nwant the output of the directory alone:\n%s", out, dirOut)
	}
}
