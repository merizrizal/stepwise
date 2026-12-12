package rules

import (
	"encoding/json"
	"errors"
	"strconv"
	"unicode/utf8"
)

// Level is a level document, read with every value as written. Reading a level
// does not check it against the level rules.
type Level struct {
	SchemaVersion  int
	ID             string
	Version        int
	Pathway        string
	Grid           Grid
	Walls          []Cell
	Start          Start
	Goal           Cell
	AllowedBlocks  []string
	NestingAllowed bool
	MaxBlocks      int

	// StarTarget is nil when the document has no star_target member.
	StarTarget *int

	// Solution is the solution program, read by ParseProgram.
	Solution Program
}

// Grid is the size of a level grid, in cells.
type Grid struct {
	Width, Height int
}

// Cell is a position on a grid, as written.
type Cell struct {
	X, Y int
}

// Start is the cell where a program starts and the direction it faces.
type Start struct {
	X, Y      int
	Direction string
}

// ParseLevelDocument reads a level from JSON. It checks the structure of the
// document only. It does not check the level rules, so a level returned without
// an error is not yet known to be a valid level.
//
// The structure is checked at every depth. Malformed JSON, trailing data,
// unknown members, missing required members, values of the wrong JSON type and
// numbers that are not integers are reported. Member names are matched exactly,
// with no case folding. A duplicated member is rejected at the path of its
// second occurrence, and the first occurrence is the one that is checked. The
// star_target member may be absent; every other member is required. The
// solution is read by ParseProgram, and its problems are reported under the
// solution path.
//
// A document with any problem yields the zero Level and a ValidationErrors value
// that lists every problem found, in a fixed order. A document with no problem
// yields its Level and a nil error.
func ParseLevelDocument(data []byte) (Level, error) {
	level, problems, _ := readLevel(data)
	if len(problems) > 0 {
		return Level{}, problems
	}
	return level, nil
}

// readLevel reads a level document. It returns the level as written, every structural
// problem found, and whether the members were read. The members are read only when
// the document is one well-formed JSON object. Otherwise the level is the zero Level
// and the problems describe the whole document.
func readLevel(data []byte) (Level, ValidationErrors, bool) {
	r := &levelReader{}
	level, read := r.readLevelDocument(data)
	return level, r.errs, read
}

// levelReader reads one level document. It collects problems in the same way as
// the program reader, and it uses that reader's helpers.
type levelReader struct {
	programReader
}

// levelMemberNames lists the members a level object may have, in the order in
// which they are read. Every member is required except star_target.
func levelMemberNames() []string {
	return []string{
		"schema_version", "id", "version", "pathway", "grid", "walls", "start",
		"goal", "allowed_blocks", "nesting_allowed", "max_blocks", "star_target",
		"solution",
	}
}

// readLevelDocument reads the whole document. The document-level checks are the
// same as those of ParseProgram. The second result is false when the document is not
// one well-formed JSON object, in which case no member is read.
func (r *levelReader) readLevelDocument(data []byte) (Level, bool) {
	if !utf8.Valid(data) {
		r.add(CodeMalformedJSON, "", "input is not valid UTF-8")
		return Level{}, false
	}
	if isBlankJSON(data) {
		r.add(CodeMalformedJSON, "", "input is empty")
		return Level{}, false
	}
	if !json.Valid(data) {
		if end, ok := firstValueEnd(data); ok && !isBlankJSON(data[end:]) {
			r.add(CodeTrailingData, "", "unexpected data after the top-level value")
		} else {
			r.add(CodeMalformedJSON, "", "malformed JSON")
		}
		return Level{}, false
	}
	if kindOf(data) != kindObject {
		r.add(CodeWrongType, "", "top-level value must be an object")
		return Level{}, false
	}
	members, err := readMembers(data)
	if err != nil {
		r.add(CodeMalformedJSON, "", "malformed JSON")
		return Level{}, false
	}
	return r.readLevelMembers(members), true
}

