/**
 * Diagnostics: turns encoder errors and spec checks into messages that name WHERE the problem is
 * (a path such as `spec.token` or `raw.f1.admins[0]`) and WHAT kind it is, but never echo a value.
 *
 * The encoder's own messages quote the offending value (`JSON.stringify(v)`), and an input file can
 * hold a key pasted into the wrong place. So a message is rebuilt from fixed text: a path whose
 * segments are all known key names (an unknown segment, which could itself be a secret, is cut off)
 * and a reason from a fixed table. Anything unrecognised becomes "invalid value".
 */
import {
  checkCF4,
  EncodingError,
  F4_CLASS_PARAMS,
  FIELD_KEYS,
  FIELD_MASK_ALL,
  FIELD_MASK_MVP,
  HAS_CUSTODY,
  HAS_OAPP,
  HAS_SAFE,
  parseSpec,
  SPEC_KEYS,
  U0,
  validateSpec,
  type Raw,
  type Spec,
} from "@breakwater/fingerprint";

/** Every key name that may appear in a path. Values are never key names here. */
const KNOWN_SEGMENTS: ReadonlySet<string> = new Set<string>([
  // roots
  "input", "spec", "raw", "fh", "th", "swapHash", "tripHash",
  // input file
  "hook", "poolId", "policyHints", "note", "relevantTriggers",
  // spec (§4)
  ...SPEC_KEYS,
  // raw (§5)
  "f0", "f1", "f2", "f3", "f4", "f5", "f6", "t1", "t2", "t3",
  "epoch", "owner", "admins", "minters",
  "singletonCodehash", "owners", "threshold", "modules", "guard", "fallbackHandler", "moduleGuard",
  "tokenCodehash", ...F4_CLASS_PARAMS.flat().map(([k]) => k),
  "delegate", "recvLib", "isDefault", "timeoutLib", "expiry",
  "sendLib", "sendUln", "recvUln", "executorCfg", "peer",
]);

const HEAD = /^[A-Za-z][A-Za-z0-9]*/;
const SEGMENT = /^(?:\.([A-Za-z0-9_]+)|\[(\d{1,6})\])/;

/** The longest prefix of `p` made only of known key names and array indices; "input" if none. */
export function safePath(p: string): string {
  const head = HEAD.exec(p);
  if (head === null || !KNOWN_SEGMENTS.has(head[0])) return "input";
  let out = head[0];
  let rest = p.slice(out.length);
  while (rest.length > 0) {
    const m = SEGMENT.exec(rest);
    if (m === null) break;
    if (m[1] !== undefined) {
      if (!KNOWN_SEGMENTS.has(m[1])) break;
      out += `.${m[1]}`;
    } else {
      out += `[${m[2] as string}]`;
    }
    rest = rest.slice(m[0].length);
  }
  return out;
}

/** Encoder message tails (after "<path>: ") and the value-free text each becomes. */
const REASONS: readonly (readonly [RegExp, (m: RegExpExecArray) => string])[] = [
  [/^not a canonical decimal string/, () => "not a canonical decimal string (digits only, no sign, no leading zeros)"],
  [/^expected decimal string or bigint, got ([a-z]+)$/, (m) => `expected a decimal string, got a ${m[1] as string}`],
  [/^-?\d+ out of range for (uint\d+)$/, (m) => `out of range for ${m[1] as string}`],
  [/^not a lowercase 0x-prefixed 20-byte address/, () => "not a lowercase 0x-prefixed 20-byte address"],
  [/^not a lowercase 0x-prefixed bytes32/, () => "not a lowercase 0x-prefixed bytes32"],
  [/^not lowercase 0x-prefixed even-length hex bytes/, () => "not lowercase 0x-prefixed even-length hex bytes"],
  [/^expected boolean, got ([a-z]+)$/, (m) => `expected a boolean, got a ${m[1] as string}`],
  [/^expected array$/, () => "expected an array"],
  [/^expected object$/, () => "expected an object"],
  [/^missing$/, () => "missing"],
  [/^unexpected key$/, () => "unexpected key"],
  [/^expected exactly \d+ elements, got \d+$/, (m) => m[0]],
  [/^length \d+ is not parallel to spec\.eids \(length \d+\)$/, (m) => m[0]],
  [/^required because the field is present under spec\.fieldMask$/, (m) => m[0]],
  [/^\d+ has no F4 encoding \(U0\.\.U4 only\)$/, () => "has no F4 encoding (U0..U4 only)"],
  [/^expected \d+ hashes, got \d+$/, (m) => m[0]],
];

