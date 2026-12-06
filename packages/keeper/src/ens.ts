/**
 * Off-chain read of the issuer's `breakwater.manifest` ENS text record, along the same path and with the same
 * acceptance rules as the hook's `ManifestReader` (contracts/src/lib/ManifestReader.sol) and `_readManifest`
 * (contracts/src/BreakwaterHook.sol L559-566):
 *
 *   1. registry walk (ManifestReader.findResolver): `root.getSubregistry(labels[n-1])` … down to the parent,
 *      then `parent.getResolver(labels[0])`; every hop must return exactly one clean, non-zero address word;
 *   2. record: `resolver.resolve(dnsName, abi.encodeCall(text, (node, "breakwater.manifest")))`, at most
 *      MAX_RET (1024) bytes returned;
 *   3. two-level decode (`bytes` → `string`) and the 204-character parse (`parseManifest` of @breakwater/fingerprint,
 *      the byte-identical mirror of ManifestReader.parseManifest);
 *   4. the hook's own filter (L561): the manifest's specHash must equal the hook's specHash and its tripHash the MVP
 *      trip hash. Only then is it `ok`, which is exactly the hook's `Manifest.ok`.
 *
 * Every call is an `eth_call` pinned to the snapshot block, with a gas cap of ENS_GAS (120 000) plus the call's
 * intrinsic cost, so a resolver that burns gas is "not ok" here as it is on chain (approximately: on chain the cap is
 * on the inner STATICCALL). A revert, an out-of-gas or any other answer the node gives about the call is "not ok"
 * (fail-frozen, as the hook); a transport failure (HTTP, timeout) is thrown, so the tick fails and is retried, and
 * the keeper never decides on a manifest it could not read.
 */
import { parseManifest } from "@breakwater/fingerprint";
import {
  BaseError,
  HttpRequestError,
  TimeoutError,
  decodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  stringToBytes,
  toHex,
  type Hex,
} from "viem";
import type { EnsManifest, Hash32 } from "./types.ts";

export type Address = `0x${string}`;

/** `FieldIds.MANIFEST_KEY`. */
export const MANIFEST_KEY = "breakwater.manifest";
/** `FieldIds.ENS_GAS`: the gas cap of every ENS call in ManifestReader. */
export const ENS_GAS = 120_000n;
/** `FieldIds.MAX_RET`: the largest return accepted. */
export const MAX_RET = 1024;
/** `ManifestReader.MAX_LABELS` (C6) and `MAX_LABEL_LENGTH`. */
export const MAX_LABELS = 3;
export const MAX_LABEL_LENGTH = 63;

const REGISTRY_ABI = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
]);
const RESOLVER_ABI = parseAbi(["function resolve(bytes dnsName, bytes data) view returns (bytes)"]);
const TEXT_ABI = parseAbi(["function text(bytes32 node, string key) view returns (string)"]);

export class EnsNameError extends Error {
  override name = "EnsNameError";
}

/** The issuer name, encoded as ManifestReader.encodeName does. */
export interface EnsName {
  /** Leaf-first, e.g. ["breakwater-demo", "eth"]. */
  labels: readonly string[];
  dnsName: Hex;
  node: Hash32;
}

/** DNS wire name and namehash of leaf-first `labels` (ManifestReader.encodeName). Throws on what C6 refuses. */
export function encodeName(labels: readonly string[]): EnsName {
  if (labels.length === 0 || labels.length > MAX_LABELS) throw new EnsNameError(`ENS name: 1 to ${MAX_LABELS} labels, got ${labels.length}`);
  const parts: number[] = [];
  for (const l of labels) {
    if (typeof l !== "string") throw new EnsNameError("ENS name: every label must be a string");
    const b = stringToBytes(l);
    if (b.length === 0 || b.length > MAX_LABEL_LENGTH) throw new EnsNameError(`ENS name: label length must be 1 to ${MAX_LABEL_LENGTH} bytes`);
    parts.push(b.length, ...b);
  }
  parts.push(0);
  let node = `0x${"0".repeat(64)}` as Hex;
  for (let i = labels.length - 1; i >= 0; i -= 1) {
    const labelHash = keccak256(stringToBytes(labels[i] as string));
    node = keccak256(`0x${node.slice(2)}${labelHash.slice(2)}`);
  }
  return { labels: [...labels], dnsName: toHex(Uint8Array.from(parts)), node: node.toLowerCase() as Hash32 };
}

