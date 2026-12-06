/**
 * Position setup: mint an agent-owned v4 position in the protected pool while the hook is ACTIVE.
 *
 *   1. refuse unless the hook is ACTIVE: `beforeAddLiquidity` reverts outside ACTIVE (BreakwaterHook.sol L189-192);
 *   2. size the position with the SDK (`Position.fromAmounts`, `mintAmountsWithSlippage`) from the pool's slot0;
 *   3. refuse unless the LP wallet already HOLDS amount0Max / amount1Max. The tokens must be TRANSFERRED to it from
 *      the deployer. They are never minted here: a mint of the protected token raises `totalSupply`, which the
 *      hook's F7 velocity cap counts (L208-212, L448-464);
 *   4. plan, in order: ERC-20 `approve(Permit2, max)` for each currency whose allowance is short, Permit2
 *      `approve(currency, PositionManager, max160, now + 1 day)` for each currency whose Permit2 allowance is short or
 *      expiring, then `modifyLiquidities(MINT_POSITION + SETTLE_PAIR, now + deadline)`.
 * Dry-run (the default) prints and simulates the plan; the mint is only simulated when no approval is still missing.
 */
import { encodeFunctionData, getAddress, maxUint160, maxUint256, type Hex } from "viem";
import type { Address } from "./addresses.ts";
import { fullRange, mintAmounts } from "./amounts.ts";
import type { PoolConfig } from "./config.ts";
import { ERC20_ABI, PERMIT2_ABI, POSITION_MANAGER_ABI, encodeMint, modifyLiquiditiesCalldata } from "./encode.ts";
import type { LpLogger } from "./log.ts";
import { readHookState, readPoolState } from "./position.ts";
import { describeError, sendAndWait, simulate, type SendMode, type TxClient } from "./tx.ts";

export interface SetupRequest {
  cfg: PoolConfig;
  owner: Address;
  /** Wanted raw amounts of currency0 and currency1; the position uses at most these (plus slippage). */
  amount0: bigint;
  amount1: bigint;
  tickLower?: number;
  tickUpper?: number;
  slippageBps: number;
  deadlineSecs?: bigint;
}

export interface PlannedTx {
  label: string;
  to: Address;
  data: Hex;
}

export type SetupPlan =
  | { ok: false; reason: string }
  | {
      ok: true;
      block: bigint;
      now: bigint;
      txs: PlannedTx[];
      /** True when an approval tx precedes the mint (the mint cannot be simulated before it is mined). */
      approvalsPending: boolean;
      expectedTokenId: bigint;
      liquidity: bigint;
      amount0Max: bigint;
      amount1Max: bigint;
      tickLower: number;
      tickUpper: number;
    };

const DAY = 86_400n;

export async function planSetup(client: TxClient, r: SetupRequest): Promise<SetupPlan> {
  const block = await client.getBlockNumber();
  const { timestamp: now } = await client.getBlock({ blockNumber: block });
  const cfg = r.cfg;
  const state = await readHookState(client, cfg.hook, block);
  if (state !== "ACTIVE") return { ok: false, reason: `hook is ${state}: adds revert outside ACTIVE (L189-192); nothing planned` };

  const range = fullRange(cfg.poolKey.tickSpacing);
  const tickLower = r.tickLower ?? range.tickLower;
  const tickUpper = r.tickUpper ?? range.tickUpper;
  if (tickLower >= tickUpper || tickLower % cfg.poolKey.tickSpacing !== 0 || tickUpper % cfg.poolKey.tickSpacing !== 0) {
    return { ok: false, reason: "ticks must be multiples of the tick spacing with tickLower < tickUpper" };
  }
  const pool = await readPoolState(client, cfg, block);
  const m = mintAmounts(pool, tickLower, tickUpper, r.amount0, r.amount1, r.slippageBps);
  if (m.liquidity === 0n) return { ok: false, reason: "the amounts buy zero liquidity at the current price" };

  const currencies: [Address, bigint][] = [
    [cfg.poolKey.currency0, m.amount0Max],
    [cfg.poolKey.currency1, m.amount1Max],
  ];
  const short: string[] = [];
  for (const [c, need] of currencies) {
    const bal = (await client.readContract({ address: c, abi: ERC20_ABI, functionName: "balanceOf", args: [r.owner], blockNumber: block })) as bigint;
    if (bal < need) {
      short.push(
        `${c}: holds ${bal}, needs ${need}; TRANSFER ${need - bal} from the deployer (never mint: minting the protected token counts toward the F7 cap), e.g. cast send ${c} "transfer(address,uint256)" ${r.owner} ${need - bal} --account "$DEPLOYER_ACCOUNT" --rpc-url "$SEPOLIA_RPC_URL"`,
      );
    }
  }
  if (short.length > 0) return { ok: false, reason: `LP wallet ${r.owner} is short: ${short.join(" | ")}` };

  const txs: PlannedTx[] = [];
  for (const [c, need] of currencies) {
    const allowance = (await client.readContract({ address: c, abi: ERC20_ABI, functionName: "allowance", args: [r.owner, cfg.permit2], blockNumber: block })) as bigint;
    if (allowance < need) {
      txs.push({ label: `approve ${c} to Permit2`, to: c, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [cfg.permit2, maxUint256] }) });
    }
  }
  const deadline = now + (r.deadlineSecs ?? 600n);
  for (const [c, need] of currencies) {
    const [amount, expiration] = (await client.readContract({
      address: cfg.permit2,
      abi: PERMIT2_ABI,
      functionName: "allowance",
      args: [r.owner, c, cfg.positionManager],
      blockNumber: block,
    })) as [bigint, number, number];
    if (amount < need || BigInt(expiration) <= deadline) {
      txs.push({
        label: `Permit2 approve ${c} to PositionManager`,
        to: cfg.permit2,
        data: encodeFunctionData({ abi: PERMIT2_ABI, functionName: "approve", args: [c, cfg.positionManager, maxUint160, Number(now + DAY)] }),
      });
    }
  }
  const approvalsPending = txs.length > 0;
  const unlock = encodeMint({ poolKey: cfg.poolKey, tickLower, tickUpper, liquidity: m.liquidity, amount0Max: m.amount0Max, amount1Max: m.amount1Max, owner: r.owner });
  txs.push({ label: `mint position (liquidity ${m.liquidity}, max ${m.amount0Max}/${m.amount1Max})`, to: cfg.positionManager, data: modifyLiquiditiesCalldata(unlock, deadline) });
  const expectedTokenId = (await client.readContract({ address: cfg.positionManager, abi: POSITION_MANAGER_ABI, functionName: "nextTokenId", blockNumber: block })) as bigint;
  return { ok: true, block, now, txs, approvalsPending, expectedTokenId, liquidity: m.liquidity, amount0Max: m.amount0Max, amount1Max: m.amount1Max, tickLower, tickUpper };
}

