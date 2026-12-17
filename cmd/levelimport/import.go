package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/merizrizal/stepwise/internal/levelset"
	"github.com/merizrizal/stepwise/internal/store"
)

// usageText is the line written to stderr for a usage error.
const usageText = "usage: levelimport <levels-dir> <database-file>"

// Exit codes (task 02 SR-L9).
const (
	exitOK    = 0
	exitFail  = 1
	exitUsage = 2
)

// runImport checks the level tree in args[0] and, when every check passes, imports it
// into the database file args[1]. It returns 0 on success, including an import that
// changes nothing; 1 on a check or import failure; and 2 on a usage error, which is a
// wrong argument count, an empty argument, a level directory that is missing or is not
// a directory, or a tree with no level file.
//
// Output channels: the report goes to stdout only after a successful import. Every
// usage error, check failure, conflict and other error goes to stderr, so stdout stays
// empty on those exits. The tree check runs before the database is opened, so a failing
// tree creates no database file and no directory. The command reads no environment
// variable and no configuration file, and it takes no flags.
func runImport(args []string, stdout, stderr io.Writer) int {
	if len(args) != 2 || args[0] == "" || args[1] == "" {
		fmt.Fprintln(stderr, usageText)
		return exitUsage
	}
	levelsDir, databaseFile := args[0], args[1]
	info, err := os.Stat(levelsDir)
	if err != nil {
		fmt.Fprintf(stderr, "levelimport: %v\n", err)
		return exitUsage
	}
	if !info.IsDir() {
		fmt.Fprintf(stderr, "levelimport: %s is not a directory\n", levelsDir)
		return exitUsage
	}
	check, err := levelset.CheckTree(os.DirFS(levelsDir))
	if errors.Is(err, levelset.ErrNoLevelFile) {
		fmt.Fprintf(stderr, "levelimport: no level file found in %s\n", levelsDir)
		return exitUsage
	}
	if err != nil {
		fmt.Fprintf(stderr, "levelimport: %v\n", err)
		return exitUsage
	}
	if len(check.Failures) > 0 {
		writeFindings(stderr, levelsDir, check.Failures)
		fmt.Fprintf(stderr, "levelimport: the tree check found %d failure(s); nothing was written\n", len(check.Failures))
		return exitFail
	}

	s, err := store.Open(databaseFile)
	if err != nil {
		fmt.Fprintf(stderr, "levelimport: %v\n", err)
		return exitFail
	}
	// Import runs the check again on its own copy of the tree, and that copy is the one
	// that is stored, so the bytes reported are the bytes written.
	report, err := s.Import(os.DirFS(levelsDir))
	if err != nil {
		// The import error is the result. A close error is not reported here.
		_ = s.Close()
		return reportImportError(stderr, levelsDir, err)
	}
	// The import has committed. The store is closed before the report is written, and
	// a close error is reported after it, so the operator sees both the report and the
	// error.
	closeErr := s.Close()
	if err := writeReport(stdout, levelsDir, report); err != nil {
		fmt.Fprintf(stderr, "levelimport: cannot write the report: %v\n", err)
		return exitFail
	}
	if closeErr != nil {
		fmt.Fprintf(stderr, "levelimport: close database: %v\n", closeErr)
		return exitFail
	}
	return exitOK
}

// reportImportError writes the failure of an import to stderr and returns the exit code.
// A check failure and a conflict list every failure, one line each, and say that nothing
// was written. Any other error is written as it is. Every such failure exits 1.
func reportImportError(stderr io.Writer, levelsDir string, err error) int {
	var checkErr *store.ImportCheckError
	if errors.As(err, &checkErr) {
		writeFindings(stderr, levelsDir, checkErr.Failures)
		fmt.Fprintf(stderr, "levelimport: the tree check found %d failure(s); nothing was written\n", len(checkErr.Failures))
		return exitFail
	}
	var rejected *store.ImportRejectedError
	if errors.As(err, &rejected) {
		for _, r := range rejected.Rejections {
			fmt.Fprintf(stderr, "FAIL level %s version %d: %s\n", r.ID, r.Version, r.Reason)
		}
		fmt.Fprintf(stderr, "levelimport: %d conflict(s) with the stored levels; nothing was written\n", len(rejected.Rejections))
		return exitFail
	}
	fmt.Fprintf(stderr, "levelimport: %v\n", err)
	return exitFail
}

// writeFindings writes one FAIL line for each finding of the tree check. The path is the
// level directory joined with the finding's path, and the line has the same form as the
// lines of levelcheck -tree, so that an operator reads the same failures as in CI.
func writeFindings(w io.Writer, levelsDir string, findings []levelset.Finding) {
	for _, f := range findings {
		fmt.Fprintf(w, "FAIL %s: %s\n", filepath.Join(levelsDir, filepath.FromSlash(f.Path)), f.Reason)
	}
}

// writeReport writes the report of a successful import. It has one line for each level
// (its ID, version, pathway and the SHA-256 of its exact bytes), one line for each
// position change (the old and the new position, where none means no position before
// and retired means no position after), one WARN line for each advisory finding, and a
// summary line. A repeat import also gets a "no change" line. The report holds no player
// ID, no recovery code and no free text from a level document.
func writeReport(w io.Writer, levelsDir string, report store.ImportReport) error {
	var b strings.Builder
	for _, level := range report.Levels {
		fmt.Fprintf(&b, "level id=%s version=%d pathway=%s sha256=%s\n",
			level.ID, level.Version, level.Pathway, level.SHA256)
	}
	for _, change := range report.PositionChanges {
		fmt.Fprintf(&b, "position id=%s version=%d old=%s new=%s\n",
			change.ID, change.Version, oldPositionText(change.Old), newPositionText(change.New))
	}
	for _, warning := range report.Warnings {
		fmt.Fprintf(&b, "WARN %s: %s\n", filepath.Join(levelsDir, filepath.FromSlash(warning.Path)), warning.Reason)
	}
	fmt.Fprintf(&b, "summary: levels=%d inserted=%d position_changes=%d warnings=%d\n",
		len(report.Levels), report.Inserted, len(report.PositionChanges), len(report.Warnings))
	if report.Unchanged {
		b.WriteString("no change: the database already held every level and position of the tree\n")
	}
	_, err := io.WriteString(w, b.String())
	return err
}

// oldPositionText is the position before an import: none for a NULL position, the
// 1-based line number otherwise.
func oldPositionText(p *int) string {
	if p == nil {
		return "none"
	}
	return strconv.Itoa(*p)
}

// newPositionText is the position after an import: retired for a NULL position, the
// 1-based line number otherwise.
func newPositionText(p *int) string {
	if p == nil {
		return "retired"
	}
	return strconv.Itoa(*p)
}
