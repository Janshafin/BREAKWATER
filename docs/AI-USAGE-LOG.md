# AI usage log

The ETHGlobal disclosure requires this log. Each entry records what the AI produced, what humans decided, and how the output was verified.

## 2026-12-02/03 — M1 foundation (before kickoff, disclosed in README)

- **Tool:** Claude Code (Claude Opus 5.5), acting as orchestrator with four specialist sub-agents and one independent reviewer.

### Human decisions taken before any code
The user answered these when asked (2026-12-02, about 22:30 UTC):
1. **Start M1 now,** before the kickoff, and disclose it.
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
