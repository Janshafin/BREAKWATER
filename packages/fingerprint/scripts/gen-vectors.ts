/**
 * Generates packages/fingerprint/vectors.json (format `breakwater.vectors/1`, docs/interfaces.md §5)
 * and the `breakwater.fields` schema examples (schemas/examples/{valid,invalid}/fields.*.json),
 * so that no hash anywhere is ever hand-typed.
 *
 * Every expected value is computed here by the TypeScript/viem encoder. Nothing is hand-written.
 * The values are independently re-derived by Solidity (contracts/test/m1) and by Foundry `cast`
 * (scripts/cast-check.ts).
 *
 * Synthetic addresses and codehashes: codehash(label) = keccak256(toBytes("bw.vector.<label>")),
 * address(label) = the last 20 bytes of that hash.
 *
 * The output is deterministic (no timestamps, no reads of previous output). Run it twice and the
 * bytes are identical.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, namehash, toBytes } from "viem";
import {
  ADMIN_OWNABLE,
  FIELD_MASK_ALL,
  HAS_CUSTODY,
  HAS_EPOCH,
  HAS_MINTERS,
  HAS_OAPP,
  HAS_SAFE,
  MANIFEST_KEY,
  MANIFEST_KEY_HASH,
  MINTER_ROLE,
} from "../src/fields.ts";
import {
  computeExpected,
  emptyAddressArrayHash,
  isSortedAddresses,
  SPEC_KEYS,
  sortAddresses,
  ZERO_ADDRESS,
  ZERO_HASH,
} from "../src/encode.ts";
import { checkCF4, isMvpDeployable, validateSpec } from "../src/validate.ts";
import { buildFieldsRecord, canonicalFieldsJson, canonicalize, verifyFields } from "../src/canonical.ts";
import { formatManifest } from "../src/manifest.ts";
import type { Address, Expected, Hex, RawJson, SpecJson, VectorCase, VectorsFile } from "../src/types.ts";

// ------------------------------------------------------------------ synthetic values

const codehash = (label: string): Hex => keccak256(toBytes(`bw.vector.${label}`));
const addr = (label: string): Address => `0x${codehash(label).slice(-40)}`;
const addrs = (label: string, n: number): Address[] => Array.from({ length: n }, (_, i) => addr(`${label}.${i}`));
/** `n` deterministic bytes: concatenated codehash(label.i) words, cut to length. */
const bytesOf = (label: string, n: number): Hex => {
  let hex = "";
  for (let i = 0; hex.length < 2 * n; i++) hex += codehash(`${label}.${i}`).slice(2);
  return `0x${hex.slice(0, 2 * n)}`;
};
/** bytes32 peer for an EVM OApp: the address left-padded with zeros. */
const peerOf = (a: Address): Hex => `0x${"0".repeat(24)}${a.slice(2)}`;

const U24_MAX = ((1n << 24n) - 1n).toString();
const U64_MAX_N = (1n << 64n) - 1n;
const U64_MAX = U64_MAX_N.toString();
const U64_THIRD = (U64_MAX_N / 3n).toString(); // T = P = (2^64-1)/3, so Q = 2^64-1 = T + 2P exactly (V9 holds)
const U256_MAX = ((1n << 256n) - 1n).toString();
const Z = ZERO_ADDRESS;
const Z32 = ZERO_HASH;

// ------------------------------------------------------------------ builders

/** Realistic demo parameters (docs §4 / Plan v3 §F.2). Cases override what they need. */
const DEMO: SpecJson = {
  chainId: "11155111",
  rootRegistry: addr("rootRegistry"),
  token: Z,
  oapp: Z,
  endpoint: Z,
  eids: [],
  safe: Z,
  aux: Z,
  T: "300",
  Q: "720",
  P: "150",
  mode: "0",
  upgradeClass: "0",
  pinnedCodehashes: [Z32, Z32, Z32],
  custody: [],
  custodyCaps: [],
  custodyWindow: "0",
  velocityCap: (1_000_000n * 10n ** 18n).toString(),
  velocityWindow: "3600",
  maxDropTicks: "0",
  bandWindow: "0",
  G: "300",
  baseFeePips: "3000",
  reopenFeeStartPips: "0",
  reopenDecaySecs: "0",
  ensNode: Z32,
  manifestKeyHash: MANIFEST_KEY_HASH,
  fpVersion: "2",
  fieldMask: "0",
};

/** A spec with keys in §4 order. */
function mkSpec(over: Partial<SpecJson>): SpecJson {
  const merged: Record<string, unknown> = { ...DEMO, ...over };
  const out: Record<string, unknown> = {};
  for (const k of SPEC_KEYS) out[k] = merged[k];
  return out as unknown as SpecJson;
}

/** A raw object with keys in §5 order (f0..f6, t1..t3). Inner key order is as written by the caller. */
function mkRaw(r: RawJson): RawJson {
  const out: Record<string, unknown> = {};
  for (const k of ["f0", "f1", "f2", "f3", "f4", "f5", "f6", "t1", "t2", "t3"] as const) {
    if (r[k] !== undefined) out[k] = r[k];
  }
  return out as RawJson;
}

const mask = (...bits: number[]): string => String(bits.reduce((a, b) => a | b, 0));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ------------------------------------------------------------------ assertions

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`gen-vectors: assertion failed: ${msg}`);
}

const EXPECTED_KEYS = [
  ...Array.from({ length: 7 }, (_, i) => `fh[${i}]`),
  ...Array.from({ length: 3 }, (_, i) => `th[${i}]`),
  "swapHash",
  "tripHash",
  "specHash",
  "manifest",
];

