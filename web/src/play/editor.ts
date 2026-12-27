// The editing of a program by taps (GR-E1 to GR-E10, ADR 0005 §3.2): a state and one tap give
// the next state. Whether a change keeps the rules of the level is asked of program.ts, so
// every state that comes out fits the level. Nothing here says where a program leads.

import {
  type Block,
  type BlockType,
  blockAt,
  type LevelLimits,
  type Misfit,
  misfitOf,
  type Program,
} from "./program.ts";

// The way to a block or to a place, as blockAt takes it. The numbers before the last name the
// repeat that holds the list. The last one is the index of a block in that list, or for a
// place the index at which the next block goes.
export type Path = readonly number[];

export interface EditorState {
  readonly program: Program;
  // Where the next block goes. It is always a place that the program has.
  readonly place: Path;
  // The chosen block. While there is one, the place stands behind it.
  readonly selected: Path | undefined;
}

// What the controls of the chosen block do. Without a chosen block they have nothing to do.
type BlockTap = "earlier" | "later" | "into" | "out" | "fewer" | "more" | "remove";

// What one tap does. "add" is a tap on a block of the palette, "select" a tap on a placed
// block, and each other one has a control of its own.
export type EditorAction =
  | { readonly kind: "add"; readonly block: BlockType }
  | { readonly kind: "select"; readonly path: Path }
  | { readonly kind: "place-back" | "place-on" | BlockTap };

// Why a tap is answered with a refusal (GR-E9). A count that leaves 2 to 9 is no refusal:
// there the control has nothing to do.
export type Refusal = Exclude<Misfit, "bad-count">;

// A refused tap and one with nothing to do give back the state that came in, the same object.
export type EditorAnswer =
  | { readonly kind: "changed"; readonly state: EditorState }
  | { readonly kind: "refused"; readonly state: EditorState; readonly reason: Refusal }
  | { readonly kind: "nothing"; readonly state: EditorState };

// The count of a new repeat (GR-E5).
const newCount = 2;

// The state to begin with, for an empty program or a kept one: the place at the end and no
// chosen block. The program has to fit the level.
export function openEditor(program: Program): EditorState {
  return { program, place: [program.blocks.length], selected: undefined };
}

// The answer to one tap. The state that comes in is not changed, and only a change gives
// another one.
export function edit(state: EditorState, action: EditorAction, limits: LevelLimits): EditorAnswer {
  const next = afterTap(state, action);
  if (next === undefined) {
    return { kind: "nothing", state };
  }
  const reason = misfitOf(next.program, limits);
  if (reason === undefined) {
    return { kind: "changed", state: next };
  }
  return reason === "bad-count" ? { kind: "nothing", state } : { kind: "refused", state, reason };
}

// Whether the control of this action rests, because there is nothing to do with it. A control
// that a rule of the level stands against does not rest: its tap is answered.
export function rests(state: EditorState, action: EditorAction, limits: LevelLimits): boolean {
  return edit(state, action, limits).kind === "nothing";
}

// The state that a tap would give, before the level is asked. undefined: nothing to do.
function afterTap(state: EditorState, action: EditorAction): EditorState | undefined {
  switch (action.kind) {
    case "add":
      return added(state, action.block);
    case "select":
      return chosen(state, action.path);
    case "place-back":
      return placeMoved(state, -1);
    case "place-on":
      return placeMoved(state, 1);
    default:
      return state.selected === undefined
        ? undefined
        : blockChanged(state.program, state.selected, action.kind);
  }
}

// The block goes to the place. The place then stands behind it, or inside a new repeat.
function added({ program, place }: EditorState, type: BlockType): EditorState {
  const block: Block = type === "repeat" ? { type, count: newCount, body: [] } : { type };
  return {
    program: splice(program, place, 0, block),
    place: type === "repeat" ? [...place, 0] : behind(place),
    selected: undefined,
  };
}

function chosen({ program, selected }: EditorState, path: Path): EditorState | undefined {
  const isChosen = selected !== undefined && samePath(selected, path);
  if (isChosen || blockAt(program, path) === undefined) {
    return undefined;
  }
  return { program, place: behind(path), selected: path };
}

