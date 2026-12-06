import { createPublicClient, http, encodeFunctionData, decodeAbiParameters, parseAbi, stringToBytes, toHex } from "viem";
import { sepolia } from "viem/chains";
import hookAbi from "./hookAbi.json";
import demoTxs from "./demoTxs.json";
import { HOOK, RESOLVER, DEPLOY_BLOCK, ENS_LABELS, ENS_NODE, MANIFEST_KEY } from "./config.js";

const rpc = import.meta.env.SEPOLIA_RPC_URL;
export const rpcConfigured = Boolean(rpc);
const client = rpc ? createPublicClient({ chain: sepolia, transport: http(rpc, { batch: true, timeout: 15000, retryCount: 1 }) }) : null;
const unavailable = (e) => ({ ok: false, error: String(e?.shortMessage || e?.message || e).split("\n")[0].slice(0, 160) });
const attempt = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return unavailable(e); } };

// ENS manifest: resolver.resolve(dnsName, text(node, key)) -> bytes(abi-encoded string). Same call as the keeper's reader.
function dnsName(labels) {
  const out = [];
  for (const l of labels) { const b = stringToBytes(l); out.push(b.length, ...b); }
  out.push(0);
  return toHex(Uint8Array.from(out));
}
const textAbi = parseAbi(["function text(bytes32 node, string key) view returns (string)"]);
const resolveAbi = parseAbi(["function resolve(bytes dnsName, bytes data) view returns (bytes)"]);

export async function readAll() {
  if (!client) return { configured: false };
  const block = await attempt(() => client.getBlock({ blockTag: "latest" }));
  if (!block.ok) return { configured: true, block, reachable: false };
  const blockNumber = block.value.number;
  const read = (fn, args = []) => attempt(() => client.readContract({ address: HOOK, abi: hookAbi, functionName: fn, args, blockNumber }));
  const [status, live, mode, specHash, isQ] = await Promise.all([read("status"), read("liveSwapHash"), read("mode"), read("specHash"), read("isQuarantined")]);
  const ens = await attempt(async () => {
    const data = encodeFunctionData({ abi: textAbi, functionName: "text", args: [ENS_NODE, MANIFEST_KEY] });
    const raw = await client.readContract({ address: RESOLVER, abi: resolveAbi, functionName: "resolve", args: [dnsName(ENS_LABELS), data], blockNumber });
    // viem already decoded the outer `bytes`; the content is abi.encode(string).
    return decodeAbiParameters([{ type: "string" }], raw)[0];
  });
  // Latest Quarantined(field) event: which field drifted. Best effort; "unavailable" if the RPC refuses the log range.
  const quarantine = await attempt(async () => {
    const logs = await client.getContractEvents({ address: HOOK, abi: hookAbi, eventName: "Quarantined", fromBlock: DEPLOY_BLOCK, toBlock: blockNumber });
    const last = logs[logs.length - 1];
    return last ? { field: Number(last.args.field), block: Number(last.blockNumber), tx: last.transactionHash } : null;
  });
  return { configured: true, reachable: true, block: { ok: true, value: block.value }, status, live, mode, specHash, isQ, ens, quarantine };
}

// Receipt status of every listed demo tx, read from chain (never trusted from the evidence file).
export async function readTxReceipts() {
  if (!client) return { configured: false, rows: demoTxs.map((t) => ({ ...t, onchain: { ok: false, error: "RPC not configured" } })) };
  const rows = await Promise.all(demoTxs.map(async (t) => {
    const r = await attempt(() => client.getTransactionReceipt({ hash: t.hash }));
    return { ...t, onchain: r.ok ? { ok: true, status: r.value.status === "success" ? 1 : 0, block: Number(r.value.blockNumber) } : r };
  }));
  return { configured: true, rows };
}
export { demoTxs };
