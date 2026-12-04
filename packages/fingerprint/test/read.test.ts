/**
 * Tests-first for `readLiveFields(client, spec, blockNumber?) -> Raw` (src/read.ts, not written yet).
 *
 * Plan v3 MVP: F0 (optional), F1, F2 (optional), F4 (U0 only) are read. F3, F5, F6 and T1-T3 are
 * cut and masked; F7-F9 are rules and never read. No network: the client is an in-memory mock that
 * records every call, and viem's `getAddress` makes the checksummed addresses a real client returns.
 */
import { readFileSync } from "node:fs";
import { getAddress, keccak256, toHex } from "viem";
import { describe, expect, it } from "vitest";
import { fieldHashes, swapHash } from "../src/encode.ts";
import * as F from "../src/fields.ts";
import { FieldUnreadableError, InvalidSpecError, readLiveFields, UnreadableUpgradePathError, UnsupportedTokenError } from "../src/read.ts";
import type { Address, Hex, Spec, VectorCase, VectorsFile } from "../src/types.ts";

// ------------------------------------------------------------------ vectors + helpers

const V = JSON.parse(readFileSync(new URL("../vectors.json", import.meta.url), "utf8")) as VectorsFile;
const byName = (n: string): VectorCase => {
  const c = V.cases.find((x) => x.name === n);
  if (c === undefined) throw new Error(`no case ${n}`);
  return c;
};

type Client = Parameters<typeof readLiveFields>[0];

const CODE: Hex = "0x6080604052348015600f57600080fd5b50603f80601d6000396000f3fe";
const CODE_HASH: Hex = keccak256(CODE);
const BLOCK = 4242n;
/** What the mock's getBlockNumber() returns: the block an unpinned read must pin to. */
const LATEST = 9999n;

/** A deterministic address whose EIP-55 form differs from its lowercase form (so lowercasing is observable). */
function mixed(seed: string): Address {
  for (let i = 0; ; i++) {
    const lower = `0x${keccak256(toHex(`${seed}/${i}`)).slice(26)}` as Address;
    const checksummed = getAddress(lower);
    if (checksummed !== lower) return checksummed;
  }
}
const addrs = (prefix: string, n: number): Address[] => Array.from({ length: n }, (_, i) => mixed(`${prefix}${i}`));
const lower = (xs: readonly string[]): string[] => xs.map((x) => x.toLowerCase());

interface Call {
  kind: "readContract" | "getCode";
  functionName?: string;
  args?: readonly unknown[];
  address: string;
  blockNumber: bigint | undefined;
}

interface World {
  owner?: Address;
  admins?: readonly Address[];
  minters?: readonly Address[];
  epoch?: bigint;
  /** What `getCode` returns. `"absent"` returns undefined (viem's answer for no code). */
  code?: Hex | "absent";
  /** Overrides the member count the mock reports (to test the cap without 11 real members). */
  adminCount?: number;
  minterCount?: number;
  /** Per-call override: make a getter throw (a revert) or return a malformed decoded value. */
  hook?: Hook;
}

type Role = "admin" | "minter" | undefined;
type Hook = (functionName: string, role: Role) => { throws: unknown } | { value: unknown } | undefined;

