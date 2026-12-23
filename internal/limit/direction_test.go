package limit

import (
	"fmt"
	"go/parser"
	"go/token"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// directionRequiredPresent lists the module packages that the real-tree check
// must find among the packages read. A listed package that is missing fails the
// check, so an empty listing cannot pass vacuously. A package that does not
// exist yet is left out until it is created.
var directionRequiredPresent = []string{"internal/limit", "internal/applog", "internal/api", "cmd/stepwiseserver"}

// directionRule limits the module packages that one package may import. The
// rule binds the package and the packages below it. An import is allowed when
// it lies within one of the allowed paths (ADR 0003 section 3.2).
type directionRule struct {
	pkg     string
	allowed []string
}

// directionRules gives the import direction among the module packages.
var directionRules = []directionRule{
	{pkg: "internal/limit"},
	{pkg: "internal/applog"},
	{pkg: "internal/api", allowed: []string{"internal/store", "internal/rules", "internal/limit", "internal/applog"}},
	{pkg: "cmd/stepwiseserver", allowed: []string{"internal/api", "internal/limit", "internal/applog", "internal/store"}},
}

// directionTarget names a module package and the only packages that may import
// it. An empty importers list means that no package may import the target.
type directionTarget struct {
	pkg       string
	importers []string
}

// directionTargets keeps the server command out of every import, and lets only
// the server command import the API package.
var directionTargets = []directionTarget{
	{pkg: "internal/api", importers: []string{"cmd/stepwiseserver"}},
	{pkg: "cmd/stepwiseserver"},
}

// directionRow is a package and its direct imports from non-test files.
type directionRow struct {
	importPath string
	imports    []string
}

// directionWithin reports whether path is root or lies below it. The comparison
// uses whole path segments, so internal/apix is not within internal/api.
func directionWithin(path, root string) bool {
	return path == root || strings.HasPrefix(path, root+"/")
}

// directionWithinAny reports whether path lies within one of roots.
func directionWithinAny(path string, roots []string) bool {
	for _, root := range roots {
		if directionWithin(path, root) {
			return true
		}
	}
	return false
}

// directionRelative returns the module-relative path of importPath. It reports
// false for a path outside the module.
func directionRelative(importPath, mod string) (string, bool) {
	if importPath == mod {
		return "", true
	}
	rel, ok := strings.CutPrefix(importPath, mod+"/")
	return rel, ok
}

// directionEdge returns the reason why pkg may not import imp, both module-
// relative, or the empty string when the import is allowed. It gives at most
// one reason for each import.
func directionEdge(pkg, imp string) string {
	for _, tg := range directionTargets {
		if !directionWithin(imp, tg.pkg) || directionWithin(pkg, tg.pkg) || directionWithinAny(pkg, tg.importers) {
			continue
		}
		if len(tg.importers) == 0 {
			return "no package may import " + tg.pkg
		}
		return fmt.Sprintf("only %s may import %s", strings.Join(tg.importers, ", "), tg.pkg)
	}
	for _, r := range directionRules {
		if !directionWithin(pkg, r.pkg) || directionWithin(imp, r.pkg) || directionWithinAny(imp, r.allowed) {
			continue
		}
		if len(r.allowed) == 0 {
			return r.pkg + " may import no module package"
		}
		return fmt.Sprintf("%s may import only %s among module packages", r.pkg, strings.Join(r.allowed, ", "))
	}
	return ""
}

// directionViolations returns one message for each module import in rows that
// the direction rules forbid. It reads the rows in order and keeps that order.
func directionViolations(rows []directionRow, mod string) []string {
	var out []string
	for _, row := range rows {
		pkg, ok := directionRelative(row.importPath, mod)
		if !ok {
			continue
		}
		for _, imp := range row.imports {
			rel, ok := directionRelative(imp, mod)
			if !ok {
				continue
			}
			if reason := directionEdge(pkg, rel); reason != "" {
				out = append(out, fmt.Sprintf("%s imports %s: %s", pkg, rel, reason))
			}
		}
	}
	return out
}

// directionPresent returns the module-relative paths of the packages in rows.
func directionPresent(rows []directionRow, mod string) map[string]bool {
	present := make(map[string]bool, len(rows))
	for _, row := range rows {
		if rel, ok := directionRelative(row.importPath, mod); ok {
			present[rel] = true
		}
	}
	return present
}

// directionMissing returns the required module-relative paths that rows lack.
func directionMissing(rows []directionRow, mod string, required []string) []string {
	present := directionPresent(rows, mod)
	var missing []string
	for _, want := range required {
		if !present[want] {
			missing = append(missing, want)
		}
	}
	return missing
}

// directionGo runs the go tool in dir and returns its standard output. A missing
// go tool or a failing command is an error. It is never skipped. The environment
// is inherited unchanged.
func directionGo(dir string, args ...string) (string, error) {
	goBin, err := exec.LookPath("go")
	if err != nil {
		return "", fmt.Errorf("go tool not found on PATH: %w", err)
	}
	var stdout, stderr strings.Builder
	cmd := exec.Command(goBin, args...)
	cmd.Dir = dir
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("go %s in %s: %w\n%s", strings.Join(args, " "), dir, err, stderr.String())
	}
	return stdout.String(), nil
}

