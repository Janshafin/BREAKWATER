# Recommended M3 prompt (DRAFT — do not run until the user approves M3)

> **M3 must not start until the user explicitly approves it.** Fill in the bracketed choices before using it.

## GATE: M3 starts only when no row below is OPEN

Statuses mirror `docs/m2-decisions-needed.md` §0, the register, which is the source of truth. A row is **DECIDED** (source quoted there), **OPEN** (needs jan) or **BLOCKED** (waits on someone else). **If any row is OPEN, stop and ask jan. Do not choose a default.** A BLOCKED row does not stop M3 when its "M3 impact" says so.

| # | Decision | Register | Status (2026-12-04) | M3 impact |
|---|---|---|---|---|
| G-1 | README pre-kickoff disclosure: Option 1 or Option 2 (under Option 2, M3 starts only after the re-derivation) | R18 | **OPEN** | Blocks M3 |
| G-2a | ETHGlobal eligibility (X18): asked | R19 | **OPEN** | Blocks M3 (cheap: one message) |
| G-2b | ETHGlobal eligibility: answered | R20 | **BLOCKED** (ETHGlobal) | Blocks the submission, not M3 |
| G-3a | G7: role cap N = 10 total; the 105k / 135k targets unchanged | R4, R5 | **DECIDED** ([D]) | Gas CI at 10 members |
| G-3b | G7: which settlement path defines the gate; a real-Safe dependency (P14) | R12 | **OPEN** | Blocks M3 |
| G-4 | T12 wording "bounded, not blocked"; three flags (P7, P5) | R7, R8 | **DECIDED** ([D]) | Three flags; no F8 |
| G-5 | Q4: the opcode walk with the 7702 check (P6) | R6 | **DECIDED** ([D]) | Constructor runs `refusesU0` |
| G-6a | P21 / P22 in code | R9 | **DECIDED** ([T]) | Port to `ManifestReader` / `BoundedCall` |
| G-6b | P3, P4, P9 (+S-6), P10, P11, P20; P21 / P22 spec text | R10, R15, R16 | **OPEN** | Blocks M3 |
| G-7 | Reviewer S findings still OPEN: S-3 (P17/P23), S-5 (P18), S-6 (P9), S-10 mitigation (P19), S-11, S-13 (P20) | R11, R13–R16 | **OPEN** | Blocks M3 |
| G-7b | P12 and P16 (moot under U2-a): withdraw or keep | R17 | **OPEN** | Blocks M3 (cheap) |
| G-8 | D1–D4 review `docs/interfaces.md`; the approved proposals are applied, the vectors regenerated, all three implementations green | R22 | **OPEN** | Blocks M3 |
| G-9 | J-2 README corrections. The R7 wording, Ankr, U2 and cap rows are applied; the rest is pending | R18, R3 | **OPEN** (partly applied) | Blocks M3 |
| G-10 | U2 viability: U2-a, U0 only; U1/U3/U4 refused | R1, R2, R3 | **DECIDED** ([D], [Q]) | See "Upgrade classes" below |
| G-11 | F7 recovery: P17 + P23 | R11 | **OPEN** | Blocks M3 |
| G-12 | P18 and P19 | R13, R14 | **OPEN** | Blocks M3 |
| G-13 | `docs/interfaces.md` external change: whitespace only (`docs/evidence/external-changes/external-changes.txt`) | R21 | **OPEN** (acknowledgement only) | Blocks M3 (cheap) |
| G-14 | RISK_REGISTER and the Plan file (outside the repo): apply the R7 wording, U2-a and the cap | R23 | **OPEN** | Blocks M3 |
| G-15 | Reviewer 2 findings on the decision fixes | R25 | **DECIDED** ([T]) | R2-7 below |
| G-17 | Liveness above the cap; the 30k getter limit (U-9, R2-5) | R26 | **OPEN** | Blocks M3 |
| G-18 | CALL-based facade coverage (S-12, R2-2) | R27 | **OPEN** | Blocks M3 |
| G-16 | M2b live gates (G1, G4) | R24 | **BLOCKED** ("APPROVE M2b") | Does not block M3 |