function mockClient(w: World): { client: Client; calls: Call[]; blockReads: () => number } {
  const calls: Call[] = [];
  let blockReads = 0;
  const members = (role: unknown): readonly Address[] => {
    if (typeof role === "string" && role.toLowerCase() === F.DEFAULT_ADMIN_ROLE) return w.admins ?? [];
    if (typeof role === "string" && role.toLowerCase() === F.MINTER_ROLE) return w.minters ?? [];
    throw new Error(`mock: unexpected role ${String(role)}`);
  };
  const client = {
    async readContract(p: { address: string; functionName: string; args?: readonly unknown[]; blockNumber?: bigint }) {
      calls.push({ kind: "readContract", functionName: p.functionName, ...(p.args ? { args: p.args } : {}), address: p.address, blockNumber: p.blockNumber });
      const roleArg = (p.args?.[0] as string | undefined)?.toLowerCase();
      const isAdmin = roleArg === F.DEFAULT_ADMIN_ROLE;
      // Like viem: an eth_call to an address with no code returns "0x", which fails to decode.
      if (w.code === "absent" || w.code === "0x") throw new Error(`mock: ${p.functionName} returned no data ("0x")`);
      const h = w.hook?.(p.functionName, isAdmin ? "admin" : roleArg === F.MINTER_ROLE ? "minter" : undefined);
      if (h !== undefined && "throws" in h) throw h.throws;
      if (h !== undefined) return h.value;
      switch (p.functionName) {
        case "controlEpoch":
          if (w.epoch === undefined) throw new Error("mock: controlEpoch not configured");
          return w.epoch;
        case "owner":
          if (w.owner === undefined) throw new Error("mock: owner not configured");
          return w.owner;
        case "getRoleMemberCount": {
          const override = isAdmin ? w.adminCount : w.minterCount;
          return BigInt(override ?? members(p.args?.[0]).length);
        }
        case "getRoleMember":
          return members(p.args?.[0])[Number(p.args?.[1])];
        default:
          throw new Error(`mock: unexpected call ${p.functionName}`);
      }
    },
    async getCode(p: { address: string; blockNumber?: bigint }) {
      calls.push({ kind: "getCode", address: p.address, blockNumber: p.blockNumber });
      return w.code === "absent" ? undefined : (w.code ?? CODE);
    },
    async getBlockNumber() {
      blockReads++;
      return LATEST;
    },
  };
  return { client: client as unknown as Client, calls, blockReads: () => blockReads };
}

const names = (calls: Call[]): string[] => calls.map((c) => (c.kind === "getCode" ? "getCode" : (c.functionName as string)));
const roleCalls = (calls: Call[], role: string): Call[] =>
  calls.filter((c) => c.functionName?.startsWith("getRole") && (c.args?.[0] as string).toLowerCase() === role);

const TOKEN: Address = "0x8e30bd7f0ecf77dbd967894e304f3ef427525536";

/** A spec with the given mask and class; everything else is irrelevant to reading. */
function specWith(fieldMask: number, upgradeClass = 0, token: Address = TOKEN): Spec {
  return { ...byName("all-masked-accesscontrol-u0").spec, token, fieldMask: String(fieldMask), upgradeClass: String(upgradeClass) };
}

const AC = 0; // AccessControl admins, nothing optional
const ALL_MVP = F.HAS_EPOCH | F.HAS_MINTERS; // AccessControl + epoch + minters

// ------------------------------------------------------------------ F0

describe("F0 controlEpoch()", () => {
  it("reads controlEpoch() only when HAS_EPOCH, returned as a canonical decimal string", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), epoch: 7n });
    const raw = await readLiveFields(client, specWith(F.HAS_EPOCH));
    expect(raw.f0).toEqual({ epoch: "7" });
    const epochCalls = calls.filter((c) => c.functionName === "controlEpoch");
    expect(epochCalls).toHaveLength(1);
    expect(epochCalls[0]?.address.toLowerCase()).toBe(TOKEN);
  });

  it("does not read controlEpoch() and omits f0 when HAS_EPOCH is off", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), epoch: 7n });
    const raw = await readLiveFields(client, specWith(AC));
    expect(names(calls)).not.toContain("controlEpoch");
    expect("f0" in raw).toBe(false);
  });

  it("returns a uint256 maximum epoch exactly", async () => {
    const max = (1n << 256n) - 1n;
    const { client } = mockClient({ admins: addrs("a", 1), epoch: max });
    expect((await readLiveFields(client, specWith(F.HAS_EPOCH))).f0).toEqual({ epoch: max.toString() });
  });
});

// ------------------------------------------------------------------ F1

