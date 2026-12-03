/**
 * Loads forge artifacts of the gates/g8 project (build output: contracts/out-gates-g8).
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Abi, Hex } from "viem";
import { G8_ARTIFACTS } from "./paths.ts";

export interface Artifact {
  abi: Abi;
  bytecode: Hex;
  path: string;
}

/** Reads `<out>/<sourceFile>/<contract>.json`, e.g. ("ProxyAdmin.sol", "ProxyAdmin"). */
export function loadArtifact(sourceFile: string, contract: string, outDir: string = G8_ARTIFACTS): Artifact {
  const path = resolve(outDir, sourceFile, `${contract}.json`);
  if (!existsSync(path)) throw new Error(`missing forge artifact ${path} (run: cd gates/g8 && forge build)`);
  const j = JSON.parse(readFileSync(path, "utf8")) as { abi?: Abi; bytecode?: { object?: string } };
  const obj = j.bytecode?.object;
  if (!Array.isArray(j.abi) || typeof obj !== "string" || !/^0x[0-9a-fA-F]+$/.test(obj)) {
    throw new Error(`malformed forge artifact ${path}`);
  }
  return { abi: j.abi, bytecode: obj as Hex, path };
}
