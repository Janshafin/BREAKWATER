# Deploy runbook (scripts, salt mining, local dry-run)

Status: **TESTED (LOCAL)** only. Everything below was run on a plain local anvil (chain 31337, not a fork). Nothing is
DEMONSTRATED (SEPOLIA). Raw outputs are in `docs/evidence/m3/deploy-dryrun-*.txt` (index:
`deploy-dryrun-INDEX.md`). Local addresses and numbers are quoted from those files.

## 1. Hard limits

- **No private key, mnemonic or API key anywhere** in the repo or the scripts. The scripts call `vm.startBroadcast()` with no
  argument, never read a signing secret from the environment and accept no secret on the command line. A search of
  `contracts/script` and `scripts/local-dryrun.sh` for secret-handling calls and flags finds only a comment that says so.
- **Jan signs in his own terminal.** A Sepolia run uses `--account <keystore name>` that Jan types; an agent never runs a
  public-network broadcast. `DEPLOYER_ACCOUNT` (docs/interfaces.md §9) is a keystore **name** for the command line; no
  script reads it.
- **No hard-coded Sepolia (or other chain) address.** Chain addresses come from environment variable names only
  (section 3). Local anvil addresses appear only in evidence files.
- `LocalBootstrap` refuses any chain id other than 31337. `scripts/local-dryrun.sh` refuses a non-loopback RPC, any chain
  other than 31337 and a chain that already has blocks.
- The hook is **frozen**: no P18, no P19 in this run. `contracts/src/` is not changed by the deploy scripts.

## 2. Compile setting (required)

The replay tokens **and the hook** are built with `bytecode_hash = "none"`. The hook's C1 opcode walk refuses a token whose
metadata trailer contains a 0xf2 byte (P24 known limit, README "Known limits"); the ReplayDOT token's trailer did
(`docs/evidence/m3/replaydot-blocked.md`). This is a workaround for our own tokens; it does not remove the limit.

- The new profile `[profile.script]` in `contracts/foundry.toml` sets `bytecode_hash = "none"`. **Use it for every
  deploy-script command:** `FOUNDRY_PROFILE=script forge script ...`. The existing profiles are unchanged.
- The Sepolia deployment of the replay tokens must use the same setting (also in `docs/replays.md`).
- Consequence for hashes: the hook built with this profile is 19909 bytes of runtime code on chain (the default build is
  19950 bytes, from an earlier `forge build --sizes`), so its codehash and init-code hash differ from the default profile's.
  Any pinned-hash comparison must use the script profile's build.

## 3. Inputs Jan must supply

Environment variable **names** (values are never stored in the repo):

| Variable | What it is | Used by |
|---|---|---|
| `POOL_MANAGER` | the Uniswap v4 PoolManager of the target chain. **Required**: the scripts refuse if it is unset or has no code | all scripts |
| `POOL_SWAP_TEST` | the PoolSwapTest router of that chain (constructor argument of both attackers) | DeployReplays, attacks |
| `POOL_MODIFY_LIQUIDITY_TEST` | the PoolModifyLiquidityTest router of that chain | CreateTwinPools |
| `DEPLOYER_ACCOUNT` | the Foundry **keystore name** Jan imported (`cast wallet import <name> --interactive`); passed as `--account <name>` | the command line, not read by scripts |

Where to find the three addresses: the official Uniswap v4 deployments page (docs.uniswap.org, Contracts, v4, Deployments),
for the chosen chain. I did not open it (no network in this task). **Open question:** whether that page lists
PoolSwapTest and PoolModifyLiquidityTest for Sepolia; if it does not, Jan has to deploy them (they are in `lib/v4-core`).
`LocalBootstrap` cannot do that on a public chain, by design.

Other inputs: `REPLAY=DOT|GALA`, `POOL=protected|hookless`, `AFTER_PROTECTED=1`, `GAS_LIMIT`, `SPEC_FILE` (optional
override of `config/dot.json` / `config/gala.json`).

## 4. Script order

All commands use `FOUNDRY_PROFILE=script` and, on a local anvil, `--disable-code-size-limit` (the v4-core PoolManager built
here is 26,947 bytes, above the 24,576-byte EIP-170 limit; the official PoolManager on a public chain is not built by us).