// directionModuleRoot returns the directory of the go.mod file that governs dir.
func directionModuleRoot(dir string) (string, error) {
	out, err := directionGo(dir, "env", "GOMOD")
	if err != nil {
		return "", err
	}
	gomod := strings.TrimSpace(out)
	if gomod == "" || gomod == os.DevNull {
		return "", fmt.Errorf("no go.mod governs %s", dir)
	}
	return filepath.Dir(gomod), nil
}

// directionModulePath returns the module path of the module at root.
func directionModulePath(root string) (string, error) {
	out, err := directionGo(root, "list", "-m", "-f", "{{.Path}}")
	if err != nil {
		return "", err
	}
	path := strings.TrimSpace(out)
	if path == "" {
		return "", fmt.Errorf("go list -m reported no module path in %s", root)
	}
	return path, nil
}

// directionImportRows returns the direct imports of every package of the module
// mod below root, sorted by path. It reads the import declarations of every
// non-test Go file, whatever system or build tag the file is for: go list would
// leave out the files that the host does not build. As the go tool does, it skips
// testdata, vendor, names that start with a dot or an underscore, and directories
// with their own go.mod.
func directionImportRows(root, mod string) ([]directionRow, error) {
	imports := map[string]map[string]bool{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p == root {
			return nil
		}
		name := d.Name()
		hidden := strings.HasPrefix(name, ".") || strings.HasPrefix(name, "_")
		if d.IsDir() {
			if hidden || name == "testdata" || name == "vendor" {
				return filepath.SkipDir
			}
			if _, err := os.Stat(filepath.Join(p, "go.mod")); err == nil {
				return filepath.SkipDir
			}
			return nil
		}
		if hidden || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			return nil
		}
		file, err := parser.ParseFile(token.NewFileSet(), p, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, filepath.Dir(p))
		if err != nil {
			return err
		}
		pkg := path.Join(mod, filepath.ToSlash(rel))
		if imports[pkg] == nil {
			imports[pkg] = map[string]bool{}
		}
		for _, spec := range file.Imports {
			imported, err := strconv.Unquote(spec.Path.Value)
			if err != nil {
				return err
			}
			imports[pkg][imported] = true
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(imports) == 0 {
		return nil, fmt.Errorf("no Go package found in %s", root)
	}
	var rows []directionRow
	for _, pkg := range slices.Sorted(maps.Keys(imports)) {
		rows = append(rows, directionRow{importPath: pkg, imports: slices.Sorted(maps.Keys(imports[pkg]))})
	}
	return rows, nil
}

// directionWriteFile creates path and its parent directories with content.
func directionWriteFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// TestDirectionRealTreeFollowsImportRules reads the real module and fails on any
// forbidden import. It fails too when a required package is not found, so that
// the check cannot pass vacuously. A package that is
// not created yet is logged, and its rule is checked as soon as it exists.
func TestDirectionRealTreeFollowsImportRules(t *testing.T) {
	root, err := directionModuleRoot(".")
	if err != nil {
		t.Fatal(err)
	}
	mod, err := directionModulePath(root)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := directionImportRows(root, mod)
	if err != nil {
		t.Fatal(err)
	}
	if missing := directionMissing(rows, mod, directionRequiredPresent); len(missing) > 0 {
		t.Fatalf("%s not found (%d packages read); the check would pass vacuously", strings.Join(missing, ", "), len(rows))
	}
	present := directionPresent(rows, mod)
	for _, r := range directionRules {
		if !present[r.pkg] {
			t.Logf("%s does not exist yet: its import rule is checked as soon as it exists", r.pkg)
		}
	}
	if violations := directionViolations(rows, mod); len(violations) > 0 {
		t.Fatalf("import direction violated:\n%s", strings.Join(violations, "\n"))
	}
}

// TestDirectionMissingRequiredPackageIsReported gives synthetic listings to the
// required-package check. A listing without a required package must report it.
func TestDirectionMissingRequiredPackageIsReported(t *testing.T) {
	const mod = "example.test/mod"
	cases := []struct {
		name string
		rows []directionRow
		want []string
	}{
		{"both present", []directionRow{{mod + "/internal/limit", nil}, {mod + "/internal/applog", nil}}, nil},
		{"applog missing", []directionRow{{mod + "/internal/limit", nil}}, []string{"internal/applog"}},
		{"limit missing", []directionRow{{mod + "/internal/applog", nil}}, []string{"internal/limit"}},
		{"both missing", []directionRow{{mod + "/internal/store", nil}}, []string{"internal/limit", "internal/applog"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := directionMissing(tc.rows, mod, []string{"internal/limit", "internal/applog"})
			if strings.Join(got, ",") != strings.Join(tc.want, ",") {
				t.Fatalf("want missing %q, got %q", tc.want, got)
			}
		})
	}
}

// TestDirectionRequiredListNamesLeafPackages pins the required-present list. It
// must name the two leaf packages, so that emptying the list cannot silence the
// real-tree check. Further names may be appended to it.
func TestDirectionRequiredListNamesLeafPackages(t *testing.T) {
	for _, want := range []string{"internal/limit", "internal/applog"} {
		if !slices.Contains(directionRequiredPresent, want) {
			t.Fatalf("the required-present list must name %s; got %q", want, directionRequiredPresent)
		}
	}
}

// TestDirectionSyntheticNegativesYieldOneViolation gives one forbidden import at
// a time to the check. Each case must yield exactly one violation that names
// the expected import.
func TestDirectionSyntheticNegativesYieldOneViolation(t *testing.T) {
	const mod = "example.test/mod"
	cases := []struct {
		name string
		row  directionRow
		want string
	}{
		{"limit imports store", directionRow{mod + "/internal/limit", []string{mod + "/internal/store"}}, "internal/limit imports internal/store"},
		{"applog imports rules", directionRow{mod + "/internal/applog", []string{mod + "/internal/rules"}}, "internal/applog imports internal/rules"},
		{"store imports api", directionRow{mod + "/internal/store", []string{mod + "/internal/api"}}, "internal/store imports internal/api"},
		{"command imports api subtree", directionRow{mod + "/cmd/levelcheck", []string{mod + "/internal/api/sub"}}, "cmd/levelcheck imports internal/api/sub"},
		{"api imports server command", directionRow{mod + "/internal/api", []string{mod + "/cmd/stepwiseserver"}}, "internal/api imports cmd/stepwiseserver"},
		{"server command imports rules", directionRow{mod + "/cmd/stepwiseserver", []string{mod + "/internal/rules"}}, "cmd/stepwiseserver imports internal/rules"},
		{"api imports levelset", directionRow{mod + "/internal/api", []string{mod + "/internal/levelset"}}, "internal/api imports internal/levelset"},
		{"api imports whole-segment neighbour", directionRow{mod + "/internal/api", []string{mod + "/internal/apix"}}, "internal/api imports internal/apix"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := directionViolations([]directionRow{tc.row}, mod)
			if len(got) != 1 || !strings.Contains(got[0], tc.want) {
				t.Fatalf("want one violation naming %q, got %q", tc.want, got)
			}
		})
	}
}

