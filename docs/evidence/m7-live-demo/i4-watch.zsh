# i4-watch.zsh: read-only. After Jan restarts the keeper (start-keeper.zsh), waits up to 180 s (wall clock) for the
# keeper banner, its quarantine poke and chain state 2 with a NEW quarantinedAt. Needs J0, C0 (log line counts taken
# before the restart) and QA0 (the old quarantinedAt).
local t0=$(date +%s) r s Q n jn cn mined="" printedJ=$J0 printedC=$C0
while :; do
  cn=$(wc -l < "$PWD/$EV/HI-keeper-console.txt"); (( cn > printedC )) && { sed -n "$((printedC+1)),${cn}p" "$PWD/$EV/HI-keeper-console.txt" | sed 's/^/console: /'; printedC=$cn; }
  jn=$(wc -l < "$PWD/$EV/HI-keeper.jsonl"); (( jn > printedJ )) && { sed -n "$((printedJ+1)),${jn}p" "$PWD/$EV/HI-keeper.jsonl" | grep -v '"reason":"in sync"'; printedJ=$jn; }
  mined=$(sed -n "$((J0+1)),\$p" "$PWD/$EV/HI-keeper.jsonl" | grep 'quarantine' | grep '"txHash":"0x' | head -1)
  if r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null); then
    s=$(( 16#${r:2:64} )); Q=$(( 16#${r:450:64} ))
    if [ $s = 2 ] && (( Q > QA0 )) && [ -n "$mined" ]; then
      print -r -- "I4 RESULT: QUARANTINED, quarantinedAt QA = $Q, EXIT_ONLY possible from QA+900 = $((Q+900)); stop the keeper by QA+600 = $((Q+600))"
      print -r -- "keeper line: $mined"; return 0
    fi
  fi
  (( $(date +%s) - t0 > 180 )) && { print -r -- "I4 TIMEOUT: 180 s without state 2 + a mined keeper quarantine (state ${s:-?}, quarantinedAt ${Q:-?}); stop and report"; return 1; }
  sleep 3
done
