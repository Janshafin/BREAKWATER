/**
 * Wire and in-memory types (docs/interfaces.md §4–§7).
 *
 * Integers are either canonical decimal strings (the JSON wire form: no sign, no leading zeros)
 * or `bigint`. JS `number` is deliberately not accepted, so no value above 2^53 can be silently
 * rounded. Addresses, bytes32 and bytes are lowercase `0x` hex; the encoders reject anything else.
 */

export type Hex = `0x${string}`;
export type Address = `0x${string}`;

/** Unsigned integer input: canonical decimal string or bigint. */
export type Uint = string | bigint;

/** The 29 `specHash` parameters of §4, in §4 order. `I` is the integer representation. */
export interface SpecOf<I> {
  chainId: I;
  rootRegistry: Address;
  token: Address;
  oapp: Address;
  endpoint: Address;
  eids: readonly I[];
  safe: Address;
  aux: Address;
  T: I;
  Q: I;
  P: I;
  mode: I;
  upgradeClass: I;
  pinnedCodehashes: readonly [Hex, Hex, Hex];
  custody: readonly Address[];
  custodyCaps: readonly I[];
  custodyWindow: I;
  velocityCap: I;
  velocityWindow: I;
  maxDropTicks: I;
  bandWindow: I;
  G: I;
  baseFeePips: I;
  reopenFeeStartPips: I;
  reopenDecaySecs: I;
  ensNode: Hex;
  manifestKeyHash: Hex;
  fpVersion: I;
  fieldMask: I;
}
export type Spec = SpecOf<Uint>;
/** JSON form (vectors.json, breakwater.fields): every integer a decimal string. */
export type SpecJson = SpecOf<string>;

export interface RawF0Of<I> {
  epoch: I;
}
/** Exactly one of `owner` (ADMIN_OWNABLE) or `admins` (AccessControl, any order). */
export type RawF1 = { owner: Address } | { admins: readonly Address[] };
export interface RawF2 {
  minters: readonly Address[];
}
export interface RawF3Of<I> {
  singletonCodehash: Hex;
  owners: readonly Address[];
  threshold: I;
  modules: readonly Address[];
  guard: Address;
  fallbackHandler: Address;
  moduleGuard: Address;
}
/** `tokenCodehash` plus exactly the class keys of §5 for `spec.upgradeClass`. */
export interface RawF4Of<I> {
  tokenCodehash: Hex;
  beacon?: Address; // U1
  implementation?: Address; // U1, U2, U3
  beaconOwner?: Address; // U1
  proxyAdmin?: Address; // U2
  proxyAdminOfToken?: Address; // U2
  proxyAdminOwner?: Address; // U2
  upgradeCount?: I; // U3
  timelock?: Address; // U4
  minDelay?: I; // U4
}
export interface RawF5 {
  delegate: Address;
}
/** Arrays parallel to `spec.eids`. */
export interface RawF6Of<I> {
  recvLib: readonly Address[];
  isDefault: readonly boolean[];
  timeoutLib: readonly Address[];
  expiry: readonly I[];
}
export interface RawT1 {
  sendLib: readonly Address[];
  sendUln: readonly Hex[];
  recvLib: readonly Address[];
  recvUln: readonly Hex[];
}
export interface RawT2 {
  executorCfg: readonly Hex[];
}
export interface RawT3 {
  peer: readonly Hex[];
}

/** Raw field values (vectors.json `raw`). Entries for masked fields may be present and are ignored. */
export interface RawOf<I> {
  f0?: RawF0Of<I>;
  f1?: RawF1;
  f2?: RawF2;
  f3?: RawF3Of<I>;
  f4?: RawF4Of<I>;
  f5?: RawF5;
  f6?: RawF6Of<I>;
  t1?: RawT1;
  t2?: RawT2;
  t3?: RawT3;
}
export type Raw = RawOf<Uint>;
export type RawJson = RawOf<string>;

export interface FieldHashes {
  /** fh0..fh6 */
  fh: Hex[];
  /** th1..th3 */
  th: Hex[];
}

export interface Expected {
  fh: Hex[];
  th: Hex[];
  swapHash: Hex;
  tripHash: Hex;
  specHash: Hex;
  manifest: string;
}

export interface VectorCase {
  name: string;
  description: string;
  mvpDeployable: boolean;
  sameHashesAs: string;
  spec: SpecJson;
  raw: RawJson;
  expected: Expected;
}

export interface VectorsFile {
  format: "breakwater.vectors/1";
  fpVersion: string;
  generatedBy: string;
  constants: {
    manifestKey: string;
    manifestKeyHash: Hex;
    minterRole: Hex;
    emptyAddressArrayHash: Hex;
  };
  cases: VectorCase[];
}

export interface ParsedManifest {
  swapHash: Hex;
  tripHash: Hex;
  specHash: Hex;
}

// ------------------------------------------------------------------ breakwater.fields (§6)
export interface FieldEntry {
  hash: Hex;
  label: "authoritative" | "self-reported";
  masked: boolean;
  raw?: Record<string, unknown>;
  tier: "swap" | "trip";
}

export interface FieldsRecord {
  chainId: string;
  fields: Record<"F0" | "F1" | "F2" | "F3" | "F4" | "F5" | "F6" | "T1" | "T2" | "T3", FieldEntry>;
  format: "breakwater.fields/1";
  fpVersion: "2";
  hashes: { specHash: Hex; swapHash: Hex; tripHash: Hex };
  hook: Address;
  policyHints: { note: string; relevantTriggers: string[] };
  poolId: Hex;
  spec: SpecJson;
  token: Address;
}

// ------------------------------------------------------------------ policy (§7)
export interface Policy {
  format: "breakwater.policy/1";
  triggers: string[];
  dvnAllowlist: Address[];
  maxPriceImpactBps: number;
  slippageBps: number;
  maxSellAmount: string;
  deadlineSecs: number;
  dryRun: boolean;
}
