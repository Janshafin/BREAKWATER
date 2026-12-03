# Recommended M3 prompt (DRAFT — do not run until the user approves M3)

> **M3 must not start until the user explicitly approves it.** No bracketed choices remain; they were filled in from the register.

## GATE: M3 starts only when no row below is OPEN (DEFERRED and BLOCKED rows do not stop it)

Statuses mirror `docs/m2-decisions-needed.md` §0, the register, which is the source of truth. A row is **DECIDED** (source quoted there), **OPEN** (needs jan), **DEFERRED** (parked by jan, 2026-12-04) or **BLOCKED** (waits on someone else). **If any row is OPEN, stop and ask jan. Do not choose a default.** A **DEFERRED** row does not stop M3, and neither does a BLOCKED row whose "M3 impact" says so. Neither counts as decided: do not act on it, and do not claim it is resolved.

| # | Decision | Register | Status (2026-12-04) | M3 impact |
|---|---|---|---|---|
| G-1 | README pre-kickoff disclosure: Option 1 or Option 2 (under Option 2, M3 starts only after the re-derivation) | R18 | **DEFERRED** (jan 2026-12-04) | Does not stop M3. The README disclosure section stays unchanged |
| G-2a | ETHGlobal eligibility (X18): asked | R19 | **DEFERRED** (jan 2026-12-04) | Does not stop M3 |
| G-2b | ETHGlobal eligibility: answered | R20 | **BLOCKED** (ETHGlobal) | Blocks the submission, not M3 |
| G-3a | G7: role cap N = 10 total; the 105k / 135k targets unchanged | R4, R5 | **DECIDED** ([D]) | Gas CI at 10 members |
| G-3b | G7: which settlement path defines the gate; a real-Safe dependency (P14) | R12 | **DECIDED** (jan 2026-12-04) | The conservative path defines the G7 gate; no Safe dependency |
| G-4 | T12 wording "bounded, not blocked"; three flags (P7, P5) | R7, R8 | **DECIDED** ([D]) | Three flags; no F8 |
| G-5 | Q4: the opcode walk with the 7702 check (P6) | R6 | **DECIDED** ([D]) | Constructor runs `refusesU0` |
| G-6a | P21 / P22 in code | R9 | **DECIDED** ([T]) | Port to `ManifestReader` / `BoundedCall` |
| G-6b | P3, P4, P9 (+S-6), P10, P11, P20; P21 / P22 spec text | R10, R15, R16 | **DECIDED** (jan 2026-12-04) | Applied in `interfaces.md` (V13, C1–C7, §3.5, §11) |
| G-7 | Reviewer S findings: S-3 (P17/P23), S-5 (P18), S-6 (P9), S-10 mitigation (P19), S-11, S-13 (P20) | R11, R13–R16 | **DECIDED** (jan 2026-12-04) | P18 conditional on gas; P19 deferred to measurement |
| G-7b | P12 and P16 (moot under U2-a): withdraw or keep | R17 | **DECIDED** (jan 2026-12-04) | Withdrawn |
| G-8a | The approved proposals are applied to `docs/interfaces.md`, the vectors regenerated, all three implementations green | R22a | **DECIDED** (jan 2026-12-04) | Done: commit 91c78bf; `docs/evidence/m2-decisions/interfaces-diff.txt` |
| G-8b | D1–D4 review and approve `docs/interfaces.md` | R22b | **DEFERRED** (jan 2026-12-04) | Does not stop M3. The D1–D4 table stays "pending"; do not mark `interfaces.md` approved |
| G-9 | J-2 README corrections. The R7 wording, Ankr, U2 and cap rows are applied; the rest is pending | R18, R3 | **DEFERRED** (jan 2026-12-04) (partly applied; follows R18) | Does not stop M3 |
| G-10 | U2 viability: U2-a, U0 only; U1/U3/U4 refused | R1, R2, R3 | **DECIDED** ([D], [Q]) | See "Upgrade classes" below |
| G-11 | F7 recovery: P17 + P23 | R11 | **DECIDED** (jan 2026-12-04) | `interfaces.md` §11 F7 rule; F7-c is a deploy policy |
| G-12 | P18 and P19 | R13, R14 | **DECIDED** (jan 2026-12-04) | P18: measure at the cap, else document. P19: measure, adopt only if the gas fits |
| G-13 | `docs/interfaces.md` external change: whitespace only (`docs/evidence/external-changes/external-changes.txt`) | R21 | **DECIDED** (jan 2026-12-04) | Acknowledged |
| G-14 | RISK_REGISTER and the Plan file (outside the repo): apply the R7 wording, U2-a and the cap | R23 | **DEFERRED** (jan 2026-12-04) | Does not stop M3 (both files are outside this repository) |
| G-15 | Reviewer 2 findings on the decision fixes | R25 | **DECIDED** ([T]) | R2-7 below |
| G-17a | Liveness above the cap (U-9, R2-5) | R26 | **DECIDED** (jan 2026-12-04) | Known limit in README |
| G-17b | The 30k gas cap per getter (U-9; F3, not read in the MVP) | R26b | **DECIDED** (jan 2026-12-04) | A documented limit (README "Known limits"); `GETTER_GAS` stays 30,000 |
| G-18 | CALL-based facade coverage (S-12, R2-2) | R27 | **DECIDED** (jan 2026-12-04) | Not claimed (README "Known limits") |
| G-19 | P1 / P2 (Sepolia RootRegistry address; closes Q2) | R28 | **DECIDED** (jan 2026-12-04) | P1/P2 accepted; Q2 closed; addresses in `interfaces.md` §9 |
| G-20 | P24: the P6 walk's false refusal through the metadata trailer (F-R3-1) | R29 | **DECIDED: option (a)** (jan 2026-12-04) | C1 keeps the walk unchanged and fail-closed; no trailer skipping. Port `G5KnownLimitTrailer.t.sol` against the real constructor |
| G-16 | M2b live gates (G1, G4) | R24 | **BLOCKED** ("APPROVE M2b") | Does not block M3 |

