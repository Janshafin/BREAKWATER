# Breakwater

**Breakwater is a Uniswap v4 hook that makes a swap revert when the token's control plane (admins, minters, code) has changed without the issuer's public notice.** The notice is a manifest (in MANAGED mode, an ENSv2 text record; in SNAPSHOT mode, a pinned set with no ENS). The hook (`contracts/src/BreakwaterHook.sol`) is built and frozen for now: P18 and P19 are not adopted. Two deterministic agents (no LLM) are on `main` (PR #30): the keeper (`packages/keeper/`), **TESTED (LOCAL)** with 270 unit tests, and the LP exit agent (`packages/lp-exit-agent/`), **TESTED (LOCAL)** with 53 unit tests (`docs/evidence/agents-merged/`). Together they ran the full MANAGED story on a local fork of Sepolia: **TESTED (FORK)** (`docs/evidence/agents-fork/fork-story-transcript.txt`). On 2026-12-06 both ran live on Sepolia against the MANAGED hook, and the MANAGED live demo (steps H and I) is **DEMONSTRATED (SEPOLIA)**, every transaction in `docs/evidence/m7-live-demo/README.md`. It was not one clean take: attempt 1 missed the grant window, and attempt 2 quarantined the pool by an operator error ("MANAGED live demo on Sepolia" below). How AI was used: [`docs/AI-USAGE-LOG.md`](docs/AI-USAGE-LOG.md).

**Liquidity removal:** Breakwater never blocks liquidity removal through its hook. Actual withdrawal remains subject to the underlying token's transfer restrictions. Status: **TESTED (LOCAL)** (tests A1, A2, A2b, A3 and the replays' LP-exit tests, listed in the table below). On Sepolia, the LP exit agent removed its whole position from the QUARANTINED MANAGED pool (A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996)): **DEMONSTRATED (SEPOLIA)** for that one pool.

## Uniswap v4 integration

All of the v4 integration is one contract, [`contracts/src/BreakwaterHook.sol`](contracts/src/BreakwaterHook.sol), built on OpenZeppelin `uniswap-hooks` `BaseHook` (pins in `contracts/deps.lock`). Line numbers are for this commit.

