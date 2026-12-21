package api

import (
	"bytes"
	"encoding/json"
	"net/http"
)

// internalErrorBody is the exact 500 body: the envelope with the code only and
// no detail (HR-E7). It is the encoder's output for that value, trailing newline
// included, kept as bytes so that the fallback path cannot fail or recurse.
var internalErrorBody = []byte(`{"error":{"code":"internal_error"}}` + "\n")

// setResponseHeaders sets the three headers that every response of the API
// carries: no caching, no content sniffing and a JSON body (ADR 0003 section
// 3.9; HR-E4). It sets no CORS header and no cookie. Callers set their own
// headers, such as Allow or Retry-After, before they write.
func setResponseHeaders(h http.Header) {
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Type", "application/json")
}

// writeBytes sets the response headers, writes the status and then the body.
func writeBytes(w http.ResponseWriter, status int, body []byte) {
	setResponseHeaders(w.Header())
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// writeJSON writes body as a JSON value with the given status. The body is
// encoded before any byte is written, so a body that cannot be encoded yields
// the 500 envelope and never a partial success. Every body ends with the
// encoder's single trailing newline (a Level 1 choice).
func writeJSON(w http.ResponseWriter, status int, body any) {
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(body); err != nil {
		writeBytes(w, http.StatusInternalServerError, internalErrorBody)
		return
	}
	writeBytes(w, status, buf.Bytes())
}

// writeError writes the error envelope {"error":{"code":...}} for code, with
// the status that errorStatus gives it. An unknown code is answered as
// internal_error, so a missing table row never yields a success or an
// unlisted status. An option is applied only to the code that carries its
// member: limit for rate_limited, details for invalid_program (an
// invalid_program without options carries an empty details array). Any other
// option is ignored, so the documented members hold whatever the caller
// passes. No message is written and no request data is read.
func writeError(w http.ResponseWriter, code errorCode, opts ...errorOption) {
	status, ok := errorStatus[code]
	if !ok {
		code = codeInternalError
		status = http.StatusInternalServerError
	}
	var o errorOptions
	for _, opt := range opts {
		opt(&o)
	}
	member := map[string]any{"code": string(code)}
	switch code {
	case codeRateLimited:
		member["limit"] = o.limit
	case codeInvalidProgram:
		details := o.details
		if details == nil {
			details = []errorDetail{}
		}
		member["details"] = details
	}
	writeJSON(w, status, map[string]any{"error": member})
}
