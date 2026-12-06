/**
 * Action encoding for the v4 PositionManager: the action bytes are the SDK's `Actions` enum values, and every
 * parameter decodes back (with viem, independently of the SDK's ethers coder) to what was asked for.
 */
import { Actions } from "@uniswap/v4-sdk";
import { decodeAbiParameters, decodeFunctionData, toFunctionSelector } from "viem";
import { describe, expect, test } from "vitest";
import { POSITION_MANAGER_ABI, decodeUnlockData, encodeExit, encodeMint, modifyLiquiditiesCalldata } from "../src/encode.ts";
import { KEY, OWNER } from "./helpers.ts";

const exitBase = {
  tokenId: 4242n,
  liquidity: 123_456_789_000n,
  amount0Min: 1000n,
  amount1Min: 2000n,
  currency0: KEY.currency0,
  currency1: KEY.currency1,
  recipient: OWNER,
};

describe("SDK action codes (v4-periphery Actions.sol)", () => {
  test("the enum values the agent relies on", () => {
    expect(Actions.DECREASE_LIQUIDITY).toBe(0x01);
    expect(Actions.MINT_POSITION).toBe(0x02);
    expect(Actions.BURN_POSITION).toBe(0x03);
    expect(Actions.SETTLE_PAIR).toBe(0x0d);
    expect(Actions.TAKE_PAIR).toBe(0x11);
  });
});

describe("encodeExit", () => {
  test("decrease: DECREASE_LIQUIDITY(tokenId, liquidity, min0, min1, '') + TAKE_PAIR(c0, c1, owner)", () => {
    const u = decodeUnlockData(encodeExit({ ...exitBase, mode: "decrease" }));
    expect(u.actions).toEqual([Actions.DECREASE_LIQUIDITY, Actions.TAKE_PAIR]);
    expect(decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], u.params[0] as `0x${string}`)).toEqual([
      4242n,
      123_456_789_000n,
      1000n,
      2000n,
      "0x",
    ]);
    expect(decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], u.params[1] as `0x${string}`)).toEqual([KEY.currency0, KEY.currency1, OWNER]);
  });

  test("burn: BURN_POSITION(tokenId, min0, min1, '') + TAKE_PAIR(c0, c1, owner)", () => {
    const u = decodeUnlockData(encodeExit({ ...exitBase, mode: "burn" }));
    expect(u.actions).toEqual([Actions.BURN_POSITION, Actions.TAKE_PAIR]);
    expect(decodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], u.params[0] as `0x${string}`)).toEqual([4242n, 1000n, 2000n, "0x"]);
  });

  test("large values survive (uint128 max minimums, uint256 token id)", () => {
    const max128 = 2n ** 128n - 1n;
    const u = decodeUnlockData(encodeExit({ ...exitBase, mode: "decrease", tokenId: 2n ** 200n, amount0Min: max128, amount1Min: max128 }));
    const [id, , m0, m1] = decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], u.params[0] as `0x${string}`);
    expect([id, m0, m1]).toEqual([2n ** 200n, max128, max128]);
  });
});

describe("encodeMint", () => {
  test("MINT_POSITION(poolKey, ticks, liquidity, max0, max1, owner, '') + SETTLE_PAIR(c0, c1)", () => {
    const u = decodeUnlockData(encodeMint({ poolKey: KEY, tickLower: -887220, tickUpper: 887220, liquidity: 10n ** 18n, amount0Max: 5n, amount1Max: 6n, owner: OWNER }));
    expect(u.actions).toEqual([Actions.MINT_POSITION, Actions.SETTLE_PAIR]);
    const [key, tl, tu, liq, m0, m1, owner, hookData] = decodeAbiParameters(
      [
        { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] },
        { type: "int24" },
        { type: "int24" },
        { type: "uint256" },
        { type: "uint128" },
        { type: "uint128" },
        { type: "address" },
        { type: "bytes" },
      ],
      u.params[0] as `0x${string}`,
    );
    expect(key).toEqual(KEY);
    expect([tl, tu, liq, m0, m1, owner, hookData]).toEqual([-887220, 887220, 10n ** 18n, 5n, 6n, OWNER, "0x"]);
    expect(decodeAbiParameters([{ type: "address" }, { type: "address" }], u.params[1] as `0x${string}`)).toEqual([KEY.currency0, KEY.currency1]);
  });
});

describe("modifyLiquiditiesCalldata", () => {
  test("selector of modifyLiquidities(bytes,uint256) and a round trip of both arguments", () => {
    const unlock = encodeExit({ ...exitBase, mode: "decrease" });
    const data = modifyLiquiditiesCalldata(unlock, 1_800_000_000n);
    expect(data.slice(0, 10)).toBe(toFunctionSelector("modifyLiquidities(bytes,uint256)"));
    expect(data.slice(0, 10)).toBe("0xdd46508f");
    expect(decodeFunctionData({ abi: POSITION_MANAGER_ABI, data })).toEqual({ functionName: "modifyLiquidities", args: [unlock, 1_800_000_000n] });
  });
});
