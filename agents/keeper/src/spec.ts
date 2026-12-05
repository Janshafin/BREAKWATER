/**
 * The keeper's spec input (the approved D3 plan, flags 4 and 5): the hook has no getters for T, P, Q, G or the
 * token, so the keeper takes the full §4 spec (docs/interfaces.md) as a JSON file and refuses to start unless
 * `specHash(spec)` from `@breakwater/fingerprint` equals `hook.specHash()` on chain, and the spec's mode equals
 * `hook.mode()`.
 *
 * File format: either the bare spec object, or `{ "spec": {...} }` with an optional `"_comment"`. Any other
 * top-level key is refused. In particular a `contracts/config/*.json` file with `variants` is refused: the variant
 * must be applied (and the placeholders filled) before the keeper sees the spec, never silently skipped.
 * Every value is checked by the fingerprint encoder (`parseSpec`: exact keys, ABI types, lowercase addresses).
 */
import { readFileSync } from "node:fs";
import { parseSpec, specHash, type Hex, type Spec } from "@breakwater/fingerprint";
import { MODES, breakwaterHookAbi } from "@breakwater/mock-chain";
import type { Abi } from "viem";
import type { Mode, Timings } from "./types.ts";

export class SpecInputError extends Error {
  override name = "SpecInputError";
}

/** The spec does not belong to this hook. */
export class SpecMismatchError extends Error {
  override name = "SpecMismatchError";
}

export interface KeeperSpec {
  spec: Spec;
  specHash: Hex;
  token: `0x${string}`;
  mode: Mode;
  timings: Timings;
}

const ZERO_ADDRESS = `0x${"0".repeat(40)}`;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Parses and checks a spec (bare or wrapped). Pure: no file, no chain. */
export function parseKeeperSpec(value: unknown): KeeperSpec {
  if (!isObject(value)) throw new SpecInputError("spec: expected a JSON object");
  let raw: unknown = value;
  if (Object.hasOwn(value, "spec")) {
    for (const k of Object.keys(value)) {
      if (k !== "spec" && k !== "_comment") {
        throw new SpecInputError(`spec file: unexpected top-level key "${k}" (allowed: spec, _comment). Apply variants and fill placeholders first.`);
      }
    }
    raw = value.spec;
  }
  if (!isObject(raw)) throw new SpecInputError("spec: expected an object");

  const spec = raw as unknown as Spec;
  let parsed: ReturnType<typeof parseSpec>;
  try {
    parsed = parseSpec(spec);
  } catch (cause) {
    throw new SpecInputError(`spec: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  const mode = MODES[Number(parsed.mode)];
  if (parsed.mode > 1n || mode === undefined) throw new SpecInputError(`spec.mode ${parsed.mode}: expected 0 (MANAGED) or 1 (SNAPSHOT)`);
  if (parsed.token === ZERO_ADDRESS) throw new SpecInputError("spec.token: zero address");
  if (parsed.T === 0n || parsed.P === 0n || parsed.Q === 0n) throw new SpecInputError("spec: T, P and Q must be non-zero");

  return {
    spec,
    specHash: specHash(spec),
    token: parsed.token,
    mode,
    timings: { T: parsed.T, P: parsed.P, Q: parsed.Q, G: parsed.G },
  };
}

/** Reads and parses a spec file. */
export function loadSpecFile(path: string): KeeperSpec {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (cause) {
    throw new SpecInputError(`spec file: cannot read ${path}`, { cause });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new SpecInputError(`spec file: ${path} is not valid JSON`, { cause });
  }
  return parseKeeperSpec(value);
}

/** The one client method `verifySpecOnChain` uses (a viem PublicClient provides it). */
export interface SpecReadClient {
  readContract(args: { address: `0x${string}`; abi: Abi; functionName: string; blockNumber?: bigint }): Promise<unknown>;
}

/** Refuses a spec that is not the hook's: `hook.specHash()` and `hook.mode()` must match. */
export async function verifySpecOnChain(client: SpecReadClient, hook: `0x${string}`, ks: KeeperSpec): Promise<void> {
  const onChain = await client.readContract({ address: hook, abi: breakwaterHookAbi, functionName: "specHash" });
  if (typeof onChain !== "string" || onChain.toLowerCase() !== ks.specHash.toLowerCase()) {
    throw new SpecMismatchError(`specHash mismatch: spec ${ks.specHash}, hook ${String(onChain)}`);
  }
  const modeId = await client.readContract({ address: hook, abi: breakwaterHookAbi, functionName: "mode" });
  if (typeof modeId !== "number" || MODES[modeId] !== ks.mode) {
    throw new SpecMismatchError(`mode mismatch: spec ${ks.mode}, hook ${String(modeId)}`);
  }
}
