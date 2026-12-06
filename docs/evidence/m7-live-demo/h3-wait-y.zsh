# h3-wait-y.zsh: H-redo helper for the middle window. Read-only: it sends nothing. Ctrl-C stops it.
# Start it right after setText(M3) is mined. It waits up to 60 s for the keeper's D7 poke (state 0 -> 1), then runs
# `clock` every 5 s. It says SEND NOW only while the state is PENDING AND the pending hash is exactly S3 (manifest M3).
# Stops on: SEND NOW (bell), DO NOT SEND, "granted", a pending hash other than S3, no D7 within 60 s, an RPC error.
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/h3-wait-y.zsh"
typeset -f clock >/dev/null && [ -n "$S3" ] && [ -n "$M3" ] || { echo "h3-wait-y: source demo-env.zsh and redo-env.zsh first"; return 1; }
local o last r P seen1=0 waited=0
while :; do
  r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null) || { print -r -- ">>> RPC error: run clock by hand"; break; }
  P=0x${r:194:64}
  o=$(clock) || { print -r -- ">>> clock RPC error: run clock by hand"; break; }
  o=$(print -r -- "$o" | grep -v '^quarantinedAt')   # stale after the reopen at 1796549604: only meaningful in state 2
  o=${o//'grantRole(X)'/'grantRole(Y)'}; o=${o//'X is granted'/'Y is granted'}
  last=${o##*$'\n'}
  print -r -- "$(date +%H:%M:%S)  $last"
  case "$o" in
    *"state 1 "*)
      seen1=1
      [ "$P" = "$S3" ] || { print -r -- ">>> STOP: pending is $P, not S3 (M3). Do NOT grant Y."; print -r -- "$o"; break; }
      case "$o" in
        *"SEND NOW"*)
          print "\a"
          print -r -- ">>> SEND NOW. In the bottom-right window, run this one command now:"
          print -r -- 'cast send $TOKEN "grantRole(bytes32,address)" $MR $Y --account breakwater-sepolia --rpc-url "$SEPOLIA_RPC_URL"'
          print -r -- "$o"; break ;;
        *"DO NOT SEND"*)  print -r -- ">>> DO NOT SEND: past the cutoff. Abort A1 (M2 back in ENS)."; print -r -- "$o"; break ;;
        *"Y is granted"*) print -r -- ">>> Y is granted: watch the keeper (top-left) for the promote poke"; print -r -- "$o"; break ;;
      esac ;;
    *"state 0 "*)
      if [ $seen1 = 1 ]; then print -r -- ">>> state is back to 0 (promoted or cancelled): run st; live"; print -r -- "$o"; break; fi
      waited=$((waited+5))
      [ $waited -le 60 ] || { print -r -- ">>> no keeper D7 poke within 60 s: STOP, tell Claude"; break; }
      print -r -- "          waiting for the keeper's D7 poke (${waited} s)" ;;
    *) print -r -- ">>> state is not ACTIVE/PENDING: STOP"; print -r -- "$o"; break ;;
  esac
  sleep 5
done
