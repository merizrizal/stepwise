package rules

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// forbiddenDirectPatterns lists the packages that code in this package must
// not import directly. A pattern ending in "/*" matches every package below
// that path. Any other pattern matches only the package with exactly that path.
func forbiddenDirectPatterns() []string {
	return []string{
		"os", "os/*",
		"io/fs",
		"io/ioutil",
		"path/filepath",
		"syscall",
		"net", "net/*",
		"database/*",
		"time",
		"math/rand",
		"math/rand/v2",
		"crypto/rand",
		"log", "log/*",
		"unsafe",
		"runtime/cgo",
		"plugin",
	}
}

// forbiddenTransitivePatterns lists the packages that must not appear anywhere
// in the dependency graph. The direct list cannot be applied to the whole
// graph, because standard packages such as fmt and encoding/json depend on os
// and time. Only network and database packages are banned transitively.
func forbiddenTransitivePatterns() []string {
	return []string{"net", "net/*", "database/*"}
}

// matchPattern reports whether importPath is matched by pattern.
func matchPattern(importPath, pattern string) bool {
	if prefix, ok := strings.CutSuffix(pattern, "/*"); ok {
		return strings.HasPrefix(importPath, prefix+"/")
	}
	return importPath == pattern
}

// firstMatch returns the first pattern that matches importPath, if any.
func firstMatch(importPath string, patterns []string) (string, bool) {
	for _, pattern := range patterns {
		if matchPattern(importPath, pattern) {
			return pattern, true
		}
	}
	return "", false
}

// listedPackage is one package reported by go list: its import path and its
// direct imports from non-test files.
type listedPackage struct {
	importPath string
	imports    []string
}

// dependency is one entry in the transitive dependency graph of a package.
type dependency struct {
	importPath string
	standard   bool
}

// directViolations returns one message for each direct import that matches a
// pattern. The messages follow the order of the input.
func directViolations(pkgs []listedPackage, patterns []string) []string {
	var violations []string
	for _, pkg := range pkgs {
		for _, imp := range pkg.imports {
			if pattern, ok := firstMatch(imp, patterns); ok {
				violations = append(violations, fmt.Sprintf("%s imports %s (matches %s)", pkg.importPath, imp, pattern))
			}
		}
	}
	return violations
}

// transitiveViolations returns one message for each dependency that matches a
// pattern, and for each non-standard dependency that lies outside modulePath.
func transitiveViolations(deps []dependency, modulePath string, patterns []string) []string {
	var violations []string
	for _, dep := range deps {
		if pattern, ok := firstMatch(dep.importPath, patterns); ok {
			violations = append(violations, fmt.Sprintf("dependency %s (matches %s)", dep.importPath, pattern))
		}
		inModule := dep.importPath == modulePath || strings.HasPrefix(dep.importPath, modulePath+"/")
		if !dep.standard && !inModule {
			violations = append(violations, fmt.Sprintf("dependency %s is outside module %s", dep.importPath, modulePath))
		}
	}
	return violations
}

// goCommand runs the go tool in dir and returns its standard output. A missing
// go tool or a failing command is an error. It is never skipped.
func goCommand(dir string, args ...string) (string, error) {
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
		return "", fmt.Errorf("go %s: %w\n%s", strings.Join(args, " "), err, stderr.String())
	}
	return stdout.String(), nil
}

// fieldRows splits go list output into rows of whitespace-separated fields and
// skips blank lines.
func fieldRows(out string) [][]string {
	var rows [][]string
	for _, line := range strings.Split(out, "\n") {
		if fields := strings.Fields(line); len(fields) > 0 {
			rows = append(rows, fields)
		}
	}
	return rows
}

// listPackages returns the direct, non-test imports of every package under dir.
func listPackages(dir string) ([]listedPackage, error) {
	out, err := goCommand(dir, "list", "-f", `{{.ImportPath}} {{join .Imports " "}}`, "./...")
	if err != nil {
		return nil, err
	}
	var pkgs []listedPackage
	for _, row := range fieldRows(out) {
		pkgs = append(pkgs, listedPackage{importPath: row[0], imports: row[1:]})
	}
	return pkgs, nil
}

// listDependencies returns the transitive dependency graph of every package
// under dir.
func listDependencies(dir string) ([]dependency, error) {
	out, err := goCommand(dir, "list", "-deps", "-f", "{{.ImportPath}} {{.Standard}}", "./...")
	if err != nil {
		return nil, err
	}
	var deps []dependency
	for _, row := range fieldRows(out) {
		if len(row) != 2 {
			return nil, fmt.Errorf("unexpected go list dependency row: %q", row)
		}
		deps = append(deps, dependency{importPath: row[0], standard: row[1] == "true"})
	}
	return deps, nil
}

