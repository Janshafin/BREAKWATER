# Sepolia run sheet (Phase 1 deliverable: nothing here has been run on Sepolia)

Status: **PROPOSED**. This is the command sheet Jan types himself. Nothing in it was executed against Sepolia; no
transaction exists. Nothing is DEMONSTRATED (SEPOLIA) until a real transaction hash exists (section 7). Local rehearsals of
the pieces that could be rehearsed are in `docs/evidence/m3/sepolia-phase1-verify.txt` (TESTED (LOCAL)).

Tags used on every command: **[JAN SIGNS]** = broadcasts a transaction, Jan types it in his own terminal;
**[READ-ONLY]** = reads chain state, signs nothing; **[LOCAL]** = runs on a local machine only (anvil), no public tx.
An agent never runs a [JAN SIGNS] line.

## 0. Inputs, deviations and rules

| Item | Value | Status |
|---|---|---|
| `POOL_MANAGER` | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` | supplied by Jan. **UNVERIFIED**: not compared with the Uniswap v4 deployments page by me (no network). Jan compares it |
| `POOL_SWAP_TEST` | `0x9b6b46e2c869aa39918db7f52f5557fe577b6eee` | supplied by Jan. **UNVERIFIED**, same note. The preflight checks that it has code and that `manager()` equals `POOL_MANAGER` |
| `POOL_MODIFY_LIQUIDITY_TEST` | `0x0c478023803a644c94c4ce1c1e7b9a087e411b0a` | supplied by Jan. **UNVERIFIED**, same note |
| Keystore | `breakwater-sepolia` | one burner keystore: deployer, issuer and attacker |
| Demo choices | replays DOT and GALA; SNAPSHOT mode; `velocityCap` = 2% of the token reserve | decided by Jan |
| Compile setting | `FOUNDRY_PROFILE=script` (`bytecode_hash = "none"`) for every script command | required, `docs/deploy-runbook.md` section 2 |

**Deviation from Plan v3 N7.** N7 wanted separate holders (deployer, issuer, attacker). This run uses ONE burner keystore
for all three roles. Effect: none on the tested behaviour, because the local dry-run was also single-signer (the attacks are
contracts, `ReplayDOTAttacker` and `ReplayGALAMinter`; the keystore only calls them). What is lost is the narrative of a
separate compromised key, and the issuer/ENS ownership split, which only matters in MANAGED mode (not used here). Record
this deviation again in the final evidence.

**Rules that stay on.** No private key, mnemonic or API key in the repo, in a saved output or in a commit. The RPC URL lives
in the shell variable `SEPOLIA_RPC_URL` only. Do **not** use `--disable-code-size-limit` on Sepolia (the PoolManager is the
official one, not built by us). No script takes a key on the command line; the signer is always `--account breakwater-sepolia`.

**Output hygiene (read before saving anything).**
- `anvil --fork-url ...` prints the fork URL (with the API key) in its startup banner. Never save or paste that banner.
- Before committing any saved file: `grep -c -i -E "alchemy|<the key segment of your URL>" <file>` must print 0.
- Forge writes `contracts/broadcast/<script>/11155111/` and `contracts/cache*/`. `cache*/` is git-ignored; `broadcast/`
  for chain 11155111 is **not** (only `broadcast/*/31337/` is). Do not `git add` it. Copy only the lines you need (addresses,
  transaction hashes, gas) into `docs/evidence/m4-sepolia/` after the grep above.
- The RPC key appeared in the text of the prompt that started this task (the chat history). Treat that key as exposed to
  that chat and consider rotating it after the run.

Environment block (Jan's terminal; the URL is typed by Jan and never written to a file):

```
export SEPOLIA_RPC_URL='<paste your URL here>'          # never commit, never echo
export POOL_MANAGER=0xE03A1074c86CFeDd5C142C4F04F1a1536e203543
export POOL_SWAP_TEST=0x9b6b46e2c869aa39918db7f52f5557fe577b6eee
export POOL_MODIFY_LIQUIDITY_TEST=0x0c478023803a644c94c4ce1c1e7b9a087e411b0a
export DEPLOYER_ADDRESS=$(cast wallet address --account breakwater-sepolia)   # asks the keystore password; signs nothing
echo "$DEPLOYER_ADDRESS"                                  # a public address: fund this address with Sepolia ETH
```

All `forge script` lines below run from `contracts/` (`cd contracts`). `--sender "$DEPLOYER_ADDRESS"` is passed with
`--account` so the simulation uses the keystore address. **UNVERIFIED locally**: the local dry-run used
`--unlocked --sender`, so the `--account` path has not been rehearsed. The first Phase 2 output line "deployer / signer"
must equal `$DEPLOYER_ADDRESS` (stop condition S9).

## 1. Phase 2 [JAN SIGNS]: deploy the replay contracts, the two hooks and the twin pools

Both routers were supplied, so `DeployTestRouters` is not needed and was not written (step 3 of the task was skipped).
Create the evidence folder once: `mkdir -p ../docs/evidence/m4-sepolia`.

| # | Command | Tag | What it does | Save | Stop condition |
|---|---|---|---|---|---|
| 2.0 | `cd .. && scripts/sepolia-preflight.sh \| tee docs/evidence/m3/sepolia-preflight-$(date -u +%F).txt; cd contracts` | [READ-ONLY] | chain id, block, base fee, gas limit, code and size of the 3 addresses and the CREATE2 deployer, router `manager()`, deployer balance | the file | last line is not `PREFLIGHT OK` (S1, S2, S3, S10) |
| 2.1 | `FOUNDRY_PROFILE=script forge script script/DeployReplays.s.sol --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia --sender "$DEPLOYER_ADDRESS" --broadcast \| tee ../docs/evidence/m4-sepolia/2.1-deploy-replays.txt` | [JAN SIGNS] | MockUSD, ReplayDOT, FlawedGateway, ReplayDOTAttacker, ReplayGALA, ReplayGALAMinter; mints the LP funding; writes `deployments/11155111.json` (public addresses) | the output; the new `deployments/11155111.json` | "deployer / signer" is not `$DEPLOYER_ADDRESS` (S9); any revert; unexpected balance change (S8) |
| 2.2 | `REPLAY=DOT FOUNDRY_PROFILE=script forge script script/MineHookSalt.s.sol --rpc-url "$SEPOLIA_RPC_URL" \| tee ../docs/evidence/m4-sepolia/2.2-mine-dot.txt` | [READ-ONLY] (no `--broadcast`) | mines the salt for the DOT hook against the Sepolia PoolManager and the deployed token; recomputes the address independently | the output (salt, predicted address, init-code hash, blob id) | the independent recompute differs (S5); no salt found |
| 2.3 | `REPLAY=DOT FOUNDRY_PROFILE=script forge script script/DeployHook.s.sol --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia --sender "$DEPLOYER_ADDRESS" --broadcast \| tee ../docs/evidence/m4-sepolia/2.3-deploy-hook-dot.txt` | [JAN SIGNS] | deploys the DOT hook (`config/dot.json` `variants.noEpoch`, SNAPSHOT) with the mined salt; asserts deployed == mined and that only the 3 flags are set | the output | deployed address != mined address (S5) |
| 2.4 | `REPLAY=DOT FOUNDRY_PROFILE=script forge script script/CreateTwinPools.s.sol --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia --sender "$DEPLOYER_ADDRESS" --broadcast \| tee ../docs/evidence/m4-sepolia/2.4-twin-pools-dot.txt` | [JAN SIGNS] | hookless + protected pool (fee 3000, tickSpacing 60, same price, identical liquidity); prints "the two pools are identical" | the output | the pools are not identical; any revert |
| 2.5 | as 2.2 with `REPLAY=GALA` | [READ-ONLY] | the GALA salt (it differs from DOT's: the salt is per hook) | `2.5-mine-gala.txt` | as 2.2 |
| 2.6 | as 2.3 with `REPLAY=GALA` | [JAN SIGNS] | the GALA hook (`config/gala.json`, SNAPSHOT) | `2.6-deploy-hook-gala.txt` | as 2.3 |
| 2.7 | as 2.4 with `REPLAY=GALA` | [JAN SIGNS] | the GALA twin pools | `2.7-twin-pools-gala.txt` | as 2.4 |
| 2.8 | `for A in <hookDOT> <hookGALA>; do echo "$A low14=$((0x${A: -4} & 0x3FFF)) (want 10368)"; done` (take both addresses from `deployments/11155111.json`) | [LOCAL] | hook address bits check on the last 4 hex digits (a 160-bit value overflows shell arithmetic) | `2.8-bits.txt` | a value other than 10368 (S5) |

Ordering rules that are kept (`docs/deploy-runbook.md` sections 5 and 6):
- The salt depends on the token address, the spec and the PoolManager, so it is mined **after** the token exists (2.1 before
  2.2) and **again for every hook** (2.2 and 2.5). Do not reuse a salt from the local dry-run or from `docs/evidence/g3/`.
- Do not mine or deploy a hook before `DeployReplays` has run on this chain: the spec contains the token and its codehash.
- `DeployHook` refuses to deploy a second hook for the same replay (one hook protects one pool).
- SNAPSHOT only. MANAGED would need a published manifest and is not part of this run.
- After Phase 2, **do not run any attack** until Phase 3 is done (the protected attack goes first, section 3 and 4).

## 2. Funding estimate (ESTIMATE; computed from the local dry-run evidence)

Source: `docs/evidence/m3/deploy-dryrun-B-fresh-chain-protected-first.txt`. The deploy and hookless numbers are forge's
"Estimated total gas used for script" (a local simulation sum, not mined receipts). The two protected-attack numbers are
`gasUsed` of the mined reverting transactions (receipts). No base fee from Sepolia was read (the preflight was not run), so
the price is an **assumption**: ETH = gas x price. The table uses **1 gwei all-in** as the assumption; scale linearly (2 gwei
doubles it, 10 gwei multiplies by 10). Margin: 2x.

| Phase | Item | Gas (from file) | ETH at 1 gwei | with 2x margin |
|---|---|---|---|---|
| 2 | DeployReplays | 6,832,175 | | |
| 2 | DeployHook DOT | 6,955,521 | | |
| 2 | CreateTwinPools DOT | 1,115,339 | | |
| 2 | DeployHook GALA | 6,943,132 | | |
| 2 | CreateTwinPools GALA | 1,066,390 | | |
| **2** | **total** | **22,912,557** | **0.0229** | **0.0458** |
| 2 | MineHookSalt (x2) | no transaction | 0 | 0 |
| 3 | local fork rehearsal | no transaction | 0 | 0 |
| 4 | protected attack DOT (mined revert, gasUsed) | 319,178 | | |
| 4 | protected attack GALA (mined revert, gasUsed) | 150,622 | | |
| 4 | hookless drain DOT | 531,256 | | |
| 4 | hookless drain GALA | 285,320 | | |
| **4** | **total** | **1,286,376** | **0.0013** | **0.0026** |
| | **both phases** | **24,198,933** | **0.0242** | **0.0484** |

Notes: no `gasUsed` is recorded for `DeployTestRouters` (not written). The local protected-attack `gasUsed` values were
measured with `GAS_LIMIT=1000000` (an arbitrary local value); the real limit `L` comes from Phase 3. The sender must hold
`L x maxFeePerGas` at signing time for each reverting transaction, even though only `gasUsed` is charged. At 5 gwei the
both-phase total with margin is about 0.242 ETH, at 10 gwei about 0.484 ETH. Re-compute with the base fee the preflight
prints. The largest single transaction in the table (a hook deployment) is 6,955,521 gas, below the 16,777,216 per-transaction
cap of EIP-7825 (Osaka) if that fork is active.

**CORRECTION (2026-12-05, after Phase 2; MEASURED):** that sentence applied to the local estimates only and is stale for
Sepolia. The real hook deployments used about 32.2M gas each and were sent with gas limits of about 44.5M (above 16,777,216);
both were mined (blocks 12275554 and 12275608), so the per-transaction cap was not enforced on Sepolia at those blocks. This
is an observation of two transactions, not a statement about Sepolia's rules (`docs/evidence/m4-sepolia/phase2-summary.md`
section 6). The Phase 3 and Phase 4 gas limits (2,102,014 and 832,402) are far below the cap in any case.

## 3. Phase 3 [LOCAL, Claude Code]: the N1 rehearsal on a fork of Sepolia (procedure only, NOT executed now)

Run this only **after Phase 2 is finished** (so the fork contains the deployed contracts, the hooks and the pools). It
decides the gas limit `L` of the reverting protected attacks. No Sepolia transaction is sent in this phase.

**CORRECTION (2026-12-05, after Phase 3 and Phase 4):** N1 was **not** run on a fork. It was done by `eth_call` against
Sepolia itself (no anvil, no `evm_snapshot`, no `mined_trial`, no transaction), label MEASURED (eth_call on Sepolia, not
mined), with `decode_ok` reading the revert data from the node error's `data:` field. Results: `3-n1-DOT.txt` (G_min
1,051,007, L 2,102,014) and `3-n1-GALA.txt` (G_min 332,402, L 832,402). Consequently the fork rehearsal 4.3 was not run and
no `4.3-rehearsal-*.txt` exists; the 4.5 decode is inside `4.4-protected-DOT.txt` and `4.4-protected-GALA.txt` (an `eth_call`
at receipt block - 1). The protected attacks were mined with the N1 values; see `docs/evidence/m4-sepolia/phase4-summary.md`.

**3.1 [READ-ONLY] Find Sepolia's active hardfork.** The fork must run with the same hardfork. Mark it **UNVERIFIED** until
checked:
1. `cast rpc eth_config --rpc-url "$SEPOLIA_RPC_URL"` (EIP-7910): if the provider supports it, the `current` entry names the
   active fork and its activation time. If it errors, go to 2. (Do not paste the URL in any output.)
2. Compare the `latest timestamp` that the preflight prints with the Sepolia fork activation timestamps in the official
   Sepolia chain configuration (the `eth-clients/sepolia` repository, `config.yaml`, and the client release notes). The active
   fork is the latest one whose activation time is <= that timestamp.
3. The name must be accepted by the installed anvil (`anvil --hardfork <name>`; an unknown name is rejected). Write the name
   and how it was found into the evidence file. If neither method works, stop and ask Jan.

**3.2 [LOCAL] Start the fork** (the banner shows the URL: do not save it): `anvil --fork-url "$SEPOLIA_RPC_URL" --hardfork <name> --port 8546`.
Then `export FORK=http://127.0.0.1:8546`. Sepolia's block gas limit is read by the preflight; `L` must stay below it, and
below 16,777,216 when Osaka (EIP-7825) is active.

**3.3 [READ-ONLY] Print the exact attack transaction for each replay** (no broadcast; the same bytes the attack script would
send, byte-equal checked locally):

```
REPLAY=DOT  FOUNDRY_PROFILE=script forge script script/PrintAttackTx.s.sol --rpc-url $FORK   # prints ATTACK_TO and ATTACK_DATA
REPLAY=GALA FOUNDRY_PROFILE=script forge script script/PrintAttackTx.s.sol --rpc-url $FORK
```

**3.4 [LOCAL] Impersonate the burner address on the fork** (no key is involved): `cast rpc anvil_impersonateAccount "$DEPLOYER_ADDRESS" --rpc-url $FORK`.

**3.5 [LOCAL] The ceiling run, the search for G_min, then L.** Per replay set `ATTACK_TO`, `ATTACK_DATA` (3.3), `EXPECT=DOT|GALA`
and `HOOK` (the replay's hook from `deployments/11155111.json`), then source the functions below. They were rehearsed on a
local anvil (`docs/evidence/m3/sepolia-phase1-verify.txt`, TESTED (LOCAL), command forms only; the numbers printed there are
NOT N1 results).

```bash
# N1 procedure (command forms). Expects: FORK DEPLOYER_ADDRESS ATTACK_TO ATTACK_DATA EXPECT=DOT|GALA HOOK
# decode_ok <gas> : 0 if an eth_call at <gas> reverts with WrappedError(HOOK, beforeSwap, <expected inner>, HookCallFailed)
decode_ok() {
  local out raw sel args outer inner expect_sel
  out=$(cast call "$ATTACK_TO" "$ATTACK_DATA" --from "$DEPLOYER_ADDRESS" --gas-limit "$1" --rpc-url "$FORK" 2>&1)
  raw=$(printf '%s' "$out" | grep -o 'custom error 0x[0-9a-fA-F]*: [0-9a-fA-F]*' | head -1)
  [ -n "$raw" ] || { echo "no-custom-error: $(printf '%s' "$out" | head -1 | cut -c1-80)"; return 1; }
  sel=$(printf '%s' "$raw" | awk '{print $3}' | tr -d ':'); args=$(printf '%s' "$raw" | awk '{print $4}')
  [ "$sel" = 0x90bfb865 ] || { echo "outer-selector $sel (not WrappedError)"; return 1; }
  outer=$(cast decode-error "${sel}${args}" --sig "WrappedError(address,bytes4,bytes,bytes)" 2>&1)
  [ "$(printf '%s' "$outer" | sed -n 1p | tr 'A-F' 'a-f')" = "$(printf '%s' "$HOOK" | tr 'A-F' 'a-f')" ] || { echo "wrapped target is not the hook"; return 1; }
  [ "$(printf '%s' "$outer" | sed -n 2p)" = 0x575e24b4 ] || { echo "wrapped selector is not beforeSwap"; return 1; }
  [ "$(printf '%s' "$outer" | sed -n 4p)" = 0xa9e35b2f ] || { echo "details are not HookCallFailed"; return 1; }
  inner=$(printf '%s' "$outer" | sed -n 3p | tr -d ' ')
  if [ "$EXPECT" = DOT ]; then
    cast decode-error "$inner" --sig "ControlDrift(uint8,bytes32,bytes32)" 2>&1 | sed -n 1p | grep -qx 1 || { echo "inner is not ControlDrift field 1 (${inner:0:10})"; return 1; }
  else
    cast decode-error "$inner" --sig "VelocityExceeded(uint256,uint256)" >/dev/null 2>&1 || { echo "inner is not VelocityExceeded (${inner:0:10})"; return 1; }
  fi
  echo "ok: WrappedError(hook, beforeSwap, $( [ "$EXPECT" = DOT ] && echo ControlDrift field 1 || echo VelocityExceeded ), HookCallFailed)"
}
# mined_trial <gas> : evm_snapshot, send the tx with an explicit gas limit as the impersonated account, read the receipt, evm_revert
mined_trial() {
  local snap h
  snap=$(cast rpc evm_snapshot --rpc-url "$FORK" | tr -d '"')
  h=$(cast send --unlocked --from "$DEPLOYER_ADDRESS" --gas-limit "$1" --async --rpc-url "$FORK" "$ATTACK_TO" "$ATTACK_DATA" 2>&1)
  cast receipt "$h" --rpc-url "$FORK" 2>&1 | grep -E '^(status|gasUsed) ' | tr -s ' ' | tr '\n' ' '; echo
  cast rpc evm_revert "$snap" --rpc-url "$FORK" >/dev/null
}
# G_min: the smallest gas for which decode_ok passes (binary search between LO=failing and HI=passing)
find_gmin() {
  local lo=$1 hi=$2 mid
  while [ $((hi - lo)) -gt 1 ]; do mid=$(((lo + hi) / 2)); if decode_ok "$mid" >/dev/null; then hi=$mid; else lo=$mid; fi; done
  echo "$hi"
}
```

Procedure, per replay:
1. Ceiling: `mined_trial 10000000` must show `status 0`, and `decode_ok 10000000` must print `ok: WrappedError(hook, beforeSwap, ControlDrift field 1 ...)`
   for DOT, `... VelocityExceeded ...` for GALA. Anything else: stop (S6).
2. `G_min=$(find_gmin <a gas that fails, e.g. 100000> 10000000)`. Check the result is real: `decode_ok $G_min` passes and
   `decode_ok $((G_min-1))` fails (below G_min the failure becomes an out-of-gas or an unreadable field, not the expected error).
   The search assumes monotonic behaviour: also check three values above `G_min`.
3. `L = max(2 x G_min, G_min + 500000)`. `L` must be below the block gas limit (and below 16,777,216 if Osaka is active).
4. Re-run at exactly `L`: `decode_ok $L` and `mined_trial $L` must both show the expected revert, `status 0`.
5. Write `G_min`, `L`, the hardfork name and the decoded error into `docs/evidence/m4-sepolia/3-n1-<replay>.txt` (label: MEASURED
   on a fork, not on Sepolia).

## 4. Phase 4 [JAN SIGNS]: the attacks (protected first, then the hookless drains)

Order for the whole phase: **both protected attacks first** (they revert, so nothing changes on chain), **then both hookless
drains**. F7 counts all supply growth on the token and a hookless attack leaves the token changed, so a protected attack run
after a hookless one is only a side observation (`docs/deploy-runbook.md` section 5). Use the `L` of Phase 3 for each replay.

For each replay `R` in `DOT`, `GALA` (`ATTACK_TO`, `ATTACK_DATA` from 3.3; `L` from 3.5):

| # | Command | Tag | What it does | Save | Stop condition |
|---|---|---|---|---|---|
| 4.1 | `BASE=$(cast base-fee --rpc-url "$SEPOLIA_RPC_URL"); MAXFEE=$((BASE*2+1000000000))` | [READ-ONLY] | the fee cap for this one transaction | note the values | the sender balance is below `L x MAXFEE` |
| 4.2 | `cast mktx --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL" --gas-limit $L --gas-price $MAXFEE --priority-gas-price 1000000000 "$ATTACK_TO" "$ATTACK_DATA" > signed-$R.hex` | [JAN SIGNS] (signs, does not send) | signs the reverting protected attack ONCE. Keep `signed-$R.hex` out of git | none (the file is not evidence) | an unexpected nonce or chain id |
| 4.3 | `cast publish "$(cat signed-$R.hex)" --rpc-url $FORK` | [LOCAL] **REHEARSAL** | sends the same bytes to the fork first; read the receipt: `status 0` and the decoded error as in 3.5 | `docs/evidence/m4-sepolia/4.3-rehearsal-$R.txt`, label REHEARSAL | the fork does not revert with the expected error (S6) |
| 4.4 | `cast publish "$(cat signed-$R.hex)" --rpc-url "$SEPOLIA_RPC_URL"` | [JAN SIGNS] | sends the same bytes to Sepolia. Record the transaction hash | `4.4-protected-$R.txt`: hash, `cast receipt <hash>` (status 0, gasUsed, block) | the receipt status is not 0 (the attack succeeded) (S6) |
| 4.5 | `cast call "$ATTACK_TO" "$ATTACK_DATA" --from "$DEPLOYER_ADDRESS" --gas-limit $L --block $((<receipt block> - 1)) --rpc-url "$SEPOLIA_RPC_URL"` then decode as in `decode_ok` | [READ-ONLY] | decodes the revert of the mined transaction from the state just before it (ControlDrift field 1 for DOT, VelocityExceeded for GALA) | `4.5-decode-$R.txt` | the decoded error is not the expected one (S6) |

Then, after BOTH protected attacks are mined and decoded, the hookless drains:

| # | Command | Tag | What it does | Save | Stop condition |
|---|---|---|---|---|---|
| 4.6 | `POOL=hookless AFTER_PROTECTED=1 FOUNDRY_PROFILE=script forge script script/AttackDOT.s.sol --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia --sender "$DEPLOYER_ADDRESS" --broadcast \| tee ../docs/evidence/m4-sepolia/4.6-hookless-dot.txt` | [JAN SIGNS] | the DOT hookless drain (expected local result: 949,895,586,242 raw mUSD, 9621 bps) | the output, the hashes | the hookless pool does not drain (S7); an unexpected balance change (S8) |
| 4.7 | as 4.6 with `AttackGALA.s.sol` | [JAN SIGNS] | the GALA hookless drain (expected local result: 89,506,265,119 raw mUSD, 906 bps) | `4.7-hookless-gala.txt` | as 4.6 |

The expected local numbers are TESTED (LOCAL) values from the dry-run; a Sepolia result is only compared with them, never
replaced by them. `GAS_LIMIT` is **not** used with the hookless drains (they succeed; forge simulates them).

## 5. Stop if

| ID | Condition |
|---|---|
| S1 | `cast chain-id` is not 11155111 (the preflight refuses) |
| S2 | any of the three supplied addresses, or the CREATE2 deployer, has no code |
| S3 | `POOL_MANAGER` is not the official Uniswap v4 PoolManager for Sepolia (the script cannot know: Jan compares the address and the printed codehash with the official deployments page) |
| S4 | a router's `manager()` is not `POOL_MANAGER` |
| S5 | the mined hook address differs from the deployed one, or its low 14 bits are not 10368 (0x2880) |
| S6 | a protected attack does not revert, or reverts with an error other than `ControlDrift` field 1 (DOT) or `VelocityExceeded` (GALA) |
| S7 | a hookless drain does not drain (the hookless pool must lose mUSD) |
| S8 | any unexpected balance change of the burner address (compare the balance before and after every step; only gas and the planned LP funding may leave it) |
| S9 | the signer printed by `DeployReplays` is not `$DEPLOYER_ADDRESS` |
| S10 | the deployer balance is below the funding estimate of section 2 (with margin) |
| S11 | any output file contains the RPC URL or its key (grep before saving or committing) |

## 6. What the run needs that this sheet cannot check

The `--account` keystore path was not rehearsed (local runs use `--unlocked`). `cast wallet address --account` prompts for the
keystore password in Jan's terminal. The PoolSwapTest on Sepolia must expose the `swap(key, params, testSettings, hookData)`
function that the two attacker contracts call; only `manager()` is checked by the preflight. If the first attack call reverts
without any decoded hook error, that is the first thing to check.

## 7. Evidence checklist and labels

Save under `docs/evidence/m4-sepolia/` (raw output, one file per step, names as in the tables above):
`2.1`..`2.8` (deployments and bits check), `3-n1-DOT.txt` and `3-n1-GALA.txt`, `4.3` (REHEARSAL), `4.4`, `4.5`, `4.6`, `4.7`,
plus `deployments/11155111.json` (public addresses) and the preflight output.

Labels, one per file: **MEASURED** = real command output from a local or forked run (the N1 numbers, the rehearsal);
**DEMONSTRATED (SEPOLIA)** = an event on Sepolia that has a real transaction hash in the file (the deployments, the mined
protected reverts, the hookless drains); **TESTED (LOCAL)** = the earlier local dry-run; **ESTIMATE** = arithmetic (section 2);
**PROPOSED** = this sheet. **Rule:** nothing is called DEMONSTRATED (SEPOLIA) until a real transaction hash exists in the
saved evidence; a fork rehearsal is never labelled DEMONSTRATED. A saved file must be grepped for the RPC URL before commit.
