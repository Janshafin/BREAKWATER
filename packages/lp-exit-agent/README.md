# @breakwater/lp-exit-agent

A deterministic LP agent for the protected Breakwater pool (Stream B). It uses no LLM. It watches the hook's state and **removes an agent-owned Uniswap v4 position** through the v4 `PositionManager` when the pool is:
- **QUARANTINED**: swaps revert (`PoolQuarantined`, BreakwaterHook.sol L202-203);
- **EXIT_ONLY**: absorbing, L239;
- optionally **PENDING**, with `--exit-on-pending`.

The hook never blocks removing liquidity (it has no remove-liquidity permission), so the exit works in every state.

It ships two tools:
- `lp-exit-agent`, the watcher;
- `lp-setup`, which mints the agent-owned position while the hook is ACTIVE (adds revert outside ACTIVE, L189-192).

**Live Sepolia, MANAGED hook only:** on 2026-12-06 `lp-setup` minted position 42992 and the agent withdrew it from the quarantined MANAGED pool (A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996)): DEMONSTRATED (SEPOLIA). That quarantine came from an operator error in the live demo, not the planned step (`docs/evidence/m7-live-demo/README.md`). The fork e2e below sends nothing to Sepolia.

## Uniswap v4 addresses (Sepolia, 11155111)

These are taken from the official Uniswap v4 deployments page, not guessed:

**https://docs.uniswap.org/contracts/v4/deployments**

On 2026-12-06 that page redirected to `https://developers.uniswap.org/contracts/v4/deployments`, served as `https://developers.uniswap.org/llms.mdx/docs/protocols/v4/deployments`. The addresses come from its "Sepolia: 11155111" table.

| Contract | Address |
|---|---|
| PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| PositionManager | `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` |
| StateView | `0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c` |
| PoolSwapTest | `0x9b6b46e2c869aa39918db7f52f5557fe577b6eee` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

They live in `src/addresses.ts` and `config/sepolia-managed.json`. **TESTED (FORK):** the fork e2e checks on chain that each address has code, and that `PositionManager.poolManager()` and `PositionManager.permit2()` return the PoolManager and Permit2 above.

The pool is the MANAGED one from `contracts/deployments/11155111-managed.json`:
- hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`;
- currency0 MockUSD, currency1 ReplayGALA, fee 3000, tick spacing 60;
- poolId `0x631c…8e8d`.

`parseConfig` recomputes the poolId from the key and refuses a mismatch. A unit test also compares the config with the deployments file.

## How an exit is built

Each tick evaluates the newest block B once (`src/agent.ts`):

1. It reads at B:
   - the hook's `status().state`;
   - the position: `ownerOf`, `getPoolAndPositionInfo`, `getPositionLiquidity`.

   The position must be in the configured pool (same key, same hook, same poolId prefix). In live mode the signer must own it.
2. `decideExit(state, liquidity, policy)` (`src/policy.ts`) decides. The answer is exit on QUARANTINED or EXIT_ONLY (and on PENDING with the policy), and nothing when liquidity is 0.
3. Minimum amounts come from the v4 SDK (`Position.burnAmountsWithSlippage`, `--slippage-bps`, default 50) at the pool's `StateView.getSlot0` price.
4. `unlockData` is built with the SDK's `V4Planner` and **`Actions` enum from `@uniswap/v4-sdk`** (`src/encode.ts`; no hand-typed action bytes):
   - `--exit-mode decrease` (default): `DECREASE_LIQUIDITY(tokenId, liquidity, min0, min1, "")` + `TAKE_PAIR(currency0, currency1, owner)`;
   - `--exit-mode burn`: `BURN_POSITION(tokenId, min0, min1, "")` + `TAKE_PAIR(currency0, currency1, owner)`.
5. It calls `PositionManager.modifyLiquidities(unlockData, blockTimestamp + 600)`. The call is simulated from the owner first, and a revert sends nothing.

One JSON line per evaluated block:

```json
{"ts":"…","block":"…","state":"QUARANTINED","action":"exit","reason":"would send modifyLiquidities to 0x429b… (calldata in the line): DECREASE_LIQUIDITY+TAKE_PAIR of position …","to":"0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4","calldata":"0xdd46508f…","txHash":null}
```

## Usage

```
lp-exit-agent --config config/sepolia-managed.json --token-id <id> [--rpc URL] [--exit-mode decrease|burn]
              [--slippage-bps N] [--exit-on-pending] [--interval ms] [--once] [--dry-run | --yes-live]

lp-setup --config config/sepolia-managed.json --amount0 <raw mUSD> --amount1 <raw token> [--owner <addr>]
         [--tick-lower N --tick-upper N] [--slippage-bps N] [--rpc URL] [--dry-run | --yes-live]
