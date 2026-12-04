/**
 * Obviously fake values for MOCK fixtures. Nothing here is a real address, hash or transaction.
 *
 * - addresses:  0x1111…11NN  (19 bytes of 0x11, then byte NN)
 * - hashes:     0xaaaa…aaNN  (31 bytes of 0xaa, then byte NN)
 * - tx hashes:  0xeeee…eeNN  (31 bytes of 0xee, then byte NN)
 *
 * NN is 0–255, written as two lowercase hex digits. `ZERO_HASH` is the one non-fake hash fixtures may use:
 * it is the protocol's "masked" / "none" sentinel (docs/interfaces.md §3, Status pending slot).
 */
import type { Address, Hash } from "viem";

export const FAKE_ADDRESS_RE = /^0x(?:11){19}[0-9a-f]{2}$/;
export const FAKE_HASH_RE = /^0x(?:aa){31}[0-9a-f]{2}$/;
export const FAKE_TX_HASH_RE = /^0x(?:ee){31}[0-9a-f]{2}$/;

/** bytes32(0): the masked-field hash and the empty pending slot. Not fake, but not a real value either. */
export const ZERO_HASH: Hash = `0x${"00".repeat(32)}`;

function lastByte(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 255) throw new RangeError(`fake value index must be an integer 0-255, got ${n}`);
  return n.toString(16).padStart(2, "0");
}

export function fakeAddress(n: number): Address {
  return `0x${"11".repeat(19)}${lastByte(n)}`;
}

export function fakeHash(n: number): Hash {
  return `0x${"aa".repeat(31)}${lastByte(n)}`;
}

export function fakeTxHash(n: number): Hash {
  return `0x${"ee".repeat(31)}${lastByte(n)}`;
}

export const isFakeAddress = (v: unknown): v is Address => typeof v === "string" && FAKE_ADDRESS_RE.test(v);
export const isFakeHash = (v: unknown): v is Hash => typeof v === "string" && FAKE_HASH_RE.test(v);
export const isFakeTxHash = (v: unknown): v is Hash => typeof v === "string" && FAKE_TX_HASH_RE.test(v);
