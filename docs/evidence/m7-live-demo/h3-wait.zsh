# h3-wait.zsh: H3 helper for the middle (clock) window. Runs `clock` every 5 s and stops by itself on SEND NOW
# (bell + banner), on DO NOT SEND, on "X is granted", on an RPC error, or when the state is not PENDING.
# Read-only: it sends nothing. Ctrl-C stops it at any time. Source demo-env.zsh first.
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/h3-wait.zsh"
typeset -f clock >/dev/null || { echo "h3-wait: source demo-env.zsh first"; return 1; }
local o last
while :; do
  o=$(clock)
  last=${o##*$'\n'}
  print -r -- "$(date +%H:%M:%S)  $last"
  case "$o" in
    *"SEND NOW"*)          print "\a"; print -r -- ">>> SEND NOW: press Enter on grantRole(X) in the bottom-right window"; print -r -- "$o"; break ;;
    *"DO NOT SEND"*)       print -r -- ">>> DO NOT SEND: past the cutoff. Abort path A1."; print -r -- "$o"; break ;;
    *"X is granted"*)      print -r -- ">>> X is granted: watch the keeper (top-left) for the promote poke"; print -r -- "$o"; break ;;
    *"RPC error"*)         print -r -- ">>> clock RPC error: run clock by hand"; break ;;
    *"state 1 "*)          ;;
    *)                     print -r -- ">>> state is not PENDING:"; print -r -- "$o"; break ;;
  esac
  sleep 5
done
