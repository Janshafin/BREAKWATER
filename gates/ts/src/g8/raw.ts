/**
 * G8 raw-record and spec builders (spike/gate code, NOT production).
 *
 * Turns values read from chain with viem (checksummed addresses, any hex case) into the strict `Raw` / `Spec`
 * inputs of `packages/fingerprint`, which accept lowercase hex only. Values are validated, lowercased and
 * passed through; nothing is sorted, truncated or substituted here (the encoder sorts address sets itself).
 */
import type { Address, Hex, Raw, Spec } from "../../../../packages/fingerprint/src/index.ts";
import { HAS_MINTERS, MANIFEST_KEY_HASH, FP_VERSION, U2 } from "../../../../packages/fingerprint/src/index.ts";

const ANY_CASE_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ANY_CASE_BYTES32 = /^0x[0-9a-fA-F]{64}$/;

export class RawBuildError extends Error {
  override name = "RawBuildError";
}

/** Validates a 20-byte address in any hex case and returns it lowercase. */
export function lowerAddress(v: unknown, path: string): Address {
  if (typeof v !== "string" || !ANY_CASE_ADDRESS.test(v)) throw new RawBuildError(`${path}: not a 20-byte 0x address: ${JSON.stringify(v)}`);
  return v.toLowerCase() as Address;
}

/** Validates a bytes32 in any hex case and returns it lowercase. */
export function lowerBytes32(v: unknown, path: string): Hex {
  if (typeof v !== "string" || !ANY_CASE_BYTES32.test(v)) throw new RawBuildError(`${path}: not a 0x bytes32: ${JSON.stringify(v)}`);
  return v.toLowerCase() as Hex;
}

/** Live U2 raw values as read from chain (role members in on-chain enumeration order). */
export interface RawU2Read {
  admins: readonly string[];
  minters: readonly string[];
  tokenCodehash: string;
  proxyAdmin: string;
  implementation: string;
  proxyAdminOfToken: string;
  proxyAdminOwner: string;
}

/**
 * `Raw` for fieldMask = HAS_MINTERS, upgrade class U2: f1.admins (AccessControl), f2.minters and the exact U2 f4
 * key set. Masked fields are omitted (not set to undefined), as `exactOptionalPropertyTypes` and the encoder's
 * exact-key checks require.
 */
export function buildRawU2(read: RawU2Read): Raw {
  return {
    f1: { admins: read.admins.map((a, i) => lowerAddress(a, `admins[${i}]`)) },
    f2: { minters: read.minters.map((a, i) => lowerAddress(a, `minters[${i}]`)) },
    f4: {
      tokenCodehash: lowerBytes32(read.tokenCodehash, "tokenCodehash"),
      proxyAdmin: lowerAddress(read.proxyAdmin, "proxyAdmin"),
      implementation: lowerAddress(read.implementation, "implementation"),
      proxyAdminOfToken: lowerAddress(read.proxyAdminOfToken, "proxyAdminOfToken"),
      proxyAdminOwner: lowerAddress(read.proxyAdminOwner, "proxyAdminOwner"),
    },
  };
}

/** Demo values of docs/interfaces.md §4 (Plan v3 §F.2): demonstration values, not recommendations. */
export const G8_DEMO = {
  T: 300n,
  Q: 720n,
  P: 150n,
  G: 300n,
  velocityCap: 1_000_000n * 10n ** 18n,
  velocityWindow: 3600n,
  baseFeePips: 3000n,
} as const;

/** The G8 field mask: F2 present; F0/F3/F5/F6/T1..T3 masked; F1 = AccessControl admins (ADMIN_OWNABLE clear). */
export const G8_FIELD_MASK = BigInt(HAS_MINTERS);

export interface G8SpecInput {
  chainId: bigint;
  rootRegistry: string;
  token: string;
  proxyAdmin: string;
  tokenCodehash: string;
  proxyAdminCodehash: string;
  ensNode: string;
}

const ZERO_ADDR: Address = `0x${"0".repeat(40)}`;
const ZERO_B32: Hex = `0x${"0".repeat(64)}`;

/** The 29-parameter §4 spec for the G8 fixture: MANAGED mode, U2 with aux = ProxyAdmin, HAS_MINTERS. */
export function buildG8Spec(i: G8SpecInput): Spec {
  return {
    chainId: i.chainId,
    rootRegistry: lowerAddress(i.rootRegistry, "rootRegistry"),
    token: lowerAddress(i.token, "token"),
    oapp: ZERO_ADDR,
    endpoint: ZERO_ADDR,
    eids: [],
    safe: ZERO_ADDR,
    aux: lowerAddress(i.proxyAdmin, "aux"),
    T: G8_DEMO.T,
    Q: G8_DEMO.Q,
    P: G8_DEMO.P,
    mode: 0n,
    upgradeClass: BigInt(U2),
    pinnedCodehashes: [lowerBytes32(i.tokenCodehash, "pinned[0]"), lowerBytes32(i.proxyAdminCodehash, "pinned[1]"), ZERO_B32],
    custody: [],
    custodyCaps: [],
    custodyWindow: 0n,
    velocityCap: G8_DEMO.velocityCap,
    velocityWindow: G8_DEMO.velocityWindow,
    maxDropTicks: 0n,
    bandWindow: 0n,
    G: G8_DEMO.G,
    baseFeePips: G8_DEMO.baseFeePips,
    reopenFeeStartPips: 0n,
    reopenDecaySecs: 0n,
    ensNode: lowerBytes32(i.ensNode, "ensNode"),
    manifestKeyHash: MANIFEST_KEY_HASH,
    fpVersion: FP_VERSION,
    fieldMask: G8_FIELD_MASK,
  };
}
