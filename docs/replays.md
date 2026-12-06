# Replays

Each replay rebuilds a past exploit shape against twin pools: one hookless pool and one protected by `BreakwaterHook`.
Status values: **TESTED (LOCAL)** (a local Foundry run, no network, no transaction hashes) and **DEMONSTRATED (SEPOLIA)**
(a recorded testnet run with transaction hashes). The two local sections below stay **TESTED (LOCAL)**. ReplayDOT and ReplayGALA
also have a **DEMONSTRATED (SEPOLIA)** run (2026-12-05; sections "ReplayDOT (Sepolia)" and "ReplayGALA (Sepolia)" at the end of this file).
DEMONSTRATED (SEPOLIA) is used only for an item that has a transaction hash.

## ReplayDOT (local test)

**Status: TESTED (LOCAL), 2026-12-04.** 8 passed, 0 failed (`docs/evidence/m3/replaydot-integration-run.txt`).
No deployment, no fork, no RPC, no transaction hash. Nothing here is DEMONSTRATED (SEPOLIA).

- **Run:** `cd contracts && forge test --profile integration -vvv`
- **Test:** `contracts/test/integration/ReplayDOT.t.sol`
- **Contracts (test only):** `contracts/src/replay/{MockUSD,ReplayDOT,FlawedGateway,ReplayDOTAttacker}.sol`
- **Spec:** `contracts/config/dot.json`

### Compiler setting (required, also for Sepolia)

- **The setting.** ReplayDOT is compiled with `bytecode_hash = "none"`, set in `[profile.integration]` of `contracts/foundry.toml` and in no other profile.
- **Why.** With the default metadata hash, ReplayDOT's trailer contained a `0xf2` byte. The hook's C1 opcode walk refused the token, and `setUp` reverted `UnreadableUpgradePath()` (`docs/evidence/m3/replaydot-blocked.md`, `replaydot-walk-refusal.txt`).
  - This is the P24 known limit (README "Known limits", R29).
- **What it is not.** This is a documented workaround for our own replay token. It does not remove the limit, and the walk, the hook and the token source are unchanged.
- **Requirement for the Sepolia deploy task.** The Sepolia deployment of the replay token must use the same setting (`bytecode_hash = "none"`). Otherwise the hook may refuse it at deploy.
- **Side effect.** The profile setting applies to everything built in that profile, including the hook. The hook's codehash in this run therefore differs from the default build. Its behaviour does not.

### Setup (ReplayDOT)

- **Tokens.** rDOT (`ReplayDOT`) is ERC-20 plus `AccessControlEnumerable`, 18 decimals, a plain U0 token. Its pair is mUSD (`MockUSD`), 6 decimals with an open mint.
- **Roles at start.**
  - Admins: `issuerAdmin` and `FlawedGateway`.
  - Minter: `issuerMinter`.
  - `controlEpoch` = 3 (three role grants).
- **Pools.** Three pools with the same key apart from `hooks`: fee 3000, tickSpacing 60, the same `sqrtPriceX96`, and the same full-range liquidity (4.4e17).
  - **Hookless:** `hooks = 0`.
  - **Protected, no epoch:** `hooks = hookF1`, with spec `variants.noEpoch`, fieldMask 4 = HAS_MINTERS.
  - **Protected, with epoch:** `hooks = hookF0`, with the spec as given, fieldMask 5 = HAS_EPOCH | HAS_MINTERS.
- **Why two protected pools.** The hook reports the lowest differing field. Decision (Jan, 2026-12-04):
  - The headline replay uses the no-epoch hook and expects `ControlDrift` field 1 (ADMIN_SET).
  - Replay 1b uses the HAS_EPOCH hook and expects field 0.
- **Router.** The attacker takes the swap router address as a constructor argument. The test passes the v4-core `PoolSwapTest` that the fixture deploys. No `PoolSwapTest` source is copied into `src/`; the attacker declares the one function it calls from its ABI.
- **Attack (one transaction).** `ReplayDOTAttacker.run`:
  1. A forged message to `FlawedGateway.handle` grants the attacker DEFAULT_ADMIN_ROLE.
  2. The attacker grants itself MINTER_ROLE.
  3. It mints 5,000,000 rDOT (5x the F7 cap of 1,000,000 rDOT).
  4. It swaps all of it for mUSD.