describe("F1 admins", () => {
  it("AccessControl: reads getRoleMemberCount + getRoleMember(DEFAULT_ADMIN_ROLE, i) for every index", async () => {
    const admins = addrs("adm", 3);
    const { client, calls } = mockClient({ admins });
    const raw = await readLiveFields(client, specWith(AC));
    const adminCalls = roleCalls(calls, F.DEFAULT_ADMIN_ROLE);
    expect(adminCalls.filter((c) => c.functionName === "getRoleMemberCount")).toHaveLength(1);
    expect(adminCalls.filter((c) => c.functionName === "getRoleMember").map((c) => c.args?.[1])).toEqual([0n, 1n, 2n]);
    expect(raw.f1).toEqual({ admins: lower(admins) });
    expect(names(calls)).not.toContain("owner");
  });

  it("AccessControl: keeps the token's order (no sorting), the encoder sorts later", async () => {
    const admins = addrs("ord", 4);
    const reversed = [...lower(admins)].sort().reverse() as Address[];
    const { client } = mockClient({ admins: reversed.map((a) => getAddress(a)) });
    const raw = await readLiveFields(client, specWith(AC));
    expect(raw.f1).toEqual({ admins: reversed });
  });

  it("AccessControl: an empty admin set reads as an empty array, not an error", async () => {
    const { client } = mockClient({ admins: [] });
    expect((await readLiveFields(client, specWith(AC))).f1).toEqual({ admins: [] });
  });

  it("ADMIN_OWNABLE: reads owner() only, returns { owner } with no admins key, makes no role calls", async () => {
    const owner = mixed("owner");
    const { client, calls } = mockClient({ owner });
    const raw = await readLiveFields(client, specWith(F.ADMIN_OWNABLE));
    expect(raw.f1).toEqual({ owner: owner.toLowerCase() });
    expect(raw.f1).not.toHaveProperty("admins");
    expect(calls.filter((c) => c.functionName?.startsWith("getRole"))).toHaveLength(0);
    expect(calls.filter((c) => c.functionName === "owner")).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ F2

describe("F2 minters", () => {
  it("HAS_MINTERS: reads MINTER_ROLE members, lowercased, in the token's order", async () => {
    const minters = addrs("min", 2);
    const { client, calls } = mockClient({ admins: addrs("a", 1), minters });
    const raw = await readLiveFields(client, specWith(F.HAS_MINTERS));
    expect(raw.f2).toEqual({ minters: lower(minters) });
    expect(roleCalls(calls, F.MINTER_ROLE).filter((c) => c.functionName === "getRoleMember")).toHaveLength(2);
  });

  it("HAS_MINTERS with an empty set returns { minters: [] } (present-but-empty, not masked)", async () => {
    const { client } = mockClient({ admins: addrs("a", 1), minters: [] });
    expect((await readLiveFields(client, specWith(F.HAS_MINTERS))).f2).toEqual({ minters: [] });
  });

  it("without HAS_MINTERS: never touches MINTER_ROLE and omits f2", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), minters: addrs("m", 2) });
    const raw = await readLiveFields(client, specWith(AC));
    expect(roleCalls(calls, F.MINTER_ROLE)).toHaveLength(0);
    expect("f2" in raw).toBe(false);
  });
});

// ------------------------------------------------------------------ F4

