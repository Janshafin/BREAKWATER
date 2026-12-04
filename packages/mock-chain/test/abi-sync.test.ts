// src/abi.generated.ts must stay byte-identical to what scripts/gen-abi.ts produces from
// packages/fingerprint/abi/IBreakwaterHook.json (the forge-generated ABI, never hand-edited).
import { readFileSync } from "node:fs";
import type { ContractErrorName, ContractEventName, ContractFunctionName } from "viem";
import { describe, expect, expectTypeOf, it } from "vitest";
import { ABI_MODULE_URL, readAbiJson, renderAbiModule } from "../scripts/abi-render.ts";
import { breakwaterHookAbi } from "../src/abi.generated.ts";

type Abi = typeof breakwaterHookAbi;

describe("src/abi.generated.ts", () => {
  it("deep-equals packages/fingerprint/abi/IBreakwaterHook.json", () => {
    expect(breakwaterHookAbi).toEqual(readAbiJson());
  });

  it("is byte-identical to the generator output (no hand edits)", () => {
    expect(readFileSync(ABI_MODULE_URL, "utf8")).toBe(renderAbiModule(readAbiJson()));
  });

  it("keeps literal types for viem (as const)", () => {
    expectTypeOf<ContractEventName<Abi>>().toEqualTypeOf<
      "ExitOnly" | "ManifestActivated" | "ManifestCancelled" | "ManifestPending" | "Quarantined" | "Reopened"
    >();
    expectTypeOf<ContractFunctionName<Abi>>().toEqualTypeOf<
      "isQuarantined" | "liveSwapHash" | "mode" | "poke" | "reopen" | "specHash" | "status"
    >();
    expectTypeOf<"ControlDrift">().toExtend<ContractErrorName<Abi>>();
    expectTypeOf<"VelocityExceeded">().toExtend<ContractErrorName<Abi>>();
  });
});
