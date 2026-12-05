/** Pure parts: the exit policy, the pool config, PositionInfo decoding and the SDK amount math. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { SEPOLIA_V4 } from "../src/addresses.ts";
import { burnAmounts, fullRange, mintAmounts, type PoolState } from "../src/amounts.ts";
import { ConfigError, parseConfig, poolIdOf } from "../src/config.ts";
import { decideExit } from "../src/policy.ts";
import { decodePositionInfo } from "../src/position.ts";
import { CFG, CONFIG_PATH, KEY, packInfo } from "./helpers.ts";

describe("decideExit", () => {
  const off = { exitOnPending: false };
  const on = { exitOnPending: true };
  test.each([
    ["QUARANTINED", off, "exit"],
    ["EXIT_ONLY", off, "exit"],
    ["PENDING", off, "none"],
    ["PENDING", on, "exit"],
    ["ACTIVE", off, "none"],
    ["ACTIVE", on, "none"],
    ["QUARANTINED", on, "exit"],
    ["EXIT_ONLY", on, "exit"],
  ] as const)("%s, exitOnPending %o → %s", (state, policy, action) => {
    expect(decideExit(state, 1n, policy).action).toBe(action);
  });
  test("nothing to remove: liquidity 0 is none in every state", () => {
    for (const s of ["ACTIVE", "PENDING", "QUARANTINED", "EXIT_ONLY"] as const) expect(decideExit(s, 0n, on)).toMatchObject({ action: "none", reason: expect.stringContaining("liquidity 0") });
  });
  test("reasons cite the hook lines", () => {
    expect(decideExit("QUARANTINED", 1n, off).reason).toContain("L202");
    expect(decideExit("EXIT_ONLY", 1n, off).reason).toContain("L239");
  });
});

describe("pool config", () => {
  const managed = JSON.parse(readFileSync(fileURLToPath(new URL("../../../contracts/deployments/11155111-managed.json", import.meta.url)), "utf8")) as Record<string, string>;
  const raw = JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as Record<string, unknown>;

  test("config/sepolia-managed.json matches contracts/deployments/11155111-managed.json and the deployments page", () => {
    expect(CFG.hook).toBe(managed.hookGALA);
    expect(CFG.poolId).toBe(managed.poolIdProtected);
    expect(CFG.poolKey.currency0).toBe(managed.mockUSD);
    expect(CFG.poolKey.currency1).toBe(managed.replayGALA);
    expect(CFG.positionManager).toBe(SEPOLIA_V4.positionManager);
    expect(CFG.permit2).toBe(SEPOLIA_V4.permit2);
    expect(CFG.stateView.toLowerCase()).toBe(SEPOLIA_V4.stateView);
  });
  test("poolIdOf reproduces both pool ids of the MANAGED run", () => {
    expect(poolIdOf(KEY)).toBe(managed.poolIdProtected);
    expect(poolIdOf({ ...KEY, hooks: "0x0000000000000000000000000000000000000000" })).toBe(managed.poolIdHookless);
  });
  test.each<[string, Record<string, unknown>, RegExp]>([
    ["wrong poolId", { poolId: managed.poolIdHookless }, /poolId does not match/],
    ["hook not the key's hook", { hook: "0x0000000000000000000000000000000000000001" }, /poolKey.hooks is not config.hook/],
    ["currencies out of order", { poolKey: { ...(raw.poolKey as object), currency0: KEY.currency1, currency1: KEY.currency0 } }, /sort below/],
    ["bad address", { positionManager: "0x1234" }, /positionManager/],
  ])("refused: %s", (_n, patch, re) => {
    expect(() => parseConfig({ ...raw, ...patch })).toThrow(ConfigError);
    expect(() => parseConfig({ ...raw, ...patch })).toThrow(re);
  });
});

describe("PositionInfo", () => {
  test("decodes negative and positive ticks and the poolId prefix", () => {
    const info = packInfo(-887220, 887220);
    expect(decodePositionInfo(info)).toEqual({ tickLower: -887220, tickUpper: 887220, hasSubscriber: false, poolIdPrefix: BigInt(CFG.poolId) >> 56n });
    expect(decodePositionInfo(packInfo(-60, -1)).tickUpper).toBe(-1);
    expect(decodePositionInfo(packInfo(0, 60) | 1n).hasSubscriber).toBe(true);
  });
});

describe("SDK amount math", () => {
  const pool: PoolState = { chainId: 11155111, key: KEY, decimals0: 6, decimals1: 18, sqrtPriceX96: 35310165899753051554355964163283953n, tick: 260160, liquidity: 10n ** 20n };
  test("full range for tick spacing 60 is ±887220", () => {
    expect(fullRange(60)).toEqual({ tickLower: -887220, tickUpper: 887220 });
    expect(fullRange(1)).toEqual({ tickLower: -887272, tickUpper: 887272 });
  });
  test("burn minimums are at most the expected amounts, and equal at 0 bps", () => {
    const b = burnAmounts(pool, -887220, 887220, 10n ** 15n, 50);
    expect(b.amount0).toBeGreaterThan(0n);
    expect(b.amount1).toBeGreaterThan(0n);
    expect(b.amount0Min).toBeLessThanOrEqual(b.amount0);
    expect(b.amount1Min).toBeLessThanOrEqual(b.amount1);
    const z = burnAmounts(pool, -887220, 887220, 10n ** 15n, 0);
    expect([z.amount0Min, z.amount1Min]).toEqual([z.amount0, z.amount1]);
  });
  test("mint: liquidity from amounts, the maximums cover the amounts, and burning gives back no more", () => {
    const m = mintAmounts(pool, -887220, 887220, 1_000_000_000n, 200n * 10n ** 18n, 100);
    expect(m.liquidity).toBeGreaterThan(0n);
    expect(m.amount0).toBeLessThanOrEqual(1_000_000_000n);
    expect(m.amount1).toBeLessThanOrEqual(200n * 10n ** 18n);
    expect(m.amount0Max).toBeGreaterThanOrEqual(m.amount0);
    expect(m.amount1Max).toBeGreaterThanOrEqual(m.amount1);
    const b = burnAmounts(pool, -887220, 887220, m.liquidity, 0);
    expect(b.amount0).toBeLessThanOrEqual(m.amount0);
    expect(b.amount1).toBeLessThanOrEqual(m.amount1);
  });
  test("slippage outside 0..10000 bps is refused", () => {
    expect(() => burnAmounts(pool, -887220, 887220, 1n, 10_001)).toThrow(RangeError);
  });
});
