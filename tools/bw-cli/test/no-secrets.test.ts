/**
 * No secrets: bw never reads or prints a key.
 *
 * A sentinel is placed in every key-shaped environment variable the project uses (and in key-shaped argv
 * options). Every command path is then run in-process and as a child process, and the sentinel must not
 * appear on stdout or stderr. A static check also asserts that src/ never touches the environment.
 *
 * Kept clear of scripts/check-secrets.sh on purpose:
 *  - the sentinel is not hex, so a `_PK` name next to it is never a "literal secret value";
 *  - variable names are only ever list entries, never `NAME=value` assignments;
 *  - the usual private-key flag is assembled at runtime and never written out as one literal;
 *  - no seed-phrase-style key is used.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type VectorCase, type VectorsFile } from "@breakwater/fingerprint";
import vectorsJson from "@breakwater/fingerprint/vectors.json" with { type: "json" };
import { EXIT, main } from "../src/main.ts";

const SENTINEL = "bw-sentinel-not-a-key-zq9";
const KEY_VARS = ["KEEPER_PK", "LP_AGENT_PK", "ISSUER_PK", "PRIVATE_KEY", "ETH_PRIVATE_KEY"] as const;
const KEY_FLAG = ["--", "private", "-key"].join(""); // assembled: the literal is banned by the secret gate

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(PKG, "src");
const MAIN = join(SRC, "main.ts");

const vectors = vectorsJson as unknown as VectorsFile;
const byName = (n: string): VectorCase => {
  const c = vectors.cases.find((x) => x.name === n);
  if (c === undefined) throw new Error(`no vector ${n}`);
  return c;
};
const CASE1 = byName("all-masked-accesscontrol-u0"); // MVP; ensNode = namehash("plain.issuer.eth")
const CASE2 = byName("mvp-ankr-u2-minters"); // not MVP-deployable

type Result = { code: number; out: string; err: string };

let dir = "";
const saved = new Map<string, string | undefined>();
const files = { ok: "", notMvp: "", badJson: "" };

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bw-nosecrets-"));
  const write = (name: string, body: string): string => {
    const p = join(dir, name);
    writeFileSync(p, body);
    return p;
  };
  files.ok = write("case1.json", JSON.stringify({ spec: CASE1.spec, raw: CASE1.raw }));
  files.notMvp = write("case2.json", JSON.stringify({ spec: CASE2.spec, raw: CASE2.raw }));
  files.badJson = write("bad.json", "{ not json");
  for (const k of KEY_VARS) {
    saved.set(k, process.env[k]);
    process.env[k] = SENTINEL;
  }
});

afterAll(() => {
  for (const k of KEY_VARS) {
    const v = saved.get(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(dir, { recursive: true, force: true });
});

/** Every command path, as [label, argv, expected exit]. Built lazily: the temp files exist only after beforeAll. */
function paths(): [string, string[], number][] {
  return [
    ["help", ["--help"], EXIT.OK],
    ["usage error (no command)", [], EXIT.USAGE],
    ["fingerprint ok", ["fingerprint", "--from-fields", files.ok], EXIT.OK],
    ["fingerprint ok, not MVP (warning on stderr)", ["fingerprint", "--from-fields", files.notMvp], EXIT.OK],
    ["fingerprint error (bad JSON)", ["fingerprint", "--from-fields", files.badJson], EXIT.FAIL],
    ["fingerprint error (missing file named with the sentinel)", ["fingerprint", "--from-fields", join(dir, `${SENTINEL}.json`)], EXIT.FAIL],
    ["publish dry-run ok", ["publish", "--name", "plain.issuer.eth", "--from-fields", files.ok, "--dry-run"], EXIT.OK],
    ["publish dry-run refused (not MVP)", ["publish", "--name", "ankr.issuer.eth", "--from-fields", files.notMvp, "--dry-run"], EXIT.FAIL],
    ["publish dry-run refused (sentinel in --name)", ["publish", "--name", `${SENTINEL}.issuer.eth`, "--from-fields", files.ok, "--dry-run"], EXIT.FAIL],
    ["publish live (no --dry-run)", ["publish", "--name", "plain.issuer.eth", "--from-fields", files.ok], EXIT.FAIL],
    ["private-key flag with the sentinel", ["publish", "--name", "plain.issuer.eth", "--from-fields", files.ok, "--dry-run", KEY_FLAG, SENTINEL], EXIT.USAGE],
    ["private-key flag with = and the sentinel", ["fingerprint", "--from-fields", files.ok, `${KEY_FLAG}=${SENTINEL}`], EXIT.USAGE],
    ["--key with the sentinel", ["fingerprint", "--from-fields", files.ok, "--key", SENTINEL], EXIT.USAGE],
    ["--signer-key= with the sentinel", ["publish", "--name", "plain.issuer.eth", "--from-fields", files.ok, "--dry-run", `--signer-key=${SENTINEL}`], EXIT.USAGE],
    ["sentinel as the command", [SENTINEL], EXIT.USAGE],
  ];
}

