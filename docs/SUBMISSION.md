# Breakwater: submission texts

**Status:** final drafts for the ETHGlobal submission form (2026-12-06), for review before pasting.
- Every number and claim is listed under "Facts used", with its label and its evidence in this repo.
- Counts were computed by script (Python `len()` and `str.split()`).
- The texts claim nothing that depends on the MANAGED live demo, which has not run yet. Its tx hashes have slots under "After the live run".

## Texts

### Tagline (2 sentences)

**Count:** 288 characters, 52 words.

> Breakwater is a Uniswap v4 hook that reverts a swap when a token's admins, minters or code have changed without the issuer's public notice. The notice is an ENS text record with a countdown, so an announced change waits out the notice period and an unannounced one is blocked at the pool.

### Short description

**Limit:** 100 characters or fewer. **Count:** 95 characters, 16 words.

> Uniswap v4 hook: swaps revert when a token's admins, minters or code change without ENS notice.

### Long description

**Limit:** 250 words or fewer. **Count:** 1529 characters, 249 words.

> A token's issuer can change who controls it (a new admin, a new minter, replaced code) and a Uniswap pool keeps trading. Breakwater is a v4 hook that makes the swap revert when the token's control plane has drifted from what the issuer announced. Before each swap it recomputes a fingerprint of the admin set, minter set and codehash and compares it with the active one; it also rate-limits net supply growth per window. Changes go through public notice: the issuer publishes a 204-character manifest in the ENS text record breakwater.manifest, anyone calls poke(), and a matching change is promoted only after the notice period. Unannounced drift quarantines the pool; without re-confirmation it becomes exit-only. Liquidity removal never calls the hook. On Sepolia we replayed two attack patterns with our own test tokens on twin pools. Without the hook, the pools lost 96.21% and 9.06% of their test-stablecoin side; with it, the same attacks reverted with ControlDrift and VelocityExceeded. We also deployed a hook in MANAGED mode on Sepolia that read its manifest from breakwater-demo.eth at deploy. Two deterministic agents are on main: a keeper that calls poke and reopen (270 unit tests) and an LP exit agent that withdraws from quarantined pools (53). Both ran the full story on a local Sepolia fork, not on Sepolia. Limits we state: a mint up to the cap is bounded, not blocked (at most velocityCap per window, repeatable); only non-proxy tokens are accepted; multisig, LayerZero, custody and price-band checks are cut.

### How it's made

**Limit:** 250 words or fewer. **Count:** 1493 characters, 238 words.

> The hook is Solidity 0.8.26 on OpenZeppelin's uniswap-hooks BaseHook and pinned v4-core, built with Foundry. It uses three permissions (beforeInitialize, beforeAddLiquidity, beforeSwap) and a static 0.30% fee; there is no remove permission, so LP exit never touches it. Four libraries do the work: BoundedCall caps every token getter at 30,000 gas, ManifestReader walks the ENSv2 registries and parses the manifest at fixed offsets with 120,000 gas per call, LeakyBucket holds the supply-velocity rule, and UpgradePath pins the codehash. The notable hack: ENS is read only in poke, reopen and the constructor, never in the swap path, so an ENS outage freezes promotions but never blocks a matching swap. The encoding is specified in docs/interfaces.md with 15 golden vectors generated in TypeScript/viem and re-derived independently in Solidity and with cast. We wrote the tests first: 53, 121, 56 and 16 tests pass across four Foundry profiles. Worst asserted swap overhead is 86,566 gas. Hooks deploy by CREATE2 with a mined salt so the address encodes the permission bits. A read-only script re-checks 200 Sepolia facts. TypeScript packages: the fingerprint mirror, the bw issuer CLI, a keeper that calls poke and reopen (270 unit tests) and an LP exit agent (53), both deterministic with no LLM; on a local Sepolia fork they ran the full story, but not yet on Sepolia. We used Claude Code throughout; every session is logged in docs/AI-USAGE-LOG.md, and no AI runs in the enforcement path.

### Uniswap Foundation prize

**Limit:** 80 words or fewer. **Count:** 452 characters, 72 words.

> Breakwater uses v4 hooks as enforcement at the venue: beforeSwap reverts when the token's admins, minters or code drifted without notice or supply grew past a per-window cap; beforeAddLiquidity pauses adds outside ACTIVE; there is no remove permission, so LP exit never calls the hook. On Sepolia, twin pools on the v4 PoolManager got the same attacks: the hookless ones lost 96.21% and 9.06% of their test-stablecoin side, the protected ones reverted.

### ENS prize

**Limit:** 80 words or fewer. **Count:** 460 characters, 66 words.

