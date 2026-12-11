package rules

import "errors"

// MaxSteps is the largest number of steps that one run may execute. A run that
// needs one more step ends with OutcomeStepLimit, and that step is not executed.
const MaxSteps = 200

// Outcome is the single outcome of a run.
type Outcome string

// The five outcomes of a run.
const (
	OutcomeReachedGoal Outcome = "reached_goal"
	OutcomeHitWall     Outcome = "hit_wall"
	OutcomeLeftGrid    Outcome = "left_grid"
	OutcomeEndedShort  Outcome = "ended_short"
	OutcomeStepLimit   Outcome = "step_limit"
)

// Event names what one step did.
type Event string

// The events that a step can record.
const (
	EventMoved       Event = "moved"
	EventTurnedLeft  Event = "turned_left"
	EventTurnedRight Event = "turned_right"
	EventHitWall     Event = "hit_wall"
	EventLeftGrid    Event = "left_grid"
	EventReachedGoal Event = "reached_goal"
)

// Direction is one of the four compass directions. Its values are the names that
// a level uses for its start direction.
type Direction string

// The four compass directions.
const (
	DirectionNorth Direction = "north"
	DirectionEast  Direction = "east"
	DirectionSouth Direction = "south"
	DirectionWest  Direction = "west"
)

// Position is a cell on the grid. The origin is the top-left cell, x grows east
// and y grows south.
type Position struct {
	X, Y int
}

// TraceEntry is one step of a run.
type TraceEntry struct {
	// Step is the number of the step, counted from 1.
	Step int
	// Block is the path of the primitive block that ran, counted from 0. The path
	// [2] is the third top-level block, and [2, 0] is the first block in its body.
	Block []int
	// Event is what the step did.
	Event Event
	// Position is the position after the step.
	Position Position
	// Direction is the direction after the step.
	Direction Direction
}

// Trace is the outcome and the steps of one run. Steps is never nil: a run that
// executes no step has an empty, non-nil slice.
type Trace struct {
	Outcome Outcome
	Steps   []TraceEntry
}

// Run runs the validated program v on level and returns the outcome of the run
// and its trace.
//
// A nil error means that the run produced exactly one outcome, and that the trace
// holds every step up to that outcome. It does not mean that the program reaches
// the goal with a star, and it does not check the program's solution. The program
// is checked against the level given here before it runs, so a program that was
// validated for another level is refused. A failed call returns the zero Trace and
// an error, and never an outcome. Run reads v and level and changes neither.
func Run(v ValidatedProgram, level Level) (Trace, error) {
	if !v.valid {
		return Trace{}, errors.New("the program has not been validated")
	}
	if _, err := ValidateProgram(v.program, level); err != nil {
		return Trace{}, err
	}
	start, ok := directionNamed(level.Start.Direction)
	if !ok {
		return Trace{}, errors.New("the start direction is not one of the four compass directions")
	}
	r := &runner{
		level: level,
		pos:   Position{X: level.Start.X, Y: level.Start.Y},
		dir:   start,
		steps: make([]TraceEntry, 0),
	}
	if err := r.runBlocks(v.program.Blocks, nil); err != nil {
		return Trace{}, err
	}
	if !r.stopped {
		r.outcome = OutcomeEndedShort
	}
	return Trace{Outcome: r.outcome, Steps: r.steps}, nil
}

// runner holds the state of one run. Run creates it as a local value, so two
// runs never share state.
type runner struct {
	level   Level
	pos     Position
	dir     Direction
	steps   []TraceEntry
	outcome Outcome
	stopped bool
}

// finish ends the run with outcome. After it, no block runs and no entry is added.
func (r *runner) finish(outcome Outcome) {
	r.outcome = outcome
	r.stopped = true
}

// runBlocks runs the blocks of list in order. path is the path of the repeat block
// that owns list, and it is nil for the top-level list. A repeat block runs its
// body count times. Once the run has stopped, no further block runs.
func (r *runner) runBlocks(list []Block, path []int) error {
	for i, block := range list {
		if r.stopped {
			return nil
		}
		blockPath := appendIndex(path, i)
		switch block.Type {
		case BlockRepeat:
			for n := 0; n < block.Count && !r.stopped; n++ {
				if err := r.runBlocks(block.Body, blockPath); err != nil {
					return err
				}
			}
		case BlockMove, BlockTurnLeft, BlockTurnRight:
			if err := r.primitive(block.Type, blockPath); err != nil {
				return err
			}
		default:
			return errors.New("the block type is not known to the interpreter")
		}
	}
	return nil
}