function expectedValue(e: Expected, key: string): string {
  const m = /^(fh|th)\[(\d)\]$/.exec(key);
  if (m) return (e[m[1] as "fh" | "th"][Number(m[2])] as string) ?? "";
  return e[key as "swapHash" | "tripHash" | "specHash" | "manifest"];
}

/** The set of expected values that differ between two cases. */
export function diffExpected(a: Expected, b: Expected): string[] {
  return EXPECTED_KEYS.filter((k) => expectedValue(a, k) !== expectedValue(b, k));
}

/** JSON paths at which two input values differ (an array of different length is reported whole). */
export function diffPaths(a: unknown, b: unknown, path: string): string[] {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [path];
    return a.flatMap((x, i) => diffPaths(x, b[i], `${path}[${i}]`));
  }
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(ao), ...Object.keys(bo)])].sort();
    return keys.flatMap((k) => diffPaths(ao[k], bo[k], `${path}.${k}`));
  }
  return a === b ? [] : [path];
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

function assertDiff(actual: readonly string[], expected: readonly string[], msg: string): void {
  assert(sameSet(actual, expected), `${msg}: got [${actual.join(", ")}], want [${expected.join(", ")}]`);
}

/**
 * Raw/spec consistency. C-F4 (§5) is the spec rule, checked with the shared validator. The other
 * checks are generator realism checks, not spec rules: they keep the synthetic data shaped like
 * what a live reader would return. The encoder enforces none of them.
 */
function assertRawMatchesSpec(name: string, spec: SpecJson, raw: RawJson): void {
  const cf4 = checkCF4(spec, raw);
  assert(cf4.length === 0, `${name}: C-F4 holds (${cf4.join("; ")})`);
  if (spec.upgradeClass === "2") assert(raw.f4?.proxyAdminOfToken === spec.aux, `${name}: raw.f4.proxyAdminOfToken == spec.aux`);
  const m = Number(spec.fieldMask);
  if ((m & HAS_SAFE) !== 0) {
    assert(raw.f3?.singletonCodehash === spec.pinnedCodehashes[2], `${name}: raw.f3.singletonCodehash == spec.pinnedCodehashes[2]`);
  }
  if ((m & HAS_OAPP) !== 0) {
    assert(raw.t1 !== undefined && raw.f6 !== undefined, `${name}: raw.f6/t1 present`);
    assert(JSON.stringify(raw.t1.recvLib) === JSON.stringify(raw.f6.recvLib), `${name}: raw.t1.recvLib == raw.f6.recvLib`);
  }
}

// ------------------------------------------------------------------ cases (§5 order)

interface CaseInput {
  name: string;
  description: string;
  spec: SpecJson;
  raw: RawJson;
}