```

From the repo root: `npm run agent -w @breakwater/lp-exit-agent -- …` and `npm run setup-position -w @breakwater/lp-exit-agent -- …`.

### Safety rules (both tools, `src/cli-common.ts`)

- **Dry-run is the default.** Nothing is signed. Dry-run prints the exact `to` and `calldata`, and simulates them.
- Live needs **both** `LP_PK` in the environment **and** `--yes-live`:
  - `--yes-live` without the key is refused;
  - the key without the flag is ignored.
- `LP_PK` is read once and deleted from the process environment. It is registered for log redaction and passed only to the signer. No flag takes a key.
- The RPC URL comes from `--rpc` or `LP_RPC_URL`. It must be http(s) and is never printed.
- The chain id must equal the config's.

### Funding the LP wallet: transfer, never mint

`lp-setup` mints a **v4 position**, never tokens. If the LP wallet holds less than the maximum amounts, it refuses and prints the transfer to make from the deployer:

```
cast send <token> "transfer(address,uint256)" <LP wallet> <amount> --account "$DEPLOYER_ACCOUNT" --rpc-url "$SEPOLIA_RPC_URL"
```

Minting the protected token would count toward the F7 cap. The fork e2e checks that `totalSupply()` is unchanged by the setup.

The setup plan, which skips steps already in place:
1. `ERC20.approve(Permit2, max)` for each currency;
2. `Permit2.approve(currency, PositionManager, max160, now + 1 day)` for each currency;
3. `modifyLiquidities(MINT_POSITION + SETTLE_PAIR)`, full range by default, with liquidity from `Position.fromAmounts` and maximums from `mintAmountsWithSlippage`.

Live, it checks after the mint that `ownerOf(nextTokenId)` is the LP wallet.

## Tests

```
npm run typecheck -w @breakwater/lp-exit-agent
npm test -w @breakwater/lp-exit-agent                 # unit tests, fake chain, no network
```

**TESTED (LOCAL):** 53 unit tests in 4 files, and CI runs them in the `agents` job.
- `encode.test.ts`: the action bytes equal the SDK `Actions` values (DECREASE_LIQUIDITY 0x01, MINT_POSITION 0x02, BURN_POSITION 0x03, SETTLE_PAIR 0x0d, TAKE_PAIR 0x11). Every parameter decodes back with viem, independently of the SDK's coder. The `modifyLiquidities` selector is `0xdd46508f`.
- `pure.test.ts`: the exit policy in every state, the config against the deployments file, PositionInfo decoding, and the SDK amount math.
- `agent.test.ts`:
  - dry-run simulates and logs the calldata;
  - live sends to the PositionManager;
  - it refuses a position owned by someone else or in another pool, and a burned token id;
  - a simulate revert sends nothing;
  - liquidity 0 gives `none`.
- `setup-cli.test.ts`:
  - setup is refused outside ACTIVE, and a short wallet is told to transfer, never mint;
  - the approval plan;
  - the CLI gates: `LP_PK` + `--yes-live`, the key never printed and deleted from the environment, the chain id check, and the RPC URL never printed.

### Fork end-to-end (TESTED (FORK), local only, not in CI)

```
BW_FORK_E2E=1 npm run test:e2e -w @breakwater/lp-exit-agent     # needs SEPOLIA_RPC_URL and anvil on PATH
```

`test/e2e/fork-story.e2e.test.ts` starts `anvil --fork-url "$SEPOLIA_RPC_URL" --fork-block-number 12278600` on 127.0.0.1. anvil's output is discarded, because its banner names the URL. Before the first write, the test asserts that the node is anvil.

All signing uses anvil's unlocked accounts, or impersonation for the deployer. No key exists in the test. Every transaction, including `poke()`, goes to the local fork only. **Nothing is sent to Sepolia.**

The steps, each asserted:
1. The hook is ACTIVE, and active == live == the ENS manifest M1, read RootRegistry → ETHRegistry → resolver → `resolve(text)`.
2. The deployer **transfers** mUSD and tokens to the LP wallet. `lp-setup` (live) mints position #42987 while ACTIVE, and the token's `totalSupply` is unchanged.
3. The issuer publishes M2 (minters + X) with `setText`. The keeper pokes (D7), the hook goes PENDING, and a swap works.
4. After T, the issuer grants X. A swap reverts `PromotionRequired()`, the keeper promotes (D2) inside P, the hook is ACTIVE with M2, and a swap works.
5. An unannounced grant to Y follows. A swap reverts `ControlDrift(2,…)`, the keeper pokes (D4), and the hook is QUARANTINED. The swap `eth_call` reverts `PoolQuarantined()`, and a mined swap has status 0.
6. The LP agent runs:
   - the dry-run logs the call;
   - live sends `modifyLiquidities(DECREASE_LIQUIDITY + TAKE_PAIR)`, which is mined;
   - position liquidity goes 2243777691081831 → 0, and the LP receives both tokens;
   - the next ticks are `none`.

The transcript of the passing run is in `docs/evidence/agents-fork/fork-story-transcript.txt`. A dry-run of both CLIs on a fork is in `docs/evidence/agents-fork/cli-dry-run-on-fork.txt`.