describe("F4 upgrade path (U0)", () => {
  it("tokenCodehash is keccak256 of the token's runtime code, via getCode on the token", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1) });
    const raw = await readLiveFields(client, specWith(AC));
    expect(raw.f4).toEqual({ tokenCodehash: CODE_HASH });
    const codeCalls = calls.filter((c) => c.kind === "getCode");
    expect(codeCalls).toHaveLength(1);
    expect(codeCalls[0]?.address.toLowerCase()).toBe(TOKEN);
  });

  // The mock's getters fail on a codeless token (like a real client), so this only passes when getCode runs first.
  it.each([
    ["undefined", "absent" as const, AC],
    ["0x", "0x" as Hex, AC],
    ["undefined, every MVP bit", "absent" as const, F.HAS_EPOCH | F.HAS_MINTERS],
    ["undefined, ownable", "absent" as const, F.ADMIN_OWNABLE],
  ])("throws UnreadableUpgradePathError (C1) when the token has no code (%s), after getCode and before any getter call", async (_l, code, mask) => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), owner: mixed("o"), minters: addrs("m", 1), epoch: 1n, code });
    const err = await readLiveFields(client, specWith(mask)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableUpgradePathError);
    expect(err).not.toBeInstanceOf(FieldUnreadableError);
    expect((err as Error).message).toMatch(/^UnreadableUpgradePath\(\)/);
    expect(names(calls)).toEqual(["getCode"]);
  });

  it("getCode is the first token call", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), minters: addrs("m", 1), epoch: 1n });
    await readLiveFields(client, specWith(ALL_MVP));
    expect(calls[0]?.kind).toBe("getCode");
    expect(calls.filter((c) => c.kind === "getCode")).toHaveLength(1);
  });

  it.each([1, 2, 3, 4])("throws UnreadableUpgradePathError for upgradeClass %i (C2) and makes no client call at all", async (cls) => {
    const { client, calls, blockReads } = mockClient({ admins: addrs("a", 1) });
    const err = await readLiveFields(client, specWith(AC, cls)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableUpgradePathError);
    expect(err).not.toBeInstanceOf(FieldUnreadableError);
    expect((err as Error).message).toMatch(/^UnreadableUpgradePath\(\)/);
    expect(calls).toHaveLength(0);
    expect(blockReads()).toBe(0);
  });

  it.each([5, 6, 255])("throws InvalidSpecError for upgradeClass %i (fails V7) and makes no client call at all", async (cls) => {
    const { client, calls, blockReads } = mockClient({ admins: addrs("a", 1) });
    const err = await readLiveFields(client, specWith(AC, cls)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidSpecError);
    expect(err).not.toBeInstanceOf(UnreadableUpgradePathError);
    expect((err as Error).message).toMatch(/^InvalidSpec\(\)/);
    expect(calls).toHaveLength(0);
    expect(blockReads()).toBe(0);
  });

  it("checks the class before the code: a U2 spec on a codeless token throws UnreadableUpgradePathError with zero calls", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), code: "absent" });
    await expect(readLiveFields(client, specWith(AC, 2))).rejects.toBeInstanceOf(UnreadableUpgradePathError);
    expect(calls).toHaveLength(0);
  });

  it("UnreadableUpgradePathError is an Error with its own name", () => {
    const e = new UnreadableUpgradePathError();
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("UnreadableUpgradePathError");
  });
});

// ------------------------------------------------------------------ masked fields are never read

describe("masked fields are never read", () => {
  it("mask 0: only the admin reads and getCode happen; the result has exactly f1 and f4", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 2), epoch: 9n, minters: addrs("m", 2), owner: mixed("o") });
    const raw = await readLiveFields(client, specWith(0));
    expect(Object.keys(raw).sort()).toEqual(["f1", "f4"]);
    expect(names(calls)).not.toContain("controlEpoch");
    expect(names(calls)).not.toContain("owner");
    expect(roleCalls(calls, F.MINTER_ROLE)).toHaveLength(0);
    expect(new Set(names(calls))).toEqual(new Set(["getRoleMemberCount", "getRoleMember", "getCode"]));
  });

  it("HAS_EPOCH | HAS_MINTERS: result has exactly f0, f1, f2, f4 and never f3, f5, f6, t1, t2, t3", async () => {
    const { client } = mockClient({ admins: addrs("a", 1), minters: addrs("m", 1), epoch: 1n });
    const raw = await readLiveFields(client, specWith(ALL_MVP));
    expect(Object.keys(raw).sort()).toEqual(["f0", "f1", "f2", "f4"]);
  });

  it("ADMIN_OWNABLE | HAS_EPOCH: result has exactly f0, f1, f4", async () => {
    const { client } = mockClient({ owner: mixed("o"), epoch: 1n });
    const raw = await readLiveFields(client, specWith(F.ADMIN_OWNABLE | F.HAS_EPOCH));
    expect(Object.keys(raw).sort()).toEqual(["f0", "f1", "f4"]);
  });

  it("only the token address is ever queried (no Safe, LayerZero or custody address)", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 1), minters: addrs("m", 1), epoch: 1n });
    await readLiveFields(client, specWith(ALL_MVP));
    expect(new Set(calls.map((c) => c.address.toLowerCase()))).toEqual(new Set([TOKEN]));
  });
});

