package rules

import (
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// clientAllowlist is the allowlist of the client form: the top-level members of an
// encoded ClientLevel, in the order they are written. star_target is in the list
// but is omitted when the level has none.
func clientAllowlist() []string {
	return []string{
		"schema_version", "id", "version", "pathway", "grid", "walls", "start", "goal",
		"allowed_blocks", "nesting_allowed", "max_blocks", "star_target",
	}
}

// clientExpectation is the hand-derived result for one valid fixture. The text is
// written from the fixture file, not produced by the code under test.
type clientExpectation struct {
	file       string
	starTarget bool
	encoded    string
}

// clientExpectations lists the hand-derived results, one for each file of valid/.
func clientExpectations() []clientExpectation {
	return []clientExpectation{
		{
			file:       "builder-turns-and-repeat.json",
			starTarget: true,
			encoded:    `{"schema_version":1,"id":"builder-turns-and-repeat","version":1,"pathway":"builder","grid":{"width":6,"height":6},"walls":[{"x":4,"y":4}],"start":{"x":0,"y":0,"direction":"east"},"goal":{"x":2,"y":2},"allowed_blocks":["move","turn_left","turn_right","repeat"],"nesting_allowed":true,"max_blocks":20,"star_target":5}`,
		},
		{
			file:       "explorer-no-star-target.json",
			starTarget: false,
			encoded:    `{"schema_version":1,"id":"explorer-no-star-target","version":1,"pathway":"explorer","grid":{"width":5,"height":5},"walls":[{"x":2,"y":1}],"start":{"x":0,"y":0,"direction":"east"},"goal":{"x":4,"y":0},"allowed_blocks":["move","turn_left","turn_right"],"nesting_allowed":false,"max_blocks":12}`,
		},
		{
			file:       "explorer-star-beatable.json",
			starTarget: true,
			encoded:    `{"schema_version":1,"id":"explorer-star-beatable","version":1,"pathway":"explorer","grid":{"width":5,"height":5},"walls":[{"x":2,"y":1}],"start":{"x":0,"y":0,"direction":"east"},"goal":{"x":2,"y":0},"allowed_blocks":["move","turn_left","turn_right"],"nesting_allowed":false,"max_blocks":12,"star_target":4}`,
		},
		{
			file:       "explorer-straight-run.json",
			starTarget: true,
			encoded:    `{"schema_version":1,"id":"explorer-straight-run","version":1,"pathway":"explorer","grid":{"width":5,"height":5},"walls":[{"x":2,"y":1}],"start":{"x":0,"y":0,"direction":"east"},"goal":{"x":4,"y":0},"allowed_blocks":["move","turn_left","turn_right"],"nesting_allowed":false,"max_blocks":12,"star_target":4}`,
		},
	}
}

// clientExpectationFor returns the expectation of one fixture file. It fails the
// test when the file has none, so a fixture added to valid/ must get one.
func clientExpectationFor(t *testing.T, file string) clientExpectation {
	t.Helper()
	for _, expectation := range clientExpectations() {
		if expectation.file == file {
			return expectation
		}
	}
	t.Fatalf("no hand-derived client form for fixture %s", file)
	return clientExpectation{}
}

// clientEncode converts level and encodes the result. It fails the test when the
// conversion or the encoding returns an error.
func clientEncode(t *testing.T, level Level) []byte {
	t.Helper()
	client, err := ToClient(level)
	if err != nil {
		t.Fatalf("ToClient returned error: %v", err)
	}
	encoded, err := EncodeClientLevel(client)
	if err != nil {
		t.Fatalf("EncodeClientLevel returned error: %v", err)
	}
	return encoded
}

// clientMemberNames returns the top-level member names of an encoded object, sorted.
// It fails the test when the encoded form is not a JSON object.
func clientMemberNames(t *testing.T, encoded []byte) []string {
	t.Helper()
	var members map[string]json.RawMessage
	if err := json.Unmarshal(encoded, &members); err != nil {
		t.Fatalf("encoded form is not a JSON object: %v", err)
	}
	names := make([]string, 0, len(members))
	for name := range members {
		names = append(names, name)
	}
	slices.Sort(names)
	return names
}

// clientTypeHoldsProgram reports whether a value of type t can hold a Program or a
// Block, directly, through a field, or through an element, a pointer or a map.
func clientTypeHoldsProgram(t reflect.Type) bool {
	if t == reflect.TypeOf(Program{}) || t == reflect.TypeOf(Block{}) {
		return true
	}
	switch t.Kind() {
	case reflect.Pointer, reflect.Slice, reflect.Array, reflect.Map:
		return clientTypeHoldsProgram(t.Elem())
	case reflect.Struct:
		for i := 0; i < t.NumField(); i++ {
			if clientTypeHoldsProgram(t.Field(i).Type) {
				return true
			}
		}
	}
	return false
}

// TestClientMembersAreTheAllowlistForEveryValidFixture converts every valid fixture,
// encodes the result and decodes it as a generic object. The member set must equal
// the allowlist exactly. Only a level with a star target may have star_target, and
// no encoded form may have a solution member.
func TestClientMembersAreTheAllowlistForEveryValidFixture(t *testing.T) {
	for _, fixture := range solvabilityValidFixtures() {
		t.Run(fixture.name, func(t *testing.T) {
			expectation := clientExpectationFor(t, fixture.name)
			level := mustValidLevel(t, solvabilityFixtureData(t, "valid", fixture.name))
			members := clientMemberNames(t, clientEncode(t, level))

			want := clientAllowlist()
			if !expectation.starTarget {
				want = slices.DeleteFunc(want, func(name string) bool { return name == "star_target" })
			}
			slices.Sort(want)
			if !slices.Equal(members, want) {
				t.Errorf("top-level members = %v, want %v", members, want)
			}
		})
	}
}

// TestClientEncodingMatchesHandDerivedBytes compares the encoded form of every valid
// fixture with its hand-derived text. The text fixes the member order, the walls
// order, the block order and the omission of star_target.
func TestClientEncodingMatchesHandDerivedBytes(t *testing.T) {
	for _, fixture := range solvabilityValidFixtures() {
		t.Run(fixture.name, func(t *testing.T) {
			want := clientExpectationFor(t, fixture.name).encoded
			level := mustValidLevel(t, solvabilityFixtureData(t, "valid", fixture.name))
			if got := string(clientEncode(t, level)); got != want {
				t.Errorf("encoded form\n got %s\nwant %s", got, want)
			}
		})
	}
}

// TestClientOrdersWallsAndAllowedBlocks starts from a level whose walls and allowed
// blocks are written out of order. The walls must come out sorted by y, then by x,
// and the allowed blocks in the fixed order move, turn_left, turn_right, repeat. The
// level itself must keep its wall order.
func TestClientOrdersWallsAndAllowedBlocks(t *testing.T) {
	data := levelDocument(t,
		`"walls": [ { "x": 2, "y": 1 } ]`,
		`"walls": [ { "x": 3, "y": 2 }, { "x": 0, "y": 3 }, { "x": 3, "y": 0 }, { "x": 1, "y": 2 } ]`,
		`"allowed_blocks": ["move", "turn_left", "turn_right"]`,
		`"allowed_blocks": ["turn_right", "repeat", "move", "turn_left"]`,
	)
	level := mustValidLevel(t, data)
	wallsBefore := slices.Clone(level.Walls)

	got := string(clientEncode(t, level))
	want := `{"schema_version":1,"id":"explorer-01","version":1,"pathway":"explorer","grid":{"width":5,"height":5},"walls":[{"x":3,"y":0},{"x":1,"y":2},{"x":3,"y":2},{"x":0,"y":3}],"start":{"x":0,"y":0,"direction":"east"},"goal":{"x":4,"y":0},"allowed_blocks":["move","turn_left","turn_right","repeat"],"nesting_allowed":false,"max_blocks":12,"star_target":4}`
	if got != want {
		t.Errorf("encoded form\n got %s\nwant %s", got, want)
	}
	if !slices.Equal(level.Walls, wallsBefore) {
		t.Errorf("ToClient changed the walls of the level: got %+v, want %+v", level.Walls, wallsBefore)
	}
}

// TestClientRefusesLevelThatFailedLevelRules changes one valid level so that it fails
// the level rules. The conversion must refuse it with a plain error, not a
// ValidationErrors value, and return the zero ClientLevel.
func TestClientRefusesLevelThatFailedLevelRules(t *testing.T) {
	cases := []struct {
		name   string
		change func(*Level)
	}{
		{name: "goal outside the grid", change: func(level *Level) { level.Goal = Cell{X: 9, Y: 0} }},
		{name: "no allowed blocks", change: func(level *Level) { level.AllowedBlocks = nil }},
		{name: "star target above max blocks", change: func(level *Level) {
			target := 13
			level.StarTarget = &target
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			level := mustValidLevel(t, solvabilityFixtureData(t, "valid", "explorer-straight-run.json"))
			tc.change(&level)

			client, err := ToClient(level)
			if err == nil {
				t.Fatal("ToClient returned no error, want a refusal")
			}
			var problems ValidationErrors
			if errors.As(err, &problems) {
				t.Errorf("refusal is a ValidationErrors value, want a plain error: %v", err)
			}
			if !reflect.DeepEqual(client, ClientLevel{}) {
				t.Errorf("refused conversion returned %+v, want the zero ClientLevel", client)
			}
		})
	}
}

// TestClientTypeHasOnlyTheAllowlistAndNoProgram checks the type itself, not only the
// encoded output. Its JSON members, in declaration order, must be the allowlist, and
// no field may reach a Program or a Block. A control type with a Program field must
// be reported, so the check is known to work.
func TestClientTypeHasOnlyTheAllowlistAndNoProgram(t *testing.T) {
	typ := reflect.TypeOf(ClientLevel{})
	var names []string
	for i := 0; i < typ.NumField(); i++ {
		name, _, _ := strings.Cut(typ.Field(i).Tag.Get("json"), ",")
		names = append(names, name)
	}
	if want := clientAllowlist(); !slices.Equal(names, want) {
		t.Errorf("JSON members of ClientLevel = %v, want %v", names, want)
	}
	if clientTypeHoldsProgram(typ) {
		t.Error("ClientLevel can hold a Program or a Block through one of its fields")
	}

	type withSolution struct {
		Solution Program
	}
	if !clientTypeHoldsProgram(reflect.TypeOf(withSolution{})) {
		t.Error("the control type with a Program field was not reported")
	}
}

// TestClientEncodesEmptyListsAsArrays checks that a ClientLevel with no walls and no
// allowed blocks is written with arrays, never with null.
func TestClientEncodesEmptyListsAsArrays(t *testing.T) {
	encoded, err := EncodeClientLevel(ClientLevel{})
	if err != nil {
		t.Fatalf("EncodeClientLevel returned error: %v", err)
	}
	for _, want := range []string{`"walls":[]`, `"allowed_blocks":[]`} {
		if !strings.Contains(string(encoded), want) {
			t.Errorf("encoded form %s does not contain %s", encoded, want)
		}
	}
}

// TestClientIsNotChangedByLaterEdits converts a level, then edits its walls, its
// allowed blocks and the value behind its star target. The client form must keep
// the hand-derived encoding it had when it was made.
func TestClientIsNotChangedByLaterEdits(t *testing.T) {
	level := mustValidLevel(t, solvabilityFixtureData(t, "valid", "explorer-star-beatable.json"))
	client, err := ToClient(level)
	if err != nil {
		t.Fatalf("ToClient returned error: %v", err)
	}

	level.Walls[0] = Cell{X: 0, Y: 4}
	level.AllowedBlocks[0] = "repeat"
	*level.StarTarget = 9

	encoded, err := EncodeClientLevel(client)
	if err != nil {
		t.Fatalf("EncodeClientLevel returned error: %v", err)
	}
	if want := clientExpectationFor(t, "explorer-star-beatable.json").encoded; string(encoded) != want {
		t.Errorf("client form changed after edits to the level\n got %s\nwant %s", encoded, want)
	}
}
