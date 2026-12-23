package limit

import (
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// sourceRules is the import path below the module of the package whose values
// handlers must not build by hand, and sourceForbidden lists the types. A handler
// obtains a program only from the parser and a level only from store reads
// (HR-D6).
const sourceRules = "internal/rules"

var sourceForbidden = []string{"Program", "Level"}

// sourceChecked lists the module directories whose Go files are searched. A
// directory that does not exist yet contributes no files.
var sourceChecked = []string{"internal/api", "cmd/stepwiseserver"}

// sourceFile is one Go file: its path relative to the module root, with forward
// slashes, and its content.
type sourceFile struct {
	path    string
	content string
}

// sourceFindings returns one message for each way in which a non-test file
// builds a forbidden value: a composite literal, also one that is an element of
// another literal and names no type, and a call of new. A declaration that gives
// a forbidden type, or a list or map of it, a second name is a finding too,
// because a literal of that name would not be recognised. A file that cannot be
// parsed is a finding. Test files are ignored, and the build constraints of a
// file are not looked at.
//
// The search is by syntax. It does not follow a variable that is declared with a
// forbidden type and filled in later, nor a forbidden type that is the argument
// of a generic type, such as list[rules.Level]{{}}.
func sourceFindings(files []sourceFile) []string {
	var out []string
	for _, f := range files {
		if strings.HasSuffix(f.path, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), f.path, f.content, parser.SkipObjectResolution)
		if err != nil {
			out = append(out, fmt.Sprintf("%s cannot be parsed: %v", f.path, err))
			continue
		}
		for _, what := range sourceBuilds(parsed) {
			out = append(out, fmt.Sprintf("%s contains %s", f.path, what))
		}
	}
	return out
}

// sourceBuilds returns what file contains of the forms that sourceFindings
// describes, each once and in the order of the source.
func sourceBuilds(file *ast.File) []string {
	names, dot := sourceRulesNames(file)

	// forbidden returns the forbidden type that expr names, or "". A pointer
	// counts as the type it points to.
	forbidden := func(expr ast.Expr) string {
		for {
			switch e := expr.(type) {
			case *ast.ParenExpr:
				expr = e.X
				continue
			case *ast.StarExpr:
				expr = e.X
				continue
			case *ast.SelectorExpr:
				if x, ok := e.X.(*ast.Ident); ok && names[x.Name] && slices.Contains(sourceForbidden, e.Sel.Name) {
					return "rules." + e.Sel.Name
				}
			case *ast.Ident:
				if dot && slices.Contains(sourceForbidden, e.Name) {
					return "rules." + e.Name
				}
			}
			return ""
		}
	}

	// contained returns the forbidden types that typ is, or that its elements are
	// at any depth of lists, maps and pointers.
	var contained func(typ ast.Expr) []string
	contained = func(typ ast.Expr) []string {
		if name := forbidden(typ); name != "" {
			return []string{name}
		}
		switch typ := typ.(type) {
		case *ast.ParenExpr:
			return contained(typ.X)
		case *ast.StarExpr:
			return contained(typ.X)
		case *ast.ArrayType:
			return contained(typ.Elt)
		case *ast.MapType:
			return append(contained(typ.Key), contained(typ.Value)...)
		}
		return nil
	}

	var out []string
	add := func(what string) {
		if !slices.Contains(out, what) {
			out = append(out, what)
		}
	}
	// literal looks at a composite literal of type typ, and at the elements of it
	// that leave their type out.
	var literal func(lit *ast.CompositeLit, typ ast.Expr)
	literal = func(lit *ast.CompositeLit, typ ast.Expr) {
		if name := forbidden(typ); name != "" {
			add(name + "{")
		}
		var key, value ast.Expr
		switch typ := typ.(type) {
		case *ast.ArrayType:
			value = typ.Elt
		case *ast.MapType:
			key, value = typ.Key, typ.Value
		}
		elided := func(element, typ ast.Expr) {
			if inner, ok := element.(*ast.CompositeLit); ok && inner.Type == nil && typ != nil {
				literal(inner, typ)
			}
		}
		for _, element := range lit.Elts {
			if pair, ok := element.(*ast.KeyValueExpr); ok {
				elided(pair.Key, key)
				element = pair.Value
			}
			elided(element, value)
		}
	}
	ast.Inspect(file, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.CompositeLit:
			if n.Type != nil {
				literal(n, n.Type)
			}
		case *ast.CallExpr:
			if fun, ok := ast.Unparen(n.Fun).(*ast.Ident); ok && fun.Name == "new" && len(n.Args) == 1 {
				if name := forbidden(n.Args[0]); name != "" {
					add("new(" + name + ")")
				}
			}
		case *ast.TypeSpec:
			for _, name := range contained(n.Type) {
				add("a second name for " + name)
			}
		}
		return true
	})
	return out
}

