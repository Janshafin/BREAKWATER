/**
 * Live control-plane reader (docs/interfaces.md §1-§3): reads the MVP fields of a token and returns
 * the `Raw` object that `fieldHashes(spec, raw)` hashes.
 *
 * MVP scope (Plan v3): F0 (optional), F1, F2 (optional) and F4 (U0 only) are read. F3, F5, F6 and
 * T1-T3 are cut and masked; F7-F9 are rules and are never read.
 *
 * Every read is pinned to one block: `blockNumber` when given, otherwise the block that one
 * `getBlockNumber()` call returns. `getCode` is the first read, so a token without code is refused
 * before any getter is called. Addresses are returned lowercase, in the token's own order (the
 * encoder sorts them).
 *
 * Errors, named after the hook's (IBreakwaterHook) errors and chosen as docs/interfaces.md §2 says.
 * The spec checks are pure and run in this order, before any client call:
 *  1. `UnreadableUpgradePathError` (`UnreadableUpgradePath()`, C2): upgradeClass U1-U4. Per §2 this
 *     class rule keeps its error even when the spec also fails a validity rule.
 *  2. `InvalidSpecError` (`InvalidSpec()`): upgradeClass above 4 (V7), fieldMask bits 6-15 (V1), or
 *     ADMIN_OWNABLE with HAS_MINTERS (V2).
 *  3. `UnsupportedTokenError` (`UnsupportedToken()`): a defined fieldMask bit outside the MVP set
 *     (HAS_SAFE, HAS_OAPP, HAS_CUSTODY).
 * After the single `getCode`:
 *  - `UnreadableUpgradePathError`: the token has no code (mirrors C1 at deploy).
 * During the getter reads:
 *  - `FieldUnreadableError(field)` (`FieldUnreadable(field)`): a getter that fails for any reason, kept
 *    as `cause` (0, 1 or 2); a getter that returns a value of the wrong type; or admins + minters above
 *    MAX_ROLE_MEMBERS (1 or 2).
 * A spec that fails the strict input parsing (non-canonical integers, a non-lowercase token address)
 * throws `EncodingError`. Failures of `getCode` and `getBlockNumber` themselves (RPC errors) are passed
 * through unchanged.
 *
 * Not checked here (constructor-only, §2): the rest of C1 (EIP-7702 designator, DELEGATECALL/CALLCODE
 * walk), C4 (no minters when F2 is masked), C5-C7, and the other V rules.
 */
import { keccak256, parseAbi, type Abi } from "viem";
import { checkAddress, parseUint } from "./encode.ts";
import {
  ADMIN_OWNABLE,
  DEFAULT_ADMIN_ROLE,
  F0,
  F1,
  F2,
  FIELD_MASK_ALL,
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
  constructor(field: number, detail?: string, options?: ErrorOptions) {
    super(`FieldUnreadable(${field})${detail === undefined ? "" : `: ${detail}`}`, options);
    this.field = field;
  }
}

/** The `InvalidSpec()` revert: the spec fails a validity rule (here V1, V2 or V7). */
export class InvalidSpecError extends Error {
  override name = "InvalidSpecError";
  constructor(detail?: string) {
    super(`InvalidSpec()${detail === undefined ? "" : `: ${detail}`}`);
  }
}

/** The `UnsupportedToken()` revert: the spec asks for something the MVP does not read. */
export class UnsupportedTokenError extends Error {
  override name = "UnsupportedTokenError";
  constructor(detail?: string) {
    super(`UnsupportedToken()${detail === undefined ? "" : `: ${detail}`}`);
  }
}

/** The `UnreadableUpgradePath()` revert (C2): the MVP reads upgrade class U0 only. */
export class UnreadableUpgradePathError extends Error {
  override name = "UnreadableUpgradePathError";
  constructor(detail?: string) {
    super(`UnreadableUpgradePath()${detail === undefined ? "" : `: ${detail}`}`);
  }
}

/** The only three client methods the reader uses (a viem PublicClient provides all of them). */
export interface ReadClient {
  readContract(args: {
    address: Address;
    abi: Abi;
    functionName: string;
    args?: readonly unknown[];
    blockNumber?: bigint;
  }): Promise<unknown>;
  getCode(args: { address: Address; blockNumber?: bigint }): Promise<Hex | undefined>;
  getBlockNumber(): Promise<bigint>;
}

const TOKEN_ABI = parseAbi([
  "function controlEpoch() view returns (uint256)",
  "function owner() view returns (address)",
  "function getRoleMemberCount(bytes32 role) view returns (uint256)",
  "function getRoleMember(bytes32 role, uint256 index) view returns (address)",
]);

/** Calls one view function on the token at `block`. Any failure becomes FieldUnreadable(field), with the error as `cause`. */
async function call(
  client: ReadClient,
  token: Address,
  block: bigint,
  field: number,
  functionName: string,
  args?: readonly unknown[],
): Promise<unknown> {
  try {
    return await client.readContract({ address: token, abi: TOKEN_ABI, functionName, ...(args === undefined ? {} : { args }), blockNumber: block });
  } catch (cause) {
    throw new FieldUnreadableError(field, `${functionName}() failed`, { cause });
  }
}

