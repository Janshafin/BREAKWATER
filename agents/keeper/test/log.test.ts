import type { KeeperLogLine } from "@breakwater/mock-chain";
import { describe, expect, test } from "vitest";
import { LogLineError, createLogger, formatLogLine, toLogLine, type LogInput } from "../src/log.ts";
import type { Hash32 } from "../src/types.ts";

// A planted signing-key-shaped value, built at run time (no key literal in the repo; the secret gate stays clean).
const planted = `0x${"5a".repeat(32)}`;
const TX = `0x${"ee".repeat(32)}` as Hash32;

const input: LogInput = { now: 1_800_000_000n, block: 42n, state: "ACTIVE", action: "none", reason: "in sync", txHash: null };

function capture() {
  const out: string[] = [];
  return { out, logger: createLogger((c) => out.push(c)) };
}

describe("toLogLine() / formatLogLine(): the KeeperLogLine shape", () => {
  test("exactly the six fields, in order, with decimal strings", () => {
    const line = toLogLine({ ...input, action: "poke", txHash: TX });
    expect(formatLogLine(line)).toBe(
      `{"ts":"1800000000","block":"42","state":"ACTIVE","action":"poke","reason":"in sync","txHash":"${TX}"}`,
    );
    expect(Object.keys(JSON.parse(formatLogLine(line)))).toEqual(["ts", "block", "state", "action", "reason", "txHash"]);
  });

  test("txHash null when nothing was sent", () => {
    expect(JSON.parse(formatLogLine(toLogLine(input))).txHash).toBeNull();
  });

  test("an extra property on the input never reaches the output", () => {
    const sneaky = { ...input, pk: planted, client: { url: "http://example.invalid/secret" } } as unknown as LogInput;
    const text = formatLogLine(toLogLine(sneaky));
    expect(text).not.toContain(planted);
    expect(text).not.toContain("example.invalid");
  });

  test("formatLogLine drops extra properties of a line too", () => {
    const line = { ...toLogLine(input), pk: planted } as unknown as KeeperLogLine;
    expect(formatLogLine(line)).not.toContain(planted);
  });

  test("a newline in the reason cannot split the entry", () => {
    const text = formatLogLine(toLogLine({ ...input, reason: "a\nb\r\nc" }));
    expect(text).not.toMatch(/[\r\n]/);
    expect(JSON.parse(text).reason).toBe("a b c");
  });

  test("a long reason is cut to 500 characters", () => {
    const r = toLogLine({ ...input, reason: "x".repeat(2000) }).reason;
    expect(r.length).toBe(500);
    expect(r.endsWith("…")).toBe(true);
  });

  test.each<[string, Partial<LogInput>]>([
    ["trip (no trip() in the MVP hook)", { action: "trip" as never }],
    ["an unknown state", { state: "PAUSED" as never }],
    ["a negative block", { block: -1n }],
    ["a number instead of a bigint", { now: 1 as never }],
    ["an uppercase tx hash", { action: "poke", txHash: `0x${"EE".repeat(32)}` as Hash32 }],
    ["a short tx hash", { action: "poke", txHash: "0xee" as Hash32 }],
    ["a txHash on a none line", { action: "none", txHash: TX }],
  ])("refuses %s", (_name, patch) => {
    expect(() => toLogLine({ ...input, ...patch })).toThrow(LogLineError);
  });
});

describe("createLogger(): redaction of registered secrets", () => {
  test("a planted key never appears in the output, in any form", () => {
    const { out, logger } = capture();
    logger.addSecret(planted);
    logger.log({ ...input, reason: `with 0x: ${planted}` });
    logger.log({ ...input, reason: `bare: ${planted.slice(2)}` });
    logger.log({ ...input, reason: `upper: ${planted.toUpperCase().replace("0X", "0x")}` });
    const all = out.join("");
    expect(all).not.toContain(planted.slice(2));
    expect(all.toLowerCase()).not.toContain(planted.slice(2));
    expect(all.match(/\[redacted\]/g)).toHaveLength(3);
  });

  test("redaction applies to lines logged after the secret is registered", () => {
    const { out, logger } = capture();
    logger.log({ ...input, reason: "nothing secret" });
    logger.addSecret(planted);
    logger.log({ ...input, reason: planted });
    expect(JSON.parse(out[1] ?? "").reason).toBe("[redacted]");
  });

  test("refuses to register a secret shorter than 16 characters", () => {
    expect(() => createLogger(() => {}).addSecret("0x1234")).toThrow(LogLineError);
  });

  test("writes one newline-terminated JSON line per call and returns it", () => {
    const { out, logger } = capture();
    const line = logger.log({ ...input, state: "QUARANTINED", action: "poke", reason: "drift", txHash: TX });
    expect(out).toHaveLength(1);
    expect(out[0]?.endsWith("\n")).toBe(true);
    expect(out[0]?.split("\n")).toHaveLength(2);
    expect(JSON.parse(out[0] ?? "")).toEqual(line);
  });

  test("a refused line writes nothing", () => {
    const { out, logger } = capture();
    expect(() => logger.log({ ...input, action: "trip" as never })).toThrow(LogLineError);
    expect(out).toHaveLength(0);
  });
});
