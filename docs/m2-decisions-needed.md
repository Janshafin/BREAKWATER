# M2: decisions needed from the user (NOTHING here is applied)

**Status:** DRAFT for the user. No option in this file has been applied to code, to `docs/interfaces.md` or to the README.

Numbers come from the post-review evidence:
- `docs/evidence/g7/g7-postreview.log`;
- `docs/evidence/g5/g5-local.log`;
- the final full run in `docs/gates.md`.

Labels:
- **MEASURED**: a number printed by a command whose raw output is saved.
- **DERIVED**: computed from measured numbers; the arithmetic is shown.
- **ESTIMATE**: a reviewer's or my judgement, not measured.

Teammate roles come from Plan v3's milestone table:
- **D1:** hook and contracts.
- **D2:** replays, the deployer, mocks, and the LP position scripts.
- **D3:** ENS names, ENSIP-28, the keeper and the LP agent.
- **D4:** the repo, MCP, the web app and the submission, including the README.

---

## 1. G7: swap-path gas versus role size

### 1.1 What was measured (MEASURED, `g7-postreview.log`)

| Members (admins + minters) | Token | MVP (F1, F2, F4-U2, F7) | TA without F3/F9 | TA full |
|---|---|---|---|---|
| 1 + 2 | not in pool | 59,091 (asserted gate) / 59,046 (matrix) | 87,160 / 87,110 | **140,619 / 140,697** |
| 1 + 2 | in pool | 50,035 | 78,100 | 131,688 |
| 3 + 4 | not in pool | 77,649 | **105,725** | 159,325 |
| 8 + 8 | not in pool | **119,554** | 147,650 | 201,275 |
| 8 + 8 | in pool | **110,542** | 138,638 | 192,263 |

Other measured costs:
- Each extra role member costs **4,654–4,659 gas**.
- "In pool" is **9,009–9,012 gas cheaper** than "not in pool".
- The targets are unchanged: **105k** for the MVP and the no-F3/F9 configuration, **135k** for TA full.

**Two separate problems:**
- **(a) Budget:**
  - The MVP passes only at small member counts.
  - TA full fails on the conservative settlement path.
  - TA full passes on the direct ERC-20 path, against a MOCK Safe.
- **(b) Liveness:** a role larger than the hook accepts makes **every** swap revert (`FieldUnreadable`), permanently, even after notice. Only the token's own role admin can grow a role. Reviewer S's view is in `docs/m2-review-findings.md` §S.

### 1.2 Member count the MVP can afford (DERIVED)

Start from the MVP at 1+2 = 3 members, not in pool: 59,091.

| Margin assumed | Headroom | Extra members (÷ 4,656) | Max total members |
|---|---|---|---|
| none | 105,000 − 59,091 = 45,909 | 9.86 | **12** |
| U-4 PENDING path (+4,200, ESTIMATE) | 41,709 | 8.96 | **11** |
| U-4 + U-5 (+4,200 + 2×2,100 for 2 eids; U-5 applies only if F6 is in) | 37,509 | 8.06 | 11 (MVP has no F6, so U-5 does not apply) |
| U-4 + a 9k safety margin for M3 code (ESTIMATE) | 32,709 | 7.03 | **10** |

**Check of the 10-member line:**
- 59,091 + 7 × 4,656 = 91,683.
- Adding U-4's +4,200 gives 95,883.
- That is under 105k with about **9.1k** of headroom.

### 1.3 Options for G7

