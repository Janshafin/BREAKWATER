import { describe, expect, it } from "vitest";
import { EncodingError } from "@breakwater/fingerprint";
import { describeError, safePath, safePointer, verifyReason } from "../src/diagnostics.ts";

const MARK = "zz-marker-value";

describe("safePath", () => {
  it.each<[string, string]>([
    ["spec.token", "spec.token"],
    ["raw.f1.admins[3]", "raw.f1.admins[3]"],
    ["raw.t1[0][2]", "raw.t1[0][2]"],
    [`raw.f4.${MARK}`, "raw.f4"],
    [`spec.${MARK}`, "spec"],
    ["raw.secretKey.owner", "raw"],
    [MARK, "input"],
    ["", "input"],
  ])("%j -> %j", (p, want) => {
    expect(safePath(p)).toBe(want);
  });
});

describe("describeError", () => {
  it("drops the quoted value from an encoder message", () => {
    expect(describeError(new EncodingError(`spec.aux: not a lowercase 0x-prefixed 20-byte address: "${MARK}"`))).toBe(
      "spec.aux: not a lowercase 0x-prefixed 20-byte address",
    );
  });

  it("drops the number from an out-of-range message", () => {
    expect(describeError(new EncodingError("spec.mode: 98765 out of range for uint8"))).toBe("spec.mode: out of range for uint8");
  });

  it("an unrecognised encoder message becomes 'invalid value'", () => {
    expect(describeError(new EncodingError(`spec.T: something new ${MARK}`))).toBe("spec.T: invalid value");
    expect(describeError(new EncodingError(MARK))).toBe("input: invalid value");
  });

  it("a non-encoder error shows only its class name", () => {
    expect(describeError(new TypeError(MARK))).toBe("internal error (TypeError)");
    expect(describeError(MARK)).toBe("internal error (unknown)");
  });
});

describe("safePointer", () => {
  it.each<[string, string]>([
    ["", "/"],
    ["/policyHints/note", "/policyHints/note"],
    ["/policyHints/relevantTriggers/0", "/policyHints/relevantTriggers/0"],
    ["/fields/F2/raw/minters/3", "/fields/F2/raw/minters/3"],
    [`/fields/F1/raw/${MARK}`, "/fields/F1/raw"],
    [`/${MARK}/note`, "/"],
  ])("%j -> %j", (p, want) => {
    expect(safePointer(p)).toBe(want);
  });
});

describe("verifyReason", () => {
  it.each<[string, string]>([
    ["spec: validity rule V14 fails (docs/interfaces.md §2)", "spec: validity rule V14 fails"],
    [`C-F4: raw.f4.tokenCodehash 0x${"11".repeat(32)} != spec.pinnedCodehashes[0] 0x${"22".repeat(32)}`, "C-F4: rejected"],
    [`fields.F2.hash: stated 0x${"11".repeat(32)}, recomputed 0x${"22".repeat(32)}`, "fields.F2.hash: rejected"],
    [`hashes.swapHash: stated ${MARK}, recomputed ${MARK}`, "hashes.swapHash: rejected"],
    [`manifest.specHash: record ${MARK} != manifest ${MARK}`, "manifest.specHash: rejected"],
    [`${MARK}: ${MARK}`, "record: rejected"],
    [MARK, "record: rejected"],
  ])("%j -> %j", (m, want) => {
    expect(verifyReason(m)).toBe(want);
    expect(verifyReason(m)).not.toContain(MARK);
  });
});