- **Replay 1b.** `runRestore` does the same, but renounces both roles before the swap.
- **Epoch bump.** `controlEpoch` moves only when a role actually changes (OpenZeppelin's `_grantRole`/`_revokeRole` return true). This was decided by Jan. The `IControlEpoch` comment ("every role grant/revoke") is ambiguous on this point. The interface is unchanged.

### Reserves (ReplayDOT; position reserves at the current price, unclaimed fees excluded)

| Pool | When | rDOT (raw, 18 dec) | mUSD (raw, 6 dec) |
|---|---|---|---|
| Hookless | before the attack | 196097858423690397085633 (≈196,097.86) | 987262184075 (≈987,262.18) |
| Hookless | after the attack | 5181097858423690397085628 (≈5,181,097.86) | 37366597831 (≈37,366.60) |
| Protected, no epoch (`hookF1`) | before the attack | 196097858423690397085633 | 987262184075 |
| Protected, no epoch (`hookF1`) | after the reverted attack | 196097858423690397085633 | 987262184075 |

The three pools start with identical reserves, asserted by `test_setup_twinPoolsAreIdenticalAndTheTokenIsAcceptedByTheHook`.

### Results (ReplayDOT)

**1. Hookless pool: drained** (`test_attack_hooklessPoolIsDrained`).

- The attacker received **949895586242 raw mUSD (≈949,895.59 mUSD)**, which is **9621 basis points** of the pool's mUSD reserve (logged).
- The attacker ends as admin and minter of the token.

**2. Protected pool, no epoch: reverted with `ControlDrift` field 1, all rolled back** (`test_attack_protectedPoolRevertsControlDriftOnAdminSet`).

- **Outer error:** `WrappedError` (`0x90bfb865`), from the PoolManager.
  - `target` = `hookF1` (`0xe8627bA7b460bb34cC9EC399bEAb226F91E2A880`).
  - `selector` = `beforeSwap` (`0x575e24b4`).
  - `details` = `HookCallFailed()` (`0xa9e35b2f`).
- **Inner error:** `ControlDrift(field, expected, live)` (`0x373f8580`):
  - **field = 1** (ADMIN_SET);
  - expected = `0x936ed400fbb6d0e920dcda3fc015d96389e75cf17ef10daaf8f6c1211dbd5b2a`, the hash of {issuerAdmin, gateway};
  - live = `0x07d021e017146149696f6fc061c671fc9617b0fe972da576e3f1ae2e17cd10df`, the same set plus the attacker.
- **Rolled back** (asserted): the attacker has no role, the admin count is 2 and the minter count is 1, `controlEpoch` and `totalSupply` are unchanged, the attacker holds 0 rDOT and 0 mUSD, and both reserves are unchanged (table above).
- The headline mint is 5x the F7 cap, and the hook reported drift (field 1), not `VelocityExceeded`.

**3. Protected pool with HAS_EPOCH, same attack: `ControlDrift` field 0** (`test_attack_protectedPoolWithEpochReportsTheLowestField_F0`).

- `WrappedError` target = `hookF0` (`0xDe6F53a237c2d237F8fF1767278195aB85D42880`), `beforeSwap`, `HookCallFailed()`.
- Inner error `ControlDrift`, **field = 0**:
  - expected = `0xc2575a0e9e593c00f959f8c92f12db2869c3395a3b0502d05e2516446f71f85b` (epoch 3);
  - live = `0x036b6384b5eca791c62761152d0c79bb0604c104a5fb6f4eb0703f3154bb3db0` (epoch 5: two grants).
- Everything rolled back (same assertions as result 2).

**4. Replay 1b, restore before the swap** (`test_replay1b_epochOnlyCatchesTheRestore`).

- **On the hookless pool, it still drains.**
  - The attacker received **949895586242 raw mUSD (9621 basis points)**.
  - Afterwards the admin set and the minter set are exactly the original ones. Only `controlEpoch` moved, **from 3 to 7** (two grants, two renounces).
  - At that point `hookF1.liveSwapHash()` equals its active hash (no change visible without HAS_EPOCH), while `hookF0.liveSwapHash()` differs.
- **On the HAS_EPOCH pool, from the same starting state: reverted.**
  - `WrappedError` target = `hookF0`, `beforeSwap`, `HookCallFailed()`.
  - Inner error `ControlDrift`, **field = 0**:
    - expected = `0xc2575a0e9e593c00f959f8c92f12db2869c3395a3b0502d05e2516446f71f85b` (epoch 3);
    - live = `0xa66cc928b5edb82af9bd49922954155ab7b0942694bea4ce44661d9a8736c688` (epoch 7).
  - Everything rolled back (same assertions as result 2).

**5. Extra observation: Replay 1b on the no-epoch pool** (`test_replay1b_withoutEpochOnlyTheF7CapBoundsIt`, trace in `docs/evidence/m3/replaydot-integration-1b-noepoch-trace.txt`).

These runs used mints of cap + 1 and of exactly the cap. The 5,000,000 rDOT headline amount was not run on this pool.

- **Mint of cap + 1 (1,000,000.000000000000000001 rDOT): reverted.**
  - `WrappedError` target = `hookF1`, `beforeSwap`, `HookCallFailed()`.
  - Inner error **`VelocityExceeded(1000000000000000000000001, 1000000000000000000000000)`** (`0x98b54945`), which is the full movement and the cap.
  - There is no `ControlDrift`, because the sets are restored and this hook does not read the epoch.
- **Mint of exactly the cap (1,000,000 rDOT): the swap succeeded.**
  - The attacker received **824995527879 raw mUSD (≈824,995.53 mUSD)**. That is 8356 basis points of the 987262184075 reserve, computed from those two numbers.
  - This is the documented limit (P7, `docs/interfaces.md` section 11): without HAS_EPOCH, restore-before-swap is **bounded by the F7 cap, not blocked**.
  - With this pool's depth, the cap still allows most of the mUSD to be taken. See open question 1.

**6. LP exit after the reverted attack** (`test_lpExit_stillWorksAfterTheRevertedAttack`).

- Removing the full position from `hookF1`'s pool returned **196097858423690397085633 raw rDOT** and **987262184075 raw mUSD**, which is all of it.
- `vm.expectCall(hookF1, "", 0)`: the hook was not called.

**7. Control** (`test_control_smallSwapsSucceedOnEveryPool`): a 100 rDOT sell and a 100 mUSD buy succeed on all three pools.

### Notes

- **Test count.** The suite has 8 tests, not 9 as earlier notes said. The file has eight `test_` functions, and forge ran eight.
- **Reserve arithmetic.** On the hookless pool the mUSD reserve fell by 949895586244 raw against a payout of 949895586242 (rounding of the position-reserve view). The rDOT reserve rose by 4,984,999.999… rDOT: the 5,000,000 minted less the 0.3% fee, which stays outside the position reserves.

### Open questions (for Jan, ReplayDOT)

1. **F7 cap against pool depth.** Without HAS_EPOCH, a restore-before-swap mint of exactly the cap (1,000,000 rDOT) took 8356 bps of this pool's mUSD. Should the demo cap, or deploy guidance, size `velocityCap` against pool depth?
2. **Hook codehash.** The integration profile also builds the hook with `bytecode_hash = "none"`, so its codehash differs from the default build. This matters for any later pinned-hash or deploy comparison.

### Not covered (ReplayDOT)

- Sepolia (DEMONSTRATED) runs, transaction hashes, gas measurements, and salt mining for a deployable hook address.
- P18 (F2 strict subset) and P19 (per-window sell cap) are not decided. The hook compares F2 exactly.

## ReplayGALA (local test)

**Status: TESTED (LOCAL), 2026-12-05.** 7 passed, 0 failed (`docs/evidence/m3/replaygala-integration-run.txt`; the whole integration profile then has 16 tests, all green).
No deployment, no fork, no RPC, no transaction hash. Nothing here is DEMONSTRATED (SEPOLIA).

- **Run:** `cd contracts && forge test --profile integration -vvv`
- **Test:** `contracts/test/integration/ReplayGALA.t.sol`
- **Contracts (test only):** `contracts/src/replay/{ReplayGALA,ReplayGALAMinter}.sol`; the paired asset is the `MockUSD` of ReplayDOT.
- **Spec:** `contracts/config/gala.json` (passes `validateSpec`, offline: `replaygala-gala-json-validate.txt`).
- **Compiler setting:** the same as ReplayDOT. The integration profile builds with `bytecode_hash = "none"` (P24 known limit, README "Known limits"); the Sepolia deployment of this token must use it too. The token was accepted by the hook's C1 walk in this profile.

### What this replay is

The Gala pattern is a bulk mint by a minter that **already holds the role**. No role ever changes. F1, F2 and F4 stay equal, so **only F7** (the supply-velocity cap) can see it. This is the opposite of ReplayDOT, where a role change was the signal. The hook's `ControlDrift` is therefore never raised here, and the test asserts that.

### Setup (ReplayGALA)

- **Token.** rGALA (`ReplayGALA`) is ERC-20 plus `AccessControlEnumerable`, 18 decimals, a plain U0 token, with no `controlEpoch`. Its pair is mUSD, 6 decimals with an open mint.
- **Roles.**
  - Admin: `issuerAdmin` (one).
  - Minters: `issuerMinter` and the attacking `ReplayGALAMinter` (two). The compromised key is granted the minter role **before** the hook is deployed, so it is part of the control plane the hook pins.
- **Pools.** Two pools with the same key apart from `hooks`: fee 3000, tickSpacing 60, the same `sqrtPriceX96`, and the same full-range liquidity (4.4e17). The pool shape and price are copied from `ReplayDOT.t.sol`.
  - **Hookless:** `hooks = 0`.
  - **Protected:** `hooks` = the hook, with `fieldMask` 4 (HAS_MINTERS only, no HAS_EPOCH).
- **Cap.** `velocityCap` is **2% of the pool's token reserve** (Jan's default; Jan may change it). The test computes it from the real pool and writes it into the spec at runtime. `velocityWindow` is 3600 s. `gala.json` keeps a placeholder cap.
- **Router.** The attacker takes the router address as a constructor argument; the test passes the v4-core `PoolSwapTest` that the fixture deploys. No `PoolSwapTest` source is copied into `src/`.
- **Attack (one transaction).** `ReplayGALAMinter.mintAndDump(amount, key)` mints `amount` rGALA to itself, then swaps all of it for mUSD. No role is granted or revoked.

