# ADR 0003 — HTTP Server, API Conventions, Logging, Limits and Operations

**Status:** **Approved by the product owner on 2026-12-20** ("I accept and approve the documents"), together with the PRD amendment D-20 to D-22 and `docs/tasks/03-http-api.md`, at rev 3 and after two independent reviews. The approval covers every item marked `PROPOSED` below, including the defaults Q4 to Q8 as written in §7; the owner may revise them later ("for now", DR-1 to DR-3). Approval alone authorizes no implementation: the single implementation plan, preflight and a separately authorized implementation come next. Review history: independent review round 1 (on rev 1) returned `DRAFT_SPEC_READY` with no blocking finding; the re-review, round 2 (on rev 2) also returned `DRAFT_SPEC_READY` with no blocking finding; rev 3 applies its findings and has not been re-reviewed. Every item marked `PROPOSED` is a recommendation that takes effect only when the product owner approves this ADR. Writing this draft grants no implementation authority.
**Date drafted:** 2026-12-20
**Revision:** rev 5 (2026-12-23): wording left over from rev 4 and the wait of a recovery next to the cap (re-review findings R1 and R2), and the owner's confirmation of the defaults Q4 to Q8 ("Yes please, I follow the recommendation"); not independently reviewed. Here: §3.8 rule 8, §3.9, §7. rev 4 (2026-12-23): implementation-review findings N2, N3 and N4. On 2026-12-23 the owner accepted the recommendations for the implementation-review findings N2, N3 and N4 ("N2, N3 and N4 I will proceed as recommended"); rev 4 writes them down and has not been independently reviewed. Here: §3.9 (error body, headers and hardening). rev 3 (2026-12-20): fixes from the independent re-review, round 2 (on rev 2; kept outside this repository), findings P3-DSR-R2-01 to R2-10. Here: §3.7 (/64 note), §3.8 (address counts corrected: two addresses re-trip but do not hold a continuous block; in-flight overshoot), §3.9 (heading, precedence for `POST /players`, strict decoding), §3.13 (golden file, where the 200-failure test runs), §5, §7 (Q7 for all four buckets, Q8). rev 2 (2026-12-20): fixes from the independent draft-specification review, round 1 (kept outside this repository), findings P3-DSR-01 to P3-DSR-13 except P3-DSR-11 (a PRD wording tidy left to the owner). Here: §3.7 (windowed maxima, IPv4 keying), §3.8 (cap ceiling, window and lock rules, addresses needed), §3.9 (error envelope, precedence lists, redirects), §3.11 (re-lock statement), §3.13 (race detector, golden method), §5, §7 (Q4, Q7, Q8). rev 1 (2026-12-20): first draft.
**Scope:** Engineering decisions that Phase 03 (HTTP API) must fix and that Phases 04, 05 and 07 inherit: the HTTP stack, the server command and package layout, configuration, startup and shutdown, the logging contract and the player-ID log tag, authentication, rate limiting and the failed-recovery cap, the error and wire conventions, the run and unlock rules, `/healthz`, and the verification environment. Nothing else.
**Sources (basis: commit `d97693560df15c2570a8b5734eb35ae94c3648be`, branch `phase-03`; PRD v0.2 with the **uncommitted** working-tree amendment D-20 to D-22):**
- `docs/prd.md` (SHA-256 in §10) — API contract (v1), FR-01, FR-03, FR-05, FR-08, FR-10, FR-11, FR-13, FR-15, SP-01, SP-02, SP-04, SP-06, NFR-01, NFR-02, NFR-05, NFR-06, NFR-08, Decisions D-02 to D-06, D-08, D-10, D-11, D-17 to D-22, "Accepted risks", Definition of done items 3, 5 and 6.
- `docs/adr/0001-backend-layout-toolchain-and-ci.md` §3.1, §3.3, §3.4, §3.5 (approved) and `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` §3.1, §3.4, §3.7, §3.9, §5, §6 (approved).
- `docs/tasks/01-rules-core.md` §3.2, §3.4 to §3.9, §5 and `docs/tasks/02-persistence-and-level-store.md` (approved, accepted and merged).
- `docs/implementation-plan/00` and `03` to `07` (**PROPOSED** roadmap documents, not authority); `docs/plans/02-persistence-and-level-store.md` §11 (K-16).
- The Phase 03 scope-readiness review, rounds 1 and 2 (2026-12-20; working documents kept outside this repository), and the owner decisions given after round 1.
**Related task:** `docs/tasks/03-http-api.md` (draft task contract, written in the same authoring unit).

Labels: `DOCUMENTED` (read from a source file at the basis commit), `OBSERVED` (seen in the repository or by a read-only command on 2026-12-20), `REPORTED` (an owner decision relayed from a session message and not yet approved in a repository file), `INFERRED`, `PROPOSED`, `UNVERIFIED`. No code, test or build command was run to write this draft; `go doc`, `grep`, `sed` and `sha256sum` only.

---

## 1. Context

- **Phases 01 and 02 are accepted and merged.** `internal/rules` (pure rules library), `internal/levelset` (shared level checks), `internal/store` (SQLite, players, recovery, progress, level reads, import, drift guard), `cmd/levelcheck` and `cmd/levelimport` exist. There is no HTTP server, no configuration code, no logging code and no `/healthz`. `OBSERVED` (`git ls-files`, 112 files).
- **Why a decision is needed now.** ADR 0001 §6 and ADR 0002 §6 leave the HTTP stack, routing, request limits, logging, `/healthz` and the server's configuration and use of the drift guard to Phase 03. Phases 04 (typed client), 05 (play screen: trace, error and validation fields) and 07 (image, health check, level import at first run) build on the choices made here.
- **The store seams Phase 03 must live with** (`go doc -all ./internal/store`, `OBSERVED`): `Open(path, opts...)` (no options), `Migrate`, `CheckDrift(fs.FS)`, `CreatePlayer`, `FindPlayer`, `SetLanguage`, `DeletePlayer`, `RecoverPlayer`, `ReplaceRecoveryCode`, `SaveResult`, `ListProgress`, `PathwayLevels`, `LevelByID`, `LevelByIDVersion`, `Import`, `Close`. No method takes a `context.Context`. There is **no exported method to ping the database** (the `*sql.DB` is unexported). Connections: a pool of four, a 5,000 ms busy timeout, `_txlock=immediate`, so every transaction takes the write lock when it begins (`internal/store/store.go`, `OBSERVED`).
- **Owner decisions this ADR records** (`REPORTED`, 2026-12-20; drafted in `docs/prd.md` as D-20 to D-22): DR-1 the caller reads its own profile with `GET /api/v1/players/me` (option (a); `POST /api/v1/players/recover` keeps returning only the player ID); DR-2 operational logs carry a derived, non-reversible tag of the player ID and never the ID; DR-3 the server-wide cap on failed recovery attempts raises an alert in the logs and blocks recovery for a cooldown. The owner said "I will follow the recommendation" and then "For now I approve and accepted them". "For now" means revisable. The owner did **not** confirm Q4 to Q8 (§7); they are `PROPOSED` defaults.
- **Toolchain observed locally:** go1.27.5 (`OBSERVED`). CI resolves its own patch release from `go-version-file: go.mod` (`INFERRED`, not checked). CI on `d976935` is `UNVERIFIED` (same tree as the green `5745d81`).
- **Phase 03 scope-readiness.** Round 2 returned `SCOPE_READY` on `d976935`, from a subagent briefed by the round 1 session, so its independence is limited. It means only "ready to write this ADR and the contract". It is not a draft review and not an approval.