| # | Option | What changes | Cost | Security effect |
|---|---|---|---|---|
| G7-A | **Cap role members in the constructor (P13)** at a total of N (recommend **N = 10**, for example ≤ 2 admins and ≤ 8 minters). Add a validity rule V13: `adminCount + minterCount ≤ N` at deploy. At swap time, a count above the cap is `FieldUnreadable`, which is fail-closed | One new validity rule in `interfaces.md` §5 and one constant. The README "at most 8 per set" becomes "at most 10 in total" | About 20 lines for D1. Refuses larger tokens at deploy. The MVP's gas is bounded at about 92–96k (DERIVED) | Detection is unchanged. The liveness failure is pushed to "the token's own admin grew a role past the cap". That is fail-closed, LP removal still works, and it is the same actor who could already rug |
| G7-B | **Move member hashing off the swap path (P13 alternative):** `poke()` stores the member hash; the swap path checks only `getRoleMemberCount` and a stored hash | `beforeSwap` reads two counts instead of n members. New state | Swap overhead becomes roughly flat (count reads only, ESTIMATE about 63k at any size). More storage, more `poke()` logic, more tests | **Weaker:** a same-count **substitution** (revoke A, grant B) is invisible on the swap path until the next `poke()`. That breaks the "atomic grant + mint + swap" claim for substitutions. **Not recommended** as the only measure |
| G7-C | **Raise the 105k target** | Only the target number | Zero code. Users pay more gas per swap | No security change. 105k is a TA target, not a protocol limit. Honest only if stated as a change |
| G7-D | **TA full:** keep F3 (Safe) and F9 (custody) **out** of the swap path. Plan v3 already cuts them from the MVP. Optionally move F3 to `poke()` | Nothing for the MVP (already cut) | Zero for the MVP. TA full stays a documented FAIL / INDETERMINATE | A Safe or custody drift is detected at `poke()`, not at swap time |
| G7-E | **P14:** let the gate use the cheaper in-pool path, and/or vendor Safe 1.4.1 to measure a real Safe | Test fixture and dependency | Vendoring a new dependency needs approval and time. Only matters if F3 returns | None |

**Recommendation (not applied):**
- **G7-A with N = 10**, plus **G7-D** (F3 and F9 stay out of the MVP), and **keep the conservative path** as the gate (P14: no new Safe dependency now).
- **Reject G7-B** as the only mechanism.
- **G7-C** only if the team prefers supporting larger role sets over the 105k number. Say so publicly if chosen.
- M3's gas CI must measure **at the cap**, on both paths, including the U-4 reads (already in the M3 prompt).

---

## 2. G5: the unbounded restore-before-swap case, and the Q4 gap

### 2.1 What was measured (MEASURED, `g5-local.log`; STUB swap guard, not a real hook)

| Case | One transaction | Outcome |
|---|---|---|
| T12(a) | upgrade → mint → swap | **BLOCKED** by F4 |
| T12(a′) | upgrade → mint → downgrade → swap | **BOUNDED** by the F7 cap only |
| T12(b) | grant minter → mint → revoke → swap | **BOUNDED** by the F7 cap only |
| T12(c) | upgrade to an implementation that credits a balance without touching `totalSupply` and restores the slot itself → swap | **UNBOUNDED**: 1e30 credited (10^12 × CAP), every pin unchanged, and the check passes |
| Q4 | a UUPS proxy declared U0 | **accepted**; its upgrade is invisible to F4 |

Q4 candidate fix (`G5BytecodeWalker`, MEASURED):
- **2,982,332 gas** worst case at deploy (24,576 bytes of one-byte opcodes);
- 98,781 gas for PUSH32 chains;
- **falsely refuses** a plain OZ 5.5 `ERC20 + Multicall` token (scan 141,775 gas).

**Who can do T12(c):** only an attacker who holds the **upgrade key** (the ProxyAdmin owner) for a U2 token. T12(a′) and (b) also need the token admin key. All of these are insider or key-compromise attacks, which is exactly the Hyperbridge or Ankr class Breakwater claims to address.

### 2.2 Options for T12(c)

