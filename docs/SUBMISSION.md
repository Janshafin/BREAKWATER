# Breakwater: submission texts

**Status:** final drafts for the ETHGlobal submission form (2026-12-06), for review before pasting.
- Every number and claim is listed under "Facts used", with its label and its evidence in this repo.
- Counts were computed by script (Python `len()` and `str.split()`).
- The MANAGED live demo (steps H and I) ran on Sepolia on 2026-12-06. Its hashes are under "The MANAGED live demo" below and in `docs/evidence/m7-live-demo/README.md`. It did not go in one clean take: attempt 1 missed the grant window and attempt 2 quarantined the pool by an operator error. The texts claim only what its transactions show.

## Texts

### Tagline (2 sentences)

**Count:** 288 characters, 52 words.

> Breakwater is a Uniswap v4 hook that reverts a swap when a token's admins, minters or code have changed without the issuer's public notice. The notice is an ENS text record with a countdown, so an announced change waits out the notice period and an unannounced one is blocked at the pool.

### Short description

**Limit:** 100 characters or fewer. **Count:** 95 characters, 16 words.

> Uniswap v4 hook: swaps revert when a token's admins, minters or code change without ENS notice.

### Long description

**Limit:** 250 words or fewer. **Count:** 1534 characters, 243 words.

> A token's issuer can change who controls it (a new admin, a new minter, replaced code) and a Uniswap pool keeps trading. Breakwater is a v4 hook that makes the swap revert when the token's control plane has drifted from what the issuer announced. Before each swap it recomputes a fingerprint of the admin set, minter set and codehash and compares it with the active one; it also rate-limits net supply growth per window. Changes go through public notice: the issuer publishes a 204-character manifest in the ENS text record breakwater.manifest, anyone calls poke(), and a matching change is promoted only after the notice period. Unannounced drift quarantines the pool; without re-confirmation it becomes exit-only. Liquidity removal never calls the hook. On Sepolia we replayed two attack patterns with our own test tokens on twin pools. Without the hook, the pools lost 96.21% and 9.06% of their test-stablecoin side; with it, the same attacks reverted with ControlDrift and VelocityExceeded. A MANAGED hook on Sepolia reads its manifest from breakwater-demo.eth; there, live, an announced change was promoted after the notice period, and an unannounced one reverted swaps and was quarantined. Two deterministic agents on main took part: a keeper calling poke and reopen, and an LP exit agent withdrawing from quarantined pools. Limits we state: a mint up to the cap is bounded, not blocked (at most velocityCap per window, repeatable); only non-proxy tokens are accepted; multisig, LayerZero, custody and price-band checks are cut.

### How it's made

**Limit:** 250 words or fewer. **Count:** 1560 characters, 245 words.

> The hook is Solidity 0.8.26 on OpenZeppelin's uniswap-hooks BaseHook, built with Foundry. It uses three permissions and a static 0.30% fee; with no remove permission, LP exit never touches it. Four libraries: BoundedCall caps every token getter at 30,000 gas, ManifestReader walks ENSv2 and parses the manifest at fixed offsets (120,000 gas per call), LeakyBucket holds the supply-velocity rule, UpgradePath pins the codehash. The notable hack: ENS is read only in poke, reopen and the constructor, never in swaps, so an ENS outage freezes promotions but never blocks a matching swap. docs/interfaces.md specifies the encoding, with 15 golden vectors generated in TypeScript/viem and re-derived in Solidity and cast. Tests came first: 53, 121, 63 and 16 pass across four Foundry profiles. Worst asserted swap overhead: 89,546 gas. Hooks deploy by CREATE2 with a mined salt encoding the permission bits. TypeScript: the fingerprint mirror, the bw issuer CLI, a keeper calling poke and reopen (272 unit tests) and an LP exit agent (53), both deterministic, no LLM. Both ran live on Sepolia against the MANAGED hook: the keeper promoted an announced change after the notice period and quarantined an unannounced one. Earlier, one attempt missed its window and another quarantined the pool by our operator error; the LP agent exited and the keeper reopened the pool. A read-only script passes 331 Sepolia checks. A read-only UI shows real chain data: no wallet, no writes. Claude Code assisted throughout (docs/AI-USAGE-LOG.md); no AI runs in the enforcement path.

### Uniswap Foundation prize

**Limit:** 80 words or fewer. **Count:** 452 characters, 72 words.

