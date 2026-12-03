/**
 * Independent check #3 (docs/interfaces.md §5): re-derives every golden-vector hash with Foundry.
 *
 * Encoding and hashing are done ONLY by `cast abi-encode "f(<types>)" <args...>` (a selector-less
 * tuple encoding, i.e. `abi.encode`) and `cast keccak <hex>`. Both are invoked with execFileSync
 * and an argv array, never a shell string.
 *
 * This script deliberately imports nothing from src/. The mask bits, ABI signatures and the §4
 * parameter list are transcribed here from the spec, so a transcription error in src/ cannot hide
 * itself. TypeScript is used only to read vectors.json, apply the mask/class presence rules,
 * pre-sort address sets (sorting is not hashing) and compare strings.
 *
 * For every case it recomputes fh0..fh6, the per-eid trip entry hashes e1/e2/e3 and th1..th3,
 * swapHash, tripHash and specHash. It also checks the §3.4 claim that the single-tuple encoding of
 * the 29 spec fields, minus its first (offset) word, is byte-identical to the flat encoding.
 * It prints a per-case table and exits non-zero on any mismatch.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// ------------------------------------------------------------------ transcribed from docs/interfaces.md

const HAS_EPOCH = 0x01;
const ADMIN_OWNABLE = 0x02;
const HAS_MINTERS = 0x04;
const HAS_SAFE = 0x08;
const HAS_OAPP = 0x10;
const ZERO32 = `0x${"0".repeat(64)}`;

/** §4, in order. */
const SPEC_TYPES: readonly (readonly [string, string])[] = [
  ["chainId", "uint256"],
  ["rootRegistry", "address"],
  ["token", "address"],
  ["oapp", "address"],
  ["endpoint", "address"],
  ["eids", "uint32[]"],
  ["safe", "address"],
  ["aux", "address"],
  ["T", "uint64"],
  ["Q", "uint64"],
  ["P", "uint64"],
  ["mode", "uint8"],
  ["upgradeClass", "uint8"],
  ["pinnedCodehashes", "bytes32[3]"],
  ["custody", "address[]"],
  ["custodyCaps", "uint256[]"],
  ["custodyWindow", "uint64"],
  ["velocityCap", "uint256"],
  ["velocityWindow", "uint64"],
  ["maxDropTicks", "uint24"],
  ["bandWindow", "uint64"],
  ["G", "uint64"],
  ["baseFeePips", "uint24"],
  ["reopenFeeStartPips", "uint24"],
  ["reopenDecaySecs", "uint64"],
  ["ensNode", "bytes32"],
  ["manifestKeyHash", "bytes32"],
  ["fpVersion", "uint256"],
  ["fieldMask", "uint16"],
];

/** §3.2: F4 tuple per upgrade class (after `bytes32 tokenCodehash`). */
const F4_TUPLES: readonly (readonly (readonly [string, string])[])[] = [
  [],
  [
    ["beacon", "address"],
    ["implementation", "address"],
    ["beaconOwner", "address"],
  ],
  [
    ["proxyAdmin", "address"],
    ["implementation", "address"],
    ["proxyAdminOfToken", "address"],
    ["proxyAdminOwner", "address"],
  ],
  [
    ["implementation", "address"],
    ["upgradeCount", "uint256"],
  ],
  [
    ["timelock", "address"],
    ["minDelay", "uint256"],
  ],
];

// ------------------------------------------------------------------ cast wrappers

let castCalls = 0;

