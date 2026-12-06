## Sepolia Phase 4 evidence (D1): two protected attacks revert, two hookless pools drain

Evidence only. No change to `contracts/src`, `contracts/test`, `docs/interfaces.md` or `.github`. Details and all labels: `docs/evidence/m4-sepolia/phase4-summary.md`.

### The four transactions (DEMONSTRATED (SEPOLIA): each has a hash and a receipt)
| Attack | Hash | Block | Status | gasUsed | Result |
|---|---|---|---|---|---|
| DOT, protected | `0x2df1edb0...17c8` | 12275839 | 0 | 264203 | ControlDrift field 1 (wrapped by the hook's beforeSwap) |
| GALA, protected | `0xdecd028b...7976` | 12275909 | 0 | 133407 | VelocityExceeded (moved 5 x cap) |
| DOT, hookless | `0xfacebdf8...10c7` | 12275930 | 1 | 1221477 | 949895586242 raw mUSD drained, 9621 bps |
| GALA, hookless | `0xa93742bf...c5b2` | 12275950 | 1 | 483194 | 89506265119 raw mUSD drained, 906 bps |

Full hashes and Etherscan links are in the summary. Both drains equal the earlier local numbers (TESTED (LOCAL): 9621 and 906 bps) to the raw unit. The protected pools were not changed; both hooks and both token supplies were read before (`4.0-pre-attack-state.txt`).

### Notes
- Order: both protected attacks, then both drains (the drains change the shared tokens). Protected attacks used the N1 gas limits L = 2102014 (DOT) and 832402 (GALA), signed once with `cast mktx` and published once.
- The four fees sum to 398749895828480 wei, exactly the burner's balance decrease (no other balance change).
- Deviations, all stated in the summary: no fork rehearsal (N1 was `eth_call` on Sepolia); the 4.5 decode is inside the 4.4 files and is an `eth_call` at receipt block - 1, not a trace; the forge tee output has no hash, so hashes come from the (uncommitted) broadcast json and `cast receipt`.
- Second commit: corrections to two stale statements in `docs/sepolia-run-sheet.md` (the per-transaction gas cap; N1 done by `eth_call` on Sepolia, not on a fork).
- Not committed: `contracts/broadcast/`, `cache-script`, `signed-*.hex`. Every file was grepped for the RPC URL (0). Rotate the key (it appeared once in a Phase 2 tool output).
