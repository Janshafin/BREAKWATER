# Coverage matrix: what a protected pool does, pattern by pattern

**Status:** 2026-12-06.

**Labels**
- **TESTED (LOCAL):** a named test in `contracts/test/` passed. All four profiles were re-run on 2026-12-06: default 53, pending 121, m3 56, integration 16, all passed (`docs/evidence/submission-docs/forge-*.txt`).
- **DEMONSTRATED (SEPOLIA):** a transaction hash in `docs/evidence/m4-sepolia/` backs it.
- **MEASURED (SEPOLIA):** a recorded receipt or read-only call. It shows setup, not behaviour.
- **PROPOSED:** designed in `docs/interfaces.md` but not built in the hook.

**Scope of the Sepolia rows**
- They used **our own test tokens** (ReplayDOT, ReplayGALA), **SNAPSHOT mode** and one key for every role (`docs/replays.md`).
- They replay a **pattern**. They are not the real tokens.

**Pattern names**
- "DOT / Hyperbridge" and "GALA" are named as the repo describes them (`README.md`, `docs/replays.md`). ReplayGALA is "a bulk mint by a minter that already holds the role".
- "Ankr" is named as in `README.md` ("Ankr, code half").
- No other incident is named here, because none is documented in this repo.

## The matrix

| Pattern | MVP field | Result in a protected pool | Evidence and label |
|---|---|---|---|
| **Admin hijack** (DOT / Hyperbridge pattern): the admin set changes without notice. Also a new minter added without notice | F1 `ADMIN_SET`; F2 `MINTER_SET` for a new minter | **Blocked.** The swap reverts `ControlDrift(1, expected, live)`; with the grant in the same transaction, the whole transaction reverts. A `poke` quarantines the pool. | **DEMONSTRATED (SEPOLIA):** protected pool tx [`0x2df1edb0…`](https://sepolia.etherscan.io/tx/0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8) reverted, `ControlDrift` field 1. Hookless twin tx [`0xfacebdf8…`](https://sepolia.etherscan.io/tx/0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7) succeeded and drained 9621 bps of its mUSD (`docs/evidence/m4-sepolia/phase4-summary.md`). **TESTED (LOCAL):** `test_M3_S2_dotForgedAdminRevertsControlDriftF1`; `test_attack_protectedPoolRevertsControlDriftOnAdminSet` (ReplayDOT); new minter: `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift`. |
| **Minter dump above the cap** (GALA pattern): a minter that already holds the role mints more than `velocityCap` and sells | F7 `SUPPLY_VELOCITY` (a rule, not a fingerprint) | **Blocked above the cap.** The swap reverts `VelocityExceeded(minted, cap)`. A `poke` quarantines with field 7. Unused allowance is not banked. | **DEMONSTRATED (SEPOLIA):** protected pool tx [`0xdecd028b…`](https://sepolia.etherscan.io/tx/0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976) reverted, `VelocityExceeded`: moved 19609785842369039708560 against a cap of 3921957168473807941712, i.e. 5 x cap (`docs/evidence/m4-sepolia/4.4-protected-GALA.txt`). Hookless twin tx [`0xa93742bf…`](https://sepolia.etherscan.io/tx/0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2) drained 906 bps. **TESTED (LOCAL):** `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded`, `test_M4_S3b_unusedAllowanceIsNotBanked`, `test_attack_protectedPoolRevertsVelocityExceeded_aboveCap` (ReplayGALA), `test_F7_noReconfirmationEndsInExitOnlyAndRemovalWorks`. |
| **Mint up to the cap**, and restore-before-swap | F7 | **Bounded, not blocked.** The net `totalSupply` increase between observations is at most `velocityCap` per `velocityWindow`, repeatable each window. In ReplayGALA that is 3921957168473807941712 raw (2% of the pool's token reserve) per 3600 s. Drift undone before the next swap or `poke` is not detected. Balance credits that leave `totalSupply` unchanged are not covered. | **TESTED (LOCAL):** `test_attack_protectedPoolAllowsAMintOfExactlyTheCap`, `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow` (ReplayGALA); `test_replay1b_withoutEpochOnlyTheF7CapBoundsIt` (ReplayDOT); `test_capDepth_restoreBeforeSwapAtExactlyTheCap_logOnly` (ReplayDOTCapDepth); `testFuzz_acceptedIncreaseIsRateBounded` (LeakyBucket). **Not run on Sepolia:** only a 5 x cap mint was sent there. |
| **Code replacement** on an immutable (U0) token ("Ankr, code half") | F4 `UPGRADE_PATH`, class U0 (pinned `EXTCODEHASH`) | **Blocked.** The swap reverts `ControlDrift(4, …)` with field hashes. | **TESTED (LOCAL):** `test_F4_codeChangeRevertsControlDriftWithFieldHashes`. No Sepolia transaction. |
| **Upgradeable proxies**: U1 beacon, U2 transparent (OZ 4.9.x), U3 glass, U4 timelocked. Ankr's real shape was a proxy upgrade | F4 classes U1–U4 | **Cut in the MVP.** The hook refuses to deploy with `UnreadableUpgradePath()`, so no protected pool exists for such a token. For U2, the ProxyAdmin owner can make every on-chain read return the pinned values (finding S-1 in `docs/evidence/reviewer-s/REPORT.md`, decision U2-a). UUPS, OZ 5 transparent and beacon proxies are also excluded (`README.md`, "Supported tokens"). | **TESTED (LOCAL)** for the refusal: `test_M3_CT02b_u2ProxyIsRefusedAtDeploy`, `test_M3_CT07b_u2ManagedIsRefusedAtDeploy`, `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4` (it checks the U2 refusal), `test_C2_classesU1U3U4RevertUnreadableUpgradePath_class5IsInvalidSpec`. Protection for proxies: **PROPOSED**, not built. |
| **Safe config** (owners, threshold, modules and guards of the issuer's Safe multisig) | F3 `SAFE_CONFIG` | **Cut in the MVP** (P3). A spec with `HAS_SAFE` is refused at deploy with `UnsupportedToken()`. | **TESTED (LOCAL)** for the refusal: `test_nonMvpFieldMaskBitsAreUnsupportedToken`. Protection: **PROPOSED**, not built. |
| **LayerZero** delegate (F5), receive library (F6), ULN and executor config (T1, T2), peers (T3) | F5, F6, T1, T2, T3 | **Cut in the MVP** (P3). `HAS_OAPP` is outside the MVP field set, and the constructor refuses it with `UnsupportedToken()` (`docs/interfaces.md` §2). `trip()` exists only in `contracts/src/interfaces/IBreakwaterHookVariants.sol`. | **PROPOSED**, not built. No hook test of the `HAS_OAPP` refusal was found (`docs/test-map.md`, gap 5). |
| **Custody outflow** (an unbacked release from a vault or lockbox) | F9 `CUSTODY_OUTFLOW` | **Cut in the MVP** (P3). `HAS_CUSTODY` is refused with `UnsupportedToken()` (`docs/interfaces.md` §2). | **PROPOSED**, not built. No hook test of the `HAS_CUSTODY` refusal was found (`docs/test-map.md`, gap 5). |
| **Price band** (a bound on price drawdown, whatever the cause) | F8 `PRICE_BAND` | **Cut from the core hook** (P2). Only an interface for a separate band variant exists (`IBreakwaterHookVariants.sol`). A non-zero `maxDropTicks` or `bandWindow` is refused with `InvalidSpec()`. | **TESTED (LOCAL)** for the refusal: `test_cutParametersAreInvalidSpec`. The variant: **PROPOSED**, not built. |

## What a protected pool does outside the attack rows

| Behaviour | Evidence and label |
|---|---|
| LP removal never goes through the hook: it has no remove permission. The token's own transfer rules still apply. | **TESTED (LOCAL):** `test_M4_A1_removalWorksInEveryState`, `test_M3_A2_hookNeverCalledDuringRemovalActive`, `test_M4_A2b_hookNeverCalledDuringRemovalExitOnly`, `test_M3_A3_pausedTokenClearPathRecoversPairedAsset`, `invariant_M4_I1_removalNeverBlocked`; `test_lpExit_stillWorksAfterTheRevertedAttack` (both replays). Not shown on Sepolia. |
| An **announced** change (published in ENS, made live after the notice period T) is promoted by `poke` and then trades | **TESTED (LOCAL)**, ENS mocks only: `test_M4_D6_permissionlessPokePromotesAfterEnsReread`, `test_M4_D7_nextSwapFollowsTheNewActiveState`. **MEASURED (SEPOLIA), setup only:** a MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` deployed against `breakwater-demo.eth` (tx [`0xce55ccb1…`](https://sepolia.etherscan.io/tx/0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb), `docs/evidence/m6-managed/README.md`). **Sepolia demo step H:** *slot: not run yet; tx hash to be added after the live run*. |
| An **unannounced** change against a MANAGED hook reverts | **TESTED (LOCAL):** `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed`, `test_M4_SM09_pokeQuarantinesOnUnannouncedDrift`. **Sepolia demo step I:** *slot: not run yet; tx hash to be added after the live run*. |

## Not claimed (`README.md`, "Known limits")

- **Facade tokens.** A token whose code CALLs a replaceable ledger or logic contract can change balances or supply rules without changing its codehash, roles or upgrade path. Coverage is not claimed for any such token.
- **Role set grown past 10.** Admins plus minters above 10 in total make every swap revert `FieldUnreadable(1)` or `FieldUnreadable(2)`. LP removal still works. TESTED (LOCAL): `test_M4_SM12_tooManyMintersIsFieldUnreadableAndQuarantines`.
- **Permissionless mint paths** (OFT inbound, wrappers, LSTs). These are supported only with `HAS_EPOCH`. That is a deploy policy, not an on-chain check.
- **One renounce can pause swaps.** A role set that only shrinks still counts as drift (P18 not adopted).
- **Other venues.** A protected pool reverts only its own swaps. Other pools of the same token are unaffected: the hookless twins on Sepolia show this (DEMONSTRATED (SEPOLIA), rows above).
