# Breakwater

**Breakwater is a Uniswap v4 hook that makes a swap revert when the token's control plane (admins, minters, code) has changed without the issuer's public notice.** The notice is a manifest (in MANAGED mode, an ENSv2 text record; in SNAPSHOT mode, a pinned set with no ENS). The hook (`contracts/src/BreakwaterHook.sol`) is built and frozen for now: P18 and P19 are not adopted. Two deterministic agents (no LLM) are on `main` (PR #30): the keeper (`packages/keeper/`), **TESTED (LOCAL)** with 270 unit tests, and the LP exit agent (`packages/lp-exit-agent/`), **TESTED (LOCAL)** with 53 unit tests (`docs/evidence/agents-merged/`). Together they ran the full MANAGED story on a local fork of Sepolia: **TESTED (FORK)** (`docs/evidence/agents-fork/fork-story-transcript.txt`). Neither has sent a Sepolia transaction. How AI was used: [`docs/AI-USAGE-LOG.md`](docs/AI-USAGE-LOG.md).

**Liquidity removal:** Breakwater never blocks liquidity removal through its hook. Actual withdrawal remains subject to the underlying token's transfer restrictions. Status: **TESTED (LOCAL)** (tests A1, A2, A2b, A3 and the replays' LP-exit tests, listed in the table below). Not shown on Sepolia.

## Security claims (Plan v3 N6: PLANNED → TESTED (LOCAL) → DEMONSTRATED (SEPOLIA))

A claim is **TESTED (LOCAL)** only when a named test passed in a saved run. It is **TESTED (FORK)** when it ran on a local anvil fork of Sepolia (block 12278600), with every transaction sent to the fork only; fork runs are not in CI, and their tx hashes are not Sepolia hashes. It is **DEMONSTRATED (SEPOLIA)** only when a Sepolia transaction hash exists. Test names are in `contracts/test/` (profile `pending`, `m3` or `integration`). Last saved runs, all green: default 53 (`docs/evidence/m3/deploy-v2-default.txt`), pending 121 (`deploy-v2-pending.txt`), m3 56 (`deploy-v2-m3.txt`), integration 16 (`deploy-v2-integration.txt`).
Sepolia transactions are in `docs/replays.md` ("ReplayDOT (Sepolia)", "ReplayGALA (Sepolia)"); they used **our own test tokens, SNAPSHOT mode, one burner key for every role** (Plan v3 N7 deviation).

