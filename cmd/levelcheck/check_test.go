package main

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Fixture directories, relative to this package directory, which is two levels
// below the repository root.
const (
	validDir   = "../../internal/rules/testdata/levels/valid"
	invalidDir = "../../internal/rules/testdata/levels/invalid"
)

// The canonical programs of the two warnings of the valid fixtures, written by
// hand from the fixture text. The beatable fixture needs two moves east to reach
// its goal. The builder fixture's shorter program is one repeat of two moves and a
// turn: the goal is reached on the second iteration, on the second move.
const (
	beatableWarning = `{"blocks":[{"type":"move"},{"type":"move"}]}`
	builderWarning  = `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"},{"type":"move"},{"type":"turn_right"}]}]}`
)

// checkerLevel returns a complete explorer level with the given identity. Its
// solution is four moves east, which reaches the goal, and its star target is 4,
// which the solution meets, so it gives no warning.
func checkerLevel(id string, version int) string {
	return fmt.Sprintf(`{
  "schema_version": 1,
  "id": %q,
  "version": %d,
  "pathway": "explorer",
  "grid": { "width": 5, "height": 5 },
  "walls": [ { "x": 2, "y": 1 } ],
  "start": { "x": 0, "y": 0, "direction": "east" },
  "goal": { "x": 4, "y": 0 },
  "allowed_blocks": ["move", "turn_left", "turn_right"],
  "nesting_allowed": false,
  "max_blocks": 12,
  "star_target": 4,
  "solution": { "blocks": [ { "type": "move" }, { "type": "move" }, { "type": "move" }, { "type": "move" } ] }
}
`, id, version)
}

// lines joins expected output lines, each followed by a newline.
func lines(parts ...string) string {
	return strings.Join(parts, "\n") + "\n"
}

// checkerRun runs the checker in process and returns its exit code and the text
// written to each stream.
func checkerRun(args ...string) (int, string, string) {
	var stdout, stderr bytes.Buffer
	code := runCheck(args, &stdout, &stderr)
	return code, stdout.String(), stderr.String()
}

// checkerExpect fails the test unless the run gives the wanted exit code and the
// wanted text on each stream.
func checkerExpect(t *testing.T, args []string, wantCode int, wantStdout, wantStderr string) {
	t.Helper()
	code, stdout, stderr := checkerRun(args...)
	if code != wantCode {
		t.Errorf("exit code = %d, want %d", code, wantCode)
	}
	if stdout != wantStdout {
		t.Errorf("stdout =\n%s\nwant\n%s", stdout, wantStdout)
	}
	if stderr != wantStderr {
		t.Errorf("stderr = %q, want %q", stderr, wantStderr)
	}
}

// checkerUsageError fails the test unless the run is a usage error: exit code 2 and
// nothing on stdout. It returns the text written to stderr.
func checkerUsageError(t *testing.T, args ...string) string {
	t.Helper()
	code, stdout, stderr := checkerRun(args...)
	if code != 2 {
		t.Fatalf("exit code = %d, want 2 (stderr %q)", code, stderr)
	}
	if stdout != "" {
		t.Errorf("stdout = %q, want empty for a usage error", stdout)
	}
	return stderr
}

