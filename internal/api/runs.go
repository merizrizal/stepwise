package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// The request body of POST /api/v1/runs (HR-L3). There is no member for an
// outcome, a star or a block count, so a client cannot submit one (FR-10).
var runsRule = decodeRule{
	members:  []string{"level_id", "level_version", "program"},
	required: []string{"level_id", "level_version", "program"},
}

// runsRequest is the body of POST /api/v1/runs. Program keeps its bytes as they
// arrived, for rules.ParseProgram.
type runsRequest struct {
	LevelID      string          `json:"level_id"`
	LevelVersion int             `json:"level_version"`
	Program      json.RawMessage `json:"program"`
}

// runsHandler returns the handler of POST /api/v1/runs (HR-L3 to HR-L7). It is
// served behind authRequire. The first check that fails decides the answer
// (HR-L9; ADR 0003 section 3.9):
//
//  1. the run limits of the client address and of the player (429);
//  2. the body: its size, its content type and its members (413, 415, 400);
//  3. the program, by rules.ParseProgram (422 invalid_program);
//  4. the level: an ID or version that the store does not hold, or a retired ID
//     (404), and then a version that is not the latest (409);
//  5. a level that is locked for the player (403);
//  6. the program against the level, by rules.ValidateProgram (422
//     invalid_program).
//
// The program is then run once. The outcome, the star and the block count come
// from rules and are not computed here. The body of the answer is the bytes of
// rules.EncodeResult as they are. Of the outcomes only reached_goal is saved.
// Nothing is written before the save has succeeded, so a failed save sends no
// part of the result.
//
// The level is read for exactly the ID and version of the request. The list of
// its pathway, which says whether the ID is retired, which version is the latest
// and whether the level is locked, is read on every request (HR-L7, HR-S6).
func runsHandler(players Store, limits *limitsSet) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !limits.allowRun(w, r) {
			return
		}
		var request runsRequest
		if !playersDecode(w, r, runsRule, &request) {
			return
		}
		program, err := rules.ParseProgram(request.Program)
		if err != nil {
			runsRefuseProgram(w, err)
			return
		}

		// The first read gives the latest version of the ID. The second is
		// needed only when the request asks for another one.
		level, err := players.LevelByID(request.LevelID)
		if err == nil && level.Version != request.LevelVersion {
			level, err = players.LevelByIDVersion(request.LevelID, request.LevelVersion)
		}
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
		index := levelsIndex(listed, level.ID)
		if index < 0 {
			writeError(w, codeUnknownLevel)
			return
		}
		// The latest version is that of the list, which is the later read: an
		// import may have published it after the first one.
		if listed[index].Version != request.LevelVersion {
			writeError(w, codeLevelVersionOutdated)
			return
		}
		player, _ := authPlayerOf(r.Context())
		progress, err := players.ListProgress(player.id, level.Pathway)
		if err != nil {
			authStoreError(w, r, err)
			return
		}
		if unlockStates(listed, unlockByLevel(progress))[index] == unlockLocked {
			writeError(w, codeLevelLocked)
			return
		}

		validated, err := rules.ValidateProgram(program, level)
		if err != nil {
			runsRefuseProgram(w, err)
			return
		}
		result, err := rules.ComputeResult(validated, level)
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		body, err := rules.EncodeResult(result)
		if err != nil {
			writeError(w, codeInternalError)
			return
		}
		if result.Outcome == rules.OutcomeReachedGoal {
			err := players.SaveResult(player.id, level.ID, level.Version, result.BlockCount, result.Star)
			if err != nil {
				authStoreError(w, r, err)
				return
			}
		}
		writeBytes(w, http.StatusOK, body)
	})
}

// runsMaxDetails is the largest number of problems that one invalid_program
// answer lists, so that a small body cannot draw a large answer (HR-L4).
const runsMaxDetails = 20

// runsRefuseProgram answers a program that rules refused with err. The problems
// of a rules.ValidationErrors are 422 invalid_program, each with its code and
// path, in the order rules gives them and no more than the first runsMaxDetails.
// The message of a problem is never sent (HR-E1). Any other error, which rules.ValidateProgram gives for a level that
// does not pass the level rules, is 500.
func runsRefuseProgram(w http.ResponseWriter, err error) {
	var problems rules.ValidationErrors
	if !errors.As(err, &problems) {
		writeError(w, codeInternalError)
		return
	}
	problems = problems[:min(len(problems), runsMaxDetails)]
	details := make([]errorDetail, len(problems))
	for i, problem := range problems {
		details[i] = errorDetail{Code: string(problem.Code), Path: runsDetailPath(problem)}
	}
	writeError(w, codeInvalidProgram, withDetails(details...))
}

// runsDetailPath returns the path of problem without text that the client chose
// (HR-L4). Only the path of an unexpected member has such text: it ends with the
// name of the member, and the path of the enclosing object is returned instead.
//
// The name can hold dots and brackets, so the path alone does not show where it
// starts. The message of rules quotes the name. If it ever does not, the empty
// path is returned rather than one that may hold the name.
func runsDetailPath(problem rules.ValidationError) string {
	if problem.Code != rules.CodeUnexpectedMember {
		return problem.Path
	}
	quoted, err := strconv.QuotedPrefix(strings.TrimPrefix(problem.Message, "member "))
	if err != nil {
		return ""
	}
	name, err := strconv.Unquote(quoted)
	if err != nil {
		return ""
	}
	parent, found := strings.CutSuffix(problem.Path, name)
	if !found {
		return ""
	}
	return strings.TrimSuffix(parent, ".")
}
