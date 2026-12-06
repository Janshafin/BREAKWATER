> **Superseded.** This checklist describes the first build. The Figma mock content it mentions (Issuer wallet wizard, Coverage incident table, Docs MCP template, replay picker) has since been removed; see `DATA-AUDIT.md`.

# Figma frame to screen checklist

Figma: Breakwater Product UI (file key `brM6hPE0EKAHqQGY3ASu9v`). All Figma values are mock data; none were copied. Status words:
**matches**, **fixed** (changed in this pass), **differs** (still different, with the reason), **no data** (not buildable with real data).

How the frames were checked: I read the page and frame lists through the Figma MCP for all pages (00 Cover, 01 Tokens, 10 Board, 20 Pool Detail,
30 Replays, 40 Coverage, 50 Issuer, 60 Docs). I looked at rendered screenshots of these frames: Board success light, empty, loading, error, dark and
mobile; Pool Detail ACTIVE/PENDING light, QUARANTINED light/dark/mobile, ENS unreadable; Replays recorded, failure, dark; Coverage light; Docs light;
Issuer connect wallet, fingerprint preview, announce a change. The other frames of a family (listed by name) I did not open one by one; their row says so.
Not looked at in Figma: Docs mobile/390, Coverage mobile content, Replays Running/Done-* states, Issuer 03/04/05/missing role/ENS expired frames, Prototype page 90, archive page 99.

| Figma frame(s) | App screen / state | Status | Notes |
|---|---|---|---|
| 01 Tokens light + dark, Arctic Blue audit | `src/style.css` variables, `?theme=dark` | matches | Palette C, radius 2 px, 1 px rules, Instrument Sans + JetBrains Mono. Dark is a separate token set, as the Figma note says. |
| 10 Board / Success / Light / 1440 | `#/board` | fixed | One real row. Added disabled Poke and Connect wallet (labelled), Last event, window countdown to exit-only, token link. Band headroom: "unavailable" (F8 not enabled for this pool). |
| 10 Board / Success / Dark / 1440 | `#/board?theme=dark` | matches | |
| 10 Board / Success / Light / 390 | `#/board` at 390 px | fixed | Card layout, bottom nav, Connect wallet in the top bar (disabled). |
| 10 Board / Success / Dark 390 (absent in Figma) | `#/board?theme=dark` at 390 px | fixed | Built; Figma has no frame for it. |
| 10 Board / Loading (light, dark, 390) | skeleton rows + "Reading chain…" | fixed | |
| 10 Board / Error-RPC (light, dark, 390) | "RPC unavailable" panel, every value "unavailable" | differs | Figma shows stale rows and a fallback-RPC retry; the app has one RPC and no cached values, so nothing can be stale. |
| 10 Board / Empty (light, dark, 390) | none | no data | Needs a pool registry; the app reads one configured pool. |
| 10 Board / Row state change (light, dark, 390) | none | no data | Needs polling history; not built. |
| 10 Board / Success / Light / 1280 | `#/board` | matches | Same layout, responsive. |
| 20 Pool Detail / QUARANTINED / Light + Dark + 390 | `#/pool` | fixed | Banner now "Quarantined: minter set changed with no notice. Swaps paused. Withdrawals open." from the latest Quarantined event; caption line; copy buttons; Agent log and Timeline from hook events. Copy expected/live: the hook has no per-field values, so the buttons copy the whole-pool active and live hashes (labelled). |
| 20 Pool Detail / ACTIVE, PENDING, EXIT_ONLY (light/dark/390) | `#/pool` by stored state | fixed | Same screen, banner text per state. Not exercised live: the hook is QUARANTINED. |
| 20 Pool Detail / ENS unreadable | red "Manifest unavailable…" line when the ENS read fails | fixed | Code path only; the ENS read succeeds today. |
| 20 Pool Detail / Getter unreadable | live hash shows "unavailable" with the RPC error | fixed | Code path only. |
| 20 Pool Detail / Snapshot | Mode shows "Snapshot · issuer not adopted" on Board | matches | Code path only; this hook is MANAGED. |
| 20 Pool Detail / Loading (light, dark, 390) | skeleton | fixed | |
| 20 Pool Detail / Pending demo | none | no data | Prototype-only frame. |
| 20 Pool Detail field table expected/live values | "unavailable" per field | no data | The hook exposes one swap hash, not per-field values. F2 shows the live MINTER_ROLE member count (real); the expected set is not exposed. |
| 20 Pool Detail pool spec | repo spec values, labelled | differs | T/Q/P/G come from `contracts/config/gala-managed-sepolia.json`, not the chain. Figma values (180/480/45/180 s, 15% band) are mock and not used. |
| EXIT_ONLY note (not in Figma) | "EXIT_ONLY on the next poke" on Board and Pool detail | fixed | Computed: block time ≥ quarantinedAt + Q (Q from repo spec). Stored state still shows QUARANTINED. |
| 30 Replays / Recorded (light, dark) | `#/replays` | fixed | Real tx receipts. Hookless "Succeeded" and Breakwater "Reverted" read from Sepolia. Reserves "unavailable". Decoded error labelled as M7 evidence. Picker shows the five buttons; only ReplayGALA is enabled. Figma title "Hyperbridge, Apr 2026" is not used (not a run on Sepolia). |
| 30 Replays / Failure | "○ Outcome unavailable" when the RPC fails | differs | Figma shows "Replay failed / raw revert data"; the app never runs replays. |
| 30 Replays / Idle, Running, Done-ReplayDOT, DOT 1b, ANKR, SAND, GALA (light, dark, 390) | none | no data | These run replays (write transactions) or show mock reserves; Run replay stays disabled. |
| 40 Coverage / Overview / Light 1440 | `#/coverage` | matches | Reason and source cells read "unavailable" (the design says TBD). |
| 40 Coverage / Overview / 390 | `#/coverage` at 390 px | fixed | Card rows. Not compared frame by frame. |
| 50 Issuer / Connect wallet, Fingerprint preview, Announce a change (1440) | `#/issuer` stepper, steps 1, 2, 6 | fixed | Same 6-step layout. Every publishing action is disabled. Values: live minter count, active/live swap hash; the rest "unavailable". Token/OApp addresses labelled repo files. |
| 50 Issuer / Publish to ENS, Deploy hook, Create pool (1440) | stepper steps 3, 4, 5 | differs | I did not open these Figma frames; built from their names with real ENS record, hook, deploy tx and pool ids. |
| 50 Issuer / Wallet not connected, Missing role, ENS name expired | step 1 shows "Wallet not connected" | differs | Missing role and ENS expired need a wallet or a name expiry read; not built. |
| 50 Issuer 390 frames | `#/issuer` at 390 px | fixed | Steps become a horizontal strip. Not compared frame by frame. |
| 60 Docs / Quickstart / Light 1440 | `#/docs` | fixed | Added Copy buttons (client-side clipboard only). MCP command/args stay TBD, as in the design. |
| 60 Docs / 390 | `#/docs` at 390 px | differs | Responsive, not compared with the frame. |
| 90 Prototype, 99 archive | none | no data | Navigation prototype and archive; not screens. |
| Handoff notes: keyboard order, ARIA live region | `aria-live` on the pool banner, `aria-current` on nav/steps | differs | Tab order not audited. |
| Low-headroom threshold (25%), BandHeadroom meter | "unavailable" | no data | The price band (F8) is not enabled for this pool (fieldMask 4); no headroom exists to compute. |
