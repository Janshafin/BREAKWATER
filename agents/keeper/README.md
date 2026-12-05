# @breakwater/keeper

A deterministic keeper for `contracts/src/BreakwaterHook.sol` (Task D, D3). It uses no LLM. On every new block it reads the hook's state, decides with one pure function (`decide(snapshot, now)` in `src/decide.ts`), simulates the call, sends it (or only logs it) and writes one JSON line.

The hook has no owner. Its two state-changing entry points, `poke()` and `reopen()`, can be called by anyone, and nothing changes until someone calls one. For example, drift that nobody swaps against is never recorded. The keeper is that someone.

- **Dry-run is the default.** Nothing is signed.
- **No `trip()`:** the MVP hook has none (it exists only in `IBreakwaterHookVariants.sol`), so the keeper never emits `action: "trip"`.

## ⚠ Sepolia warning (plan flag 11)

The hookless drains on Sepolia (run sheet 4.6 and 4.7) changed the **shared** tokens:
- the DOT attacker holds the admin role, so DOT's live control hash already differs from the one the hook stored;
- GALA's supply grew (F7).

So the **first live keeper poke on Sepolia quarantines both protected pools**. Both hooks are SNAPSHOT. In SNAPSHOT a quarantine cannot be reopened (A-H7), and the keeper's next poke at `quarantinedAt + Q` (about 720 s later) moves the pool to **EXIT_ONLY, which cannot be undone**.

Even `--dry-run` against Sepolia logs `would send poke(): unannounced drift …`. That is expected, and nothing is sent. Running live on Sepolia must be a deliberate decision by Jan. It is not a default and not a test step.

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
| `--spec` | The **filled** §4 spec (see below). The keeper refuses to start unless `specHash(spec) == hook.specHash()` and `spec.mode == hook.mode()`. |
| `--rpc` | HTTP(S) RPC URL; or set `KEEPER_RPC_URL`. It is never printed. Errors are reduced to a decoded revert name or an error class. |
| `--interval` | Polling interval in ms (default 1000, minimum 100). Only the newest block is evaluated. |
| `--f7-watch` | `on` (default): poke when `totalSupply()` grows (rule D5). `off`: rely on swaps to hit F7. |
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

### Output

One JSON line per evaluated block, in the `KeeperLogLine` shape of `@breakwater/mock-chain`:

```json
{"ts":"1765000000","block":"42","state":"ACTIVE","action":"poke","reason":"would send poke(): unannounced drift live 0x1234…abcd != active 0x9876…ef01 → quarantine","txHash":null}
```

`txHash` is set only on the line for a **mined** transaction. Lines contain only these six fields, and reasons are capped at 500 characters.

## The decide table (`src/decide.ts`)

`now` is the block timestamp, never the wall clock. The first matching row wins.

| # | Condition | Action | Reason (shape) |
|---|---|---|---|
| G1 | a keeper tx is in flight | none | `tx in flight <hash>` |
| G2 | state EXIT_ONLY | none | `exit-only (absorbing)` |
| **QUARANTINED** | | | |
| Q1 | `now ≥ quarantinedAt + Q` | poke | `Q elapsed (deadline t) → EXIT_ONLY` |
| Q2 | SNAPSHOT | none | `quarantined field f; SNAPSHOT cannot reopen (A-H7); exit-only at t` |
| Q3 | MANAGED, pending ≠ 0, `firstSeen > quarantinedAt`, `now ≥ firstSeen + T`, live readable and equal to pending, `now − lastSeen ≤ P`, `now + deadlineMargin < quarantinedAt + Q` | reopen | `reopen eligible (A-H6)` |
| Q4 | MANAGED, pending ≠ 0, `now − lastSeen ≥ P − heartbeatLead` | poke | `heartbeat while quarantined (A-H5)` |
| Q5 | MANAGED, `now − lastPokeAt ≥ P` | poke | `ENS discovery while quarantined` |
| Q6 | otherwise | none | `quarantined field f; <the first blocker>`, e.g. `pending predates quarantine`, `notice: Ns left`, `live != pending` |
| **ACTIVE / PENDING** | | | |
| D1 | `liveSwapHash()` reverts `FieldUnreadable(f)` | poke | `field f unreadable → quarantine` |
| D2 | MANAGED, live ≠ active, live == pending, `now ≥ firstSeen + T` | poke | `promote matured pending <hash>` |
| D4 | live ≠ active (everything else, **including live == an immature pending**: A-H4) | poke | `unannounced drift live … != active … → quarantine` |
| D5 | F7 watch on, supply > baseline | poke | `supply +Δ observed (F7)` |
| D6 | MANAGED, pending ≠ 0, `now − lastSeen ≥ P − heartbeatLead` | poke | `heartbeat pending (keeps notice clock)` |
| D7 | MANAGED, `now − lastPokeAt ≥ P` | poke | `ENS discovery` |
| D8 | otherwise | none | `in sync` |

**Repeat guard (applied after the table).** If the proposed action and its `decisionKey` are the same as the last send's, and that send is less than P old, the result is `none`. The key covers state, active, pending, firstSeen, lastSeen, quarantinedAt, live and supply. The reason then says why:
- **D3** when the proposal was D2: `frozen: ENS did not confirm the matured pending (A-H14); retry at t`. A frozen promotion poke is silent on chain, so without this rule the keeper would resend it every block.
- **R0** for any other action: `<rule> already sent for this state (no effect yet); retry at t`.

Default margins: `heartbeatLead` 30 s, `deadlineMargin` 24 s.

In SNAPSHOT (the Sepolia demo) only G1, G2, Q1, Q2, D1, D4, D5 and D8 can fire.

## Tests

```
npm run typecheck -w @breakwater/keeper
npm test -w @breakwater/keeper          # unit tests, mocked clients, no network
bash scripts/check-secrets.sh           # must print clean
```

### Anvil end-to-end test (written; not yet run)

`test/e2e/anvil.e2e.test.ts` is **excluded from `npm test`**. Without `BW_ANVIL_E2E=1` it is skipped before anything is spawned. With the variable set, it fails loudly if `anvil` or `forge` is missing.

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
1. Starts a fresh anvil and deploys DOT exactly as `scripts/local-dryrun.sh` steps 1–3 do (LocalBootstrap, DeployReplays, MineHookSalt, DeployHook, CreateTwinPools), with unlocked account #0.
2. Builds the filled spec and checks it against `hook.specHash()`.
3. Switches to 1-second interval mining.
4. Runs a live keeper (unlocked anvil account #1, so no key exists anywhere) and a dry-run keeper side by side, and checks:
   - a baseline of `none: in sync`;
   - after an admin grant with no manifest, a `Quarantined(caller #1, field 1)` within 2 blocks of the drift;
   - exactly one poke, with the dry-run keeper's nonce unchanged;
   - after `evm_increaseTime(Q)`, EXIT_ONLY and then `none: exit-only (absorbing)`.

Local side effects, all git-ignored: `contracts/deployments/31337.json` is deleted before and after the run (as `local-dryrun.sh` does), and forge writes `contracts/broadcast/*/31337/` and `contracts/out-script/`.
