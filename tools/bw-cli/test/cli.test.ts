import { describe, expect, it } from "vitest";
import { EXIT, main, parseCommand, USAGE, type Command } from "../src/main.ts";

/** Runs main() in-process and captures everything it writes. */
async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => void out.push(s), err: (s) => void err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const MARK = "zz-marker-value";

describe("parseCommand: valid commands", () => {
  it.each<[string[], Command]>([
    [["fingerprint", "--from-fields", "a.json"], { kind: "fingerprint", fromFields: "a.json" }],
    [["fingerprint", "--from-fields=a.json"], { kind: "fingerprint", fromFields: "a.json" }],
    [
      ["publish", "--name", "tok.iss.eth", "--from-fields", "a.json", "--dry-run"],
      { kind: "publish", name: "tok.iss.eth", fromFields: "a.json", dryRun: true },
    ],
    [
      ["publish", "--dry-run", "--from-fields", "a.json", "--name", "tok.iss.eth"],
      { kind: "publish", name: "tok.iss.eth", fromFields: "a.json", dryRun: true },
    ],
    [
      ["publish", "--name", "tok.iss.eth", "--from-fields", "a.json"],
      { kind: "publish", name: "tok.iss.eth", fromFields: "a.json", dryRun: false },
    ],
  ])("%j", (argv, want) => {
    expect(parseCommand(argv)).toEqual(want);
  });

  it.each([["--help"], ["-h"], ["help"], ["fingerprint", "--help"], ["publish", "-h"], ["fingerprint", "--from-fields", "a.json", "--help"]])(
    "%j is help",
    (...argv) => {
      expect(parseCommand(argv)).toEqual({ kind: "help" });
    },
  );
});

describe("parseCommand: usage errors", () => {
  it.each<[string, string[]]>([
    ["no command", []],
    ["unknown command", [MARK]],
    ["option before command", ["--from-fields", MARK]],
    ["fingerprint: missing --from-fields", ["fingerprint"]],
    ["fingerprint: --from-fields without a value", ["fingerprint", "--from-fields"]],
    ["fingerprint: empty --from-fields", ["fingerprint", "--from-fields", ""]],
    ["fingerprint: value that looks like an option", ["fingerprint", "--from-fields", "--dry-run"]],
    ["fingerprint: repeated --from-fields", ["fingerprint", "--from-fields", "a.json", "--from-fields", MARK]],
    ["fingerprint: extra positional", ["fingerprint", "--from-fields", "a.json", MARK]],
    ["fingerprint: --dry-run is not a fingerprint option", ["fingerprint", "--from-fields", "a.json", "--dry-run"]],
    ["fingerprint: --name is not a fingerprint option", ["fingerprint", "--from-fields", "a.json", "--name", MARK]],
    // Key-shaped option names. The usual private-key flag is not spelled out: scripts/check-secrets.sh bans that literal repo-wide.
    ["unknown option", ["fingerprint", "--from-fields", "a.json", "--key", MARK]],
    ["unknown option with =", ["fingerprint", "--from-fields", "a.json", `--signer-key=${MARK}`]],
    ["publish: missing --name", ["publish", "--from-fields", "a.json", "--dry-run"]],
    ["publish: missing --from-fields", ["publish", "--name", MARK, "--dry-run"]],
    ["publish: empty --name", ["publish", "--name", "", "--from-fields", "a.json", "--dry-run"]],
    ["publish: --dry-run with a value", ["publish", "--name", "t.i.eth", "--from-fields", "a.json", `--dry-run=${MARK}`]],
    ["publish: repeated --dry-run", ["publish", "--name", "t.i.eth", "--from-fields", "a.json", "--dry-run", "--dry-run"]],
    ["publish: unknown option", ["publish", "--name", "t.i.eth", "--from-fields", "a.json", "--dry-run", "--account", MARK]],
  ])("%s", (_label, argv) => {
    const r = parseCommand(argv);
    expect(r.kind).toBe("usage");
    if (r.kind !== "usage") return;
    expect(r.message.length).toBeGreaterThan(0);
    // Messages never echo argv values (a key could be pasted into the wrong place).
    expect(r.message).not.toContain(MARK);
    expect(r.message).not.toContain("a.json");
  });
});

describe("main: exit codes and streams", () => {
  it("--help prints usage to stdout and exits 0", async () => {
    const r = await run(["--help"]);
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toBe(USAGE);
    expect(r.err).toBe("");
  });

  it("usage names both commands and their flags", () => {
    expect(USAGE).toContain("bw fingerprint --from-fields <fields.json>");
    expect(USAGE).toContain("bw publish --name <token.issuer.eth> --from-fields <fields.json> --dry-run");
  });

  it.each([[[]], [["nope"]], [["fingerprint"]], [["publish", "--name", "t.i.eth"]], [["fingerprint", "--from-fields", "a", `--x=${MARK}`]]])(
    "usage error %j: exit 2, message + usage on stderr, nothing on stdout",
    async (argv) => {
      const r = await run(argv);
      expect(r.code).toBe(EXIT.USAGE);
      expect(r.out).toBe("");
      expect(r.err).toMatch(/^bw: /);
      expect(r.err).toContain(USAGE);
      expect(r.err).not.toContain(MARK);
    },
  );

  it("exit codes are 0 ok, 1 refused/invalid, 2 usage", () => {
    expect(EXIT).toEqual({ OK: 0, FAIL: 1, USAGE: 2 });
  });
});
