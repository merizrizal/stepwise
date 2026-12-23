package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// decodeProfile is the destination of the test bodies that carry the language
// member.
type decodeProfile struct {
	Language string `json:"language"`
}

// decodeRun is the destination of a run body. Its program member is kept as a
// json.RawMessage, so the bytes reach the caller untouched.
type decodeRun struct {
	LevelID      string          `json:"level_id"`
	LevelVersion int             `json:"level_version"`
	Program      json.RawMessage `json:"program"`
}

var (
	decodeProfileRule = decodeRule{members: []string{"language"}}
	decodeProfileOpen = decodeRule{members: []string{"language"}, allowEmpty: true}
	decodeRunRule     = decodeRule{
		members:  []string{"level_id", "level_version", "program"},
		required: []string{"level_id", "level_version", "program"},
	}
)

// decodeRequest returns a POST request whose body is body. Each contentType
// argument adds one Content-Type header line; no argument means no header.
func decodeRequest(body string, contentType ...string) *http.Request {
	r := httptest.NewRequest(http.MethodPost, "/api/v1/players", strings.NewReader(body))
	for _, v := range contentType {
		r.Header.Add("Content-Type", v)
	}
	return r
}

// decodeUnknownLength returns a POST request whose body has unknown length, as
// a chunked body has. It asserts that ContentLength is -1, so the test proves
// what it claims.
func decodeUnknownLength(t *testing.T, body string, contentType ...string) *http.Request {
	t.Helper()
	r := httptest.NewRequest(http.MethodPost, "/api/v1/players", io.NopCloser(strings.NewReader(body)))
	if r.ContentLength != -1 {
		t.Fatalf("ContentLength %d, want -1 for a body of unknown length", r.ContentLength)
	}
	for _, v := range contentType {
		r.Header.Add("Content-Type", v)
	}
	return r
}

// decodeSizedBody returns valid JSON of exactly n bytes: a language member whose
// value is padded with letters.
func decodeSizedBody(t *testing.T, n int) string {
	t.Helper()
	const head, tail = `{"language":"`, `"}`
	if n < len(head)+len(tail) {
		t.Fatalf("size %d is too small", n)
	}
	body := head + strings.Repeat("a", n-len(head)-len(tail)) + tail
	if len(body) != n {
		t.Fatalf("body has %d bytes, want %d", len(body), n)
	}
	return body
}

// decodeCall runs decodeBody on r with a fresh recorder, as a handler would.
func decodeCall(r *http.Request, rule decodeRule, dst any) error {
	return decodeBody(httptest.NewRecorder(), r, rule, dst)
}

// decodeWantCode asserts that err maps to the envelope code want.
func decodeWantCode(t *testing.T, err error, want errorCode) {
	t.Helper()
	code, ok := decodeCode(err)
	if !ok || code != want {
		t.Fatalf("error %v maps to %q (mapped %v), want %q", err, code, ok, want)
	}
}

// decodeWantReason asserts that err is a decodeFailure with the reason want.
func decodeWantReason(t *testing.T, err error, want string) {
	t.Helper()
	var failure *decodeFailure
	if !errors.As(err, &failure) {
		t.Fatalf("error %v is not a decodeFailure", err)
	}
	if failure.reason != want {
		t.Fatalf("reason %q, want %q", failure.reason, want)
	}
}

func TestDecodeCapExactly16384BytesPasses(t *testing.T) {
	if decodeBodyCap != 16384 {
		t.Fatalf("decodeBodyCap is %d, want 16384", decodeBodyCap)
	}
	body := decodeSizedBody(t, decodeBodyCap)
	var got decodeProfile
	if err := decodeCall(decodeRequest(body, "application/json"), decodeProfileRule, &got); err != nil {
		t.Fatalf("a body of exactly %d bytes was refused: %v", decodeBodyCap, err)
	}
	if want := decodeBodyCap - len(`{"language":"`) - len(`"}`); len(got.Language) != want {
		t.Fatalf("language has %d bytes after decoding, want %d", len(got.Language), want)
	}
}

func TestDecodeCap16385BytesIsRequestTooLarge(t *testing.T) {
	body := decodeSizedBody(t, decodeBodyCap+1)
	var got decodeProfile
	err := decodeCall(decodeRequest(body, "application/json"), decodeProfileRule, &got)
	var tooLarge *http.MaxBytesError
	if !errors.As(err, &tooLarge) {
		t.Fatalf("error %v is not a *http.MaxBytesError", err)
	}
	if tooLarge.Limit != decodeBodyCap {
		t.Fatalf("limit %d, want %d", tooLarge.Limit, decodeBodyCap)
	}
	decodeWantCode(t, err, codeRequestTooLarge)
	if got.Language != "" {
		t.Fatalf("a refused body was decoded: language %q", got.Language)
	}
}

