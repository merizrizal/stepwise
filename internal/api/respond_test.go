package api

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// respondCodeTable is the status table of ADR 0003 section 3.9 (HR-E2), written
// out again here as the oracle for errorStatus and for the code constants.
var respondCodeTable = []struct {
	code   errorCode
	name   string
	status int
}{
	{codeInvalidRequest, "invalid_request", 400},
	{codeUnauthorized, "unauthorized", 401},
	{codeLevelLocked, "level_locked", 403},
	{codeNotFound, "not_found", 404},
	{codeUnknownPathway, "unknown_pathway", 404},
	{codeUnknownLevel, "unknown_level", 404},
	{codeRecoveryFailed, "recovery_failed", 404},
	{codeMethodNotAllowed, "method_not_allowed", 405},
	{codeLevelVersionOutdated, "level_version_outdated", 409},
	{codeRequestTooLarge, "request_too_large", 413},
	{codeUnsupportedMedia, "unsupported_media_type", 415},
	{codeInvalidLanguage, "invalid_language", 422},
	{codeInvalidProgram, "invalid_program", 422},
	{codeRateLimited, "rate_limited", 429},
	{codeRecoveryBlocked, "recovery_blocked", 429},
	{codeInternalError, "internal_error", 500},
}

// respondExactInternal is the exact 500 body: the envelope with the code only,
// followed by the encoder's single newline.
const respondExactInternal = `{"error":{"code":"internal_error"}}` + "\n"

// respondObject decodes body, which must be exactly one JSON object, and
// returns it.
func respondObject(t *testing.T, body []byte) map[string]any {
	t.Helper()
	dec := json.NewDecoder(bytes.NewReader(body))
	var m map[string]any
	if err := dec.Decode(&m); err != nil {
		t.Fatalf("body is not a JSON object: %v (body %q)", err, body)
	}
	if _, err := dec.Token(); err != io.EOF {
		t.Fatalf("body has data after the object: %q", body)
	}
	return m
}

// respondErrorObject returns the object under "error" of a decoded body.
func respondErrorObject(t *testing.T, m map[string]any) map[string]any {
	t.Helper()
	inner, ok := m["error"].(map[string]any)
	if !ok {
		t.Fatalf("body has no error object: %v", m)
	}
	return inner
}

// respondKeys returns the sorted member names of a decoded object.
func respondKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

// respondHandler adapts a writer to an http.Handler, so that the tests run the
// writers on a real request, as a handler does.
func respondHandler(write func(http.ResponseWriter)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		write(w)
	})
}

// respondWriterPaths lists every writer path of this file, one function each,
// so that the header and newline tests cover all of them.
func respondWriterPaths() map[string]func(http.ResponseWriter) {
	paths := map[string]func(http.ResponseWriter){
		"json":           func(w http.ResponseWriter) { writeJSON(w, http.StatusOK, map[string]string{"status": "ok"}) },
		"encode failure": func(w http.ResponseWriter) { writeJSON(w, http.StatusOK, make(chan int)) },
	}
	for _, row := range respondCodeTable {
		paths["error "+row.name] = func(w http.ResponseWriter) {
			writeError(w, row.code, withLimit("run_ip"), withDetails(errorDetail{Code: "value_out_of_range", Path: "blocks[1].body[0].count"}))
		}
	}
	return paths
}

func TestErrorCodeTableMatchesADR(t *testing.T) {
	if len(errorStatus) != len(respondCodeTable) {
		t.Fatalf("errorStatus has %d codes, the documented table has %d", len(errorStatus), len(respondCodeTable))
	}
	for _, row := range respondCodeTable {
		t.Run(row.name, func(t *testing.T) {
			if string(row.code) != row.name {
				t.Fatalf("constant value %q, want %q", row.code, row.name)
			}
			got, ok := errorStatus[row.code]
			if !ok {
				t.Fatalf("code %q has no status", row.name)
			}
			if got != row.status {
				t.Fatalf("status %d, want %d", got, row.status)
			}
		})
	}
}

func TestErrorEveryCodeGivesItsStatusAndMembers(t *testing.T) {
	for _, row := range respondCodeTable {
		t.Run(row.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			writeError(rec, row.code, withLimit("run_ip"), withDetails(errorDetail{Code: "value_out_of_range", Path: "blocks[1].body[0].count"}))
			if rec.Code != row.status {
				t.Fatalf("status %d, want %d", rec.Code, row.status)
			}
			m := respondObject(t, rec.Body.Bytes())
			if got := respondKeys(m); !slices.Equal(got, []string{"error"}) {
				t.Fatalf("top-level members %v, want [error]", got)
			}
			inner := respondErrorObject(t, m)
			want := []string{"code"}
			switch row.code {
			case codeRateLimited:
				want = []string{"code", "limit"}
			case codeInvalidProgram:
				want = []string{"code", "details"}
			}
			if got := respondKeys(inner); !slices.Equal(got, want) {
				t.Fatalf("error members %v, want %v", got, want)
			}
			if inner["code"] != row.name {
				t.Fatalf("code %v, want %q", inner["code"], row.name)
			}
		})
	}
}

