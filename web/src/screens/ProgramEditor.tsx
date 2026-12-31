// The editor of a level: the blocks to tap, the controls for the place and for the chosen block, the
// number of blocks, and the program from top to bottom with its running block and, after a failure,
// the marked place (GR-E1 to GR-E13, GR-A3, GR-F2, GR-T3, GR-T5). What stands here is decided in
// play-view.ts. This only draws it and moves the focus. Everything is done by taps on buttons, so
// that a mouse, a finger and a keyboard do the same, and nothing is dragged.

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { notTranslated } from "../app/code-input.ts";
import { Control, Picture, SignControl, useLanguage } from "../app/controls.tsx";
import type { EditorAction } from "../play/editor.ts";
import type { Text } from "../translations.ts";
import styles from "./ProgramEditor.module.css";
import {
  buttonSelector,
  counterMark,
  type EditorControl,
  type EditorView,
  isPlace,
  markedStep,
  type Note,
  noName,
  type PaletteBlock,
  type ProgramEntry,
  runningStep,
} from "./play-view.ts";

interface ProgramEditorProps {
  readonly view: EditorView;
  // Whether a hint lies over the upper edge of the window on a tall one. A button or a marked place
  // that comes into the window then comes below it (WR-A5, GR-F6).
  readonly isBelowHint: boolean;
  readonly onTap: (action: EditorAction) => void;
}

export function ProgramEditor({ view, isBelowHint, onTap }: ProgramEditorProps) {
  const palette = useRef<HTMLDivElement>(null);
  const program = useRef<HTMLDivElement>(null);
  // How often a block of the palette or a control was tapped, which are the taps that a level can
  // refuse. The answer is put in anew with each one, so that a screen reader says it also when it
  // is the same as before.
  const [taps, setTaps] = useState(0);

  function tapCounted(action: EditorAction) {
    setTaps((before) => before + 1);
    onTap(action);
  }

  // A control that stays keeps the focus by itself, also when it begins to rest with this tap.
  function tapControl({ action, focusAfter }: EditorControl) {
    if (focusAfter === undefined) {
      tapCounted(action);
      return;
    }
    // The control goes with this tap, and the block that gets the focus stands there only
    // after the change (GR-T5).
    flushSync(() => tapCounted(action));
    const { block } = focusAfter;
    const next =
      block === undefined
        ? palette.current?.querySelector<HTMLElement>(buttonSelector)
        : program.current?.querySelectorAll<HTMLElement>(buttonSelector)[block];
    next?.focus();
  }

  return (
    <div className={isBelowHint ? `${styles.editor} ${styles.belowHint}` : styles.editor}>
      <div className={styles.tools}>
        <div ref={palette} className={styles.row}>
          {view.palette.map((block) => (
            <Palette key={block.key} block={block} onTap={tapCounted} />
          ))}
        </div>
        <div className={styles.controls}>
          {view.controlRows.map((row) => (
            <div key={row[0]?.action.kind} className={styles.controlRow}>
              {row.map((control) => (
                <SignControl
                  key={control.action.kind}
                  sign={control.sign}
                  isOff={control.isOff}
                  onTap={() => tapControl(control)}
                />
              ))}
            </div>
          ))}
        </div>
        <div className={styles.row}>
          {/* Numerals, and no character of a code. */}
          <span className={styles.counter} translate={notTranslated}>
            {view.counter.count}
            {counterMark}
            {view.counter.most}
          </span>
          {/* There from the beginning, so that a screen reader announces what comes into it. */}
          <output className={styles.answer}>
            {view.refusal !== undefined && <NoteSign key={taps} {...view.refusal} />}
          </output>
        </div>
      </div>
      <div ref={program} className={styles.program}>
        <ProgramList entries={view.program} onTap={onTap} />
        {/* The end of the program is marked: below the list, also below a place at its end. */}
        {view.isEndMarked && <div className={styles.end} data-marked={true} />}
      </div>
    </div>
  );
}

// A picture with its sentence. Without a sentence the picture has its name.
export function NoteSign({ sign, text, isLarge = false }: Note & { readonly isLarge?: boolean }) {
  const language = useLanguage();
  return (
    <span className={isLarge ? styles.large : styles.note}>
      <Picture
        address={sign.picture}
        name={text === undefined ? sign.name[language] : noName}
        isLarge={isLarge}
      />
      {text !== undefined && <span>{text[language]}</span>}
    </span>
  );
}

interface FaceProps {
  readonly picture: string;
  readonly word: Text | undefined;
  readonly count?: number | undefined;
}

// What a block shows: its picture, for Builder its word, and the count of a repeat.
function Face({ picture, word, count }: FaceProps) {
  const language = useLanguage();
  return (
    <>
      <Picture address={picture} />
      {word !== undefined && <span>{word[language]}</span>}
      {count !== undefined && (
        <span className={styles.count} translate={notTranslated}>
          {count}
        </span>
      )}
    </>
  );
}

function Palette({
  block,
  onTap,
}: {
  readonly block: PaletteBlock;
  readonly onTap: (action: EditorAction) => void;
}) {
  const language = useLanguage();
  return (
    <Control name={block.name[language]} isOff={block.isOff} onTap={() => onTap(block.action)}>
      <Face picture={block.picture} word={block.word} />
    </Control>
  );
}

interface ProgramListProps {
  readonly entries: readonly ProgramEntry[];
  readonly onTap: (action: EditorAction) => void;
}

// One list of the program. It has no translate mark, so that no search takes a block for a
// character of a code (DA-16).
function ProgramList({ entries, onTap }: ProgramListProps) {
  return (
    <ol className={styles.list}>
      {entries.map((entry) => (
        <Entry key={entry.key} entry={entry} onTap={onTap} />
      ))}
    </ol>
  );
}

// The place where the next block goes, which is no control, or a block with what it holds.
function Entry({
  entry,
  onTap,
}: {
  readonly entry: ProgramEntry;
  readonly onTap: (action: EditorAction) => void;
}) {
  const language = useLanguage();
  if (isPlace(entry)) {
    return (
      <li className={styles.place}>
        <Picture address={entry.sign.picture} name={entry.sign.name[language]} />
      </li>
    );
  }
  // The frame of a repeat goes around what is inside it, also when that is nothing.
  return (
    <li
      className={entry.body === undefined ? undefined : styles.repeat}
      aria-current={entry.isRunning ? runningStep : entry.isMarked ? markedStep : undefined}
      data-marked={entry.isMarked || undefined}
    >
      <Control
        name={entry.name[language]}
        isOff={entry.isOff}
        isChosen={entry.isChosen}
        onTap={() => onTap(entry.action)}
      >
        <Face picture={entry.picture} word={entry.word} count={entry.count} />
      </Control>
      {entry.body !== undefined && <ProgramList entries={entry.body} onTap={onTap} />}
    </li>
  );
}