export type SetupResult = { ok: true; tokenId: bigint | null; hashes: Hex[] } | { ok: false; reason: string };

/** Dry-run: log and simulate each planned tx. Live: simulate, send and wait, in order; stop at the first failure. */
export async function runSetup(client: TxClient, plan: SetupPlan, owner: Address, send: SendMode, logger: LpLogger): Promise<SetupResult> {
  if (!plan.ok) {
    const block = await client.getBlockNumber();
    logger.log({ now: 0n, block, state: "-", action: "none", reason: `refused: ${plan.reason}`, txHash: null });
    return { ok: false, reason: plan.reason };
  }
  const hashes: Hex[] = [];
  for (const [i, tx] of plan.txs.entries()) {
    const isMint = i === plan.txs.length - 1;
    const action = isMint ? "mint" : "approve";
    if (send.kind === "dry-run") {
      if (isMint && plan.approvalsPending) {
        logger.log({ now: plan.now, block: plan.block, state: "ACTIVE", action, reason: `would send ${tx.label} (not simulated: the approvals above must be mined first)`, to: tx.to, calldata: tx.data, txHash: null });
        continue;
      }
      const sim = await simulate(client, owner, tx.to, tx.data);
      const note = sim.ok ? "simulated ok" : `simulate reverted ${sim.error}`;
      logger.log({ now: plan.now, block: plan.block, state: "ACTIVE", action: sim.ok ? action : "none", reason: `would send ${tx.label} (${note})`, to: tx.to, calldata: tx.data, txHash: null });
      if (!sim.ok) return { ok: false, reason: `${tx.label}: ${sim.error}` };
      continue;
    }
    const sim = await simulate(client, owner, tx.to, tx.data);
    if (!sim.ok) {
      logger.log({ now: plan.now, block: plan.block, state: "ACTIVE", action: "none", reason: `${tx.label}: simulate reverted ${sim.error}; stopped`, txHash: null });
      return { ok: false, reason: `${tx.label}: ${sim.error}` };
    }
    try {
      const s = await sendAndWait(client, send.signer, tx.to, tx.data);
      hashes.push(s.hash);
      logger.log({ now: plan.now, block: s.receipt.blockNumber, state: "ACTIVE", action, reason: `${s.receipt.status === "success" ? "mined" : "reverted"}: ${tx.label}`, to: tx.to, calldata: tx.data, txHash: s.hash });
      if (s.receipt.status !== "success") return { ok: false, reason: `${tx.label}: reverted on chain` };
    } catch (err) {
      return { ok: false, reason: `${tx.label}: ${describeError(err)}` };
    }
  }
  if (send.kind === "dry-run") return { ok: true, tokenId: null, hashes };
  // The token id read before the mint is only a prediction: confirm the owner after the receipt.
  const owner2 = (await client.readContract({ address: plan.txs.at(-1)?.to as Address, abi: POSITION_MANAGER_ABI, functionName: "ownerOf", args: [plan.expectedTokenId] })) as string;
  return { ok: true, tokenId: getAddress(owner2) === owner ? plan.expectedTokenId : null, hashes };
}
