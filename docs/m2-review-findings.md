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
| J-1 | CRITICAL | **The README's pre-kickoff disclosure covers M1 only.** All M2 work (about 5.2k lines under `gates/`, including spikes ABI-compatible with the M3 harnesses) was also done planned before kickoff (17:00 UTC Dec 3; the logs run from 12:48Z to about 16:50Z). | **OPEN, NEEDS-APPROVAL (user only)** | The directive reserves anything touching eligibility or disclosure for the user, so the README was **not** edited. Item A1 in the approval list. |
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

## Status update for J and U after reviewer S (2026-12-03, after kickoff)

The rows above are unchanged. This table records where each item that was not closed now stands.

| # | Now | Evidence / where |
|---|---|---|
| J-1 | **OPEN, NEEDS-APPROVAL.** Disclosure wording drafted, with two options. The timeline uses UTC file times | `docs/m2-decisions-needed.md` §4.1–4.2 |
| J-2 | **OPEN, NEEDS-APPROVAL.** Corrections drafted, **extended by S-1** (the U2 Ankr row is no longer "blocked" against the ProxyAdmin owner) | `docs/m2-decisions-needed.md` §4.3 |
| J-3 | **OPEN (M3)**, unchanged. First M3 deliverable | `docs/m3-prompt-recommended.md` |
| J-4 | **OPEN (M2b)**, unchanged. M2b was not run (directive) | — |
| J-5 | **OPEN, design.** Recommendation recorded with P8 | `docs/m2-decisions-needed.md` §3, P8 |
| J-6 | **FIXED** by the final full run from clean | §"Final full run" below |
| J-10 | `FEEDBACK.md` is still **OPEN (M4/M5)** | — |
| U-1, U-3 | **Superseded figures:** the S-4 fix adds +32 gas to every non-NOOP cell (MVP 59,123; no-F3/F9 87,192; TA full 140,651; 8+8 MVP 119,586). The +4,654–4,659 per member and the 9,009–9,011 in-pool delta are unchanged | `docs/evidence/g7/g7-post-s4.log` |
| U-2 | **OPEN (P14)**: TA full is 131,720 in pool and 140,729 not in pool (post-S-4) | same |
| U-4, U-5 | **DOCUMENTED**, unchanged | — |
| U-9 | **Cap DECIDED (P13: 10 members in total) and applied in the G7 stub; not FIXED** (reviewer 2, R2-5): above the cap every swap still reverts, permanently, even after notice, and the 30k getter limit is not addressed. **Both stay OPEN.** 9 and 10 members accepted, 11 refused at deploy, grown to 11 fails closed with LP removal working (`G7RoleCapTest`, `docs/evidence/g7/g7-cap-u0.log`). The LP-exit half was first verified by `test_S_LPexit_nineMinters_…`, now `test_S_LPexit_elevenMembers_swapsRevert_removalStillWorks` | `gates/g3g7/test/G7ReviewerS.t.sol` |

---

## S: Security auditor (completed after kickoff, 2026-12-03 about 17:10–17:35 UTC)

**Method:**
- S ran as a separate subagent that wrote none of the code.
- It worked read-only on the repo and wrote proofs of concept (PoCs) in a scratch copy of each gate.
- Its report, logs and PoC sources are saved in `docs/evidence/reviewer-s/` (`REPORT.md`, `*-reviewerS.log`, `poc/`).

**Verification:**
- I re-ran every PoC myself: **14/14 PASS**, in `docs/evidence/reviewer-s/orchestrator-rerun.log`.
- I then ported the PoCs into the gate projects, so `gates/run-gates.sh` exercises them:
  - `gates/g5/test/G5ReviewerS_*.t.sol`;
  - `gates/g3g7/test/G7ReviewerS.t.sol`;
  - `gates/g2/test/G2ReviewerS.t.sol`.

**ID note:** S's PoC test names use internal numbers, which do not match the finding IDs. Each ported file has a header comment that maps them.

**Test naming:**
- `_OPEN_` tests **pass because the gap exists**. They are recorded negative results, like the existing Q4 test.
- `_FIXED_` tests prove a fix.

**Scope:** every CONFIRMED finding is confirmed against the **spike/stub** code (`G5UpgradePathLib`, `G5StubSwapGuard`, `G7StubHook`, `G2ManifestReader`), not against a hook; M3 doesn't exist.

