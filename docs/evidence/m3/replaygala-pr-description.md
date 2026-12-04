# Proposed PR description: d1/replay-gala -> main

Title: "ReplayGALA: bulk mint by an existing minter, tested locally on twin pools"

## What

- **Contracts (test only).** `contracts/src/replay/{ReplayGALA,ReplayGALAMinter}.sol`; the paired asset is the existing `MockUSD`.
- **Spec.** `contracts/config/gala.json`: SNAPSHOT mode, `fieldMask` HAS_MINTERS only. Token, codehash and `velocityCap` are placeholders that the test replaces.
- **Test.** `contracts/test/integration/ReplayGALA.t.sol` (7 tests).
- **Docs.** `docs/replays.md`, section "ReplayGALA (local test)", labelled TESTED (LOCAL).

`BreakwaterHook.sol`, the interfaces, `FieldIds.sol`, `docs/interfaces.md`, the vectors, the schemas, `abi/`, existing tests and every foundry profile other than the new test files are unchanged. Raw output is in `docs/evidence/m3/replaygala-*.txt`.

## Results (TESTED (LOCAL), no network, no transaction hashes)

The compromised key is a minter from the start; no role ever changes, so only F7 can see the attack. `velocityCap` = 2% of the pool's token reserve (jan's default).

- **Hookless pool, 5 x cap mint:** drained, 89506265119 raw mUSD = **906 bps** of the reserve.
- **Protected pool, 5 x cap mint:** **reverted**, `WrappedError(hook, beforeSwap, VelocityExceeded(19609785842369039708560, 3921957168473807941712), HookCallFailed())`. It is not `ControlDrift`. Everything rolled back: reserves, `totalSupply`, balances.
- **Exactly the cap:** the swap **succeeds**, 19301143155 raw mUSD = **195 bps**. This is the documented "bounded, not blocked" limit, not a catch.
- **Next window (after warping 3600 s):** the same mint succeeds again, **191 bps** (383 bps over the two windows).
- **LP exit** after the reverted attack works, and the hook is not called.

## Counts

default 53, pending 121, m3 56 (unchanged); integration 16 (9 + 7 new). All green. `forge fmt --check` and `scripts/check-secrets.sh` are clean.

## Open questions

See `docs/replays.md`: the cap size (2% still allows 195 bps per window), how the demo describes "caught", P19 as the sell-side bound for the exactly-cap case, and the hook codehash under the integration profile.

Not included: Sepolia, deployment, salt mining, gas CI.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
