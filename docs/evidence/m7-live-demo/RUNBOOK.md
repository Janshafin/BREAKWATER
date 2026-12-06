# M7 runbook: steps H and I, live on Sepolia

**Status:** approved by Jan on 2026-12-06, with option A for step I and both agents stopped before the EXIT_ONLY deadline. Revision 2 adds Jan's six changes. **Nothing runs live until Jan says "go".**

H and I run **once**, on the only MANAGED demo hook:
- **H, the announced change.** The issuer publishes manifest M2 in ENS. The keeper pokes and the hook goes PENDING. After T the issuer makes the change. The keeper promotes it and swaps keep working.
- **I, the unannounced change.** The issuer makes a change that no manifest names. A swap reverts. The keeper quarantines the hook, and the LP agent removes position 42992.

The **hookless twin pool** runs the same trade at the PENDING moment and again after the quarantine, and it succeeds both times.

Every time below is a **block timestamp**, not wall-clock time. Use `clock` (W-R) instead of doing arithmetic.

**Rehearsed** on a local anvil fork of Sepolia at block 12281046 (after position 42992 was minted). The fork e2e test `packages/lp-exit-agent/test/e2e/fork-story.e2e.test.ts` passed, and its transcript is in `5c-fork-rehearsal-at-head.txt`. The run went D7 PENDING → (T) grant X → D2 promote → swap ok → grant Y → `ControlDrift(2,…)` → D4 QUARANTINED → `PoolQuarantined()` (mined, status 0) → LP exit, liquidity → 0. It uses the same keeper and LP agent code, M2, X and Y as below. It differs from this runbook in four ways:
- it drives the keeper one tick at a time;
- it warps time on the fork;
- it uses its own fork-only position (#42993);
- it does not swap on the hookless pool.

---

## Windows and keys

| Window | Who | Key | Used for |
|---|---|---|---|
| **W-D** deployer | Jan | keystore `breakwater-sepolia`, through `--account`, per tx | `setText`, `grantRole`, swaps |
| **W-K** keeper | Jan | `KEEPER_PK` from keystore `breakwater-keeper` = keeper `0xC5B4A606c8cFDd10B2EB90374dbC8cB10f52fc10` | `keeper --yes-live` |
| **W-L** LP | Jan | `LP_PK` from keystore `breakwater-lp` = LP `0x593d3132cCC89E8b91B03bdd155c08186455Ca64` | `lp-exit-agent --yes-live` |
| **W-R** read-only | Claude (or Jan) | none | `clock`, `st` and every check below |

Rules for every window:
- Only one key per window. Never put two keys in one shell.
- In step I7, `unset KEEPER_PK LP_PK` in every window.

### Every new window, before anything runs

```sh
cd "/Users/janshafin/Desktop/untitled folder/bw-agents"   # path at run time (2026-12-06); it was /Users/janshafin/Desktop/bw-agents when rev 2 was approved
cast chain-id --rpc-url "$SEPOLIA_RPC_URL"          # expect exactly 11155111
cast block-number --rpc-url "$SEPOLIA_RPC_URL"      # expect a recent block, no error
```

**STOP if:**
- the chain ID is not 11155111;
- any call answers 403, "App is inactive" or another RPC error. That was the old Alchemy URL in step 4. Fix `SEPOLIA_RPC_URL` first.

### Shared variables and helpers (paste in every window; public values only)

```sh
EV=docs/evidence/m7-live-demo
HOOK=0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880
TOKEN=0x74831703B39D60d45cB3eB4b24132D4ACBB91448   # ReplayGALA (currency1)
MUSD=0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE    # MockUSD (currency0)
RES=0xC8Cc69230608844166767da2eF2a1525351f309F     # breakwater-demo.eth resolver
PST=0x9b6b46e2c869aa39918db7f52f5557fe577b6eee     # PoolSwapTest (deployer approved it in G3)
PM=0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4      # v4 PositionManager
SV=0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c      # v4 StateView
D=0x575A92875ebf31A89674dD6788577572A42252c4       # deployer = issuer = token admin = ENS owner
K=0xC5B4A606c8cFDd10B2EB90374dbC8cB10f52fc10       # keeper
LP=0x593d3132cCC89E8b91B03bdd155c08186455Ca64      # LP, owns position 42992
NODE=0x550c25c3f0d00a60a93416391f389189489874f5f42481685a39a1354c02ce67
DNS=0x0f627265616b77617465722d64656d6f0365746800    # dnsName("breakwater-demo.eth")
MR=0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6   # keccak256("MINTER_ROLE")
X=0x00000000000000000000000000000000000a11ce       # announced minter (no key exists: it can never mint)
Y=0x0000000000000000000000000000000000000bad       # unannounced minter (no key exists: it can never mint)
POOL_P=0x631c8808905389d0cf93b4facd90234a450fff5ce497090156fd324ff03d8e8d   # protected pool (hook)
POOL_0=0xc8bf4140ecf1bd52126041db8c72ea3d9962add432be3ac8580712e9927daeb8   # hookless twin (hooks = 0)
M1='bw1:0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7:0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf:0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4'
M2='bw1:0xd0b1ed84d24660c2bb2352f6d46f323090ca18ebc5318d06b85ea8b19b88b256:0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf:0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4'
S1=0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7   # swap hash, minters = {D}        (active now)
S2=0xd0b1ed84d24660c2bb2352f6d46f323090ca18ebc5318d06b85ea8b19b88b256   # swap hash, minters = {D, X}     (M2)
S3=0x2f6cb212a4331d7a8fa5055b55cd57bd42cede69d78ed4c08bf42e58b4e1bcf9   # swap hash, minters = {D, X, Y}  (live after I2)
SIG='swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)'
PARAMS='(false,-1000000000000000000,1461446703485210103287273052203988822378723970341)'   # 1 token in → mUSD out
SWAP=$(cast calldata "$SIG" "($MUSD,$TOKEN,3000,60,$HOOK)" "$PARAMS" "(false,false)" 0x)                                         # protected pool
SWAP0=$(cast calldata "$SIG" "($MUSD,$TOKEN,3000,60,0x0000000000000000000000000000000000000000)" "$PARAMS" "(false,false)" 0x)   # hookless twin: same trade
st()  { cast call $HOOK "status()((uint8,bytes32,bytes32,bytes32,bytes32,uint64,uint64,uint64,uint64))" --rpc-url "$SEPOLIA_RPC_URL"; }
live(){ cast call $HOOK "liveSwapHash()(bytes32)" --rpc-url "$SEPOLIA_RPC_URL"; }
now() { cast block latest --field timestamp --rpc-url "$SEPOLIA_RPC_URL"; }
ens() { cast call $RES "resolve(bytes,bytes)(bytes)" $DNS $(cast calldata "text(bytes32,string)" $NODE breakwater.manifest) --rpc-url "$SEPOLIA_RPC_URL"; }
```

`st` prints these fields in order: `(state, activeSwapHash, activeTripHash, pendingSwapHash, pendingTripHash, pendingFirstSeen, pendingLastSeen, quarantinedAt, reopenedAt)`. The states are 0 ACTIVE, 1 PENDING, 2 QUARANTINED and 3 EXIT_ONLY.

### `clock` (W-R only; zsh; tested against the live hook and with synthetic values)

```sh
clock() {
  local r n s P F L Q lv
  r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null) || { echo "clock: RPC error"; return 1; }
  s=$(cast to-dec 0x${r:2:64}); P=0x${r:194:64}; F=$(cast to-dec 0x${r:322:64}); L=$(cast to-dec 0x${r:386:64}); Q=$(cast to-dec 0x${r:450:64})
  n=$(now)
  echo "now $n   state $s (0 ACTIVE, 1 PENDING, 2 QUARANTINED, 3 EXIT_ONLY)"
  if [ "$F" != 0 ]; then
    echo "F $F   F+60 $((F+60))   F+80 $((F+80))   F+180 $((F+180))   (now - F = $((n-F)) s)"
    echo "promoting poke must be mined by lastSeen+300 = $((L+300))   ($((L+300-n)) s left; L394-396, L267-272)"
    lv=$(cast call $HOOK "liveSwapHash()(bytes32)" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null)
    if   [ "$lv" = "$P" ];      then echo "X is granted (live == pending): waiting for the keeper's promoting poke"
    elif [ $n -lt $((F+80)) ];  then echo "grantRole(X): WAIT $((F+80-n)) s"
    elif [ $n -lt $((F+168)) ]; then echo "grantRole(X): SEND NOW ($((F+180-n)) s to the F+180 cutoff)"
    else echo "grantRole(X): DO NOT SEND (cutoff F+180; under one block left or past it). Abort path A1."; fi
  fi
  [ "$Q" != 0 ] && echo "quarantinedAt $Q   EXIT_ONLY deadline $((Q+900))   ($((Q+900-n)) s left)"
  return 0
}
```

`clock` reads `status()` as raw words, so cast's `[1.796e9]` annotations can't break it. It says SEND only until F+168: a tx sent then still mines (one ~12 s block later) before F+180.

M1/M2/S1–S3 were computed offline with `@breakwater/fingerprint`. The computed S1 equals the hook's active hash. S2 and S3 match the fork transcript.

Hook constants (spec `contracts/config/gala-managed-sepolia.json`): T = 60 s, G = 300 s, P = 300 s and Q = 900 s.

---

## Recording plan: one continuous take, H1 to I6

Screen layout: four terminal tiles. W-K (keeper log) top-left, W-L (LP agent log) top-right, W-D (deployer) bottom-left, W-R (`clock`/`st`) bottom-right.

**Never run `echo $SEPOLIA_RPC_URL`, `env` or `set -x` on screen.** If an RPC error prints a URL while recording, cut that part and rotate the RPC key.

| Step | Acts | On screen (where to look) | OBS |
|---|---|---|---|
| Pre-flight, keys, agents started | all | off camera. After the agents print their first line, run `clear` in W-D and W-R | **not recording** |
| — | — | all four tiles; the agents show `in sync` / `keep the position` | **START OBS** |
| H1 `setText(M2)` | W-D | W-D tx status 1; W-R `ENS = M2` | recording |
| H2 keeper D7 poke | W-K | W-K `POKE … → PENDING` + txHash; W-L `hook PENDING; policy keeps`; W-R `clock` shows state 1 and F | recording |
| H2b same trade on the hookless pool | W-D | W-D status 1 | recording |
| H3 wait, then `grantRole(X)` | W-R, then W-D | W-R `clock` WAIT … SEND NOW; W-D tx status 1 | recording (the wait is ~80 s; cut it in the edit) |
| H4 keeper D2 promote | W-K | W-K `POKE promote matured pending` + txHash; W-R `st` state 0, active S2 | recording |
| H5 swap on the protected pool | W-D | W-D status 1 | recording |
| I1 stop the keeper | W-K | Ctrl-C in W-K | recording |
| I2 `grantRole(Y)` | W-D | W-D status 1; W-R `live` = S3, `st` state 0 | recording |
| I3 protected swap reverts | W-D | `cast call` revert, then the mined tx with **status 0** (ControlDrift) | recording |
| I4 restart the keeper, D4 | W-K | W-K `LIVE as 0xC5B4…` banner, `POKE unannounced drift … → quarantine` + txHash; W-R `clock` state 2 + EXIT_ONLY deadline | recording |
| I5 LP agent exits | W-L | W-L `QUARANTINED … exit` + txHash; W-R liquidity 0 | recording |
| I6a protected swap | W-D | mined tx **status 0** (PoolQuarantined) | recording |
| I6b the same trade on the hookless pool | W-D | mined tx **status 1** | recording |
| — | — | — | **STOP OBS** |
| I7 stop agents, unset keys, record | all | off camera | not recording |

---

## Pre-flight (W-R, read-only): the first piece

```sh
st                     # expect (0, $S1, 0x64aa30b1…, 0x00…, 0x00…, 0, 0, 0, 0)
live                   # expect $S1
[ "$(ens)" = "$(cast abi-encode 'f(string)' "$M1")" ] && echo "ENS = M1" || echo "STOP: ENS is not M1"
cast call $TOKEN "hasRole(bytes32,address)(bool)" $MR $X --rpc-url "$SEPOLIA_RPC_URL"   # expect false
cast call $TOKEN "hasRole(bytes32,address)(bool)" $MR $Y --rpc-url "$SEPOLIA_RPC_URL"   # expect false
cast call $PM "ownerOf(uint256)(address)" 42992 --rpc-url "$SEPOLIA_RPC_URL"            # expect $LP
cast call $PM "getPositionLiquidity(uint256)(uint128)" 42992 --rpc-url "$SEPOLIA_RPC_URL"  # expect 2243777691081831
cast call $SV "getLiquidity(bytes32)(uint128)" $POOL_0 --rpc-url "$SEPOLIA_RPC_URL"     # expect > 0 (hookless twin has liquidity)
cast call $PST "$SWAP"  --from $D --rpc-url "$SEPOLIA_RPC_URL"                           # expect a result, no revert (protected)
cast call $PST "$SWAP0" --from $D --rpc-url "$SEPOLIA_RPC_URL"                           # expect a result, no revert (hookless)
for a in $D $K $LP; do echo "$a nonce $(cast nonce $a --rpc-url "$SEPOLIA_RPC_URL") pending $(cast nonce $a --block pending --rpc-url "$SEPOLIA_RPC_URL")"; done
for a in $D $K $LP; do echo "$a eth $(cast balance $a --rpc-url "$SEPOLIA_RPC_URL")"; done
cast gas-price --rpc-url "$SEPOLIA_RPC_URL"   # see the STOP list
clock                                          # expect: now …, state 0, no other lines
```

**STOP if:**
- the state is not 0, `live` ≠ S1, or ENS is not M1;
- X or Y already has MINTER_ROLE;
- position 42992 is not the LP's or its liquidity is not 2243777691081831;
- the hookless pool has no liquidity, or either swap simulation reverts;
- any latest nonce ≠ its pending nonce;
- the keeper holds less than 0.006 ETH, or the deployer or LP holds less than 0.002 ETH;
- the gas price is above about 8 gwei. The keeper's spend guard keeps 0.005 ETH back of its 0.01 ETH: 600k gas × max fee must stay below 0.005 ETH.

---

## Start the agents (off camera; both live; neither should act yet)

**W-K (keeper):**

```sh
export KEEPER_PK="$(cast wallet private-key --account breakwater-keeper)"
echo ${#KEEPER_PK}          # must print 66; otherwise unset KEEPER_PK and STOP
npm run -s keeper -w @breakwater/keeper -- --hook $HOOK --spec "$PWD/contracts/config/gala-managed-sepolia.json" \
  --rpc "$SEPOLIA_RPC_URL" --interval 3000 --yes-live --log "$PWD/$EV/HI-keeper.jsonl" 2>&1 | tee -a "$EV/HI-keeper-console.txt"
```

The first line should be `keeper: LIVE as 0xC5B4A606c8cFDd10B2EB90374dbC8cB10f52fc10, chain 11155111, hook 0x43651dd4…, MANAGED, F7 watch on`, followed by `action none: in sync`.

**STOP (Ctrl-C) if:**
- the address in the banner is not the keeper;
- the first decision is anything other than `none: in sync`;
- you see `tick failed`.

**W-L (LP agent):**

```sh
export LP_PK="$(cast wallet private-key --account breakwater-lp)"
echo ${#LP_PK}              # must print 66; otherwise unset LP_PK and STOP
cd packages/lp-exit-agent
npm run -s agent -- --config config/sepolia-managed.json --token-id 42992 --rpc "$SEPOLIA_RPC_URL" --interval 3000 --yes-live \
  2>&1 | tee -a "../../$EV/HI-lp-agent.txt"
```

**No `--exit-on-pending`.** The banner should be `lp-exit-agent: LIVE as 0x593d3132…, chain 11155111, hook 0x43651Dd4…, position 42992, decrease`, followed by `hook ACTIVE: keep the position`.

**STOP if** the banner shows another address or another position, or contains `exit on PENDING`.

Then `clear` W-D and W-R, and **START OBS**.

---

## Step H: the announced change

### H1 (W-D): publish M2 in ENS

```sh
cast send $RES "setText(bytes,string,string)" $DNS breakwater.manifest "$M2" --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"
```

Check (W-R): `[ "$(ens)" = "$(cast abi-encode 'f(string)' "$M2")" ] && echo "ENS = M2"`.

**STOP if** the status is not 1 or ENS is not M2.

### H2 (W-K, watch): the keeper's D7 poke makes the hook PENDING

Expect the keeper to log, within a block or two:
- `poke: new ENS manifest 0xd0b1ed84… → PENDING, notice T starts (L401-407)`;
- then the same line with a `txHash`.

The LP agent logs `hook PENDING; policy keeps the position (exitOnPending off)`.

Check (W-R): `clock` should show state 1, F, F+60, F+80, F+180 and `grantRole(X): WAIT …`. Also `st`: `pendingSwapHash` = $S2.

**STOP if:**
- the state is not 1, or the pending hash is not S2;
- the keeper logged an error;
- no D7 poke came within about 3 blocks (abort path A1, steps 2–4).

**Do not touch the token until `clock` says SEND NOW.**

### H2b (W-D): the same trade on the hookless twin, during PENDING

```sh
cast send $PST "$SWAP0" --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"   # expect status 1
```

Optional: `cast send $PST "$SWAP" …` on the protected pool also works now (status 1), because live == active while PENDING.

### H3 (W-R, then W-D): grant X at F+80; hard cutoff F+180

Run `clock` in W-R until it says `grantRole(X): SEND NOW` (from F+80). Then, in W-D:

```sh
cast send $TOKEN "grantRole(bytes32,address)" $MR $X --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"
```

Then `clock` should say `X is granted (live == pending)`.

- **Not before F+60.** A grant mined before `F + 60` makes live = S2 an *immature* pending (L267-268). The keeper's next poke then quarantines the hook (L269-272), and H is lost. `clock` does not say SEND before F+80.
- **Hard cutoff F+180.** `clock` stops saying SEND at F+168, so a tx sent in time still mines before F+180. **If grantRole(X) has not mined by F+180: STOP. Do not send it (or cancel it), and take abort path A1.**

### H4 (W-K, watch): the keeper's D2 poke promotes M2

Expect `poke: promote matured pending 0xd0b1ed84…, ENS-confirmed, …s left in the heartbeat window (L274-278)`, and then the line with a `txHash`. Do not swap on the protected pool between H3 and H4: it would revert with `PromotionRequired()` until the poke.

**The deadline the promoting poke must meet: mined at `block.timestamp ≤ pendingLastSeen + P` = F + 300.** `pendingLastSeen` = F, because the keeper's own heartbeat (D8) fires only at `now − lastSeen ≥ 270` while live == active, and never after the grant. `clock` prints this deadline. The reasoning, in `contracts/src/BreakwaterHook.sol`:
- `poke()` first calls `_updatePending`. There, ENS still names the pending M2 (L390). If `block.timestamp − pendingLastSeen > HEARTBEAT_P` (L394), the poke restarts the notice period: `pendingFirstSeen := now` (L395).
- Back in `poke()`, `matured` needs `block.timestamp ≥ pendingFirstSeen + NOTICE_T` (L267-268). That now fails, so live = S2 counts as an immature pending, and the poke **quarantines** (L269-272).
- The grace limit F + T + G = F + 360 (L376) does **not** apply here: it cancels only a pending that is *not* live, and after the grant it is.
- With the grant mined by F+180, the keeper has at least 120 s (about 10 blocks) of margin. It normally pokes within 1–2 blocks.

**If the keeper is late** (state still 1 with live == pending as the deadline nears):
- It does not hold back. Its `decide` predicts the restart and logs `D4 heartbeat lapsed (now - lastSeen …s): poke restarts T (L394-396), live == immature pending → quarantine`. It then **sends that poke**, and H is lost. Any other caller's poke would do the same.
- If `clock` shows under 30 s left and no D2 line has appeared, take **abort path A2** at once. Don't wait for the keeper.

Check (W-R):

```sh
st     # expect state 0, activeSwapHash = $S2, pendingSwapHash 0
live   # expect $S2
```

**STOP if** the state is 2 (QUARANTINED). H failed: do not go on to I. Go to I7 (stop everything) and the EXIT_ONLY note.

### H5 (W-D): a swap on the protected pool works after the promotion

```sh
cast send $PST "$SWAP" --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"   # expect status 1
```

---

## Step I: the unannounced change (option A)

### I1 (W-K): stop the keeper

Press Ctrl-C and keep the window open (and `KEEPER_PK` set). Check that it printed nothing new after the stop.

### I2 (W-D): grant Y with no manifest

```sh
cast send $TOKEN "grantRole(bytes32,address)" $MR $Y --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"
```

Check (W-R):

```sh
live   # expect $S3
st     # expect state 0 still (nobody poked), active $S2
```

### I3 (W-D): the protected swap reverts, and the revert is mined

```sh
cast call $PST "$SWAP" --from $D --rpc-url "$SEPOLIA_RPC_URL"     # expect revert (WrappedError with ControlDrift(2,…) inside)
cast send $PST "$SWAP" --gas-limit 1000000 --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"   # expect a mined tx with status 0
```

`--gas-limit` is required: without it `cast send` estimates the gas, sees the revert and sends nothing. Check (W-R): `st` still shows state 0.

### I4 (W-K): restart the keeper

Run `cast chain-id --rpc-url "$SEPOLIA_RPC_URL"` (expect 11155111) and `echo ${#KEEPER_PK}` (expect 66). Then run the same keeper command as in "Start the agents". Expect:
- the banner `keeper: LIVE as 0xC5B4A606…`;
- `poke: unannounced drift live 0x2f6cb212… != active 0xd0b1ed84… → quarantine (L269-272)`;
- the line with a `txHash`.

Check (W-R): `clock` should show state 2 and `quarantinedAt QA   EXIT_ONLY deadline QA+900`. Write both down.

### I5 (W-L, watch): the LP agent exits

Expect a `QUARANTINED`, `exit` line, `modifyLiquidities` (DECREASE_LIQUIDITY+TAKE_PAIR), with a `txHash`. Then expect `none`.

Check (W-R):

```sh
cast call $PM "getPositionLiquidity(uint256)(uint128)" 42992 --rpc-url "$SEPOLIA_RPC_URL"   # expect 0
cast call $MUSD "balanceOf(address)(uint256)" $LP --rpc-url "$SEPOLIA_RPC_URL"             # expect about 165461673 + ~5.03e9
cast call $TOKEN "balanceOf(address)(uint256)" $LP --rpc-url "$SEPOLIA_RPC_URL"            # expect about 2e19 + ~1e21
```

### I6 (W-D): the same trade on both pools

```sh
cast send $PST "$SWAP"  --gas-limit 1000000 --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"   # I6a protected: expect status 0 (PoolQuarantined)
cast send $PST "$SWAP0" --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"                       # I6b hookless:  expect status 1
```

**STOP OBS.**

### I7 (all windows, off camera): stop, unset, record

1. W-K: Ctrl-C the keeper. W-L: Ctrl-C the LP agent. Do this well before QA + 900. Check that neither prints anything new.
2. In every window, run `unset KEEPER_PK LP_PK; echo "${#KEEPER_PK} ${#LP_PK}"`, which must print `0 0`.
3. W-R: `clock` and `st` for the final state, which should be state 2, `quarantinedAt` QA. Claude records in `README.md`:
   - `quarantinedAt` = QA and the EXIT_ONLY deadline = QA + 900;
   - this note: **"After QA + 900 anyone may call `poke()`, and the first poke moves the hook to EXIT_ONLY (L240-245; the check is `block.timestamp >= quarantinedAt + Q`, L241). That is expected behaviour, not a failure. We stopped our keeper before the deadline, so our keeper does not do it."**

---

## Abort paths

**A1. `grantRole(X)` has not mined by F+180, or the D7 poke never came.** Nothing irreversible has happened.
1. If the grant was not sent: do not send it.
   If it was sent and is still pending, replace it at the same nonce:
   `cast send $D --value 0 --nonce <nonce of the grant tx> --gas-price 2gwei --priority-gas-price 1gwei --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"`.
   If the grant mines anyway (a race), `clock` shows `X is granted`. Then the keeper's D2 poke must land by F+300: watch H4. If it promotes, go on from H5.
2. W-D: `cast send $RES "setText(bytes,string,string)" $DNS breakwater.manifest "$M1" --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"`.
3. W-K: expect the keeper's D6 poke, `ENS is back to the active manifest → cancel pending 0xd0b1ed84… (L383-388)`.
4. W-R: `st` = (0, S1, …, 0…, …), `live` = S1, ENS = M1. H can be retried from H1 later, with a fresh F.

**A2. X is granted but the promoting poke has not come, with under 30 s left before lastSeen + 300.**
1. W-K: Ctrl-C the keeper at once.
2. W-D: `cast send $TOKEN "revokeRole(bytes32,address)" $MR $X --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"`. Live goes back to S1 = active, so a poke no longer quarantines.
3. W-R: `live` = S1.
4. Restart the keeper. It heartbeat-pokes (D8), which restarts T with a new F. Then redo H3 from the new F.
   - If a quarantine poke lands first anyway, H is lost. Go to I7.

| Other problems | Do |
|---|---|
| A window fails the chain-ID or RPC check | Fix it before anything runs in that window. |
| The hook is QUARANTINED during H | H failed. Stop, do not run I, go to I7. |
| The keeper logs `blocked` (spend guard) or `tick failed` | Ctrl-C, read the reason, and do not retry live without a decision. |
| The LP agent does not exit in I5 | Ctrl-C it. Run it with `--once --dry-run` to read the reason, then decide. Removal is never blocked by the hook. |
| Something not in this file | Stop. Read-only checks only. |

## Evidence and cleanup

- Record each tx hash in `README.md` under "Step H" or "Step I", with its block and status. Claude re-reads each one read-only, as in steps 2–4: H1, D7, H2b, grant X, D2, H5, grant Y, I3, D4, I5 exit, I6a and I6b.
- Files: `HI-keeper.jsonl`, `HI-keeper-console.txt`, `HI-lp-agent.txt`. Before committing, run this check. It must print nothing:

  ```sh
  grep -lF -- "$SEPOLIA_RPC_URL" $EV/* ; grep -il "alchemy\|infura" $EV/HI-*   # README/RUNBOOK mention "Alchemy" by name only
  ```

- Labels: the H and I txs are **DEMONSTRATED (SEPOLIA)** only once their hashes are re-read and recorded. `README.md`, `docs/demo-script.md` and `docs/SUBMISSION.md` change only after that.
