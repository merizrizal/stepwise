//go:build unix

package main

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// namedPipeGuard bounds one checker run in the named pipe tests. A checker that opens
// a named pipe blocks until a writer arrives, so a run that takes this long has hung.
const namedPipeGuard = 10 * time.Second

// makeNamedPipe creates a named pipe called name in dir and returns its path.
func makeNamedPipe(t *testing.T, dir, name string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := syscall.Mkfifo(path, 0o644); err != nil {
		t.Fatalf("creating the named pipe: %v", err)
	}
	return path
}

// checkerRunGuarded runs the checker on args in its own goroutine and fails the test
// unless the run returns within namedPipeGuard. On a hang it opens the pipe for
// writing, so the blocked open returns and the goroutine can finish.
func checkerRunGuarded(t *testing.T, pipe string, args ...string) (int, string, string) {
	t.Helper()
	type result struct {
		code           int
		stdout, stderr string
	}
	done := make(chan result, 1)
	go func() {
		code, stdout, stderr := checkerRun(args...)
		done <- result{code, stdout, stderr}
	}()
	select {
	case got := <-done:
		return got.code, got.stdout, got.stderr
	case <-time.After(namedPipeGuard):
		go func() {
			if w, err := os.OpenFile(pipe, os.O_WRONLY, 0); err == nil {
				w.Close()
			}
		}()
		t.Fatalf("the checker did not return within %v; it blocked on the named pipe %s", namedPipeGuard, pipe)
		return 0, "", ""
	}
}

// A named pipe named like a level file, inside a directory argument, is skipped like a
// directory: the checker does not open it, and the other level file is checked.
func TestCheckerSkipsNamedPipeInsideDirectory(t *testing.T) {
	dir := t.TempDir()
	checkerWrite(t, dir, "level.json", checkerLevel("explorer-straight-run", 1))
	pipe := makeNamedPipe(t, dir, "pipe.json")
	code, stdout, stderr := checkerRunGuarded(t, pipe, dir)
	if code != 0 || stdout != lines("summary: files=1 failed=0 warnings=0") || stderr != "" {
		t.Errorf("exit %d, stdout %q, stderr %q; want exit 0 with one file checked", code, stdout, stderr)
	}
}

// A directory whose only name ending in .json is a named pipe has no level file, so it
// is a usage error, as an empty directory is.
func TestCheckerDirectoryWithOnlyANamedPipeHasNoLevelFile(t *testing.T) {
	dir := t.TempDir()
	pipe := makeNamedPipe(t, dir, "pipe.json")
	code, stdout, stderr := checkerRunGuarded(t, pipe, dir)
	if code != 2 || stdout != "" || stderr != "levelcheck: no level file found in "+dir+"\n" {
		t.Errorf("exit %d, stdout %q, stderr %q; want a usage error with no level file found", code, stdout, stderr)
	}
}
