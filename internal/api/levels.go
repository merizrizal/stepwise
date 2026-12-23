package api

import (
	"errors"
	"net/http"
	"slices"

	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// The two pathways that have a level list. Any other value, one that differs in
// case included, is answered 404 unknown_pathway before the store is read.
const (
	levelsExplorer = "explorer"
	levelsBuilder  = "builder"
)

// levelsList is the answer to a pathway list (HR-L1).
type levelsList struct {
	Pathway string        `json:"pathway"`
	Levels  []levelsEntry `json:"levels"`
}

// levelsEntry is one level of a pathway list. BestBlocks is nil, written as
// null, when the player has not solved the level.
type levelsEntry struct {
	ID         string      `json:"id"`
	Version    int         `json:"version"`
	Position   int         `json:"position"`
	State      unlockState `json:"state"`
	Star       bool        `json:"star"`
	BestBlocks *int        `json:"best_blocks"`
}

// The two handlers below are served behind authRequire. Both routes define no
// request body, and their handlers do not read one that is sent. Both ask the
// store on every request and keep no list of positions, so a request sees the
// last import (HR-S6).

// levelsPathwayHandler returns the handler of
// GET /api/v1/pathways/{pathway}/levels: the latest version of each level of the
// pathway in pathway order, with what it is for the player of the request
// (HR-L1, HR-U1 to HR-U3). The list is written only when both reads succeed, so
// it is never partial. A player that is deleted after authentication gets the
// one 401 of authStoreError (HR-A5).
func levelsPathwayHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pathway := r.PathValue("pathway")
		if pathway != levelsExplorer && pathway != levelsBuilder {
			writeError(w, codeUnknownPathway)
			return
		}
		levels, err := players.PathwayLevels(pathway)
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		player, _ := authPlayerOf(r.Context())
		progress, err := players.ListProgress(player.id, pathway)
		if err != nil {
			authStoreError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, levelsList{
			Pathway: pathway,
			Levels:  levelsEntries(levels, unlockByLevel(progress)),
		})
	})
}

// levelsReadHandler returns the handler of GET /api/v1/levels/{id} (HR-L2). The
// body is the client form of the latest version of the level. An ID that the
// store does not hold, and a retired one, is 404 unknown_level. A locked level
// can be read, so the handler does not look at the player.
//
// A level is retired when the store holds it and the list of its pathway does
// not (HR-U3).
func levelsReadHandler(players Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		level, err := players.LevelByID(r.PathValue("id"))
		if errors.Is(err, store.ErrLevelNotFound) {
			writeError(w, codeUnknownLevel)
			return
		}
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		listed, err := players.PathwayLevels(level.Pathway)
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		if levelsIndex(listed, level.ID) < 0 {
			writeError(w, codeUnknownLevel)
			return
		}
		body, err := levelsClientBody(level)
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		writeBytes(w, http.StatusOK, body)
	})
}

// levelsEntries returns the entries of the list of levels, in its order, for a
// player with the progress solved. The result is not nil, so a pathway without
// levels is written as [].
func levelsEntries(levels []rules.Level, solved map[string]store.Progress) []levelsEntry {
	states := unlockStates(levels, solved)
	entries := make([]levelsEntry, len(levels))
	for i, level := range levels {
		entry := levelsEntry{ID: level.ID, Version: level.Version, Position: i + 1, State: states[i]}
		if row, ok := solved[level.ID]; ok {
			entry.Star = row.Star
			entry.BestBlocks = &row.BestBlocks
		}
		entries[i] = entry
	}
	return entries
}

// levelsIndex returns the index of the level with id in levels, or -1. In a list
// of PathwayLevels the position of a level is that index plus 1, and a stored
// level that is not in the list of its pathway is retired.
func levelsIndex(levels []rules.Level, id string) int {
	return slices.IndexFunc(levels, func(level rules.Level) bool { return level.ID == id })
}

// levelsClientBody returns the body of a level read: the bytes of
// rules.EncodeClientLevel, which have no trailing newline and are sent as they
// are. What is encoded is a rules.ClientLevel, which has no member that can hold
// a program, so the reference solution cannot be part of the body (HR-L2, D-08).
func levelsClientBody(level rules.Level) ([]byte, error) {
	client, err := rules.ToClient(level)
	if err != nil {
		return nil, err
	}
	return rules.EncodeClientLevel(client)
}
