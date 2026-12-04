/**
 * Compile-time check: a real viem PublicClient is accepted by readLiveFields with no cast.
 * `npm run typecheck` is what proves it. At runtime the client is only constructed, never called,
 * so no network request is made (viem opens no connection until a request is sent).
 */
import { createPublicClient, http } from "viem";
import { describe, expect, it } from "vitest";
import { readLiveFields, type ReadClient } from "../src/read.ts";
import type { Spec } from "../src/types.ts";

const client = createPublicClient({ transport: http("http://127.0.0.1:8545") });

// Never invoked: it only has to type-check.
export async function neverCalled(spec: Spec, block: bigint) {
  await readLiveFields(client, spec, block);
  await readLiveFields(client, spec);
}

// Direct assignability to the ReadClient interface, also without a cast.
export const asReadClient: ReadClient = client;

describe("viem PublicClient typing", () => {
  it("a PublicClient is assignable to ReadClient (checked by tsc) and exposes the three methods used", () => {
    expect(typeof client.readContract).toBe("function");
    expect(typeof client.getCode).toBe("function");
    expect(typeof client.getBlockNumber).toBe("function");
  });
});