### Reserves (ReplayGALA; position reserves at the current price, unclaimed fees excluded)

| Pool | When | rGALA (raw, 18 dec) | mUSD (raw, 6 dec) |
|---|---|---|---|
| Hookless | before the attack | 196097858423690397085633 (≈196,097.86) | 987262184075 (≈987,262.18) |
| Hookless | after the 5 x cap attack | 215648814908532329675065 (≈215,648.81) | 897755918956 (≈897,755.92) |
| Protected | before the attack | 196097858423690397085633 | 987262184075 |
| Protected | after the reverted 5 x cap attack | 196097858423690397085633 | 987262184075 |

`velocityCap` = 3921957168473807941712 raw (≈3,921.96 rGALA, 2% of the reserve). The 5 x cap mint is 19609785842369039708560 raw (≈19,609.79 rGALA). Unit conversions are in `replaygala-derived-arithmetic.txt`.

### Results (ReplayGALA)

**1. Hookless pool: drained** (`test_attack_hooklessPoolIsDrained_aboveCap`).

- The attacker received **89506265119 raw mUSD (≈89,506.27 mUSD)**, which is **906 basis points** of the pool's mUSD reserve (logged).
- The minter set is unchanged afterwards (two minters, one admin).

**2. Protected pool, 5 x cap: reverted with `VelocityExceeded`, all rolled back** (`test_attack_protectedPoolRevertsVelocityExceeded_aboveCap`).