// modulePath returns the path of the module that contains dir.
func modulePath(dir string) (string, error) {
	out, err := goCommand(dir, "list", "-m", "-f", "{{.Path}}")
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(out), nil
}

// hasPackage reports whether pkgs includes a package whose import path ends
// with suffix. The real checks use it to fail when go list reported nothing,
// so that an empty result cannot pass.
func hasPackage(pkgs []listedPackage, suffix string) bool {
	for _, pkg := range pkgs {
		if strings.HasSuffix(pkg.importPath, suffix) {
			return true
		}
	}
	return false
}

// hasDependency reports whether deps includes an entry whose import path ends
// with suffix.
func hasDependency(deps []dependency, suffix string) bool {
	for _, dep := range deps {
		if strings.HasSuffix(dep.importPath, suffix) {
			return true
		}
	}
	return false
}

// writeFile creates path and its parent directories with the given content.
func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestEveryForbiddenPatternMatchesItsOwnPackage(t *testing.T) {
	for _, pattern := range forbiddenDirectPatterns() {
		probe := pattern
		if prefix, ok := strings.CutSuffix(pattern, "/*"); ok {
			probe = prefix + "/probe"
		}
		if !matchPattern(probe, pattern) {
			t.Errorf("pattern %q does not match its own package %q", pattern, probe)
		}
	}
}

func TestPatternsMatchWholeSegmentsOnly(t *testing.T) {
	cases := []struct {
		importPath string
		pattern    string
		want       bool
	}{
		{"os", "os", true},
		{"os/exec", "os/*", true},
		{"osutil", "os", false},
		{"osutil", "os/*", false},
		{"net/http", "net/*", true},
		{"net/http", "net", false},
		{"netutil", "net/*", false},
		{"database/sql", "database/*", true},
		{"logbuffer", "log", false},
		{"log/slog", "log/*", true},
		{"time/tzdata", "time", false},
		{"math/rand/v2", "math/rand", false},
		{"math/rand/v2", "math/rand/v2", true},
	}
	for _, tc := range cases {
		if got := matchPattern(tc.importPath, tc.pattern); got != tc.want {
			t.Errorf("matchPattern(%q, %q) = %v, want %v", tc.importPath, tc.pattern, got, tc.want)
		}
	}
}

func TestSyntheticForbiddenDirectImportsAreFlagged(t *testing.T) {
	forbidden := []string{
		"os", "os/exec", "time", "math/rand/v2", "log/slog",
		"net/http", "database/sql", "path/filepath",
	}
	for _, imp := range forbidden {
		t.Run(imp, func(t *testing.T) {
			pkgs := []listedPackage{{importPath: "example.test/rules", imports: []string{imp}}}
			if got := directViolations(pkgs, forbiddenDirectPatterns()); len(got) != 1 {
				t.Fatalf("import %q: want 1 violation, got %d: %q", imp, len(got), got)
			}
		})
	}
}

func TestSyntheticAllowedDirectImportsAreNotFlagged(t *testing.T) {
	allowed := []string{
		"encoding/json", "fmt", "sort", "strings", "errors", "strconv", "slices",
		"osutil", "logbuffer",
	}
	pkgs := []listedPackage{{importPath: "example.test/rules", imports: allowed}}
	if got := directViolations(pkgs, forbiddenDirectPatterns()); len(got) != 0 {
		t.Fatalf("want no violations for allowed imports, got %q", got)
	}
}

func TestSyntheticTransitiveDependenciesAreFlagged(t *testing.T) {
	const mod = "example.test/rules"
	cases := []struct {
		name string
		dep  dependency
		want int
	}{
		{"network package", dependency{"net/http", true}, 1},
		{"database package", dependency{"database/sql", true}, 1},
		{"third-party package", dependency{"example.org/other", false}, 1},
		{"standard package outside the ban", dependency{"time", true}, 0},
		{"module package", dependency{mod + "/sub", false}, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := transitiveViolations([]dependency{tc.dep}, mod, forbiddenTransitivePatterns())
			if len(got) != tc.want {
				t.Fatalf("dependency %+v: want %d violations, got %q", tc.dep, tc.want, got)
			}
		})
	}
}

