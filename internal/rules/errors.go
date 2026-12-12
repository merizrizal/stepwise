package rules

import (
	"fmt"
	"strings"
)

// ErrorCode names the kind of a problem found in a document. The values are
// stable strings, so callers can compare them and report them.
type ErrorCode string

const (
	// CodeMalformedJSON reports input that is not one well-formed JSON value.
	// It also covers empty input and input that is not valid UTF-8.
	CodeMalformedJSON ErrorCode = "malformed_json"

	// CodeTrailingData reports data that follows the top-level JSON value.
	CodeTrailingData ErrorCode = "trailing_data"

	// CodeMissing reports a required member that is absent.
	CodeMissing ErrorCode = "missing"

	// CodeNull reports a null where a value is required.
	CodeNull ErrorCode = "null"

	// CodeWrongType reports a value whose JSON type is not the one required.
	CodeWrongType ErrorCode = "wrong_type"

	// CodeInvalidValue reports a value of the right type that is outside the
	// allowed set or range.
	CodeInvalidValue ErrorCode = "invalid_value"

	// CodeUnexpectedMember reports a member name that is not allowed at its
	// place. Names that differ from an allowed name only in case are unexpected.
	CodeUnexpectedMember ErrorCode = "unexpected_member"

	// CodeDuplicateMember reports a member name that appears more than once in
	// the same object.
	CodeDuplicateMember ErrorCode = "duplicate_member"

	// CodeTooDeep reports a repeat block nested deeper than the allowed depth.
	CodeTooDeep ErrorCode = "too_deep"
)

// ValidationError is one problem found while reading a document. Path locates
// the problem in the form blocks[1].body[0].type. An empty path names the
// whole document.
type ValidationError struct {
	Code    ErrorCode
	Path    string
	Message string
}

// Error returns the problem as one line of text.
func (e ValidationError) Error() string {
	if e.Path == "" {
		return fmt.Sprintf("%s: %s", e.Code, e.Message)
	}
	return fmt.Sprintf("%s: %s: %s", e.Path, e.Code, e.Message)
}

// ValidationErrors is the list of every problem found in one document. The
// list is in the order the problems were found: document order, with a fixed
// check order inside each object. Reading the same bytes always gives the
// same list.
type ValidationErrors []ValidationError

// Error joins the problems into one line of text, separated by "; ".
func (errs ValidationErrors) Error() string {
	parts := make([]string, 0, len(errs))
	for _, e := range errs {
		parts = append(parts, e.Error())
	}
	return strings.Join(parts, "; ")
}

// joinPath appends a member name to a path.
func joinPath(path, name string) string {
	if path == "" {
		return name
	}
	return path + "." + name
}

// indexPath appends an array index to a path.
func indexPath(path string, index int) string {
	return fmt.Sprintf("%s[%d]", path, index)
}