| # | Option | What changes | Cost | Effect |
|---|---|---|---|---|
| T12-1 | **Wording only (P7):** never say "bounded" for restore-before-swap. Use the pitch rule already in `gates.md` §G5 | README, pitch, RISK_REGISTER | Zero code. About 30 minutes for D4 | Honest. Coverage is unchanged: same-transaction stealth upgrades that restore themselves are out of scope |
| T12-2 | **F8: an `afterSwap` output bound (P5 4-flag set, C1)** | A fourth permission flag; a per-block or per-window output bucket in `afterSwap`; a new hook address (re-mine; G3 shows about 16k expected tries) | +2,221 gas no-op (MEASURED) plus real F8 logic (ESTIMATE +5–10k, at least one SSTORE). That eats about 1.5–2.5 members of the G7 budget. Adds about 1 day of D1 work, plus new tests and a changed permission set in the pending tests | Bounds the **swap output** per window, not the credit. The attacker extracts at most the F8 cap per window through **this** pool. It does nothing for other venues |
| T12-3 | Only accept U2 tokens whose ProxyAdmin owner is a timelock with delay ≥ T | A constructor check (owner code type or delay) | Medium. Needs a timelock interface and fixtures | Turns T12(c) into "needs a notice-period-long wait", which the keeper sees. Narrows the supported tokens |

### 2.3 Options for Q4

| # | Option | Cost | Effect |
|---|---|---|---|
| Q4-1 | **Opcode walk at deploy (P6):** U0 refuses runtime code that contains DELEGATECALL or CALLCODE | Up to 2,982,332 gas once per deploy (MEASURED). Refuses `ERC20 + Multicall`-style tokens (fail-safe). About 60 lines for D1 from the reviewed spike | Closes the "UUPS declared U0" gap on-chain |
| Q4-2 | Off-chain check only (the CLI or keeper reads the ERC-1967 slots before deploy) | Zero on-chain gas | Not enforced. A careless or malicious deployer can still declare U0 |
| Q4-3 | Accept and document ("U0 means the deployer asserts a non-proxy") | Zero | The gap stays. The README must not say "UUPS excluded" (J-2) |

**Recommendation (not applied):**
- **T12(c): T12-1 now (wording), and keep the Plan v3 three flags (P5 = 3 flags).**
  - T12-2 (F8) remains a separate hook variant, after M8, only if time allows.
  - Reason: it costs gas from the already-tight G7 budget and changes the permission set, the salt and the tests.
  - Even then it only bounds output through this one pool.
- **Q4: Q4-1 (the opcode walk), plus Q4-2 in the CLI as a second check.**
  - The 3.0M is a one-time cost, about 18% of the EIP-7825 2^24 per-transaction cap (DERIVED: 2,982,332 / 16,777,216). The activation status must be checked at M3.
  - The Multicall false refusal is acceptable for an MVP whose demo tokens are our own.

---

## 3. Proposals P3–P14

**Owner key:**
- **D1:** hook and contracts.
- **D2:** replays, deployer, mocks, position scripts.
- **D3:** ENS, ENSIP-28, keeper, LP agent.
- **D4:** repo, MCP, web, README, submission.

**Who must review:** every proposal changes `docs/interfaces.md`, which freezes only with all four approvals. The column below names who is **most affected**, so they must read it closely.

