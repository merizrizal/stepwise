package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
)

// decodeBodyCap is the largest request body the API reads, in bytes (HR-R1;
// ADR 0003 section 3.9). A body of exactly this size is read in full; one byte
// more is answered request_too_large.
const decodeBodyCap = 16384

// The reasons of the typed failures of decodeBody. Each is fixed wording that
// holds no request data, so no error text can echo a body (HR-E1, HR-E7).
const (
	decodeReasonNotObject  = "the body is not a JSON object"
	decodeReasonMalformed  = "the body is not well-formed JSON"
	decodeReasonDuplicate  = "a member name is repeated"
	decodeReasonUnknown    = "a member is not allowed"
	decodeReasonTrailing   = "data follows the JSON object"
	decodeReasonEmpty      = "an empty object is not allowed"
	decodeReasonMissing    = "a required member is missing"
	decodeReasonWrongType  = "a member has the wrong type"
	decodeReasonUnreadable = "the body could not be read"
	decodeReasonMedia      = "Content-Type must be application/json"
)

// decodeFailure is a typed failure of the body checks other than the cap. code
// is the envelope code that a handler writes with writeError; reason is one of
// the fixed decodeReason texts.
type decodeFailure struct {
	code   errorCode
	reason string
}

// Error returns the fixed wording of the failure. It never holds request data.
func (f *decodeFailure) Error() string {
	return "request body: " + f.reason
}

// decodeInvalid returns an invalid_request failure with the given reason.
func decodeInvalid(reason string) error {
	return &decodeFailure{code: codeInvalidRequest, reason: reason}
}

// decodeRule is what one endpoint accepts in its request body (HR-E5). Each
// caller passes its own rule; no rule is global.
type decodeRule struct {
	// members lists every member name the endpoint accepts. Any other name is
	// rejected. Names match exactly, without case folding.
	members []string
	// required lists the members that must be present.
	required []string
	// allowEmpty accepts a body of zero bytes and the object {}; both decode to
	// the zero value. The caller of POST /api/v1/players sets it (ADR 0003
	// section 3.9); no other caller does.
	allowEmpty bool
}

// decodeBody reads the request body of r once, through http.MaxBytesReader at
// decodeBodyCap bytes, checks it against rule and decodes it into dst, a
// pointer to the struct that holds the endpoint's members (json tags name
// them). It writes no response: w is passed only to http.MaxBytesReader.
//
// The checks run in the order of HR-L9 steps 4 to 6, and the first failure
// decides: the cap (a *http.MaxBytesError, request_too_large), the media type
// when the body has at least one byte (unsupported_media_type), then the
// envelope (invalid_request). Whether a body is present is decided by reading,
// never by Content-Length. A member kept as a json.RawMessage in dst receives
// its bytes exactly as they arrived.
func decodeBody(w http.ResponseWriter, r *http.Request, rule decodeRule, dst any) error {
	var src io.Reader = http.NoBody
	if r.Body != nil {
		src = http.MaxBytesReader(w, r.Body, decodeBodyCap)
	}
	body, err := io.ReadAll(src)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return tooLarge
		}
		return decodeInvalid(decodeReasonUnreadable)
	}
	if len(body) == 0 {
		if !rule.allowEmpty {
			return decodeInvalid(decodeReasonNotObject)
		}
		return decodeCheckRequired(nil, rule.required)
	}
	if !decodeMediaIsJSON(r) {
		return &decodeFailure{code: codeUnsupportedMedia, reason: decodeReasonMedia}
	}
	members, err := decodeWalk(body, rule)
	if err != nil {
		return err
	}
	if err := decodeCheckRequired(members, rule.required); err != nil {
		return err
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return decodeInvalid(decodeReasonWrongType)
	}
	return nil
}

// decodeWalk walks the top-level members of body with json.Decoder.Token (DA-12
// of the plan). It requires one object. It rejects a repeated name (the
// standard decoder would keep the last one silently), a name the rule does not
// list, a null member value, a closing brace that does not end the body,
// trailing data, and an empty object where the rule does not allow one. Each
// value is kept as a json.RawMessage and is never walked, so nested values
// cost no recursion here.
func decodeWalk(body []byte, rule decodeRule) (map[string]json.RawMessage, error) {
	dec := json.NewDecoder(bytes.NewReader(body))
	tok, err := dec.Token()
	if err != nil {
		return nil, decodeInvalid(decodeReasonMalformed)
	}
	if !decodeIsDelim(tok, '{') {
		return nil, decodeInvalid(decodeReasonNotObject)
	}
	members := make(map[string]json.RawMessage)
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			return nil, decodeInvalid(decodeReasonMalformed)
		}
		name, ok := tok.(string)
		if !ok {
			return nil, decodeInvalid(decodeReasonMalformed)
		}
		if _, seen := members[name]; seen {
			return nil, decodeInvalid(decodeReasonDuplicate)
		}
		if !decodeListed(rule.members, name) {
			return nil, decodeInvalid(decodeReasonUnknown)
		}
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			return nil, decodeInvalid(decodeReasonMalformed)
		}
		if string(bytes.TrimSpace(raw)) == "null" {
			return nil, decodeInvalid(decodeReasonWrongType)
		}
		members[name] = raw
	}
	tok, err = dec.Token()
	if err != nil || !decodeIsDelim(tok, '}') {
		return nil, decodeInvalid(decodeReasonMalformed)
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, decodeInvalid(decodeReasonTrailing)
	}
	if len(members) == 0 && !rule.allowEmpty {
		return nil, decodeInvalid(decodeReasonEmpty)
	}
	return members, nil
}

// decodeCheckRequired reports a missing required member. It checks presence
// only; the value was already checked by decodeWalk.
func decodeCheckRequired(members map[string]json.RawMessage, required []string) error {
	for _, name := range required {
		if _, ok := members[name]; !ok {
			return decodeInvalid(decodeReasonMissing)
		}
	}
	return nil
}

// decodeMediaIsJSON reports whether the request declares exactly one
// Content-Type header line whose media type is application/json (DA-11 of the
// plan). Parameters such as charset are accepted. The media type compares
// case-insensitively. A missing, repeated, different or malformed value is not
// application/json.
func decodeMediaIsJSON(r *http.Request) bool {
	values := r.Header.Values("Content-Type")
	if len(values) != 1 {
		return false
	}
	media, _, err := mime.ParseMediaType(values[0])
	return err == nil && strings.EqualFold(media, "application/json")
}

// decodeCode returns the envelope code of a failure that decodeBody reports:
// request_too_large for a *http.MaxBytesError, and the code of a decodeFailure
// otherwise. ok is false for nil and for any other error. A handler maps its
// result through this function and writes the code with writeError.
func decodeCode(err error) (code errorCode, ok bool) {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return codeRequestTooLarge, true
	}
	var failure *decodeFailure
	if errors.As(err, &failure) {
		return failure.code, true
	}
	return "", false
}

// decodeListed reports whether name is one of names, compared exactly.
func decodeListed(names []string, name string) bool {
	for _, n := range names {
		if n == name {
			return true
		}
	}
	return false
}

// decodeIsDelim reports whether tok is the delimiter want.
func decodeIsDelim(tok any, want json.Delim) bool {
	d, ok := tok.(json.Delim)
	return ok && d == want
}
