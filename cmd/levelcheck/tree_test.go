package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// treeFixture is the on-disk valid level tree of the levelset package, relative to
// this package directory.
const treeFixture = "../../internal/levelset/testdata/trees/valid"

// treeDir makes the pathway directory name under root and returns its path.
func treeDir(t *testing.T, root, name string) string {
	t.Helper()
	dir := filepath.Join(root, name)
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	return dir
}

// treeExpect fails the test unless tree mode on dir gives the wanted exit code and
// the wanted text on each stream.
func treeExpect(t *testing.T, dir string, wantCode int, wantStdout, wantStderr string) {
	t.Helper()
	code, stdout, stderr := checkerRun("-tree", dir)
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

// statError returns the stderr line the command writes when os.Stat of path fails.
func statError(t *testing.T, path string) string {
	t.Helper()
	_, err := os.Stat(path)
	if err == nil {
		t.Fatalf("%s exists, want it missing", path)
	}
	return "levelcheck: " + err.Error() + "\n"
}

func TestTreeWithOnlyAWarningExitsZero(t *testing.T) {
	root := t.TempDir()
	explorer := treeDir(t, root, "explorer")
	checkerWrite(t, explorer, "order.txt", "explorer-star-beatable\n")
	level := checkerLevel("explorer-star-beatable", 1)
	level = strings.Replace(level, `"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 2, "y": 0 }`, 1)
	level = strings.Replace(level,
		`{ "type": "move" }, { "type": "move" }, { "type": "move" }, { "type": "move" }`,
		`{ "type": "turn_left" }, { "type": "turn_right" }, { "type": "move" }, { "type": "move" }`, 1)
	file := checkerWrite(t, explorer, "explorer-star-beatable.v1.json", level)
	treeExpect(t, root, 0, lines(
		"WARN "+file+": star target 4 can be beaten by a program of 2 blocks: "+beatableWarning,
		"summary: files=1 failed=0 warnings=1",
	), "")
}

func TestTreeWithAFailureExitsOne(t *testing.T) {
	t.Run("listed ID with no level file", func(t *testing.T) {
		root := t.TempDir()
		explorer := treeDir(t, root, "explorer")
		order := checkerWrite(t, explorer, "order.txt", "explorer-straight-run\nexplorer-missing\n")
		checkerWrite(t, explorer, "explorer-straight-run.v1.json", checkerLevel("explorer-straight-run", 1))
		treeExpect(t, root, 1, lines(
			"FAIL "+order+": ID explorer-missing has no level file in explorer/",
			"summary: files=1 failed=1 warnings=0",
		), "")
	})
	t.Run("two failures on one path count as one failed path", func(t *testing.T) {
		root := t.TempDir()
		explorer := treeDir(t, root, "explorer")
		order := checkerWrite(t, explorer, "order.txt", "explorer-straight-run\nexplorer-missing\nexplorer-gone\n")
		checkerWrite(t, explorer, "explorer-straight-run.v1.json", checkerLevel("explorer-straight-run", 1))
		treeExpect(t, root, 1, lines(
			"FAIL "+order+": ID explorer-missing has no level file in explorer/",
			"FAIL "+order+": ID explorer-gone has no level file in explorer/",
			"summary: files=1 failed=1 warnings=0",
		), "")
	})
	t.Run("unlisted level file", func(t *testing.T) {
		root := t.TempDir()
		explorer := treeDir(t, root, "explorer")
		checkerWrite(t, explorer, "order.txt", "explorer-straight-run\n")
		checkerWrite(t, explorer, "explorer-straight-run.v1.json", checkerLevel("explorer-straight-run", 1))
		extra := checkerWrite(t, explorer, "explorer-extra.v1.json", checkerLevel("explorer-extra", 1))
		treeExpect(t, root, 1, lines(
			"FAIL "+extra+": level ID explorer-extra is not listed in order.txt or retired.txt",
			"summary: files=2 failed=1 warnings=0",
		), "")
	})
}

func TestTreeUsageErrorsExitTwo(t *testing.T) {
	t.Run("empty directory", func(t *testing.T) {
		root := t.TempDir()
		treeExpect(t, root, 2, "", "levelcheck: no level file found in "+root+"\n")
	})
	t.Run("pathway directory without a level file", func(t *testing.T) {
		root := t.TempDir()
		explorer := treeDir(t, root, "explorer")
		checkerWrite(t, explorer, "order.txt", "")
		treeExpect(t, root, 2, "", "levelcheck: no level file found in "+root+"\n")
	})
	t.Run("missing directory", func(t *testing.T) {
		missing := filepath.Join(t.TempDir(), "missing")
		treeExpect(t, missing, 2, "", statError(t, missing))
	})
	t.Run("file given as the tree directory", func(t *testing.T) {
		file := checkerWrite(t, t.TempDir(), "level.json", checkerLevel("explorer-straight-run", 1))
		treeExpect(t, file, 2, "", "levelcheck: "+file+" is not a directory\n")
	})
}

func TestTreeOnDiskValidFixtureExitsZero(t *testing.T) {
	treeExpect(t, treeFixture, 0, lines("summary: files=2 failed=0 warnings=0"), "")
}

func TestTreeFlagIsOnlyTheFirstOfTwoArguments(t *testing.T) {
	t.Run("file named -tree as the single argument", func(t *testing.T) {
		t.Chdir(t.TempDir())
		checkerWrite(t, ".", "-tree", checkerLevel("explorer-straight-run", 1))
		checkerExpect(t, []string{"-tree"}, 0, lines("summary: files=1 failed=0 warnings=0"), "")
	})
	t.Run("file named -tree given as ./-tree", func(t *testing.T) {
		t.Chdir(t.TempDir())
		checkerWrite(t, ".", "-tree", checkerLevel("explorer-straight-run", 1))
		checkerExpect(t, []string{"./-tree"}, 0, lines("summary: files=1 failed=0 warnings=0"), "")
	})
	t.Run("three arguments starting with -tree keep the path form", func(t *testing.T) {
		fixture, err := filepath.Abs(treeFixture)
		if err != nil {
			t.Fatal(err)
		}
		t.Chdir(t.TempDir())
		checkerExpect(t, []string{"-tree", fixture, fixture}, 2, "", statError(t, "-tree"))
	})
}