// primitive executes one move or one turn. Before it runs, the step limit is
// checked. When MaxSteps steps have run, the run ends with OutcomeStepLimit, the
// block is not executed, and it gets no entry.
func (r *runner) primitive(typ BlockType, path []int) error {
	if len(r.steps) >= MaxSteps {
		r.finish(OutcomeStepLimit)
		return nil
	}
	switch typ {
	case BlockMove:
		return r.move(path)
	case BlockTurnLeft:
		next, ok := turnedLeft(r.dir)
		if !ok {
			return errors.New("the direction is not one of the four compass directions")
		}
		r.dir = next
		r.record(path, EventTurnedLeft)
		return nil
	case BlockTurnRight:
		next, ok := turnedRight(r.dir)
		if !ok {
			return errors.New("the direction is not one of the four compass directions")
		}
		r.dir = next
		r.record(path, EventTurnedRight)
		return nil
	}
	return errors.New("the block type is not a primitive block")
}

// move executes one move. The target cell is checked in this order: a target
// outside the grid ends the run with left_grid, and the position stays where it
// was. A target that is a wall ends the run with hit_wall, and the position stays
// where it was. Any other target becomes the position. If that target is the
// goal, the run ends with reached_goal.
func (r *runner) move(path []int) error {
	dx, dy, ok := directionVector(r.dir)
	if !ok {
		return errors.New("the direction is not one of the four compass directions")
	}
	target := Position{X: r.pos.X + dx, Y: r.pos.Y + dy}
	switch {
	case !insideGrid(target.X, target.Y, r.level.Grid):
		r.record(path, EventLeftGrid)
		r.finish(OutcomeLeftGrid)
	case r.isWall(target):
		r.record(path, EventHitWall)
		r.finish(OutcomeHitWall)
	case target.X == r.level.Goal.X && target.Y == r.level.Goal.Y:
		r.pos = target
		r.record(path, EventReachedGoal)
		r.finish(OutcomeReachedGoal)
	default:
		r.pos = target
		r.record(path, EventMoved)
	}
	return nil
}

// isWall reports whether p is one of the wall cells of the level. It scans the
// walls in order and keeps no map.
func (r *runner) isWall(p Position) bool {
	for _, wall := range r.level.Walls {
		if wall.X == p.X && wall.Y == p.Y {
			return true
		}
	}
	return false
}

// record appends one entry for the step that has just run. path is the path of
// the block that ran. It is a fresh slice, and no other entry holds it.
func (r *runner) record(path []int, event Event) {
	r.steps = append(r.steps, TraceEntry{
		Step:      len(r.steps) + 1,
		Block:     path,
		Event:     event,
		Position:  r.pos,
		Direction: r.dir,
	})
}

// appendIndex returns a new path: a copy of path with index added at its end. The
// copy shares no memory with path.
func appendIndex(path []int, index int) []int {
	out := make([]int, len(path)+1)
	copy(out, path)
	out[len(path)] = index
	return out
}

// directionVector returns the change of position made by one move in direction d.
// The last result is false for any value that is not one of the four directions.
func directionVector(d Direction) (dx, dy int, ok bool) {
	switch d {
	case DirectionNorth:
		return 0, -1, true
	case DirectionEast:
		return 1, 0, true
	case DirectionSouth:
		return 0, 1, true
	case DirectionWest:
		return -1, 0, true
	}
	return 0, 0, false
}

// turnedLeft returns the direction after a left turn from d. The last result is
// false for any value that is not one of the four directions.
func turnedLeft(d Direction) (Direction, bool) {
	switch d {
	case DirectionNorth:
		return DirectionWest, true
	case DirectionWest:
		return DirectionSouth, true
	case DirectionSouth:
		return DirectionEast, true
	case DirectionEast:
		return DirectionNorth, true
	}
	return "", false
}

// turnedRight returns the direction after a right turn from d. The last result is
// false for any value that is not one of the four directions.
func turnedRight(d Direction) (Direction, bool) {
	switch d {
	case DirectionNorth:
		return DirectionEast, true
	case DirectionEast:
		return DirectionSouth, true
	case DirectionSouth:
		return DirectionWest, true
	case DirectionWest:
		return DirectionNorth, true
	}
	return "", false
}

// directionNamed returns the direction with the given name. The last result is
// false when name is not one of the four compass names.
func directionNamed(name string) (Direction, bool) {
	switch d := Direction(name); d {
	case DirectionNorth, DirectionEast, DirectionSouth, DirectionWest:
		return d, true
	}
	return "", false
}