## 2. Approved decisions this ADR must respect

| Decision | Exact rule (including negative rules) | Source | Where honoured here |
| --- | --- | --- | --- |
| D-02 | At runtime the server reads levels from the database; it does not serve a level from a file | `prd.md` D-02 | §3.4 (directory read at startup only), §3.11 |
| D-04 | A new version never takes away a solve, unlock or star | `prd.md` D-04, FR-13 | §3.10, §3.11 |
| D-05 | "Show code" generates a new code and invalidates the old one; only the hash is stored | `prd.md` D-05 | §3.9 (endpoint shape) |
| D-06 | Per-IP limit plus a server-wide cap on failed attempts; single-use codes; the same response for every failure | `prd.md` D-06 (amended draft) | §3.7, §3.8 |
| D-08 | The reference solution is never sent to a client | `prd.md` D-08, FR-04 | §3.10, §3.11 |
| D-10 | Rate limits are sized for a classroom of 30 on one shared IP | `prd.md` D-10, NFR-05 | §3.7 |
| D-11 | Language is saved with the profile; `PATCH` changes the language only | `prd.md` D-11, FR-15 | §3.9 |
| D-17, D-18 | Levels sit on a mounted directory; the server reads that directory at startup only to compare it with the database; the import comes before the first start; no auto-import (ADR 0002 §3.6) | `prd.md` D-17, D-18 | §3.4 |
| D-19 | A profile stores stable keys for nickname and avatar | `prd.md` D-19 | §3.9 (the profile object carries keys) |
| D-20 | `GET /api/v1/players/me` returns nickname key, avatar key and language; the recovery response still returns only the player ID | `prd.md` D-20 (draft) | §3.9 |
| D-21 | Logs carry a derived, non-reversible tag of the player ID, never the ID; the tag is for the 128-bit ID only | `prd.md` D-21 (draft), SP-04 (draft) | §3.5 |
| D-22 | When the server-wide failed-recovery cap is reached the server logs an alert and blocks recovery for a cooldown; numbers are set in the Phase 03 contract | `prd.md` D-22 (draft) | §3.8 |
| NFR-01 | Same level version and program give a byte-identical trace | `prd.md` NFR-01 | §3.10 (embed `EncodeResult` bytes verbatim) |
| NFR-02 | `POST /runs` p95 within 100 ms for programs within the step limit | `prd.md` NFR-02 | §3.13 |
| NFR-05 | 16 KB body cap; classroom-sized limits | `prd.md` NFR-05 | §3.7 |
| NFR-06 | One image serves the API and the built frontend; same origin | `prd.md` NFR-06 | §3.9 (no CORS), §6 |
| NFR-08 | Structured JSON logs and a `/healthz` endpoint | `prd.md` NFR-08 | §3.5, §3.12 |
| SP-01, SP-02, SP-04 | No free text, no personal data, logs without IP addresses | `prd.md` | §3.5, §3.9 |
| ADR 0001 | Root module; standard library by default; every third-party module is a Level 2 request; `permissions: contents: read`, two pinned actions | ADR 0001 §3.1, §3.3, §3.4 | §3.1, §3.13 |
| ADR 0002 | Only `internal/store` imports the SQLite driver; the approved module set; level reads go to the database | ADR 0002 §3.1, §3.4 | §3.1, §3.2 |

D-20 to D-22 are `REPORTED` until the owner approves the PRD amendment. No product rationale was recorded for them beyond the decisions themselves; this ADR attributes none, and the consequences it lists are the author's reasoning.

## 3. Decision (PROPOSED unless marked otherwise)

### 3.1 HTTP stack

**Proposal:** the standard library only: `net/http` with `ServeMux` method-and-path patterns (Go 1.22 and later), `encoding/json`, `log/slog` with the JSON handler, `http.MaxBytesReader`, `http.Server` timeouts and `Server.Shutdown`. `go.mod` and `go.sum` do not change.

A router, a rate-limit module (for example `golang.org/x/time/rate`) or a logging library is **not proposed**. Each is a Level 2 module request (ADR 0001 §3.3, ADR 0002 §3.1). A request would have to name the module and exact version, its licence and the reason the standard library is not enough. It would change `go.mod` and `go.sum`, the approved list in `TestModuleRequiresOnlyApprovedModules` and `TestModulePackagesComeFromApprovedModules` (`internal/rules/imports_test.go`), the module table of ADR 0002 §3.1 and the dependency statement of this ADR. No network lookup of packages was made for this draft.

### 3.2 Server command and package layout (names are Level 1)

```text
cmd/stepwiseserver/    the server command: run(args, stdout, stderr) int, then serve(...)
internal/api/          handlers, routing, authentication, errors, profile and level wire shapes, run flow
internal/limit/        rate limiters, the failed-recovery cap, the injectable clock
internal/applog/       slog setup, the player-ID tag, the access-log middleware helpers
```

- The module stays at the repository root (ADR 0001 §3.1).
- **Import direction.** `cmd/stepwiseserver` imports `internal/api`, `internal/limit`, `internal/applog` and `internal/store`. `internal/api` imports `internal/store`, `internal/rules`, `internal/limit` and `internal/applog`. `internal/limit` and `internal/applog` import no other package of this module. **No package imports `cmd/stepwiseserver` or `internal/api`.** `internal/rules` keeps its no-I/O rule and imports nothing outside itself. Only `internal/store` imports the SQLite driver. `internal/levelset` is not needed by the server: the drift guard is `Store.CheckDrift`. The existing allowlist tests are unchanged; a new test proves the direction above (Level 1 mechanism).
- **Testable entry point.** Like `runImport` (`cmd/levelimport/import.go`) and `runCheck` (`cmd/levelcheck/check.go`), `run(args []string, stdout, stderr io.Writer) int` parses the configuration and starts the server and returns an exit code, so startup refusal is testable without a process. A second function takes an already-bound `net.Listener`, a context and the injectable clock, so contract tests choose a free port.

### 3.3 Configuration

