# M2: decisions needed from the user

**Status:** Revised 2026-12-04 after jan's decisions. §0 is the register: each row is **DECIDED** (with its source), **OPEN** (needs jan), **DEFERRED** (parked by jan; does not stop M3) or **BLOCKED** (waits on something outside jan's control). The DECIDED rows are applied to the gate code and the docs, and since 2026-12-04 to `docs/interfaces.md` (commit 91c78bf, G-8; the D1–D4 team approval, R22b, is still pending). Earlier wording, kept for the record: `docs/interfaces.md` was then still unedited; it changes only at G-8. Below §0 is the analysis that led to the decisions, kept for the record. Where it says "Recommendation (not applied)", the §0 status wins.

## 0. Decision register (2026-12-04)

**Update 2026-12-04 (second directive):** jan decided R10–R17, R21, R26 and R27, quoted in the rows below (source "jan 2026-12-04"), and asked that R18/R19 stay as they are.

**Update 2026-12-04 (third directive):**
- jan decided R26b, R28 and R29 (option (a)).
- jan marked R18, R19, R22b and R23 **DEFERRED, not blocking M3**. A DEFERRED row is parked by jan: it does not stop M3, but it is not decided.
- **Now:**
  - **OPEN:** none;
  - **DEFERRED:** R18, R19, R22b, R23;
  - **BLOCKED:** R20 (blocks the submission, not M3) and R24 (not needed for M3).

**Sources:**
- **[D]** jan's directive of 2026-12-03, section "APPROVED DECISIONS" (quoted).
- **[Q]** jan's in-session answer to the U1/U3 question: "U0 only (Recommended)".
- **[T]** a task in the same directive.
- Per [D]: "Anything not listed is NOT approved: leave it OPEN."