| Claim | Mechanism | Local test(s) | Sepolia transaction | Status |
|---|---|---|---|---|
| The attack is real: without the hook, a twin pool is drained | none (hookless pool) | `ReplayDOT.t.sol` `test_attack_hooklessPoolIsDrained`; `ReplayGALA.t.sol` `test_attack_hooklessPoolIsDrained_aboveCap` | DOT `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7` (9621 bps); GALA `0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2` (906 bps) | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** |
| A swap reverts when admins or minters drift without notice (DOT / Hyperbridge pattern) | F1/F2 in `beforeSwap` | `test_M3_S2_dotForgedAdminRevertsControlDriftF1` (pending); `ReplayDOT.t.sol` `test_attack_protectedPoolRevertsControlDriftOnAdminSet` | `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8` reverted, `ControlDrift` field 1 | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** (ReplayDOT, SNAPSHOT) |
| A swap reverts when a mint above the F7 cap reaches the pool (GALA pattern, mint half) | F7 | `test_M4_S3_galaMintAboveVelocityCapRevertsVelocityExceeded` (pending); `ReplayGALA.t.sol` `test_attack_protectedPoolRevertsVelocityExceeded_aboveCap` | `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976` reverted, `VelocityExceeded` (5 x cap) | TESTED (LOCAL); **DEMONSTRATED (SEPOLIA)** (ReplayGALA, SNAPSHOT) |
| Replaced code on a U0 token is drift (Ankr, code half). **The proxy-upgrade half is withdrawn:** U2 tokens are refused in the MVP (decision U2-a, reviewer S finding S-1) | F4; refusal at deploy | `test_F4_codeChangeRevertsControlDriftWithFieldHashes` (m3); `test_M3_CT02b_u2ProxyIsRefusedAtDeploy`, `test_M3_S1_ankrAtomicUpgradeMintSwapRevertsControlDriftF4` (pending; it checks the U2 refusal) | none | TESTED (LOCAL) |
| Restore-before-swap is **bounded, not blocked**: drift undone before the next observation (a swap or a `poke`) is not detected; the net `totalSupply` increase between observations is rate-bounded by the F7 cap per window and repeatable each window. Balance credits that leave `totalSupply` unchanged, and tokens whose code CALLs a replaceable ledger, are not covered | LeakyBucket | `ReplayDOT.t.sol` `test_replay1b_withoutEpochOnlyTheF7CapBoundsIt`; `ReplayGALA.t.sol` `test_attack_protectedPoolAllowsAMintOfExactlyTheCap`, `test_attack_capIsPerWindow_theSameMintSucceedsAgainAfterTheWindow`; `ReplayDOTCapDepth.t.sol`; `testFuzz_acceptedIncreaseIsRateBounded` (m3) | none: the Sepolia run used a 5 x cap mint only, so this limit was **not** exercised there | TESTED (LOCAL) |
| A change can't take effect before the notice period T | pending manifest + clock | `test_M4_S4_changeBeforeNoticeRevertsNoticeNotElapsed`, `test_M4_S5a_flipFlopRestartsTheNoticeClock`, `test_M4_S5b_heartbeatLapseRestartsTheNoticeClock`, D5 to D7 (pending) | none | TESTED (LOCAL), against standalone ENS mocks only |
| ENS is never read in the swap path | `ManifestReader` only in poke/reopen/constructor | `test_M3_D1_resolverRevertsSwapOutputUnchanged`, `D2`, `D3`, `test_M3_D4_noEnsCallDuringSwaps` (pending) | none | TESTED (LOCAL), against standalone ENS mocks only |
| The hook never blocks liquidity removal | no remove permission | `test_M4_A1_removalWorksInEveryState`, `test_M3_A2_hookNeverCalledDuringRemovalActive`, `test_M4_A2b_hookNeverCalledDuringRemovalExitOnly`, `test_M3_A3_pausedTokenClearPathRecoversPairedAsset` (pending); `test_lpExit_stillWorksAfterTheRevertedAttack` (both replays). There is no test named A4 | none | TESTED (LOCAL) |

**Not done (no evidence in this repo):**

