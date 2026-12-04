# PR #6: ReplayDOT, local twin pools (TESTED (LOCAL))

Proposed description for PR #6, for Jan to paste. It was not posted, because the task allowed no network access other than git.

## What

- **Contracts (test only).** `contracts/src/replay/{MockUSD,ReplayDOT,FlawedGateway,ReplayDOTAttacker}.sol`.
- **Spec.** `contracts/config/dot.json`.
- **Test profile.** The `integration` profile, which runs `contracts/test/integration/ReplayDOT.t.sol` (8 tests).
- **Results.** `docs/replays.md`, section "ReplayDOT (local test)".

## Results (raw output in `docs/evidence/m3/`)

- **Integration:** 8 passed, 0 failed (`replaydot-integration-run.txt`).
- **Other profiles:** default 53/53, pending 121/121, m3 52/52 (`replaydot-final-*.txt`).
- **Hookless pool.** The pool is drained: the attacker receives 949895586242 raw mUSD, which is 9621 bps of the reserve.
- **Protected pool, no epoch.** The swap reverts with `WrappedError(hookF1, beforeSwap, ControlDrift(1, …), HookCallFailed())`. The whole transaction is rolled back, and the reserves are unchanged.
- **Replay 1b on the HAS_EPOCH pool.** The swap reverts with `ControlDrift(0, epoch 3, epoch 7)`. The admin and minter sets were restored before the swap.

## Notes for the reviewer

1. **`bytecode_hash = "none"` in `[profile.integration]` only.**
   - Why: the hook's C1 walk refused ReplayDOT because its metadata trailer held a `0xf2` byte (the P24 known limit). Details are in `replaydot-blocked.md`.
   - This is a workaround for our own token. It does not remove the limit, and the walk, the hook and the token source are unchanged.
   - The Sepolia deployment of the replay token must use the same setting.
   - README "Known limits" describes the trailer case with a DELEGATECALL (`0xf4`) byte only. This case was a CALLCODE (`0xf2`) byte. The README was not edited.
2. **Epoch bump.**
   - `ReplayDOT` bumps `controlEpoch` only when a role actually changes. A repeated grant, or a revoke of an absent role, does not move it.
   - The `IControlEpoch` comment says "bumped on every role grant/revoke", which is ambiguous on this point. The interface was not edited (`docs/interfaces.md` is PROPOSED).
3. **Two protected pools.** The hook reports the lowest differing field. The headline replay therefore uses the spec without HAS_EPOCH (field 1, ADMIN_SET), and Replay 1b uses the spec as given (field 0). Jan confirmed this reading.
4. **Router.** The attacker takes the router address in its constructor and declares the one `swap` function from its ABI. No `PoolSwapTest` source is copied into `src/`. The test passes the v4-core `PoolSwapTest` that the fixture deploys.
5. **Replay 1b without HAS_EPOCH: bounded, not blocked (P7).**
   - A mint of cap + 1 reverts `VelocityExceeded(cap + 1, cap)`.
   - A mint of exactly the cap succeeds and takes 8356 bps of the mUSD reserve in this pool.
6. **Merge.** `origin/main` was merged (commit `ada5f21`, no rebase). The only conflict was `docs/AI-USAGE-LOG.md`, and both sides were kept.

Not included: deployment, transaction hashes, gas CI, salt mining.