func TestRulesPackageHasNoForbiddenDirectImports(t *testing.T) {
	pkgs, err := listPackages(".")
	if err != nil {
		t.Fatal(err)
	}
	if !hasPackage(pkgs, "/internal/rules") {
		t.Fatalf("go list did not report the rules package (%d packages listed); the check would pass vacuously", len(pkgs))
	}
	if violations := directViolations(pkgs, forbiddenDirectPatterns()); len(violations) > 0 {
		t.Fatalf("forbidden direct imports:\n%s", strings.Join(violations, "\n"))
	}
}

func TestRulesPackageHasNoForbiddenTransitiveDependencies(t *testing.T) {
	mod, err := modulePath(".")
	if err != nil {
		t.Fatal(err)
	}
	deps, err := listDependencies(".")
	if err != nil {
		t.Fatal(err)
	}
	if !hasDependency(deps, "/internal/rules") {
		t.Fatal("go list -deps did not report the rules package; the check would pass vacuously")
	}
	if violations := transitiveViolations(deps, mod, forbiddenTransitivePatterns()); len(violations) > 0 {
		t.Fatalf("forbidden or external dependencies:\n%s", strings.Join(violations, "\n"))
	}
}

// driverPath is the SQLite driver module. Only internal/store imports it (SR-D4).
const driverPath = "modernc.org/sqlite"

// approvedModule is one module of the approved set, by path and version.
type approvedModule struct {
	path    string
	version string
}

// approvedModules is the approved module set of ADR 0002 §3.1: the require block
// that go mod tidy produces for the SQLite driver alone. A change to this list
// is a reviewed change to that ADR. Every other third-party module is a Level 2
// request.
var approvedModules = []approvedModule{
	{driverPath, "v1.64.0"},
	{"modernc.org/libc", "v1.80.1"},
	{"modernc.org/mathutil", "v1.7.1"},
	{"modernc.org/memory", "v1.12.1"},
	{"github.com/dustin/go-humanize", "v1.1.0"},
	{"github.com/google/uuid", "v1.6.0"},
	{"github.com/remyoudompheng/bigfft", "v0.0.0-20230129092748-24d4a6f8daec"},
	{"golang.org/x/sys", "v0.49.0"},
	{"github.com/mattn/go-isatty", "v0.0.24"},
	{"github.com/ncruces/go-strftime", "v1.1.0"},
}

// goModRequire is one entry of the require list that go mod edit -json prints.
type goModRequire struct {
	Path    string
	Version string
}

// approvedRequires returns the approved set as a require list.
func approvedRequires() []goModRequire {
	out := make([]goModRequire, 0, len(approvedModules))
	for _, m := range approvedModules {
		out = append(out, goModRequire{Path: m.path, Version: m.version})
	}
	return out
}

// requireViolations compares a require list with the approved set by module path
// and version. It reports a module that is not approved, a module required twice,
// an approved module at another version and an approved module that is missing.
func requireViolations(requires []goModRequire, approved []approvedModule) []string {
	want := make(map[string]string, len(approved))
	for _, m := range approved {
		want[m.path] = m.version
	}
	var violations []string
	seen := make(map[string]bool, len(requires))
	for _, r := range requires {
		if seen[r.Path] {
			violations = append(violations, fmt.Sprintf("module %s is required more than once", r.Path))
		}
		seen[r.Path] = true
		wantVersion, ok := want[r.Path]
		switch {
		case !ok:
			violations = append(violations, fmt.Sprintf("module %s %s is not approved", r.Path, r.Version))
		case wantVersion != r.Version:
			violations = append(violations, fmt.Sprintf("module %s is at %s, the approved version is %s", r.Path, r.Version, wantVersion))
		}
	}
	for _, m := range approved {
		if !seen[m.path] {
			violations = append(violations, fmt.Sprintf("approved module %s %s is missing", m.path, m.version))
		}
	}
	return violations
}

// moduleRoot returns the directory of the go.mod file that governs dir.
func moduleRoot(dir string) (string, error) {
	out, err := goCommand(dir, "env", "GOMOD")
	if err != nil {
		return "", err
	}
	gomod := strings.TrimSpace(out)
	if gomod == "" || gomod == os.DevNull {
		return "", fmt.Errorf("no go.mod governs %s", dir)
	}
	return filepath.Dir(gomod), nil
}