/** What `readEnsManifest` needs to know about the hook. */
export interface EnsTarget {
  rootRegistry: Address;
  name: EnsName;
  /** `hook.specHash()` (equal to the spec file's, checked at start-up). */
  specHash: Hash32;
  /** The hook's MVP trip hash (`tripHash([0,0,0], [])`). */
  tripHash: Hash32;
}

/** The one client method the reader uses (a viem PublicClient provides it). */
export interface EnsClient {
  call(args: { to: Address; data: Hex; gas: bigint; blockNumber: bigint }): Promise<{ data?: Hex | undefined }>;
}

/** 21 000 + calldata gas (EIP-2028), so the inner call gets about ENS_GAS, as in BoundedCall. */
export function intrinsicGas(data: Hex): bigint {
  let gas = 21_000n;
  for (let i = 2; i < data.length; i += 2) gas += data.slice(i, i + 2) === "00" ? 4n : 16n;
  return gas;
}

/** True if `err` is a transport failure (the node was not reached or did not answer), not an answer about the call. */
export function isTransportError(err: unknown): boolean {
  if (!(err instanceof BaseError)) return true; // not a viem error: unknown, never read as "ENS said no"
  return err.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError) !== null;
}

type Raw = { ok: true; data: Hex } | { ok: false };

/** BoundedCall.tryRead: success with at most MAX_RET bytes. Transport failures are thrown. */
async function boundedCall(client: EnsClient, to: Address, data: Hex, block: bigint): Promise<Raw> {
  try {
    const r = await client.call({ to, data, gas: ENS_GAS + intrinsicGas(data), blockNumber: block });
    const out = r.data ?? "0x";
    if ((out.length - 2) / 2 > MAX_RET) return { ok: false };
    return { ok: true, data: out };
  } catch (err) {
    if (isTransportError(err)) throw err;
    return { ok: false };
  }
}

/** ManifestReader._tryNonZeroAddress: exactly one 32-byte word, clean high bits, non-zero. */
function cleanAddress(data: Hex): Address | null {
  if (data.length !== 66) return null;
  if (!/^0x0{24}[0-9a-fA-F]{40}$/.test(data)) return null;
  const a = `0x${data.slice(26).toLowerCase()}` as Address;
  return /^0x0{40}$/.test(a) ? null : a;
}

const invalid = (why: string): EnsManifest => ({ kind: "invalid", why });

/** Reads and checks the manifest at `block`. Never returns `ok` for anything the hook would not accept. */
export async function readEnsManifest(client: EnsClient, t: EnsTarget, block: bigint): Promise<EnsManifest> {
  const labels = t.name.labels;
  let registry: Address = t.rootRegistry;
  for (let i = labels.length - 1; i > 0; i -= 1) {
    const r = await boundedCall(client, registry, encodeFunctionData({ abi: REGISTRY_ABI, functionName: "getSubregistry", args: [labels[i] as string] }), block);
    const next = r.ok ? cleanAddress(r.data) : null;
    if (next === null) return invalid(`no subregistry for "${labels[i] as string}"`);
    registry = next;
  }
  const rr = await boundedCall(client, registry, encodeFunctionData({ abi: REGISTRY_ABI, functionName: "getResolver", args: [labels[0] as string] }), block);
  const resolver = rr.ok ? cleanAddress(rr.data) : null;
  if (resolver === null) return invalid(`no resolver for "${labels[0] as string}"`);

  const inner = encodeFunctionData({ abi: TEXT_ABI, functionName: "text", args: [t.name.node, MANIFEST_KEY] });
  const res = await boundedCall(client, resolver, encodeFunctionData({ abi: RESOLVER_ABI, functionName: "resolve", args: [t.name.dnsName, inner] }), block);
  if (!res.ok) return invalid("resolve() failed or returned more than 1024 bytes");

  let text: string;
  try {
    const [bytes] = decodeAbiParameters([{ type: "bytes" }], res.data);
    [text] = decodeAbiParameters([{ type: "string" }], bytes);
  } catch {
    return invalid("resolve() returned data that is not abi.encode(string)");
  }
  if (text === "") return invalid("record unset");
  const m = parseManifest(text);
  if (m === null) return invalid("malformed manifest");
  if (m.specHash !== t.specHash.toLowerCase()) return invalid(`foreign specHash ${m.specHash.slice(0, 10)}…`);
  if (m.tripHash !== t.tripHash.toLowerCase()) return invalid(`foreign tripHash ${m.tripHash.slice(0, 10)}…`);
  return { kind: "ok", swapHash: m.swapHash as Hash32, tripHash: m.tripHash as Hash32 };
}
