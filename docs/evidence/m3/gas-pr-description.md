# Proposed PR description: d1/gas-ci -> main

Not posted: `gh` is not authenticated on this machine, and the GitHub connector returned 403. Title: "Gas CI on the real hook, P18/P19 prototype estimates, F7 cap versus depth".

## What

- **Gas CI for the real `BreakwaterHook`**, using the G7 method: `contracts/test/m3/HookGas.t.sol`.
- **P18/P19 gas estimates** on a test-only prototype copy: `contracts/test/m3/proto/HookP18P19Proto.sol` and `HookP18P19Gas.t.sol`.
- **An F7 cap versus pool depth table:** `contracts/test/integration/ReplayDOTCapDepth.t.sol`.
- **A decision memo:** `docs/gas-report.md`.

`BreakwaterHook.sol` is unchanged. So are the interfaces, `FieldIds.sol`, `docs/interfaces.md`, the vectors, the schemas, `abi/`, `dot.json` and the CI workflow. Raw output is in `docs/evidence/m3/gas-*.txt`.

## Gate (MEASURED, real hook)

The worst case at the cap is 10 minters in descending order, token not in pool, target 105,000 (unchanged):
- **steady: 86,566, PASS** (headroom 18,434);
- **with an F7 write: 89,546, PASS** (headroom 15,454).

The highest measured MVP cell is **HAS_EPOCH, 0+10 descending, with an F7 write: 92,450**. It is within the target, but only the matrix logs it; no test asserts it.

What the new m3 tests assert:
- **Gas:** one test asserts against the target, the gate.
- **Behaviour:** `test_proto_p18_shrinkIsDriftOnTheRealHookOnly`.
- **Method checks**, in every measurement: twin within ±100, role counts, and the F7 word changing (or not).

The matrix and the prototype test assert no target.

## "Not in pool"

The literal cell, where the token is not a pool currency, cannot be built: the real hook's `beforeInitialize` reverts `SpecMismatch`. It is measured with a test-only router that settles both sides in ERC-6909 claims and makes no ERC-20 call.

`PoolSwapTest` can't be used for this, because it reads `balanceOf` on both currencies before the hook runs. Not-in-pool minus in-pool is 2,498–2,500 in every cell, against 2,516 on the G7 U0 stub.

## P18 / P19 (ESTIMATE, prototype copy)

Same worst-case cell. Copy drift with both features off: +73.

| Variant | Overhead | Headroom |
|---|---|---|
| P19, with an F7 write | 95,296 | 9,704 |
| P18, steady | +62 over the real hook | — |
| P18 after a minter renounced | 102,536 | 2,464 |
| P18 after a renounce, with an F7 write | **105,518** | **over by 518** |
| Both, shrunk, with an F7 write | **111,204** | over |

A first P18 layout, a sorted list, cost 131,964 in the shrunk state.

## F7 cap versus depth (Replay 1b, mint of exactly the cap)

| Cap, % of the rDOT reserve | mUSD taken | Demo cap (about 509%) |
|---|---|---|
| 1% | 98 bps | |
| 2% | 195 bps | |
| 5% | 474 bps | |
| 10% | 906 bps | |
| demo cap | | 8,356 bps |

Each figure is per window, repeatable every window.

## For Jan

- **Decision options**, with cost and security effect: `docs/gas-report.md` §(d). No recommendation is made.
- **CI does not run the m3 or integration profiles**, so this gate is not in CI yet. The workflow was not edited.
- **Open questions:**
  - P18 scope: F2 only, or admins too as §11 says?
  - The P18 shrunk + F7-write path is 518 over the target.
  - P19 has no cap parameter in the spec.
  - P19 doesn't define how exact-output sells are capped.
  - P19's counter cannot reuse the F7 word, which has no free bits.

## Counts

| Profile | Total | Baseline part | New tests |
|---|---|---|---|
| default | 53 | 53 | — |
| pending | 121 | 121 | — |
| m3 | 56 | 52 | 4 |
| integration | 9 | 8 | 1 |

All green. `forge fmt --check` and `scripts/check-secrets.sh` are clean.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