// TestDirectionSyntheticPositivesYieldNone gives allowed imports, imports outside
// the module and imports below a package to the check. None may be flagged.
func TestDirectionSyntheticPositivesYieldNone(t *testing.T) {
	const mod = "example.test/mod"
	cases := []struct {
		name string
		row  directionRow
	}{
		{"api imports its four packages", directionRow{mod + "/internal/api", []string{mod + "/internal/store", mod + "/internal/rules", mod + "/internal/limit", mod + "/internal/applog"}}},
		{"command imports its four packages", directionRow{mod + "/cmd/stepwiseserver", []string{mod + "/internal/api", mod + "/internal/limit", mod + "/internal/applog", mod + "/internal/store"}}},
		{"limit imports the standard library", directionRow{mod + "/internal/limit", []string{"container/list", "net/netip", "sync", "time"}}},
		{"limit imports a path that only shares the module prefix", directionRow{mod + "/internal/limit", []string{"example.test/modx/internal/store"}}},
		{"store imports rules", directionRow{mod + "/internal/store", []string{mod + "/internal/rules"}}},
		{"api subpackage imports store", directionRow{mod + "/internal/api/sub", []string{mod + "/internal/store"}}},
		{"api imports its own subpackage", directionRow{mod + "/internal/api", []string{mod + "/internal/api/sub"}}},
		{"command imports the API subpackage", directionRow{mod + "/cmd/stepwiseserver", []string{mod + "/internal/api/sub"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := directionViolations([]directionRow{tc.row}, mod); len(got) != 0 {
				t.Fatalf("want no violation, got %q", got)
			}
		})
	}
}

// TestDirectionWholeSegmentMatch pins the whole-segment rule. internal/apix is a
// different package from internal/api, so a package that imports it is not an
// API importer, while a package below internal/api is.
func TestDirectionWholeSegmentMatch(t *testing.T) {
	const mod = "example.test/mod"
	cases := []struct {
		name string
		row  directionRow
		want int
	}{
		{"store imports apix", directionRow{mod + "/internal/store", []string{mod + "/internal/apix"}}, 0},
		{"store imports apix subpackage", directionRow{mod + "/internal/store", []string{mod + "/internal/apix/sub"}}, 0},
		{"store imports api", directionRow{mod + "/internal/store", []string{mod + "/internal/api"}}, 1},
		{"store imports api subpackage", directionRow{mod + "/internal/store", []string{mod + "/internal/api/sub"}}, 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := directionViolations([]directionRow{tc.row}, mod); len(got) != tc.want {
				t.Fatalf("want %d violations, got %q", tc.want, got)
			}
		})
	}
}