> Breakwater uses v4 hooks as enforcement at the venue: beforeSwap reverts when the token's admins, minters or code drifted without notice or supply grew past a per-window cap; beforeAddLiquidity pauses adds outside ACTIVE; there is no remove permission, so LP exit never calls the hook. On Sepolia, twin pools on the v4 PoolManager got the same attacks: the hookless ones lost 96.21% and 9.06% of their test-stablecoin side, the protected ones reverted.

### ENS prize

**Limit:** 80 words or fewer. **Count:** 487 characters, 69 words.

> Breakwater makes an ENS text record the issuer's public, machine-readable change notice. breakwater.manifest holds a 204-character commitment; the hook walks ENSv2 RootRegistry to resolver, gas-bounded, only at deploy and in poke and reopen, never in swaps. Unreadable ENS freezes promotions and never blocks matching swaps. On Sepolia, a MANAGED hook reads breakwater-demo.eth; live, an announced change was promoted after the notice period. We drafted an ENSIP standardising both keys.

## How we used AI

**Count:** 647 characters, 108 words.

> We built Breakwater with Claude Code as a coding assistant: it drafted contracts, tests, scripts and docs, and ran local builds and read-only checks. People reviewed every change. People signed the deployer's transactions in their own terminals, except in the live demo's step H redo and step I, where Claude Code signed them through a keystore at our instruction. The keeper and the LP exit agent signed their own transactions with their own keys (KEEPER_PK, LP_PK). No AI runs in the hook or the agents: all are deterministic code. Each session is logged in docs/AI-USAGE-LOG.md with what the AI generated, what it ran and what a human verified.

Details: `docs/AI-USAGE-LOG.md` (one entry per session).

## The MANAGED live demo (steps H and I)