/** A value-free, one-line description of an error thrown while fingerprinting. */
export function describeError(e: unknown): string {
  if (!(e instanceof EncodingError)) {
    const name = e instanceof Error && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : "unknown";
    return `internal error (${name})`;
  }
  const msg = e.message;
  const i = msg.indexOf(": ");
  if (i < 0) return "input: invalid value";
  const path = safePath(msg.slice(0, i));
  const tail = msg.slice(i + 2);
  for (const [re, render] of REASONS) {
    const m = re.exec(tail);
    if (m !== null) return `${path}: ${render(m)}`;
  }
  return `${path}: invalid value`;
}

const NON_MVP_FLAGS: readonly (readonly [number, string])[] = [
  [HAS_SAFE, "HAS_SAFE"],
  [HAS_OAPP, "HAS_OAPP"],
  [HAS_CUSTODY, "HAS_CUSTODY"],
];

/**
 * Why `spec` is not MVP-deployable ([] exactly when `isMvpDeployable(spec)` is true): every failing
 * validity rule V1–V14, then each Plan v3 MVP condition that fails. Throws EncodingError if malformed.
 */
export function mvpReasons(spec: Spec): string[] {
  const out = validateSpec(spec).map((r) => `validity rule ${r} fails (docs/interfaces.md §2)`);
  const s = parseSpec(spec);
  const mask = Number(s.fieldMask);
  const outside = mask & ~FIELD_MASK_MVP;
  if (outside !== 0) {
    const names = NON_MVP_FLAGS.filter(([bit]) => (outside & bit) !== 0).map(([, n]) => n);
    if ((outside & ~FIELD_MASK_ALL) !== 0) names.push("undefined bits");
    out.push(`fieldMask has bits outside the MVP set (HAS_EPOCH, ADMIN_OWNABLE, HAS_MINTERS): ${names.join(", ")}`);
  }
  if (s.upgradeClass !== BigInt(U0)) out.push("upgradeClass is not U0");
  if (s.maxDropTicks !== 0n) out.push("maxDropTicks is not 0");
  if (s.bandWindow !== 0n) out.push("bandWindow is not 0");
  if (s.baseFeePips !== 3000n) out.push("baseFeePips is not 3000");
  if (s.reopenFeeStartPips !== 0n) out.push("reopenFeeStartPips is not 0");
  if (s.reopenDecaySecs !== 0n) out.push("reopenDecaySecs is not 0");
  return out;
}

/** Extra segment names of a breakwater.fields record (§6), for schema error pointers. */
const RECORD_SEGMENTS: ReadonlySet<string> = new Set<string>([
  ...KNOWN_SEGMENTS,
  ...FIELD_KEYS,
  "fields", "hashes", "specHash", "format", "fpVersion", "chainId", "token", "hash", "label", "masked", "tier",
]);

/** A JSON pointer (ajv instancePath) cut at its first segment that is neither a known record key nor an index. */
export function safePointer(p: string): string {
  const out: string[] = [];
  for (const seg of p.split("/").slice(1)) {
    if (!/^\d{1,6}$/.test(seg) && !RECORD_SEGMENTS.has(seg)) break;
    out.push(seg);
  }
  return `/${out.join("/")}`;
}

const VERIFY_TAG =
  /^(json|canonical|schema|manifest(\.(swapHash|tripHash|specHash))?|token|chainId|fpVersion|spec|C-F4|hashes\.(specHash|swapHash|tripHash)|fields\.(F[0-6]|T[1-3])\.(masked|raw|hash))$/;

/**
 * A value-free form of one verifyFields mismatch. verifyFields prefixes each mismatch with where it was
 * found ("C-F4:", "fields.F2.hash:", ...) and then quotes values; only a known prefix is kept.
 */
export function verifyReason(m: string): string {
  const rule = /^spec: validity rule (V\d{1,2}) fails/.exec(m);
  if (rule !== null) return `spec: validity rule ${rule[1] as string} fails`;
  const i = m.indexOf(":");
  const tag = i < 0 ? "" : m.slice(0, i);
  return VERIFY_TAG.test(tag) ? `${tag}: rejected` : "record: rejected";
}

/** Value-free C-F4 mismatches ([] = consistent). Throws EncodingError if `spec` is malformed. */
export function cf4Reasons(spec: Spec, raw: Raw): string[] {
  return checkCF4(spec, raw).map((v) => {
    const where = safePath(v.split(" ")[0] ?? "");
    if (where === "raw.f4") return "raw.f4 is missing";
    const against = where === "raw.f4.tokenCodehash" ? "spec.pinnedCodehashes[0]" : "spec.aux";
    return `${where} does not match ${against}`;
  });
}
