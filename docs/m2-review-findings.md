# M2 adversarial review findings

Three independent reviewers ran as separate subagents. None of them wrote the M2 code, and each got only the gate code, the docs and the evidence for its lens.
- **U:** Uniswap v4 protocol engineer
- **S:** smart-contract security auditor
- **J:** ETHGlobal judge and skeptic

**Status values:**
- **FIXED**: with the test or run that proves it.
- **DOCUMENTED**: wording or labels changed, and the behaviour is unchanged.
- **OPEN**: needs the user, M2b or M3.
- **REJECTED**: with the reason.

No finding is closed without evidence.

---

## J: ETHGlobal judge and skeptic (completed)

| # | Sev. | Finding | Status | Evidence / action |
|---|---|---|---|---|
| J-1 | CRITICAL | **The README's pre-kickoff disclosure covers M1 only.** All M2 work (about 5.2k lines under `gates/`, including spikes ABI-compatible with the M3 harnesses) was also done before kickoff (17:00 UTC Dec 3; the logs run from 12:48Z to about 16:50Z). | **OPEN, NEEDS-APPROVAL (user only)** | The directive reserves anything touching eligibility or disclosure for the user, so the README was **not** edited. Item A1 in the approval list. |
| J-2 | MAJOR | **README security claims ignore M2 results.** "Excluded: UUPS proxies" is false: G5 shows a UUPS proxy declared U0 is accepted and its upgrade is invisible. The Ankr and F7 rows are stated without the T12 limits. | **OPEN, NEEDS-APPROVAL** | Proposed wording is in the final report. The README is not edited (pitch text is the user's call). |
| J-3 | MAJOR | **No gate shows a real v4 swap reverting on drift, or the pending → T → `poke` path.** The G5 "swap" is `G5StubSwapGuard.checkSwap()`, and G7's stub drift revert is never exercised. | **DOCUMENTED + OPEN (M3)** | `docs/gates.md` labels it "STUB swap check" and "STUB hook: gas only". It is listed as the first M3 deliverable in `docs/m3-prompt-recommended.md`. |
| J-4 | MAJOR | **The ENS-track path is not rehearsed:** no agent subnames, no key-scoped grant, no read via UniversalResolverV2 (the ENS app's path). G2-LIVE reads third-party names, one of them another Agentic Markets team's. | **PARTLY FIXED + OPEN (M2b)** | The G1 dry run now also reads back through **UniversalResolverV2** (see the final re-run log). Subnames, key-scoped grants and our own names need G1 **live**. G2-LIVE is labelled third-party. |
| J-5 | MAJOR | **The LP-exit agent via the Trading API may have no route on Sepolia** if the paused Breakwater pool is the token's only liquidity (PLAUSIBLE). | **OPEN, design item** | Agreed. G4 claims only request validity, not routing. Approval item A8: plan a second, unhooked route, or exit to the paired asset; make no "exits via the Trading API" claim before a live quote. |
| J-6 | MAJOR | **The one-command run never exited 0.** The G1 retry came afterwards, `expect_fail` accepted any failure, and G2-LIVE asserts third-party values at the latest block. | **FIXED (part) / DOCUMENTED (part)** | `expect_fail` now requires the exact text `137819 > 135000`. A full `run-gates.sh` re-run after all review fixes: **see "Final full run" below** (it is filled in only after that run happens). **Fork pinning: partly rejected.** publicnode does not serve older state reliably (`cast-three-level-walk.txt`: `block not found` at an older block), so G2-LIVE forks the latest block and logs the number. Third-party values can change, so they are replaced by our own names once G1 runs live. |
| J-7 | MINOR | **Docs don't match the logs, and evidence is mixed across runs.** G3 176/394 ms vs 171/388 in the log; the "5.45 s" has no log; the G1 log and JSON come from different runs; the G4 and G8 logs predate the last code edits; the pre-fix numbers have no raw output. | **FIXED** | G3 now quotes the log values, and the unsaved timing is withdrawn. Pre-fix numbers (131,606; 160,716/107,257; the G8 failure) are labelled "seen in terminal, raw output not saved". G1's log and JSON now come from the same run (`g1-dryrun-postreview.log`, block 12264234). Every gate is re-run once more in the final full run below. |
| J-8 | MINOR | **ENS cost figures stretched.** The 49,831 came from a 7-character record, not a 204-character manifest. The ~1.15M `setText` was a first write that also emitted `Linked`, which PLAUSIBLY makes it a one-time cost. | **FIXED (measurement added)** | The caveat is in gates.md §G7. Measured in `g1-dryrun-postreview.log`: the first `setText` costs 1,147,946 (2 logs, including `Linked`), a **second** costs **133,904**, and a 204-character manifest `resolve` is estimated at 50,485 (warm, including 21k intrinsic gas). F-G1-1 has been restated in `docs/gates.md`. |
| J-9 | MINOR | **The assessment contradicts itself** (3-level walk "to find", "not proven" vs measured, the "≤ 1/64" claim), and P9–P12 don't render as table rows. | **FIXED** | `m2-assessment.md` lines corrected; the blank line in `m2-proposed-interface-changes.md` removed. |
| J-10 | INFO | G5 on anvil is not independent evidence; the G1 negative check counted any exception as a rejection; there is no `FEEDBACK.md`. | **DOCUMENTED / FIXED / OPEN** | The anvil run is now described as "same fixtures, different node". The negative check now requires revert data starting `0x4b27a133` (`EACUnauthorizedAccountRoles`). `FEEDBACK.md` is an M4/M5 deliverable (Uniswap track) and is listed. |

**J's verdict:** done-when "met with caveats". J independently verified:
- M1 at 53/373/119 with an empty pending-reason diff;
- no env reads in `gates/`;
- no broadcast (grep for transaction send/broadcast options and `sendRawTransaction` found nothing);
- the G7, G2-LIVE and G5 numbers match the logs.

---

## U: Uniswap v4 engineer (completed)

**Method:** U re-ran G3 and G7 and reproduced the logs. U then wrote a scratch test outside the repo, whose control reproduced G7 within 82 gas.

**Verification:** every figure below in the "Evidence" column comes from **our own** re-run, `docs/evidence/g7/g7-postreview.log`, not from U's scratch numbers.

| # | Sev. | Finding | Status | Evidence / action |
|---|---|---|---|---|
| U-1 | MAJOR | **The F7 SSTORE was a same-value write.** `pin()` and the measured swap shared `block.timestamp`, so every non-NOOP overhead was **2,800 low**. | **FIXED** | `G7Gas.t.sol` warps 12 s before measuring. `test_G7_f7WriteChangesTheBucketSlot` asserts the old same-value write and the new changed write. New figures: MVP 56,291 → **59,091**; no-F3/F9 84,360 → **87,160**; TA full 137,819 → **140,619**. |
| U-2 | MAJOR | **The protected token was not a pool currency.** On a direct ERC-20 settle, the swap already pays the token's cold proxy reads, so G7 overstates overhead by about 9k there. TA full may then pass. | **FIXED (measured) + OPEN (decision)** | `G7GasRevisedTest`: in-pool minus not-in-pool = 9,009–9,012 in every cell. TA full is **131,688** in pool and **140,697** not in pool (MOCK Safe). The asserted gate keeps the conservative path; the choice is **P14**. |
| U-3 | MAJOR | **The MVP and no-F3/F9 PASS depend on the 1-admin, 2-minter fixture.** | **FIXED (measured) + OPEN (P13)** | +4,654–4,659 gas per member. 3+4 no-F3/F9 not in pool = **105,725 (FAIL)**. 8+8 MVP = **119,554 / 110,542 (FAIL)**. The gates.md status now says "PASS at 1+2 members". |
| U-4 | MINOR (PLAUSIBLE) | **The stub skips the State/pending reads the real `beforeSwap` needs** (≥ +2,100; PENDING path about +4.2k). | **DOCUMENTED + OPEN (M3)** | Stated as a margin in gates.md §G7. The M3 prompt requires the gas CI to include them. |
| U-5 | MINOR (PLAUSIBLE) | **The MOCK LZ endpoint is biased low** (a real default-library fallback is about +2,100 per eid). | **DOCUMENTED** | Not measured: EndpointV2 is not vendored, and adding it needs approval. Stated as a margin. |
| U-6 | MINOR | **G3 docs don't match the log** (176/394 vs 171/388 ms; the 5.45 s is unbacked). | **FIXED** | Same as J-7. |
| U-7 | MINOR | **The twin-noise explanation was wrong in direction.** | **FIXED** | The stated cause was removed from the code comment and from gates.md. The tolerance stays ±100. |
| U-8 | INFO | **G3 tests only exercise vendored library code; mineability carries no weight for C1.** | **DOCUMENTED** | gates.md §G7 "Risks affected". C1 is to be decided on function and gas. |
| U-9 | INFO | **Out of scope for G7:** claims, exact-output, native currency, fee-on-transfer, rebasing. ERC-6909 claims of the token move without the hook. Liveness: more than 8 members, or a getter over 30k, reverts every swap. | **DOCUMENTED + OPEN (P13)** | Liveness is folded into P13. The rest are listed as "not claimed". |

**Claims U tried to break and could not:**
- CREATE2 addresses from `0x4e59…` (recomputed independently with `cast keccak`);
- the rejection tests (exact revert data, positive controls);
- the cold-access method (EXTCODESIZE 2,695 cold vs 195 warm);
- the NOOP 4,701 and `afterSwap` +2,221 figures;
- reentrancy (STATICCALL only; the single own-slot write comes after all reads).

---

## S: Security auditor

*(pending: section filled when the reviewer reports)*

---

## Final full run

*(filled in after security-reviewer fixes, from one `gates/run-gates.sh` run)*
