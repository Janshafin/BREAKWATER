#!/usr/bin/env bash
# M1 verification: runs every gate in order and prints a summary.
# Side effects: build outputs only. The reproducibility gate regenerates vectors.json and the generated
# schemas/examples/*/fields.*.json IN PLACE, compares them byte for byte with backups taken first, and always
# restores the backups (trap), so the tree ends exactly as it started.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
declare -a RESULTS=()
gate() { # name, command...
  local name="$1"; shift
  echo; echo "=== GATE: $name"; echo "\$ $*"
  if "$@"; then RESULTS+=("PASS  $name"); else RESULTS+=("FAIL  $name"); fi
}

gate "deps: digests match contracts/deps.lock" scripts/vendor-deps.sh
gate "secrets: check-secrets.sh --self-test"  scripts/check-secrets.sh --self-test
gate "secrets: check-secrets.sh"              scripts/check-secrets.sh
gate "forge fmt --check (src, test/m1)"       bash -c 'cd contracts && forge fmt --check src test/m1'
gate "forge build (default)"                  bash -c 'cd contracts && forge build'
gate "forge test (M1 gate, test/m1)"          bash -c 'cd contracts && forge test -vv'
gate "ts typecheck"                           bash -c 'cd packages/fingerprint && npm run -s typecheck'
gate "ts vitest"                              bash -c 'cd packages/fingerprint && npm test --silent'
gate "vectors + generated examples reproducible" bash -c '
  set -e; P=packages/fingerprint; tmp="$(mktemp -d)"
  cp "$P/vectors.json" "$tmp/vectors.json"; cp -R "$P/schemas/examples" "$tmp/examples"
  trap "cp \"$tmp/vectors.json\" $P/vectors.json; rm -rf $P/schemas/examples; cp -R \"$tmp/examples\" $P/schemas/examples" EXIT
  (cd "$P" && npm run -s gen:vectors >/dev/null)
  shasum -a 256 "$tmp/vectors.json" "$P/vectors.json"
  cmp "$tmp/vectors.json" "$P/vectors.json" && diff -r "$tmp/examples" "$P/schemas/examples" && echo "byte-identical"'
gate "cast cross-check (independent encoder)" bash -c 'cd packages/fingerprint && npm run -s check:cast'

echo; echo "=== INFO: tests-first pending suite (EXPECTED to fail until M3/M4; not a gate)"
(cd contracts && FOUNDRY_PROFILE=pending forge test 2>&1 | grep -E "^Ran [0-9]+ test suites|tests passed|failed" | tail -3) || true

echo; echo "=== SUMMARY"; printf '%s\n' "${RESULTS[@]}"
for r in "${RESULTS[@]}"; do [[ "$r" == FAIL* ]] && exit 1; done
exit 0
