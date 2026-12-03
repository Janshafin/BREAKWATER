/**
 * Repo paths for the M2 gate tooling (spike/gate code, NOT production).
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** gates/ts/src -> repo root. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const GATES_TS = resolve(REPO_ROOT, "gates", "ts");
export const G8_FORGE_PROJECT = resolve(REPO_ROOT, "gates", "g8");
export const G8_ARTIFACTS = resolve(REPO_ROOT, "contracts", "out-gates-g8");
export const EVIDENCE_G1 = resolve(REPO_ROOT, "docs", "evidence", "g1");
export const EVIDENCE_G4 = resolve(REPO_ROOT, "docs", "evidence", "g4");
export const EVIDENCE_G8 = resolve(REPO_ROOT, "docs", "evidence", "g8");
export const G4_FACTS_FILE = resolve(GATES_TS, "config", "g4-api-facts.json");

/** Free public Sepolia endpoint, used read-only (eth_call, eth_getCode, eth_getLogs) or as an anvil fork source. */
export const SEPOLIA_PUBLIC_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
