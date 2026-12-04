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
- **Planning and prompts (all my D3 entries: Task A read.ts, the interfaces docs fixes, Task B):** each step was planned and its prompt drafted with Claude (claude.ai chat, Claude Opus 5.5), then reviewed by me before running it in Claude Code. I checked every result myself before committing.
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
