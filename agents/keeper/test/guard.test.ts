import { describe, expect, test } from "vitest";
import {
  DEFAULT_LIMITS,
  EMPTY_GUARD_STATE,
  checkSpend,
  recordReceipt,
  recordSend,
  sendsInLastHour,
  type GuardLimits,
  type GuardState,
  type SendRequest,
} from "../src/guard.ts";

const limits: GuardLimits = { maxTxPerHour: 3, maxGasPerTx: 500_000n, maxTotalWei: 1_000_000n, minBalanceWei: 100n };
// worst case of `req` = 100_000 gas x 2 wei = 200_000 wei
const req: SendRequest = { now: 10_000n, gasEstimate: 100_000n, maxFeePerGas: 2n, balanceWei: 10_000_000n };

describe("checkSpend(): each limit and its boundary", () => {
  test("ok when every limit holds", () => {
    expect(checkSpend(limits, EMPTY_GUARD_STATE, req)).toEqual({ ok: true });
  });

  test("gasPerTx: estimate == limit is allowed, limit + 1 is blocked", () => {
    expect(checkSpend(limits, EMPTY_GUARD_STATE, { ...req, gasEstimate: 500_000n, maxFeePerGas: 1n })).toEqual({ ok: true });
    const r = checkSpend(limits, EMPTY_GUARD_STATE, { ...req, gasEstimate: 500_001n, maxFeePerGas: 1n });
    expect(r).toMatchObject({ ok: false, limit: "gasPerTx" });
    if (!r.ok) expect(r.reason).toBe("spend guard: gasPerTx (estimate 500001 > 500000)");
  });

  test("txPerHour: limit - 1 recent sends allowed, limit blocked", () => {
    const two: GuardState = { sentAt: [9_000n, 9_500n], spentWei: 0n };
    const three: GuardState = { sentAt: [9_000n, 9_500n, 9_900n], spentWei: 0n };
    expect(checkSpend(limits, two, req)).toEqual({ ok: true });
    expect(checkSpend(limits, three, req)).toMatchObject({ ok: false, limit: "txPerHour" });
  });

  test("txPerHour: a send exactly 3600 s ago has left the window, 3599 s ago has not", () => {
    expect(checkSpend(limits, { sentAt: [6_400n, 9_000n, 9_500n], spentWei: 0n }, req)).toEqual({ ok: true });
    expect(checkSpend(limits, { sentAt: [6_401n, 9_000n, 9_500n], spentWei: 0n }, req)).toMatchObject({ ok: false, limit: "txPerHour" });
  });

  test("totalWei: spent + worst case == limit allowed, one wei more blocked", () => {
    expect(checkSpend(limits, { sentAt: [], spentWei: 800_000n }, req)).toEqual({ ok: true });
    const r = checkSpend(limits, { sentAt: [], spentWei: 800_001n }, req);
    expect(r).toMatchObject({ ok: false, limit: "totalWei" });
  });

  test("balance: balance - worst case == floor allowed, one wei less blocked", () => {
    expect(checkSpend(limits, EMPTY_GUARD_STATE, { ...req, balanceWei: 200_100n })).toEqual({ ok: true });
    expect(checkSpend(limits, EMPTY_GUARD_STATE, { ...req, balanceWei: 200_099n })).toMatchObject({ ok: false, limit: "balance" });
  });

  test("precedence: gasPerTx, then txPerHour, then totalWei, then balance", () => {
    const full: GuardState = { sentAt: [9_000n, 9_500n, 9_900n], spentWei: 1_000_000n };
    const bad: SendRequest = { ...req, gasEstimate: 600_000n, balanceWei: 0n };
    expect(checkSpend(limits, full, bad)).toMatchObject({ limit: "gasPerTx" });
    expect(checkSpend(limits, full, { ...bad, gasEstimate: 100_000n })).toMatchObject({ limit: "txPerHour" });
    expect(checkSpend(limits, { ...full, sentAt: [] }, { ...bad, gasEstimate: 100_000n })).toMatchObject({ limit: "totalWei" });
    expect(checkSpend(limits, EMPTY_GUARD_STATE, { ...bad, gasEstimate: 100_000n })).toMatchObject({ limit: "balance" });
  });

  test("every block reason starts with 'spend guard: <limit>'", () => {
    const r = checkSpend(limits, EMPTY_GUARD_STATE, { ...req, balanceWei: 0n });
    expect(!r.ok && r.reason.startsWith("spend guard: balance (")).toBe(true);
  });

  test("negative inputs are refused", () => {
    expect(() => checkSpend(limits, EMPTY_GUARD_STATE, { ...req, gasEstimate: -1n })).toThrow(RangeError);
    expect(() => recordReceipt(EMPTY_GUARD_STATE, -1n, 1n)).toThrow(RangeError);
  });
});

describe("recordSend() / recordReceipt()", () => {
  test("recordSend appends, drops entries older than an hour, and does not mutate", () => {
    const s: GuardState = { sentAt: [1n, 9_000n], spentWei: 5n };
    const next = recordSend(s, 10_000n);
    expect(next).toEqual({ sentAt: [9_000n, 10_000n], spentWei: 5n });
    expect(s).toEqual({ sentAt: [1n, 9_000n], spentWei: 5n });
  });

  test("recordReceipt adds gasUsed x effectiveGasPrice and does not mutate", () => {
    const s: GuardState = { sentAt: [], spentWei: 10n };
    expect(recordReceipt(s, 21_000n, 3n)).toEqual({ sentAt: [], spentWei: 63_010n });
    expect(s.spentWei).toBe(10n);
  });

  test("sends accumulate into the hourly limit", () => {
    let s = EMPTY_GUARD_STATE;
    for (const t of [9_000n, 9_100n, 9_200n]) s = recordSend(s, t);
    expect(sendsInLastHour(s, 10_000n)).toBe(3);
    expect(checkSpend(limits, s, req)).toMatchObject({ ok: false, limit: "txPerHour" });
    expect(checkSpend(limits, s, { ...req, now: 12_600n })).toEqual({ ok: true }); // 9_000 has left the window
  });

  test("receipts accumulate into the run total", () => {
    let s = EMPTY_GUARD_STATE;
    s = recordReceipt(s, 400_000n, 1n);
    expect(checkSpend(limits, recordReceipt(s, 400_000n, 1n), req)).toEqual({ ok: true }); // 800_000 + 200_000 == limit
    s = recordReceipt(s, 400_001n, 1n);
    expect(checkSpend(limits, s, req)).toMatchObject({ ok: false, limit: "totalWei" }); // 800_001 + 200_000 > limit
  });
});

describe("DEFAULT_LIMITS", () => {
  test("plan values: 30 tx/hour, 600k gas/tx", () => {
    expect(DEFAULT_LIMITS.maxTxPerHour).toBe(30);
    expect(DEFAULT_LIMITS.maxGasPerTx).toBe(600_000n);
  });
});