func TestErrorRateLimitedCarriesOnlyTheLimit(t *testing.T) {
	for _, limiter := range []string{"profile_create_ip", "run_player", "run_ip", "recovery_ip"} {
		t.Run(limiter, func(t *testing.T) {
			rec := httptest.NewRecorder()
			writeError(rec, codeRateLimited, withLimit(limiter))
			inner := respondErrorObject(t, respondObject(t, rec.Body.Bytes()))
			if got := respondKeys(inner); !slices.Equal(got, []string{"code", "limit"}) {
				t.Fatalf("error members %v, want [code limit]", got)
			}
			if inner["limit"] != limiter {
				t.Fatalf("limit %v, want %q", inner["limit"], limiter)
			}
		})
	}
}

func TestErrorInvalidProgramCarriesDetailsWithCodeAndPathOnly(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, codeInvalidProgram, withDetails(
		errorDetail{Code: "value_out_of_range", Path: "blocks[1].body[0].count"},
		errorDetail{Code: "unknown_member", Path: "blocks[0].kind"},
	))
	inner := respondErrorObject(t, respondObject(t, rec.Body.Bytes()))
	details, ok := inner["details"].([]any)
	if !ok || len(details) != 2 {
		t.Fatalf("details %v, want two entries", inner["details"])
	}
	for i, raw := range details {
		entry, ok := raw.(map[string]any)
		if !ok {
			t.Fatalf("detail %d is not an object: %v", i, raw)
		}
		if got := respondKeys(entry); !slices.Equal(got, []string{"code", "path"}) {
			t.Fatalf("detail %d members %v, want [code path]", i, got)
		}
	}
}

func TestErrorInvalidProgramWithoutDetailsCarriesEmptyArray(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, codeInvalidProgram)
	inner := respondErrorObject(t, respondObject(t, rec.Body.Bytes()))
	details, ok := inner["details"].([]any)
	if !ok || len(details) != 0 {
		t.Fatalf("details %v, want an empty array", inner["details"])
	}
}

func TestErrorDetailTypeHasOnlyCodeAndPath(t *testing.T) {
	typ := reflect.TypeOf(errorDetail{})
	want := map[string]string{"Code": "code", "Path": "path"}
	if typ.NumField() != len(want) {
		t.Fatalf("errorDetail has %d fields, want %d", typ.NumField(), len(want))
	}
	for i := range typ.NumField() {
		f := typ.Field(i)
		tag, ok := want[f.Name]
		if !ok {
			t.Fatalf("errorDetail has field %s, which is not documented", f.Name)
		}
		if f.Tag.Get("json") != tag {
			t.Fatalf("field %s json tag %q, want %q", f.Name, f.Tag.Get("json"), tag)
		}
	}
}

func TestErrorOptionsAreIgnoredWhereNotAllowed(t *testing.T) {
	detail := withDetails(errorDetail{Code: "value_out_of_range", Path: "blocks[1].body[0].count"})
	limit := withLimit("run_ip")
	cases := []struct {
		name string
		code errorCode
		opts []errorOption
		want []string
	}{
		{"invalid_request with limit and details", codeInvalidRequest, []errorOption{limit, detail}, []string{"code"}},
		{"recovery_blocked with limit and details", codeRecoveryBlocked, []errorOption{limit, detail}, []string{"code"}},
		{"not_found with limit", codeNotFound, []errorOption{limit}, []string{"code"}},
		{"internal_error with limit and details", codeInternalError, []errorOption{limit, detail}, []string{"code"}},
		{"rate_limited with details", codeRateLimited, []errorOption{detail}, []string{"code", "limit"}},
		{"invalid_program with limit", codeInvalidProgram, []errorOption{limit}, []string{"code", "details"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			writeError(rec, tc.code, tc.opts...)
			inner := respondErrorObject(t, respondObject(t, rec.Body.Bytes()))
			if got := respondKeys(inner); !slices.Equal(got, tc.want) {
				t.Fatalf("error members %v, want %v", got, tc.want)
			}
		})
	}
}

func TestErrorInternalBodyIsExactEnvelope(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, codeInternalError)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
	if got := rec.Body.String(); got != respondExactInternal {
		t.Fatalf("body %q, want %q", got, respondExactInternal)
	}
}

func TestErrorInternalBodyHasNoDetailOrLimit(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, codeInternalError,
		withLimit("run_ip"),
		withDetails(errorDetail{Code: "value_out_of_range", Path: "blocks[1].body[0].count"}))
	if got := rec.Body.String(); got != respondExactInternal {
		t.Fatalf("body %q, want %q", got, respondExactInternal)
	}
}

func TestErrorUnknownCodeIsAnsweredAsInternalError(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, errorCode("no_such_code"), withDetails(errorDetail{Code: "x", Path: "y"}))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
	if got := rec.Body.String(); got != respondExactInternal {
		t.Fatalf("body %q, want %q", got, respondExactInternal)
	}
}

