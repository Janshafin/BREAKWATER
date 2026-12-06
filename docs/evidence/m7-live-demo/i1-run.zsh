# i1-run.zsh: step I part 1 (I0 swap after promotion, I1 stop keeper, I2 unannounced grant of Z, I3a/I3b swap reverts).
(( ${#SIGN} )) || { echo "i1-run: \$SIGN not set; nothing sent"; return 1; }
local r s A P n lv out rc rb
w(){ r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL") || return 1; s=$(( 16#${r:2:64} )); A=0x${r:66:64}; P=0x${r:194:64}; n=$(now); lv=$(live); }
w || { echo "i1-run: RPC error; nothing sent"; return 1; }
print -r -- "pre: state $s active ${A:0:10} live ${lv:0:10} hasRole(Z) $(cast call $TOKEN 'hasRole(bytes32,address)(bool)' $MR $Z --rpc-url "$SEPOLIA_RPC_URL") keepers $(pgrep -f 'npm run keeper' | wc -l | tr -d ' ') now $n"
[ $s = 0 ] && [ $A = $S3 ] && [ $lv = $S3 ] && [ "$(cast call $TOKEN 'hasRole(bytes32,address)(bool)' $MR $Z --rpc-url "$SEPOLIA_RPC_URL")" = false ] || { echo "i1-run: precondition failed; nothing sent"; return 1; }

print -r -- "== I0: protected swap after the announced promotion (simulate, then send)"
cast call $PST "$SWAP" --from $D --rpc-url "$SEPOLIA_RPC_URL" || { echo "i1-run: I0 simulation reverted; stop"; return 1; }
print -r -- "ACTION swap 1 token -> mUSD on the protected pool via PoolSwapTest $PST (state 0, active S3; now $n)"
cast send $PST "$SWAP" $SIGN --rpc-url "$SEPOLIA_RPC_URL" || { echo "i1-run: I0 send failed; stop"; return 1; }

print -r -- "== I1: stop the keeper"
stopkeeper || { echo "i1-run: keeper not stopped; stop before I2"; return 1; }

print -r -- "== I2: unannounced grant of Z (ENS still names M3 = active S3)"
w; print -r -- "ACTION grantRole(MINTER_ROLE, Z=$Z) -> token $TOKEN (unannounced; state $s, active ${A:0:10}, now $n)"
cast send $TOKEN "grantRole(bytes32,address)" $MR $Z $SIGN --rpc-url "$SEPOLIA_RPC_URL" || { echo "i1-run: I2 send failed; stop"; return 1; }
w; print -r -- "after I2: state $s active ${A:0:10} live $lv (S4 expected ${S4:0:10})"
[ $lv = $S4 ] && [ $s = 0 ] && [ $A = $S3 ] || { echo "i1-run: unexpected state after I2; stop"; return 1; }

print -r -- "== I3a: eth_call of the protected swap (expect ControlDrift field 2)"
out=$(cast call $PST "$SWAP" --from $D --rpc-url "$SEPOLIA_RPC_URL" 2>&1); rc=$?
print -r -- "$out" | cut -c1-400; print -r -- "[cast call exit $rc]"; decrev "$out"
print -r -- "== I3b: the same swap mined with --gas-limit 1000000 (expect status 0)"
w; print -r -- "ACTION swap on the protected pool, gas limit 1000000, expected to revert on-chain (state $s, live S4 != active S3, now $n)"
out=$(cast send $PST "$SWAP" --gas-limit 1000000 $SIGN --rpc-url "$SEPOLIA_RPC_URL" 2>&1); print -r -- "$out" | grep -E "^(blockNumber|status|transactionHash|gasUsed)"
rb=$(print -r -- "$out" | awk '/^blockNumber/{print $2}')
[ -n "$rb" ] && { print -r -- "eth_call replay of the same swap at block $((rb-1)) (state just before the mined tx):"; out=$(cast call $PST "$SWAP" --from $D --block $((rb-1)) --rpc-url "$SEPOLIA_RPC_URL" 2>&1); decrev "$out"; }
w; print -r -- "after I3: state $s (expect 0: nobody poked) active ${A:0:10} live ${lv:0:10} now $n"
