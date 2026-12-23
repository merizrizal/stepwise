# Task 03 — HTTP API (Server, Players, Levels and Runs, Limits, Logs, Health)

**Status:** **Approved by the product owner on 2026-12-20** ("I accept and approve the documents"), together with the PRD amendment D-20 to D-22 and ADR 0003, at rev 3 and after two independent reviews. The approval covers every item marked `PROPOSED (Level 1)` and the defaults Q4 to Q8 as written in §12; the owner may revise them later. Approval alone authorizes no implementation. Review history: independent review round 1 (on rev 1) returned `DRAFT_SPEC_READY` with no blocking finding; the re-review, round 2 (on rev 2) also returned `DRAFT_SPEC_READY` with no blocking finding; rev 3 applies its findings and has not been re-reviewed. Gates before implementation preflight (`REQUIRED_BEFORE_PREFLIGHT`): the PRD amendment D-20 to D-22 approved and committed; ADR 0003 approved and committed; this contract approved and committed; the owner's confirmation of Q4 to Q8 (§12) or an explicit decision to accept the proposed defaults. Approval alone authorizes no implementation: a commit comes first, then a single implementation plan, then preflight, then a separately authorized implementation.
**Revision:** rev 5 (2026-12-23): wording left over from rev 4 and the wait of a recovery next to the cap (re-review findings R1 and R2), and the owner's confirmation of the defaults Q4 to Q8 ("Yes please, I follow the recommendation"); not independently reviewed. Here: HR-L9, HR-R8, HR-E4, §7, §12, Appendix C. rev 4 (2026-12-23): implementation-review findings N2, N3 and N4. On 2026-12-23 the owner accepted the recommendations for the implementation-review findings N2, N3 and N4 ("N2, N3 and N4 I will proceed as recommended"); rev 4 writes them down and has not been independently reviewed. Here: HR-L4, HR-R1, HR-E1, HR-E4, HR-E5, V-5, V-8, Appendix C. rev 3 (2026-12-20): fixes from the independent re-review, round 2 (on rev 2; kept outside this repository), findings P3-DSR-R2-01 to R2-10; dispositions in Appendix C. Here: HR-A5, HR-L9, HR-R8, HR-R9, HR-E5, V-3, V-5, V-6, §11 item 1, §12 (Q7, Q8). rev 2 (2026-12-20): fixes from the independent draft-specification review, round 1 (kept outside this repository), findings P3-DSR-01 to P3-DSR-13 except P3-DSR-11 (a PRD wording tidy left to the owner); dispositions in Appendix C. Here: HR-U1 and HR-U3, HR-L6, HR-R2, HR-R4, HR-R8, HR-R9, HR-E1 to HR-E3, HR-S7, V-5, V-6, V-8, V-12, §10, §12. rev 1 (2026-12-20): first draft.
**Delivery:** Phase 03 of the proposed roadmap (`docs/implementation-plan/03-http-api.md`). This bounded capability only.
**Product source:** Stepwise — MVP PRD v0.2 (`docs/prd.md`), including the **uncommitted** working-tree amendment D-20 to D-22 (hash in §12).
**Scope verdict in force:** Phase 03 `SCOPE_READY` (scope-readiness review, round 2, 2026-12-20), bound to commit `d97693560df15c2570a8b5734eb35ae94c3648be`. The verdict came from a subagent briefed by the round 1 session, so its independence is limited, and it authorizes only the writing of this contract, ADR 0003 and the PRD amendment. It is not a draft review and not an approval.
**Architecture:** `docs/adr/0001-backend-layout-toolchain-and-ci.md` and `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` (both approved) and `docs/adr/0003-http-server-api-conventions-and-operations.md` (**draft**; its decisions bind only when it is approved).
**Required previous work:** Phases 01 and 02 (accepted and merged at the basis commit). The Phase 02 owner input OQ-02-1 is settled in the code (final key lists, commit `5745d81`); OQ-02-2 and OQ-02-3 stay open and do not block this phase.

