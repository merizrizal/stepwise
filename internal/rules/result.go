package rules

import (
	"fmt"
	"strconv"
	"strings"
)

// Result is the outcome of one run, with the star and the block count of its
// program. Steps is the trace of the run.
type Result struct {
	Outcome    Outcome
	Star       bool
	BlockCount int
	Steps      []TraceEntry
}

// ComputeResult runs the validated program v on level and returns the result of
// the run. The block count is the whole program as written, including blocks that
// did not run after the goal was reached. When Run refuses the program, ComputeResult
// returns the zero Result and the error of Run.
func ComputeResult(v ValidatedProgram, level Level) (Result, error) {
	trace, err := Run(v, level)
	if err != nil {
		return Result{}, err
	}
	blockCount := CountBlocks(v.program)
	return Result{
		Outcome:    trace.Outcome,
		Star:       starEarned(trace.Outcome, level, blockCount),
		BlockCount: blockCount,
		Steps:      trace.Steps,
	}, nil
}

// starEarned reports whether a run that ended with outcome, on level, earns a star
// for a program of blockCount blocks. Only a run that reaches the goal can earn a
// star, and only on a level with a star target that the block count does not
// exceed. A level without a star target never earns one. The steps of the trace
// do not take part.
func starEarned(outcome Outcome, level Level, blockCount int) bool {
	return outcome == OutcomeReachedGoal && level.StarTarget != nil && blockCount <= *level.StarTarget
}

// EncodeResult returns r as compact canonical JSON with the members outcome, star,
// block_count and steps, in that order. There is no insignificant whitespace and no
// trailing newline. Steps is always an array, so a nil or empty slice is written as
// [].
//
// An outcome, an event or a direction that is not one of the named constants is an
// error. EncodeResult then returns nil bytes, never a partial document.
func EncodeResult(r Result) ([]byte, error) {
	if !knownOutcome(r.Outcome) {
		return nil, fmt.Errorf("cannot encode unknown outcome %q", string(r.Outcome))
	}
	var b strings.Builder
	b.WriteString(`{"outcome":"`)
	b.WriteString(string(r.Outcome))
	b.WriteString(`","star":`)
	b.WriteString(strconv.FormatBool(r.Star))
	b.WriteString(`,"block_count":`)
	b.WriteString(strconv.Itoa(r.BlockCount))
	b.WriteString(`,"steps":`)
	if err := writeSteps(&b, r.Steps); err != nil {
		return nil, err
	}
	b.WriteString(`}`)
	return []byte(b.String()), nil
}

// writeSteps writes steps as a JSON array, in order.
func writeSteps(b *strings.Builder, steps []TraceEntry) error {
	b.WriteString(`[`)
	for i, step := range steps {
		if i > 0 {
			b.WriteString(`,`)
		}
		if err := writeStep(b, step); err != nil {
			return err
		}
	}
	b.WriteString(`]`)
	return nil
}

// writeStep writes one step as a JSON object, with its members in their fixed order.
func writeStep(b *strings.Builder, step TraceEntry) error {
	if !knownEvent(step.Event) {
		return fmt.Errorf("cannot encode unknown event %q", string(step.Event))
	}
	if _, ok := directionNamed(string(step.Direction)); !ok {
		return fmt.Errorf("cannot encode unknown direction %q", string(step.Direction))
	}
	b.WriteString(`{"step":`)
	b.WriteString(strconv.Itoa(step.Step))
	b.WriteString(`,"block":`)
	writeBlockPath(b, step.Block)
	b.WriteString(`,"event":"`)
	b.WriteString(string(step.Event))
	b.WriteString(`","position":{"x":`)
	b.WriteString(strconv.Itoa(step.Position.X))
	b.WriteString(`,"y":`)
	b.WriteString(strconv.Itoa(step.Position.Y))
	b.WriteString(`},"direction":"`)
	b.WriteString(string(step.Direction))
	b.WriteString(`"}`)
	return nil
}

// writeBlockPath writes a block path as a JSON array of integers. A nil path is
// written as an empty array.
func writeBlockPath(b *strings.Builder, path []int) {
	b.WriteString(`[`)
	for i, index := range path {
		if i > 0 {
			b.WriteString(`,`)
		}
		b.WriteString(strconv.Itoa(index))
	}
	b.WriteString(`]`)
}

// knownOutcome reports whether o is one of the five outcomes of a run.
func knownOutcome(o Outcome) bool {
	switch o {
	case OutcomeReachedGoal, OutcomeHitWall, OutcomeLeftGrid, OutcomeEndedShort, OutcomeStepLimit:
		return true
	}
	return false
}

// knownEvent reports whether e is one of the events that a step can record.
func knownEvent(e Event) bool {
	switch e {
	case EventMoved, EventTurnedLeft, EventTurnedRight, EventHitWall, EventLeftGrid, EventReachedGoal:
		return true
	}
	return false
}
