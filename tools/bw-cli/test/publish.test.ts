import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MANIFEST_KEY, type VectorCase, type VectorsFile } from "@breakwater/fingerprint";
import vectorsJson from "@breakwater/fingerprint/vectors.json" with { type: "json" };
import { EXIT, main } from "../src/main.ts";

const vectors = vectorsJson as unknown as VectorsFile;
const byName = (n: string): VectorCase => {
  const c = vectors.cases.find((x) => x.name === n);
  if (c === undefined) throw new Error(`no vector ${n}`);
  return c;
};
const CASE1 = byName("all-masked-accesscontrol-u0"); // MVP, MANAGED, ensNode = namehash("plain.issuer.eth")
const CASE2 = byName("mvp-ankr-u2-minters"); // U2: not MVP-deployable; ensNode = namehash("ankr.issuer.eth")
const CASE5 = byName("ownable-snapshot-u0"); // MVP-deployable but SNAPSHOT (mode 1, ensNode 0)
const NAME = "plain.issuer.eth";
const MARK = "zz-marker-value";

const LIVE = "bw publish: live publish not enabled in this build (use --dry-run)";
const REFUSED = "bw publish: refused, nothing sent:";

async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => void out.push(s), err: (s) => void err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bw-pub-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeInput(name: string, value: unknown): string {
  const p = join(dir, `${name}.json`);
  writeFileSync(p, typeof value === "string" ? value : JSON.stringify(value, null, 2));
  return p;
}
const inputOf = (c: VectorCase, extra: Record<string, unknown> = {}): unknown => ({ spec: c.spec, raw: c.raw, ...extra });
const publish = (name: string, file: string): Promise<{ code: number; out: string; err: string }> =>
  run(["publish", "--name", name, "--from-fields", file, "--dry-run"]);

/** The fingerprint's own `fields` and `manifest` for the same file. */
async function fingerprintOf(file: string): Promise<{ fields: string; manifest: string }> {
  const r = await run(["fingerprint", "--from-fields", file]);
  return JSON.parse(r.out) as { fields: string; manifest: string };
}

/** Parses `call N: setText(node, "<key>", <json string>)` lines. */
const CALL_RE = /^call (\d+): setText\(node, ("[^"]*"), (".*")\)$/;
function callsOf(out: string): { n: number; key: string; value: string }[] {
  return out
    .split("\n")
    .map((l) => CALL_RE.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ n: Number(m[1]), key: JSON.parse(m[2] as string) as string, value: JSON.parse(m[3] as string) as string }));
}

describe("bw publish --dry-run: case 1 with plain.issuer.eth", () => {
  it("exit 0; header, name, node, target, then exactly 2 calls: breakwater.fields BEFORE breakwater.manifest; values equal the fingerprint's", async () => {
    const f = writeInput("case1", inputOf(CASE1));
    const r = await publish(NAME, f);
    expect(r.err).toBe("");
    expect(r.code).toBe(EXIT.OK);

    const lines = r.out.split("\n");
    expect(lines[0]).toBe("DRY RUN: nothing sent");
    expect(lines).toContain(`name: ${NAME}`);
    expect(lines).toContain(`node: ${CASE1.spec.ensNode}`);
    expect(lines).toContain(`target: resolver of ${NAME} (looked up at live publish)`);

    const calls = callsOf(r.out);
    expect(calls).toHaveLength(2);
    expect(calls.map((c) => c.n)).toEqual([1, 2]);
    expect(calls.map((c) => c.key)).toEqual(["breakwater.fields", MANIFEST_KEY]);
    const iFields = lines.findIndex((l) => l.includes('"breakwater.fields"'));
    const iManifest = lines.findIndex((l) => l.includes(`"${MANIFEST_KEY}"`));
    expect(iFields).toBeGreaterThan(0);
    expect(iFields).toBeLessThan(iManifest);

    const fp = await fingerprintOf(f);
    expect(calls[0]?.value).toBe(fp.fields);
    expect(calls[1]?.value).toBe(fp.manifest);
    expect(calls[1]?.value).toBe(CASE1.expected.manifest);
    // Nothing else on stdout: 4 header lines + 2 calls.
    expect(lines).toHaveLength(6);
  });

  it("all-masked-epoch-ignored (same name) also passes", async () => {
    const r = await publish(NAME, writeInput("epoch-ignored", inputOf(byName("all-masked-epoch-ignored"))));
    expect(r.code).toBe(EXIT.OK);
    expect(callsOf(r.out)).toHaveLength(2);
  });
});

describe("bw publish without --dry-run: live refusal, the file is not read", () => {
  it.each<[string, string[]]>([
    ["a valid input", ["publish", "--name", NAME, "--from-fields", "PLACEHOLDER"]],
    ["a file that does not exist", ["publish", "--name", NAME, "--from-fields", `${MARK}-missing.json`]],
    ["a bad name and a missing file", ["publish", "--name", `${MARK}.Bad`, "--from-fields", `${MARK}.json`]],
  ])("%s: exit 1 with the live-publish message only", async (_l, argv) => {
    const args = argv.map((a) => (a === "PLACEHOLDER" ? writeInput("live", inputOf(CASE1)) : a));
    const r = await run(args);
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.out).toBe("");
    expect(r.err).toBe(LIVE);
  });
});

