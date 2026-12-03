# Recommended M3 prompt (DRAFT — do not run until the user approves M3)

> **M3 must not start until the user explicitly approves it.** Fill in the bracketed choices before using it.

## GATE: decisions required before this prompt may be run

M3 is **blocked** until each row below has a recorded decision from the user. Record the decision, its date and the user's words in the "Decision" column. Options and recommendations are in `docs/m2-decisions-needed.md`.

| # | Decision | Where it is argued | Decision (fill in) |
|---|---|---|---|
| G-1 | README pre-kickoff disclosure: Option 1 (disclose as is) or Option 2 (re-derive after kickoff). Under Option 2, M3 starts only after the re-derivation | §4 | _pending_ |
| G-2 | ETHGlobal eligibility (X18): asked / answered | §4.2 | _pending_ |
| G-3 | G7: the role-member cap N (P13) and the gas target (105k kept or changed); which settlement path defines the gate (P14) | §1.3, §3 | _pending_ |
| G-4 | G5 T12(c): wording only, or F8 (`afterSwap`). This also decides the hook permissions (P5) | §2.2, §3 | _pending_ |
| G-5 | G5 Q4: opcode walk (P6), off-chain check, or document only | §2.3, §3 | _pending_ |
| G-6 | P3, P4, P9, P10, P11, P12, P20, P21, P22 accepted or rejected, each by number. P21/P22 also change M1's TS parser and the A-B2 text | §3 | _pending_ |
| G-7 | Reviewer S findings marked OPEN and NEEDS-APPROVAL in `docs/m2-review-findings.md` §S: each accepted or rejected | `m2-review-findings.md` | _pending_ |
| G-8 | D1–D4 have reviewed `docs/interfaces.md` and every proposal accepted in G-3 to G-7. The approved proposals have been applied to `interfaces.md`, with the vectors regenerated and all three implementations green | `interfaces.md` header | _pending_ |
| G-9 | J-2 README security-claim corrections applied (drafted in §4.3, extended by S-1) | §4.3 | _pending_ |
| G-10 | **U2 viability (S-1, CRITICAL; P15):** U2-a refuse U2 / U2-b timelock owner + P16 allowlist / U2-c storage proofs. This decides the F4 scope, the replay fixtures (ANKR, DOT) and the pitch | §2.0 | _pending_ |
| G-11 | **F7 recovery (S-3; P17):** F7-a / F7-b / F7-c and the width V-rules. This decides the reopen rules R1/R4/R6 and the GALA replay | §2.4 | _pending_ |
| G-12 | P18 (F2 subset is not drift) and P19 (per-window sell cap): accept, defer to M3 measurement, or reject | §3 | _pending_ |
| G-13 | `docs/interfaces.md` was modified on disk at 2026-12-03 18:47 UTC outside the M2 session, with no baseline checksum to diff against (its sha256 at 19:15 UTC is `2c8e01e5…94c`). Confirm that change is intended before treating the file as the base for G-8 | `docs/gates.md` final run | _pending_ |

If any row is still _pending_, stop and ask the user. Do not choose a default.

---

ROLE: lead engineer for Breakwater, continuing from the M2 state in this directory. Task: **M3, the core hook**. Do not start M4 (agents, MCP, frontend) or Bloxchain.

## NON-NEGOTIABLE (carried from M2)

1. No git, no deployment to any public network, no broadcast transaction, no key or API key, unless I separately write "APPROVE M2b" or "APPROVE DEPLOY" and name the env var.
2. `docs/interfaces.md` changes only through the approved proposals: [list the approved P-numbers — from gate rows G-3 to G-7]. Any other change is filed as a new proposal.
3. Never fabricate. Every result comes from a command whose raw output is saved under `docs/evidence/m3/`. A MOCK is labelled MOCK. Hook behaviour uses the N6 labels: PLANNED, then TESTED (LOCAL), then DEMONSTRATED (SEPOLIA).
4. Preserve M1 and M2.
   - M1 suites stay at 53 Solidity and 373 TS.
   - The 119 pending tests must move from red to green **only** by implementing the designed behaviour. Any expectation change must be one of the approved proposals (for example P3/A-U1), listed with its reason.
   - `gates/` stays spike code and is never imported by `contracts/src`.

## BUILD (Plan v3 §F + BUILD_PLAN Steps 8–14, as amended)

- **Libraries in `contracts/src/lib/`:** `BoundedCall`, `ManifestReader`, `UpgradePath`, LeakyBucket (F7).
  - Start from the reviewed G2/G5 spikes, but rewrite them as production code with NatSpec. Do not copy test scaffolding.
- **`BreakwaterHook`:**
  - Permissions: [3 flags (Plan v3) | 4 flags with afterSwap (P5) — from gate row G-4].
  - Upgrade classes: [U0 only (U2-a) | U0 + timelock-owned U2 with the P16 allowlist (U2-b) — from gate row G-10]. Port the reviewer-S tests in `gates/g5/test/G5ReviewerS_*.t.sol` against the real hook. They must FAIL (attack refused) under the chosen option, or stay documented as out of scope.
  - The constructor runs validity rules V1–V12 plus the approved additions:
    - [P4: the T/P floor outside chains 11155111/31337];
    - [P6: the U0 opcode walk — only if gate row G-5 chose it];
    - [P9: `namehash(dnsName) == ensNode`];
    - [P10: the label cap];
    - [P13: the role-member cap N from gate row G-3 (recommended N = 10 total)].
  - `beforeSwap`: F1, F2, F4 [class from G-10], F7 [semantics from G-11; plus P19 only if G-12 adopted it]. No ENS read.
  - `poke()`: promotion with the bounded ENS read (G2 bounds).
  - `reopen()` with the Q-deadline check [plus the F7 exit from G-11].
  - S-7 rule: agents, MCP and the UI read the notice from the hook (`ManifestPending`, `status()`), never directly from ENS.
  - Removal never calls the hook.
- **Mine the REAL CREATE2 salt** against the final init code and the Sepolia PoolManager (G3 method). Record it.
- **Gas CI** using the G7 method: pools in setUp, **the measured swap in a later block than pin/poke** (U-1), `vm.snapshotState` per swap, every account cooled, the hookless twin.
  - Measure at the **maximum** role-member count the hook accepts [P13 cap N, from G-3], on both settlement paths (token in pool, and claims or middle hop).
  - Fail CI if the MVP overhead exceeds [105k, or the target recorded in G-3] at that cap.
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
