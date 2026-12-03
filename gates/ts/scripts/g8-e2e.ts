/**
 * M2 gate G8: fingerprint end to end against live local chain data (spike/gate code, NOT production).
 *
 *   npx tsx gates/ts/scripts/g8-e2e.ts [--port 8547] [--no-build]
 *
 * 1. `forge build` in gates/g8, then a silent anvil (stdout/stderr discarded; dev accounts used unlocked via
 *    eth_sendTransaction, never with signing material).
 * 2. Deploys: REAL OZ 4.9.6 ERC20 + AccessControlEnumerable implementation behind a REAL OZ 4.9.6
 *    TransparentUpgradeableProxy + ProxyAdmin, 2 admins and 3 minters granted in unsorted order; MOCK ENS registry and
 *    MOCK text resolver; G8OnchainFingerprint (reads the raw fields and hashes them ON CHAIN).
 * 3. TS reads the same raw fields with viem (role getters, eth_getCode -> keccak256, ProxyAdmin getters) at the same
 *    pinned block, builds `Raw` + `Spec`, hashes with packages/fingerprint, and asserts byte equality of every hash.
 * 4. Manifest round trip through the MOCK resolver (TS write via eth_sendTransaction; TS and Solidity read back).
 * 5. Three mutations; both sides must change exactly the expected hashes.
 * Writes docs/evidence/g8/e2e-result.json; exits non-zero on any mismatch.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  decodeAbiParameters,
  encodeFunctionData,
  hexToString,
  http,
  keccak256,
  namehash,
  parseAbi,
  toBytes,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { foundry } from "viem/chains";
import {
  DEFAULT_ADMIN_ROLE,
  MANIFEST_KEY,
  MANIFEST_LENGTH,
  MINTER_ROLE,
  computeExpected,
  isMvpDeployable,
  isSortedAddresses,
  parseManifest,
  validateConsistency,
  validateSpec,
  type Expected,
  type Raw,
  type Spec,
} from "../../../packages/fingerprint/src/index.ts";
import { rpc, startAnvil } from "../src/anvil.ts";
import { loadArtifact } from "../src/artifacts.ts";
import { dnsEncode } from "../src/dns.ts";
import { EVIDENCE_G8, G8_FORGE_PROJECT } from "../src/paths.ts";
import { buildG8Spec, buildRawU2, type RawU2Read } from "../src/g8/raw.ts";
import {
  checkMutation,
  compareHashSets,
  sameAddressList,
  toHashSet,
  type CompareRow,
  type HashKey,
  type HashSet,
  type MutationCheck,
} from "../src/g8/compare.ts";

// ------------------------------------------------------------------ args
const argv = process.argv.slice(2);
const portArg = argv.indexOf("--port");
const PORT = portArg >= 0 ? Number(argv[portArg + 1]) : 8547;
const BUILD = !argv.includes("--no-build");
if (!Number.isInteger(PORT) || PORT <= 0) throw new Error("--port must be a positive integer");

const ENS_NAME = "g8token.issuer.eth";
const failures: string[] = [];
function check(cond: boolean, what: string): void {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures.push(what);
}
const json = (v: unknown): string => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

function toolVersion(cmd: string): string {
  const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
  return (r.stdout ?? "").split("\n")[0]?.trim() ?? "unknown";
}

// ------------------------------------------------------------------ artifacts
if (BUILD) {
  const b = spawnSync("forge", ["build"], { cwd: G8_FORGE_PROJECT, encoding: "utf8" });
  console.log(`$ (cd gates/g8 && forge build) -> exit ${b.status}`);
  if (b.status !== 0) {
    console.error(b.stdout, b.stderr);
    process.exit(1);
  }
}
const A = {
  token: loadArtifact("G8FixtureToken.sol", "G8FixtureToken"),
  proxy: loadArtifact("TransparentUpgradeableProxy.sol", "TransparentUpgradeableProxy"),
  proxyAdmin: loadArtifact("ProxyAdmin.sol", "ProxyAdmin"),
  registry: loadArtifact("MockENS.sol", "MockENSRegistry"),
  resolver: loadArtifact("MockENS.sol", "MockTextResolver"),
  fp: loadArtifact("G8OnchainFingerprint.sol", "G8OnchainFingerprint"),
};
const textAbi = parseAbi(["function text(bytes32 node, string key) view returns (string)"]);

// ------------------------------------------------------------------ main
interface SolRaw {
  admins: readonly Address[];
  minters: readonly Address[];
  tokenCodehash: Hex;
  proxyAdmin: Address;
  implementation: Address;
  proxyAdminOfToken: Address;
  proxyAdminOwner: Address;
}
interface SolHashes {
  fh: readonly Hex[];
  th: readonly Hex[];
  swapHash: Hex;
  tripHash: Hex;
  specHash: Hex;
}
interface StateRecord {
  label: string;
  block: bigint;
  ts: { read: RawU2Read; proxyAdminCodehash: Hex; raw: Raw; spec: Spec; specRuleViolations: string[]; consistency: string[]; mvpDeployable: boolean; expected: Expected; hashes: HashSet };
  sol: { raw: SolRaw; hashes: HashSet; spec: unknown };
  rawEqual: Record<string, boolean>;
  rows: CompareRow[];
  allEqual: boolean;
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const anvil = await startAnvil({ port: PORT });
  console.log(`anvil (silent, output discarded) on ${anvil.url}`);
  try {
    const pub = createPublicClient({ chain: foundry, transport: http(anvil.url) });
    const wallet = (from: Address) => createWalletClient({ account: from, chain: foundry, transport: http(anvil.url) });
    const chainId = await pub.getChainId();
    check(chainId === 31337, `anvil chainId ${chainId} == 31337`);
    const accounts = ((await rpc(anvil.url, "eth_accounts")) as string[]).map((a) => a.toLowerCase() as Address);
    check(accounts.length >= 6, `eth_accounts returned ${accounts.length} unlocked dev accounts (addresses only)`);
    const [deployer, acc1, acc2, , , newOwner] = accounts as [Address, Address, Address, Address, Address, Address];

    async function receiptOk(hash: Hex, what: string): Promise<{ blockNumber: bigint; contractAddress: Address | null }> {
      const r = await pub.waitForTransactionReceipt({ hash });
      check(r.status === "success", `tx ${what} status success (block ${r.blockNumber})`);
      return { blockNumber: r.blockNumber, contractAddress: (r.contractAddress?.toLowerCase() ?? null) as Address | null };
    }
    async function deploy(art: { abi: Abi; bytecode: Hex }, args: readonly unknown[], what: string): Promise<Address> {
      const hash = await wallet(deployer).deployContract({ abi: art.abi, bytecode: art.bytecode, args } as never);
      const r = await receiptOk(hash, `deploy ${what}`);
      if (r.contractAddress === null) throw new Error(`deploy ${what}: no contract address`);
      return r.contractAddress;
    }
    async function send(from: Address, address: Address, abi: Abi, functionName: string, args: readonly unknown[], what: string): Promise<bigint> {
      const hash = await wallet(from).writeContract({ address, abi, functionName, args } as never);
      return (await receiptOk(hash, what)).blockNumber;
    }
    const read = <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[], blockNumber: bigint): Promise<T> =>
      pub.readContract({ address, abi, functionName, args, blockNumber } as never) as Promise<T>;

    // ---------------------------------------------------------------- fixtures
    const admins = [acc1, acc2].sort().reverse(); // descending: enumeration order will be unsorted
    const m = [0, 1, 2].map((i) => `0x${keccak256(toBytes(`g8.e2e.minter.${i}`)).slice(26)}` as Address).sort();
    const minters = [m[2], m[0], m[1]] as Address[]; // neither ascending nor simply reversed
    check(!isSortedAddresses(admins) && !isSortedAddresses(minters), "grant order of admins and minters is unsorted");
    const extraMinter = `0x${keccak256(toBytes("g8.e2e.minter.extra")).slice(26)}` as Address;

    const implV1 = await deploy(A.token, [], "G8FixtureToken (impl v1)");
    const implV2 = await deploy(A.token, [], "G8FixtureToken (impl v2, upgrade target)");
    const proxyAdmin = await deploy(A.proxyAdmin, [], "OZ 4.9.6 ProxyAdmin");
    const initData = encodeFunctionData({ abi: A.token.abi, functionName: "initialize", args: [admins, minters] } as never);
    const token = await deploy(A.proxy, [implV1, proxyAdmin, initData], "OZ 4.9.6 TransparentUpgradeableProxy (token)");
    const registry = await deploy(A.registry, [], "MockENSRegistry (MOCK)");
    const resolverAddr = await deploy(A.resolver, [], "MockTextResolver (MOCK)");
    const dnsName = dnsEncode(ENS_NAME);
    const node = namehash(ENS_NAME);
    await send(deployer, registry, A.registry.abi, "setResolver", [node, resolverAddr], "MockENSRegistry.setResolver");
    const fpAddr = await deploy(A.fp, [token, proxyAdmin, registry, dnsName], "G8OnchainFingerprint");
    const deployBlock = await pub.getBlockNumber({ cacheTime: 0 });
    const solNode = await read<Hex>(fpAddr, A.fp.abi, "ENS_NODE", [], deployBlock);
    check(solNode === node, `ensNode: Solidity G8DnsNamehash(${dnsName}) == viem namehash("${ENS_NAME}")`);

    // ---------------------------------------------------------------- one state = both sides at one pinned block
    async function snapshot(label: string): Promise<StateRecord> {
      const block = await pub.getBlockNumber({ cacheTime: 0 });
      const members = async (role: Hex): Promise<Address[]> => {
        const n = await read<bigint>(token, A.token.abi, "getRoleMemberCount", [role], block);
        const out: Address[] = [];
        for (let i = 0n; i < n; i++) out.push(await read<Address>(token, A.token.abi, "getRoleMember", [role, i], block));
        return out;
      };
      const tokenCode = await pub.getCode({ address: token, blockNumber: block });
      const paCode = await pub.getCode({ address: proxyAdmin, blockNumber: block });
      if (tokenCode === undefined || paCode === undefined) throw new Error("missing code");
      const r: RawU2Read = {
        admins: await members(DEFAULT_ADMIN_ROLE),
        minters: await members(MINTER_ROLE),
        tokenCodehash: keccak256(tokenCode),
        proxyAdmin,
        implementation: await read<Address>(proxyAdmin, A.proxyAdmin.abi, "getProxyImplementation", [token], block),
        proxyAdminOfToken: await read<Address>(proxyAdmin, A.proxyAdmin.abi, "getProxyAdmin", [token], block),
        proxyAdminOwner: await read<Address>(proxyAdmin, A.proxyAdmin.abi, "owner", [], block),
      };
      const proxyAdminCodehash = keccak256(paCode);
      const raw = buildRawU2(r);
      const spec = buildG8Spec({ chainId: BigInt(chainId), rootRegistry: registry, token, proxyAdmin, tokenCodehash: r.tokenCodehash, proxyAdminCodehash, ensNode: node });
      const specRuleViolations = validateSpec(spec);
      const consistency = validateConsistency(spec, raw);
      const expected = computeExpected(spec, raw);
      const tsSet = toHashSet(expected.fh, expected.th, expected.swapHash, expected.tripHash, expected.specHash);

      const solRaw = await read<SolRaw>(fpAddr, A.fp.abi, "readRaw", [], block);
      const solH = await read<SolHashes>(fpAddr, A.fp.abi, "hashes", [], block);
      const solSpec = await read<unknown>(fpAddr, A.fp.abi, "spec", [], block);
      const solSet = toHashSet(solH.fh, solH.th, solH.swapHash, solH.tripHash, solH.specHash);
      const rawEqual = {
        admins: sameAddressList(r.admins, solRaw.admins),
        minters: sameAddressList(r.minters, solRaw.minters),
        tokenCodehash: r.tokenCodehash.toLowerCase() === solRaw.tokenCodehash.toLowerCase(),
        proxyAdmin: r.proxyAdmin.toLowerCase() === solRaw.proxyAdmin.toLowerCase(),
        implementation: r.implementation.toLowerCase() === solRaw.implementation.toLowerCase(),
        proxyAdminOfToken: r.proxyAdminOfToken.toLowerCase() === solRaw.proxyAdminOfToken.toLowerCase(),
        proxyAdminOwner: r.proxyAdminOwner.toLowerCase() === solRaw.proxyAdminOwner.toLowerCase(),
      };
      const { rows, allEqual } = compareHashSets(tsSet, solSet);
      console.log(`\n[state ${label}] block ${block}`);
      check(specRuleViolations.length === 0, `TS spec passes validateSpec V1-V14 (violations: [${specRuleViolations.join(",")}])`);
      check(consistency.length === 0, `TS spec/raw pass C-F4 (violations: [${consistency.join(",")}])`);
      for (const [k, v] of Object.entries(rawEqual)) check(v, `raw ${k}: viem read == G8OnchainFingerprint read`);
      for (const row of rows) check(row.equal, `${row.key.padEnd(8)} TS == Solidity  ${row.ts}`);
      return {
        label,
        block,
        ts: { read: r, proxyAdminCodehash, raw, spec, specRuleViolations, consistency, mvpDeployable: isMvpDeployable(spec), expected, hashes: tsSet },
        sol: { raw: solRaw, hashes: solSet, spec: solSpec },
        rawEqual,
        rows,
        allEqual: allEqual && Object.values(rawEqual).every(Boolean),
      };
    }

    // ---------------------------------------------------------------- manifest round trip through the MOCK resolver
    async function roundTrip(s: StateRecord): Promise<Record<string, unknown>> {
      const manifest = s.ts.expected.manifest;
      console.log(`[manifest ${s.label}]`);
      check(manifest.length === MANIFEST_LENGTH, `TS manifest length ${manifest.length} == ${MANIFEST_LENGTH}`);
      const writeBlock = await send(deployer, resolverAddr, A.resolver.abi, "setText", [node, MANIFEST_KEY, manifest], "MockTextResolver.setText(manifest) via eth_sendTransaction");
      const data = encodeFunctionData({ abi: textAbi, functionName: "text", args: [node, MANIFEST_KEY] });
      // The ABI return decode strips the outer `bytes`; the inner layer is abi.encode(string).
      const inner = await read<Hex>(resolverAddr, A.resolver.abi, "resolve", [dnsName, data], writeBlock);
      const [tsRead] = decodeAbiParameters([{ type: "string" }], inner);
      const solBytes = await read<Hex>(fpAddr, A.fp.abi, "readManifest", [], writeBlock);
      const solRead = hexToString(solBytes);
      const solH = await read<SolHashes>(fpAddr, A.fp.abi, "hashes", [], writeBlock);
      const parsedTs = parseManifest(tsRead);
      const parsedSol = parseManifest(solRead);
      check(tsRead === manifest, "TS resolve() read-back string === written manifest");
      check(solRead === manifest, "Solidity readManifest() bytes === written manifest");
      check(parsedTs !== null && parsedSol !== null, "parseManifest accepts both read-backs");
      const onchain = { swapHash: solH.swapHash.toLowerCase(), tripHash: solH.tripHash.toLowerCase(), specHash: solH.specHash.toLowerCase() };
      for (const k of ["swapHash", "tripHash", "specHash"] as const) {
        check(parsedTs?.[k] === onchain[k], `parsed manifest ${k} == on-chain computed ${k} (block ${writeBlock})`);
      }
      return { manifest, writeBlock, resolveInnerBytes: inner, tsRead, solReadBytes: solBytes, solRead, parsed: parsedTs, onchainHashes: onchain };
    }

    const states: StateRecord[] = [];
    const manifests: Record<string, unknown>[] = [];
    const s0 = await snapshot("initial");
    states.push(s0);
    check(!isSortedAddresses(s0.ts.raw.f1 && "admins" in s0.ts.raw.f1 ? s0.ts.raw.f1.admins : []), "on-chain admin enumeration order is NOT sorted");
    check(!isSortedAddresses(s0.ts.raw.f2?.minters ?? []), "on-chain minter enumeration order is NOT sorted");
    check(s0.ts.read.admins.length === 2 && s0.ts.read.minters.length === 3, "2 admins and 3 minters on chain");
    // Expectation change (P15, decided 2026-12-04): U2 is refused in the MVP, so this valid U2 demo spec is not MVP-deployable.
    check(s0.ts.specRuleViolations.length === 0 && !s0.ts.mvpDeployable, "TS spec is valid V1-V14 but NOT MVP-deployable (U2 refused, P15)");
    manifests.push(await roundTrip(s0));

    // ---------------------------------------------------------------- mutations
    const mutations: { name: string; expected: HashKey[]; run: () => Promise<bigint>; moved: (a: StateRecord, b: StateRecord) => boolean }[] = [
      {
        name: "grant-one-more-minter",
        expected: ["fh2", "swapHash"],
        run: () => send(admins[0] as Address, token, A.token.abi, "grantRole", [MINTER_ROLE, extraMinter], "token.grantRole(MINTER_ROLE, extra) from an admin"),
        moved: (a, b) => b.ts.read.minters.length === a.ts.read.minters.length + 1 && b.ts.read.minters.some((x) => x.toLowerCase() === extraMinter),
      },
      {
        name: "upgrade-implementation-via-proxyadmin",
        expected: ["fh4", "swapHash"],
        run: () => send(deployer, proxyAdmin, A.proxyAdmin.abi, "upgrade", [token, implV2], "ProxyAdmin.upgrade(token, implV2)"),
        moved: (a, b) => a.ts.read.implementation.toLowerCase() === implV1 && b.ts.read.implementation.toLowerCase() === implV2,
      },
      {
        name: "change-proxyadmin-owner",
        expected: ["fh4", "swapHash"],
        run: () => send(deployer, proxyAdmin, A.proxyAdmin.abi, "transferOwnership", [newOwner], "ProxyAdmin.transferOwnership(newOwner)"),
        moved: (a, b) => a.ts.read.proxyAdminOwner.toLowerCase() === deployer && b.ts.read.proxyAdminOwner.toLowerCase() === newOwner,
      },
    ];
    const mutationResults: (MutationCheck & { name: string; txBlock: bigint; chainStateMoved: boolean })[] = [];
    for (const mu of mutations) {
      const before = states[states.length - 1] as StateRecord;
      console.log(`\n[mutation ${mu.name}]`);
      const txBlock = await mu.run();
      const after = await snapshot(`after-${mu.name}`);
      states.push(after);
      const moved = mu.moved(before, after);
      check(moved, `${mu.name}: chain state really moved`);
      const c = checkMutation(mu.expected, before.ts.hashes, after.ts.hashes, before.sol.hashes, after.sol.hashes);
      check(c.pass, `${mu.name}: TS changed [${c.tsChanged.join(",")}], Solidity changed [${c.solChanged.join(",")}], expected [${c.expected.join(",")}]${c.reasons.length ? ` (${c.reasons.join("; ")})` : ""}`);
      mutationResults.push({ ...c, name: mu.name, txBlock, chainStateMoved: moved });
      manifests.push(await roundTrip(after));
    }

    // ---------------------------------------------------------------- evidence
    const pass = failures.length === 0 && states.every((s) => s.allEqual) && mutationResults.every((m2) => m2.pass && m2.chainStateMoved);
    const result = {
      gate: "G8",
      title: "Fingerprint end to end: Solidity (on-chain reads + FingerprintEncoding.sol) vs TypeScript (viem reads + packages/fingerprint)",
      result: pass ? "PASS" : "FAIL",
      startedAt,
      finishedAt: new Date().toISOString(),
      command: "npx tsx gates/ts/scripts/g8-e2e.ts",
      tools: { anvil: toolVersion("anvil"), forge: toolVersion("forge"), node: process.version, viem: "2.58.4 (repo-root node_modules)" },
      chain: { kind: "local anvil (silent; output discarded)", rpc: anvil.url, chainId, deployBlock, finalBlock: await pub.getBlockNumber({ cacheTime: 0 }) },
      labels: { mocks: "MockENSRegistry and MockTextResolver are MOCKs (not ENS); MOCK results never count toward a live gate" },
      addresses: { deployer, admins, minters, extraMinter, newOwner, implV1, implV2, proxyAdmin, token, registry, resolver: resolverAddr, g8OnchainFingerprint: fpAddr },
      ens: { name: ENS_NAME, dnsName, nodeViem: node, nodeSolidity: solNode },
      grantOrder: { admins, minters },
      states,
      mutations: mutationResults,
      manifestRoundTrips: manifests,
      failures,
    };
    mkdirSync(EVIDENCE_G8, { recursive: true });
    const out = resolve(EVIDENCE_G8, "e2e-result.json");
    writeFileSync(out, json(result) + "\n");
    console.log(`\nwrote ${out}`);
    console.log(`G8 RESULT: ${result.result} (${failures.length} failed checks)`);
    if (!pass) process.exitCode = 1;
  } finally {
    await anvil.stop();
    console.log("anvil stopped");
  }
}

main().catch((e: unknown) => {
  console.error("G8 ERROR:", e instanceof Error ? e.message : e);
  process.exit(1);
});
