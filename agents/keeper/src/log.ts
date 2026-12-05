/**
 * The keeper's JSON-lines log. One line per evaluated block, in the exact `KeeperLogLine` shape of
 * `@breakwater/mock-chain`: `{ts, block, state, action, reason, txHash}`, in that key order.
 *
 * Only those six fields are ever written: a line is rebuilt from them, so an extra property on the input (a key, a
 * client, an error object) can never reach the output. As a second guard, every registered secret (the CLI
 * registers `KEEPER_PK`, with and without `0x`) is replaced by `[redacted]` in the reason, case-insensitively.
 * Newlines in the reason become spaces, so one entry is always one line.
 *
 * `trip` is refused: the MVP hook has no `trip()` and the keeper never produces it.
 */
import { STATES, type KeeperLogLine, type State } from "@breakwater/mock-chain";
import type { Action, Hash32 } from "./types.ts";

const TX_HASH_RE = /^0x[0-9a-f]{64}$/;
const MAX_REASON = 500;

export class LogLineError extends Error {
  override name = "LogLineError";
}

export interface LogInput {
  /** Block timestamp (Unix seconds). */
  now: bigint;
  block: bigint;
  state: State;
  action: Action;
  reason: string;
  txHash: Hash32 | null;
}

export interface Logger {
  /** Adds a secret to redact from every later line. Values shorter than 16 characters are refused. */
  addSecret(secret: string): void;
  /** Builds, checks and writes one line; returns the line that was written. */
  log(input: LogInput): KeeperLogLine;
}

function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    const escaped = s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "[redacted]");
  }
  return out;
}

/** Builds the six-field line from `input` (nothing else is read), after the checks above. */
export function toLogLine(input: LogInput, secrets: readonly string[] = []): KeeperLogLine {
  const { now, block, state, action, reason, txHash } = input;
  if (typeof now !== "bigint" || now < 0n) throw new LogLineError("ts must be a non-negative bigint");
  if (typeof block !== "bigint" || block < 0n) throw new LogLineError("block must be a non-negative bigint");
  if (!(STATES as readonly string[]).includes(state)) throw new LogLineError(`unknown state ${String(state)}`);
  if (action !== "poke" && action !== "reopen" && action !== "none") throw new LogLineError(`refused action ${String(action)}`);
  if (typeof reason !== "string") throw new LogLineError("reason must be a string");
  if (txHash !== null && !TX_HASH_RE.test(txHash)) throw new LogLineError("txHash must be null or a lowercase 32-byte hash");
  if (txHash !== null && action === "none") throw new LogLineError("a none line cannot carry a txHash");

  let clean = redact(reason, secrets).replace(/[\r\n]+/g, " ");
  if (clean.length > MAX_REASON) clean = `${clean.slice(0, MAX_REASON - 1)}…`;
  return { ts: now.toString(), block: block.toString(), state, action, reason: clean, txHash };
}

/** One JSON line (no trailing newline), keys in `KeeperLogLine` order. */
export function formatLogLine(line: KeeperLogLine): string {
  const { ts, block, state, action, reason, txHash } = line;
  return JSON.stringify({ ts, block, state, action, reason, txHash });
}

/** A logger that writes each line plus `\n` through `write` (stdout or a file in the CLI). */
export function createLogger(write: (chunk: string) => void): Logger {
  const secrets: string[] = [];
  return {
    addSecret(secret: string): void {
      if (typeof secret !== "string" || secret.length < 16) throw new LogLineError("refusing to register a secret shorter than 16 characters");
      const bare = secret.replace(/^0x/i, "");
      for (const s of [secret, bare]) if (!secrets.includes(s)) secrets.push(s);
      secrets.sort((a, b) => b.length - a.length); // longest first, so the 0x form is redacted whole
    },
    log(input: LogInput): KeeperLogLine {
      const line = toLogLine(input, secrets);
      write(`${formatLogLine(line)}\n`);
      return line;
    },
  };
}
