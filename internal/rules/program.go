package rules

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strconv"
	"unicode/utf8"
)

// BlockType names the kind of a block in a program.
type BlockType string

const (
	BlockMove      BlockType = "move"
	BlockTurnLeft  BlockType = "turn_left"
	BlockTurnRight BlockType = "turn_right"
	BlockRepeat    BlockType = "repeat"
)

const (
	// minRepeatCount and maxRepeatCount bound the count of a repeat block.
	minRepeatCount = 2
	maxRepeatCount = 9

	// maxRepeatDepth is the deepest allowed nesting of repeat blocks. A repeat
	// inside a repeat is allowed. A repeat inside that repeat is deeper than
	// this and is rejected.
	maxRepeatDepth = 2
)

// Block is one block of a program. Count and Body are used only by a repeat
// block.
type Block struct {
	Type  BlockType
	Count int
	Body  []Block
}

// Program is a parsed program: its top-level blocks, in order.
type Program struct {
	Blocks []Block
}

// ParseProgram reads a program from JSON. A document with any problem yields
// the zero Program and a ValidationErrors value that lists every problem
// found. A document with no problem yields its program and a nil error.
//
// Member names are matched exactly, with no case folding. A duplicated member
// is rejected at the path of its second occurrence; the first occurrence is
// the one that is checked. A repeat block nested deeper than the allowed depth
// is reported once, and its members are not interpreted.
func ParseProgram(data []byte) (Program, error) {
	r := &programReader{}
	program := r.readDocument(data)
	if len(r.errs) > 0 {
		return Program{}, r.errs
	}
	return program, nil
}

// programReader collects the problems found while reading one document.
type programReader struct {
	errs ValidationErrors
}

// add records one problem.
func (r *programReader) add(code ErrorCode, path, message string) {
	r.errs = append(r.errs, ValidationError{Code: code, Path: path, Message: message})
}

// typeError records a value whose JSON type is not the one required. A null
// has its own code.
func (r *programReader) typeError(path string, raw json.RawMessage, want string) {
	if kindOf(raw) == kindNull {
		r.add(CodeNull, path, "must not be null")
		return
	}
	r.add(CodeWrongType, path, "must be "+want)
}

// readDocument reads the whole document. Input that is not valid UTF-8, empty,
// or not well-formed JSON stops at once. The syntax of the whole document is
// checked before any member is read, so a syntax error anywhere in the
// document, including deep inside a block body, is reported here as a
// document-level error.
func (r *programReader) readDocument(data []byte) Program {
	if !utf8.Valid(data) {
		r.add(CodeMalformedJSON, "", "input is not valid UTF-8")
		return Program{}
	}
	if isBlankJSON(data) {
		r.add(CodeMalformedJSON, "", "input is empty")
		return Program{}
	}
	if !json.Valid(data) {
		if end, ok := firstValueEnd(data); ok && !isBlankJSON(data[end:]) {
			r.add(CodeTrailingData, "", "unexpected data after the top-level value")
		} else {
			r.add(CodeMalformedJSON, "", "malformed JSON")
		}
		return Program{}
	}
	if kindOf(data) != kindObject {
		r.add(CodeWrongType, "", "top-level value must be an object")
		return Program{}
	}
	members, err := readMembers(data)
	if err != nil {
		r.add(CodeMalformedJSON, "", "malformed JSON")
		return Program{}
	}
	first := r.checkNames("", members, []string{"blocks"})
	value, found := first["blocks"]
	if !found {
		r.add(CodeMissing, "blocks", "required member is missing")
		return Program{}
	}
	blocks, ok := r.readBlockList(value, "blocks", 0)
	if !ok {
		return Program{}
	}
	return Program{Blocks: blocks}
}

// readBlockList reads the value of a blocks member or a body member. nesting is
// the number of repeat blocks that enclose the list. Elements are read in order.
func (r *programReader) readBlockList(raw json.RawMessage, path string, nesting int) ([]Block, bool) {
	if kindOf(raw) != kindArray {
		r.typeError(path, raw, "an array")
		return nil, false
	}
	elements, err := splitArray(raw)
	if err != nil {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return nil, false
	}
	blocks := make([]Block, 0, len(elements))
	ok := true
	for i, element := range elements {
		block, blockOK := r.readBlock(element, indexPath(path, i), nesting)
		if !blockOK {
			ok = false
			continue
		}
		blocks = append(blocks, block)
	}
	return blocks, ok
}

