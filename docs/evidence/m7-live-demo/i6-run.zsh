# i6-run.zsh: I6a (protected swap while QUARANTINED: eth_call + mined, expect PoolQuarantined, status 0), I6b (same trade
# on the hookless twin, expect status 1), then stop the keeper (by QA+600). QA must be set by the caller.
(( ${#SIGN} )) || { echo "i6-run: \$SIGN not set; nothing sent"; return 1; }
local r s Q n out rb
w(){ r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL") || return 1; s=$(( 16#${r:2:64} )); Q=$(( 16#${r:450:64} )); n=$(now); }
w || { echo "i6-run: RPC error; nothing sent"; return 1; }
print -r -- "pre: state $s quarantinedAt $Q (QA $QA) now $n now-QA $((n-QA))"
[ $s = 2 ] && [ $Q = $QA ] && (( n - QA < 600 )) || { echo "i6-run: precondition failed; nothing sent"; stopkeeper; return 1; }
print -r -- "== I6a: eth_call of the protected swap (expect PoolQuarantined)"
out=$(cast call $PST "$SWAP" --from $D --rpc-url "$SEPOLIA_RPC_URL" 2>&1); print -r -- "$out" | head -1 | cut -c1-300; decrev "$out"
w; print -r -- "ACTION swap on the protected pool, gas limit 1000000, expected to revert on-chain (state $s, now-QA $((n-QA)))"
out=$(cast send $PST "$SWAP" --gas-limit 1000000 $SIGN --rpc-url "$SEPOLIA_RPC_URL" 2>&1); print -r -- "$out" | grep -E "^(blockNumber|status|transactionHash|gasUsed)"
rb=$(print -r -- "$out" | awk '/^blockNumber/{print $2}')
[ -n "$rb" ] && { print -r -- "eth_call replay at block $((rb-1)):"; out=$(cast call $PST "$SWAP" --from $D --block $((rb-1)) --rpc-url "$SEPOLIA_RPC_URL" 2>&1); decrev "$out"; }
print -r -- "== I6b: the same trade on the hookless twin pool (hooks = 0)"
w; print -r -- "ACTION swap 1 token -> mUSD on the hookless twin via PoolSwapTest (protected pool quarantined, now-QA $((n-QA)))"
cast call $PST "$SWAP0" --from $D --rpc-url "$SEPOLIA_RPC_URL"
out=$(cast send $PST "$SWAP0" $SIGN --rpc-url "$SEPOLIA_RPC_URL" 2>&1); print -r -- "$out" | grep -E "^(blockNumber|status|transactionHash|gasUsed)"
print -r -- "== stop the keeper (by QA+600 = $((QA+600)))"
w; print -r -- "now $n, now-QA $((n-QA))"
stopkeeper
w; print -r -- "after: state $s quarantinedAt $Q now $n now-QA $((n-QA)); EXIT_ONLY possible from $((QA+900))"