function caseInputs(): CaseInput[] {
  // 1. Every optional field masked, AccessControl F1, U0.
  const c1: CaseInput = {
    name: "all-masked-accesscontrol-u0",
    description:
      "fieldMask = 0: every optional field masked (F0, F2, F3, F5, F6, T1-T3 hash to bytes32(0)); F1 = AccessControl admin set; F4 = U0 (tokenCodehash); MANAGED; eids = [] so tripHash is the MVP constant.",
    spec: mkSpec({
      token: addr("plain.token"),
      upgradeClass: "0",
      pinnedCodehashes: [codehash("plain.codehash.token"), Z32, Z32],
      ensNode: namehash("plain.issuer.eth"),
      fieldMask: mask(),
    }),
    raw: mkRaw({
      f1: { admins: sortAddresses(addrs("plain.admin", 2)) },
      f4: { tokenCodehash: codehash("plain.codehash.token") },
    }),
  };

  // 2. The ANKR shape (not MVP-deployable since P15): U2, AccessControl, HAS_MINTERS, MANAGED, ensNode = namehash("ankr.issuer.eth").
  const ankrAux = addr("ankr.proxyAdmin");
  const ankrAdmins = sortAddresses(addrs("ankr.admin", 3));
  const ankrMinters = sortAddresses(addrs("ankr.minter", 3));
  const c2: CaseInput = {
    name: "mvp-ankr-u2-minters",
    description:
      "MVP ANKR shape: U2 TRANSPARENT_V4 (aux = ProxyAdmin), AccessControl admins (3), HAS_MINTERS (3 minters), MANAGED, ensNode = namehash(\"ankr.issuer.eth\"); admin and minter inputs given already sorted.",
    spec: mkSpec({
      token: addr("ankr.token"),
      aux: ankrAux,
      upgradeClass: "2",
      pinnedCodehashes: [codehash("ankr.codehash.token"), codehash("ankr.codehash.proxyAdmin"), Z32],
      ensNode: namehash("ankr.issuer.eth"),
      fieldMask: mask(HAS_MINTERS),
    }),
    raw: mkRaw({
      f1: { admins: ankrAdmins },
      f2: { minters: ankrMinters },
      f4: {
        tokenCodehash: codehash("ankr.codehash.token"),
        proxyAdmin: ankrAux,
        implementation: addr("ankr.implementation"),
        proxyAdminOfToken: ankrAux,
        proxyAdminOwner: addr("ankr.proxyAdminOwner"),
      },
    }),
  };

  // 3. Case 2 with unsorted admin and minter inputs.
  const c3raw = clone(c2.raw);
  const [a0, a1, a2] = ankrAdmins as [Address, Address, Address];
  const [m0, m1, m2] = ankrMinters as [Address, Address, Address];
  c3raw.f1 = { admins: [a1, a2, a0] };
  c3raw.f2 = { minters: [m2, m0, m1] };
  const c3: CaseInput = {
    name: "mvp-ankr-unsorted-inputs",
    description:
      "Case mvp-ankr-u2-minters with the admin and minter inputs permuted out of order; the encoder sorts address sets, so every hash equals that case.",
    spec: clone(c2.spec),
    raw: mkRaw(c3raw),
  };

  // 4. Empty minter set: HAS_MINTERS with minters = [].
  const c4raw = clone(c2.raw);
  c4raw.f2 = { minters: [] };
  const c4: CaseInput = {
    name: "empty-minter-set",
    description:
      "ANKR spec (HAS_MINTERS on) with minters = []: fh2 = keccak256(abi.encode(address[]([]))) = constants.emptyAddressArrayHash, non-zero and distinct from a masked field.",
    spec: clone(c2.spec),
    raw: mkRaw(c4raw),
  };

  // 5. Ownable F1 in SNAPSHOT mode, U0.
  const c5: CaseInput = {
    name: "ownable-snapshot-u0",
    description:
      "ADMIN_OWNABLE: F1 = (address owner); SNAPSHOT mode (mode = 1, ensNode = 0, rootRegistry = 0); U0.",
    spec: mkSpec({
      rootRegistry: Z,
      token: addr("ownable.token"),
      mode: "1",
      upgradeClass: "0",
      pinnedCodehashes: [codehash("ownable.codehash.token"), Z32, Z32],
      ensNode: Z32,
      fieldMask: mask(ADMIN_OWNABLE),
    }),
    raw: mkRaw({
      f1: { owner: addr("ownable.owner") },
      f4: { tokenCodehash: codehash("ownable.codehash.token") },
    }),
  };

  // 6. All optional fields set, 2 eids, U1. Not MVP.
  const fullAux = addr("full.beacon");
  const fullEids = ["30101", "30184"];
  const fullRecvLib = fullEids.map((e) => addr(`full.recvLib.${e}`));
  const c6: CaseInput = {
    name: "all-optional-two-eids-u1",
    description:
      "fieldMask = HAS_EPOCH|HAS_MINTERS|HAS_SAFE|HAS_OAPP|HAS_CUSTODY (61): every hashed field present; 2 eids (30101, 30184); U1 beacon; custody buckets; Safe owners and modules given unsorted. Not MVP.",
    spec: mkSpec({
      token: addr("full.token"),
      oapp: addr("full.oapp"),
      endpoint: addr("full.endpoint"),
      eids: fullEids,
      safe: addr("full.safe"),
      aux: fullAux,
      upgradeClass: "1",
      pinnedCodehashes: [codehash("full.codehash.token"), codehash("full.codehash.beacon"), codehash("full.codehash.safeSingleton")],
      custody: addrs("full.custody", 2),
      custodyCaps: [(500_000n * 10n ** 18n).toString(), (250_000n * 10n ** 18n).toString()],
      custodyWindow: "86400",
      ensNode: namehash("full.issuer.eth"),
      fieldMask: mask(HAS_EPOCH, HAS_MINTERS, HAS_SAFE, HAS_OAPP, HAS_CUSTODY),
    }),
    raw: mkRaw({
      f0: { epoch: "7" },
      f1: { admins: addrs("full.admin", 2) },
      f2: { minters: addrs("full.minter", 2) },
      f3: {
        singletonCodehash: codehash("full.codehash.safeSingleton"),
        owners: addrs("full.safeOwner", 3),
        threshold: "2",
        modules: addrs("full.safeModule", 2),
        guard: addr("full.safeGuard"),
        fallbackHandler: addr("full.safeFallbackHandler"),
        moduleGuard: Z,
      },
      f4: {
        tokenCodehash: codehash("full.codehash.token"),
        beacon: fullAux,
        implementation: addr("full.implementation"),
        beaconOwner: addr("full.beaconOwner"),
      },
      f5: { delegate: addr("full.delegate") },
      f6: {
        recvLib: fullRecvLib,
        isDefault: [true, false],
        timeoutLib: [Z, addr("full.timeoutLib.30184")],
        expiry: ["0", "1798761600"],
      },
      t1: {
        sendLib: fullEids.map((e) => addr(`full.sendLib.${e}`)),
        sendUln: fullEids.map((e) => bytesOf(`full.sendUln.${e}`, 192)),
        recvLib: fullRecvLib,
        recvUln: fullEids.map((e) => bytesOf(`full.recvUln.${e}`, 192)),
      },
      t2: { executorCfg: fullEids.map((e) => bytesOf(`full.executorCfg.${e}`, 64)) },
      t3: { peer: fullEids.map((e) => peerOf(addr(`full.peer.${e}`))) },
    }),
  };

  // 7. 1 eid with HAS_OAPP, U3. Not MVP.
  const goRecvLib = [addr("glassoapp.recvLib.30184")];
  const c7: CaseInput = {
    name: "oapp-one-eid-u3",
    description:
      "fieldMask = HAS_OAPP (16) with a single eid (30184): F5, F6, T1, T2, T3 present; U3 GLASS (aux = 0, pinnedCodehashes[1] = 0). Not MVP.",
    spec: mkSpec({
      token: addr("glassoapp.token"),
      oapp: addr("glassoapp.oapp"),
      endpoint: addr("glassoapp.endpoint"),
      eids: ["30184"],
      upgradeClass: "3",
      pinnedCodehashes: [codehash("glassoapp.codehash.token"), Z32, Z32],
      ensNode: namehash("glassoapp.issuer.eth"),
      fieldMask: mask(HAS_OAPP),
    }),
    raw: mkRaw({
      f1: { admins: addrs("glassoapp.admin", 1) },
      f4: {
        tokenCodehash: codehash("glassoapp.codehash.token"),
        implementation: addr("glassoapp.implementation"),
        upgradeCount: "2",
      },
      f5: { delegate: addr("glassoapp.delegate") },
      f6: {
        recvLib: goRecvLib,
        isDefault: [true],
        timeoutLib: [Z],
        expiry: ["0"],
      },
      t1: {
        sendLib: [addr("glassoapp.sendLib.30184")],
        sendUln: [bytesOf("glassoapp.sendUln.30184", 192)],
        recvLib: goRecvLib,
        recvUln: [bytesOf("glassoapp.recvUln.30184", 192)],
      },
      t2: { executorCfg: [bytesOf("glassoapp.executorCfg.30184", 64)] },
      t3: { peer: [peerOf(addr("glassoapp.peer.30184"))] },
    }),
  };

  // 8. U1 beacon, nothing else optional.
  const beaconAux = addr("beacon.beacon");
  const c8: CaseInput = {
    name: "beacon-u1-minimal",
    description: "U1 BEACON (aux = beacon, pinnedCodehashes[1] = beacon codehash), fieldMask = 0, AccessControl F1. Not MVP (U1).",
    spec: mkSpec({
      token: addr("beacon.token"),
      aux: beaconAux,
      upgradeClass: "1",
      pinnedCodehashes: [codehash("beacon.codehash.token"), codehash("beacon.codehash.beacon"), Z32],
      ensNode: namehash("beacon.issuer.eth"),
      fieldMask: mask(),
    }),
    raw: mkRaw({
      f1: { admins: addrs("beacon.admin", 1) },
      f4: {
        tokenCodehash: codehash("beacon.codehash.token"),
        beacon: beaconAux,
        implementation: addr("beacon.implementation"),
        beaconOwner: addr("beacon.beaconOwner"),
      },
    }),
  };

  // 9. U3 glass.
  const c9: CaseInput = {
    name: "glass-u3-minimal",
    description: "U3 GLASS: F4 = (tokenCodehash, implementation, upgradeCount); aux = 0; fieldMask = 0. Not MVP (U3).",
    spec: mkSpec({
      token: addr("glass.token"),
      upgradeClass: "3",
      pinnedCodehashes: [codehash("glass.codehash.token"), Z32, Z32],
      ensNode: namehash("glass.issuer.eth"),
      fieldMask: mask(),
    }),
    raw: mkRaw({
      f1: { admins: addrs("glass.admin", 1) },
      f4: {
        tokenCodehash: codehash("glass.codehash.token"),
        implementation: addr("glass.implementation"),
        upgradeCount: "1",
      },
    }),
  };

  // 10. U4 timelock.
  const tlAux = addr("timelock.timelock");
  const c10: CaseInput = {
    name: "timelock-u4-minimal",
    description:
      "U4 TIMELOCKED: F4 = (tokenCodehash, timelock, minDelay = 172800); aux = timelock; fieldMask = 0. Not MVP (U4).",
    spec: mkSpec({
      token: addr("timelock.token"),
      aux: tlAux,
      upgradeClass: "4",
      pinnedCodehashes: [codehash("timelock.codehash.token"), codehash("timelock.codehash.timelock"), Z32],
      ensNode: namehash("timelock.issuer.eth"),
      fieldMask: mask(),
    }),
    raw: mkRaw({
      f1: { admins: addrs("timelock.admin", 1) },
      f4: {
        tokenCodehash: codehash("timelock.codehash.token"),
        timelock: tlAux,
        minDelay: "172800",
      },
    }),
  };

  // 11. Boundaries.
  const bAux = addr("boundary.timelock");
  const bEids = ["30101", "4294967295"];
  const bRecvLib = bEids.map((e) => addr(`boundary.recvLib.${e}`));
  const c11: CaseInput = {
    name: "boundaries-max-widths",
    description:
      "Boundaries: 8 admins and 8 minters (the former per-set MAX_ROLE_MEMBERS, unsorted; 16 in total exceeds the hook's cap of 10, P13); epoch = 2^256-1; eids [30101, 2^32-1]; 10 Safe owners and 10 modules; uint64 max durations (Q, custodyWindow, velocityWindow, bandWindow, G, reopenDecaySecs; T = P = (2^64-1)/3 so V9 holds with equality); uint256 max velocityCap, custodyCaps, expiry and minDelay; uint24 max fee/tick params; empty (0x) and longer-than-32-byte bytes in the ULN and executor configs; U4. An encoding-width case: passes V1-V13 and fails V14 by design (velocityCap >= 2^96, P17); not MVP.",
    spec: mkSpec({
      token: addr("boundary.token"),
      oapp: addr("boundary.oapp"),
      endpoint: addr("boundary.endpoint"),
      eids: bEids,
      safe: addr("boundary.safe"),
      aux: bAux,
      T: U64_THIRD,
      Q: U64_MAX,
      P: U64_THIRD,
      upgradeClass: "4",
      pinnedCodehashes: [codehash("boundary.codehash.token"), codehash("boundary.codehash.timelock"), codehash("boundary.codehash.safeSingleton")],
      custody: addrs("boundary.custody", 2),
      custodyCaps: [U256_MAX, U256_MAX],
      custodyWindow: U64_MAX,
      velocityCap: U256_MAX,
      velocityWindow: U64_MAX,
      maxDropTicks: U24_MAX,
      bandWindow: U64_MAX,
      G: U64_MAX,
      baseFeePips: U24_MAX,
      reopenFeeStartPips: U24_MAX,
      reopenDecaySecs: U64_MAX,
      ensNode: namehash("boundary.issuer.eth"),
      fieldMask: mask(HAS_EPOCH, HAS_MINTERS, HAS_SAFE, HAS_OAPP, HAS_CUSTODY),
    }),
    raw: mkRaw({
      f0: { epoch: U256_MAX },
      f1: { admins: addrs("boundary.admin", 8) },
      f2: { minters: addrs("boundary.minter", 8) },
      f3: {
        singletonCodehash: codehash("boundary.codehash.safeSingleton"),
        owners: addrs("boundary.safeOwner", 10),
        threshold: "10",
        modules: addrs("boundary.safeModule", 10),
        guard: addr("boundary.safeGuard"),
        fallbackHandler: addr("boundary.safeFallbackHandler"),
        moduleGuard: addr("boundary.safeModuleGuard"),
      },
      f4: { tokenCodehash: codehash("boundary.codehash.token"), timelock: bAux, minDelay: U256_MAX },
      f5: { delegate: addr("boundary.delegate") },
      f6: {
        recvLib: bRecvLib,
        isDefault: [false, true],
        timeoutLib: [addr("boundary.timeoutLib.30101"), Z],
        expiry: [U256_MAX, "0"],
      },
      t1: {
        sendLib: bEids.map((e) => addr(`boundary.sendLib.${e}`)),
        sendUln: ["0x", bytesOf("boundary.sendUln.4294967295", 100)],
        recvLib: bRecvLib,
        recvUln: [bytesOf("boundary.recvUln.30101", 33), "0x"],
      },
      t2: { executorCfg: ["0x", bytesOf("boundary.executorCfg.4294967295", 65)] },
      t3: { peer: [codehash("boundary.peer.30101"), `0x${"f".repeat(64)}`] },
    }),
  };

  // 12. Mutation of case 2: one extra minter.
  const c12raw = clone(c2.raw);
  c12raw.f2 = { minters: sortAddresses([...ankrMinters, addr("ankr.minter.attacker")]) };
  const c12: CaseInput = {
    name: "mvp-ankr-extra-minter",
    description: "Mutation of mvp-ankr-u2-minters: one extra minter granted. Only fh2, swapHash and the manifest change.",
    spec: clone(c2.spec),
    raw: mkRaw(c12raw),
  };

  // 13. Masked mutation of case 1: raw.f0.epoch set while HAS_EPOCH is off.
  const c13: CaseInput = {
    name: "all-masked-epoch-ignored",
    description:
      "Masked mutation of all-masked-accesscontrol-u0: raw.f0.epoch is supplied while HAS_EPOCH is off. Masked raw values are ignored, so every hash equals that case.",
    spec: clone(c1.spec),
    raw: mkRaw({ ...clone(c1.raw), f0: { epoch: "42" } }),
  };

  // 14. Mutation of case 2: the ANKR attack (U2 implementation changed).
  const c14raw = clone(c2.raw);
  assert(c14raw.f4 !== undefined, "c2 raw.f4");
  c14raw.f4.implementation = addr("ankr.implementation.attacker");
  const c14: CaseInput = {
    name: "mvp-ankr-implementation-swapped",
    description:
      "ANKR attack: mutation of mvp-ankr-u2-minters with the U2 implementation changed behind the same proxy. Only fh4 changes among the field hashes (so swapHash and the manifest change too).",
    spec: clone(c2.spec),
    raw: mkRaw(c14raw),
  };

  // 15. Case 2 in SNAPSHOT mode.
  const c15: CaseInput = {
    name: "mvp-ankr-snapshot",
    description:
      "mvp-ankr-u2-minters in SNAPSHOT mode (mode = 1, ensNode = 0, rootRegistry = 0). Only specHash (and so the manifest) changes.",
    spec: mkSpec({ ...clone(c2.spec), mode: "1", ensNode: Z32, rootRegistry: Z }),
    raw: clone(c2.raw),
  };

  return [c1, c2, c3, c4, c5, c6, c7, c8, c9, c10, c11, c12, c13, c14, c15];
}

