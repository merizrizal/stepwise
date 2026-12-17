//go:build unix

package main

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"

	"github.com/merizrizal/stepwise/internal/store"
)

// The helper process (as internal/store does) re-executes this test binary with one case
// name. The umask is set inside the helper process only, because the umask is process-wide.
const (
	helperCaseEnv = "LEVELIMPORT_HELPER_CASE"
	helperDirEnv  = "LEVELIMPORT_HELPER_DIR"
)

// TestImportFreshPathModesUnderPermissiveUmask runs the command in a helper process with
// umask 022 on a fresh database path, in a missing directory and in an existing directory.
// Afterwards the database file and its -wal and -shm files have no group or other bits, the
// directory the command created is 0700, and an existing directory keeps its mode (SR-X3, V-19).
func TestImportFreshPathModesUnderPermissiveUmask(t *testing.T) {
	for _, name := range []string{"missing directory", "existing directory"} {
		t.Run(name, func(t *testing.T) {
			cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestImportHelperProcess$")
			cmd.Env = append(os.Environ(), helperCaseEnv+"="+name, helperDirEnv+"="+t.TempDir())
			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("helper process: %v\n%s", err, out)
			}
			if !strings.Contains(string(out), "helper-ok "+name) {
				t.Fatalf("helper process did not finish its checks:\n%s", out)
			}
		})
	}
}

// TestImportHelperProcess runs only in the helper process above. In a normal test run the
// case variable is unset, so the test returns at once.
func TestImportHelperProcess(t *testing.T) {
	name := os.Getenv(helperCaseEnv)
	if name == "" {
		return
	}
	syscall.Umask(0o022)
	base := os.Getenv(helperDirEnv)

	var dir string
	wantDirPerm := os.FileMode(0o700)
	switch name {
	case "missing directory":
		dir = filepath.Join(base, "missing")
	case "existing directory":
		dir = filepath.Join(base, "existing")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		wantDirPerm = 0o755
	default:
		t.Fatalf("unknown helper case %q", name)
	}
	db := filepath.Join(dir, "level.db")
	var stdout, stderr bytes.Buffer
	if code := runImport([]string{fixtureTree, db}, &stdout, &stderr); code != exitOK {
		t.Fatalf("exit %d, want 0; stderr:\n%s", code, stderr.String())
	}

	// The command has closed its store, and SQLite removes the -wal and -shm files when the
	// last connection closes. This store keeps a pooled connection open after the read, so
	// the sibling files exist while the checks run.
	s, err := store.Open(db)
	if err != nil {
		t.Fatalf("open after the import: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	if _, err := s.PathwayLevels("explorer"); err != nil {
		t.Fatalf("read after the import: %v", err)
	}

	assertExactPerm(t, db, 0o600)
	assertNoGroupOrOtherBit(t, db+"-wal")
	assertNoGroupOrOtherBit(t, db+"-shm")
	assertExactPerm(t, dir, wantDirPerm)
	fmt.Fprintf(os.Stdout, "helper-ok %s\n", name)
}

// assertExactPerm fails unless path has exactly the permission bits want.
func assertExactPerm(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if got := info.Mode().Perm(); got != want {
		t.Errorf("%s: mode %o, want %o", path, got, want)
	}
}

// assertNoGroupOrOtherBit fails unless path exists and its group and other permission bits
// are zero. The owner bits are not checked here.
func assertNoGroupOrOtherBit(t *testing.T, path string) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if got := info.Mode().Perm(); got&0o077 != 0 {
		t.Errorf("%s: mode %o has group or other bits", path, got)
	}
}
