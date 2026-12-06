# start-keeper.zsh: the keeper start command from RUNBOOK.md rev 2 ("Start the agents", W-K), with guards first.
# Keeper window only. Source demo-env.zsh first. KEEPER_PK must already be set in this window (never printed here).
# Also used for I4 (restart). No keys or RPC URL in this file.
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/start-keeper.zsh"
[ -n "$HOOK" ] && [ -n "$EV" ] || { echo "start-keeper: source demo-env.zsh first; nothing started"; return 1; }
[ "$PWD" = "/Users/janshafin/Desktop/untitled folder/bw-agents" ] || { echo "start-keeper: not in the bw-agents root; source demo-env.zsh again; nothing started"; return 1; }
[ -z "$LP_PK" ] || { echo "start-keeper: LP_PK is set in this window (one key per window); nothing started"; return 1; }
[ ${#KEEPER_PK} -eq 66 ] || { echo "start-keeper: KEEPER_PK length is ${#KEEPER_PK}, not 66; nothing started"; return 1; }
[ "$(cast chain-id --rpc-url "$SEPOLIA_RPC_URL")" = 11155111 ] || { echo "start-keeper: chain id is not 11155111 (or RPC error); nothing started"; return 1; }
echo "start-keeper: checks passed (one key, length 66, chain 11155111); starting the keeper LIVE"
npm run -s keeper -w @breakwater/keeper -- --hook $HOOK --spec "$PWD/contracts/config/gala-managed-sepolia.json" \
  --rpc "$SEPOLIA_RPC_URL" --interval 3000 --yes-live --log "$PWD/$EV/HI-keeper.jsonl" 2>&1 | tee -a "$EV/HI-keeper-console.txt"