---

ROLE: lead engineer for Breakwater, continuing from the M2 state in this directory. Task: **M3, the core hook**. Do not start M4 (agents, MCP, frontend) or Bloxchain.

## NON-NEGOTIABLE (carried from M2)

1. Git (jan's rules since 2026-12-03, replacing M2's "no git"): push each file to origin main as it is written; at most 800 added lines per push; before each push, check the staged diff, run `scripts/check-secrets.sh`, and make sure no `.env`, keys or `node_modules` are staged; never force-push or rewrite history. No deployment to any public network, no broadcast transaction, no key or API key, unless I separately write "APPROVE M2b" or "APPROVE DEPLOY" and name the env var.
2. `docs/interfaces.md` already contains the approved proposals (P3, P4, P5, P6, P7, P9, P10, P11, P13, P15, P17 + F7-c, P18 conditional, P20, P21, P22, P23, P1/P2 (§9), P24 option (a) as a known limit noted under C1; P19 deferred; P12/P16 withdrawn; commits 91c78bf, d48a0ba and 4ea8644). Any other change is filed as a new proposal.
3. Never fabricate. Every result comes from a command whose raw output is saved under `docs/evidence/m3/`. A MOCK is labelled MOCK. Hook behaviour uses the N6 labels: PLANNED, then TESTED (LOCAL), then DEMONSTRATED (SEPOLIA).
4. Preserve M1 and M2.
   - M1 suites stay at 53 Solidity and 387 TS (373 + 7 P21 tests + 7 V13/V14/P15 tests, 2026-12-04).
   - The 119 pending tests must move from red to green **only** by implementing the designed behaviour. Any expectation change must be one of the approved proposals (for example P3/A-U1), listed with its reason.
   - **Expectation changes already approved (reason U2-a, decision R1):** the U2-dependent pending tests listed in `docs/m2-review-findings.md` S-1 (`unit/UpgradePath.t.sol` `test_M3_U2_*` and the U2 `assertReadable` tests, `hook/HookConstructor.t.sol` CT02/CT07/CT08/CT09, `hook/HookSwapPath.t.sol` `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4`, the fixture's `TokenKind.U2_PROXY`) must expect `UnreadableUpgradePath` at deploy, or move to a U0 token.
   - **Expectation changes approved 2026-12-04 (R10, R11, R15, R16):**
     - A-U1 expects `fh4`, not raw codehashes (P3);
     - A-B2: the strict `read` rejects an empty return, while `tryRead` keeps `(true, "")` (P22);
     - CT08 and any T/P fixture value must meet V13 (P4; the fixture's `T = 300`, `P = 150` pass on chain 31337);
     - the ">8 members" cases expect the cap of 10 in total: `UnsupportedToken()` at deploy and `FieldUnreadable(1|2)` at swap (P13);
     - R6 and the F7 tests follow the §11 F7 exit (P17/P23);
     - the `ManifestReader` inputs take `labels` only (P9).
   - `gates/` stays spike code and is never imported by `contracts/src`.

## BUILD (Plan v3 §F + BUILD_PLAN Steps 8–14, as amended)

- **Libraries in `contracts/src/lib/`:** `BoundedCall`, `ManifestReader`, `UpgradePath`, LeakyBucket (F7).
  - Start from the reviewed G2/G5 spikes, but rewrite them as production code with NatSpec. Do not copy test scaffolding.
- **`BreakwaterHook`:**
  - Permissions: **3 flags** (DECIDED, G-4).
  - Upgrade classes: **U0 only** (DECIDED, G-10); U1, U2, U3 and U4 revert `UnreadableUpgradePath` at deploy. The **constructor** must refuse unless the class is U0, the token has code, and the P6 walk passes (reviewer 2 R2-1, R2-7: in M2 this lives only in a gate fixture). Port `gates/g5/test/G5KnownLimitTrailer.t.sol` (P24 (a): the frozen honest bytes must be refused; do **not** add trailer skipping) and `gates/g5/test/G5U0Only.t.sol` and `G5ReviewerS_*.t.sol` against the real hook; the attack must be refused at deploy.
  - The constructor runs validity rules V1–V14 and checks C1–C7 of `docs/interfaces.md` §2:
    - V13 (P4): the T/P floor outside chains 11155111/31337;
    - V14 and C7 (P17): the width rules;
    - P6: the U0 opcode walk with the 7702 check (DECIDED, G-5);
    - C5 (P9): derive the name and node from `labels`, and require `namehash(labels) == ensNode`;
    - C6 (P10): at most 3 labels;
    - C4 (P20): the F2 mask guard;
    - P13: at most 10 role members in total (DECIDED, G-3a); a set that grows past it after deploy fails closed (`FieldUnreadable`) and removal still works (port `G7RoleCapTest`).
  - `beforeSwap`: F1, F2, F4 (U0: EXTCODEHASH), F7 (§11: P17 + P23; P19 only if its measured gas fits); F2 subset compare (P18) only if its measured gas fits at the cap, else documented. No ENS read.
  - `poke()`: promotion with the bounded ENS read (G2 bounds).
  - `reopen()` with the Q-deadline check, plus the F7 exit (§11: pending == active accepted for an F7 quarantine; re-baseline the checkpoint).
  - S-7 rule: agents, MCP and the UI read the notice from the hook (`ManifestPending`, `status()`), never directly from ENS.
  - Removal never calls the hook.
- **Mine the REAL CREATE2 salt** against the final init code and the Sepolia PoolManager (G3 method). Record it.
- **Gas CI** using the G7 method: pools in setUp, **the measured swap in a later block than pin/poke** (U-1), `vm.snapshotState` per swap, every account cooled, the hookless twin.
  - Measure at the **maximum** role-member count the hook accepts (10), on both settlement paths (token in pool, and claims or middle hop). The stub baseline is MVP_U0 67,639 at 10 members, not in pool (`docs/evidence/m2-decisions/g7-figures.log`).
  - Include the **worst sort order** at the cap (10 members of one role, descending addresses; reviewer 2 R2-3: 87,508 on the stub, headroom 17,492).
  - Fail CI if the MVP overhead exceeds 105k at that cap (target DECIDED unchanged).
  - Include the real pool-state SLOADs the stub skipped (U-4).
  - Report the TA-full number honestly. Do not change targets.

## TESTS

- Make all 119 pending tests pass for the designed reasons.
- Add:
  - unit tests;
  - fuzz tests (≥ 1,000 runs on parsing, decoding and arithmetic);
  - invariant tests: fail-closed reads; removal always succeeds; no swap passes while quarantined.
- Re-run the G2-LIVE fork test against the real hook's ManifestReader.
- Replay ANKR is **M3b**: only after the hook is green, and only with my go-ahead.

## REVIEW

Run three independent adversarial reviewers again (Uniswap v4 engineer, security auditor, ETHGlobal judge) on the M3 diff. Findings go to `docs/m3-review-findings.md`, each closed with evidence or listed as open.

## DONE WHEN

1. All tests are green, with real counts recorded.
2. The gas report uses the G7 method.
3. `docs/m3-report.md` matches what ran.
4. Every review finding is closed or listed.
5. Nothing touched a public network without approval.

**Final output:** a short report table, the open items needing my approval, and the recommended M4 prompt. Say plainly that M4 must not start until I approve it.
