/**
 * Spec validity rules V1–V14 and the Plan v3 MVP-deployable predicate (docs/interfaces.md §2),
 * plus the spec/raw consistency rule C-F4 (§5 "Raw-value rules").
 *
 * These mirror the hook constructor's `InvalidSpec()` checks. The encoders never enforce them.
 * A spec that is malformed (bad hex, an out-of-width integer, a wrong key set) is not a rule
 * failure: `parseSpec` throws an `EncodingError` for it.
 */
import {
  ADMIN_OWNABLE,
  FIELD_MASK_ALL,
  FIELD_MASK_MVP,
  FP_VERSION,
  HAS_CUSTODY,
  HAS_MINTERS,
  HAS_OAPP,
  HAS_SAFE,
  MANIFEST_KEY_HASH,
  MAX_CUSTODY,
  MAX_EIDS,
  U0,
  U1,
  U2,
  U3,
  U4,
} from "./fields.ts";
import { parseSpec, ZERO_ADDRESS, ZERO_HASH } from "./encode.ts";
import type { Raw, Spec } from "./types.ts";

export const RULE_IDS = ["V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9", "V10", "V11", "V12", "V13", "V14"] as const;
export type RuleId = (typeof RULE_IDS)[number];

const MODE_MANAGED = 0n;
const MODE_SNAPSHOT = 1n;
/** V13 (P4): chains where the short demo notice is allowed (Sepolia, local). */
const TESTNET_CHAIN_IDS: readonly bigint[] = [11155111n, 31337n];
/** V14 (P17): the F7 bucket's packed width. */
const VELOCITY_CAP_LIMIT = 1n << 96n;

/** Returns the ids of the V1–V14 rules that `spec` fails, in rule order ([] = valid). Throws if malformed. */
export function validateSpec(spec: Spec): RuleId[] {
  const s = parseSpec(spec);
  const mask = s.fieldMask;
  const has = (bit: number): boolean => (mask & BigInt(bit)) !== 0n;
  const fail = new Set<RuleId>();

  // V1: no undefined bits.
  if ((mask & ~BigInt(FIELD_MASK_ALL)) !== 0n) fail.add("V1");

  // V2: ADMIN_OWNABLE => !HAS_MINTERS.
  if (has(ADMIN_OWNABLE) && has(HAS_MINTERS)) fail.add("V2");

  // V3: HAS_OAPP <=> 1 <= eids.length <= MAX_EIDS; !HAS_OAPP => oapp == endpoint == 0 and eids == [].
  const nEids = s.eids.length;
  if (has(HAS_OAPP) !== (nEids >= 1 && nEids <= MAX_EIDS)) fail.add("V3");
  if (!has(HAS_OAPP) && (s.oapp !== ZERO_ADDRESS || s.endpoint !== ZERO_ADDRESS || nEids !== 0)) fail.add("V3");

  // V4: eids strictly ascending (no duplicates).
  for (let i = 1; i < nEids; i++) {
    if ((s.eids[i - 1] as bigint) >= (s.eids[i] as bigint)) fail.add("V4");
  }

  // V5: !HAS_SAFE => safe == 0 and pinnedCodehashes[2] == 0.
  if (!has(HAS_SAFE) && (s.safe !== ZERO_ADDRESS || s.pinnedCodehashes[2] !== ZERO_HASH)) fail.add("V5");

  // V6: HAS_CUSTODY <=> 1 <= custody.length <= MAX_CUSTODY; custodyCaps parallel to custody;
  //     !HAS_CUSTODY => custody == [], custodyCaps == [], custodyWindow == 0.
  const nCustody = s.custody.length;
  if (has(HAS_CUSTODY) !== (nCustody >= 1 && nCustody <= MAX_CUSTODY)) fail.add("V6");
  if (s.custodyCaps.length !== nCustody) fail.add("V6");
  if (!has(HAS_CUSTODY) && (nCustody !== 0 || s.custodyCaps.length !== 0 || s.custodyWindow !== 0n)) fail.add("V6");

  // V7: upgradeClass <= 4; U0 and U3 => aux == 0 and pinnedCodehashes[1] == 0.
  const cls = s.upgradeClass;
  if (cls > 4n) fail.add("V7");
  if ((cls === BigInt(U0) || cls === BigInt(U3)) && (s.aux !== ZERO_ADDRESS || s.pinnedCodehashes[1] !== ZERO_HASH)) fail.add("V7");

  // V8: mode == SNAPSHOT <=> ensNode == 0; SNAPSHOT => rootRegistry == 0; MANAGED => both non-zero.
  //     mode must be MANAGED (0) or SNAPSHOT (1).
  const snapshot = s.mode === MODE_SNAPSHOT;
  if (snapshot !== (s.ensNode === ZERO_HASH)) fail.add("V8");
  if (snapshot && s.rootRegistry !== ZERO_ADDRESS) fail.add("V8");
  if (s.mode === MODE_MANAGED && (s.ensNode === ZERO_HASH || s.rootRegistry === ZERO_ADDRESS)) fail.add("V8");
  if (s.mode !== MODE_MANAGED && s.mode !== MODE_SNAPSHOT) fail.add("V8");

  // V9: Q >= T + 2P (exact integer arithmetic); velocityWindow > 0.
  if (s.Q < s.T + 2n * s.P) fail.add("V9");
  if (s.velocityWindow === 0n) fail.add("V9");

  // V10: manifestKeyHash == MANIFEST_KEY_HASH and fpVersion == FP_VERSION.
  if (s.manifestKeyHash !== MANIFEST_KEY_HASH || s.fpVersion !== FP_VERSION) fail.add("V10");

  // V11 (liveness): T > 0 and P > 0. A zero notice period would let a pending manifest mature the moment it
  //     is seen, removing the public-notice guarantee. (velocityCap == 0 is allowed: a fixed-supply token.)
  if (s.T === 0n || s.P === 0n) fail.add("V11");

  // V12 (non-zero bindings): token != 0 and pinnedCodehashes[0] != 0; U1/U2/U4 => aux != 0 and pinned[1] != 0;
  //     HAS_SAFE => safe != 0 and pinned[2] != 0; HAS_OAPP => oapp != 0 and endpoint != 0;
  //     HAS_CUSTODY => custodyWindow > 0 and every custody address != 0.
  if (s.token === ZERO_ADDRESS || s.pinnedCodehashes[0] === ZERO_HASH) fail.add("V12");
  if ((cls === BigInt(U1) || cls === BigInt(U2) || cls === BigInt(U4)) && (s.aux === ZERO_ADDRESS || s.pinnedCodehashes[1] === ZERO_HASH)) fail.add("V12");
  if (has(HAS_SAFE) && (s.safe === ZERO_ADDRESS || s.pinnedCodehashes[2] === ZERO_HASH)) fail.add("V12");
  if (has(HAS_OAPP) && (s.oapp === ZERO_ADDRESS || s.endpoint === ZERO_ADDRESS)) fail.add("V12");
  if (has(HAS_CUSTODY) && (s.custodyWindow === 0n || s.custody.some((a) => a === ZERO_ADDRESS))) fail.add("V12");

  // V13 (P4, decided 2026-12-04): T >= 3600 and P >= 600, except on chains 11155111 and 31337, where T >= 60
  //     (V11 still requires P > 0 there).
  if (TESTNET_CHAIN_IDS.includes(s.chainId)) {
    if (s.T < 60n) fail.add("V13");
  } else if (s.T < 3600n || s.P < 600n) {
    fail.add("V13");
  }

  // V14 (P17, decided 2026-12-04): velocityCap < 2^96, so the F7 bucket fits its packed word.
  if (s.velocityCap >= VELOCITY_CAP_LIMIT) fail.add("V14");

  return RULE_IDS.filter((r) => fail.has(r));
}

