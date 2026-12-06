# M7: MANAGED live demo on Sepolia

**Status (2026-12-06, done):** setup steps 2–5 done; steps H and I ran live on Sepolia, but not as one clean take. Attempt 1 missed the grant window and was withdrawn; attempt 2 quarantined the pool by an operator error (a grant sent before its manifest) and the keeper reopened it; the H redo (H-R) and step I then ran as planned. All of it is in [Steps H and I, as they happened](#steps-h-and-i-as-they-happened-2026-12-06). The hook ends **QUARANTINED** (`quarantinedAt` 1796552604).
Hook: the MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` (`contracts/deployments/11155111-managed.json`).

**Who did what (setup, steps 2–5).** Jan signed every setup transaction below in his own terminal. Claude Code signed nothing in steps 2–5; it re-read each transaction from Sepolia, read-only (`eth_getTransactionByHash`, `eth_getTransactionReceipt`, `eth_call`, `eth_getBalance`), at head block 12280895. For who signed what in steps H and I, see that section.

## Wallets

| Role | Address |
|---|---|
| Deployer (also issuer, token admin, ENS owner, as in M6) | `0x575A92875ebf31A89674dD6788577572A42252c4` |
| Keeper | `0xC5B4A606c8cFDd10B2EB90374dbC8cB10f52fc10` |
| LP | `0x593d3132cCC89E8b91B03bdd155c08186455Ca64` (keystore `breakwater-lp`) |

## Step 2: funding (deployer → wallet, 0.01 ETH each)

| Wallet | Tx | Block | Status | Re-read by Claude |
|---|---|---|---|---|
| Keeper | `0x615040aa6fa26e768e2f630632eea289a5126ede1a89d7105859a62667355feb` | 12280856 | 1 | from deployer, to keeper, value 10000000000000000 wei, empty input |
| LP | `0xd9c7f8b3758b8e0d2654f136cebd3f0b2695d63448c7adc5cab1f8e1e9024f84` | 12280857 | 1 | from deployer, to LP, value 10000000000000000 wei, empty input |

## Step 3: transfers to the LP wallet (no minting)

| What | Tx | Block | Status | Re-read by Claude |
|---|---|---|---|---|
| 1020 token (1020000000000000000000 raw) | `0x77211e586b6844249d59640cfcfbfbbd2eff6d220644583d29d8ed3d52ece8d1` | 12280876 | 1 | `transfer` (`0xa9059cbb`) to ReplayGALA `0x74831703B39D60d45cB3eB4b24132D4ACBB91448`; one `Transfer` log, deployer → LP, 1020000000000000000000 |
| 5200 mUSD (5200000000 raw) | `0xba9e5680319b5479850bd87dd331899941cc5a163979515d4e346afece24fa5b` | 12280878 | 1 | `transfer` (`0xa9059cbb`) to MockUSD `0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE`; one `Transfer` log, deployer → LP, 5200000000 |

**Token `totalSupply()`:** 430000000000000000000000 at block 12280875 (before the token transfer), at block 12280878 (after both transfers) and at the latest block. Unchanged: nothing was minted, so F7 saw no supply growth.

## State after step 3 (read-only, head block 12280895)

| Read | Value |
|---|---|
| Keeper ETH, nonce | 10000000000000000 wei, nonce 0 |
| LP ETH, nonce | 10000000000000000 wei, nonce 0 |
| LP token balance | 1020000000000000000000 |
| LP mUSD balance | 5200000000 |
| Hook `status().state` | 0 (ACTIVE) |
| Hook `activeSwapHash` = `liveSwapHash()` | `0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7` (in sync) |
| Hook `pendingSwapHash`, `quarantinedAt` | 0, 0 |

## Step 4: lp-setup

- **Dry-run by Claude** (read-only, block 12280896): `4-lp-setup-dry-run-claude.txt`. The plan is 2 ERC-20 approves, 2 Permit2 approves and 1 mint, with liquidity 2243777691081831, max 5059901402 mUSD / 1004987562112088622114 token. Both maximums are below the LP balances above.
- **Dry-run by Jan** (LP window, block 12280988): exit 0, `lp-setup: dry-run; nothing was sent`. It planned the same 5 txs with the same liquidity (2243777691081831) and the same maximums (5059901402 / 1004987562112088622114).
- **Live (Jan, LP window, `--yes-live`):** the first attempt stopped on an RPC error before sending anything: the window still had an old Alchemy URL that answered 403 "App is inactive". The LP nonce was still 0 afterwards. Jan fixed the URL, checked `cast chain-id` = 11155111 and the LP address (`0x593d3132cCC89E8b91B03bdd155c08186455Ca64`), and the re-run succeeded. `LP_PK` was unset after the run.

| # | What | Tx | Block | Nonce | Status | Re-read by Claude |
|---|---|---|---|---|---|---|
| 1 | mUSD `approve(Permit2, max)` | `0xdc94f486743498ba194b94af23aba24532c782ab207917dadbfd5412f67962fe` | 12281014 | 0 | 1 | from LP, to MockUSD, `0x095ea7b3`; one `Approval` log, LP → Permit2, 2^256-1 |
| 2 | token `approve(Permit2, max)` | `0x6e31967561c67a571041de9c669cb032ea37b52152f5577322cb384852b1a516` | 12281015 | 1 | 1 | from LP, to ReplayGALA, `0x095ea7b3`; one `Approval` log, LP → Permit2, 2^256-1 |
| 3 | Permit2 `approve(mUSD, PositionManager)` | `0xb6433a09e87611d0d9712698c583688d444b685cdcef2b25daa8711a9f670286` | 12281016 | 2 | 1 | from LP, to Permit2, `0x87517c45`; one Permit2 `Approval` log, amount 2^160-1, expiration 1796629524 (24 h) |
| 4 | Permit2 `approve(token, PositionManager)` | `0x44839081f3d3f12a0d0e9c99d09108c5b71714ee78711308c108daaecfad2b98` | 12281017 | 3 | 1 | from LP, to Permit2, `0x87517c45`; same amount and expiration |
| 5 | mint (`modifyLiquidities`, MINT_POSITION + SETTLE_PAIR) | `0xf6902faf5a92f6bc945cbc5ce4c79bd1be5dcf23b6e4977c26b05a394eb98b29` | 12281018 | 4 | 1 | from LP, to PositionManager `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4`, `0xdd46508f`. The calldata is byte-for-byte the dry-run's except the deadline word. Logs: ERC-721 `Transfer` 0 → LP, token id 42992 (`0xa7f0`); PoolManager `ModifyLiquidity` on poolId `0x631c8808…8e8d`, ticks −887220 / 887220, liquidity +2243777691081831, salt 42992; LP → PoolManager 5034538327 mUSD and 999999999999999597101 token |

### State after step 4 (read-only, Claude, head block 12281024–12281026)

| Read | Value |
|---|---|
| `PositionManager.ownerOf(42992)` | `0x593d3132cCC89E8b91B03bdd155c08186455Ca64` (LP) |
| `getPositionLiquidity(42992)` | 2243777691081831 |
| `getPoolAndPositionInfo(42992)` | pool key = the MANAGED key (mUSD, token, 3000, 60, hook); ticks −887220 / 887220; no subscriber |
| `nextTokenId()` | 42993 |
| Token `totalSupply()` | 430000000000000000000000 at block 12281013 (before the mint), at 12281018 (the mint block) and at head: unchanged |
| LP token / mUSD balance | 20000000000000402899 / 165461673 (= step 3 balances − the mint's transfers) |
| LP ETH, nonce | 9998559745854792 wei, nonce 5 |
| Hook `status()` | state 0 (ACTIVE); `activeSwapHash` `0x369f127c…f498a7`; `pendingSwapHash` 0, `pendingFirstSeen` 0, `pendingLastSeen` 0, `quarantinedAt` 0, `reopenedAt` 0 |
| Hook `liveSwapHash()` | `0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7` (= active: in sync) |
| Hook `mode()` | 0 (MANAGED) |

**LP exit agent position:** 42992. The agent takes the position as `--token-id 42992`. Its config file (`packages/lp-exit-agent/config/sepolia-managed.json`) holds only the pool, so it stays unchanged.

## Step 5: both agents in dry-run against live Sepolia (Claude, read-only)

Before each run: `LP_PK` and `KEEPER_PK` were unset, and `cast chain-id` returned 11155111. Nothing was signed.

| Piece | Command (RPC URL from the environment, not printed) | Block | Output | File |
|---|---|---|---|---|
| 5a | `npm run -s agent -- --config config/sepolia-managed.json --token-id 42992 --once --dry-run` (in `packages/lp-exit-agent`) | 12281031 | `state ACTIVE, action none: hook ACTIVE: keep the position`, exit 0 | `5a-lp-exit-agent-dry-run-claude.txt` |
| 5b | `npm run -s keeper -w @breakwater/keeper -- --hook 0x43651Dd4… --spec $PWD/contracts/config/gala-managed-sepolia.json --once --dry-run` (repo root) | 12281033 | `keeper: dry-run, chain 11155111, … MANAGED, F7 watch on, once`, then `state ACTIVE, action none: in sync`, exit 0 | `5b-keeper-dry-run-claude.txt` |

After both runs (block 12281033) the hook `status()` was the same as after step 4 (ACTIVE, active `0x369f127c…`, nothing pending, `quarantinedAt` 0), and the keeper and LP nonces were still 0 and 5. The keeper passed its start-up checks against the live hook (`specHash`, mode MANAGED, ENS node from `labels`). `in sync` alone does not prove ENS was read, because an unreadable manifest also logs `in sync`. So Claude also read the record directly at block 12281043, with `resolver.resolve(dnsName(breakwater-demo.eth), text(node, "breakwater.manifest"))` on `0xC8Cc69230608844166767da2eF2a1525351f309F` (the `REMAINING-COMMANDS.md` Step 0 check). The result is exactly M1, `bw1:0x369f127c…f498a7:0x64aa30b1…5c4dbf:0xc3874b68…b573c4`, and its swap hash is the hook's active hash.

**5c, fork rehearsal (local anvil only):** the full H/I story passed on a fork of Sepolia at block 12281046 (`5c-fork-rehearsal-at-head.txt`). It is TESTED (FORK), not DEMONSTRATED (SEPOLIA).

**Runbook for H and I:** `RUNBOOK.md` rev 2 (approved by Jan). The live run deviated from it; the deviations are listed below.

**Label (steps 2–5):** these are MEASURED (SEPOLIA) setup transactions. They show no hook behaviour.

---

## Steps H and I, as they happened (2026-12-06)

**Summary.** The announced change (H) and the unannounced change (I) were both shown live on Sepolia, but not in the single clean take the runbook planned:

1. **Attempt 1 (H):** the operator missed the grant window (F+80 to F+180), so no grant was sent. The keeper cancelled the pending manifest on grace expiry, re-recorded it (ENS still named it), and cancelled it again when the issuer set ENS back to M1.
2. **Attempt 2 (H), operator error:** the minter grant for X was sent **before** M2 was republished, while ENS still named M1. To the hook this was an unannounced change: the keeper quarantined the pool in the next block and the LP agent removed position 42992 in the block after. The issuer then published M2; after the 60 s notice period the keeper reopened the pool with M2. The pool was quarantined for 132 s, and the LP had already left. The hook only reports state: it cannot know that the grant was a mistake, and this README says plainly that it was.
3. **H-R, the H redo:** a new manifest M3 (minters {D, X, Y}) was published, the keeper made the hook PENDING, the grant of Y was sent at F+84 by a gated script (mined at F+120), and the keeper promoted M3 at F+132. Swaps on the protected pool kept working.
4. **Step I:** with the keeper stopped, Z was granted MINTER_ROLE with no manifest. Protected swaps then reverted with `ControlDrift(2, …)` before anyone poked. The restarted keeper quarantined the pool; protected swaps then reverted with `PoolQuarantined()`, while the same trade on the hookless twin pool succeeded.

**Who signed what.** Attempts 1 and 2: Jan signed the deployer transactions in his own terminal. H-R and step I: Claude Code signed the deployer transactions, at Jan's instruction, with the `breakwater-sepolia` keystore and a password file Jan created; Claude never read the password or a key. Every keeper transaction was signed by the keeper agent (`KEEPER_PK` in Jan's keeper window); the LP exit was signed by the LP agent (`LP_PK` in Jan's LP window). Claude re-read every transaction below read-only from Sepolia (`reread.zsh`, output in `HR-I-transcript.txt`): every status, sender, nonce and event matches. Nonces are contiguous (deployer 62–72, keeper 0–11, LP 5), so no other transaction was sent from these wallets during the demo.

**Hashes used below.** S1 `0x369f127c…` = minters {D}; S2 `0xd0b1ed84…` = {D, X}; S3 `0x2f6cb212…` = {D, X, Y}; S4 `0xb318e085…` = {D, X, Y, Z}. M1, M2 and M3 name S1, S2 and S3, with the same trip hash `0x64aa30b1…` and spec hash `0xc3874b68…`. S3 and S4 were computed with `@breakwater/fingerprint` from the token's live fields plus Y (and Z); the same code reproduced the hook's live hash S2, its `activeTripHash` and its `specHash` exactly. X `0x…0a11ce`, Y `0x…0bad`, Z `0x…c0ffee`: no key exists for any of them, so none can ever mint.

### Every transaction

| # | Step | Tx | Block | Status | What it shows (re-read) |
|---|---|---|---|---|---|
| A1-1 | attempt 1: issuer publishes M2 | [`0x9defe616…0c19`](https://sepolia.etherscan.io/tx/0x9defe6164d6a7f3ba35efa5ede85ecaff593f31bd3042f179add79f698560c19) | 12281379 | 1 | `TextChanged` on the resolver, deployer nonce 62 |
| A1-2 | keeper D7 poke | [`0xf4e24519…b02a`](https://sepolia.etherscan.io/tx/0xf4e245192687acfe9e2bd63585b71254c8101e5e2804952491a0bb4e7404b02a) | 12281380 | 1 | `ManifestPending(S2)`: hook PENDING, F = 1796548104 |
| A1-3 | keeper heartbeat | [`0xcee71ec4…f150`](https://sepolia.etherscan.io/tx/0xcee71ec4a261671a6ea999aab27cd9c87bb0f70fa7166bc88aabb9491708f150) | 12281403 | 1 | no event; `pendingLastSeen` refreshed (L398). No grant had been sent. |
| A1-4 | keeper grace-expiry cancel | [`0x03c0affb…26b1`](https://sepolia.etherscan.io/tx/0x03c0affbbbdf00cc8cfff01267ae70afd5506aee084d9f4b3371b94e615926b1) | 12281410 | 1 | `ManifestCancelled(S2, reason 1 = EXPIRED)`: not live by F + T + G (L374-381) |
| A1-5 | keeper re-records M2 | [`0xafc3cf21…8a37`](https://sepolia.etherscan.io/tx/0xafc3cf210c32c2f815ef4797d4a91429a25dc56a877a410142e3dd46b6698a37) | 12281411 | 1 | `ManifestPending(S2)`: ENS still named M2, so a new notice period started |
| A1-6 | keeper poke, no effect | [`0xfde7ed49…ce4c`](https://sepolia.etherscan.io/tx/0xfde7ed49836f1bdd16e46956b511204737f7ab54554371334663160ea927ce4c) | 12281431 | 1 | no event. The keeper decided "ENS is back to the active manifest" one block before the M1 record (A1-7) was mined, so the poke only refreshed `lastSeen`. Harmless; a keeper finding (its ENS read was ahead of the block the poke landed in). |
| A1-7 | issuer withdraws: ENS back to M1 | [`0xff4951e8…fbe1`](https://sepolia.etherscan.io/tx/0xff4951e8f5036645093bfff90c0c978107c0e320d895b00efa5254c48d9ffbe1) | 12281432 | 1 | `TextChanged`, deployer nonce 63 |
| A1-8 | keeper cancels the pending M2 | [`0x9e9a186e…a041`](https://sepolia.etherscan.io/tx/0x9e9a186e5f0dd8e67cc48d1e407fb7f1003fc2b31fe9c13fd069ea438ef2a041) | 12281434 | 1 | `ManifestCancelled(S2, reason 0 = REVERTED_TO_ACTIVE)` (L383-388); hook ACTIVE/S1 |
| A2-1 | **operator error:** grantRole(X) while ENS = M1 | [`0x67910b4d…3b50`](https://sepolia.etherscan.io/tx/0x67910b4d792842b0dbeb78f432e7873c4d56a8b9eb2265238a996d99df933b50) | 12281481 | 1 | `RoleGranted(MINTER_ROLE, X)`, deployer nonce 64. Live became S2 ≠ active S1, with no manifest naming it. |
| A2-2 | keeper quarantine | [`0x11d6520f…1fed`](https://sepolia.etherscan.io/tx/0x11d6520f63844060e2c670343f521cd6a16f506d1f5525e3465caf92d8151fed) | 12281482 | 1 | `Quarantined(field 2)`, one block after the grant; `quarantinedAt` 1796549472 |
| A2-3 | LP agent exit | [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996) | 12281483 | 1 | from the LP to the PositionManager: `ModifyLiquidity` on the protected pool, position 42992 liquidity → 0; PoolManager → LP 5034538326 raw mUSD and 999999999999999597100 raw token (1 raw unit less than the mint, rounding) |
| A2-4 | issuer publishes M2 after the fact | [`0x3a840aee…a623`](https://sepolia.etherscan.io/tx/0x3a840aee6ef12a511ae30729d63b1c3e7b5a77770b8cb1392e87a6b2f7fea623) | 12281483 | 1 | `TextChanged`, deployer nonce 65 |
| A2-5 | keeper records M2 for reopen | [`0x856b57d8…3d06`](https://sepolia.etherscan.io/tx/0x856b57d8ce76c79b983d3be6c8aa39205fc0bad388f0a0f11d7bc8c23b8f3d06) | 12281484 | 1 | `ManifestPending(S2)` while QUARANTINED, firstSeen 1796549532 > quarantinedAt (L249, L295) |
| A2-6 | keeper reopen | [`0x124c01d8…797b`](https://sepolia.etherscan.io/tx/0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b) | 12281490 | 1 | `Reopened(S2)` at 1796549604 = firstSeen + 72 s (T = 60), live == pending, ENS confirms (L291-304); hook ACTIVE, active S2 |
| HR-1 | issuer publishes M3 | [`0xa956dee0…93d1`](https://sepolia.etherscan.io/tx/0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1) | 12281639 | 1 | `TextChanged`, deployer nonce 66 |
| HR-2 | keeper D7 poke | [`0x42ff35a7…77df`](https://sepolia.etherscan.io/tx/0x42ff35a7d7dc5555ec418db89e7bfb1d82a43b9d7faba5e2daf65d5b2cab77df) | 12281640 | 1 | `ManifestPending(S3)`: PENDING, **F = 1796551620** |
| HR-3 | grantRole(Y), the announced change | [`0x74eea868…741f`](https://sepolia.etherscan.io/tx/0x74eea868f247799c2a185c4296eac33f3c76801e6c3b7edf8de7f0225c91741f) | 12281649 | 1 | `RoleGranted(MINTER_ROLE, Y)`; sent at F+84 by `h3-grant-y.zsh` after its gates passed, mined at **F+120** (≥ F + T = F+60) |
| HR-4 | keeper promote | [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144) | 12281650 | 1 | `ManifestActivated(S3)` at **F+132** (deadline lastSeen + P = F+300); hook ACTIVE, active = live = S3 |
| I0 | protected swap after the promotion | [`0xe65c7df0…36cb`](https://sepolia.etherscan.io/tx/0xe65c7df0421f150dd50c18e1d80a73c2bebea46ca7f3af13c5b394f3afb536cb) | 12281658 | 1 | `Swap` on the protected pool `0x631c…8e8d`: 1 token in, 5019409 raw mUSD out |
| I2 | grantRole(Z), unannounced (keeper stopped) | [`0x6ad4285d…304e`](https://sepolia.etherscan.io/tx/0x6ad4285d64b058a7e419d7f6d39d35f3c08f564f282c8c579d61debe154d304e) | 12281659 | 1 | `RoleGranted(MINTER_ROLE, Z)`; live = S4 ≠ active S3; state still 0 (nobody poked) |
| I3b | protected swap, mined | [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28) | 12281660 | **0** | reverted on-chain. The eth_call before it (I3a) and an eth_call replay at block 12281659 both return `WrappedError(hook, beforeSwap, ControlDrift(2, 0x7c094498…, 0x43afbe32…))`. Field 2 = the minter set; 0x7c094498… = keccak(abi.encode(sorted {D, X, Y})) and 0x43afbe32… = keccak(abi.encode(sorted {D, X, Y, Z})), recomputed. |
| I4 | keeper quarantine (restarted by Jan) | [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56) | 12281717 | 1 | `Quarantined(field 2)`; **QA = 1796552604** |
| I6a | protected swap, mined | [`0x99431144…1b85`](https://sepolia.etherscan.io/tx/0x99431144848df2b8151f2d1db91ca706179c2c8ab299235b6d633eb425241b85) | 12281720 | **0** | reverted on-chain. eth_call before it and a replay at block 12281719 return `WrappedError(hook, beforeSwap, PoolQuarantined())` (L202) |
| I6b | the same trade on the hookless twin | [`0xfd2d9b47…af3b`](https://sepolia.etherscan.io/tx/0xfd2d9b47f71d433aa313bfbe7227cf455bf206280f45bd688866fd8d2200af3b) | 12281721 | 1 | `Swap` on the hookless pool `0xc8bf…aeb8`: 1 token in, 5019409 raw mUSD out, while the protected pool is quarantined |

Selectors (from `contracts/src/interfaces/IBreakwaterHook.sol`, `cast sig`): `ControlDrift(uint8,bytes32,bytes32)` 0x373f8580, `PoolQuarantined()` 0xb671a4a6; Uniswap v4 `WrappedError(address,bytes4,bytes,bytes)` 0x90bfb865; `beforeSwap` 0x575e24b4. Cancel reasons from `BreakwaterHook.sol` L45-47.

### Final state (read-only, block 12281732)

| Read | Value |
|---|---|
| Hook `status()` | `(2, S3, 0x64aa30b1…, 0, 0, 0, 0, 1796552604, 1796549604)`: **QUARANTINED**, active S3, nothing pending |
| `liveSwapHash()` | S4 `0xb318e085…` |
| ENS `breakwater.manifest` | M3 |
| MINTER_ROLE | D, X, Y, Z |
| Token `totalSupply()` | 430000000000000000000000 (unchanged since step 3: nothing was ever minted) |
| Position 42992 | liquidity 0, owner the LP |
| Nonces | deployer 73, keeper 12, LP 6 |
| Agents | both stopped (keeper stopped at QA + 48 s) |

**EXIT_ONLY.** From QA + 900 = 1796553504, anyone may call `poke()`, and the first poke moves the hook to EXIT_ONLY (L240-245; the check is `block.timestamp >= quarantinedAt + Q`, L241). That is expected behaviour, not a failure. We stopped our keeper before then, so our keeper does not do it. No manifest names S4, so this hook cannot be reopened.

### Labels

**DEMONSTRATED (SEPOLIA)**, each backed by the transactions named:
- an announced change, promoted after its notice period: the issuer publishes M3 (HR-1), the keeper makes the hook PENDING (HR-2), the change lands after T (HR-3, F+120), the keeper promotes (HR-4, F+132), and swaps keep working (I0);
- the keeper recording an ENS manifest (A1-2, A1-5, HR-2), its heartbeat (A1-3), grace-expiry cancel (A1-4), and cancel after the issuer withdraws (A1-7 → A1-8);
- an unannounced role change quarantining the pool within one block of the keeper seeing it: twice (A2-1 → A2-2 by operator error; I2 → I4 as planned);
- a drifted pool refusing swaps before any poke (I3b, status 0; revert reason `ControlDrift(2, …)` by eth_call replay);
- a quarantined pool refusing swaps (I6a, status 0; `PoolQuarantined()` by eth_call replay), while the same trade on the hookless twin succeeds (I6b);
- the LP agent exiting a quarantined pool: liquidity → 0, tokens returned (A2-3);
- recovery by `reopen()` after a manifest published after the fact and a full notice period (A2-4 → A2-6).

**Not demonstrated, or not as planned:**
- The LP exit was triggered by the accidental quarantine in attempt 2, not by step I: by step I the position was already empty, so I5 did not run.
- The hookless-twin trade during PENDING (runbook H2b) was not run; I6b is the only hookless trade.
- EXIT_ONLY was deliberately not reached.
- The revert reasons of I3b and I6a come from eth_call (before the tx and replayed at the block before it); the mined transactions themselves only show status 0.

### Deviations from RUNBOOK.md, and why

- Attempt 1: the grant window (88 s) was too short for a pasted round-trip between Jan and Claude. For H-R the grant was sent by `h3-grant-y.zsh`, which only sends when state = PENDING, pending = S3, live = active, Y is not yet a minter and 80 ≤ now − F ≤ 168 (every gate was tested against a mock clock first).
- Attempt 2: the grant command had been typed into the deployer window's history ahead of time and was run before republishing M2. No command was pre-typed after that.
- The H redo used a new manifest M3 (adding Y), because after attempt 2 the active manifest was already M2. Step I used a new address Z (so that live ≠ S3), instead of Y.
- I4: Claude's first 3-minute watch timed out because the keeper had not been restarted yet; the second watch, after Jan restarted it, saw the quarantine.

### Files

| File | What |
|---|---|
| `HI-keeper.jsonl`, `HI-keeper-console.txt` | the keeper's own decision log and console for the whole run |
| `HI-lp-agent.txt` | the LP agent's log (it was stopped after the reopen) |
| `HR-I-transcript.txt` | every command Claude ran for H-R, step I and the re-reads, with output; the RPC URL and local secret-file paths are redacted |
| `demo-env.zsh`, `redo-env.zsh`, `p0-checks.zsh`, `start-keeper.zsh`, `start-lp.zsh` | shared values and start commands (public values only) |
| `h3-wait.zsh`, `h3-wait-y.zsh`, `h3-grant-y.zsh`, `hr-run.zsh`, `i1-run.zsh`, `i4-watch.zsh`, `i6-run.zsh`, `kwatch.zsh`, `reread.zsh` | the scripts that ran H-R and step I, and the read-only re-read |