// readLevelMembers reads the members of the top-level object. Unknown and
// duplicated members are reported first, in document order. Each required member
// is then read in the order of levelMemberNames.
func (r *levelReader) readLevelMembers(members []rawMember) Level {
	first := r.checkNames("", members, levelMemberNames())
	var level Level
	level.SchemaVersion, _ = readRequired(r, first, "", "schema_version", r.readInt)
	level.ID, _ = readRequired(r, first, "", "id", r.readString)
	level.Version, _ = readRequired(r, first, "", "version", r.readInt)
	level.Pathway, _ = readRequired(r, first, "", "pathway", r.readString)
	level.Grid, _ = readRequired(r, first, "", "grid", r.readGrid)
	level.Walls, _ = readRequired(r, first, "", "walls", r.readWalls)
	level.Start, _ = readRequired(r, first, "", "start", r.readStart)
	level.Goal, _ = readRequired(r, first, "", "goal", r.readCell)
	level.AllowedBlocks, _ = readRequired(r, first, "", "allowed_blocks", r.readAllowedBlocks)
	level.NestingAllowed, _ = readRequired(r, first, "", "nesting_allowed", r.readBool)
	level.MaxBlocks, _ = readRequired(r, first, "", "max_blocks", r.readInt)
	level.StarTarget = r.readStarTarget(first)
	level.Solution, _ = readRequired(r, first, "", "solution", r.readSolution)
	return level
}

// readRequired reads a required member of an object. An absent member is
// reported as missing at its path, and read is not called. Otherwise read gets
// the member's own path and its value.
func readRequired[T any](r *levelReader, first map[string]json.RawMessage, path, name string, read func(string, json.RawMessage) (T, bool)) (T, bool) {
	memberPath := joinPath(path, name)
	raw, found := first[name]
	if !found {
		r.add(CodeMissing, memberPath, "required member is missing")
		var zero T
		return zero, false
	}
	return read(memberPath, raw)
}

// readStarTarget reads the optional star_target member. An absent member gives
// nil. A present member gives a pointer to its value.
func (r *levelReader) readStarTarget(first map[string]json.RawMessage) *int {
	raw, found := first["star_target"]
	if !found {
		return nil
	}
	value, ok := r.readInt("star_target", raw)
	if !ok {
		return nil
	}
	return &value
}

// readInt reads an integer member. The value must be a JSON integer literal that
// fits in an int. The range is not checked here.
func (r *levelReader) readInt(path string, raw json.RawMessage) (int, bool) {
	if kindOf(raw) != kindNumber {
		r.typeError(path, raw, "an integer")
		return 0, false
	}
	value, err := strconv.Atoi(string(trimJSONSpace(raw)))
	if err != nil {
		r.add(CodeInvalidValue, path, "must be an integer that fits in an int")
		return 0, false
	}
	return value, true
}

// readString reads a string member. The value is not checked here.
func (r *levelReader) readString(path string, raw json.RawMessage) (string, bool) {
	if kindOf(raw) != kindString {
		r.typeError(path, raw, "a string")
		return "", false
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return "", false
	}
	return value, true
}

// readBool reads a boolean member. The value must be the literal true or false.
func (r *levelReader) readBool(path string, raw json.RawMessage) (bool, bool) {
	if kindOf(raw) != kindBool {
		r.typeError(path, raw, "true or false")
		return false, false
	}
	var value bool
	if err := json.Unmarshal(raw, &value); err != nil {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return false, false
	}
	return value, true
}

// objectMembers returns the members of a value that must be an object. A value
// of any other kind is reported once, at path, and its members are not read.
func (r *levelReader) objectMembers(path string, raw json.RawMessage) ([]rawMember, bool) {
	if kindOf(raw) != kindObject {
		r.typeError(path, raw, "an object")
		return nil, false
	}
	members, err := readMembers(raw)
	if err != nil {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return nil, false
	}
	return members, true
}