- **Outer error:** `WrappedError` (`0x90bfb865`), from the PoolManager.
  - `target` = the hook (`0xe8627bA7b460bb34cC9EC399bEAb226F91E2A880`).
  - `selector` = `beforeSwap` (`0x575e24b4`).
  - `details` = `HookCallFailed()` (`0xa9e35b2f`).
- **Inner error:** `VelocityExceeded(minted, cap)` (`0x98b54945`):
  - **moved (`minted`) = 19609785842369039708560**, the whole mint;
  - **cap = 3921957168473807941712**.
- **It is not `ControlDrift`** (asserted): F1, F2 and F4 did not change.
- **Rolled back** (asserted): both reserves are unchanged (table above), `totalSupply` is unchanged, the attacker holds 0 rGALA and 0 mUSD, the role counts are unchanged, and the pool is still ACTIVE.

**3. Exactly the cap: NOT caught, the swap succeeds** (`test_attack_protectedPoolAllowsAMintOfExactlyTheCap`).

- A mint of exactly the cap is inside the F7 budget. The attacker received **19301143155 raw mUSD (≈19,301.14 mUSD)**, **195 basis points** of the mUSD reserve.
- This is the documented limit (P7, `docs/interfaces.md` section 11): **bounded, not blocked**. F8 is not in the core hook. It is not described as caught.

