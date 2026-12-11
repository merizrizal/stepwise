package rules

import (
	"fmt"
	"strconv"
	"strings"
)

// CountBlocks returns the number of blocks in p, counted as written. Every
// block counts once. A repeat block counts once in addition to the blocks
// inside its body, so repeat 3 { move, turn_left } counts 3. The repeat's Count
// field is not used: the blocks of the body are not multiplied.
//
// A block whose type is not repeat counts once, whatever its type value, and
// its Body is not counted. The count is defined for programs produced by
// ParseProgram. CountBlocks does not validate the program. A Program must be a
// tree: a body must not share its slice with one of its own ancestors.
func CountBlocks(p Program) int {
	return countBlockList(p.Blocks)
}

// countBlockList counts the blocks in list, including the blocks inside the
// body of each repeat in list.
func countBlockList(list []Block) int {
	total := 0
	for _, block := range list {
		total++
		if block.Type == BlockRepeat {
			total += countBlockList(block.Body)
		}
	}
	return total
}

// EncodeProgram returns p as compact canonical JSON in the form that
// ParseProgram reads: {"blocks":[...]}, with no insignificant whitespace and no
// trailing newline. The wrapper object is what lets the output be parsed back.
//
// Within each block the type member comes first. A repeat block then writes its
// count and its body, and a nil body is written as an empty array. A primitive
// block writes only its type, so its Count and Body fields are not written.
//
// Encoding performs no validation: a count outside the parse limits is written
// as it is. A block whose type is not one of the four known types is an error,
// and EncodeProgram then returns nil bytes, never a partial document.
func EncodeProgram(p Program) ([]byte, error) {
	var b strings.Builder
	b.WriteString(`{"blocks":`)
	if err := writeBlockList(&b, p.Blocks); err != nil {
		return nil, err
	}
	b.WriteString(`}`)
	return []byte(b.String()), nil
}

// writeBlockList writes list as a JSON array, in order.
func writeBlockList(b *strings.Builder, list []Block) error {
	b.WriteString(`[`)
	for i, block := range list {
		if i > 0 {
			b.WriteString(`,`)
		}
		if err := writeBlock(b, block); err != nil {
			return err
		}
	}
	b.WriteString(`]`)
	return nil
}

// writeBlock writes one block as a JSON object.
func writeBlock(b *strings.Builder, block Block) error {
	switch block.Type {
	case BlockMove, BlockTurnLeft, BlockTurnRight:
		// The type names are fixed words with no characters that need escaping.
		b.WriteString(`{"type":"`)
		b.WriteString(string(block.Type))
		b.WriteString(`"}`)
		return nil
	case BlockRepeat:
		b.WriteString(`{"type":"repeat","count":`)
		b.WriteString(strconv.Itoa(block.Count))
		b.WriteString(`,"body":`)
		if err := writeBlockList(b, block.Body); err != nil {
			return err
		}
		b.WriteString(`}`)
		return nil
	default:
		return fmt.Errorf("cannot encode unknown block type %q", string(block.Type))
	}
}
