# M2 assessment: feasibility and integration validation

> **Amended after reviewer S (2026-12-03, after kickoff). The body below is unchanged history.**
> - **G7 figures are +32 gas** after the S-4 stub fix: MVP 59,123, no-F3/F9 87,192, TA full 140,651 (in pool 131,720), 8+8 MVP 119,586 (`docs/evidence/g7/g7-post-s4.log`).
> - **§8/§10 C1:** "T12(c) is unbounded without F8, which needs `afterSwap`" no longer holds as a coupling. S-10 shows a per-window sell cap in `beforeSwap` rate-bounds it without `afterSwap` (P19, THEORETICAL).
> - **New CRITICAL S-1:** U2's F4 is bypassable by the ProxyAdmin owner (P15). The G5 conclusions about U2 hold only for honest implementations.
> - Decisions: `docs/m2-decisions-needed.md`. Findings: `docs/m2-review-findings.md` §S.
>
> **Amended 2026-12-04 (jan's decisions; the body is still unchanged history):**
> - **U2 is refused** in the MVP (U2-a; U0 only). Every U2 statement below describes a class the MVP no longer accepts.
> - **Restore-before-swap (§8 Q5, line "Is restore-before-swap bounded as claimed?")** is described as **bounded, not blocked**: on an accepted U0 token, minting through drift undone before the next observation is rate-bounded by the F7 cap per window and repeatable each window; balance credits that leave `totalSupply` unchanged are not bounded. Full wording: `docs/gates.md` §G5 "T12 wording". Three hook flags are kept (P5).
> - **Role members are capped at 10 in total** (P13). G7 figures changed again after this cap and P22; the current figures are in `docs/gates.md` and `docs/m2-decisions-needed.md` §1.

- **Status:** Phase 0 draft, **updated with M2a gate results on 2026-12-03 (~16:00 UTC)**. Each former HYPOTHESIS now carries a **RESULT** line backed by `docs/gates.md` and `docs/evidence/`. Where a result refuted a hypothesis, it says so.
- **Session note:** session 1 was cut off by the usage limit at about 13:03 UTC, with four builder agents part-way through. Session 2 finished the gates inline, without parallel builders.
- **Date:** 2026-12-03 (UTC).
- **Author:** orchestrator (Claude Code, Opus 5.5).
- **Authoritative design:** Plan v3 (`~/.claude/plans/kind-crunching-wren-…md`, §A–N, plus the M0 notes v1.1). `BUILD_PLAN.md`, `TECHNICAL_ARCHITECTURE.md` (TA) and `RISK_REGISTER.md` are pre-v3. Where they disagree with v3, v3 wins (v3 §D row 17).
- **Not edited:** `docs/interfaces.md` stays PROPOSED and was not touched in M2. Every proposed change is in `docs/m2-proposed-interface-changes.md`.

---

## 1. Baseline (Phase 0b): real numbers

Command: `scripts/m1-verify.sh` (full log: `docs/evidence/phase0/m1-verify.log`, exit 0).

| Suite | Expected | Measured | Δ |
|---|---|---|---|
| Solidity M1 gate (`forge test`, `test/m1`) | 53 pass | **53 passed, 0 failed, 0 skipped** (7 suites) | none |
| TypeScript (vitest) | 373 pass | **373 passed** | none |
| Forward (pending) tests | 119 failing by design | **0 passed, 119 failed, 0 skipped** | none |
| Secret scanner and self-test | pass | **clean; 9/9 planted violations caught, 0 false positives** | none |
| `cast` cross-check | 15/15 | **15/15 cases, 253 cast invocations** | none |

Pending failure reasons (`docs/evidence/phase0/pending-failure-reasons.txt`, deduplicated):

| Count | Reason |
|---|---|
| 44 | `M3: BreakwaterHook not implemented` |
| 4 | constructor tests expecting `InvalidSpec` |
| 2 | constructor tests expecting `ManifestMalformed` |
| 2 | constructor tests expecting `SpecMismatch` |
| 1 | constructor test expecting `UnreadableUpgradePath` |
| 27 | ManifestReader harness missing |
| 24 | BoundedCall harness missing |
| 15 | UpgradePath harness missing |
| **119** | |

This histogram is the reference: the final M2 run is diffed against it.

## 2. What exists (by file)

| Area | Files | State |
|---|---|---|
| Foundry config and deps | `contracts/{foundry.toml, remappings.txt, deps.lock}`, `scripts/vendor-deps.sh` | 8 vendored deps, digest-verified |
| Interfaces (PROPOSED) | `contracts/src/interfaces/{IBreakwaterHook, IBreakwaterHookVariants, IControlEpoch, IGlassProxy}.sol`, `external/*.sol` (8 files) | compile; selectors asserted |
| Constants and encoding | `contracts/src/lib/{FieldIds, FingerprintEncoding}.sol` | tested; 15 vectors |
| TS mirror | `packages/fingerprint/src/*.ts`, schemas, `vectors.json` (sha256 `8255158d…`) | strict TS, 373 tests |
| M1 tests | `contracts/test/m1/*.t.sol` (7 suites, including the X2 probe and X3 HookMiner feasibility for the **3-flag** set) | green |
| Forward tests | `contracts/test/pending/**` (harness interfaces, mocks, fixture, 119 tests) | red by design |
| Scripts | `scripts/{check-secrets.sh, m1-verify.sh, vendor-deps.sh}` | green |
| Docs | `docs/{interfaces.md, upstream-interfaces.md, AI-USAGE-LOG.md, m1-integration-report.md}` | — |

## 3. What does not exist

**M3 and later (out of scope for M2):**
- `BreakwaterHook` and the libraries `BoundedCall`, `ManifestReader`, `UpgradePath` and the leaky bucket (F7).
- Replays (ANKR, DOT, GALA).
- The keeper, the LP agent, MCP and the frontend.

**Never created:**
- ENS names, records or resolvers;
- any deployment on any network;
- a git repo or remote;
- keys or keystores (humans create these; Claude never touches them).

**Before M2, not yet built:** gate code (`gates/`), and evidence beyond M1.

## 4. Open items carried from M1 (report §D/§F and review)

| # | Item | Source | M2 handling |
|---|---|---|---|
| O1 | Interfaces, encoding, vectors and schemas are PROPOSED; D1–D4 approval is absent | M1 §F.1 | unchanged; never claimed |
| O2 | §10 items 7–20 (ABI additions, encoding refinements, V11/V12, constructor precedence A-H17) | M1 §F.2–3 | unchanged |
| O3 | Q2: the RootRegistry full address | interfaces §10 | **answered in G2 by two sources** (§6); proposed edit filed |
| O4 | Q3: `quarantineField` in `Status` | interfaces §10 | not an M2 gate; listed |
| O5 | Q4, Q5, Q6 | interfaces §10 | §7 below |
| O6 | X18: pre-kickoff eligibility | M1 §F.5 | **human-only**; not touched |
| O7 | Repo decision (vendoring vs submodules); CI actions pinned to SHAs | M1 §F.6 | unchanged; no git |
| O8 | X3: the real deploy salt depends on the M3 init code | M1 §F, docs item 18 | G3 re-proves feasibility; the real salt stays M3 |
| O9 | `hook` and `poolId` are bound by no hash; consumers must compare `hook.specHash()` | review MAJOR-1 | unchanged |
| O10 | The minimum T (Q6) | review MAJOR-2 | §7 |
| O11 | The secret gate is a heuristic | review MAJOR-3 | re-run with its self-test at the end of M2 |
| O12 | V12 for HAS_SAFE/OAPP/CUSTODY is not constructor-tested (MVP rejects those bits) | M1 §D | unchanged |
| O13 | Assumptions A-B1…A-H17 in `test/pending/README.md` | M1 §F.4 | the G2 and G5 spikes are written to the same assumptions; deviations listed |

## 5. Conflicts between the M2 directive and Plan v3 (surfaced, not resolved by me)

| # | Directive text | Plan v3 | What I do | Decision |
|---|---|---|---|---|
| **C1** | G3: mine for `BEFORE_INITIALIZE \| BEFORE_ADD_LIQUIDITY \| BEFORE_SWAP \| AFTER_SWAP` | Correction C and §F.2: the core hook has **no `afterSwap`**; only the F8 variant would. The directive's wording is BUILD_PLAN Step 7 (2026-11-29), which v3 superseded | Run G3 for **both** sets (the 4-flag set as written, and the v3 3-flag set). G7 also measures a no-op `afterSwap`. **Linked to T12 (§8 Q5):** `afterSwap` is the only point that sees actual swap output, so any bound that works whatever the cause needs it | **NEEDS-APPROVAL** |
| C2 | G1: "verify … the `TextChanged` topic" | The keeper rules in v3 §F.4 say `TextUpdated` (contracts-v2 `07e55a0`) | G2/G1 dry run checks the deployment ABI and live logs, and reports which topic is real | facts only |
| C3 | G7: "ENS read only on promotion" (TA §4) | Correction D: ENS is never read in `beforeSwap`; promotion happens only in `poke()` | G7 measures the swap path with **no** ENS read, and the ENS cost on `poke()` | DECIDED-BY-ME (measurement method only) |
| C4 | BUILD_PLAN G5 fallback: "refuse U2 and ship U0, U1 and U3" | v3: MVP U0/U2 only; U1/U3/U4 are cut | Adopt **no** fallback. Report results only | NEEDS-APPROVAL if G5 fails |
| C5 | G7 targets: 135k (Safe, 2 eids, 2 custody), 105k (without F3/F9) | v3 cuts F3, F5, F6, T1–T3 and F9 from the MVP | Measure three configurations: TA full, TA without F3/F9, and the v3 MVP. Targets are not changed | DECIDED-BY-ME (measurement method only) |

## 6. Q2 answered (evidence, not yet applied to `docs/interfaces.md`)

**ENSv2 Sepolia RootRegistry = `0xb458d6a3a77919449d03e7a6903c26827c1ec43f`.**

**Sources, which agree:**
1. `ensdomains/contracts-v2@07e55a0` `contracts/deployments/sepolia/RootRegistry.json` (`docs/evidence/g2/upstream-07e55a0-deployments-sepolia-RootRegistry.json`).
2. The ENS docs, https://docs.ens.domains/learn/deployments/, section "Sepolia (ENSv2)", fetched 2026-12-03 with HTTP 200 (`docs/evidence/g2/ens-docs-deployments-extract.txt`, page sha256 in `ens-docs-deployments.sha256`).

**Live checks (public RPC, read-only):**
- `getSubregistry("eth")` returns ETHRegistry `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`.
- The RootRegistry and ETHRegistry bytecode equals the `07e55a0` deployment artifacts, apart from 64 masked immutable bytes each (`docs/evidence/g2/live-bytecode-vs-07e55a0.txt`).
- `resolve(dnsEncode("crymeow.eth"), text(node, "com.twitter"))` returns ABI `bytes` wrapping `abi.encode("hhhhhh")`. Unset keys return an empty string.

**What this does NOT prove:**
- ~~the three-level walk~~: **done later in G2-LIVE** on a third-party name (`auditor.mysteryshopper-x402.eth`). A walk for **our own** subnames is still unproven;
- that **our** names can be written (G1, M2b).

## 7. Q4, Q5, Q6

### Q4 (verbatim)
> **UUPS proxy declared as U0** (from the tests-first review, A-U4). U0 pins only `EXTCODEHASH(token)`, and a UUPS proxy's codehash never changes when it is upgraded. Decide whether U0 must also require empty ERC-1967 implementation and admin slots at deploy. Without that check, a UUPS token could pass as "immutable".

**Reframing (fact):** the EVM has no opcode for reading another contract's storage, so the hook **cannot** check a token's ERC-1967 slots on-chain. The only enforceable options are:
- **(a)** An off-chain deploy-tool check: `eth_getStorageAt` on the implementation, admin and beacon slots must all be 0. This is not enforced by the hook code.
- **(b)** An on-chain bytecode check in the constructor: walk the token's runtime code opcode by opcode, skipping PUSH data, and refuse U0 if it contains `DELEGATECALL` (`0xf4`) or `CALLCODE` (`0xf2`), giving `UnreadableUpgradePath`.
  - It also catches proxies the deploy tool doesn't know about (any delegating code).
  - It falsely refuses tokens that delegatecall to themselves (OZ `Multicall`). That is fail-safe, but it reduces coverage.
- **(c)** A list of known proxy codehashes: incomplete, so rejected as the only check.

**Recommendation:** (b), plus (a) as defence in depth.
- ~~HYPOTHESIS: constructor scan gas ≤ ~1.5M for a 24 KB token.~~ **RESULT (G5): REFUTED.**
  - The worst case is **2,982,332 gas** (24,576 one-byte instructions); PUSH-heavy code costs 98,781.
  - That is under 1/4 of the EIP-7825 per-transaction cap.
  - The walk falsely refuses an OZ `ERC20 + Multicall` token.
  - G5 also confirms the gap itself: a UUPS proxy declared U0 is accepted, and its upgrade leaves fh4 unchanged.
- Status: **NEEDS-APPROVAL** (it changes the security model and adds a refusal rule).

### Q5 (verbatim)
> **Payload of `ControlDrift(F4)`.** The pending tests assume: the library-level codehash check carries raw codehashes `(pinned[0], EXTCODEHASH(token))` (A-U1); hook-level drift carries the field hashes `fh_i` (A-H1). Decide on one convention, or document both in NatSpec.

**Recommendation:** use one convention, field hashes everywhere.
- `fh4` already includes `tokenCodehash` as the first element of its tuple (docs §3.2). So any codehash change surfaces as `fh4` drift with no separate raw-codehash revert.
- Off-chain consumers decode one meaning per error, and the raw values come from `breakwater.fields`.
- This changes the expectation of pending test `test_M3_U*` (A-U1).
- Status: **NEEDS-APPROVAL** (it changes the meaning of an interface error, and a pending test).

### Q6 (verbatim)
> **Minimum notice period.** V11 forbids only `T = 0` and `P = 0`. Decide whether the hook enforces a floor (for example T ≥ 1 h for production), with the demo values (T = 300 s) allowed only on testnets.

**Recommendation:** a constructor floor.
- `T ≥ 3600` and `P ≥ 600` unless `block.chainid ∈ {11155111, 31337}`, where `T ≥ 60` applies.
- **Reason:** LPs and agents verify the hook by codehash. A floor in genuine Breakwater code makes "genuine hook" imply "at least 1 h of public notice", without anyone having to read `specHash`.
- The demo values (300 s) stay legal on Sepolia and anvil.
- Status: **NEEDS-APPROVAL** (it changes the security model, and the V11 text).

## 8. Devil's advocate (initial positions; each is updated with gate evidence)

1. **"ENS publishes, the hook decides": safe if the record writer and the token admin are both compromised?**
   - **Fact (v3 §F.3):** a manifest only starts a public PENDING countdown. Activation needs live == pending after T, plus a poke.
   - **HYPOTHESIS (not a gate in M2; M3 R/S tests):** an attacker holding both keys can still change the control plane only after T in public; LPs and the LP agent can exit during T. That is a delay, not a block.
   - **RESULT (G5, partial):** with both the token-admin and ProxyAdmin keys, a **same-transaction** stealth upgrade that restores itself (T12(c)) is **not** delayed at all. It never shows up as a control-plane change. "ENS publishes, the hook decides" protects only changes that persist to swap time.
   - **Risks:**
     - the 300 s demo T (Q6);
     - an attacker with both keys can also *cancel* an honest pending manifest (griefing, not theft).
   - **Evidence needed:** the R and S tests at M3; G2 shows fail-frozen reads only.
2. **Can a hostile resolver or token grief swaps through gas or returndata, and does the hook fail closed without freezing honest LPs forever?**
   - **RESULT (G2):** fail-frozen confirmed on the MOCK for every hostile mode, plus an invariant over 16,384 fuzzed calls with 0 reverts.
     - A looping resolver or a 1 MB return or revert bomb costs the caller 186,893 gas.
     - The worst honest 3-label read costs 566,317, within A-MR3 (600k). A-MR3 does **not** hold for 4 or more labels.
   - **HYPOTHESIS (unchanged, M3):**
     - Resolver: ENS is never on the swap path (Correction D), so a hostile resolver can only stall promotion (fail-frozen).
     - Token getters: they can make swaps revert `FieldUnreadable`, but only someone controlling the token code can do that, and changing the code changes F4.
     - LPs are never frozen: removal never calls the hook.
   - **G2 proves the bounded reads:**
     - 30k getter gas;
     - 120k ENS gas;
     - 1,024-byte return cap;
     - caller loss ≤ 1/64 of what it forwards. **RESULT:** this holds only at GETTER_GAS (41,606 ≤ 78,125). At ENS_GAS one hop costs about the cap (127,597), and the bound that matters is A-MR3.
3. **Does the 135k target survive reality?** HYPOTHESIS: the MVP (F1, F2, F4-U2, F7) comes in well under 105k, and the TA full set is close to 135k. G7 measures it against a hookless twin.
   - **RESULT (G7):**
     - **Revised after review U-1 to U-3.** The first figures (56,291 / 84,360 / 137,819) were 2,800 low: a same-value SSTORE.
     - At 1 admin + 2 minters, token not in pool: MVP **59,091**, TA without F3/F9 **87,160** (both PASS ≤ 105k), and **TA full 140,619 (FAIL ≤ 135k)**.
     - **Member count dominates:** +4,656 gas per role member. At the stub's 8+8 cap the **MVP FAILs** (119,554 not in pool; 110,542 in pool).
     - **TA full is path-dependent:** 131,688 with a direct ERC-20 settle, 140,697 with claims or a middle hop, both with a MOCK Safe. A real Safe is unmeasured, so the verdict is INDETERMINATE.
     - A no-op `afterSwap` adds 2,221.
     - The targets were not changed.
   - **If the targets are exceeded:** report it. Candidate cuts (NEEDS-APPROVAL) are F3 and fewer role members.
4. **Which upgrade classes are silently unreadable, and does the refusal logic cover them?**
   - **RESULT (G5):** OZ 5 transparent proxies and direct-admin UUPS declared as U2 are refused with `UnreadableUpgradePath()`, at the spike's deploy-time `assertReadable`. A foreign ProxyAdmin and the non-MVP classes are refused too.
   - A **UUPS proxy declared as U0 is NOT refused** by the current design (Q4). G5 tests all three.
5. **Is restore-before-swap bounded as claimed?** RISK_REGISTER T12 claims "bounded for legacy tokens" by F7, F9 and F8.
   - **RESULT (G5), confirmed:** in the v3 MVP, F8 and F9 are cut, so only F7 remains, and F7 reads `totalSupply`, which a malicious implementation controls.
     - (a) is **blocked** by F4.
     - (a′) and (b) are **bounded by the F7 cap only**.
     - (c) is **unbounded**: 1e30 credited, 10^12 × CAP.
   - G5 runs three atomic cases:
     - (a) upgrade, mint, swap: F4 catches it;
     - (b) grant minter, mint, revoke, swap: bounded by F7 only;
     - (c) upgrade to an implementation that credits balances without touching `totalSupply` and restores the implementation slot itself, then swap: **expected UNBOUNDED in the MVP**.
   - If (c) is confirmed, it matches Plan v3 §H ("no bounded claims without F8"). It contradicts RISK_REGISTER T12, and it is a pitch risk for the ANKR replay.
6. **Does a pass based on mocks say anything about live ENSv2?** Partly.
   - **RESULT:** G2-LIVE ran our spike reader against live ENSv2 on a read-only fork, with 2-level and 3-level third-party names. The G1 dry run rehearsed the **write** path against the live code on a local fork.
   - Cold live `resolve()` costs 19,784; a 3-level walk plus `resolve` costs 49,831.
   - The live resolver **ignores `node`** (F-G2-1).
   - The emitted topic is `TextUpdated`.
   - A real Sepolia write (G1 live) is still BLOCKED.
   - **Strong (live, read-only):** the addresses, the deployed bytecode against `07e55a0`, and the `resolve()` path and encoding on a real resolver.
   - **Weak (MOCK):** the oversized, reverting and gas-griefing resolver behaviour. Those tests prove our reader's bounds, not ENS behaviour.
   - **Not proven at all:** writing our own records on Sepolia (G1 live, M2b; only rehearsed on a local fork) and the subname walk for our own names.
   - **Since proven:** the real resolver's cold `resolve()` gas, 19,784 against the 120k cap (G2-LIVE).
7. **Which assumption, if wrong, causes M3 rework?** Ranking after M2 evidence:
   - **RESULT:** item 2 (ENS_GAS) is **resolved**: the live cost is about 6× under the cap.
   - The top risks are now:
     - T12 (confirmed unbounded);
     - the dnsName/ensNode binding (F-G2-1, new);
     - Q5;
     - Q4.
   - Original ranking, by HYPOTHESIS:
   1. the T12 bound (it could need the F8 variant or `afterSwap`, which means a different mined address);
   2. ENS_GAS = 120k being enough for a real resolver;
   3. Q5's error payload convention;
   4. the U0 refusal rule (Q4).

## 9. Gate-by-gate blockers

| Gate | Needs | Available now | Phase |
|---|---|---|---|
| G2 manifest read | anvil; a free Sepolia RPC (read-only fork); the full RootRegistry address; the pinned interfaces | all available (publicnode verified: chain 11155111, block 12263099 at assessment time) | **M2a** |
| G3 HookMiner | pinned v4-periphery `HookMiner.sol` (`src/utils/HookMiner.sol`, confirmed at M1); forge | available | **M2a** |
| G5 upgrade path | pinned OZ 4.9.6 (proxy, ProxyAdmin, AccessControlEnumerable); OZ 5.5.0 (refusal case); forge | available. UUPS fixtures exist in both OZ versions | **M2a** |
| G7 gas | v4-core test utils (`Deployers`); OZ 4.9.6; **MOCK** Safe and LayerZero endpoint (not vendored, and adding them needs approval) | available, with MOCKs labelled | **M2a** |
| G8 fingerprint E2E | anvil; viem 2.58.4 (installed); `packages/fingerprint`; OZ fixtures | available; no new deps | **M2a** |
| G1 ENS write | Sepolia ETH, a signer key, MockUSDC (open mint), labels, the **user's "APPROVE M2b"** | not available (keys); a dry run is possible | **M2b, BLOCKED** |
| G4 Trading API quote | a free API key, the API Terms read, the **user's "APPROVE M2b"** | not available (key); Terms and docs can be read now | **M2b, BLOCKED** |
| G6 LayerZero OFT hop | — | out of scope (directive) | **not run** |

## 10. Conflict outcomes after M2a (facts; decisions stay with the user)

| # | Outcome |
|---|---|
| C1 | Both flag sets were mined and deployed (G3). A no-op `afterSwap` costs +2,221 gas (G7). T12(c) is unbounded without F8, which needs `afterSwap` (G5). **Still NEEDS-APPROVAL** (P5). |
| C2 | **Resolved by observation.** The G1 dry run on a fork of the live deployment emits `TextUpdated(uint256,string,string,string)`, not `TextChanged`. |
| C3 | ENS is never read on the swap path in G7. The promotion-time ENS cost is 49,831 (G2-LIVE). |
| C4 | No fallback adopted. G5 passed for U2 (OZ 4.9.6), so the "refuse U2" fallback is moot. |
| C5 | Three configurations measured (G7, post-review, 1+2 members, not in pool): MVP 59,091 · no-F3/F9 87,160 · TA full 140,619 (FAIL). A matrix over member count and token placement is in `docs/gates.md` §G7 result B. |