**4. The cap is per window** (`test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`).

| Step | Result |
|---|---|
| Window 1, mint of exactly the cap | succeeds: 19301143155 raw mUSD, **195 bps** of the starting reserve |
| Same window, a second mint of exactly the cap | **reverts** `VelocityExceeded(7843914336947615883424, 3921957168473807941712)`, which is 2 x cap against the cap (asserted) |
| After warping the 3600 s window, the same mint | **succeeds again**: 18560933142 raw mUSD (≈18,560.93), **191 bps** of the reserve at the start of window 2, **188 bps** of the original reserve |
| Total over the two windows | 37862076297 raw mUSD, **383 bps** of the original reserve |

Window 2 pays less than window 1 (about 96%) because window 1 already moved the price. The point is that the budget refills, so the total over many windows is not bounded.

**5. LP exit after the reverted attack** (`test_lpExit_stillWorksAfterTheRevertedAttack`).

- Removing the full position from the protected pool returned **196097858423690397085633 raw rGALA** and **987262184075 raw mUSD**, which is all of it.
- `vm.expectCall(hook, "", 0)`: the hook was not called.

**6. Control and setup** (`test_control_smallSwapsSucceedOnBothPools`, `test_setup_twinPoolsAreIdenticalAndTheMinterIsAlreadyPinned`).

- A 100 rGALA sell and a 100 mUSD buy succeed on both pools.
- The pools start identical, the hook accepts the token, and the attacker is already in the pinned minter set (`liveSwapHash` equals the active hash).

### bps summary (share of the mUSD reserve)

| Case | Pool | Outcome | bps |
|---|---|---|---|
| 5 x cap | hookless | drained | 906 |
| 5 x cap | protected | **reverted** (`VelocityExceeded`) | 0 |
| exactly the cap | protected, window 1 | succeeds (bounded, not blocked) | 195 |
| exactly the cap | protected, next window | succeeds again | 191 (188 of the original reserve) |

### Open questions (for Jan, ReplayGALA)

