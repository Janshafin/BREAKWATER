# AI usage log

Each entry records what the AI produced, what humans decided, and how the output was verified.

## 2026-12-03 — M1 foundation

- **Tool:** Claude Code (Claude Opus 5.5), acting as orchestrator with four specialist sub-agents and one independent reviewer.

### Human decisions taken before any code
The user answered these when asked (2026-12-03):
1. **Workspace:** `~/Desktop/breakwater`.
2. **Dependencies:** no git; vendored copies at exact commits (`contracts/deps.lock`).
3. **Interface:** the "Plan v3 core" variant of `IBreakwaterHook`, marked PROPOSED.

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
