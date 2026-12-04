#!/usr/bin/env bash
# LOCAL DRY-RUN ONLY. One entry point that runs the whole deploy order on a FRESH plain local anvil (chain 31337, not a
# fork), following the ordering rule of docs/deploy-runbook.md:
#
#   LocalBootstrap -> DeployReplays -> (MineHookSalt -> DeployHook -> CreateTwinPools) per replay
#   -> the PROTECTED-pool attacks FIRST (they revert, so nothing changes on chain)
#   -> THEN the hookless drains
#   -> optional side observation (SIDE_OBS=1): the protected attacks again, after the hookless drains.
#
# Why this order: F7 counts ALL supply growth on the token, and a hookless attack leaves the token changed (for DOT the
# attacker keeps the admin and minter roles), so the protected attack must run first to be the headline result.
#
# Start the node yourself, then run this script:
#   anvil --disable-code-size-limit --host 127.0.0.1 --port 8545
#   scripts/local-dryrun.sh | tee docs/evidence/m3/deploy-dryrun-<name>.txt
#
# Safety: it refuses any RPC that is not loopback, any chain id other than 31337, and a node that already has blocks
# (restart anvil for a fresh chain). It holds NO key: the sender is an UNLOCKED account of the local anvil
# (account #0, a public, well-known test address), used with `--unlocked --sender`. Sepolia use is different and is typed
# by Jan: `--account <keystore name>` (docs/deploy-runbook.md). Transaction hashes are left out of the printed output.
RPC="${RPC:-http://127.0.0.1:8545}"
SENDER="${SENDER:-0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266}"
# An arbitrary local value. It is NOT the result of the N1 gas procedure (G_min and L), which is not done yet.
GAS_LIMIT="${GAS_LIMIT:-1000000}"

case "$RPC" in
http://127.0.0.1:* | http://localhost:*) ;;
*)
	echo "REFUSED: RPC must be a loopback address (http://127.0.0.1:PORT). Got: $RPC"
	exit 1
	;;
esac
CHAIN=$(cast chain-id --rpc-url "$RPC" 2>&1)
if [ "$CHAIN" != "31337" ]; then
	echo "REFUSED: chain id is '$CHAIN', not 31337 (local anvil only)."
	exit 1
fi
BLOCK=$(cast block-number --rpc-url "$RPC")
if [ "$BLOCK" -gt 0 ]; then
	echo "REFUSED: the local chain already has $BLOCK blocks. Restart anvil for a fresh chain, then run again."
	exit 1
fi

cd "$(dirname "$0")/../contracts" || exit 1
export FOUNDRY_PROFILE=script
rm -f deployments/31337.json # a stale local address file (git-ignored) from an earlier chain
FLAGS=(--disable-code-size-limit --rpc-url "$RPC")
BROADCAST=(--unlocked --sender "$SENDER" --broadcast)
LASTOUT=""
LASTRC=0

redact() { sed -E 's/(Transaction Failure: )0x[0-9a-fA-F]{64}/\1[local anvil tx hash omitted]/'; }
dep() { python3 -c "import json,sys;print(json.load(open('deployments/31337.json'))['$1'])"; }

# fs [ENV=value ...] -- <script> [forge args]   : runs a forge script, prints the command and the raw output
fs() {
	local envs=()
	while [ "$1" != "--" ]; do
		envs+=("$1")
		shift
	done
	shift
	local chain_env=()
	if [ -f deployments/31337.json ] && [ "$(python3 -c "import json;print('poolManager' in json.load(open('deployments/31337.json')))")" = "True" ]; then
		chain_env=(POOL_MANAGER="$(dep poolManager)" POOL_SWAP_TEST="$(dep poolSwapTest)" POOL_MODIFY_LIQUIDITY_TEST="$(dep poolModifyLiquidityTest)")
	fi
	echo
	echo "\$ ${envs[*]} ${chain_env[*]} FOUNDRY_PROFILE=script forge script $* ${FLAGS[*]}"
	LASTOUT=$(env ${envs[@]+"${envs[@]}"} ${chain_env[@]+"${chain_env[@]}"} forge script "$@" "${FLAGS[@]}" 2>&1)
	LASTRC=$?
	printf '%s\n' "$LASTOUT" | redact
	echo "exit=$LASTRC"
}