// TestDirectionTemporaryModuleEndToEnd reads a small module in a temporary
// directory in the same way as the real one. A limit package that imports store must be
// the one violation, and nothing else in the module may be flagged.
func TestDirectionTemporaryModuleEndToEnd(t *testing.T) {
	dir := t.TempDir()
	directionWriteFile(t, filepath.Join(dir, "go.mod"), "module example.test/probe\n\ngo 1.27\n")
	directionWriteFile(t, filepath.Join(dir, "internal", "store", "store.go"), "package store\n")
	directionWriteFile(t, filepath.Join(dir, "internal", "limit", "limit.go"), "package limit\n\nimport _ \"example.test/probe/internal/store\"\n")
	directionWriteFile(t, filepath.Join(dir, "internal", "applog", "log.go"), "package applog\n\nimport \"strings\"\n\nvar _ = strings.ToUpper\n")

	mod, err := directionModulePath(dir)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := directionImportRows(dir, mod)
	if err != nil {
		t.Fatal(err)
	}
	got := directionViolations(rows, mod)
	if len(got) != 1 || !strings.Contains(got[0], "internal/limit imports internal/store") {
		t.Fatalf("want exactly one violation for internal/limit, got %q", got)
	}
}

// TestDirectionReadsFilesOfEveryBuild puts forbidden imports into files that the
// host does not build. Each of them is a violation. Files that belong to no
// package of the module are not read.
func TestDirectionReadsFilesOfEveryBuild(t *testing.T) {
	const imports = "import _ \"example.test/probe/internal/rules\"\n"
	dir := t.TempDir()
	write := func(content string, elements ...string) {
		directionWriteFile(t, filepath.Join(append([]string{dir}, elements...)...), content)
	}
	write("module example.test/probe\n\ngo 1.27\n", "go.mod")
	write("package rules\n", "internal", "rules", "rules.go")
	write("package limit\n", "internal", "limit", "limit.go")
	write("package limit\n\n"+imports, "internal", "limit", "limit_windows.go")
	write("package limit\n\n"+imports, "internal", "limit", "limit_plan9.go")
	write("//go:build never\n\npackage applog\n\n"+imports, "internal", "applog", "log.go")
	write("package limit\n\n"+imports, "internal", "limit", "limit_test.go")
	write("package x\n\n"+imports, "internal", "limit", "testdata", "x.go")
	write("package x\n\n"+imports, "internal", "limit", "_x", "x.go")
	write("module example.test/nested\n", "internal", "limit", "nested", "go.mod")
	write("package nested\n\n"+imports, "internal", "limit", "nested", "x.go")

	rows, err := directionImportRows(dir, "example.test/probe")
	if err != nil {
		t.Fatal(err)
	}
	got := directionViolations(rows, "example.test/probe")
	want := []string{
		"internal/applog imports internal/rules: internal/applog may import no module package",
		"internal/limit imports internal/rules: internal/limit may import no module package",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("want violations %q, got %q", want, got)
	}
}
