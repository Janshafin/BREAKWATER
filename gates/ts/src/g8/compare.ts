/**
 * G8 comparison helpers (spike/gate code, NOT production): byte equality of the TS and Solidity hash sets, and
 * the "which hashes moved" diff used for the mutation checks.
 */
import type { Hex } from "../../../../packages/fingerprint/src/index.ts";

export const HASH_KEYS = [
  "fh0",
  "fh1",
  "fh2",
  "fh3",
  "fh4",
  "fh5",
  "fh6",
  "th1",
  "th2",
  "th3",
  "swapHash",
  "tripHash",
  "specHash",
] as const;
export type HashKey = (typeof HASH_KEYS)[number];
export type HashSet = Record<HashKey, Hex>;

const BYTES32 = /^0x[0-9a-f]{64}$/;

export class CompareError extends Error {
  override name = "CompareError";
}

function b32(v: unknown, path: string): Hex {
  if (typeof v !== "string") throw new CompareError(`${path}: not a string`);
  const l = v.toLowerCase();
  if (!BYTES32.test(l)) throw new CompareError(`${path}: not a bytes32: ${JSON.stringify(v)}`);
  return l as Hex;
}

/** Builds a HashSet from fh0..fh6, th1..th3 and the three top-level hashes (lowercased, validated). */
export function toHashSet(fh: readonly string[], th: readonly string[], swapHash: string, tripHash: string, specHash: string): HashSet {
  if (fh.length !== 7) throw new CompareError(`fh: expected 7 hashes, got ${fh.length}`);
  if (th.length !== 3) throw new CompareError(`th: expected 3 hashes, got ${th.length}`);
  return {
    fh0: b32(fh[0], "fh0"),
    fh1: b32(fh[1], "fh1"),
    fh2: b32(fh[2], "fh2"),
    fh3: b32(fh[3], "fh3"),
    fh4: b32(fh[4], "fh4"),
    fh5: b32(fh[5], "fh5"),
    fh6: b32(fh[6], "fh6"),
    th1: b32(th[0], "th1"),
    th2: b32(th[1], "th2"),
    th3: b32(th[2], "th3"),
    swapHash: b32(swapHash, "swapHash"),
    tripHash: b32(tripHash, "tripHash"),
    specHash: b32(specHash, "specHash"),
  };
}

export interface CompareRow {
  key: HashKey;
  ts: Hex;
  sol: Hex;
  equal: boolean;
}

/** Row-by-row byte equality of two hash sets (both already lowercase, so string equality is byte equality). */
export function compareHashSets(ts: HashSet, sol: HashSet): { rows: CompareRow[]; allEqual: boolean } {
  const rows = HASH_KEYS.map((key) => ({ key, ts: ts[key], sol: sol[key], equal: ts[key] === sol[key] }));
  return { rows, allEqual: rows.every((r) => r.equal) };
}

/** The keys whose value differs between `before` and `after`, in HASH_KEYS order. */
export function changedKeys(before: HashSet, after: HashSet): HashKey[] {
  return HASH_KEYS.filter((k) => before[k] !== after[k]);
}

export interface MutationCheck {
  expected: HashKey[];
  tsChanged: HashKey[];
  solChanged: HashKey[];
  pass: boolean;
  reasons: string[];
}

/**
 * A mutation passes iff the TS side and the Solidity side changed EXACTLY the expected keys (same set on both
 * sides), and the post-mutation hash sets are byte-equal across languages.
 */
export function checkMutation(
  expected: readonly HashKey[],
  tsBefore: HashSet,
  tsAfter: HashSet,
  solBefore: HashSet,
  solAfter: HashSet,
): MutationCheck {
  const exp = HASH_KEYS.filter((k) => expected.includes(k));
  const tsChanged = changedKeys(tsBefore, tsAfter);
  const solChanged = changedKeys(solBefore, solAfter);
  const reasons: string[] = [];
  const same = (a: readonly HashKey[], b: readonly HashKey[]): boolean => a.length === b.length && a.every((k, i) => k === b[i]);
  if (!same(tsChanged, exp)) reasons.push(`TS changed [${tsChanged.join(",")}] != expected [${exp.join(",")}]`);
  if (!same(solChanged, exp)) reasons.push(`Solidity changed [${solChanged.join(",")}] != expected [${exp.join(",")}]`);
  if (!compareHashSets(tsAfter, solAfter).allEqual) reasons.push("post-mutation TS and Solidity hashes differ");
  return { expected: exp, tsChanged, solChanged, pass: reasons.length === 0, reasons };
}

/** Same members regardless of order and hex case. */
export function sameAddressSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const norm = (x: readonly string[]): string[] => x.map((s) => s.toLowerCase()).sort();
  const na = norm(a);
  const nb = norm(b);
  return na.every((v, i) => v === nb[i]);
}

/** Same members in the same order (hex case ignored). */
export function sameAddressList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v.toLowerCase() === (b[i] as string).toLowerCase());
}
