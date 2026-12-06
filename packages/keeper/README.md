# @breakwater/keeper

A deterministic keeper for `contracts/src/BreakwaterHook.sol` (Task D, D3; Stream B). It uses no LLM. On every new block it reads the hook's state and, for a MANAGED hook, the issuer's ENS manifest. It decides with one pure function, `decide(state, ensManifest, now, spec)` in `src/decide.ts`. Then it simulates the call, sends it (or only logs it) and writes one JSON line.

The hook has no owner. Its two state-changing entry points, `poke()` and `reopen()`, can be called by anyone, and nothing changes until someone calls one. For example, drift that nobody swaps against is never recorded. The keeper is that someone.

- **Dry-run is the default.** Nothing is signed.
- **No `trip()`:** the MVP hook has none (it exists only in `IBreakwaterHookVariants.sol`), so the keeper never emits `action: "trip"`.

## ⚠ Sepolia warning (plan flag 11)

**The keeper has run live on Sepolia against the MANAGED hook only** (the MANAGED live demo, 2026-12-06, `docs/evidence/m7-live-demo/README.md`). It has never been run against the SNAPSHOT hooks.

The hookless drains on Sepolia (run sheet 4.6 and 4.7) changed the **shared** tokens:
- the DOT attacker holds the admin role, so DOT's live control hash already differs from the one the hook stored;
- GALA's supply grew (F7).

So the **first live keeper poke on Sepolia quarantines both SNAPSHOT pools**. In SNAPSHOT a quarantine cannot be reopened, and the keeper's next poke at `quarantinedAt + Q` moves the pool to **EXIT_ONLY, which cannot be undone**.

The MANAGED hook (`contracts/deployments/11155111-managed.json`) was used for the live demo and is now QUARANTINED (as of block 12281732); from `quarantinedAt + Q` the first poke moves it to EXIT_ONLY, by design. A live poke on Sepolia is a deliberate decision by the lead. It is not a default and not a test step. The fork e2e (`packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts`) pokes only a local anvil fork.

## Usage

```
keeper --hook <addr> --spec <filled-spec.json> [--rpc URL] [--interval ms] [--f7-watch on|off]
       [--dry-run | --yes-live] [--once] [--log <file>]
keeper --help
```

From the repo root: `npm run keeper -w @breakwater/keeper -- --hook 0x… --spec ./dot.filled.json --rpc http://127.0.0.1:8545 --once`.

| Option | Meaning |
|---|---|
| `--hook` | The BreakwaterHook address. |
| `--spec` | The **filled** §4 spec (see below). The keeper refuses to start unless `specHash(spec) == hook.specHash()` and `spec.mode == hook.mode()`. A MANAGED spec also needs `labels`, and `namehash(labels)` must equal `ensNode`: the ENS name is read through them. |
| `--rpc` | HTTP(S) RPC URL; or set `KEEPER_RPC_URL`. It is never printed. Errors are reduced to a decoded revert name or an error class. |
| `--interval` | Polling interval in ms (default 1000, minimum 100). Only the newest block is evaluated. |
| `--f7-watch` | `on` (default): poke when `totalSupply()` grows (rule D9). `off`: rely on swaps to hit F7. |
| `--dry-run` | The default: simulate, then log `would send …`. Nothing is signed. |
| `--yes-live` | Send for real. Needs `KEEPER_PK` in the environment as well (see below). |
| `--once` | Evaluate one block, wait for any transaction it sent, then exit. |
| `--log` | Append the JSON lines to a file instead of stdout. |

Exit codes: `0` ok, `1` refused or runtime error, `2` usage error.

### Live sending: two keys to turn

Live sending needs **both** the `KEEPER_PK` environment variable **and** `--yes-live`:
- `--yes-live` without the key is refused, and nothing is sent;
- the key without `--yes-live` is ignored, and the run stays a dry-run.

`KEEPER_PK` is read exactly once and deleted from the process environment, whatever the mode. It goes only to the signer adapter, and it is registered with the logger for redaction. There is no command-line flag that takes a key. Only chains **31337** (local anvil) and **11155111** (Sepolia) are allowed.

Spend guard (defaults, `src/guard.ts`):
- at most 30 tx per rolling hour;
- at most 600 000 gas per tx (the estimate plus 20 % headroom);
- at most 0.05 ETH spent per run (taken from the receipts);
- the signer must keep at least 0.005 ETH.

A blocked send is logged as `none` with `spend guard: …`. Only one transaction is ever in flight.

### The spec file

The hook has no getters for T, P, Q, G or the token, so the keeper takes the full spec as input. Use `contracts/config/dot.json` (or `gala.json`) after these changes:
- apply `variants.noEpoch` for the DOT headline hook (`fieldMask` 4);
- replace the placeholder `token` and `pinnedCodehashes[0]` with the deployed token and `keccak256` of its code;
- set `chainId`;
- set `velocityCap` to the value `DeployHook` printed (`velocityCap (raw)`).