// ------------------------------------------------------------------ unsupported masks (throw, no reads)

describe("field masks outside the MVP set", () => {
  const W = { admins: addrs("a", 1), owner: mixed("o"), minters: addrs("m", 1), epoch: 1n };

  // Defined bits the MVP cannot read: UnsupportedToken() (docs/interfaces.md §2).
  const unsupported: [string, number][] = [
    ["HAS_SAFE", F.HAS_SAFE],
    ["HAS_OAPP", F.HAS_OAPP],
    ["HAS_CUSTODY", F.HAS_CUSTODY],
    ["HAS_SAFE mixed with MVP bits", F.HAS_SAFE | F.HAS_EPOCH],
  ];
  it.each(unsupported)("throws UnsupportedTokenError on %s and makes no client call", async (_n, mask) => {
    const { client, calls, blockReads } = mockClient(W);
    const err = await readLiveFields(client, specWith(mask)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnsupportedTokenError);
    expect(err).not.toBeInstanceOf(InvalidSpecError);
    expect(err).not.toBeInstanceOf(FieldUnreadableError);
    expect((err as Error).message).toMatch(/^UnsupportedToken\(\).*fieldMask/i);
    expect(calls).toHaveLength(0);
    expect(blockReads()).toBe(0);
  });

  // Validity-rule failures: InvalidSpec() (V1 undefined bits, V2 ownable with minters).
  const invalid: [string, number][] = [
    ["bit 6 (V1)", 1 << 6],
    ["bit 15 (V1)", 1 << 15],
    ["ADMIN_OWNABLE + HAS_MINTERS (V2)", F.ADMIN_OWNABLE | F.HAS_MINTERS],
  ];
  it.each(invalid)("throws InvalidSpecError on %s and makes no client call", async (_n, mask) => {
    const { client, calls, blockReads } = mockClient(W);
    const err = await readLiveFields(client, specWith(mask)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidSpecError);
    expect(err).not.toBeInstanceOf(UnsupportedTokenError);
    expect(err).not.toBeInstanceOf(FieldUnreadableError);
    expect((err as Error).message).toMatch(/^InvalidSpec\(\).*fieldMask/i);
    expect(calls).toHaveLength(0);
    expect(blockReads()).toBe(0);
  });

  // Precedence (§2): V-rule failures come before UnsupportedToken; classes 1-4 keep UnreadableUpgradePath.
  const precedence: [string, number, number, new (detail?: string) => Error][] = [
    ["bit 6 + HAS_SAFE: V1 beats the non-MVP bit", (1 << 6) | F.HAS_SAFE, 0, InvalidSpecError],
    ["V2 + HAS_OAPP: V2 beats the non-MVP bit", F.ADMIN_OWNABLE | F.HAS_MINTERS | F.HAS_OAPP, 0, InvalidSpecError],
    ["class 5 + HAS_SAFE: V7 beats the non-MVP bit", F.HAS_SAFE, 5, InvalidSpecError],
    ["U2 + bit 6: class 1-4 keeps UnreadableUpgradePath", 1 << 6, 2, UnreadableUpgradePathError],
    ["U1 + HAS_SAFE: class 1-4 keeps UnreadableUpgradePath", F.HAS_SAFE, 1, UnreadableUpgradePathError],
  ];
  it.each(precedence)("%s, with no client call", async (_n, mask, cls, ctor) => {
    const { client, calls, blockReads } = mockClient(W);
    const err = await readLiveFields(client, specWith(mask, cls)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ctor);
    expect(calls).toHaveLength(0);
    expect(blockReads()).toBe(0);
  });

  it("InvalidSpecError is an Error with its own name and an InvalidSpec() message", () => {
    const e = new InvalidSpecError("detail");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("InvalidSpecError");
    expect(e.message).toBe("InvalidSpec(): detail");
    expect(new InvalidSpecError().message).toBe("InvalidSpec()");
  });

  it("does not run the full validateSpec: a spec that breaks other rules (T = 0) still reads", async () => {
    const spec: Spec = { ...specWith(AC), T: "0" };
    const { client } = mockClient({ admins: addrs("a", 1) });
    await expect(readLiveFields(client, spec)).resolves.toBeDefined();
  });
});