Labels: `DOCUMENTED`, `OBSERVED`, `REPORTED` (an owner decision relayed from a session message, not yet approved in a repository file), `INFERRED`, `PROPOSED (Level 1)` (this contract's engineering choice, approved with it), `UNVERIFIED`. Rule IDs `HR-…` are introduced by this contract so the verification matrix is traceable; they are not PRD identifiers. Nothing in this document was run: no build, test, format or `go run` command was executed to write it (`go doc`, `grep`, `sed` and `sha256sum` only).

---

## 1. Objective and observable outcomes

Expose the rules core and the store through the v1 API so the whole server-side loop works without a browser:

```text
POST /players -> bearer ID -> GET /players/me -> GET levels -> POST /runs -> trace + outcome + star
  -> progress saved -> next level unlocked -> DELETE /players/me -> 204 -> next call 401
```

Observable results when done:

1. A server command starts only when the database opens, migrates and equals the mounted level directory, and exits non-zero **before listening** otherwise; it shuts down gracefully (D-17, D-18).
2. All **nine** endpoints of the PRD API table work with the shapes of ADR 0003 §3.9, including `GET /api/v1/players/me` (D-20); `POST /players/recover` still returns only the player ID.
3. A run is judged by the Go rules only, the response body is the `EncodeResult` bytes unchanged, and progress is saved through the store (FR-08, FR-10, FR-11, FR-13, NFR-01).
4. The unlock rule holds, including after a new level version (FR-05, D-04).
5. Request bodies are capped at 16 KB, per-IP and per-player limits hold, and the failed-recovery cap alerts and blocks recovery for a cooldown (NFR-05, D-06, D-10, D-22).
6. Logs are JSON, carry a derived tag instead of the player ID, and never carry an IP address, a bearer, a code or a body (SP-04, D-21, NFR-08).
7. `/healthz` reports database reachability. The contract suite, the p95 measurement and the 30-client classroom load test exist and pass against a real server (DoD item 3, NFR-02, D-10).

## 2. Prerequisites and accepted interfaces

- **Baseline:** commit `d976935` (`d97693560df15c2570a8b5734eb35ae94c3648be`), branch `phase-03`, clean tree, go1.27.5 (`OBSERVED`). Earlier evidence by the handoff author (not re-run by the drafting unit): `go build`, `gofmt`, `go vet`, `go mod verify` clean; `go test -count=1 -v ./...` **989 PASS (324 top-level), 0 FAIL, 0 SKIP**; `go test -race ./...` ok; `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` exit 0 with two advisory warnings. CI on `d976935` is `UNVERIFIED`.
- **Store interface used** (`go doc -all ./internal/store`, `OBSERVED`): `Open(path string, opts ...Option) (*Store, error)` (no options exist); `(*Store).Migrate() error`; `CheckDrift(fsys fs.FS) error` (a `*DriftError` on difference or an empty tree); `Close() error`; `CreatePlayer(language string, opts ...PlayerOption) (Player, string, error)`; `FindPlayer(id string) (Player, error)`; `SetLanguage(id, language string) error`; `DeletePlayer(id string) error`; `RecoverPlayer(code string) (string, error)`; `ReplaceRecoveryCode(id string, opts ...PlayerOption) (string, error)`; `SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...PlayerOption) error`; `ListProgress(playerID, pathway string) ([]Progress, error)`; `PathwayLevels(pathway string) ([]rules.Level, error)`; `LevelByID(id string) (rules.Level, error)`; `LevelByIDVersion(id string, version int) (rules.Level, error)`. Errors: `ErrPlayerNotFound`, `ErrRecoveryFailed`, `ErrInvalidLanguage`, `ErrInvalidPathway`, `ErrLevelNotFound`, `ErrInvalidBlocks`. Seams: `WithClock`, `WithRandomSource` (`PlayerOption`). `Player` has `ID`, `Nickname`, `Avatar`, `Language`, `CreatedAt`. No method takes a `context.Context`. **No ping method exists.** The store does not log (SR-X5).
- **Rules interface used** (`go doc ./internal/rules`, `OBSERVED`): `ParseProgram(data []byte) (Program, error)` (`ValidationErrors` on failure), `ValidateProgram(p Program, level Level) (ValidatedProgram, error)`, `ComputeResult(v ValidatedProgram, level Level) (Result, error)`, `EncodeResult(r Result) ([]byte, error)`, `ToClient(level Level) (ClientLevel, error)`, `EncodeClientLevel(c ClientLevel) ([]byte, error)`, `Run`, `ValidationError{Code, Path, Message}`, `ErrorCode` constants. `Level` carries `ID`, `Version`, `Pathway`, `Solution`; it does **not** carry its position or retirement.
- **Preserved without change:** every file of `internal/rules`, `internal/levelset`, `internal/store`, `cmd/levelcheck`, `cmd/levelimport`, the migrations, `go.mod`, `go.sum`, `.github/workflows/ci.yml`, `.gitattributes`, `.gitignore`; the module allowlist tests (`TestModuleRequiresOnlyApprovedModules`, `TestModulePackagesComeFromApprovedModules`, `TestOnlyStoreImportsTheDriver`, `TestRulesPackagesImportNoOtherModulePackages`, `internal/rules/imports_test.go`).
- **Consumers (not built here):** Phase 04 (typed client, profile picker, settings), Phase 05 (play screen: trace, outcome, star, validation `details`), Phase 06 (level files), Phase 07 (image, mounts, health check, first-run import, runbook).
- **Not a source of authority:** plan 03 is a proposal; where it conflicts with this contract this contract (once approved) governs (ADR 0003 §8).

## 3. Authoritative product rules and the rules this contract fixes

Approved product rules are quoted with their PRD IDs. Engineering rules fixed here are `PROPOSED (Level 1)` unless a source is cited. D-20 to D-22 are `REPORTED` until the owner approves the PRD amendment. Appendix B is the decision-fidelity table.

### 3.1 Dependencies and boundaries (ADR 0001 §3.3, ADR 0002 §3.1, ADR 0003 §3.1, §3.2)

- **HR-D1.** `go.mod` and `go.sum` are byte-identical to the basis. No module is added, removed or changed. The standard library covers the stack: `net/http`, `encoding/json`, `log/slog`, `crypto/sha256`, `net`, `os/signal`.
- **HR-D2.** The four allowlist tests named in §2 and `TestRulesPackageHasNoForbiddenDirectImports`, `TestRulesPackageHasNoForbiddenTransitiveDependencies` pass **unchanged** (no edit to `internal/rules`).
- **HR-D3.** Import direction (names Level 1): `cmd/stepwiseserver` → `internal/api`, `internal/limit`, `internal/applog`, `internal/store`; `internal/api` → `internal/store`, `internal/rules`, `internal/limit`, `internal/applog`; `internal/limit` and `internal/applog` import no other package of this module. No package imports `cmd/stepwiseserver` or `internal/api`. A test proves the direction, with a negative test (synthetic package list).
- **HR-D4.** Only `internal/store` imports the SQLite driver (existing test, unchanged).
- **HR-D5.** No file outside the §4 boundary changes. In particular no store, rules, levelset, migration, workflow, `.gitignore`, `.gitattributes`, `go.mod` or `go.sum` file.
- **HR-D6 No hand-built values (closes the carried owner question 2; R1-11).** Handlers obtain a `rules.Program` only from `rules.ParseProgram` and a `rules.Level` only from store reads. No handler code composes either type. A source search (and the review) checks `rules.Program{` and `rules.Level{` outside test files.

### 3.2 Startup, configuration, shutdown and health (D-17, D-18, NFR-08; ADR 0003 §3.3, §3.4, §3.12)

- **HR-S1 Entry point.** The command (`cmd/stepwiseserver`, name Level 1) has a function that takes arguments and output writers and returns an exit code, as `runImport` and `runCheck` do, and a second function that takes an already-bound `net.Listener`, a context and the injectable limiter clock, so tests choose a free port.
- **HR-S2 Configuration.** Inputs: listen address, database path, level directory. Precedence: flag, then environment variable, then default. The database path and the level directory have **no default** and are required; the address defaults to `:8080` (Level 1). No secret, no `.env`, no credential file is read or written (task 02 SR-X4). Limiter numbers are constants, injectable in tests, not flags. A configuration error exits non-zero before the database is opened and prints no secret-like value.
- **HR-S3 Startup order and refusal.** Parse configuration, `store.Open`, `Migrate`, `CheckDrift(os.DirFS(levelDir))`, then listen. **Any error exits non-zero before the server listens**: a drifted tree, a tree with no level file (the `DriftError` of an empty tree), a database newer than the program, an unopenable database, a bad configuration. First run needs the import first (D-17).
- **HR-S4 No auto-import.** No function of the server imports levels (**Level 2** if wanted). The server reads the level directory only at startup, only through `CheckDrift`; a request never reads it (D-02, D-17, D-18).
- **HR-S5 Shutdown.** On SIGINT or SIGTERM: stop accepting, drain in-flight requests up to a deadline (15 s, Level 1), then `Store.Close`; exit 0 after a clean drain. In-flight requests that finish before the deadline complete normally.
- **HR-S6 K-16.** A running server serves an import's new levels and positions without restart, because every level read goes to the database (D-02). The restart of D-17 is an operating step; there is no hot reload.
- **HR-S7 Health.** `GET /healthz`: unauthenticated; `200 {"status":"ok"}` when the database answers, `503 {"status":"unavailable"}` otherwise (this body is not the error envelope of HR-E1); **no counts, paths, versions or error text** in the body or logs beyond the fixed kind. The probe is `FindPlayer` with a fixed all-zero 32-hex ID, healthy on `ErrPlayerNotFound` (Level 1; a store `Ping` is Level 2, ADR 0003 §3.12).

### 3.3 Authentication (FR-01; ADR 0003 §3.6)

- **HR-A1.** `Authorization: Bearer <id>`. The ID must be exactly 32 lowercase hexadecimal characters **before any database call**.
- **HR-A2.** A missing header, a wrong scheme, a malformed ID, an unknown ID and a deleted ID give **one** 401 response: same status, same body (`unauthorized`), same headers.
- **HR-A3.** Unauthenticated endpoints are exactly `POST /api/v1/players`, `POST /api/v1/players/recover` and `GET /healthz`. Every other endpoint needs the bearer.
- **HR-A4.** The bearer is accepted only in the header: never in a URL or query string, never logged (D-21).
- **HR-A5.** A player deleted between authentication and a later store call (`ErrPlayerNotFound` at `SaveResult`, `SetLanguage`, `ReplaceRecoveryCode`, `ListProgress`) gives `401` with no result. The test seam is Level 1: a hook or wrapper in the test that deletes the player after authentication and before the store call (a pre-deleted ID is HR-A2).

### 3.4 Players (FR-01, FR-03, FR-15, SP-01, SP-02, SP-06; D-05, D-06, D-11, D-19, D-20)

- **HR-P1 Create.** `POST /api/v1/players`, body `{"language": "id"|"en"|""}`. `201` with `{"player_id","nickname","avatar","recovery_code"}` (nickname and avatar are the keys of D-19). Empty language is stored as `id`; `fr` or any other value is `422 invalid_language` and nothing is written. No other member is accepted. The response carries `Cache-Control: no-store` (it carries a recovery code).
- **HR-P2 Recover.** `POST /api/v1/players/recover`, body `{"code": "<string>"}`. Success `200` with `{"player_id"}` **only** (DR-1: not the profile). Every failure (unknown, used, replaced, malformed code) is the same `404 recovery_failed`, byte for byte, headers included. The code is used up. Two concurrent recoveries with one code succeed exactly once.
- **HR-P3 Replace code.** `POST /api/v1/players/me/recovery-code`, bearer. `200 {"recovery_code"}`, `no-store`. The previous code stops working (D-05).
- **HR-P4 Read profile (D-20).** `GET /api/v1/players/me`, bearer. `200` with the profile object `{"nickname","avatar","language"}`: the member set is **exactly** these three (a member-allowlist test), not the player ID, not `created_at`, not a code or a hash. `no-store`. `401` for an unknown or deleted ID.
- **HR-P5 Patch language.** `PATCH /api/v1/players/me`, body `{"language": "id"|"en"}`. Only `language` is accepted; any other member is `400 invalid_request`; an invalid value is `422 invalid_language`. `200` with the profile object, equal to what `GET` returns next.
- **HR-P6 Delete.** `DELETE /api/v1/players/me`, bearer. `204`, no body. Afterwards no row of that player is left in **any** table (checked in the database) and the next call with that bearer is `401` (SP-06, DoD item 6).
- **HR-P7 Nothing changes nickname or avatar.** No endpoint accepts a nickname or avatar from a client (SP-01).

### 3.5 Levels and runs (FR-04, FR-05, FR-08, FR-10, FR-11, FR-13, NFR-01; D-02, D-04, D-08; ADR 0003 §3.10, §3.11)

- **HR-L1 Pathway list.** `GET /api/v1/pathways/{pathway}/levels`, bearer. `pathway` is `explorer` or `builder`; anything else is `404 unknown_pathway`. Body `{"pathway","levels":[{"id","version","position","state","star","best_blocks"}]}`: the latest version of each listed ID, in pathway order, retired levels absent. `state` is `locked`, `current` or `solved`; `star` is a boolean; `best_blocks` is the stored count or `null`.
- **HR-L2 Level read.** `GET /api/v1/levels/{id}`, bearer. The body is exactly `rules.EncodeClientLevel(rules.ToClient(level))`. The reference solution never reaches the response (D-08): proved by a type-level check (the handler's response type is `ClientLevel`) and a byte-level check (no `solution` member). Unknown or retired ID is `404 unknown_level`. A locked level can be read (Q4 default).
- **HR-L3 Run request.** `POST /api/v1/runs`, bearer, body `{"level_id","level_version","program"}`. `program` goes to `rules.ParseProgram` as raw bytes. There is no member for an outcome, star or block count (FR-10); an unknown member is `400 invalid_request`. Body cap 16 KB.
- **HR-L4 Judging.** `ValidateProgram` then `ComputeResult` run once on the exact stored `(id, version)` level. A validation failure is `422 invalid_program` with `details` of `{code, path}` taken from `rules.ValidationError`, **never `Message`**, and **never an outcome**. For `unexpected_member` the `path` is that of the object that holds the member (empty for the program itself), without the member's name, because the client chose that name. At most the **first 20** problems are sent, in the order `rules` gives them; the body does not say that more were found. The success body is the `EncodeResult` bytes unchanged: for the Phase 01 golden cases it equals the committed golden encoding (without the trailing newline).
- **HR-L5 Save.** Only `reached_goal` saves: `SaveResult(player, level, version, Result.BlockCount, Result.Star)` with exactly the values the rules returned. D-04 and FR-13 are the store's (SR-G). The server never computes an outcome, a star or a count itself. A failed save is `500 internal_error` (the result is not returned).
- **HR-L6 Locked, unknown, retired, older version (Q4 default).** Checked in this order, nothing saved for any: unknown `(id, version)` or a retired ID → `404 unknown_level`; a stored version that is not the latest → `409 level_version_outdated`; a level locked for the caller → `403 level_locked`.
- **HR-L9 Precedence.** The first check that fails decides the response. `POST /api/v1/runs`: route or method (404, 405); bearer (401); per-IP run ceiling, then per-player limit (429); body above 16 KB (413); `Content-Type` (415); request envelope (400); `ParseProgram` (422 `invalid_program`); unknown `(id, version)` or retired ID (404); stale version (409); locked level (403); `ValidateProgram` (422 `invalid_program`); judge and save. `POST /api/v1/players/recover`: route or method; blocked by the cap (`429 recovery_blocked`, before the body is read); per-IP recovery limit (`429 rate_limited`); body checks (413, 415, 400; these consume the per-IP allowance and are not failed attempts); `RecoverPlayer` (200, or `404 recovery_failed`, a failed attempt). `POST /api/v1/players` (no bearer): route or method; per-IP profile-creation limit (429); body checks (413, 415, 400); language value (422 `invalid_language`); `CreatePlayer`. Other authenticated endpoints: route or method, bearer, body checks where the route defines a body, value checks (422), store call. Contract tests assert this order (ADR 0003 §3.9).
- **HR-L7 Parsing and read cost.** `LevelByID`, `LevelByIDVersion` only when the version differs, `PathwayLevels`, `ListProgress` (reference sequence, Level 1). A cache is allowed only for immutable parsed `(id, version)` levels, never for position lists (K-16). A store signature change is Level 2.
- **HR-L8 Import while serving.** After `Store.Import` commits in another connection, the next `GET` pathway list and `POST` run see the new levels without a server restart (HR-S6).

### 3.6 Unlock rule (FR-05, FR-14, D-04, N-05)

- **HR-U1.** The level at position 1 is unlocked. The level at position n is unlocked when the level at n − 1 is solved, or it is itself solved, or any later level is solved. Position is the index in the `PathwayLevels` result, starting at 1. **Exact guarantee:** a solved level, and every level before a solved level, stays unlocked after a new version, a reorder or an insert. **An open, unsolved level after the last solved one can become locked again** when an import inserts or moves a level in front of it (B solved, C open, an import inserts X between them: X is open and C is locked until X is solved). Persisting an unlock state would be a store change (Level 2) and is not proposed.
- **HR-U2.** A solved level is never reported or treated as locked. Solved means a progress row exists for the level ID in **any** version. A new level version never removes a solve, an unlock or a star.
- **HR-U3.** Retired levels are not listed and not playable. The post-launch policy for reordering or retiring stays open (OQ-02-2).

### 3.7 Limits and the failed-recovery cap (NFR-05, D-06, D-10, D-22; ADR 0003 §3.7, §3.8)

- **HR-R1 Body cap.** Every request body that a route defines is read through `http.MaxBytesReader` at 16,384 bytes; above it `413 request_too_large`. A route that defines no body does not read one: a body sent to it is ignored, whatever its size, type or content.
- **HR-R2 Limiters.** In memory only, keyed and sized as ADR 0003 §3.7 (profile creation 60 per IP per hour with burst; runs 60 per minute per player ID with a per-IP ceiling of about 1,500 per minute; recovery 30 attempts per IP per 10 minutes). The values are recorded and `PROPOSED`. Each bucket's **sustained rate equals the PRD figure; its burst capacity is extra**, so the most one key can do from a full bucket in the first window is capacity plus refill: profile creation 120 in the first hour, per-player runs 80 in the first minute, per-IP runs 1,800 in the first minute, recovery 60 in the first 10 minutes (ADR 0003 §3.7). A strict window maximum would block a class of 30 starting together (D-10) and is a Q7 outcome, not a Level 1 choice. Each trip is `429 rate_limited` with a `limit` member (`profile_create_ip`, `run_player`, `run_ip`, `recovery_ip`) and `Retry-After` in whole seconds.
- **HR-R3 Client IP.** The peer address only (`RemoteAddr`). A forwarded header is ignored (trusting it is Level 2, Q5).
- **HR-R4 IPv6 and IPv4.** Per-IP limits key an IPv6 address by its /64 prefix and an IPv4 address whole. An IPv4-mapped IPv6 form is converted to IPv4 first, so two distinct IPv4 clients never share a bucket through the /64 mask and the two forms of one address share one bucket.
- **HR-R5 Memory bounds.** Every limiter map has an entry cap, an eviction rule at the cap and an idle sweep. The per-player map is only touched after authentication succeeded. Every map is bounded.
- **HR-R6 Injectable clock.** Every limiter and the cap take an injected clock; tests do not sleep.
- **HR-R7 One address cannot trip the cap.** The failed-recovery threshold is **strictly above the most attempts one address can make in one cap window**. With the proposed recovery bucket (capacity 30, refill 3 per minute) that maximum is 30 + 30 = 60 per 10 minutes (a bucket allows its burst plus its refill), so the threshold must be at least 61. The bucket keeps capacity 30 so that a class of 30 can each try once at the same moment (D-10).
- **HR-R8 Cap behaviour (D-22).** When the failed-attempt count reaches the threshold within the window, the server logs **one** alert line and blocks recovery for a cooldown. The cooldown has a **fixed end time**; requests made during it do not extend it. A request made while blocked is decided **before the body is read**, checks no code, consumes no code, and counts neither toward the per-IP limit nor toward the failure count. It gets `429 recovery_blocked` with `Retry-After`, the same for every request in the block. A failed attempt is a `RecoverPlayer` result of `ErrRecoveryFailed`; an invalid body or a rate-limited request is not one. State is O(1): a window start, a failure count and a blocked-until time. The window is tumbling: it starts at the first failed attempt after the previous window or block ended; the count resets when a window ends without a trip and when a block ends. The trip decision (increment, compare, set the blocked-until time, emit the alert) is made **under one lock**, so concurrent failures give exactly one trip and one alert. **In-flight overshoot:** a request that passed the block check before the trip can still reach `RecoverPlayer` after it; a failure that completes while a block is active is **not counted**, and the ceilings of HR-R9 are bounds plus that overshoot (at most the requests in flight at the trip). Re-checking the block just before `RecoverPlayer` is allowed (Level 1). The server does so and also counts the checks under way, so that failures and running checks together never pass the threshold: no overshoot is left. Next to the threshold a request waits for the checks before it, until its client leaves or for at most 5 s (Level 1); it then gets `500 internal_error`, and its code is neither checked nor consumed. A restart resets the state.
- **HR-R9 Values and arithmetic (Q8).** Proposed threshold 100, window 10 minutes, cooldown 10 minutes (ADR 0003 §3.8). The brute-force arithmetic of ADR 0003 §3.8 (code space 2^30; the **ceiling per day is the larger of** (threshold − 1) × 1,440 / window when staying under and threshold × 1,440 / cooldown when tripping fast, which is max(14,256; 14,400) = 14,400 for the proposed numbers and max(9,936; 3,360) = 9,936 for option B; expected profiles = guesses × pending codes / 2^30) is part of the owner's confirmation. Because blocked requests consume no per-IP allowance, buckets refill during a block: two addresses can trip the cap and re-trip it every cycle (with option A, recovery is blocked about 60% of the time), and a **continuous** block needs four addresses for option A and three for option B (ADR 0003 §3.8; `INFERRED`, not measured). An IPv6 "address" is a /64 prefix, and one host can control many. Ordinary typo traffic could also trip the cap. Different numbers are a Level 1 change **within** the bounds of HR-R7, HR-R8 and the PRD figures, once Q8 is answered.
- **HR-R10 Alert line.** One per trip; carries the count, threshold, window and cooldown, and nothing else (no ID, no tag, no IP, no code).

### 3.8 Logs and the player-ID tag (SP-04, D-21, NFR-08; ADR 0003 §3.5)

- **HR-G1.** Logs are JSON lines on standard output from `log/slog`. Nothing else writes to standard output or error while serving, including the `net/http` server's own error log.
- **HR-G2 Request line.** Fields: time, level, fixed message, **matched route pattern** (not the raw path; the fixed text `unmatched` when none matched), method, status, duration in ms, and the **tag** only for an authenticated request.
- **HR-G3 Never in a log line:** the player ID, the bearer, a recovery code, a request or response body, a query string, an IP address, a header value, any `err.Error()` text of the store or driver (a fixed error kind instead). A 401 line has no tag. The failed-recovery line and the alert line carry no ID, no tag, no IP and no code.
- **HR-G4 Tag derivation.** SHA-256 of the 19 bytes `stepwise-log-tag-v1`, one zero byte, then the 16 decoded bytes of the player ID; the tag is the first 12 lowercase hex characters (bounds 8 to 16). Known-answer vector (`OBSERVED`, computed with `sha256sum` while drafting): ID `00112233445566778899aabbccddeeff` gives `2ece5d2ec678`. Second vector: `000102030405060708090a0b0c0d0e0f` gives `8370c5e904ef`.
- **HR-G5 Tag scope.** The function accepts a validated 32-hex player ID only; any other input (a recovery code, a short or non-hex value) is rejected, never hashed (N-01). It is never applied to a low-entropy value.
- **HR-G6 Panics (R1-08).** A recovery middleware, outermost, catches a handler panic, logs one fixed line without an IP, and answers `500 internal_error`. `Server.ErrorLog` is backed by `slog`, so anything the server reports itself is JSON.
- **HR-G7 No keyed tag, no secret.** A keyed tag or any server secret is Level 2.

### 3.9 Errors and hardening (FR-15, NFR-06; ADR 0003 §3.9)

- **HR-E1 Error body.** `{"error":{"code":"<stable snake_case>"}}`, with `details` for `invalid_program` and `limit` for `rate_limited` (HR-E2). The server sends codes, not interface prose. Request bodies are never echoed, member names included (HR-L4).
- **HR-E2 Statuses and codes.** As the table of ADR 0003 §3.9: 400 `invalid_request`; 401 `unauthorized`; 403 `level_locked`; 404 `not_found`, `unknown_pathway`, `unknown_level`, `recovery_failed`; 405 `method_not_allowed` (with `Allow`); 409 `level_version_outdated`; 413 `request_too_large`; 415 `unsupported_media_type`; 422 `invalid_language`, `invalid_program`; 429 `rate_limited`, `recovery_blocked`; 500 `internal_error`. There is no 503 error code: `/healthz` answers 503 with its own body (HR-S7). A `rate_limited` error object also carries a `limit` member (HR-R2); `recovery_blocked` carries none; `invalid_program` carries `details`; no other error object has a member beyond `code`.
- **HR-E3 Router answers.** The 404 and 405 that `ServeMux` produces itself use the same JSON error body. A redirect the mux issues for an unclean path is allowed only if it carries `no-store` and `nosniff`; answering such a path with a redirect or with a JSON 404 is Level 1.
- **HR-E4 Headers.** `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on every response that the server's handler writes. The answers that `net/http` writes itself, before the handler is called, are outside this rule and outside HR-E1: 400 (a malformed request, for example without `Host`), 417, 431, 501 and 505. They are fixed plain text (the 417 has no body) and close the connection. `Content-Type: application/json` on every JSON body. **No CORS headers** (same origin, NFR-06) and **no cookies**.
- **HR-E5 Strict decoding.** Every request body that a route defines (HR-R1) is decoded strictly: unknown members, trailing data, a non-object top level and wrong types are `400 invalid_request`. Duplicate members (the standard decoder keeps the last, so an explicit check is needed), missing required members and a `null` or array top level are also `400 invalid_request`. For `POST /players` an empty body or `{}` is accepted and means language `id` (Level 1); every other body needs its required member. A request with a body and a `Content-Type` other than `application/json` is `415`, on a route that defines a body.
- **HR-E6 Server limits.** `http.Server` sets `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout` (above the 5 s store busy timeout), `IdleTimeout` and `MaxHeaderBytes`. The values (ADR 0003 §3.9: 5 s, 10 s, 20 s, 60 s, 8 KiB) are Level 1 and recorded.
- **HR-E7 No leaks.** A 500 body carries no detail. A response never contains a player ID other than in the `POST /players` and `POST /players/recover` bodies that the PRD defines.

## 4. In-scope implementation boundary

Authorized for the future implementer once the PRD amendment, ADR 0003 and this contract are approved and committed, and a single plan is approved:

1. `cmd/stepwiseserver` (new): configuration, `run`, startup, shutdown (HR-S).
2. `internal/api` (new): routing, authentication, handlers, error and wire shapes, the run flow, the unlock rule, the health probe (HR-A, HR-P, HR-L, HR-U, HR-E, HR-S7).
3. `internal/limit` (new): limiters, the injectable clock, the failed-recovery cap (HR-R).
4. `internal/applog` (new): slog setup, the tag, the log middleware helpers (HR-G).
5. Test files and fixtures for all of the above: fixture level trees written to `t.TempDir()` and seeded through `Store.Import`; helper processes; a stdlib load generator in test code.
6. An optional short note in the README "Development" section for the new command and the gating variable (no other README change).
7. Package, file, function, type and variable names, exact middleware order, JSON member naming inside the PRD contract, helper names are Level 1 (§10).

## 5. Explicit exclusions and deferrals

| Excluded | Goes to | Reason |
| --- | --- | --- |
| Dockerfile, image, mount paths, volume ownership, TLS, reverse proxy, serving the built frontend, hosting, container health check, runbook, first-run steps | Phase 07 | ADR 0001 §6; plan 03 exclusions |
| Frontend, typed client, picker, settings, play screen, hints | Phases 04 and 05 | |
| Level content, the filled `levels/` directory, the CI step for it | Phase 06 | |
| Automatic import at server start | Level 2 | ADR 0002 §3.6 |
| A third-party module, a keyed tag or any server secret, trusting a forwarded header | Level 2 | ADR 0003 §3.1, §3.5, §3.7 |
| Any change to the store, rules or levelset code or signatures (a `Ping`, a `context`, a position accessor) | Level 2 | accepted code; a need is reported, not assumed |
| The post-launch policy to reorder or retire levels (OQ-02-2); the stricter "repeat from level N" (OQ-02-3) | Owner | |
| Profile fields in the recovery response; endpoints other than `GET /api/v1/players/me` | Not chosen / Level 2 | DR-1 option (b) was not chosen |
| Editing the PRD beyond the drafted hunks, plans, ADR 0001 and 0002, tasks 01 and 02, `ci.yml`, `.gitignore`, `.gitattributes` | — | source documents; discrepancies are reported (§12) |
| Push, merge, tag, release, deploy | Owner | `AGENTS.md` |

## 6. Architecture and data constraints (invariants; acceptance conditions)

- **INV-1 Server is the only judge (FR-10).** The client never submits an outcome; the store records what the server computed.
- **INV-2 No personal data in any table or log (SP-01 to SP-05).** Nicknames and avatars are fixed keys. IP addresses live in memory for limiting only and are never logged.
- **INV-3 The reference solution never reaches a client (D-08).** The client form is `rules.ToClient` output. Store level reads are server-internal.
- **INV-4 The player ID is the only credential.** It travels in a header, never in a URL or a log line. The log tag derives from the 128-bit ID only.
- **INV-5 Standard library by default.** Every third-party module is a Level 2 request.
- **INV-6 CI least privilege.** `permissions: contents: read`, no secrets, only the two approved actions, unchanged.
- **INV-7 `internal/rules` stays free of I/O.** Only `internal/store` imports the driver. Level reads go to the database. The server reads the level directory at startup only to compare (D-17, D-18). Levels are never deleted.
- **INV-8 Accepted Phase 01 and Phase 02 code is protected.** A need to change it is reported as a question and classified, never assumed.
- **INV-9 Determinism over HTTP (NFR-01).** The same level version and program give a byte-identical response body.
- **INV-10 A Level 2 matter is reported, never decided by the implementer.**

Authorization model: the actor is the bearer's player. A caller can read, change and delete **only its own** profile and progress; there is no administrative endpoint. The store is safe for concurrent calls (SR-G6, SR-R5) and the server serves concurrently.

## 7. Domain outcomes and edge cases

| Case | Required result |
| --- | --- |
| Delete the profile while a run is in flight | The save returns `ErrPlayerNotFound`; the response is `401`; no result is returned |
| Recovery races a code replacement | Exactly one of them sees the code; the loser gets the same `recovery_failed` or the new code works; never two valid codes |
| Two devices use one profile | Both bearers are the same ID and both work; progress converges through `SaveResult` (D-04) |
| Any call after delete | `401 unauthorized`, the same body as for an unknown ID |
| Recovery with a used, replaced, unknown or malformed code | The same `404 recovery_failed` in every case |
| Recovery while the cap is blocking | `429 recovery_blocked` for every code, right or wrong; the code is not consumed |
| Run on a locked level | `403 level_locked`; nothing saved |
| Run on an unknown or retired level | `404 unknown_level`; nothing saved |
| Run on a stored version that is not the latest | `409 level_version_outdated`; nothing saved |
| Run with an invalid program (unknown block, `count` out of range, depth, length) | `422 invalid_program` with `details`; never an outcome |
| Body above 16 KB, on a route that defines a body | `413 request_too_large` |
| Body not JSON, unknown member, trailing data | `400 invalid_request` |
| Body with a wrong `Content-Type`, on a route that defines a body | `415 unsupported_media_type` |
| Create with language `fr` | `422 invalid_language`; no row written |
| Import while the server is running | The next list or run sees the new levels without a restart |
| Level solved, then a new version is imported | The level stays solved and unlocked; the best count is compared within a version only |
| A worse later solve | The stored best never gets worse (store SR-G3) |
| Unknown route, wrong method | JSON `404 not_found`, JSON `405 method_not_allowed` |
| Handler panic | `500 internal_error`; one JSON log line; no address in any output |
| Database unreachable | `/healthz` is `503`; other calls `500` |
| Server started on a drifted or empty tree, or a too-new database | Exit non-zero, nothing listening |

## 8. Requirement and acceptance traceability

Dispositions: **CURRENT** (this task), **ALREADY_ACCEPTED** (Phase 01 or 02, preserved), **DEFERRED** (named phase), **OUTSIDE**.

| PRD item | Requirement (short) | Disposition | Acceptance evidence (§9) |
| --- | --- | --- | --- |
| API `POST /players` | Create profile; language in the body | CURRENT (HR-P1) | V-4 |
| API `POST /players/recover` | Restore by code; same error for every failure | CURRENT (HR-P2) | V-4 |
| API `POST /players/me/recovery-code` | New code; old stops | CURRENT (HR-P3) | V-4 |
| API `GET /players/me` | Read the caller's profile (D-20) | CURRENT (HR-P4) | V-4 |
| API `PATCH /players/me` | Language only | CURRENT (HR-P5) | V-4 |
| API `DELETE /players/me` | Delete profile and progress; 204 | CURRENT (HR-P6) | V-4 |
| API `GET /pathways/{pathway}/levels` | Level list with state | CURRENT (HR-L1, HR-U) | V-5 |
| API `GET /levels/{id}` | Level JSON without the solution | CURRENT (HR-L2) | V-5 |
| API `POST /runs` | Trace, outcome, star; save on success | CURRENT (HR-L3 to HR-L5) | V-5 |
| API sentence | ID is a 128-bit bearer; the only credential; logs never carry it | CURRENT (HR-A, HR-G) | V-3, V-7 |
| FR-01 | Anonymous profile, server ID, keys | ALREADY_ACCEPTED (store); CURRENT (endpoint); DEFERRED (04, UI) | V-4 |
| FR-02 | Profile IDs in the browser | OUTSIDE (04) | — |
| FR-03 | Recovery code; hash only; single use; forgiving entry | ALREADY_ACCEPTED (store); CURRENT (endpoints); DEFERRED (04, UI) | V-4 |
| FR-05 | Levels unlocked in order | CURRENT (HR-U); DEFERRED (06): the 15 levels | V-5 |
| FR-08 | Server runs the program and returns a trace | ALREADY_ACCEPTED (rules); CURRENT (HR-L3, HR-L4) | V-5 |
| FR-09 | Five outcomes, 200-step limit | ALREADY_ACCEPTED (01); CURRENT: returned unchanged over HTTP | V-5, V-9 |
| FR-10 | Client never decides the outcome | CURRENT (HR-L3, INV-1) | V-5 |
| FR-11 | Star rule | ALREADY_ACCEPTED (01); CURRENT: returned and saved | V-5 |
| FR-13 | Best result and version rules | ALREADY_ACCEPTED (02); CURRENT: through `SaveResult` | V-5 |
| FR-15 | Language saved with the profile | ALREADY_ACCEPTED (02); CURRENT: create, read, patch; DEFERRED (04, UI) | V-4 |
| SP-01 | No free text; fixed nicknames | CURRENT (HR-P7, INV-2); DEFERRED (04) | V-4, V-8 |
| SP-02 | No personal data | CURRENT (INV-2, HR-P4 member set) | V-4, V-7 |
| SP-04 | Logs without IP; D-21 tag | CURRENT (HR-G) | V-7 |
| SP-06 | Delete profile and all progress | CURRENT (HR-P6); DEFERRED (04, UI) | V-4 |
| NFR-01 | Byte-identical trace | CURRENT over HTTP (HR-L4, INV-9) | V-5 |
| NFR-02 | `POST /runs` p95 within 100 ms | CURRENT, measured locally (V-9) | V-9 |
| NFR-05 | 16 KB cap; classroom-sized limits; recovery cap | CURRENT (HR-R) | V-6, V-9 |
| NFR-06 | One image; same origin | OUTSIDE (07); CURRENT: no CORS, no cookies | V-8 |
| NFR-08 | JSON logs; `/healthz` | CURRENT (HR-G, HR-S7) | V-2, V-7 |
| D-02 | Levels from the database at runtime | CURRENT (HR-S4, HR-S6, HR-L8) | V-2, V-5 |
| D-03 | Server refuses to start on drift | CURRENT: wiring of `CheckDrift` (HR-S3) | V-2 |
| D-04 | A new version never takes away a solve | CURRENT (HR-U2); ALREADY_ACCEPTED (store) | V-5 |
| D-05, D-06 | New code on demand; recovery security | CURRENT (HR-P2, HR-P3, HR-R7 to HR-R10) | V-4, V-6 |
| D-08 | The solution never reaches a client | CURRENT (HR-L2, INV-3) | V-5 |
| D-10 | Classroom of 30 on one IP | CURRENT (HR-R2, V-9) | V-9 |
| D-11 | Language per profile | CURRENT (HR-P1, HR-P5) | V-4 |
| D-17, D-18 | Mounted directory; import first; two-way refusal | CURRENT (HR-S3, HR-S4) | V-2 |
| D-19 | Keys for nickname and avatar | CURRENT: keys on the wire (HR-P1, HR-P4) | V-4 |
| D-20 | `GET /players/me`; recovery returns the ID only | CURRENT (HR-P2, HR-P4) | V-4 |
| D-21 | Log tag; no ID in logs | CURRENT (HR-G) | V-7 |
| D-22 | Cap alerts and blocks for a cooldown | CURRENT (HR-R8 to HR-R10) | V-6 |
| Accepted risks | ID unchanged on recovery; shared device; directory vs commit; denial of recovery after a cap trip; pseudonymous tag | ALREADY_ACCEPTED (stated, not closed) | — |
| DoD item 3 | Contract suite passes against the running server for every endpoint | CURRENT | V-4, V-5, V-8 |
| DoD item 5 | Progress survives; recovery on a second device | CURRENT (server side); DEFERRED (04, 05) | V-4 |
| DoD item 6 | Deleting a profile removes all its rows | CURRENT (HR-P6, database check); ALREADY_ACCEPTED (store) | V-4 |

**GAP:** none found. Q4 to Q8 are owner confirmations, not requirement gaps (§12).

## 9. Verification contract (for the future implementation; nothing here has been run)

Every row below is a **future** obligation. The drafting unit ran none of it. Commands are those of ADR 0001 §3.2 plus the commands for the new packages, from the repository root. Tests use the **real driver** and temporary database files under `t.TempDir()`; no mock stands in for SQLite behaviour (task 02 §9). Mandatory: V-1 to V-11, and V-12 where cgo is available.

**Seams (names `OBSERVED` in the repository; their behaviour must be confirmed by reading before use):** `runImport(args []string, stdout, stderr io.Writer) int` (`cmd/levelimport/import.go`) and `runCheck(args, stdout, stderr) int` (`cmd/levelcheck/check.go`), the pattern the server entry point copies; `store.Open`, `Migrate`, `CheckDrift(fs.FS)`, `Import(fs.FS)`; `store.WithClock`, `store.WithRandomSource`; the helper-process pattern of `internal/store/helper_unix_test.go`, `internal/store/live_test.go`, `cmd/levelimport/import_unix_test.go`; the secrecy and log-capture pattern of `internal/store/secrecy_test.go` (it captures the standard logger and the process's standard output and error during every call); fixture trees and helpers of `internal/store/import_test.go`, `firstrun_test.go`, `internal/levelset/testdata/trees/valid`, `internal/rules/testdata/levels/valid`; the golden encodings in `internal/rules/testdata/golden/`.

| ID | Required behaviour | Positive and negative scenarios | Seam | Required observed outcome |
| --- | --- | --- | --- | --- |
| V-1 | Dependencies and boundaries (HR-D1 to HR-D6) | `go.mod` and `go.sum` unchanged; the four allowlist tests and the two forbidden-import tests pass unchanged; the import direction holds, with a synthetic negative case; no package other than `internal/store` imports the driver; a source search finds no `rules.Program{` or `rules.Level{` outside tests | Go test with the existing `go list` helpers; `git diff --stat`; source search | Each negative case fails its check; the real tree passes; no file outside §4 changes |
| V-2 | Startup, configuration, shutdown, health (HR-S1 to HR-S7) | Refuses on: a drifted tree, an empty tree, a database newer than the program, a missing database path, a missing level directory, an unparsable address; each exits non-zero **without listening** (a connection attempt is refused); passes after `Store.Import`; first run before the import refuses; no function imports levels; a signal drains and exits 0 with the store closed; `/healthz` is `200` with a reachable database and `503` with a closed one; the body has no counts or paths; an import while serving is visible without restart | `run(args, stdout, stderr) int`; the listener-taking function; a helper process for signals and refusal | Exit codes and non-listening as stated; health bodies exact; no log line carries a value of the configuration beyond fixed text |
| V-3 | Authentication (HR-A1 to HR-A5) | 401 for: no header, wrong scheme, short, long, upper-case, non-hex, unknown and deleted IDs, all with identical status, body and headers; a malformed bearer makes no database call (a store wrapper or a closed database proves it); a valid bearer in a query string is ignored; a player deleted between authentication and the store call (HR-A5) gives 401 with no result; unauthenticated endpoints are exactly the three of HR-A3 | Real server; table-driven client | One shape for every 401; no database call on a malformed bearer |
| V-4 | Players (HR-P1 to HR-P7) | Create with `""`, `id`, `en`, `fr`; extra member; recover on a "second device" (new client, same code) with the same player ID returned; a used code, a replaced code, an unknown code and a malformed code give identical bytes and headers; two concurrent recoveries succeed once; replace code and the old one fails; **`GET /players/me`**: member set exactly `nickname`, `avatar`, `language`, 401 for an unknown and a deleted ID, `no-store`; `PATCH` language only (other members rejected, response equals the next `GET`); `DELETE` leaves zero rows in every table (checked in the database) and the next call is 401; the recovery response has only `player_id` | Real server; direct SQL read of the temporary database | As stated; the profile allowlist test fails if a member is added |
| V-5 | Levels, runs and unlock (HR-L1 to HR-L8, HR-U1 to HR-U3) | Solving level 1 unlocks level 2; a worse later solve never lowers the best; importing a new version never removes a solve or unlock; the §7 edge cases for locked, unknown, retired and older-version levels; an invalid program returns `invalid_program` with `details`, never an outcome, with no member name of the client and at most 20 entries; the run body equals `rules.EncodeResult` of `ComputeResult` computed in the test from the level read back from the store, and equals the committed Phase 01 golden file (`internal/rules/testdata/golden/<case>.golden.json`, for example `reached_goal.golden.json`) byte for byte, after stripping the golden file's single trailing `\n` (`EncodeResult` writes none), wherever a fixture level and program reproduce that case; the golden inputs are unexported test helpers of package `rules` and cannot be imported, so the server tests write their own fixture level files, and the implementer confirms by reading the golden file that a fixture reproduces its case (`UNVERIFIED` here); the precedence order of HR-L9 (for example a program that is invalid **only under `ValidateProgram`**, such as a disallowed block type or more than `max_blocks`, sent to a locked level gives 403, whereas a count or depth error found by `ParseProgram` gives 422 first; an unauthenticated invalid body gives 401); a request with an outcome, star or count member is rejected; no level response contains the solution (type-level and byte-level); solved and earlier levels stay unlocked after an insert or reorder, and an open unsolved level behind the insertion point is locked again (the recorded behaviour of HR-U1); an import while serving is visible | Real server; fixture tree seeded through `Store.Import`; golden files | Results exactly as stated; response bytes equal the computed encoding and the golden bytes where a golden case is reproduced |
| V-6 | Limits and the cap (HR-R1 to HR-R10) | 413 above 16,384 bytes and not at 16,384; 429 at each limit naming the key that trips it, with `Retry-After`; IPv6 addresses of one /64 share a bucket; two distinct IPv4 peers do not share a bucket, and the IPv4 and IPv4-mapped forms of one address do; the first-window maxima of HR-R2 from a full bucket (for example 60 recovery attempts, then 429); map entry caps, idle sweep and eviction with an injected clock; the cap trips with an injected clock, logs **one** alert, blocks, ends at the fixed time, a correct code during the block is not consumed and a later correct code still works, requests during the block do not extend it or count against the per-IP limit; the cap threshold is above capacity plus refill over the window of the recovery limiter (an assertion on the constants, HR-R7); one address hammering recovery for a whole window gets 429 and never trips the cap; **200 concurrent failed recoveries give exactly one alert and one block**; the window resets at its end and at the end of a block; two addresses re-trip the cap in consecutive cycles and three do not hold a continuous block (option A); a failure that completes during a block is not counted; a forwarded header (`X-Forwarded-For`, `Forwarded`) is ignored and does not change the limit key (HR-R3); the 200-failure and multi-address cap tests run at the limiter and cap level with injected keys and clock, **not** over loopback (one peer address is limited by its own bucket of 30); tests that trip the cap are isolated | `internal/limit` unit tests; real server; injected clock | As stated; no sleeping test |
| V-7 | Logs (HR-G1 to HR-G7) | Capture standard output and error on a real server over a scripted session: every line is JSON; no raw player ID, IP address, bearer, recovery code or body appears; the tag appears on authenticated lines and equals the known-answer vector for a known ID; the route pattern, not the raw path, is logged (a 404 on a path holding an ID-like string logs `unmatched`); the 401, recovery-failure and alert lines carry no ID and no tag; a forced panic through the recovery middleware and the `slog`-backed `ErrorLog` prints no IP and only JSON; the tag function rejects a recovery code and any non-ID input | Real server; capture pattern of `internal/store/secrecy_test.go`; a test-only route that panics | No forbidden value in any captured byte; vectors match |
| V-8 | Hardening and wire conventions (HR-E1 to HR-E7) | Server timeouts and `MaxHeaderBytes` are set (read from the constructed server); strict decoding rejects unknown members and trailing data; a wrong `Content-Type` is 415; `no-store` and `nosniff` on every response of the handler, including errors and router-generated 404 and 405 (not the answers `net/http` writes itself, HR-E4); no CORS headers; no `Set-Cookie`; the error body has only the documented members; strict-decoding negatives for `null`, an array, a missing required member and a duplicate member (each `400 invalid_request`); a router redirect, if issued, carries `no-store` and `nosniff`; a `rate_limited` body has exactly `code` and `limit`, and the `/healthz` 503 body is `{"status":"unavailable"}` only; a 500 body has no detail; `/healthz` carries no counts | Real server; header assertions on every endpoint | As stated |
| V-9 | Performance and load (NFR-02, D-10, HR-R2) | `POST /runs` p95 at the step limit recorded with the machine description; **30 parallel clients from one address**, each paced at no more than 40 requests per minute (30 × 40 = 1,200, under the per-IP ceiling of about 1,500; the unpaced 30 × 60 = 1,800 would exceed it, N-08), create profiles and submit runs without a 429; a recovery scenario that stays inside the per-IP limit and does not trip the cap; stdlib load generator only | Real server; gated by an environment variable (`STEPWISE_PERF_TESTS=1`, name Level 1) | p95 at most 100 ms locally, or the shortfall reported and a store-side cost question raised (Level 2); no 429 for the 30 clients; **skipped tests reported as skipped, never as passed**; the gated tests must be run once with the variable set |
| V-10 | Regression and scope (HR-D5) | Full `go test ./...`, `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go mod verify`, `go run ./cmd/levelcheck internal/rules/testdata/levels/valid`; `git diff --stat`; read `.github/workflows/ci.yml` | Local shell | All exit 0 (skips counted and listed); the 989 baseline tests still pass; only §4 files changed; `ci.yml` permissions, triggers, runner and the two pinned actions unchanged |
| V-11 | Rule coverage (all HR rules of §3) | Build a table: HR ID, V row, test name, result | The completion report | Every HR rule has passing evidence, or its deviation is reported (§11 item 2) |
| V-12 | Race detector (mandatory where cgo is available) | `go test -race ./internal/limit/... ./internal/api/...` and, for regression, `go test -race ./...`; the concurrent limiter and cap tests are included | Local shell (needs cgo) | Pass; where cgo is unavailable the report says "race not run" and that the concurrency tests ran without it |

A green GitHub Actions run is owner-triggered after an authorized push; the executor must not push.

## 10. Implementation authority

- **LEVEL_0** (autonomous): compiling, debugging, writing tests, fixtures and helper processes, temporary databases and trees under `t.TempDir()`, in-scope repairs, scratch modules for experiments outside the repository.
- **LEVEL_1** (choose and record the reasoning in the completion report): command, package, file and type names; handler structure and middleware order; JSON member naming inside the PRD contract; the bucket sizes whose sustained rates equal the PRD figures (HR-R2; the burst allowance and the resulting first-window maxima are as confirmed under Q7) and the cap numbers inside the bounds (HR-R9, after Q8); map entry caps, sweep period and eviction detail; timeout and drain values; the default listen address and environment variable names; the health probe mechanism; whether a cache of immutable parsed levels is added (never a cache of position lists); how router 404 and 405 become JSON; test helpers; the load-generator shape; the README note.
- **LEVEL_2** (stop and ask the owner): any third-party module or tool; a keyed tag or any server secret; trusting a forwarded client-IP header; any change to a store, rules or levelset signature or to accepted Phase 01 or Phase 02 code (including a `Ping`, a `context` or a position accessor); importing levels at server start; any CI secret, write permission, new action or artifact; any PRD change beyond the drafted hunks; any change to D-14 to D-22 or the accepted risks; choosing DR-1 option (b); weakening any invariant of §6; any product-visible rule not settled by the PRD, ADR 0003 or this contract (for example the retire and reorder policy).

## 11. Completion criteria and evidence (for the future executor)

The executor may finish with **`READY_FOR_REVIEW`** only when all of these hold:

1. V-1 to V-11, and V-12 where cgo is available, exist and pass locally, with the actual commands and output in the report. V-9 was run once with its variable set; a skipped V-9 is reported as `INCOMPLETE`, not as passed.
2. Every HR rule of §3 is implemented and mapped to at least one passing V row in the V-11 table, or the deviation is reported.
3. The Appendix A dispositions are implemented as written, or each deviation is reported.
4. Every Level 1 choice of §10 that was made is listed with its reason, including the recorded limiter and cap numbers.
5. The report includes: the base revision; the changed files; the exact working-tree state; the Go version used locally and, if a run exists, the one the GitHub Actions run used; the p95 result with the machine used; skipped or unverified checks (V-12 and the GitHub run); deviations and limitations; and any question that needs the owner (for example a store-side cost problem).
6. Only the files of §4 were created or changed.

Otherwise it finishes **`BLOCKED`** (a Level 2 question, missing access or tooling) or **`INCOMPLETE`** (evidence missing). These verdicts are for the future implementation, not for the session that drafted this contract.

**Phase 03 done** additionally needs, outside the executor's authority: the owner pushes and the workflow passes on GitHub; Q4 to Q8 answered or accepted; an independent review accepts the implementation.

## 12. Sources and unresolved matters

**Basis:** commit `d97693560df15c2570a8b5734eb35ae94c3648be`; the source hashes of ADR 0003 §10 (34 of 34 verified before any edit). `docs/prd.md` is the **working-tree draft** with D-20 to D-22 (SHA-256 `ac6b1c7730a3ee5df8600efd61c59a9fb4cfc4d70f9001dda9d8617eaa4c1d79`), not committed. Also read: plans `00` and `03` to `07`, `docs/plans/02-persistence-and-level-store.md` §11, `go doc` of `internal/store` and `internal/rules`, `internal/store/store.go` and `keys.go`, `cmd/levelimport/import.go`, `.github/workflows/ci.yml`, `go.mod`, the test names of `internal/rules/imports_test.go`, the Phase 03 scope-readiness reviews (rounds 1 and 2, working documents kept outside this repository) and the owner's global agent instructions, also kept outside this repository.

**Owner decisions recorded (`REPORTED`, 2026-12-20; "I will follow the recommendation", then "For now I approve and accepted them"; revisable):** DR-1 (D-20), DR-2 (D-21), DR-3 (D-22). They become approved when the owner approves the PRD amendment. Not yet in any committed file.

**Owner confirmations (given on 2026-12-23: the owner accepts Q4 to Q8 as written here; Q5 and Q8 are to be looked at again before launch):**

| ID | Question | Proposed default |
| --- | --- | --- |
| Q4 | Locked, retired, older-version runs; unlock after an insert or reorder | 403, 404, 409 as in HR-L6; solved and earlier levels stay unlocked, **an open unsolved level can re-lock** after an insert or reorder (HR-U1); OQ-02-2 stays open |
| Q5 | Trust a forwarded header | Peer address only; a proxy collapses the limits (N-07); answer before Phase 07 |
| Q6 | Limits beyond the 16 KB cap for `GET`, `PATCH`, code replacement, 401 floods | None; accepted |
| Q7 | The first-window maxima of all four buckets against the PRD "about" figures; recovery about 30 per IP per 10 minutes against a class of 30 | Keep each PRD figure as the **sustained** rate and accept the burst on top: 120 profile creations in the first hour (PRD about 60), 80 runs per player in the first minute (60), 1,800 runs per IP in the first minute (about 1,500), 60 recovery attempts in the first 10 minutes (about 30); recovery scenario in V-9; note the tension with D-10 |
| Q8 | Cap numbers and the blocked response | 100 / 10 min / 10 min (option B 70 / 10 min / 30 min); distinct `429 recovery_blocked`; the arithmetic of ADR 0003 §3.8 (ceiling about 14,400 guesses a day for A and 9,936 for B, the larger of the stay-under and trip-fast rates; one address can make 60 attempts per window, so the threshold must be at least 61; two addresses can trip the cap and re-trip it every cycle, blocked about 60% of the time with A; a continuous block needs four addresses for A and three for B; typo traffic could also trip it) |

**Level 2 questions:** none blocks this draft. Seam findings reported, not decided: the store has no ping (HR-S7 uses an existing read); `rules.Level` carries no position or retirement flag (HR-L6 derives them from `PathwayLevels`); per-request level parsing cost is unmeasured and a store-side fix would be Level 2.

**Known source discrepancies (reported, not edited):** `README.md` lines 7 and 57; plan `00` line 10 and line 72 (superseded by D-21); plan `03` line 7, lines 32, 60, 62, 135, 141, 150 and step 1; plan `04` (no profile read); plan `07` line 64 (fresh volume needs the first import); the 057 instruction's wrong file for the allowlist test; PRD SP-04's "reverse proxy" clause kept beside the in-memory sentence; the drafting instruction's "database ping" versus the store (no ping); "PD-001–006" and PRD line 173.

---

## Appendix A — Disposition of the scope-readiness findings

| Item | Disposition | Where |
| --- | --- | --- |
| R1-01 (DR-1) | **Decided**: `GET /api/v1/players/me`; recovery response unchanged. PRD D-20 (draft). `FindPlayer` already returns the data; no store change | HR-P2, HR-P4 |
| R1-02 (DR-2) | **Decided**: derived tag, never the ID. PRD D-21 and SP-04 (draft) | HR-G3 to HR-G5 |
| R1-03 (DR-3) | **Decided** at behaviour level: alert and block for a cooldown. PRD D-22 (draft); numbers Level 1 within bounds, Q8 | HR-R7 to HR-R10 |
| R1-04 (Q4) | Open, non-blocking; proposed default stated | HR-L6, HR-U3, §12 |
| R1-05 (Q5) | Open, non-blocking; default peer address only | HR-R3, §12 |
| R1-06 (Q6) | Open, non-blocking; default none, accepted | §12 |
| R1-07 (Q7) | Open, non-blocking; PRD numbers kept; recovery scenario added | V-9, §12 |
| R1-08 | Required control: recovery middleware, `slog`-backed `ErrorLog`, forced-panic test | HR-G6, V-7 |
| R1-09 | Contract content: server `main`, configuration, startup, shutdown, wire form, zero-rows check | HR-S1 to HR-S5, HR-P6, V-2, V-4 |
| R1-10 | Plan 03's false "None blocking" and logging contradiction superseded by this contract's decision table | §12 discrepancies, Appendix B |
| R1-11 | Resolved as a contract rule: programs only from `ParseProgram`, levels only from store reads | HR-D6, V-1 |
| R1-12 | The allowlist tests are in `internal/rules/imports_test.go` | §2, HR-D2 |
| N-01 | Tag derivation fixed; never for a recovery code; known-answer vectors | HR-G4, HR-G5, V-7 |
| N-02 | Route pattern logged, not the raw path | HR-G2, V-7 |
| N-03 | Cap rules: fixed cooldown, threshold above the per-IP limit, blocked requests consume nothing, one alert with counts only | HR-R7 to HR-R10, V-6 |
| N-04 | IPv6 /64 keying; entry caps, eviction and sweep | HR-R4, HR-R5, V-6 |
| N-05 | Sticky unlock | HR-U1, HR-U2, V-5 |
| N-06 | Injectable clock and configurable numbers; isolate cap-tripping tests | HR-R6, V-6 |
| N-07 | A proxy collapses per-IP limits; Q5 before Phase 07 | HR-R3, §12 |
| N-08 | Load test paced under the per-IP ceiling | V-9 |
| Level 1 list: stdlib stack, command and layout, configuration, startup sequence, shutdown, K-16, health, run flow, error vocabulary, delete during a run, hardening, store has no context, verification environment, shared profile object | Each placed in a rule or a verification row | HR-D1, HR-S1 to HR-S7, HR-L4, HR-L5, HR-E1 to HR-E7, HR-A5, V-2 to V-9, ADR 0003 §3 |

## Appendix B — Decision fidelity

| Decision | Affirmative rules | Negative rules | ADR 0003 | This contract | Evidence |
| --- | --- | --- | --- | --- | --- |
| D-02 | Levels come from the database | No level served from a file | §3.4 | HR-S4, HR-S6, HR-L8 | V-2, V-5 |
| D-04 | A new version never takes away a solve, unlock or star | No lock on a solved level | §3.11 | HR-U1, HR-U2, HR-L5 | V-5 |
| D-05 | New code on demand; the old stops | Plain code not stored or logged | §3.9 | HR-P3 | V-4, V-7 |
| D-06 | Per-IP limit plus a server-wide cap; single use; the same response for every failure | No distinguishable failure; blocked state is not an oracle | §3.7, §3.8 | HR-P2, HR-R7, HR-R8 | V-4, V-6 |
| D-08 | The solution never goes to a client | No solution member in any response | §3.10, §3.11 | HR-L2, INV-3 | V-5 |
| D-10 | A class of 30 on one IP is never blocked | Load test paced under the ceiling | §3.7, §3.13 | HR-R2, V-9 | V-9 |
| D-11 | Language saved per profile; PATCH changes it only | No other field patchable | §3.9 | HR-P1, HR-P5 | V-4 |
| D-17, D-18 | Directory read at startup only to compare; import before first start; refuse on drift in both directions | No auto-import; no level read from files while serving | §3.4 | HR-S3, HR-S4 | V-2 |
| D-19 | Keys on the wire for nickname and avatar | No word or picture sent; no client-supplied key | §3.9 | HR-P1, HR-P4, HR-P7 | V-4 |
| D-20 | `GET /players/me` returns nickname key, avatar key, language | The recovery response returns only the player ID; no id, no `created_at` | §3.9 | HR-P2, HR-P4 | V-4 |
| D-21 | A derived non-reversible tag of the 128-bit ID in logs | No ID, bearer, code, IP or body in logs; no tag on a 401; tag never for a recovery code | §3.5 | HR-G2 to HR-G5 | V-7 |
| D-22 | Alert in the logs and recovery blocked for a cooldown | No extension of the cooldown; no code consumed while blocked; no ID, tag, IP or code in the alert | §3.8 | HR-R7 to HR-R10 | V-6 |
| SP-04 | Logs hold the derived tag | No IP address in any log; IPs in memory only | §3.5, §3.7 | HR-G3, INV-2 | V-7 |

## Appendix C — Disposition of the independent draft-specification review, round 1 (rev 2)

The review (kept outside this repository) returned no blocking finding. Each finding below is closed in this revision unless marked otherwise.

| ID | Severity | Disposition | Where |
| --- | --- | --- | --- |
| P3-DSR-01 | Non-blocking | **Fixed.** The ceiling is the larger of the stay-under and the trip-fast rates (14,400 for the proposed numbers, 9,936 for option B); 7,200 is no longer called a ceiling | HR-R9, ADR 0003 §3.8, §7 |
| P3-DSR-02 | Non-blocking | **Fixed.** The false "reorder cannot lock an open level" is replaced by the exact guarantee; the re-lock case is a V-5 case and is stated under Q4 | HR-U1, V-5, §12, ADR 0003 §3.11, §7 |
| P3-DSR-03 | Non-blocking | **Fixed.** Sustained rate equals the PRD figure; burst is extra; first-window maxima listed; Q7 states 60 | HR-R2, §10, §12, ADR 0003 §3.7, §7 |
| P3-DSR-04 | Non-blocking | **Fixed; the address count was corrected twice.** Tumbling-window rule, trip under one lock, 200-concurrent-failure test. Rev 2 wrongly said two addresses hold a continuous block; round 2 showed they re-trip every cycle (blocked about 60% of the time with option A) and that a continuous block needs four (A) or three (B), because buckets refill during a block. Rev 3 states that (`INFERRED`, not measured) | HR-R8, V-6, ADR 0003 §3.8 |
| P3-DSR-05 | Non-blocking | **Fixed.** `limit` is a documented member of `rate_limited`; `/healthz` 503 is not the error envelope; no 503 error code | HR-E1, HR-E2, HR-S7, V-8, ADR 0003 §3.9 |
| P3-DSR-06 | Non-blocking | **Fixed.** Ordered precedence lists for runs and recovery | HR-L9, ADR 0003 §3.9, V-5 |
| P3-DSR-07 | Non-blocking | **Fixed.** The concurrent limiter and cap tests run with `-race` where cgo is available, otherwise the report says "race not run" | V-12, ADR 0003 §3.13 |
| P3-DSR-08 | Non-blocking | **Fixed.** IPv4 and IPv4-mapped keying rule and V-6 cases; strict-decoding negatives in V-8 | HR-R4, V-6, V-8 |
| P3-DSR-09 | Non-blocking | **Fixed.** The golden comparison method is stated | V-5, ADR 0003 §3.13 |
| P3-DSR-10 | Note | **Fixed.** The repeatable denial of recovery is stated plainly | HR-R9, ADR 0003 §3.8, §5, §7 |
| P3-DSR-11 | Note | **Not changed here.** PRD wording tidy (D-06's "Decided" date, SP-04 clause overlap) is left to the owner at approval | `docs/prd.md` |
| P3-DSR-12 | Note | **Fixed.** A router redirect must carry `no-store` and `nosniff`; Level 1 whether to redirect | HR-E3, V-8, ADR 0003 §3.9 |
| P3-DSR-13 | Note | **Partly applicable.** No `Q1` to `Q3` appear in these documents; the R1 and N identifiers resolve through Appendix A | Appendix A |

### Re-review round 2 (on rev 2) and rev 3 dispositions

Round 2 returned `DRAFT_SPEC_READY` with no blocking finding and ten new non-blocking findings, all applied in rev 3. A re-review of rev 3 is optional (the changes are wording and test rows).

| ID | Severity | Disposition | Where |
| --- | --- | --- | --- |
| P3-DSR-R2-01 | Non-blocking | **Fixed.** Two addresses re-trip the cap every cycle (about 60% blocked with A); a continuous block needs four (A) or three (B); the rev 2 claim and its "correction to the review" are withdrawn; the /64 prefix note is added | HR-R9, ADR 0003 §3.8, §5, §7 |
| P3-DSR-R2-02 | Non-blocking | **Fixed.** In-flight overshoot and "a failure during a block is not counted"; the 200-failure and multi-address tests run at the limiter level, not over loopback | HR-R8, V-6, ADR 0003 §3.8, §3.13 |
| P3-DSR-R2-03 | Non-blocking | **Fixed.** Precedence line for `POST /players` | HR-L9, ADR 0003 §3.9 |
| P3-DSR-R2-04 | Non-blocking | **Fixed.** The 403 example is limited to programs invalid only under `ValidateProgram` | V-5 |
| P3-DSR-R2-05 | Non-blocking | **Fixed.** Duplicate and missing members, `null` and array bodies in the strict-decoding rule; empty body for `POST /players` | HR-E5, ADR 0003 §3.9 |
| P3-DSR-R2-06 | Non-blocking | **Fixed.** The golden file named, the trailing-newline rule stated; fixture equivalence marked `UNVERIFIED` | V-5, ADR 0003 §3.13 |
| P3-DSR-R2-07 | Non-blocking | **Fixed.** Forwarded-header case in V-6; delete-in-flight scenario in V-3 and a Level 1 seam in HR-A5; V-12 in §11 | V-3, V-6, HR-A5, §11 |
| P3-DSR-R2-08 | Non-blocking | **Fixed.** Q7 now covers all four buckets | §12, ADR 0003 §7 |
| P3-DSR-R2-09 | Note | **Fixed.** Typo traffic can trip the cap without an attacker | ADR 0003 §5, HR-R9, §12 |
| P3-DSR-R2-10 | Note | **Fixed.** Heading reads "ten routes" | ADR 0003 §3.9 |

### Implementation review findings and rev 4 dispositions

The independent review of the implementation (on `235978d`, kept outside this repository) reported three findings that need contract wording. The owner accepted its recommendations on 2026-12-23.

| ID | Severity | Disposition | Where |
| --- | --- | --- | --- |
| N2 | Non-blocking | **Fixed.** `details` repeats no member name of the client and has at most 20 entries | HR-L4, HR-E1, V-5, ADR 0003 §3.9 |
| N3 | Non-blocking | **Accepted.** The header rule covers what the handler writes; the five answers of `net/http` itself are outside it | HR-E4, V-8, ADR 0003 §3.9 |
| N4 | Non-blocking | **Confirmed.** A route that defines no body ignores one, unread | HR-R1, HR-E5, ADR 0003 §3.9 |

### Re-review of the repair and rev 5 dispositions

The re-review (of `235978d..86b14bb`, kept outside this repository) returned `NO_BLOCKING_FINDINGS` with three non-blocking findings.

| ID | Severity | Disposition | Where |
| --- | --- | --- | --- |
| R1 | Non-blocking | **Fixed.** A recovery next to the cap waits at most 5 s, and not after its client has left | HR-R8, ADR 0003 §3.8 |
| R2 | Non-blocking | **Fixed.** Leftover wording on bodies, on the 417 answer and on the overshoot | HR-L9, HR-R8, HR-E4, §7, ADR 0003 §3.8, §3.9 |
| R3 | Non-blocking | **Fixed** in the source guard test; no contract wording | — |
