// Package api is the HTTP API of the server: the routes, authentication, the
// handlers and the wire conventions. Of the module it imports only
// internal/store, internal/rules, internal/limit and internal/applog (HR-D3).
package api

import "net/http"

// errorCode is one stable code of the error envelope (ADR 0003 section 3.9;
// HR-E2). The wire value is the string; a shipped code is never renamed.
type errorCode string

// The codes of the error envelope. Each one has the status that errorStatus
// gives it.
const (
	codeInvalidRequest       errorCode = "invalid_request"
	codeUnauthorized         errorCode = "unauthorized"
	codeLevelLocked          errorCode = "level_locked"
	codeNotFound             errorCode = "not_found"
	codeUnknownPathway       errorCode = "unknown_pathway"
	codeUnknownLevel         errorCode = "unknown_level"
	codeRecoveryFailed       errorCode = "recovery_failed"
	codeMethodNotAllowed     errorCode = "method_not_allowed"
	codeLevelVersionOutdated errorCode = "level_version_outdated"
	codeRequestTooLarge      errorCode = "request_too_large"
	codeUnsupportedMedia     errorCode = "unsupported_media_type"
	codeInvalidLanguage      errorCode = "invalid_language"
	codeInvalidProgram       errorCode = "invalid_program"
	codeRateLimited          errorCode = "rate_limited"
	codeRecoveryBlocked      errorCode = "recovery_blocked"
	codeInternalError        errorCode = "internal_error"
)

// errorStatus gives the HTTP status of each code (ADR 0003 section 3.9; HR-E2).
// It is the one table of the vocabulary. A code missing from it is answered
// as internal_error by writeError.
var errorStatus = map[errorCode]int{
	codeInvalidRequest:       http.StatusBadRequest,
	codeUnauthorized:         http.StatusUnauthorized,
	codeLevelLocked:          http.StatusForbidden,
	codeNotFound:             http.StatusNotFound,
	codeUnknownPathway:       http.StatusNotFound,
	codeUnknownLevel:         http.StatusNotFound,
	codeRecoveryFailed:       http.StatusNotFound,
	codeMethodNotAllowed:     http.StatusMethodNotAllowed,
	codeLevelVersionOutdated: http.StatusConflict,
	codeRequestTooLarge:      http.StatusRequestEntityTooLarge,
	codeUnsupportedMedia:     http.StatusUnsupportedMediaType,
	codeInvalidLanguage:      http.StatusUnprocessableEntity,
	codeInvalidProgram:       http.StatusUnprocessableEntity,
	codeRateLimited:          http.StatusTooManyRequests,
	codeRecoveryBlocked:      http.StatusTooManyRequests,
	codeInternalError:        http.StatusInternalServerError,
}

// errorDetail is one entry of the details member of an invalid_program error.
// Its members are the stable rule code and the JSON path, which holds no name
// that the client chose (runsDetailPath). There is no message
// member: the server sends codes, not interface prose (HR-E1).
type errorDetail struct {
	Code string `json:"code"`
	Path string `json:"path"`
}

// errorOptions holds the optional members an error may carry. writeError reads
// them only for the codes that allow them.
type errorOptions struct {
	limit   string
	details []errorDetail
}

// errorOption sets one optional member of an error body.
type errorOption func(*errorOptions)

// withLimit names the limiter that tripped. Only rate_limited carries it
// (HR-E2; ADR 0003 section 3.9).
func withLimit(limit string) errorOption {
	return func(o *errorOptions) { o.limit = limit }
}

// withDetails lists the rule codes and paths of an invalid_program error. Only
// invalid_program carries them.
func withDetails(details ...errorDetail) errorOption {
	return func(o *errorOptions) { o.details = details }
}