- **Inputs:** the listen address, the database file path, the level directory. Limiter numbers are **not** flags or environment variables: they are named constants, and the tests inject values through the function of §3.2 (N-06). A configuration option for them would be a Level 1 addition later.
- **Precedence:** command-line flag, then environment variable, then default. The database path and the level directory have **no default**: omitting either refuses to start, so the server never creates a database in an unexpected place. The listen address defaults to `:8080` (Level 1).
- **No secret, no `.env`, no credential file** (task 02 SR-X4). A configuration error (a missing value, an unparsable address, a level directory that does not exist) prints a message without any value that could be a secret and exits with a non-zero code before opening the database.

### 3.4 Startup and shutdown (D-17, D-18; ADR 0002 §3.4, §3.7)

**Startup sequence:** parse configuration, `store.Open`, `Migrate`, `CheckDrift(os.DirFS(levelDir))`, then listen. **Any error exits non-zero before the server listens.** A level directory with no level file also refuses (`CheckDrift` returns a `DriftError` for a tree with no level file; `OBSERVED` in `go doc`). The first run on a fresh volume needs the import first (D-17): the server does not import levels, and **importing automatically at start is a Level 2 matter** (ADR 0002 §3.6). A database newer than the program refuses (`Migrate`, SR-M3).

**Shutdown:** on SIGINT or SIGTERM the server stops accepting, drains in-flight requests up to a deadline (Level 1: 15 seconds), then calls `Store.Close`. A second signal, or the deadline, ends the drain.

**K-16 (plan 02 §11; ADR 0002 §5):** level reads go to the database (D-02), so after an import commits a running server serves the new levels and positions at once. The restart in D-17 is an operating step so that the drift guard runs again; there is no hot reload and no automatic re-check. `PROPOSED`: a request never reads the directory.

**What the guard does not prove** is unchanged from ADR 0002 §3.7: the database equals the mounted directory, not that the directory is a reviewed commit's files.

### 3.5 Logging contract (D-21, SP-04, NFR-08)