| What | Where |
|---|---|
| Permission flags: `beforeInitialize`, `beforeAddLiquidity`, `beforeSwap` (and nothing else) | `getHookPermissions()`, [`BreakwaterHook.sol` L167-L171](contracts/src/BreakwaterHook.sol#L167-L171) |
| `beforeInitialize`: one pool per hook, must hold the token and use the spec's static fee | `_beforeInitialize`, [`BreakwaterHook.sol` L174-L180](contracts/src/BreakwaterHook.sol#L174-L180) |
| `beforeAddLiquidity`: adds allowed only while ACTIVE | `_beforeAddLiquidity`, [`BreakwaterHook.sol` L183-L193](contracts/src/BreakwaterHook.sol#L183-L193) |
| `beforeSwap`: state check, live control-plane fingerprint vs the active manifest, supply-velocity bucket; returns `ZERO_DELTA` | `_beforeSwap`, [`BreakwaterHook.sol` L196-L215](contracts/src/BreakwaterHook.sol#L196-L215) |
| The flag set the address must carry | `HOOK_FLAGS`, [`contracts/script/lib/ReplayScriptBase.sol` L40-L41](contracts/script/lib/ReplayScriptBase.sol#L40-L41) |
| Address mining (v4-periphery `HookMiner` against the CREATE2 deployer `0x4e59…956C`) | `_mine`, [`ReplayScriptBase.sol` L332-L338](contracts/script/lib/ReplayScriptBase.sol#L332-L338); compute-only script [`contracts/script/MineHookSalt.s.sol`](contracts/script/MineHookSalt.s.sol) |
| Deploy with the mined salt, then check the address bits | [`contracts/script/DeployHook.s.sol` L41-L51](contracts/script/DeployHook.s.sol#L41-L51) |
| Pool creation (protected + hookless twin) | [`contracts/script/CreateTwinPools.s.sol`](contracts/script/CreateTwinPools.s.sol) |

**Deployed on Sepolia (11155111)**, PoolManager `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`. All three hook addresses end in `…2880`, so their low 14 bits are `0x2880` = 10368, exactly the three flags (for the two SNAPSHOT hooks also re-read from chain in `docs/sepolia-verification.md`).

| Hook | Address | Protected pool id | Hookless twin pool id | Source |
|---|---|---|---|---|
| MANAGED (GALA replay, ENS manifest `breakwater-demo.eth`) | [`0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`](https://sepolia.etherscan.io/address/0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880) | `0x631c8808905389d0cf93b4facd90234a450fff5ce497090156fd324ff03d8e8d` | `0xc8bf4140ecf1bd52126041db8c72ea3d9962add432be3ac8580712e9927daeb8` | `contracts/deployments/11155111-managed.json` |
| SNAPSHOT (DOT replay) | [`0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880`](https://sepolia.etherscan.io/address/0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880) | `0x970eb1c599034b60fe4a0b1c562968bf5357a7949c937428caa829d10932f474` | `0x5b2407d53b9c7e03adeff42a1cbb0214bf45cfc05f237390e3dc0b41b09acf69` | `contracts/deployments/11155111.json`, `docs/replays.md` |
| SNAPSHOT (GALA replay) | [`0xa804c25B26543F47B991fb0EF7145ffe13Ed6880`](https://sepolia.etherscan.io/address/0xa804c25B26543F47B991fb0EF7145ffe13Ed6880) | `0x4620050e1be64f98d386f87734c8dfe82772109637371834aca9935acba7a78c` | `0x3834c0bfff4d7618d4ddfd2e8b6b7d105b9332230e6aca6a54de071d52845336` | `contracts/deployments/11155111.json`, `docs/replays.md` |

Developer feedback on building this hook: [`FEEDBACK.md`](FEEDBACK.md).

## Live demo

**https://janshafin.github.io/BREAKWATER/** — the read-only UI (`ui/`), built and published by [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main`. It is a static page: every hook value, the ENS manifest and the agents' names are read in your browser from Sepolia through a public RPC (no keyed URL is in the build). To turn it on once: repository **Settings → Pages → Build and deployment → Source: GitHub Actions**, then re-run the "Pages" workflow. Until that setting is on, the URL returns 404.

## ENS: how the agents are found

The issuer's name `breakwater-demo.eth` is the root of trust. Its text record `breakwater.manifest` is what the hook enforces, and its subnames name the two agents that act on the hook: `keeper.breakwater-demo.eth` and `lp-exit.breakwater-demo.eth`. Each resolves to the agent's address and carries text records `breakwater.role`, `breakwater.hook` and `url`. **Why it matters:** anyone can discover and verify which addresses are the hook's keeper and LP exit agent from the issuer's own name, instead of trusting an address pasted in a README. The UI's "Agents" block resolves these names live. Status: the records are **not yet written on chain**; the transactions are in `docs/evidence/m8-agent-names/PLAN.md` and await the owner's signature. Until then the Agents block shows "not set". The same plan's TX0 adds a `breakwater.hook` text record to `breakwater-demo.eth`, so the UI finds the hook from the issuer's name too; until it is mined the UI uses its configured hook address and says so on the page ("configured fallback").

## Security claims (Plan v3 N6: PLANNED → TESTED (LOCAL) → DEMONSTRATED (SEPOLIA))

A claim is **TESTED (LOCAL)** only when a named test passed in a saved run. It is **TESTED (FORK)** when it ran on a local anvil fork of Sepolia (block 12278600), with every transaction sent to the fork only; fork runs are not in CI, and their tx hashes are not Sepolia hashes. It is **DEMONSTRATED (SEPOLIA)** only when a Sepolia transaction hash exists. Test names are in `contracts/test/` (profile `pending`, `m3` or `integration`). Last saved runs, all green, re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-forge-{default,pending,m3,integration}.txt`): default 53, pending 121, m3 63, integration 16.
A read-only verifier re-checks the Sepolia claims against Sepolia: **331 checks, 331 PASS, 0 FAIL** on 2026-12-06 (200 for the SNAPSHOT run, 131 for the MANAGED setup and live demo; `docs/sepolia-verification.md`, `docs/evidence/m5-verify/verify-output.txt`).
Sepolia transactions are in `docs/replays.md` ("ReplayDOT (Sepolia)", "ReplayGALA (Sepolia)"); they used **our own test tokens, SNAPSHOT mode, one burner key for every role** (Plan v3 N7 deviation).

| Claim | Mechanism | Local test(s) | Sepolia transaction | Status |
|---|---|---|---|---|
| The attack is real: without the hook, a twin pool is drained | none (hookless pool) | `ReplayDOT.t.sol` `test_attack_hooklessPoolIsDrained`; `ReplayGALA.t.sol` `test_attack_hooklessPoolIsDrained_aboveCap` | DOT `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7` (9621 bps); GALA `0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2` (906 bps) | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** |
| A swap reverts when admins or minters drift without notice (DOT / Hyperbridge pattern) | F1/F2 in `beforeSwap` | `test_M3_S2_dotForgedAdminRevertsControlDriftF1` (pending); `ReplayDOT.t.sol` `test_attack_protectedPoolRevertsControlDriftOnAdminSet` | `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8` reverted, `ControlDrift` field 1 | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** (ReplayDOT, SNAPSHOT) |
| A swap reverts when a mint above the F7 cap reaches the pool (GALA pattern, mint half) | F7 | `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded` (pending); `ReplayGALA.t.sol` `test_attack_protectedPoolRevertsVelocityExceeded_aboveCap` | `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976` reverted, `VelocityExceeded` (5 x cap) | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** (ReplayGALA, SNAPSHOT) |
| Replaced code on a U0 token is drift (Ankr, code half). **The proxy-upgrade half is withdrawn:** U2 tokens are refused in the MVP (decision U2-a, reviewer S finding S-1) | F4; refusal at deploy | `test_F4_codeChangeRevertsControlDriftWithFieldHashes` (m3); `test_M3_CT02b_u2ProxyIsRefusedAtDeploy`, `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4` (pending; it checks the U2 refusal) | none | TESTED (LOCAL) |
| Restore-before-swap is **bounded, not blocked**: drift undone before the next observation (a swap or a `poke`) is not detected; the net `totalSupply` increase between observations is rate-bounded by the F7 cap per window and repeatable each window. Balance credits that leave `totalSupply` unchanged, and tokens whose code CALLs a replaceable ledger, are not covered | LeakyBucket | `ReplayDOT.t.sol` `test_replay1b_withoutEpochOnlyTheF7CapBoundsIt`; `ReplayGALA.t.sol` `test_attack_protectedPoolAllowsAMintOfExactlyTheCap`, `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`; `ReplayDOTCapDepth.t.sol`; `testFuzz_acceptedIncreaseIsRateBounded` (m3) | none: the Sepolia run used a 5 x cap mint only, so this limit was **not** exercised there | TESTED (LOCAL) |
| A change can't take effect before the notice period T | pending manifest + clock | `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed`, `test_M4_S5a_flipFlopRestartsTheNoticeClock`, `test_M4_S5b_heartbeatLapseRestartsTheNoticeClock`, D5 to D7 (pending) | none for a change made after publication but before T: that case was not run on Sepolia. The two Sepolia cases (announced after T, and unannounced) are in the rows below | TESTED (LOCAL), against standalone ENS mocks only |
| ENS is never read in the swap path | `ManifestReader` only in poke/reopen/constructor | `test_M3_D1_resolverRevertsSwapOutputUnchanged`, `D2`, `D3`, `test_M3_D4_noEnsCallDuringSwaps` (pending) | none | TESTED (LOCAL), against standalone ENS mocks only |
| The hook never blocks liquidity removal | no remove permission | `test_M4_A1_removalWorksInEveryState`, `test_M3_A2_hookNeverCalledDuringRemovalActive`, `test_M4_A2b_hookNeverCalledDuringRemovalExitOnly`, `test_M3_A3_pausedTokenClearPathRecoversPairedAsset` (pending); `test_lpExit_stillWorksAfterTheRevertedAttack` (both replays). There is no test named A4 | A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996): the LP exit agent removed position 42992 from the QUARANTINED MANAGED pool, liquidity to 0 | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** (MANAGED pool, one position) |
| An **announced** change (published in ENS, made live after T) is promoted by `poke`, and swaps keep working | MANAGED: ENS manifest, pending + clock, `poke` | `test_M4_D6_permissionlessPokePromotesAfterEnsReread`, `test_M4_D7_nextSwapFollowsTheNewActiveState` (pending) | step H (redo): issuer publishes M3 HR-1 [`0xa956dee0…93d1`](https://sepolia.etherscan.io/tx/0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1); keeper makes the hook PENDING HR-2 [`0x42ff35a7…77df`](https://sepolia.etherscan.io/tx/0x42ff35a7d7dc5555ec418db89e7bfb1d82a43b9d7faba5e2daf65d5b2cab77df); new minter granted 120 s after (T = 60 s) HR-3 [`0x74eea868…741f`](https://sepolia.etherscan.io/tx/0x74eea868f247799c2a185c4296eac33f3c76801e6c3b7edf8de7f0225c91741f); keeper promotes at 132 s HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144); protected swap succeeds I0 [`0xe65c7df0…36cb`](https://sepolia.etherscan.io/tx/0xe65c7df0421f150dd50c18e1d80a73c2bebea46ca7f3af13c5b394f3afb536cb) | TESTED (LOCAL); TESTED (FORK); **DEMONSTRATED (SEPOLIA)** (MANAGED) |
| An **unannounced** change on a MANAGED hook makes swaps revert; `poke` quarantines the pool; the hookless twin still trades | F2 in `beforeSwap`; `poke` → QUARANTINED | `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift` (pending) | step I: minter granted with no manifest I2 [`0x6ad4285d…304e`](https://sepolia.etherscan.io/tx/0x6ad4285d64b058a7e419d7f6d39d35f3c08f564f282c8c579d61debe154d304e); protected swap reverted, `ControlDrift(2, …)` by eth_call replay I3b [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28); keeper quarantines I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56); protected swap reverted, `PoolQuarantined()` by replay I6a [`0x99431144…1b85`](https://sepolia.etherscan.io/tx/0x99431144848df2b8151f2d1db91ca706179c2c8ab299235b6d633eb425241b85); same trade on the hookless twin succeeds I6b [`0xfd2d9b47…af3b`](https://sepolia.etherscan.io/tx/0xfd2d9b47f71d433aa313bfbe7227cf455bf206280f45bd688866fd8d2200af3b) | TESTED (LOCAL); TESTED (FORK); **DEMONSTRATED (SEPOLIA)** (MANAGED) |
| A quarantined pool can be reopened after the change is published and a full notice period passes | `reopen()` | `test_M4_R1_pendingFirstSeenBeforeQuarantineRevertsNoEligiblePending`, `test_M4_R2_reopenBeforeTRevertsNoticeNotElapsed`, `test_M4_R3_reopenAtQRevertsAndExitOnlyIsAbsorbing` (pending) | after the accidental quarantine A2-2 [`0x11d6520f…1fed`](https://sepolia.etherscan.io/tx/0x11d6520f63844060e2c670343f521cd6a16f506d1f5525e3465caf92d8151fed): issuer publishes M2 A2-4 [`0x3a840aee…a623`](https://sepolia.etherscan.io/tx/0x3a840aee6ef12a511ae30729d63b1c3e7b5a77770b8cb1392e87a6b2f7fea623), keeper records it A2-5 [`0x856b57d8…3d06`](https://sepolia.etherscan.io/tx/0x856b57d8ce76c79b983d3be6c8aa39205fc0bad388f0a0f11d7bc8c23b8f3d06), keeper reopens 72 s later A2-6 [`0x124c01d8…797b`](https://sepolia.etherscan.io/tx/0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b) | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** (MANAGED) |

**Caveats, and what is not done:**

- **MANAGED live demo on Sepolia: done, but not as planned.** Every transaction, with what it shows, is in `docs/evidence/m7-live-demo/README.md`. What went wrong, said plainly:
  - **Attempt 1 missed its window.** The operator did not send the minter grant between F+80 and F+180, so nothing was sent. The keeper cancelled the pending manifest on grace expiry (A1-4 [`0x03c0affb…26b1`](https://sepolia.etherscan.io/tx/0x03c0affbbbdf00cc8cfff01267ae70afd5506aee084d9f4b3371b94e615926b1)), and again after the issuer set ENS back (A1-7 [`0xff4951e8…fbe1`](https://sepolia.etherscan.io/tx/0xff4951e8f5036645093bfff90c0c978107c0e320d895b00efa5254c48d9ffbe1), A1-8 [`0x9e9a186e…a041`](https://sepolia.etherscan.io/tx/0x9e9a186e5f0dd8e67cc48d1e407fb7f1003fc2b31fe9c13fd069ea438ef2a041)).
  - **Attempt 2 was an operator error.** The grant was sent before its manifest was republished (A2-1 [`0x67910b4d…3b50`](https://sepolia.etherscan.io/tx/0x67910b4d792842b0dbeb78f432e7873c4d56a8b9eb2265238a996d99df933b50)). To the hook that was an unannounced change: the keeper quarantined the pool one block later (A2-2 [`0x11d6520f…1fed`](https://sepolia.etherscan.io/tx/0x11d6520f63844060e2c670343f521cd6a16f506d1f5525e3465caf92d8151fed)) and the LP exit agent withdrew (A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996)). The pool was later reopened (A2-6 [`0x124c01d8…797b`](https://sepolia.etherscan.io/tx/0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b)).
  - Step H was then redone with a new manifest M3, and step I followed (rows above). Neither the hook nor the agents know the attempt-2 grant was a mistake; they treated it as what it was on-chain, an unannounced change.
  - **Final state:** QUARANTINED as of block 12281732, active manifest M3, live fingerprint drifted (one extra minter). From QA + 900 s (QA = 1796552604) the first `poke` by anyone moves the hook to EXIT_ONLY, by design; nothing can reopen it after that. We stopped our keeper before that point, so EXIT_ONLY itself was not demonstrated.
  - Not shown on Sepolia: a change published but made live before T; the hookless twin during PENDING; EXIT_ONLY. The revert reasons of the two failed swaps come from eth_call replays; the mined transactions show status 0 only.
  - **The MANAGED setup (steps A1 to G3), MEASURED (SEPOLIA)** (`docs/evidence/m6-managed/README.md`; addresses in `contracts/deployments/11155111-managed.json`):
    - the name `breakwater-demo.eth` was registered (tx `0x04f44d93013b3c496316e91796d8e24a56997c54e175173dbf95a3d90742981d`);
    - **real ENS writes:** `breakwater.fields` (tx `0x4075e3820799dbbabe96e2ec1b1703d05e63989b491ccc20c8f983b9b691f8ab`) and `breakwater.manifest` (tx `0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b`);
    - **a real ENS read:** the MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` was deployed (tx `0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb`). Its constructor read the manifest from ENS through the production `ManifestReader`, and read-only checks afterwards gave `mode()` 0 and ACTIVE with the manifest's hashes;
    - twin pools were created (F1 to F6), and the swap router was approved (G3).
  - The SNAPSHOT attack runs above are separate.
- **Agents on Sepolia:** both ran live against the MANAGED hook only (above). Neither has run against the two SNAPSHOT hooks.
- **Keeper anvil e2e** (`packages/keeper/test/e2e/anvil.e2e.test.ts`, local anvil only, not in CI): **3 of 3 passed**, re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt`). The first run earlier on 2026-12-06 passed 1 of 3 (`docs/evidence/docs-final/keeper-anvil-e2e.txt`); the two log-text assertions were fixed on `main` since. Run it with `SPEC_FILE`, `REPLAY` and `FOUNDRY_PROFILE` unset: the forge scripts it starts read them from the environment.
- **SNAPSHOT hook state after the Sepolia attacks:** re-read read-only by the verifier (section 8 of `docs/evidence/m5-verify/verify-output.txt`); no `poke` or `reopen` was sent to the SNAPSHOT hooks.
- **Gas CI:** CI runs the `m3` profile (job `contracts-m3`), so the gas gate test `test_gas_worstCaseAtCap_notInPool_within105k` must stay at or under 105,000 on every push. There is no gas-regression comparison against earlier runs.

## Next steps

Not done yet:

- MANAGED demo cases not yet run on Sepolia: a change made live before T, the hookless twin during PENDING, and EXIT_ONLY.
- A gas-regression comparison in CI (today CI checks only the 105,000 ceiling).

## Build status

| Component | Milestone | Status |
|---|---|---|
| Foundry project and pinned deps (vendored, no git) | M1 | built; digests checked by `scripts/vendor-deps.sh` |
| BaseHook + StateLibrary compile probe (X2) | M1 | TESTED (LOCAL): `contracts/test/m1/HookFlagsProbe.t.sol` |
| Hook salt mining (X3) | M1 feasibility / M3 real salt | feasibility TESTED (LOCAL) on the probe hook's init code (`HookMinerFeasibility.t.sol`). The real deploy salt needs the final hook init code (M3) |
| `IBreakwaterHook` and variant/external interfaces | M1 | built and deployed on Sepolia with the hook (both runs). The spec approval table in `docs/interfaces.md` still reads **PROPOSED, not frozen**: D1 and D3 approved, D2 and D4 pending; that approval was deferred as not blocking (register R22b, `docs/m2-decisions-needed.md`) and is not recorded |
| `FieldIds.sol` constants | M1 | built and deployed with the hook; same approval status as above |
| Canonical encoding spec (`docs/interfaces.md`) | M1 | implemented by the deployed hook and the fingerprint package; same approval status as above |
| `FingerprintEncoding.sol` (pure encoder) | M1 | built; matches all 15 vectors (`FingerprintVectors.t.sol`) |
| `packages/fingerprint` TS mirror and `vectors.json` | M1 | built; the vectors are TS-generated and independently re-derived by Solidity and `cast` |
| JSON schemas (`breakwater.fields`, LP policy) | M1 | built; valid and invalid examples tested |
| Tests-first suite (`contracts/test/pending`) | M1 written, M3/M4 green | TESTED (LOCAL): 121 passed (`docs/evidence/docs-final/2026-12-06-final3-forge-pending.txt`) |
| `BoundedCall`, `UpgradePath`, `ManifestReader`, `LeakyBucket` (`contracts/src/lib/`) | M3/M4 | built; covered by the pending and m3 suites (TESTED (LOCAL)) |
| `BreakwaterHook` | M3/M4 | built and **frozen** (P18 and P19 not adopted); TESTED (LOCAL): m3 63 passed (`docs/evidence/docs-final/2026-12-06-final3-forge-m3.txt`) |
| Replays: ReplayDOT, ReplayGALA | M3 | TESTED (LOCAL): integration 16 passed (`docs/evidence/docs-final/2026-12-06-final3-forge-integration.txt`); DEMONSTRATED (SEPOLIA) for the four attack transactions in `docs/replays.md` |
| Keeper (`packages/keeper/`) | M3–M8 | on `main`; TESTED (LOCAL): 272 unit tests passed, 1 skipped (`docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`), and the anvil e2e 3 of 3 (`docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt`); TESTED (FORK): the MANAGED story on a local Sepolia fork (`docs/evidence/agents-fork/fork-story-transcript.txt`); DEMONSTRATED (SEPOLIA): its pokes and its reopen in the MANAGED live demo (`docs/evidence/m7-live-demo/README.md`); SNAPSHOT anvil e2e run once, 1 of 3 passed (`docs/evidence/docs-final/keeper-anvil-e2e.txt`) |
| LP exit agent (`packages/lp-exit-agent/`) | M3–M8 | on `main`; TESTED (LOCAL): 53 unit tests passed (`docs/evidence/docs-final/2026-12-06-final3-lp-exit-agent-unit-tests.txt`); TESTED (FORK): it removed its position after the quarantine in the same fork run; DEMONSTRATED (SEPOLIA): it removed position 42992 from the quarantined MANAGED pool (`docs/evidence/m7-live-demo/README.md`, A2-3) |
| Web UI (`ui/`) | M3–M8 | built: a read-only dashboard over the MANAGED hook (see "UI") |
| MCP server | M3–M8 | not built |
| Sepolia deployments and transactions | M3+ | DEMONSTRATED (SEPOLIA), 2026-12-05: the replay contracts, two hooks, four pools and four attacks (hashes in `docs/replays.md`, evidence in `docs/evidence/m4-sepolia/`). SNAPSHOT mode |
| Sepolia MANAGED setup (M6) | M6 | MEASURED (SEPOLIA), 2026-12-05 to 2026-12-06: setup steps A1 to G3, including the ENS name, the two text-record writes, the MANAGED hook reading its manifest at deploy, and the twin pools (hashes in `docs/evidence/m6-managed/README.md`, addresses in `contracts/deployments/11155111-managed.json`) |
| Sepolia MANAGED live demo (M7) | M7 | **DEMONSTRATED (SEPOLIA)**, 2026-12-06: steps H and I, with a missed window (attempt 1) and an operator error (attempt 2) on the way; every hash in `docs/evidence/m7-live-demo/README.md` |

## Agents

Both agents are deterministic TypeScript (no LLM), dry-run by default, and send only with a key in the environment plus `--yes-live`.

### Keeper (`packages/keeper/`)

- Reads the hook (and, for a MANAGED hook, the ENS manifest) on each block, decides with one pure function, simulates `poke` or `reopen`, then sends it or only logs it. Details: `packages/keeper/README.md`.
- **TESTED (LOCAL):** 272 unit tests passed and 1 skipped, in 11 files, run in the CI job `agents`; re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`). The anvil e2e (local only, not in CI) passed 3 of 3 (`docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt`).
- **TESTED (FORK):** on a local anvil fork of Sepolia it poked a new manifest to PENDING, promoted it after T, and quarantined the pool on an unannounced change (`docs/evidence/agents-fork/fork-story-transcript.txt`). Not in CI; nothing was sent to Sepolia.
- **`eth_getLogs` limit:** during the fork run our Sepolia RPC provider refused `eth_getLogs` over more than 10 blocks, so the keeper reads events in chunks of at most 10 blocks (`DEFAULT_LOG_CHUNK_BLOCKS = 10n` in `packages/keeper/src/snapshot.ts`).
- **DEMONSTRATED (SEPOLIA)** against the MANAGED hook only: it recorded manifests, refreshed the heartbeat, cancelled, promoted, quarantined and reopened (`docs/evidence/m7-live-demo/README.md`). Never run against the SNAPSHOT hooks: a first live `poke` there would quarantine both SNAPSHOT pools (`packages/keeper/README.md`, "Sepolia warning").

### LP exit agent (`packages/lp-exit-agent/`)

- Removes an agent-owned v4 position through the PositionManager when the hook is QUARANTINED or EXIT_ONLY (optionally PENDING). `lp-setup` mints that position while the hook is ACTIVE. Details: `packages/lp-exit-agent/README.md`.
- **TESTED (LOCAL):** 53 unit tests in 4 files, run in the CI job `agents`; re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-lp-exit-agent-unit-tests.txt`).
- **TESTED (FORK):** in the same fork run it withdrew its whole position after the keeper's quarantine (`docs/evidence/agents-fork/fork-story-transcript.txt`, step 6).
- **DEMONSTRATED (SEPOLIA):** it withdrew position 42992 from the quarantined MANAGED pool (`docs/evidence/m7-live-demo/README.md`, A2-3). That quarantine was the accidental one in attempt 2, so by step I its position was already empty.

The fork run's transactions exist only on the local fork: they are not Sepolia transactions. The Sepolia hashes are in `docs/evidence/m7-live-demo/README.md`.

## UI (`ui/`)

`ui/` is a read-only dashboard over the MANAGED hook on Sepolia (`0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`). It has no wallet, holds no key and sends no transaction. Every value it shows is read from the chain (the hook's state, its swap hashes, the ENS manifest, hook events and the demo transactions' receipts); where the chain exposes nothing, it shows "unavailable" instead of a design value. The ENS resolver of `breakwater-demo.eth` and of the agents' names is found live through the ENS Universal Resolver, not configured. Still configured in `ui/src/config.js` (and labelled on the page where shown): the hook, token and pool ids it reads, the spec timings and field list from `contracts/config/gala-managed-sepolia.json`, and the list of demo transaction hashes in `ui/src/demoTxs.json` (their receipts are read from chain). Live: https://janshafin.github.io/BREAKWATER/ (see "Live demo"). The Issuer publishing actions are disabled, and so are the other write actions. Screens and layout are not described here because the visual design is being redone; details in `ui/README.md`.

```sh
cd ui
cp .env.example .env     # set SEPOLIA_RPC_URL to a PUBLIC Sepolia RPC (it is inlined into the bundle); .env is never committed
npm install --no-workspaces
npm run dev              # or: npm run build && npm run preview
```

## Layout

```text
contracts/      Foundry project (solc 0.8.26, cancun, optimizer 1,000,000 runs, via_ir off; profiles below)
  src/BreakwaterHook.sol     the hook (frozen: P18 and P19 not adopted)
  src/lib/                   BoundedCall, FieldIds, FingerprintEncoding, LeakyBucket, ManifestReader, UpgradePath
  src/interfaces/            IBreakwaterHook (core), variants (P2/P3), token-side, external/* subsets
  src/replay/                test-only replay contracts: MockUSD, ReplayDOT, FlawedGateway, ReplayDOTAttacker, ReplayGALA, ReplayGALAMinter
  script/                    deploy scripts: LocalBootstrap (local chain only), DeployReplays, MineHookSalt, DeployHook,
                             CreateTwinPools, AttackDOT, AttackGALA, PrintAttackTx (read-only); helpers in script/lib/
  config/                    hook spec configs: dot.json, gala.json, gala-managed.example.json
  deployments/               public addresses per chain id (11155111.json = the SNAPSHOT Sepolia run; 11155111-managed.json = the MANAGED setup)
  test/m1/                   M1 gate (profile default)
  test/pending/              hook, library and invariant suites written before the code (profile pending)
  test/m3/                   hook stage 1/2, LeakyBucket, gas gate, P18/P19 prototype (profile m3)
  test/integration/          ReplayDOT, ReplayDOTCapDepth, ReplayGALA on twin pools (profile integration)
  deps.lock                  pinned dependency commits and content digests
packages/fingerprint/        TypeScript/viem mirror, vectors.json, JSON schemas
packages/keeper/             deterministic keeper: calls poke and reopen (dry-run by default)
packages/lp-exit-agent/      deterministic LP exit agent: removes its position on QUARANTINED or EXIT_ONLY (dry-run by default)
packages/mock-chain/         MOCK fixtures and demo scenarios for the UI (no contract, every value fake)
tools/bw-cli/                `bw`, the issuer CLI (offline fingerprint, publish --dry-run; no keys, no network)
ui/                          read-only dashboard over the MANAGED hook on Sepolia (Vite; see "UI")
gates/                       pre-M3 gate prototypes and stubs (g2, g3g7, g5, g8, ts) and run-gates.sh
scripts/                     vendor-deps.sh, check-secrets.sh, m1-verify.sh, local-dryrun.sh (local anvil only),
                             sepolia-preflight.sh (read-only)
docs/interfaces.md           the canonical spec (fields, mask, encoding, spec params, vectors, JSON formats)
docs/replays.md              ReplayDOT and ReplayGALA: local tests and the Sepolia run
docs/deploy-runbook.md       script order, inputs, compile setting, salt mining, SNAPSHOT vs MANAGED
docs/sepolia-run-sheet.md    the command sheet used for the Sepolia run
docs/gas-report.md           measured hook gas, P18/P19 prototypes, F7 cap vs pool depth, Sepolia observations
docs/evidence/               raw outputs behind every number in the docs (m3/ local, m4-sepolia/ SNAPSHOT on Sepolia,
                             m6-managed/ MANAGED setup, m7-live-demo/ MANAGED live demo)
```

## Setup

**Prerequisites:**
- Foundry **1.9.0** (`forge`, `cast`, `anvil`), the version CI pins. `cast` must be on PATH for `npm run check:cast`, and `anvil` for the e2e tests.
- Node.js **24 or later** (`"engines": { "node": ">=24" }`) and npm.
- `bash`, `curl`, `tar` and `shasum` (used by `scripts/vendor-deps.sh`).
- **OS:** tested on macOS (local runs) and Linux (CI, `ubuntu-latest`). Windows is not tested. Under Git Bash, `scripts/vendor-deps.sh` used to fail because Windows `shasum` prints ` *` before each path; the script now normalises that marker, but no full Windows run has been done.

```bash
scripts/vendor-deps.sh                 # fetch the pinned Solidity deps into contracts/lib and verify digests (no git)
npm install --ignore-scripts           # exact-pinned TS deps (viem 2.58.4, typescript 5.9.3, vitest 4.1.12, ...)
```

### Foundry profiles

Run from `contracts/`. Counts are from the last full run, re-run 2026-12-06 on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-forge-*.txt`, forge 1.9.0); every test passed.

| Profile | Command | What it covers | Tests |
|---|---|---|---|
| default | `forge build && forge test` | the M1 gate (`test/m1`); the build skips `script/` | 53 |
| pending | `FOUNDRY_PROFILE=pending forge test` | hook, library and invariant suites (`test/pending`) | 121 |
| m3 | `FOUNDRY_PROFILE=m3 forge test` | hook stage 1/2, LeakyBucket, invariant coverage, the gas gate (`test/m3`) | 63 |
| integration | `FOUNDRY_PROFILE=integration forge test` | ReplayDOT, ReplayDOTCapDepth, ReplayGALA (`test/integration`) | 16 |
| script | `FOUNDRY_PROFILE=script forge build` | compiles the deploy scripts (`script/`); no tests | build only |

- `integration` and `script` compile with `bytecode_hash = "none"`, the P24 workaround for our own replay tokens (see "Known limits"). The hook built there has a different codehash from the default build.
- An `m3` run rewrites the tracked file `docs/evidence/m3/hook-stage2-invariant-coverage.txt`; restore it with `git checkout --` if you did not mean to update it.
- CI (`.github/workflows/ci.yml`) runs the secrets gate, the default profile (with `forge fmt --check src test/m1` and `forge build --sizes`), the m3 profile (job `contracts-m3`, with the gas gate) and the integration profile, the script build, the keeper and LP exit agent unit tests (job `agents`), and the fingerprint package. The pending suite must **build**, but its test step runs with `continue-on-error: true`, so a failing pending test does not fail CI. The anvil and fork e2e tests are not in CI.

### Deploy scripts

The order, the inputs and the rules are in `docs/deploy-runbook.md`. `scripts/local-dryrun.sh` runs the whole order on a local anvil (chain 31337). No script takes a key: signing is done by a human with `--account` (see "Keys and secrets").

### TypeScript packages

```bash
cd packages/fingerprint
npm run typecheck && npm test          # TS mirror against vectors.json
npm run gen:vectors                    # regenerate vectors (must be byte-identical unless the spec changed)
npm run check:cast                     # independent re-computation with Foundry cast
cd ../mock-chain && npm run typecheck && npm test
cd ../../tools/bw-cli && npm run typecheck && npm test
cd ../..
npm test -w @breakwater/keeper         # keeper unit tests
npm test -w @breakwater/lp-exit-agent  # LP exit agent unit tests
BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper   # keeper e2e on a local anvil (not in CI; needs anvil and forge;
                                                        # run with SPEC_FILE, REPLAY and FOUNDRY_PROFILE unset)
```

## Pinned Solidity dependencies (`contracts/deps.lock`)

| Name | Repo | Commit | Why this commit |
|---|---|---|---|
| uniswap-hooks | OpenZeppelin/uniswap-hooks | `bd5287c4a9f5c22c2393f7587a9b357662916115` | tag v1.1.1 (BaseHook) |
| v4-core | Uniswap/v4-core | `d153b048868a60c2403a3ef5b2301bb247884d46` | pinned by uniswap-hooks v1.1.1 |
| v4-periphery | Uniswap/v4-periphery | `7ebd04b161745b75ed0c24ba2df3bc7c25f65606` | pinned by uniswap-hooks v1.1.1; upstream built against v4-core `59d3ecf`, re-check at M2 (HookMiner) |
| openzeppelin-contracts | OpenZeppelin/openzeppelin-contracts | `fcbae5394ae8ad52d8e580a3477db99814b9d565` | v5.5.0, pinned by uniswap-hooks v1.1.1 |
| openzeppelin-contracts-4.9.6 (`oz49/`) | OpenZeppelin/openzeppelin-contracts | `dc44c9f1a4c3b10af99492eed84f83ed244203f6` | v4.9.6, for U2 transparent proxies |
| forge-std | foundry-rs/forge-std | `a6d71da563bbb8d6eef8fbec3a16c61c603d2764` | pinned by uniswap-hooks v1.1.1 |
| permit2 | Uniswap/permit2 | `cc56ad0f3439c502c246fc5cfcc3db92bb8b7219` | pinned by v4-periphery |
| solmate | transmissions11/solmate | `4b47a19038b798b4a33d9749d25e570443520647` | pinned by v4-core |

- **Why vendored rather than submodules:** the team ruled out `git init` for M1.
- **Converting later:** once the repo exists, they can become submodules at the same commits.
- **Licences:** `contracts/lib/` is git-ignored, because v4-core is BUSL-1.1. Run `scripts/vendor-deps.sh` to reproduce it.

## Supported tokens (Plan v3 §F.1)

- **Token shape:** an ERC-20 using either OZ `AccessControlEnumerable` (admin and minter sets of **at most 10 members in total**, decision P13; above it the hook refuses to deploy, and a set that grows past it later makes swaps revert while LP removal still works) or `Ownable`.
- **Upgrade path:**
  - U0: not a proxy; the codehash is pinned;
  - U2 (OZ 4.9.x `TransparentUpgradeableProxy` + `ProxyAdmin`): **refused in the MVP** (decision U2-a). The ProxyAdmin owner can make every on-chain U2 read return the pinned values (reviewer S finding S-1), so the MVP accepts U0 only.
- **Excluded:**
  - rebasing tokens;
  - fee-on-transfer tokens;
  - UUPS proxies;
  - OZ 5 transparent proxies;
  - beacon proxies (MVP).

## Known limits (decided 2026-12-04)

- **Role set grown past 10 (register R26, P13).** If the admins plus minters exceed 10 after deploy, every swap reverts `FieldUnreadable(1)` or `FieldUnreadable(2)`; LP removal still works. On the real hook, `test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines` (pending profile, `contracts/test/pending/hook/HookStateMachine.t.sol`) grants 9 extra minters (11 members), checks that a swap reverts `FieldUnreadable(2)`, and checks that the next `poke` moves the pool to **QUARANTINED**. From then on, shrinking the set does not resume swaps: the pool needs `reopen()` (a published manifest that matures within Q) or it becomes EXIT_ONLY after Q. Only before any `poke` would a set that shrinks back let swaps through again (the earlier G7 stub measurement, `gates/g3g7/test/G7ReviewerS.t.sol`).
- **Facade tokens: coverage not claimed (register R27; reviewer S finding S-12, reviewer 2 finding R2-2).** A token whose code CALLs a replaceable ledger or logic contract can change balances or supply rules without changing its own codehash, roles or upgrade path. Breakwater does **not** claim to detect this for any such token. The P6 opcode walk refuses `DELEGATECALL` and `CALLCODE` only, not `CALL`.
- **Opcode walk false refusal (register R29, P24 option (a)).** The opcode walk may refuse an honest token whose metadata trailer contains a DELEGATECALL byte (estimated ~9.5%). The issuer recompiles to change the hash. Trailer skipping is roadmap work and needs its own review. The walk still fails closed. The case is pinned on real bytes in `gates/g5/test/G5KnownLimitTrailer.t.sol`.
- **30k gas per getter (register R26b, U-9).** Each token getter call gets at most `GETTER_GAS` = 30,000 gas. A getter that needs more is treated as unreadable (`FieldUnreadable`), so swaps on that pool revert while LP removal still works. This matters mainly for F3 (Safe owners), which the MVP does not read.
- **Restore-before-swap and exactly-cap mints: bounded, not blocked (T12 / S-10).** The hook rate-limits net supply growth per window; it does not stop a mint of exactly the cap, and that can repeat each window. Decision recorded 2026-12-05: documented, no change (P19 is not adopted). Not exercised on Sepolia (only a 5 x cap mint was run there). See `docs/gas-report.md` (c) and (f).
- **One renounce can pause swaps (S-5).** P18 (F2 strict subset) is not adopted, so a role change that only shrinks a set still counts as drift. Decision recorded 2026-12-05: the hook stays frozen.
- **No heartbeat restart while QUARANTINED (HK-3).** Accepted and documented (`docs/evidence/m3/hook-stage2-findings.md`; `docs/gas-report.md` (f)).
- **A stale comment (known).** `IBreakwaterHook.sol` still says "more than 8 role members"; the limit is 10 in total (P13). Not changed: the interfaces are frozen.
- **Sepolia observations (OBSERVED, one network, one date).** Hook deployment cost about 32.2M gas for each hook (about 1,617 gas per runtime byte), and a 44.5M gas limit was mined, so the 16,777,216 per-transaction cap was not enforced in those blocks. Details and the N1 values: `docs/gas-report.md` (e). The Sepolia run used SNAPSHOT mode, our own test tokens and one burner key (`docs/replays.md`).
- **Permissionless mint paths (P17, F7-c).** Tokens with a permissionless mint path (OFT inbound, wrappers, LSTs) are supported only with `HAS_EPOCH`. This is a deploy policy stated here and in the `bw` CLI. No on-chain check can detect such a path.

## Keys and secrets (Plan v3 N7)

- No script in this repo holds a key. The `.env` file holds only non-secret configuration (see `.env.example`).
- Deploy scripts and issuer transactions are signed with a Foundry keystore through `--account`. For the SNAPSHOT run, the MANAGED setup and attempts 1 and 2 of the live demo, a human signed every one in their own terminal.
- **Exception, the MANAGED live demo's H redo and step I:** at the lead's instruction, Claude Code signed the deployer transactions with the `breakwater-sepolia` keystore and a password file the lead created for that session; the file was deleted afterwards (`docs/evidence/m7-live-demo/README.md`, "Who signed what").
- The keeper and the LP exit agent sign only when a key is in their environment (`KEEPER_PK`, `LP_PK`) **and** `--yes-live` is given; they use throwaway wallets.
- `scripts/check-secrets.sh` scans for the known patterns in CI. It has a self-test. It is a safety net, not a guarantee.