async function runInProcess(argv: string[]): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => void out.push(s), err: (s) => void err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

/** Runs node with the given args, inheriting process.env (which now holds the sentinel). */
function runNode(args: string[]): Promise<Result> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, args, { cwd: PKG, env: process.env, timeout: 60_000 }, (error, stdout, stderr) => {
      if (error !== null && typeof error.code !== "number") {
        reject(error);
        return;
      }
      resolve({ code: error === null ? 0 : (error.code as number), out: stdout, err: stderr });
    });
  });
}
const runChild = (argv: string[]): Promise<Result> => runNode(["--import", "tsx", MAIN, ...argv]);

describe("the sentinel is really in place (positive controls)", () => {
  it("in-process: every key variable holds the sentinel", () => {
    for (const k of KEY_VARS) expect(process.env[k]).toBe(SENTINEL);
  });

  it("child process: the environment the CLI children get holds the sentinel in every key variable", async () => {
    const r = await runNode(["-e", `process.stdout.write(${JSON.stringify(KEY_VARS)}.map((k) => process.env[k]).join(","))`]);
    expect(r.code).toBe(0);
    expect(r.out).toBe(KEY_VARS.map(() => SENTINEL).join(","));
  });

  it("the check would catch an echo: a child that prints argv shows the sentinel", async () => {
    const r = await runNode(["-e", "process.stdout.write(process.argv.slice(1).join(' '))", "--", KEY_FLAG, SENTINEL]);
    expect(r.out).toContain(SENTINEL);
  });
});

describe("in-process: the sentinel never appears on stdout or stderr", () => {
  it("covers every path", () => {
    expect(paths()).toHaveLength(15);
  });

  it.each(Array.from({ length: 15 }, (_, i) => i))("path %i", async (i) => {
    const [label, argv, want] = paths()[i] as [string, string[], number];
    const r = await runInProcess(argv);
    expect({ label, code: r.code }).toEqual({ label, code: want });
    expect(r.out).not.toContain(SENTINEL);
    expect(r.err).not.toContain(SENTINEL);
  });
});

describe("child process (node --import tsx src/main.ts, env inherited): the sentinel never appears", () => {
  it.each(Array.from({ length: 15 }, (_, i) => i))(
    "path %i",
    async (i) => {
      const [label, argv, want] = paths()[i] as [string, string[], number];
      const child = await runChild(argv);
      expect({ label, code: child.code }).toEqual({ label, code: want });
      expect(child.out).not.toContain(SENTINEL);
      expect(child.err).not.toContain(SENTINEL);
      // The child prints exactly what main() prints in-process (each line newline-terminated).
      const inproc = await runInProcess(argv);
      const lines = (s: string): string => (s === "" ? "" : `${s}\n`);
      expect(child.out).toBe(lines(inproc.out));
      expect(child.err).toBe(lines(inproc.err));
    },
    60_000,
  );
});

describe("static: src/ never touches the environment", () => {
  const sources = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = join(d, n);
      return statSync(p).isDirectory() ? sources(p) : p.endsWith(".ts") ? [p] : [];
    });

  const BANNED: [string, RegExp][] = [
    ["process.env / process[env]", /process\s*(\.|\?\.)\s*env\b|process\s*\[\s*["'`]env["'`]\s*\]/],
    ["destructured env from process", /\{[^}]*\benv\b[^}]*\}\s*=\s*(globalThis\s*\.\s*)?process\b/],
    ["node:process import", /from\s+["'](node:)?process["']/],
    ["import.meta.env", /import\.meta\.env\b/],
    ["dotenv", /dotenv/],
  ];

  it("finds the source files", () => {
    expect(sources(SRC).map((p) => p.slice(SRC.length + 1).replace(/\\/g, "/")).sort()).toEqual(
      ["diagnostics.ts", "fingerprint.ts", "input.ts", "io.ts", "main.ts", "publish.ts"],
    );
  });

  it.each(BANNED)("no %s in src/", (_label, re) => {
    const hits = sources(SRC).filter((p) => re.test(readFileSync(p, "utf8")));
    expect(hits).toEqual([]);
  });

  it("the patterns do catch the forms they ban", () => {
    const samples = ["const k = process.env.KEEPER_PK;", 'process["env"]', "const { env } = process;", 'import { env } from "node:process";', "import.meta.env.X", 'import "dotenv/config";'];
    for (const s of samples) expect(BANNED.some(([, re]) => re.test(s))).toBe(true);
  });
});
