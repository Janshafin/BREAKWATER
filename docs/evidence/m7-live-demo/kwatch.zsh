# kwatch.zsh: read-only watcher of the keeper's own logs (HI-keeper.jsonl, HI-keeper-console.txt). Source after demo-env.zsh.
#   kwatch <extended-regex> <deadline unix time>
# Prints every new keeper line except "in sync". Returns 0 when a new jsonl line matches the regex AND carries a txHash
# (a mined tx), 2 on a "tick failed"/"blocked" line, 1 when the chain time reaches the deadline.
kwatch() {
  local pat=$1 dl=$2 j="$PWD/$EV/HI-keeper.jsonl" c="$PWD/$EV/HI-keeper-console.txt" sj sc nj nc new t
  sj=$(wc -l < "$j"); sc=$(wc -l < "$c")
  print -r -- "kwatch: waiting for /$pat/ with a txHash, deadline $dl"
  while :; do
    nj=$(wc -l < "$j"); nc=$(wc -l < "$c")
    if (( nc > sc )); then sed -n "$((sc+1)),${nc}p" "$c" | sed 's/^/console: /'; sc=$nc; fi
    if (( nj > sj )); then
      new=$(sed -n "$((sj+1)),${nj}p" "$j"); sj=$nj
      print -r -- "$new" | grep -v '"reason":"in sync"'
      print -r -- "$new" | grep -qE 'tick failed|"action":"blocked"|blocked' && { print -r -- "kwatch: keeper reported a failure"; return 2; }
      print -r -- "$new" | grep -E "$pat" | grep -q '"txHash":"0x' && { print -r -- "kwatch: matched (mined)"; return 0; }
    fi
    t=$(now) || t=0
    (( t >= dl )) && { print -r -- "kwatch: deadline $dl reached at chain time $t without a match"; return 1; }
    sleep 4
  done
}

# stopkeeper: Ctrl-C equivalent for the keeper. Exactly one `npm run keeper` process must match; SIGINT goes to it
# (npm forwards it to tsx/node, tested on a dry-run instance). Prints the PID and the script name only.
stopkeeper() {
  local pids i
  pids=( $(pgrep -f 'npm run keeper') )
  (( ${#pids} == 1 )) || { print -r -- "stopkeeper: ${#pids} matching processes, expected exactly 1; nothing signalled"; return 1; }
  print -r -- "stopkeeper: PID ${pids[1]}  script: keeper (npm run keeper)  -> SIGINT"
  kill -INT ${pids[1]}
  for i in {1..15}; do
    if ! kill -0 ${pids[1]} 2>/dev/null; then
      sleep 1
      print -r -- "stopkeeper: PID ${pids[1]} exited; npm-run-keeper processes now $(pgrep -f 'npm run keeper' | wc -l | tr -d ' '), live keeper node processes $(pgrep -f -- '--yes-live --log' | wc -l | tr -d ' ')"
      return 0
    fi
    sleep 1
  done
  print -r -- "stopkeeper: PID ${pids[1]} still running after 15 s"; return 1
}

# newkeeperlines <from-line>: keeper jsonl lines after line N, without "in sync".
newkeeperlines() { sed -n "$(( $1 + 1 )),\$p" "$PWD/$EV/HI-keeper.jsonl" | grep -v '"reason":"in sync"'; }

# decrev <text>: finds hook revert data in cast output and decodes it. WrappedError (v4 PoolManager) is unwrapped to the
# hook's own error. Prints "REVERT <name> <args>". Selectors (cast sig, IBreakwaterHook.sol): ControlDrift 0x373f8580,
# PoolQuarantined 0xb671a4a6, PromotionRequired 0x1bea026f; WrappedError 0x90bfb865.
decrev() {
  local d inner sel args
  d=$(print -r -- "$1" | grep -oE '0x(90bfb865|373f8580|b671a4a6|1bea026f)[0-9a-fA-F]*' | head -1)
  [ -n "$d" ] || { print -r -- "REVERT <no known selector in output>"; return 1; }
  if [ "${d:0:10}" = 0x90bfb865 ]; then
    args=$(cast abi-decode --input "f(address,bytes4,bytes,bytes)" "0x${d:10}" 2>/dev/null) || { print -r -- "REVERT WrappedError <undecodable>"; return 1; }
    print -r -- "WrappedError(target, selector, reason, details) = $(print -r -- "$args" | tr '\n' ' ')"
    inner=$(print -r -- "$args" | sed -n 3p)
  else inner=$d; fi
  sel=${inner:0:10}
  case $sel in
    0x373f8580) print -r -- "REVERT ControlDrift(field, expected, live) = $(cast abi-decode --input 'f(uint8,bytes32,bytes32)' 0x${inner:10} | tr '\n' ' ')" ;;
    0xb671a4a6) print -r -- "REVERT PoolQuarantined()" ;;
    0x1bea026f) print -r -- "REVERT PromotionRequired()" ;;
    *)          print -r -- "REVERT unknown inner selector $sel" ;;
  esac
}
