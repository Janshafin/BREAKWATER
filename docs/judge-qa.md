# Judge Q&A (20 questions)

**Status:** 2026-12-06.

**Format.** Each answer is 50 words or fewer. The label and evidence line below each answer is not counted.

**Sources.**
- Answers marked "(from the demo script)" come from `docs/demo-script.md` (Judge Q&A), shortened.
- The ENS and agent answers use newer evidence: `docs/evidence/m6-managed/README.md`, `docs/evidence/m7-live-demo/README.md` (the MANAGED live demo), `packages/keeper/`, `packages/lp-exit-agent/` and `docs/evidence/agents-fork/fork-story-transcript.txt`.

**Labels.**
- TESTED (LOCAL): the tests were re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-*.txt`).
- TESTED (FORK): it ran on a local anvil fork of Sepolia (block 12278600); every transaction went to the fork only; not in CI (`docs/evidence/agents-fork/fork-story-transcript.txt`).
- DEMONSTRATED (SEPOLIA): a Sepolia tx hash backs it.
- MEASURED: a recorded read or receipt.
- PROPOSED: designed, not built.

**What these answers do not claim.** The MANAGED live demo on Sepolia (steps H and I) ran on 2026-12-06, but not as one clean take: attempt 1 missed the grant window and attempt 2 quarantined the pool by an operator error (`docs/evidence/m7-live-demo/README.md`). No answer claims a change made live before T, or EXIT_ONLY, on Sepolia.

## Idea

**1. What does Breakwater do?**
It is a Uniswap v4 hook that reverts a swap when the token's admins, minters or code changed without the issuer's public notice. It also rate-limits net supply growth per window. The notice is a manifest: an ENS text record in MANAGED mode, a pinned set in SNAPSHOT mode.
*TESTED (LOCAL): `test_M3_S2_dotForgedAdminRevertsControlDriftF1`, `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded`. DEMONSTRATED (SEPOLIA): reverted swaps `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8` (DOT) and `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976` (GALA), in `docs/evidence/m4-sepolia/phase4-summary.md`.*

**2. Is this the real DOT or GALA token? Is anything simulated?** (from the demo script)
Neither token is real: `ReplayDOT` and `ReplayGALA` are our own test tokens, paired with a test stablecoin that has no value. The Sepolia transactions, pools and v4 PoolManager are real. Revert reasons were decoded by replaying each call one block earlier, because a mined revert carries no reason.
*MEASURED (SEPOLIA): the test tokens and transactions in `docs/replays.md`, for example hookless DOT tx `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7`. The revert reasons come from an `eth_call` one block earlier (`docs/evidence/m4-sepolia/phase4-summary.md`).*

**3. Which real incidents does this address?**
We replay two patterns: an admin grant through a forged message (DOT / Hyperbridge), and a bulk mint by a minter that already held the role (GALA). Replaced code on a non-proxy token (the Ankr code half) is tested locally. Other patterns need fields cut from the MVP.
*DEMONSTRATED (SEPOLIA) for DOT and GALA (txs `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8`, `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976`); TESTED (LOCAL) for code replacement (`test_F4_codeChangeRevertsControlDriftWithFieldHashes`); PROPOSED for the cut fields: `docs/coverage-matrix.md`.*

## Uniswap

**4. What exactly does the hook check?** (from the demo script)
Before each swap it compares the token's admin set, minter set and code against the active fingerprint, and it rate-limits net supply growth per window (F7). A mismatch reverts with `ControlDrift` (naming the field) or `VelocityExceeded`.
*TESTED (LOCAL): `test_M3_S2_dotForgedAdminRevertsControlDriftF1`, `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded`, `test_F4_codeChangeRevertsControlDriftWithFieldHashes`.*

**5. What does a swap cost with the hook?** (from the demo script)
The worst asserted local case is 89,546 gas of overhead, when the F7 word is written (86,566 without the write), against a 105,000 target. On Sepolia the reverted attacks used 264,203 gas (DOT) and 133,407 (GALA).
*MEASURED (local): `docs/evidence/docs-final/2026-12-06-final3-forge-m3-gas-gate.txt` (re-run 2026-12-06 on `main` at `dd4d924`), `docs/gas-report.md` (a), `contracts/test/m3/HookGas.t.sol`. MEASURED (SEPOLIA): `docs/demo-script.md` facts table; `docs/evidence/m4-sepolia/phase4-summary.md`.*

**6. Does it block liquidity removal?** (from the demo script)
No. The hook has no remove permission, so removal never calls it. Withdrawal is still subject to the token's own transfer rules. It was shown on Sepolia: the LP exit agent removed its whole position (42992) from the QUARANTINED MANAGED pool, tx A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996).
*TESTED (LOCAL): `test_M4_A1_removalWorksInEveryState`, `test_M3_A2_hookNeverCalledDuringRemovalActive`, `test_M4_A2b_hookNeverCalledDuringRemovalExitOnly`, `test_M3_A3_pausedTokenClearPathRecoversPairedAsset`, `invariant_M4_I1_removalNeverBlocked`, `test_lpExit_stillWorksAfterTheRevertedAttack`.*

**7. Deploying cost about 32 million gas. Is that a problem?** (from the demo script, extended)
It is a one-time cost per pool. On Sepolia the two SNAPSHOT hooks used 32,204,326 and 32,195,006 gas, and the MANAGED hook 32,665,633; blocks there mined 44.5M gas limits. Our earlier local estimate was about 7M. We did not investigate the difference.
*MEASURED (SEPOLIA): `docs/replays.md`; `docs/evidence/m6-managed/README.md` (E3). ESTIMATE: the 7M figure (`docs/demo-script.md`).*

## ENS

**8. Where does ENS come in?**
The issuer publishes `breakwater.manifest`, a 204-character commitment, as an ENS text record. The hook reads it only in `poke`, `reopen` and its constructor, never in swaps. On Sepolia, `breakwater-demo.eth` holds it. Live, an announced change was promoted after T; an unannounced one reverted swaps and was quarantined.
*TESTED (LOCAL): `test_M3_D4_noEnsCallDuringSwaps`. MEASURED (SEPOLIA): manifest tx `0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b`, hook deploy tx `0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb` (`docs/evidence/m6-managed/README.md`). DEMONSTRATED (SEPOLIA): HR-1 [`0xa956dee0…93d1`](https://sepolia.etherscan.io/tx/0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1), HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144) (promotion), I3b [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28) (`ControlDrift`), I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56) (quarantine), `docs/evidence/m7-live-demo/README.md`.*

**9. What if ENS is down or the record is garbage?**
The design is fail-frozen. An unreadable or malformed record counts as "no manifest". Promotions freeze, swaps whose live state matches the active one continue, and `poke` never reverts on ENS data. This was not exercised on Sepolia.
*TESTED (LOCAL), ENS mocks only: `test_M4_SM10_pokeIsFailFrozenOnBadEns`, `testFuzz_pokeNeverRevertsOnArbitraryResolverReturndata`, `test_M3_D1_resolverRevertsSwapOutputUnchanged`, `test_M3_D2_malformedRecordSwapOutputUnchanged`, `test_M3_D3_poisonedEnsActiveSwapsSucceed`.*

**10. What can a hostile ENS name owner do?**
It can start, replace or cancel a public countdown. While a value is pending, liquidity adds pause. Replacing restarts the clock, and no bound on replacements is specified. It cannot make drift trade before T. After a quarantine, it decides whether reopen is possible.
*TESTED (LOCAL): `test_M4_SM04_addsPausedWhilePending`, `test_M4_SM03_newManifestReplacesThePendingSlot`, `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed`. PROPOSED (open question): the bound on replacements (`docs/interfaces.md` §11, P20).*

**11. Is this a standard others can use?**
`docs/ENSIP-draft.md` drafts the two keys, `breakwater.manifest` and `breakwater.fields`, with exact parsing rules. It has not been submitted to ENS. The spec underneath it (`docs/interfaces.md`) still awaits two of the four team approvals.
*PROPOSED: `docs/ENSIP-draft.md`; `docs/interfaces.md` (status header).*

## Agents

**12. Who calls `poke` and `reopen`?**
Anyone can: the hook has no owner. On `main` there is a deterministic TypeScript keeper with no LLM. On each block it reads the hook, decides with one pure function, simulates the call, then sends it or only logs it. Dry-run is the default.
*TESTED (LOCAL): `packages/keeper/README.md`; 272 unit tests passed, 1 skipped (`docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`).*

**13. Has the keeper run on a real chain?**
Yes, on Sepolia, against the MANAGED hook only. It recorded manifests, cancelled them, promoted one after T, quarantined unannounced changes twice, and reopened once. Never against the SNAPSHOT hooks: a live `poke` would quarantine both SNAPSHOT pools.
*DEMONSTRATED (SEPOLIA): HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144) (promote), I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56) (quarantine), A2-6 [`0x124c01d8…797b`](https://sepolia.etherscan.io/tx/0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b) (reopen); every keeper tx in `docs/evidence/m7-live-demo/README.md`. TESTED (FORK): `docs/evidence/agents-fork/fork-story-transcript.txt`.*

**14. Is there an LP agent?**
Yes, on `main`: a deterministic LP exit agent with no LLM. When the hook is QUARANTINED or EXIT_ONLY it removes its own position through the v4 PositionManager. Dry-run is default. On Sepolia it withdrew its whole position from the quarantined MANAGED pool; that quarantine came from our operator error.
*DEMONSTRATED (SEPOLIA): A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996) (`docs/evidence/m7-live-demo/README.md`). TESTED (LOCAL): 53 unit tests (`docs/evidence/docs-final/lp-exit-agent-unit-tests.txt`); TESTED (FORK): `docs/evidence/agents-fork/fork-story-transcript.txt` (step 6); `packages/lp-exit-agent/README.md`.*

## Security and limits

**15. Can an attacker get around it?** (from the demo script)
Yes, in three documented ways:
- **Restore-before-swap is bounded, not blocked.** Net supply growth is at most the F7 cap per window, repeatable each window.
- **Facade tokens** that call a replaceable ledger are not covered.
- **A role set grown past 10** pauses swaps.

*TESTED (LOCAL): `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`, `test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines`; `README.md` "Known limits".*

**16. Has the hook had an external security review?** (from the demo script)
No external review is claimed anywhere in the repo. It has had internal reviews, with registered findings.
*MEASURED (repo contents): no audit is claimed in `README.md`; the internal reviews are `docs/m2-review-findings.md` and `docs/evidence/reviewer-s/REPORT.md`.*

**17. What about upgradeable proxies such as Ankr's?**
The MVP accepts only non-proxy (U0) tokens. Proxies are refused at deploy, because a ProxyAdmin owner can make every U2 read return the pinned values. So Ankr's proxy-upgrade shape is not covered. Replaced code on a U0 token is covered.
*TESTED (LOCAL): `test_M3_CT02b_u2ProxyIsRefusedAtDeploy`, `test_F4_codeChangeRevertsControlDriftWithFieldHashes`; `README.md` "Supported tokens".*

## Process

**18. How do I know the numbers are not made up?** (from the demo script)
A read-only script re-reads 331 facts from Sepolia: 200 from the SNAPSHOT run (receipts, balances, pool state, supplies and revert data) and 131 from the MANAGED setup and live demo. Its last recorded run printed `PASS: 331   FAIL: 0` (`docs/evidence/m5-verify/verify-output.txt`). It never prints the RPC URL. Run it yourself.
*MEASURED (SEPOLIA): `docs/evidence/m5-verify/verify_sepolia.py`; `docs/sepolia-verification.md`; run recorded in `docs/AI-USAGE-LOG.md` (2026-12-06 fix entry).*

**19. One key played every role?** (from the demo script)
Yes. One key was deployer, issuer and attacker on the SNAPSHOT run, and deployer, issuer, token admin and ENS owner on the MANAGED setup. That deviates from the plan, which wanted separate holders.
*MEASURED (SEPOLIA): `docs/replays.md` "Sepolia runs"; `docs/evidence/m6-managed/README.md` (header).*

**20. How did you use AI?**
Claude Code drafted code, tests and docs, and ran builds and read-only checks. People signed the deployer's transactions, except in the live demo's step H redo and step I: Claude Code signed those, as instructed, through a keystore. The keeper and the LP exit agent signed their own transactions with their own keys (KEEPER_PK, LP_PK). No AI runs in the hook or agents. Every session is logged.
*MEASURED (log): `docs/AI-USAGE-LOG.md`; `docs/evidence/m7-live-demo/README.md` ("Who signed what").*
