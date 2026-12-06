# M6 remaining setup commands: Gate 2, E3, F1–F6, G3

> **Historical (2026-12-06):** written before Gate 2; every step below has since run. Gate 2 was run by the agent, E3, F and G3 were signed by Jan from the smaller blocks given in chat. Results are in `README.md`.

For Jan's signing terminal. Run the steps in order, one block at a time. **Stop at the first STOP** and change nothing until the cause is known.

Assumes D1 and D2 have mined and both printed EQUAL. Step 0 checks that again.

- **Network calls:** every one has `--rpc-url "$SEPOLIA_RPC_URL"`. Lines marked `# offline` take no RPC flag; cast rejects it on them.
- **Sending:** every send or broadcast is signed with `--account breakwater-sepolia`. Forge scripts also take `--sender $D --slow`.
- **Read-only steps:** Gate 2 and all checks are `eth_call` or simulation only, and send nothing.

## Common variables (paste first, once per terminal)

```
cd /Users/janshafin/Desktop/bw-managed/contracts
export POOL_MANAGER=0xE03A1074c86CFeDd5C142C4F04F1a1536e203543
export POOL_SWAP_TEST=0x9b6b46e2c869aa39918db7f52f5557fe577b6eee
export POOL_MODIFY_LIQUIDITY_TEST=0x0c478023803a644c94c4ce1c1e7b9a087e411b0a
export REPLAY=GALA
export SPEC_FILE=config/gala-managed-sepolia.json
export FOUNDRY_PROFILE=script
D=0x575A92875ebf31A89674dD6788577572A42252c4
TOKEN=0x74831703B39D60d45cB3eB4b24132D4ACBB91448
HOOK=0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880
RES=0xC8Cc69230608844166767da2eF2a1525351f309F
DNS=0x0f627265616b77617465722d64656d6f0365746800
NODE=0x550c25c3f0d00a60a93416391f389189489874f5f42481685a39a1354c02ce67
EV=/Users/janshafin/Desktop/bw-managed/docs/evidence/m6-managed
SPEC_HASH=0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4
SWAP_HASH=0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7
TRIP_HASH=0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf
```

`HOOK` is the address E1 predicted (salt 670). `SPEC_HASH`, `SWAP_HASH` and `TRIP_HASH` are the C1 values for M1, from `fingerprint-m1.json`.

---

## Step 0: manifest is published (read-only)

```
QM=$(cast calldata "text(bytes32,string)" $NODE breakwater.manifest)                   # offline
WANTM=$(cast abi-encode "f(string)" "$(cat $EV/manifest-m1.txt)")                      # offline
GOTM=$(cast call $RES "resolve(bytes,bytes)(bytes)" $DNS $QM --rpc-url "$SEPOLIA_RPC_URL")
[ "$GOTM" = "$WANTM" ] && echo "manifest on chain = M1" || echo "STOP: manifest on chain is not M1"
echo "hook code before E3: $(cast code $HOOK --rpc-url "$SEPOLIA_RPC_URL")   (expect 0x)"
echo "nonce: $(cast nonce $D --rpc-url "$SEPOLIA_RPC_URL")  pending: $(cast nonce $D --block pending --rpc-url "$SEPOLIA_RPC_URL")   (expect equal)"
```

**STOP if:**
- the output is not "manifest on chain = M1";
- the hook already has code;
- the latest and pending nonces differ.

---

## Gate 2: DeployHook simulation (no `--broadcast`, sends nothing)

```
cd /Users/janshafin/Desktop/bw-managed/contracts
forge script script/DeployHook.s.sol --rpc-url "$SEPOLIA_RPC_URL" --sender $D 2>&1 | tee $EV/gate2-deployhook-simulation.txt | tail -40
```

**Expected:**
- The script finishes without `Error:` and without a revert.
- The printed hook address equals `$HOOK` (`0x43651Dd4…2880`).
- The mode is MANAGED (0).
- The manifest check (`_requireManifestPublished`) passes.
- Forge prints a simulated gas estimate (expect about 32–33 M) and "SIMULATION COMPLETE" or equivalent.
- No transaction is sent. Forge only sends with `--broadcast`.

**STOP if:**
- there is any `Error:` or revert. In particular, a manifest error means ManifestReader could not read or parse M1 from live ENS;
- the predicted or deployed address differs from `$HOOK`;
- the simulated gas is far above about 33 M. Forge's limit is about 44.5 M;
- an RPC error appears.

Then run `grep -n "$SEPOLIA_RPC_URL" $EV/gate2-deployhook-simulation.txt`. It must print nothing. If it prints anything, delete the file.

---

## E3: deploy the MANAGED hook (signs one transaction)

Run only if Gate 2 passed.

```
cd /Users/janshafin/Desktop/bw-managed/contracts
forge script script/DeployHook.s.sol --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia --sender $D --broadcast --slow 2>&1 | tee $EV/e3-deploy-hook.txt | tail -40
```

