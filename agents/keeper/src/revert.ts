/**
 * Error reduction for logs and decisions. The plan: "errors are reduced to their decoded error name or a short
 * code". viem error messages can contain the RPC URL (and so an API key), so a message is never returned: only a
 * decoded revert (`FieldUnreadable(2)`) or the error's class name (`HttpRequestError`).
 */
import { BaseError, ContractFunctionRevertedError } from "viem";

export interface Revert {
  name: string;
  args: readonly unknown[];
}

/** The decoded custom error of a contract revert anywhere in `err`'s cause chain, or null. */
export function revertOf(err: unknown): Revert | null {
  if (!(err instanceof BaseError)) return null;
  const found = err.walk((e) => e instanceof ContractFunctionRevertedError);
  if (!(found instanceof ContractFunctionRevertedError) || found.data === undefined) return null;
  return { name: found.data.errorName, args: found.data.args ?? [] };
}

function formatArg(a: unknown): string {
  if (typeof a === "bigint" || typeof a === "number" || typeof a === "boolean") return String(a);
  if (typeof a === "string" && /^0x[0-9a-fA-F]*$/.test(a)) return a.toLowerCase();
  return "?";
}

/** A short, URL-free description: `Name(args)` for a decoded revert, else the error's class name. */
export function shortError(err: unknown): string {
  const r = revertOf(err);
  if (r !== null) return `${r.name}(${r.args.map(formatArg).join(",")})`;
  if (err instanceof Error && /^[A-Za-z][A-Za-z0-9]*$/.test(err.name)) return err.name;
  return "UnknownError";
}