// requiresOf returns the require list of the module at root. go mod edit -json
// prints the file and writes nothing.
func requiresOf(root string) ([]goModRequire, error) {
	out, err := goCommand(root, "mod", "edit", "-json")
	if err != nil {
		return nil, err
	}
	var edit struct {
		Require []goModRequire
	}
	if err := json.Unmarshal([]byte(out), &edit); err != nil {
		return nil, fmt.Errorf("go mod edit -json: %w", err)
	}
	return edit.Require, nil
}

// packageSource is one package of a build graph, with the module that supplies it.
type packageSource struct {
	importPath string
	standard   bool
	module     string
}

// listPackageSources returns every package in the build graph of the packages
// under root, with the module that supplies each one. It runs go list from the
// module root, so ./... covers the whole module.
func listPackageSources(root string) ([]packageSource, error) {
	out, err := goCommand(root, "list", "-deps", "-f", "{{.ImportPath}} {{.Standard}} {{with .Module}}{{.Path}}{{end}}", "./...")
	if err != nil {
		return nil, err
	}
	var pkgs []packageSource
	for _, row := range fieldRows(out) {
		if len(row) < 2 || len(row) > 3 || (row[1] != "true" && row[1] != "false") {
			return nil, fmt.Errorf("unexpected go list package row: %q", row)
		}
		pkg := packageSource{importPath: row[0], standard: row[1] == "true"}
		if len(row) == 3 {
			pkg.module = row[2]
		}
		pkgs = append(pkgs, pkg)
	}
	return pkgs, nil
}

// sourceViolations returns one message for each package that comes from neither
// the main module, the standard library nor an approved module.
func sourceViolations(pkgs []packageSource, mainModule string, approved []approvedModule) []string {
	allowed := map[string]bool{mainModule: true}
	for _, m := range approved {
		allowed[m.path] = true
	}
	var violations []string
	for _, pkg := range pkgs {
		if pkg.standard || allowed[pkg.module] {
			continue
		}
		violations = append(violations, fmt.Sprintf("package %s comes from module %q, which is neither the main module, the standard library nor approved", pkg.importPath, pkg.module))
	}
	return violations
}

// driverImportViolations returns one message for each package, other than the
// store, that imports the driver or a package below it (SR-D4).
func driverImportViolations(pkgs []listedPackage, driver, storePath string) []string {
	var violations []string
	for _, pkg := range pkgs {
		if pkg.importPath == storePath {
			continue
		}
		for _, imp := range pkg.imports {
			if imp == driver || strings.HasPrefix(imp, driver+"/") {
				violations = append(violations, fmt.Sprintf("%s imports %s", pkg.importPath, imp))
			}
		}
	}
	return violations
}

// withoutModule returns requires without the entries for path.
func withoutModule(requires []goModRequire, path string) []goModRequire {
	var out []goModRequire
	for _, r := range requires {
		if r.Path != path {
			out = append(out, r)
		}
	}
	return out
}

// withVersion returns a copy of requires in which path has the given version.
func withVersion(requires []goModRequire, path, version string) []goModRequire {
	out := slices.Clone(requires)
	for i := range out {
		if out[i].Path == path {
			out[i].Version = version
		}
	}
	return out
}