// readBlock reads one block. nesting is the number of repeat blocks that
// enclose it. A repeat block at the depth limit is reported once. Its members
// are not interpreted, so no error can come from inside its body.
func (r *programReader) readBlock(raw json.RawMessage, path string, nesting int) (Block, bool) {
	if kindOf(raw) != kindObject {
		r.typeError(path, raw, "a block object")
		return Block{}, false
	}
	members, err := readMembers(raw)
	if err != nil {
		r.add(CodeMalformedJSON, path, "malformed JSON")
		return Block{}, false
	}
	if nesting >= maxRepeatDepth && isRepeatMember(members) {
		r.add(CodeTooDeep, path, fmt.Sprintf("a repeat may nest at most %d levels deep", maxRepeatDepth))
		return Block{}, false
	}
	typ, typeOK := r.readBlockType(path, members)
	first := r.checkNames(path, members, blockMemberNames(typ, typeOK))
	if !typeOK {
		return Block{}, false
	}
	if typ != BlockRepeat {
		return Block{Type: typ}, true
	}
	count, countOK := r.readRepeatCount(path, first)
	body, bodyOK := r.readRepeatBody(path, first, nesting)
	return Block{Type: typ, Count: count, Body: body}, countOK && bodyOK
}

// readBlockType checks the type member, which every block requires. The first
// occurrence is used. A repeated member is reported by checkNames.
func (r *programReader) readBlockType(path string, members []rawMember) (BlockType, bool) {
	typePath := joinPath(path, "type")
	raw, found := firstMemberValue(members, "type")
	if !found {
		r.add(CodeMissing, typePath, "required member is missing")
		return "", false
	}
	if kindOf(raw) != kindString {
		r.typeError(typePath, raw, "a string")
		return "", false
	}
	var name string
	if err := json.Unmarshal(raw, &name); err != nil {
		r.add(CodeMalformedJSON, typePath, "malformed JSON")
		return "", false
	}
	typ, ok := blockTypeNamed(name)
	if !ok {
		r.add(CodeInvalidValue, typePath, fmt.Sprintf("unknown block type %q", name))
		return "", false
	}
	return typ, true
}

// blockTypeNamed returns the block type whose name matches exactly.
func blockTypeNamed(name string) (BlockType, bool) {
	switch typ := BlockType(name); typ {
	case BlockMove, BlockTurnLeft, BlockTurnRight, BlockRepeat:
		return typ, true
	}
	return "", false
}

// blockMemberNames lists the member names a block may have. The count and body
// members are allowed only on a repeat block.
func blockMemberNames(typ BlockType, typeOK bool) []string {
	if typeOK && typ == BlockRepeat {
		return []string{"type", "count", "body"}
	}
	return []string{"type"}
}

// isRepeatMember reports whether the first type member names a repeat block. It
// interprets no other member.
func isRepeatMember(members []rawMember) bool {
	raw, found := firstMemberValue(members, "type")
	if !found || kindOf(raw) != kindString {
		return false
	}
	var name string
	if err := json.Unmarshal(raw, &name); err != nil {
		return false
	}
	return name == string(BlockRepeat)
}

// readRepeatCount checks the count member of a repeat block. It must be an
// integer literal from minRepeatCount to maxRepeatCount.
func (r *programReader) readRepeatCount(path string, first map[string]json.RawMessage) (int, bool) {
	countPath := joinPath(path, "count")
	raw, found := first["count"]
	if !found {
		r.add(CodeMissing, countPath, "required on a repeat block")
		return 0, false
	}
	if kindOf(raw) != kindNumber {
		r.typeError(countPath, raw, fmt.Sprintf("an integer from %d to %d", minRepeatCount, maxRepeatCount))
		return 0, false
	}
	// ParseInt accepts only integer literals, so forms such as 2.5, 3.0 and 2e0
	// are rejected here. An out-of-range value is rejected without overflow.
	count, err := strconv.ParseInt(string(trimJSONSpace(raw)), 10, 64)
	if err != nil || count < minRepeatCount || count > maxRepeatCount {
		r.add(CodeInvalidValue, countPath, fmt.Sprintf("must be an integer from %d to %d", minRepeatCount, maxRepeatCount))
		return 0, false
	}
	return int(count), true
}

// readRepeatBody checks the body member of a repeat block and reads its blocks
// one level deeper. The body may be empty.
func (r *programReader) readRepeatBody(path string, first map[string]json.RawMessage, nesting int) ([]Block, bool) {
	bodyPath := joinPath(path, "body")
	raw, found := first["body"]
	if !found {
		r.add(CodeMissing, bodyPath, "required on a repeat block")
		return nil, false
	}
	return r.readBlockList(raw, bodyPath, nesting+1)
}

