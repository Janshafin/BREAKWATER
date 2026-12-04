/**
 * `breakwater.fields` canonical JSON (docs/interfaces.md §6) and the JSON-schema validators
 * for `schemas/fields.schema.json` and `schemas/policy.schema.json`.
 *
 * Canonical form: keys sorted recursively by code point, no insignificant whitespace (the
 * `JSON.stringify` of the key-sorted value). A record is accepted only if
 * `raw === canonicalize(JSON.parse(raw))` byte for byte, it is schema-valid, and every hash
 * recomputes and matches the manifest.
 */
import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import fieldsSchema from "../schemas/fields.schema.json" with { type: "json" };
import policySchema from "../schemas/policy.schema.json" with { type: "json" };
import { ADMIN_OWNABLE, FIELD_KEYS, FIELDS, isFieldPresent, type FieldKey } from "./fields.ts";
import { computeExpected, fieldHash, parseSpec, specHash, swapHash, tripHash, ZERO_ADDRESS, ZERO_HASH } from "./encode.ts";
import { parseManifest } from "./manifest.ts";
import { checkCF4, validateSpec } from "./validate.ts";
import type { Address, FieldEntry, FieldsRecord, Hex, Raw, Spec, SpecJson, Uint } from "./types.ts";

// ------------------------------------------------------------------ canonicalize

/** Compares two strings by Unicode code point (not UTF-16 code unit, which is what `.sort()` uses). */
export function compareCodePoints(a: string, b: string): number {
  const ai = a[Symbol.iterator]();
  const bi = b[Symbol.iterator]();
  for (;;) {
    const x = ai.next();
    const y = bi.next();
    if (x.done === true) return y.done === true ? 0 : -1;
    if (y.done === true) return 1;
    const cx = x.value.codePointAt(0) as number;
    const cy = y.value.codePointAt(0) as number;
    if (cx !== cy) return cx < cy ? -1 : 1;
  }
}

function isPlainObject(v: object): boolean {
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

function ser(v: unknown, path: string): string {
  if (v === null) return "null";
  switch (typeof v) {
    case "boolean":
      return v ? "true" : "false";
    case "number":
      if (!Number.isFinite(v)) throw new TypeError(`canonicalize: ${path}: non-finite number`);
      return JSON.stringify(v);
    case "string":
      return JSON.stringify(v);
    case "object": {
      if (Array.isArray(v)) {
        const parts: string[] = [];
        for (let i = 0; i < v.length; i++) parts.push(ser(v[i], `${path}[${i}]`));
        return `[${parts.join(",")}]`;
      }
      if (!isPlainObject(v)) throw new TypeError(`canonicalize: ${path}: not a plain object`);
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o).sort(compareCodePoints);
      return `{${keys.map((k) => `${JSON.stringify(k)}:${ser(o[k], `${path}.${k}`)}`).join(",")}}`;
    }
    default:
      throw new TypeError(`canonicalize: ${path}: unsupported ${typeof v} value`);
  }
}

/**
 * Canonical JSON text: object keys sorted recursively by code point, no whitespace. Serialises
 * directly to a string, so a "__proto__" key from JSON.parse is preserved. Throws on undefined,
 * bigint, functions, symbols, non-finite numbers and non-plain objects.
 */
export function canonicalize(value: unknown): string {
  return ser(value, "$");
}

// ------------------------------------------------------------------ schema validators

// strict mode on, except strictRequired: the masked-field rule `then: { not: { required: ["raw"] } }` names a
// property defined in the enclosing schema, which strictRequired cannot see.
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
const fieldsValidator: ValidateFunction = ajv.compile(fieldsSchema);
const policyValidator: ValidateFunction = ajv.compile(policySchema);

export interface SchemaError {
  instancePath: string;
  keyword: string;
  message: string;
}

function toErrors(errs: readonly ErrorObject[] | null | undefined): SchemaError[] {
  return (errs ?? []).map((e) => ({ instancePath: e.instancePath, keyword: e.keyword, message: e.message ?? "" }));
}

/** Validates a parsed value against schemas/fields.schema.json; returns [] when valid. */
export function validateFieldsSchema(value: unknown): SchemaError[] {
  return fieldsValidator(value) ? [] : toErrors(fieldsValidator.errors);
}

/** Validates a parsed value against schemas/policy.schema.json; returns [] when valid. */
export function validatePolicySchema(value: unknown): SchemaError[] {
  return policyValidator(value) ? [] : toErrors(policyValidator.errors);
}

// ------------------------------------------------------------------ building a record

/** Recursively converts bigints to decimal strings (the JSON wire form). */
function jsonify(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(jsonify);
  if (v !== null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = jsonify(x);
    return out;
  }
  return v;
}