// ------------------------------------------------------------------ lowercase

describe("addresses are lowercased", () => {
  it("every address in f1/f2 is lowercase 0x-hex (the encoder rejects checksummed input)", async () => {
    const admins = addrs("adm", 2);
    const minters = addrs("min", 2);
    for (const a of [...admins, ...minters]) expect(a).not.toBe(a.toLowerCase()); // precondition: really checksummed
    const { client } = mockClient({ admins, minters });
    const raw = await readLiveFields(client, specWith(F.HAS_MINTERS));
    const out = [...((raw.f1 as { admins: string[] }).admins), ...(raw.f2?.minters ?? [])];
    expect(out).toHaveLength(4);
    for (const a of out) expect(a).toMatch(/^0x[0-9a-f]{40}$/);
  });

  it("the owner is lowercased", async () => {
    const owner = mixed("own");
    expect(owner).not.toBe(owner.toLowerCase());
    const { client } = mockClient({ owner });
    expect((await readLiveFields(client, specWith(F.ADMIN_OWNABLE))).f1).toEqual({ owner: owner.toLowerCase() });
  });

  it("the output is accepted by the strict encoder", async () => {
    const { client } = mockClient({ admins: addrs("adm", 3), minters: addrs("min", 2), epoch: 5n });
    const spec = specWith(ALL_MVP);
    const raw = await readLiveFields(client, spec);
    expect(() => fieldHashes(spec, raw)).not.toThrow();
  });
});

// ------------------------------------------------------------------ MAX_ROLE_MEMBERS (admins + minters, in total)

describe("MAX_ROLE_MEMBERS = 10 in total", () => {
  it("passes at exactly 10 (4 admins + 6 minters)", async () => {
    const { client } = mockClient({ admins: addrs("a", 4), minters: addrs("m", 6) });
    await expect(readLiveFields(client, specWith(F.HAS_MINTERS))).resolves.toBeDefined();
  });

  it("throws FieldUnreadableError(2) at 11 in total (5 admins + 6 minters) before reading any member", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 5), minters: addrs("m", 6) });
    const err = await readLiveFields(client, specWith(F.HAS_MINTERS)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FieldUnreadableError);
    expect((err as FieldUnreadableError).field).toBe(F.F2);
    expect(calls.filter((c) => c.functionName === "getRoleMember")).toHaveLength(0);
  });

  it("throws FieldUnreadableError(1) when the admins alone exceed 10, before reading any member", async () => {
    const { client, calls } = mockClient({ admins: addrs("a", 11), minters: [] });
    const err = await readLiveFields(client, specWith(F.HAS_MINTERS)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FieldUnreadableError);
    expect((err as FieldUnreadableError).field).toBe(F.F1);
    expect(calls.filter((c) => c.functionName === "getRoleMember")).toHaveLength(0);
  });

  it("without HAS_MINTERS only the admin set counts: 10 admins pass, 11 throw, and MINTER_ROLE is not queried", async () => {
    const ok = mockClient({ admins: addrs("a", 10), minterCount: 99 });
    await expect(readLiveFields(ok.client, specWith(AC))).resolves.toBeDefined();
    expect(roleCalls(ok.calls, F.MINTER_ROLE)).toHaveLength(0);

    const bad = mockClient({ admins: addrs("a", 11), minterCount: 99 });
    const err = await readLiveFields(bad.client, specWith(AC)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FieldUnreadableError);
    expect((err as FieldUnreadableError).field).toBe(F.F1);
  });

  it("ADMIN_OWNABLE: owner() does not count toward the cap", async () => {
    const { client } = mockClient({ owner: mixed("o"), adminCount: 50 });
    await expect(readLiveFields(client, specWith(F.ADMIN_OWNABLE))).resolves.toBeDefined();
  });

  it("MAX_ROLE_MEMBERS is the constant the test assumes", () => {
    expect(F.MAX_ROLE_MEMBERS).toBe(10);
  });
});

// ------------------------------------------------------------------ one block for every read

