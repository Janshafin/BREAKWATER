# AI usage log

The ETHGlobal disclosure requires this log. Each entry records what the AI produced, what humans decided, and how the output was verified.

## D3 disclosure (all D3 entries)

This paragraph covers every D3 entry in this log: Task A (`readLiveFields`, with its review-and-fixes and interfaces-review sections), the D3 interfaces docs fixes, the D3 approval of `docs/interfaces.md`, Task B (mock-chain, steps 1–10), Task C (`bw` CLI, steps 1–7), the ajv move, Task D (keeper, steps 1–11), and the 2026-12-06 final checks. For each of them, the planning and the prompts were drafted with Claude (claude.ai chat, Claude Opus 5.5) and reviewed by me (D3) before they were run in Claude Code; the model in each entry's **Tool** line is the one that ran in Claude Code. I checked every result myself. Paths are left as they were when each entry was written; where one has since moved, a note says so.

## 2026-12-02/03 — M1 foundation and initial development

- **Tool:** Claude Code (Claude Opus 5.5), acting as orchestrator with four specialist sub-agents and one independent reviewer.

### Human decisions taken before any code
The user answered these when asked (2026-12-02, about 22:30 UTC):
1. **Start:** TBD.
2. **Workspace:** `~/Desktop/breakwater`.
3. **Dependencies:** no git; vendored copies at exact commits (`contracts/deps.lock`).
4. **Interface:** the "Plan v3 core" variant of `IBreakwaterHook`, marked PROPOSED.

### What the AI wrote
- The Foundry config.
- The dependency vendoring script and lock file.
- The compile probe.
- `docs/interfaces.md` (the canonical spec).
- `FieldIds.sol`.
- `IBreakwaterHook.sol` and the variant interfaces.
- The external interface subsets.
- The Solidity pure encoder and its tests.
- The TypeScript/viem mirror.
- The vector generator and `vectors.json`.
- The JSON schemas.
- The tests-first pending suite.
- The README, CI and the secret gate.

### How it was verified
- **Byte-for-byte agreement** of the golden vectors. TypeScript/viem generates them; two implementations that share no code with it re-derive them, and vitest locks the TS encoder against regressions:
  - independent: Solidity, `FingerprintVectors.t.sol`;
  - independent: Foundry `cast abi-encode` + `cast keccak` (`scripts/cast-check.ts`);
  - regression lock only: TypeScript/viem vitest (same code that generated the vectors).
- **Interface signatures** checked against upstream sources at pinned commits (`docs/upstream-interfaces.md`).
- **Results:** see `docs/m1-integration-report.md`.

### Not done by the AI (and never will be)
- No keys created or handled.
- No deployments or transactions.
- No git operations.
- No team approval claimed: all four developers must still approve the PROPOSED interfaces.

## 2026-12-04 — Task A (D3): `readLiveFields` (live-state reader, TypeScript)

- **Tool:** Claude Code (Claude Sonnet 5.5), single session, no sub-agents.
- **Scope:** the TypeScript reader for the MVP control-plane fields. The Solidity hook and on-chain reads are not part of this entry.

### What the AI generated
- `packages/fingerprint/src/read.ts`: `readLiveFields(client, spec, blockNumber?)`, `FieldUnreadableError`, `UnsupportedTokenError`, the `ReadClient` type and small helpers.
- `packages/fingerprint/test/read.test.ts`: the tests-first suite, run red before `read.ts` existed (`Cannot find module '../src/read.ts'`), using a mocked client that records every call.
- `packages/fingerprint/test/read.types.test.ts`: the compile-time check described below.
- `packages/fingerprint/src/index.ts`: exports of `readLiveFields`, `FieldUnreadableError` and `UnsupportedTokenError`. No other existing file was changed.

### Human decisions
1. **One block for all reads.** `blockNumber` is an optional third argument, passed to every `readContract` and `getCode` call. A test asserts every mocked call received the same value.
2. **Errors mirror the Solidity ones.** `FieldUnreadableError(field)` mirrors `FieldUnreadable(field)`. `UnsupportedTokenError` mirrors `UnsupportedToken()`. Both are defined in `read.ts`.
3. **Unsupported specs throw before any read.** A mask with any bit outside `0x07` (this includes `HAS_SAFE`, `HAS_OAPP` and `HAS_CUSTODY`) and `ADMIN_OWNABLE` with `HAS_MINTERS` (rule V2) throw `UnsupportedTokenError`. A non-U0 `upgradeClass` throws `FieldUnreadableError(4)`. The full `validateSpec` is not called.
4. **Role cap.** Admins + minters at most `MAX_ROLE_MEMBERS` (10) in total. Only the sets actually read are counted, and `owner()` does not count. Field 1 if the admins alone exceed 10; field 2 if the minters push the total over. Both counts are read, and the check made, before any member is read.
5. **F4 (U0).** `tokenCodehash = keccak256(getCode(token))`. Empty code (`undefined` or `"0x"`) throws `FieldUnreadableError(4)`.
6. **Output.** Members come back in the token's order (the encoder sorts them), lowercased. `epoch` is a decimal string. Masked fields are absent.
7. **End-to-end vectors.** `all-masked-accesscontrol-u0` and `ownable-snapshot-u0`: `fh1` is compared exactly with the vector; `fh4` is computed from the mocked bytecode, because the vectors' codehashes are synthetic.

### The type check
- `read.types.test.ts` shows that a real viem `PublicClient` (`createPublicClient` with an `http` transport to `http://127.0.0.1:8545`, constructed but never called) is accepted by `readLiveFields` with no cast, and is assignable to `ReadClient`. No change to `ReadClient` was needed.
- `npm run typecheck` covers `test/`: `tsconfig.json` has `"include": ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts"]`, and `tsc --listFilesOnly` lists both read test files. Vitest does not type-check, so this check only runs under `typecheck`.
- Verified by a temporary negative test that assigned the client to a wrong shape; `tsc` failed with `TS2322`, and the file was deleted.

### Verification (from the repo root, 2026-12-04)
- `npm run typecheck -w @breakwater/fingerprint` — no errors.
- `npm test -w @breakwater/fingerprint` — 8 test files, **434 passed, 0 failed**.
- No network calls (mock client; the viem client is never called) and no git operations.

### Not covered
- **C1** (deploy-time): token has code, is not an EIP-7702 delegation designator, and contains no `DELEGATECALL` or `CALLCODE` in an opcode walk.
- **C4** (deploy-time): when F2 is masked on an AccessControl token, `getRoleMemberCount(MINTER_ROLE)` must be 0. The reader never reads `MINTER_ROLE` when `HAS_MINTERS` is off.
- Also not covered: the other constructor checks (C5–C7), the validity rules other than V2, and the C-F4 consistency check. The reader was never run against a real RPC node or token, and `getCode` + `keccak256` stands in for `EXTCODEHASH`.
- `typecheck` is what runs the compile-time check (vitest does not type-check); CI's `fingerprint-ts` job in `.github/workflows/ci.yml` already runs both.

### Not done by the AI
- No keys, deployments or transactions. No git operations. No dependencies added.
- No team approval claimed: the interfaces remain PROPOSED.

### 2026-12-04 — Review and fixes (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Review:** a read-only review of `read.ts` and its tests against `docs/interfaces.md` and `encode.ts` found 3 bugs and 1 nit:
  1. **Failing getters escaped as viem errors.** A reverting `controlEpoch()`, `owner()` or `getRoleMember*` threw viem's `ContractFunctionExecutionError`, not `FieldUnreadableError(field)`.
  2. **The no-code check was unreachable with a real client.** `getCode` ran last, so on a token with no code the first getter failed with viem's "returned no data" error before `FieldUnreadableError(4)` could be thrown. The old test passed only because the mock answered getters on a token with no code.
  3. **Unpinned reads could span blocks.** Without `blockNumber`, the member count and the member reads could hit different blocks, which gives an out-of-range `getRoleMember` revert or a set mixed from two states.
  4. **Nit: the error name for a non-U0 class.** The reader threw `FieldUnreadableError(4)`; the hook gives `UnreadableUpgradePath()` (§2 C2).
- **Human decision:** fix all four, writing the tests first. These fixes replace decisions 1, 2, 3 and 5 above.

#### What was fixed, and the tests for each
1. **Getter failures.** Every `readContract` call now goes through one wrapper. Any failure becomes `FieldUnreadableError(field)`, with the original error kept as `cause`. Return-type checks were already in place.
   - Tests: 6 reverting getters (`controlEpoch()` → 0, `owner()` → 1, `getRoleMemberCount` and `getRoleMember` for each role → 1 or 2), each checking `cause`. Plus 9 malformed return values: epoch as a string or a number, a short or `undefined` owner, a count that isn't a bigint, a non-hex, `undefined` or numeric member.
2. **`getCode` first.** `getCode` is now the first read on the token.
   - The mock's getters now fail on a token with no code, as viem does on a `0x` result.
   - Tests: the no-code test now covers `undefined` and `"0x"` code and the ownable and all-bits masks (4 cases). Each asserts that `getCode` is the only call made, so the old call order fails it. A new test asserts `getCode` is the first call.
3. **One block always.** `ReadClient` gains `getBlockNumber()`. Without `blockNumber`, it is called once and every read is pinned to the block it returns.
   - Tests: the old "no call carries a block" test is replaced by 2 cases (AccessControl and ownable) that assert one `getBlockNumber()` call and every call pinned to its block.
   - The pinned-block test and the unsupported-mask and unsupported-class tests now assert that `getBlockNumber()` is never called.
   - `read.types.test.ts` also checks that a `PublicClient` has `getBlockNumber`.
4. **`UnreadableUpgradePathError`.** A non-U0 class now throws `UnreadableUpgradePathError` (message `UnreadableUpgradePath()…`), before any client call. It is exported from `src/index.ts`. The `read.ts` header now lists each error and what is not checked.
   - Tests: classes 1–4 and 255. A U2 spec on a token with no code still makes zero calls. One test checks the error's name.
- **Choices:**
  - `getBlockNumber()` runs before `getCode`, so `getCode` uses the same block.
  - If `getCode` or `getBlockNumber()` itself fails (an RPC error), the error passes through unchanged and is not wrapped.
- **Files changed:** `src/read.ts`, `src/index.ts`, `test/read.test.ts`, `test/read.types.test.ts`. No other file.

#### Verification (from the repo root, 2026-12-04)
- **Red first:** the new tests run against the old `read.ts` gave **20 failed, 47 passed** in `read.test.ts`. The 9 malformed-value tests already passed, because the old code checked return types; they stay as regression guards.
- `npm run typecheck -w @breakwater/fingerprint`: no errors (exit 0).
- `npm test -w @breakwater/fingerprint`: 8 test files, **455 passed, 0 failed** (was 434).
- No network calls and no git operations.

### 2026-12-04 — Interfaces review (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Review:** a read-only review of `docs/interfaces.md` against `packages/fingerprint` (including `read.ts`, `vectors.json`, the schemas and `abi/IBreakwaterHook.json`) found 10 inconsistencies, not counting the already-known V1–V10 / V1–V12 / V1–V14 range drift.
- **Human decision:** fix the 4 that were in my code (items 4, 5, 6 and 10), writing the tests first. Report the other 6 to jan without changing them. These fixes replace decisions 3 and 5 above, and fix 4 of the previous review.

#### Fixed (in my code)
- **4.** V1 (mask bits 6–15) and V2 (`ADMIN_OWNABLE` + `HAS_MINTERS`) now throw the new `InvalidSpecError` (mirrors `InvalidSpec()`). Only `HAS_SAFE`, `HAS_OAPP` and `HAS_CUSTODY` throw `UnsupportedTokenError`. Both still happen before any client call.
- **5.** `upgradeClass` 1–4 throws `UnreadableUpgradePathError`; 5 or above throws `InvalidSpecError` (V7). Both still happen before any client call.
- **6.** A token with no code throws `UnreadableUpgradePathError` (mirrors C1 at deploy), not `FieldUnreadableError(4)`. It is still thrown after the single `getCode`, with no other call.
- **10.** `packages/fingerprint/README.md` gains a Files-table row for `src/read.ts`. Nothing else in the README changed.
- **Check order** (all pure): class 1–4 → `UnreadableUpgradePath` (the §2 L125 exception), then V7/V1/V2 → `InvalidSpec`, then non-MVP bits → `UnsupportedToken`.
- `InvalidSpecError` is exported from `src/index.ts`. The `read.ts` header now lists the errors in check order.
- **Tests** (`test/read.test.ts`):
  - the 4 no-code cases now expect `UnreadableUpgradePathError`;
  - the class test now covers 1–4, plus a new test for classes 5, 6 and 255 → `InvalidSpecError`;
  - the mask test is split into 4 `UnsupportedTokenError` cases and 3 `InvalidSpecError` cases;
  - 5 new precedence cases;
  - 1 test for `InvalidSpecError`'s name and message.

  All the spec-check tests assert zero client calls and zero `getBlockNumber()` calls.
- **Files changed:** `src/read.ts`, `src/index.ts`, `test/read.test.ts`, `README.md`. No other file.

#### Reported to jan, not changed
- **1.** §4 row 14: the MVP `pinnedCodehashes` value `[tokenCodehash, auxCodehash, 0]` contradicts U0-only, where V7 requires `[1] == 0`.
- **2.** §4 row 8: U2 (`aux` = ProxyAdmin) is missing from the `aux` column.
- **3.** §1 F2: "required for AccessControl tokens" contradicts C4 and vector case 1 (masked F2, `mvpDeployable: true`).
- **7.** P2 and P3 each mean two different things in the doc: the M2 proposal IDs vs the F8-variant and LayerZero-cut labels.
- **8.** `src/manifest.ts:12` says §3.5 lacks P21, but §3.5 now has it.
- **9.** The U2 vectors and a schema example are still named "mvp-ankr-*", though they are not MVP-deployable.

#### Verification (from the repo root, 2026-12-04)
- **Red first:** the new tests run against the old `read.ts` gave **20 failed, 55 passed** in `read.test.ts`.
- `npm run typecheck -w @breakwater/fingerprint`: no errors (exit 0).
- `npm test -w @breakwater/fingerprint`: 8 test files, **463 passed, 0 failed** (was 455).
- No network calls and no git operations.

### 2026-12-04 — Core hook, stage 1 (D1; Claude Opus 5.5 and Claude Sonnet 5.5)

- **Tool:** Claude Code, no sub-agents. The first draft of `BreakwaterHook.sol` was written earlier the same day by Claude Opus 5.5 (before a usage-limit break). Claude Sonnet 5.5 then cut it to stage-1 scope, tested it, and wrote this entry. Branch `d1/hook-core`.
- **Not in this log yet:** the earlier M2 sessions and the M3 library session (BoundedCall, UpgradePath, ManifestReader, LeakyBucket and their tests, pushed to `main` before this branch). They need their own entries from jan.
- **Generated:**
  - `contracts/src/BreakwaterHook.sol` (stage 1: constructor V1–V14 and C1–C7, three permissions, `beforeInitialize`, `beforeAddLiquidity`, `beforeSwap`, the five views; `poke()` and `reopen()` are stubs that revert `NotImplementedYet()`);
  - the body of `BreakwaterFixture._deployHook`;
  - `contracts/test/m3/HookStage1.t.sol` (26 tests) and a copy of the frozen G5 trailer fixture in `contracts/test/m3/fixtures/`;
  - the expectation changes in `docs/evidence/m3/expectation-changes.md` (CT02, CT07, S1, SM12, plus the new CT02b and CT07b);
  - `docs/evidence/m3/hook-stage1-findings.md`.
- **Decisions by jan (in the task prompt):** work on branch `d1/hook-core` and open a PR; stage 1 first, then report; exact F2 compare only (P18 and P19 deferred); U0 only, no trailer skipping (P24 option a); the only approved edits to pending tests are the listed expectation changes. jan did not decide F0 (kept, flagged) or the I1 handler (left red, flagged).
- **Verification (from `contracts/`, raw output under `docs/evidence/m3/hook-stage1-*.txt`):**
  - baseline before any edit: default 53/53; pending 66 passed, 53 failed (119); m3 11/11;
  - after stage 1: default 53/53; pending 93 passed, 28 failed (121 tests; 27 failures are the `NotImplementedYet` stubs, 1 is invariant I1, see finding HK-1); m3 37/37;
  - hook runtime 9,438 bytes (limit 24,576); `forge fmt --check` clean on the touched files;
  - mutation check: raising the mainnet T floor and the C3 cap each made a stage-1 test fail; both mutations were reverted.
- **Not covered:** `poke`, `reopen`, the F7 exit, events (stage 2); gas, salt mining, replay, fork tests; fuzz or invariant tests of the hook. I2–I4 pass vacuously until stage 2.
- **Not done:** anything outside the hook. No network call other than git; no deployment, key or broadcast.

#### Stage 2 (same session and branch, after jan accepted stage 1; Claude Sonnet 5.5)
- **Decisions by jan:**
  - I1 / HK-1: approved a harness-only fix with a documented floor; router panics are not to be treated as "not hook-caused" in general.
  - The beforeSwap order matched Plan v3 §F.2; jan pasted the §F.2 poke and reopen text (Plan v3 is not on this machine).
  - F0 stays; a named test must cover the HAS_EPOCH / F7-c path.
  - V13 stays on `block.chainid`, with no `spec.chainId == block.chainid` check; write a proposal for the TS/chain difference but do not apply it (P25).
  - I2-I4 must be shown non-vacuous with per-handler counts.
- **Generated:**
  - `poke()`, `reopen()`, pending slot (heartbeat P, grace G), promotion, quarantine, the F7 exit and the events in `contracts/src/BreakwaterHook.sol`;
  - `contracts/test/m3/HookStage2.t.sol` (12 tests, one fuzz of 1,000 runs) and `InvariantCoverage.t.sol`;
  - one added test in `HookStage1.t.sol` (V13 follows `block.chainid`);
  - the I1 floor, coverage counters and two guided scenarios in `PoolHandler.sol`, with the selector list in `BreakwaterInvariants.t.sol`;
  - proposal P25 in `docs/m2-proposed-interface-changes.md`; `hook-stage2-findings.md`; new rows in `expectation-changes.md`.
- **Verification (from `contracts/`, raw output in `docs/evidence/m3/hook-stage2-*.txt`):**
  - default 53/53; pending 121/121 (first stage 2 run was 119/121, R2 and R6 red, see HK-3); m3 52/52;
  - hook runtime 19,950 bytes (limit 24,576); `forge fmt --check` clean;
  - five mutation checks (four hook behaviours and the handler floor), each caught by a named test and reverted;
  - invariant campaign (seed 20261204): PENDING, QUARANTINED, EXIT_ONLY, successful reopens and promotions all reached.
- **Judgement calls to review (not decided by jan):**
  - HK-3: no heartbeat restart while QUARANTINED, because pending tests R2 and R6 require it;
  - HK-4: `reopen` needs a fresh pending heartbeat and reverts `ManifestNotConfirmed()` otherwise;
  - HK-5: grace expiry does not wait for ENS to be readable;
  - HK-6: the `Quarantined` payload for field 7 is `(cap, level)`.
