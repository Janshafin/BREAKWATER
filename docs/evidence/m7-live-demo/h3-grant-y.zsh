# h3-grant-y.zsh: H-redo grant, run by Claude Code (rules from Jan, 2026-12-06). Source after demo-env.zsh and
# redo-env.zsh, with the signer options in the array $SIGN (set by the caller; this file names no key and no password).
# It runs the h3-wait-y loop. Where that loop would print SEND NOW, it re-reads the chain and sends
# grantRole(MINTER_ROLE, Y) ONLY if every gate holds:
#   G1 state == 1 (PENDING)                 G2 pending swap hash == S3 (manifest M3)
#   G3 live == active (Y not granted yet)   G4 hasRole(MINTER_ROLE, Y) == false
#   G5 80 <= now - F <= 168, with now = latest block timestamp and F = pendingFirstSeen
# Otherwise it sends nothing and prints the failed gate. It never sends more than once per run.
typeset -f clock >/dev/null && [ -n "$S3" ] && [ -n "$M3" ] || { echo "h3-grant-y: source demo-env.zsh and redo-env.zsh first; nothing sent"; return 1; }
(( ${#SIGN} )) || { echo "h3-grant-y: \$SIGN (signer options) is not set; nothing sent"; return 1; }
local o last r P seen1=0 waited=0 s A F n d lv role
while :; do
  r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null) || { print -r -- ">>> RPC error; nothing sent"; break; }
  P=0x${r:194:64}
  o=$(clock) || { print -r -- ">>> clock RPC error; nothing sent"; break; }
  o=$(print -r -- "$o" | grep -v '^quarantinedAt')   # stale after the reopen at 1796549604: only meaningful in state 2
  o=${o//'grantRole(X)'/'grantRole(Y)'}; o=${o//'X is granted'/'Y is granted'}
  last=${o##*$'\n'}
  print -r -- "$(date +%H:%M:%S)  $last"
  case "$o" in
    *"state 1 "*)
      seen1=1
      [ "$P" = "$S3" ] || { print -r -- ">>> STOP: pending is $P, not S3 (M3); nothing sent"; print -r -- "$o"; break; }
      case "$o" in
        *"SEND NOW"*)
          # Re-read everything the gates need, now, from the chain.
          r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null) || { print -r -- ">>> gate re-read failed (RPC); nothing sent"; break; }
          s=$(( 16#${r:2:64} )); A=0x${r:66:64}; P=0x${r:194:64}; F=$(( 16#${r:322:64} ))
          n=$(now) || { print -r -- ">>> gate re-read failed (time); nothing sent"; break; }
          lv=$(live) || { print -r -- ">>> gate re-read failed (live); nothing sent"; break; }
          role=$(cast call $TOKEN "hasRole(bytes32,address)(bool)" $MR $Y --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null) || { print -r -- ">>> gate re-read failed (hasRole); nothing sent"; break; }
          d=$(( n - F ))
          print -r -- "gates: state $s, pending ${P:0:10}…, live ${lv:0:10}…, active ${A:0:10}…, hasRole(Y) $role, now $n, F $F, now-F $d"
          [ "$s" = 1 ]        || { print -r -- ">>> G1 failed: state $s is not 1; nothing sent"; break; }
          [ "$P" = "$S3" ]    || { print -r -- ">>> G2 failed: pending is not S3; nothing sent"; break; }
          [ "$lv" = "$A" ]    || { print -r -- ">>> G3 failed: live != active (already changed?); nothing sent"; break; }
          [ "$role" = false ] || { print -r -- ">>> G4 failed: Y already has MINTER_ROLE; nothing sent"; break; }
          (( d >= 80 && d <= 168 )) || { print -r -- ">>> G5 failed: now-F = $d is outside [80, 168]; nothing sent"; break; }
          print -r -- "ACTION grantRole(MINTER_ROLE, Y=$Y) -> token $TOKEN, now-F = $d s (F $F, now $n)"
          cast send $TOKEN "grantRole(bytes32,address)" $MR $Y $SIGN --rpc-url "$SEPOLIA_RPC_URL"
          print -r -- ">>> grant sent (exit $?). Now watch the keeper for the promote poke by F+300 = $((F+300))."
          break ;;
        *"DO NOT SEND"*)  print -r -- ">>> DO NOT SEND: past the cutoff; nothing sent. Abort A1-M3."; print -r -- "$o"; break ;;
        *"Y is granted"*) print -r -- ">>> live == pending already; nothing sent"; print -r -- "$o"; break ;;
      esac ;;
    *"state 0 "*)
      if [ $seen1 = 1 ]; then print -r -- ">>> state is back to 0; nothing sent"; print -r -- "$o"; break; fi
      waited=$((waited+5))
      [ $waited -le 60 ] || { print -r -- ">>> no keeper D7 poke within 60 s; nothing sent"; break; }
      print -r -- "          waiting for the keeper's D7 poke (${waited} s)" ;;
    *) print -r -- ">>> state is not ACTIVE/PENDING; nothing sent"; print -r -- "$o"; break ;;
  esac
  sleep 5
done
