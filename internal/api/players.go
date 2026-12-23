package api

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// The request bodies of the player endpoints that need no bearer (HR-E5). No
// other member is accepted, so no client can set a nickname or an avatar
// (HR-P7). Creation also takes an empty body and {}.
var (
	playersCreateRule  = decodeRule{members: []string{"language"}, allowEmpty: true}
	playersRecoverRule = decodeRule{members: []string{"code"}, required: []string{"code"}}
)

// playersCreateRequest is the body of POST /api/v1/players. An empty language
// is the store's default, id.
type playersCreateRequest struct {
	Language string `json:"language"`
}

// playersRecoverRequest is the body of POST /api/v1/players/recover.
type playersRecoverRequest struct {
	Code string `json:"code"`
}

// playersCreated is the answer to a creation (HR-P1). It and playersRecovered
// are the only answers that carry a player ID (HR-E7).
type playersCreated struct {
	PlayerID     string `json:"player_id"`
	Nickname     string `json:"nickname"`
	Avatar       string `json:"avatar"`
	RecoveryCode string `json:"recovery_code"`
}

// playersRecovered is the answer to a recovery: the ID and not the profile
// (HR-P2).
type playersRecovered struct {
	PlayerID string `json:"player_id"`
}

// The request body of PATCH /api/v1/players/me. The language is the one member a
// player can change: it is required, and any other member is refused (HR-P5,
// HR-P7).
var playersPatchRule = decodeRule{members: []string{"language"}, required: []string{"language"}}

// playersPatchRequest is the body of PATCH /api/v1/players/me.
type playersPatchRequest struct {
	Language string `json:"language"`
}

// playersProfile is the profile object, the answer to a read and to a change of
// the profile (D-20). It has exactly these three members, so it carries no ID,
// time of creation, recovery code or hash (HR-P4).
type playersProfile struct {
	Nickname string `json:"nickname"`
	Avatar   string `json:"avatar"`
	Language string `json:"language"`
}

// playersNewCode is the answer to the replacement of a recovery code (HR-P3).
type playersNewCode struct {
	RecoveryCode string `json:"recovery_code"`
}

// playersCreateHandler returns the handler of POST /api/v1/players, which needs
// no bearer (HR-P1). The first check that fails decides the answer: the limit
// of profile creation for the client address, the body, the language, the
// store (HR-L9; ADR 0003 section 3.9). A request that passes the limit has used
// its token, whatever follows.
func playersCreateHandler(players Store, limits *limitsSet) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !limits.allowProfileCreate(w, r) {
			return
		}
		var request playersCreateRequest
		if !playersDecode(w, r, playersCreateRule, &request) {
			return
		}
		if players == nil {
			writeError(w, codeInternalError)
			return
		}
		player, code, err := players.CreatePlayer(request.Language)
		if errors.Is(err, store.ErrInvalidLanguage) {
			writeError(w, codeInvalidLanguage)
			return
		}
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		writeJSON(w, http.StatusCreated, playersCreated{
			PlayerID:     player.ID,
			Nickname:     player.Nickname,
			Avatar:       player.Avatar,
			RecoveryCode: code,
		})
	})
}

// playersRecoverWait is the longest time that a recovery waits for its turn when
// the failed-recovery cap is almost reached. Checks take that long only while the
// database is locked. The wait and one 5 s busy timeout of the store together
// stay below the write timeout and the drain time of the server. That leaves out
// the time that the body takes, up to the read timeout, and the time that a call
// queues for a connection of the store: with a locked database either of them can
// still make a request miss those limits.
const playersRecoverWait = 5 * time.Second

