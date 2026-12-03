/**
 * M2b gate G4 (Uniswap Trading API quote on Sepolia): DRY RUN (spike/gate code, NOT production).
 *
 *   npx tsx gates/ts/scripts/g4-dryrun.ts
 *
 * DRY RUN = NO network call, NO API key, NO environment variable read. It builds the exact /check_approval and /quote
 * request bodies the live M2b run will send and validates them against the saved OpenAPI spec
 * (docs/evidence/g4-research/trading-api-openapi.json, fetched 2026-12-03 HTTP 200): required fields present, every
 * field name exists, every enum value is legal, Sepolia (11155111) is in the ChainId enum.
 *
 * LIVE MODE (M2b) is BLOCKED: it needs the user's "APPROVE M2b", a free API key the user names, AND the user's reading
 * of the API Terms of Use (support.uniswap.org returns HTTP 403 to every automated fetch we tried). `--live` refuses.
 * Writes docs/evidence/g4/dryrun-result.json; exits non-zero on any failed check.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { EVIDENCE_G4, REPO_ROOT } from "../src/paths.ts";

if (process.argv.includes("--live")) {
  console.error("G4 --live is BLOCKED: needs \"APPROVE M2b\", a user-named API key, and the API Terms (unreadable to us: HTTP 403).");
  process.exit(2);
}

type Schema = { type?: string; enum?: unknown[]; required?: string[]; properties?: Record<string, Schema>; $ref?: string; items?: Schema };
const spec = JSON.parse(readFileSync(resolve(REPO_ROOT, "docs/evidence/g4-research/trading-api-openapi.json"), "utf8")) as {
  servers: { url: string }[];
  components: { schemas: Record<string, Schema>; securitySchemes: Record<string, { in: string; name: string }> };
  paths: Record<string, Record<string, unknown>>;
};
const S = spec.components.schemas;
const deref = (s: Schema): Schema => (s.$ref ? deref(S[s.$ref.split("/").pop() ?? ""] ?? {}) : s);

const checks: { ok: boolean; what: string }[] = [];
function check(ok: boolean, what: string): void {
  checks.push({ ok, what });
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
}

function validate(schemaName: string, body: Record<string, unknown>): void {
  const sch = S[schemaName];
  check(sch !== undefined, `schema ${schemaName} exists`);
  if (!sch) return;
  for (const r of sch.required ?? []) check(r in body, `${schemaName}: required field "${r}" present`);
  for (const [k, v] of Object.entries(body)) {
    const p = sch.properties?.[k];
    check(p !== undefined, `${schemaName}: field "${k}" exists in the spec`);
    if (!p) continue;
    const d = deref(p);
    if (d.enum) check(d.enum.includes(v), `${schemaName}.${k} = ${JSON.stringify(v)} is a legal enum value`);
    if (d.type === "array" && d.items && Array.isArray(v)) {
      const it = deref(d.items);
      if (it.enum) for (const x of v) check(it.enum.includes(x), `${schemaName}.${k}[] ${JSON.stringify(x)} is a legal enum value`);
    }
  }
}

// Placeholders: Sepolia WETH (canonical) and a throwaway swapper. The Breakwater token address is only known after M3.
const SEPOLIA = 11155111;
const WETH_SEPOLIA = "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14";
const TOKEN_PLACEHOLDER = "0x000000000000000000000000000000000000bEEF";
const SWAPPER = "0x0000000000000000000000000000000000000B0B";

const approval = { walletAddress: SWAPPER, token: TOKEN_PLACEHOLDER, amount: "1000000000000000000", chainId: SEPOLIA };
// LP-exit agent: sell the watched token for WETH across all v4 pools, hooked or not: V4_HOOKS_INCLUSIVE.
// V4_NO_HOOKS would exclude every hooked pool, Breakwater's own included (proposal P8).
const quote = {
  type: "EXACT_INPUT",
  amount: "1000000000000000000",
  tokenInChainId: SEPOLIA,
  tokenOutChainId: SEPOLIA,
  tokenIn: TOKEN_PLACEHOLDER,
  tokenOut: WETH_SEPOLIA,
  swapper: SWAPPER,
  protocols: ["V4"],
  hooksOptions: "V4_HOOKS_INCLUSIVE",
  routingPreference: "BEST_PRICE",
};

console.log("G4 DRY RUN (no network, no key, no env read)");
const base = spec.servers[0]?.url;
check(base === "https://trade-api.gateway.uniswap.org/v1", `base URL ${base}`);
const sec = Object.values(spec.components.securitySchemes)[0];
check(sec?.in === "header" && sec.name === "x-api-key", "auth is header x-api-key");
check(deref(S.ChainId ?? {}).enum?.includes(SEPOLIA) ?? false, "ChainId enum contains 11155111 (Sepolia)");
check("post" in (spec.paths["/check_approval"] ?? {}), "POST /check_approval exists");
check("post" in (spec.paths["/quote"] ?? {}), "POST /quote exists");
check("post" in (spec.paths["/swap"] ?? {}), "POST /swap exists");
validate("ApprovalRequest", approval);
validate("QuoteRequest", quote);
const hooks = deref(S.HooksOptions ?? {}).enum ?? [];
check(JSON.stringify(hooks) === JSON.stringify(["V4_HOOKS_INCLUSIVE", "V4_HOOKS_ONLY", "V4_NO_HOOKS"]), `HooksOptions enum = ${JSON.stringify(hooks)}`);

const failed = checks.filter((c) => !c.ok).length;
mkdirSync(EVIDENCE_G4, { recursive: true });
const out = resolve(EVIDENCE_G4, "dryrun-result.json");
writeFileSync(
  out,
  JSON.stringify(
    {
      mode: "DRY RUN (no network call, no API key, no environment variable read)",
      wouldSend: [
        { method: "POST", url: `${base}/check_approval`, headers: { "x-api-key": "<user-named env var, M2b only>" }, body: approval },
        { method: "POST", url: `${base}/quote`, headers: { "x-api-key": "<user-named env var, M2b only>" }, body: quote },
      ],
      checks,
      failed,
    },
    null,
    2,
  ) + "\n",
);
console.log(`wrote ${out}`);
console.log(`G4 DRY RUN: ${failed === 0 ? "PASS" : "FAIL"} (${failed} failed checks)`);
process.exit(failed === 0 ? 0 : 1);