// checkNames reports each member whose name is not in names, and each repeated
// occurrence of a name in names. Members are visited in document order. The map
// it returns is used only for lookup. It holds the first value of each allowed
// name that is present.
func (r *programReader) checkNames(path string, members []rawMember, names []string) map[string]json.RawMessage {
	allowed := make(map[string]bool, len(names))
	for _, name := range names {
		allowed[name] = true
	}
	first := make(map[string]json.RawMessage, len(names))
	for _, m := range members {
		memberPath := joinPath(path, m.name)
		if !allowed[m.name] {
			r.add(CodeUnexpectedMember, memberPath, fmt.Sprintf("member %q is not allowed here", m.name))
			continue
		}
		if _, seen := first[m.name]; seen {
			r.add(CodeDuplicateMember, memberPath, fmt.Sprintf("member %q appears more than once", m.name))
			continue
		}
		first[m.name] = m.value
	}
	return first
}

// jsonKind is the JSON type of one value.
type jsonKind int

const (
	kindInvalid jsonKind = iota
	kindNull
	kindBool
	kindNumber
	kindString
	kindArray
	kindObject
)

// kindOf returns the JSON type of the value in raw. The value must be valid
// JSON. Surrounding whitespace is ignored.
func kindOf(raw []byte) jsonKind {
	trimmed := trimJSONSpace(raw)
	if len(trimmed) == 0 {
		return kindInvalid
	}
	switch trimmed[0] {
	case '{':
		return kindObject
	case '[':
		return kindArray
	case '"':
		return kindString
	case 't', 'f':
		return kindBool
	case 'n':
		return kindNull
	default:
		return kindNumber
	}
}

// trimJSONSpace removes the four whitespace bytes that JSON allows between
// tokens.
func trimJSONSpace(raw []byte) []byte {
	return bytes.Trim(raw, " \t\r\n")
}

// isBlankJSON reports whether raw holds only JSON whitespace.
func isBlankJSON(raw []byte) bool {
	return len(trimJSONSpace(raw)) == 0
}

// firstValueEnd returns the offset just past the first JSON value in data. It
// reports false when that value is not well-formed.
func firstValueEnd(data []byte) (int, bool) {
	dec := json.NewDecoder(bytes.NewReader(data))
	var value json.RawMessage
	if err := dec.Decode(&value); err != nil {
		return 0, false
	}
	return int(dec.InputOffset()), true
}

// rawMember is one name and value of a JSON object, in document order. The
// value is kept as raw bytes and is interpreted only when a caller asks.
type rawMember struct {
	name  string
	value json.RawMessage
}

// readMembers returns the members of the JSON object in raw, in document order.
// raw must be one valid JSON object.
func readMembers(raw []byte) ([]rawMember, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := expectDelim(dec, '{'); err != nil {
		return nil, err
	}
	var members []rawMember
	for dec.More() {
		token, err := dec.Token()
		if err != nil {
			return nil, err
		}
		name, ok := token.(string)
		if !ok {
			return nil, fmt.Errorf("object member name is not a string")
		}
		var value json.RawMessage
		if err := dec.Decode(&value); err != nil {
			return nil, err
		}
		members = append(members, rawMember{name: name, value: value})
	}
	if err := expectDelim(dec, '}'); err != nil {
		return nil, err
	}
	return members, nil
}

// splitArray returns the elements of the JSON array in raw, in order. raw must
// be one valid JSON array.
func splitArray(raw []byte) ([]json.RawMessage, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := expectDelim(dec, '['); err != nil {
		return nil, err
	}
	elements := []json.RawMessage{}
	for dec.More() {
		var element json.RawMessage
		if err := dec.Decode(&element); err != nil {
			return nil, err
		}
		elements = append(elements, element)
	}
	if err := expectDelim(dec, ']'); err != nil {
		return nil, err
	}
	return elements, nil
}

// expectDelim reads the next token and reports an error unless it is want.
func expectDelim(dec *json.Decoder, want json.Delim) error {
	token, err := dec.Token()
	if err != nil {
		return err
	}
	if delim, ok := token.(json.Delim); !ok || delim != want {
		return fmt.Errorf("expected %q in JSON input", want)
	}
	return nil
}

// firstMemberValue returns the value of the first member called name.
func firstMemberValue(members []rawMember, name string) (json.RawMessage, bool) {
	for _, m := range members {
		if m.name == name {
			return m.value, true
		}
	}
	return nil, false
}