| # | Sev. | Finding | Status | Evidence / action |
|---|---|---|---|---|
| S-1 | **CRITICAL** | **U2 F4 can be bypassed permanently with only the ProxyAdmin-owner key.** In one transaction: `ProxyAdmin.upgrade(proxy, Evil)` → `changeProxyAdmin(proxy, EOA)`. ProxyAdmin is then no longer the proxy's admin, so its `getProxyImplementation` / `getProxyAdmin` staticcalls reach `Evil`, which returns the **original** values. fh4, both codehashes and `assertReadable` still match. `Evil` then also controls `totalSupply` and role reads (F1, F2, F7). A 1e30 stealth credit passes `checkSwap()` and still passes a day later. Variant S-1b lies only to ProxyAdmin, which defeats a direct `implementation()` probe. **This breaks** gates.md's A-U2 claim ("changeProxyAdmin → FieldUnreadable"; true only for honest implementations), T12(a) "BLOCKED by F4", and the README's Ankr row | **FIXED in the G5 gate by refusing U2 at deploy (decision P15 = U2-a, jan 2026-12-03; "U0 only")** | `gates/g5/test/G5Fixtures.sol` `assertReadable` (what the constructor runs) accepts U0 only, through the P6 walk with the S-2 check; every other class reverts `UnreadableUpgradePath`. Tests: `G5U0Only.t.sol` (a U2 proxy is refused; the same proxy declared U0 is refused; after `upgrade(Evil)` + `changeProxyAdmin(outsideWallet)` no class 0–4 and no U0 declaration is accepted; a plain token is accepted; U1/U3/U4 unchanged) and `G5ReviewerS_S1.t.sol` (`test_S1_FIXED_attackPathCannotFoolDeploy_U2Refused`, `test_S1b_FIXED_selectiveLiar_deployStillRefused`, renamed from `G5ReviewerS_OpenS1.t.sol`). The library-level U2 read is still fooled by S-1; the test records it, which is why U2 is refused. G5: 34/34 (`docs/evidence/g5/g5-u0-only.log`); 35/35 after reviewer 2's R2-1 fix (U0 must have code). **Expectation changes M3 must make under U2-a (pending tests not edited; histogram unchanged):** `unit/UpgradePath.t.sol` `test_M3_U2_*` (6 tests), `test_M3_U_assertReadableAcceptsU0AndU2`, `…RefusesAProxyAdminThatDoesNotAdministerTheToken`, `…RefusesProxyAdminCodehashMismatch`; `hook/HookConstructor.t.sol` CT02, CT07, CT08, CT09; `hook/HookSwapPath.t.sol` `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4`; the fixture `utils/BreakwaterFixture.sol` `TokenKind.U2_PROXY` |
| S-1′ | **CRITICAL** (same root) | **Two deploy-time routes into U2:** (i) a fake `aux` that returns constants is accepted, and a later real upgrade is invisible; (ii) a UUPS proxy whose implementation answers `implementation()`/`admin()` is accepted as U2 with a real ProxyAdmin. So gates.md's "direct-admin UUPS declared U2 → refused" holds only for honest implementations | **FIXED by the same U2 refusal** (P16 is moot under U2-a and stays OPEN for jan) | `G5ReviewerS_S1prime.t.sol` (renamed): `test_S11_FIXED_fakeAuxRefusedAtDeploy`, `test_S12_FIXED_lyingUupsRefusedAtDeployUnderU2AndU0` (the lying UUPS is also refused when declared U0, by the P6 walk) |
| S-2 | MAJOR | **An EIP-7702-delegated EOA declared U0 passes the P6 opcode walk:** EXTCODECOPY returns only the 23-byte designator, and the delegate's code DELEGATECALLs a storage pointer. EXTCODEHASH and fh4 stay pinned while behaviour changes | **FIXED (candidate P6 code) + P6 amendment** | `G5BytecodeWalker.isDelegationDesignator` / `refusesU0` (`gates/g5/src/G5UpgradePathLib.sol`). Tests in `G5ReviewerS_S2.t.sol`: `test_S2_scanAloneMissesA7702Account_recordedGap` (the gap in `scan` alone) and `test_S2_FIXED_refusesU0RejectsDelegationDesignator`, which checks the 7702 account is refused, DELEGATECALL code is refused, and plain code is accepted. Runs under `vm.setEvmVersion("prague")`; the gate project stays **cancun**. `scan` is unchanged, so its cost (2,982,332 worst case) still holds (`g5-local-post-s.log`) |
| S-3 | MAJOR | **F7 has no recovery path.** A mint above the cap blocks swaps **forever**, because the checkpoint advances only on a successful swap, and the spec's reopen rules (R1/R4/R6, S5a) don't fit a pure supply event. If the token has a permissionless mint path (OFT inbound, wrappers, LSTs), a non-issuer can trigger it; if M3's `poke()` quarantines on F7, a flash loan may do it (PLAUSIBLE, depends on M3) | **OPEN, NEEDS-APPROVAL (spec/M3), proposals P17 + P23** (no decision covers it; jan asked for the exit behaviour as a proposal: P23) | `G7ReviewerS.t.sol` `test_S3_OPEN_f7_overCapMintBlocksSwapsForever` (blocked one year later); `test_S3_P23_f7Tripped_swapsRevertVelocityExceeded_removalStillWorks` (LP removal works while tripped). Options: define F7 failure as a state transition with a defined exit; refuse tokens with permissionless mint paths, or require HAS_EPOCH for them. Affects the GALA replay (S3) |
| S-4 | MINOR | **The stub's F7 bucket `\| 1` underflows:** the stored timestamp is forced odd, so a second swap in the same block at an **even** timestamp panics (0x11). All 118/118 Sepolia timestamps in our evidence are even. Also, the packing silently truncated wide values | **FIXED** | `gates/g3g7/src/G7StubHook.sol`: the marker moves to bit 255, and supply must be < 2^127, else `FieldUnreadable(7)`, checked right after the read. Tests: `test_S4_FIXED_evenTimestamp_secondSwapSameBlockOk`, `test_S4_FIXED_supplyAbove127BitsIsUnreadable`, and the odd-timestamp control. **The fix costs +32 gas in every G7 cell** (MVP 59,091 → 59,123; no-F3/F9 87,160 → 87,192; TA full 140,619 → 140,651), in `docs/evidence/g7/g7-post-s4.log`. All quoted figures are updated. Width V-rules for M3 (`velocityCap < 2^96`) go into P17 |
| S-5 | MINOR | **Any single role member can pause swaps by calling `renounceRole`** (shrinking the set is drift). A low-privilege minter (an ops key or a bridge) can force an outage of at least T. Non-issuers cannot **grow** a set | **OPEN, NEEDS-APPROVAL (spec F2 semantics), proposal P18** (not covered by a decision; the P13 cap does not change it) | `test_S5_OPEN_singleMinterRenounce_pausesSwaps`. Option: treat a strict subset of the pinned set as non-drift for F2 (removal only reduces power) |
| S-6 | MINOR | **`labels`, `dnsName` and `node` are independent reader inputs.** With a DNS-keyed resolver (like the live one), the reader walks the canonical name but returns a **shadow** name's manifest with `ok = true`. This extends P9 | **OPEN, NEEDS-APPROVAL, P9 extended** (not covered by a decision) | `G2ReviewerS.t.sol` `test_S6_OPEN_labelsAndDnsNameAreNotBound`. Fix: take `labels` only, and derive `dnsName` and `node` on chain in the constructor. That changes the reader's signature, so it is **not applied** in M2 |
| S-7 | INFO | **The ENS-sourced notice can diverge from the hook's view:** a resolver may answer per caller, and a removal and re-add between pokes is not visible as a cancellation | **DOCUMENTED** | M3/M4 rule: LP agents, MCP and the UI take the notice from the hook's `ManifestPending` / `status()`, never from ENS. Added to the M3 prompt |
| S-8 | MINOR | **`parseManifest` accepted all-zero hashes**, which collide with the "none" sentinel | **FIXED in the spike and in the M1 TS parser + spec proposal P21** (no pending test conflicts) | `gates/g2/src/G2ManifestReader.sol`: any zero hash → `ok = false`. Test: `test_S8_FIXED_zeroHashManifestIsMalformed` (4 cases plus a positive control). **Expectation changes (reason S-8):** the reference parser `G2Ref.refParse` mirrors the rule, and `testFuzz_G2M_parseRoundTripsAnyHashes` now expects `ok = false` when any hash is zero; its first run after the fix failed on exactly that counterexample. G2 offline: 55/55 (`docs/evidence/g2/g2-offline-post-s.log`). **M1 TS (task 4):** `parseManifest` returns null and `formatManifest` throws on a zero hash; 7 new tests in `packages/fingerprint/test/manifest.test.ts` (5 fail on the pre-fix parser); TS 380/380 (`docs/evidence/p21-p22/ts-manifest-zero-hash.log`) |
| S-9 | MINOR | **The strict `G2BoundedCall.read` returned 0 bytes without reverting** for a codeless target, which contradicts its own header | **FIXED in the spike + spec proposal P22** (amends A-B2; no pending test conflicts) | `read` now reverts `FieldUnreadable` on an empty return. Test: `test_S9_FIXED_strictReadOnCodelessTargetIsUnreadable`. **Same fix in the G7 stub's `G7Read.call` (task 4):** `G7StrictReadTest` (fails on the pre-fix code; +276 gas in TA full, `docs/evidence/p21-p22/g7-strict-read.log`) |
| S-10 | MAJOR | **T12 is not a same-transaction problem:** any drift restored between two observations is invisible. (a′) and (b) repeat every window, so the total is unbounded. The worst case for T12(c) and S-1 is the pool's whole paired-asset liquidity. **A cheap bound needs no `afterSwap`:** a per-window sell-volume cap in `beforeSwap` (from `amountSpecified`), reusing the F7 word. This undercuts the "a bound needs F8" link (C1/P5) | **DOCUMENTED (wording, decision P7) + P19 OPEN** | Analysis only. Wording per jan ("bounded, not blocked"), scoped in `docs/gates.md` §G5 "T12 wording": on an accepted (U0) token, restore-before-swap through mint or role changes is rate-bounded by the F7 cap per window and repeatable each window, so the total over many windows is not bounded; balance credits that leave `totalSupply` unchanged (S-12) are not bounded. The mitigation (P19, a per-window sell cap) is not approved and stays OPEN |
| S-11 | MINOR | **Whoever controls the ENS name controls liveness:** repeated REPLACED cycles keep the pool PENDING and pause adds; after a quarantine, the same party decides whether reopen is possible. A squatter alone cannot legitimise drift | **OPEN (spec/M3) + DOCUMENTED** | Trust root to be documented: name expiry, parent owner and subregistry. Option: bound consecutive REPLACED cycles. Listed under P20 |
| S-12 | INFO | **Coverage gaps beyond DELEGATECALL:** a facade token that CALLs an owner-settable ledger; the U2 implementation's code is never walked; role members and the ProxyAdmin owner can be contracts whose internals change | **DOCUMENTED** | Listed as "not claimed" in gates.md §G5. Option for M3: also walk the U2 implementation at deploy (P20) |
| S-13 | INFO | **`fieldMask` can mask F2 on an AccessControl token**, and mint authority under another role id is invisible except through F7. The stub's F3 truncates dirty Safe address words (F3 is cut) | **OPEN, NEEDS-APPROVAL (V-rule), P20** | Option: the constructor probes `getRoleMemberCount(MINTER_ROLE)` and refuses to mask F2 when the count is > 0 |