// TestModuleRequiresOnlyApprovedModules replaces TestModuleRequiresNoOtherModules.
// The require list of go.mod must equal the approved set by path and version
// (SR-D1, SR-D2 check (a)).
func TestModuleRequiresOnlyApprovedModules(t *testing.T) {
	root, err := moduleRoot(".")
	if err != nil {
		t.Fatal(err)
	}
	requires, err := requiresOf(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(requires) == 0 {
		t.Fatal("go mod edit -json reported no requirements; the check would pass vacuously")
	}
	if violations := requireViolations(requires, approvedModules); len(violations) > 0 {
		t.Fatalf("go.mod differs from the approved set of ADR 0002 §3.1:\n%s", strings.Join(violations, "\n"))
	}
}

// TestModulePackagesComeFromApprovedModules is check (b) of SR-D2. Every package
// in the build graph of the whole module must come from the main module, the
// standard library or an approved module. go list runs from the module root, so
// ./... covers the whole module and not only internal/rules.
func TestModulePackagesComeFromApprovedModules(t *testing.T) {
	root, err := moduleRoot(".")
	if err != nil {
		t.Fatal(err)
	}
	mod, err := modulePath(root)
	if err != nil {
		t.Fatal(err)
	}
	pkgs, err := listPackageSources(root)
	if err != nil {
		t.Fatal(err)
	}
	// The check is not vacuous if go list reported these packages.
	for _, want := range []string{mod + "/internal/rules", mod + "/internal/store", driverPath} {
		found := false
		for _, pkg := range pkgs {
			found = found || pkg.importPath == want
		}
		if !found {
			t.Fatalf("go list from the module root did not report %s (%d packages listed); the check would pass vacuously", want, len(pkgs))
		}
	}
	if violations := sourceViolations(pkgs, mod, approvedModules); len(violations) > 0 {
		t.Fatalf("packages from modules that are not approved:\n%s", strings.Join(violations, "\n"))
	}
}

// TestOnlyStoreImportsTheDriver is the driver-import check (SR-D4) on the real
// module. go list runs from the module root.
func TestOnlyStoreImportsTheDriver(t *testing.T) {
	root, err := moduleRoot(".")
	if err != nil {
		t.Fatal(err)
	}
	mod, err := modulePath(root)
	if err != nil {
		t.Fatal(err)
	}
	pkgs, err := listPackages(root)
	if err != nil {
		t.Fatal(err)
	}
	storePath := mod + "/internal/store"
	storeImportsDriver := false
	for _, pkg := range pkgs {
		if pkg.importPath == storePath && slices.Contains(pkg.imports, driverPath) {
			storeImportsDriver = true
		}
	}
	if !storeImportsDriver {
		t.Fatalf("go list did not show %s importing %s; the check would pass vacuously", storePath, driverPath)
	}
	if violations := driverImportViolations(pkgs, driverPath, storePath); len(violations) > 0 {
		t.Fatalf("packages other than %s import the driver:\n%s", storePath, strings.Join(violations, "\n"))
	}
}

// TestRequireCheckFlagsEachFailurePath gives synthetic require lists to the
// comparison. It covers a module added, a module missing, an approved module at
// another version and a version bump of an indirect module. It runs offline.
func TestRequireCheckFlagsEachFailurePath(t *testing.T) {
	base := approvedRequires()
	cases := []struct {
		name     string
		requires []goModRequire
		want     int
	}{
		{"approved set", base, 0},
		{"module added", append(slices.Clone(base), goModRequire{Path: "example.org/extra", Version: "v1.0.0"}), 1},
		{"module missing", withoutModule(base, "github.com/mattn/go-isatty"), 1},
		{"approved module at another version", withVersion(base, driverPath, "v1.65.0"), 1},
		{"version bump of an indirect module", withVersion(base, "modernc.org/libc", "v1.80.2"), 1},
		{"no requirements", nil, len(approvedModules)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := requireViolations(tc.requires, approvedModules); len(got) != tc.want {
				t.Fatalf("want %d violations, got %d: %q", tc.want, len(got), got)
			}
		})
	}
}

// TestSourceCheckFlagsUnlistedModule gives synthetic package rows to the source
// comparison. It runs offline.
func TestSourceCheckFlagsUnlistedModule(t *testing.T) {
	const mainMod = "example.test/mod"
	cases := []struct {
		name string
		pkg  packageSource
		want int
	}{
		{"main module package", packageSource{mainMod + "/internal/store", false, mainMod}, 0},
		{"standard package", packageSource{"database/sql", true, ""}, 0},
		{"approved module package", packageSource{"modernc.org/sqlite/lib", false, driverPath}, 0},
		{"unlisted module package", packageSource{"example.org/other", false, "example.org/other"}, 1},
		{"package without a module", packageSource{"example.org/stray", false, ""}, 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := sourceViolations([]packageSource{tc.pkg}, mainMod, approvedModules); len(got) != tc.want {
				t.Fatalf("package %+v: want %d violations, got %d: %q", tc.pkg, tc.want, len(got), got)
			}
		})
	}
}

// TestDriverCheckFlagsNonStoreImport gives synthetic package rows to the
// driver-import check. It runs offline.
func TestDriverCheckFlagsNonStoreImport(t *testing.T) {
	const mod = "example.test/mod"
	const store = mod + "/internal/store"
	cases := []struct {
		name string
		pkg  listedPackage
		want int
	}{
		{"store imports driver", listedPackage{store, []string{driverPath}}, 0},
		{"store imports driver package", listedPackage{store, []string{driverPath + "/lib"}}, 0},
		{"levelset imports driver", listedPackage{mod + "/internal/levelset", []string{driverPath}}, 1},
		{"command imports driver package", listedPackage{mod + "/cmd/levelcheck", []string{driverPath + "/lib"}}, 1},
		{"similar path is not the driver", listedPackage{mod + "/cmd/levelcheck", []string{"modernc.org/sqlitex"}}, 0},
		{"no driver import", listedPackage{mod + "/internal/rules", []string{"strings"}}, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := driverImportViolations([]listedPackage{tc.pkg}, driverPath, store); len(got) != tc.want {
				t.Fatalf("package %+v: want %d violations, got %d: %q", tc.pkg, tc.want, len(got), got)
			}
		})
	}
}

