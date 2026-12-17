//go:build unix

package store

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

// The helper process (DA-21) re-executes this test binary with one case name.
// The umask is set inside the helper process only, because the umask is
// process-wide and must not change in the main test process.
const (
	helperCaseEnv = "STORE_HELPER_CASE"
	helperDirEnv  = "STORE_HELPER_DIR"
)

// TestOwnerOnlyFilesUnderPermissiveUmask runs each case in a helper process
// with umask 022. The driver would then create group- and world-readable
// -wal and -shm files, so the check fails if the store does not pre-create the
// database file with mode 0600 (SR-X3, V-19).
func TestOwnerOnlyFilesUnderPermissiveUmask(t *testing.T) {
	cases := []string{"missing directory", "existing directory", "existing file keeps its mode"}
	for _, name := range cases {
		t.Run(name, func(t *testing.T) {
			cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestStoreHelperProcess$")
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

// TestStoreHelperProcess is run only by the helper process above. In a normal
// test run the case variable is unset, so the test returns at once.
func TestStoreHelperProcess(t *testing.T) {
	name := os.Getenv(helperCaseEnv)
	if name == "" {
		return
	}
	// The umask is set here, in the helper process only (DA-21).
	syscall.Umask(0o022)
	base := os.Getenv(helperDirEnv)

	switch name {
	case "missing directory":
		dir := filepath.Join(base, "missing")
		path := filepath.Join(dir, "level.db")
		helperOpenAndWrite(t, path)
		assertPerm(t, path, 0o600)
		assertNoGroupOrOtherBits(t, path+"-wal")
		assertNoGroupOrOtherBits(t, path+"-shm")
		assertPerm(t, dir, 0o700)
	case "existing directory":
		dir := filepath.Join(base, "existing")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(dir, "level.db")
		helperOpenAndWrite(t, path)
		assertPerm(t, path, 0o600)
		assertNoGroupOrOtherBits(t, path+"-wal")
		assertNoGroupOrOtherBits(t, path+"-shm")
		// The store does not change a directory that already exists (SR-X3).
		assertPerm(t, dir, 0o755)
	case "existing file keeps its mode":
		dir := filepath.Join(base, "existing")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(dir, "level.db")
		if err := os.WriteFile(path, nil, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(path, 0o644); err != nil {
			t.Fatal(err)
		}
		helperOpenAndWrite(t, path)
		// An existing file keeps its mode after Open and after a write (SR-X3).
		assertPerm(t, path, 0o644)
	default:
		t.Fatalf("unknown helper case %q", name)
	}
	fmt.Fprintf(os.Stdout, "helper-ok %s\n", name)
}

// helperOpenAndWrite opens the store at path, writes once, and keeps a second
// pooled connection open, so that the -wal and -shm files exist while the
// checks run. Both connections and the store are closed when the test ends.
func helperOpenAndWrite(t *testing.T, path string) {
	t.Helper()
	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open(%q): %v", path, err)
	}
	t.Cleanup(func() { _ = s.Close() })

	first, err := s.db.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = first.Close() })
	if _, err := first.ExecContext(t.Context(), "PRAGMA user_version = 1"); err != nil {
		t.Fatalf("write: %v", err)
	}
	second, err := s.db.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = second.Close() })
	var version string
	if err := second.QueryRowContext(t.Context(), "PRAGMA user_version").Scan(&version); err != nil {
		t.Fatalf("read on second connection: %v", err)
	}
	if version != "1" {
		t.Fatalf("second connection reads user_version %q, want 1", version)
	}
}

// assertPerm fails unless path has exactly the permission bits want.
func assertPerm(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if got := info.Mode().Perm(); got != want {
		t.Errorf("%s: mode %o, want %o", path, got, want)
	}
}

// assertNoGroupOrOtherBits fails unless path exists and its group and other
// permission bits are zero (mode & 0077 == 0). The owner bits are not checked here.
func assertNoGroupOrOtherBits(t *testing.T, path string) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if got := info.Mode().Perm(); got&0o077 != 0 {
		t.Errorf("%s: mode %o has group or other bits", path, got)
	}
}