// ------------------------------------------------------------------ build + self-checks

export function buildVectors(): VectorsFile {
  const inputs = caseInputs();
  const cases: VectorCase[] = [];
  for (const c of inputs) {
    assert(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.name), `${c.name}: kebab-case`);
    assert(!cases.some((x) => x.name === c.name), `${c.name}: unique name`);
    const failed = validateSpec(c.spec);
    // Expectation change (P17, 2026-12-04): the width case keeps velocityCap = 2^256-1 to prove max-width encoding,
    // so it fails exactly V14 (velocityCap < 2^96). Every other case passes V1-V14.
    const wantFailed = c.name === "boundaries-max-widths" ? ["V14"] : [];
    assert(failed.join(",") === wantFailed.join(","), `${c.name}: spec fails exactly [${wantFailed.join(",")}] (failed: ${failed.join(",")})`);
    assertRawMatchesSpec(c.name, c.spec, c.raw);
    const expected = computeExpected(c.spec, c.raw);
    const twin = cases.find((x) => diffExpected(x.expected, expected).length === 0);
    cases.push({
      name: c.name,
      description: c.description,
      mvpDeployable: isMvpDeployable(c.spec),
      sameHashesAs: twin === undefined ? "" : twin.name,
      spec: c.spec,
      raw: c.raw,
      expected,
    });
  }

  const at = (i: number): VectorCase => {
    const c = cases[i - 1];
    assert(c !== undefined, `case ${i} exists`);
    return c;
  };
  const [c1, c2, c3, c4, c5, c6, c7, c11, c12, c13, c14, c15] = [1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15].map(at) as [
    VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase, VectorCase,
  ];
  assert(cases.length === 15, "15 cases");

  // sameHashesAs: exactly case 3 -> case 2 and case 13 -> case 1.
  const twins = cases.filter((c) => c.sameHashesAs !== "").map((c) => `${c.name}=${c.sameHashesAs}`);
  assertDiff(twins, [`${c3.name}=${c2.name}`, `${c13.name}=${c1.name}`], "sameHashesAs pairs");

  // Case 1: everything optional masked.
  assert(c1.spec.fieldMask === "0", "case 1 fieldMask = 0");
  for (const i of [0, 2, 3, 5, 6]) assert(c1.expected.fh[i] === ZERO_HASH, `case 1 fh${i} masked`);
  for (const h of c1.expected.th) assert(h === ZERO_HASH, "case 1 th masked");

  // Case 2: MVP shape, sorted inputs.
  // Expectation change (P15, 2026-12-04): U2 is refused in the MVP, so the ANKR U2 shape is no longer MVP-deployable.
  assert(!c2.mvpDeployable, "case 2 (U2) is not MVP-deployable (P15)");
  assert(c2.raw.f1 !== undefined && "admins" in c2.raw.f1 && isSortedAddresses(c2.raw.f1.admins), "case 2 admins sorted");
  assert(c2.raw.f2 !== undefined && isSortedAddresses(c2.raw.f2.minters), "case 2 minters sorted");
  assert(c2.raw.f1.admins.length >= 2 && c2.raw.f2.minters.length >= 2, "case 2 has >= 2 admins and minters");

  // Case 3: genuinely unsorted inputs, same multiset, same spec, identical hashes.
  assert(c3.raw.f1 !== undefined && "admins" in c3.raw.f1, "case 3 admins");
  assert(c3.raw.f2 !== undefined, "case 3 minters");
  assert(!isSortedAddresses(c3.raw.f1.admins), "case 3 admins input NOT sorted");
  assert(!isSortedAddresses(c3.raw.f2.minters), "case 3 minters input NOT sorted");
  assert(sortAddresses(c3.raw.f1.admins).join() === c2.raw.f1.admins.join(), "case 3 admins same set as case 2");
  assert(sortAddresses(c3.raw.f2.minters).join() === c2.raw.f2.minters.join(), "case 3 minters same set as case 2");
  assertDiff(diffPaths(c2.spec, c3.spec, "spec"), [], "case 3 spec == case 2 spec");
  assert(
    diffPaths(c2.raw, c3.raw, "raw").every((p) => p.startsWith("raw.f1.admins[") || p.startsWith("raw.f2.minters[")),
    "case 3 raw differs only in admin/minter order",
  );
  assertDiff(diffExpected(c2.expected, c3.expected), [], "case 3 hashes == case 2");

  // Case 4: present-but-empty minter set.
  const emptyHash = emptyAddressArrayHash();
  assert(c4.raw.f2 !== undefined && c4.raw.f2.minters.length === 0, "case 4 minters = []");
  assert(c4.expected.fh[2] === emptyHash, "case 4 fh2 == emptyAddressArrayHash");
  assert(c4.expected.fh[2] !== ZERO_HASH, "case 4 fh2 != bytes32(0) (masked)");

  // Case 5: ownable + snapshot.
  assert(c5.raw.f1 !== undefined && "owner" in c5.raw.f1 && c5.spec.mode === "1", "case 5 ownable snapshot");

  // Cases 6 and 7 are not MVP.
  assert(!c6.mvpDeployable && !c7.mvpDeployable, "cases 6 and 7 are not MVP");
  assert(Number(c6.spec.fieldMask) === (FIELD_MASK_ALL & ~ADMIN_OWNABLE), "case 6 every optional bit except ADMIN_OWNABLE");
  assert(c6.spec.eids.length === 2 && c7.spec.eids.length === 1, "case 6 has 2 eids, case 7 has 1");
  assert(c6.raw.f3 !== undefined && !isSortedAddresses(c6.raw.f3.owners), "case 6 Safe owners input NOT sorted");

  // Case 11: boundary shapes.
  assert(c11.raw.f1 !== undefined && "admins" in c11.raw.f1 && c11.raw.f1.admins.length === 8, "case 11 8 admins");
  assert(!isSortedAddresses(c11.raw.f1.admins), "case 11 admins input NOT sorted");
  assert(c11.raw.f2?.minters.length === 8, "case 11 8 minters");
  assert(c11.raw.f3?.owners.length === 10 && c11.raw.f3.modules.length === 10, "case 11 10 Safe owners and 10 modules");
  assert(c11.spec.eids.includes("4294967295"), "case 11 eid 2^32-1");
  assert(c11.raw.f0?.epoch === U256_MAX, "case 11 epoch 2^256-1");
  const uln = [...(c11.raw.t1?.sendUln ?? []), ...(c11.raw.t1?.recvUln ?? []), ...(c11.raw.t2?.executorCfg ?? [])];
  assert(uln.includes("0x") && uln.some((b) => (b.length - 2) / 2 > 32), "case 11 empty and > 32-byte bytes");

  // Case 12: one extra minter; only fh2, swapHash, manifest change.
  assertDiff(diffPaths(c2.spec, c12.spec, "spec"), [], "case 12 spec == case 2 spec");
  assertDiff(diffPaths(c2.raw, c12.raw, "raw"), ["raw.f2.minters"], "case 12 raw diff");
  assert(c12.raw.f2?.minters.length === c2.raw.f2.minters.length + 1, "case 12 has exactly one extra minter");
  assertDiff(diffExpected(c2.expected, c12.expected), ["fh[2]", "swapHash", "manifest"], "case 12 hash diff");

  // Case 13: masked raw ignored; hashes equal case 1.
  assertDiff(diffPaths(c1.spec, c13.spec, "spec"), [], "case 13 spec == case 1 spec");
  assertDiff(diffPaths(c1.raw, c13.raw, "raw"), ["raw.f0"], "case 13 raw diff");
  assert((Number(c13.spec.fieldMask) & HAS_EPOCH) === 0, "case 13 HAS_EPOCH off");
  assertDiff(diffExpected(c1.expected, c13.expected), [], "case 13 hashes == case 1");

  // Case 14: implementation swapped; only fh4 (+ swapHash, manifest) change.
  assertDiff(diffPaths(c2.spec, c14.spec, "spec"), [], "case 14 spec == case 2 spec");
  assertDiff(diffPaths(c2.raw, c14.raw, "raw"), ["raw.f4.implementation"], "case 14 raw diff");
  assertDiff(diffExpected(c2.expected, c14.expected), ["fh[4]", "swapHash", "manifest"], "case 14 hash diff");

  // Case 15: snapshot mode; only specHash (+ manifest) change.
  assertDiff(diffPaths(c2.spec, c15.spec, "spec"), ["spec.ensNode", "spec.mode", "spec.rootRegistry"], "case 15 spec diff");
  assertDiff(diffPaths(c2.raw, c15.raw, "raw"), [], "case 15 raw == case 2 raw");
  assertDiff(diffExpected(c2.expected, c15.expected), ["specHash", "manifest"], "case 15 hash diff");
  assert(!c15.mvpDeployable, "case 15 (U2) is not MVP-deployable (P15)");

  // MVP tripHash constant: identical in every case without HAS_OAPP.
  const mvpTrip = c1.expected.tripHash;
  for (const c of cases) {
    if ((Number(c.spec.fieldMask) & HAS_OAPP) === 0) assert(c.expected.tripHash === mvpTrip, `${c.name}: MVP tripHash constant`);
  }
  assert(mvpTrip !== ZERO_HASH, "tripHash is never zero");

  return {
    format: "breakwater.vectors/1",
    fpVersion: "2",
    generatedBy: "packages/fingerprint/scripts/gen-vectors.ts",
    constants: {
      manifestKey: MANIFEST_KEY,
      manifestKeyHash: MANIFEST_KEY_HASH,
      minterRole: MINTER_ROLE,
      emptyAddressArrayHash: emptyHash,
    },
    cases,
  };
}