- **The MANAGED live demo on Sepolia (steps H and I)** has not run. Step H is an announced change promoted by `poke` after T; step I is an unannounced change that reverts. So nothing on Sepolia shows the notice period, promotion or a MANAGED revert yet. Slots for the tx hashes: step H *not run yet*; step I *not run yet*.
  - **What exists is the MANAGED setup (steps A1 to G3), MEASURED (SEPOLIA)** (`docs/evidence/m6-managed/README.md`; addresses in `contracts/deployments/11155111-managed.json`):
    - the name `breakwater-demo.eth` was registered (tx `0x04f44d93013b3c496316e91796d8e24a56997c54e175173dbf95a3d90742981d`);
    - **real ENS writes:** `breakwater.fields` (tx `0x4075e3820799dbbabe96e2ec1b1703d05e63989b491ccc20c8f983b9b691f8ab`) and `breakwater.manifest` (tx `0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b`);
    - **a real ENS read:** the MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` was deployed (tx `0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb`). Its constructor read the manifest from ENS through the production `ManifestReader`, and read-only checks afterwards gave `mode()` 0 and ACTIVE with the manifest's hashes;
    - twin pools were created (F1 to F6), and the swap router was approved (G3).
  - The SNAPSHOT attack runs above are separate.
- **Agents on Sepolia:** the keeper and the LP exit agent are on `main` and TESTED (LOCAL) and TESTED (FORK), but neither has sent a transaction on Sepolia. The keeper's SNAPSHOT anvil end-to-end test (`packages/keeper/test/e2e/anvil.e2e.test.ts`) is written but has never run.
- **Hook state after the Sepolia attacks:** not re-read (`poke` and `reopen` were not run on Sepolia).
- **Gas CI:** the gas gate test is in the `m3` profile, which CI does not run.

## Next steps

Not built yet:

- The MANAGED live demo on Sepolia (steps H and I): `poke` reading an announced change from ENS and promoting it after T, and an unannounced change reverting. The setup is in place (see "Not done").
- Keeper: a run on Sepolia. It is built, unit-tested and run on a local Sepolia fork, never on Sepolia itself.
- LP exit agent: a run on Sepolia. It is built, unit-tested and run on a local Sepolia fork, never on Sepolia itself.
- Re-reading the hook state after the Sepolia attacks (not yet recorded).
- Gas regression check in CI.

## Build status

| Component | Milestone | Status |
|---|---|---|
| Foundry project and pinned deps (vendored, no git) | M1 | built; digests checked by `scripts/vendor-deps.sh` |
| BaseHook + StateLibrary compile probe (X2) | M1 | TESTED (LOCAL): `contracts/test/m1/HookFlagsProbe.t.sol` |
| Hook salt mining (X3) | M1 feasibility / M3 real salt | feasibility TESTED (LOCAL) on the probe hook's init code (`HookMinerFeasibility.t.sol`). The real deploy salt needs the final hook init code (M3) |
| `IBreakwaterHook` and variant/external interfaces | M1 | **PROPOSED**, awaiting D2 and D4 approval |
| `FieldIds.sol` constants | M1 | **PROPOSED** |
| Canonical encoding spec (`docs/interfaces.md`) | M1 | **PROPOSED** |
| `FingerprintEncoding.sol` (pure encoder) | M1 | built; matches all 15 vectors (`FingerprintVectors.t.sol`) |
| `packages/fingerprint` TS mirror and `vectors.json` | M1 | built; the vectors are TS-generated and independently re-derived by Solidity and `cast` |
| JSON schemas (`breakwater.fields`, LP policy) | M1 | built; valid and invalid examples tested |
| Tests-first suite (`contracts/test/pending`) | M1 written, M3/M4 green | TESTED (LOCAL): 121 passed (`docs/evidence/m3/deploy-v2-pending.txt`) |
| `BoundedCall`, `UpgradePath`, `ManifestReader`, `LeakyBucket` (`contracts/src/lib/`) | M3/M4 | built; covered by the pending and m3 suites (TESTED (LOCAL)) |
| `BreakwaterHook` | M3/M4 | built and **frozen** (P18 and P19 not adopted); TESTED (LOCAL): m3 56 passed (`deploy-v2-m3.txt`) |
| Replays: ReplayDOT, ReplayGALA | M3 | TESTED (LOCAL): integration 16 passed (`deploy-v2-integration.txt`); DEMONSTRATED (SEPOLIA) for the four attack transactions in `docs/replays.md` |
| Keeper (`packages/keeper/`) | M3–M8 | on `main`; TESTED (LOCAL): 270 unit tests passed (`docs/evidence/agents-merged/keeper-unit-tests.txt`); TESTED (FORK): the MANAGED story on a local Sepolia fork (`docs/evidence/agents-fork/fork-story-transcript.txt`); SNAPSHOT anvil e2e never run; never run on Sepolia |
| LP exit agent (`packages/lp-exit-agent/`) | M3–M8 | on `main`; TESTED (LOCAL): 53 unit tests passed (`docs/evidence/agents-merged/lp-exit-agent-unit-tests.txt`); TESTED (FORK): it removed its position after the quarantine in the same fork run; never run on Sepolia |
| MCP server, web UI | M3–M8 | not built |
| Sepolia deployments and transactions | M3+ | DEMONSTRATED (SEPOLIA), 2026-12-05: the replay contracts, two hooks, four pools and four attacks (hashes in `docs/replays.md`, evidence in `docs/evidence/m4-sepolia/`). SNAPSHOT mode |
| Sepolia MANAGED setup (M6) | M6 | MEASURED (SEPOLIA), 2026-12-05 to 2026-12-06: setup steps A1 to G3, including the ENS name, the two text-record writes, the MANAGED hook reading its manifest at deploy, and the twin pools (hashes in `docs/evidence/m6-managed/README.md`, addresses in `contracts/deployments/11155111-managed.json`). The live demo steps H and I have **not** run |

## Agents

Both agents are deterministic TypeScript (no LLM), dry-run by default, and send only with a key in the environment plus `--yes-live`.

### Keeper (`packages/keeper/`)

- Reads the hook (and, for a MANAGED hook, the ENS manifest) on each block, decides with one pure function, simulates `poke` or `reopen`, then sends it or only logs it. Details: `packages/keeper/README.md`.
- **TESTED (LOCAL):** 270 unit tests in 10 files, run in the CI job `agents` (`docs/evidence/agents-merged/keeper-unit-tests.txt`).
- **TESTED (FORK):** on a local anvil fork of Sepolia it poked a new manifest to PENDING, promoted it after T, and quarantined the pool on an unannounced change (`docs/evidence/agents-fork/fork-story-transcript.txt`). Not in CI; nothing was sent to Sepolia.
- **`eth_getLogs` limit:** during the fork run our Sepolia RPC provider refused `eth_getLogs` over more than 10 blocks, so the keeper reads events in chunks of at most 10 blocks (`DEFAULT_LOG_CHUNK_BLOCKS = 10n` in `packages/keeper/src/snapshot.ts`).
- Never run on Sepolia. A first live `poke` there would quarantine both SNAPSHOT pools (`packages/keeper/README.md`, "Sepolia warning").

### LP exit agent (`packages/lp-exit-agent/`)

- Removes an agent-owned v4 position through the PositionManager when the hook is QUARANTINED or EXIT_ONLY (optionally PENDING). `lp-setup` mints that position while the hook is ACTIVE. Details: `packages/lp-exit-agent/README.md`.
- **TESTED (LOCAL):** 53 unit tests in 4 files, run in the CI job `agents` (`docs/evidence/agents-merged/lp-exit-agent-unit-tests.txt`).
- **TESTED (FORK):** in the same fork run it withdrew its whole position after the keeper's quarantine (`docs/evidence/agents-fork/fork-story-transcript.txt`, step 6).
- Never run on Sepolia.

The fork run's transactions exist only on the local fork: they are not Sepolia transactions and fill neither the step H nor the step I slot.

## Layout

```text
contracts/      Foundry project (solc 0.8.26, cancun, optimizer 1,000,000 runs, via_ir off; profiles below)
  src/BreakwaterHook.sol     the hook (frozen: P18 and P19 not adopted)
  src/lib/                   BoundedCall, FieldIds, FingerprintEncoding, LeakyBucket, ManifestReader, UpgradePath
  src/interfaces/            IBreakwaterHook (core), variants (P2/P3), token-side, external/* subsets
  src/replay/                test-only replay contracts: MockUSD, ReplayDOT, FlawedGateway, ReplayDOTAttacker, ReplayGALA, ReplayGALAMinter
  script/                    deploy scripts: LocalBootstrap (local chain only), DeployReplays, MineHookSalt, DeployHook,
                             CreateTwinPools, AttackDOT, AttackGALA, PrintAttackTx (read-only); helpers in script/lib/
  config/                    hook spec configs: dot.json, gala.json, gala-managed.example.json
  deployments/               public addresses per chain id (11155111.json = the SNAPSHOT Sepolia run; 11155111-managed.json = the MANAGED setup)
  test/m1/                   M1 gate (profile default)
  test/pending/              hook, library and invariant suites written before the code (profile pending)
  test/m3/                   hook stage 1/2, LeakyBucket, gas gate, P18/P19 prototype (profile m3)
  test/integration/          ReplayDOT, ReplayDOTCapDepth, ReplayGALA on twin pools (profile integration)
  deps.lock                  pinned dependency commits and content digests
packages/fingerprint/        TypeScript/viem mirror, vectors.json, JSON schemas
packages/keeper/             deterministic keeper: calls poke and reopen (dry-run by default)
packages/lp-exit-agent/      deterministic LP exit agent: removes its position on QUARANTINED or EXIT_ONLY (dry-run by default)
packages/mock-chain/         MOCK fixtures and demo scenarios for the UI (no contract, every value fake)
tools/bw-cli/                `bw`, the issuer CLI (offline fingerprint, publish --dry-run; no keys, no network)
scripts/                     vendor-deps.sh, check-secrets.sh, m1-verify.sh, local-dryrun.sh (local anvil only),
                             sepolia-preflight.sh (read-only)
docs/interfaces.md           the canonical spec (fields, mask, encoding, spec params, vectors, JSON formats)
docs/replays.md              ReplayDOT and ReplayGALA: local tests and the Sepolia run
docs/deploy-runbook.md       script order, inputs, compile setting, salt mining, SNAPSHOT vs MANAGED
docs/sepolia-run-sheet.md    the command sheet used for the Sepolia run
docs/gas-report.md           measured hook gas, P18/P19 prototypes, F7 cap vs pool depth, Sepolia observations
docs/evidence/               raw outputs behind every number in the docs (m3/ local, m4-sepolia/ Sepolia)
```

## Setup

```bash
scripts/vendor-deps.sh                 # fetch the pinned Solidity deps into contracts/lib and verify digests (no git)
npm install --ignore-scripts           # exact-pinned TS deps (viem 2.58.4, typescript 5.9.3, vitest 4.1.12, ...)
```

### Foundry profiles

Run from `contracts/`. Counts are from the last full run (`docs/evidence/m3/readme-ci-cleanup-verify.txt`, forge 1.9.0); every test passed.

| Profile | Command | What it covers | Tests |
|---|---|---|---|
| default | `forge build && forge test` | the M1 gate (`test/m1`); the build skips `script/` | 53 |
| pending | `FOUNDRY_PROFILE=pending forge test` | hook, library and invariant suites (`test/pending`) | 121 |
| m3 | `FOUNDRY_PROFILE=m3 forge test` | hook stage 1/2, LeakyBucket, invariant coverage, the gas gate (`test/m3`) | 56 |
| integration | `FOUNDRY_PROFILE=integration forge test` | ReplayDOT, ReplayDOTCapDepth, ReplayGALA (`test/integration`) | 16 |
| script | `FOUNDRY_PROFILE=script forge build` | compiles the deploy scripts (`script/`); no tests | build only |

- `integration` and `script` compile with `bytecode_hash = "none"`, the P24 workaround for our own replay tokens (see "Known limits"). The hook built there has a different codehash from the default build.
- An `m3` run rewrites the tracked file `docs/evidence/m3/hook-stage2-invariant-coverage.txt`; restore it with `git checkout --` if you did not mean to update it.
- CI (`.github/workflows/ci.yml`) runs the secrets gate, the default profile (with `forge fmt --check src test/m1` and `forge build --sizes`), the pending, m3 and integration tests, the script build, and the fingerprint package.

### Deploy scripts

The order, the inputs and the rules are in `docs/deploy-runbook.md`. `scripts/local-dryrun.sh` runs the whole order on a local anvil (chain 31337). No script takes a key: signing is done by a human with `--account` (see "Keys and secrets").

### TypeScript packages

```bash
cd packages/fingerprint
npm run typecheck && npm test          # TS mirror against vectors.json
npm run gen:vectors                    # regenerate vectors (must be byte-identical unless the spec changed)
npm run check:cast                     # independent re-computation with Foundry cast
cd ../mock-chain && npm run typecheck && npm test
cd ../../tools/bw-cli && npm run typecheck && npm test
cd ../..
npm test -w @breakwater/keeper         # keeper unit tests
npm test -w @breakwater/lp-exit-agent  # LP exit agent unit tests
```

## Pinned Solidity dependencies (`contracts/deps.lock`)

| Name | Repo | Commit | Why this commit |
|---|---|---|---|
| uniswap-hooks | OpenZeppelin/uniswap-hooks | `bd5287c4a9f5c22c2393f7587a9b357662916115` | tag v1.1.1 (BaseHook) |
| v4-core | Uniswap/v4-core | `d153b048868a60c2403a3ef5b2301bb247884d46` | pinned by uniswap-hooks v1.1.1 |
| v4-periphery | Uniswap/v4-periphery | `7ebd04b161745b75ed0c24ba2df3bc7c25f65606` | pinned by uniswap-hooks v1.1.1; upstream built against v4-core `59d3ecf`, re-check at M2 (HookMiner) |
| openzeppelin-contracts | OpenZeppelin/openzeppelin-contracts | `fcbae5394ae8ad52d8e580a3477db99814b9d565` | v5.5.0, pinned by uniswap-hooks v1.1.1 |
| openzeppelin-contracts-4.9.6 (`oz49/`) | OpenZeppelin/openzeppelin-contracts | `dc44c9f1a4c3b10af99492eed84f83ed244203f6` | v4.9.6, for U2 transparent proxies |
| forge-std | foundry-rs/forge-std | `a6d71da563bbb8d6eef8fbec3a16c61c603d2764` | pinned by uniswap-hooks v1.1.1 |
| permit2 | Uniswap/permit2 | `cc56ad0f3439c502c246fc5cfcc3db92bb8b7219` | pinned by v4-periphery |
| solmate | transmissions11/solmate | `4b47a19038b798b4a33d9749d25e570443520647` | pinned by v4-core |

- **Why vendored rather than submodules:** the team ruled out `git init` for M1.
- **Converting later:** once the repo exists, they can become submodules at the same commits.
- **Licences:** `contracts/lib/` is git-ignored, because v4-core is BUSL-1.1. Run `scripts/vendor-deps.sh` to reproduce it.

## Supported tokens (Plan v3 §F.1)

- **Token shape:** an ERC-20 using either OZ `AccessControlEnumerable` (admin and minter sets of **at most 10 members in total**, decision P13; above it the hook refuses to deploy, and a set that grows past it later makes swaps revert while LP removal still works) or `Ownable`.
- **Upgrade path:**
  - U0: not a proxy; the codehash is pinned;
  - U2 (OZ 4.9.x `TransparentUpgradeableProxy` + `ProxyAdmin`): **refused in the MVP** (decision U2-a). The ProxyAdmin owner can make every on-chain U2 read return the pinned values (reviewer S finding S-1), so the MVP accepts U0 only.
- **Excluded:**
  - rebasing tokens;
  - fee-on-transfer tokens;
  - UUPS proxies;
  - OZ 5 transparent proxies;
  - beacon proxies (MVP).

## Known limits (decided 2026-12-04)

- **Role set grown past 10 (register R26, P13).** A role set grown past 10 pauses swaps; LP removal still works. If the admins plus minters exceed 10 after deploy, every swap reverts `FieldUnreadable(1)` or `FieldUnreadable(2)` until the set shrinks back, even after the notice period. Measured on the G7 stub (`gates/g3g7/test/G7ReviewerS.t.sol`), not on a real hook.
- **Facade tokens: coverage not claimed (register R27; reviewer S finding S-12, reviewer 2 finding R2-2).** A token whose code CALLs a replaceable ledger or logic contract can change balances or supply rules without changing its own codehash, roles or upgrade path. Breakwater does **not** claim to detect this for any such token. The P6 opcode walk refuses `DELEGATECALL` and `CALLCODE` only, not `CALL`.
- **Opcode walk false refusal (register R29, P24 option (a)).** The opcode walk may refuse an honest token whose metadata trailer contains a DELEGATECALL byte (estimated ~9.5%). The issuer recompiles to change the hash. Trailer skipping is roadmap work and needs its own review. The walk still fails closed. The case is pinned on real bytes in `gates/g5/test/G5KnownLimitTrailer.t.sol`.
- **30k gas per getter (register R26b, U-9).** Each token getter call gets at most `GETTER_GAS` = 30,000 gas. A getter that needs more is treated as unreadable (`FieldUnreadable`), so swaps on that pool revert while LP removal still works. This matters mainly for F3 (Safe owners), which the MVP does not read.
- **Restore-before-swap and exactly-cap mints: bounded, not blocked (T12 / S-10).** The hook rate-limits net supply growth per window; it does not stop a mint of exactly the cap, and that can repeat each window. Decision recorded 2026-12-05: documented, no change (P19 is not adopted). Not exercised on Sepolia (only a 5 x cap mint was run there). See `docs/gas-report.md` (c) and (f).
- **One renounce can pause swaps (S-5).** P18 (F2 strict subset) is not adopted, so a role change that only shrinks a set still counts as drift. Decision recorded 2026-12-05: the hook stays frozen.
- **No heartbeat restart while QUARANTINED (HK-3).** Accepted and documented (`docs/evidence/m3/hook-stage2-findings.md`; `docs/gas-report.md` (f)).
- **A stale comment (known).** `IBreakwaterHook.sol` still says "more than 8 role members"; the limit is 10 in total (P13). Not changed: the interfaces are frozen.
- **Sepolia observations (OBSERVED, one network, one date).** Hook deployment cost about 32.2M gas for each hook (about 1,617 gas per runtime byte), and a 44.5M gas limit was mined, so the 16,777,216 per-transaction cap was not enforced in those blocks. Details and the N1 values: `docs/gas-report.md` (e). The Sepolia run used SNAPSHOT mode, our own test tokens and one burner key (`docs/replays.md`).
- **Permissionless mint paths (P17, F7-c).** Tokens with a permissionless mint path (OFT inbound, wrappers, LSTs) are supported only with `HAS_EPOCH`. This is a deploy policy stated here and in the `bw` CLI. No on-chain check can detect such a path.

## Keys and secrets (Plan v3 N7)

- Nothing in this repo signs anything. The `.env` file holds only non-secret configuration (see `.env.example`).
- A human runs every signing command in their own terminal, using a Foundry keystore through `--account`.
- `scripts/check-secrets.sh` scans for the known patterns in CI. It has a self-test. It is a safety net, not a guarantee.