// checkerWrite writes content to dir/name and returns the path.
func checkerWrite(t *testing.T, dir, name, content string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestCheckerValidDirectoryExitsZeroAndPrintsBeatableWarnings(t *testing.T) {
	checkerExpect(t, []string{validDir}, 0, lines(
		"WARN "+validDir+"/builder-turns-and-repeat.json: star target 5 can be beaten by a program of 4 blocks: "+builderWarning,
		"WARN "+validDir+"/explorer-star-beatable.json: star target 4 can be beaten by a program of 2 blocks: "+beatableWarning,
		"summary: files=4 failed=0 warnings=2",
	), "")
}

func TestCheckerInvalidDirectoryExitsOneWithEveryReason(t *testing.T) {
	inv := invalidDir + "/"
	checkerExpect(t, []string{invalidDir}, 1, lines(
		"FAIL "+inv+"explorer-disallowed-block.json: solution: blocks[0].type: invalid_value: block type is not in allowed_blocks",
		"FAIL "+inv+"explorer-hits-wall.json: replay ends with hit_wall, not reached_goal",
		"FAIL "+inv+"explorer-id-breaks-pattern.json: id: invalid_value: must be 1 to 64 characters: lowercase letters and digits, in groups separated by single hyphens",
		"FAIL "+inv+"explorer-over-max-blocks.json: solution has 4 blocks, above max_blocks 3",
		"FAIL "+inv+"explorer-over-max-blocks.json: solution has 4 blocks, above star_target 3",
		"FAIL "+inv+"explorer-over-star-target.json: solution has 4 blocks, above star_target 3",
		"summary: files=5 failed=5 warnings=0",
	), "")
}

func TestCheckerMixedRunPrintsFailsBeforeWarnings(t *testing.T) {
	inv := invalidDir + "/"
	checkerExpect(t, []string{validDir, invalidDir}, 1, lines(
		"FAIL "+inv+"explorer-disallowed-block.json: solution: blocks[0].type: invalid_value: block type is not in allowed_blocks",
		"FAIL "+inv+"explorer-hits-wall.json: replay ends with hit_wall, not reached_goal",
		"FAIL "+inv+"explorer-id-breaks-pattern.json: id: invalid_value: must be 1 to 64 characters: lowercase letters and digits, in groups separated by single hyphens",
		"FAIL "+inv+"explorer-over-max-blocks.json: solution has 4 blocks, above max_blocks 3",
		"FAIL "+inv+"explorer-over-max-blocks.json: solution has 4 blocks, above star_target 3",
		"FAIL "+inv+"explorer-over-star-target.json: solution has 4 blocks, above star_target 3",
		"WARN "+validDir+"/builder-turns-and-repeat.json: star target 5 can be beaten by a program of 4 blocks: "+builderWarning,
		"WARN "+validDir+"/explorer-star-beatable.json: star target 4 can be beaten by a program of 2 blocks: "+beatableWarning,
		"summary: files=9 failed=5 warnings=2",
	), "")
}

func TestCheckerSingleFileArgumentIsChecked(t *testing.T) {
	file := validDir + "/explorer-star-beatable.json"
	checkerExpect(t, []string{file}, 0, lines(
		"WARN "+file+": star target 4 can be beaten by a program of 2 blocks: "+beatableWarning,
		"summary: files=1 failed=0 warnings=1",
	), "")
}

func TestCheckerOutputDoesNotDependOnArgumentOrderOrRunCount(t *testing.T) {
	codeA, outA, _ := checkerRun(validDir, invalidDir)
	codeB, outB, _ := checkerRun(validDir, invalidDir)
	codeC, outC, _ := checkerRun(invalidDir, validDir)
	if codeA != 1 || codeB != 1 || codeC != 1 {
		t.Fatalf("exit codes = %d, %d, %d, want 1, 1, 1", codeA, codeB, codeC)
	}
	if outA != outB {
		t.Errorf("two runs of the same arguments differ:\n%s\nand\n%s", outA, outB)
	}
	if outA != outC {
		t.Errorf("argument order changes the output:\n%s\nand\n%s", outA, outC)
	}
}

func TestCheckerDuplicatePairFailsBothFiles(t *testing.T) {
	dir := t.TempDir()
	a := checkerWrite(t, dir, "pair-a.json", checkerLevel("explorer-straight-run", 1))
	b := checkerWrite(t, dir, "pair-b.json", checkerLevel("explorer-straight-run", 1))
	checkerExpect(t, []string{dir}, 1, lines(
		"FAIL "+a+`: duplicate id "explorer-straight-run" version 1 in the set`,
		"FAIL "+b+`: duplicate id "explorer-straight-run" version 1 in the set`,
		"summary: files=2 failed=2 warnings=0",
	), "")
}

func TestCheckerSetCheckIgnoresFilesThatFailedParse(t *testing.T) {
	dir := t.TempDir()
	checkerWrite(t, dir, "pair-a.json", checkerLevel("explorer-straight-run", 1))
	// The same identity, but the document fails the level rules, so it is not in the
	// set and cannot make pair-a a duplicate.
	bad := strings.Replace(checkerLevel("explorer-straight-run", 1), `"schema_version": 1`, `"schema_version": 2`, 1)
	b := checkerWrite(t, dir, "pair-b.json", bad)
	// An empty document has no level at all. Were it in the set, it would pair with
	// pair-b as a duplicate of the empty identity.
	c := checkerWrite(t, dir, "pair-c.json", "")
	checkerExpect(t, []string{dir}, 1, lines(
		"FAIL "+b+": schema_version: invalid_value: must be 1",
		"FAIL "+c+": malformed_json: input is empty",
		"summary: files=3 failed=2 warnings=0",
	), "")
}

func TestCheckerDuplicateIsReportedOnItsOwnFileAfterAFailedFile(t *testing.T) {
	dir := t.TempDir()
	bad := checkerWrite(t, dir, "a-bad.json", "")
	a := checkerWrite(t, dir, "pair-a.json", checkerLevel("explorer-straight-run", 1))
	b := checkerWrite(t, dir, "pair-b.json", checkerLevel("explorer-straight-run", 1))
	checkerExpect(t, []string{dir}, 1, lines(
		"FAIL "+bad+": malformed_json: input is empty",
		"FAIL "+a+`: duplicate id "explorer-straight-run" version 1 in the set`,
		"FAIL "+b+`: duplicate id "explorer-straight-run" version 1 in the set`,
		"summary: files=3 failed=3 warnings=0",
	), "")
}

func TestCheckerPathGivenTwiceIsCheckedOnce(t *testing.T) {
	file := validDir + "/explorer-straight-run.json"
	checkerExpect(t, []string{file, file}, 0, lines("summary: files=1 failed=0 warnings=0"), "")
}

func TestCheckerSameIDWithAnotherVersionIsNotADuplicate(t *testing.T) {
	dir := t.TempDir()
	checkerWrite(t, dir, "pair-a.json", checkerLevel("explorer-straight-run", 1))
	checkerWrite(t, dir, "pair-b.json", checkerLevel("explorer-straight-run", 2))
	checkerExpect(t, []string{dir}, 0, lines("summary: files=2 failed=0 warnings=0"), "")
}

func TestCheckerListsEveryLevelProblemOfOneFile(t *testing.T) {
	dir := t.TempDir()
	doc := strings.Replace(checkerLevel("Explorer-01", 1), `"schema_version": 1`, `"schema_version": 2`, 1)
	p := checkerWrite(t, dir, "multi.json", doc)
	checkerExpect(t, []string{p}, 1, lines(
		"FAIL "+p+": schema_version: invalid_value: must be 1",
		"FAIL "+p+": id: invalid_value: must be 1 to 64 characters: lowercase letters and digits, in groups separated by single hyphens",
		"summary: files=1 failed=1 warnings=0",
	), "")
}

func TestCheckerEmptyFileFailsWithItsParseProblem(t *testing.T) {
	dir := t.TempDir()
	p := checkerWrite(t, dir, "empty.json", "")
	checkerExpect(t, []string{p}, 1, lines(
		"FAIL "+p+": malformed_json: input is empty",
		"summary: files=1 failed=1 warnings=0",
	), "")
}

func TestCheckerWithoutArgumentsIsUsageError(t *testing.T) {
	checkerExpect(t, []string{}, 2, "", "usage: levelcheck <file-or-directory>...\n")
}

func TestCheckerUnreadablePathIsUsageError(t *testing.T) {
	t.Run("missing path", func(t *testing.T) {
		missing := filepath.Join(t.TempDir(), "missing.json")
		stderr := checkerUsageError(t, missing)
		if !strings.HasPrefix(stderr, "levelcheck: stat "+missing+": ") {
			t.Errorf("stderr = %q, want a stat error for the path", stderr)
		}
	})
	t.Run("dangling link as the argument", func(t *testing.T) {
		dir := t.TempDir()
		link := filepath.Join(dir, "dangling.json")
		if err := os.Symlink("missing.json", link); err != nil {
			t.Fatal(err)
		}
		stderr := checkerUsageError(t, link)
		if !strings.HasPrefix(stderr, "levelcheck: stat "+link+": ") {
			t.Errorf("stderr = %q, want a stat error for the link", stderr)
		}
	})
	t.Run("dangling link inside the directory", func(t *testing.T) {
		dir := t.TempDir()
		link := filepath.Join(dir, "dangling.json")
		if err := os.Symlink("missing.json", link); err != nil {
			t.Fatal(err)
		}
		stderr := checkerUsageError(t, dir)
		if !strings.HasPrefix(stderr, "levelcheck: open "+link+": ") {
			t.Errorf("stderr = %q, want an open error for the link", stderr)
		}
	})
}

func TestCheckerDirectoryWithoutALevelFileIsUsageError(t *testing.T) {
	t.Run("empty directory", func(t *testing.T) {
		dir := t.TempDir()
		stderr := checkerUsageError(t, dir)
		if stderr != "levelcheck: no level file found in "+dir+"\n" {
			t.Errorf("stderr = %q", stderr)
		}
	})
	t.Run("level only in a subdirectory", func(t *testing.T) {
		dir := t.TempDir()
		sub := filepath.Join(dir, "sub")
		if err := os.Mkdir(sub, 0o755); err != nil {
			t.Fatal(err)
		}
		checkerWrite(t, sub, "straight.json", checkerLevel("explorer-straight-run", 1))
		stderr := checkerUsageError(t, dir)
		if stderr != "levelcheck: no level file found in "+dir+"\n" {
			t.Errorf("stderr = %q", stderr)
		}
	})
	t.Run("subdirectory and text file are skipped", func(t *testing.T) {
		dir := t.TempDir()
		if err := os.Mkdir(filepath.Join(dir, "folder.json"), 0o755); err != nil {
			t.Fatal(err)
		}
		checkerWrite(t, dir, "level.json", checkerLevel("explorer-straight-run", 1))
		checkerWrite(t, dir, "notes.txt", "not a level")
		checkerExpect(t, []string{dir}, 0, lines("summary: files=1 failed=0 warnings=0"), "")
	})
}