// playersRecoverHandler returns the handler of POST /api/v1/players/recover,
// which needs no bearer (HR-P2). The first check that fails decides the answer:
// the block of the failed-recovery cap, the recovery limit of the client
// address, the body, the store (HR-L9; ADR 0003 section 3.9). The first two are
// decided before the body is read (HR-R8). The block is looked at once more just
// before the store, because the cap can trip while the body arrives; the answer
// is then the same as before the body.
//
// The code goes to the store as it was sent. Every code that the store refuses,
// an empty or malformed one included, gets the one recovery_failed answer and
// is counted by the cap. A refused body and any other failure of the store are
// not failed attempts. The line of a failure holds no ID, address or code.
//
// Close to the cap a request may have to wait for the checks before it. When its
// client leaves, or after playersRecoverWait, its code is not checked and stays
// usable, and the answer is 500, as for a store that is locked for too long.
func playersRecoverHandler(players Store, limits *limitsSet, logger *slog.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !limits.admitRecovery(w, r) {
			return
		}
		var request playersRecoverRequest
		if !playersDecode(w, r, playersRecoverRule, &request) {
			return
		}
		if players == nil {
			writeError(w, codeInternalError)
			return
		}
		var id string
		var err error
		ctx, cancel := context.WithTimeout(r.Context(), playersRecoverWait)
		defer cancel()
		retryAfter, blocked, waitErr := limits.recovery.Check(ctx, func() (wrong bool) {
			id, err = players.RecoverPlayer(request.Code)
			return errors.Is(err, store.ErrRecoveryFailed)
		})
		if blocked {
			limitsRefuseBlocked(w, retryAfter)
			return
		}
		if waitErr != nil {
			writeError(w, codeInternalError)
			return
		}
		if errors.Is(err, store.ErrRecoveryFailed) {
			applog.RecoveryFailureLine(logger)
			writeError(w, codeRecoveryFailed)
			return
		}
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		writeJSON(w, http.StatusOK, playersRecovered{PlayerID: id})
	})
}

// The four handlers below act on the player of the request, so each is served
// behind authRequire. Without it the player ID is empty, which no player has. A
// player that is deleted after authentication gets the one 401 of
// authStoreError (HR-A5). Three of the routes define no request body, and their
// handlers do not read one that is sent.

// playersReplaceCodeHandler returns the handler of
// POST /api/v1/players/me/recovery-code (HR-P3). The answer carries the new
// code, and the old one no longer recovers the player (D-05).
func playersReplaceCodeHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		player, _ := authPlayerOf(r.Context())
		code, err := players.ReplaceRecoveryCode(player.id)
		if err != nil {
			authStoreError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, playersNewCode{RecoveryCode: code})
	})
}

// playersReadHandler returns the handler of GET /api/v1/players/me (HR-P4).
func playersReadHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		player, _ := authPlayerOf(r.Context())
		playersWriteProfile(w, r, players, player.id)
	})
}

// playersPatchHandler returns the handler of PATCH /api/v1/players/me (HR-P5).
// The body is checked first, then the language, which the store does before it
// looks for the player (HR-L9). The answer is the profile as it is read after
// the change.
func playersPatchHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request playersPatchRequest
		if !playersDecode(w, r, playersPatchRule, &request) {
			return
		}
		player, _ := authPlayerOf(r.Context())
		err := players.SetLanguage(player.id, request.Language)
		if errors.Is(err, store.ErrInvalidLanguage) {
			writeError(w, codeInvalidLanguage)
			return
		}
		if err != nil {
			authStoreError(w, r, err)
			return
		}
		playersWriteProfile(w, r, players, player.id)
	})
}

// playersDeleteHandler returns the handler of DELETE /api/v1/players/me
// (HR-P6). The store removes the player and all of its progress. The answer is
// 204 with no body, so it names no content type.
func playersDeleteHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		player, _ := authPlayerOf(r.Context())
		if err := players.DeletePlayer(player.id); err != nil {
			authStoreError(w, r, err)
			return
		}
		setResponseHeaders(w.Header())
		w.Header().Del("Content-Type")
		w.WriteHeader(http.StatusNoContent)
	})
}

// playersWriteProfile reads the player with id and writes its profile object.
func playersWriteProfile(w http.ResponseWriter, r *http.Request, players Store, id string) {
	player, err := players.FindPlayer(id)
	if err != nil {
		authStoreError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, playersProfile{
		Nickname: player.Nickname,
		Avatar:   player.Avatar,
		Language: player.Language,
	})
}

// playersDecode reads the body of r into dst as rule says. When it returns false
// it has written the whole answer, and the handler returns.
func playersDecode(w http.ResponseWriter, r *http.Request, rule decodeRule, dst any) bool {
	err := decodeBody(w, r, rule, dst)
	if err == nil {
		return true
	}
	code, ok := decodeCode(err)
	if !ok {
		code = codeInternalError
	}
	writeError(w, code)
	return false
}
