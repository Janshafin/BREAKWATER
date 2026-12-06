# Data audit

Every value on every screen, classified as **CHAIN** (read from Sepolia when the page loads), **REPO** (read from a file in this repo at build time, and labelled on the page), or **STATIC** (explanatory text). Anything that was invented, example-only, or copied from the Figma mock data was deleted or now reads "unavailable". Audited against the code at the commit that adds this file.

## Landing (`#/`)
| Value | Class | Source |
|---|---|---|
| Hook state chip | CHAIN | `status()` on the hook |
| Active vs live manifest (match / differ) | CHAIN | `status().activeSwapHash` vs `liveSwapHash()` |
| "EXIT_ONLY on the next poke" | CHAIN + REPO | block timestamp vs `quarantinedAt` (chain) + Q = 900 s (`contracts/config/gala-managed-sepolia.json`) |
| Block number and time | CHAIN | latest block |
| Project name, promise, two-sentence explanation, three steps | STATIC | wording; T = 60 s in step 2 is REPO (spec file) and labelled |
| Proof table: 10 labels | REPO | `docs/evidence/m7-live-demo/README.md` (parsed into `src/demoTxs.json`) |
| Proof table: tx hashes and Etherscan links | REPO | same file |
| Proof table: receipt status | CHAIN | `eth_getTransactionReceipt` for each hash |
| Verifier "331 checks, 0 failures", "200 snapshot + 131 live demo" | REPO | parsed from `docs/evidence/m5-verify/verify-output.txt` at build time; refuses to show a number if its three summary lines and its counted PASS/FAIL lines disagree |
| Unit test counts (5 packages) | REPO | "Tests N passed" line of `docs/evidence/docs-final/*-unit-tests.txt` (recorded run at `c0ff626`) |
| Header line "Read-only view of Sepolia. No wallet needed." | STATIC | |
| Credit "UI design: Gillian Rozario (Figma)" | STATIC | |

## Board (`#/board`)
| Value | Class | Source |
|---|---|---|
| Token name and address | REPO | `contracts/deployments/11155111-managed.json` (`src/config.js`) |
| Mode (Managed / Snapshot) | CHAIN | `mode()` |
| State | CHAIN | `status().state` |
| Changed field | CHAIN | latest `Quarantined` event |
| Window ("window closed" / countdown) | CHAIN + REPO | `quarantinedAt` / `pendingFirstSeen` (chain) + Q or T (spec file) |
| Last event time | CHAIN | latest hook event |
| Withdrawals "never blocked by the hook" | STATIC | README: the hook has no remove-liquidity permission |
| **Removed:** Band headroom column (always "unavailable", F8 is off for this pool), Poke button | | |

## Pool detail (`#/pool`)
| Value | Class | Source |
|---|---|---|
| Banner sentence | CHAIN | state + changed field |
| EXIT_ONLY note | CHAIN + REPO | as on the Landing |
| Monitored fields table (F2 only): live minter count, match / changed | CHAIN | `MINTER_ROLE` members of the token; swap-hash comparison |
| "Not monitored" field list | REPO | `fieldMask` 4 in the spec file |
| Live minter set | CHAIN | `getRoleMember` on the token |
| Pool spec T, Q, P, G, velocity window, base fee, fieldMask | REPO | spec file, labelled |
| specHash | CHAIN | `specHash()` |
| Announced vs active vs live | CHAIN | ENS text record, `status()`, `liveSwapHash()` |
| Manifest hashes, trip hash, pending manifest, quarantinedAt, reopenedAt | CHAIN | `status()` |
| ENS manifest record, resolver | CHAIN, REPO | resolver `text()`; resolver address from the deployments file |
| Agent log and Timeline | CHAIN | hook events since the deploy block |
| Poke and reopen block: commands | REPO | commands exist (see Docs); the dry-run was run on 2026-12-06 and printed `would send poke() … Q elapsed → EXIT_ONLY`. Example hashes I4 and A2-6 from the M7 evidence file |
| **Removed:** Poke pool button, Label and Tier columns, per-field Expected/Live "unavailable" columns, 12 "not in this pool's field mask" rows | | |

