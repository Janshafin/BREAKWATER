import { defineConfig } from "vitest/config";

// Sepolia-fork e2e only (test/e2e/**). Run: BW_FORK_E2E=1 npm run test:e2e -w @breakwater/lp-exit-agent (needs SEPOLIA_RPC_URL)
// Without BW_FORK_E2E=1 the suite is skipped before anything is spawned. Never part of `npm test`.
export default defineConfig({
  test: {
    include: ["test/e2e/**/*.e2e.test.ts"],
    fileParallelism: false,
    testTimeout: 600_000,
    hookTimeout: 300_000, // anvil fork start-up and the first reads from the upstream RPC
  },
});
