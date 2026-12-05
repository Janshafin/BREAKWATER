// Guard tests (plan step 9). They read every JSON file under fixtures/ straight from disk, independent of the
// loaders, so a file used directly (Figma, other tools) is held to the same rules as one loaded through src/.
import { readdirSync, readFileSync } from "node:fs";
import { MVP_TRIGGERS } from "@breakwater/fingerprint";
import { type Abi, type AbiParameter, encodeAbiParameters, encodeErrorResult, encodeEventTopics } from "viem";
import { describe, expect, it } from "vitest";
import { breakwaterHookAbi } from "../src/abi.generated.ts";
import { FAKE_ADDRESS_RE, FAKE_HASH_RE, FAKE_TX_HASH_RE, ZERO_HASH } from "../src/fake.ts";
import { CLAIM_STATUS_PLANNED, SCENARIO_LABELS } from "../src/labels.ts";

type Json = Record<string, any>;
const ABI = breakwaterHookAbi as unknown as Abi;
const FIXTURES_URL = new URL("../fixtures/", import.meta.url);

/** Every JSON file under fixtures/, as [relative path, parsed JSON]. */
const FILES: [string, Json][] = readdirSync(FIXTURES_URL, { recursive: true })
  .map(String)
  .map((p) => p.replaceAll("\\", "/"))
  .filter((p) => p.endsWith(".json"))
  .sort()
  .map((p) => [p, JSON.parse(readFileSync(new URL(p, FIXTURES_URL), "utf8")) as Json]);
const STATES = FILES.filter(([p]) => p.startsWith("states/"));
const SCENARIOS = FILES.filter(([p]) => p.startsWith("scenarios/"));

/** Every string in `v`, with its JSON path. */
function strings(v: unknown, path: string, out: [string, string][] = []): [string, string][] {
  if (typeof v === "string") out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, n) => strings(x, `${path}[${n}]`, out));
  else if (typeof v === "object" && v !== null) for (const [k, x] of Object.entries(v)) strings(x, `${path}.${k}`, out);
  return out;
}

/**
 * The only hex values allowed to be non-fake: the two words of an F7 quarantine, `Quarantined(caller, 7,
 * bytes32(cap), bytes32(minted))`, which are numbers, not identities (BreakwaterHook._pokeF7).
 */
const F7_WORD_PATH = /^\.events\[\d+\]\.args\.(expected|live)$/;
const isF7Word = (f: Json, path: string): boolean => {
  const m = /^\.events\[(\d+)\]/.exec(path);
  const ev = m ? f.events?.[Number(m[1])] : undefined;
  return F7_WORD_PATH.test(path) && ev?.eventName === "Quarantined" && ev.args.field === 7;
};

const toViem = (type: string, v: unknown): unknown => {
  const m = /^uint(\d+)$/.exec(type);
  return m && Number(m[1]) > 48 ? BigInt(v as string) : v;
};
type Entry = { type: string; name?: string; inputs?: readonly (AbiParameter & { indexed?: boolean })[] };
const abiEntry = (type: string, name: string): Entry | undefined =>
  (breakwaterHookAbi as readonly Entry[]).find((e) => e.type === type && e.name === name);

it("there are 15 state files and 4 scenario files", () => {
  expect([STATES.length, SCENARIOS.length]).toEqual([15, 4]);
});

describe.each(FILES)("%s", (_path, f) => {
  it('is "mock": true and claims only PLANNED', () => {
    expect(f.mock).toBe(true);
    expect(f.claimStatus).toBe(CLAIM_STATUS_PLANNED);
    if (f.board) expect(f.board.claimStatus).toBe(CLAIM_STATUS_PLANNED);
    for (const [p, s] of strings(f, "")) {
      if (/TESTED|DEMONSTRATED/.test(s)) expect.fail(`${p} claims more than PLANNED: ${s}`);
    }
  });

  it("every hex value is a fake pattern or bytes32(0) (the F7 quarantine words aside)", () => {
    for (const [p, s] of strings(f, "")) {
      if (!s.startsWith("0x") || isF7Word(f, p)) continue;
      const ok = FAKE_ADDRESS_RE.test(s) || FAKE_HASH_RE.test(s) || FAKE_TX_HASH_RE.test(s) || s === ZERO_HASH;
      expect(ok, `${p} = ${s}`).toBe(true);
    }
  });

  it('"blocked" appears only as "bounded, not blocked"', () => {
    for (const [p, s] of strings(f, "")) expect(s.replaceAll("bounded, not blocked", ""), p).not.toMatch(/blocked/i);
  });
});

describe.each(STATES)("%s (state)", (_path, f) => {
  it("every event encodes against the ABI", () => {
    for (const ev of f.events as Json[]) {
      const e = abiEntry("event", ev.eventName);
      expect(e?.inputs, `${ev.eventName} in the ABI`).toBeDefined();
      expect(Object.keys(ev.args).sort()).toEqual(e!.inputs!.map((i) => i.name!).sort());
      const indexed = Object.fromEntries(e!.inputs!.filter((i) => i.indexed).map((i) => [i.name!, toViem(i.type, ev.args[i.name!])]));
      const data = e!.inputs!.filter((i) => !i.indexed);
      expect(() => encodeEventTopics({ abi: ABI, eventName: ev.eventName, args: indexed } as never)).not.toThrow();
      expect(() => encodeAbiParameters(data, data.map((i) => toViem(i.type, ev.args[i.name!])) as never)).not.toThrow();
    }
  });

  it("the swap error, if any, encodes against the ABI", () => {
    if (!f.lastSwap || f.lastSwap.ok) return;
    const { errorName, args } = f.lastSwap.error;
    const inputs = abiEntry("error", errorName)?.inputs;
    expect(inputs, `${errorName} in the ABI`).toBeDefined();
    expect(args).toHaveLength(inputs!.length);
    expect(() => encodeErrorResult({ abi: ABI, errorName, args: args.map((a: unknown, n: number) => toViem(inputs![n]!.type, a)) } as never)).not.toThrow();
  });

  it("cut fields are masked, there is no F8 (or F9) row, and the core rows are F1, F2, F4 and F7", () => {
    const rows = f.fields as Json[];
    for (const r of rows.filter((x) => ["F3", "F5", "F6", "T1", "T2", "T3"].includes(x.key))) {
      expect(r, r.key).toMatchObject({ scope: "cut", masked: true, activeHash: ZERO_HASH, liveHash: ZERO_HASH, drift: false });
    }
    expect(rows.map((r) => r.key)).not.toContain("F8");
    expect(rows.map((r) => r.key)).not.toContain("F9");
    expect(rows.filter((r) => r.scope === "core").map((r) => r.key)).toEqual(["F1", "F2", "F4", "F7"]);
  });

  it("LP-agent triggers are within MVP_TRIGGERS (or null)", () => {
    for (const l of f.lpAgentLog as Json[]) if (l.rule !== null) expect(MVP_TRIGGERS).toContain(l.rule);
  });
});

describe("restore-before-swap", () => {
  it('its labels say "bounded, not blocked" and nothing else uses "blocked"', () => {
    const files = FILES.filter(([, f]) => f.label === SCENARIO_LABELS.restoreBeforeSwap);
    expect(files.map(([p]) => p)).toEqual(["scenarios/restore-before-swap.json", "states/restore-bounded.json"]);
    for (const [p, f] of files) {
      expect(f.label, p).toContain("bounded, not blocked");
      for (const [q, s] of strings(f, "")) expect(s.replaceAll("bounded, not blocked", ""), `${p}${q}`).not.toMatch(/blocked/i);
    }
  });
});
