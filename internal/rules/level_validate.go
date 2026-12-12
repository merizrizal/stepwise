package rules

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// ParseLevel reads a level from JSON and checks it against the level rules. A
// document with any problem yields the zero Level and a ValidationErrors value that
// lists every problem found, in one fixed order: first the structural problems, in
// the order ParseLevelDocument reports them, then the level-rule problems, in the
// order of checkLevelRules. A rule runs only on values that were read without a
// structural problem, so a value that failed to parse never produces a rule problem
// through its zero value.
//
// A nil error means that the level passed the level rules. It does not mean that
// the solution is valid or that it reaches the goal. The solution is not checked
// here; that check is made separately, on a level that has passed this function.
func ParseLevel(data []byte) (Level, error) {
	level, structural, read := readLevel(data)
	problems := structural
	if read {
		problems = append(problems, checkLevelRules(level, structural)...)
	}
	if len(problems) > 0 {
		return Level{}, problems
	}
	return level, nil
}

// validateLevel checks a level that was not read from a document, so every value of
// it is taken as read. It returns every problem found, or nil when there is none.
func validateLevel(level Level) ValidationErrors {
	return checkLevelRules(level, nil)
}

// checkLevelRules checks a parsed level against the level rules and returns every
// problem found, or nil when there is none. structural holds the structural problems
// of the document that the level was read from, or nil when there are none.
//
// The rules are applied in one fixed order: the schema version, the id, the version,
// the pathway, the grid sides, the squareness of the grid, the walls, the start, the
// goal, the walls on the start or the goal, the repeated walls, the start and the
// goal together, the start direction, the allowed blocks, the nesting, the max blocks
// and the star target. Within a rule, values are checked in index order, and the
// walls are checked before the start and the goal.
//
// A rule reads only the values listed for it below. It runs only when each of them
// was read without a structural problem at its path, above it or beneath it. A
// duplicate or an unexpected member name does not make a value unreadable, because
// the first occurrence of a name is the one that is read. The inputs of the rules
// are:
//
//	schema_version          schema_version
//	id                      id
//	version                 version
//	pathway                 pathway
//	grid sides              pathway (its range), grid.width and grid.height
//	grid square             grid.width and grid.height
//	walls inside the grid   walls[i].x and walls[i].y, and the grid sides
//	start inside the grid   start.x and start.y, and the grid sides
//	goal inside the grid    goal.x and goal.y, and the grid sides
//	wall on start or goal   walls[i].x and walls[i].y, and the start or goal cell
//	wall repeated           walls[i].x and walls[i].y; only walls read cleanly are earlier walls
//	start equal to goal     start.x, start.y, goal.x and goal.y
//	start direction         start.direction
//	allowed blocks empty    allowed_blocks, as a whole list
//	allowed block name      allowed_blocks[i]; a name repeats an earlier one only if both were read
//	nesting on explorer     pathway and nesting_allowed
//	nesting needs repeat    nesting_allowed and allowed_blocks, as a whole list
//	max blocks              pathway (its range), max_blocks
//	star target             star_target and max_blocks
func checkLevelRules(level Level, structural ValidationErrors) ValidationErrors {
	var problems ValidationErrors
	add := func(path, message string) {
		problems = append(problems, ValidationError{Code: CodeInvalidValue, Path: path, Message: message})
	}
	unreadable := unreadablePaths(structural)
	readable := func(paths ...string) bool {
		for _, path := range paths {
			for _, bad := range unreadable {
				if related(path, bad) {
					return false
				}
			}
		}
		return true
	}

	if readable("schema_version") && level.SchemaVersion != 1 {
		add("schema_version", "must be 1")
	}
	if readable("id") && !validLevelID(level.ID) {
		add("id", "must be 1 to 64 characters: lowercase letters and digits, in groups separated by single hyphens")
	}
	if readable("version") && level.Version < 1 {
		add("version", "must be at least 1")
	}

	sideMin, sideMax, blocksMax, knownPathway := pathwayLimits(level.Pathway)
	if readable("pathway") && !knownPathway {
		add("pathway", `must be "explorer" or "builder"`)
	}
	pathwayOK := knownPathway && readable("pathway")
	if pathwayOK && readable("grid.width") && !withinRange(level.Grid.Width, sideMin, sideMax) {
		add("grid.width", fmt.Sprintf("must be from %d to %d", sideMin, sideMax))
	}
	if pathwayOK && readable("grid.height") && !withinRange(level.Grid.Height, sideMin, sideMax) {
		add("grid.height", fmt.Sprintf("must be from %d to %d", sideMin, sideMax))
	}
	gridOK := readable("grid.width", "grid.height")
	if gridOK && level.Grid.Width != level.Grid.Height {
		add("grid", "width and height must be equal")
	}

	for i, wall := range level.Walls {
		cell := indexPath("walls", i)
		if gridOK && readable(cell+".x", cell+".y") && !insideGrid(wall.X, wall.Y, level.Grid) {
			add(cell, "must be inside the grid")
		}
	}
	if gridOK && readable("start.x", "start.y") && !insideGrid(level.Start.X, level.Start.Y, level.Grid) {
		add("start", "must be inside the grid")
	}
	if gridOK && readable("goal.x", "goal.y") && !insideGrid(level.Goal.X, level.Goal.Y, level.Grid) {
		add("goal", "must be inside the grid")
	}

	// A wall is reported at most once: a wall on the start or the goal is reported as
	// such, and otherwise a wall that repeats an earlier one is reported. A wall that
	// was not read cleanly is skipped, and it is not an earlier wall for a later one.
	// The start or the goal is compared only when it was read cleanly.
	startOK := readable("start.x", "start.y")
	goalOK := readable("goal.x", "goal.y")
	seenWalls := make(map[Cell]bool, len(level.Walls))
	for i, wall := range level.Walls {
		cell := indexPath("walls", i)
		if !readable(cell+".x", cell+".y") {
			continue
		}
		onStart := startOK && wall.X == level.Start.X && wall.Y == level.Start.Y
		onGoal := goalOK && wall.X == level.Goal.X && wall.Y == level.Goal.Y
		repeated := seenWalls[wall]
		seenWalls[wall] = true
		switch {
		case onStart || onGoal:
			add(cell, "must not be on the start or the goal cell")
		case repeated:
			add(cell, "repeats an earlier wall")
		}
	}

	if readable("start.x", "start.y", "goal.x", "goal.y") && level.Start.X == level.Goal.X && level.Start.Y == level.Goal.Y {
		add("goal", "must not be the same cell as the start")
	}

	if readable("start.direction") && !validDirection(level.Start.Direction) {
		add("start.direction", `must be "north", "east", "south" or "west"`)
	}

	if readable("allowed_blocks") && len(level.AllowedBlocks) == 0 {
		add("allowed_blocks", "must list at least one block")
	}
	// A block name is reported at most once: an unknown name is reported as such,
	// and otherwise a name that repeats an earlier one is reported.
	seenBlocks := make(map[string]bool, len(level.AllowedBlocks))
	for i, name := range level.AllowedBlocks {
		path := indexPath("allowed_blocks", i)
		if !readable(path) {
			continue
		}
		repeated := seenBlocks[name]
		seenBlocks[name] = true
		switch {
		case !validBlockName(name):
			add(path, `must be "move", "turn_left", "turn_right" or "repeat"`)
		case repeated:
			add(path, "repeats an earlier block")
		}
	}

	if readable("pathway", "nesting_allowed") && level.Pathway == "explorer" && level.NestingAllowed {
		add("nesting_allowed", "must be false on an explorer level")
	}
	if readable("nesting_allowed", "allowed_blocks") && level.NestingAllowed && !listContains(level.AllowedBlocks, "repeat") {
		add("nesting_allowed", `needs "repeat" in allowed_blocks`)
	}

	if pathwayOK && readable("max_blocks") && !withinRange(level.MaxBlocks, 1, blocksMax) {
		add("max_blocks", fmt.Sprintf("must be from 1 to %d", blocksMax))
	}

	if level.StarTarget != nil && readable("star_target", "max_blocks") && !withinRange(*level.StarTarget, 1, level.MaxBlocks) {
		add("star_target", "must be from 1 to max_blocks")
	}

	return problems
}

// unreadablePaths returns the paths of the structural problems that make a value
// unreadable. A duplicate or an unexpected member name is left out.
func unreadablePaths(structural ValidationErrors) []string {
	var paths []string
	for _, problem := range structural {
		if problem.Code == CodeDuplicateMember || problem.Code == CodeUnexpectedMember {
			continue
		}
		paths = append(paths, problem.Path)
	}
	return paths
}

// related reports whether path and other are the same path, or whether one lies
// beneath the other. "grid" is related to "grid.width", and "walls[1]" to
// "walls[1].x", but "walls[1]" is not related to "walls[10]".
func related(path, other string) bool {
	return path == other || beneath(path, other) || beneath(other, path)
}

// beneath reports whether path goes on from ancestor with a member name or an index.
func beneath(path, ancestor string) bool {
	return strings.HasPrefix(path, ancestor+".") || strings.HasPrefix(path, ancestor+"[")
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
