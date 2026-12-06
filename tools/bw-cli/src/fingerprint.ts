/**
 * `bw fingerprint --from-fields <fields.json>`: offline.
 *
 * computeFingerprint reuses @breakwater/fingerprint only; nothing is re-implemented here:
 *  - computeExpected: fh[7], th[3], swapHash, tripHash, specHash and the 204-character manifest;
 *  - buildFieldsRecord + canonicalFieldsJson: the canonical breakwater.fields JSON, self-checked with
 *    verifyFields(fields, manifest);
 *  - validateSpec / isMvpDeployable / checkCF4 (through diagnostics.ts): the warnings.
 *
 * stdout is one line of canonical JSON (keys in code-point order):
 *   {F0..F6, T1..T3, fields, manifest, specHash, swapHash, tripHash}
 * where F0..T3 are labelled by FIELD_KEYS/FIELDS and `fields` is the record's canonical JSON text.
 *
 * Exit 1 only when encoding throws (malformed input). Everything else is a stderr warning with exit 0:
 * a spec that is not MVP-deployable or fails a validity rule, a C-F4 mismatch, a failed self-check,
 * and a schema-invalid record (which is then left out of stdout). `bw publish --dry-run` refuses these.
 */
import {
  buildFieldsRecord,
  canonicalFieldsJson,
  canonicalize,
  computeExpected,
  FIELD_KEYS,
  FIELDS,
  isMvpDeployable,
  parseSpec,
  validateFieldsSchema,
  verifyFields,
  type Expected,
  type FieldsRecordInput,
  type Hex,
  type ParsedSpec,
} from "@breakwater/fingerprint";
import { cf4Reasons, describeError, mvpReasons, safePointer, verifyReason } from "./diagnostics.ts";
import { readFieldsInput } from "./input.ts";
import { EXIT, type Io } from "./io.ts";

export interface Fingerprint {
  /** The validated spec (integers as bigint), for publish's mode and ensNode checks. */
  spec: ParsedSpec;
  expected: Expected;
  /** The canonical breakwater.fields JSON; null when the record is schema-invalid. */
  fields: string | null;
  /** Value-free schema errors, "<pointer> <keyword>" ([] = schema-valid). */
  schemaErrors: string[];
  /** Value-free verifyFields(fields, manifest) mismatches ([] = ok, or fields is null). */
  selfCheck: string[];
  /** isMvpDeployable(spec). */
  mvpDeployable: boolean;
  /** Why the spec is not MVP-deployable ([] exactly when mvpDeployable). */
  notMvp: string[];
  /** Value-free C-F4 mismatches ([] = consistent). */
  cf4: string[];
}

/** Fingerprints a parsed input. Throws EncodingError on a malformed spec or raw. */
export function computeFingerprint(input: FieldsRecordInput): Fingerprint {
  const expected = computeExpected(input.spec, input.raw);
  const record = buildFieldsRecord(input);
  const schemaErrors = [
    ...new Set(
      validateFieldsSchema(JSON.parse(JSON.stringify(record)) as unknown).map(
        (e) => `${safePointer(e.instancePath)} ${/^[A-Za-z]{1,40}$/.test(e.keyword) ? e.keyword : "invalid"}`,
      ),
    ),
  ];
  const fields = schemaErrors.length === 0 ? canonicalFieldsJson(record) : null;
  const selfCheck = fields === null ? [] : [...new Set(verifyFields(fields, expected.manifest).mismatches.map(verifyReason))];
  return {
    spec: parseSpec(input.spec),
    expected,
    fields,
    schemaErrors,
    selfCheck,
    mvpDeployable: isMvpDeployable(input.spec),
    notMvp: mvpReasons(input.spec),
    cf4: cf4Reasons(input.spec, input.raw),
  };
}

export const WARN = {
  notMvp: "bw fingerprint: warning: this spec is not MVP-deployable, so bw publish --dry-run will refuse it:",
  cf4: "bw fingerprint: warning: raw.f4 is inconsistent with the spec (rule C-F4); the hook would revert ControlDrift(F4):",
  schema: "bw fingerprint: warning: the breakwater.fields record is schema-invalid, so it is not printed:",
  selfCheck: "bw fingerprint: warning: self-check failed: verifyFields(fields, manifest) rejects the record:",
} as const;

/** stdout (one line of canonical JSON) and the stderr warning lines. */
export function renderFingerprint(fp: Fingerprint): { out: string; err: string[] } {
  const o: Record<string, string> = {};
  for (const key of FIELD_KEYS) {
    const info = FIELDS[key];
    o[key] = (info.tier === "swap" ? fp.expected.fh : fp.expected.th)[info.index] as Hex;
  }
  o.swapHash = fp.expected.swapHash;
  o.tripHash = fp.expected.tripHash;
  o.specHash = fp.expected.specHash;
  o.manifest = fp.expected.manifest;
  if (fp.fields !== null) o.fields = fp.fields;

  const err: string[] = [];
  const block = (header: string, lines: readonly string[]): void => {
    if (lines.length > 0) err.push(header, ...lines.map((l) => `  - ${l}`));
  };
  block(WARN.notMvp, fp.notMvp);
  block(WARN.cf4, fp.cf4);
  block(WARN.schema, fp.schemaErrors);
  block(WARN.selfCheck, fp.selfCheck);
  return { out: canonicalize(o), err };
}

/** Runs `bw fingerprint` and returns its exit code. */
export function runFingerprint(fromFields: string, io: Io): number {
  const read = readFieldsInput(fromFields);
  if (!read.ok) {
    io.err(`bw fingerprint: ${read.error}`);
    return EXIT.FAIL;
  }
  let fp: Fingerprint;
  try {
    fp = computeFingerprint(read.input);
  } catch (e) {
    io.err(`bw fingerprint: ${describeError(e)}`);
    return EXIT.FAIL;
  }
  const r = renderFingerprint(fp);
  for (const line of r.err) io.err(line);
  io.out(r.out);
  return EXIT.OK;
}