describe("bw publish --dry-run: refusals (exit 1, nothing on stdout, reasons on stderr, no value echoed)", () => {
  const cases: [string, string, () => unknown, string[]][] = [
    ["wrong name (node mismatch)", "other.issuer.eth", () => inputOf(CASE1), ["namehash(--name) does not match spec.ensNode"]],
    ["name with the marker value (node mismatch)", `${MARK}.issuer.eth`, () => inputOf(CASE1), ["namehash(--name) does not match spec.ensNode"]],
    ["case 5: SNAPSHOT", NAME, () => inputOf(CASE5), ["spec.mode is SNAPSHOT (1): a SNAPSHOT spec has no ENS manifest to publish"]],
    [
      "case 2: U2, not MVP-deployable",
      "ankr.issuer.eth",
      () => inputOf(CASE2),
      ["not MVP-deployable: upgradeClass is not U0"],
    ],
    [
      "C-F4 mutation of case 1",
      NAME,
      () => ({ spec: CASE1.spec, raw: { ...CASE1.raw, f4: { tokenCodehash: `0x${"11".repeat(32)}` } } }),
      ["C-F4: raw.f4.tokenCodehash does not match spec.pinnedCodehashes[0]", "self-check: C-F4: rejected"],
    ],
    [
      "verifyFields failure: boundaries-max-widths (V14)",
      "boundary.issuer.eth",
      () => inputOf(byName("boundaries-max-widths")),
      [
        "not MVP-deployable: validity rule V14 fails (docs/interfaces.md §2)",
        "not MVP-deployable: fieldMask has bits outside the MVP set (HAS_EPOCH, ADMIN_OWNABLE, HAS_MINTERS): HAS_SAFE, HAS_OAPP, HAS_CUSTODY",
        "not MVP-deployable: upgradeClass is not U0",
        "not MVP-deployable: maxDropTicks is not 0",
        "not MVP-deployable: bandWindow is not 0",
        "not MVP-deployable: baseFeePips is not 3000",
        "not MVP-deployable: reopenFeeStartPips is not 0",
        "not MVP-deployable: reopenDecaySecs is not 0",
        "self-check: spec: validity rule V14 fails",
      ],
    ],
    [
      "schema-invalid fields record",
      NAME,
      () => inputOf(CASE1, { policyHints: { note: "", relevantTriggers: [MARK] } }),
      ["breakwater.fields record is schema-invalid: /policyHints/relevantTriggers/0 enum"],
    ],
    ["uppercase name", "Plain.issuer.eth", () => inputOf(CASE1), ["--name is not a normalized ENS name"]],
    ["fullwidth name", "ＰＬＡＩＮ.issuer.eth", () => inputOf(CASE1), ["--name is not a normalized ENS name"]],
    ["name with a space", `pl ain.${MARK}.eth`, () => inputOf(CASE1), ["--name is not a normalized ENS name"]],
    ["empty label", "plain..eth", () => inputOf(CASE1), ["--name is not a normalized ENS name"]],
    ["trailing dot", "plain.issuer.eth.", () => inputOf(CASE1), ["--name is not a normalized ENS name"]],
    ["2 labels", "issuer.eth", () => inputOf(CASE1), ["--name must have exactly 3 labels (<token>.<issuer>.eth)"]],
    ["4 labels", `${MARK}.plain.issuer.eth`, () => inputOf(CASE1), ["--name must have exactly 3 labels (<token>.<issuer>.eth)"]],
    ["not .eth", `plain.${MARK}.com`, () => inputOf(CASE1), ["--name must end in .eth"]],
  ];

  it.each(cases)("%s", async (label, name, input, reasons) => {
    const r = await publish(name, writeInput(`refuse-${label.replace(/\W+/g, "-")}`, input()));
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.out).toBe("");
    expect(r.err).toBe([REFUSED, ...reasons.map((x) => `  - ${x}`)].join("\n"));
    expect(r.err).not.toContain(MARK);
    expect(r.err).not.toContain(name);
    expect(r.err).not.toContain(dir);
  });

  it("several problems are all listed, in a fixed order", async () => {
    const r = await publish("Plain.issuer.eth", writeInput("multi", inputOf(CASE5, { raw: { ...CASE5.raw, f4: { tokenCodehash: `0x${"11".repeat(32)}` } } })));
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.err).toBe(
      [
        REFUSED,
        "  - --name is not a normalized ENS name",
        "  - spec.mode is SNAPSHOT (1): a SNAPSHOT spec has no ENS manifest to publish",
        "  - C-F4: raw.f4.tokenCodehash does not match spec.pinnedCodehashes[0]",
        "  - self-check: C-F4: rejected",
      ].join("\n"),
    );
  });
});

describe("bw publish --dry-run: unreadable or malformed input (exit 1, value-free)", () => {
  it("missing file: errno code only", async () => {
    const r = await publish(NAME, join(dir, `${MARK}.json`));
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.out).toBe("");
    expect(r.err).toBe("bw publish: input: cannot read the --from-fields file (ENOENT)");
  });

  it("malformed spec: the diagnostics message, no value", async () => {
    const r = await publish(NAME, writeInput("malformed", { spec: { ...CASE1.spec, token: MARK }, raw: CASE1.raw }));
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.out).toBe("");
    expect(r.err).toBe("bw publish: spec.token: not a lowercase 0x-prefixed 20-byte address");
    expect(r.err).not.toContain(MARK);
  });

  it("unknown top-level key", async () => {
    const r = await publish(NAME, writeInput("unknown-key", { ...(inputOf(CASE1) as object), [MARK]: 1 }));
    expect(r.code).toBe(EXIT.FAIL);
    expect(r.err).toBe("bw publish: input: unexpected top-level key (allowed: spec, raw, hook, poolId, policyHints)");
  });
});
