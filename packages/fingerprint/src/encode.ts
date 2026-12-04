/**
 * Canonical fingerprint encoding (docs/interfaces.md §3–§4), TypeScript/viem implementation.
 *
 * Every hash is `keccak256(encodeAbiParameters(...))`: standard ABI encoding, never packed.
 * Only viem's `encodeAbiParameters` and `keccak256` are used. `node:crypto` is never used,
 * because its sha3-256 is NIST SHA3 and not Keccak-256.
 *
 * Inputs are validated strictly and the encoder throws `EncodingError` on any violation:
 *  - integers must be canonical decimal strings or bigints, within their declared ABI width;
 *  - addresses, bytes32 and bytes must be lowercase `0x` hex;
 *  - object keys must be exact.
 * Values are never truncated or normalised. The validity rules V1–V14 and the consistency rule
 * C-F4 are NOT enforced here (§2, §5); see validate.ts. Hashing uses `raw` values only and never
 * substitutes `spec` values (§5). swapHash/tripHash bind the constant FP_VERSION; specHash
 * encodes `spec.fpVersion` as given.
 */
import { encodeAbiParameters, keccak256, type AbiParameter } from "viem";
import {
  ADMIN_OWNABLE,
  FIELD_KEYS,
  FIELDS,
  FP_VERSION,
  isFieldPresent,
  type FieldKey,
} from "./fields.ts";
import { formatManifest } from "./manifest.ts";
import type { Address, Expected, FieldHashes, Hex, Raw, Spec, SpecOf, Uint } from "./types.ts";

export class EncodingError extends Error {
  override name = "EncodingError";
}

export const ZERO_HASH: Hex = `0x${"0".repeat(64)}`;
export const ZERO_ADDRESS: Address = `0x${"0".repeat(40)}`;

const DEC_RE = /^(0|[1-9][0-9]*)$/;
const ADDRESS_RE = /^0x[0-9a-f]{40}$/;
const BYTES32_RE = /^0x[0-9a-f]{64}$/;
const BYTES_RE = /^0x(?:[0-9a-f]{2})*$/;

// ------------------------------------------------------------------ strict scalar checks

/** Parses a canonical decimal string or bigint as an unsigned integer of `bits` bits. */
export function parseUint(v: unknown, bits: number, path: string): bigint {
  let n: bigint;
  if (typeof v === "bigint") {
    n = v;
  } else if (typeof v === "string") {
    if (!DEC_RE.test(v)) throw new EncodingError(`${path}: not a canonical decimal string: ${JSON.stringify(v)}`);
    n = BigInt(v);
  } else {
    throw new EncodingError(`${path}: expected decimal string or bigint, got ${typeof v}`);
  }
  if (n < 0n || n >= 1n << BigInt(bits)) throw new EncodingError(`${path}: ${n} out of range for uint${bits}`);
  return n;
}

export function checkAddress(v: unknown, path: string): Address {
  if (typeof v !== "string" || !ADDRESS_RE.test(v)) {
    throw new EncodingError(`${path}: not a lowercase 0x-prefixed 20-byte address: ${JSON.stringify(v)}`);
  }
  return v as Address;
}

export function checkBytes32(v: unknown, path: string): Hex {
  if (typeof v !== "string" || !BYTES32_RE.test(v)) {
    throw new EncodingError(`${path}: not a lowercase 0x-prefixed bytes32: ${JSON.stringify(v)}`);
  }
  return v as Hex;
}

export function checkBytes(v: unknown, path: string): Hex {
  if (typeof v !== "string" || !BYTES_RE.test(v)) {
    throw new EncodingError(`${path}: not lowercase 0x-prefixed even-length hex bytes: ${JSON.stringify(v)}`);
  }
  return v as Hex;
}

function checkBool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") throw new EncodingError(`${path}: expected boolean, got ${typeof v}`);
  return v;
}

function checkArray(v: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(v)) throw new EncodingError(`${path}: expected array`);
  return v;
}

/** Asserts `v` is a plain object whose keys are exactly `required` plus any of `optional`. */
function checkKeys(v: unknown, path: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new EncodingError(`${path}: expected object`);
  const obj = v as Record<string, unknown>;
  for (const k of required) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) throw new EncodingError(`${path}.${k}: missing`);
  }
  for (const k of Object.keys(obj)) {
    if (!required.includes(k) && !optional.includes(k)) throw new EncodingError(`${path}.${k}: unexpected key`);
  }
  return obj;
}

