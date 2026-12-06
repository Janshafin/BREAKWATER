# start-lp.zsh: the LP agent start command from RUNBOOK.md rev 2 ("Start the agents", W-L), with guards first.
# LP window only. Source demo-env.zsh first. LP_PK must already be set in this window (never printed here).
# No --exit-on-pending. Runs in a subshell, so this window's directory stays the bw-agents root. No keys or RPC URL here.
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/start-lp.zsh"
[ -n "$HOOK" ] && [ -n "$EV" ] || { echo "start-lp: source demo-env.zsh first; nothing started"; return 1; }
[ "$PWD" = "/Users/janshafin/Desktop/untitled folder/bw-agents" ] || { echo "start-lp: not in the bw-agents root; source demo-env.zsh again; nothing started"; return 1; }
[ -z "$KEEPER_PK" ] || { echo "start-lp: KEEPER_PK is set in this window (one key per window); nothing started"; return 1; }
[ ${#LP_PK} -eq 66 ] || { echo "start-lp: LP_PK length is ${#LP_PK}, not 66; nothing started"; return 1; }
[ "$(cast chain-id --rpc-url "$SEPOLIA_RPC_URL")" = 11155111 ] || { echo "start-lp: chain id is not 11155111 (or RPC error); nothing started"; return 1; }
echo "start-lp: checks passed (one key, length 66, chain 11155111); starting the LP agent LIVE, position 42992"
( cd packages/lp-exit-agent && npm run -s agent -- --config config/sepolia-managed.json --token-id 42992 --rpc "$SEPOLIA_RPC_URL" --interval 3000 --yes-live \
  2>&1 | tee -a "../../$EV/HI-lp-agent.txt" )