describe("blockNumber", () => {
  it("passes the same blockNumber to every readContract and getCode call, and never asks for the latest block", async () => {
    const { client, calls, blockReads } = mockClient({ admins: addrs("a", 2), minters: addrs("m", 2), epoch: 3n });
    await readLiveFields(client, specWith(ALL_MVP), BLOCK);
    expect(blockReads()).toBe(0);
    expect(calls.length).toBeGreaterThanOrEqual(1 + 1 + 2 + 1 + 2 + 1); // epoch, admin count+2, minter count+2, code
    expect(calls.some((c) => c.kind === "getCode")).toBe(true);
    expect(calls.some((c) => c.kind === "readContract")).toBe(true);
    for (const c of calls) expect(c.blockNumber, `${c.kind} ${c.functionName ?? ""}`).toBe(BLOCK);
    expect(new Set(calls.map((c) => c.blockNumber)).size).toBe(1);
  });

  it("ADMIN_OWNABLE path also uses the one block", async () => {
    const { client, calls } = mockClient({ owner: mixed("o"), epoch: 3n });
    await readLiveFields(client, specWith(F.ADMIN_OWNABLE | F.HAS_EPOCH), BLOCK);
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls) expect(c.blockNumber).toBe(BLOCK);
  });

  it.each([
    ["AccessControl + epoch + minters", ALL_MVP],
    ["ownable + epoch", F.ADMIN_OWNABLE | F.HAS_EPOCH],
  ])("without a blockNumber (%s): getBlockNumber() is called once and every call is pinned to that block", async (_l, mask) => {
    const { client, calls, blockReads } = mockClient({ admins: addrs("a", 2), minters: addrs("m", 2), owner: mixed("o"), epoch: 3n });
    await readLiveFields(client, specWith(mask));
    expect(blockReads()).toBe(1);
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls) expect(c.blockNumber, `${c.kind} ${c.functionName ?? ""}`).toBe(LATEST);
  });
});

// ------------------------------------------------------------------ getter failures are FieldUnreadable(field)

describe("a failing or malformed getter is FieldUnreadableError(field)", () => {
  const W = { admins: addrs("a", 2), minters: addrs("m", 2), owner: mixed("o"), epoch: 3n };

  const throwing: [string, number, string, Role, number][] = [
    ["controlEpoch()", F.HAS_EPOCH, "controlEpoch", undefined, F.F0],
    ["owner()", F.ADMIN_OWNABLE, "owner", undefined, F.F1],
    ["getRoleMemberCount(DEFAULT_ADMIN_ROLE)", AC, "getRoleMemberCount", "admin", F.F1],
    ["getRoleMember(DEFAULT_ADMIN_ROLE, i)", AC, "getRoleMember", "admin", F.F1],
    ["getRoleMemberCount(MINTER_ROLE)", F.HAS_MINTERS, "getRoleMemberCount", "minter", F.F2],
    ["getRoleMember(MINTER_ROLE, i)", F.HAS_MINTERS, "getRoleMember", "minter", F.F2],
  ];
  it.each(throwing)("a reverting %s throws FieldUnreadableError with the original error as cause", async (_l, mask, fn, role, field) => {
    const revert = new Error(`execution reverted: ${fn}`);
    const { client } = mockClient({ ...W, hook: (f, r) => (f === fn && r === role ? { throws: revert } : undefined) });
    const err = await readLiveFields(client, specWith(mask)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FieldUnreadableError);
    expect((err as FieldUnreadableError).field).toBe(field);
    expect((err as Error).cause).toBe(revert);
  });

  const malformed: [string, number, string, Role, unknown, number][] = [
    ["controlEpoch() as a string", F.HAS_EPOCH, "controlEpoch", undefined, "7", F.F0],
    ["controlEpoch() as a number", F.HAS_EPOCH, "controlEpoch", undefined, 7, F.F0],
    ["owner() as a short hex string", F.ADMIN_OWNABLE, "owner", undefined, "0x1234", F.F1],
    ["owner() as undefined", F.ADMIN_OWNABLE, "owner", undefined, undefined, F.F1],
    ["admin count as a number", AC, "getRoleMemberCount", "admin", 2, F.F1],
    ["admin member as non-hex", AC, "getRoleMember", "admin", `0x${"zz".repeat(20)}`, F.F1],
    ["admin member as undefined (index past the end)", AC, "getRoleMember", "admin", undefined, F.F1],
    ["minter count as a string", F.HAS_MINTERS, "getRoleMemberCount", "minter", "2", F.F2],
    ["minter member as a number", F.HAS_MINTERS, "getRoleMember", "minter", 42, F.F2],
  ];
  it.each(malformed)("%s throws FieldUnreadableError", async (_l, mask, fn, role, value, field) => {
    const { client } = mockClient({ ...W, hook: (f, r) => (f === fn && r === role ? { value } : undefined) });
    const err = await readLiveFields(client, specWith(mask)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FieldUnreadableError);
    expect((err as FieldUnreadableError).field).toBe(field);
  });
});