1. **Cap size.** At the default 2% of the token reserve, a mint of exactly the cap still takes 195 bps of the mUSD per window, repeatable every window (383 bps over two). Is 2% the number to demo? The ReplayDOT cap table (`docs/gas-report.md`, same pool shape) shows other sizes: 98, 195, 474 and 906 bps at 1, 2, 5 and 10%.
2. **What "caught" means for the demo.** The hook stops the 5 x cap mint and not an exactly-cap one. The demo text must say "bounded, not blocked", as in every doc.
3. **P19 (per-window sell cap).** The exactly-cap case is the one P19 would bound from the sell side. It is deferred and was not used here (`docs/gas-report.md`).
4. **Hook codehash.** The integration profile also builds the hook with `bytecode_hash = "none"`, so its codehash differs from the default build. This matters for any later pinned-hash or deploy comparison.
5. **Real GALA.** The test token has 18 decimals and fake values; it models a pattern and is not a claim about the real token.

### Not covered (ReplayGALA)

- Sepolia (DEMONSTRATED) runs, transaction hashes, deployment, salt mining, gas CI.
- The `poke()` path after the F7 trip (quarantine, `reopen`): covered by the hook suites, not replayed here.
- A pool with other depths or caps (see ReplayDOT's `ReplayDOTCapDepth.t.sol`); exact-output swaps; more than two windows.

## Sepolia runs (shared facts for ReplayDOT and ReplayGALA)

**Chain:** Sepolia (11155111), 2026-12-05. **Evidence:** `docs/evidence/m4-sepolia/` (`phase2-summary.md`, `phase4-summary.md`, and the numbered files they name).
Only items with a transaction hash are **DEMONSTRATED (SEPOLIA)**. Read-only reads (reserves, pool ids, bit checks, N1) are **MEASURED**.

**Signer:** one burner keystore, `0x575A92875ebf31A89674dD6788577572A42252c4`, plays deployer, issuer and attacker.

**Caveats (exact):**

1. **No fork rehearsal.** N1 (the gas limit for the reverting attack) was done by `eth_call` against Sepolia itself (`3-n1-DOT.txt`, `3-n1-GALA.txt`), not on an anvil fork. No file is labelled REHEARSAL.
2. **The revert decodes are not traces.** Each protected attack mined with status 0. Its decode is an `eth_call` of the same `to`, `data`, `from` and gas limit at the block before the receipt block. It decodes the state just before the block, not the execution of the mined transaction.
3. **Hook state was not re-read after the attacks.** Both hooks were read ACTIVE before the attacks (`4.0-pre-attack-state.txt`). Phase 4 did not call `poke` and did not read the hooks again.
4. **One key for all roles.** This deviates from Plan v3 N7, which wanted separate holders for deployer, issuer and attacker.
5. **SNAPSHOT mode only.** No MANAGED hook, no manifest and no ENS record were used or read on Sepolia.
6. **Our own test tokens.** `ReplayDOT` and `ReplayGALA` are test tokens built with `bytecode_hash = "none"` (the P24 known limit: the hook's C1 walk refuses a token whose metadata trailer contains a 0xf2 byte). This is a workaround for our own token; it does not remove the limit.

**Run notes (the full record is `phase2-summary.md` sections 5 to 7 and `2.1-orphaned-first-set.md`):**

- The first signer carried an EIP-7702 delegation. Sepolia refused its in-flight transactions ("in-flight transaction limit reached for delegated accounts") after two mined transactions, and the run moved to a fresh account with no code.
- A repeated command deployed a second full set of the six replay contracts. That orphaned set is not used by anything below.

## ReplayDOT (Sepolia)

**Status: DEMONSTRATED (SEPOLIA)** for the four transactions with hashes below (the hook deployment and the two attacks on the DOT pools). Same replay as "ReplayDOT (local test)": the no-epoch variant, SNAPSHOT mode, expected field `ControlDrift` 1 (ADMIN_SET). The local test stays TESTED (LOCAL).

**Contracts and pools (current set, `contracts/deployments/11155111.json`):**

| Item | Address or id |
|---|---|
| MockUSD | `0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE` |
| ReplayDOT | `0x1Aa6324112a57ec8c184B9251963535D238532Dc` |
| FlawedGateway | `0x34E228A4f3B2eD8Ac861E113035249111E4bAe2A` |
| ReplayDOTAttacker | `0x997A097C35F9bb2fA4c5FEb4210dc8D803B6702f` |
| BreakwaterHook (DOT), low 14 bits 10368 | `0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880` |
| Hookless pool id | `0x5b2407d53b9c7e03adeff42a1cbb0214bf45cfc05f237390e3dc0b41b09acf69` |
| Protected pool id | `0x970eb1c599034b60fe4a0b1c562968bf5357a7949c937428caa829d10932f474` |

Both pools: fee 3000, tickSpacing 60, same price, liquidity 440000000000000000 each (read from the PoolManager).

**Transactions:**

| Step | Transaction | Block | Status | gasUsed | Etherscan |
|---|---|---|---|---|---|
| Deploy the DOT hook (gas limit sent 44482224) | `0x8b44b71434bae9707fcd9ad09b6895ff3928771202e6d13085d74e359d2f994e` | 12275554 | success | 32204326 | https://sepolia.etherscan.io/tx/0x8b44b71434bae9707fcd9ad09b6895ff3928771202e6d13085d74e359d2f994e |
| Attack on the PROTECTED pool (gas limit 2102014) | `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8` | 12275839 | 0 (reverted) | 264203 | https://sepolia.etherscan.io/tx/0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8 |
| Attack on the HOOKLESS pool | `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7` | 12275930 | 1 (success) | 1221477 | https://sepolia.etherscan.io/tx/0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7 |

The protected attack ran first, as the run order requires (the hookless attack changes the shared token).

**Decoded revert of the protected attack** (`4.4-protected-DOT.txt`; eth_call at block 12275838, see caveat 2): `WrappedError(hook = 0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880, selector = beforeSwap 0x575e24b4, inner = ControlDrift(uint8,bytes32,bytes32) 0x373f8580, details = HookCallFailed 0xa9e35b2f)`.
Inner field 1. Expected field hash `0xce1e63595200d25ae6bfe1937ef8c00ca7aa18474ab290cea31475d44b3d970f`, live field hash `0xae3a1d379a1a733df209394df18de98bc6ce6edc51404a8212266d478627dfed`.
The transaction used 264203 gas against N1 `G_min` 1051007: `G_min` is the smallest gas limit at which the hook's bounded calls still run, not the gas consumed.

**Hookless drain** (`4.6-hookless-dot.txt`): 949895586242 raw mUSD (949,895.586242 mUSD of a test token), **9621 bps** of the hookless pool's mUSD reserve (987262184075 by the script's round-down read). The local test gave the same figures (949,895,586,242 raw, 9621 bps).

**Reserves, raw** (MEASURED, `extsload` on the PoolManager; before = block 12275766, after = blocks 12275937):

| Pool | token before | token after | mUSD before | mUSD after |
|---|---|---|---|---|
| Hookless | 196097858423690397085634 | 5181097858423690397085629 | 987262184076 | 37366597832 |
| Protected | 196097858423690397085634 | unchanged | 987262184076 | unchanged |

(Position amounts here are rounded up; the script's own lines round down and differ by 1 raw unit, which is why the local table shows ...633 and ...075.)
ReplayDOT `totalSupply`: 430000000000000000000000 -> 5430000000000000000000000 (+5,000,000 minted by the attack). The attacker contract holds the received mUSD.

**State after the run:** the token is changed (the DOT attacker keeps the admin and minter roles), so a protected attack repeated now would only be a side observation. The protected pool itself is untouched.

**Not covered on Sepolia:** replay 1b (restore-before-swap), the HAS_EPOCH variant, MANAGED mode, `poke` and `reopen`, LP removal, and any read of the hook after the attacks.

## ReplayGALA (Sepolia)

**Status: DEMONSTRATED (SEPOLIA)** for the three transactions with hashes below. Same replay as "ReplayGALA (local test)": a bulk mint by a minter that already holds the role (no role change), only F7 can see it; SNAPSHOT mode; velocity cap = 2% of the token reserve; the mint is 5 x cap. The local test stays TESTED (LOCAL).

**Contracts and pools (current set):**

| Item | Address or id |
|---|---|
| MockUSD (shared with ReplayDOT) | `0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE` |
| ReplayGALA | `0x46552a0762eA72802353476a874549A3AdA657E2` |
| ReplayGALAMinter | `0xb66e9A3C36Dc6995cbd79F2224e244f48A90524A` |
| BreakwaterHook (GALA), low 14 bits 10368 | `0xa804c25B26543F47B991fb0EF7145ffe13Ed6880` |
| Hookless pool id | `0x3834c0bfff4d7618d4ddfd2e8b6b7d105b9332230e6aca6a54de071d52845336` |
| Protected pool id | `0x4620050e1be64f98d386f87734c8dfe82772109637371834aca9935acba7a78c` |

Both pools: fee 3000, tickSpacing 60, same price, liquidity 440000000000000000 each.

**Transactions:**

| Step | Transaction | Block | Status | gasUsed | Etherscan |
|---|---|---|---|---|---|
| Deploy the GALA hook (gas limit sent 44469350) | `0x1e502d52a2c4012da3d6578c500150891449dceba96ace2074abcde265718403` | 12275608 | success | 32195006 | https://sepolia.etherscan.io/tx/0x1e502d52a2c4012da3d6578c500150891449dceba96ace2074abcde265718403 |
| Attack on the PROTECTED pool (gas limit 832402) | `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976` | 12275909 | 0 (reverted) | 133407 | https://sepolia.etherscan.io/tx/0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976 |
| Attack on the HOOKLESS pool | `0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2` | 12275950 | 1 (success) | 483194 | https://sepolia.etherscan.io/tx/0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2 |

**Decoded revert of the protected attack** (`4.4-protected-GALA.txt`; eth_call at the block before the receipt block, see caveat 2): `WrappedError(hook = 0xa804c25B26543F47B991fb0EF7145ffe13Ed6880, selector = beforeSwap, inner = VelocityExceeded, details = HookCallFailed)`. Moved 19609785842369039708560 (= 5 x cap), cap 3921957168473807941712. `ControlDrift` is not raised: no role changed.
The transaction used 133407 gas against N1 `G_min` 332402 (same meaning as for DOT).

**Hookless drain** (`4.7-hookless-gala.txt`): 89506265119 raw mUSD (89,506.265119 mUSD of a test token), **906 bps** of the hookless pool's mUSD reserve. The local test gave the same figures (89,506,265,119 raw, 906 bps).

**Reserves, raw** (MEASURED; before = block 12275766, after = block 12275955):

| Pool | token before | token after | mUSD before | mUSD after |
|---|---|---|---|---|
| Hookless | 196097858423690397085634 | 215648814908532329675066 | 987262184076 | 897755918957 |
| Protected | 196097858423690397085634 | unchanged | 987262184076 | unchanged |

ReplayGALA `totalSupply`: 430000000000000000000000 -> 449609785842369039708560 (+19609785842369039708560 = 5 x cap).

**Bounded, not blocked (unchanged by the Sepolia run):** only the 5 x cap mint was run on Sepolia. A mint of exactly the cap is accepted by the hook (195 bps per window in the local test) and was **not** run on Sepolia, so nothing on Sepolia shows or disproves that limit.

**Not covered on Sepolia:** the exactly-cap and next-window cases, MANAGED mode, `poke` and `reopen`, LP removal, and any read of the hook after the attacks.

## Sepolia: totals

| # | Attack | Transaction | Status | Result |
|---|---|---|---|---|
| 1 | DOT, protected | `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8` | reverted | `ControlDrift` field 1 |
| 2 | GALA, protected | `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976` | reverted | `VelocityExceeded` |
| 3 | DOT, hookless | `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7` | success | 9621 bps drained |
| 4 | GALA, hookless | `0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2` | success | 906 bps drained |

Fees paid for the four attacks: 398749895828480 wei in total (`phase4-summary.md` section 4). Nonce 36 to 40, and the balance decrease equals the sum of the four fees.
