# Replays

Each replay rebuilds a past exploit shape against twin pools: one hookless pool and one protected by `BreakwaterHook`.
Status values: **TESTED (LOCAL)** (a local Foundry run, no network, no transaction hashes) and **DEMONSTRATED (SEPOLIA)**
(a recorded testnet run with transaction hashes). No replay is DEMONSTRATED (SEPOLIA) yet.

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

### Setup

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

### Reserves (position reserves at the current price, unclaimed fees excluded)

| Pool | When | rDOT (raw, 18 dec) | mUSD (raw, 6 dec) |
|---|---|---|---|
| Hookless | before the attack | 196097858423690397085633 (≈196,097.86) | 987262184075 (≈987,262.18) |
| Hookless | after the attack | 5181097858423690397085628 (≈5,181,097.86) | 37366597831 (≈37,366.60) |
| Protected, no epoch (`hookF1`) | before the attack | 196097858423690397085633 | 987262184075 |
| Protected, no epoch (`hookF1`) | after the reverted attack | 196097858423690397085633 | 987262184075 |

The three pools start with identical reserves, asserted by `test_setup_twinPoolsAreIdenticalAndTheTokenIsAcceptedByTheHook`.

### Results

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

### Open questions (for Jan)

1. **F7 cap against pool depth.** Without HAS_EPOCH, a restore-before-swap mint of exactly the cap (1,000,000 rDOT) took 8356 bps of this pool's mUSD. Should the demo cap, or deploy guidance, size `velocityCap` against pool depth?
2. **Hook codehash.** The integration profile also builds the hook with `bytecode_hash = "none"`, so its codehash differs from the default build. This matters for any later pinned-hash or deploy comparison.

### Not covered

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

### Setup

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

### Reserves (position reserves at the current price, unclaimed fees excluded)

| Pool | When | rGALA (raw, 18 dec) | mUSD (raw, 6 dec) |
|---|---|---|---|
| Hookless | before the attack | 196097858423690397085633 (≈196,097.86) | 987262184075 (≈987,262.18) |
| Hookless | after the 5 x cap attack | 215648814908532329675065 (≈215,648.81) | 897755918956 (≈897,755.92) |
| Protected | before the attack | 196097858423690397085633 | 987262184075 |
| Protected | after the reverted 5 x cap attack | 196097858423690397085633 | 987262184075 |

`velocityCap` = 3921957168473807941712 raw (≈3,921.96 rGALA, 2% of the reserve). The 5 x cap mint is 19609785842369039708560 raw (≈19,609.79 rGALA). Unit conversions are in `replaygala-derived-arithmetic.txt`.

### Results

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

### Open questions (for Jan)

1. **Cap size.** At the default 2% of the token reserve, a mint of exactly the cap still takes 195 bps of the mUSD per window, repeatable every window (383 bps over two). Is 2% the number to demo? The ReplayDOT cap table (`docs/gas-report.md`, same pool shape) shows other sizes: 98, 195, 474 and 906 bps at 1, 2, 5 and 10%.
2. **What "caught" means for the demo.** The hook stops the 5 x cap mint and not an exactly-cap one. The demo text must say "bounded, not blocked", as in every doc.
3. **P19 (per-window sell cap).** The exactly-cap case is the one P19 would bound from the sell side. It is deferred and was not used here (`docs/gas-report.md`).
4. **Hook codehash.** The integration profile also builds the hook with `bytecode_hash = "none"`, so its codehash differs from the default build. This matters for any later pinned-hash or deploy comparison.
5. **Real GALA.** The test token has 18 decimals and fake values; it models a pattern and is not a claim about the real token.

### Not covered

- Sepolia (DEMONSTRATED) runs, transaction hashes, deployment, salt mining, gas CI.
- The `poke()` path after the F7 trip (quarantine, `reopen`): covered by the hook suites, not replayed here.
- A pool with other depths or caps (see ReplayDOT's `ReplayDOTCapDepth.t.sol`); exact-output swaps; more than two windows.