> Breakwater makes an ENS text record the issuer's public, machine-readable change notice. breakwater.manifest holds a 204-character commitment; the hook walks ENSv2 RootRegistry to resolver, gas-bounded, only at deploy and in poke and reopen, never in swaps. Unreadable ENS freezes promotions and never blocks matching swaps. On Sepolia, breakwater-demo.eth carries the manifest and a MANAGED hook read it at deploy. We drafted an ENSIP standardising both keys.

## How we used AI

**Count:** 437 characters, 74 words.

> We built Breakwater with Claude Code as a coding assistant: it drafted contracts, tests, scripts and docs, and ran local builds and read-only checks. People reviewed every change, signed every transaction in their own terminals, and the AI never held a key. No AI runs in the hook or the agents: all are deterministic code. Each session is logged in docs/AI-USAGE-LOG.md with what the AI generated, what it ran and what a human verified.

Details: `docs/AI-USAGE-LOG.md` (one entry per session).

## After the live run: slots, not claims

The MANAGED live demo (steps H and I) **has not run**, so nothing above claims it. After the run, record its hashes here and in `docs/evidence/m6-managed/README.md`. Only then may sentences like the two below be added to the texts.

| Step | What it is meant to show | Tx hash | Label |
|---|---|---|---|
| H | An announced change, published in `breakwater.manifest` on `breakwater-demo.eth`, is promoted by `poke` after the notice period T, and the next swap succeeds | *slot: not run yet* | none until a hash exists |
| I | An unannounced change on the same token makes the swap revert | *slot: not run yet* | none until a hash exists |

Sentences for after the run (not part of any text above):
- Long description: "In the recorded demo, an announced change on that hook is promoted after the notice period and an unannounced change reverts." The long description is at 249 of 250 words, so adding this 21-word sentence means cutting at least 20 words elsewhere first.
- ENS prize: "The demo shows an announced change there taking effect after the notice period."

## Labels used

| Label | Meaning |
|---|---|
| **TESTED (LOCAL)** | A named test passed. The suites were re-run on 2026-12-06 for this file, with outputs in `docs/evidence/submission-docs/`; the agent unit tests were re-run on `main` at `07cc7cc`, with outputs in `docs/evidence/agents-merged/`. |
| **TESTED (FORK)** | Ran on a local anvil fork of Sepolia (block 12278600). Every transaction went to the fork only, nothing was sent to Sepolia, and the run is not in CI. Fork tx hashes are not Sepolia hashes. Evidence: `docs/evidence/agents-fork/fork-story-transcript.txt`. |
| **MEASURED** | Read from a saved output, a config file or a chain read. MEASURED (SEPOLIA) means read on Sepolia, backed by a tx hash or a read-only call recorded in `docs/evidence/`. |
| **DEMONSTRATED (SEPOLIA)** | A Sepolia transaction shows the behaviour. Used only where a tx hash backs it. |
| **ESTIMATE** | A computed or approximate figure, not measured. |
| **PROPOSED** | A design or spec that is not frozen or not built. |

## Facts used

Every number and claim in the texts above, with its label and source.