// Level 1 choice, tested: an unknown-length body over the cap is 413 even with
// a wrong Content-Type, because the cap is decided by reading before the media
// type is looked at.
func TestDecodeCapUnknownLengthOverCapIsRequestTooLargeBeforeContentType(t *testing.T) {
	body := decodeSizedBody(t, decodeBodyCap+1)
	var got decodeProfile
	err := decodeCall(decodeUnknownLength(t, body, "text/plain"), decodeProfileRule, &got)
	decodeWantCode(t, err, codeRequestTooLarge)
}

// Level 1 choice, tested: the decoder never answers from a declared
// Content-Length alone. A declared length above the cap is 413 when the body
// really is over the cap, before the media type is looked at. A declared length
// above the cap with a body within it is decided by the body.
func TestDecodeCapDeclaredLengthAboveCapIsDecidedByReading(t *testing.T) {
	over := decodeRequest(decodeSizedBody(t, decodeBodyCap+1), "text/plain")
	over.ContentLength = decodeBodyCap + 3616
	var got decodeProfile
	decodeWantCode(t, decodeCall(over, decodeProfileRule, &got), codeRequestTooLarge)

	within := decodeRequest(`{"language":"id"}`, "application/json")
	within.ContentLength = decodeBodyCap + 3616
	if err := decodeCall(within, decodeProfileRule, &got); err != nil {
		t.Fatalf("a body within the cap was refused on a declared length alone: %v", err)
	}
	if got.Language != "id" {
		t.Fatalf("language %q, want id", got.Language)
	}
}

// TestDecodeCodesUseTheEnvelopeConstants asserts that the typed results map to
// the envelope codes of errors.go, and that errorStatus gives each its status.
func TestDecodeCodesUseTheEnvelopeConstants(t *testing.T) {
	if code, ok := decodeCode(nil); ok || code != "" {
		t.Fatalf("decodeCode(nil) = %q, %v; want no code", code, ok)
	}
	if code, ok := decodeCode(io.EOF); ok || code != "" {
		t.Fatalf("decodeCode(io.EOF) = %q, %v; want no code", code, ok)
	}
	rows := []struct {
		name   string
		err    error
		code   errorCode
		status int
	}{
		{"request too large", &http.MaxBytesError{Limit: decodeBodyCap}, codeRequestTooLarge, http.StatusRequestEntityTooLarge},
		{"unsupported media type", &decodeFailure{code: codeUnsupportedMedia, reason: decodeReasonMedia}, codeUnsupportedMedia, http.StatusUnsupportedMediaType},
		{"invalid request", decodeInvalid(decodeReasonNotObject), codeInvalidRequest, http.StatusBadRequest},
	}
	for _, row := range rows {
		t.Run(row.name, func(t *testing.T) {
			decodeWantCode(t, row.err, row.code)
			if got := errorStatus[row.code]; got != row.status {
				t.Fatalf("status of %q is %d, want %d", row.code, got, row.status)
			}
		})
	}
}

func TestContentTypeTableWithBody(t *testing.T) {
	const body = `{"language":"id"}`
	cases := []struct {
		name    string
		headers []string
		accept  bool
	}{
		{"application/json", []string{"application/json"}, true},
		{"application/json with charset", []string{"application/json; charset=utf-8"}, true},
		{"media type in other case", []string{"Application/JSON; Charset=UTF-8"}, true},
		{"text/plain", []string{"text/plain"}, false},
		{"form encoded", []string{"application/x-www-form-urlencoded"}, false},
		{"missing", nil, false},
		{"empty value", []string{""}, false},
		{"malformed without slash", []string{"json"}, false},
		{"malformed parameter", []string{"application/json; charset"}, false},
		{"two header lines", []string{"application/json", "application/json"}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var got decodeProfile
			err := decodeCall(decodeRequest(body, tc.headers...), decodeProfileRule, &got)
			if !tc.accept {
				decodeWantCode(t, err, codeUnsupportedMedia)
				return
			}
			if err != nil {
				t.Fatalf("refused: %v", err)
			}
			if got.Language != "id" {
				t.Fatalf("language %q, want id", got.Language)
			}
		})
	}
}

