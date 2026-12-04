# ReplayDOT (local): BLOCKED on the P24 known limit

> **Resolved 2026-12-04** by Jan's decision: option (b), `bytecode_hash = "none"` in `[profile.integration]` only. Integration run 8/8 (`replaydot-integration-run.txt`); results in `docs/replays.md`. The text below is the original record.

Branch `d1/replay-dot`. The task said: if the hook's C1 opcode walk refuses ReplayDOT, STOP and report, and do not weaken the walk. It does refuse it.

## Evidence (`replaydot-walk-refusal.txt`, `replaydot-blocked-integration.txt`)

- `ReplayDOT` is a plain U0 token (ERC-20 + AccessControlEnumerable, no proxy, no DELEGATECALL, no CALLCODE in its code).
- Deploying the hook in `setUp` reverts `UnreadableUpgradePath()`.
- `UpgradePath.scan` on the deployed token: the walk flags opcode `0xf2` (CALLCODE) at offset 5124 of a 5,164-byte runtime. The solc metadata trailer starts at 5111 (51 bytes), so the flagged byte is **inside the IPFS hash of the trailer**, not in code. This is exactly the known limit of P24 option (a) (README "Known limits"): the walk may refuse an honest token whose trailer holds 0xf4 or 0xf2.
- The same code built with `bytecode_hash = "none"` (checked with the environment override `FOUNDRY_BYTECODE_HASH=none`, no config change): runtime 5,123 B, the walk finds nothing.

## What is done and what is not

Done: `src/replay/{MockUSD,ReplayDOT,FlawedGateway,ReplayDOTAttacker}.sol`, `config/dot.json` (both spec variants pass the TypeScript `validateSpec`, `replaydot-dot-json-validate.txt`), the `integration` foundry profile, and `test/integration/ReplayDOT.t.sol` (9 tests, written and compiling, **none has run past `setUp`**). The existing suites are unaffected (default 53/53, `replaydot-blocked-default.txt`; baseline default 53, pending 121, m3 52).
Not done: any result from the tests, `docs/replays.md`, a PR. No number in this branch comes from a replay run yet.

## Options for Jan (nothing applied)

- **(b) `bytecode_hash = "none"` for the `integration` profile** (G5 did this for the gates, so the positive control is stable). Smallest change, only touches a new profile, and the token's code is then deterministic. Verified above to pass the walk.
- **(a) Change ReplayDOT's source** (any edit changes the metadata hash). Works, but the result is a coin flip per edit (~9.5%) and can break again after any later edit.
- Not recommended: changing the walk (forbidden by the task, and P24 says no trailer skipping).

## Second conflict, found while planning (needs a decision too)

The spec in `config/dot.json` sets `HAS_EPOCH`, and `ReplayDOT` bumps `controlEpoch` on every role change. The hook reports the LOWEST differing field (`_firstDiff`), so with `HAS_EPOCH` set the forged grant is reported as `ControlDrift` field **0**, not field 1 (ADMIN_SET) as the task expects for the main attack. The test therefore builds two protected pools (two hooks, since there is one pool per hook): one with the spec as given (reverts with field 0, also for Replay 1b) and one without `HAS_EPOCH` (`variants.noEpoch` in `dot.json`) that shows the field-1 revert on its own.
