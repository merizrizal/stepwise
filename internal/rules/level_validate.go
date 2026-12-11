package rules

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// ParseLevel reads a level from JSON and checks it against the level rules. A
// document with any problem yields the zero Level and a ValidationErrors value
// that lists every problem found, in a fixed order. A problem found while
// reading the document is returned in the same way, unchanged.
//
// A nil error means that the level passed the level rules. It does not mean that
// the solution is valid or that it reaches the goal. The solution is not checked
// here; that check is made separately, on a level that has passed this function.
func ParseLevel(data []byte) (Level, error) {
	level, err := ParseLevelDocument(data)
	if err != nil {
		return Level{}, err
	}
	if problems := validateLevel(level); len(problems) > 0 {
		return Level{}, problems
	}
	return level, nil
}

// validateLevel checks a parsed level against the level rules and returns every
// problem found, or nil when there is none. The rules are applied in one fixed
// order. Within a rule, values are checked in index order, and the walls are
// checked before the start and the goal.
func validateLevel(level Level) ValidationErrors {
	var problems ValidationErrors
	add := func(path, message string) {
		problems = append(problems, ValidationError{Code: CodeInvalidValue, Path: path, Message: message})
	}

	if level.SchemaVersion != 1 {
		add("schema_version", "must be 1")
	}
	if !validLevelID(level.ID) {
		add("id", "must be 1 to 64 characters: lowercase letters and digits, in groups separated by single hyphens")
	}
	if level.Version < 1 {
		add("version", "must be at least 1")
	}

	sideMin, sideMax, blocksMax, pathwayOK := pathwayLimits(level.Pathway)
	if !pathwayOK {
		add("pathway", `must be "explorer" or "builder"`)
	} else {
		if !withinRange(level.Grid.Width, sideMin, sideMax) {
			add("grid.width", fmt.Sprintf("must be from %d to %d", sideMin, sideMax))
		}
		if !withinRange(level.Grid.Height, sideMin, sideMax) {
			add("grid.height", fmt.Sprintf("must be from %d to %d", sideMin, sideMax))
		}
	}
	if level.Grid.Width != level.Grid.Height {
		add("grid", "width and height must be equal")
	}

	for i, wall := range level.Walls {
		if !insideGrid(wall.X, wall.Y, level.Grid) {
			add(indexPath("walls", i), "must be inside the grid")
		}
	}
	if !insideGrid(level.Start.X, level.Start.Y, level.Grid) {
		add("start", "must be inside the grid")
	}
	if !insideGrid(level.Goal.X, level.Goal.Y, level.Grid) {
		add("goal", "must be inside the grid")
	}

	// A wall is reported at most once: a wall on the start or the goal is reported
	// as such, and otherwise a wall that repeats an earlier one is reported.
	seenWalls := make(map[Cell]bool, len(level.Walls))
	for i, wall := range level.Walls {
		onStart := wall.X == level.Start.X && wall.Y == level.Start.Y
		onGoal := wall.X == level.Goal.X && wall.Y == level.Goal.Y
		repeated := seenWalls[wall]
		seenWalls[wall] = true
		switch {
		case onStart || onGoal:
			add(indexPath("walls", i), "must not be on the start or the goal cell")
		case repeated:
			add(indexPath("walls", i), "repeats an earlier wall")
		}
	}

	if level.Start.X == level.Goal.X && level.Start.Y == level.Goal.Y {
		add("goal", "must not be the same cell as the start")
	}

	if !validDirection(level.Start.Direction) {
		add("start.direction", `must be "north", "east", "south" or "west"`)
	}

	if len(level.AllowedBlocks) == 0 {
		add("allowed_blocks", "must list at least one block")
	}
	// A block name is reported at most once: an unknown name is reported as such,
	// and otherwise a name that repeats an earlier one is reported.
	seenBlocks := make(map[string]bool, len(level.AllowedBlocks))
	for i, name := range level.AllowedBlocks {
		repeated := seenBlocks[name]
		seenBlocks[name] = true
		switch {
		case !validBlockName(name):
			add(indexPath("allowed_blocks", i), `must be "move", "turn_left", "turn_right" or "repeat"`)
		case repeated:
			add(indexPath("allowed_blocks", i), "repeats an earlier block")
		}
	}

	if level.Pathway == "explorer" && level.NestingAllowed {
		add("nesting_allowed", "must be false on an explorer level")
	}
	if level.NestingAllowed && !listContains(level.AllowedBlocks, "repeat") {
		add("nesting_allowed", `needs "repeat" in allowed_blocks`)
	}

	if pathwayOK && !withinRange(level.MaxBlocks, 1, blocksMax) {
		add("max_blocks", fmt.Sprintf("must be from 1 to %d", blocksMax))
	}

	if level.StarTarget != nil && !withinRange(*level.StarTarget, 1, level.MaxBlocks) {
		add("star_target", "must be from 1 to max_blocks")
	}

	return problems
}

// pathwayLimits gives the allowed side range of the grid and the largest allowed
// max_blocks for a pathway. The last result is false for any other pathway.
func pathwayLimits(pathway string) (sideMin, sideMax, blocksMax int, ok bool) {
	switch pathway {
	case "explorer":
		return 5, 6, 12, true
	case "builder":
		return 6, 8, 20, true
	}
	return 0, 0, 0, false
}

// validLevelID reports whether id has 1 to 64 characters, counted in runes, and
// whether it is made of groups of lowercase ASCII letters and digits separated by
// single hyphens. The check is written by hand, without a regular expression.
func validLevelID(id string) bool {
	if n := utf8.RuneCountInString(id); n < 1 || n > 64 {
		return false
	}
	for _, group := range strings.Split(id, "-") {
		if group == "" {
			return false
		}
		for i := 0; i < len(group); i++ {
			c := group[i]
			if (c < 'a' || c > 'z') && (c < '0' || c > '9') {
				return false
			}
		}
	}
	return true
}

// insideGrid reports whether the cell at x, y lies inside a grid of the given size.
func insideGrid(x, y int, grid Grid) bool {
	return x >= 0 && x < grid.Width && y >= 0 && y < grid.Height
}

// withinRange reports whether v lies from lo to hi, both included.
func withinRange(v, lo, hi int) bool {
	return v >= lo && v <= hi
}

// validDirection reports whether direction is one of the four compass names.
func validDirection(direction string) bool {
	switch direction {
	case "north", "east", "south", "west":
		return true
	}
	return false
}

// validBlockName reports whether name is one of the four block names.
func validBlockName(name string) bool {
	switch name {
	case "move", "turn_left", "turn_right", "repeat":
		return true
	}
	return false
}

// listContains reports whether list holds want.
func listContains(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}
