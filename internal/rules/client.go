package rules

import (
	"cmp"
	"encoding/json"
	"errors"
	"slices"
)

// ClientLevel is the form of a level that may be sent to a client. Its members are
// the public members of a level and nothing else. No field can hold a program, so a
// reference solution cannot be attached to this form by mistake.
//
// A ClientLevel is made by ToClient and written by EncodeClientLevel.
type ClientLevel struct {
	SchemaVersion  int          `json:"schema_version"`
	ID             string       `json:"id"`
	Version        int          `json:"version"`
	Pathway        string       `json:"pathway"`
	Grid           clientGrid   `json:"grid"`
	Walls          []clientCell `json:"walls"`
	Start          clientStart  `json:"start"`
	Goal           clientCell   `json:"goal"`
	AllowedBlocks  []string     `json:"allowed_blocks"`
	NestingAllowed bool         `json:"nesting_allowed"`
	MaxBlocks      int          `json:"max_blocks"`

	// StarTarget is nil when the level has no star target. The member is then
	// omitted from the encoded form.
	StarTarget *int `json:"star_target,omitempty"`
}

// clientGrid, clientCell and clientStart are the nested members of ClientLevel. They
// are separate from Grid, Cell and Start so that the JSON names are fixed here.
type clientGrid struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

type clientCell struct {
	X int `json:"x"`
	Y int `json:"y"`
}

type clientStart struct {
	X         int    `json:"x"`
	Y         int    `json:"y"`
	Direction string `json:"direction"`
}

// ToClient returns the client form of level. The level must pass the level rules.
// When it does not, ToClient returns the zero ClientLevel and a plain error, which
// is not a ValidationErrors value, in the same way that ValidateProgram refuses a
// level that has not passed. The solution of the level is not read.
//
// The walls are copied and sorted by y, then by x. The allowed blocks are kept in
// the fixed order move, turn_left, turn_right, repeat. The star target is copied
// when the level has one. The level itself is not changed.
func ToClient(level Level) (ClientLevel, error) {
	if problems := validateLevel(level); len(problems) > 0 {
		return ClientLevel{}, errors.New("the level has not passed the level rules")
	}

	walls := make([]clientCell, 0, len(level.Walls))
	for _, wall := range level.Walls {
		walls = append(walls, clientCell{X: wall.X, Y: wall.Y})
	}
	slices.SortFunc(walls, func(a, b clientCell) int {
		return cmp.Or(cmp.Compare(a.Y, b.Y), cmp.Compare(a.X, b.X))
	})

	allowed := make([]string, 0, len(level.AllowedBlocks))
	for _, name := range []string{string(BlockMove), string(BlockTurnLeft), string(BlockTurnRight), string(BlockRepeat)} {
		if listContains(level.AllowedBlocks, name) {
			allowed = append(allowed, name)
		}
	}

	client := ClientLevel{
		SchemaVersion:  level.SchemaVersion,
		ID:             level.ID,
		Version:        level.Version,
		Pathway:        level.Pathway,
		Grid:           clientGrid{Width: level.Grid.Width, Height: level.Grid.Height},
		Walls:          walls,
		Start:          clientStart{X: level.Start.X, Y: level.Start.Y, Direction: level.Start.Direction},
		Goal:           clientCell{X: level.Goal.X, Y: level.Goal.Y},
		AllowedBlocks:  allowed,
		NestingAllowed: level.NestingAllowed,
		MaxBlocks:      level.MaxBlocks,
	}
	if level.StarTarget != nil {
		target := *level.StarTarget
		client.StarTarget = &target
	}
	return client, nil
}

// EncodeClientLevel returns c as compact JSON. The members are written in the order
// of ClientLevel, with no insignificant whitespace and no trailing newline. The
// output depends only on c, so the same ClientLevel always gives the same bytes.
// Walls and allowed_blocks are always written as arrays, so a nil slice is written
// as [].
func EncodeClientLevel(c ClientLevel) ([]byte, error) {
	if c.Walls == nil {
		c.Walls = []clientCell{}
	}
	if c.AllowedBlocks == nil {
		c.AllowedBlocks = []string{}
	}
	return json.Marshal(c)
}