/** The spec in JSON wire form (validated; integers as decimal strings). */
export function toSpecJson(spec: Spec): SpecJson {
  return jsonify(parseSpec(spec)) as SpecJson;
}

export interface FieldsRecordInput {
  spec: Spec;
  raw: Raw;
  /** Zero address before deployment. */
  hook?: Address;
  /** bytes32(0) before pool initialisation. */
  poolId?: Hex;
  policyHints?: { note: string; relevantTriggers: string[] };
}

/**
 * Builds a `breakwater.fields` record from a spec and raw values. Masked fields get
 * `{hash: 0x0…0, masked: true}` and no `raw`; present fields carry their raw value.
 * Raw values of masked fields are dropped, and so is the `raw.f1` key that ADMIN_OWNABLE does not select.
 */
export function buildFieldsRecord(input: FieldsRecordInput): FieldsRecord {
  const spec = toSpecJson(input.spec);
  const exp = computeExpected(spec, input.raw);
  const mask = Number(spec.fieldMask);
  const fields = {} as Record<FieldKey, FieldEntry>;
  for (const key of FIELD_KEYS) {
    const info = FIELDS[key];
    const hash = (info.tier === "swap" ? exp.fh : exp.th)[info.index] as Hex;
    let raw = jsonify(input.raw[info.rawKey]) as Record<string, unknown>;
    if (key === "F1") {
      // §5: only the key ADMIN_OWNABLE selects is read, so only that key is published.
      const k = (mask & ADMIN_OWNABLE) !== 0 ? "owner" : "admins";
      raw = { [k]: raw[k] };
    }
    fields[key] = isFieldPresent(key, mask)
      ? { hash, label: info.label, masked: false, raw, tier: info.tier }
      : { hash: ZERO_HASH, label: info.label, masked: true, tier: info.tier };
  }
  return {
    chainId: spec.chainId,
    fields,
    format: "breakwater.fields/1",
    fpVersion: "2",
    hashes: { specHash: exp.specHash, swapHash: exp.swapHash, tripHash: exp.tripHash },
    hook: input.hook ?? ZERO_ADDRESS,
    policyHints: input.policyHints ?? { note: "", relevantTriggers: [] },
    poolId: input.poolId ?? ZERO_HASH,
    spec,
    token: spec.token,
  };
}

/** Canonical JSON text of a record, ready to publish. Throws if the record is schema-invalid. */
export function canonicalFieldsJson(record: FieldsRecord): string {
  const errs = validateFieldsSchema(JSON.parse(JSON.stringify(record)));
  if (errs.length > 0) {
    throw new Error(`canonicalFieldsJson: schema-invalid record: ${errs.map((e) => `${e.instancePath} ${e.message}`).join("; ")}`);
  }
  return canonicalize(record);
}

// ------------------------------------------------------------------ verification

export interface VerifyOptions {
  /** If given, the record's token must equal it. */
  token?: Address;
  /** If given, the record's chainId must equal it. */
  chainId?: Uint;
  /** If given, the record's hook must equal it. */
  hook?: Address;
  /** If given, the record's poolId must equal it. */
  poolId?: Hex;
}

export interface VerifyResult {
  ok: boolean;
  /** Human-readable reasons, each prefixed with where it was found ("canonical:", "schema:", "fields.F2.hash:", ...). */
  mismatches: string[];
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Verifies a `breakwater.fields` text record against a `breakwater.manifest` text record (§6).
 *
 * Rejects if: the text is not valid JSON; `raw !== canonicalize(JSON.parse(raw))`, which also
 * catches duplicate keys and whitespace; the record is schema-invalid, which also catches unknown
 * keys; `token !== spec.token`; a `masked` flag disagrees with `spec.fieldMask`; the consistency
 * rule C-F4 fails (raw.f4.tokenCodehash != spec.pinnedCodehashes[0], or the U1/U2/U4 beacon,
 * proxyAdmin or timelock != spec.aux); any field hash, specHash, swapHash or tripHash fails to
 * recompute; the manifest is malformed; or the record's hashes differ from the manifest's.
 * Also rejects: top-level `chainId` or `fpVersion` != the hashed `spec` values (the top-level copies
 * are not covered by any hash), and any spec validity rule V1–V14 failure (`validateSpec`).
 *
 * Callers MUST still compare `hashes.specHash` with the live `hook.specHash()` and pass the expected
 * `chainId`/`hook`/`poolId` in `opts`: `hook` and `poolId` are not bound by any hash.
 */
export function verifyFields(raw: string, manifest: string, opts: VerifyOptions = {}): VerifyResult {
  const mismatches: string[] = [];
  const done = (): VerifyResult => ({ ok: mismatches.length === 0, mismatches });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    mismatches.push(`json: ${errMsg(e)}`);
    return done();
  }
  let canon: string | null = null;
  try {
    canon = canonicalize(parsed);
  } catch (e) {
    mismatches.push(`canonical: ${errMsg(e)}`);
  }
  if (canon !== null && canon !== raw) mismatches.push("canonical: record is not byte-identical to its canonical form");

