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
