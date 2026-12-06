# run-verify.zsh: run verify_sepolia.py (read-only) with an RPC URL typed at the prompt. The URL is never echoed,
# never written to a file, and exists only in this process and its python child; it is unset at the end.
#   zsh "docs/evidence/m5-verify/run-verify.zsh"      (from the repo root)
emulate -L zsh
[ -f docs/evidence/m5-verify/verify_sepolia.py ] || { print -r -- "run from the repo root; nothing ran"; exit 1; }
local u
read -rs "u?Sepolia RPC URL (not echoed): "; print
[ -n "$u" ] || { print -r -- "no URL typed; nothing ran"; exit 1; }
SEPOLIA_RPC_URL="$u" python3 -I docs/evidence/m5-verify/verify_sepolia.py > docs/evidence/m5-verify/verify-output.txt
rc=$?; unset u
grep -A3 "^## Subtotal" docs/evidence/m5-verify/verify-output.txt; grep "^Section 10 alone" docs/evidence/m5-verify/verify-output.txt; tail -4 docs/evidence/m5-verify/verify-output.txt
exit $rc