- **Tooling:** a `forge` stall (stale ABI-cache lock after I killed forge processes) cost several minutes; fixed by deleting the gitignored ABI cache folders. I also once started two mutation runs in parallel on the same file; I stopped both, restored the file from a backup and re-ran them one at a time.
- **Not covered:** gas, salt mining, replay, fork tests; P18 and P19 (deferred; F2 is an exact compare); a fuzz of the whole state machine beyond the invariant campaign.
- **Not done:** no network call other than git, no deployment, key or broadcast. The M2 and M3-library sessions are still not in this log.
- **Merge with main:** on 2026-12-04 `origin/main` (f7f9eac) was merged into `d1/hook-core` (merge commit b9d005a; no rebase, no force-push). The only conflict was in this file (append against append) and it was resolved by keeping both sides and deleting only the three marker lines. Test counts after the merge: contracts default 53/53, pending 121/121, m3 52/52; fingerprint 463/463; mock-chain 3/3 (`docs/evidence/m3/merge-main-*.txt`).

### 2026-12-04 — D3 interfaces docs fixes (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** docs and comments only, fixing items 1, 2, 3, 8 and 9 of the interfaces review above, plus the V-range drift. The fixes were approved by jan. Plan v3, `vectors.json` and `validate.ts` are the source of truth. No hash, vector value, schema rule, ABI or code behaviour was changed.

#### Fixed
- **1.** `docs/interfaces.md` §4 row 14: the MVP `pinnedCodehashes` is now `[tokenCodehash, 0, 0]` (U0; V7), matching `vectors.json:33`.
- **2.** `docs/interfaces.md` §4 row 8: adds U2 (`aux` = ProxyAdmin) and states that U2 stays in the encoding but is not MVP-deployable (P15).
- **3.** `docs/interfaces.md` §1 F2: F2 is required (`HAS_MINTERS`) for AccessControl tokens with minters, may be masked on an AccessControl token only when it has 0 minters (C4, vector case 1), and is always masked for Ownable (V2).
- **8.** `src/manifest.ts:10-12`: the comment now says P21 was applied to §3.5 on 2026-12-04.
- **V-range.** Changed to V1–V14 in `docs/interfaces.md` (lines 383 and 454), `packages/fingerprint/README.md:52`, the `src/encode.ts:12` header and `src/canonical.ts:212`. `verifyFields` calls `validateSpec`, which runs all 14 rules.
- **9 (prose only).** `docs/interfaces.md:309` and the `scripts/gen-vectors.ts:218` comment now call case 2 "the ANKR shape (not MVP-deployable since P15)".
- **Files changed:** `docs/interfaces.md`, `packages/fingerprint/README.md`, `src/manifest.ts`, `src/encode.ts`, `src/canonical.ts`, `scripts/gen-vectors.ts`. Each code-file change is a comment change.

#### Deliberately not changed, and why
- The README Files table was not touched, by instruction.
- The `gen-vectors.ts:225` description string was not changed: `gen:vectors` copies it into `vectors.json`, which had to stay byte-identical.
- No case name or example file name was renamed. The names feed no hash (synthetic values use their own `bw.vector.ankr.*` labels), but `vectors.json` (`name`, `sameHashesAs`), `test/vectors.test.ts`, `test/canonical.test.ts`, `test/schemas.test.ts`, `gen-vectors.ts` and `contracts/test/pending/README.md` refer to them.

#### Reported to jan, not changed
- **7.** The P2/P3 naming conflict (M2 proposal IDs vs the F8-variant and LayerZero-cut labels).
- **9 (labels).** Renaming the `mvp-ankr-*` case labels and `fields.case-2-mvp-ankr-u2-minters.json` would change `vectors.json` and break the test references.
- **9 (description).** Case 2's description text ("MVP ANKR shape…") would change `vectors.json`.
- `packages/fingerprint/README.md:30` (`validateSpec` "V1–V10" in the Files table) overlaps PR #1.
- The V-range comments in `contracts/src/interfaces/IBreakwaterHook.sol:103` (V1–V12), `contracts/src/lib/FingerprintEncoding.sol:16` (V1–V12) and `contracts/test/m1/FingerprintEncoding.t.sol:194` (V1–V10) are in jan's contract files.

#### Verification (from the repo root, 2026-12-04)
- `npm run typecheck -w @breakwater/fingerprint`: no errors (exit 0).
- `npm test -w @breakwater/fingerprint`: 8 test files, **463 passed, 0 failed** (unchanged).
- `npm run gen:vectors -w @breakwater/fingerprint` (exit 0; 15 cases, 67327 bytes; 3 valid and 15 invalid fields examples). Compared with a copy taken before any edit:
  - `vectors.json` SHA-256 is identical before and after: `D77FBA843461125B8EF978CD9B161D0F44E45D1E06913E0460F24CB182C48124`;
  - `schemas/examples` has 36 files before and after, each with the same SHA-256.
- The checks were run twice, after each round of edits, with the same results.
- No network calls and no git operations.

## 2026-12-04 — Task B (D3): mock-chain (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Planning and prompts (Task A read.ts, the interfaces docs fixes, Task B; for every D3 entry see "D3 disclosure" at the top):** each step was planned and its prompt drafted with Claude (claude.ai chat, Claude Opus 5.5), then reviewed by me before running it in Claude Code. I checked every result myself before committing.
- **Scope:** `packages/mock-chain`, a package of MOCK fixtures and demo scenarios for the UI to use before any contract is deployed. This entry covers **steps 1–2 only** (scaffold, and the generated ABI with its sync test). Fixtures, types and scenarios come in later steps. A read-only planning pass came first, using `docs/interfaces.md`, `README.md`, `abi/IBreakwaterHook.json`, `IBreakwaterHook.sol`, the pending tests S2/S3/S4/S5 and `docs/gates.md` §T12.

### What the AI generated
- `packages/mock-chain/package.json`: `@breakwater/mock-chain`, `type: module`, `main: src/index.ts`, scripts `typecheck`, `test` and `gen:abi`. No new third-party dependencies. The pins are the same as `packages/fingerprint`'s: `viem 2.58.4`, `typescript 5.9.3`, `vitest 4.1.12`, `tsx 4.23.15`, `@types/node 24.19.4`, plus `@breakwater/fingerprint 0.1.0`.
- `tsconfig.json` and `vitest.config.ts`: copies of `packages/fingerprint`'s.
- `scripts/abi-render.ts` and `scripts/gen-abi.ts`: they generate `src/abi.generated.ts` from `packages/fingerprint/abi/IBreakwaterHook.json` by wrapping the JSON `as const`, so viem keeps its literal types. The ABI is not retyped by hand.
- `src/abi.generated.ts`: generated with `npm run gen:abi -w @breakwater/mock-chain`.
- `test/abi-sync.test.ts`, with 3 tests:
  - the generated ABI deep-equals the JSON;
  - the generated file is byte-identical to the generator's output, so a hand edit fails;
  - viem sees the exact event and function names as literal types. This check is enforced by `tsc`, so it runs under `typecheck`.
- `src/index.ts`: exports `breakwaterHookAbi`.
- `README.md`: a MOCK banner (`"mock": true`; addresses `0x1111…11NN`, hashes `0xaaaa…aaNN`, tx hashes `0xeeee…eeNN`; every claim PLANNED), the MVP scope, and a side-by-side table of the demo values: `interfaces.md` §4, which the fixtures use, against the old BUILD_PLAN §0 (values supplied by the user).

### Human decisions (on the plan's 6 open items)
1. **Consumption:** keep both `main: src/index.ts` and the plain JSON fixture files. The UI is in Figma for now.
2. **Fake addresses:** `0x1111…11NN` (the last byte varies).
3. **Triggers:** map `unverifiableDiff` to `FieldUnreadable` and to a malformed or absent manifest, marked PROPOSED. F7 `VelocityExceeded` is observation-only (`trigger: null`), marked "flag for team".
4. **Log shapes:** no new shapes. Use the PROPOSED ones from the task sheet and the Figma brief:
   - `KeeperLogLine = { ts, block, state, action: "poke"|"trip"|"reopen"|"none", reason, txHash }`;
   - `LpAgentLogLine = { rule, decision: "exit"|"hold", withdrawTx, swapTx, quoteId, received, impact }`.

   `txHash`, `withdrawTx`, `swapTx` and `quoteId` may be `null` when nothing was sent.
5. **F7 quarantine:** keep the `quarantined-f7` fixture, tagged "THEORETICAL — P23 OPEN".
6. **Records:** fixtures are UI rows, not `breakwater.fields` records. The fake hashes would fail `verifyFields`.
- Also decided: no `emit.ts` streaming CLI. Demo values come from `interfaces.md` §4, with the BUILD_PLAN differences noted in the package README.

### Install
- `npm install --ignore-scripts` at the repo root, run after explicit approval. Result: "added 1 package, audited 74 packages", exit 0.
- `package-lock.json`, compared with a copy taken before the install: **19 lines added, 1 line changed**, nothing else.
  - Added: a `node_modules/@breakwater/mock-chain` link entry (4 lines) and a `packages/mock-chain` entry (15 lines).
  - Changed: the root `engines.node` went from `">=22"` to `">=24"`. npm synced the stale lockfile with root `package.json`, which already says `>=24`.
- npm reported **2 high-severity vulnerabilities**. They were not investigated or changed (no `npm audit fix`), and are left for jan.

### Verification (from the repo root, 2026-12-04)
- `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0).
- `npm test -w @breakwater/mock-chain`: 1 test file, **3 passed, 0 failed**.
- `npm test -w @breakwater/fingerprint`: 8 test files, **463 passed, 0 failed** (unchanged).
- All three were run before and after the install, with the same results.
- No network calls other than `npm install`, and no git operations.

### Not covered yet
- Steps 3–10 of the plan: the fake-value helpers, the types, the 15 state fixtures, the 4 scenarios, the guard tests and the final exports.

### Not done by the AI
- No keys, deployments or transactions. No git operations. No new third-party dependencies.
- No team approval claimed. The log-line shapes and the `unverifiableDiff` mapping remain PROPOSED.

### 2026-12-04 — ReplayDOT, local twin pools (D1; Claude Sonnet 5.5, unblocked with Claude Opus 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), single session, no sub-agents. Branch `d1/replay-dot` from main at 91f3f50.
- **Decisions by jan (task prompt):** local tests only; follow Plan v3 for the router (the attacker takes the router address and no `PoolSwapTest` source is copied, noted for the PR); ReplayDOT must be a plain U0 token; if the C1 walk refuses it, stop and report and do not weaken the walk; no change to the hook, interfaces, `FieldIds`, vectors, schemas, ABI or existing test expectations.
- **Generated:** `contracts/src/replay/{MockUSD,ReplayDOT,FlawedGateway,ReplayDOTAttacker}.sol`, `contracts/config/dot.json`, the `integration` profile in `contracts/foundry.toml`, `contracts/test/integration/ReplayDOT.t.sol` (9 tests), and `docs/evidence/m3/replaydot-blocked.md`.
- **Verification (raw output in `docs/evidence/m3/replaydot-*.txt`):**
  - baseline before any edit: default 53/53, pending 121/121, m3 52/52;
  - `dot.json` passes the TypeScript `validateSpec` in both variants (offline), and the mainnet control fails V13 as expected;
  - after adding the files: default 53/53, `forge fmt --check` clean;
  - the integration suite fails in `setUp` with `UnreadableUpgradePath()`: the walk flags a `0xf2` byte inside ReplayDOT's metadata trailer (offset 5124, trailer from 5111). That is the P24 known limit. With `bytecode_hash = "none"` the walk passes (checked by environment override only).
- **Stopped, as instructed:** no workaround was applied. Options are in `replaydot-blocked.md`.
- **Also found:** with `HAS_EPOCH` in the spec the hook reports field 0 for the forged grant, not field 1 (lowest differing field). The test uses two protected pools to show both; needs jan's confirmation.
- **Not covered / not done:** none of the 9 tests has run past `setUp`, so there are no replay numbers; `docs/replays.md` and the PR are not written; no gas CI, salt mining, deployment, key or network call (other than git).
- **Unblocked (second session, Claude Code with Claude Opus 5.5, single session, no sub-agents).** The lines above are the first session's record, kept as written.
  - **Merge:** `origin/main` merged into the branch (merge commit `ada5f21`, no rebase). The only conflict was this file (append vs append); both sides were kept. Default 53/53 after the merge (`replaydot-merge-main-default.txt`).
  - **What was unblocked, and how (Jan's decision 1):** `bytecode_hash = "none"` in `[profile.integration]` only, with a comment on the P24 known limit. The walk, the hook and the token source are unchanged. `docs/replays.md` records that the Sepolia deployment of the replay token must use the same setting.
  - **Jan's decision 2:** the two-protected-pool reading is confirmed (headline: no-epoch hook, field 1; Replay 1b: HAS_EPOCH hook, field 0).
  - **Jan's decision 3:** bump the epoch only on an actual role change. This was already the case in `ReplayDOT.sol`, so no code change. The ambiguity in the `IControlEpoch` comment is noted for the PR; the interface is unchanged.
  - **Results (raw output in `docs/evidence/m3/`):** integration **8 passed, 0 failed** (`replaydot-integration-run.txt`). The suite has 8 tests, not the 9 written above. Then default 53/53, pending 121/121, m3 52/52 (`replaydot-final-*.txt`). No test expectation was edited. The m3 run rewrites `hook-stage2-invariant-coverage.txt`, which was restored from git (not part of this task).
  - **Written:** `docs/replays.md` ("ReplayDOT (local test)", TESTED (LOCAL)), using numbers from those runs only, and `docs/evidence/m3/replaydot-pr-description.md`.
  - **Observed:** Replay 1b on the no-epoch pool reverts `VelocityExceeded(cap + 1, cap)` above the cap. At exactly the cap the swap succeeds and takes 8356 bps of the mUSD reserve (P7: bounded, not blocked).
  - **Not done by the AI:** no deployment, key, fork, RPC, or GitHub API call (git only). PR #6 not merged. No team approval claimed.

## 2026-12-04 — D3 approval of docs/interfaces.md
- 2026-12-04 — D3 approved docs/interfaces.md after the agreed corrections (PR #3) were merged; the P2/P3 naming and the mvp-ankr-* case names remain with jan. Planning and prompts drafted with Claude (claude.ai chat), reviewed by me.

### 2026-12-05 — Gas CI on the real hook, P18/P19 prototypes, F7 cap versus depth (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Branch `d1/gas-ci` from main at ccfdf68.
- **Decisions by jan (task prompt):** measure the REAL hook with the G7 method; do not change `BreakwaterHook.sol`, interfaces, `FieldIds.sol`, `docs/interfaces.md`, vectors, schemas or ABI; target 105,000 unchanged; P18/P19 only as a test-only prototype copy (ESTIMATE); F7 cap table at 1/2/5/10% of the rDOT reserve without editing `dot.json`; open a PR to main.
- **Generated:**
  - `contracts/test/m3/HookGas.t.sol` (one asserting gate test, one log-only matrix, and a test-only ERC-6909 claims router for the "not in pool" path);
  - `contracts/test/m3/proto/HookP18P19Proto.sol` (copy of the hook, changes marked PROTO) and `contracts/test/m3/HookP18P19Gas.t.sol`;
  - `contracts/test/integration/ReplayDOTCapDepth.t.sol`;
  - `docs/gas-report.md` (derived figures in `gas-derived-arithmetic.txt`).
- **Verification (raw output in `docs/evidence/m3/gas-*.txt`):**
  - **Baseline:** default 53/53, pending 121/121, m3 52/52, integration 8/8.
  - **Gate (MEASURED):** worst case at the cap (0+10, descending, not in pool) is 86,566 steady and 89,546 with an F7 write. **PASS ≤ 105,000.**
  - **Highest measured MVP cell:** HAS_EPOCH, 0+10 descending, F7 write: **92,450**. Within the target, but logged only (not asserted).
  - **Prototype (ESTIMATE):**
    - P19: +5,749 steady; 95,296 with an F7 write.
    - P18: +62 steady.
    - P18 after a shrink: 102,536; with an F7 write, **105,518 (over)**. The first P18 layout (sorted list) reached 131,964.
    - Both features, shrunk + F7 write: 111,204.
  - **F7 cap versus depth:** 98 / 195 / 474 / 906 bps of the mUSD reserve at 1 / 2 / 5 / 10%.
  - **Final runs:** default 53, pending 121, m3 56 (52 + 4 new), integration 9 (8 + 1 new). Without the new files: m3 52, integration 8.
  - `forge fmt --check` is clean on the touched files, and `scripts/check-secrets.sh` is clean.
- **Interpretations (listed in `docs/gas-report.md`):**
  - The literal "token not in pool" cell cannot be built: the real hook refuses such a pool. It is measured with ERC-6909 claims settlement; not-in-pool minus in-pool is 2,498–2,500, against 2,516 on the stub.
  - The F7 write is measured as a separate case.
  - P19 uses a second storage word (the F7 word has no free bits) and counts exact-input sells only.
- **Found:** CI does not run the m3 profile (where the gas gate lives) or integration. The workflow was not edited.
- **Not done by the AI:** no deployment, key, fork, RPC or salt mining. The only network calls were git and `gh pr create` (requested). No decision on P18/P19. No change to `BreakwaterHook.sol` or to anything else on the not-approved list. The m3 runs rewrite `hook-stage2-invariant-coverage.txt`; it was restored from git each time.

### 2026-12-05 — ReplayGALA, local twin pools (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), single session, no sub-agents. Branch `d1/replay-gala` from main at 9e5ea01.
- **Decisions by jan (task prompt):**
  - local tests only;
  - the compromised key is a minter from the start, no `controlEpoch`, no role change during the attack;
  - `velocityCap` = 2% of the pool's token reserve (jan's default; jan may change it);
  - the integration profile keeps `bytecode_hash = "none"`;
  - no change to the hook, interfaces, `FieldIds`, vectors, schemas, ABI or existing test expectations.
- **Generated:**
  - `contracts/src/replay/ReplayGALA.sol` and `ReplayGALAMinter.sol`;
  - `contracts/config/gala.json`;
  - `contracts/test/integration/ReplayGALA.t.sol` (7 tests);
  - the "ReplayGALA (local test)" section of `docs/replays.md`;
  - `docs/evidence/m3/replaygala-pr-description.md`.
- **Verification (raw output in `docs/evidence/m3/replaygala-*.txt`):**
  - **Baseline** (main now includes the gas-ci PR): default 53, pending 121, m3 56, integration 9.
  - **Integration, ReplayGALA:** 7 passed, 0 failed (`replaygala-integration-run.txt`).
  - **Final runs:** default 53, pending 121, m3 56 (unchanged); integration 16 (9 + 7 new).
  - `gala.json` passes `validateSpec` offline (`replaygala-gala-json-validate.txt`), with the mainnet control failing V13 as expected.
  - `forge fmt --check` is clean on the touched files, and `scripts/check-secrets.sh` is clean.
- **Seen (TESTED (LOCAL)):**
  - On the hookless pool, a 5 x cap mint took 906 bps of the mUSD reserve.
  - On the protected pool it reverted with `VelocityExceeded` (moved = the whole mint, cap = `velocityCap`), not `ControlDrift`, and everything rolled back.
  - A mint of exactly the cap succeeded (195 bps): bounded, not blocked, not described as caught.
  - After the window it succeeded again (191 bps; 383 bps over the two windows).
  - LP exit worked, and the hook was not called.
- **Not covered:** Sepolia, deployment, transaction hashes, salt mining, gas CI, `poke`/`reopen` after the F7 trip, other caps or depths, exact-output swaps. No network call other than git. The m3 runs rewrite `hook-stage2-invariant-coverage.txt`; it was restored from git.

### 2026-12-04 — Steps 3–4: fake values, types and labels (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** steps 3 and 4 of the plan only. No fixtures yet, and `src/index.ts` is unchanged (exports are step 10).

#### What the AI generated
- `src/fake.ts`: `fakeAddress(n)`, `fakeHash(n)` and `fakeTxHash(n)` for `n` 0–255 (addresses `0x1111…11NN`, hashes `0xaaaa…aaNN`, tx hashes `0xeeee…eeNN`), with a regex and an `isFake…` guard for each. It also exports `ZERO_HASH`: bytes32(0) is the protocol's masked-field and empty-pending-slot value, not a fake value.
- `test/fake.test.ts`, with 6 tests:
  - the exact patterns, and that viem accepts them as well-formed;
  - all 256 addresses are distinct, and each guard matches only its own kind;
  - out-of-range and non-integer indices are refused;
  - the guards reject the real Sepolia RootRegistry address, uppercase hex, wrong lengths and non-strings.
- `src/types.ts`:
  - `Status`, `HookEvent` and `HookError` are derived from the generated ABI with viem's type helpers, not retyped. `bigint` values are written as decimal strings.
  - `State` and `Mode` are name lists with their numeric ids from `IBreakwaterHook.sol`.
  - `KeeperLogLine` and `LpAgentLogLine` have exactly the fields from the task sheet and the Figma brief (PROPOSED).
  - Also: `FieldRow`, `BoardRow`, `MvpTrigger`, the 15 fixture ids and `Fixture`.
- `src/labels.ts`: the four scenario labels word for word from the approved plan (only the plan's bold markdown is dropped), the "THEORETICAL — P23 OPEN" tag, the PLANNED claim status, a MOCK banner and the trigger notes. The `unverifiableDiff` and F7 notes are AI-worded and marked PROPOSED. The `implementationChanged` note is the approved wording.

#### Human decisions (field types the task sheet left open)
1. **`KeeperLogLine`:** `ts` (Unix seconds; the UI formats it) and `block` are decimal strings. `state` is the state name, not its number.
2. **`LpAgentLogLine`:** `rule` is one of the four MVP triggers, or `null` for the F7 observation. `received` is a decimal string in base units. `impact` is a number in basis points.
3. **Small integers:** 8-bit values (`field`, `reason`, `Status.state`) stay JSON numbers, as viem decodes them. This departs from the plan's "every uint is a decimal string".
4. **Trigger notes:** the two AI-worded notes (`unverifiableDiff`, F7) are marked PROPOSED.

#### Temporary type probe
- A clean typecheck does not show that the derived types resolve as intended (they could widen to `unknown`). A temporary file, `test/zz-temp-type-probe.test.ts`, asserted 10 expected types, for example `ControlDrift` args `[number, hex, hex]`, `Reopened.newSupply` as a string and `MvpTrigger` as the four MVP triggers. It also held one deliberately wrong assertion as a negative control.
- `npm run typecheck -w @breakwater/mock-chain` failed only on that negative control (`TS2344 … "Expected: bigint, Actual: string"`, line 23). The file was then deleted.

#### Verification (from the repo root, 2026-12-04)
- `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0).
- `npm test -w @breakwater/mock-chain`: 2 test files, **9 passed, 0 failed** (3 ABI sync + 6 fake values).
- Both were rerun after the probe was deleted, and again after the PROPOSED marking, with the same results.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 5–10: the 15 state fixtures and their loader, the 4 scenarios, the guard tests and the final exports.

