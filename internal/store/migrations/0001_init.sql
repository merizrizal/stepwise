-- 0001_init.sql: the first schema (task 02 SR-S1 and SR-S2; ADR 0002 section 3.8;
-- the PRD data model, prd.md lines 112 to 116). Forward-only. The runner applies
-- it inside one transaction and stores version 1 in PRAGMA user_version (DA-9).
--
-- Level 1 choices (recorded in the Chunk 7 completion report):
--   - Types: TEXT for identifiers and keys, INTEGER for numbers and timestamps,
--     BLOB for definition (the exact bytes, DA-10). No STRICT table.
--   - created_at and solved_at are INTEGER. The clock's unit is fixed in Chunk 10.
--   - recovery_code_hash is nullable. Its unique index is partial (WHERE NOT NULL).
--   - Every other column is NOT NULL.

CREATE TABLE players (
    id TEXT NOT NULL PRIMARY KEY,
    nickname TEXT NOT NULL,
    avatar TEXT NOT NULL,
    recovery_code_hash TEXT,
    language TEXT NOT NULL DEFAULT 'id' CHECK (language IN ('id', 'en')),
    created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX players_recovery_code_hash_unique
    ON players (recovery_code_hash)
    WHERE recovery_code_hash IS NOT NULL;

CREATE TABLE levels (
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    pathway TEXT NOT NULL CHECK (pathway IN ('explorer', 'builder')),
    position INTEGER CHECK (position IS NULL OR position >= 1),
    definition BLOB NOT NULL,
    PRIMARY KEY (id, version)
);

CREATE TABLE progress (
    player_id TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    pathway TEXT NOT NULL CHECK (pathway IN ('explorer', 'builder')),
    level_id TEXT NOT NULL,
    level_version INTEGER NOT NULL,
    best_blocks INTEGER NOT NULL CHECK (best_blocks >= 1),
    star INTEGER NOT NULL CHECK (star IN (0, 1)),
    solved_at INTEGER NOT NULL,
    UNIQUE (player_id, pathway, level_id),
    FOREIGN KEY (level_id, level_version) REFERENCES levels (id, version)
);