func TestContentTypeNoBodyNeedsNoHeader(t *testing.T) {
	rows := []struct {
		name string
		r    *http.Request
	}{
		{"zero bytes without a header", decodeRequest("")},
		{"zero bytes with text/plain", decodeRequest("", "text/plain")},
		{"zero bytes of unknown length without a header", decodeUnknownLength(t, "")},
	}
	for _, row := range rows {
		t.Run(row.name, func(t *testing.T) {
			var got decodeProfile
			if err := decodeCall(row.r, decodeProfileOpen, &got); err != nil {
				t.Fatalf("a body with no bytes was refused: %v", err)
			}
		})
	}
}

// Presence is decided by reading (P3-PL-05 a): a body of unknown length has
// bytes, so it needs application/json like any other body.
func TestContentTypeUnknownLengthBodyNeedsJSON(t *testing.T) {
	const body = `{"language":"id"}`
	var got decodeProfile
	decodeWantCode(t, decodeCall(decodeUnknownLength(t, body, "text/plain"), decodeProfileRule, &got), codeUnsupportedMedia)
	decodeWantCode(t, decodeCall(decodeUnknownLength(t, body), decodeProfileRule, &got), codeUnsupportedMedia)
	if err := decodeCall(decodeUnknownLength(t, body, "application/json"), decodeProfileRule, &got); err != nil {
		t.Fatalf("application/json on a body of unknown length was refused: %v", err)
	}
	if got.Language != "id" {
		t.Fatalf("language %q, want id", got.Language)
	}
}

func TestStrictNegativesGiveInvalidRequest(t *testing.T) {
	cases := []struct {
		name   string
		rule   decodeRule
		dst    any
		body   string
		reason string
	}{
		{"unknown member", decodeProfileRule, &decodeProfile{}, `{"language":"id","extra":1}`, decodeReasonUnknown},
		{"unknown member before a trailing object", decodeProfileRule, &decodeProfile{}, `{"a":1} {}`, decodeReasonUnknown},
		{"trailing object after a valid object", decodeProfileRule, &decodeProfile{}, `{"language":"id"} {}`, decodeReasonTrailing},
		{"trailing bytes after a valid object", decodeProfileRule, &decodeProfile{}, `{"language":"id"}x`, decodeReasonTrailing},
		{"null", decodeProfileRule, &decodeProfile{}, `null`, decodeReasonNotObject},
		{"array", decodeProfileRule, &decodeProfile{}, `[]`, decodeReasonNotObject},
		{"string", decodeProfileRule, &decodeProfile{}, `"id"`, decodeReasonNotObject},
		{"number", decodeProfileRule, &decodeProfile{}, `42`, decodeReasonNotObject},
		{"missing required member", decodeRunRule, &decodeRun{}, `{"level_id":"level-1","level_version":1}`, decodeReasonMissing},
		{"wrong type", decodeProfileRule, &decodeProfile{}, `{"language":5}`, decodeReasonWrongType},
		{"wrong type in a run", decodeRunRule, &decodeRun{}, `{"level_id":"level-1","level_version":"1","program":[]}`, decodeReasonWrongType},
		{"null member value", decodeProfileRule, &decodeProfile{}, `{"language":null}`, decodeReasonWrongType},
		{"duplicate member", decodeProfileRule, &decodeProfile{}, `{"language":"id","language":"en"}`, decodeReasonDuplicate},
		{"member name in other case", decodeProfileRule, &decodeProfile{}, `{"Language":"id"}`, decodeReasonUnknown},
		{"duplicate in other case", decodeProfileRule, &decodeProfile{}, `{"language":"id","Language":"en"}`, decodeReasonUnknown},
		{"empty object not allowed", decodeProfileRule, &decodeProfile{}, `{}`, decodeReasonEmpty},
		{"empty body not allowed", decodeProfileRule, &decodeProfile{}, ``, decodeReasonNotObject},
		{"not well-formed", decodeProfileRule, &decodeProfile{}, `{"language":`, decodeReasonMalformed},
		{"trailing comma", decodeProfileRule, &decodeProfile{}, `{"language":"id",}`, decodeReasonMalformed},
		{"member without colon", decodeProfileRule, &decodeProfile{}, `{"language" "id"}`, decodeReasonMalformed},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := decodeCall(decodeRequest(tc.body, "application/json"), tc.rule, tc.dst)
			decodeWantCode(t, err, codeInvalidRequest)
			decodeWantReason(t, err, tc.reason)
		})
	}
}

