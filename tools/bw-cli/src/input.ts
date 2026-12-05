/**
 * Reads the `--from-fields` file: one JSON object `{spec, raw, hook?, poolId?, policyHints?}`
 * (`FieldsRecordInput` of @breakwater/fingerprint).
 *
 * Only the shape is checked here. Every spec and raw value is checked by the encoder, and the
 * policyHints content (note length, trigger names) by the fields schema when publishing.
 * Error messages never contain the file path or any value from the file.
 */
import { readFileSync } from "node:fs";
import type { Address, FieldsRecordInput, Hex, Raw, Spec } from "@breakwater/fingerprint";

export type InputResult = { ok: true; input: FieldsRecordInput } | { ok: false; error: string };

const TOP_KEYS = ["spec", "raw", "hook", "poolId", "policyHints"] as const;
const ADDRESS_RE = /^0x[0-9a-f]{40}$/;
const BYTES32_RE = /^0x[0-9a-f]{64}$/;

const fail = (error: string): InputResult => ({ ok: false, error });

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Parses and shape-checks the text of a `--from-fields` file. */
export function parseFieldsInput(text: string): InputResult {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return fail("input: not valid JSON");
  }
  if (!isObject(v)) return fail("input: expected a JSON object {spec, raw, hook?, poolId?, policyHints?}");
  for (const k of Object.keys(v)) {
    if (!(TOP_KEYS as readonly string[]).includes(k)) return fail("input: unexpected top-level key (allowed: spec, raw, hook, poolId, policyHints)");
  }
  if (!Object.hasOwn(v, "spec")) return fail("input.spec: missing");
  if (!Object.hasOwn(v, "raw")) return fail("input.raw: missing");
  if (!isObject(v.spec)) return fail("input.spec: expected an object");
  if (!isObject(v.raw)) return fail("input.raw: expected an object");

  const input: FieldsRecordInput = { spec: v.spec as unknown as Spec, raw: v.raw as Raw };

  if (Object.hasOwn(v, "hook")) {
    if (typeof v.hook !== "string" || !ADDRESS_RE.test(v.hook)) return fail("input.hook: not a lowercase 0x-prefixed 20-byte address");
    input.hook = v.hook as Address;
  }
  if (Object.hasOwn(v, "poolId")) {
    if (typeof v.poolId !== "string" || !BYTES32_RE.test(v.poolId)) return fail("input.poolId: not a lowercase 0x-prefixed bytes32");
    input.poolId = v.poolId as Hex;
  }
  if (Object.hasOwn(v, "policyHints")) {
    const h = v.policyHints;
    if (!isObject(h)) return fail("input.policyHints: expected an object {note, relevantTriggers}");
    const keys = Object.keys(h);
    if (keys.length !== 2 || !Object.hasOwn(h, "note") || !Object.hasOwn(h, "relevantTriggers")) {
      return fail("input.policyHints: expected exactly the keys note and relevantTriggers");
    }
    if (typeof h.note !== "string") return fail("input.policyHints.note: expected a string");
    const t = h.relevantTriggers;
    if (!Array.isArray(t) || !t.every((x): x is string => typeof x === "string")) {
      return fail("input.policyHints.relevantTriggers: expected an array of strings");
    }
    input.policyHints = { note: h.note, relevantTriggers: [...t] };
  }
  return { ok: true, input };
}

/** Reads and shape-checks a `--from-fields` file. Never throws. */
export function readFieldsInput(path: string): InputResult {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    // Only an errno code such as ENOENT is shown: Node's message would contain the path.
    const suffix = typeof code === "string" && /^[A-Z0-9_]{1,20}$/.test(code) ? ` (${code})` : "";
    return fail(`input: cannot read the --from-fields file${suffix}`);
  }
  return parseFieldsInput(text);
}