  const schemaErrs = validateFieldsSchema(parsed);
  if (schemaErrs.length > 0) {
    for (const e of schemaErrs) mismatches.push(`schema: ${e.instancePath || "/"} ${e.keyword}: ${e.message}`);
    return done();
  }
  const rec = parsed as FieldsRecord;

  const m = parseManifest(manifest);
  if (m === null) mismatches.push("manifest: not a valid bw1 manifest (§3.5)");

  if (rec.token !== rec.spec.token) mismatches.push(`token: ${rec.token} != spec.token ${rec.spec.token}`);
  if (rec.chainId !== rec.spec.chainId) mismatches.push(`chainId: ${rec.chainId} != spec.chainId ${rec.spec.chainId}`);
  if (rec.fpVersion !== rec.spec.fpVersion) mismatches.push(`fpVersion: ${rec.fpVersion} != spec.fpVersion ${rec.spec.fpVersion}`);

  if (opts.token !== undefined && rec.token !== opts.token) mismatches.push(`opts.token: record ${rec.token} != expected ${opts.token}`);
  if (opts.chainId !== undefined && rec.spec.chainId !== String(opts.chainId)) {
    mismatches.push(`opts.chainId: spec.chainId ${rec.spec.chainId} != expected ${String(opts.chainId)}`);
  }
  if (opts.hook !== undefined && rec.hook !== opts.hook) mismatches.push(`opts.hook: record ${rec.hook} != expected ${opts.hook}`);
  if (opts.poolId !== undefined && rec.poolId !== opts.poolId) mismatches.push(`opts.poolId: record ${rec.poolId} != expected ${opts.poolId}`);

  // Recompute every hash from spec + raw.
  let specOk = true;
  let mask = 0;
  try {
    mask = Number(parseSpec(rec.spec).fieldMask);
  } catch (e) {
    specOk = false;
    mismatches.push(`spec: ${errMsg(e)}`);
  }
  if (specOk) {
    for (const r of validateSpec(rec.spec)) mismatches.push(`spec: validity rule ${r} fails (docs/interfaces.md §2)`);
    const rawIn: Record<string, unknown> = {};
    for (const key of FIELD_KEYS) {
      const entry = rec.fields[key];
      if (entry.raw !== undefined) rawIn[FIELDS[key].rawKey] = entry.raw;
    }
    const fh: Hex[] = [];
    const th: Hex[] = [];
    let fieldsOk = true;
    for (const key of FIELD_KEYS) {
      const info = FIELDS[key];
      const entry = rec.fields[key];
      const present = isFieldPresent(key, mask);
      if (entry.masked === present) {
        mismatches.push(`fields.${key}.masked: ${String(entry.masked)} but spec.fieldMask ${present ? "enables" : "masks"} the field`);
      }
      let h: Hex;
      try {
        h = fieldHash(key, rec.spec, rawIn as Raw);
      } catch (e) {
        fieldsOk = false;
        mismatches.push(`fields.${key}.raw: ${errMsg(e)}`);
        continue;
      }
      if (h !== entry.hash) mismatches.push(`fields.${key}.hash: stated ${entry.hash}, recomputed ${h}`);
      (info.tier === "swap" ? fh : th)[info.index] = h;
    }
    // Consistency rule C-F4 (§5): enforced here, never by the encoders.
    for (const v of checkCF4(rec.spec, rawIn as Raw)) mismatches.push(`C-F4: ${v}`);
    try {
      const sp = specHash(rec.spec);
      if (sp !== rec.hashes.specHash) mismatches.push(`hashes.specHash: stated ${rec.hashes.specHash}, recomputed ${sp}`);
    } catch (e) {
      mismatches.push(`hashes.specHash: ${errMsg(e)}`);
    }
    if (fieldsOk) {
      const sw = swapHash(fh, rec.spec.eids);
      const tr = tripHash(th, rec.spec.eids);
      if (sw !== rec.hashes.swapHash) mismatches.push(`hashes.swapHash: stated ${rec.hashes.swapHash}, recomputed ${sw}`);
      if (tr !== rec.hashes.tripHash) mismatches.push(`hashes.tripHash: stated ${rec.hashes.tripHash}, recomputed ${tr}`);
    }
  }

  // The record's hashes must equal the manifest's (compare decoded hashes, not strings).
  if (m !== null) {
    for (const k of ["swapHash", "tripHash", "specHash"] as const) {
      if (rec.hashes[k] !== m[k]) mismatches.push(`manifest.${k}: record ${rec.hashes[k]} != manifest ${m[k]}`);
    }
  }
  return done();
}
