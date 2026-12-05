/**
 * bw: the Breakwater issuer CLI (trimmed scope, D3 Task C).
 *
 *   bw fingerprint --from-fields <fields.json>
 *   bw publish --name <token.issuer.eth> --from-fields <fields.json> --dry-run
 *
 * Offline only: no network, no keys. This module never reads `process.env`, and its error messages never echo
 * an argv value, so a key pasted into the wrong place cannot be printed back.
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, type ParseArgsConfig } from "node:util";

/** Exit codes: 0 ok, 1 refused or invalid input, 2 usage error. */
export const EXIT = { OK: 0, FAIL: 1, USAGE: 2 } as const;

export const USAGE = [
  "usage:",
  "  bw fingerprint --from-fields <fields.json>",
  "  bw publish --name <token.issuer.eth> --from-fields <fields.json> --dry-run",
  "  bw --help",
  "",
  "Offline only: bw makes no network call and never reads or prints a key.",
  "exit codes: 0 ok, 1 refused or invalid input, 2 usage error",
].join("\n");

export type Command =
  | { kind: "help" }
  | { kind: "fingerprint"; fromFields: string }
  | { kind: "publish"; name: string; fromFields: string; dryRun: boolean };

export type ParseResult = Command | { kind: "usage"; message: string };

export interface Io {
  /** Writes one line (no trailing newline) to stdout. */
  out(s: string): void;
  /** Writes one line (no trailing newline) to stderr. */
  err(s: string): void;
}

type Options = NonNullable<ParseArgsConfig["options"]>;

const HELP_OPT: Options = { help: { type: "boolean", short: "h" } };
const SUBCOMMANDS: Readonly<Record<"fingerprint" | "publish", Options>> = {
  fingerprint: { ...HELP_OPT, "from-fields": { type: "string" } },
  publish: { ...HELP_OPT, name: { type: "string" }, "from-fields": { type: "string" }, "dry-run": { type: "boolean" } },
};

const usage = (message: string): ParseResult => ({ kind: "usage", message });

/** Parses argv (without the node and script entries). Never throws; never puts an argv value into a message. */
export function parseCommand(argv: readonly string[]): ParseResult {
  const [cmd, ...rest] = argv;
  if (cmd === undefined) return usage("missing command");
  if (cmd === "help" || cmd === "--help" || cmd === "-h") return { kind: "help" };
  if (cmd.startsWith("-")) return usage("expected a command before any option");
  if (cmd !== "fingerprint" && cmd !== "publish") return usage("unknown command");

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({ args: [...rest], options: SUBCOMMANDS[cmd], strict: true, allowPositionals: false, tokens: true });
  } catch {
    // Node's own messages quote the offending argument, which may be a secret: replace them.
    return usage(`${cmd}: unknown option, unexpected argument, or an option missing its value`);
  }
  const { values, tokens } = parsed;
  if (values.help === true) return { kind: "help" };

  const seen = new Set<string>();
  for (const t of tokens ?? []) {
    if (t.kind !== "option") continue;
    if (seen.has(t.name)) return usage(`${cmd}: an option is given more than once`);
    seen.add(t.name);
  }

  const str = (key: string): string | undefined => {
    const v = values[key];
    return typeof v === "string" ? v : undefined;
  };
  const fromFields = str("from-fields");
  if (fromFields === undefined || fromFields === "") return usage(`${cmd}: --from-fields <fields.json> is required`);
  if (cmd === "fingerprint") return { kind: "fingerprint", fromFields };

  const name = str("name");
  if (name === undefined || name === "") return usage("publish: --name <token.issuer.eth> is required");
  return { kind: "publish", name, fromFields, dryRun: values["dry-run"] === true };
}

/** Runs one bw invocation and returns its exit code. All output goes through `io`. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  const c = parseCommand(argv);
  switch (c.kind) {
    case "usage":
      io.err(`bw: ${c.message}`);
      io.err(USAGE);
      return EXIT.USAGE;
    case "help":
      io.out(USAGE);
      return EXIT.OK;
    case "fingerprint":
    case "publish":
      // Build steps 3-5 replace this.
      io.err(`bw ${c.kind}: not implemented yet`);
      return EXIT.FAIL;
  }
}

/** Process entry: wires main() to stdout/stderr and sets the exit code. */
export async function run(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  process.exitCode = await main(argv, {
    out: (s) => void process.stdout.write(`${s}\n`),
    err: (s) => void process.stderr.write(`${s}\n`),
  });
}

function isEntry(): boolean {
  const script = process.argv[1];
  if (script === undefined) return false;
  try {
    return realpathSync(resolve(script)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) await run();
