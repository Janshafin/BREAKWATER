#!/usr/bin/env bash
# SEPOLIA PREFLIGHT: READ-ONLY. Sends nothing, signs nothing, holds no key.
#
# Uses only these environment variables (values are never stored in the repo):
#   SEPOLIA_RPC_URL             the Sepolia JSON-RPC endpoint (contains an API key: it is NEVER printed, see redact())
#   POOL_MANAGER                the Uniswap v4 PoolManager on Sepolia
#   POOL_SWAP_TEST              the PoolSwapTest router on Sepolia
#   POOL_MODIFY_LIQUIDITY_TEST  the PoolModifyLiquidityTest router on Sepolia
#   DEPLOYER_ADDRESS            the PUBLIC address of the keystore account (its balance is read)
#
# Usage:   scripts/sepolia-preflight.sh | tee docs/evidence/m3/sepolia-preflight-<UTC date>.txt
#
# It refuses unless the chain id is 11155111. Every `cast` call is a read (chain-id, block, code, codehash, call to a view
# function, balance). There is no signing command in this file: no send, no publish, no mktx, no wallet, no --broadcast.
# `set -x` is never used, and the RPC URL is passed to cast through ETH_RPC_URL (not as an argument), then every line of
# cast output goes through redact() before it is printed.
#
# Final line: "PREFLIGHT OK" or "PREFLIGHT FAILED: <reason>".

# cast does not need a Foundry profile; an exported FOUNDRY_PROFILE would only make cast print a warning into its output.
unset FOUNDRY_PROFILE

SEPOLIA_CHAIN_ID=11155111
# The canonical CREATE2 deployer proxy that `forge script` uses for `new BreakwaterHook{salt: s}` (same constant as
# contracts/script/lib/ReplayScriptBase.sol). It must exist on the chain or the hook deployment cannot work.
CREATE2_DEPLOYER=0x4e59b44847b379578588920cA78FbF26c0B4956C

REASONS=()
fail_now() {
	echo "PREFLIGHT FAILED: $1"
	exit 1
}

[ -n "${SEPOLIA_RPC_URL:-}" ] || fail_now "SEPOLIA_RPC_URL is not set"
command -v cast >/dev/null 2>&1 || fail_now "cast (Foundry) is not installed"

# redact: replace, in anything printed, (1) the whole URL, (2) its last path segment (the API key) and (3) its origin
# (scheme://host[:port]; cast prints the origin without the path when a connection fails).
KEYSEG="${SEPOLIA_RPC_URL##*/}"
[ "${#KEYSEG}" -ge 8 ] || KEYSEG=""
ORIGIN=$(printf '%s' "$SEPOLIA_RPC_URL" | sed -E 's#^([A-Za-z][A-Za-z0-9+.-]*://[^/]+).*#\1#')
redact() {
	local s="$1"
	s="${s//"$SEPOLIA_RPC_URL"/<RPC>}"
	if [ -n "$KEYSEG" ]; then s="${s//"$KEYSEG"/<RPC-KEY>}"; fi
	if [ -n "$ORIGIN" ]; then s="${s//"$ORIGIN"/<RPC-HOST>}"; fi
	printf '%s' "$s"
}
say() { printf '%s\n' "$(redact "$1")"; }

# cast reads the endpoint from ETH_RPC_URL; the URL is not an argument of any command below.
export ETH_RPC_URL="$SEPOLIA_RPC_URL"

echo "# SEPOLIA PREFLIGHT (read-only). RPC: <RPC> (redacted)"

CHAIN=$(cast chain-id 2>&1)
if [ "$CHAIN" != "$SEPOLIA_CHAIN_ID" ]; then
	say "chain id read: '$CHAIN'"
	fail_now "chain id is not $SEPOLIA_CHAIN_ID (Sepolia); refusing to go on"
fi
echo "chain id            : $CHAIN"