| # | Script | Broadcast | What it does |
|---|---|---|---|
| 0 | `LocalBootstrap.s.sol` | local only | deploys PoolManager, PoolSwapTest, PoolModifyLiquidityTest from `lib/`. **Skip on a public chain** |
| 1 | `DeployReplays.s.sol` | yes | MockUSD, ReplayDOT, FlawedGateway, ReplayDOTAttacker, ReplayGALA, ReplayGALAMinter; mints the LP funding (before any hook exists); writes public addresses to `contracts/deployments/<chainId>.json` |
| 2 | `MineHookSalt.s.sol` | **no** | pure compute: builds the hook init code, mines the salt, recomputes the address independently, prints salt, address, init-code hash and the git blob id of `BreakwaterHook.sol` |
| 3 | `DeployHook.s.sol` | yes | same spec as step 2, deploys with the salt, asserts deployed address == mined address |
| 4 | `CreateTwinPools.s.sol` | yes | a hookless and a protected pool: fee 3000, tickSpacing 60, same `sqrtPriceX96`, identical full-range liquidity |
| 5 | `AttackDOT.s.sol` / `AttackGALA.s.sol` | yes | `POOL=protected` **first**, then `POOL=hookless AFTER_PROTECTED=1` (section 5) |

Steps 2 and 3 run once per replay (`REPLAY=DOT`, `REPLAY=GALA`). The DOT hook uses `config/dot.json` `variants.noEpoch`
(fieldMask 4, no HAS_EPOCH); the GALA hook uses `config/gala.json`. `DeployHook` fills in the deployed token, its codehash,
`chainId` (= block.chainid) and `velocityCap` = 2% of the token reserve of the pool `CreateTwinPools` will add (the formula
of the tests: 3921957168473807941712 raw in both replays).

**Single local entry point:** `scripts/local-dryrun.sh` runs the whole order on a fresh local anvil
(`SIDE_OBS=1` adds the side observation of section 5):

```
anvil --disable-code-size-limit --host 127.0.0.1 --port 8545
SIDE_OBS=1 scripts/local-dryrun.sh | tee docs/evidence/m3/deploy-dryrun-<name>.txt
```

## 5. Ordering rule: protected attack first, then the hookless drain

Run the **protected-pool attack first**: it reverts, so nothing changes on chain. Then run the hookless drain.
F7 counts all supply growth on the token, and a hookless attack leaves the token changed (for DOT the attacker keeps the
admin and minter roles; for GALA the minted supply stays), so a protected attack run after it is not the headline result.

The scripts enforce it: `POOL=hookless` refuses unless `AFTER_PROTECTED=1` is set, and a protected run after a hookless
attack prints a "side observation" note. Observed (TESTED (LOCAL)):

| Run | DOT (ControlDrift expected) | GALA (VelocityExceeded expected) |
|---|---|---|
| protected FIRST (headline), fresh chain | `ControlDrift`, field 1; expected field hash `0xcf8fa50d68b497781aefa7dbcab65d40e42fb112c5dccc127f23d82127e589af`, live `0xea5b76202881dbbe2301de49f74f6ea7d86a9ac1c1b7100b4114e455bd48ff1b` | `VelocityExceeded`, moved 19609785842369039708560 (= 5 x cap), cap 3921957168473807941712 |
| protected AFTER the hookless drain (side observation) | the same `ControlDrift`, field 1, same hashes | `VelocityExceeded`, moved 39219571684738079417120 (= 10 x cap): the hookless 5 x cap mint is counted too |

Source: `deploy-dryrun-B-fresh-chain-protected-first.txt` (both rows); the second row also appeared in the first run
(chain A, hookless first). The hook is not wrong in either case; the order only decides what the protected run shows.

## 6. Salt rule (read before mining)

The CREATE2 salt depends on the **init code**, which contains the token address, the spec (including its codehash and
`velocityCap`) and the PoolManager address. So the salt must be mined **after the token is deployed**, **again for every
hook** (DOT and GALA have different salts: 1784 and 35665 locally) and again if anything in the spec or the PoolManager
changes. The old salts in `docs/evidence/g3/` are not valid. The flags are exactly `BEFORE_INITIALIZE | BEFORE_ADD_LIQUIDITY |
BEFORE_SWAP` (low 14 bits = 0x2880 = 10368; the hook address check in `deploy-dryrun-D-hook-bits-check.txt` found bits 13, 11
and 7 only, for both hooks). `forge script` deploys `new BreakwaterHook{salt: s}` through the canonical CREATE2 deployer
`0x4e59b44847b379578588920cA78FbF26c0B4956C`, which is the deployer the miner uses; `MineHookSalt` and `DeployHook` use the same code,
and `DeployHook` aborts if the deployed address differs from the mined one.

## 7. SNAPSHOT versus MANAGED

`mode` is a config field (`.spec.mode`): `1` = SNAPSHOT (default; the dry-run used it), `0` = MANAGED.

