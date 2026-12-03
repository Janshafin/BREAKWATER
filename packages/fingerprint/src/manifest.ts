/**
 * `breakwater.manifest` ENS text record (docs/interfaces.md §3.5):
 *
 *   bw1:0x<swapHash>:0x<tripHash>:0x<specHash>
 *
 * Exactly 204 ASCII characters, lowercase hex only. ':' sits at offsets 3, 70 and 137, and '0x'
 * at offsets 4, 71 and 138. Any deviation means "no manifest" (fail-frozen): `parseManifest`
 * returns null. Callers compare the decoded hashes, never the strings.
 */
import type { Hex, ParsedManifest } from "./types.ts";

const BYTES32_RE = /^0x[0-9a-f]{64}$/;
const MANIFEST_RE = /^bw1:0x([0-9a-f]{64}):0x([0-9a-f]{64}):0x([0-9a-f]{64})$/;
const LENGTH = 204;

function check(h: unknown, name: string): Hex {
  if (typeof h !== "string" || !BYTES32_RE.test(h)) {
    throw new Error(`formatManifest: ${name} must be a lowercase 0x-prefixed bytes32, got ${JSON.stringify(h)}`);
  }
  return h as Hex;
}

/** Formats the manifest. Inputs must already be lowercase 0x bytes32 (no normalisation is done). */
export function formatManifest(swapHash: Hex, tripHash: Hex, specHash: Hex): string {
  const s = `bw1:${check(swapHash, "swapHash")}:${check(tripHash, "tripHash")}:${check(specHash, "specHash")}`;
  if (s.length !== LENGTH) throw new Error(`formatManifest: internal length ${s.length} != ${LENGTH}`);
  return s;
}

/** Parses a manifest; returns null on any deviation from §3.5. */
export function parseManifest(s: unknown): ParsedManifest | null {
  if (typeof s !== "string" || s.length !== LENGTH) return null;
  const m = MANIFEST_RE.exec(s);
  if (m === null) return null;
  return { swapHash: `0x${m[1] as string}`, tripHash: `0x${m[2] as string}`, specHash: `0x${m[3] as string}` };
}