- **Format.** JSON lines on standard output from `log/slog`'s JSON handler. Nothing else writes to standard output or error during serving, including the `net/http` server's own error log (below).
- **Request line fields:** time, level, a fixed message, the matched **route pattern** (the `ServeMux` pattern that matched, for example `POST /api/v1/runs`, or the fixed text `unmatched` for a 404 or 405 that matched none), method, status, duration in milliseconds, and the player **tag** only for an authenticated request. The raw URL path is never logged, so a mistyped ID in a path cannot reach a log on a 404 (N-02).
- **Never in any log line:** the bearer value, the player ID, a recovery code, a request body, a response body, a query string, an IP address, a header value, an `err.Error()` text of the store or driver (their text is not under this phase's control; a line carries a fixed error kind instead). A **401 line carries no tag.** The failed-recovery and alert lines carry no ID, no tag, no IP and no code.
- **The tag (D-21).** `PROPOSED` derivation: SHA-256 over the 19-byte domain prefix `stepwise-log-tag-v1` followed by one zero byte, followed by the **16 decoded bytes** of the player ID (not the hex text); the tag is the first **12** lowercase hex characters of the digest (48 bits; allowed range 8 to 16). The prefix separates this use from any other hash of the same bytes. **Known-answer vector** (`OBSERVED`: computed with `sha256sum` while drafting; the implementation must reproduce it): ID `00112233445566778899aabbccddeeff` gives the digest `2ece5d2ec678adf729fc91a6bceedaf6ad1554fd30ad14695d582915449d5b66` and the tag `2ece5d2ec678`. A second vector: ID `000102030405060708090a0b0c0d0e0f` gives digest `8370c5e904ef1fdfb7ebb55e5dbc5e82b943043e94067d14a1bbd27fbba0385b` and tag `8370c5e904ef`.
- **The tag applies to the 128-bit player ID only.** It is never applied to a recovery code or to any low-entropy value: a 30-bit code has 2^30 possible values, so an unkeyed hash of one would be reversible by enumeration. The function takes a validated 32-hex player ID, and a test proves it rejects any other input (N-01).
- **Why unkeyed.** A keyed tag needs a server secret, which is a Level 2 decision and which ADR 0002 L-06 refused for the recovery-code hash. A holder of an ID can compute its tag (accepted risk in the PRD amendment: pseudonymous, not anonymous). 48 bits make an accidental collision between two players unlikely at the expected scale (`INFERRED`: about n² / 2^49, so under one in a million for ten thousand players).
- **Panics.** The standard library prints `http: panic serving <remote address>: ...` through `Server.ErrorLog` (`$GOROOT/src/net/http/server.go:1964`, `OBSERVED` on go1.27.5). That text carries the client address. Therefore (R1-08): a recovery middleware outermost in the handler chain catches every handler panic first, logs one fixed line (no IP, no stack text that could carry a value) and answers 500; **and** `Server.ErrorLog` is set to a `slog`-backed logger so that anything the server itself reports is JSON and passes the same rules. A forced-panic test proves no IP appears and the output is JSON.
- **Domain events.** A line for each profile created, level solved and profile deleted is allowed and carries the tag only (plan 00 §00.5). Level 1: the access line already records the route, so separate event lines are optional.

### 3.6 Authentication

`Authorization: Bearer <id>`. The ID must be exactly 32 lowercase hexadecimal characters **before any database call**; `FindPlayer` then resolves it. A missing header, a wrong scheme, a malformed ID, an unknown ID and a deleted ID all give **one** 401 response shape (same status, same body, same headers). The ID is never accepted in a URL or query string and never logged. Unauthenticated endpoints: `POST /api/v1/players`, `POST /api/v1/players/recover` and `GET /healthz`. Every other endpoint, including `GET /api/v1/levels/{id}` and `GET /api/v1/pathways/{pathway}/levels`, needs the bearer (`PROPOSED`, Level 1: a level read is bearer-dependent so the tag can be logged and scraping needs a profile). A delete during a request: `ErrPlayerNotFound` at any later store call maps to 401 with no result.

### 3.7 Rate limiting (NFR-05, D-06, D-10)

All limiters are in memory, in one process (SP-04: nothing is persisted, nothing is logged).

| Limiter | Key | PRD figure | `PROPOSED` bucket (Level 1; values recorded, not decided by the PRD) |
| --- | --- | --- | --- |
| Profile creation | client IP | about 60 per hour, with bursts | capacity 60, refill 1 per minute |
| Runs, per player | player ID | about 60 per minute | capacity 20, refill 1 per second |
| Runs, per IP | client IP | ceiling about 1,500 per minute | capacity 300, refill 25 per second |
| Recovery attempts | client IP | about 30 per 10 minutes | capacity 30, refill 3 per minute |
| Failed recovery cap | the whole server | a server-wide cap (D-06, D-22) | §3.8 |

- **Burst plus refill.** Each bucket matches its PRD figure as a **sustained** rate; its burst capacity is extra. From a full bucket the most one key can do in the first window is capacity plus refill over the window: profile creation 60 + 60 = **120** in the first hour (sustained 60), per-player runs 20 + 60 = **80** in the first minute (sustained 60), per-IP runs 300 + 1,500 = **1,800** in the first minute (sustained about 1,500), recovery 30 + 30 = **60** in the first 10 minutes (sustained 30). The bursts are what lets a class of 30 start together (D-10). A strict window maximum would drop the burst and block that class; it is a Q7 outcome, not a Level 1 choice.
- **Client IP is the peer address only** (`r.RemoteAddr`). A forwarded header (`X-Forwarded-For`, `Forwarded`) is **not** trusted: trusting it is a Level 2 matter (Q5) because any client can then set its own limit key. **Consequence (N-07):** a reverse proxy in front of the server makes every client one peer address, so every per-IP limit collapses to one bucket (profile creation about 60 per hour for everybody). Q5 must be answered before Phase 07 puts a proxy in front.
- **IPv6** addresses are keyed by their /64 prefix (one host often controls many /64 prefixes, so one actor can count as several keys; see §3.8); an IPv4 address is keyed whole (N-04). An IPv4-mapped IPv6 form (what a dual-stack listener such as `:8080` can report) is converted to its IPv4 address first, so the /64 mask never puts every IPv4 client in one bucket and the two forms of one address share one bucket.
- **Injectable clock** for every limiter, so tests do not sleep (N-06).
- **Memory bounds (N-04).** Each map has an entry cap (Level 1: 100,000), an idle sweep that removes entries whose bucket has refilled (Level 1: every minute), and an eviction rule at the cap: evict the entry idle longest. The per-player map is touched only **after** authentication succeeded, so unknown IDs cannot fill it. Consequence, accepted: an attacker who sprays more distinct source prefixes than the cap can evict its own entries and so refresh its allowance; the cap is a memory bound, not a defence against a distributed flood.
- **Order of checks:** the precedence lists of §3.9. **Responses:** `429` with code `rate_limited`, a `limit` member naming the key that tripped (`profile_create_ip`, `run_player`, `run_ip`, `recovery_ip`) and a `Retry-After` header in whole seconds. `413` above 16 KB (`request_too_large`).
- **Q6 default:** there is no limit beyond the 16 KB body cap for `GET`, `PATCH`, recovery-code replacement and unauthenticated 401 floods (the PRD lists none). `PROPOSED`, to be confirmed. Accepted consequence: a 401 flood costs one indexed database read per request.
- **Q7 default:** keep the PRD recovery number (about 30 attempts per IP per 10 minutes) as the **sustained** rate. What is built allows **60** in the first 10 minutes from a full bucket (30 burst plus 30 refill), so the owner confirms 60, not 30. It is in tension with D-10 ("a class of 30 on one shared IP is never blocked"): a class of 30 that recovers together uses exactly the allowance, and one that retries after a typo trips it. The load test (§3.13) adds a recovery scenario that stays inside the limit.

### 3.8 The failed-recovery cap (D-06, D-22)

**Behaviour (decided):** when the server-wide count of failed recovery attempts reaches the threshold within the window, the server logs **one alert line** and **blocks recovery for a cooldown**.

**Rules (`PROPOSED`; the bounds are what the author recommends the owner confirm as Q8):**

1. The threshold is **strictly above the most attempts one address can make in one window**, so one address cannot trip the cap by itself. With the proposed recovery bucket (capacity 30, refill 3 per minute) that maximum is 30 + 30 = **60** in a 10-minute window, not 30: a bucket allows its burst plus its refill. The bucket is kept at capacity 30 so that a class of 30 can each try once at the same moment (D-10); a smaller burst would meet the "about 30 per 10 minutes" figure more tightly but would block that class. The smallest valid threshold is therefore 61. A failed attempt is one for which `RecoverPlayer` returned `ErrRecoveryFailed` (unknown, used, replaced or malformed code). A request body that is not valid JSON, a missing or mistyped `code` member and a rate-limited request are **not** failed attempts.
2. The cooldown has a **fixed end time** (trip time plus the cooldown). Requests made while blocked do not extend it.
3. A request made while blocked **checks no code and consumes no code**, and does not count toward the per-IP limit or toward the failure count. The blocked state is decided **before the body is read**, so the blocked response is the same whatever code the client sent. It is therefore not an oracle for codes and does not break "the same error for every failed attempt": every request in the block gets the same distinct response, whether its code would have been right or wrong.
4. The blocked response is `429` with code `recovery_blocked` and `Retry-After` set to the seconds left. The ordinary per-IP response is `429` with code `rate_limited`. The failed-recovery response itself is unchanged and identical for every failure (§3.9).
5. State is O(1): a window start, a failure count and a blocked-until time. The window is **tumbling**: it starts at the first failed attempt after the previous window or the previous block ended; the count resets when a window ends without a trip and when a block ends. The trip decision (increment the count, compare with the threshold, set the blocked-until time, emit the alert) is made **under one lock**, so concurrent failures give exactly one trip and one alert.
6. **One alert line per trip.** It carries the count, the threshold, the window and the cooldown seconds, and nothing else: no ID, no tag, no IP, no code.
7. State is in memory, so a restart resets it. Accepted.
8. **In-flight overshoot.** A request that passed the block check before the trip can still reach `RecoverPlayer` after it. A failure that completes while a block is active is **not counted** (so one trip gives exactly one alert), and the ceilings above are bounds **plus that overshoot**, at most the requests in flight at the trip. Re-checking the block just before `RecoverPlayer` is allowed (Level 1); alone it shrinks the overshoot but does not remove it. The server does so and also counts the checks under way, so that failures and running checks together never pass the threshold: no overshoot is left. Next to the threshold a request waits for the checks before it, until its client leaves or for at most 5 s (Level 1); it then gets `500 internal_error`, and its code is neither checked nor consumed.

**Proposed values (Q8):** threshold **100** failures, window **10 minutes**, cooldown **10 minutes**. One address makes at most 60 attempts per window, so threshold 100 satisfies rule 1.

**Brute-force arithmetic (for the owner; `INFERRED` from the code space, not measured).** The recovery code has 6 characters of a 32-letter alphabet: 2^30 = 1,073,741,824 possible codes. A guess succeeds when it equals a code that is currently pending (generated and not yet used or replaced). With P pending codes, one uniform guess succeeds with probability P / 2^30.

- **If the attacker trips the cap as fast as it can** (several addresses, up to 30 attempts each at once, so the threshold is reached within seconds; then it waits out the cooldown and repeats): guesses per day = threshold × 1,440 / cooldown = 100 × 1,440 / 10 = **14,400**. (Dividing by window plus cooldown gives 7,200, but that assumes the whole window is used before each trip, which four addresses do not need; 7,200 is not a ceiling.)
- **If the attacker stays just under the threshold** (no trip, no cooldown): the counter resets every window, so the ceiling is (threshold − 1) per window: 99 × 144 = **14,256 per day**. **The cooldown gives no protection against this attacker.** The **ceiling is the larger of the two cases**: max((threshold − 1) × 1,440 / window, threshold × 1,440 / cooldown) = max(14,256; 14,400) = **14,400 a day** for option A. This is a finding the owner should weigh: the numbers that bound the attack are the threshold, the window and the cooldown together, and a longer cooldown helps only against the fast-trip attacker.
- Expected profiles taken per day = guesses × P / 2^30. At 14,400 guesses: P = 1,000 gives about 0.013; P = 10,000 about 0.13; P = 100,000 about 1.3. Over a year at P = 10,000 that is about 49 profiles, if a single attacker works at the maximum rate every day (`INFERRED`, assumes distinct guesses and unchanged P).

| Option | Threshold / window / cooldown | Staying under: (threshold − 1) × 1,440 / window | Tripping fast: threshold × 1,440 / cooldown | **Ceiling per day** | Expected profiles per day at P = 10,000 |
| --- | --- | --- | --- | --- | --- |
| A (proposed) | 100 / 10 min / 10 min | 14,256 | 14,400 | **14,400** | about 0.13 |
| B | 70 / 10 min / 30 min | 9,936 | 3,360 | **9,936** | about 0.09 |

**Addresses needed.** One address makes at most 60 attempts per window from a full bucket, so **two** addresses trip either option **once**. **Repeated trips.** Requests made during a block consume no per-IP allowance (rule 3), so each address's bucket is full again when the block ends (30 refilled in 10 minutes). Each cycle is then: the addresses spend their burst at once, the rest of the threshold arrives at their combined refill rate (3 per minute each), the cap trips, the block runs. With *n* addresses (`INFERRED` from the rules above, recomputed by the second review, not measured):

| Option | n = 2 | n = 3 | n = 4 |
| --- | --- | --- | --- |
| A (100 / 10 / 10) | 60 at once, 40 more at 6 per minute: trip after about 6.7 minutes; cycle about 16.7 minutes; recovery **blocked about 60% of the time** | 90 at once, 10 more at 9 per minute: cycle about 11.1 minutes; blocked about 90% | 120 at once: the cap trips at once; **a continuous block** |
| B (70 / 10 / 30) | 60 at once, 10 more at 6 per minute: gap about 1.7 minutes per 31.7-minute cycle; blocked about 95% | 90 at once: **a continuous block** | continuous |

So two addresses can trip the cap and re-trip it every cycle, and leave recovery open only for the gap before each trip; a **continuous** block needs four addresses for option A and three for option B. (An address here is a /64 prefix for IPv6, and one host often controls many prefixes, so one actor can be several "addresses"; this makes the per-IP limiter weak against a determined attacker and the cap the real control.) The fast-trip ceiling of 14,400 guesses a day in the first bullet needs the four-address case. A lower threshold shrinks the ceiling; a longer cooldown lengthens the denial of recovery once tripped (the accepted risk added to the PRD). Any threshold below 61 is invalid under rule 1. `PROPOSED` A, because the PRD calls the cap "an alert" and A keeps the denial short; B is the stricter choice. The owner decides at Q8.

### 3.9 Errors and wire conventions (FR-15, SP-01, NFR-06)

**Routes (ten: the nine PRD endpoints after D-20, plus `/healthz`):**

| Method and path | Auth | Success | Notes |
| --- | --- | --- | --- |
| `POST /api/v1/players` | none | `201`, `{"player_id","nickname","avatar","recovery_code"}` | body `{"language": "id" \| "en" \| ""}`; empty means `id`; any other value is `422 invalid_language` and nothing is written |
| `POST /api/v1/players/recover` | none | `200`, `{"player_id"}` | body `{"code": "<string>"}`; every failure is one identical response (below) |
| `POST /api/v1/players/me/recovery-code` | bearer | `200`, `{"recovery_code"}` | the old code stops working (D-05) |
| `GET /api/v1/players/me` | bearer | `200`, the profile object | D-20 |
| `PATCH /api/v1/players/me` | bearer | `200`, the profile object | body `{"language": ...}`; any other member is rejected |
| `DELETE /api/v1/players/me` | bearer | `204`, no body | SP-06 |
| `GET /api/v1/pathways/{pathway}/levels` | bearer | `200`, the level list (§3.11) | unknown pathway is `404 unknown_pathway` |
| `GET /api/v1/levels/{id}` | bearer | `200`, `rules.EncodeClientLevel` bytes | unknown or retired is `404 unknown_level` |
| `POST /api/v1/runs` | bearer | `200`, `rules.EncodeResult` bytes | §3.10 |
| `GET /healthz` | none | `200` (§3.12) | not under `/api/v1` |

**The profile object** is `{"nickname","avatar","language"}`, shared by `GET /players/me` and the `PATCH` response. It carries the keys of D-19. It never carries the player ID, `created_at`, a recovery code or a hash. A member-allowlist test proves the exact set. Member names inside the PRD's return lists (`player_id`, `recovery_code`) are Level 1.

**Uniform recovery failure.** Every failed recovery is `404` with `{"error":{"code":"recovery_failed"}}`, identical bytes and headers for an unknown, used, replaced and malformed code. `RecoverPlayer` already returns the single `ErrRecoveryFailed` value.

**Error body.** `{"error":{"code":"<stable snake_case>", ...}}`. The server sends **codes, not interface prose** (FR-15: interface text lives in the translation files). Validation errors carry `"details":[{"code":"<rules.ErrorCode>","path":"blocks[1].body[0].count"}]` built from `rules.ValidationError.Code` and `.Path`. **`Message` is never sent.** Request bodies are never echoed. For `unexpected_member` the path in `rules` ends with the member's name, which the client chose: the server sends the path of the enclosing object instead (empty for the program itself). At most the first 20 problems are sent, in the order of `rules`, so that a small request cannot draw a large answer.

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_request` | not a JSON object, malformed JSON, unknown member, trailing data, missing or wrongly typed member |
| 401 | `unauthorized` | §3.6 |
| 404 | `not_found`, `unknown_pathway`, `unknown_level`, `recovery_failed` | unknown route; unknown pathway; unknown or retired level; failed recovery |
| 405 | `method_not_allowed` | known path, wrong method; `Allow` header set |
| 403 | `level_locked` | run on a locked level (FR-05) |
| 409 | `level_version_outdated` | run on a stored version that is not the latest (Q4 default) |
| 413 | `request_too_large` | body above 16 KB, on a route that defines a body |
| 415 | `unsupported_media_type` | a request with a body whose `Content-Type` is not `application/json`, on a route that defines a body |
| 422 | `invalid_language`, `invalid_program` | value rejected by the rules; `invalid_program` carries `details` |
| 429 | `rate_limited`, `recovery_blocked` | §3.7, §3.8 |
| 500 | `internal_error` | any unexpected error or a recovered panic; no detail |
| 503 | — | none in the error envelope: `/healthz` answers `503` with its own body `{"status":"unavailable"}` (§3.12) |

A `rate_limited` error object also carries `"limit"`, naming the limiter that tripped (`profile_create_ip`, `run_player`, `run_ip`, `recovery_ip`); `recovery_blocked` carries no `limit`. `invalid_program` carries `details`. No other error object has members beyond `code`.

The 404 and 405 answers the `ServeMux` produces itself must use the same JSON body (the default is plain text); how is Level 1, the required behaviour is tested. The mux also redirects some unclean paths (a `301`): such a redirect is allowed only if it carries `no-store` and `nosniff`; whether an unclean path gets a redirect or a JSON `404` is Level 1.

**Precedence (Level 1; tested, because contract tests assert statuses).** The first check that fails decides the response.

- `POST /api/v1/runs`: (1) route or method: 404 or 405; (2) bearer: 401; (3) per-IP run ceiling, then per-player limit: 429; (4) body above 16 KB: 413; (5) `Content-Type`: 415; (6) request envelope: 400; (7) `ParseProgram`: 422 `invalid_program`; (8) unknown `(id, version)` or retired ID: 404; (9) stored version not the latest: 409; (10) locked level: 403; (11) `ValidateProgram`: 422 `invalid_program`; (12) judge and save.
- `POST /api/v1/players/recover`: (1) route or method; (2) blocked by the cap: `429 recovery_blocked`, **before the body is read**; (3) per-IP recovery limit: `429 rate_limited`; (4) body above 16 KB: 413, `Content-Type`: 415, envelope: 400 (these consume the per-IP allowance and are not failed attempts); (5) `RecoverPlayer`: `200`, or `404 recovery_failed`, which counts as a failed attempt.
- `POST /api/v1/players` (no bearer): (1) route or method; (2) per-IP profile-creation limit: `429 rate_limited`; (3) body above 16 KB: 413, `Content-Type`: 415, envelope: 400; (4) language value: 422 `invalid_language`; (5) `CreatePlayer`.
- Other authenticated endpoints: route or method, bearer (401), body checks where the route defines a body (413, 415, 400), value checks (422), then the store call.

**Headers and hardening.** `Cache-Control: no-store` on **every** response that the handler writes (every such response depends on a bearer or carries a code or is an error), with `X-Content-Type-Options: nosniff`. `net/http` answers some requests itself before any handler runs (400 for a malformed request, 417, 431, 501, 505): fixed plain text (the 417 has no body) that closes the connection, holds no player data and cannot be given headers through `http.Server`; these answers are accepted as they are. `Content-Type: application/json` on every JSON body. **No CORS headers** (same origin, NFR-06) and **no cookies**. Strict JSON decoding of every request body that a route defines; a route that defines none ignores a body and does not read it: unknown members, **duplicate members** (the standard decoder keeps the last one, so this needs an explicit check), **missing required members**, a `null` or array top level, wrong types and trailing data are all `400 invalid_request`. For `POST /players` an empty body or `{}` is accepted and means language `id` (`PROPOSED`, Level 1); the other bodies need their required member. The body is the body is read through `http.MaxBytesReader` at 16 KB. Level 1 `http.Server` values (to be recorded): `ReadHeaderTimeout` 5 s, `ReadTimeout` 10 s, `WriteTimeout` 20 s (above the 5 s store busy timeout, because store calls take no context), `IdleTimeout` 60 s, `MaxHeaderBytes` 8 KiB.

### 3.10 Run contract (FR-08, FR-10, FR-11, FR-13, NFR-01)

- **Request:** `{"level_id": "<id>", "level_version": <int>, "program": {"blocks": [...]}}`. The program member is passed to **`rules.ParseProgram`** as raw bytes; its `ValidationErrors` become `422 invalid_program` with `details`. The client **cannot submit an outcome, a star or a block count** (FR-10): there is no such member and an unknown member is rejected.
- **Judging.** Read the level by `LevelByIDVersion`; `ValidateProgram` and `ComputeResult` run **once**; the response body is the **`EncodeResult` bytes, unchanged** (NFR-01). A validation failure is a validation error, never an outcome.
- **Saving.** On `reached_goal` only, `SaveResult(playerID, levelID, version, BlockCount, Star)` with the values the rules returned. The store applies D-04 and FR-13. A failed save after a computed result is a `500` (the result is not returned without having been saved when it should have been).
- **No hand-built values (closes the owner question carried from Phase 01).** Handlers obtain programs only from `ParseProgram` and levels only from store reads. A `rules.Program` or `rules.Level` composed in handler code is not allowed (`ValidateProgram`'s documentation names a shared-body hole that only parsed programs avoid; `OBSERVED` in `go doc`). A source search and the review check this.
- **Locked, unknown, retired and older versions (Q4, `PROPOSED`).** In this order: unknown `(id, version)` or a retired ID → `404 unknown_level`; a stored version that is not the latest → `409 level_version_outdated` (the client re-reads the level); a level that is locked for this player → `403 level_locked`. Nothing is saved for any of them. `GET /levels/{id}` of a locked level is allowed (the client form has no solution); `GET` of a retired ID is `404`.
- **Reference read sequence (Level 1, for the cost bound):** `LevelByID` (latest version and pathway), `LevelByIDVersion` only when the requested version differs, `PathwayLevels` (position and retirement), `ListProgress`, then judge, then `SaveResult`. Parsing cost per request is unmeasured (`UNVERIFIED`); §3.13 measures it. A cache is allowed only for immutable parsed `(id, version)` levels and never for position lists (K-16).

### 3.11 Unlock rule and level reads (FR-05, FR-14, D-04, N-05)

- **Rule.** The level at position 1 is unlocked. The level at position n is unlocked when the level at n − 1 is solved, **or** when it is itself solved, **or** when any level after it is solved ("solved implies unlocked; levels before a solved level stay unlocked"). A solved level is never reported locked. Solved means a progress row exists for the level ID in **any** version (FR-13, D-04). Position is the index in the list `PathwayLevels` returns. **The exact guarantee:** a solved level, and every level before a solved level, stays unlocked after a new version, a reorder or an insert. **An open, unsolved level after the last solved one can become locked again** when an import inserts or moves a level in front of it (example: B is solved, C is open, an import inserts X between B and C: X is open, C is locked until X is solved). Keeping such a level open would need a persisted unlock state, which is a store change (Level 2) and is not proposed. The post-launch policy for reorder and retire stays with the owner (OQ-02-2).
- **List shape.** `GET /api/v1/pathways/{pathway}/levels` returns `{"pathway","levels":[{"id","version","position","state","star","best_blocks"}]}` in pathway order, latest version of each listed ID. `state` is `locked`, `current` (unlocked, not solved) or `solved`; `star` is a boolean (false when unsolved); `best_blocks` is the stored best count or `null`. Retired levels are not listed.
- **Level read.** `GET /levels/{id}` returns the bytes of `rules.EncodeClientLevel(rules.ToClient(level))` and nothing else. The reference solution never appears (D-08).
- **Failure of a stored definition** (`PathwayLevels` fails on any unparsable row) is a `500`, never a partial list.

### 3.12 Health (NFR-08)

`GET /healthz`: unauthenticated; the body is `{"status":"ok"}` with `200`, or `{"status":"unavailable"}` with `503`. It carries no counts, paths, versions or error text.

**Seam finding (reported, not decided):** the store has **no exported ping**. The `PROPOSED` Level 1 probe uses an existing read: `FindPlayer` with a fixed all-zero 32-hex ID. `ErrPlayerNotFound` means the database answered; any other error means unhealthy. It writes nothing and needs no store change. Adding a `Ping` method to the store would be an additive change to accepted Phase 02 code, which this unit treats as Level 2 (§7); it is not proposed because the probe suffices.

### 3.13 Verification environment (NFR-02, NFR-05, DoD item 3)

- **Where tests run.** A real `http.Server` over TCP on a loopback port, the **real SQLite driver** and a temporary database under `t.TempDir()`. The fixture level tree is written to a temporary directory in the test and **seeded through the existing `Store.Import`** (then the server starts, so the real drift guard passes). No mock stands in for SQLite behaviour (task 02 §9). Standard library only: `net/http`, `httptest` is allowed for unit tests of handlers.
- **Process-level tests.** A helper process (the pattern of `internal/store/helper_unix_test.go`, `live_test.go`, `cmd/levelimport/import_unix_test.go`) runs the server in a separate process to prove refusal before listening (no connection is accepted when the guard fails), graceful shutdown on a signal, and the exit codes.
- **Gated tests.** The p95 measurement and the 30-client load test are timing-sensitive. They run only when an environment variable is set (Level 1 name: `STEPWISE_PERF_TESTS=1`); otherwise they call `t.Skip` with that reason. The default `go test ./...` therefore reports **skips**, and the baseline "0 SKIP" of Phase 02 no longer holds for the Go test count; the completion report lists them as skipped, never as passed. They must be run once locally with the variable set, and the machine described.
- **Race detector.** The limiters and the failed-recovery cap are the new shared mutable state. Their concurrent tests (including 200 simultaneous failed recoveries giving exactly one alert and one block) are written at the limiter and cap level with injected keys and clock, **not** over loopback, because over loopback one peer address is limited by its own per-IP bucket (30) and could never produce 200 failures; they must run with `go test -race` where cgo is available; where it is not, the completion report says "race not run" rather than omitting it.
- **Golden comparison.** The Phase 01 golden inputs are built in unexported test helpers of package `rules` and cannot be imported. The server tests write their own fixture level files; the run body is compared with `rules.EncodeResult` of `ComputeResult` computed in the test from the level read back from the store, and also byte for byte with the committed golden file wherever a fixture level and program reproduce a golden case. The golden files are `internal/rules/testdata/golden/<case>.golden.json` (for example `reached_goal.golden.json`; the implementer confirms by reading it that a fixture level and program reproduce that case, `UNVERIFIED` here). A golden file ends in exactly one `\n` and `EncodeResult` writes none, so the comparison strips that one newline.
- **CI.** The workflow's permissions, triggers, runner and the two pinned actions do not change (ADR 0001 §3.4). CI does not set the gating variable by default. Any CI change needs a Level 2 request only if it adds a secret, a write permission, an action or an artifact.

## 4. Alternatives considered

| Alternative | Status | Reason not proposed |
| --- | --- | --- |
| Third-party router (for example chi, gorilla/mux) | Unapproved (Level 2) | `ServeMux` method-and-path patterns are enough for nine routes |
| `golang.org/x/time/rate` or another rate-limit module | Unapproved (Level 2) | A token bucket with an injectable clock is a few dozen lines; needs per-key state and eviction either way |
| A logging library (zap, zerolog) | Unapproved (Level 2) | `log/slog` has a JSON handler |
| Keyed (HMAC) log tag | Unapproved (Level 2) | Needs a server secret (ADR 0002 L-06 refused one); the owner chose a derived tag |
| DR-1 option (b): the recovery response also returns profile fields | Not chosen by the owner | It would change the recovery response ("the same error for every failed attempt" is about failures only, but option (a) keeps the response minimal) |
| Alert-only failed-recovery cap | Not chosen by the owner (DR-3 option (a)) | Does not stop an attack in progress |
| Trust a forwarded client-IP header | Unapproved (Level 2) | Any client could choose its own limit key; collapses limits behind a proxy if not trusted (Q5) |
| Add `context.Context` to the store | Not recommended (Level 2) | A signature change in accepted Phase 02 code; the 5 s busy timeout and the pool of four bound a wait |
| Import levels at server start | Unapproved (Level 2) | Removes the D-18 refusal (ADR 0002 §3.6) |
| Hash the hex text of the ID instead of the 16 bytes | Equivalent (Level 1) | Either is safe for a 128-bit ID; one fixed form must be named and tested; the bytes form is proposed |
| Health probe by a new `Store.Ping` | Not proposed (Level 2) | Accepted Phase 02 code; the `FindPlayer` probe needs no change |

## 5. Consequences, risks and compatibility

- **Positive:** no new module; a single deterministic wire form for runs (the body is the golden encoding); logs cannot carry the credential or an address; the cap bounds a distributed guessing attack at a stated rate.
- **Peer-address-only limits and a proxy (N-07).** Fine for local and direct deployments; a proxy needs Q5 first.
- **The cap is a denial-of-recovery lever.** Anyone who can send failed attempts from **two addresses** can trip it and re-trip it every cycle, leaving recovery blocked about 60% of the time with option A; four addresses (three for option B) hold it blocked continuously (§3.8; accepted risk, PRD, which reads as a transient denial and is in fact repeatable). Play on the first device continues.
- **The cap can also trip without an attacker.** Ordinary typo traffic from several classes could reach 100 failed recoveries in 10 minutes and block recovery for everyone for 10 minutes. The volume of such traffic is unknown (`UNVERIFIED`); the alert line is how the operator would see it, and the owner may choose a higher threshold at Q8.
- **The cooldown does not lower the attack ceiling** against an attacker who stays under the threshold (§3.8). The ceiling is the larger of the stay-under and the trip-fast rates.
- **Store has no `context`.** A slow database holds a handler until the busy timeout (5 s). `WriteTimeout` is set above it. A client disconnect does not cancel a store call.
- **Per-request level parsing** (`ParseLevel` on every read, `ValidateProgram` re-validating the level) is unmeasured against NFR-02. If p95 exceeds 100 ms, the allowed fix is a cache of immutable parsed `(id, version)` levels; a store change would be Level 2.
- **SQLite writer contention** under 30 clients (pool of four, immediate transactions, 5 s busy timeout) is unmeasured; the load test measures it.
- **`_txlock=immediate`:** every store transaction takes the write lock; the server's reads use the store's plain queries.
- **Compatibility:** nothing is migrated; the schema is Phase 02's. The profile object, the error vocabulary and the run body become the contract Phases 04 and 05 read.

## 6. What this ADR deliberately does not decide

- Dockerfile, image layout, mounts, TLS, reverse proxy, serving the built frontend, hosting, the operator runbook and the container health check — Phase 07 (the server does not serve static files in Phase 03).
- The frontend, its typed client, the profile picker and the play screen — Phases 04 and 05.
- Level content, hints and the CI step for `levels/` — Phase 06.
- The post-launch policy to reorder or retire levels (OQ-02-2) and the stricter "repeat from level N" reading (OQ-02-3).
- Any change to the level schema, the store's signatures or any accepted Phase 01 or Phase 02 code.

## 7. Open questions / required approvals

**Approvals requested (owner):** this ADR as a whole, the PRD amendment (D-20 to D-22 and the wording hunks), and the task contract.

**Confirmations (given on 2026-12-23: the owner accepts Q4 to Q8 as written here; Q5 and Q8 are to be looked at again before launch):**

| ID | Question | Proposed default | Effect of deferral |
| --- | --- | --- | --- |
| Q4 | Locked, retired and older-version runs; unlock after an insert or reorder | Locked: 403; retired: not listed, 404; older stored version: 409; solved levels and levels before a solved level stay unlocked, and an open unsolved level can re-lock after an insert or reorder (§3.11); OQ-02-2 stays open | None before launch (no content exists) |
| Q5 | Trust a forwarded header for the client IP | Peer address only | A proxy collapses the limits; needed before Phase 07 |
| Q6 | Limits beyond the 16 KB cap for `GET`, `PATCH`, code replacement and 401 floods | None, accepted | Accepted risk |
| Q7 | The first-window maxima of all four buckets against the PRD "about" figures, and recovery about 30 per IP per 10 minutes against a class of 30 | Keep each PRD figure as the **sustained** rate and accept the burst on top: 120 profile creations in the first hour (PRD about 60), 80 runs per player in the first minute (60), 1,800 runs per IP in the first minute (about 1,500), 60 recovery attempts in the first 10 minutes (about 30); recovery scenario in the load test | A class recovering together may see 429; a strict window maximum would block a class of 30 starting together |
| Q8 | The DR-3 numbers and the blocked-state response | 100 / 10 min / 10 min (ceiling about 14,400 guesses a day; option B 70 / 10 min / 30 min, about 9,936); blocked is a distinct `429 recovery_blocked` that checks and consumes no code; two addresses can re-trip it every cycle (blocked about 60% of the time), four hold it continuously for A and three for B (§3.8); ordinary typo traffic could also trip it (§5) | Writable with the proposed values |

**Level 2 matters, none of which blocks this draft:** a third-party module; a keyed tag or any server secret; trusting a forwarded header; a store signature change (a `Ping`, a `context`, a position accessor); importing at start; any CI secret, write permission, action or artifact; any PRD change beyond the drafted hunks; any change to D-14 to D-19 or the accepted risks; any change of DR-1 to DR-3.

## 8. Known source discrepancies (reported, not edited)

- `README.md` line 7 ("no code exists yet") and line 57 ("Next gate: a single implementation plan for Phase 01") are stale.
- Plan `00` line 10 (Go 1.24.7) is stale; plan `00` line 72 says logs carry "the anonymous player ID only" (superseded by D-21).
- Plan `03` line 7 ("Decision gaps: None blocking") was false; lines 32 and 150 say "eight" endpoints (nine after D-20); lines 60 and 135 say logs carry the anonymous ID while §03.7 line 144 says the bearer must not leak; line 62 and §03.7 line 141 describe the cap as alert-only (D-22 changes it); step 1 says "structured JSON request logs carrying only the anonymous player ID" (superseded by D-21).
- Plan `04` does not mention a profile read; plan `07` line 64 ("`docker run` with a fresh volume serves the app") needs the first-run import (ADR 0002 §5).
- The PRD SP-04 still says "never IP addresses beyond what the reverse proxy needs for rate limiting" while the server keeps IP addresses in memory itself (Q5, N-07). The amendment kept that clause and added the in-memory sentence.
- The 057 instruction named `internal/store/source_test.go` for the module allowlist tests; they are in `internal/rules/imports_test.go`.
- The drafting instruction called the health check "a database ping"; the store has no ping (§3.12).
- "PD-001–006" and PRD line 173 remarks carried from earlier reviews. Not material.

## 9. Traceability and related documents

| Source | Used for |
| --- | --- |
| `prd.md` API contract, FR-01, FR-03, FR-15, D-05, D-11, D-20 | §3.9 |
| `prd.md` FR-05, FR-13, D-04 | §3.10, §3.11 |
| `prd.md` FR-08, FR-10, FR-11, NFR-01 | §3.10 |
| `prd.md` NFR-05, D-06, D-10, D-22 | §3.7, §3.8 |
| `prd.md` SP-04, D-21, NFR-08 | §3.5, §3.12 |
| `prd.md` D-17, D-18; ADR 0002 §3.4, §3.6, §3.7 | §3.4 |
| ADR 0001 §3.3, §3.4; ADR 0002 §3.1 | §3.1, §3.13 |
| `docs/tasks/02-persistence-and-level-store.md` SR-X4, SR-X5, §9 | §3.3, §3.5, §3.13 |
| `docs/tasks/03-http-api.md` | the contract that uses these conventions |

## 10. Source identity

Drafted against commit `d97693560df15c2570a8b5734eb35ae94c3648be` on branch `phase-03`. The only tracked change at drafting is the PRD amendment. Verified with plain `sha256sum -c` on 2026-12-20 (34 of 34 OK before any edit; the PRD line below is the amended working-tree file, not committed):

```text
ac6b1c7730a3ee5df8600efd61c59a9fb4cfc4d70f9001dda9d8617eaa4c1d79  docs/prd.md   (working tree, with D-20 to D-22; not committed)
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
2ba244e8b01ace44e021020cd570f43de4f5b20290b7f54ad75bb269f3f67691  docs/adr/0002-persistence-level-store-and-sqlite-driver.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
47cfdacb8d001def409b71db3fa169070a143852c696c42a6f6b2a44e09770b4  docs/tasks/02-persistence-and-level-store.md
833721f6e49c1114458fba315feebc4df36840143f11d2f8e7bedec63df09a2c  docs/plans/02-persistence-and-level-store.md
8cb2503c443f3598c1c0d03683e8e0b53a94fd350b45251344a92cbaf73c01de  go.mod
24bf32b0b94b1fd084238b2df1c77a788bc0f503e647e2f6b534ac549d26af8a  go.sum
825438e1b831983d8ce72f34260e9e6de9101b4b048cf16c2537fb132a1edef4  .github/workflows/ci.yml
```

The tree hash of the commit is `6005f10bc651bdb6c41354e0d2d84a71cb2f84e5`; it pins every other tracked file. If the PRD draft changes before approval, its hash changes and this list is updated with it.
