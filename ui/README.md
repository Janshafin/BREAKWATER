# Breakwater UI (d1/ui-v2)

UI design: Gillian Rozario (Figma)

Read-only view of Sepolia. No wallet needed. No keys, no transactions.

## PR description (round 3: remove everything fake or broken)
**What changed**
- **No mock data.** `DATA-AUDIT.md` classifies every value as CHAIN, REPO or STATIC. Figma mock content with no source in the repo was deleted: the incident table on Coverage, "10.6% price band", the MCP config and `check_control_plane` example on Docs, the `bw publish / grant-role / mine-hook / deploy-hook` commands (only `bw fingerprint` and `bw publish --dry-run` exist), replay buttons for tokens never run on Sepolia, reserves lines, band headroom, label/tier columns.
- **No wallet and no fake buttons.** Connect wallet, Poke, Poke pool, Run replay and the disabled Issuer wizard are gone. Poke and publish are shown as copyable "run from the terminal" commands, with real hashes from the M7 evidence. The header says "Read-only view of Sepolia. No wallet needed."
- **Real sources.** Coverage and the "what is not claimed" list are parsed from `docs/coverage-matrix.md`. The Landing verifier ("331 checks, 0 failures") is parsed from `docs/evidence/m5-verify/verify-output.txt`, and the test counts from `docs/evidence/docs-final/*-unit-tests.txt`.
- **Bugs.** `scripts/sweep.mjs` loads every route and clicks every link and button at 1440 and 390 px: no console errors or warnings. Fixed: bare `#anchor` links on Docs and Replays that sent the router to the landing page, a horizontal overflow on mobile, wrapped Copy buttons, clipped terminal blocks, focus lost after Refresh, "Blocked as intended" for the Breakwater pool result.
- Merged `origin/main` into this branch (merge, no rebase).

**Not done / not checked:** see the final report in the PR conversation; `forge test` and `run-verify.zsh` were not run.

---

# Breakwater UI v2 (d1/ui-v2)

Light redesign with a landing page. See `REDESIGN-NOTES.md` for the inspection, ranking and checks.

## PR description
**What:** white product UI (one blue accent, borders not shadows, Bricolage Grotesque / Public Sans / IBM Plex Mono via @fontsource, no CDN), a landing page at `/` with a live Sepolia status strip, a three-step explainer and a Proof block, a shared hash component (short, monospace, copy button, full hash on hover), an ENS-vs-active-vs-live comparison on Pool detail, a Refresh button, keyboard and mobile work. Dark theme dropped.
**Honesty:** all values come from Sepolia reads, the repo spec/evidence files (labelled), or read "unavailable". No wallet, no keys, no writes. Public RPC only; `.env` is not committed.
**Not done:** see section 5 of `REDESIGN-NOTES.md` (unchecked items) and the skipped features in its table.
**UI design:** Figma file by TBD (designer name to be added).

---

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

## Second pass (d1/ui-fix)
Checked against the Figma frames; see `FIGMA-CHECK.md` for the frame-by-frame table. Added: Issuer 6-step stepper, Agent log and Timeline (hook events from chain),
live minter set (F2), disabled Poke / Connect wallet / Run replay (labelled), loading and RPC-error states, mobile card layout with bottom nav, dark mobile,
copy buttons, and the "EXIT_ONLY on the next poke" note (computed from chain time and repo-spec Q; the stored state stays QUARANTINED).

## PR description
UI second pass: verify against Figma and fix deviations with real data only. No wallet, no writes, no keys. `ui/` only. Screenshots in `ui/screenshots/`.
Still different or not buildable (reasons in `FIGMA-CHECK.md`): per-field expected/live values, band headroom, board empty/row-change states, replay run states, several Issuer frames, mobile frames not compared one by one.

## Deviations from the design (and why)
- Design values are mock data. None are shown; anything not readable shows **unavailable**.
- Board has one row (the one real pool). Poke, Run replay, Connect wallet and the Issuer write flows are inert or omitted (no writes, no wallet).
- Pool detail: the hook exposes one swap hash, not per-field values, so Expected/Live per field are "unavailable"; fields outside the
  spec's field mask (4 = F2 only) read "not in this pool's field mask". Agent log and timeline are replaced by the Etherscan demo-tx list under Replays.
- Pool spec numbers (T, Q, P, G) come from `contracts/config/gala-managed-sepolia.json`, labelled as repo config, not chain.
- Replays: only ReplayGALA exists on Sepolia; reserves are not read ("unavailable"); the decoded error `PoolQuarantined()` is from the M7 evidence, labelled so.
- Coverage "reason and source" and the MCP command/args are TBD in the design, so they show "unavailable"/TBD.
- Not done: row-state-change animation, empty board state, replay run states, band headroom meter (F8 not enabled for this pool).