---

ROLE: lead engineer for Breakwater, continuing from the M2 state in this directory. Task: **M3, the core hook**. Do not start M4 (agents, MCP, frontend) or Bloxchain.

## NON-NEGOTIABLE (carried from M2)

1. Git (jan's rules since 2026-12-03, replacing M2's "no git"): push each file to origin main as it is written; at most 800 added lines per push; before each push, check the staged diff, run `scripts/check-secrets.sh`, and make sure no `.env`, keys or `node_modules` are staged; never force-push or rewrite history. No deployment to any public network, no broadcast transaction, no key or API key, unless I separately write "APPROVE M2b" or "APPROVE DEPLOY" and name the env var.
2. `docs/interfaces.md` changes only through the approved proposals: [list the approved P-numbers — from gate rows G-3 to G-7]. Any other change is filed as a new proposal.
3. Never fabricate. Every result comes from a command whose raw output is saved under `docs/evidence/m3/`. A MOCK is labelled MOCK. Hook behaviour uses the N6 labels: PLANNED, then TESTED (LOCAL), then DEMONSTRATED (SEPOLIA).
4. Preserve M1 and M2.
   - M1 suites stay at 53 Solidity and 380 TS (373 + 7 P21 tests, 2026-12-04).
   - The 119 pending tests must move from red to green **only** by implementing the designed behaviour. Any expectation change must be one of the approved proposals (for example P3/A-U1), listed with its reason.
   - **Expectation changes already approved (reason U2-a, decision R1):** the U2-dependent pending tests listed in `docs/m2-review-findings.md` S-1 (`unit/UpgradePath.t.sol` `test_M3_U2_*` and the U2 `assertReadable` tests, `hook/HookConstructor.t.sol` CT02/CT07/CT08/CT09, `hook/HookSwapPath.t.sol` `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4`, the fixture's `TokenKind.U2_PROXY`) must expect `UnreadableUpgradePath` at deploy, or move to a U0 token.
   - `gates/` stays spike code and is never imported by `contracts/src`.

## BUILD (Plan v3 §F + BUILD_PLAN Steps 8–14, as amended)

- **Libraries in `contracts/src/lib/`:** `BoundedCall`, `ManifestReader`, `UpgradePath`, LeakyBucket (F7).
  - Start from the reviewed G2/G5 spikes, but rewrite them as production code with NatSpec. Do not copy test scaffolding.
- **`BreakwaterHook`:**
  - Permissions: **3 flags** (DECIDED, G-4).
  - Upgrade classes: **U0 only** (DECIDED, G-10); U1, U2, U3 and U4 revert `UnreadableUpgradePath` at deploy. The **constructor** must refuse unless the class is U0, the token has code, and the P6 walk passes (reviewer 2 R2-1, R2-7: in M2 this lives only in a gate fixture). Port `gates/g5/test/G5U0Only.t.sol` and `G5ReviewerS_*.t.sol` against the real hook; the attack must be refused at deploy.
  - The constructor runs validity rules V1–V12 plus the approved additions:
    - [P4: the T/P floor outside chains 11155111/31337];
    - P6: the U0 opcode walk with the 7702 check (DECIDED, G-5);
    - [P9: `namehash(dnsName) == ensNode`];
    - [P10: the label cap];
    - P13: at most 10 role members in total (DECIDED, G-3a); a set that grows past it after deploy fails closed (`FieldUnreadable`) and removal still works (port `G7RoleCapTest`).
  - `beforeSwap`: F1, F2, F4 (U0: EXTCODEHASH), F7 [semantics from G-11; plus P19 only if G-12 adopted it]. No ENS read.
  - `poke()`: promotion with the bounded ENS read (G2 bounds).
  - `reopen()` with the Q-deadline check [plus the F7 exit from G-11].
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