func TestDirectCheckFailsOnForbiddenImportInAnotherModule(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "go.mod"), "module example.test/probe\n\ngo 1.27\n")
	writeFile(t, filepath.Join(dir, "clock", "clock.go"), "package clock\n\nimport \"time\"\n\nvar Now = time.Now\n")
	writeFile(t, filepath.Join(dir, "pure", "pure.go"), "package pure\n\nimport \"strings\"\n\nvar Upper = strings.ToUpper\n")

	pkgs, err := listPackages(dir)
	if err != nil {
		t.Fatal(err)
	}
	violations := directViolations(pkgs, forbiddenDirectPatterns())
	if len(violations) != 1 || !strings.Contains(violations[0], "example.test/probe/clock imports time") {
		t.Fatalf("want exactly one violation for the clock package, got %q", violations)
	}
}

// moduleImportViolations returns one message for each import, by a package at
// or below <module>/internal/rules, of a package of the module that lies
// outside <module>/internal/rules. Paths are compared by whole segments, so
// <module>/internal/rulesx is outside. The messages follow the input order.
func moduleImportViolations(pkgs []listedPackage, module string) []string {
	within := func(path, root string) bool {
		return path == root || strings.HasPrefix(path, root+"/")
	}
	rulesRoot := module + "/internal/rules"
	var violations []string
	for _, pkg := range pkgs {
		if !within(pkg.importPath, rulesRoot) {
			continue
		}
		for _, imp := range pkg.imports {
			if within(imp, module) && !within(imp, rulesRoot) {
				violations = append(violations, fmt.Sprintf("%s imports %s", pkg.importPath, imp))
			}
		}
	}
	return violations
}

func TestRulesPackagesImportNoOtherModulePackages(t *testing.T) {
	pkgs, err := listPackages(".")
	if err != nil {
		t.Fatal(err)
	}
	mod, err := modulePath(".")
	if err != nil {
		t.Fatal(err)
	}
	if !hasPackage(pkgs, "/internal/rules") {
		t.Fatalf("go list did not report the rules package (%d packages listed); the check would pass vacuously", len(pkgs))
	}
	if violations := moduleImportViolations(pkgs, mod); len(violations) > 0 {
		t.Fatalf("rules packages import other packages of the module:\n%s", strings.Join(violations, "\n"))
	}
}

func TestSyntheticRulesImportsAreFlagged(t *testing.T) {
	const mod = "example.test/mod"
	cases := []struct {
		name string
		pkg  listedPackage
		want int
	}{
		{"rules imports store", listedPackage{mod + "/internal/rules", []string{mod + "/internal/store"}}, 1},
		{"rules imports rulesx", listedPackage{mod + "/internal/rules", []string{mod + "/internal/rulesx"}}, 1},
		{"rules imports rules subpackage", listedPackage{mod + "/internal/rules", []string{mod + "/internal/rules/sub"}}, 0},
		{"non-rules package imports store", listedPackage{mod + "/internal/levelset", []string{mod + "/internal/store"}}, 0},
		{"rules imports standard package", listedPackage{mod + "/internal/rules", []string{"strings"}}, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := moduleImportViolations([]listedPackage{tc.pkg}, mod)
			if len(got) != tc.want {
				t.Fatalf("package %+v: want %d violations, got %q", tc.pkg, tc.want, got)
			}
		})
	}
}

func TestSyntheticRulesImportOfStoreInTemporaryModule(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "go.mod"), "module example.test/probe\n\ngo 1.27\n")
	writeFile(t, filepath.Join(dir, "internal", "store", "store.go"), "package store\n")
	writeFile(t, filepath.Join(dir, "internal", "rules", "rules.go"), "package rules\n\nimport _ \"example.test/probe/internal/store\"\n")

	pkgs, err := listPackages(dir)
	if err != nil {
		t.Fatal(err)
	}
	violations := moduleImportViolations(pkgs, "example.test/probe")
	if len(violations) != 1 || !strings.Contains(violations[0], "example.test/probe/internal/rules imports example.test/probe/internal/store") {
		t.Fatalf("want exactly one violation for the rules package, got %q", violations)
	}
}
