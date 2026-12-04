import { isAddress, isHash } from "viem";
import { describe, expect, it } from "vitest";
import {
  FAKE_ADDRESS_RE,
  FAKE_HASH_RE,
  FAKE_TX_HASH_RE,
  ZERO_HASH,
  fakeAddress,
  fakeHash,
  fakeTxHash,
  isFakeAddress,
  isFakeHash,
  isFakeTxHash,
} from "../src/fake.ts";

describe("fake values", () => {
  it("produce the documented patterns", () => {
    expect(fakeAddress(1)).toBe("0x1111111111111111111111111111111111111101");
    expect(fakeAddress(0x11)).toBe("0x1111111111111111111111111111111111111111");
    expect(fakeHash(1)).toBe(`0x${"aa".repeat(31)}01`);
    expect(fakeTxHash(1)).toBe(`0x${"ee".repeat(31)}01`);
    expect(fakeHash(255)).toBe(`0x${"aa".repeat(31)}ff`);
  });

  it("are well-formed for viem (length, lowercase hex)", () => {
    for (const n of [0, 1, 15, 16, 255]) {
      expect(isAddress(fakeAddress(n), { strict: false })).toBe(true);
      expect(isHash(fakeHash(n))).toBe(true);
      expect(isHash(fakeTxHash(n))).toBe(true);
    }
  });

  it("are distinct per index and match their own guard only", () => {
    const addrs = new Set(Array.from({ length: 256 }, (_, n) => fakeAddress(n)));
    expect(addrs.size).toBe(256);
    for (const n of [0, 7, 200]) {
      expect(isFakeAddress(fakeAddress(n))).toBe(true);
      expect(isFakeHash(fakeHash(n))).toBe(true);
      expect(isFakeTxHash(fakeTxHash(n))).toBe(true);
      expect(isFakeHash(fakeTxHash(n))).toBe(false);
      expect(isFakeTxHash(fakeHash(n))).toBe(false);
      expect(isFakeAddress(fakeHash(n))).toBe(false);
    }
  });

  it("reject out-of-range or non-integer indices", () => {
    for (const bad of [-1, 256, 1.5, Number.NaN]) {
      expect(() => fakeAddress(bad)).toThrow(RangeError);
      expect(() => fakeHash(bad)).toThrow(RangeError);
      expect(() => fakeTxHash(bad)).toThrow(RangeError);
    }
  });

  it("guards reject real-looking, uppercase, wrong-length and non-string values", () => {
    expect(isFakeAddress("0xb458d6a3a77919449d03e7a6903c26827c1ec43f")).toBe(false); // Sepolia RootRegistry (§9)
    expect(isFakeAddress("0x11111111111111111111111111111111111111AB")).toBe(false);
    expect(isFakeAddress("0x111111111111111111111111111111111111111")).toBe(false);
    expect(isFakeHash(ZERO_HASH)).toBe(false);
    expect(isFakeHash(42)).toBe(false);
    expect(FAKE_ADDRESS_RE.test(`0x${"11".repeat(20)}00`)).toBe(false);
    expect(FAKE_HASH_RE.test(`0x${"aa".repeat(32)}`)).toBe(true); // NN = aa is allowed
    expect(FAKE_TX_HASH_RE.test(`0x${"ee".repeat(30)}0001`)).toBe(false);
  });

  it("ZERO_HASH is bytes32(0)", () => {
    expect(ZERO_HASH).toBe(`0x${"0".repeat(64)}`);
  });
});