| # | Item | Status | Source and evidence |
|---|---|---|---|
| R1 | U2 (P15): refuse U2 tokens in the MVP with the designed error (U2-a) | **DECIDED** | [D] "U2: refuse U2 (ProxyAdmin-based upgrade) tokens in the MVP with the designed error." Applied: `gates/g5/test/G5U0Only.t.sol`, `docs/evidence/g5/g5-u0-only.log` |
| R2 | U1, U3, U4: stay refused exactly as before; the MVP is U0 only | **DECIDED** | [Q]. Test `test_U0Only_U1U3U4StillRefusedUnchanged` |
| R3 | Ankr claim: withdraw the upgrade half, and any replay plan that relies on U2 | **DECIDED** | [D]. README row changed. The pending tests that M3 must change are listed in `m2-review-findings.md` S-1 |
| R4 | Role-member cap (P13): 10 in total | **DECIDED** | [D] "Gas: cap role members at 10 in total." Applied: `G7RoleCapTest` |
| R5 | Gas targets (105k MVP, 135k TA full): unchanged, not tuned | **DECIDED** | [D] "Record measured gas honestly; do not tune the budget to fit." MVP_U0 at 10 members: 67,639 PASS; TA full 141,157 FAIL as recorded |
| R6 | P6 opcode walk with the EIP-7702 check (Q4) | **DECIDED** | [D] "Keep the opcode walk with the EIP-7702 check." |
| R7 | P7 restore-before-swap wording: "bounded, not blocked", in every doc | **DECIDED** | [D]. Scoped wording in `docs/gates.md` §G5 "T12 wording" (rate-bounded per window, repeatable; balance credits that leave `totalSupply` unchanged are not bounded) |
| R8 | P5 hook permissions: three flags | **DECIDED** | [D] "Keep three hook flags." |
| R9 | P21 and P22 applied in code (M1 TS parser; G7 strict read) | **DECIDED** | [T] task 4. Evidence: `docs/evidence/p21-p22/` |
| R10 | P21 / P22 **spec text** (§3.5, A-B2) | **DECIDED** (jan 2026-12-04) | "R10: write P21 and P22 into the spec text (§3.5, A-B2)." Applied in `docs/interfaces.md` |
| R11 | P23 F7-trip exit behaviour (S-3), and P17 (F7 semantics, width V-rules, F7-c) | **DECIDED** (jan 2026-12-04) | "R11: accept P23 and P17 with F7-c (F7-a plus F7-c, plus the width V-rules)." Applied in `docs/interfaces.md` §2 and §11 |
| R12 | P14: which settlement path defines the gate; a real-Safe dependency | **DECIDED** (jan 2026-12-04) | "R12: the conservative path defines the G7 gate. No Safe dependency." |
| R13 | P18 (S-5, a strict subset is not drift) | **DECIDED** (jan 2026-12-04) | "R13: accept P18. Measure its gas at the cap in M3. If it doesn't fit, document it instead." In the spec as conditional on M3 gas |
| R14 | P19 (S-10, a per-window sell cap) | **DECIDED** (jan 2026-12-04) | "R14: defer P19 (per-window sell cap) to M3 measurement. Adopt it only if the gas fits." |
| R15 | P9 extended by S-6 (bind `labels`) | **DECIDED** (jan 2026-12-04) | "R15: accept P9 with the `labels` binding." |
| R16 | P3, P4, P10, P11, P20 | **DECIDED** (jan 2026-12-04) | "R16: accept P3, P4, P10, P11, P20." |
| R17 | P12 and P16 (moot under U2-a) | **DECIDED** (jan 2026-12-04) | "R17: withdraw P12 and P16." |
| R18 | README pre-kickoff disclosure (§4): Option 1 or 2 | **DEFERRED, not blocking M3** (jan 2026-12-04) | jan 2026-12-04: "Mark R18, R19, R22b and R23 as 'DEFERRED, not blocking M3'." The README disclosure section is unchanged |
| R19 | Asking ETHGlobal about eligibility (X18) | **DEFERRED, not blocking M3** (jan 2026-12-04) | jan 2026-12-04: "Mark R18, R19, R22b and R23 as 'DEFERRED, not blocking M3'." |
| R20 | ETHGlobal's answer on eligibility | **BLOCKED** | Waits on ETHGlobal. It blocks the submission, not M3 |
| R21 | `docs/interfaces.md` external change (G-13) | **DECIDED** (jan 2026-12-04) | "R21: the interfaces.md whitespace change is acknowledged." |
| R22a | Apply the approved proposals to `interfaces.md` (G-8, applied part) | **DECIDED** (jan 2026-12-04: "Edit docs/interfaces.md only as the approved proposals require (G-8)") | Diff and per-proposal list: `docs/evidence/m2-decisions/interfaces-diff.txt` |
| R22b | D1–D4 review and approve `interfaces.md` (the header approval table) | **DEFERRED, not blocking M3** (jan 2026-12-04) | jan 2026-12-04: "Mark R18, R19, R22b and R23 as 'DEFERRED, not blocking M3'." The D1–D4 header table stays "pending" |
| R23 | RISK_REGISTER and the Plan file: apply the R7 wording and R1/R3/R4 | **DEFERRED, not blocking M3** (jan 2026-12-04) | jan 2026-12-04: "Mark R18, R19, R22b and R23 as 'DEFERRED, not blocking M3'." Both files are outside this repository |
| R24 | M2b live gates (G1 ENS write, G4 Trading API) | **BLOCKED** | Need "APPROVE M2b", an API key and Terms (HTTP 403). Not needed for M3 |
| R25 | Reviewer 2 findings on these fixes (R2-1 … R2-9) | **DECIDED** under [T] task 8 ("fix or document") | R2-1, R2-3, R2-9 fixed with tests; R2-2, R2-5, R2-6 docs corrected; R2-4 documented; R2-7 recorded for M3; R2-8 accepted. `docs/evidence/reviewer-2/report.md` |
| R26 | Liveness above the cap: a role set grown past 10 pauses swaps, permanently even after notice; LP removal still works (U-9, R2-5) | **DECIDED** (jan 2026-12-04) | "R26: record 'a role set grown past 10 pauses swaps; LP removal still works' as a known limit in the README." Applied in README "Known limits" |
| R26b | U-9's other half: the 30k gas cap per getter (a getter that needs more is `FieldUnreadable`). It matters for F3 (Safe owners), which the MVP does not read | **DECIDED** (jan 2026-12-04) | "R26b: accept the 30k-gas-per-getter limit as a documented limit." Applied in README "Known limits" |
| R28 | P1 / P2 (DOC-ONLY: Sepolia RootRegistry address, live bytecode matches `07e55a0`), which would close Q2 and the live part of Q1 | **DECIDED** (jan 2026-12-04) | "R28: accept P1 and P2 (doc-only facts). Close Q2." Applied in `interfaces.md` §9 and §10 (Q2 and Q1's live part closed), commit 4ea8644 |
| R29 | P24: the P6 opcode walk falsely refuses an honest token when its CBOR metadata hash puts `0xf4`/`0xf2` at an opcode-aligned position (finding F-R3-1, found in run 3). Accept as a known false refusal, or specify a **verified** trailer rule | **DECIDED: option (a)** (jan 2026-12-04) | "R29 / P24: option (a)… accepted as a known limit for the MVP. The walk still fails closed. Do NOT add trailer skipping." Applied: README "Known limits", a one-line note under C1, G5 pinned test `G5KnownLimitTrailer.t.sol` (frozen bytes), G5 build `bytecode_hash = "none"`. Evidence: `docs/evidence/m2-decisions/g5-p24/` |
| R27 | Coverage of CALL-based facade tokens (S-12; re-opens the upgrade paths, R2-2) | **DECIDED** (jan 2026-12-04) | "R27: document facade-token coverage as not claimed." |

**Labels:**
- **MEASURED:** printed by a command whose raw output is saved.
- **DERIVED:** computed from measured numbers; the arithmetic is shown.
- **ESTIMATE:** my or a reviewer's judgement, not measured.
- **THEORETICAL:** analysis, no test.

**Current evidence:**
- `docs/evidence/g7/g7-post-s4.log` (G7, after the S-4 fix);
- `docs/evidence/g5/g5-local-post-s.log`;
- `docs/evidence/g2/g2-offline-post-s.log`;
- `docs/evidence/reviewer-s/`;
- the final full run (`docs/evidence/m2-final/`).

**Teammate roles** (Plan v3's milestone table):
- **D1:** hook and contracts.
- **D2:** replays, the deployer, mocks, and the LP position scripts.
- **D3:** ENS, ENSIP-28, the keeper and the LP agent.
- **D4:** repo, MCP, web, README and submission.

**Decisions, in the order they blocked M3 (before 2026-12-04; see §0 for the current status):**
1. **§2.0** U2 viability (S-1, CRITICAL). New.
2. **§2.1–2.3** T12(c) / P5 flags and Q4.
3. **§1** G7 role cap.
4. **§2.4** F7 recovery (S-3). New.
5. **§3** P3–P20.
6. **§4** README disclosure.

---

## 1. G7: swap-path gas versus role size

### 1.0 After the decisions (MEASURED, `docs/evidence/m2-decisions/g7-figures.log`, clean tree, 2026-12-04)

| Members | Token | **MVP_U0** (F1, F2, F4-U0, F7): the gate | MVP U2 (refused class, record) | TA without F3/F9 (U2) | TA full (U2) |
|---|---|---|---|---|---|
| 1 + 2 | not in pool | 39,134 | 59,450 (asserted test) / 59,404 | 87,590 / 87,540 | **141,157** (FAIL as recorded) / 141,235 |
| 1 + 2 | in pool | 36,620 | 50,389 | 78,525 | 132,220 |
| 1 + 8 = 9 | not in pool | **63,572** (asserted) / 63,529 | 87,387 | 115,538 | 169,250 |
| 2 + 8 = 10 | not in pool | **67,639** (asserted, PASS ≤ 105k) / 67,572 | 92,027 | 120,181 | 173,896 |
| 2 + 8 = 10 | in pool | 65,056 | 83,013 | 111,166 | 164,881 |

- **Per member:** MVP_U0 +4,062; U2 configurations +4,660–4,665.
- **Worst case at the cap** (reviewer 2, R2-3; MEASURED, `docs/evidence/reviewer-2/g7-after-r2-fixes.log`): 10 members of one role in descending order cost **87,508** (0+10) / 87,504 (10+0), PASS ≤ 105k. The ascending figures above are the sort's best case.
- **Headroom at the cap** (DERIVED from the worst case): 105,000 − 87,508 = **17,492 gas** for M3's extra reads (U-4, ESTIMATE +4,200) and any P18/P19 logic.
- **What changed the U2 figures:** the cap check and P22 (+230 and +276 on TA full). The U2 rows are records of a class the MVP refuses. A TA configuration on a U0 token was **not measured**.

### 1.1 What was measured before the decisions (MEASURED, `g7-post-s4.log`; STUB hook, real local v4 PoolManager)

The S-4 fix (the stub's bucket packing) added exactly **+32 gas** to every non-NOOP cell compared with `g7-postreview.log`.

| Members (admins + minters) | Token | MVP (F1, F2, F4-U2, F7) | TA without F3/F9 | TA full |
|---|---|---|---|---|
| 1 + 2 | not in pool | **59,123** (asserted gate) / 59,078 (matrix) | 87,192 / 87,142 | **140,651** / 140,729 |
| 1 + 2 | in pool | 50,067 | 78,132 | 131,720 |
| 3 + 4 | not in pool | 77,681 | **105,757** | 159,357 |
| 8 + 8 | not in pool | **119,586** | 147,682 | 201,307 |
| 8 + 8 | in pool | **110,574** | 138,670 | 192,295 |

**Other measured figures:**
- Each extra role member costs **+4,654–4,659 gas**.
- "In pool" is **9,009–9,011 gas cheaper**.
- A NOOP hook costs 4,701; a no-op `afterSwap` costs +2,221.
- The targets are unchanged: **105k** for the MVP and no-F3/F9, **135k** for TA full.

**Two separate problems:**
- **(a) Budget:** the MVP passes only at small member counts. TA full fails on the conservative path, and on the direct ERC-20 path it passes only against a MOCK Safe.
- **(b) Liveness:** a role set larger than the hook accepts makes **every** swap revert (`FieldUnreadable`), permanently.
  - Only the token's own role admin can grow a role. Reviewer S confirmed a non-issuer cannot, but **any member can shrink it** (S-5 / P18).
  - LP removal still works with 9 minters (`test_S_LPexit_nineMinters_…`; after the cap, at 11 members: `test_S_LPexit_elevenMembers_swapsRevert_removalStillWorks`).

### 1.2 Member count the MVP can afford (DERIVED from 59,123 at 3 members, not in pool)

| Margin assumed | Headroom | Extra members (÷ 4,656) | Max total |
|---|---|---|---|
| none | 105,000 − 59,123 = 45,877 | 9.85 | **12** |
| U-4 PENDING path (+4,200, ESTIMATE) | 41,677 | 8.95 | **11** |
| U-4 + a 9k safety margin for M3 code (ESTIMATE) | 32,677 | 7.02 | **10** |

**Check of the 10-member line:**
- 59,123 + 7 × 4,656 = 91,715.
- Adding U-4's +4,200 gives 95,915.
- That leaves about **9.1k** under 105k.
- **If P19 (the sell cap) or P18 (the subset check) is adopted, its gas comes out of this margin.** Both are unmeasured.

### 1.3 Options

| # | Option | Cost | Security effect |
|---|---|---|---|
| G7-A | **A constructor cap on role members (P13), N = 10 total** (for example ≤ 2 admins, ≤ 8 minters). A count above the cap at swap time is `FieldUnreadable` (fail-closed) | About 20 lines for D1. Refuses larger tokens. The README's "≤ 8 per set" becomes "≤ 10 total" | Detection unchanged. Liveness is in the hands of the token's own role admin, who could already rug |
| G7-B | Hash the members off the swap path at `poke()`; check only the counts on the swap path | Roughly flat swap gas (ESTIMATE) plus more state and tests | **Weaker:** a same-count substitution (revoke A, grant B) is invisible until the next `poke()`. Not recommended as the only measure |
| G7-C | Raise the 105k target | Zero code; users pay more gas | None. Honest only if announced |
| G7-D | Keep F3 (Safe) and F9 (custody) out of the MVP swap path; optionally move F3 to `poke()` | Zero (Plan v3 already cuts them) | Safe and custody drift is seen at `poke()`, not at swap time |
| G7-E | P14: gate on the in-pool path, or vendor Safe 1.4.1 | A new dependency (needs approval) | None |

**DECIDED (R4, R5):** G7-A with N = 10 total, targets unchanged. P14 was decided later (R12: the conservative path defines the gate). G7-D has no register row of its own, and the MVP swap path already excludes F3/F9 under Plan v3. (Earlier text: "G7-D and P14 are OPEN".)

**Recommendation (as written before the decision):**
- **G7-A with N = 10**, plus **G7-D**.
- Keep the conservative (not-in-pool) path as the gate (P14). Add no Safe dependency now.
- Reject G7-B as the only mechanism.
- M3's gas CI measures **at the cap**, on both paths, including the U-4 reads, and any P18/P19 logic.

---

## 2. G5: upgrade path

### 2.0 NEW, decide first: can U2 be supported at all? (S-1, CRITICAL, CONFIRMED against the spike)

**DECIDED (R1, R2): U2-a, U0 only.** Applied in the G5 gate: see `docs/gates.md` §G5. The analysis below is the record.

**Measured** (`gates/g5/test/G5ReviewerS_OpenS1.t.sol`, now `G5ReviewerS_S1.t.sol`; reviewer log and my re-run in `docs/evidence/reviewer-s/`):
- The **ProxyAdmin owner alone**, in one transaction, calls `upgrade(proxy, Evil)` then `changeProxyAdmin(proxy, EOA)`.
- From then on, ProxyAdmin's getter staticcalls reach `Evil` (the TUP only intercepts calls from its current admin). `Evil` returns the original implementation and admin.
- fh4, both codehashes and the deploy-time `assertReadable` all match the pin. `Evil` also controls `totalSupply` and the role getters.
- A 1e30 stealth credit passes the swap check, and **still passes a day later**.
- S-1′ (`G5ReviewerS_OpenS1prime.t.sol`, now `G5ReviewerS_S1prime.t.sol`) adds two deploy-time routes: a fake `aux`, and a UUPS proxy that lies about its implementation.

**What this means:**
- F4-U2 cannot verify on chain against the very key it was meant to watch.
- **Breakwater's Ankr story** (upgrade + mint + dump) is **not blocked** for U2 tokens: the attacker adds one `changeProxyAdmin` call.

| # | Option | Cost | Effect on claims |
|---|---|---|---|
| U2-a | **Refuse U2 in the MVP** (only U0 tokens, with the P6 walk) | Small: delete code paths. The ANKR and DOT replays need U0 fixtures, or are relabelled as "detected because U0", not "U2". D1 plus D2 rework the replay fixtures (ESTIMATE 2–4 h) | Honest and simple. The Ankr replay no longer shows a proxy upgrade |
| U2-b | **Accept U2 only if `ProxyAdmin.owner()` is a TimelockController**, with its codehash and `minDelay ≥ T` pinned, plus the **P16** allowlist (canonical TUP and ProxyAdmin codehashes) | Medium: a timelock interface, a pinned codehash and delay, fixtures, tests (ESTIMATE 0.5 day for D1) | An upgrade + `changeProxyAdmin` must be **scheduled publicly ≥ T in advance**, so it cannot be atomic. **The hook still cannot see it after execution.** Detection moves to the keeper or LP agent watching `CallScheduled`. The claim becomes "U2 upgrades cannot happen without ≥ T public notice", not "the swap reverts" |
| U2-c | **Storage proofs of the ERC-1967 slots in `poke()`** against a block hash (EIP-2935 / BLOCKHASH) | High: MPT/RLP proof verification, an off-chain prover in the keeper (ESTIMATE 1–2 days; proof gas ESTIMATE 200–400k per `poke`) | Restores a true on-chain read at `poke()` time (not at swap time). Plan v2 dropped storage proofs earlier for this cost |

**Recommendation (not applied):** **U2-a for the hackathon MVP** (refuse U2), with U2-b as the stated roadmap.
- **Reasons:**
  - It is the only option that keeps every on-chain claim true without new machinery.
  - U2-b's benefit is real, but it needs the keeper's watch to be a claim, and that is M7 work.
- **The Ankr replay** becomes a U0 demonstration, or is labelled "U2 out of scope; see S-1".
- **If you choose U2-b,** P16 is mandatory and the README must use U2-b's wording.

### 2.1 T12 measured (MEASURED, `g5-local-post-s.log`; STUB swap guard)

| Case | One transaction | Outcome |
|---|---|---|
| T12(a) | upgrade → mint → swap | The swap reverts on F4, **for an honest implementation only**: S-1 bypasses it with one extra call. Not reachable for an accepted token under U2-a |
| T12(a′) | upgrade → mint → downgrade → swap | BOUNDED by the F7 cap only |
| T12(b) | grant minter → mint → revoke → swap | BOUNDED by the F7 cap only |
| T12(c) | stealth credit (`totalSupply` unchanged) and self-restore → swap | **UNBOUNDED** (1e30). Not reachable for an accepted token under U2-a |

**S-10 (THEORETICAL):** this is not only a same-transaction problem.
- Any drift restored between two observations is invisible.
- (a′) and (b) repeat every F7 window, so the total is unbounded too.
- The worst case is the pool's **whole paired-asset liquidity**.

### 2.2 Options for T12

| # | Option | Cost | Effect |
|---|---|---|---|
| T12-1 | **Wording only (P7):** never "bounded". Say "detects drift that persists to an observation (a swap or a `poke`)" | About 30 minutes (D4) | Honest. Coverage unchanged |
| T12-2 | **F8: an `afterSwap` output bound (P5, 4 flags)** | +2,221 gas no-op (MEASURED) plus logic (ESTIMATE +5–10k), a new salt, changed permission tests, about 1 day for D1 | Bounds output per window through this pool |
| T12-3 | A timelock-owned ProxyAdmin (same as U2-b) | See §2.0 | Upgrades become non-atomic |
| **T12-4** | **A per-window sell-volume cap in `beforeSwap` (P19, from S-10):** cap token-in for exact-input and paired-out for exact-output, from `amountSpecified`, in the F7 word | Gas **unmeasured** (ESTIMATE one extra read-modify of an already-written word, a few hundred gas). It throttles large honest sells. About 0.5 day for D1 | **Rate-bounds** extraction whatever the token does, **without `afterSwap`**. It does nothing for other venues |

**DECIDED (R7, R8):** wording, "bounded, not blocked", scoped in `docs/gates.md` §G5 "T12 wording"; three flags. T12-1's "never bounded" is replaced by that wording. **T12-4 / P19 stays OPEN (R14).**

**Recommendation (as written before the decision):**
- **T12-1 now, and keep the three flags (P5 = 3).**
- **T12-4 is the better mitigation than F8** if the team wants a bound: it needs no fourth flag. Adopt it only after measuring its gas at the G7 cap in M3.
- S-10 removes the old argument that a bound needs `afterSwap`, so **"3 flags" now follows more strongly**.

### 2.3 Q4 (UUPS or other code declared U0)

**P6 opcode walk, MEASURED:**
- 2,982,332 gas worst case, unchanged by S-2;
- 98,781 gas for PUSH32 chains;
- falsely refuses an `ERC20 + Multicall` token.

**S-2 (FIXED in the candidate code):** an EIP-7702-delegated account declared U0 passed the walk. `refusesU0` now also rejects the 23-byte delegation designator (`test_S2_FIXED_refusesU0RejectsDelegationDesignator`, under the Prague EVM).

**S-12 (documented):** the walk does not catch a facade that CALLs an owner-settable ledger.

| # | Option | Cost | Effect |
|---|---|---|---|
| Q4-1 | **P6 + the S-2 designator check at deploy** | ≤ 3.0M gas once, about 17.8% of the 2^24 EIP-7825 cap (DERIVED: 2,982,332 / 16,777,216). Refuses Multicall-style tokens | Closes the DELEGATECALL and 7702 routes |
| Q4-2 | Off-chain check only (CLI / keeper) | 0 | Not enforced |
| Q4-3 | Document only | 0 | The gap stays; the README must not say "UUPS excluded" |

**DECIDED (R6): Q4-1.** Q4-2 (the CLI check) is not decided. **Recommendation (as written before):** **Q4-1, plus Q4-2 in the CLI.** Under U2-a this is the only upgrade-path check, so it matters more.

### 2.4 NEW: F7 recovery (S-3, CONFIRMED against the stub)

A mint above the cap blocks swaps **forever** (`test_S3_OPEN_f7_overCapMintBlocksSwapsForever`: still blocked a year later). The spec's reopen rules don't cover a pure supply event.

| # | Option | Cost |
|---|---|---|
| F7-a | `poke()` quarantines with field 7; reopen accepts pending == active when the quarantine field is F7 (the issuer re-confirms the same control plane) | Spec change to R1/R4; pending tests R6/S5a change; about 2–3 h for D1 |
| F7-b | The checkpoint advances after an announced supply delta (a new manifest field) | Encoding change; vectors regenerate. Larger |
| F7-c | Refuse tokens with permissionless mint paths (OFT, wrappers, LSTs), or require HAS_EPOCH for them | A V-rule; narrows the supported tokens |

**OPEN (R11).** The exit behaviour is now written as proposal **P23** (`docs/m2-proposed-interface-changes.md`); LP removal while F7 is tripped is MEASURED (`test_S3_P23_…`). **Recommendation (not applied):** **F7-a plus F7-c**, and the width V-rules from S-4 (P17). The GALA replay (S3) must then show the exit path as well.

---

## 3. Proposals P3–P22

**Who must review:** every proposal changes `docs/interfaces.md`, which freezes only with all four approvals. The last column names who is **most affected** and must read the proposal closely.

**Status per row is in §0.** DECIDED: P5, P6, P7, P13, P15 (and P21/P22 in code only). Every other row is OPEN.

| # | What it changes | Who it affects | Recommend | Must review closely |
|---|---|---|---|---|
| P3 | `ControlDrift` always carries field hashes; A-U1 expects fh4 | Hook error ABI; keeper/MCP decoding; UI | **Accept** | D1, D3, D4 |
| P4 | T ≥ 3,600 s and P ≥ 600 s, except chains 11155111/31337 (T ≥ 60) | Validity rules; demo timing; replays | **Accept** | D1, D2, D3 |
| P5 | Permissions: 3 flags vs 4 (+`afterSwap`) | Address and salt; permission tests; gas | **3 flags** (§2.2; reinforced by S-10) | D1, D2 |
| P6 | U0 refuses DELEGATECALL/CALLCODE code **and an EIP-7702 designator** (S-2) | Deploy gas (≤ 3.0M); accepted tokens | **Accept, with the S-2 amendment** | D1, D2 |
| P7 | T12 wording and/or mitigation | README, pitch, RISK_REGISTER | **Accept the wording now** ("drift that persists to an observation") | D4, D1 |
| P8 | `V4_NO_HOOKS` excludes all hooked pools (doc only) | LP agent route; J-5 | **Accept**, and plan the LP exit route without the paused pool | D3 |
| P9 | `namehash(dnsName) == ensNode`, **and bind `labels`** (S-6): derive `dnsName` and `node` from `labels` on chain | Validity rules; reader signature; CLI | **Accept** (constructor derivation; no encoding change) | D1, D3 |
| P10 | Cap issuer-name labels at 3 (A-MR3 bound) | Allowed names; `poke()` bound | **Accept** | D1, D3 |
| P11 | Keep ENS_GAS = 120,000 | Nothing | **Accept "no change"** | D1 |
| P12 | Name the A-U5 error: `ControlDrift(4, pinned[1], live)` | Error ABI; keeper | **Accept** (moot for U2 under U2-a) | D1, D3 |
| P13 | Role-member cap from the gas budget | Supported tokens; README; gas CI | **Accept N = 10 total**; reject G7-B alone | D1, D2, D4 |
| P14 | Which path defines the G7 gate; real-Safe dependency | Gas CI; dependencies | **Conservative path; no Safe dependency** | D1 |
| P15 | **U2 vs the ProxyAdmin owner (S-1):** refuse U2 / timelock owner / storage proofs | Supported tokens; replays; README; the pitch | **U2-a: refuse U2 in the MVP** (§2.0) | **All four** (it changes the demo story); D1, D2 first |
| P16 | U2 deploy-time codehash allowlist (S-1′) | U2 acceptance | **Only if U2-b is chosen** (then mandatory) | D1 |
| P17 | F7 failure semantics and width V-rules (S-3, S-4) | Reopen rules; pending tests R6/S5a; GALA replay | **Accept F7-a + F7-c + width rules** | D1, D2 |
| P18 | F2: a strict subset of the pinned set is not drift (S-5) | F2 compare; gas | **Accept**, if its gas at the cap fits §1.2 (measure in M3); else document | D1 |
| P19 | Per-window sell-volume cap in `beforeSwap` (S-10) | Swap path; honest large sells; gas | **Defer to M3 measurement**; adopt if gas fits | D1, D3 (LP agent's exit sizes) |
| P21 | A manifest with any zero hash is malformed (S-8), in the spike, the M1 TS parser and §3.5 | Spec §3.5; M1 `packages/fingerprint` parser; keeper | **Accept** | D1, D3 |
| P22 | Strict `read` rejects an empty return; `tryRead` keeps A-B2 (S-9) | A-B2 text; BoundedCall | **Accept** | D1 |
| P23 | F7-trip exit behaviour (S-3): swaps revert `VelocityExceeded`; removal works; `poke()` quarantines with field 7; reopen on re-confirmation re-baselines F7; no re-confirmation means it stays quarantined | Reopen rules; pending R6/S5a; GALA replay | **Accept with F7-c** (OPEN) | D1, D2 |
| P20 | Trust-root and coverage notes (S-7, S-11, S-12, S-13); the F2 mask guard; walk the U2 implementation | Docs; agents and UI read from the hook; V-rule | **Accept** the docs and the F2 mask guard; implementation walk is moot under U2-a | D3, D4, D1 |

P1/P2 (DOC-ONLY facts) are not listed. They need only the normal `interfaces.md` approval.

---

## 4. README disclosure: DRAFT wording (not applied)

**Facts, from UTC file times** (`TZ=UTC stat`; this machine's local time is UTC+5:30) **and J-1:**

| Event | UTC |
|---|---|
| M1 start | 2026-12-02 22:35 |
| Phase-0 baseline `m1-verify.log` | 2026-12-03 12:19 |
| First M2 gate file (`gates/g2/foundry.toml`) | 12:43 |
| M2 gate work (J-1: logs 12:48 to about 16:50) | about 12:43–16:58 |
| Last pre-kickoff evidence (`g1-dryrun-postreview.log`) | 16:58 |
| **Kickoff** | **17:00** |
| U-1 re-run (`g7-postreview.log`) | 17:02 |
| Review files written | 17:03 |
| Reviewer S, its fixes and the final full run | after kickoff (from about 17:05) |
| `docs/gates.md`, `docs/interfaces.md`, `docs/m2-assessment.md` and `docs/m2-review-findings.md` modified on disk outside this session | 18:46–18:49 |

So the J and U review fixes straddle kickoff: almost all of them before, the last G7 re-run two minutes after.

### 4.1 Replacement text for the "Pre-kickoff code disclosure" section

> ## Pre-kickoff work disclosure (ETHGlobal Agentic Markets)
>
> **Kickoff: 2026-12-03 17:00 UTC. Some work in this repository was done planned before kickoff.**
>
> | Work | When (UTC) | What it is |
> |---|---|---|
> | Research and design documents | 2026-11-25 to 2026-12-02 | ideas, threat model, Plan v3 |
> | **M1 foundation code** | from 2026-12-02 22:35 | interfaces, field constants, the canonical fingerprint encoding, golden vectors, JSON schemas, the TypeScript encoding mirror, the tests-first suite, build and CI config |
> | **M2 feasibility gates** (`gates/`) | 2026-12-03, about 12:43–17:00 | throw-away spike code and measurements: ENS manifest reader bounds, hook-address mining, upgrade-path reads, swap-path gas, fingerprint end to end, ENS and Trading API dry runs on a local fork. About 5.2k lines. Not imported by `contracts/src`. Two independent reviews (J, U) and most of their fixes also happened planned before kickoff |
> | M2 security review (S), its fixes and the final re-runs | after kickoff | fixes to the gate code and docs |
> | Concept film | planned before kickoff | a separate video, not in this repository |
>
> - **Not written planned before kickoff:** the hook implementation, the production libraries, every deployment and transaction, the agents, the MCP server and the UI.
> - **AI assistance:** all of it was written with AI assistance (Claude Code). See `docs/AI-USAGE-LOG.md`.
> - **Eligibility:** whether ETHGlobal's rules allow this is **unconfirmed** (risk X18). The team must confirm with ETHGlobal before submitting. This disclosure must stay in the submission.

### 4.2 Two options

| | Option 1: disclose as is | Option 2: re-derive the code after kickoff |
|---|---|---|
| **What happens** | Replace the README section with §4.1. Keep all M1 and M2 code. Ask ETHGlobal (X18) with this table attached | Archive the pre-kickoff tree with a sha256 manifest, outside the submission or clearly labelled. Rewrite every shipped file (`contracts/src`, `packages/fingerprint`, tests) after kickoff from the **specs**, without copying code. `gates/` stays as labelled pre-kickoff research, or is removed. Still disclose that the design and earlier code existed |
| **Time cost** | About 30 minutes (D4) | ESTIMATE 8–14 hours of the 72; M3 slips by that much |
| **Risk** | If ETHGlobal rules pre-kickoff code ineligible, the partner and finalist prizes may be lost | A rewrite from the same spec would look the same, so a judge may not be convinced; new bugs; less time for the ENS live path (J-4) and the demo |
| **Honesty** | Fully honest | Honest only if the README still discloses the archive |

**Recommendation:** **Option 1, and ask ETHGlobal now.** Keep Option 2 ready as the fallback if ETHGlobal rules against pre-kickoff code.

### 4.3 J-2 corrections to the README security claims (draft; extended by S-1)

- **"Excluded: … UUPS proxies"** → "**Not supported:** UUPS proxies. **Known gap (G5 Q4):** a UUPS proxy declared U0 is currently accepted, and its upgrades are invisible. The proposed fix is P6 (a deploy-time opcode walk that also refuses EIP-7702 accounts)."
- **Supported upgrade path "U2: OZ 4.9.x TransparentUpgradeableProxy"** → depends on P15:
  - **U2-a:** remove it; MVP tokens are U0 only.
  - **U2-b:** "U2 only when the ProxyAdmin is owned by a pinned timelock with delay ≥ T. Breakwater cannot see a U2 upgrade on chain after it executes (S-1); the timelock makes it public in advance."
- **Ankr row** ("A swap reverts on an atomic upgrade + mint + swap") → depends on P15:
  - **Under U2-a, the upgrade half of this claim is withdrawn.** A U0 token cannot be upgraded, and U2 tokens are refused. The row becomes: "A swap reverts when a mint above the F7 cap, or a minter added without notice, reaches the pool (F2/F7)." The ANKR replay then shows only the mint half.
  - **Under U2-b:** "For U2 tokens, an upgrade must be queued publicly in a timelock for ≥ T. Breakwater cannot see it on chain after it executes (S-1)."
  - **In both cases, add:** "Drift undone before the next observation is not detected. F7 rate-limits `totalSupply` mints only; a stealth balance credit is **not bounded** in the MVP (G5 T12(c))."
- **F7 row:** add "F7 caps the `totalSupply` increase. It does not see balance credits that leave `totalSupply` unchanged. A cap breach currently has no recovery path (S-3, P17)."
- **Supported tokens:** "admin and minter sets of at most 8" → whatever P13 decides (recommended: "at most 10 members in total").

**Applied to the README on 2026-12-04 (R3, R4, R7, R1):** the Ankr row (the upgrade half is withdrawn), a new "bounded, not blocked" row, the cap of 10, and the U2 line. **Not applied (OPEN):** the disclosure section (§4.1–4.2, R18), the UUPS and F7 caveats of J-2 beyond the R7 wording.

---

## 5. What I will not do without your approval

(Unchanged, except that the §0 DECIDED rows are now applied to the gate code and the docs.)

- Apply any option above.
- Edit `docs/interfaces.md` or the README.
- Add a dependency (Safe 1.4.1, EndpointV2).
- Start M2b or M3.
