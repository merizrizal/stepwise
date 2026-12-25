// Reads the database of a server, read-only and beside it. Only before the server is
// stopped: that removes the database, and every function here then fails.

import { DatabaseSync } from "node:sqlite";
import type { StepwiseServer } from "./server.ts";

type WithDatabase = Pick<StepwiseServer, "database">;

function read<T>({ database }: WithDatabase, work: (open: DatabaseSync) => T): T {
  const open = new DatabaseSync(database, { readOnly: true });
  try {
    return work(open);
  } finally {
    open.close();
  }
}

export interface RowCounts {
  readonly players: number;
  readonly progress: number;
}

export function countRows(server: WithDatabase): RowCounts {
  return read(server, (open) => {
    const count = (table: keyof RowCounts) =>
      Number(open.prepare(`SELECT count(*) AS rows FROM ${table}`).get()?.rows);
    return { players: count("players"), progress: count("progress") };
  });
}

// Whether any row of any table has the ID of a profile, also inside a longer text or as
// bytes. The answer is only yes or no, so that no test can print the ID.
//
// A "no" has to mean something. So this fails for a text that is no ID, and when the same
// search does not find a level that is there.
export function isIdInRows(server: WithDatabase, playerId: string): boolean {
  if (!/^[0-9a-f]{32}$/.test(playerId)) {
    throw new Error("This is not the ID of a profile, so no row could have it.");
  }
  return read(server, (open) => {
    const known = open.prepare("SELECT id FROM levels LIMIT 1").get()?.id;
    const places = typeof known === "string" ? columnsWith(open, known) : [];
    if (!places.includes("levels.id") || !places.includes("levels.definition")) {
      throw new Error("The search does not find a level, so it proves nothing.");
    }
    return columnsWith(open, playerId).length > 0;
  });
}

// Where a text in lower case stands, as "table.column", once for each value that has it.
function columnsWith(open: DatabaseSync, text: string): string[] {
  const tables = open.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
  return tables.flatMap(({ name }) => {
    const rows = open.prepare(`SELECT * FROM "${String(name).replaceAll('"', '""')}"`);
    // A number that is too large for JavaScript would be an error.
    rows.setReadBigInts(true);
    return rows.all().flatMap((row) =>
      Object.entries(row)
        .filter(([, value]) => formsOf(value).some((form) => form.toLowerCase().includes(text)))
        .map(([column]) => `${name}.${column}`),
    );
  });
}

// Bytes can be a text, or the ID itself in half the length.
function formsOf(value: unknown): string[] {
  if (value instanceof Uint8Array) {
    const bytes = Buffer.from(value);
    return [bytes.toString("latin1"), bytes.toString("hex")];
  }
  return [String(value)];
}