num=$(cast block latest --field number 2>&1) || fail_now "cannot read the latest block"
basefee=$(cast block latest --field baseFeePerGas 2>&1)
glimit=$(cast block latest --field gasLimit 2>&1)
ts=$(cast block latest --field timestamp 2>&1)
say "latest block number : $num"
say "latest timestamp    : $ts (unix seconds; needed to check the active hardfork, see docs/sepolia-run-sheet.md Phase 3)"
say "base fee (wei)      : $basefee"
if [[ "$basefee" =~ ^[0-9]+$ ]]; then
	echo "base fee (gwei)     : $(cast from-wei "$basefee" gwei 2>/dev/null)"
fi
say "block gas limit     : $glimit"

# check_code <label> <address> : has code? size, codehash
check_code() {
	local label="$1" addr="$2" code size hash name
	name="${label%% *}"
	if [[ ! "$addr" =~ ^0x[0-9a-fA-F]{40}$ ]]; then
		echo "$label: NOT A VALID ADDRESS (value not printed)"
		REASONS+=("$name is not a valid address or is unset")
		return
	fi
	code=$(cast code "$addr" 2>&1)
	if [ "$code" = "0x" ] || [ -z "$code" ]; then
		echo "$label $addr: NO CODE"
		REASONS+=("$name has no code on Sepolia")
		return
	fi
	if [[ ! "$code" =~ ^0x[0-9a-fA-F]+$ ]]; then
		say "$label $addr: could not read code: $code"
		REASONS+=("$name code could not be read")
		return
	fi
	size=$(((${#code} - 2) / 2))
	hash=$(cast keccak "$code" 2>/dev/null)
	echo "$label $addr: code size $size bytes, codehash $hash"
}

check_code "POOL_MANAGER                " "${POOL_MANAGER:-unset}"
check_code "POOL_SWAP_TEST              " "${POOL_SWAP_TEST:-unset}"
check_code "POOL_MODIFY_LIQUIDITY_TEST  " "${POOL_MODIFY_LIQUIDITY_TEST:-unset}"
check_code "CREATE2 deployer (canonical)" "$CREATE2_DEPLOYER"

# Both routers must belong to the given PoolManager (the routers expose `manager()`).
for pair in "POOL_SWAP_TEST:${POOL_SWAP_TEST:-}" "POOL_MODIFY_LIQUIDITY_TEST:${POOL_MODIFY_LIQUIDITY_TEST:-}"; do
	name="${pair%%:*}"
	addr="${pair#*:}"
	if [[ "$addr" =~ ^0x[0-9a-fA-F]{40}$ ]] && [[ "${POOL_MANAGER:-}" =~ ^0x[0-9a-fA-F]{40}$ ]]; then
		got=$(cast call "$addr" "manager()(address)" 2>&1)
		lc_got=$(printf '%s' "$got" | tr '[:upper:]' '[:lower:]')
		lc_pm=$(printf '%s' "$POOL_MANAGER" | tr '[:upper:]' '[:lower:]')
		if [ "$lc_got" = "$lc_pm" ]; then
			echo "$name.manager() == POOL_MANAGER: yes"
		else
			say "$name.manager() read: $got"
			REASONS+=("$name.manager() is not POOL_MANAGER")
		fi
	fi
done

# The deployer balance (a read). The address is public; no key is involved.
if [[ "${DEPLOYER_ADDRESS:-}" =~ ^0x[0-9a-fA-F]{40}$ ]]; then
	bal=$(cast balance "$DEPLOYER_ADDRESS" 2>&1)
	if [[ "$bal" =~ ^[0-9]+$ ]]; then
		echo "DEPLOYER_ADDRESS $DEPLOYER_ADDRESS balance: $bal wei ($(cast from-wei "$bal" 2>/dev/null) ETH)"
		if [ "$bal" = "0" ]; then REASONS+=("DEPLOYER_ADDRESS has a zero ETH balance"); fi
	else
		say "balance read failed: $bal"
		REASONS+=("the balance of DEPLOYER_ADDRESS could not be read")
	fi
else
	REASONS+=("DEPLOYER_ADDRESS is unset or not a valid address")
fi

if [ "${#REASONS[@]}" -eq 0 ]; then
	echo "PREFLIGHT OK"
else
	joined=""
	for r in "${REASONS[@]}"; do joined="${joined:+$joined; }$r"; done
	echo "PREFLIGHT FAILED: $joined"
	exit 1
fi