/** The exact bytes of vectors.json. */
export function renderVectors(): string {
  return `${JSON.stringify(buildVectors(), null, 2)}\n`;
}

// ------------------------------------------------------------------ breakwater.fields schema examples

/** Valid examples: case number (1-based) -> file name and record extras. */
const VALID_FIELDS_EXAMPLES = [
  {
    caseNo: 2,
    file: "fields.case-2-mvp-ankr-u2-minters.json",
    hook: Z,
    poolId: Z32,
    policyHints: {
      note: "Demo ANKR-shaped token with synthetic addresses. Untrusted issuer text: display only.",
      relevantTriggers: ["newAdmin", "newMinter", "implementationChanged", "unverifiableDiff"],
    },
  },
  {
    caseNo: 5,
    file: "fields.case-5-ownable-snapshot-u0.json",
    hook: Z,
    poolId: Z32,
    policyHints: { note: "", relevantTriggers: ["newAdmin", "implementationChanged"] },
  },
  {
    caseNo: 6,
    file: "fields.case-6-all-optional-two-eids-u1.json",
    hook: addr("full.hook"),
    poolId: codehash("full.poolId"),
    policyHints: {
      note: "Every hashed field present (P3 shape, not MVP).",
      relevantTriggers: ["newAdmin", "newMinter", "implementationChanged", "unverifiableDiff", "delegateBecomesEOA", "thresholdLowered", "unknownDVN", "newPeer"],
    },
  },
] as const;

