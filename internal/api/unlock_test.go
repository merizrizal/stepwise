package api

import (
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// unlockList returns a pathway list with the levels of ids, a list of level IDs
// separated by spaces, in that order.
func unlockList(ids string) []rules.Level {
	var levels []rules.Level
	for _, id := range strings.Fields(ids) {
		levels = append(levels, rules.Level{ID: id, Version: 1})
	}
	return levels
}

// unlockRows returns a progress row of version 1 for each level ID of ids.
func unlockRows(ids string) map[string]store.Progress {
	rows := map[string]store.Progress{}
	for _, id := range strings.Fields(ids) {
		rows[id] = store.Progress{LevelID: id, LevelVersion: 1, BestBlocks: 4}
	}
	return rows
}

// HR-U1 and HR-U2 without a database. order is the pathway list, solved the
// levels with a progress row, and want the state of each level of order.
func TestUnlockStatesTable(t *testing.T) {
	cases := []struct {
		name, order, solved, want string
	}{
		{"a pathway without levels", "", "", ""},
		{"position 1 is unlocked with nothing solved", "a b c", "", "current locked locked"},
		{"solving position 1 unlocks position 2 only", "a b c", "a", "solved current locked"},
		{"the level after a solved one is unlocked", "a b c d", "a b", "solved solved current locked"},
		{"everything solved", "a b c", "a b c", "solved solved solved"},
		{"a solved level is never locked", "a b c d", "c", "current current solved current"},
		{"every level before a solved one stays unlocked", "a b c d e", "d", "current current current solved current"},
		{"the last level solved", "a b c", "c", "current current solved"},
		{"B solved and C open", "a b c", "a b", "solved solved current"},
		{"X inserted between B and C: X is open and C is locked", "a b x c", "a b", "solved solved current locked"},
		{"a reorder keeps earlier levels and solved levels unlocked", "c a d b", "a b", "current solved current solved"},
		{"a reorder can lock an open level again", "a d b c", "a", "solved current locked locked"},
		{"a solve of a level that is not listed unlocks nothing", "a b c", "gone", "current locked locked"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			states := unlockStates(unlockList(tc.order), unlockRows(tc.solved))
			var want []unlockState
			for _, state := range strings.Fields(tc.want) {
				want = append(want, unlockState(state))
			}
			if !slices.Equal(states, want) {
				t.Errorf("states of %q with %q solved: %q, want %q", tc.order, tc.solved, states, want)
			}
		})
	}
}

// Every set of solved levels of every pathway of up to eight, against the words
// of HR-U1.
func TestUnlockStatesForEverySetOfSolvedLevels(t *testing.T) {
	ids := []string{"a", "b", "c", "d", "e", "f", "g", "h"}
	for length := range len(ids) + 1 {
		order := strings.Join(ids[:length], " ")
		for mask := range 1 << length {
			var solved []string
			for i := range length {
				if mask&(1<<i) != 0 {
					solved = append(solved, ids[i])
				}
			}
			states := unlockStates(unlockList(order), unlockRows(strings.Join(solved, " ")))
			if len(states) != length {
				t.Fatalf("%d states for %d levels", len(states), length)
			}
			for i := range length {
				itself := mask&(1<<i) != 0
				before := i > 0 && mask&(1<<(i-1)) != 0
				later := mask>>(i+1) != 0
				want := unlockLocked
				switch {
				case itself:
					want = unlockSolved
				case i == 0 || before || later:
					want = unlockCurrent
				}
				if states[i] != want {
					t.Errorf("position %d of %q with %q solved: %q, want %q", i+1, order, solved, states[i], want)
				}
			}
		}
	}
}

// HR-U2: the progress rows are taken by level ID, so a solve of any version
// counts for the listed one: here of an earlier version of a, and of the listed
// version of b.
func TestUnlockStatesCountASolveOfAnyVersion(t *testing.T) {
	levels := []rules.Level{{ID: "a", Version: 3}, {ID: "b", Version: 2}, {ID: "c", Version: 1}, {ID: "d", Version: 1}}
	rows := []store.Progress{
		{LevelID: "a", LevelVersion: 1, BestBlocks: 4},
		{LevelID: "b", LevelVersion: 2, BestBlocks: 5},
	}
	solved := unlockByLevel(rows)
	if want := map[string]store.Progress{"a": rows[0], "b": rows[1]}; !maps.Equal(solved, want) {
		t.Fatalf("rows by level %v, want %v", solved, want)
	}
	got := unlockStates(levels, solved)
	want := []unlockState{unlockSolved, unlockSolved, unlockCurrent, unlockLocked}
	if !slices.Equal(got, want) {
		t.Errorf("states %q, want %q", got, want)
	}
}
