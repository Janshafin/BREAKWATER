# @breakwater/mock-chain

> **MOCK. No Breakwater contract is deployed.** Every fixture has a top-level `"mock": true`, and every value is visibly fake:
> - addresses `0x1111…11NN`;
> - hashes `0xaaaa…aaNN`;
> - transaction hashes `0xeeee…eeNN`.
>
> Every claim shown is **PLANNED** (Plan v3 N6). Nothing here is TESTED (LOCAL) or DEMONSTRATED (SEPOLIA).

These are fixtures and demo scenarios for the UI to use before any contract exists. They come in two forms:
- plain JSON files under `fixtures/` (for design work, e.g. Figma);
- a TypeScript entry point, `src/index.ts`.

**Fixtures are UI rows, not `breakwater.fields` records.** The fake hashes do not recompute, so they would fail `verifyFields`.

## Scope (Plan v3 MVP, `docs/interfaces.md`)

- **Core fields:** F0 (optional, `HAS_EPOCH`), F1, F2, F4 (U0 only) and F7 (rule).
- **Cut and masked:** F3, F5, F6, T1–T3 and F9. U2 is cut too.
- **F8** belongs only to the separate `BreakwaterHookBand` variant. It is never a core row.

## ABI

`src/abi.generated.ts` is generated from `packages/fingerprint/abi/IBreakwaterHook.json` by `npm run gen:abi -w @breakwater/mock-chain`. It wraps that JSON `as const` and is never retyped by hand. `test/abi-sync.test.ts` fails if the two drift apart.

## Demo spec numbers

**The fixtures use `docs/interfaces.md` §4** (Plan v3 §F.2, "demonstration values, not recommendations"), on `chainId` 11155111. These differ from the old BUILD_PLAN §0 demo values. Where the two disagree, §4 wins.

| Parameter | `interfaces.md` §4 (used) | Old BUILD_PLAN §0 |
|---|---|---|
| `T` (notice) | 300 s | 180 s |
| `Q` (quarantine limit) | 720 s | 480 s |
| `P` (heartbeat) | 150 s | 45 s |
| `G` (grace) | 300 s | 180 s |
| `velocityCap` / `velocityWindow` | 1,000,000 tokens / 3600 s | 1,000,000 tokens / 3600 s |
| `maxDropTicks` / `bandWindow` | 0 / 0 (F8 is the Band variant only) | 1625 (≈15%) / 600 s |
| `baseFeePips` | 3000 | 3000 |
| `reopenFeeStartPips` / `reopenDecaySecs` | 0 / 0 (reopen fee cut) | 50,000 / 120 s |