| # | What it changes | Who it affects | Recommend | Must review closely |
|---|---|---|---|---|
| P3 | `ControlDrift(field, expected, live)` always carries field hashes (`fh_i`), never raw codehashes. Pending test A-U1 expects fh4 | The hook's error ABI; the keeper and MCP decoding errors; UI messages | **Accept.** One encoding everywhere; the keeper can compare against the manifest directly | D1, D3, D4 |
| P4 | Constructor floor: T ≥ 3,600 s and P ≥ 600 s, except on chains 11155111 and 31337 (T ≥ 60) | Validity rules; demo timing; replays | **Accept.** A short T on mainnet would make the notice meaningless. The Sepolia exception keeps the demo inside 72 hours | D1, D2, D3 |
| P5 | Hook permissions: 3 flags (Plan v3) vs 4 (+`afterSwap`, needed for F8) | Hook address and salt; the pending permission tests; gas (+2,221); T12(c) | **3 flags** (see §2.2). F8 stays a separate variant | D1, D2 |
| P6 | U0 refuses code containing DELEGATECALL or CALLCODE (opcode walk) → `UnreadableUpgradePath` | Deploy gas (up to 3.0M); which tokens are accepted | **Accept** (see §2.3) | D1, D2 |
| P7 | T12 restore-before-swap wording and/or mitigation | README, pitch, RISK_REGISTER; F8 decision | **Accept the wording now**; the mitigation is decided by P5 | D4, D1 |
| P8 | Record that `hooksOptions = V4_NO_HOOKS` excludes **all** hooked pools, Breakwater's included (doc only) | The LP agent's Trading API route; J-5 | **Accept** (a fact). Also plan the LP agent's exit route without the paused pool (J-5 / A8) | D3 |
| P9 | The constructor requires `namehash(dnsName) == ensNode`, and/or the DNS name becomes a hashed spec parameter (the live resolver keys by name and ignores node) | Validity rules; specHash; the CLI; vectors if a parameter is added | **Accept the constructor check** (no encoding change). Adding a spec parameter would regenerate the vectors, so only if the team wants both | D1, D3 |
| P10 | A-MR3's 600k bound holds for ≤ 3 labels only: cap the labels at 3, or restate the bound as `(n+1)·(ENS_GAS + ~8k)` | Which issuer names are allowed; the `poke()` gas bound | **Accept the cap at 3 labels** (our issuer names are 2–3 labels) | D1, D3 |
| P11 | Keep ENS_GAS = 120,000 (a live cold `resolve()` is 19,784) | Nothing if kept | **Accept "no change"** (resolvers are upgradeable, so keep the headroom) | D1 |
| P12 | A ProxyAdmin codehash drift at read time → `ControlDrift(4, pinned[1], live)` (name an error for A-U5) | Hook error ABI; keeper decoding | **Accept** (mirrors A-U1; with P3 the payload is a field hash) | D1, D3 |
| P13 | A role-member cap derived from the gas budget, or hashing off the swap path | Supported tokens; validity rules; the README's supported-token text; the gas CI | **Accept the cap, N = 10 total** (G7-A). **Reject** hashing off the swap path as the only measure (G7-B) | D1, D2, D4 |
| P14 | Which settlement path defines the G7 gate; vendor a real Safe 1.4.1 to measure | The gas CI fixture; a new dependency | **Keep the conservative (not-in-pool) path. Reject the new Safe dependency for the MVP** (F3 is not in the MVP) | D1 |

S-series proposals, if reviewer S adds any, are listed in `docs/m2-review-findings.md` §S and in `docs/m2-proposed-interface-changes.md` as P15 onwards.

---

## 4. README disclosure: DRAFT wording (not applied)

**Facts this draft relies on (from `docs/m2-review-findings.md` J-1, the evidence logs and file timestamps):**
- M1 started **2026-12-02 22:35 UTC**.
- M2 gate code was written **2026-12-03, about 12:48–16:50 UTC**. That is about 5.2k lines under `gates/`, spike code that is ABI-compatible with the M3 test harnesses.
- Kickoff is **2026-12-03 17:00 UTC**.
- M2 review fixes and the final re-runs happened **after** kickoff.
- A concept film (`~/Desktop/breakwater-film/`, outside the repo) was also made before kickoff.
- No hook implementation, deployment or transaction exists.

### 4.1 Replacement text for the "Pre-kickoff code disclosure" section