// arrayElements returns the elements of a value that must be an array. A value
// of any other kind is reported once, at path.
func (r *levelReader) arrayElements(path string, raw json.RawMessage) ([]json.RawMessage, bool) {
	if kindOf(raw) != kindArray {
		r.typeError(path, raw, "an array")
		return nil, false
	}
	elements, err := splitArray(raw)
	if err != nil {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return nil, false
	}
	return elements, true
}

// readGrid reads the grid object. Its width and height are both required.
func (r *levelReader) readGrid(path string, raw json.RawMessage) (Grid, bool) {
	members, ok := r.objectMembers(path, raw)
	if !ok {
		return Grid{}, false
	}
	first := r.checkNames(path, members, []string{"width", "height"})
	width, widthOK := readRequired(r, first, path, "width", r.readInt)
	height, heightOK := readRequired(r, first, path, "height", r.readInt)
	return Grid{Width: width, Height: height}, widthOK && heightOK
}

// readCell reads an object with integer members x and y. It is used for the goal
// and for each wall.
func (r *levelReader) readCell(path string, raw json.RawMessage) (Cell, bool) {
	members, ok := r.objectMembers(path, raw)
	if !ok {
		return Cell{}, false
	}
	first := r.checkNames(path, members, []string{"x", "y"})
	x, xOK := readRequired(r, first, path, "x", r.readInt)
	y, yOK := readRequired(r, first, path, "y", r.readInt)
	return Cell{X: x, Y: y}, xOK && yOK
}

// readStart reads the start object: integer members x and y, and a string member
// direction. All three are required.
func (r *levelReader) readStart(path string, raw json.RawMessage) (Start, bool) {
	members, ok := r.objectMembers(path, raw)
	if !ok {
		return Start{}, false
	}
	first := r.checkNames(path, members, []string{"x", "y", "direction"})
	x, xOK := readRequired(r, first, path, "x", r.readInt)
	y, yOK := readRequired(r, first, path, "y", r.readInt)
	direction, directionOK := readRequired(r, first, path, "direction", r.readString)
	return Start{X: x, Y: y, Direction: direction}, xOK && yOK && directionOK
}

// readWalls reads the walls array. An empty array is valid here. Each element is
// read in index order.
func (r *levelReader) readWalls(path string, raw json.RawMessage) ([]Cell, bool) {
	elements, ok := r.arrayElements(path, raw)
	if !ok {
		return nil, false
	}
	walls := make([]Cell, 0, len(elements))
	for i, element := range elements {
		cell, cellOK := r.readCell(indexPath(path, i), element)
		walls = append(walls, cell)
		ok = ok && cellOK
	}
	return walls, ok
}

// readAllowedBlocks reads the allowed_blocks array of strings. An empty array is
// valid here. Each element is read in index order.
func (r *levelReader) readAllowedBlocks(path string, raw json.RawMessage) ([]string, bool) {
	elements, ok := r.arrayElements(path, raw)
	if !ok {
		return nil, false
	}
	blocks := make([]string, 0, len(elements))
	for i, element := range elements {
		name, nameOK := r.readString(indexPath(path, i), element)
		blocks = append(blocks, name)
		ok = ok && nameOK
	}
	return blocks, ok
}

// readSolution reads the solution with ParseProgram. Each problem found there is
// reported again with the solution path in front of its own path.
func (r *levelReader) readSolution(path string, raw json.RawMessage) (Program, bool) {
	if kindOf(raw) != kindObject {
		r.typeError(path, raw, "an object")
		return Program{}, false
	}
	program, err := ParseProgram(raw)
	if err == nil {
		return program, true
	}
	var problems ValidationErrors
	if !errors.As(err, &problems) {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return Program{}, false
	}
	for _, problem := range problems {
		problem.Path = prefixPath(path, problem.Path)
		r.errs = append(r.errs, problem)
	}
	return Program{}, false
}

// prefixPath places a problem path inside the object at path. An empty problem
// path names the object itself.
func prefixPath(path, problemPath string) string {
	if problemPath == "" {
		return path
	}
	return joinPath(path, problemPath)
}