The keeper refuses a file that still has `variants`. `test/fixtures/dot-noepoch.filled.json` shows the shape, with fake values.

For the MANAGED Sepolia hook, `contracts/config/gala-managed-sepolia.json` is already filled. Its `labels` (`["breakwater-demo", "eth"]`) and `ensRoot` give the ENS path.

### What is read each tick

Every read is at one block B (HTTP polling only):
- `status()`, `liveSwapHash()` (or its `FieldUnreadable` revert), and the token's `totalSupply()` for the F7 watch;
- the hook's events since the last tick, in `eth_getLogs` requests of at most 10 blocks (common free RPC tiers refuse wider ranges). The first tick looks back 300 blocks;
- MANAGED only, the ENS manifest, exactly as the hook reads it in `ManifestReader`. That is `RootRegistry.getSubregistry("eth")`, then `ETHRegistry.getResolver("breakwater-demo")`, then `resolver.resolve(dnsName, text(node, "breakwater.manifest"))`, with the same 120 000 gas and 1024-byte caps. A manifest counts only with this hook's `specHash` and the MVP `tripHash` (L559-566). See `src/ens.ts`.

### Output

One JSON line per evaluated block, in the `KeeperLogLine` shape of `@breakwater/mock-chain`:

```json
{"ts":"1796510445","block":"12278601","state":"ACTIVE","action":"poke","reason":"would send poke() to 0x43651dd473ba23f77581cfd7b8164a1cfbae2880 calldata 0x18178358: unannounced drift live 0xe3b3b037… != active 0x369f127c… → quarantine (L269-272)","txHash":null}
```

That line is real output: a dry-run on a local Sepolia fork after an unannounced `grantRole` made only on the fork. A dry-run reason names the target and the exact calldata (`poke()` is `0x18178358`, `reopen()` is `0x0b18fcc4`). `txHash` is set only on the line for a **mined** transaction. Lines contain only these six fields, and reasons are capped at 500 characters.

## The decide table (`src/decide.ts`)

`decide(state, ensManifest, now, spec)` is pure: no I/O and no clock (`now` is the block timestamp). It first predicts what `_updatePending` (L372-408) would do to the pending slot in a poke at `now` (`predictUpdate`). It then picks the first matching rule below. Each rule cites the hook lines it follows, in a comment and in its reason string.

| # | Condition | Action | Hook lines |
|---|---|---|---|
| G1 | a keeper tx is in flight | none | |
| G2 | state EXIT_ONLY | none | poke is a no-op (L239), reopen reverts (L291) |
| **QUARANTINED** | | | |
| Q1 | `now ≥ quarantinedAt + Q` | poke | → EXIT_ONLY (L241-245) |
| Q2 | SNAPSHOT | none | reopen can never pass the ENS check (L301-303) |
| Q3 | every reopen check passes: pending ≠ 0, `firstSeen > quarantinedAt`, `now ≥ firstSeen + T`, live readable and == pending, ENS == pending, `now − lastSeen ≤ P`, and not within `deadlineMargin` of the Q deadline | **reopen** | L291-304 |
| Q4 | the pending manifest expired (`now > firstSeen + T + G`, live ≠ pending) | poke | cancel, frees the slot (L374-381) |
| Q5 | ENS names a manifest not yet in the slot (after an F7 quarantine, also the active one) | poke | records it, T starts (L249, L401-407) |
| Q6 | eligible pending confirmed by ENS, `now − lastSeen ≥ P − heartbeatLead` | poke | refresh lastSeen (L398; no restart while QUARANTINED, L394) |
| Q7 | otherwise | none | reason names the first reopen blocker |
| **ACTIVE / PENDING** | | | |
| D1 | `liveSwapHash()` reverts `FieldUnreadable(f)` | poke | quarantine (L261-263) |
| D2 | live ≠ active, live == pending (after the update), `now ≥ firstSeen + T`, ENS == pending | poke | **promote** (L266-268, L274-278) |
| D3 | the same, but ENS does not confirm | none | poke is frozen (L274-276) |
| D4 | any other live ≠ active: unannounced drift, live == an immature pending, a heartbeat lapse that restarts T, a pending cancelled or replaced by ENS | poke | quarantine (L269-272) |
| D5 | live == active, the pending manifest expired | poke | cancel, reason 1 (L374-381) |
| D6 | live == active, ENS is back to the active manifest | poke | cancel, reason 0 (L383-388) |
| D7 | live == active, ENS names a new manifest | poke | PENDING, notice T starts (L401-407) |
| D8 | ENS == pending, `now − lastSeen ≥ P − heartbeatLead` | poke | heartbeat (L398; restart if the gap is above P, L394-396) |
| D9 | F7 watch on, supply above its baseline | poke | F7 observation (L280) |
| D10 | otherwise | none | `in sync` |

