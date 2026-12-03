# Reviewer 2: adversarial review of the decision fixes (`ef0841c..HEAD` at 2026-12-04)

An independent subagent (read-only on existing files) wrote this report. Its tool refused to write the file, so the main session saved its final message here unchanged in substance. Its raw logs are next to this file. Its PoC test files were moved to `poc/*.sol.txt`, so `gates/run-gates.sh` does not compile them (R2-9). The main session's disposition of each finding is at the end.

**Result:** no CRITICAL or MAJOR finding. 6 MINOR (4 CONFIRMED by test or command, 1 CONFIRMED by reading docs against code, 1 PLAUSIBLE) and 3 INFO.

| id | sev. | finding | label | evidence | suggested fix |
|---|---|---|---|---|---|
| R2-1 | MINOR | `G5Reader.assertReadable` (U0) accepted addresses with no code: a never-touched address (pin 0), a funded EOA (pin `keccak("")`) and precompile `0x02`, because the walk scans 0 bytes. In a real constructor the F1/F2/F7 reads on such an address would revert `FieldUnreadable`, so the gap was open only if every such field could be masked | CONFIRMED | `test_R2_1_codelessAndPrecompileAcceptedAsU0` PASS (`g5-poc.log`) | Require `token.code.length > 0` |
| R2-2 | MINOR (doc) | "Not reachable for an accepted token" overclaims: a token with no DELEGATECALL that CALLs an owner-settable ledger is accepted as U0, and swapping the ledger credits 1e30 with `totalSupply` and the U0 fh4 unchanged. This is the documented S-12 facade route, but it re-opens (a)/(a′) (bounded by F7 only) and (c) (unbounded) | CONFIRMED | `test_R2_2_facadeAcceptedAsU0_thenLedgerSwapStealthCredit` PASS | "Not reachable through proxy patterns; a CALL-based facade (S-12, not claimed) re-opens them", in gates.md, README and P7 |
| R2-3 | MINOR | The asserted MVP_U0 figure at the cap is the sort's best case (members in ascending order). With the same method, 2+8 descending is 80,122 and 0+10 or 10+0 descending is **87,548** (+29%). Still ≤ 105k, but 67,639 and +4,062 per member are not upper bounds | CONFIRMED | `test_R2_5_worstCaseSortOrderAtCap` (`g7-poc.log`) | Add a descending single-role case to the asserted gate; quote about 87.5k at the cap |
| R2-4 | MINOR | 11 admins are refused with `FieldUnreadable(1)`, not `(2)` as the code comment and gates.md say: the per-role bound trips on F1 first. Still fail-closed; boundaries 10+0 / 0+10 accepted, 10+1 / 0+11 refused with F2 | CONFIRMED | `test_R2_4_…`, `test_R2_HOLDS_capBoundaries` PASS | Compare both counts first, or document "F1 or F2" |
| R2-5 | MINOR (doc) | U-9 is marked FIXED, but above the cap every swap still reverts, permanently even after notice (P13's own text), and U-9's 30k-getter half is not addressed | CONFIRMED (docs vs code) | `m2-review-findings.md` U-9 row | Status: decided cap, fail-closed above it; liveness and the 30k getter limit not fixed |
| R2-6 | MINOR (doc) | "Minting is rate-bounded by the F7 cap per window" bounds only the **net** `totalSupply` increase: F7 counts `supply - last` only when supply grew and resets `last` at each observation, so mints offset by burns in the same window are not counted | PLAUSIBLE (code reading) | `G7StubHook.sol` `_f7` | "The net `totalSupply` increase between observations is bounded by the F7 cap" |
| R2-7 | INFO | The U2 refusal lives in a gate fixture (`G5Fixtures.sol`); the library still computes U2 hashes, and G7's `MVP_U0` `pin()` does not run the walk. S-1 is fixed at gate level only until M3's constructor does the same | CONFIRMED (reading) | files named | M3: refuse unless U0, the token has code and the walk passes |
| R2-8 | INFO | The P22 test exercises a harness around `G7Read.call`, not a hook path; the cap tests use `pin()` for the constructor. Both say so | CONFIRMED (reading) | `G7StrictRead.t.sol`, `G7RoleCap.t.sol` | Optional: a TA_FULL swap with a codeless Safe expecting `FieldUnreadable(3)` |
| R2-9 | INFO | `run-gates.sh` runs plain `forge test` in g5, so it would pick up the PoC file (38 passed, 1 skipped instead of 34) | CONFIRMED | `g5-poc.log` | Move the PoC file before the next recorded run |

**Claims the reviewer tried to break and could not:**
- **U2-a:** class ids 1–5 and 255 refused; pins [1]/[2] ignored for U0; the S-1 proxy refused under every class before and after the attack.
- **Metamorphic CREATE2:** blocked by EIP-6780. The walk does not refuse SELFDESTRUCT, but under `--isolate` a later-transaction `kill()` leaves the code, so redeploy never opens.
- **EIP-7702:** by reading; the S-2 test passes.
- **Role cap:** 9, 10 and 1+9 accepted; 2+9, 1+10, 10+1 and 0+11 refused; grown to 11 reverts swaps while LP removal works; the check runs at `pin()` and every swap; no overflow.
- **Gas honesty (apart from R2-3):** U0 token and hook cooled; measured swap in a later block than `pin()`; the twin is the same token's hookless twin; targets untouched. Every G7 figure in gates.md appears verbatim in `docs/evidence/m2-decisions/g7-figures.log`.
- **TA-full drift:** reverting only the P22 line gives 140,881, reproducing the +276 step to 141,157 (`p22-prefix-check.log`).
- **P22 and P21 fail on pre-fix code** (`p22-prefix-check.log`, `p21-prefix-check.log`: 5 failures, 45 passes).
- **M1 no regression** (`m1-regression.log`): forge 53/53, vitest 380/380, 119 pending with the same histogram.
- **"Bounded, not blocked" vs T12(c):** README and gates.md keep T12(c) UNBOUNDED for U2 and say balance credits are not bounded; only the scoping in R2-2 and R2-6 is off.

**Files the reviewer created:** `poc/G5Reviewer2.t.sol.txt`, `poc/G7Reviewer2.t.sol.txt` (moved from `gates/g5/test/` and `gates/g3g7/test/`), `g5-poc.log`, `g7-poc.log`, `p22-prefix-check.log`, `p21-prefix-check.log`, `m1-regression.log`.

## Disposition (main session, 2026-12-04)

| id | Action | Evidence |
|---|---|---|
| R2-1 | **FIXED.** `assertReadable` refuses U0 when `token.code.length == 0` | `G5U0Only.t.sol` `test_U0Only_R2_1_codelessAndPrecompileRefused` (the PoC shows the pre-fix acceptance); G5 35/35 |
| R2-2 | **FIXED (docs).** The T12 wording now says "not reachable through proxy patterns; a CALL-based facade (S-12, not claimed) re-opens them" | `docs/gates.md` §G5, README, P7 |
| R2-3 | **FIXED.** The asserted gate also measures 0+10 and 10+0 in descending order, with pools in `setUp` (the PoC created its pool inside the test, the method error G7 corrected earlier). Worst case **87,508** (0+10) / 87,504 (10+0), PASS ≤ 105k; headroom 17,492 | `G7GasRevisedTest.test_G7R_u0MvpAtCap_within105k`; `g7-after-r2-fixes.log` |
| R2-4 | **DOCUMENTED, not changed** (a change would move every G7 figure again). Above the cap the error is `FieldUnreadable(1)` or `(2)`; both fail closed. The reviewer's tests are ported | `G7RoleCapTest` `test_Cap_R2_4_elevenAdminsRefusedWithF1`, `test_Cap_R2_singleRoleBoundaries`; comment in `G7StubHook.sol` |
| R2-5 | **FIXED (docs).** U-9: cap DECIDED; liveness above the cap and the 30k getter limit are OPEN | `docs/m2-review-findings.md` U-9 |
| R2-6 | **FIXED (docs).** "The net `totalSupply` increase between observations is bounded by the F7 cap" | `docs/gates.md` §G5, README |
| R2-7 | **Recorded for M3** in the M3 prompt (constructor: U0, code present, walk passes) | `docs/m3-prompt-recommended.md` |
| R2-8 | **Accepted as is** (both tests say what they stand in for). Optional test not added | — |
| R2-9 | **FIXED.** PoC files moved under `poc/` | — |
