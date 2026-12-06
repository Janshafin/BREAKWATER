# p0-checks.zsh: the pre-flight checks from RUNBOOK.md rev 2, verbatim. Read-only. Source demo-env.zsh first, in the same window.
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/p0-checks.zsh"
[ -n "$HOOK" ] && typeset -f clock >/dev/null || { echo "p0-checks: source demo-env.zsh first; nothing ran"; return 1; }
cast chain-id --rpc-url "$SEPOLIA_RPC_URL"   # expect 11155111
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