Run on Sepolia on 2026-12-06 against the MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`. Every transaction, with what it shows, is in `docs/evidence/m7-live-demo/README.md`.

| Step | What it shows | Tx hashes | Label |
|---|---|---|---|
| H (redo) | An announced change, published in `breakwater.manifest` on `breakwater-demo.eth`, is promoted by `poke` after the notice period T, and the next swap succeeds | HR-1 [`0xa956dee0…93d1`](https://sepolia.etherscan.io/tx/0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1), HR-2 [`0x42ff35a7…77df`](https://sepolia.etherscan.io/tx/0x42ff35a7d7dc5555ec418db89e7bfb1d82a43b9d7faba5e2daf65d5b2cab77df), HR-3 [`0x74eea868…741f`](https://sepolia.etherscan.io/tx/0x74eea868f247799c2a185c4296eac33f3c76801e6c3b7edf8de7f0225c91741f), HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144), I0 [`0xe65c7df0…36cb`](https://sepolia.etherscan.io/tx/0xe65c7df0421f150dd50c18e1d80a73c2bebea46ca7f3af13c5b394f3afb536cb) | DEMONSTRATED (SEPOLIA) |
| I | An unannounced change on the same token makes the swap revert (`ControlDrift`); `poke` quarantines the pool (`PoolQuarantined`); the hookless twin still trades | I2 [`0x6ad4285d…304e`](https://sepolia.etherscan.io/tx/0x6ad4285d64b058a7e419d7f6d39d35f3c08f564f282c8c579d61debe154d304e), I3b [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28), I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56), I6a [`0x99431144…1b85`](https://sepolia.etherscan.io/tx/0x99431144848df2b8151f2d1db91ca706179c2c8ab299235b6d633eb425241b85), I6b [`0xfd2d9b47…af3b`](https://sepolia.etherscan.io/tx/0xfd2d9b47f71d433aa313bfbe7227cf455bf206280f45bd688866fd8d2200af3b) | DEMONSTRATED (SEPOLIA) |
| Attempt 1 | The operator missed the grant window; the keeper cancelled the pending manifest on grace expiry and after the issuer withdrew it | A1-2 [`0xf4e24519…b02a`](https://sepolia.etherscan.io/tx/0xf4e245192687acfe9e2bd63585b71254c8101e5e2804952491a0bb4e7404b02a), A1-4 [`0x03c0affb…26b1`](https://sepolia.etherscan.io/tx/0x03c0affbbbdf00cc8cfff01267ae70afd5506aee084d9f4b3371b94e615926b1), A1-7 [`0xff4951e8…fbe1`](https://sepolia.etherscan.io/tx/0xff4951e8f5036645093bfff90c0c978107c0e320d895b00efa5254c48d9ffbe1), A1-8 [`0x9e9a186e…a041`](https://sepolia.etherscan.io/tx/0x9e9a186e5f0dd8e67cc48d1e407fb7f1003fc2b31fe9c13fd069ea438ef2a041) | DEMONSTRATED (SEPOLIA) (cancel paths) |
| Attempt 2 | **Operator error:** a grant sent before its manifest. The keeper quarantined the pool one block later, the LP exit agent withdrew, and the pool was reopened after a manifest and a full notice period | A2-1 [`0x67910b4d…3b50`](https://sepolia.etherscan.io/tx/0x67910b4d792842b0dbeb78f432e7873c4d56a8b9eb2265238a996d99df933b50), A2-2 [`0x11d6520f…1fed`](https://sepolia.etherscan.io/tx/0x11d6520f63844060e2c670343f521cd6a16f506d1f5525e3465caf92d8151fed), A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996), A2-4 [`0x3a840aee…a623`](https://sepolia.etherscan.io/tx/0x3a840aee6ef12a511ae30729d63b1c3e7b5a77770b8cb1392e87a6b2f7fea623), A2-6 [`0x124c01d8…797b`](https://sepolia.etherscan.io/tx/0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b) | DEMONSTRATED (SEPOLIA) (quarantine, LP exit, reopen) |

- **Final state:** QUARANTINED as of block 12281732. From QA + 900 s (QA = 1796552604) the first `poke` by anyone moves the hook to EXIT_ONLY, by design; nothing can reopen it after that. EXIT_ONLY was not demonstrated.
- **Not shown on Sepolia:** a change made live after publication but before T; the hookless twin during PENDING.
- The revert reasons of the two failed swaps (I3b, I6a) come from `eth_call` replays at the block before; the mined transactions show status 0 only.

## Labels used

| Label | Meaning |
|---|---|
| **TESTED (LOCAL)** | A named test passed. All suites were re-run 2026-12-06 on `main` at `dd4d924`, with outputs in `docs/evidence/docs-final/2026-12-06-final3-*.txt`. |
| **TESTED (FORK)** | Ran on a local anvil fork of Sepolia (block 12278600). Every transaction went to the fork only, nothing was sent to Sepolia, and the run is not in CI. Fork tx hashes are not Sepolia hashes. Evidence: `docs/evidence/agents-fork/fork-story-transcript.txt`. |
| **MEASURED** | Read from a saved output, a config file or a chain read. MEASURED (SEPOLIA) means read on Sepolia, backed by a tx hash or a read-only call recorded in `docs/evidence/`. |
| **DEMONSTRATED (SEPOLIA)** | A Sepolia transaction shows the behaviour. Used only where a tx hash backs it. |
| **ESTIMATE** | A computed or approximate figure, not measured. |
| **PROPOSED** | A design or spec that is not frozen or not built. |

## Facts used

Every number and claim in the texts above, with its label and source.

| Fact in the texts | Value | Label | Evidence |
|---|---|---|---|
| Manifest length and key | 204 characters, `breakwater.manifest` | in use: the deployed MANAGED hook read it from ENS on Sepolia. The spec's approval table (`docs/interfaces.md`) still reads PROPOSED: D1 and D3 approved, D2 and D4 pending (deferred, register R22b). The parser is TESTED (LOCAL) | `docs/interfaces.md` §1, §3.5; `contracts/test/pending/unit/ManifestReader.t.sol` |
| Swap reverts on admin drift | `ControlDrift` field 1 | DEMONSTRATED (SEPOLIA); TESTED (LOCAL) | tx [`0x2df1edb0…`](https://sepolia.etherscan.io/tx/0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8) (`docs/evidence/m4-sepolia/phase4-summary.md`); `test_M3_S2_dotForgedAdminRevertsControlDriftF1` |
| Swap reverts on a mint above the cap | `VelocityExceeded`, moved 5 x cap | DEMONSTRATED (SEPOLIA); TESTED (LOCAL) | tx [`0xdecd028b…`](https://sepolia.etherscan.io/tx/0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976) (`docs/evidence/m4-sepolia/4.4-protected-GALA.txt`); `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded` |
| Hookless DOT twin drained | 96.21% (9621 bps) of its mUSD | DEMONSTRATED (SEPOLIA) | tx [`0xfacebdf8…`](https://sepolia.etherscan.io/tx/0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7) (`docs/evidence/m4-sepolia/phase4-summary.md`); `docs/replays.md` |
| Hookless GALA twin drained | 9.06% (906 bps) of its mUSD | DEMONSTRATED (SEPOLIA) | tx [`0xa93742bf…`](https://sepolia.etherscan.io/tx/0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2) (`docs/evidence/m4-sepolia/phase4-summary.md`); `docs/replays.md` |
| Sepolia replays used our own test tokens, SNAPSHOT mode, one key | — | MEASURED (SEPOLIA) | `docs/replays.md` "Sepolia runs"; `README.md` |
| MANAGED hook read its manifest from `breakwater-demo.eth` at deploy | hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`, ACTIVE with the manifest's hashes afterwards | MEASURED (SEPOLIA) | manifest set by tx [`0x46a1f36d…`](https://sepolia.etherscan.io/tx/0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b); hook deployed by tx [`0xce55ccb1…`](https://sepolia.etherscan.io/tx/0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb); reads in `docs/evidence/m6-managed/README.md` ("Checks after E3") |
| A matching change is promoted only after the notice period | promoted at F + 132 s, change live at F + 120 s, T = 60 s | TESTED (LOCAL), ENS mocks only; DEMONSTRATED (SEPOLIA) for the announced path (a change made before T was not run on Sepolia) | `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed`, `test_M4_D6_permissionlessPokePromotesAfterEnsReread`; HR-3 [`0x74eea868…741f`](https://sepolia.etherscan.io/tx/0x74eea868f247799c2a185c4296eac33f3c76801e6c3b7edf8de7f0225c91741f), HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144) |
| Quarantine, then exit-only without re-confirmation | — | quarantine: TESTED (LOCAL), DEMONSTRATED (SEPOLIA); exit-only: TESTED (LOCAL) only | `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift`, `test_M4_SM01_qLimitLeadsToExitOnlyWhateverIsPending`; I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56) |
| LP removal never calls the hook | — | TESTED (LOCAL); on Sepolia the LP exit agent removed its position from a QUARANTINED pool (A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996)) | `test_M4_A1_removalWorksInEveryState`, `test_M3_A2_hookNeverCalledDuringRemovalActive` |
| Bounded mint | ≤ `velocityCap` per `velocityWindow`, repeatable each window | TESTED (LOCAL); not run on Sepolia | `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`, `testFuzz_acceptedIncreaseIsRateBounded` |
| Only non-proxy (U0) tokens accepted | — | TESTED (LOCAL) | `test_M3_CT02b_u2ProxyIsRefusedAtDeploy`, `test_C2_classesU1U3U4RevertUnreadableUpgradePath_class5IsInvalidSpec` |
| Multisig, LayerZero, custody and price-band checks cut | — | PROPOSED (designed, not built) | `docs/interfaces.md` §1 (P2, P3); `docs/coverage-matrix.md` |
| `beforeAddLiquidity` pauses adds outside ACTIVE | `AddsPaused` (PENDING, QUARANTINED), `PoolExitOnly` (EXIT_ONLY) | TESTED (LOCAL) | `test_M4_SM04_addsPausedWhilePending`, `test_M4_SM05_addsPausedWhileQuarantined`, `test_M4_SM06_exitOnlyBlocksSwapsAndAdds` |
| Solidity 0.8.26, OpenZeppelin uniswap-hooks BaseHook v1.1.1, Foundry | — | MEASURED (config) | `contracts/foundry.toml`; `contracts/deps.lock` |
| Three permissions, static fee 3000 (0.30%) | — | TESTED (LOCAL) | `test_M3_SM16_permissionBitsAreExactlyTheThreeCoreFlags`, `test_M3_SM13_wrongFeeRevertsSpecMismatch` |
| Getter gas cap, ENS gas cap | 30,000; 120,000 | MEASURED (constants) | `contracts/src/lib/FieldIds.sol`; `docs/interfaces.md` §1 |
| ENS never read in the swap path; outage freezes promotions only | — | TESTED (LOCAL), ENS mocks only | `test_M3_D4_noEnsCallDuringSwaps`, `test_M3_D1_resolverRevertsSwapOutputUnchanged`, `test_M4_SM10_pokeIsFailFrozenOnBadEns` |
| Golden vectors | 15, re-derived by Solidity and `cast` | TESTED (LOCAL) | `packages/fingerprint/vectors.json`; `contracts/test/m1/FingerprintVectors.t.sol` |
| Tests across four profiles | 53, 121, 63, 16, all passed | TESTED (LOCAL), re-run 2026-12-06 on `main` at `dd4d924` | `docs/evidence/docs-final/2026-12-06-final3-forge-{default,pending,m3,integration}.txt` |
| Worst asserted swap overhead | 89,546 gas, with the F7 word written (86,566 steady); both asserted ≤ 105,000 by `test_gas_worstCaseAtCap_notInPool_within105k` | MEASURED (local), re-run 2026-12-06 on `main` at `dd4d924` | `docs/evidence/docs-final/2026-12-06-final3-forge-m3-gas-gate.txt`; `docs/gas-report.md` (a); `contracts/test/m3/HookGas.t.sol` |
| CREATE2 with a mined salt | address low 14 bits 10368 | MEASURED (SEPOLIA) | `docs/evidence/m6-managed/README.md` (E1, Gate 2) |
| Read-only Sepolia verifier | 331 checks, 331 PASS, 0 FAIL: 200 for the SNAPSHOT run (sections 1–9) and 131 for the MANAGED setup and live demo (section 10); run 2026-12-06 | MEASURED (SEPOLIA) | `docs/evidence/m5-verify/verify_sepolia.py`; `docs/sepolia-verification.md` |
| Keeper on `main` (`packages/keeper/`): deterministic, no LLM; calls poke and reopen | 272 unit tests passed, 1 skipped; anvil e2e 3 of 3 | TESTED (LOCAL), re-run 2026-12-06 on `main` at `dd4d924` | `packages/keeper/README.md`; `docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`; `docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt` |
| LP exit agent on `main` (`packages/lp-exit-agent/`): deterministic, no LLM; withdraws its position from a QUARANTINED or EXIT_ONLY pool | 53 unit tests | TESTED (LOCAL), re-run 2026-12-06 on `main` at `dd4d924` | `packages/lp-exit-agent/README.md`; `docs/evidence/docs-final/2026-12-06-final3-lp-exit-agent-unit-tests.txt` |
| Both agents ran the full story on a local Sepolia fork | new manifest → keeper poke → PENDING → promotion after T → unannounced change → keeper poke → QUARANTINED → LP agent withdraws | TESTED (FORK) | `docs/evidence/agents-fork/fork-story-transcript.txt`; `packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts` |
| The agents sent the live demo's keeper and LP transactions on Sepolia | keeper: pokes and a reopen; LP agent: one withdrawal | DEMONSTRATED (SEPOLIA) | `docs/evidence/m7-live-demo/README.md` |
| AI use; no AI in the enforcement path; who signed what | — | MEASURED (log) | `docs/AI-USAGE-LOG.md` ("Rules we followed"); `docs/evidence/m7-live-demo/README.md` ("Who signed what") |