// ------------------------------------------------------------------ FieldUnreadableError

describe("FieldUnreadableError", () => {
  it("is an Error with a numeric field property", () => {
    const e = new FieldUnreadableError(1);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("FieldUnreadableError");
    expect(typeof e.field).toBe("number");
    expect(e.field).toBe(1);
  });
});

// ------------------------------------------------------------------ end to end: read -> encoder -> vector hashes

describe("readLiveFields output through the existing encoder", () => {
  it("all-masked-accesscontrol-u0: fh1 equals the vector exactly; fh4 is computed from the mocked bytecode", async () => {
    const c = byName("all-masked-accesscontrol-u0");
    const vectorAdmins = (c.raw.f1 as { admins: Address[] }).admins;
    expect(vectorAdmins.length).toBeGreaterThan(1);
    // The token returns checksummed addresses, in reverse order of the vector.
    const returned = [...vectorAdmins].reverse().map((a) => getAddress(a));
    const { client } = mockClient({ admins: returned, code: CODE });

    const raw = await readLiveFields(client, c.spec);
    const { fh } = fieldHashes(c.spec, raw);
    const expectedFh4 = fieldHashes(c.spec, { f1: c.raw.f1 as never, f4: { tokenCodehash: CODE_HASH } }).fh[4];

    expect(fh[1]).toBe(c.expected.fh[1]);
    expect(fh[4]).toBe(expectedFh4);
    expect(fh[4]).not.toBe(c.expected.fh[4]); // the vector's codehash is synthetic, so fh4 legitimately differs
    for (const i of [0, 2, 3, 5, 6]) expect(fh[i], `fh${i}`).toBe(c.expected.fh[i]);

    const sw = swapHash(fh, c.spec.eids);
    const reference = swapHash([...c.expected.fh.slice(0, 4), expectedFh4 as Hex, ...c.expected.fh.slice(5)], c.spec.eids);
    expect(sw).toBe(reference);
  });

  it("ownable-snapshot-u0: fh1 equals the vector exactly; fh4 is computed from the mocked bytecode", async () => {
    const c = byName("ownable-snapshot-u0");
    const vectorOwner = (c.raw.f1 as { owner: Address }).owner;
    const { client } = mockClient({ owner: getAddress(vectorOwner), code: CODE });

    const raw = await readLiveFields(client, c.spec);
    const { fh } = fieldHashes(c.spec, raw);
    const expectedFh4 = fieldHashes(c.spec, { f1: c.raw.f1 as never, f4: { tokenCodehash: CODE_HASH } }).fh[4];

    expect(fh[1]).toBe(c.expected.fh[1]);
    expect(fh[4]).toBe(expectedFh4);
    for (const i of [0, 2, 3, 5, 6]) expect(fh[i], `fh${i}`).toBe(c.expected.fh[i]);
  });

  it("the vector addresses are letters-bearing, so the checksummed mock differs from the lowercase vector", () => {
    const c = byName("all-masked-accesscontrol-u0");
    const admins = (c.raw.f1 as { admins: Address[] }).admins;
    expect(admins.some((a) => getAddress(a) !== a)).toBe(true);
  });
});
