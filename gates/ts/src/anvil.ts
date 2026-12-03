/**
 * Local anvil lifecycle for gate scripts (spike/gate code, NOT production).
 *
 * anvil's startup banner prints its dev accounts' signing material, so it is ALWAYS spawned with
 * stdout and stderr discarded (`stdio: "ignore"`) plus `--silent`; nothing it prints is ever read or saved.
 * Transactions go only through anvil's unlocked dev accounts (eth_sendTransaction) or impersonation.
 */
import { spawn, type ChildProcess } from "node:child_process";

export interface AnvilHandle {
  url: string;
  port: number;
  stop: () => Promise<void>;
}

export interface AnvilOptions {
  port: number;
  /** Fork source (read-only use of a public RPC). */
  forkUrl?: string;
  forkBlockNumber?: bigint;
  /** Readiness timeout. */
  timeoutMs?: number;
  /** Number of dev accounts (anvil --accounts). Forks of publicnode need 1: fetching 10 in parallel trips its HTTP/2 limits. */
  devAccounts?: number;
}

/** One JSON-RPC call over fetch; returns `result` or throws. */
export async function rpc(url: string, method: string, params: unknown[] = []): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(`${method}: ${body.error.message ?? "rpc error"}`);
  return body.result;
}

async function answers(url: string): Promise<boolean> {
  try {
    await rpc(url, "eth_chainId");
    return true;
  } catch {
    return false;
  }
}

const live = new Set<ChildProcess>();
let hooked = false;
function hookExit(): void {
  if (hooked) return;
  hooked = true;
  const killAll = (): void => {
    for (const p of live) p.kill("SIGKILL");
  };
  process.on("exit", killAll);
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      killAll();
      process.exit(130);
    });
  }
}

/**
 * Starts a silent anvil on `port`. Refuses if anything already answers JSON-RPC there, so a gate never runs
 * against foreign chain state.
 */
export async function startAnvil(opts: AnvilOptions): Promise<AnvilHandle> {
  const url = `http://127.0.0.1:${opts.port}`;
  if (await answers(url)) throw new Error(`port ${opts.port} already answers JSON-RPC; refusing to reuse a foreign node`);
  const args = ["--silent", "--port", String(opts.port)];
  if (opts.devAccounts !== undefined) args.push("--accounts", String(opts.devAccounts));
  if (opts.forkUrl !== undefined) {
    args.push("--fork-url", opts.forkUrl);
    if (opts.forkBlockNumber !== undefined) args.push("--fork-block-number", opts.forkBlockNumber.toString());
  }
  hookExit();
  const proc = spawn("anvil", args, { stdio: "ignore" });
  live.add(proc);
  let exited = false;
  proc.on("exit", () => {
    exited = true;
    live.delete(proc);
  });
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  while (!(await answers(url))) {
    if (exited) throw new Error("anvil exited before becoming ready");
    if (Date.now() > deadline) {
      proc.kill("SIGKILL");
      throw new Error("anvil did not become ready in time");
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  const stop = async (): Promise<void> => {
    if (exited) return;
    await new Promise<void>((r) => {
      proc.once("exit", () => r());
      proc.kill("SIGTERM");
      setTimeout(() => {
        if (!exited) proc.kill("SIGKILL");
      }, 3000).unref();
    });
  };
  return { url, port: opts.port, stop };
}
