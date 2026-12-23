package api

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// authScheme starts the only Authorization value that is accepted: the scheme
// in this exact case, followed by one space.
const authScheme = "Bearer "

// authRequire returns next behind the bearer check (HR-A1 to HR-A4; ADR 0003
// section 3.6). A request reaches next only when players has its player. next
// finds that player on the request context with authPlayerOf, and the access
// line of the request carries the player's tag.
//
// Every refusal is the same 401 (HR-A2): no Authorization field or more than
// one, another scheme, an ID that is not 32 lowercase hexadecimal characters,
// and an ID that no player has. Only the last of these reaches the store. The
// ID is read from the header alone, never from the URL (HR-A4).
//
// A lookup that fails in another way is answered 500. So is a well-formed bearer
// when players is nil: the server cannot check it, and a 401 would tell the
// client that its ID is not valid.
func authRequire(players Store, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, ok := authBearerID(r.Header)
		if !ok {
			writeError(w, codeUnauthorized)
			return
		}
		// Tag accepts exactly 32 lowercase hexadecimal characters, which is the
		// form of a player ID, so this is the check of HR-A1.
		tag, err := applog.Tag(id)
		if err != nil {
			writeError(w, codeUnauthorized)
			return
		}
		if players == nil {
			writeError(w, codeInternalError)
			return
		}
		if _, err := players.FindPlayer(id); err != nil {
			authStoreError(w, r, err)
			return
		}
		middlewareSetTag(r.Context(), tag)
		ctx := context.WithValue(r.Context(), authKey{}, authPlayer{id: id, tag: tag})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// authBearerID returns what follows authScheme in the Authorization field of h.
// ok is false when h has no such field or more than one, or when the field does
// not start with authScheme. The caller checks the form of the ID. net/http has
// removed the white space around a field value before a handler reads it.
func authBearerID(h http.Header) (id string, ok bool) {
	values := h.Values("Authorization")
	if len(values) != 1 {
		return "", false
	}
	return strings.CutPrefix(values[0], authScheme)
}

// authStoreError answers a request whose store call for the authenticated player
// failed with err. A player that no longer exists gets the one 401, with no
// result (HR-A2, HR-A5), and the access line of the request then has no tag
// (HR-G3). Any other error gets 500. The text of err is neither sent nor logged
// (HR-E7, HR-G3).
//
// Nothing may have been written to w. A handler that answers another error of
// the store in its own way checks for that error before it calls this.
func authStoreError(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, store.ErrPlayerNotFound) {
		middlewareSetTag(r.Context(), "")
		writeError(w, codeUnauthorized)
		return
	}
	writeError(w, codeInternalError)
}

// authKey is the context key of the authenticated player.
type authKey struct{}

// authPlayer is the player of an authenticated request: its ID and the log tag
// of that ID. The ID is never written to a log line (HR-G3).
type authPlayer struct {
	id  string
	tag string
}

// authPlayerOf returns the player that authRequire put on ctx. ok is false when
// ctx has none.
func authPlayerOf(ctx context.Context) (player authPlayer, ok bool) {
	player, ok = ctx.Value(authKey{}).(authPlayer)
	return player, ok
}