/**
 * Plan v3 MVP-deployable: V1–V14 all pass, and additionally fieldMask ⊆ {HAS_EPOCH, ADMIN_OWNABLE,
 * HAS_MINTERS}, upgradeClass == U0 (P15, decided 2026-12-04; was {U0, U2}), maxDropTicks == bandWindow == 0, baseFeePips == 3000 and
 * reopenFeeStartPips == reopenDecaySecs == 0.
 */
export function isMvpDeployable(spec: Spec): boolean {
  if (validateSpec(spec).length !== 0) return false;
  const s = parseSpec(spec);
  return (
    (s.fieldMask & ~BigInt(FIELD_MASK_MVP)) === 0n &&
    s.upgradeClass === BigInt(U0) &&
    s.maxDropTicks === 0n &&
    s.bandWindow === 0n &&
    s.baseFeePips === 3000n &&
    s.reopenFeeStartPips === 0n &&
    s.reopenDecaySecs === 0n
  );
}

// ------------------------------------------------------------------ consistency rule C-F4 (§5)

export const CONSISTENCY_RULE_IDS = ["C-F4"] as const;
export type ConsistencyRuleId = (typeof CONSISTENCY_RULE_IDS)[number];

/** The raw.f4 key that must equal spec.aux, per upgrade class (U1 beacon, U2 proxyAdmin, U4 timelock). */
const AUX_KEY: Readonly<Record<number, "beacon" | "proxyAdmin" | "timelock">> = { [U1]: "beacon", [U2]: "proxyAdmin", [U4]: "timelock" };

/**
 * C-F4 violations as human-readable strings ([] = consistent):
 *  - raw.f4.tokenCodehash == spec.pinnedCodehashes[0] (on-chain a mismatch reverts ControlDrift(F4));
 *  - raw.f4.{beacon | proxyAdmin | timelock} == spec.aux for U1, U2 and U4.
 * Checked by validators and verifyFields, never by the encoders. Throws if `spec` is malformed.
 */
export function checkCF4(spec: Spec, raw: Raw): string[] {
  const s = parseSpec(spec);
  const f4 = raw.f4 as Record<string, unknown> | undefined;
  if (f4 === undefined || f4 === null || typeof f4 !== "object") return ["raw.f4 is missing"];
  const out: string[] = [];
  if (f4.tokenCodehash !== s.pinnedCodehashes[0]) {
    out.push(`raw.f4.tokenCodehash ${String(f4.tokenCodehash)} != spec.pinnedCodehashes[0] ${s.pinnedCodehashes[0]}`);
  }
  const auxKey = AUX_KEY[Number(s.upgradeClass)];
  if (auxKey !== undefined && f4[auxKey] !== s.aux) out.push(`raw.f4.${auxKey} ${String(f4[auxKey])} != spec.aux ${s.aux}`);
  return out;
}

/** The consistency rules that a spec + raw pair fails ([] = consistent). */
export function validateConsistency(spec: Spec, raw: Raw): ConsistencyRuleId[] {
  return checkCF4(spec, raw).length === 0 ? [] : ["C-F4"];
}