**Boundaries, as the contract has them:**
- maturity is `now ≥ firstSeen + T`, so exactly T matures;
- the heartbeat window is `now − lastSeen ≤ P`: exactly P is still inside, and P + 1 lapses and restarts T (L394-396);
- expiry is strict, `now > firstSeen + T + G`, and applies only while live ≠ pending (L375);
- the quarantine deadline is `now ≥ quarantinedAt + Q` (L241).

Each of these has a unit test on both sides of the boundary.

**Why D4 covers "pending, but too early".** A poke with live == a pending manifest that is not yet mature quarantines (A-H4). So does a poke whose heartbeat gap is above P, because T restarts first. The keeper sends that poke anyway, because a swap would quarantine the pool the same way: drift cannot be hidden by not poking.

**Repeat guard (R0, after the table).** If the proposed action and its `decisionKey` (state, slot, timestamps, live, supply and the ENS value) are the same as the last send's, and that send is less than P old, the result is `none`.

Default margins: `heartbeatLead` 30 s, `deadlineMargin` 24 s. In SNAPSHOT the ENS manifest is not read (the hook ignores it), so only G1, G2, Q1, Q2, D1, D3, D4, D9 and D10 can fire.

## Tests

```
npm run typecheck -w @breakwater/keeper
npm test -w @breakwater/keeper          # unit tests, mocked clients, no network
bash scripts/check-secrets.sh           # must print clean
```

**TESTED (LOCAL):** 272 unit tests passed and 1 skipped, in 11 files (`docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`, `main` at `dd4d924`), and CI runs them in the `agents` job. They cover:
- every rule G1–D10 and R0;
- the boundaries at exactly T, exactly P and P + 1, G expiry (`firstSeen + T + G` and + 1), the Q limit (`quarantinedAt + Q` and − 1), and the EXIT_ONLY no-op;
- the ENS reader (every failure path of `ManifestReader`);
- the CLI's key gating: `KEEPER_PK` + `--yes-live` are both needed, and the key is deleted from the environment and never printed;
- chunked `eth_getLogs`.

**TESTED (FORK):** the full MANAGED story, run on a local anvil fork of Sepolia: new manifest → keeper poke (D7) → announced change → promotion (D2) → swaps work → unannounced change → keeper poke (D4) → QUARANTINED → swaps revert. It lives in `packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts` (see that README). It is not in CI.

**DEMONSTRATED (SEPOLIA), MANAGED hook only:** the same story ran live on 2026-12-06: D7 pokes, a heartbeat, grace-expiry and revert-to-active cancels, a D2 promotion, D4 quarantines and a reopen, every tx in `docs/evidence/m7-live-demo/README.md`. Not run against the SNAPSHOT hooks.

### Anvil end-to-end test (SNAPSHOT, local chain): 3 of 3 passed

`test/e2e/anvil.e2e.test.ts` passed **3 of 3** on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt`), TESTED (LOCAL). Its first run earlier on 2026-12-06 passed 1 of 3 (`docs/evidence/docs-final/keeper-anvil-e2e.txt`): two assertions looked for log text the keeper no longer prints, fixed in `81cb2d0`. Run it with `SPEC_FILE`, `REPLAY` and `FOUNDRY_PROFILE` unset: the forge scripts it starts read them from the environment, and a leftover `SPEC_FILE` makes `MineHookSalt` fail before any test runs. It is **excluded from `npm test`**. Without `BW_ANVIL_E2E=1` it is skipped before anything is spawned. With the variable set, it fails loudly if `anvil` or `forge` is missing.

Prerequisites:
1. Foundry installed, with `anvil` and `forge` on PATH.
2. The vendored Solidity deps: `bash scripts/vendor-deps.sh` (from the repo root; it fetches into `contracts/lib/` and verifies `contracts/deps.lock`).
3. `npm ci` at the repo root.
4. No anvil needs to be running: the test starts its own on a free loopback port.

Run (from the repo root):

```
BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper
```

The first run compiles the contracts under `FOUNDRY_PROFILE=script`, which can take several minutes. What it does:
1. Starts a fresh anvil and deploys DOT exactly as `scripts/local-dryrun.sh` steps 1–3 do, with unlocked account #0.
2. Builds the filled spec and checks it against `hook.specHash()`.
3. Runs a live keeper (unlocked anvil account #1, so no key exists anywhere) and a dry-run keeper side by side, and checks:
   - a baseline of `none: in sync`;
   - after an admin grant with no manifest, a quarantine within 2 blocks of the drift;
   - exactly one poke;
   - after `evm_increaseTime(Q)`, EXIT_ONLY and then `none`.

Local side effects, all git-ignored: `contracts/deployments/31337.json` is deleted before and after the run, and forge writes `contracts/broadcast/*/31337/` and `contracts/out-script/`.
