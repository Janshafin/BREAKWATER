# Breakwater UI (read-only, Sepolia)

Static web app (Vite, plain JS, [viem](https://viem.sh)) for the Figma "Breakwater Product UI". It reads the MANAGED hook
`0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` on Sepolia. **No wallet, no keys, no transactions.**

```sh
cd ui
cp .env.example .env     # set SEPOLIA_RPC_URL to a PUBLIC Sepolia RPC (it is inlined into the bundle); .env is never committed
npm install --no-workspaces
npm run dev              # or: npm run build && npm run preview
npm run shots            # Playwright screenshots into ui/screenshots (needs `npm run build` and `npx playwright install chromium`)
```

Screens (hash routes): Board, Pool detail, Replays, Coverage, Issuer, Docs. `?theme=dark` forces the dark tokens.

## What is read from chain (block-pinned, one snapshot per load)
`status()` (state, active/pending hashes, first/last seen, quarantinedAt, reopenedAt), `liveSwapHash()`, `mode()`, `specHash()`,
the `breakwater.manifest` ENS text record (resolver `resolve(dnsName, text(...))`, as the keeper does), the latest `Quarantined` event
(changed field), and the receipt status of the 24 demo transactions. ABI: `forge inspect IBreakwaterHook abi` (`src/hookAbi.json`).
Demo tx hashes: `src/demoTxs.json`, taken from `docs/evidence/m7-live-demo/README.md` at commit `8d5bf97`
(that file is not on `main` or `d1/ui`); each row shows its receipt as read from Sepolia, not the recorded one.

## Deviations from the design (and why)
- Design values are mock data. None are shown; anything not readable shows **unavailable**.
- Board has one row (the one real pool). Poke, Run replay, Connect wallet and the Issuer write flows are inert or omitted (no writes, no wallet).
- Pool detail: the hook exposes one swap hash, not per-field values, so Expected/Live per field are "unavailable"; fields outside the
  spec's field mask (4 = F2 only) read "not in this pool's field mask". Agent log and timeline are replaced by the Etherscan demo-tx list under Replays.
- Pool spec numbers (T, Q, P, G) come from `contracts/config/gala-managed-sepolia.json`, labelled as repo config, not chain.
- Replays: only ReplayGALA exists on Sepolia; reserves are not read ("unavailable"); the decoded error `PoolQuarantined()` is from the M7 evidence, labelled so.
- Coverage "reason and source" and the MCP command/args are TBD in the design, so they show "unavailable"/TBD.
- Not done: Dark mobile, loading/empty skeleton states beyond a "Reading Sepolia…" line, row-state-change animation, band headroom meter (the hook does not expose it).
