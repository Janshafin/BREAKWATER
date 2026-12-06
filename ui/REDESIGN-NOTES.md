> **Note.** Written before round 3. The Issuer, Coverage and Docs screens it mentions have since been rebuilt on real sources; see `DATA-AUDIT.md`.

# Redesign notes (d1/ui-v2)

## 1. Inspection of the app on `main` (d1/ui-fix, merged)
Reviewed by running the app against Sepolia. Every screen was viewed in the previous pass, the identical code; the Board and Pool detail were reviewed again before this redesign.

**Weak: visual.** Blue-grey paper background everywhere, so cards barely separate from the page; two near-identical blues; type is a generic grotesque; hashes are 66-character blobs that wrap and push layouts around; dark theme doubles the surface to maintain and never earned its place; top bar carries a disabled "Connect wallet" that looks broken.
**Weak: hierarchy.** The first screen is a one-row table. Nothing says what Breakwater is. The most important fact (the pool is QUARANTINED because the minter set changed with no notice, and it will go EXIT_ONLY on the next poke) is a chip in a table cell.
**Weak: information.** No story: a visitor must read 24 transaction rows to see that an unannounced change was blocked. No place that compares what ENS announced with what is active and what is live. Proof (verifier, test counts) lives only in markdown.

## 2. What a judge needs in 60 seconds
1. What it is, in one line and two sentences.
2. The live state of the real hook on Sepolia, right now (state, active vs live match, exit-only note).
3. How it works in three steps, ending with "liquidity removal is never blocked".
4. Proof: transactions on Etherscan where an announced change passed and an unannounced one was blocked, the same trade succeeding on the hookless twin, the verifier result and test counts.
5. A way to go deeper (Board, Pool detail, Replays) without a wallet.

## 3. Ranked features (judge value ÷ effort), real data only
| # | Feature | Value | Effort | Status |
|---|---|---|---|---|
| 1 | Landing page with live status strip | very high | M | built |
| 2 | Hash component: short, monospace, copy button, full hash on hover/focus | high | S | built, used on every screen |
| 3 | Proof block: curated demo txs with labels, verifier 200/0, test counts from repo files | very high | S | built |
| 4 | Three-way manifest comparison on Pool detail (ENS record vs active vs live swap hash) | high | S | built |
| 5 | Refresh button (re-reads the chain, read-only) | medium | S | built |
| 6 | Keyboard: skip link, visible focus rings, logical tab order | medium | S | built |
| 7 | Notice-window timeline for a pending manifest | medium | M | skipped: the hook is not PENDING now, so it could only be shown with mock data |
| 8 | Per-field expected/live values | high | n/a | skipped: the hook exposes one swap hash |
| 9 | Band headroom meter | medium | n/a | skipped: F8 is not enabled for this pool |
| 10 | Live updates via polling/websocket | low | M | skipped: refresh button covers it |
| 11 | Replay run, poke, wallet | - | - | dropped: needs a wallet or a write |

## 4. Visual system
- **Colour (60/30/10):** canvas `#F7F8FA` (about 60%), white raised surfaces with a 1 px border `#E3E7EE` (about 30%), one accent `#1D4ED8` (about 10%: primary buttons, links, active nav, focus). Accent contrast on white 6.7:1. Borders before shadows; no shadows at all except none needed.
- **Status colours** (always with a glyph and a word, never colour alone): ACTIVE `#166534` ●, PENDING `#B45309` ◐, QUARANTINED `#B91C1C` ■, EXIT_ONLY `#6D28D9` ⇥. All at least 4.5:1 on white.
- **Fonts**, self-hosted via @fontsource: **Bricolage Grotesque** (headings; a slightly condensed, characterful grotesque that reads as engineered rather than corporate), **Public Sans** (body; designed for clear public-service text, very legible at 14 px), **IBM Plex Mono** (hashes and addresses; clear 0/O and 1/l, which matters for hashes). Weights used: 400 and 600 only.
- **Scale:** 12 / 14 / 16 / 20 / 28 / 44 / 56 px. **Spacing:** 4 / 8 / 16 / 24 / 32 / 48 px. Radius 2 px.
- Dark theme dropped (not free to keep). No gradients, glass, shadows or decorative graphics.

## 5. Results and checks
- Built: landing page at `/`, live status strip, three steps, Proof block (10 curated txs with receipts read from Sepolia, verifier 200 PASS / 0 FAIL from `docs/evidence/m5-verify/verify-output.txt`, unit-test counts from `docs/evidence/docs-final/*-unit-tests.txt`), hash component on every screen, ENS vs active vs live comparison, Refresh, skip link, focus rings, mobile cards, loading and error states.
- The task text said "131 + 200 = 331 PASS". The only verifier file in the repo says `PASS: 200 FAIL: 0`; there is no 131 anywhere, so only 200 is shown.
- Test counts are for the five TS packages only (the Foundry totals are in other files and are not shown).
- Keyboard: tab order printed by `npm run shots` for `/` and Board: skip link, brand, 5 nav links, page buttons, Refresh, links. Logical, no traps. One extra stop on the Board after Refresh (the page body) is a known quirk of `main tabindex=-1` focus on the skip link; not fixed.
- Contrast: accent `#1D4ED8` on white 6.7:1; muted `#475467` on `#F7F8FA` about 7:1; status colours are all above 4.5:1 on white. Computed by hand, not with a tool.
- Full-page screenshots show the fixed mobile bottom nav in mid-page; that is a screenshot artefact (fixed elements), not a layout bug.
- Not checked: real devices, screen-reader output, Firefox/Safari, widths other than 1440 and 390, tab order on screens other than Landing and Board, the Issuer step 2 and step 6 screenshots (regenerated, not viewed).
- "Reverted" on the Replays Breakwater card is green (the intended outcome) with a square glyph and a word; a judge could read green as "bad"; left as is.
