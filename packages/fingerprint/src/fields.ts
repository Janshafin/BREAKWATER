/**
 * Field identifiers, field-mask bits, caps and protocol constants.
 *
 * Mirrors `contracts/src/lib/FieldIds.sol` one-for-one (docs/interfaces.md §1–§2), plus the
 * per-field label/tier table of §6. Hash constants are computed with viem's Keccak-256
 * (never `node:crypto`, whose sha3-256 is NIST SHA3) and pinned in test/vectors.test.ts.
 */
import { keccak256, toBytes } from "viem";
import type { Hex } from "./types.ts";

// ------------------------------------------------------------------ field ids (uint8)
export const F0 = 0; // CONTROL_EPOCH
export const F1 = 1; // ADMIN_SET
export const F2 = 2; // MINTER_SET
export const F3 = 3; // SAFE_CONFIG
export const F4 = 4; // UPGRADE_PATH
export const F5 = 5; // LZ_DELEGATE
export const F6 = 6; // LZ_RECEIVE_LIB
export const F7 = 7; // SUPPLY_VELOCITY (rule, never hashed)
export const F8 = 8; // PRICE_BAND (rule, never hashed)
export const F9 = 9; // CUSTODY_OUTFLOW (rule, never hashed)
export const T1 = 10; // LZ_ULN_CONFIG (trip)
export const T2 = 11; // LZ_EXECUTOR_CONFIG (trip)
export const T3 = 12; // LZ_PEER (trip)

/** Number of swap-tier field hashes (fh0..fh6) in swapHash. */
export const SWAP_FIELD_COUNT = 7;
/** Number of trip-tier field hashes (th1..th3) in tripHash. */
export const TRIP_FIELD_COUNT = 3;

// ------------------------------------------------------------------ upgrade classes (uint8)
export const U0 = 0; // IMMUTABLE
export const U1 = 1; // BEACON
export const U2 = 2; // TRANSPARENT_V4 (OZ 4.9.x)
export const U3 = 3; // GLASS
export const U4 = 4; // TIMELOCKED

// ------------------------------------------------------------------ fieldMask bits (uint16)
export const HAS_EPOCH = 1 << 0;
export const ADMIN_OWNABLE = 1 << 1;
export const HAS_MINTERS = 1 << 2;
export const HAS_SAFE = 1 << 3;
export const HAS_OAPP = 1 << 4;
export const HAS_CUSTODY = 1 << 5;
/** All defined bits; any other bit set is invalid (V1). */
export const FIELD_MASK_ALL = 0x3f;
/** Bits a Plan v3 MVP hook accepts. */
export const FIELD_MASK_MVP = HAS_EPOCH | ADMIN_OWNABLE | HAS_MINTERS;

/** Bitmap over field ids whose label is "authoritative": (1<<F3)|(1<<F4)|(1<<F5)|(1<<F6)|(1<<T1)|(1<<T2). */
export const AUTHORITATIVE_FIELDS = 0x0c78;

// ------------------------------------------------------------------ protocol constants
export const FP_VERSION = 2n;
export const MANIFEST_KEY = "breakwater.manifest";
export const MANIFEST_KEY_HASH: Hex = keccak256(toBytes(MANIFEST_KEY));
export const MANIFEST_LENGTH = 204;
export const MINTER_ROLE: Hex = keccak256(toBytes("MINTER_ROLE"));
export const DEFAULT_ADMIN_ROLE: Hex = `0x${"00".repeat(32)}`;

// ------------------------------------------------------------------ BoundedCall caps
export const GETTER_GAS = 30_000;
export const ENS_GAS = 120_000;
export const MAX_RET = 1024;
export const MAX_RET_LZ_CONFIG = 2048;
/** Admins + minters in total (P13, decided 2026-12-04; was 8 per set). Enforced by the hook, not the encoders. */
export const MAX_ROLE_MEMBERS = 10;
export const MAX_SAFE_OWNERS = 10;
export const MAX_MODULES = 10;
export const MAX_EIDS = 2;
export const MAX_CUSTODY = 2;

