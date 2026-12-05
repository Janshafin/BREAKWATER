# Phase 4 summary: the four attacks on Sepolia (protected pools revert, hookless pools drain)

Chain: Sepolia (11155111). Signer: fresh burner keystore `breakwater-sepolia`, `0x575A92875ebf31A89674dD6788577572A42252c4`. Pools, hooks and tokens: `phase2-summary.md`.
Each attack transaction below has a real hash, so each is **DEMONSTRATED (SEPOLIA)**. gasUsed, block and status come from `cast receipt`.
Order followed (run sheet section 4): both protected attacks first (they revert and change nothing), then the two hookless drains.

## 1. The four attack transactions

| # | Attack | Transaction hash | Block | Status | gasUsed | Decoded error / drained amount | Etherscan |
|---|---|---|---|---|---|---|---|
| 1 | DOT, PROTECTED pool (nonce 36, gas limit 2102014) | `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8` | 12275839 | 0 (reverted) | 264203 | `WrappedError(hookDOT, beforeSwap, ControlDrift field 1, HookCallFailed)` | https://sepolia.etherscan.io/tx/0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8 |
| 2 | GALA, PROTECTED pool (nonce 37, gas limit 832402) | `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976` | 12275909 | 0 (reverted) | 133407 | `WrappedError(hookGALA, beforeSwap, VelocityExceeded, HookCallFailed)`; moved 19609785842369039708560, cap 3921957168473807941712 | https://sepolia.etherscan.io/tx/0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976 |
| 3 | DOT, HOOKLESS pool (nonce 38) | `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7` | 12275930 | 1 (success) | 1221477 | drained 949895586242 raw mUSD = **9621 bps** | https://sepolia.etherscan.io/tx/0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7 |
| 4 | GALA, HOOKLESS pool (nonce 39) | `0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2` | 12275950 | 1 (success) | 483194 | drained 89506265119 raw mUSD = **906 bps** | https://sepolia.etherscan.io/tx/0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2 |

Per-attack files: `4.4-protected-DOT.txt`, `4.4-protected-GALA.txt` (receipt, raw revert data, decode), `4.6-hookless-dot.txt`, `4.7-hookless-gala.txt` (raw forge output, then the appended hash, receipt and state read).

## 2. Against the local numbers (TESTED (LOCAL), run sheet 4.6 and 4.7)

| | Local | Sepolia | Same? |
|---|---|---|---|
| DOT hookless drain | 949,895,586,242 raw mUSD, 9621 bps | 949,895,586,242 raw mUSD, 9621 bps | yes, identical |
| GALA hookless drain | 89,506,265,119 raw mUSD, 906 bps | 89,506,265,119 raw mUSD, 906 bps | yes, identical |
| DOT protected | ControlDrift field 1 | ControlDrift field 1 | yes |
| GALA protected | VelocityExceeded | VelocityExceeded | yes |

bps = received x 10000 / hookless-pool mUSD reserve before (987262184075 by the script's round-down read), floor. mUSD has 6 decimals: 949,895.586242 mUSD and 89,506.265119 mUSD (test token, no value).

## 3. Reserves before and after (MEASURED: `extsload` on the PoolManager, position amounts rounded up, no unclaimed fees)

Before = `4.0-pre-attack-state.txt` (block 12275766). After = state reads appended to `4.6` (block 12275937) and `4.7` (block 12275955). The script's own lines round down and differ by 1 raw unit.

| Pool | token raw before | token raw after | mUSD raw before | mUSD raw after |
|---|---|---|---|---|
| DOT hookless | 196097858423690397085634 | 5181097858423690397085629 | 987262184076 | 37366597832 |
| DOT protected | 196097858423690397085634 | unchanged | 987262184076 | unchanged |
| GALA hookless | 196097858423690397085634 | 215648814908532329675066 | 987262184076 | 897755918957 |
| GALA protected | 196097858423690397085634 | unchanged | 987262184076 | unchanged |

Token supplies: DOT 430000000000000000000000 -> 5430000000000000000000000 (+5,000,000 minted by the attack); GALA 430000000000000000000000 -> 449609785842369039708560 (+19609785842369039708560 = 5 x cap). The attacker contracts hold the received mUSD (949895586242 and 89506265119 raw); it was not moved. Both hooks were ACTIVE, not quarantined, before the attacks (`4.0`); this phase did not call `poke` and did not read the hooks again after the attacks.

## 4. Cost and the burner balance (S8)

| Step | Fee paid (wei) |
|---|---|
| 1 DOT protected | 264361667111650 |
| 2 GALA protected | 133468341205635 |
| 3 DOT hookless | 662777084631 |
| 4 GALA hookless | 257110426564 |
| **sum** | **398749895828480** (about 0.0003987 ETH) |

Balance 99922937669069573 wei (block 12275766) -> 99524187773241093 wei (block 12275955): the decrease is exactly the sum of the four fees, so no other balance change (S8 clear). Nonce 36 -> 40. A reverted transaction pays only gasUsed x effective gas price; the maxFee x limit was only a balance requirement at signing.

## 5. Deviations from the run sheet (stated, none changes a result)

1. **4.3 fork rehearsal not run.** N1 was done by `eth_call` on Sepolia (`3-n1-*.txt`), not on a fork; no REHEARSAL file exists and nothing here is labelled REHEARSAL.
2. **4.5 merged into 4.4.** The decode (`eth_call` of the same to/data/from/gas limit at receipt block - 1) is inside `4.4-protected-DOT.txt` and `4.4-protected-GALA.txt`. It decodes the state just before the block; it is not the execution trace of the mined transaction (indexes 27 and 121 in their blocks).
3. **Signing.** The protected attacks were signed once with `cast mktx` and published once with `cast publish` (not the forge attack scripts). The `signed-*.hex` files are git-ignored and are not evidence. The hookless drains used the forge scripts with `--account ... --broadcast --slow`.
4. **Hashes of 3 and 4.** The forge console output (tee) contains no transaction hash; the hashes come from `contracts/broadcast/Attack*.s.sol/11155111/run-latest.json` (git-ignored, not committed) and were confirmed with `cast receipt`.
5. **gasUsed below G_min.** The protected attacks used 264203 and 133407 gas, below G_min of N1 (1051007 and 332402): G_min is the smallest gas limit at which the hook's bounded calls still run, not the gas consumed.
6. **State after Phase 4.** Both tokens are now changed (the DOT attacker keeps the admin and minter roles, the GALA supply grew), so a protected attack repeated now would only be a side observation. The protected pools themselves are untouched.

## 6. Labels

- Transactions 1 to 4 above, with the decoded errors and the receipts: DEMONSTRATED (SEPOLIA).
- `4.0-pre-attack-state.txt`, the state reads and the pool numbers of section 3: MEASURED (read-only).
- The local drain numbers and the expected errors: TESTED (LOCAL) (earlier dry run), only compared with, never replacing, the Sepolia result.
- The fee arithmetic of section 4: derived from the receipts.
- The RPC key appeared once in a tool output in Phase 2 (`phase2-summary.md` section 7); no saved file contains it (grep 0 on every file of this branch). Rotate the key.
