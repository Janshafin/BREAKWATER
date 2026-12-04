/**
 * Live control-plane reader (docs/interfaces.md §1-§3): reads the MVP fields of a token and returns
 * the `Raw` object that `fieldHashes(spec, raw)` hashes.
 *
 * MVP scope (Plan v3): F0 (optional), F1, F2 (optional) and F4 (U0 only) are read. F3, F5, F6 and
 * T1-T3 are cut and masked; F7-F9 are rules and are never read. Every read goes to the same block
 * when `blockNumber` is given. Addresses are returned lowercase, in the token's own order (the
 * encoder sorts them). Errors mirror the on-chain ones: `FieldUnreadableError` is `FieldUnreadable(field)`
 * and `UnsupportedTokenError` is `UnsupportedToken()`.
 */
import { keccak256, parseAbi, type Abi } from "viem";
import { checkAddress, parseUint } from "./encode.ts";
import {
  ADMIN_OWNABLE,
  DEFAULT_ADMIN_ROLE,
  F0,
  F1,
  F2,
  F4,
  FIELD_MASK_MVP,
  HAS_EPOCH,
  HAS_MINTERS,
  MAX_ROLE_MEMBERS,
  MINTER_ROLE,
  U0,
} from "./fields.ts";
import type { Address, Hex, Raw, Spec } from "./types.ts";

/** The `FieldUnreadable(field)` revert: a field could not be read, or its set is too large. */
export class FieldUnreadableError extends Error {
  override name = "FieldUnreadableError";
  readonly field: number;
  constructor(field: number, detail?: string) {
    super(`FieldUnreadable(${field})${detail === undefined ? "" : `: ${detail}`}`);
    this.field = field;
  }
}

/** The `UnsupportedToken()` revert: the spec asks for something the MVP does not read. */
export class UnsupportedTokenError extends Error {
  override name = "UnsupportedTokenError";
  constructor(detail?: string) {
    super(`UnsupportedToken()${detail === undefined ? "" : `: ${detail}`}`);
  }
}

/** The only two client methods the reader uses (a viem PublicClient provides both). */
export interface ReadClient {
  readContract(args: {
    address: Address;
    abi: Abi;
    functionName: string;
    args?: readonly unknown[];
    blockNumber?: bigint;
  }): Promise<unknown>;
  getCode(args: { address: Address; blockNumber?: bigint }): Promise<Hex | undefined>;
}

const TOKEN_ABI = parseAbi([
  "function controlEpoch() view returns (uint256)",
  "function owner() view returns (address)",
  "function getRoleMemberCount(bytes32 role) view returns (uint256)",
  "function getRoleMember(bytes32 role, uint256 index) view returns (address)",
]);

/** Makes a `{ blockNumber }` fragment only when a block is pinned, so unpinned calls carry no such key. */
function blockOpt(blockNumber: bigint | undefined): { blockNumber?: bigint } {
  return blockNumber === undefined ? {} : { blockNumber };
}

/** Calls one view function on the token at the pinned block. */
function call(client: ReadClient, token: Address, blockNumber: bigint | undefined, functionName: string, args?: readonly unknown[]): Promise<unknown> {
  return client.readContract({ address: token, abi: TOKEN_ABI, functionName, ...(args === undefined ? {} : { args }), ...blockOpt(blockNumber) });
}

/** Turns a returned value into a lowercase address, or throws FieldUnreadable(field) if it is not one. */
function lowerAddress(v: unknown, field: number): Address {
  if (typeof v !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(v)) throw new FieldUnreadableError(field, "not an address");
  return v.toLowerCase() as Address;
}

/** Reads how many members a role has. */
async function roleCount(client: ReadClient, token: Address, block: bigint | undefined, role: Hex, field: number): Promise<bigint> {
  const n = await call(client, token, block, "getRoleMemberCount", [role]);
  if (typeof n !== "bigint") throw new FieldUnreadableError(field, "member count is not a uint256");
  return n;
}

