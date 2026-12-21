package limit

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

// sourceForbidden lists the composite literals that handlers must not build by
// hand. A handler obtains a program only from the parser and a level only from
// store reads (HR-D6).
var sourceForbidden = []string{"rules.Program{", "rules.Level{"}

// sourceChecked lists the module directories whose Go files are searched. A
// directory that does not exist yet contributes no files.
var sourceChecked = []string{"internal/api", "cmd/stepwiseserver"}

// sourceFile is one Go file: its path relative to the module root, with forward
// slashes, and its content.
type sourceFile struct {
	path    string
	content string
}

// sourceNormalise removes every whitespace character, so that a literal split
// by a space or a line break is still found. Comments are not removed, which
// errs on the side of flagging.
func sourceNormalise(content string) string {
	return strings.Join(strings.Fields(content), "")
}

// sourceFindings returns one message for each non-test file that contains a
// forbidden literal after normalisation. Test files are ignored.
func sourceFindings(files []sourceFile) []string {
	var out []string
	for _, f := range files {
		if strings.HasSuffix(f.path, "_test.go") {
			continue
		}
		body := sourceNormalise(f.content)
		for _, literal := range sourceForbidden {
			if strings.Contains(body, literal) {
				out = append(out, fmt.Sprintf("%s contains %s", f.path, literal))
			}
		}
	}
	return out
}

// sourceFilesUnder reads the Go files below each directory of dirs, under root.
// A directory that does not exist is returned in absent and is not an error, so
// the search is vacuous for it. Any other failure is an error.
func sourceFilesUnder(root string, dirs []string) (files []sourceFile, absent []string, err error) {
	for _, dir := range dirs {
		top := filepath.Join(root, dir)
		if _, statErr := os.Stat(top); errors.Is(statErr, fs.ErrNotExist) {
			absent = append(absent, dir)
			continue
		} else if statErr != nil {
			return nil, nil, statErr
		}
		walkErr := filepath.WalkDir(top, func(p string, d fs.DirEntry, walkIn error) error {
			if walkIn != nil {
				return walkIn
			}
			if d.IsDir() || !strings.HasSuffix(p, ".go") {
				return nil
			}
			content, readErr := os.ReadFile(p)
			if readErr != nil {
				return readErr
			}
			rel, relErr := filepath.Rel(root, p)
			if relErr != nil {
				return relErr
			}
			files = append(files, sourceFile{path: filepath.ToSlash(rel), content: string(content)})
			return nil
		})
		if walkErr != nil {
			return nil, nil, walkErr
		}
	}
	return files, absent, nil
}

// TestSourceRealTreeHasNoHandBuiltValues searches the real module. The search is
// vacuous for a checked directory that does not exist yet; each such directory
// is logged.
func TestSourceRealTreeHasNoHandBuiltValues(t *testing.T) {
	root, err := directionModuleRoot(".")
	if err != nil {
		t.Fatal(err)
	}
	files, absent, err := sourceFilesUnder(root, sourceChecked)
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range absent {
		t.Logf("%s does not exist yet: the source search is vacuous for it", dir)
	}
	if findings := sourceFindings(files); len(findings) > 0 {
		t.Fatalf("hand-built values found outside tests:\n%s", strings.Join(findings, "\n"))
	}
}

// TestSourceSyntheticFilesAreFlagged gives synthetic files to the search. Each
// forbidden literal is flagged, also when whitespace splits it, while calls to
// the parser, struct names that only share a prefix, and type references without
// a literal are not.
func TestSourceSyntheticFilesAreFlagged(t *testing.T) {
	cases := []struct {
		name    string
		content string
		want    int
	}{
		{"program literal", "package api\n\nvar _ = rules.Program{}\n", 1},
		{"level literal", "package api\n\nvar _ = rules.Level{}\n", 1},
		{"both literals", "package api\n\nvar _ = []any{rules.Program{}, rules.Level{}}\n", 2},
		{"address of a level literal", "package api\n\nvar _ = &rules.Level{}\n", 1},
		{"space before the brace", "package api\n\nvar _ = rules.Program {}\n", 1},
		{"line break before the brace", "package api\n\nvar _ = rules.Level\n{}\n", 1},
		{"parser call", "package api\n\nvar _, _ = rules.ParseProgram(nil)\n", 0},
		{"longer name", "package api\n\nvar _ = rules.ProgramName{}\n", 0},
		{"type reference without a literal", "package api\n\nvar _ rules.Level\n", 0},
		{"clean file", "package api\n\nfunc f() {}\n", 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			files := []sourceFile{{path: "internal/api/handler.go", content: tc.content}}
			if got := sourceFindings(files); len(got) != tc.want {
				t.Fatalf("want %d findings, got %q", tc.want, got)
			}
		})
	}
}

// TestSourceTestFilesAreIgnored checks that a forbidden literal in a test file
// is not a finding.
func TestSourceTestFilesAreIgnored(t *testing.T) {
	files := []sourceFile{{path: "internal/api/handler_test.go", content: "package api\n\nvar _ = rules.Program{}\n"}}
	if got := sourceFindings(files); len(got) != 0 {
		t.Fatalf("want no findings for a test file, got %q", got)
	}
}

// TestSourceTemporaryTreeIsWalked writes a small tree in a temporary directory
// and checks the file walk. It reads the checked directories and below them,
// skips test files and reads nothing outside the checked directories. An absent
// directory is reported and is not an error.
func TestSourceTemporaryTreeIsWalked(t *testing.T) {
	root := t.TempDir()
	directionWriteFile(t, filepath.Join(root, "internal", "api", "bad.go"), "package api\n\nvar _ = rules.Level{}\n")
	directionWriteFile(t, filepath.Join(root, "internal", "api", "sub", "deep.go"), "package sub\n\nvar _ = rules.Program{}\n")
	directionWriteFile(t, filepath.Join(root, "internal", "api", "bad_test.go"), "package api\n\nvar _ = rules.Program{}\n")
	directionWriteFile(t, filepath.Join(root, "cmd", "stepwiseserver", "main.go"), "package main\n\nfunc main() {}\n")
	directionWriteFile(t, filepath.Join(root, "internal", "store", "store.go"), "package store\n\nvar _ = rules.Program{}\n")

	files, absent, err := sourceFilesUnder(root, []string{"internal/api", "cmd/stepwiseserver", "internal/missing"})
	if err != nil {
		t.Fatal(err)
	}
	if len(absent) != 1 || absent[0] != "internal/missing" {
		t.Fatalf("want internal/missing reported as absent, got %q", absent)
	}
	var paths []string
	for _, f := range files {
		paths = append(paths, f.path)
	}
	sort.Strings(paths)
	wantPaths := "cmd/stepwiseserver/main.go,internal/api/bad.go,internal/api/bad_test.go,internal/api/sub/deep.go"
	if got := strings.Join(paths, ","); got != wantPaths {
		t.Fatalf("want files %s, got %s", wantPaths, got)
	}
	findings := sourceFindings(files)
	want := []string{"internal/api/bad.go contains rules.Level{", "internal/api/sub/deep.go contains rules.Program{"}
	if strings.Join(findings, "\n") != strings.Join(want, "\n") {
		t.Fatalf("want findings %q, got %q", want, findings)
	}
}
