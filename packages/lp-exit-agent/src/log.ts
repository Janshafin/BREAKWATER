/**
 * The LP agent's JSON-lines log: one line per tick, `{ts, block, state, action, reason, to, calldata, txHash}`, in
 * that key order. `to` / `calldata` are the exact transaction a dry-run would send (or a live run sent), else null.
 * A line is rebuilt from those fields only, every registered secret (LP_PK, with and without 0x) is redacted
 * case-insensitively, newlines become spaces and the reason is capped at 500 characters.
 */
import type { State } from "@breakwater/mock-chain";

export type LpAction = "exit" | "mint" | "approve" | "none";

export interface LpLogLine {
  ts: string;
  block: string;
  state: State | "-";
  action: LpAction;
  reason: string;
  to: `0x${string}` | null;
  calldata: `0x${string}` | null;
  txHash: `0x${string}` | null;
}

export interface LpLogInput {
  now: bigint;
  block: bigint;
  state: State | "-";
  action: LpAction;
  reason: string;
  to?: `0x${string}` | null;
  calldata?: `0x${string}` | null;
  txHash: `0x${string}` | null;
}

export interface LpLogger {
  addSecret(secret: string): void;
  log(input: LpLogInput): LpLogLine;
}

const MAX_REASON = 500;

export function createLpLogger(write: (chunk: string) => void): LpLogger {
  const secrets: string[] = [];
  return {
    addSecret(secret: string): void {
      if (secret.length < 16) throw new Error("refusing to register a secret shorter than 16 characters");
      for (const s of [secret, secret.replace(/^0x/i, "")]) if (!secrets.includes(s)) secrets.push(s);
      secrets.sort((a, b) => b.length - a.length);
    },
    log(i: LpLogInput): LpLogLine {
      let reason = String(i.reason);
      for (const s of secrets) reason = reason.replace(new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[redacted]");
      reason = reason.replace(/[\r\n]+/g, " ");
      if (reason.length > MAX_REASON) reason = `${reason.slice(0, MAX_REASON - 1)}…`;
      const hex = (v: unknown): `0x${string}` | null => (typeof v === "string" && /^0x[0-9a-fA-F]*$/.test(v) ? (v as `0x${string}`) : null);
      const line: LpLogLine = {
        ts: i.now.toString(),
        block: i.block.toString(),
        state: i.state,
        action: i.action,
        reason,
        to: hex(i.to),
        calldata: hex(i.calldata),
        txHash: i.txHash,
      };
      write(`${JSON.stringify(line)}\n`);
      return line;
    },
  };
}