> ## Pre-kickoff work disclosure (ETHGlobal Agentic Markets)
>
> **Kickoff: 2026-12-03 17:00 UTC. Some work in this repository was done before kickoff.**
>
> | Work | When (UTC) | What it is |
> |---|---|---|
> | Research and design documents | 2026-11-25 to 2026-12-02 | ideas, threat model, Plan v3 |
> | **M1 foundation code** | from 2026-12-02 22:35 | interfaces, field constants, the canonical fingerprint encoding, golden vectors, JSON schemas, the TypeScript encoding mirror, the tests-first suite, build and CI config |
> | **M2 feasibility gates** (`gates/`) | 2026-12-03, about 12:48–16:50 | throw-away spike code and measurements: the ENS manifest reader bounds, hook-address mining, upgrade-path reads, swap-path gas, fingerprint end to end, ENS and Trading API dry runs on a local fork. About 5.2k lines. It is not imported by `contracts/src` |
> | M2 review fixes and re-runs | after kickoff | fixes to the gate code and docs |
> | Concept film | before kickoff | a separate video, not in this repository |
>
> - **Not written before kickoff:** the hook implementation, the production libraries, every deployment and transaction, the agents, the MCP server and the UI.
> - **AI assistance:** all of it was written with AI assistance (Claude Code). See `docs/AI-USAGE-LOG.md`.
> - **Eligibility:** whether ETHGlobal's rules allow this is **unconfirmed** (risk X18). The team must confirm with ETHGlobal before submitting. This disclosure must stay in the submission.

### 4.2 Two options

| | Option 1: disclose as is | Option 2: re-derive the code after kickoff |
|---|---|---|
| **What happens** | Replace the README section with §4.1. Keep all M1 and M2 code. Ask ETHGlobal (X18) with this table attached | Freeze the pre-kickoff tree as a dated archive with a sha256 manifest, kept outside the submission or clearly labelled. Rewrite every file that ships in the submission (`contracts/src`, `packages/fingerprint`, the tests) after kickoff, from the **specs** (`interfaces.md`, Plan v3), without copying pre-kickoff code. `gates/` stays as labelled pre-kickoff research or is removed. Still disclose that design and research predate kickoff |
| **Time cost** | About 30 minutes (D4) | ESTIMATE 8–14 hours of the 72: re-writing M1 (encoding, vectors, TS mirror, schemas, tests) and re-running the gates. M3 slips by that much |
| **Risk** | If ETHGlobal rules pre-kickoff code ineligible, the partner and finalist prizes may be lost (the X18 risk already noted) | The rewrite would closely resemble the original (same spec, same author tools), so the "derived after kickoff" claim may not convince a judge. New bugs. Less time for the ENS live path (J-4) and the demo |
| **Honesty** | Fully honest | Honest **only if** the README still says the design and the earlier code existed and were archived |

**My recommendation:** **Option 1, and ask ETHGlobal now.** The value of Option 2 depends on a ruling we don't have. If ETHGlobal says pre-kickoff code is disqualifying, Option 2 is the fallback, so keep the archive manifest idea ready.

### 4.3 J-2: corrections to the README security claims (draft; apply with §4.1 if approved)

- **"Excluded: … UUPS proxies"** → "**Not supported:** UUPS proxies. **Known gap (G5 Q4):** a UUPS proxy declared U0 is currently accepted, and its upgrades are invisible. The proposed fix is P6 (a deploy-time opcode walk)."
- **Ankr row** ("A swap reverts on an atomic upgrade + mint + swap"): add "**Limit:** an upgrade that is undone in the same transaction before the swap is bounded only by the F7 cap; a stealth upgrade that credits balances without changing `totalSupply` and restores itself is **not bounded** in the MVP (G5 T12(c))."
- **F7 row:** add "F7 caps the `totalSupply` increase. It does not see balance credits that leave `totalSupply` unchanged."
- **Supported tokens:** "admin and minter sets of at most 8" → whatever P13 decides (recommended: "at most 10 members in total").

---

## 5. What I will not do without your approval

- Apply any option above.
- Edit `docs/interfaces.md` or the README.
- Add a dependency (Safe 1.4.1, EndpointV2).
- Start M2b or M3.