## Name and wording check

Checked on 2026-12-06 by case-insensitive grep over the six submission documents (`docs/SUBMISSION.md`, `docs/coverage-matrix.md`, `docs/ENSIP-draft.md`, `docs/judge-qa.md`, `docs/test-map.md`, `docs/pre-submission-checklist.md`).

| Check | Pattern | Hits |
|---|---|---|
| Wording that frames the entry as anything other than a competition submission | a fixed word list, kept out of the submission documents | 0 |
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

1. **README: done.** It now states the MANAGED setup, the live demo, the missed window and the operator error.
2. **Agents: done.** Both are on `main` (272 and 53 unit tests) and both sent live-demo transactions on Sepolia, against the MANAGED hook only.
3. **Agents against the SNAPSHOT hooks** remain a team decision: a first live keeper `poke` there quarantines both SNAPSHOT pools (`packages/keeper/README.md`, "Sepolia warning").
4. **`docs/demo-script.md`: updated** for the live demo.
5. **Incident names dropped.** The research notes (outside this repo) name more incidents and sources. They cannot be backed by repo evidence, so they were removed. Only the DOT/Hyperbridge, Gala and Ankr patterns remain, as the repo describes them. To use the others, add a sourced research file to the repo first.
6. **"Safe".** The paste-ready texts now say "multisig". The reference documents keep "Safe config" and `SAFE_CONFIG` as the name of the Safe product and of field F3.
7. **Prize track names and limits.** Check them on the ETHGlobal form.
8. **The PoolManager.** The texts say "the v4 PoolManager", not "official", because the Uniswap deployments page has not been checked directly (`docs/demo-script.md`).
9. **Live run H and I: done.** Recorded above and in `docs/coverage-matrix.md`, `docs/test-map.md`, `docs/judge-qa.md`, `docs/ENSIP-draft.md` and `README.md`. The verifier's new MANAGED section still needs a recorded run.
10. **AI log.** The pre-kickoff planning section and its first table row still lack dates and details, and only Jan can supply them.
11. **Team members and roles** for the form are not in the repo.
12. **Test gaps.** `docs/test-map.md` lists 2 partial and 3 uncovered items. Closing them means adding tests only, because the hook is frozen.
13. **Spec approval.** `docs/interfaces.md` is still PROPOSED, with the D2 and D4 approvals pending.
14. **Web name search.** It needs a manual follow-up: GitHub, ETHGlobal showcase, X, trademark registers.
15. **Video.** Decide who records it.