| Fact in the texts | Value | Label | Evidence |
|---|---|---|---|
| Manifest length and key | 204 characters, `breakwater.manifest` | PROPOSED (spec not frozen); the parser is TESTED (LOCAL) | `docs/interfaces.md` §1, §3.5; `contracts/test/pending/unit/ManifestReader.t.sol` |
| Swap reverts on admin drift | `ControlDrift` field 1 | DEMONSTRATED (SEPOLIA); TESTED (LOCAL) | tx [`0x2df1edb0…`](https://sepolia.etherscan.io/tx/0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8) (`docs/evidence/m4-sepolia/phase4-summary.md`); `test_M3_S2_dotForgedAdminRevertsControlDriftF1` |
| Swap reverts on a mint above the cap | `VelocityExceeded`, moved 5 x cap | DEMONSTRATED (SEPOLIA); TESTED (LOCAL) | tx [`0xdecd028b…`](https://sepolia.etherscan.io/tx/0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976) (`docs/evidence/m4-sepolia/4.4-protected-GALA.txt`); `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded` |
| Hookless DOT twin drained | 96.21% (9621 bps) of its mUSD | DEMONSTRATED (SEPOLIA) | tx [`0xfacebdf8…`](https://sepolia.etherscan.io/tx/0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7) (`docs/evidence/m4-sepolia/phase4-summary.md`); `docs/replays.md` |
| Hookless GALA twin drained | 9.06% (906 bps) of its mUSD | DEMONSTRATED (SEPOLIA) | tx [`0xa93742bf…`](https://sepolia.etherscan.io/tx/0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2) (`docs/evidence/m4-sepolia/phase4-summary.md`); `docs/replays.md` |
| Sepolia replays used our own test tokens, SNAPSHOT mode, one key | — | MEASURED (SEPOLIA) | `docs/replays.md` "Sepolia runs"; `README.md` |
| MANAGED hook read its manifest from `breakwater-demo.eth` at deploy | hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`, ACTIVE with the manifest's hashes afterwards | MEASURED (SEPOLIA) | manifest set by tx [`0x46a1f36d…`](https://sepolia.etherscan.io/tx/0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b); hook deployed by tx [`0xce55ccb1…`](https://sepolia.etherscan.io/tx/0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb); reads in `docs/evidence/m6-managed/README.md` ("Checks after E3") |
| A matching change is promoted only after the notice period | — | TESTED (LOCAL), ENS mocks only | `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed`, `test_M4_D6_permissionlessPokePromotesAfterEnsReread` |
| Quarantine, then exit-only without re-confirmation | — | TESTED (LOCAL) | `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift`, `test_M4_SM01_qLimitLeadsToExitOnlyWhateverIsPending` |
| LP removal never calls the hook | — | TESTED (LOCAL); not shown on Sepolia | `test_M4_A1_removalWorksInEveryState`, `test_M3_A2_hookNeverCalledDuringRemovalActive` |
| Bounded mint | ≤ `velocityCap` per `velocityWindow`, repeatable each window | TESTED (LOCAL); not run on Sepolia | `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`, `testFuzz_acceptedIncreaseIsRateBounded` |
| Only non-proxy (U0) tokens accepted | — | TESTED (LOCAL) | `test_M3_CT02b_u2ProxyIsRefusedAtDeploy`, `test_C2_classesU1U3U4RevertUnreadableUpgradePath_class5IsInvalidSpec` |
| Multisig, LayerZero, custody and price-band checks cut | — | PROPOSED (designed, not built) | `docs/interfaces.md` §1 (P2, P3); `docs/coverage-matrix.md` |
| `beforeAddLiquidity` pauses adds outside ACTIVE | `AddsPaused` (PENDING, QUARANTINED), `PoolExitOnly` (EXIT_ONLY) | TESTED (LOCAL) | `test_M4_SM04_addsPausedWhilePending`, `test_M4_SM05_addsPausedWhileQuarantined`, `test_M4_SM06_exitOnlyBlocksSwapsAndAdds` |
| Solidity 0.8.26, OpenZeppelin uniswap-hooks BaseHook v1.1.1, Foundry | — | MEASURED (config) | `contracts/foundry.toml`; `contracts/deps.lock` |
| Three permissions, static fee 3000 (0.30%) | — | TESTED (LOCAL) | `test_M3_SM16_permissionBitsAreExactlyTheThreeCoreFlags`, `test_M3_SM13_wrongFeeRevertsSpecMismatch` |
| Getter gas cap, ENS gas cap | 30,000; 120,000 | MEASURED (constants) | `contracts/src/lib/FieldIds.sol`; `docs/interfaces.md` §1 |
| ENS never read in the swap path; outage freezes promotions only | — | TESTED (LOCAL), ENS mocks only | `test_M3_D4_noEnsCallDuringSwaps`, `test_M3_D1_resolverRevertsSwapOutputUnchanged`, `test_M4_SM10_pokeIsFailFrozenOnBadEns` |
| Golden vectors | 15, re-derived by Solidity and `cast` | TESTED (LOCAL) | `packages/fingerprint/vectors.json`; `contracts/test/m1/FingerprintVectors.t.sol` |
| Tests across four profiles | 53, 121, 56, 16, all passed | TESTED (LOCAL), re-run 2026-12-06 | `docs/evidence/submission-docs/forge-{default,pending,m3,integration}.txt` |
| Worst asserted swap overhead | 86,566 gas | MEASURED (local) | `docs/gas-report.md` (a); `contracts/test/m3/HookGas.t.sol` |
| CREATE2 with a mined salt | address low 14 bits 10368 | MEASURED (SEPOLIA) | `docs/evidence/m6-managed/README.md` (E1, Gate 2) |
| Read-only Sepolia verifier | 200 checks | MEASURED (SEPOLIA) | `docs/evidence/m5-verify/verify_sepolia.py`; `docs/sepolia-verification.md` |
| Keeper on `main` (`packages/keeper/`): deterministic, no LLM; calls poke and reopen | 270 unit tests | TESTED (LOCAL), re-run 2026-12-06 on `main` at `07cc7cc` | `packages/keeper/README.md`; `docs/evidence/agents-merged/keeper-unit-tests.txt` |
| LP exit agent on `main` (`packages/lp-exit-agent/`): deterministic, no LLM; withdraws its position from a QUARANTINED or EXIT_ONLY pool | 53 unit tests | TESTED (LOCAL), re-run 2026-12-06 on `main` at `07cc7cc` | `packages/lp-exit-agent/README.md`; `docs/evidence/agents-merged/lp-exit-agent-unit-tests.txt` |
| Both agents ran the full story on a local Sepolia fork, not on Sepolia | new manifest → keeper poke → PENDING → promotion after T → unannounced change → keeper poke → QUARANTINED → LP agent withdraws | TESTED (FORK); no Sepolia transaction | `docs/evidence/agents-fork/fork-story-transcript.txt`; `packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts` |
| AI use; no AI in the enforcement path | — | MEASURED (log) | `docs/AI-USAGE-LOG.md` ("Rules we followed") |

## Name and wording check

Checked on 2026-12-06 by case-insensitive grep over the six submission documents (`docs/SUBMISSION.md`, `docs/coverage-matrix.md`, `docs/ENSIP-draft.md`, `docs/judge-qa.md`, `docs/test-map.md`, `docs/pre-submission-checklist.md`).

| Check | Pattern | Hits |
|---|---|---|
| School or class wording | `class project`, `course`, `college`, `university`, `homework`, `assignment`, `student`, `semester`, `professor`, `lecture` | 0 outside this section |
| Personal names other than the internal owner references | teammate and account names | 0 |
| Internal planning codenames | plan file names, worktree names | 0 |
| Project name | "Breakwater" | used throughout; no other project name |

- **Personal names.** "Jan" appears only in the internal "Open for Jan" list below and in one checklist reference to it.
- **Internal labels.** P-numbers, reviewer finding IDs and D1–D4 roles appear only in the reference documents, where they point to repo files. The paste-ready texts contain none.
- **Framing.** The texts are written as a competition submission.

## Name search (web)

The goal was to find existing crypto or DeFi projects named "Breakwater".

**Searches run** (web search, 2026-12-06):
- "Breakwater crypto DeFi protocol";
- `"Breakwater" blockchain token Ethereum`;
- "Breakwater web3 project github ethereum";
- `"Breakwater" Uniswap hook OR ETHGlobal OR "breakwater finance"`;
- `"Breakwater" crypto protocol OR token OR DAO OR wallet` (extended search).

**Results:**
- None of the result titles or summaries named a crypto or DeFi project called "Breakwater".
- No result page could be opened: the two requested returned HTTP 403. So no result is listed.

This does not show that the name is free. A manual check is still open (see below).

## Open for Jan

1. **The README "Not done" list is out of date on ENS.** It says there was no real ENS read or write. `docs/evidence/m6-managed/README.md` records real `setText` writes and a MANAGED hook on Sepolia whose constructor read the manifest. The texts state that setup as MEASURED (SEPOLIA). Update the README after the live run; it was not changed here.
2. **Agents: done.** PR #30 put the keeper (`packages/keeper/`, 270 unit tests) and the LP exit agent (`packages/lp-exit-agent/`, 53 unit tests) on `main`, and the README and these texts now say so. Both are TESTED (FORK), not run on Sepolia.
3. **Agents on Sepolia** remain a team decision: a first live keeper `poke` there quarantines both SNAPSHOT pools (`packages/keeper/README.md`, "Sepolia warning"). The fork run's transactions are not Sepolia transactions and fill no H or I slot.
4. **`docs/demo-script.md` is out of date** in the same places: its ENS answer and the "What is not done" segment. `docs/judge-qa.md` uses the newer facts.
5. **Incident names dropped.** The research notes (outside this repo) name more incidents and sources. They cannot be backed by repo evidence, so they were removed. Only the DOT/Hyperbridge, Gala and Ankr patterns remain, as the repo describes them. To use the others, add a sourced research file to the repo first.
6. **"Safe".** The paste-ready texts now say "multisig". The reference documents keep "Safe config" and `SAFE_CONFIG` as the name of the Safe product and of field F3.
7. **Prize track names and limits.** Check them on the ETHGlobal form.
8. **The PoolManager.** The texts say "the v4 PoolManager", not "official", because the Uniswap deployments page has not been checked directly (`docs/demo-script.md`).
9. **Live run H and I.** Fill the slots above and in `docs/coverage-matrix.md`, `docs/test-map.md`, `docs/judge-qa.md` and `docs/ENSIP-draft.md`.
10. **AI log.** The pre-kickoff planning section and its first table row still lack dates and details, and only Jan can supply them.
11. **Team members and roles** for the form are not in the repo.
12. **Test gaps.** `docs/test-map.md` lists 2 partial and 3 uncovered items. Closing them means adding tests only, because the hook is frozen.
13. **Spec approval.** `docs/interfaces.md` is still PROPOSED, with the D2 and D4 approvals pending.
14. **Web name search.** It needs a manual follow-up: GitHub, ETHGlobal showcase, X, trademark registers.
15. **Video.** Decide who records it.
