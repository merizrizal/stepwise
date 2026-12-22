package api

import (
	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// unlockState is what one level of a pathway is for one player (HR-L1). The
// wire value is the string.
type unlockState string

// The states of a level.
const (
	// unlockLocked is a level that the player may not run yet.
	unlockLocked unlockState = "locked"
	// unlockCurrent is a level that is unlocked and not solved.
	unlockCurrent unlockState = "current"
	// unlockSolved is a level that the player has solved, in any version.
	unlockSolved unlockState = "solved"
)

// unlockStates returns the state of each level of one pathway for one player.
// levels is the list of the store's PathwayLevels, so the position of a level is
// its index plus 1. solved holds the progress rows of the player by level ID; a
// row of any version counts (HR-U2). The result has one state for each level, in
// the same order.
//
// The level at position 1 is unlocked. The level at position n is unlocked when
// the level at n - 1 is solved, when it is solved itself, or when any level
// after it is solved (HR-U1). So a solved level, and every level before one, is
// never locked. No unlock is stored: an open level behind the last solved one
// can be locked again when an import puts a level in front of it.
func unlockStates(levels []rules.Level, solved map[string]store.Progress) []unlockState {
	states := make([]unlockState, len(levels))
	// From the last level to the first, so that each one knows whether a level
	// after it is solved.
	laterSolved := false
	for i := len(levels) - 1; i >= 0; i-- {
		_, done := solved[levels[i].ID]
		open := i == 0 || laterSolved
		if i > 0 {
			if _, ok := solved[levels[i-1].ID]; ok {
				open = true
			}
		}
		switch {
		case done:
			states[i] = unlockSolved
		case open:
			states[i] = unlockCurrent
		default:
			states[i] = unlockLocked
		}
		laterSolved = laterSolved || done
	}
	return states
}

// unlockByLevel returns the progress rows of one player by level ID, the form
// that unlockStates reads. A player has at most one row for a level ID.
func unlockByLevel(rows []store.Progress) map[string]store.Progress {
	solved := make(map[string]store.Progress, len(rows))
	for _, row := range rows {
		solved[row.LevelID] = row
	}
	return solved
}
