# hr-run.zsh: the H redo (announced grant of Y via M3), run by Claude Code in one call. Needs demo-env, redo-env,
# kwatch.zsh and the signer array $SIGN. Every decision after the grant loop is read from the chain, not from log text.
(( ${#SIGN} )) || { echo "hr-run: \$SIGN not set; nothing sent"; return 1; }
local r s A P F L n lv role ens0 j0 ok=0
w(){ r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL") || return 1; s=$(( 16#${r:2:64} )); A=0x${r:66:64}; P=0x${r:194:64}; F=$(( 16#${r:322:64} )); L=$(( 16#${r:386:64} )); n=$(now); lv=$(live); }
w || { echo "hr-run: RPC error; nothing sent"; return 1; }
role=$(cast call $TOKEN "hasRole(bytes32,address)(bool)" $MR $Y --rpc-url "$SEPOLIA_RPC_URL")
[ "$(ens)" = "$(cast abi-encode 'f(string)' "$M2")" ] && ens0=M2 || ens0=other
print -r -- "pre: state $s active ${A:0:10} pending ${P:0:10} live ${lv:0:10} ENS $ens0 hasRole(Y) $role keepers $(pgrep -f 'npm run keeper' | wc -l | tr -d ' ') now $n"
[ $s = 0 ] && [ $A = $S2 ] && [ $lv = $S2 ] && [ $P = 0x$(printf '%064x' 0) ] && [ $ens0 = M2 ] && [ $role = false ] && (( $(pgrep -f 'npm run keeper' | wc -l) == 1 )) \
  || { echo "hr-run: precondition failed; nothing sent"; return 1; }
j0=$(wc -l < "$PWD/$EV/HI-keeper.jsonl")

print -r -- "ACTION setText(breakwater.manifest = M3) -> resolver $RES (no F yet; now $n)"
cast send $RES "setText(bytes,string,string)" $DNS breakwater.manifest "$M3" $SIGN --rpc-url "$SEPOLIA_RPC_URL" || { echo "hr-run: setText(M3) failed"; return 1; }
[ "$(ens)" = "$(cast abi-encode 'f(string)' "$M3")" ] && echo "ENS = M3" || { echo "hr-run: ENS is not M3 after setText; stop"; return 1; }

source docs/evidence/m7-live-demo/h3-grant-y.zsh
print -r -- "--- keeper lines since setText:"; newkeeperlines $j0

w; role=$(cast call $TOKEN "hasRole(bytes32,address)(bool)" $MR $Y --rpc-url "$SEPOLIA_RPC_URL")
print -r -- "after grant loop: state $s pending ${P:0:10} live ${lv:0:10} hasRole(Y) $role F $F now $n now-F $((n-F))"
if [ "$role" = true ]; then
  print -r -- "promote watch: success = state 0 with active == S3; A2 at chain time >= F+270 = $((F+270)) (promote deadline F+300 = $((F+300)))"
  while :; do
    w || { sleep 4; continue; }
    if [ $s = 0 ] && [ $A = $S3 ]; then print -r -- "PROMOTED: state 0, active S3 at now $n (now-F $((n-F)))"; ok=1; break; fi
    if [ $s = 2 ]; then print -r -- "QUARANTINED during H-R at now $n: H lost. Stop and report."; break; fi
    if (( n >= F + 270 )); then
      print -r -- "A2-M3: no promotion with $((F+300-n)) s left. Stopping the keeper first."
      stopkeeper
      w
      if [ $s = 1 ] && [ $lv = $P ] && [ $P = $S3 ]; then
        print -r -- "ACTION revokeRole(MINTER_ROLE, Y) -> token, now-F = $((n-F))"
        cast send $TOKEN "revokeRole(bytes32,address)" $MR $Y $SIGN --rpc-url "$SEPOLIA_RPC_URL"
      else
        print -r -- "A2-M3: NOT revoking: state $s live ${lv:0:10} pending ${P:0:10} (promoted or quarantined meanwhile)"
      fi
      break
    fi
    sleep 4
  done
else
  if [ $s = 1 ] && [ $P = $S3 ]; then
    print -r -- "A1-M3: no grant went out. ACTION setText(breakwater.manifest = M2) -> resolver, now-F = $((n-F))"
    cast send $RES "setText(bytes,string,string)" $DNS breakwater.manifest "$M2" $SIGN --rpc-url "$SEPOLIA_RPC_URL"
    kwatch 'cancel' $(( $(now) + 90 ))
  else
    print -r -- "no grant, and the hook is not PENDING with S3 (state $s pending ${P:0:10}): stop and report"
  fi
fi
print -r -- "--- keeper lines since setText:"; newkeeperlines $j0
print -r -- "--- final:"; st; live
[ "$(ens)" = "$(cast abi-encode 'f(string)' "$M3")" ] && echo "ENS = M3" || echo "ENS is not M3"
[ $ok = 1 ] && echo "H-R RESULT: PROMOTED" || echo "H-R RESULT: NOT PROMOTED"
