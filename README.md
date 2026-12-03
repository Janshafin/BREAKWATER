# Breakwater

**Breakwater is a planned Uniswap v4 hook (not yet built).** It is designed to make a swap revert when the token's control plane (admins, minters, upgrade path) has changed without the issuer's public notice. The notice is a manifest in an ENSv2 text record. Keeper and LP agents are planned to watch the pool and react.

**Liquidity removal:** Breakwater never blocks liquidity removal through its hook. Actual withdrawal remains subject to the underlying token's transfer restrictions. Status: **PLANNED**. The proof is tests A1–A4, which are written but have not run yet.

## Pre-kickoff code disclosure (ETHGlobal Agentic Markets)

> **The M1 foundation code in this repository was written BEFORE the hackathon kickoff.** It started at **2026-12-02 22:35 UTC**. Kickoff is **2026-12-03 17:00 UTC**.
>
> - **What the M1 code covers:**
>   - interfaces;
>   - field constants;
>   - the canonical fingerprint encoding;
>   - golden vectors and JSON schemas;
>   - the TypeScript encoding mirror;
>   - the tests-first suite;
>   - build and CI configuration.
> - **How it was written:** with AI assistance (Claude Code). See `docs/AI-USAGE-LOG.md`.
> - **What predates kickoff:** the high-level planning (research and design documents).
> - **Not yet written:**
>   - the hook implementation;
>   - the libraries that read live state;
>   - every deployment and transaction;
>   - the agents, the MCP server and the UI.
>
> Whether ETHGlobal's rules allow this is **unconfirmed** (risk X18). The team must confirm with ETHGlobal before submitting. This disclosure must stay in the submission.

## Security claims (Plan v3 N6: PLANNED → TESTED (LOCAL) → DEMONSTRATED (SEPOLIA))

Every claim stays **PLANNED** until a named test passes (TESTED (LOCAL)), and then until a Sepolia transaction hash exists (DEMONSTRATED (SEPOLIA)).

| Claim | Mechanism | Proving test(s) | Status |
|---|---|---|---|
| A swap reverts when admins or minters drift without notice (Hyperbridge pattern) | F1/F2 in `beforeSwap` | S2 (`contracts/test/pending`) | PLANNED |
| A swap reverts when a mint above the F7 cap, or a minter added without notice, reaches the pool (Ankr pattern, mint half). **The upgrade half is withdrawn:** U2 tokens are refused in the MVP (decision U2-a, reviewer S finding S-1) | F2, F7 | S1 (expectation change under U2-a), S3 | PLANNED |
| Restore-before-swap is **bounded, not blocked**: drift undone before the next observation (a swap or a `poke`) is not detected; the net `totalSupply` increase between observations is rate-bounded by the F7 cap per window and repeatable each window. Balance credits that leave `totalSupply` unchanged, and tokens whose code CALLs a replaceable ledger, are not covered | LeakyBucket | S3 | PLANNED |
| A change can't take effect before the notice period T | pending manifest + clock | S4, S5, D5–D7 | PLANNED |
| ENS is never read in the swap path | `ManifestReader` only in poke/reopen/constructor | D1–D4 | PLANNED |
| The hook never blocks liquidity removal | no remove permission | A1–A4 | PLANNED |

## Build status

| Component | Milestone | Status |
|---|---|---|
| Foundry project and pinned deps (vendored, no git) | M1 | built; digests checked by `scripts/vendor-deps.sh` |
| BaseHook + StateLibrary compile probe (X2) | M1 | TESTED (LOCAL): `contracts/test/m1/HookFlagsProbe.t.sol` |
| Hook salt mining (X3) | M1 feasibility / M3 real salt | feasibility TESTED (LOCAL) on the probe hook's init code (`HookMinerFeasibility.t.sol`). The real deploy salt needs the final hook init code (M3) |
| `IBreakwaterHook` and variant/external interfaces | M1 | **PROPOSED**, awaiting D1–D4 approval |
| `FieldIds.sol` constants | M1 | **PROPOSED** |
| Canonical encoding spec (`docs/interfaces.md`) | M1 | **PROPOSED** |
| `FingerprintEncoding.sol` (pure encoder) | M1 | built; matches all 15 vectors (`FingerprintVectors.t.sol`) |
| `packages/fingerprint` TS mirror and `vectors.json` | M1 | built; the vectors are TS-generated and independently re-derived by Solidity and `cast` |
| JSON schemas (`breakwater.fields`, LP policy) | M1 | built; valid and invalid examples tested |
| Tests-first suite (`contracts/test/pending`) | M1 written, M3/M4 green | expected **red** until M3/M4 |
| `BoundedCall`, `UpgradePath`, `Fingerprint` reads, `ManifestReader`, `LeakyBucket` | M3/M4 | not built |
| `BreakwaterHook` | M3/M4 | not built |
| Replays, keeper, LP agent, MCP server, web UI | M3–M8 | not built |
| Sepolia deployments and transactions | M3+ | **none exist** |

## Layout

```
contracts/      Foundry project (solc 0.8.26, cancun, optimizer 1,000,000 runs, via_ir off)
  src/interfaces/            IBreakwaterHook (core), variants (P2/P3), token-side, external/* subsets
  src/lib/                   FieldIds, FingerprintEncoding (pure)
  test/m1/                   M1 gate: must be green (default profile)
  test/pending/              tests-first for M3/M4: expected red (profile `pending`)
  deps.lock                  pinned dependency commits and content digests
packages/fingerprint/        TypeScript/viem mirror, vectors.json, JSON schemas
docs/interfaces.md           the canonical spec (fields, mask, encoding, spec params, vectors, JSON formats)
scripts/                     vendor-deps.sh, check-secrets.sh, m1-verify.sh (runs every M1 gate)
```

## Setup

```bash
scripts/vendor-deps.sh                 # fetch the pinned Solidity deps into contracts/lib and verify digests (no git)
npm install --ignore-scripts           # exact-pinned TS deps (viem 2.58.4, typescript 5.9.3, vitest 4.1.12, ...)

cd contracts
forge build && forge test              # M1 gate (test/m1)
FOUNDRY_PROFILE=pending forge test     # tests-first suite: EXPECTED to fail until M3/M4
cd ../packages/fingerprint
npm run typecheck && npm test          # TS mirror against vectors.json
npm run gen:vectors                    # regenerate vectors (must be byte-identical unless the spec changed)
npm run check:cast                     # independent re-computation with Foundry cast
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
- **Permissionless mint paths (P17, F7-c).** Tokens with a permissionless mint path (OFT inbound, wrappers, LSTs) are supported only with `HAS_EPOCH`. This is a deploy policy stated here and in the `bw` CLI. No on-chain check can detect such a path.

## Keys and secrets (Plan v3 N7)

- Nothing in this repo signs anything. The `.env` file holds only non-secret configuration (see `.env.example`).
- A human runs every signing command in their own terminal, using a Foundry keystore through `--account`.
- `scripts/check-secrets.sh` scans for the known patterns in CI. It has a self-test. It is a safety net, not a guarantee.