function cast(args: string[]): string {
  castCalls++;
  return execFileSync("cast", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** `cast abi-encode "f(t1,t2,...)" a1 a2 ...` = abi.encode(a1, a2, ...). */
function encode(types: readonly string[], args: readonly string[]): string {
  return cast(["abi-encode", `f(${types.join(",")})`, ...args]);
}

/** keccak256(abi.encode(...)) via cast. */
function hash(types: readonly string[], args: readonly string[]): string {
  return cast(["keccak", encode(types, args)]);
}

/** cast array literal: "[a,b,c]" ("[]" when empty). */
const list = (xs: readonly (string | boolean)[]): string => `[${xs.map(String).join(",")}]`;

/** Address-set sort: numeric ascending == lexicographic on lowercase 40-hex strings (pre-sort only). */
const sorted = (xs: readonly string[]): string[] => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

// ------------------------------------------------------------------ vectors.json (loosely typed on purpose)

type Json = Record<string, any>;

/** Default: packages/fingerprint/vectors.json. An optional path argument checks another file (e.g. a tampered copy). */
const vectorsPath = process.argv[2] !== undefined ? process.argv[2] : new URL("../vectors.json", import.meta.url);
console.log(`cast-check: ${String(vectorsPath).replace(/^file:\/\//, "")}`);
const vectors = JSON.parse(readFileSync(vectorsPath, "utf8")) as Json;
// Pinned, not read from vectors.json, so a tampered top-level fpVersion cannot pass (review NIT).
const FP_VERSION = "2";
if (String(vectors.fpVersion) !== FP_VERSION) throw new Error(`vectors.json fpVersion ${String(vectors.fpVersion)} != pinned ${FP_VERSION}`);

// ------------------------------------------------------------------ per-field recomputation

function swapFields(spec: Json, raw: Json): string[] {
  const m = Number(spec.fieldMask);
  const eids: string[] = spec.eids;
  const fh: string[] = [];
  // F0
  fh.push(m & HAS_EPOCH ? hash(["uint256"], [raw.f0.epoch]) : ZERO32);
  // F1 (always)
  fh.push(m & ADMIN_OWNABLE ? hash(["address"], [raw.f1.owner]) : hash(["address[]"], [list(sorted(raw.f1.admins))]));
  // F2
  fh.push(m & HAS_MINTERS ? hash(["address[]"], [list(sorted(raw.f2.minters))]) : ZERO32);
  // F3
  fh.push(
    m & HAS_SAFE
      ? hash(
          ["bytes32", "address[]", "uint256", "address[]", "address", "address", "address"],
          [
            raw.f3.singletonCodehash,
            list(sorted(raw.f3.owners)),
            raw.f3.threshold,
            list(sorted(raw.f3.modules)),
            raw.f3.guard,
            raw.f3.fallbackHandler,
            raw.f3.moduleGuard,
          ],
        )
      : ZERO32,
  );
  // F4 (always)
  const tuple = F4_TUPLES[Number(spec.upgradeClass)];
  if (tuple === undefined) throw new Error(`unknown upgradeClass ${spec.upgradeClass}`);
  fh.push(hash(["bytes32", ...tuple.map(([, t]) => t)], [raw.f4.tokenCodehash, ...tuple.map(([k]) => String(raw.f4[k]))]));
  // F5
  fh.push(m & HAS_OAPP ? hash(["address"], [raw.f5.delegate]) : ZERO32);
  // F6
  fh.push(
    m & HAS_OAPP
      ? hash(
          ["uint32[]", "address[]", "bool[]", "address[]", "uint256[]"],
          [list(eids), list(raw.f6.recvLib), list(raw.f6.isDefault), list(raw.f6.timeoutLib), list(raw.f6.expiry)],
        )
      : ZERO32,
  );
  return fh;
}

function tripFields(spec: Json, raw: Json): { th: string[]; entries: number } {
  if (!(Number(spec.fieldMask) & HAS_OAPP)) return { th: [ZERO32, ZERO32, ZERO32], entries: 0 };
  const eids: string[] = spec.eids;
  const e1 = eids.map((eid, i) =>
    hash(["uint32", "address", "bytes", "address", "bytes"], [eid, raw.t1.sendLib[i], raw.t1.sendUln[i], raw.t1.recvLib[i], raw.t1.recvUln[i]]),
  );
  const e2 = eids.map((eid, i) => hash(["uint32", "bytes"], [eid, raw.t2.executorCfg[i]]));
  const e3 = eids.map((eid, i) => hash(["uint32", "bytes32"], [eid, raw.t3.peer[i]]));
  return { th: [e1, e2, e3].map((e) => hash(["bytes32[]"], [list(e)])), entries: e1.length + e2.length + e3.length };
}

function specArgs(spec: Json): string[] {
  return SPEC_TYPES.map(([k, t]) => {
    const v = spec[k];
    if (v === undefined) throw new Error(`spec.${k} missing`);
    return t.endsWith("]") ? list(v) : String(v);
  });
}

// ------------------------------------------------------------------ run

interface Row {
  name: string;
  cells: Record<string, string>;
  ok: boolean;
}

const rows: Row[] = [];
let failures = 0;

function cmp(label: string, got: string, want: string, cells: Record<string, string>, errs: string[]): void {
  const ok = got === want;
  cells[label] = ok ? "ok" : "MISMATCH";
  if (!ok) errs.push(`${label}: cast=${got} vectors=${want}`);
}

const t0 = Date.now();

// Constants.
{
  const errs: string[] = [];
  const cells: Record<string, string> = {};
  cmp("manifestKeyHash", cast(["keccak", String(vectors.constants.manifestKey)]), vectors.constants.manifestKeyHash, cells, errs);
  cmp("minterRole", cast(["keccak", "MINTER_ROLE"]), vectors.constants.minterRole, cells, errs);
  cmp("emptyAddressArrayHash", hash(["address[]"], ["[]"]), vectors.constants.emptyAddressArrayHash, cells, errs);
  const ok = errs.length === 0;
  if (!ok) failures++;
  rows.push({ name: "(constants)", cells, ok });
  for (const e of errs) console.error(`  (constants) ${e}`);
}

for (const c of vectors.cases as Json[]) {
  const errs: string[] = [];
  const cells: Record<string, string> = {};
  try {
    const { spec, raw, expected } = c;
    const fh = swapFields(spec, raw);
    const { th, entries } = tripFields(spec, raw);
    const fhOk = fh.filter((h, i) => h === expected.fh[i]).length;
    const thOk = th.filter((h, i) => h === expected.th[i]).length;
    cells.fh = `${fhOk}/7`;
    cells.th = `${thOk}/3`;
    cells.entries = String(entries);
    if (fhOk !== 7 || expected.fh.length !== 7) errs.push(`fh: cast=${JSON.stringify(fh)} vectors=${JSON.stringify(expected.fh)}`);
    if (thOk !== 3 || expected.th.length !== 3) errs.push(`th: cast=${JSON.stringify(th)} vectors=${JSON.stringify(expected.th)}`);

    const eidsArg = list(spec.eids);
    const sw = hash(["uint256", "bytes32", "bytes32", "bytes32", "bytes32", "bytes32", "bytes32", "bytes32", "uint32[]"], [FP_VERSION, ...fh, eidsArg]);
    const tr = hash(["uint256", "bytes32", "bytes32", "bytes32", "uint32[]"], [FP_VERSION, ...th, eidsArg]);
    cmp("swap", sw, expected.swapHash, cells, errs);
    cmp("trip", tr, expected.tripHash, cells, errs);

    const types = SPEC_TYPES.map(([, t]) => t);
    const args = specArgs(spec);
    const flat = encode(types, args);
    const sp = cast(["keccak", flat]);
    cmp("spec", sp, expected.specHash, cells, errs);

    // §3.4: abi.encode(SpecParams) minus the first word == flat encoding.
    const tupled = encode([`(${types.join(",")})`], [`(${args.join(",")})`]);
    const firstWord = tupled.slice(2, 66);
    const tupleOk = firstWord === `${"0".repeat(62)}20` && `0x${tupled.slice(66)}` === flat;
    cells.tuple = tupleOk ? "ok" : "MISMATCH";
    if (!tupleOk) errs.push(`tuple-skip-offset: first word 0x${firstWord}, remainder differs from flat encoding`);

    cmp("manifest", `bw1:${sw}:${tr}:${sp}`, expected.manifest, cells, errs);
  } catch (e) {
    errs.push(`error: ${(e as Error).message.split("\n")[0]}`);
  }
  const ok = errs.length === 0;
  if (!ok) failures++;
  rows.push({ name: String(c.name), cells, ok });
  for (const e of errs) console.error(`  ${c.name}: ${e}`);
}

// ------------------------------------------------------------------ table

const cols = ["fh", "th", "entries", "swap", "trip", "spec", "tuple", "manifest"];
const nameW = Math.max(...rows.map((r) => r.name.length), 4);
console.log(`${"case".padEnd(nameW)}  ${cols.map((c) => c.padEnd(8)).join(" ")}  result`);
for (const r of rows) {
  const cells =
    r.name === "(constants)"
      ? Object.entries(r.cells)
          .map(([k, v]) => `${k}=${v}`)
          .join("  ")
      : cols.map((c) => (r.cells[c] ?? "-").padEnd(8)).join(" ");
  console.log(`${r.name.padEnd(nameW)}  ${cells}  ${r.ok ? "PASS" : "FAIL"}`);
}
const nCases = (vectors.cases as Json[]).length;
console.log(
  `\ncast-check: ${nCases - rows.filter((r) => r.name !== "(constants)" && !r.ok).length}/${nCases} cases match, constants ${
    rows[0]?.ok ? "match" : "MISMATCH"
  } (${castCalls} cast invocations, ${((Date.now() - t0) / 1000).toFixed(1)}s, ${execFileSync("cast", ["--version"], { encoding: "utf8" }).split("\n")[0]})`,
);
process.exit(failures === 0 ? 0 : 1);
