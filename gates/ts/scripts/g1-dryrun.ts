/**
 * M2b gate G1 (ENSv2 Sepolia text record write + read-back): DRY RUN (spike/gate code, NOT production).
 *
 *   npx tsx gates/ts/scripts/g1-dryrun.ts [--port 8549]
 *
 * DRY RUN = a LOCAL anvil fork of Sepolia (public RPC, read-only use). Every write goes to the local fork only, from an
 * IMPERSONATED throwaway address (anvil_impersonateAccount + anvil_setBalance). No key is created, read or used; no
 * environment variable is read; nothing is broadcast to Sepolia.
 *
 * Flow rehearsed against the LIVE deployed ENSv2 code (as forked):
 *   1. MockUSDC.mint (open mint) + approve(ETHRegistrar)
 *   2. own PermissionedResolver: VerifiableFactory.deployProxy(PermissionedResolverImpl, salt,
 *      initialize([{owner, ROLE_SET_TEXT | ROLE_SET_TEXT_ADMIN}], []))
 *   3. ETHRegistrar commit -> wait MIN_COMMITMENT_AGE (anvil time warp) -> register(label, owner, secret, 0, resolver,
 *      1 year, MockUSDC, 0)
 *   4. setText(dnsName, "breakwater.manifest", <204-char manifest>) from the owner; the receipt must carry
 *      TextUpdated(uint256,string,string,string) topic0 0x14cf...4015 (conflict C2)
 *   5. read back through RootRegistry -> ETHRegistry.getResolver(label) -> resolver.resolve(dns, text(node,key))
 *   6. negative: setText from an address with no role reverts (EACUnauthorizedAccountRoles)
 *
 * LIVE MODE (M2b) is deliberately NOT implemented here: it needs the user's "APPROVE M2b" and a signer the user names.
 * The live run will reuse steps 1-6 with a wallet client on Sepolia; this file refuses `--live`.
 * Writes docs/evidence/g1/dryrun-result.json; exits non-zero on any failed check.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  decodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  maxUint256,
  namehash,
  parseAbi,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { rpc, startAnvil } from "../src/anvil.ts";
import { dnsEncode } from "../src/dns.ts";
import { EVIDENCE_G1, SEPOLIA_PUBLIC_RPC } from "../src/paths.ts";

if (process.argv.includes("--live")) {
  console.error("G1 --live is BLOCKED: M2b needs the user's explicit \"APPROVE M2b\" and a named signer. Not implemented in M2a.");
  process.exit(2);
}
const portArg = process.argv.indexOf("--port");
const PORT = portArg >= 0 ? Number(process.argv[portArg + 1]) : 8549;

// Addresses: contracts-v2@07e55a0 deployments/sepolia (docs/evidence/g1/upstream/addresses.md), full form.
const ROOT = "0xb458d6a3a77919449d03e7a6903c26827c1ec43f" as Address;
const ETH_REGISTRY = "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4" as Address;
const ETH_REGISTRAR = "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3" as Address;
const MOCK_USDC = "0x240b0316df57887dbbe58b586508b19e633a14aa" as Address;
const VERIFIABLE_FACTORY = "0xda70306c98e97ece36f997a21368e53298572991" as Address;
const PERMISSIONED_RESOLVER_IMPL = "0x115eb53f0c60696633855f90b138178fb40b2b2c" as Address;
// Source: docs/evidence/g1/upstream/addresses.md:45 (ens contracts-v2 07e55a0 Sepolia deployment)
const UNIVERSAL_RESOLVER_V2 = "0x24e1d8e068620b647ca097f961a61055f4f42d72" as Address;
const TEXT_UPDATED_TOPIC = "0x14cf4389d9a790cb32a054e033d7e3d3b78119dee4fea3c0983aac1db3f54015";
const ROLE_SET_TEXT = 1n << 4n;
const ROLE_SET_TEXT_ADMIN = ROLE_SET_TEXT << 128n;
const MANIFEST_KEY = "breakwater.manifest";

const registrarAbi = parseAbi([
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function isAvailable(string label) view returns (bool)",
  "function makeCommitment(string label,address owner,bytes32 secret,address subregistry,address resolver,uint64 duration,bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function register(string label,address owner,bytes32 secret,address subregistry,address resolver,uint64 duration,address paymentToken,bytes32 referrer)",
]);
const usdcAbi = parseAbi([
  "function mint(address to,uint256 amount)",
  "function approve(address spender,uint256 value) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
]);
const factoryAbi = parseAbi([
  "function deployProxy(address implementation,uint256 salt,bytes data) returns (address)",
  "function predictProxyAddress(address deployer,uint256 salt) view returns (address)",
]);
const resolverAbi = parseAbi([
  "function initialize((address account,uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setText(bytes name,string key,string value)",
  "function resolve(bytes name,bytes data) view returns (bytes)",
]);
const registryAbi = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
]);
const textAbi = parseAbi(["function text(bytes32 node,string key) view returns (string)"]);
const urAbi = parseAbi(["function resolve(bytes name,bytes data) view returns (bytes,address)"]);

const checks: { ok: boolean; what: string }[] = [];
function check(ok: boolean, what: string): void {
  checks.push({ ok, what });
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
}

async function main(): Promise<void> {
  const forkPub = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_PUBLIC_RPC) });
  // The free public RPC occasionally times out (observed once in run-gates.sh): up to 3 attempts, then fail.
  let forkBlock = 0n;
  for (let attempt = 1; ; attempt++) {
    try {
      forkBlock = await forkPub.getBlockNumber({ cacheTime: 0 });
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
      console.log(`public RPC eth_blockNumber attempt ${attempt} failed; retrying`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const anvil = await startAnvil({ port: PORT, forkUrl: SEPOLIA_PUBLIC_RPC, forkBlockNumber: forkBlock, timeoutMs: 90_000, devAccounts: 1 });
  console.log(`anvil fork of Sepolia at block ${forkBlock} (silent, output discarded) on ${anvil.url}`);
  const result: Record<string, unknown> = { mode: "DRY RUN (local anvil fork; impersonated throwaway; nothing broadcast)", forkBlock: forkBlock.toString() };
  try {
    const chain = { ...sepolia, rpcUrls: { default: { http: [anvil.url] } } };
    const pub = createPublicClient({ chain, transport: http(anvil.url) });
    // Throwaway, keyless addresses (derived from labels; nobody holds a key for them).
    const owner = `0x${keccak256(toBytes("breakwater.m2.g1.dryrun.owner")).slice(26)}` as Address;
    const stranger = `0x${keccak256(toBytes("breakwater.m2.g1.dryrun.stranger")).slice(26)}` as Address;
    for (const a of [owner, stranger]) {
      await rpc(anvil.url, "anvil_impersonateAccount", [a]);
      await rpc(anvil.url, "anvil_setBalance", [a, "0x56BC75E2D63100000"]); // 100 ETH on the LOCAL fork only
    }
    const wallet = (from: Address) => createWalletClient({ account: from, chain, transport: http(anvil.url) });
    const send = async (from: Address, to: Address, data: Hex, what: string) => {
      const hash = await wallet(from).sendTransaction({ to, data } as never);
      const r = await pub.waitForTransactionReceipt({ hash });
      check(r.status === "success", `${what}: status ${r.status} (fork block ${r.blockNumber}, gasUsed ${r.gasUsed})`);
      return r;
    };

    const label = `bw-m2-dryrun-${forkBlock.toString(36)}`;
    const name = `${label}.eth`;
    const dns = dnsEncode(name);
    const node = namehash(name);
    result.name = name;
    check(await pub.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: "isAvailable", args: [label] }), `${label} isAvailable`);

    // 1. MockUSDC
    await send(owner, MOCK_USDC, encodeFunctionData({ abi: usdcAbi, functionName: "mint", args: [owner, 1_000_000_000_000n] }), "MockUSDC.mint (open mint)");
    await send(owner, MOCK_USDC, encodeFunctionData({ abi: usdcAbi, functionName: "approve", args: [ETH_REGISTRAR, maxUint256] }), "MockUSDC.approve(ETHRegistrar)");
    const usdcBefore = await pub.readContract({ address: MOCK_USDC, abi: usdcAbi, functionName: "balanceOf", args: [owner] });

    // 2. own PermissionedResolver
    const salt = BigInt(keccak256(toBytes(name)));
    const init = encodeFunctionData({ abi: resolverAbi, functionName: "initialize", args: [[{ account: owner, roleBitmap: ROLE_SET_TEXT | ROLE_SET_TEXT_ADMIN }], []] });
    const predicted = await pub.readContract({ address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: "predictProxyAddress", args: [owner, salt] });
    await send(owner, VERIFIABLE_FACTORY, encodeFunctionData({ abi: factoryAbi, functionName: "deployProxy", args: [PERMISSIONED_RESOLVER_IMPL, salt, init] }), "VerifiableFactory.deployProxy(PermissionedResolverImpl)");
    const resolver = predicted.toLowerCase() as Address;
    check(((await pub.getCode({ address: resolver })) ?? "0x").length > 2, `resolver proxy has code at predicted ${resolver}`);
    result.resolver = resolver;

    // 3. commit / reveal register
    const minAge = await pub.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: "MIN_COMMITMENT_AGE" });
    const secret = keccak256(toBytes(`secret:${name}`));
    const duration = 31_536_000n;
    const zero = "0x0000000000000000000000000000000000000000" as Address;
    const zero32 = `0x${"0".repeat(64)}` as Hex;
    const commitment = await pub.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: "makeCommitment", args: [label, owner, secret, zero, resolver, duration, zero32] });
    await send(owner, ETH_REGISTRAR, encodeFunctionData({ abi: registrarAbi, functionName: "commit", args: [commitment] }), "ETHRegistrar.commit");
    await rpc(anvil.url, "evm_increaseTime", [Number(minAge) + 1]);
    await rpc(anvil.url, "evm_mine", []);
    await send(owner, ETH_REGISTRAR, encodeFunctionData({ abi: registrarAbi, functionName: "register", args: [label, owner, secret, zero, resolver, duration, MOCK_USDC, zero32] }), `ETHRegistrar.register (MIN_COMMITMENT_AGE=${minAge}s, paid in MockUSDC)`);
    const usdcAfter = await pub.readContract({ address: MOCK_USDC, abi: usdcAbi, functionName: "balanceOf", args: [owner] });
    result.mockUsdcPaid = (usdcBefore - usdcAfter).toString();
    check(usdcBefore > usdcAfter, `registration charged MockUSDC: ${usdcBefore - usdcAfter} base units`);
    const onChainResolver = await pub.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "getResolver", args: [label] });
    check(onChainResolver.toLowerCase() === resolver, "ETHRegistry.getResolver(label) == our resolver");

    // 4. setText + TextUpdated topic
    const manifest = `bw1:0x${"11".repeat(32)}:0x${"22".repeat(32)}:0x${"33".repeat(32)}`;
    check(manifest.length === 204, "manifest length 204");
    const rText = await send(owner, resolver, encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns, MANIFEST_KEY, manifest] }), "resolver.setText(dnsName, breakwater.manifest, manifest)");
    const topics = rText.logs.map((l) => l.topics[0]);
    result.setTextTopics = topics;
    check(topics.includes(TEXT_UPDATED_TOPIC), "receipt carries TextUpdated(uint256,string,string,string) topic0 0x14cf...4015");
    check(!topics.includes("0x448bc014f1536726cf8d54ff3d6481ed3cbc683c2591ca204274009afa09b1a1"), "receipt does NOT carry TextChanged(bytes32,string,string,string)");

    // 5. read back through the RootRegistry walk
    const ethReg = await pub.readContract({ address: ROOT, abi: registryAbi, functionName: "getSubregistry", args: ["eth"] });
    check(ethReg.toLowerCase() === ETH_REGISTRY, "RootRegistry.getSubregistry(eth) == ETHRegistry");
    const res = await pub.readContract({ address: ethReg, abi: registryAbi, functionName: "getResolver", args: [label] });
    const out = await pub.readContract({ address: res, abi: resolverAbi, functionName: "resolve", args: [dns, encodeFunctionData({ abi: textAbi, functionName: "text", args: [node, MANIFEST_KEY] })] });
    const [readBack] = decodeAbiParameters([{ type: "string" }], out);
    check(readBack === manifest, "read-back through RootRegistry walk === written manifest");

    // 5b. read back through UniversalResolverV2 (the path the ENS app uses; docs.ens.domains "Sepolia (ENSv2)")
    const textCall = encodeFunctionData({ abi: textAbi, functionName: "text", args: [node, MANIFEST_KEY] });
    try {
      const [urOut, urResolver] = await pub.readContract({ address: UNIVERSAL_RESOLVER_V2, abi: urAbi, functionName: "resolve", args: [dns, textCall] });
      const [urText] = decodeAbiParameters([{ type: "string" }], urOut);
      check(urText === manifest, "read-back through UniversalResolverV2.resolve === written manifest");
      check(urResolver.toLowerCase() === resolver, "UniversalResolverV2 reports our resolver");
    } catch (e) {
      check(false, `UniversalResolverV2.resolve failed: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }

    // 5c. costs that matter for agents: a 204-char manifest read, and a SECOND write (the first one also linked)
    const readGas = await pub.estimateGas({ account: stranger, to: res, data: encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns, textCall] }) });
    result.manifestResolveEstimateGas = readGas.toString();
    console.log(`  info resolve(text, 204-char manifest) eth_estimateGas = ${readGas} (includes 21k intrinsic + calldata; warm after the write)`);
    result.firstSetTextLogs = rText.logs.length;
    const manifest2 = `bw1:0x${"44".repeat(32)}:0x${"55".repeat(32)}:0x${"66".repeat(32)}`;
    const r2 = await send(owner, resolver, encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns, MANIFEST_KEY, manifest2] }), "SECOND resolver.setText (overwrite, same length)");
    result.secondSetTextGas = r2.gasUsed.toString();
    result.firstSetTextGas = rText.gasUsed.toString();
    console.log(`  info setText gasUsed: first ${rText.gasUsed} (${rText.logs.length} logs), second ${r2.gasUsed} (${r2.logs.length} logs)`);

    // 6. negative: a stranger cannot write, and the revert is specifically EACUnauthorizedAccountRoles (0x4b27a133)
    const callRes = await fetch(anvil.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from: stranger, to: resolver, data: encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns, MANIFEST_KEY, "x"] }) }, "latest"] }),
    });
    const callBody = (await callRes.json()) as { result?: string; error?: { data?: string } };
    const revertData = callBody.error?.data ?? "";
    result.strangerRevertData = revertData;
    check(revertData.startsWith("0x4b27a133"), `setText from an address with no role reverts EACUnauthorizedAccountRoles (data ${revertData.slice(0, 10)})`);
  } finally {
    await anvil.stop();
    console.log("anvil stopped");
  }
  const failed = checks.filter((c) => !c.ok).length;
  result.checks = checks;
  result.failed = failed;
  mkdirSync(EVIDENCE_G1, { recursive: true });
  const outPath = resolvePath(EVIDENCE_G1, "dryrun-result.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n");
  console.log(`wrote ${outPath}`);
  console.log(`G1 DRY RUN: ${failed === 0 ? "PASS" : "FAIL"} (${failed} failed checks)`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error("G1 DRY RUN ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