- SNAPSHOT: the hook pins the spec; no ENS read.
- MANAGED: the hook constructor reads the issuer's manifest and is **strict**, so the manifest must already be published on
  chain. `DeployHook` checks first and **aborts before sending anything** if it is not (tested with
  `config/gala-managed.example.json`, a fake registry; the signer nonce did not change, `deploy-dryrun-C-refusals.txt`). It
  also aborts if the published manifest names a different `specHash`. A real MANAGED run needs a real root registry, the
  labels and a published manifest; none of that exists in this task.

## 8. Reverting transactions: mined-revert procedure

`forge script --broadcast` simulates every transaction first and aborts with "Simulated execution failed" if one reverts
(the combined run is saved in `deploy-dryrun-6a-attack-dot-combined-aborted.txt`; nothing was mined). So the protected
attack is a separate run, sent as a low-level call with an explicit `GAS_LIMIT` and `--skip-simulation`:

```
POOL=protected GAS_LIMIT=<gas> FOUNDRY_PROFILE=script forge script script/AttackDOT.s.sol --broadcast --skip-simulation ...
```

The transaction is mined with status 0; forge then prints `Transaction Failure` and exits 1, which is expected here. The
script decodes the revert from a local execution of the same call. In the local runs the mined reverts used 319178 gas (DOT)
and 150622 gas (GALA) with `GAS_LIMIT=1000000`; as a side observation, after a hookless attack DOT used 158038 and GALA 130722.

**The N1 procedure (choosing `GAS_LIMIT` with G_min and L) is NOT done in this task.** `1000000` is an arbitrary local value.
Do not reuse it on a public network without N1.

## 9. Local dry-run results (TESTED (LOCAL))

Fresh anvil, 31337, `deploy-dryrun-B-fresh-chain-protected-first.txt`. All addresses are local.

| Item | DOT | GALA |
|---|---|---|
| token | `0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9` | `0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6` |
| hook (mined == deployed) | `0x7ddd57e9c096fFEd81Ac89F51a00d591e12c6880` | `0x1572528F922dF632073B41De31015706806Ae880` |
| salt (decimal) | 1784 | 35665 |
| init-code hash | `0x6b8c6b073b7f1c80f560fea3f8c26c625ace338d88504e6b77c25a98f2683095` | `0xedf3ac71e8f009d30303f466404148c996ffad86fec9006775dd45a8bf3b4c96` |
| hook low 14 bits | 0x2880 (10368) | 0x2880 (10368) |
| reserves before (token / mUSD raw) | 196097858423690397085633 / 987262184075 | 196097858423690397085632 / 987262184075 |
| hookless drain: mUSD taken (raw, bps of the reserve) | 949895586242, 9621 bps (mint 5000000e18) | 89506265119, 906 bps (mint 5 x cap) |
| protected attack | reverted: `ControlDrift` field 1 | reverted: `VelocityExceeded`, moved = 5 x cap |
| mined revert receipt | status 0 | status 0 |

- Git blob id of `src/BreakwaterHook.sol` printed by the script: `0xb5bb2dd041e6131ef4c6b0b3b5c4882c09546095`; it equals
  `git hash-object` (checked at the start of the task).
- After the mined reverts, both token supplies were still 430000e18 (unchanged); after the hookless drains, DOT supply was
  5.43e24 and GALA supply 449609785842369039708560.
- These match the integration tests (`docs/replays.md`): DOT 949895586242 raw / 9621 bps and `ControlDrift` field 1; GALA
  89506265119 raw / 906 bps and `VelocityExceeded` with moved 19609785842369039708560, cap 3921957168473807941712.
- The GALA token reserve is 1 wei below DOT's (...632 vs ...633). In this deployment GALA sorts as currency0 and DOT as
  currency1, so the pool math takes a different rounding branch; not investigated further. The cap is identical.

## 10. What Jan must supply before a Sepolia run

1. The three Uniswap v4 addresses for Sepolia (section 3) and a decision on PoolSwapTest/PoolModifyLiquidityTest if the page
   does not list them.
2. A Foundry keystore (`cast wallet import`) and Sepolia ETH in it; Jan types `--account <name>` himself.
3. A Sepolia RPC URL, passed on the command line (`--rpc-url`). Explicit approval for a public-network run.
4. The N1 gas procedure result for the mined reverts (section 8).
5. A decision on SNAPSHOT or MANAGED for the demo, and for MANAGED a real published manifest.

## 11. Not covered

No Sepolia run; no public RPC or fork; no N1 procedure; no MANAGED run against a real registry; `LocalBootstrap`'s refusal on
another chain id is in code but was not run; the PoolSwapTest/PoolModifyLiquidityTest availability on Sepolia is unchecked.