/** Validates `v` against an ABI type string and returns the normalised value (bigint for uintN). */
function parseAbiValue(type: string, v: unknown, path: string): unknown {
  const arr = /^(.*)\[(\d*)\]$/.exec(type);
  if (arr) {
    const inner = arr[1] as string;
    const len = arr[2] as string;
    const items = checkArray(v, path);
    if (len !== "" && items.length !== Number(len)) {
      throw new EncodingError(`${path}: expected exactly ${len} elements, got ${items.length}`);
    }
    return items.map((x, i) => parseAbiValue(inner, x, `${path}[${i}]`));
  }
  const uint = /^uint(\d+)$/.exec(type);
  if (uint) return parseUint(v, Number(uint[1]), path);
  switch (type) {
    case "address":
      return checkAddress(v, path);
    case "bytes32":
      return checkBytes32(v, path);
    case "bytes":
      return checkBytes(v, path);
    case "bool":
      return checkBool(v, path);
    default:
      throw new EncodingError(`${path}: unsupported ABI type ${type}`);
  }
}

// ------------------------------------------------------------------ ABI helpers

/** `abi.encode(values...)` for a flat parameter list, after strict validation. */
export function abiEncode(types: readonly string[], values: readonly unknown[], path = "value"): Hex {
  if (types.length !== values.length) throw new EncodingError(`${path}: ${types.length} types but ${values.length} values`);
  const params: AbiParameter[] = types.map((type) => ({ type }));
  const parsed = types.map((t, i) => parseAbiValue(t, values[i], `${path}[${i}]`));
  return encodeAbiParameters(params, parsed as never);
}

/** `keccak256(abi.encode(values...))`. */
export function abiHash(types: readonly string[], values: readonly unknown[], path = "value"): Hex {
  return keccak256(abiEncode(types, values, path));
}

/**
 * Sorts addresses ascending by numeric value (§3). Addresses must be lowercase 40-hex-digit
 * strings, so lexicographic order equals numeric order. Duplicates are kept. Returns a new array.
 */
export function sortAddresses(addrs: readonly Address[], path = "addresses"): Address[] {
  const items = checkArray(addrs, path).map((a, i) => checkAddress(a, `${path}[${i}]`));
  return [...items].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
}