// The place goes to the one before it or behind it, in the order in which the program is
// read, also into and out of a repeat. The chosen block is let go.
function placeMoved({ program, place }: EditorState, by: -1 | 1): EditorState | undefined {
  const places = placesIn(program.blocks, []);
  const next = places[places.findIndex((one) => samePath(one, place)) + by];
  return next === undefined ? undefined : { program, place: next, selected: undefined };
}

// Every place of a list and of the lists inside it, in reading order.
function placesIn(blocks: readonly Block[], list: Path): Path[] {
  return [
    [...list, 0],
    ...blocks.flatMap((block, index) => [
      ...(block.type === "repeat" ? placesIn(block.body, [...list, index]) : []),
      [...list, index + 1],
    ]),
  ];
}

// What a control of the chosen block does. The block stays chosen, and the place goes behind
// it, unless it is removed.
function blockChanged(program: Program, path: Path, tap: BlockTap): EditorState | undefined {
  const block = blockAt(program, path);
  if (block === undefined) {
    return undefined;
  }
  const list = path.slice(0, -1);
  const index = lastOf(path);
  const previous = blockAt(program, [...list, index - 1]);
  const next = blockAt(program, [...list, index + 1]);
  const chosenAt = (changed: Program, to: Path): EditorState => ({
    program: changed,
    place: behind(to),
    selected: to,
  });
  switch (tap) {
    case "earlier": {
      const to = [...list, index - 1];
      return previous === undefined
        ? undefined
        : chosenAt(splice(program, to, 2, block, previous), to);
    }
    case "later":
      return next === undefined
        ? undefined
        : chosenAt(splice(program, path, 2, next, block), [...list, index + 1]);
    case "into": {
      // To the end of the repeat before it, else to the beginning of the one behind it.
      if (previous?.type === "repeat") {
        const holder: Block = { ...previous, body: [...previous.body, block] };
        const to = [...list, index - 1];
        return chosenAt(splice(program, to, 2, holder), [...to, previous.body.length]);
      }
      if (next?.type === "repeat") {
        const holder: Block = { ...next, body: [block, ...next.body] };
        return chosenAt(splice(program, path, 2, holder), [...path, 0]);
      }
      return undefined;
    }
    case "out": {
      // Behind the repeat that holds it. At the top there is none.
      const holder = blockAt(program, list);
      if (holder?.type !== "repeat") {
        return undefined;
      }
      const emptied: Block = { ...holder, body: holder.body.filter((_, one) => one !== index) };
      return chosenAt(splice(program, list, 1, emptied, block), behind(list));
    }
    case "fewer":
    case "more": {
      if (block.type !== "repeat") {
        return undefined;
      }
      const counted: Block = { ...block, count: block.count + (tap === "more" ? 1 : -1) };
      return chosenAt(splice(program, path, 1, counted), path);
    }
    case "remove": {
      // A repeat leaves its content where it stood (GR-E10), and the place goes behind it.
      const content = block.type === "repeat" ? block.body : [];
      return {
        program: splice(program, path, 1, ...content),
        place: [...list, index + content.length],
        selected: undefined,
      };
    }
  }
}

// The program with some blocks of one list replaced: as many as removed says, from the index
// that the path ends with.
function splice(
  program: Program,
  path: Path,
  removed: number,
  ...blocks: readonly Block[]
): Program {
  const start = lastOf(path);
  return {
    blocks: inList(program.blocks, path.slice(0, -1), (list) => [
      ...list.slice(0, start),
      ...blocks,
      ...list.slice(start + removed),
    ]),
  };
}

// The blocks with one list changed: these blocks themselves, or the body of a repeat in them.
function inList(
  blocks: readonly Block[],
  [first, ...rest]: Path,
  change: (list: readonly Block[]) => readonly Block[],
): readonly Block[] {
  if (first === undefined) {
    return change(blocks);
  }
  return blocks.map((block, index) =>
    index === first && block.type === "repeat"
      ? { ...block, body: inList(block.body, rest, change) }
      : block,
  );
}

function lastOf(path: Path): number {
  return path.at(-1) ?? 0;
}

// The place behind the block at a path, or the next place in the list of a place.
function behind(path: Path): Path {
  return [...path.slice(0, -1), lastOf(path) + 1];
}

function samePath(one: Path, other: Path): boolean {
  return one.length === other.length && one.every((step, depth) => step === other[depth]);
}
