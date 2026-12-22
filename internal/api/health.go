package api

import (
	"errors"
	"net/http"

	"github.com/merizrizal/stepwise/internal/store"
)

// healthProbeID is the ID that the health check looks up (ADR 0003 section
// 3.12). Player IDs are drawn at random, so no player is expected to have it.
const healthProbeID = "00000000000000000000000000000000"

// The two states that the health body reports.
const (
	healthOK          = "ok"
	healthUnavailable = "unavailable"
)

// healthBody is the body of both health answers. It is not the error envelope,
// and it has no other member: no count, path, version or error text (HR-S7).
type healthBody struct {
	Status string `json:"status"`
}

// healthHandler returns the handler of GET /healthz (HR-S7; ADR 0003 section
// 3.12). It needs no bearer and reads nothing of the request.
//
// It looks up healthProbeID in players, which writes nothing.
// store.ErrPlayerNotFound means that the database answered: 200 with the status
// "ok". Everything else is 503 with the status "unavailable": another error, no
// error, and a nil players.
//
// The handler writes no log line. The text of an error is neither sent nor
// logged; the status on the access line is what the log holds of a failure.
func healthHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if players != nil {
			if _, err := players.FindPlayer(healthProbeID); errors.Is(err, store.ErrPlayerNotFound) {
				writeJSON(w, http.StatusOK, healthBody{Status: healthOK})
				return
			}
		}
		writeJSON(w, http.StatusServiceUnavailable, healthBody{Status: healthUnavailable})
	})
}