**Expected:**
- One transaction, status 1, at about 32.6 M gas. The SNAPSHOT hook used 32,195,006.
- The deployed address is `$HOOK`.
- The worktree's `deployments/11155111.json` now has `hookGALA` = `$HOOK`.

**STOP if:**
- the script asserts that the deployed address differs from the mined one;
- the status is not 1;
- forge reports a dropped or replaced transaction.

Check the tee file for the RPC URL as in Gate 2.

### Checks after E3 (read-only)

```
echo "code size: $(cast codesize $HOOK --rpc-url "$SEPOLIA_RPC_URL")   (expect > 0)"
echo "mode: $(cast call $HOOK 'mode()(uint8)' --rpc-url "$SEPOLIA_RPC_URL")   (expect 0 = MANAGED)"
echo "specHash: $(cast call $HOOK 'specHash()(bytes32)' --rpc-url "$SEPOLIA_RPC_URL")"
echo "   expect: $SPEC_HASH"
ST=$(cast call $HOOK 'status()' --rpc-url "$SEPOLIA_RPC_URL")
echo "status.state:          0x${ST:2:64}   (expect ...0000 = ACTIVE)"
echo "status.activeSwapHash: 0x${ST:66:64}"
echo "   expect:             $SWAP_HASH"
echo "status.activeTripHash: 0x${ST:130:64}"
echo "   expect:             $TRIP_HASH"
echo "status.pendingSwapHash: 0x${ST:194:64}   (expect zero)"
echo "liveSwapHash: $(cast call $HOOK 'liveSwapHash()(bytes32)' --rpc-url "$SEPOLIA_RPC_URL")"
echo "   expect:     $SWAP_HASH"
grep -n hookGALA deployments/11155111.json
```

**STOP if:**
- the code size is 0;
- the mode is not 0;
- the specHash is not `$SPEC_HASH`;
- the state is not 0;
- the active swap hash is not `$SWAP_HASH`, or the active trip hash is not `$TRIP_HASH`;
- the pending swap hash is not zero;
- `liveSwapHash` is not `$SWAP_HASH`;
- `hookGALA` is missing or differs from `$HOOK`.

---

## F1–F6: twin pools (hookless and protected, six transactions)

Run only if every check after E3 passed.

```
cd /Users/janshafin/Desktop/bw-managed/contracts
forge script script/CreateTwinPools.s.sol --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia --sender $D --broadcast --slow 2>&1 | tee $EV/f-twin-pools.txt | tail -60
```

**Expected:**
- Six transactions, all status 1, about 2.26 M gas in total:
  - two approves;
  - initialize and add liquidity for the hookless pool;
  - initialize and add liquidity for the protected pool.
- Fee 3000, tickSpacing 60, the same price and identical liquidity.
- The script prints "the two pools are identical".
- The pool IDs are printed. Note both.

**STOP if:**
- there is any revert. For example, `PoolAlreadyInitialized` means the pools exist already, so do not re-run;
- a transaction has status 0;
- "the two pools are identical" is missing.

A partial run is possible. If it stops halfway, do not re-run blindly. Check which transactions mined first; `AFTER_PROTECTED` exists in the script for re-run cases.

### Checks after F (read-only)

```
echo "token balance left: $(cast call $TOKEN 'balanceOf(address)(uint256)' $D --rpc-url "$SEPOLIA_RPC_URL")   (expect below 430000e18: liquidity went in)"
ST=$(cast call $HOOK 'status()' --rpc-url "$SEPOLIA_RPC_URL")
echo "status.state: 0x${ST:2:64}   (expect ...0000 = ACTIVE)"
echo "liveSwapHash: $(cast call $HOOK 'liveSwapHash()(bytes32)' --rpc-url "$SEPOLIA_RPC_URL")   (expect $SWAP_HASH)"
echo "nonce: $(cast nonce $D --rpc-url "$SEPOLIA_RPC_URL")  pending: $(cast nonce $D --block pending --rpc-url "$SEPOLIA_RPC_URL")"
```

**STOP if:**
- the state is not ACTIVE;
- `liveSwapHash` changed;
- the latest and pending nonces differ.

---

## G3: approve the swap router (signs one transaction)

```
MAX=$(cast max-uint)                                                                   # offline
cast send $TOKEN "approve(address,uint256)" $POOL_SWAP_TEST $MAX --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
echo "allowance: $(cast call $TOKEN 'allowance(address,address)(uint256)' $D $POOL_SWAP_TEST --rpc-url "$SEPOLIA_RPC_URL")"
echo "   expect: $MAX"
```

**Expected:** status 1, about 128,535 gas, and the allowance equals the max uint.

**STOP if:** the status is not 1, or the allowance is not the max uint.

---

## After G3

Setup is done. Do **not** start H (the announced change) or I (the unannounced change) outside the recording.

Keep for the evidence README:
- every transaction hash;
- the tee files `gate2-deployhook-simulation.txt`, `e3-deploy-hook.txt` and `f-twin-pools.txt`, after the RPC-URL grep check;
- the output of each check block.