/** Turns a returned value into a lowercase address, or throws FieldUnreadable(field) if it is not one. */
function lowerAddress(v: unknown, field: number): Address {
  if (typeof v !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(v)) throw new FieldUnreadableError(field, "not an address");
  return v.toLowerCase() as Address;
}

/** Reads how many members a role has. */
async function roleCount(client: ReadClient, token: Address, block: bigint, role: Hex, field: number): Promise<bigint> {
  const n = await call(client, token, block, field, "getRoleMemberCount", [role]);
  if (typeof n !== "bigint") throw new FieldUnreadableError(field, "member count is not a uint256");
  return n;
}

/** Reads every member of a role (indices 0..count-1) and lowercases them, keeping the token's order. */
async function roleMembers(client: ReadClient, token: Address, block: bigint, role: Hex, count: bigint, field: number): Promise<Address[]> {
  const reads: Promise<unknown>[] = [];
  for (let i = 0n; i < count; i++) reads.push(call(client, token, block, field, "getRoleMember", [role, i]));
  return (await Promise.all(reads)).map((m) => lowerAddress(m, field));
}

/** Rejects specs the MVP reader cannot read, with the §2 error and precedence (see the file header). Returns the mask. */
function checkSupported(spec: Spec): number {
  const mask = Number(parseUint(spec.fieldMask, 16, "spec.fieldMask"));
  const cls = parseUint(spec.upgradeClass, 8, "spec.upgradeClass");
  if (cls !== BigInt(U0) && cls <= 4n) throw new UnreadableUpgradePathError(`upgradeClass ${cls}: only U0 is readable in the MVP (C2)`);
  if (cls > 4n) throw new InvalidSpecError(`upgradeClass ${cls} is above 4 (V7)`);
  if ((mask & ~FIELD_MASK_ALL) !== 0) {
    throw new InvalidSpecError(`fieldMask 0x${mask.toString(16)} sets undefined bits outside 0x${FIELD_MASK_ALL.toString(16)} (V1)`);
  }
  if ((mask & ADMIN_OWNABLE) !== 0 && (mask & HAS_MINTERS) !== 0) {
    throw new InvalidSpecError("fieldMask sets ADMIN_OWNABLE together with HAS_MINTERS (V2)");
  }
  if ((mask & ~FIELD_MASK_MVP) !== 0) {
    throw new UnsupportedTokenError(`fieldMask 0x${mask.toString(16)} has bits outside the MVP set 0x${FIELD_MASK_MVP.toString(16)}`);
  }
  return mask;
}

/**
 * Reads F0, F1, F2 and F4 of `spec.token` (only those the mask makes present) and returns them as `Raw`.
 * All reads are pinned to `blockNumber`, or to the block one `getBlockNumber()` call returns. See the
 * file header for the errors.
 */
export async function readLiveFields(client: ReadClient, spec: Spec, blockNumber?: bigint): Promise<Raw> {
  const mask = checkSupported(spec);
  const token = checkAddress(spec.token, "spec.token");
  const block = blockNumber ?? (await client.getBlockNumber());
  const raw: Raw = {};

  // F4 first: on a token without code every getter would fail; the hook refuses such a token at deploy (C1).
  const code = await client.getCode({ address: token, blockNumber: block });
  if (code === undefined || code === "0x") throw new UnreadableUpgradePathError("token has no code (C1)");

  if ((mask & HAS_EPOCH) !== 0) {
    const epoch = await call(client, token, block, F0, "controlEpoch");
    if (typeof epoch !== "bigint") throw new FieldUnreadableError(F0, "controlEpoch() is not a uint256");
    raw.f0 = { epoch: epoch.toString() };
  }

  if ((mask & ADMIN_OWNABLE) !== 0) {
    raw.f1 = { owner: lowerAddress(await call(client, token, block, F1, "owner"), F1) };
  }

  // Count both sets first, so an oversized set is refused before any member is read.
  const adminCount = (mask & ADMIN_OWNABLE) === 0 ? await roleCount(client, token, block, DEFAULT_ADMIN_ROLE, F1) : 0n;
  const minterCount = (mask & HAS_MINTERS) !== 0 ? await roleCount(client, token, block, MINTER_ROLE, F2) : 0n;
  const cap = BigInt(MAX_ROLE_MEMBERS);
  if (adminCount > cap) throw new FieldUnreadableError(F1, `${adminCount} admins exceed the cap of ${MAX_ROLE_MEMBERS}`);
  if (adminCount + minterCount > cap) {
    throw new FieldUnreadableError(F2, `${adminCount} admins + ${minterCount} minters exceed the cap of ${MAX_ROLE_MEMBERS}`);
  }

  if ((mask & ADMIN_OWNABLE) === 0) {
    raw.f1 = { admins: await roleMembers(client, token, block, DEFAULT_ADMIN_ROLE, adminCount, F1) };
  }
  if ((mask & HAS_MINTERS) !== 0) {
    raw.f2 = { minters: await roleMembers(client, token, block, MINTER_ROLE, minterCount, F2) };
  }

  raw.f4 = { tokenCodehash: keccak256(code) };
  return raw;
}
