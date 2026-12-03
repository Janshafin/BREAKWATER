#!/usr/bin/env bash
# Secret gate (Plan v3 N7). A safety net, not a guarantee. Fails if project files contain signing material or
# unsafe key handling:
#   --private-key flags; PRIVATE_KEY= assignments; literal values assigned to *_PK / *PRIVATE_KEY / CRON_SECRET /
#   *SECRET_KEY names; mnemonics; keystore JSON ("crypto":); NEXT_PUBLIC_*KEY/PK/SECRET; any .env other than
#   .env.example.
# Scope: every regular file under the repo root EXCEPT exact third-party/build paths (pruned by path, never by a bare
# directory name, so e.g. apps/web/lib/ or contracts/src/lib/ ARE scanned): any node_modules/, .git/,
# contracts/lib/ (vendored deps), contracts/out*/, contracts/cache*/, contracts/broadcast/.
#
# Usage: scripts/check-secrets.sh [ROOT]      (default ROOT = repo root)
#        scripts/check-secrets.sh --self-test  (plants violations in a temp tree and requires every one to be caught)
set -uo pipefail
SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

scan() { # $1 = root; prints findings, returns 1 if any
  local root="$1" fail=0 files
  files="$(cd "$root" && find . \( -name node_modules -o -name .git -o -path ./contracts/lib -o -path './contracts/out*' \
            -o -path './contracts/cache*' -o -path ./contracts/broadcast \) -prune -o -type f -print \
            | grep -v -e '^./scripts/check-secrets.sh$' -e '/package-lock.json$')"
  check() { # $1 description, $2 extended regex (case-sensitive unless $3 == i)
    local hits flags=(-InE)
    [[ "${3:-}" == i ]] && flags=(-InEi)
    hits="$(cd "$root" && printf '%s\n' "$files" | tr '\n' '\0' | xargs -0 grep "${flags[@]}" -e "$2" 2>/dev/null || true)"
    if [[ -n "$hits" ]]; then echo "SECRET-GATE FAIL: $1"; echo "$hits"; fail=1; fi
  }
  check "--private-key flag"                 '--private-key'
  check "PRIVATE_KEY= assignment"            'PRIVATE_KEY[[:space:]]*='
  check "literal secret value assigned"      '(_PK|PRIVATE_KEY|CRON_SECRET|SECRET_KEY)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"']?(0x)?[0-9a-fA-F]{32,}'
  check "mnemonic / seed phrase"             '(^|[^a-z])(mnemonic|seed[ _-]?phrase)["'"'"']?[[:space:]]*[:=]' i
  check "keystore JSON"                      '"crypto"[[:space:]]*:'
  check "NEXT_PUBLIC_ secret"                'NEXT_PUBLIC_[A-Z0-9_]*(KEY|PK|SECRET)'
  local envs
  envs="$(printf '%s\n' "$files" | grep -E '(^|/)\.env[^/]*$' | grep -vE '(^|/)\.env\.example$' || true)"
  if [[ -n "$envs" ]]; then echo "SECRET-GATE FAIL: .env files present:"; echo "$envs"; fail=1; fi
  return $fail
}

self_test() {
  local t; t="$(mktemp -d)"
  mkdir -p "$t/apps/web/lib" "$t/packages/x/cache" "$t/agents/keeper/src" "$t/contracts/src/lib" "$t/a" "$t/b" "$t/c" "$t/d"
  local K="0x$(printf '11%.0s' {1..32})" P="PRIVATE" N="NEXT_PUBLIC"
  # Each planted file must be caught. Strings are assembled so this script never matches itself.
  printf '%s_KEY=%s\n' "$P" "$K"                     > "$t/apps/web/lib/keys.ts"
  printf 'cast send --%s-key %s\n' "private" "$K"      > "$t/apps/web/lib/deploy.sh"
  printf '{"cry%s": {}}\n' "pto"                       > "$t/packages/x/cache/ks.json"
  printf 'const LP_AGENT_%s = "%s"\n' "PK" "$K"        > "$t/agents/keeper/src/config.ts"
  printf 'KEEPER_%s: %s\n' "PK" "$K"                   > "$t/contracts/src/lib/Secret.sol"
  printf 'mne%s = "abandon abandon"\n' "monic"         > "$t/a/m.txt"
  printf '%s_API_KEY=x\n' "$N"                         > "$t/b/n.ts"
  printf 'X=1\n'                                       > "$t/c/.env"
  printf 'CRON_%s=%s\n' "SECRET" "$K"                  > "$t/d/cron.sh"
  local missed=0 f out
  out="$(scan "$t")"
  for f in apps/web/lib/keys.ts apps/web/lib/deploy.sh packages/x/cache/ks.json agents/keeper/src/config.ts \
           contracts/src/lib/Secret.sol a/m.txt b/n.ts c/.env d/cron.sh; do
    if ! grep -qF "${f}" <<< "$out"; then echo "SELF-TEST MISS: $f"; missed=1; fi
  done
  rm -rf "$t"
  # Allowed: reading a secret from the environment, naming it in prose, a 64-hex hash under a non-secret key.
  local ok; ok="$(mktemp -d)"
  mkdir -p "$ok/app"
  printf 'const pk = process.env.KEEPER_PK;\n// KEEPER_PK, LP_AGENT_PK, CRON_SECRET live in Vercel\n' > "$ok/app/route.ts"
  printf '"manifestKeyHash": "0x%s"\n' "$(printf 'ab%.0s' {1..32})" > "$ok/app/vectors.json"
  if ! scan "$ok" >/dev/null; then echo "SELF-TEST FALSE POSITIVE on allowed patterns:"; scan "$ok"; missed=1; fi
  rm -rf "$ok"
  if [[ $missed -eq 0 ]]; then echo "secret gate self-test: all 9 planted violations caught, 0 false positives"; fi
  return $missed
}

if [[ "${1:-}" == "--self-test" ]]; then self_test; exit $?; fi
ROOT="${1:-$(cd "$(dirname "$SELF")/.." && pwd)}"
if scan "$ROOT"; then echo "secret gate: clean"; exit 0; else exit 1; fi
