#!/usr/bin/env bash
# M2 gates: run every M2a gate and the M2b DRY RUNS. Spike/gate code only (see gates/README.md and docs/gates.md).
#
#   gates/run-gates.sh             # everything (needs network for the read-only Sepolia fork parts)
#   gates/run-gates.sh --offline   # skip G2-LIVE and the G1 dry run (both fork Sepolia read-only)
#
# Never broadcasts a transaction, never reads a key or an environment variable, never runs anything --live.
# anvil is always started with its output discarded (its banner prints dev keys).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OFFLINE=0
[[ "${1:-}" == "--offline" ]] && OFFLINE=1

declare -a NAMES=() RESULTS=()
record() { NAMES+=("$1"); RESULTS+=("$2"); }
run() { # $1 = label, rest = command; PASS iff exit 0
  local label="$1"; shift
  echo "=== $label"
  if "$@"; then record "$label" PASS; else record "$label" FAIL; fi
}
expect_fail() { # $1 = label, $2 = exact assertion text that must appear, rest = command
  # The recorded honest FAIL must fail FOR THE RECORDED REASON (a compile error or another failure does not count).
  local label="$1" needle="$2"; shift 2
  echo "=== $label (expected FAIL, recorded in docs/gates.md; must contain: $needle)"
  local out rc
  out="$("$@" 2>&1)"; rc=$?
  echo "$out"
  if [[ $rc -eq 0 ]]; then record "$label" "UNEXPECTED-PASS (update docs/gates.md)"
  elif grep -qF -- "$needle" <<<"$out"; then record "$label" "FAIL-AS-RECORDED"
  else record "$label" "FAIL-FOR-ANOTHER-REASON (investigate)"; fi
}

cd "$ROOT/gates/g2" || exit 1
run "G2-MOCK  forge (bounded call, reader, fuzz, invariant)" forge test --no-match-path 'test/fork/*'
if [[ $OFFLINE == 0 ]]; then
  run "G2-LIVE  read-only Sepolia fork" forge test --match-path 'test/fork/*'
fi

cd "$ROOT/gates/g3g7" || exit 1
run "G3       HookMiner (3- and 4-flag sets)" forge test --match-contract G3HookMinerTest
run "G7       gas: NOOP, afterSwap, MVP, TA without F3/F9" forge test --match-contract G7GasTest --no-match-test test_G7_taFull_within135k
# The needle pins the EXACT measured figure on purpose (review J-6): a loosened needle hid the +32 gas drift from
# the S-4 fix (2026-12-03 18:4xZ, outside the sessions). Any change to the figure must be re-recorded in docs/gates.md.
# 140651 -> 140881 (+230): the P13 total-cap check and the F4 U2 read moved into _f4U2() (docs/evidence/g7/g7-cap-u0.log).
# 140881 -> 141157 (+276): P22 empty-return check on every strict G7Read.call (docs/evidence/p21-p22/g7-strict-read.log).
expect_fail "G7       gas: TA full <= 135k (token not in pool, 1+2 members)" "overhead exceeds the TA target (target NOT tuned): 141157 > 135000" \
  forge test --match-contract G7GasTest --match-test test_G7_taFull_within135k
run "G7R      matrix (3/9/10 members) + asserted MVP_U0 at the cap <= 105k" forge test --match-contract G7GasRevisedTest
run "G7-CAP   role cap 10: 9/10 accepted, 1+9 accepted, 11 refused, grown to 11 fail-closed + LP exit" forge test --match-contract G7RoleCapTest --match-test test_Cap
run "G7-P22   strict read: codeless target is FieldUnreadable" forge test --match-contract G7StrictReadTest
run "G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 11 members" forge test --match-contract G7ReviewerSTest --match-test test_S

cd "$ROOT/gates/g5" || exit 1
run "G5       upgrade path, refusals, Q4, T12 (local EVM)" forge test
PORT_G5=8547
if (echo > "/dev/tcp/127.0.0.1/$PORT_G5") 2>/dev/null; then
  record "G5       on a fresh anvil node" "FAIL (port $PORT_G5 busy; refusing a foreign node)"
else
  anvil --silent --port "$PORT_G5" >/dev/null 2>&1 &
  APID=$!
  for _ in $(seq 1 50); do cast chain-id --rpc-url "http://127.0.0.1:$PORT_G5" >/dev/null 2>&1 && break; sleep 0.2; done
  run "G5       on a fresh anvil node" forge test --fork-url "http://127.0.0.1:$PORT_G5"
  kill "$APID" 2>/dev/null; wait "$APID" 2>/dev/null
fi

cd "$ROOT/gates/g8" || exit 1
run "G8       on-chain fingerprint (forge)" forge test
cd "$ROOT/contracts" || exit 1
run "G8       golden vectors (Solidity)" forge test --match-path test/m1/FingerprintVectors.t.sol
cd "$ROOT/packages/fingerprint" || exit 1
run "G8       golden vectors (TypeScript)" npx vitest run test/vectors.test.ts
run "G8       golden vectors (cast cross-check)" npm run -s check:cast
cd "$ROOT" || exit 1
run "G8       TS vs Solidity end to end (silent anvil)" npx tsx gates/ts/scripts/g8-e2e.ts --port 8548

run "gates/ts typecheck (strict)" npx tsc --noEmit -p gates/ts/tsconfig.json
if [[ $OFFLINE == 0 ]]; then
  run "G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)" npx tsx gates/ts/scripts/g1-dryrun.ts --port 8549
fi
run "G4 DRY RUN (offline, OpenAPI validation)" npx tsx gates/ts/scripts/g4-dryrun.ts

echo
echo "================ M2 gate summary ================"
bad=0
for i in "${!NAMES[@]}"; do
  printf '%-70s %s\n' "${NAMES[$i]}" "${RESULTS[$i]}"
  case "${RESULTS[$i]}" in PASS|FAIL-AS-RECORDED) ;; *) bad=1 ;; esac
done
echo "G1 live / G4 live: BLOCKED (need \"APPROVE M2b\"). G6: NOT RUN (out of scope)."
[[ $OFFLINE == 1 ]] && echo "OFFLINE: G2-LIVE and the G1 dry run were skipped."
exit $bad