// The standard decoder keeps the last of two equal names without an error, so
// the explicit walk is what rejects the body here (DA-12).
func TestStrictDuplicateMemberIsRejectedWhileStdlibKeepsLast(t *testing.T) {
	const body = `{"language":"id","language":"en"}`
	var std decodeProfile
	if err := json.Unmarshal([]byte(body), &std); err != nil {
		t.Fatalf("standard decoder refused the body: %v", err)
	}
	if std.Language != "en" {
		t.Fatalf("standard decoder kept %q, want the last value en", std.Language)
	}
	var got decodeProfile
	err := decodeCall(decodeRequest(body, "application/json"), decodeProfileRule, &got)
	decodeWantCode(t, err, codeInvalidRequest)
	decodeWantReason(t, err, decodeReasonDuplicate)
}

func TestDecodeEmptyBodyAndEmptyObjectOnlyWhereAllowed(t *testing.T) {
	var got decodeProfile
	if err := decodeCall(decodeRequest(""), decodeProfileOpen, &got); err != nil {
		t.Fatalf("an empty body was refused by a caller that allows it: %v", err)
	}
	if err := decodeCall(decodeRequest("{}", "application/json"), decodeProfileOpen, &got); err != nil {
		t.Fatalf("{} was refused by a caller that allows it: %v", err)
	}
	if got.Language != "" {
		t.Fatalf("an empty object decoded language %q, want the zero value", got.Language)
	}
	decodeWantReason(t, decodeCall(decodeRequest(""), decodeProfileRule, &got), decodeReasonNotObject)
	decodeWantReason(t, decodeCall(decodeRequest("{}", "application/json"), decodeProfileRule, &got), decodeReasonEmpty)

	requiredOpen := decodeRule{members: []string{"language"}, required: []string{"language"}, allowEmpty: true}
	decodeWantReason(t, decodeCall(decodeRequest(""), requiredOpen, &got), decodeReasonMissing)
	decodeWantReason(t, decodeCall(decodeRequest("{}", "application/json"), requiredOpen, &got), decodeReasonMissing)

	nilBody := decodeRequest("")
	nilBody.Body = nil
	if err := decodeCall(nilBody, decodeProfileOpen, &got); err != nil {
		t.Fatalf("a nil body was refused by a caller that allows an empty body: %v", err)
	}
	decodeWantReason(t, decodeCall(nilBody, decodeProfileRule, &got), decodeReasonNotObject)
}

// The order of HR-L9 steps 4 to 6: 413 before 415, 415 before 400.
func TestDecodeOrderCapBeforeMediaTypeAndEnvelope(t *testing.T) {
	over := decodeSizedBody(t, decodeBodyCap+1)
	rows := []struct {
		name string
		r    *http.Request
		code errorCode
	}{
		{"over the cap with text/plain", decodeRequest(over, "text/plain"), codeRequestTooLarge},
		{"over the cap and not well-formed", decodeRequest(`{"language":"`+strings.Repeat("a", decodeBodyCap), "application/json"), codeRequestTooLarge},
		{"not well-formed with text/plain", decodeRequest(`not json`, "text/plain"), codeUnsupportedMedia},
		{"trailing data with text/plain", decodeRequest(`{"a":1} {}`, "text/plain"), codeUnsupportedMedia},
		{"duplicate member with text/plain", decodeRequest(`{"language":"id","language":"en"}`, "text/plain"), codeUnsupportedMedia},
		{"unknown length, not well-formed, text/plain", decodeUnknownLength(t, `not json`, "text/plain"), codeUnsupportedMedia},
	}
	for _, row := range rows {
		t.Run(row.name, func(t *testing.T) {
			var got decodeProfile
			decodeWantCode(t, decodeCall(row.r, decodeProfileRule, &got), row.code)
		})
	}
}

// P3-PL-05 (b), the top-level half: a duplicate of a top-level member is
// invalid_request, while a duplicate inside the kept program member passes the
// envelope with its bytes intact. The invalid_program answer for that inner
// duplicate is given by the program parser in a later step (HR-L3, DA-12).
func TestDecodeNestedDuplicateInsideKeptProgramPassesWithBytesIntact(t *testing.T) {
	const program = `{"a": 1, "a": 2}`
	body := `{"level_id":"level-1","level_version":1,"program":` + program + `}`
	rows := []struct {
		name string
		r    *http.Request
	}{
		{"known length", decodeRequest(body, "application/json")},
		{"unknown length", decodeUnknownLength(t, body, "application/json")},
	}
	for _, row := range rows {
		t.Run(row.name, func(t *testing.T) {
			var got decodeRun
			if err := decodeCall(row.r, decodeRunRule, &got); err != nil {
				t.Fatalf("the envelope refused a duplicate inside program: %v", err)
			}
			if string(got.Program) != program {
				t.Fatalf("program bytes %q, want %q", got.Program, program)
			}
			if got.LevelID != "level-1" || got.LevelVersion != 1 {
				t.Fatalf("members %q %d, want level-1 1", got.LevelID, got.LevelVersion)
			}
		})
	}

	topLevel := `{"level_id":"level-1","level_version":1,"program":{},"program":{}}`
	var got decodeRun
	decodeWantReason(t, decodeCall(decodeRequest(topLevel, "application/json"), decodeRunRule, &got), decodeReasonDuplicate)
}

