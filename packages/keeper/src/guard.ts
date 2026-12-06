/**
 * Spend guard: a pure check that runs before every live send (the approved D3 plan, "Sending").
 *
 * Four limits, checked in this order; the first one that fails blocks the send:
 *   1. gasPerTx   the gas estimate of this transaction is above `maxGasPerTx`;
 *   2. txPerHour  `maxTxPerHour` sends already happened in the last 3600 s (rolling window);
 *   3. totalWei   the run's spend so far plus this transaction's worst case (estimate x maxFeePerGas) is above
 *                 `maxTotalWei`;
 *   4. balance    the signer's balance minus this transaction's worst case would fall below `minBalanceWei`.
 *
 * Spend is counted from receipts (`gasUsed x effectiveGasPrice`). Times are block timestamps in seconds, never the
 * wall clock. The state is never mutated: `recordSend` and `recordReceipt` return a new state.
 */

export interface GuardLimits {
  maxTxPerHour: number;
  maxGasPerTx: bigint;
  maxTotalWei: bigint;
  minBalanceWei: bigint;
}

/** Defaults: 30 tx/hour and 600k gas/tx from the plan; 0.05 ETH per run and a 0.005 ETH floor (testnet-sized). */
export const DEFAULT_LIMITS: Readonly<GuardLimits> = {
  maxTxPerHour: 30,
  maxGasPerTx: 600_000n,
  maxTotalWei: 50_000_000_000_000_000n,
  minBalanceWei: 5_000_000_000_000_000n,
};

export interface GuardState {
  /** Block timestamps of this run's sends, oldest first. */
  sentAt: readonly bigint[];
  /** Wei spent by this run's mined transactions. */
  spentWei: bigint;
}

export const EMPTY_GUARD_STATE: GuardState = { sentAt: [], spentWei: 0n };

export interface SendRequest {
  /** Block timestamp of the snapshot the send is for. */
  now: bigint;
  gasEstimate: bigint;
  maxFeePerGas: bigint;
  balanceWei: bigint;
}

export type GuardLimit = "gasPerTx" | "txPerHour" | "totalWei" | "balance";

export type GuardResult = { ok: true } | { ok: false; limit: GuardLimit; reason: string };

const HOUR = 3600n;

/** Sends inside the rolling hour ending at `now` (a send exactly 3600 s ago has left the window). */
export function sendsInLastHour(state: GuardState, now: bigint): number {
  return state.sentAt.filter((t) => t > now - HOUR && t <= now).length;
}

export function checkSpend(limits: GuardLimits, state: GuardState, req: SendRequest): GuardResult {
  if (req.gasEstimate < 0n || req.maxFeePerGas < 0n || req.balanceWei < 0n) throw new RangeError("checkSpend: negative input");
  const worst = req.gasEstimate * req.maxFeePerGas;
  const block = (limit: GuardLimit, detail: string): GuardResult => ({ ok: false, limit, reason: `spend guard: ${limit} (${detail})` });

  if (req.gasEstimate > limits.maxGasPerTx) return block("gasPerTx", `estimate ${req.gasEstimate} > ${limits.maxGasPerTx}`);
  const recent = sendsInLastHour(state, req.now);
  if (recent >= limits.maxTxPerHour) return block("txPerHour", `${recent} sends in the last hour, limit ${limits.maxTxPerHour}`);
  if (state.spentWei + worst > limits.maxTotalWei) {
    return block("totalWei", `spent ${state.spentWei} + worst case ${worst} > ${limits.maxTotalWei}`);
  }
  if (req.balanceWei - worst < limits.minBalanceWei) {
    return block("balance", `balance ${req.balanceWei} - worst case ${worst} < floor ${limits.minBalanceWei}`);
  }
  return { ok: true };
}

/** Records a send at block time `now`. Entries older than one hour are dropped. */
export function recordSend(state: GuardState, now: bigint): GuardState {
  return { ...state, sentAt: [...state.sentAt.filter((t) => t > now - HOUR), now] };
}

/** Adds a mined transaction's cost (`gasUsed x effectiveGasPrice`, from its receipt). */
export function recordReceipt(state: GuardState, gasUsed: bigint, effectiveGasPrice: bigint): GuardState {
  if (gasUsed < 0n || effectiveGasPrice < 0n) throw new RangeError("recordReceipt: negative input");
  return { ...state, spentWei: state.spentWei + gasUsed * effectiveGasPrice };
}