**Claims S tried to break and could not** (from S's report; the ones that are also in ported tests were re-checked by me):
- **Returndata bombs:** in all three spikes, the copy happens only after a `returndatasize ≤ maxRet` check in assembly.
- **Caller-gas starvation (63/64):** no silent `ok = false`. 3,366 starved budgets all reverted in the caller. Ported as `test_S_claim_callerStarvationNeverYieldsSilentNotOk`. M3 should still add a `gasleft()` guard.
- **Malformed or short ABI data and dirty address bits:** fail-closed.
- **Codeless registries, resolvers and getters:** not ok, or `FieldUnreadable`.
- **LP exit:** with 9 minters every swap reverts, yet removal and zero-delta `modifyLiquidity` succeed. Ported as `test_S_LPexit_nineMinters_swapsRevert_removalStillWorks`; after the P13 cap of 10 it is `test_S_LPexit_elevenMembers_swapsRevert_removalStillWorks` (1 + 10 members).
- **Non-issuer growth of an AccessControl role set:** impossible.
- **Metamorphic CREATE2 contracts:** blocked by EIP-6780. This is by reasoning.
- **A text record written in the same block as a swap:** no effect; swaps never read ENS.
- **Backdating `firstSeen` by flip-flopping:** not possible.
- **Reentrancy:** STATICCALL only, and the single SSTORE comes after all reads.

---

## Final full run

**When and how:** 2026-12-03, after kickoff, after all reviewer-S fixes, from clean (`rm -rf contracts/out* contracts/cache*`). One run of each script, one after the other.

| Script | Exit | Result | Log |
|---|---|---|---|
| `scripts/m1-verify.sh` | **0** | 10/10 gates PASS; 53 Solidity, 373 TS; 119 pending, failure reasons identical to phase 0 | `docs/evidence/m2-final/m1-verify-post-s.log`, `pending-failure-reasons-post-s.txt` |
| `gates/run-gates.sh` | **0** | every line PASS, except G7 TA full = FAIL-AS-RECORDED (`140651 > 135000`). G1 dry run passed on the first attempt | `docs/evidence/m2-final/run-gates-post-s.log` |

The details are in `docs/gates.md`, section "Final full run after reviewer S". **J-6 is closed by this run.**

## Reviewer 2 (2026-12-04): the decision fixes, `ef0841c..HEAD`

Full report and the disposition of each finding: `docs/evidence/reviewer-2/report.md`. No CRITICAL or MAJOR finding.
- **FIXED with a test:** R2-1 (a codeless address or precompile was accepted as U0) and R2-3 (the asserted gas used the sort's best case; the worst case at the cap is 87,508, PASS).
- **Docs corrected:** R2-2 (the facade route re-opens the upgrade paths), R2-5 (U-9 is decided, not fixed) and R2-6 (F7 bounds the **net** increase).
- **Documented:** R2-4 (above the cap the error can be `FieldUnreadable(1)`).
- **Recorded for M3:** R2-7. **Accepted as is:** R2-8. **Fixed:** R2-9.

## Status update after jan's decisions (2026-12-04)

Source: register rows in `docs/m2-decisions-needed.md` §0, "jan 2026-12-04". The spec text was applied in commit 91c78bf, and the diff is in `docs/evidence/m2-decisions/interfaces-diff.txt`. This table supersedes the Status column above for these rows. "Specified" means the rule is now in `docs/interfaces.md`; the hook that enforces it is M3 and not built.

| Finding | New status | Basis |
|---|---|---|
| S-3 | **SPECIFIED (P17 + P23, R11)**; the hook behaviour is M3 | `interfaces.md` §11 F7 rule; V14 and C7 in §2. The swap revert and LP exit are MEASURED on the stub. The poke and reopen parts are THEORETICAL |
| S-5 | **ACCEPTED, conditional (P18, R13)** | M3 measures the subset compare at the cap. If it doesn't fit, it stays a documented known limit |
| S-6 | **SPECIFIED (P9 with `labels`, R15)** | `interfaces.md` §2 C5 |
| S-7 | **SPECIFIED (P20, R16)** | §11 "notice source" |
| S-8 | **SPECIFIED (P21, R10)** | `interfaces.md` §3.5 |
| S-9 | **SPECIFIED (P22, R10)** | `interfaces.md` §11. Pending assumption A-B2 is amended for M3 (listed in the M3 prompt) |
| S-10 | **DOCUMENTED (P7); mitigation P19 DEFERRED (R14)** | It is adopted in M3 only if its gas fits |
| S-11 | **DOCUMENTED (P20, R16)** | §11 trust root. A bound on consecutive REPLACED cycles is **not specified** |
| S-12 | **DOCUMENTED; coverage NOT CLAIMED (R27)** | README "Known limits" |
| S-13 | **SPECIFIED (P20, R16)** | §2 C4, the F2 mask guard |
| U-2 | **DECIDED (P14, R12)** | The conservative path defines the G7 gate. No Safe dependency |
| U-3, U-9 | **Cap DECIDED (P13) and SPECIFIED** (`MAX_ROLE_MEMBERS = 10` in total, §2 C3). Liveness above the cap is a **known limit** (R26, README) | The 30k getter limit (F3, not read in the MVP), register R26b, was **DECIDED 2026-12-04: a documented limit** (README "Known limits") |
| U-4 | Unchanged: **DOCUMENTED + OPEN (M3)** | — |

## Finding from gate run 3 (2026-12-04)

| ID | Severity | Finding | Status | Evidence |
|---|---|---|---|---|
| F-R3-1 | MAJOR (false refusal; not a bypass) | **The P6/C1 opcode walk refuses honest tokens through solc's CBOR metadata trailer.** In run 3, G5 `test_U0Only_plainTokenAccepted` failed with `UnreadableUpgradePath()` on `G5MockTokenV2`, which run 2 accepted. The code is unchanged. Its metadata hash changed because the imported `FieldIds.sol` changed (`MAX_ROLE_MEMBERS` 8 → 10), and the new hash has `0xf4` at an opcode-aligned offset (4003, trailer from 3993). The walk logic did not regress: run 2 passed by luck. ESTIMATE: about 9.5% of random hashes trigger it | **DECIDED (a), jan 2026-12-04 (R29): a known limit.** The walk is unchanged. The refusal is pinned on the frozen bytes (`gates/g5/test/G5KnownLimitTrailer.t.sol`). The G5 positive control is built with `bytecode_hash = "none"` (`docs/evidence/m2-decisions/g5-p24/`). README "Known limits". Original status: OPEN (P24, R29) | `docs/evidence/m2-decisions/g5-metadata/walk-v2.txt`, `trailer-rate-estimate.txt`, `docs/evidence/m2-decisions/run3/run-gates.log` |