type Mutable = Record<string, any>;

/**
 * Invalid examples: each is the case-2 valid record with exactly one mutation. The file name says
 * what is wrong; test/schemas.test.ts maps each name to the ajv keyword and instancePath it must fail with.
 */
const INVALID_FIELDS_MUTATIONS: readonly (readonly [string, (r: Mutable, v: VectorsFile) => void])[] = [
  ["fields.uppercase-token-address.json", (r) => void (r.token = `0x${String(r.token).slice(2).toUpperCase()}`)],
  ["fields.unknown-top-level-key.json", (r) => void (r.comment = "unknown keys are rejected")],
  ["fields.missing-field-t3.json", (r) => void delete r.fields.T3],
  ["fields.wrong-label-f4.json", (r) => void (r.fields.F4.label = "self-reported")],
  ["fields.masked-field-with-raw-f3.json", (r, v) => void (r.fields.F3.raw = v.cases[5]?.raw.f3)],
  ["fields.masked-field-nonzero-hash-f0.json", (r) => void (r.fields.F0.hash = r.fields.F1.hash)],
  ["fields.present-field-without-raw-f2.json", (r) => void delete r.fields.F2.raw],
  ["fields.f1-raw-owner-and-admins.json", (r) => void (r.fields.F1.raw.owner = r.spec.token)],
  ["fields.note-over-280-chars.json", (r) => void (r.policyHints.note = "x".repeat(281))],
  ["fields.unknown-trigger-hint.json", (r) => void (r.policyHints.relevantTriggers[1] = "priceCrash")],
  ["fields.chainid-as-number.json", (r) => void (r.chainId = 11155111)],
  ["fields.spec-integer-leading-zero.json", (r) => void (r.spec.T = "0300")],
  ["fields.spec-unknown-key.json", (r) => void (r.spec.extra = "0")],
];