### 2026-12-04 — Step 5: state fixtures 1–7 and the loader (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** step 5 of the plan only. `src/index.ts` is unchanged (exports are step 10).

#### What the AI generated
- `fixtures/states/*.json`, 7 files: `active`, `active-snapshot`, `pending`, `pending-notice-not-elapsed`, `pending-promotion-required`, `pending-cancelled`, `activated`.
  - One storyline on the demo values from §4 (T = 300 s, P = 150 s). Times count from Unix 1800000000, and the notice clock starts at +600.
  - `pending` (+660, 240 s left) branches three ways:
    - `pending-notice-not-elapsed`: the minter is granted early at +700, so a swap reverts `NoticeNotElapsed(200)`;
    - `pending-promotion-required` (+905), then `activated` (+910, a poke promotes the pending manifest);
    - `pending-cancelled`: the issuer reverts the ENS record at +700, giving `ManifestCancelled(reason 0)`.
- `scripts/fixtures-render.ts` and `scripts/gen-fixtures.ts` (`npm run gen:fixtures -w @breakwater/mock-chain`): generate the JSON. Values come from `src/fake.ts` and labels from `src/labels.ts`, and each fixture is typed as `Fixture`, so `tsc` checks it.
- `src/fixtures.ts`: validates every file when it loads. Unknown keys are rejected, and event args, error args and `status` are checked against the generated ABI. It exports `STATE_FIXTURES`, `getStateFixture(id)` (throws for a fixture not built yet) and `parseFixture`.
  - Conventions, stated in the file header: the last keeper line's `ts` is the moment the fixture shows; `keeperLog[].state` is the pool state after that line; `lastSwap` is the outcome of a swap tried at that moment; events and logs are the storyline's history up to then.
- `test/fixtures.states.test.ts`, with 74 tests:
  - the files and the loaded fixtures match;
  - 18 kinds of malformed fixture are rejected;
  - events and errors survive an encode/decode round trip through viem against the ABI;
  - every hex value is fake (or bytes32(0));
  - the field rows match `FIELDS` from `@breakwater/fingerprint`;
  - board, status and the notice countdown are consistent with T and P;
  - the branches of the storyline agree with each other.
- `test/gen-fixtures.test.ts`, with 9 tests: the generator covers exactly the committed files, each of the 7 files is byte-identical to its output, and the loader serves the same fixtures.
- `src/fixtures.ts` header and the package `README.md`: an "ASSUMED: to confirm against the hook (D1)" note listing the two assumed behaviours (decision 2).

#### Human decisions
1. **LP exit:** keep the real LP exit in the fixtures (`rule: "newMinter"`, both tx hashes, a quote ID, `received`, `impact`). It is the demo story, and the data is mock. The MVP default policy's `dryRun: true` is not shown.
2. **Assumed behaviour:** keep it, marked "ASSUMED: to confirm against the hook (D1)" in `src/fixtures.ts` and the README:
   - heartbeat pokes appear only where live == active;
   - `pendingFirstSeen` and `pendingLastSeen` reset to 0 after a cancel or a promotion.
3. **AI wording:** the fixture titles and the keeper `reason` strings are accepted. `active` and `active-snapshot` use the MOCK banner as their label; states 3–7 use the approved "Announced change" label word for word.
4. **Authoring script:** move it into the repo with a byte-identical test. The JSON was first written by a throwaway script in the session scratchpad. It was moved to `scripts/gen-fixtures.ts`, rewritten in typed TypeScript, and the scratchpad copy was deleted.

#### Verification (from the repo root, 2026-12-04)
- **First pass (scratchpad script):**
  - the first `npm run typecheck -w @breakwater/mock-chain` failed (`TS2352`, a readonly-array type in the new test). After the fix: no errors (exit 0);
  - `npm test -w @breakwater/mock-chain`: 3 test files, 83 passed, 0 failed;
  - mutation check: `pending.json` was edited temporarily (countdown 240 → 241, and a fake address replaced by a real one). Exactly the two expected tests failed: "every hex value is fake" and "board, status and timeline agree". The file was restored from a backup and confirmed byte-identical.
- **Script move:**
  - the SHA-256 of the 7 files was recorded before the move. After `npm run gen:fixtures`, all 7 hashes were unchanged;
  - mutation check: one space was appended to `active.json`. Exactly one test failed ("active.json is byte-identical to the generator output"). `gen:fixtures` restored the file, and all 7 hashes matched again.
- **Final results:**
  - `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0);
  - `npm test -w @breakwater/mock-chain`: 4 test files, **92 passed, 0 failed** (3 ABI sync + 6 fake values + 74 fixtures + 9 generator).
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 6–10: state fixtures 8–15, the 4 scenarios, the guard tests and the final exports.

## 2026-12-04 — D3 decision: keeper policy
- 2026-12-04 — D3 decided the keeper pokes normally even when live == an immature pending change, and must not hold off: quarantining there is the intended protection (A-H4). Recorded in packages/mock-chain/README.md.
- 2026-12-04 — Following this decision, fixture 4 (pending-notice-not-elapsed) is now labelled the moment just before a quarantine (the next poke, due by 750, quarantines), and fixture 5 (pending-promotion-required) states the new minter was granted at or after 900, after maturity; fixtures regenerated, mock-chain typecheck and 92 tests pass.

### 2026-12-05 — Deploy scripts, salt mining and a local dry-run (D1/D2; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/deploy-scripts`.
- **Decisions by jan:**
  - the hook is frozen (no P18, no P19);
  - local plain anvil only: no key, no public RPC, no fork, no Sepolia;
  - after the first dry-run, the ordering rule: run the protected-pool attack first, then the hookless drain, with the rule written into the scripts and the runbook;
  - push the branch now and after each step.
- **Generated:**
  - `[profile.script]` in `contracts/foundry.toml` (`bytecode_hash = "none"`; no other profile touched);
  - `contracts/script/`: `LocalBootstrap`, `DeployReplays`, `MineHookSalt`, `DeployHook`, `CreateTwinPools`, `AttackDOT`, `AttackGALA`, plus `lib/ReplayScriptBase.sol` and `lib/GitBlobHash.sol` (a script-only SHA-1);
  - `scripts/local-dryrun.sh` (local entry point);
  - `contracts/config/gala-managed.example.json` (fake registry);
  - `docs/deploy-runbook.md`;
  - the evidence files `docs/evidence/m3/deploy-*.txt` and `deploy-dryrun-INDEX.md`.
- **Seen (TESTED (LOCAL), raw output in `docs/evidence/m3/deploy-dryrun-*.txt`):**
  - Salts 1784 (DOT) and 35665 (GALA); mined address == deployed address; hook low 14 bits 0x2880 for both. The Solidity SHA-1 matched `git hash-object` on three inputs.
  - A combined hookless + protected `forge script --broadcast` run aborted ("Simulated execution failed") and nothing was mined (checked on chain). The attacks are therefore separate runs; the reverting one is mined with `--skip-simulation` and an explicit `GAS_LIMIT` (status 0 in the receipt).
  - Protected first, fresh chain: DOT `ControlDrift` field 1; GALA `VelocityExceeded` moved 19609785842369039708560 (= 5 x cap), cap 3921957168473807941712. Both equal the integration tests.
  - Side observation, protected after the hookless drain: DOT the same `ControlDrift`; GALA moved 39219571684738079417120 (= 10 x cap), because the hookless mint is on the shared token.
  - Hookless drains: DOT 949895586242 raw (9621 bps), GALA 89506265119 raw (906 bps).
  - Refusals: `POOL_MANAGER` unset, hookless before protected, and MANAGED with no manifest all refused; signer nonce unchanged.
  - **Final runs:** default 53, pending 121, m3 56, integration 16 (all equal the baseline).
- **Errors found and fixed during the work:**
  - `CreateTwinPools` missed a `PoolId` import;
  - stack-too-deep in the attack scripts (split into helpers);
  - my first bits check overflowed shell arithmetic and printed a false NO (redone on the last 4 hex digits; the Solidity output was right all along);
  - the secrets gate flagged a sentence in the runbook (reworded, gate not weakened).
- **Found:** the local `origin/main` (8499d9a) and this branch share no common ancestor (`git merge-base` fails; 231 and 235 commits apart, same commit titles under different hashes). Not changed; a PR cannot be compared until jan decides. Resolved: this branch (d1/deploy-scripts-v2) was cut from GitHub main and carries the deploy work as a patch; the old local history is not used.
- **Branch:** This branch was re-created from GitHub main by applying a patch, because the local history had diverged from GitHub main. No history was rewritten and no content other than the deploy work was carried over.
- **Not covered:** Sepolia, deployment, public RPC, the N1 gas procedure (`GAS_LIMIT=1000000` is an arbitrary local value), MANAGED against a real registry, `LocalBootstrap` on another chain id, whether Sepolia lists PoolSwapTest and PoolModifyLiquidityTest. No change to `BreakwaterHook.sol` or anything else on the not-approved list. No network call other than git and the local loopback anvil. The m3 run rewrites `hook-stage2-invariant-coverage.txt`; it was restored from git.

### 2026-12-05 — Fix of the failing M1 gate on PR #10 (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/deploy-scripts-v2`.
- **Decisions by jan:** find out why `contracts (M1 gate, must be green)` fails, and fix it only if safe; do not edit `.github/workflows`; preferred fix: keep the scripts out of the default profile build.
- **Found (reproduced locally, default profile, clean build; I did not see the CI log):** `forge build --sizes` exits 1 with `Error: some contracts exceed the runtime size limit (EIP-170: 24576 bytes)`. The only contract over the limit is v4-core `PoolManager` (26,988 B). It is compiled into the default profile because `contracts/script/LocalBootstrap.s.sol` imports it and `[profile.default]` builds `script/`. `origin/main` passes the same three commands, and its size table has no `PoolManager`.
- **Fix:** `skip = ["*/script/**"]` in `[profile.default]` and `skip = []` in `[profile.script]` (`contracts/foundry.toml` only). The default size table is then the same 15 contracts and sizes as main's.
- **Seen after the fix (raw output in `docs/evidence/m3/m1-gate-repro-deploy-v2.txt`):** the three gate commands exit 0 (53 default tests passed); `FOUNDRY_PROFILE=script forge build` compiles 121 files and all 7 scripts; default 53, pending 121, m3 56, integration 16; `git diff origin/main --stat -- contracts/src contracts/test docs/interfaces.md` is empty; `scripts/local-dryrun.sh` ran to the end with the same results as before.
- **Not covered:** the CI run itself was not re-run. CI does not build the script profile, so a script that stops compiling would not be caught by CI (a workflow change would be needed; not made). The baseline worktree of main used a symlink to the vendored `contracts/lib`.

### 2026-12-05 — Sepolia run, Phase 1: run sheet and read-only preflight (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/sepolia-runsheet`, cut from a fresh clone of GitHub main (`e753712`).
- **Decisions by jan:** the three Sepolia addresses (PoolManager, PoolSwapTest, PoolModifyLiquidityTest); one burner keystore (`breakwater-sepolia`) plays deployer, issuer and attacker (a deviation from Plan v3 N7, recorded in the run sheet); replays DOT and GALA, SNAPSHOT mode, velocity cap 2% of the token reserve. Phase 1 sends nothing to any chain and signs nothing.
- **Generated by the AI:** `scripts/sepolia-preflight.sh` (read-only; refuses unless the chain id is 11155111; redacts the RPC URL), `contracts/script/PrintAttackTx.s.sol` (view-only helper that prints the exact calldata of the protected attack, needed because the N1 procedure signs once with `cast mktx` and publishes the same bytes to a fork first; it was not in the task list, added on purpose and flagged here), `docs/sepolia-run-sheet.md` (phases 2 to 4, funding estimate, stop conditions, evidence labels) and the PR text. `DeployTestRouters` was not written because both routers were supplied.
- **Ran and saw (raw output in `docs/evidence/m3/sepolia-phase1-verify.txt`, all TESTED (LOCAL), loopback anvil only):** `FOUNDRY_PROFILE=script forge build` exit 0, all 8 scripts compile; default `forge build --sizes` exit 0 with no script contract in the size table; `forge fmt --check` on the new .sol, `bash -n` on the new shell script and `scripts/check-secrets.sh` (and its self-test) clean; `git diff origin/main` for `contracts/src`, `contracts/test`, `docs/interfaces.md` and `.github` empty. A full local dry-run was repeated; `PrintAttackTx` calldata is byte-equal to the input of the mined reverting transactions (DOT and GALA). The command forms of the N1 procedure (impersonation, `evm_snapshot`/`evm_revert`, `cast decode-error --sig`, binary search) ran on that local chain; their numbers are not N1 results. The preflight was exercised against a local node that reports chain id 11155111 (OK path, wrong chain, unreachable endpoint, no code, zero balance, wrong router manager, URL unset); a fake key segment never appeared in any output.
- **Found while testing:** (1) `cast` prints the URL origin without its path when a connection fails, so the preflight redacts the origin as well; (2) an exported `FOUNDRY_PROFILE` made `cast` print a warning that broke the chain-id check, so the script unsets it; (3) the secrets gate flagged a sentence in my run sheet (reworded, gate not weakened).
- **Not covered:** the preflight was NOT run against Sepolia (`SEPOLIA_RPC_URL` was not set in this environment); the three addresses are not verified against the Uniswap v4 deployments page (no network); Sepolia's active hardfork is UNVERIFIED; the keystore (`--account`) path is not rehearsed locally; the N1 numbers (G_min, L) do not exist yet; the funding estimate uses an assumed gas price (no base fee was read); the Sepolia PoolSwapTest's `swap` signature is assumed to match the attackers' declaration. The RPC key appeared in the text of the task prompt, so it should be treated as exposed to that chat.

### 2026-12-05 — Step 6: state fixtures 8–12 (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** step 6 of the plan only. `src/index.ts` is unchanged (exports are step 10).

