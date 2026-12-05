/**
 * `bw publish --name <token.issuer.eth> --from-fields <fields.json> --dry-run`: offline.
 *
 * Without --dry-run it refuses at once and does not read the file: this build has no live path.
 * The dry run fingerprints the input with computeFingerprint, and planPublish either refuses (exit 1)
 * or returns the 2 ENS text-record calls in publish order:
 *   call 1: setText(node, "breakwater.fields", <json>)
 *   call 2: setText(node, "breakwater.manifest", <manifest>)
 * Fields come first, so that once a manifest is visible, the record it commits to already exists.
 *
 * Refusal reasons come from fixed text and diagnostics.ts: they never contain --name, the file path
 * or any value from the file. The name is printed only in a successful plan, after it has passed the
 * name rule and namehash(name) == spec.ensNode. No calldata is printed (plan, flag 1).
 */
import { MANIFEST_KEY, type Hex } from "@breakwater/fingerprint";
import { namehash, normalize } from "viem/ens";
import { describeError } from "./diagnostics.ts";
import { computeFingerprint, type Fingerprint } from "./fingerprint.ts";
import { readFieldsInput } from "./input.ts";
import { EXIT, type Io } from "./io.ts";

/** Not exported by @breakwater/fingerprint. */
export const FIELDS_KEY = "breakwater.fields";

export const LIVE_REFUSAL = "bw publish: live publish not enabled in this build (use --dry-run)";
export const REFUSED_HEADER = "bw publish: refused, nothing sent:";

const MODE_SNAPSHOT = 1n;

export interface TextCall {
  key: string;
  value: string;
}

export type PublishPlan = { ok: true; name: string; node: Hex; calls: TextCall[] } | { ok: false; reasons: string[] };

/**
 * Problems with --name, value-free ([] = ok): it must be a normalized ENS name (normalize(name) === name)
 * of exactly 3 labels ending in .eth (C6). Later checks are skipped once one fails.
 */
export function nameReasons(name: string): string[] {
  let normalized: string;
  try {
    normalized = normalize(name);
  } catch {
    return ["--name is not a normalized ENS name"];
  }
  if (normalized !== name || name === "") return ["--name is not a normalized ENS name"];
  const labels = name.split(".");
  if (labels.length !== 3) return ["--name must have exactly 3 labels (<token>.<issuer>.eth)"];
  if (labels[2] !== "eth") return ["--name must end in .eth"];
  return [];
}

/**
 * The publish plan for `name` and a fingerprint, or every reason to refuse, in this order: the name rule,
 * SNAPSHOT mode, not MVP-deployable, C-F4, a schema-invalid record, the verifyFields self-check, and
 * namehash(name) != spec.ensNode (checked only when the name passed and the spec is not SNAPSHOT).
 */
export function planPublish(name: string, fp: Fingerprint): PublishPlan {
  const reasons: string[] = [];
  const nameProblems = nameReasons(name);
  reasons.push(...nameProblems);
  const snapshot = fp.spec.mode === MODE_SNAPSHOT;
  if (snapshot) reasons.push("spec.mode is SNAPSHOT (1): a SNAPSHOT spec has no ENS manifest to publish");
  if (!fp.mvpDeployable) reasons.push(...fp.notMvp.map((r) => `not MVP-deployable: ${r}`));
  reasons.push(...fp.cf4.map((r) => `C-F4: ${r}`));
  reasons.push(...fp.schemaErrors.map((r) => `breakwater.fields record is schema-invalid: ${r}`));
  reasons.push(...fp.selfCheck.map((r) => `self-check: ${r}`));
  let node: Hex | null = null;
  if (nameProblems.length === 0 && !snapshot) {
    node = namehash(name);
    if (node !== fp.spec.ensNode) reasons.push("namehash(--name) does not match spec.ensNode");
  }
  if (reasons.length > 0 || node === null || fp.fields === null) {
    return { ok: false, reasons: reasons.length > 0 ? reasons : ["internal error (no plan)"] };
  }
  return {
    ok: true,
    name,
    node,
    calls: [
      { key: FIELDS_KEY, value: fp.fields },
      { key: MANIFEST_KEY, value: fp.expected.manifest },
    ],
  };
}

/** The dry-run text, one entry per stdout line. Keys and values are JSON string literals. */
export function renderPlan(plan: Extract<PublishPlan, { ok: true }>): string[] {
  return [
    "DRY RUN: nothing sent",
    `name: ${plan.name}`,
    `node: ${plan.node}`,
    `target: resolver of ${plan.name} (looked up at live publish)`,
    ...plan.calls.map((c, i) => `call ${i + 1}: setText(node, ${JSON.stringify(c.key)}, ${JSON.stringify(c.value)})`),
  ];
}

/** Runs `bw publish` and returns its exit code. */
export function runPublish(name: string, fromFields: string, dryRun: boolean, io: Io): number {
  if (!dryRun) {
    io.err(LIVE_REFUSAL);
    return EXIT.FAIL;
  }
  const read = readFieldsInput(fromFields);
  if (!read.ok) {
    io.err(`bw publish: ${read.error}`);
    return EXIT.FAIL;
  }
  let fp: Fingerprint;
  try {
    fp = computeFingerprint(read.input);
  } catch (e) {
    io.err(`bw publish: ${describeError(e)}`);
    return EXIT.FAIL;
  }
  const plan = planPublish(name, fp);
  if (!plan.ok) {
    io.err(REFUSED_HEADER);
    for (const r of plan.reasons) io.err(`  - ${r}`);
    return EXIT.FAIL;
  }
  for (const line of renderPlan(plan)) io.out(line);
  return EXIT.OK;
}