// Nested values stay json.RawMessage: a hostile nesting within the cap is kept
// exactly, with no walk into it.
func TestDecodeHostileNestingStaysRawMessage(t *testing.T) {
	const depth = 8000
	program := strings.Repeat("[", depth) + strings.Repeat("]", depth)
	body := `{"level_id":"level-1","level_version":1,"program":` + program + `}`
	if len(body) > decodeBodyCap {
		t.Fatalf("hostile body has %d bytes, above the cap of %d", len(body), decodeBodyCap)
	}
	var got decodeRun
	if err := decodeCall(decodeRequest(body, "application/json"), decodeRunRule, &got); err != nil {
		t.Fatalf("nested program refused: %v", err)
	}
	if string(got.Program) != program {
		t.Fatalf("nested program changed: %d bytes, want %d", len(got.Program), len(program))
	}
}

func TestDecodeAcceptsStrictRunBodyIntoRawProgram(t *testing.T) {
	const body = `{"level_id":"level-1","level_version":2,"program":{"blocks":[]}}`
	var got decodeRun
	if err := decodeCall(decodeRequest(body, "application/json; charset=utf-8"), decodeRunRule, &got); err != nil {
		t.Fatalf("a strict run body was refused: %v", err)
	}
	if got.LevelID != "level-1" || got.LevelVersion != 2 || string(got.Program) != `{"blocks":[]}` {
		t.Fatalf("decoded %q %d %q", got.LevelID, got.LevelVersion, got.Program)
	}
}

// decodeBody writes no response itself: after every kind of failure the
// recorder holds no status, no header and no body.
func TestDecodeWritesNoResponse(t *testing.T) {
	cases := []struct {
		name string
		r    *http.Request
	}{
		{"over the cap", decodeRequest(decodeSizedBody(t, decodeBodyCap+1), "application/json")},
		{"media type", decodeRequest(`{"language":"id"}`, "text/plain")},
		{"duplicate member", decodeRequest(`{"language":"id","language":"en"}`, "application/json")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			var got decodeProfile
			if err := decodeBody(rec, tc.r, decodeProfileRule, &got); err == nil {
				t.Fatal("the failing body was accepted")
			}
			if rec.Body.Len() != 0 || len(rec.Header()) != 0 || rec.Flushed {
				t.Fatalf("the decoder wrote a response: body %q, headers %v", rec.Body.String(), rec.Header())
			}
		})
	}
}

// No error text carries request data. The marker is in member names, values,
// the Content-Type and the padding of the body; no typed result may show it.
func TestDecodeErrorTextNeverEchoesBody(t *testing.T) {
	const marker = "zq9x"
	big := `{"language":"` + marker + strings.Repeat("a", decodeBodyCap) + `"}`
	cases := []struct {
		name string
		r    *http.Request
	}{
		{"unknown member", decodeRequest(`{"`+marker+`":1}`, "application/json")},
		{"duplicate member", decodeRequest(`{"language":"`+marker+`","language":"`+marker+`"}`, "application/json")},
		{"wrong type", decodeRequest(`{"language":{"`+marker+`":1}}`, "application/json")},
		{"malformed", decodeRequest(`{"language":`+marker+`}`, "application/json")},
		{"trailing data", decodeRequest(`{"language":"id"}`+marker, "application/json")},
		{"media type", decodeRequest(`{"language":"id"}`, "text/"+marker)},
		{"too large", decodeRequest(big, "application/json")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var got decodeProfile
			err := decodeCall(tc.r, decodeProfileRule, &got)
			if err == nil {
				t.Fatal("the failing body was accepted")
			}
			if strings.Contains(err.Error(), marker) {
				t.Fatalf("error text echoes request data: %q", err.Error())
			}
		})
	}
}
