/**
 * Compile-time check (enforced by `npm run typecheck`, which includes test/): a real viem PublicClient fits every
 * client interface the keeper uses, with no cast. The client is constructed but never called: no network.
 */
import { createPublicClient, http } from "viem";
import { foundry, sepolia } from "viem/chains";
import { describe, expect, test } from "vitest";
import type { KeeperClient } from "../src/loop.ts";
import type { SendClient } from "../src/sender.ts";
import type { EventsClient, SnapshotClient } from "../src/snapshot.ts";
import type { SpecReadClient } from "../src/spec.ts";
import type { CliClient } from "../src/main.ts";

describe("a viem PublicClient fits the keeper's client interfaces (compile time, no network)", () => {
  const local = createPublicClient({ chain: foundry, transport: http("http://127.0.0.1:8545") });
  const testnet = createPublicClient({ chain: sepolia, transport: http("http://127.0.0.1:8545") });

  // Each assignment fails `tsc` if the PublicClient's method types do not fit.
  const asKeeper: KeeperClient = local;
  const asSnapshot: SnapshotClient = local;
  const asEvents: EventsClient = local;
  const asSend: SendClient = local;
  const asSpec: SpecReadClient = local;
  const asCli: CliClient = local;
  const asCliSepolia: CliClient = testnet;

  test("the assignments compile (vitest does not type-check; typecheck does)", () => {
    for (const c of [asKeeper, asSnapshot, asEvents, asSend, asSpec, asCli, asCliSepolia]) expect(c).toBeTypeOf("object");
  });
});