## Replays (`#/replays`)
| Value | Class | Source |
|---|---|---|
| Hookless pool "Succeeded" / Breakwater pool "Blocked as intended" | CHAIN | receipt status of I6b / I6a (status 1 vs 0) |
| Decoded error `PoolQuarantined()` | REPO | M7 evidence README (eth_call replay), labelled; not decoded on this page |
| Pool ids, tx hashes, blocks | REPO + CHAIN | deployments file / evidence file; block from the receipt |
| 24 demo transactions with receipt status | REPO + CHAIN | evidence file + receipts; flags any disagreement with the recorded status |
| **Removed:** ReplayDOT / ReplayDOT 1b / ReplayANKR / ReplaySAND picker (never run on Sepolia), Run replay, Show recorded run (a bare `#` link that broke the router), the Reserves lines | | |

## Coverage (`#/coverage`)
| Value | Class | Source |
|---|---|---|
| Both tables and the "Not claimed" list | REPO | parsed from `docs/coverage-matrix.md` at build time |
| **Removed (Figma mock data, no source in the repo):** the 10 incident names (Hyperbridge, SAND, StablR, PlayDapp, Ankr, pGALA, Gala/Resolv, DGLD, B²…), their "Net and field" and results, the "Reason and source" column, the "10.6% price band" box, the legend. `docs/coverage-matrix.md` itself says no incident other than DOT/Hyperbridge, GALA and Ankr-code is documented in this repo | | |

## Issuer (`#/issuer`)
| Value | Class | Source |
|---|---|---|
| ENS record, its three hashes, equals-the-hook checks | CHAIN | resolver `text()`, `status()`, `specHash()` |
| Commands 1–4 | REPO | `bw fingerprint` and `bw publish --dry-run` were run (see below); `cast send … setText` is the command the M7 runbook used, with the resolver and DNS name from the deployments file / `demo-env.zsh` |
| **Removed:** the six-step wallet wizard, Connect wallet, every disabled step button, "OApp address", token/pool fields | | |

## Docs (`#/docs`)
| Value | Class | Source |
|---|---|---|
| `npm ci`, `npm test`, `forge build && forge test`, `FOUNDRY_PROFILE=… forge test`, `run-verify.zsh` | REPO | root `package.json`, `README.md` "Foundry profiles", `docs/evidence/m5-verify/run-verify.zsh` |
| `cast call …` reads | REPO | `docs/evidence/m7-live-demo/RUNBOOK.md`; run against Sepolia on 2026-12-06 and matched the page |
| keeper dry-run, `--help` for keeper and LP agent | REPO | run on 2026-12-06 |
| "What is not built or claimed" | REPO + STATIC | `docs/coverage-matrix.md`; README "Build status" says the MCP server is not built |
| **Removed:** the MCP JSON ("command": "TBD"), `check_control_plane` with an invented response shape, and the CLI commands `bw publish`, `bw grant-role`, `bw mine-hook`, `bw deploy-hook` (only `fingerprint` and `publish --dry-run` exist) | | |

## Counts
42 classified value rows: 17 CHAIN, 7 CHAIN + REPO (chain value combined with a spec constant, both labelled), 14 REPO, 4 STATIC. Six "Removed" groups, about 22 individual items (mock values, fake controls, commands that do not exist).

## Commands run to check the Quickstart (2026-12-06)
| Command | Result |
|---|---|
| `npm ci` | ok (360 packages) |
| `node tools/bw-cli/bin/bw.mjs --help` | ok |
| `node tools/bw-cli/bin/bw.mjs fingerprint --from-fields <vector file>` | ok, exit 0, one line of JSON |
| `node tools/bw-cli/bin/bw.mjs publish --name plain.issuer.eth --from-fields <vector file> --dry-run` | ok, prints "DRY RUN: nothing sent" and two `setText` calls |
| `node packages/keeper/bin/keeper.mjs --help`, `node packages/lp-exit-agent/bin/lp-exit-agent.mjs --help` | ok |
| `node packages/keeper/bin/keeper.mjs --hook 0x4365… --spec contracts/config/gala-managed-sepolia.json --rpc <public rpc> --once` | ok, dry-run: `would send poke() … Q elapsed → EXIT_ONLY` |
| `cast call … status()`, `liveSwapHash()`, ENS `resolve` | ok; values equal what the Board and Pool detail show |
| `npm test` | ok, exit 0: fingerprint 463, keeper 272 passed + 1 skipped, lp-exit-agent 53, mock-chain 381, bw-cli 203 |
| `forge build && forge test`, `FOUNDRY_PROFILE=… forge test`, `run-verify.zsh` | **not run** (slow, or rewrites an evidence file); taken from README and the file header |
