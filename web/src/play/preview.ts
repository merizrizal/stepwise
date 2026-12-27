// The text of a program for the code preview (GR-V1, GR-V2). The words come from the
// translation file. The numbers, the brackets, the lines and the indentation come from here.
// Nothing here says where a program leads.

import type { Language } from "../keys.ts";
import { translations } from "../translations.ts";
import type { Block, Program } from "./program.ts";

// One level of a repeat.
const indentation = "  ";

// Each statement has a line, and the body of a repeat stands further in. With every run of
// white space read as one space, this is the text of GR-V2: the statements in order, one
// space apart. An empty program gives an empty text.
export function previewText({ blocks }: Program, language: Language): string {
  return linesOf(blocks, language, "").join("\n");
}

// margin: what stands before each of these statements.
function linesOf(blocks: readonly Block[], language: Language, margin: string): string[] {
  return blocks.flatMap((block) => {
    const word = translations.previewWords[block.type][language];
    if (block.type !== "repeat") {
      return [`${margin}${word}()`];
    }
    const opening = `${margin}${word} ${block.count} {`;
    if (block.body.length === 0) {
      return [`${opening} }`];
    }
    return [opening, ...linesOf(block.body, language, margin + indentation), `${margin}}`];
  });
}
