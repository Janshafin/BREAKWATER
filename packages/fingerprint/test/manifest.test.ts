import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MANIFEST_LENGTH } from "../src/fields.ts";
import { formatManifest, parseManifest } from "../src/manifest.ts";
import type { Hex, VectorsFile } from "../src/types.ts";

const V = JSON.parse(readFileSync(new URL("../vectors.json", import.meta.url), "utf8")) as VectorsFile;
const good = V.cases[1]?.expected.manifest as string; // case 2

/** Replaces the character(s) at `at` with `s`. */
const splice = (str: string, at: number, s: string, len = s.length): string => str.slice(0, at) + s + str.slice(at + len);
/** Uppercases the first a-f letter at or after `from`. */
const upperFirstLetter = (str: string, from: number): string => {
  const i = str.slice(from).search(/[a-f]/) + from;
  return splice(str, i, (str[i] as string).toUpperCase());
};

describe("formatManifest / parseManifest round trip", () => {
  it.each(V.cases.map((c) => [c.name, c] as const))("%s", (_n, c) => {
    const { swapHash, tripHash, specHash } = c.expected;
    const m = formatManifest(swapHash, tripHash, specHash);
    expect(m).toBe(c.expected.manifest);
    expect(m).toHaveLength(MANIFEST_LENGTH);
    expect(parseManifest(m)).toEqual({ swapHash, tripHash, specHash });
  });

  it("puts ':' at offsets 3, 70, 137 and '0x' at 4, 71, 138, all lowercase", () => {
    expect(good.slice(0, 3)).toBe("bw1");
    for (const i of [3, 70, 137]) expect(good[i]).toBe(":");
    for (const i of [4, 71, 138]) expect(good.slice(i, i + 2)).toBe("0x");
    expect(good).toBe(good.toLowerCase());
  });

  it("formatManifest rejects non-canonical hash inputs instead of normalising them", () => {
    const h = V.cases[1]?.expected.swapHash as Hex;
    expect(() => formatManifest(h.toUpperCase().replace("0X", "0x") as Hex, h, h)).toThrow();
    expect(() => formatManifest(h.slice(2) as Hex, h, h)).toThrow();
    expect(() => formatManifest(`${h}00` as Hex, h, h)).toThrow();
    expect(() => formatManifest(h, h.slice(0, 65) as Hex, h)).toThrow();
  });
});

describe("parseManifest returns null on any deviation (fail-frozen)", () => {
  it("accepts the unmodified manifest", () => {
    expect(parseManifest(good)).not.toBeNull();
  });

  it.each([
    ["203 chars (last hex digit dropped)", good.slice(0, 203)],
    ["205 chars (extra hex digit)", `${good}0`],
    ["205 chars (trailing newline)", `${good}\n`],
    ["205 chars (leading space)", ` ${good}`],
    ["trailing space", `${good} `],
    ["one uppercase hex letter in swapHash", upperFirstLetter(good, 6)],
    ["one uppercase hex letter in tripHash", upperFirstLetter(good, 73)],
    ["all-uppercase hex in specHash", good.slice(0, 140) + good.slice(140).toUpperCase().replace(/[^0-9A-F]/g, "A")],
    ["uppercase prefix BW1", splice(good, 0, "BW1")],
    ["wrong prefix bw2", splice(good, 0, "bw2")],
    ["wrong prefix bw0", splice(good, 0, "bw0")],
    ["wrong separator at 3", splice(good, 3, ";")],
    ["wrong separator at 70", splice(good, 70, "-")],
    ["wrong separator at 137", splice(good, 137, "|")],
    ["missing 0x at 4 (replaced by digits)", splice(good, 4, "00")],
    ["missing 0x at 71 (replaced by digits)", splice(good, 71, "00")],
    ["missing 0x at 138 (replaced by digits)", splice(good, 138, "00")],
    ["uppercase 0X at 71", splice(good, 71, "0X")],
    ["non-hex char g", splice(good, 100, "g")],
    ["non-hex char z in specHash", splice(good, 203, "z")],
    ["non-ASCII char", splice(good, 50, "é")],
    ["separators shifted (66-char hash + 62-char hash)", `bw1:0x${"a".repeat(65)}:0x${"b".repeat(63)}:0x${"c".repeat(64)}`],
    ["empty string", ""],
  ])("rejects %s", (_label, s) => {
    expect(parseManifest(s)).toBeNull();
  });

  it("rejects non-string inputs", () => {
    for (const v of [null, undefined, 204, {}, [good], Buffer.from(good)]) expect(parseManifest(v)).toBeNull();
  });

  it("the malformed fixtures really are the length they claim", () => {
    expect(good.slice(0, 203)).toHaveLength(203);
    expect(`${good}0`).toHaveLength(205);
    expect(splice(good, 3, ";")).toHaveLength(204);
    expect(splice(good, 71, "00")).toHaveLength(204);
  });
});

describe("P21 / reviewer S finding S-8: a zero hash makes the manifest malformed", () => {
  const Z = "0".repeat(64);
  const h = (V.cases[1]?.expected.swapHash as string).slice(2);
  const mk = (a: string, b: string, c: string): string => `bw1:0x${a}:0x${b}:0x${c}`;

  it.each([
    ["zero swapHash", mk(Z, h, h)],
    ["zero tripHash", mk(h, Z, h)],
    ["zero specHash", mk(h, h, Z)],
    ["all three zero", mk(Z, Z, Z)],
  ])("parseManifest rejects %s", (_label, s) => {
    expect(s).toHaveLength(MANIFEST_LENGTH);
    expect(parseManifest(s)).toBeNull();
  });

  it("positive control: one non-zero digit in the 'zero' hash is accepted", () => {
    const nearZero = `${"0".repeat(63)}1`;
    expect(parseManifest(mk(nearZero, h, h))).toEqual({ swapHash: `0x${nearZero}`, tripHash: `0x${h}`, specHash: `0x${h}` });
  });

  it("formatManifest refuses to produce a manifest with a zero hash", () => {
    const zero = `0x${Z}` as Hex;
    const good = `0x${h}` as Hex;
    expect(() => formatManifest(zero, good, good)).toThrow(/must not be zero/);
    expect(() => formatManifest(good, zero, good)).toThrow(/must not be zero/);
    expect(() => formatManifest(good, good, zero)).toThrow(/must not be zero/);
  });

  it("no golden vector carries a zero hash, so the vectors are unaffected", () => {
    for (const c of V.cases) {
      for (const k of ["swapHash", "tripHash", "specHash"] as const) expect(c.expected[k]).not.toBe(`0x${Z}`);
    }
  });
});