/** Reads every member of a role (indices 0..count-1) and lowercases them, keeping the token's order. */
async function roleMembers(client: ReadClient, token: Address, block: bigint | undefined, role: Hex, count: bigint, field: number): Promise<Address[]> {
  const reads: Promise<unknown>[] = [];
  for (let i = 0n; i < count; i++) reads.push(call(client, token, block, "getRoleMember", [role, i]));
  return (await Promise.all(reads)).map((m) => lowerAddress(m, field));
}

/** Rejects specs outside the MVP: unknown or cut mask bits, ADMIN_OWNABLE with HAS_MINTERS (V2), and any class but U0. */
function checkSupported(spec: Spec): number {
  const mask = Number(parseUint(spec.fieldMask, 16, "spec.fieldMask"));
  if ((mask & ~FIELD_MASK_MVP) !== 0) {
    throw new UnsupportedTokenError(`fieldMask 0x${mask.toString(16)} has bits outside the MVP set 0x${FIELD_MASK_MVP.toString(16)}`);
  }
  if ((mask & ADMIN_OWNABLE) !== 0 && (mask & HAS_MINTERS) !== 0) {
    throw new UnsupportedTokenError("fieldMask sets ADMIN_OWNABLE together with HAS_MINTERS (V2)");
  }
  if (parseUint(spec.upgradeClass, 8, "spec.upgradeClass") !== BigInt(U0)) {
    throw new FieldUnreadableError(F4, "only upgrade class U0 is readable in the MVP");
  }
  return mask;
}

/**
 * Reads F0, F1, F2 and F4 of `spec.token` (only those the mask makes present) and returns them as `Raw`.
 * Throws UnsupportedTokenError for an out-of-MVP mask, FieldUnreadableError(4) for a non-U0 class or a codeless token,
 * and FieldUnreadableError(1 or 2) when admins + minters exceed MAX_ROLE_MEMBERS.
 */
export async function readLiveFields(client: ReadClient, spec: Spec, blockNumber?: bigint): Promise<Raw> {
  const mask = checkSupported(spec);
  const token = checkAddress(spec.token, "spec.token");
  const raw: Raw = {};

  if ((mask & HAS_EPOCH) !== 0) {
    const epoch = await call(client, token, blockNumber, "controlEpoch");
    if (typeof epoch !== "bigint") throw new FieldUnreadableError(F0, "controlEpoch() is not a uint256");
    raw.f0 = { epoch: epoch.toString() };
  }

  if ((mask & ADMIN_OWNABLE) !== 0) {
    raw.f1 = { owner: lowerAddress(await call(client, token, blockNumber, "owner"), F1) };
  }

  // Count both sets first, so an oversized set is refused before any member is read.
  const adminCount = (mask & ADMIN_OWNABLE) === 0 ? await roleCount(client, token, blockNumber, DEFAULT_ADMIN_ROLE, F1) : 0n;
  const minterCount = (mask & HAS_MINTERS) !== 0 ? await roleCount(client, token, blockNumber, MINTER_ROLE, F2) : 0n;
  const cap = BigInt(MAX_ROLE_MEMBERS);
  if (adminCount > cap) throw new FieldUnreadableError(F1, `${adminCount} admins exceed the cap of ${MAX_ROLE_MEMBERS}`);
  if (adminCount + minterCount > cap) {
    throw new FieldUnreadableError(F2, `${adminCount} admins + ${minterCount} minters exceed the cap of ${MAX_ROLE_MEMBERS}`);
  }

  if ((mask & ADMIN_OWNABLE) === 0) {
    raw.f1 = { admins: await roleMembers(client, token, blockNumber, DEFAULT_ADMIN_ROLE, adminCount, F1) };
  }
  if ((mask & HAS_MINTERS) !== 0) {
    raw.f2 = { minters: await roleMembers(client, token, blockNumber, MINTER_ROLE, minterCount, F2) };
  }

  const code = await client.getCode({ address: token, ...blockOpt(blockNumber) });
  if (code === undefined || code === "0x") throw new FieldUnreadableError(F4, "token has no code");
  raw.f4 = { tokenCodehash: keccak256(code) };

  return raw;
}