/** True iff `addrs` is already in ascending numeric order (non-strict). */
export function isSortedAddresses(addrs: readonly Address[]): boolean {
  for (let i = 1; i < addrs.length; i++) {
    if ((addrs[i - 1] as string) > (addrs[i] as string)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ spec (§4)

/** The `specHash` parameters, in §4 order, with their ABI types. */
export const SPEC_PARAMS = [
  ["chainId", "uint256"],
  ["rootRegistry", "address"],
  ["token", "address"],
  ["oapp", "address"],
  ["endpoint", "address"],
  ["eids", "uint32[]"],
  ["safe", "address"],
  ["aux", "address"],
  ["T", "uint64"],
  ["Q", "uint64"],
  ["P", "uint64"],
  ["mode", "uint8"],
  ["upgradeClass", "uint8"],
  ["pinnedCodehashes", "bytes32[3]"],
  ["custody", "address[]"],
  ["custodyCaps", "uint256[]"],
  ["custodyWindow", "uint64"],
  ["velocityCap", "uint256"],
  ["velocityWindow", "uint64"],
  ["maxDropTicks", "uint24"],
  ["bandWindow", "uint64"],
  ["G", "uint64"],
  ["baseFeePips", "uint24"],
  ["reopenFeeStartPips", "uint24"],
  ["reopenDecaySecs", "uint64"],
  ["ensNode", "bytes32"],
  ["manifestKeyHash", "bytes32"],
  ["fpVersion", "uint256"],
  ["fieldMask", "uint16"],
] as const satisfies readonly (readonly [keyof Spec, string])[];

export const SPEC_KEYS: readonly (keyof Spec)[] = SPEC_PARAMS.map(([k]) => k);

/** A spec after strict validation: integers as bigint, hex as lowercase strings. */
export type ParsedSpec = SpecOf<bigint>;

/** Validates every §4 parameter against its declared ABI type (exact keys, no extras). */
export function parseSpec(spec: Spec): ParsedSpec {
  const obj = checkKeys(spec, "spec", SPEC_KEYS as readonly string[]);
  const out: Record<string, unknown> = {};
  for (const [k, t] of SPEC_PARAMS) out[k] = parseAbiValue(t, obj[k], `spec.${k}`);
  return out as unknown as ParsedSpec;
}

/** The flat 29-parameter `abi.encode` of §4 (the specHash preimage). */
export function encodeSpec(spec: Spec): Hex {
  const p = parseSpec(spec);
  return abiEncode(
    SPEC_PARAMS.map(([, t]) => t),
    SPEC_PARAMS.map(([k]) => p[k]),
    "spec",
  );
}

/** specHash = keccak256(abi.encode(<29 §4 parameters, flat>)). */
export function specHash(spec: Spec): Hex {
  return keccak256(encodeSpec(spec));
}

// ------------------------------------------------------------------ swap-tier field hashes (§3.1, §3.2)

/** fh0, F0 CONTROL_EPOCH: (uint256 epoch). */
export function hashF0(epoch: Uint): Hex {
  return abiHash(["uint256"], [epoch], "raw.f0.epoch");
}

/** fh1 when ADMIN_OWNABLE: (address owner). */
export function hashF1Owner(owner: Address): Hex {
  return abiHash(["address"], [owner], "raw.f1.owner");
}

/** fh1 when AccessControl: (address[] admins), sorted ascending. */
export function hashF1Admins(admins: readonly Address[]): Hex {
  return abiHash(["address[]"], [sortAddresses(admins, "raw.f1.admins")], "raw.f1");
}

/** fh2, F2 MINTER_SET: (address[] minters), sorted ascending. */
export function hashF2(minters: readonly Address[]): Hex {
  return abiHash(["address[]"], [sortAddresses(minters, "raw.f2.minters")], "raw.f2");
}

/** keccak256(abi.encode(address[]([]))): the hash of a present-but-empty address set (§3). */
export function emptyAddressArrayHash(): Hex {
  return abiHash(["address[]"], [[]]);
}

const F3_KEYS = ["singletonCodehash", "owners", "threshold", "modules", "guard", "fallbackHandler", "moduleGuard"] as const;

/** fh3, F3 SAFE_CONFIG: (bytes32, address[] owners sorted, uint256, address[] modules sorted, address, address, address). */
export function hashF3(f3: Raw["f3"]): Hex {
  const o = checkKeys(f3, "raw.f3", F3_KEYS);
  return abiHash(
    ["bytes32", "address[]", "uint256", "address[]", "address", "address", "address"],
    [
      o.singletonCodehash,
      sortAddresses(o.owners as Address[], "raw.f3.owners"),
      o.threshold,
      sortAddresses(o.modules as Address[], "raw.f3.modules"),
      o.guard,
      o.fallbackHandler,
      o.moduleGuard,
    ],
    "raw.f3",
  );
}

/** F4 class tuples (§3.2): the keys after `tokenCodehash`, with their ABI types. The class id is not hashed. */
export const F4_CLASS_PARAMS: readonly (readonly (readonly [string, string])[])[] = [
  /* U0 */ [],
  /* U1 */ [
    ["beacon", "address"],
    ["implementation", "address"],
    ["beaconOwner", "address"],
  ],
  /* U2 */ [
    ["proxyAdmin", "address"],
    ["implementation", "address"],
    ["proxyAdminOfToken", "address"],
    ["proxyAdminOwner", "address"],
  ],
  /* U3 */ [
    ["implementation", "address"],
    ["upgradeCount", "uint256"],
  ],
  /* U4 */ [
    ["timelock", "address"],
    ["minDelay", "uint256"],
  ],
];

/** fh4, F4 UPGRADE_PATH: the class tuple selected by `upgradeClass` (§3.2). */
export function hashF4(upgradeClass: Uint, f4: Raw["f4"]): Hex {
  const cls = parseUint(upgradeClass, 8, "spec.upgradeClass");
  const params = F4_CLASS_PARAMS[Number(cls)];
  if (params === undefined) throw new EncodingError(`spec.upgradeClass: ${cls} has no F4 encoding (U0..U4 only)`);
  const o = checkKeys(f4, "raw.f4", ["tokenCodehash", ...params.map(([k]) => k)]);
  return abiHash(
    ["bytes32", ...params.map(([, t]) => t)],
    [o.tokenCodehash, ...params.map(([k]) => o[k])],
    "raw.f4",
  );
}

/** fh5, F5 LZ_DELEGATE: (address delegate). */
export function hashF5(f5: Raw["f5"]): Hex {
  const o = checkKeys(f5, "raw.f5", ["delegate"]);
  return abiHash(["address"], [o.delegate], "raw.f5");
}

function checkParallel(o: Record<string, unknown>, keys: readonly string[], n: number, path: string): void {
  for (const k of keys) {
    const a = checkArray(o[k], `${path}.${k}`);
    if (a.length !== n) throw new EncodingError(`${path}.${k}: length ${a.length} is not parallel to spec.eids (length ${n})`);
  }
}

/** fh6, F6 LZ_RECEIVE_LIB: (uint32[] eids, address[] recvLib, bool[] isDefault, address[] timeoutLib, uint256[] expiry). */
export function hashF6(eids: readonly Uint[], f6: Raw["f6"]): Hex {
  const keys = ["recvLib", "isDefault", "timeoutLib", "expiry"] as const;
  const o = checkKeys(f6, "raw.f6", keys);
  const e = checkArray(eids, "spec.eids");
  checkParallel(o, keys, e.length, "raw.f6");
  return abiHash(
    ["uint32[]", "address[]", "bool[]", "address[]", "uint256[]"],
    [e, o.recvLib, o.isDefault, o.timeoutLib, o.expiry],
    "raw.f6",
  );
}

// ------------------------------------------------------------------ trip-tier hashes (§3.3)

/** e1[eid] = keccak256(abi.encode(uint32 eid, address sendLib, bytes sendUln, address recvLib, bytes recvUln)). */
export function hashT1Entry(eid: Uint, sendLib: Address, sendUln: Hex, recvLib: Address, recvUln: Hex): Hex {
  return abiHash(["uint32", "address", "bytes", "address", "bytes"], [eid, sendLib, sendUln, recvLib, recvUln], "t1 entry");
}

/** e2[eid] = keccak256(abi.encode(uint32 eid, bytes executorCfg)). */
export function hashT2Entry(eid: Uint, executorCfg: Hex): Hex {
  return abiHash(["uint32", "bytes"], [eid, executorCfg], "t2 entry");
}

/** e3[eid] = keccak256(abi.encode(uint32 eid, bytes32 peer)). */
export function hashT3Entry(eid: Uint, peer: Hex): Hex {
  return abiHash(["uint32", "bytes32"], [eid, peer], "t3 entry");
}

/** th_k = keccak256(abi.encode(bytes32[] entryHashes)). */
export function hashTripTier(entries: readonly Hex[]): Hex {
  return abiHash(["bytes32[]"], [entries], "trip entries");
}

/** Per-eid T1 entry hashes, in `spec.eids` order. */
export function t1Entries(eids: readonly Uint[], t1: Raw["t1"]): Hex[] {
  const keys = ["sendLib", "sendUln", "recvLib", "recvUln"] as const;
  const o = checkKeys(t1, "raw.t1", keys);
  const e = checkArray(eids, "spec.eids");
  checkParallel(o, keys, e.length, "raw.t1");
  const [sendLib, sendUln, recvLib, recvUln] = keys.map((k) => o[k] as readonly unknown[]) as [
    readonly unknown[],
    readonly unknown[],
    readonly unknown[],
    readonly unknown[],
  ];
  return e.map((eid, i) =>
    abiHash(
      ["uint32", "address", "bytes", "address", "bytes"],
      [eid, sendLib[i], sendUln[i], recvLib[i], recvUln[i]],
      `raw.t1[${i}]`,
    ),
  );
}

/** Per-eid T2 entry hashes, in `spec.eids` order. */
export function t2Entries(eids: readonly Uint[], t2: Raw["t2"]): Hex[] {
  const o = checkKeys(t2, "raw.t2", ["executorCfg"]);
  const e = checkArray(eids, "spec.eids");
  checkParallel(o, ["executorCfg"], e.length, "raw.t2");
  const cfg = o.executorCfg as readonly unknown[];
  return e.map((eid, i) => abiHash(["uint32", "bytes"], [eid, cfg[i]], `raw.t2[${i}]`));
}

/** Per-eid T3 entry hashes, in `spec.eids` order. */
export function t3Entries(eids: readonly Uint[], t3: Raw["t3"]): Hex[] {
  const o = checkKeys(t3, "raw.t3", ["peer"]);
  const e = checkArray(eids, "spec.eids");
  checkParallel(o, ["peer"], e.length, "raw.t3");
  const peer = o.peer as readonly unknown[];
  return e.map((eid, i) => abiHash(["uint32", "bytes32"], [eid, peer[i]], `raw.t3[${i}]`));
}

// ------------------------------------------------------------------ mask + class rules

const RAW_KEYS = ["f0", "f1", "f2", "f3", "f4", "f5", "f6", "t1", "t2", "t3"] as const;

function requireRaw<K extends keyof Raw>(raw: Raw, k: K): NonNullable<Raw[K]> {
  const v = raw[k];
  if (v === undefined) throw new EncodingError(`raw.${k}: required because the field is present under spec.fieldMask`);
  return v as NonNullable<Raw[K]>;
}

/**
 * The hash of one field under the §2/§3 mask and class rules: `bytes32(0)` when masked.
 * Raw values of masked fields are ignored entirely (not even validated).
 */
export function fieldHash(key: FieldKey, spec: Spec, raw: Raw): Hex {
  const p = parseSpec(spec);
  checkKeys(raw, "raw", [], RAW_KEYS);
  const mask = Number(p.fieldMask);
  if (!isFieldPresent(key, mask)) return ZERO_HASH;
  switch (key) {
    case "F0":
      return hashF0(checkKeys(requireRaw(raw, "f0"), "raw.f0", ["epoch"]).epoch as Uint);
    case "F1": {
      // §5: exactly the key selected by ADMIN_OWNABLE is read; the other key, if present, is ignored.
      const f1 = requireRaw(raw, "f1");
      if ((mask & ADMIN_OWNABLE) !== 0) return hashF1Owner(checkKeys(f1, "raw.f1", ["owner"], ["admins"]).owner as Address);
      return hashF1Admins(checkKeys(f1, "raw.f1", ["admins"], ["owner"]).admins as Address[]);
    }
    case "F2":
      return hashF2(checkKeys(requireRaw(raw, "f2"), "raw.f2", ["minters"]).minters as Address[]);
    case "F3":
      return hashF3(requireRaw(raw, "f3"));
    case "F4":
      return hashF4(p.upgradeClass, requireRaw(raw, "f4"));
    case "F5":
      return hashF5(requireRaw(raw, "f5"));
    case "F6":
      return hashF6(p.eids, requireRaw(raw, "f6"));
    case "T1":
      return hashTripTier(t1Entries(p.eids, requireRaw(raw, "t1")));
    case "T2":
      return hashTripTier(t2Entries(p.eids, requireRaw(raw, "t2")));
    case "T3":
      return hashTripTier(t3Entries(p.eids, requireRaw(raw, "t3")));
  }
}

/** fh0..fh6 and th1..th3 for a spec and its raw values (§3.1–§3.3). */
export function fieldHashes(spec: Spec, raw: Raw): FieldHashes {
  const fh: Hex[] = [];
  const th: Hex[] = [];
  for (const key of FIELD_KEYS) {
    const info = FIELDS[key];
    (info.tier === "swap" ? fh : th)[info.index] = fieldHash(key, spec, raw);
  }
  return { fh, th };
}

// ------------------------------------------------------------------ top-level hashes (§3.4)

function checkHashList(hs: readonly Hex[], n: number, path: string): readonly Hex[] {
  const a = checkArray(hs, path);
  if (a.length !== n) throw new EncodingError(`${path}: expected ${n} hashes, got ${a.length}`);
  return a.map((h, i) => checkBytes32(h, `${path}[${i}]`));
}

/** swapHash = keccak256(abi.encode(uint256 FP_VERSION, bytes32 fh0..fh6, uint32[] eids)). */
export function swapHash(fh: readonly Hex[], eids: readonly Uint[]): Hex {
  const f = checkHashList(fh, 7, "fh");
  return abiHash(
    ["uint256", "bytes32", "bytes32", "bytes32", "bytes32", "bytes32", "bytes32", "bytes32", "uint32[]"],
    [FP_VERSION, ...f, eids],
    "swapHash",
  );
}

/** tripHash = keccak256(abi.encode(uint256 FP_VERSION, bytes32 th1, bytes32 th2, bytes32 th3, uint32[] eids)). */
export function tripHash(th: readonly Hex[], eids: readonly Uint[]): Hex {
  const t = checkHashList(th, 3, "th");
  return abiHash(["uint256", "bytes32", "bytes32", "bytes32", "uint32[]"], [FP_VERSION, ...t, eids], "tripHash");
}

/** Every expected value of a golden vector: fh, th, swapHash, tripHash, specHash and the manifest. */
export function computeExpected(spec: Spec, raw: Raw): Expected {
  const { fh, th } = fieldHashes(spec, raw);
  const eids = parseSpec(spec).eids;
  const sw = swapHash(fh, eids);
  const tr = tripHash(th, eids);
  const sp = specHash(spec);
  return { fh, th, swapHash: sw, tripHash: tr, specHash: sp, manifest: formatManifest(sw, tr, sp) };
}