// ------------------------------------------------------------------ helpers
/** True iff `fieldId`'s label is "authoritative" (mirrors FieldIds.isAuthoritative). */
export function isAuthoritative(fieldId: number): boolean {
  return Number.isInteger(fieldId) && fieldId >= 0 && fieldId < 16 && (AUTHORITATIVE_FIELDS & (1 << fieldId)) !== 0;
}

// ------------------------------------------------------------------ hashed-field table (§1, §6)
/** The ten hashed fields, as keyed in `breakwater.fields` (§6). */
export const FIELD_KEYS = ["F0", "F1", "F2", "F3", "F4", "F5", "F6", "T1", "T2", "T3"] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export type FieldLabel = "authoritative" | "self-reported";
export type FieldTier = "swap" | "trip";

export interface FieldInfo {
  /** Numeric field id (FieldIds.sol). */
  readonly id: number;
  /** Lowercase key used in `raw` objects (vectors.json `raw.f0`, ... `raw.t3`). */
  readonly rawKey: "f0" | "f1" | "f2" | "f3" | "f4" | "f5" | "f6" | "t1" | "t2" | "t3";
  readonly label: FieldLabel;
  readonly tier: FieldTier;
  /** Position in `fh` (swap tier) or `th` (trip tier). */
  readonly index: number;
  /** fieldMask bit that makes the field present; `null` = always present (F1, F4). */
  readonly presentBit: number | null;
}

export const FIELDS: Readonly<Record<FieldKey, FieldInfo>> = {
  F0: { id: F0, rawKey: "f0", label: "self-reported", tier: "swap", index: 0, presentBit: HAS_EPOCH },
  F1: { id: F1, rawKey: "f1", label: "self-reported", tier: "swap", index: 1, presentBit: null },
  F2: { id: F2, rawKey: "f2", label: "self-reported", tier: "swap", index: 2, presentBit: HAS_MINTERS },
  F3: { id: F3, rawKey: "f3", label: "authoritative", tier: "swap", index: 3, presentBit: HAS_SAFE },
  F4: { id: F4, rawKey: "f4", label: "authoritative", tier: "swap", index: 4, presentBit: null },
  F5: { id: F5, rawKey: "f5", label: "authoritative", tier: "swap", index: 5, presentBit: HAS_OAPP },
  F6: { id: F6, rawKey: "f6", label: "authoritative", tier: "swap", index: 6, presentBit: HAS_OAPP },
  T1: { id: T1, rawKey: "t1", label: "authoritative", tier: "trip", index: 0, presentBit: HAS_OAPP },
  T2: { id: T2, rawKey: "t2", label: "authoritative", tier: "trip", index: 1, presentBit: HAS_OAPP },
  T3: { id: T3, rawKey: "t3", label: "self-reported", tier: "trip", index: 2, presentBit: HAS_OAPP },
};

/** True iff `key` is present (not masked) under `fieldMask` (§2, §3.1, §3.3). */
export function isFieldPresent(key: FieldKey, fieldMask: number): boolean {
  const bit = FIELDS[key].presentBit;
  return bit === null || (fieldMask & bit) !== 0;
}

/** Policy trigger enum (§7). */
export const POLICY_TRIGGERS = [
  "newAdmin",
  "newMinter",
  "implementationChanged",
  "unverifiableDiff",
  "delegateBecomesEOA",
  "thresholdLowered",
  "unknownDVN",
  "newPeer",
] as const;
export type PolicyTrigger = (typeof POLICY_TRIGGERS)[number];
/** MVP triggers (Plan v3 §G). */
export const MVP_TRIGGERS: readonly PolicyTrigger[] = ["newAdmin", "newMinter", "implementationChanged", "unverifiableDiff"];
