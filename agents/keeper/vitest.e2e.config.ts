import { defineConfig } from "vitest/config";

// Anvil e2e only (test/e2e/**). Run: BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper
// Without BW_ANVIL_E2E=1 the suite is skipped before anything is spawned. Never part of `npm test`.
export default defineConfig({
  test: {
    include: ["test/e2e/**/*.e2e.test.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 1_200_000, // the first forge script compiles the contracts
  },
});