// sourceRulesNames returns the names by which file refers to the rules package,
// and whether it imports the package into its own scope. The plain name rules
// always counts, which errs on the side of flagging.
func sourceRulesNames(file *ast.File) (names map[string]bool, dot bool) {
	names = map[string]bool{"rules": true}
	for _, spec := range file.Imports {
		path, err := strconv.Unquote(spec.Path.Value)
		if err != nil || spec.Name == nil || (path != sourceRules && !strings.HasSuffix(path, "/"+sourceRules)) {
			continue
		}
		if spec.Name.Name == "." {
			dot = true
		}
		names[spec.Name.Name] = true
	}
	return names, dot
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
// forbidden value is flagged, whatever the name of the import and the form that
// builds it, while calls to the parser, struct names that only share a prefix,
// other packages, and type references without a literal are not.
func TestSourceSyntheticFilesAreFlagged(t *testing.T) {
	const aliased = "package api\n\nimport r2 \"example.test/mod/internal/rules\"\n\n"
	const dotted = "package api\n\nimport . \"example.test/mod/internal/rules\"\n\n"
	const other = "package api\n\nimport r2 \"example.test/mod/internal/ruleset\"\n\n"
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
		{"literal of an aliased import", aliased + "var _ = r2.Program{}\n", 1},
		{"literal of a dot import", dotted + "var _ = Level{}\n", 1},
		{"literal split by a comment", "package api\n\nvar _ = rules. /* x */ Level /* y */ {}\n", 1},
		{"new", "package api\n\nvar _ = new(rules.Level)\n", 1},
		{"new of an aliased import", aliased + "var _ = new((r2.Program))\n", 1},
		{"elements without a type", "package api\n\nvar _ = []rules.Level{{}, {}}\n", 1},
		{"pointer elements without a type", aliased + "var _ = map[string][]*r2.Program{\"a\": {{}}}\n", 1},
		{"second name of the type", aliased + "type level = r2.Level\n\nvar _ = level{}\n", 1},
		{"named list with elements without a type", "package api\n\ntype list []rules.Level\n\nvar _ = list{{}}\n", 1},
		{"named map of lists of pointers", aliased + "type m map[string][]*r2.Program\n\nvar _ = m{\"a\": {{}}}\n", 1},
		{"named list of an own type", "package api\n\ntype Level struct{}\n\ntype list []Level\n\nvar _ = list{{}}\n", 0},
		{"file for another system", "//go:build windows\n\n" + aliased + "var _ = r2.Program{}\n", 1},
		{"parser call of an aliased import", aliased + "var _, _ = r2.ParseProgram(nil)\n", 0},
		{"empty list of levels", "package api\n\nvar _ = []rules.Level{}\n", 0},
		{"same type name of another package", other + "var _ = r2.Program{}\n", 0},
		{"own type of the same name", "package api\n\ntype Level struct{}\n\nvar _ = Level{}\n", 0},
		{"literal in a comment or a string", "package api\n\n// rules.Program{}\nvar _ = \"rules.Level{}\"\n", 0},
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