/**
 * Invalid examples that are schema-valid but violate the consistency rule C-F4 (§5): the case-2
 * spec and raw with one raw.f4 value changed, every hash recomputed from that raw. Against the
 * manifest of their own hashes they fail verifyFields only with "C-F4:" mismatches.
 */
const CF4_FIELDS_MUTATIONS: readonly (readonly [string, (f4: Mutable) => void])[] = [
  ["fields.cf4-token-codehash-not-pinned.json", (f4) => void (f4.tokenCodehash = codehash("ankr.codehash.token.unpinned"))],
  ["fields.cf4-proxy-admin-not-aux.json", (f4) => void (f4.proxyAdmin = addr("ankr.proxyAdmin.unpinned"))],
];

/** File name -> exact bytes (canonical JSON, no trailing newline, so verifyFields accepts the valid ones as-is). */
export function buildFieldsExamples(v: VectorsFile): { valid: Record<string, string>; invalid: Record<string, string> } {
  const valid: Record<string, string> = {};
  for (const ex of VALID_FIELDS_EXAMPLES) {
    const c = v.cases[ex.caseNo - 1];
    assert(c !== undefined, `fields example case ${ex.caseNo}`);
    const rec = buildFieldsRecord({
      spec: c.spec,
      raw: c.raw,
      hook: ex.hook,
      poolId: ex.poolId,
      policyHints: { note: ex.policyHints.note, relevantTriggers: [...ex.policyHints.relevantTriggers] },
    });
    assert(rec.hashes.swapHash === c.expected.swapHash && rec.hashes.specHash === c.expected.specHash, `${ex.file}: hashes == vectors`);
    valid[ex.file] = canonicalFieldsJson(rec);
  }
  const base = valid["fields.case-2-mvp-ankr-u2-minters.json"];
  assert(base !== undefined, "case-2 fields example");
  const invalid: Record<string, string> = {};
  for (const [file, mutate] of INVALID_FIELDS_MUTATIONS) {
    const r = JSON.parse(base) as Mutable;
    mutate(r, v);
    const text = canonicalize(r);
    assert(text !== base, `${file}: mutation changed the record`);
    invalid[file] = text;
  }
  const c2 = v.cases[1];
  const ex2 = VALID_FIELDS_EXAMPLES[0];
  assert(c2 !== undefined && ex2.caseNo === 2, "case 2 for C-F4 examples");
  for (const [file, mutate] of CF4_FIELDS_MUTATIONS) {
    const raw = clone(c2.raw) as Mutable;
    mutate(raw.f4 as Mutable);
    const rec = buildFieldsRecord({
      spec: c2.spec,
      raw: raw as RawJson,
      hook: ex2.hook,
      poolId: ex2.poolId,
      policyHints: { note: ex2.policyHints.note, relevantTriggers: [...ex2.policyHints.relevantTriggers] },
    });
    const text = canonicalFieldsJson(rec); // schema-valid by construction
    const res = verifyFields(text, formatManifest(rec.hashes.swapHash, rec.hashes.tripHash, rec.hashes.specHash));
    assert(!res.ok && res.mismatches.every((x) => x.startsWith("C-F4: ")), `${file}: fails verifyFields with C-F4 only (${res.mismatches.join("; ")})`);
    invalid[file] = text;
  }
  return { valid, invalid };
}

// ------------------------------------------------------------------ main

const here = fileURLToPath(import.meta.url);
const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === here;

if (isMain) {
  const pkgRoot = resolve(here, "..", "..");
  const out = resolve(pkgRoot, "vectors.json");
  const text = renderVectors();
  writeFileSync(out, text);
  const v = JSON.parse(text) as VectorsFile;
  console.log(`wrote ${out} (${v.cases.length} cases, ${text.length} bytes)`);

  // Regenerate the fields.* schema examples (policy.* examples are hand-written and left alone).
  const ex = buildFieldsExamples(v);
  for (const kind of ["valid", "invalid"] as const) {
    const dir = resolve(pkgRoot, "schemas", "examples", kind);
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) if (/^fields\..*\.json$/.test(f)) rmSync(resolve(dir, f));
    for (const [f, body] of Object.entries(ex[kind])) writeFileSync(resolve(dir, f), body);
    console.log(`wrote ${Object.keys(ex[kind]).length} ${kind} fields examples to ${dir}`);
  }
}