#### Instructions from D3 (task prompt)
- Follow jan's rules and the hook as written: `contracts/src/BreakwaterHook.sol` (now on main) and `contracts/test/pending` (A-H1, A-H2, A-H4, A-H5, A-H16).
- Use the approved labels word for word: restore-before-swap says "bounded, not blocked" and never credits F0; `quarantined-f7` is tagged "THEORETICAL — P23 OPEN".
- Narrow the check at `test/fixtures.states.test.ts:194` so a quarantined pool may hold a pending notice (jan's rule 2, R1, A-H5).
- Mark anything not specified as ASSUMED. If the real hook contradicts fixtures 1–7, list it and stop.

#### What the AI generated
- `fixtures/states/*.json`, 5 new files. Each storyline starts from the heartbeat poke at +500 in `active`, and no two pokes are more than P apart (D3 keeper policy).
  - `drift-f1-swap-reverted` (+570): the admin is changed without notice, and a swap reverts `ControlDrift(1, fh1 active, fh1 live)`. The pool is still ACTIVE.
  - `quarantined-f1` (+580): a poke emits `Quarantined(keeper, 1, fh1 active, fh1 live)`. Swaps revert `PoolQuarantined`. EXIT_ONLY at +1300 unless reopened.
  - `velocity-exceeded` (+570): 10 × cap is minted, and a swap reverts `VelocityExceeded(10 × cap, cap)`.
  - `quarantined-f7` (+730, tagged "THEORETICAL — P23 OPEN"): a poke at +580 emits `Quarantined(keeper, 7, bytes32(cap), bytes32(minted))`. A heartbeat poke at +730 records the active manifest as pending (`ManifestPending`), which is the re-confirmation `reopen()` needs (P23 (4)). It was first seen after `quarantinedAt`, so it can be reopened from +1030 until +1300.
  - `restore-bounded` (+570): a minter is granted, mints exactly the cap and is revoked before the swap, and the swap passes. The fixture says "bounded, not blocked" and never mentions F0.
- `scripts/fixtures-render.ts`: the five fixtures, the F1 field row made configurable, `quarantinedAt` and `quarantineField` parameters, and the `tag` parameter. Regenerating left fixtures 1–7 unchanged.
- `src/fixtures.ts`: loads the 5 new files. Its header lists the hook rules the fixtures follow and the ASSUMED items. The package `README.md` has the same note.

#### Hook facts confirmed from `BreakwaterHook.sol`
- Fixtures 1–7 do not contradict the hook, so the work went ahead.
- A promotion zeroes `pendingTripHash`, `pendingFirstSeen` and `pendingLastSeen` (`_clearPendingSlot`). Fixture 7 assumed this, and it is now confirmed.
- For F7, `Quarantined` carries the cap and the minted amount as bytes32 numbers, not field hashes (`_pokeF7`).
- `VelocityExceeded(minted, cap)`: `minted` is the full amount (`LeakyBucket.observe`, A-H2).
- After an F7 quarantine, a poke records a manifest equal to the active one (`acceptActive`).
- While QUARANTINED, a poke refreshes `pendingLastSeen` and never restarts `pendingFirstSeen`. The hook already behaves this way, but it stays ASSUMED until jan confirms it.

#### Test changes (`test/fixtures.states.test.ts`)
- **The check at :194 is narrowed.** A QUARANTINED pool may hold a pending notice: first seen > 0, last seen in order and not after the snapshot, and no "within P" check. The pending hash may equal the active one only when the quarantine field is 7. ACTIVE pools, and quarantined pools with nothing pending, must still have an empty slot.
- **New checks:**
  - `ControlDrift` arguments are the lowest drifting field and its two hashes (A-H1);
  - a `Quarantined` event for a hashed field matches the field table and is the lowest drifting field;
  - `VelocityExceeded`: the cap is the second argument, `minted` is above the cap, and no field drifts;
  - `PoolQuarantined` appears only on a QUARANTINED board;
  - every event has `caller` first, and it is the keeper (A-H16);
  - a QUARANTINED board takes `quarantineField` and `quarantinedAt` from its `Quarantined` event, and Q has not run out;
  - "blocked" appears only inside "bounded, not blocked";
  - only `quarantined-f7` carries the P23 tag;
  - the new storylines start from `active`'s heartbeat, and no two pokes are more than P apart;
  - each quarantine extends the swap-revert fixture before it;
  - `quarantined-f7` carries the minted amount the swap reported, and its re-confirmation can mature before Q runs out;
  - DOT, GALA and restore-before-swap labels are word for word, and restore-before-swap never mentions F0.
- **"Every hex value is fake" skips only the two F7 `Quarantined` numbers.** The test checks them instead: `expected` must equal the cap, and `live` must be above it.

#### ASSUMED (not specified anywhere; in `src/fixtures.ts` and the README)
- The token has 18 decimals, so `velocityCap` = 1,000,000 tokens = 10^24 base units.
- The F7 bucket is empty before the mint, so `minted` equals the amount minted.
- The F7 row of the field table never shows drift. The board and the swap error carry the F7 state.
- The LP agent holds on F7 (rule `null`, the "flag for team" decision) and exits on F1 drift (rule `newAdmin`). The exit amounts are made-up mock values.
- Open with jan: a heartbeat lapse longer than P while QUARANTINED never restarts `pendingFirstSeen`.

#### Verification (from the repo root, 2026-12-05)
- `npm run gen:fixtures -w @breakwater/mock-chain`: wrote the 12 files.
- `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0).
- `npm test -w @breakwater/mock-chain`: 4 test files, **172 passed, 0 failed**, including the byte-identical generator test.
- No mutation check was run for this step.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 7–10: state fixtures 13–15 (`field-unreadable`, `reopened`, `exit-only`), the 4 scenarios, the guard tests and the final exports.

### 2026-12-05 — Step 7: state fixtures 13–15 (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** step 7 of the plan only. `src/index.ts` is unchanged (exports are step 10).

#### Instructions from D3 (task prompt)
- Follow the real `contracts/src/BreakwaterHook.sol` and pending assumptions A-H5, A-H6, A-H13 and A-H15 (the `Reopened` payload and the F7 checkpoint reset).
- Generate the fixtures with the script, and update the loader and the tests.
- Mark anything not specified as ASSUMED.

#### What the AI generated
- `fixtures/states/*.json`, 3 new files, so all 15 fixtures are now built. As in step 6, each storyline starts from the heartbeat poke at +500 in `active`, and no two pokes are more than P apart (D3 keeper policy).
  - `field-unreadable` (+570): 9 extra minters bring admins + minters to 11, over the 10-member limit (P13). F2 can no longer be read, and a swap reverts `FieldUnreadable(2)`. The pool is still ACTIVE. The keeper notes that the next poke, due by +650, quarantines with field 2.
  - `reopened` (+1030, tagged "THEORETICAL — P23 OPEN"): continues `quarantined-f7`. A heartbeat poke at +880 refreshes the re-confirmation's last-seen time. `reopen()` at +1030 passes every check in the A-H6 order:
    - before the deadline (+1300);
    - eligible (first seen +730 is after `quarantinedAt` +580);
    - matured (+730 + 300);
    - live == pending;
    - ENS confirms;
    - last seen 150 s earlier, within P.

    It emits `Reopened(keeper, M, +1030, oldSupply, newSupply)`, and the next swap passes.
  - `exit-only` (+1300): continues `quarantined-f1`. Heartbeat pokes at +730, +880, +1030 and +1180 leave the pool QUARANTINED. The poke at `quarantinedAt + Q` (580 + 720) emits `ExitOnly(keeper)`, and swaps revert `PoolExitOnly`.
- `scripts/fixtures-render.ts`: the three fixtures, a `reopenedAt` parameter, and a field row that can show an unreadable live value. Regenerating left fixtures 1–12 unchanged.
- `src/fixtures.ts`: loads the 3 new files, and its header lists the new hook rules and ASSUMED items. The package `README.md` has the same note.

#### Hook facts confirmed from `BreakwaterHook.sol`
- **`reopen()` does not reset `quarantinedAt`.** After the reopen it still holds +580. It clears the pending slot (`_clearPendingSlot`), sets `reopenedAt`, sets the state to ACTIVE and resets the stored quarantine field to 0.
- **`Reopened.oldSupply` is the old F7 checkpoint:** `totalSupply` before the GALA mint. The F7 check in the quarantining poke failed and saved nothing.
- **`Reopened.newSupply` is the live `totalSupply`.** The bucket restarts from it with an empty level, so `newSupply − oldSupply` is exactly the minted amount, and the next swap passes.
- **A-H6 check order** is the same in the hook: state, Q window, eligibility, maturity, live == pending, then ENS and heartbeat together.
- **An unreadable field (A-H13):** the swap reverts `FieldUnreadable(field)`. A poke would quarantine with `Quarantined(caller, field, active fh, bytes32(0))`, which is not shown in a fixture.
- **EXIT_ONLY:** the first poke at or after `quarantinedAt + Q` emits `ExitOnly(caller)`. Later pokes do nothing (SM01, R3).

#### Test changes (`test/fixtures.states.test.ts`)
- **The loader** loads all 15 fixtures in `FIXTURE_IDS` order. The "not built yet" test now uses an unknown id.
- **P23 tag:** only the F7 quarantine/reopen tail carries it (`quarantined-f7`, `reopened`).
- **Field rows:** an unmasked field may have no live hash only when the swap reverted `FieldUnreadable` for that field.
- **Status:**
  - `quarantinedAt` equals the last `Quarantined` event's time in every state, so it is not reset by a reopen;
  - `reopenedAt` equals the `Reopened` event's time;
  - QUARANTINED and EXIT_ONLY boards take `quarantineField` from the `Quarantined` event;
  - EXIT_ONLY needs an `ExitOnly` event at or after `quarantinedAt + Q`;
  - an ACTIVE pool after a quarantine needs a `Reopened` event.
- **Swap errors:** `PoolExitOnly` needs EXIT_ONLY. `FieldUnreadable` needs that field to be the only drifting row, with no live hash.
- **Storylines:**
  - `field-unreadable`: the revert, and the `unverifiableDiff` exit.
  - `reopened`:
    - extends `quarantined-f7`;
    - each reopen check holds in order;
    - `newSupply − oldSupply` equals the minted amount `velocity-exceeded` reported;
    - `quarantinedAt` and `reopenedAt` match the hook.
  - `exit-only`:
    - extends `quarantined-f1`;
    - every poke before the deadline stays QUARANTINED;
    - `ExitOnly` lands exactly at the deadline.
- **Poke spacing:** the "no two pokes more than P apart" check now covers fixtures 8–15.

#### ASSUMED (not specified anywhere; in `src/fixtures.ts` and the README)
- `field-unreadable`:
  - the unreadable field is shown with `liveHash: null` and `drift: true`;
  - the label is the MOCK banner, because no approved scenario label covers this case;
  - the LP agent exits with rule `unverifiableDiff` (the PROPOSED FieldUnreadable mapping).
- `reopened`:
  - `totalSupply` before the GALA mint is 50,000,000 tokens (`Reopened.oldSupply`);
  - the keeper calls `reopen()`, although anyone may;
  - the fixture keeps the P23 tag as part of the F7 tail.
- `exit-only`: the board keeps `quarantineField` 1 in EXIT_ONLY (the hook keeps it; `Status` has no field for it), and the issuer never acknowledges the change.
- Unchanged from step 6: 18 decimals, an empty F7 bucket before the mint, no F7 row drift, and the open quarantine heartbeat-lapse question.

#### Reported to jan, not changed
- **A-H13 says 8, P13 says 10.** `contracts/test/pending/README.md` A-H13 still says "more than 8 minters". P13 and the hook use a limit of 10 admins + minters in total, and SM12's NatSpec records that expectation change. The fixtures follow the hook (10). The README text was not edited.
- A-H13 wording fixed in contracts/test/pending/README.md at jan's request.

#### Verification (from the repo root, 2026-12-05)
- `npm run gen:fixtures -w @breakwater/mock-chain`: wrote the 15 files.
- `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0).
- `npm test -w @breakwater/mock-chain`: 4 test files, **208 passed, 0 failed**, including the byte-identical generator test.
- No mutation check was run for this step.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 8–10: the 4 scenarios, the guard tests and the final exports.

### 2026-12-05 — Step 8: the 4 demo scenarios (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** step 8 of the plan only. `src/index.ts` is unchanged (exports are step 10).

#### Instructions from D3 (task prompt)
- Build the 4 scenario files (`dot-admin-change`, `restore-before-swap`, `gala-supply-velocity`, `announced-change`), generated by script, with tests.

#### What the AI generated
- `fixtures/scenarios/*.json`, 4 files. Each scenario is an ordered list of state fixtures, referenced by id (fixture data is never copied), and each step has the fixture's snapshot time, its tag and a caption. Every scenario opens with `active`.
  - `dot-admin-change`: `active` → `drift-f1-swap-reverted` → `quarantined-f1` → `exit-only`.
  - `restore-before-swap`: `active` → `restore-bounded`. The caption says "bounded, not blocked" and never mentions F0.
  - `gala-supply-velocity`: `active` → `velocity-exceeded` → `quarantined-f7` → `reopened`. Only the last two steps carry the "THEORETICAL — P23 OPEN" tag.
  - `announced-change`: `active` → `pending` → `pending-promotion-required` → `activated`, with two alternative endings after `pending`: `pending-notice-not-elapsed` and `pending-cancelled`.
- `scripts/scenarios-render.ts`: builds the scenarios. Each step's time and tag are read from its fixture, not typed in. Labels come from `SCENARIO_LABELS`, word for word.
- `scripts/gen-fixtures.ts`: `npm run gen:fixtures` now also writes `fixtures/scenarios/`.
- `src/scenarios.ts`: loads and validates the 4 files when it loads (exact keys, ids, approved labels, fixture ids, tags), and exports `SCENARIOS`, `getScenario(id)` and `parseScenario`. A malformed file fails with the same `FixtureFormatError` as a fixture.
- `src/types.ts`: `SCENARIO_IDS`, `ScenarioStep`, `ScenarioBranch` and `Scenario`.
- `README.md`: a Scenarios section with the paths above and the PROPOSED note.

#### Human decisions
1. **Scenario format: PROPOSED.** The plan names the 4 scenarios but specifies no format. The shape above and every step caption are AI-worded and marked PROPOSED in `src/types.ts`, `scripts/scenarios-render.ts`, `src/scenarios.ts` and the README. The labels are the approved ones.
2. **Continuity ignores watch-only keeper lines.** A step must carry on from the previous one: the same events first, then the same keeper transactions first, at a later time. Keeper lines that sent nothing (action `none`, for example the +660 "watching" line in `pending`) are not compared, because later fixtures in the `pending` storyline don't keep them.
3. **The opening `active` step in `announced-change` only has to come first in time.** The `pending` storyline's history doesn't start with the +500 heartbeat in `active`. Making it do so would mean rewriting fixtures 3–7, so they were left unchanged.

#### Not used in any scenario
- `active-snapshot` and `field-unreadable`: no approved scenario label covers them. A test records this, so adding either to a scenario later is a deliberate change.

#### Tests (`test/scenarios.test.ts`, 50 tests)
- The generated files match the committed ones byte for byte, and the loader serves the same scenarios in `SCENARIO_IDS` order.
- 11 kinds of malformed scenario are rejected, including a reworded label, an unknown fixture and a branch without `after`.
- **For each scenario:**
  - it is mock and PLANNED, with its label word for word;
  - it opens with `active` (MOCK banner label), and every later step and branch carries the scenario's label;
  - each step's time and tag match its fixture;
  - each step carries on from the previous one, and each branch carries on from the step it leaves;
  - no fixture appears twice;
  - "blocked" appears only inside "bounded, not blocked".
- **Content:**
  - the exact path of each scenario;
  - restore-before-swap never mentions F0;
  - in GALA, only the F7 tail carries the P23 tag;
  - the two `announced-change` branches leave after `pending`;
  - exactly `active-snapshot` and `field-unreadable` are unused.

#### Verification (from the repo root, 2026-12-05)
- `npm run gen:fixtures -w @breakwater/mock-chain`: wrote the 15 state files and the 4 scenario files.
- `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0).
- `npm test -w @breakwater/mock-chain`: 5 test files, **258 passed, 0 failed** (208 as after step 7, plus 50 scenario tests). Rerun after the README edit, with the same result.
- No mutation check was run for this step.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 9–10: the guard tests and the final exports.

### 2026-12-05 — Steps 9–10: guard tests, exports and README (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Scope:** steps 9 and 10 of the plan, the last two. With them, steps 1–10 of the mock-chain plan are done.

#### Instructions from D3 (task prompt)
- Guard tests for: `mock: true` everywhere, fake-pattern values, every event and error encoding against the ABI, cut fields masked, no F8 in core rows, triggers within `MVP_TRIGGERS`, `claimStatus` PLANNED, and no "blocked" in restore-before-swap labels except "bounded, not blocked".
- The `src/index.ts` exports.
- Finish `packages/mock-chain/README.md`: a table of every fixture with the UI state it serves, the log shapes marked PROPOSED, the ASSUMED behaviours with the rule each relies on, and the demo-values note.

#### What the AI generated
- `test/guards.test.ts`, with 119 tests. It reads all 19 JSON files under `fixtures/` (15 states, 4 scenarios) **straight from disk, not through the loaders**, so a file used directly (for example in Figma) is held to the same rules. It checks:
  - `"mock": true` in every file, and only PLANNED claims (no "TESTED" or "DEMONSTRATED" anywhere);
  - every hex value is a fake pattern or `bytes32(0)`, except the two F7 quarantine words (`bytes32(cap)`, `bytes32(minted)`), which are allowed only at that exact path on a `Quarantined` event for field 7;
  - every event and swap error encodes against the ABI (viem `encodeEventTopics`, `encodeAbiParameters`, `encodeErrorResult`);
  - cut fields (F3, F5, F6, T1–T3) are masked with zero hashes, there is no F8 or F9 row, and the core rows are exactly F1, F2, F4 and F7;
  - LP-agent triggers are within `MVP_TRIGGERS` (or `null`);
  - "blocked" appears only as "bounded, not blocked", in every string of every file. A separate check confirms the two restore-before-swap files (`scenarios/restore-before-swap.json`, `states/restore-bounded.json`) use that phrase.
- `src/index.ts`:
  - **exports:** the loaders (`STATE_FIXTURES`, `getStateFixture`, `parseFixture`, `SCENARIOS`, `getScenario`, `parseScenario`, `FixtureFormatError`), the generated ABI, the fake-value helpers, the labels and tags, the id and enum lists, and every type;
  - **not exported:** the generator scripts.
- `test/index.test.ts`, with 3 tests:
  - pins the exact list of runtime exports;
  - checks that they are the same objects as the loaders' (all 15 fixtures, all 4 scenarios);
  - type-checks the main exported types.
- `README.md`, finished:
  - a short usage example;
  - a table of all 15 fixtures with their board state, the UI state each one serves and its snapshot time;
  - a PROPOSED section: both log shapes field by field (`KeeperLogLine`, `LpAgentLogLine`), the trigger notes, the scenario format, and all AI-worded titles, captions and keeper reasons;
  - the hook rules the fixtures follow;
  - an ASSUMED table of 13 behaviours, each with the rule it relies on and the fixtures it affects;
  - a list of what each test file covers;
  - the demo-values section, kept. **One sentence added that was not asked for:** the §4 values are for Sepolia and local chains only, because the hook's V13 minimums elsewhere are T ≥ 3600 s and P ≥ 600 s (checked in `BreakwaterHook._floorsOk`).

#### Deliberate-break check
- `fixtures/states/restore-bounded.json` was broken on purpose in three places: `"mock": false`, an `F3` row renamed `F8`, and "bounded, not blocked" changed to a bare "blocked".
- Running `test/guards.test.ts` alone: **4 failed, 115 passed (119)**. These are exactly the expected guards: mock and PLANNED; "blocked" wording; cut fields, no F8 and core rows; the restore-before-swap labels.
- `npm run gen:fixtures -w @breakwater/mock-chain` then restored the file. The full runs below passed afterwards, including the byte-identical generator test.

#### Verification (from the repo root, 2026-12-05)
- `npm run typecheck -w @breakwater/mock-chain`: no errors (exit 0).
- `npm test -w @breakwater/mock-chain`: 7 test files, **380 passed, 0 failed** (258 after step 8, plus 119 guard tests and 3 export tests). Exit 0.
- `npm test -w @breakwater/fingerprint`: 8 test files, **463 passed, 0 failed** (exit 0), the same count as before the mock-chain work.
- No network calls, no dependency changes and no git operations.

#### Not done by the AI
- No team approval claimed. The log shapes, the scenario format, the `unverifiableDiff` mapping and every AI-worded string remain PROPOSED. The ASSUMED behaviours remain open, including the quarantine heartbeat-lapse question with jan.

### 2026-12-05 — Sepolia run, Phase 2: deploy the replay contracts, hooks and twin pools (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/sepolia-phase2-evidence`. jan typed the keystore password himself for every [SEND]; the AI ran only read-only commands and dry runs.
- **Incident (repeated command):** the hook send (2.3) was meant to be typed with a leading `!`; in jan's own terminal that line printed nothing and did not run. A previously typed `DeployReplays ... --broadcast --slow --start-fresh` command was then run instead, so DeployReplays ran a SECOND time (11 more transactions, 33,485,667 gas, about 0.000018 ETH) and overwrote `docs/evidence/m4-sepolia/2.1-deploy-replays.txt` and `contracts/deployments/11155111.json`. No hook was sent by that command. The first set is ORPHANED: deployed by mistake by a repeated command, not used by any later step; its addresses, 11 transaction hashes and gasUsed are in `docs/evidence/m4-sepolia/2.1-orphaned-first-set.md`. The AI found out only from the pasted terminal text and a read-only check. Decision by jan: continue with the SECOND set; the salt mined for the first set's token was discarded and mined again.
- **Later in the same run (Phase 3, read-only):** N1 was run as `eth_call` against Sepolia itself (no anvil fork, no `mined_trial`, no transaction): `docs/evidence/m4-sepolia/3-n1-DOT.txt` and `3-n1-GALA.txt`, labelled MEASURED (eth_call on Sepolia, not mined). The sheet's `decode_ok` stopped at first with `no-custom-error` because this cast/node prints the revert as a decoded `WrappedError(...)` text; the revert itself was the expected one. The helper was changed to read the revert data from the node error's `data:` field (all other checks unchanged) and the change is written at the top of both files. Results: DOT G_min 1,051,007, L 2,102,014; GALA G_min 332,402, L 832,402. The deployer nonce stayed at 36. Separately, a helper of mine once printed the full RPC URL (with its key) into a tool output because stderr was not redacted; no saved file contains it; rotate the key.

### 2026-12-05 — Task C, steps 1–2: `tools/bw-cli` scaffold and argument parsing (D3; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Branch `d3/bw-cli`. No git commands were run.
- **Scope (approved by jan):** a trimmed `bw` CLI. Only `bw fingerprint --from-fields` (offline) and `bw publish --name --from-fields --dry-run`. Out of scope: grant-role, mine-hook, deploy-hook, any network call and any key. This session covers build steps 1–2 only: the scaffold and argument parsing.
- **Decisions by D3:**
  - the input file is `{spec, raw, hook?, poolId?, policyHints?}` (`FieldsRecordInput`);
  - `fingerprint` prints a non-MVP spec with a warning on stderr and exits 0, while `publish --dry-run` refuses it;
  - the dry run prints the call shape only, with no calldata;
  - publish refuses SNAPSHOT (V8);
  - the name must be exactly 3 labels, normalised, ending in `.eth` (C6).
- **What the AI generated:**
  - `tools/bw-cli/package.json`, `tsconfig.json` (a copy of fingerprint's strict settings) and `vitest.config.ts`;
  - `src/main.ts`: `parseCommand` uses `node:util` `parseArgs` (strict, no positionals, a repeated option is an error). `main` returns exit codes 0 ok, 1 refused, 2 usage. Usage errors never echo an argv value, and `src/` never reads `process.env`. The `fingerprint` and `publish` commands are stubs ("not implemented yet", exit 1) until steps 3–5;
  - `test/cli.test.ts`, written first; it failed 37 of 38 against an empty stub before `main.ts` was written.
- **Dependencies:** no new package. Exact pins reuse versions already in the repo: `@breakwater/fingerprint` 0.1.0, `tsx` 4.23.15, `viem` 2.58.4; dev: `typescript` 5.9.3, `vitest` 4.1.12, `@types/node` 24.19.4.
  - `npm install --ignore-scripts` (approved by D3) added only the workspace link.
  - The `package-lock.json` diff:
    - adds `node_modules/@breakwater/bw-cli` and `tools/bw-cli`;
    - drops `"dev": true` from `tsx`, `esbuild`, `fsevents` and the `@esbuild/*` platform packages, because `tsx` is now a runtime dependency (for the planned `bin/bw.mjs` shim);
    - changes no version, `resolved` or integrity value.
  - npm reported "2 high severity vulnerabilities". These were not investigated and `npm audit fix` was not run.
- **Reported to jan (not fixed, jan's package):** `packages/fingerprint` lists `ajv` under `devDependencies`, but `src/canonical.ts` imports it at runtime. It works today only because the workspace hoists it.
- **Verification (2026-12-05):**
  - `npm run typecheck -w @breakwater/bw-cli`: exit 0;
  - `npm test -w @breakwater/bw-cli`: 1 file, **38 passed**;
  - root `npm test`: fingerprint 463 passed, mock-chain 172 passed, bw-cli 38 passed, exit 0;
  - `bash scripts/check-secrets.sh`: clean.
- **Found while testing:** the secrets gate bans the literal private-key flag anywhere in the repo, test files included. The first version of `cli.test.ts` used it as an unknown-option example, and the gate failed. The test now uses `--key` and `--signer-key=` instead; the gate was not weakened. The same applies to step 6: its sentinel test must not use that flag literal, nor a seed-phrase object key named after it (gate line 30).
- **Not covered yet:** steps 3–7 (fingerprint against the vectors, publish dry-run, the sentinel/no-secrets test, `bin/bw.mjs`, README). `bin/bw.mjs` is declared in `package.json` but does not exist yet.

### 2026-12-05 — Task C, steps 3–4: `bw fingerprint` (D3; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Branch `d3/bw-cli`. No git commands were run.
- **Scope:** build steps 3–4 of the Task C plan: step 3 the MVP vectors, step 4 all 15 vectors, the non-MVP warning and diagnostics. `bw publish` is still a stub.
- **What the AI generated:**
  - `test/fingerprint.test.ts`, written first. The 3 MVP-deployable vectors failed against the stub (3 failed, 39 passed) before `fingerprint` was implemented. Tests for all 15 vectors, the non-MVP warning, C-F4, the self-check, a schema-invalid record and invalid input followed;
  - `test/diagnostics.test.ts`;
  - `src/input.ts`: reads `--from-fields` and checks the shape `{spec, raw, hook?, poolId?, policyHints?}`. Errors never contain the file path or a value from the file; a read error shows only the errno code;
  - `src/fingerprint.ts`: `computeFingerprint` and `renderFingerprint`, using only `@breakwater/fingerprint`:
    - `computeExpected` gives the hashes and the 204-character manifest;
    - `buildFieldsRecord` + `canonicalFieldsJson` give the `fields` record, self-checked with `verifyFields(fields, manifest)`;
    - `validateSpec`, `isMvpDeployable` and `checkCF4` give the warnings;
  - `src/diagnostics.ts`: value-free messages. `describeError` rebuilds the encoder's messages, which quote the bad value, from fixed text, and cuts off any path segment that is not a known key name. `mvpReasons`, `cf4Reasons`, `safePointer` (schema errors) and `verifyReason` (self-check mismatches) also never echo a value;
  - `src/io.ts`: `EXIT` and `Io`, moved out of `main.ts`, which still re-exports them.
- **Behaviour:**
  - exit 1 only when encoding throws (malformed input);
  - a spec that is not MVP-deployable or fails a validity rule, and a C-F4 mismatch, are stderr warnings with exit 0 (confirmed by D3; they match the plan). `boundaries-max-widths` fails V14 and is still fingerprinted;
  - a schema-invalid `fields` record is left out of stdout and becomes a stderr warning (per the plan).
- **Decisions by the AI, approved by D3:**
  - **output format:** stdout is one line of canonical JSON, `{F0..F6, T1..T3, fields, manifest, specHash, swapHash, tripHash}`, not the plan's `key: value` lines. F0…T3 are labelled from `FIELD_KEYS`/`FIELDS`, and `fields` holds the record's canonical JSON text as a string;
  - **self-check failure:** a failed `verifyFields` is a value-free stderr warning with exit 0; the plan does not say what happens then. Of the 15 vectors, only `boundaries-max-widths` (V14) fails it;
  - **extra files:** `io.ts` and `diagnostics.ts` are not in the plan's file list, and `input.ts` checks more than the plan's key allow-list (`hook`, `poolId` and the shape of `policyHints`).
- **Found while testing:** `mvp-ankr-unsorted-inputs` has the same hashes as `mvp-ankr-u2-minters`, but its `fields` text differs, because raw arrays are published in the order given. The twin test compares everything except `fields`.
- **Dependencies:** none added; no `npm install` was run.
- **Verification (2026-12-05):**
  - `npm run typecheck -w @breakwater/bw-cli`: exit 0;
  - `npm test -w @breakwater/bw-cli`: 3 files, **138 passed**;
  - root `npm test`: fingerprint 463 passed, mock-chain 172 passed, bw-cli 138 passed, exit 0;
  - `bash scripts/check-secrets.sh`: clean;
  - mutation checks, each restored and confirmed byte-identical:
    - `describeError` passing the encoder's message through unchanged: 11 tests failed (run on the step-4 suite of 122 tests);
    - the self-check disabled: 2 failed;
    - `fields` never printed: 32 failed.
- **Not covered yet:** steps 5–7 (publish dry-run, the sentinel/no-secrets test, `bin/bw.mjs`, README). `bin/bw.mjs` is declared in `package.json` but does not exist yet.

### 2026-12-05 — Task C, step 5: `bw publish --dry-run` (D3; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Branch `d3/bw-cli`. No git commands were run.
- **Scope:** build step 5 of the Task C plan only. Steps 6–7 are not done.
- **What the AI generated:**
  - `test/publish.test.ts`, written first; it failed against the stub (24 failed, 138 passed) before `publish.ts` was written;
  - `src/publish.ts`:
    - `nameReasons`, `planPublish(name, fp)`, `renderPlan` and `runPublish`;
    - it reuses `computeFingerprint`, `describeError` (from `diagnostics.ts`), `readFieldsInput`, `MANIFEST_KEY` from fingerprint, and `namehash`/`normalize` from `viem/ens`;
    - `FIELDS_KEY = "breakwater.fields"` is defined locally;
  - `src/fingerprint.ts`: `Fingerprint` gains `spec` (the parsed spec), so that `planPublish(name, fp)` can check `mode` and `ensNode`;
  - `src/main.ts`: `publish` now goes to `runPublish`.
- **Behaviour (per the plan):**
  - without `--dry-run`: exit 1 with `bw publish: live publish not enabled in this build (use --dry-run)`. The file is not read and the name is not checked;
  - a dry run that passes prints:
    - `DRY RUN: nothing sent`, then `name:`, `node:` and `target: resolver of <name> (looked up at live publish)`;
    - then exactly 2 calls: `setText(node, "breakwater.fields", …)` first and `setText(node, "breakwater.manifest", …)` second. The values are identical to `bw fingerprint`'s `fields` and `manifest`;
    - no calldata (D3 decision, plan flag 1);
  - refusals (exit 1, one line per reason on stderr):
    - the name is not normalized (`normalize(name) !== name`, or `normalize` throws), or does not have exactly 3 labels ending in `.eth`;
    - SNAPSHOT mode;
    - each reason the spec is not MVP-deployable;
    - C-F4;
    - a failed `verifyFields` self-check;
    - `namehash(name) !== spec.ensNode`.
  - No refusal ever contains the name, the file path or a value from the file.
- **Decisions by the AI, approved by D3:**
  - all refusal reasons are listed, in a fixed order, not only the first;
  - a schema-invalid `fields` record is also refused; it is not in the plan's list, but there would be no record text to publish;
  - the namehash check runs only when the name passed the name rule and the spec is not SNAPSHOT;
  - the name is printed only in a plan that passed, after the name rule and the namehash match;
  - call values are printed as JSON string literals, so each call stays on one line.
- **Found while testing:** my first expected-reasons list for `boundaries-max-widths` was incomplete. That vector also fails 5 other MVP conditions (`maxDropTicks`, `bandWindow`, `baseFeePips`, `reopenFeeStartPips`, `reopenDecaySecs`). The test was corrected; the code was not changed.
- **Dependencies:** none added; no `npm install` was run. `viem/ens` comes from the already-pinned `viem` 2.58.4.
- **Verification (2026-12-05):**
  - `npm run typecheck -w @breakwater/bw-cli`: exit 0;
  - `npm test -w @breakwater/bw-cli`: 4 files, **162 passed**;
  - root `npm test`: fingerprint 463 passed, mock-chain 172 passed, bw-cli 162 passed, exit 0;
  - `bash scripts/check-secrets.sh`: clean;
  - mutation checks on `publish.ts`, each restored and confirmed byte-identical:
    - the manifest call placed before the fields call: 1 test failed;
    - the namehash check removed: 2 failed;
    - the file read before the live refusal: 2 failed.
- **Not covered yet:** steps 6–7 (the sentinel/no-secrets test, `bin/bw.mjs`, README, the manual smoke run). `bin/bw.mjs` is declared in `package.json` but does not exist yet.

### 2026-12-05 — Task C, steps 6–7: no-secrets test, `bin/bw.mjs`, README and smoke run (D3; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Branch `d3/bw-cli`. No git commands were run.
- **Scope:** build steps 6–7 of the Task C plan. This completes the trimmed scope (`bw fingerprint`, `bw publish --dry-run`).
- **What the AI generated:**
  - `test/no-secrets.test.ts` (41 tests):
    - a non-hex sentinel (`bw-sentinel-not-a-key-zq9`) is set in `KEEPER_PK`, `LP_AGENT_PK`, `ISSUER_PK`, `PRIVATE_KEY` and `ETH_PRIVATE_KEY` (no mnemonic variable, on D3's instruction);
    - 15 command paths: help, a usage error, fingerprint ok / not-MVP warning / bad JSON / missing file named with the sentinel, publish dry-run ok / refused (not MVP) / refused (sentinel in `--name`), publish live, the private-key flag (spaced and `=`), `--key`, `--signer-key=`, and the sentinel as the command;
    - each path runs in-process and as a child process (`node --import tsx src/main.ts`, environment inherited). The sentinel must appear on neither stdout nor stderr, the exit code must match, and the child's output must equal the in-process output;
    - positive controls: the sentinel is present in-process and in a child's environment, and a child that echoes argv does show it;
    - a static check that no file in `src/` reads the environment (`process.env`, `process["env"]`, destructuring `env` from `process`, a `node:process` import, `import.meta.env`, `dotenv`), with a self-test that each pattern catches its form;
    - kept clear of `scripts/check-secrets.sh`: the private-key flag is assembled at runtime, variable names appear only as list entries (never `NAME=value`), and there is no mnemonic-style key;
  - `bin/bw.mjs`: registers `tsx` (`tsx/esm/api`), imports `src/main.ts` and calls its exported `run()`. The plan's bare `import()` would not have run anything: `main.ts` only runs itself when it is the entry script, and under the shim the entry script is `bw.mjs`;
  - `tools/bw-cli/README.md`: usage, the input file, both commands, the refusal list, exit codes (0 / 1 / 2), and "no keys, no network".
- **Other change:** `src/main.ts` header comment reworded from "never reads `process.env`" to "never reads the environment", so the static check can scan comments too. Code unchanged.
- **Red / green:** the arg-error sanitising already existed, so the new test passed first time (after fixing one control of my own: Node read `--…` arguments after `-e` as its own options, so a `--` separator was added). To show it can fail, two temporary mutations, an argv echo in the parse-error message and a `process.env` read in `src/io.ts`, made 9 tests fail: paths 10–13 in-process and as child processes, plus the static check. Both were reverted.
- **Verification (2026-12-05):**
  - `npm run typecheck -w @breakwater/bw-cli`: exit 0;
  - `npm test -w @breakwater/bw-cli`: 5 files, **203 passed** (was 162);
  - root `npm test`: fingerprint 463 passed, mock-chain 380 passed, bw-cli 203 passed, exit 0;
  - `bash scripts/check-secrets.sh`: clean;
  - smoke run with `node tools/bw-cli/bin/bw.mjs` on a case-1 input (`all-masked-accesscontrol-u0`, written to the session scratchpad):
    - `fingerprint`: exit 0, one JSON line; `manifest` `bw1:0x712c…7da6:0x64aa…4dbf:0x15c3…c9de`;
    - `publish --name plain.issuer.eth --dry-run`: exit 0, `DRY RUN: nothing sent`, node `0xa14e…14bb`, call 1 `breakwater.fields`, call 2 `breakwater.manifest`;
    - `publish` without `--dry-run`: exit 1, `bw publish: live publish not enabled in this build (use --dry-run)`.
- **Not covered:** `npx -w @breakwater/bw-cli bw …` (the plan's smoke command) was not run. `node_modules/.bin/bw` is not linked, because `bin/bw.mjs` did not exist at the last `npm install`; linking it needs another `npm install`, which was not run. No compiled build. No network calls, and no dependencies added.

### 2026-12-05 — Sepolia run, Phase 4: the four attacks (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/sepolia-phase4-evidence`, started in `~/Desktop/bw-sepolia` (the earlier wrong-folder session was not used). jan typed the keystore password himself for every signing step (`cast mktx` twice, the two hookless `forge script --broadcast` runs) and ran each `cast publish` himself; the AI ran only read-only commands, dry runs and offline decodes, and never retried or repeated a signing command.
- **What the AI did:** B0 pre-attack state (`4.0`: nonce 36, balances, reserves via `extsload` and a Python port of TickMath/SqrtPriceMath written in the scratchpad, hook status); fee and balance preflight and `PrintAttackTx` for each protected attack; checked each signed file offline with `cast decode-tx` (nonce, chain id, gas, fees) before telling jan to publish; fetched receipts; decoded each revert with an `eth_call` at receipt block - 1; dry-ran each hookless drain before jan's real run; read the state after each; wrote the evidence files and this log.
- **Results (all from receipts):** DOT protected reverted with ControlDrift field 1 (block 12275839, gasUsed 264203); GALA protected reverted with VelocityExceeded (block 12275909, gasUsed 133407); DOT hookless drained 949895586242 raw mUSD = 9621 bps (block 12275930); GALA hookless drained 89506265119 raw mUSD = 906 bps (block 12275950). Both drains equal the local numbers. The four fees equal the burner's balance decrease. Hashes and links: `docs/evidence/m4-sepolia/phase4-summary.md`.
- **Deviations / honest limits:** no fork rehearsal (4.3) because N1 was `eth_call` on Sepolia; 4.5 is inside the 4.4 files; the forge tee outputs of 4.6 and 4.7 contain no transaction hash, so the hashes were taken from the git-ignored broadcast json and confirmed with `cast receipt`; the reserve reads are my own computation (rounded up) and differ by 1 raw unit from the script's round-down lines; the block-1 decode is a state decode, not a trace of the mined transaction. No unexpected result occurred, so nothing was stopped.
- **Hygiene:** no helper printed the RPC URL (helper output was redacted); every saved file was grepped for the RPC URL (0). The RPC key still appeared once in a Phase 2 tool output; rotate it. Not committed: `contracts/broadcast/`, `cache-script`, `signed-*.hex`.

### 2026-12-05 — Sepolia claims in the docs, and a catch-up record of the Sepolia run (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/docs-sepolia-claims`, cut from `origin/main` after the Phase 4 PR was merged. Docs only.
- **What the AI generated:** the sections "Sepolia runs (shared facts)", "ReplayDOT (Sepolia)", "ReplayGALA (Sepolia)" and "Sepolia: totals" in `docs/replays.md`; a rewritten claims table in `README.md` (each claim linked to a test name or a transaction hash, with its label), corrected stale README text (the intro, five Build status rows) and new Known limits bullets; sections (e) Sepolia observations and (f) decisions in `docs/gas-report.md`. Every number comes from `docs/evidence/m4-sepolia/phase2-summary.md`, `phase4-summary.md`, `3-n1-*.txt` and `4.4-protected-DOT.txt`, or is arithmetic on them (the gas-per-byte ratios).
- **Decisions recorded as Jan's (from his brief; he edits or removes any he disagrees with):** P18 and P19 are not adopted and the hook stays frozen; F7 limits are documented as "bounded, not blocked"; HK-3 is accepted and documented as a known limit; the stale "more than 8 role members" comment in `IBreakwaterHook.sol` is a known stale comment and was not changed.
- **Catch-up record of the Sepolia run (details in `docs/evidence/m4-sepolia/phase2-summary.md` sections 5 to 7):**
  - **Delegated-account failure.** The first signer (`0xF181E84FD8273f6fd8bb9C32a67497cfCCdCa039`) had an EIP-7702 delegation. `DeployReplays` failed after two mined transactions (MockUSD and ReplayDOT, 13,519,623 gas) with "in-flight transaction limit reached for delegated accounts". The run moved to a fresh keystore account with no code (`cast code` printed `0x`); the old keystore was renamed `breakwater-sepolia-old`.
  - **Repeated command, second contract set.** A previously typed `DeployReplays ... --start-fresh` command ran instead of the intended hook send, so all six replay contracts were deployed a second time (11 transactions, 33,485,667 gas). That set is orphaned (`2.1-orphaned-first-set.md`); the current set is the one in `contracts/deployments/11155111.json`. The salt mined for the first set's token was discarded and mined again.
  - **Another repeated command.** The twin-pool command for DOT (2.4) was run three times: the first run mined and the two repeats reverted in simulation with `PoolAlreadyInitialized()` and sent nothing. The first run's console output was overwritten, so `2.4-twin-pools-dot.txt` was rebuilt from the broadcast json, `cast receipt` and a state read, and says so.
  - **RPC key exposure.** The RPC key appeared once in a tool output in the chat (an error text printed by `cast`). No saved file contains it. The key should be rotated.
- **What the AI ran and saw:** read-only. It read the evidence files and the test sources, and confirmed in the saved raw runs that every cited test name passed (`docs/evidence/m3/deploy-v2-pending.txt`, 121 passed; `deploy-v2-m3.txt`, 56; `deploy-v2-integration.txt`, 16; `deploy-v2-default.txt`, 53). It ran no Sepolia call, no signing and no forge or cast against any network.
- **Not covered:** the Etherscan links were copied from `phase4-summary.md` and not opened. The README Layout and Setup sections still describe the M1 state (for example "EXPECTED to fail until M3/M4") and were not rewritten. The per-byte ratios are whole-transaction arithmetic and do not isolate the code-deposit charge. Nothing here was run again after the evidence was written.

### 2026-12-05 — README Layout/Setup cleanup and three CI jobs (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d1/readme-ci-cleanup`, cut from `origin/main` (`a46599c`). Docs and CI only.
- **What the AI generated:** a rewritten README "Layout" and "Setup" (all five Foundry profiles with their commands and the real counts, the `script/`, `config/` and `deployments/` folders, the deploy runbook, the TypeScript packages; the M1-era "EXPECTED to fail until M3/M4" and "expected red" lines are gone); three new jobs in `.github/workflows/ci.yml`: `contracts-script` (`FOUNDRY_PROFILE=script forge build`), `contracts-m3` and `contracts-integration` (`forge test` in those profiles), each with the same checkout, `foundry-toolchain` v1.9.0 and `vendor-deps.sh` steps as the existing jobs.
- **What Jan decided:** the CI edit is approved; the existing jobs and their names stay unchanged; the claims table and Known limits are not touched.
- **What the AI ran and saw (raw output in `docs/evidence/m3/readme-ci-cleanup-verify.txt`, forge 1.9.0):** `forge build` exit 0; default 53, pending 121, m3 56, integration 16, all passed; `FOUNDRY_PROFILE=script forge build` exit 0; `check-secrets.sh` clean and its self-test caught 9 of 9; the workflow parses (Ruby Psych), and the four existing jobs are identical to `origin/main`; `git diff origin/main --stat -- contracts/src contracts/test docs/interfaces.md` is empty. The first YAML parse failed on a `": "` inside the new m3 job name; the colons in the two new names were replaced and it parsed.
- **Not covered:** the new CI jobs have not run on GitHub yet. The existing `contracts-pending` job keeps its stale name ("tests expected red") and `continue-on-error`, and the workflow's header comment still says "local file only at M1": both were left as they were, as instructed. The TypeScript commands in Setup were taken from the package files and not re-run here.

### 2026-12-05 — D1 approval recorded and a Next steps section (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5), no sub-agents. Branch `d1/docs-final-d1-future-work`, cut from an up-to-date `main`. Docs only.
- **What the AI did:** in `docs/interfaces.md`, set the D1 row of the approval table to `approved (2026-12-05)` in the same format as D3, on Jan's instruction; D2 and D4 stay `pending` and the status stays PROPOSED. In `README.md`, added a short "Next steps" section directly below the "Not done" list (left unchanged), with six items, each written as not built yet and carrying no TESTED, MEASURED or DEMONSTRATED label; and changed the Build status phrase "awaiting D1–D4 approval" to "awaiting D2 and D4 approval" (D3 was already approved, D1 now is). No other line was changed.
- **Not touched:** `contracts/src`, `contracts/test`, `.github`, `contracts/broadcast`, and the untracked folder `docs/evidence/m4-sepolia/2.1-failed-broadcast-folder/` (not read, not staged, on Jan's instruction).
- **Not covered:** nothing was built or run; no test was run for this change.

### 2026-12-05 — ajv moved to dependencies (D3; Claude Opus 5.5)
- Moved ajv to dependencies in packages/fingerprint at jan's request; no version change.

### 2026-12-05 — Sepolia claims checked against the chain, demo script, Q&A and Uniswap feedback (D1; Claude Sonnet 5.5)

- **Tool:** Claude Code (Claude Sonnet 5.5). One sub-agent (`web-fetch`, one page read) to read the Uniswap v4 deployments page; no other sub-agents. Branch `d1/docs-sepolia-verify-demo-feedback`, cut from `main`. Docs and a read-only script only; no contract, test, CI or broadcast file was touched.
- **What the AI generated:** `docs/evidence/m5-verify/verify_sepolia.py` (a read-only checker: receipts, transactions, balances, code, storage reads, `eth_call` replays; it signs nothing and never prints the RPC URL) and its saved output; `docs/sepolia-verification.md`; `docs/demo-script.md` (script and judge Q&A); `FEEDBACK.md` (Uniswap developer feedback); one precision bullet in `docs/gas-report.md` (e); this entry.
- **What the AI ran and saw:** the script, 200 checks, 200 PASS, 0 FAIL (two early FAILs were mistakes in the AI's own checks, an over-strict rounding assertion and a wrong error signature, and were fixed in the script, not hidden: the docs were right). The four Foundry profiles re-run offline: 53, 121, 56, 16 passed, equal to the README. The m3 run rewrote `docs/evidence/m3/hook-stage2-invariant-coverage.txt`; it was restored with `git checkout --`.
- **New measurement, not a doc claim:** the two hooks were read today, read-only (state ACTIVE; DOT live hash differs from the stored one; GALA equal). No `poke` or `reopen` was sent, so the README "Not done" and "Next steps" lines were left unchanged.
- **Not covered:** the Etherscan pages were not opened; the PoolManager address was confirmed against the Uniswap deployments page only through a search result and a summarising fetch (the Sepolia section was not in the verbatim text), so a human should read that page; the 0.1 ETH funding step is arithmetic and assumes no other balance changes; the revert decodes are `eth_call` replays at block - 1, not traces; `FEEDBACK.md` items are observations from this repo's own evidence, the suggestions in it are opinions, and the file name is the AI's choice (rename it if the track brief names another).
- **Hygiene:** the RPC URL was read from `SEPOLIA_RPC_URL` only inside the script process; the output and the new files were grepped for it (0 matches). The untracked folder `docs/evidence/m4-sepolia/2.1-failed-broadcast-folder/` was not read, moved or staged.

## 2026-12-05 — Task D (D3): keeper (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents.
- **Planning and prompts:** the task and its prompts were drafted with Claude (claude.ai chat), then reviewed by me before running them in Claude Code. A read-only planning pass in Claude Code (`BreakwaterHook.sol`, `IBreakwaterHook.sol`, `docs/interfaces.md` §10–§11, pending README A-H3–A-H16, `docs/sepolia-run-sheet.md`, `packages/fingerprint/src/read.ts`, `packages/mock-chain` `KeeperLogLine`) produced the plan, which I approved as written, including its choices. I checked every result myself.
- **Scope:** build steps 1–2 only: the `agents/keeper` (now packages/keeper, moved by jan in PR #30) scaffold, and the pure policy `decide(snapshot, now)` with its table tests. No chain reads, sending, CLI or e2e yet.

### Findings from the planning pass (reported, nothing changed)
- `trip()` is not in `BreakwaterHook`. It exists only in `IBreakwaterHookVariants.sol` (P3, cut), and the trip tier is a constant in the MVP. The keeper never emits `trip`.
- The hook differs from §11 F7 item 5: a `poke()` at or after `quarantinedAt + Q` moves the pool to EXIT_ONLY ("stays QUARANTINED" in the doc).
- `status()` has no `quarantineField` (Q3 still open), and T/P/Q/G and the token have no getters, so the keeper takes the full spec and checks it against `specHash()`.
- A matured promotion that ENS does not confirm makes `poke()` return silently; the keeper uses a repeat guard so it doesn't send it on every block.
- The Sepolia hookless drains changed the shared tokens. DOT's live hash already differs from the active one (read-only check in the entry above), so a live keeper poke would quarantine the DOT pool, and in SNAPSHOT it becomes EXIT_ONLY after Q. GALA's live hash is equal, but its supply grew, so a poke's F7 observation may quarantine it. Running the keeper live on Sepolia is a decision for jan.

### Human decisions
1. Keeper policy (2026-12-04, see above): poke normally even when live == an immature pending change (A-H4).
2. Plan approved as written, with these choices:
   - the live hash comes from `hook.liveSwapHash()`;
   - the F7 supply watch is on by default;
   - the keeper pokes at Q to reach EXIT_ONLY;
   - MANAGED gets a discovery poke every P;
   - the e2e signs with an unlocked anvil account.
3. Dry-run is the default; live sending needs `KEEPER_PK` from the environment and `--yes-live`.

### What the AI generated
- `agents/keeper/package.json` (now packages/keeper, moved by jan in PR #30) (`@breakwater/keeper`, same pins as the other packages: viem 2.58.4, tsx 4.23.15, typescript 5.9.3, vitest 4.1.12, @types/node 24.19.4, plus `@breakwater/fingerprint` and `@breakwater/mock-chain` 0.1.0), and `tsconfig.json` and `vitest.config.ts` copied from bw-cli.
- `src/types.ts`: `Snapshot`, `Decision`, `Timings`, `Margins`, `LastSent`, `RuleId`.
- `src/decide.ts`: rules G1–G2, Q1–Q6 and D1–D8 in precedence order, plus a repeat guard (D3 for a frozen promotion, R0 otherwise) keyed on every hook value a poke or reopen changes.
- `src/index.ts`, and `test/decide.test.ts` (61 tests): every rule, every listed boundary, coverage of all rule IDs, purity, and never `trip`.

### Install
- `npm install --ignore-scripts` at the repo root, run after explicit approval; exit 0. `package-lock.json`: 19 lines added (the `agents/keeper` entry (now packages/keeper, moved by jan in PR #30) and its link), nothing else. npm reported 2 high-severity vulnerabilities (the same as before); not changed.

### Verification (from the repo root, 2026-12-05)
- `npm run typecheck -w @breakwater/keeper`: no errors (exit 0). The first run failed with TS6133 (an unused `deadlineMargin`), which was fixed.
  - That fix removed only an unused duplicate destructure in `proposed()`. Rule Q3 still applies the margin through its input: `reopenBlocker()` blocks reopen when `now + s.margins.deadlineMargin >= quarantinedAt + Q` (`src/decide.ts:118`).
  - The boundary is tested in `test/decide.test.ts:94–95`. With deadline 1720 and margin 24, reopen is sent at now = 1695 and blocked at now = 1696 ("reopen window closing").
  - Confirmed by a mutation: dropping the margin (`now >= deadline`) failed exactly the 1696 test. The line was restored and checked.
- `npm test -w @breakwater/keeper`: 1 test file, **61 passed, 0 failed**.
- Root `npm test`: fingerprint 463, mock-chain 380, bw-cli 203, keeper 61, all passed.
- `bash scripts/check-secrets.sh`: clean.
- Mutation check: changing the D2 maturity check from `>=` to `>` failed exactly one test ("D2 exact maturity"). The line was restored and the tests pass again.
- All checks were re-run after both mutation checks, with the same results.
- No network calls other than `npm install`, and no git operations.

### Not covered yet
- Steps 3–11: spend guard, log writer, spec loading, snapshot reads, sender, poll loop, CLI, the anvil e2e test and the README.

### Not done by the AI
- No keys, deployments or transactions. No git operations. No new third-party dependencies. No team approval claimed.

### 2026-12-05 — Steps 3–5: spend guard, log writer, spec input (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Planning and prompts as above (claude.ai chat, reviewed by me). The AI re-read the approved plan before starting.
- **Scope:** build steps 3–5 only. No chain reads (other than the mocked client), sending, loop, CLI or e2e yet.

#### What the AI generated
- `src/guard.ts`: the pure spend guard. Four limits, checked in this order: gas per tx, txs in the last hour (rolling, block time; a send exactly 3600 s old has left the window), run total (spent + estimate × maxFeePerGas), and balance floor (balance − worst case). Each block reason is `spend guard: <limit> (…)`. `recordSend` and `recordReceipt` (gasUsed × effectiveGasPrice) return new state.
- `src/log.ts`: the JSON-lines writer of `KeeperLogLine` `{ts, block, state, action, reason, txHash}`, keys in that order.
  - Each line is rebuilt from those six fields only.
  - Registered secrets (with or without `0x`, any case) are replaced by `[redacted]`.
  - Newlines become spaces, and reasons are cut at 500 characters.
  - It refuses `trip`, unknown states, malformed tx hashes, and a tx hash on a `none` line.
- `src/spec.ts`: `parseKeeperSpec` / `loadSpecFile` (bare spec or `{spec, _comment}`; values checked by `parseSpec` from `@breakwater/fingerprint`; returns token, mode, T/P/Q/G and `specHash`) and `verifySpecOnChain` (`hook.specHash()` and `hook.mode()` must match). A config file that still has `variants` is refused: variants must be applied, never skipped.
- `test/guard.test.ts` (14), `test/log.test.ts` (18), `test/spec.test.ts` (27), and `test/fixtures/dot-noepoch.filled.json`: `dot.json` with `variants.noEpoch` applied and FAKE filled values. A test checks the derivation.
- `src/index.ts`: exports the new modules.

#### Human decisions (approved by D3)
1. Guard defaults beyond the plan's 30 tx/hour and 600k gas: 0.05 ETH per run and a 0.005 ETH balance floor (testnet-sized).
2. Redaction catches a registered secret only whole. A fragment of a key would not be caught, so the main protection stays that the key never reaches the logger.
3. `verifySpecOnChain` also checks `hook.mode()`, not only `specHash()`.

#### Verification (from the repo root, 2026-12-05)
- `npm run typecheck -w @breakwater/keeper`: no errors (exit 0).
- `npm test -w @breakwater/keeper`: 4 test files, **120 passed, 0 failed** (decide 61, guard 14, log 18, spec 27).
- The first test run had 2 mistakes in the AI's own tests, fixed in the tests (the code was right):
  - a guard test expected a block at exactly the run limit, which is allowed; it now checks both the limit and one wei over;
  - a spec test assumed `variants.noEpoch` has a `_comment`, but the comment is on `variants`.
- `bash scripts/check-secrets.sh`: clean. The planted key in the log tests is built at run time, so there is no key literal in the repo.
- Mutation check: with redaction disabled, exactly the 2 redaction tests failed. The line was restored (checked by grep), and typecheck and all 120 tests pass again.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 6–11: snapshot reads, sender (simulate, one in flight, error-name decode), poll loop, CLI, the anvil e2e test and the README.

### 2026-12-05 — Steps 6–8: snapshot reads, sender, poll loop (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Planning and prompts as above (claude.ai chat, reviewed by me). The AI re-read the approved plan before starting.
- **Scope:** build steps 6–8 only, tested with a mocked client. No real RPC, CLI, key handling or e2e yet.

#### What the AI generated
- `src/snapshot.ts`: `readChainView` (block timestamp, `status()`, `liveSwapHash()` and, with the F7 watch, `totalSupply()`, all with `blockNumber: B`). A `FieldUnreadable(f)` revert, also inside a cause chain, becomes `{ok: false, field}`; any other error is thrown. Also `readHookEvents` (the hook's events in a block range, oldest first) and `latestQuarantineField`.
- `src/sender.ts`:
  - simulate first: a revert gives `none`, `skip: simulate reverted <Error>(…)`;
  - dry-run: `would send <fn>(): …`, never signs;
  - live: gas estimate + 20 %, fees, balance, spend guard, `pending` nonce, then one send through a `Signer`;
  - one tx in flight, with a receipt timeout;
  - `takeSettled(maxBlock)` holds back a receipt mined after the snapshot block.
- `src/loop.ts`: `createKeeper` with `tick()` and `run()`. HTTP polling only; a repeated block is idle; skipped blocks are not evaluated one by one, but their events are read; memory of lastBlock, quarantineField, supply baseline, lastSent and lastPokeAt; a failed tick logs nothing and is retried.
- `src/revert.ts` (not in the plan's file list): reduces errors to a decoded revert name or the error class name, never a message, because viem messages can contain the RPC URL.
- `test/helpers/fake-chain.ts`: a fake chain and signer; its reverts are real viem `ContractFunctionRevertedError`s built from the hook ABI.
- `test/snapshot.test.ts` (15), `test/sender.test.ts` (20), `test/loop.test.ts` (14). `src/index.ts` exports the new modules.

#### Human decisions (approved by D3)
1. `src/revert.ts` as a shared module for error reduction.
2. The key stays outside the sender: the CLI will adapt a viem wallet into a `Signer` with only `address` and `send`.
3. A mined transaction gets its own log line (with its txHash) in the tick that takes the receipt, besides that block's decision line. The broadcast line has `txHash: null`.
4. A receipt mined after the snapshot block is kept for a later tick, so `decide` never sees "nothing in flight" with a state that doesn't include the tx yet.
5. Dry-run records `lastSent`, so after one "would send" line the repeat guard (R0) holds while nothing changes. Dry-run does not run the spend guard (no signer, no balance).
6. The gas limit is the estimate + 20 %, and the spend guard checks that limit, not the bare estimate.
7. The receipt timeout defaults to 120 s. After a timeout the keeper may send again, with the nonce from the `pending` tag.
8. Defaults: `heartbeatLead` 30 s, `deadlineMargin` 24 s (two Sepolia blocks), event lookback 5000 blocks on the first tick.
9. If the supply baseline re-read after a mined poke fails, the old baseline stays: at worst one extra F7 poke after the repeat guard's P, never a missed one.
10. `quarantineField` is cleared when the pool is ACTIVE or PENDING again.

#### Verification (from the repo root, 2026-12-05)
- `npm run typecheck -w @breakwater/keeper`: no errors (exit 0). The first run failed with TS2367 in `run()` (a loop condition narrowed across an `await`); it was rewritten.
- `npm test -w @breakwater/keeper`: 7 test files, **169 passed, 0 failed** (decide 61, guard 14, log 18, spec 27, snapshot 15, sender 20, loop 14).
- The first test run had one wrong expectation in the AI's own loop test, fixed in the test: after a failed baseline read the extra F7 poke is held by the repeat guard (R0) until P, not sent at once. The code comment was corrected to match.
- `bash scripts/check-secrets.sh`: clean.
- Mutation checks, each reverted and checked by grep:
  - dropping the hold for a receipt mined after the snapshot block failed exactly 2 tests;
  - reading `status()` at block + 1 failed exactly 3 tests.

  After both, typecheck and all 169 tests pass again.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 9–11: CLI and `bin/keeper.mjs` (the `KEEPER_PK` + `--yes-live` gate, chain allow-list, `--once`), the anvil e2e test and the README.
- No check yet that a real viem `PublicClient` fits `KeeperClient`. The CLI step will show it when it wires one.

### 2026-12-05 — Step 9: CLI, launcher, PublicClient type check (Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), single session, no sub-agents. Planning and prompts as above (claude.ai chat, reviewed by me). The AI re-read the approved plan before starting.
- **Scope:** build step 9 only, tested with injected fake clients. No real RPC, no anvil, no key.

#### What the AI generated
- `src/main.ts`: `keeper --hook --spec [--rpc] [--interval] [--f7-watch on|off] [--dry-run | --yes-live] [--once] [--log]`. Order, with no RPC call before 1–4:
  1. `KEEPER_PK` is read exactly once and deleted from the environment, first of all (also on `--help` and usage errors);
  2. strict argv parsing; no message echoes an argv value;
  3. the spec file is checked offline;
  4. live needs both `KEEPER_PK` and `--yes-live`: the flag without the key is refused; the key without the flag means dry-run (stderr note; the key is still registered for redaction); a malformed key is refused without being echoed;
  5. the RPC comes from `--rpc` or `KEEPER_RPC_URL`, must be http(s), and is never printed (errors are reduced to `shortError`);
  6. chain allow-list 31337 and 11155111, then `verifySpecOnChain`.

  Exit codes: 0 ok, 1 refused, 2 usage.
- `--once`: one evaluation; if it sent a transaction, it waits for the receipt and logs the mined line (new `keeper.settle()` in `src/loop.ts`) without a new decision. A continuous run stops after the current tick on Ctrl-C and also settles.
- `bin/keeper.mjs` (the bw-cli launcher pattern); `package.json` gains `bin.keeper` and a `keeper` script.
- `test/client.types.test.ts`: compile-time check that a real viem `PublicClient` (foundry and sepolia chains, constructed, never called) fits `KeeperClient`, `SnapshotClient`, `EventsClient`, `SendClient`, `SpecReadClient` and `CliClient` with no cast.
- `test/cli.test.ts` (41 tests).

#### Human decisions (approved by D3)
1. `KEEPER_PK` is taken from the environment before anything else, even on `--help` or a usage error. A key set without `--yes-live` is ignored (stderr note) but still registered for redaction.
2. `--once` waits for the receipt of a transaction it sent and logs the mined line, through a new `keeper.settle()` that makes no decision. A continuous run calls it on exit too.
3. `SnapshotClient` and `SpecReadClient` now share one `readContract` type with `blockNumber` optional (needed for a viem `PublicClient` to fit both). Snapshot reads still always pass the block.
4. Option rules: `--interval` at least 100 ms; the RPC must be http(s) (HTTP polling only); `--hook` in any case, lowercased; `--help`.
5. A spec mismatch prints its message (the two hashes, no URL); every other startup error prints only `shortError`.
6. A startup line on stderr: dry-run or `LIVE as <address>`, chain id, hook, mode, F7 watch. It never includes the RPC.
7. The real signer: `privateKeyToAccount` + `createWalletClient` on the foundry or sepolia chain; `sendTransaction` with the sender's gas, maxFeePerGas and nonce; the priority fee is left to viem. It is compiled but not yet exercised against a node (that happens in the e2e).

#### Verification (from the repo root, 2026-12-05)
- `npm run typecheck -w @breakwater/keeper`: no errors (exit 0). The first run failed (TS2320/TS2345): the snapshot and spec `readContract` types conflicted; they now share one type (decision 3). A second run failed with TS7053 in the AI's own spec test mock; fixed in the test.
- `npm test -w @breakwater/keeper`: 9 test files, **211 passed, 0 failed** (cli 41, client types 1, decide 61, guard 14, log 18, loop 14, sender 20, snapshot 15, spec 27).
- Root `npm test`: fingerprint 463, mock-chain 380, bw-cli 203, keeper 211, all passed.
- `bash scripts/check-secrets.sh`: the first run FAILED. The two CLI tests that check the key-taking flag is refused contained the literal flag string. The flag name is now assembled at run time (as the gate's own self-test does); the gate is clean.
- Negative controls, each reverted and checked by grep:
  - a deliberately wrong client type made typecheck fail with TS2322 (the compile-time check bites);
  - not deleting `KEEPER_PK` failed 5 tests;
  - using the key without `--yes-live` failed the dry-run test.

  After all three, typecheck and all 211 tests pass again.
- No network calls, no dependency changes and no git operations.

#### Not covered yet
- Steps 10–11: the anvil e2e test (it needs D3's OK to start anvil) and the README.
- The real viem signer has not sent a transaction yet; the e2e will be its first use.

### 2026-12-05 — Steps 10–11: anvil e2e test (written, not run) and README (Claude Opus 5.5)

**The e2e test was written but NOT run by the AI or by D3.** anvil and forge are not installed on D3's machine, so nothing in it has been checked against a real chain. It is for Jan to run (command below). Until then, the drift → poke → QUARANTINED sequence is covered only by the mocked-client unit tests.

#### What was built
- `test/e2e/anvil.e2e.test.ts`, following plan items 1–10:
  - a fresh loopback anvil on a free port;
  - the DOT deploy exactly as `scripts/local-dryrun.sh` steps 1–3 (LocalBootstrap, DeployReplays, MineHookSalt, DeployHook, CreateTwinPools; `FOUNDRY_PROFILE=script`, `--unlocked --sender` anvil #0);
  - the filled spec (dot.json + `variants.noEpoch`, token, `keccak256(code)`, `velocityCap (raw)` from DeployHook), checked by `verifySpecOnChain` and against `hook.specHash()`;
  - 1-second interval mining;
  - a live keeper (unlocked anvil #1) and a dry-run keeper (#2);
  - checks: a baseline of `none: in sync` with no transaction; after `grantRole(DEFAULT_ADMIN_ROLE, 0x…dEaD)` with no manifest, `Quarantined(caller #1, field 1)` in a block ≤ drift block + 2, whose tx is the keeper's mined `poke` line; QUARANTINED and `isQuarantined()`; exactly one poke (the nonce check); the dry-run keeper logged `would send poke(): unannounced drift` and its nonce did not change;
  - the tail: `evm_increaseTime(Q)`, then EXIT_ONLY, an `ExitOnly(caller #1)`, then `none: exit-only (absorbing)`;
  - teardown: anvil is killed.
- `vitest.e2e.config.ts` and the script `test:e2e`. `vitest.config.ts` already excludes `test/e2e/**`, so `npm test` never loads the file.
- `README.md`:
  - usage and options;
  - the two conditions for live sending, and the spend guard;
  - the spec file, and the output line;
  - the decide table (G1–D8 plus the D3/R0 repeat guard);
  - the Sepolia warning (plan flag 11);
  - the e2e command and its prerequisites.

#### How Jan runs the e2e (from the repo root)
Prerequisites: Foundry (`anvil` and `forge` on PATH), `bash scripts/vendor-deps.sh` (the vendored Solidity deps in `contracts/lib/`), and `npm ci`. No anvil needs to be running.

    BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper

The first run compiles the contracts and can take several minutes. Local side effects, all git-ignored: it deletes `contracts/deployments/31337.json` before and after the run (as `local-dryrun.sh` does), and forge writes `contracts/broadcast/*/31337/` and `contracts/out-script/`.

#### Human decisions (approved by D3)
1. The test drives the keepers tick by tick: on each new block, first the dry-run keeper, then the live keeper. It does not use `keeper.run()`. This keeps "within 2 blocks" and the dry-run assertion free of polling races. (The plan named `runKeeper`; the library API is `createKeeper` + `tick()`.)
2. The gate: without `BW_ANVIL_E2E=1` the suite is skipped before anything is spawned. With it set but anvil or forge missing, the test fails loudly instead of skipping.
3. The unlocked account signs through a small `Signer` adapter in the test (viem `sendTransaction` from a JSON-RPC account). As a result, the CLI's real key-based signer (`privateKeyToAccount`) is still not exercised by the e2e.
4. `velocityCap` is parsed from DeployHook's `velocityCap (raw)` output line, and not recomputed in TypeScript.
5. The test deletes the git-ignored `contracts/deployments/31337.json` before and after the run, as `local-dryrun.sh` does.
6. The tail also checks that the live keeper sent exactly two transactions in total (the quarantine poke and the EXIT_ONLY poke).

#### Verification (from the repo root, 2026-12-05)
- `npm run typecheck -w @breakwater/keeper`: no errors (exit 0). It type-checks the e2e file too, against the real viem and mock-chain ABI types.
- `npm test -w @breakwater/keeper`: 9 test files, **211 passed, 0 failed**. The e2e file is not loaded.
- Root `npm test`: fingerprint 463, mock-chain 380, bw-cli 203, keeper 211, all passed.
- `npm run test:e2e -w @breakwater/keeper` **without** `BW_ANVIL_E2E`: 1 file skipped, 3 tests skipped, nothing spawned. This shows the skip only; it is not an e2e run.
- `bash scripts/check-secrets.sh`: clean.
- No network calls, no dependency changes, no files deleted and no git operations.

#### Not covered yet
- The e2e has never run. Its expectations come from the plan and the contracts and have not been observed, in particular:
  - field 1 for the admin grant under `fieldMask` 4;
  - the quarantine landing within 2 blocks at 1-second interval mining;
  - the exact forge output format.
- The real key-based signer has still not sent a transaction (decision 3).

### 2026-12-05 — Demo script in team voice, verifier run before recording (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d1/demo-script-voice`, cut from an up-to-date `main` (`f646772`). Docs only.
- **What the AI generated:** in `docs/demo-script.md`, the wording that spoke as the AI was rewritten in team voice ("we"): "I say so when I use it", "the pages were not opened by me", "re-read from Sepolia today", "re-run green today", "glance at the page yourself", "passed today" (twice) and the spoken "I also read both hooks today". Each "today" became the date it meant, 2026-12-05 ("December 5" in the spoken line). The 2:30 to 3:00 segment now says to run the verifier in a second terminal just before recording (about a minute), switch to that tab and show `PASS: 200   FAIL: 0`, with Jan's spoken line. No fact, number, hash, address, `[chain]`/`[local]`/`[doc]` tag or "Do not say" line was changed (checked by diffing the hex values, tags, numbers and the "Do not say" section against `main`).
- **What the AI ran and saw:** `python3 -I docs/evidence/m5-verify/verify_sepolia.py` once, after the edit, with the new RPC endpoint in `SEPOLIA_RPC_URL`: exit 0, `PASS: 200   FAIL: 0`, 58 seconds.
- **Not covered:** the four Foundry profiles were not re-run in this session; the `[local]` date refers to the earlier run recorded above. The Etherscan pages and the Uniswap v4 deployments page were still not opened. The segment heading "The hook today" was left as it was.
- **Hygiene:** only the length of `SEPOLIA_RPC_URL` was checked, never its value; the verifier output was grepped for the URL and its key segment (0 matches each) before any line of it was shown. The diff was scanned for secrets with counts only. The untracked folder `docs/evidence/m4-sepolia/2.1-failed-broadcast-folder/` was not read, moved or staged.

### 2026-12-05 to 2026-12-06 — M6: one hook in MANAGED mode on Sepolia, setup A1 to G3 (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d1/managed-sepolia` (worktree `../bw-managed`), cut from `main` at `f7909a4`. No change to `contracts/src`.
- **Who signed:** Jan signed all 18 setup transactions (A1 to G3) in his own terminal with the `breakwater-sepolia` keystore. The AI never held a key, never sent a transaction, and never saw the ENS commit secret: the commitment was computed offline in Jan's terminal, and the AI checked the formula against the live `makeCommitment` with a throwaway secret.
- **What the AI generated:** the per-step command blocks (each with variables at the top, gates and STOP conditions); `contracts/config/gala-managed-sepolia.json`; the worktree's `contracts/deployments/11155111.json` edits (`replayGALA` = the A1 token, `hookGALA` = the MANAGED hook, written by `DeployHook`); `docs/evidence/m6-managed/` (README with every hash, block, gas and read-back; `input-m1.json`; `fingerprint-m1.json`, `fields-m1.json` and `manifest-m1.txt` from `bw fingerprint`; `gate2-deployhook-simulation.txt`; `REMAINING-COMMANDS.md`).
- **What the AI ran and saw (read-only or offline):**
  - every receipt and post-state read after each of Jan's steps (statuses, decoded calldata and logs, balances, allowances, nonces, an ETH balance that reconciles to the wei);
  - E1 `MineHookSalt` (no broadcast): salt 670, hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`;
  - C1 `bw fingerprint` (offline): M1 swapHash `0x369f…98a7`, specHash `0xc387…73c4`, no warnings;
  - Gate 2 `DeployHook` simulation (no broadcast): PASS, the production ManifestReader read M1 from live ENS for the first time;
  - after E3: `mode()` 0, `specHash()` = C1, `status()` ACTIVE with M1's hashes, `liveSwapHash()` = M1 swapHash;
  - a `CreateTwinPools` simulation, then after F and G3: identical slot0 and liquidity in both pools, the protected pool's `Initialize` log names the hook, hook still ACTIVE with nothing pending. `poke()` was not called;
  - `python3 -I docs/evidence/m5-verify/verify_sepolia.py` on `main`: `PASS: 200   FAIL: 0`.
- **Not covered:** the demo steps H (announced change) and I (unannounced change) have not run, so nothing here DEMONSTRATES on Sepolia that the hook allows or blocks a swap. README, demo script and verifier updates for MANAGED mode are a separate task. The PoolManager and router addresses are the ones from the earlier Sepolia run sheet, not re-checked against the Uniswap deployments page.
- **Hygiene:** the RPC URL was never printed; every command output went through a filter that replaced it, and the evidence files were grepped for it (0 matches). `contracts/broadcast/`, `contracts/cache-script/` and `docs/evidence/m4-sepolia/2.1-failed-broadcast-folder/` were not staged.

### 2026-12-06 — Fix: restore main's Sepolia deployments file after PR #26 (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d1/fix-managed-deployments`, cut from `origin/main` at `6b8ca5a` (the merge of PR #26).
- **Problem found:** PR #26 committed the `bw-managed` worktree's `contracts/deployments/11155111.json`, so `main`'s `hookGALA` and `replayGALA` pointed at the MANAGED run's hook and token. The verifier run on an export of `origin/main` printed 152 PASS and 2 FAIL (the GALA pool ids, now recomputed from the MANAGED hook and token), then crashed at `verify_sepolia.py:350` with `ValueError: invalid literal for int() with base 16: '0x'`, before its summary.
- **What the AI changed:** restored `contracts/deployments/11155111.json` byte for byte from `f7909a4`; added `contracts/deployments/11155111-managed.json` (the MANAGED run's public addresses, with the A1, B3 and E3 deploy blocks and tx hashes, and a header saying the verifier and the forge scripts do not read it); corrected the "Main's copy is unchanged" line in `docs/evidence/m6-managed/README.md`.
- **What the AI ran and saw:** `python3 -I docs/evidence/m5-verify/verify_sepolia.py` on this branch: `PASS: 200   FAIL: 0`; `scripts/check-secrets.sh`: clean.
- **Not changed:** the `bw-managed` worktree, its local `contracts/deployments/11155111.json` (still the MANAGED addresses, needed for the demo) and the `d1/managed-sepolia` branch. No transaction was sent and `poke()` was not called.
- **Hygiene:** the verifier output went through the RPC-URL filter and was grepped for it (0 matches). `docs/evidence/m4-sepolia/2.1-failed-broadcast-folder/` was not staged.

### 2026-12-06 — Submission documents (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5). One web-fetch sub-agent was used for the name search; both pages it was asked to open returned HTTP 403. Branch `d1/submission-docs`, cut from `main` at `1759ec4`. Only files under `docs/` were added. Nothing under `contracts/`, `packages/`, `.github/`, `README.md`, `docs/interfaces.md` or `docs/demo-script.md` was changed.
- **What the AI generated:**
  - `docs/SUBMISSION.md`: the tagline, short and long description, how it's made, the Uniswap and ENS prize texts, and "How we used AI". All counts were computed by script. It also has "Facts used" with a label and evidence per claim, slots for the live-run tx hashes, the name and wording check, the web name search, and "Open for Jan".
  - `docs/coverage-matrix.md`, `docs/ENSIP-draft.md`, `docs/judge-qa.md`, `docs/test-map.md` and `docs/pre-submission-checklist.md`.
  - `docs/evidence/submission-docs/` with the run outputs below.
- **What the AI ran and saw:**
  - `scripts/vendor-deps.sh`: every pinned digest OK. It writes only the git-ignored `contracts/lib`.
  - The four Foundry profiles: default 53, pending 121, m3 56, integration 16, all passed, matching the earlier saved runs. The `m3` run rewrote `docs/evidence/m3/hook-stage2-invariant-coverage.txt`, which was restored with `git checkout --`.
  - `npm ci --ignore-scripts`, then `npm test -w @breakwater/keeper`: 9 files, 211 tests passed. `npm ci` set the executable bit on `tools/bw-cli/bin/bw.mjs`, which was reset to 644.
  - Five web searches for other projects named "Breakwater": none found in the result titles, and no result page could be opened.
  - Consistency checks over the six documents: no unresolved marker text; every backticked repo path exists; every Etherscan link's hash appears in `docs/evidence/`; every cited test name exists in `contracts/test/`.
  - `FOUNDRY_PROFILE=script forge build`: exit 0, 122 files compiled with solc 0.8.26 (build only).
  - Wording grep over the six documents: 0 hits for wording that frames the entry as anything but a competition submission, 0 personal names outside the internal "Open for Jan" list, and 0 internal planning codenames.
  - `scripts/check-secrets.sh`: clean.
  - A second commit added labels and evidence lines to the judge answers that lacked them, the keeper and agent wording ("in progress on `d1/agents`; on `main` …"), full `contracts/` paths in the test map, and the `script` profile. The forge outputs are unchanged, because only `docs/` changed between the two commits.
- **No Sepolia call was made in this session.** Every Sepolia fact is copied from `docs/replays.md`, `docs/evidence/m4-sepolia/` or `docs/evidence/m6-managed/`.
- **Decisions and limits:**
  - Incident names other than DOT / Hyperbridge, GALA and Ankr come only from research notes outside this repo. They were dropped, because no repo evidence backs them.
  - The MANAGED live demo (steps H and I) has not run. The documents leave slots for its tx hashes and do not claim it.
  - The keeper is described only as it is on `main`: unit-tested, never run live. The LP-exit agent is described as in progress on `d1/agents`, which had no commits beyond `main`.
  - The README "Not done" list and `docs/demo-script.md` are out of date on ENS and on the keeper. That is flagged in `docs/SUBMISSION.md` ("Open for Jan"), not edited.
- **Hygiene:** `SEPOLIA_RPC_URL` was never read or printed. The saved run outputs were checked for absolute paths and URLs: 0 in the forge outputs, and the one local path in the keeper output was replaced with `<repo>`.

### 2026-12-06 — README and demo script brought up to date with the M6 and keeper evidence (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d1/readme-refresh`, cut from `origin/main` at `5ca67cc`. Only `README.md`, `docs/demo-script.md` and this log changed.
- **What the AI changed:** only the statements that the repo evidence contradicts.
  - **ENS on Sepolia.** Both files said there had been no real ENS read or write and no MANAGED hook on Sepolia. They now describe the MANAGED setup A1 to G3 as **MEASURED (SEPOLIA)**:
    - the name registration (B6);
    - the `setText` writes D1 and D2;
    - the hook deploy E3, whose constructor read the manifest.

    They cite the hashes in `docs/evidence/m6-managed/README.md` and the file `contracts/deployments/11155111-managed.json`.
  - **Keeper.** "Not built" became "built; TESTED (LOCAL), 211 unit tests (`docs/evidence/submission-docs/keeper-unit-tests.txt`); never run on a real chain".
  - **LP-exit agent.** It is now described as "in progress on `d1/agents`, not on `main`".
  - **Live demo.** Steps H and I are stated as not run, with slots for their tx hashes. "DEMONSTRATED (SEPOLIA)" is not used for anything MANAGED.
  - The README now links this log.
  - Not changed: the claims table rows, the known limits, every SNAPSHOT fact, and the demo-script facts table.
- **What the AI ran and saw:**
  - Every tx hash added appears in `docs/evidence/m6-managed/README.md`.
  - Every path added exists.
  - `scripts/check-secrets.sh`: clean.
  - No Sepolia call was made: the facts are copied from the evidence files.
- **Not covered:** steps H and I, a live keeper run, and the LP-exit agent.

### 2026-12-06 — Stream B: keeper agent and LP exit agent (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5). Web-fetch sub-agents were used only to read the Uniswap v4 deployments page; there were no other sub-agents. Worktree `~/Desktop/bw-agents`, branch `d1/agents` from `origin/main` (`1759ec4`).
- **Step 1 case:** `origin/d3/keeper` had 0 commits beyond `origin/main` (merged as PR #24). The real keeper code was already on `main` in `agents/keeper`, so the branch was cut from `origin/main` and the keeper was built on. It moved to `packages/keeper` (git mv, history kept).
- **What the AI generated:**
  - **Keeper (`packages/keeper`):**
    - `decide(state, ensManifest, now, spec)` rewritten as a pure function. It has rules G1–G2, Q1–Q7, D1–D10 and the R0 repeat guard, each citing BreakwaterHook.sol lines, and `predictUpdate` mirrors `_updatePending` (L372-408).
    - `src/ens.ts` reads the manifest the way the hook's ManifestReader does: RootRegistry → ETHRegistry → resolver → `resolve(text)`, with the same gas and size caps, and the specHash and tripHash filter.
    - MANAGED specs need `labels`, checked against `ensNode`.
    - The dry-run line now includes the calldata.
    - `eth_getLogs` is read in chunks of at most 10 blocks: the Sepolia provider refuses wider ranges, which the fork run surfaced. The first-tick lookback dropped from 5000 to 300 blocks.
    - The viem block-number cache is off (`cacheTime: 0`).
  - **New package `packages/lp-exit-agent`:**
    - the exit policy;
    - action encoding through `V4Planner` and `Actions` from `@uniswap/v4-sdk` 2.4.7 (DECREASE_LIQUIDITY or BURN_POSITION, plus TAKE_PAIR; MINT_POSITION + SETTLE_PAIR for setup);
    - SDK amount math (`@uniswap/sdk-core` 7.22.0), position reads, the watcher CLI `lp-exit-agent`, and the setup CLI `lp-setup`.
    - The setup refuses outside ACTIVE, and refuses a short wallet with a transfer instruction, never a mint.
    - The Sepolia PositionManager, Permit2, StateView, PoolManager and PoolSwapTest addresses were copied from https://docs.uniswap.org/contracts/v4/deployments (fetched 2026-12-06).
  - **Tests:** 270 keeper and 53 LP unit tests; the fork e2e `packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts`.
  - **Docs and CI:** both READMEs; one CI job, `agents`; `docs/evidence/agents-fork/` (the e2e transcript and a dry-run of both CLIs on a fork).
- **What the AI ran and saw:**
  - `npm ci --ignore-scripts` followed by the CI job's commands: keeper `Tests 270 passed (270)`, LP agent `Tests 53 passed (53)`, both typechecks clean.
  - The fork e2e on `anvil --fork-url "$SEPOLIA_RPC_URL" --fork-block-number 12278600` (127.0.0.1, unlocked accounts and impersonation, no keys) passed, `Tests 1 passed (1)`. The story: M2 published → keeper D7 poke → PENDING → T elapses, X granted → keeper D2 promotion → swaps work → unannounced grant to Y → keeper D4 poke → QUARANTINED, swap reverts `PoolQuarantined()` → LP agent `modifyLiquidities` mined, liquidity → 0.
  - Read-only Sepolia calls: `eth_blockNumber`, `status()`, one `eth_getLogs` probe (which returned the provider's 10-block limit error), plus the fork's upstream reads.
- **Not covered:** nothing was sent to Sepolia. `poke()` was called only on the local fork. Nothing is DEMONSTRATED (SEPOLIA). The keeper's SNAPSHOT anvil e2e (`packages/keeper/test/e2e/anvil.e2e.test.ts`) compiles but was not run in this stream.
- **Hygiene:**
  - The RPC URL was never printed: anvil's output was discarded, and every command output went through a filter that replaced the URL.
  - No key was used: the fork used anvil's unlocked accounts, and the unit tests use a synthetic, never-funded key string.
  - `scripts/check-secrets.sh` was run before the commit.
  - Not staged: `contracts/broadcast/`, `contracts/cache-script/`, `signed-*.hex` and `docs/evidence/m4-sepolia/2.1-failed-broadcast-folder/`.
  - `contracts/src`, `contracts/test`, `docs/interfaces.md` and `contracts/deployments/11155111.json` were not changed.

### 2026-12-06 — Docs updated after PR #30 put both agents on main (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d1/docs-agents-merged`, cut from `origin/main` at `07cc7cc` (the PR #30 merge). Only `README.md` and `docs/` changed.
- **What the AI changed:**
  - `README.md`, `docs/demo-script.md`, `docs/SUBMISSION.md`, `docs/judge-qa.md`, `docs/test-map.md`, `docs/coverage-matrix.md` and `docs/pre-submission-checklist.md` now say that both agents are on `main` (`packages/keeper/`, `packages/lp-exit-agent/`): keeper 270 unit tests and LP exit agent 53, both TESTED (LOCAL); the full MANAGED story TESTED (FORK) on a local Sepolia fork (`docs/evidence/agents-fork/fork-story-transcript.txt`).
  - Every "211", "in progress on `d1/agents`" and "not on `main`" claim, and every `agents/keeper/` path, was removed or replaced.
  - A TESTED (FORK) label was defined wherever labels are defined. Fork tx hashes are stated as not Sepolia hashes. Nothing MANAGED is labelled DEMONSTRATED (SEPOLIA). The step H and I slots are unchanged and still read "not run yet".
  - README: a new "Agents" section, with one line on the `eth_getLogs` 10-block limit that the fork run hit and the keeper's 10-block chunking (`packages/keeper/src/snapshot.ts`).
  - `docs/SUBMISSION.md`: the agent sentences in the long description and in "How it's made" were rewritten. Recounted with Python `len()` and `str.split()`: long description 1529 characters, 249 words (limit 250); how it's made 1493 characters, 238 words (limit 250); the other texts are unchanged and within their limits. "Open for Jan" items 2 and 3 were rewritten.
  - New evidence: `docs/evidence/agents-merged/keeper-unit-tests.txt` and `docs/evidence/agents-merged/lp-exit-agent-unit-tests.txt`.
- **What the AI ran and saw:**
  - `npm test -w @breakwater/keeper`: `Tests 270 passed (270)`, 10 files.
  - `npm test -w @breakwater/lp-exit-agent`: `Tests 53 passed (53)`, 4 files.
  - A grep over the seven files found no "211", "not on main" or "d1/agents" left.
  - A script checked every backticked path in the seven files. Every path this change added exists. The only misses were pre-existing README entries: `test/m1`, `test/pending`, `test/m3`, `test/integration` and `script/` are relative to `contracts/`, where they exist; `contracts/lib/` and `oz49/` are git-ignored vendored dependencies that `scripts/vendor-deps.sh` recreates.
  - A second script confirmed that each of the seven files states 270, the LP agent's 53, TESTED (LOCAL), TESTED (FORK), the fork transcript, both package paths and "on main".
  - `scripts/check-secrets.sh`: clean.
- **Not covered:** no Sepolia call and no transaction; the fork e2e was not re-run (its transcript is cited as recorded). Steps H and I have still not run.

### 2026-12-06 — Final checks: F7 quarantine LP line in mock-chain matches the LP exit agent (D3; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5), no sub-agents. Branch `d3/final-checks`. Only `packages/mock-chain/` changed (plus this entry). No git command, no RPC, no key, no Sepolia call.
- **Finding (read-only):** `packages/lp-exit-agent/src/policy.ts:25-26`: `decideExit` exits on every QUARANTINED pool, whatever the field, so it exits on an F7 quarantine. Its log line (`src/log.ts:11-20`) has no `rule` key; it logs `state: "QUARANTINED"`, `action: "exit"` and the reason "hook QUARANTINED: swaps and adds revert (L192, L202); remove liquidity". The agent only removes the position through the PositionManager and never sells. The `quarantined-f7` fixture showed a hold.
- **What the AI changed:**
  - `scripts/fixtures-render.ts`: `quarantined-f7`'s LP line is now `{ rule: null, decision: "exit", withdrawTx: <fake>, swapTx: null, quoteId: null, received: <mock amount>, impact: null }`; `velocity-exceeded` and `reopened` stay holds. The fixtures were regenerated with `npm run gen:fixtures -w @breakwater/mock-chain`, not edited by hand.
  - `README.md`: the PROPOSED trigger note and the ASSUMED rows (F7 hold: fixtures 10, 12, 14; F7 quarantine exit: fixture 11). D3's note added verbatim: packages/lp-exit-agent (jan) never sells and logs a different shape; the swapTx/quoteId/impact fields in other fixtures' exit lines describe a sale the real agent does not make. Open with jan.
  - `src/fixtures.ts`: the matching ASSUMED comment.
  - `test/fixtures.states.test.ts`: one test that the `quarantined-f7` LP line is an exit with `rule: null`, a `withdrawTx`, and `swapTx`, `quoteId` and `impact` null; `velocity-exceeded` and `reopened` hold.
- **Human decision (D3):** the AI's first draft gave the F7 exit a sale (`swapTx`, `quoteId`, `impact`). D3 checked the agent and rejected it before any test ran: withdrawal only.
- **What the AI ran and saw:** `npm run gen:fixtures -w @breakwater/mock-chain` exit 0; `npm run typecheck -w @breakwater/mock-chain` clean; `npm test -w @breakwater/mock-chain` `Tests 381 passed (381)`, 7 files, including the `gala-supply-velocity` scenario test; `bash scripts/check-secrets.sh` (Git Bash): `secret gate: clean`.
- **Not changed, open with jan:** the other exit lines (fixtures 3–9, 13, 15) still show a sale. The pending, cancelled and activated fixtures (3–7) and `drift-f1-swap-reverted` (8) show exits, while the agent holds on PENDING by default (`exitOnPending` off) and on ACTIVE.

### 2026-12-06 — M7: MANAGED live demo on Sepolia, steps H and I (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5). Branch `d1/live-demo` (PR #33). Evidence: `docs/evidence/m7-live-demo/README.md`.
- **What the AI produced:** `RUNBOOK.md` (rev 2, approved by the lead); the window scripts `demo-env.zsh`, `redo-env.zsh`, `p0-checks.zsh`, `start-keeper.zsh`, `start-lp.zsh`; the read-only wait loops `h3-wait.zsh`, `h3-wait-y.zsh`; the gated grant `h3-grant-y.zsh`, which sends only when state = PENDING, pending = S3, live = active, Y is not yet a minter and 80 ≤ now − F ≤ 168 (every gate was tested against a mock `clock` before live use); `hr-run.zsh`, `i1-run.zsh`, `i4-watch.zsh`, `i6-run.zsh`, `kwatch.zsh`, `reread.zsh`; and the evidence README.
- **Who signed what:** setup steps 2–5 and attempts 1 and 2: the lead signed every deployer transaction in their own terminal, and ran both agents live with their own throwaway keys. H redo and step I: **the AI signed the deployer transactions**, at the lead's instruction, with the `breakwater-sepolia` keystore and a password file the lead created; the AI never printed or copied that file, and deleted it and the RPC file at the end (I7). The lead restarted the keeper for I4.
- **What went wrong, including the AI's part:**
  - Attempt 1: the grant window (88 s) was too short for a pasted round-trip between the lead and the AI, so the window was missed.
  - Attempt 2: the runbook's instruction to type the grant command ahead of time contributed to the operator error (the grant was sent before its manifest). After that, nothing was pre-typed, and H was redone with the gated script.
  - **RPC key exposure:** the AI echoed part of an old, inactive RPC URL in its output, and later read a process title with `ps`, which showed the live RPC URL with its API key in the session output. Neither is in the repo. The key must be rotated (`docs/pre-submission-checklist.md`).
  - I4: the AI's first 3-minute watch timed out because the keeper had not been restarted yet; it stopped and reported, as instructed.
- **What the AI verified:** every demo transaction re-read from Sepolia, read-only (`reread.zsh`, output in `HR-I-transcript.txt`): block, status, sender, nonce and decoded events; the revert reasons of I3b and I6a by `eth_call` replay; the final state at block 12281732.
- **Not covered:** a change made live before T, the hookless twin during PENDING, and EXIT_ONLY were not run on Sepolia. The LP exit came from the accidental quarantine, not step I.

### 2026-12-06 — Docs brought up to date with the live demo; verifier section 10 (D1; Claude Opus 5.5)

- **Tool:** Claude Code (Claude Opus 5.5). Branch `d1/docs-final` from `main` at `c0ff626`. No transaction, no key, and no RPC in this session.
- **What the AI ran and saw** (outputs in `docs/evidence/docs-final/`): keeper 270, lp-exit-agent 53, fingerprint 463, mock-chain 381, bw-cli 203 tests, all passed; Foundry default 53, pending 121, m3 56, integration 16, all passed; the script build and the typecheck of all five packages exit 0. The documented counts were already correct; only dates and evidence paths changed. The worktree had no `contracts/lib`, so the AI copied it from another local worktree and `scripts/vendor-deps.sh` verified all eight digests. The keeper's local anvil e2e ran for the first time: 1 of 3 passed, 2 failed on log-text assertions (not fixed).
- **What the AI changed:** `README.md`, `docs/SUBMISSION.md`, `docs/judge-qa.md`, `docs/coverage-matrix.md`, `docs/demo-script.md`, `docs/test-map.md`, `docs/pre-submission-checklist.md`, `docs/ENSIP-draft.md`, the M6 README status lines, both agent READMEs, and the path in `RUNBOOK.md`. Every live-demo claim cites `docs/evidence/m7-live-demo/README.md`; README, SUBMISSION, judge Q&A, coverage matrix, demo script, test map and ENSIP draft also name the missed window and the operator error. The README's "Keys and secrets" and the how-we-used-AI texts now say that the AI signed the H-redo and step-I deployer transactions. The paste-ready texts were re-counted by script.
- **Verifier:** `verify_sepolia.py` got a section 10 for the MANAGED setup and live demo (receipts from the M7 table, events, timings, ENS text at each block, the two revert replays, the final state pinned at block 12281732). Sections 1–9 are unchanged and their subtotal is printed before section 10. `run-verify.zsh` asks for the RPC URL with `read -rs` and never stores it. A script check showed that the README edits add no lines to section 2. **Section 10 has not been run yet:** this session had no RPC.
- **Human decision:** the lead set the scope, the honesty rules and the rule that no RPC URL is stored.

## Planning and AI-use disclosure

 research and planning documents were produced with AI assistance before kickoff; details to be added by Jan

## AI usage log

| Date | Person (role) | Tool | Task / file | What the AI produced | What the human changed or verified |
|---|---|---|---|---|---|
| TBD | Documentation writer | ChatGPT | T1 — AI usage log template and work planning | Drafted the AI usage log structure and explained the documentation workflow | Human must verify the template, replace placeholders with actual work details, and obtain Jan's approval |
| 2026-12-04 to 2026-12-06 | UI designer (teammate: Gillian Rozario) | Figma; AI use: TBD | Figma UI design "Breakwater Product UI", made by the teammate; `ui/` was checked against it (`ui/FIGMA-CHECK.md`) | TBD | TBD |

## Rules we followed

- No private keys, seed phrases or `.env` contents were pasted into AI tools. Two exceptions, both on 2026-12-06 and listed under "Exceptions" below: the Sepolia RPC URL, with its API key, was given to Claude Code, and Claude Code used a keystore password file the lead created.
- Every AI output was reviewed by a human before use, except the step-I commands of the MANAGED live demo, which ran live without a review of each command first (see "Exceptions" below).
- AI was not used in the hook's enforcement path.
- Agents are deterministic code.
- AI-generated claims and facts were checked against project source documents.
- Unknown facts, measurements, addresses, transaction hashes, and results were marked `TBD` rather than invented.
- Planning and research performed before kickoff: TBD.
- **Exceptions, on 2026-12-06 (the MANAGED live demo; entry "M7: MANAGED live demo on Sepolia" above):** the RPC URL, with its API key, was given to Claude Code through a local file for read-only calls, and the AI later exposed it in its own session output (not in the repo; the key is to be rotated). For the H redo and step I, the AI signed deployer transactions with a keystore and a password file at the lead's instruction, and its gated grant script and step-I commands ran live without a human review of each command first. The lead set the rules and gates beforehand.