func TestRespondEncoderNewlineIsSingleTrailingLF(t *testing.T) {
	paths := respondWriterPaths()
	for name, write := range paths {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			write(rec)
			body := rec.Body.String()
			if !strings.HasSuffix(body, "\n") || strings.HasSuffix(body, "\n\n") {
				t.Fatalf("body %q does not end with exactly one newline", body)
			}
			if n := strings.Count(body, "\n"); n != 1 {
				t.Fatalf("body has %d newlines, want 1: %q", n, body)
			}
		})
	}
}

func TestRespondJSONWritesGivenStatusAndBody(t *testing.T) {
	type player struct {
		PlayerID string `json:"player_id"`
		Nickname string `json:"nickname"`
	}
	rec := httptest.NewRecorder()
	writeJSON(rec, http.StatusCreated, player{PlayerID: "abc", Nickname: "n"})
	if rec.Code != http.StatusCreated {
		t.Fatalf("status %d, want 201", rec.Code)
	}
	if got, want := rec.Body.String(), `{"player_id":"abc","nickname":"n"}`+"\n"; got != want {
		t.Fatalf("body %q, want %q", got, want)
	}
}

func TestRespondJSONEncodeFailureFallsBackToInternalError(t *testing.T) {
	rec := httptest.NewRecorder()
	writeJSON(rec, http.StatusOK, make(chan int))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500 and never the requested 200", rec.Code)
	}
	if got := rec.Body.String(); got != respondExactInternal {
		t.Fatalf("body %q, want %q", got, respondExactInternal)
	}
}

func TestHeaderEveryWriterPathSetsTheThreeHeaders(t *testing.T) {
	wantNames := []string{"Cache-Control", "Content-Type", "X-Content-Type-Options"}
	for name, write := range respondWriterPaths() {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			write(rec)
			res := rec.Result()
			if got := res.Header.Get("Cache-Control"); got != "no-store" {
				t.Fatalf("Cache-Control %q, want no-store", got)
			}
			if got := res.Header.Get("X-Content-Type-Options"); got != "nosniff" {
				t.Fatalf("X-Content-Type-Options %q, want nosniff", got)
			}
			if got := res.Header.Get("Content-Type"); got != "application/json" {
				t.Fatalf("Content-Type %q, want application/json", got)
			}
			names := make([]string, 0, len(res.Header))
			for k := range res.Header {
				names = append(names, k)
			}
			slices.Sort(names)
			if !slices.Equal(names, wantNames) {
				t.Fatalf("header names %v, want exactly %v", names, wantNames)
			}
		})
	}
}

func TestHeaderNoCORSOrCookieOnAnyWriterPath(t *testing.T) {
	for name, write := range respondWriterPaths() {
		t.Run(name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/v1/players", nil)
			req.Header.Set("Origin", "https://origin.example")
			req.Header.Set("Cookie", "session=cookie-marker")
			rec := httptest.NewRecorder()
			respondHandler(write).ServeHTTP(rec, req)
			for key := range rec.Result().Header {
				if strings.HasPrefix(strings.ToLower(key), "access-control-") {
					t.Fatalf("CORS header %s is set", key)
				}
			}
			if v := rec.Result().Header.Values("Set-Cookie"); len(v) != 0 {
				t.Fatalf("Set-Cookie is set: %v", v)
			}
		})
	}
}

func TestHeaderWritersSetNoRetryAfterOrAllow(t *testing.T) {
	cases := map[string]func(http.ResponseWriter){
		"rate limited": func(w http.ResponseWriter) { writeError(w, codeRateLimited, withLimit("recovery_ip")) },
		"not allowed":  func(w http.ResponseWriter) { writeError(w, codeMethodNotAllowed) },
	}
	for name, write := range cases {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			write(rec)
			if v := rec.Result().Header.Values("Retry-After"); len(v) != 0 {
				t.Fatalf("Retry-After is set by the writer: %v", v)
			}
			if v := rec.Result().Header.Values("Allow"); len(v) != 0 {
				t.Fatalf("Allow is set by the writer: %v", v)
			}
		})
	}
}

func TestErrorBodyNeverEchoesBearerOrRequestBody(t *testing.T) {
	const bearer = "bearer-marker-7f3a"
	const requestBody = `{"language":"body-marker-9c1e"}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/players", strings.NewReader(requestBody))
	req.Header.Set("Authorization", "Bearer "+bearer)
	rec := httptest.NewRecorder()
	respondHandler(func(w http.ResponseWriter) {
		writeError(w, codeInvalidLanguage)
	}).ServeHTTP(rec, req)
	if strings.Contains(rec.Body.String(), "marker") {
		t.Fatalf("response body echoes request data: %q", rec.Body.String())
	}
	for key, values := range rec.Result().Header {
		for _, v := range values {
			if strings.Contains(v, "marker") {
				t.Fatalf("header %s echoes request data: %q", key, v)
			}
		}
	}
}