# receipt: the receipt of the reverted transaction the last run mined (hash not printed)
receipt() {
	local h
	h=$(printf '%s' "$LASTOUT" | grep -o 'Transaction Failure: 0x[0-9a-fA-F]*' | awk '{print $3}')
	echo "\$ cast receipt <the mined attack transaction> | grep -E '^(status|blockNumber|gasUsed|to) '"
	if [ -n "$h" ]; then
		cast receipt "$h" --rpc-url "$RPC" | grep -E '^(status|blockNumber|gasUsed|to) '
	else
		echo "(no failed transaction found in the last output)"
	fi
}

state() { # state: balances and supplies after a step
	echo "\$ state check"
	echo "  attacker mUSD (DOT attacker)   : $(cast call "$(dep mockUSD)" 'balanceOf(address)(uint256)' "$(dep dotAttacker)" --rpc-url "$RPC")"
	echo "  minter mUSD (GALA minter)      : $(cast call "$(dep mockUSD)" 'balanceOf(address)(uint256)' "$(dep galaMinter)" --rpc-url "$RPC")"
	echo "  ReplayDOT totalSupply          : $(cast call "$(dep replayDOT)" 'totalSupply()(uint256)' --rpc-url "$RPC")"
	echo "  ReplayGALA totalSupply         : $(cast call "$(dep replayGALA)" 'totalSupply()(uint256)' --rpc-url "$RPC")"
}

echo "# TESTED (LOCAL): plain local anvil, chain $CHAIN, fresh (block $BLOCK), not a fork. Sender: unlocked local account $SENDER"
echo "# GAS_LIMIT for the mined reverts: $GAS_LIMIT (an arbitrary local value, NOT from the N1 procedure)"
echo "## 1. LocalBootstrap (PoolManager, PoolSwapTest, PoolModifyLiquidityTest; local only)"
fs -- script/LocalBootstrap.s.sol "${BROADCAST[@]}"
echo "## 2. DeployReplays"
fs -- script/DeployReplays.s.sol "${BROADCAST[@]}"
for R in DOT GALA; do
	echo "## 3. $R: MineHookSalt (no broadcast), DeployHook, CreateTwinPools"
	fs REPLAY=$R -- script/MineHookSalt.s.sol
	fs REPLAY=$R -- script/DeployHook.s.sol "${BROADCAST[@]}"
	fs REPLAY=$R -- script/CreateTwinPools.s.sol "${BROADCAST[@]}"
done

echo "## 4. PROTECTED attacks FIRST (they revert and are mined with status 0; nothing changes on chain)"
fs POOL=protected GAS_LIMIT="$GAS_LIMIT" -- script/AttackDOT.s.sol "${BROADCAST[@]}" --skip-simulation
receipt
fs POOL=protected GAS_LIMIT="$GAS_LIMIT" -- script/AttackGALA.s.sol "${BROADCAST[@]}" --skip-simulation
receipt
state

echo "## 5. THEN the hookless drains (AFTER_PROTECTED=1 confirms step 4 ran)"
fs POOL=hookless AFTER_PROTECTED=1 -- script/AttackDOT.s.sol "${BROADCAST[@]}"
fs POOL=hookless AFTER_PROTECTED=1 -- script/AttackGALA.s.sol "${BROADCAST[@]}"
state

if [ "${SIDE_OBS:-0}" = "1" ]; then
	echo "## 6. SIDE OBSERVATION (not the headline result): the protected attacks again, AFTER the hookless drains"
	fs POOL=protected GAS_LIMIT="$GAS_LIMIT" -- script/AttackDOT.s.sol "${BROADCAST[@]}" --skip-simulation
	receipt
	fs POOL=protected GAS_LIMIT="$GAS_LIMIT" -- script/AttackGALA.s.sol "${BROADCAST[@]}" --skip-simulation
	receipt
	state
fi
