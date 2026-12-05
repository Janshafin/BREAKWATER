# D1: Sepolia run sheet and read-only preflight (Phase 1; nothing is sent to any chain)

Branch `d1/sepolia-runsheet` into `main`. **PROPOSED** documents and read-only tooling. No deployment, no signing, no key, no RPC URL in any file. Nothing here is DEMONSTRATED (SEPOLIA).

## What is added
- `docs/sepolia-run-sheet.md`: the command sheet Jan types himself. Phase 2 [JAN SIGNS] (DeployReplays; per replay MineHookSalt, DeployHook, CreateTwinPools), Phase 3 [LOCAL] (the N1 rehearsal on a Sepolia fork: hardfork check, ceiling run, binary search for G_min, L, decode; procedure only, not executed), Phase 4 [JAN SIGNS] (protected attacks first via `cast mktx` and `cast publish`, then the hookless drains), the evidence checklist and labels, a funding estimate, and a "Stop if" list (S1 to S11).
- `scripts/sepolia-preflight.sh`: read-only. Refuses unless the chain id is 11155111; prints block, base fee, gas limit, code size and codehash of the given addresses and the CREATE2 deployer, router `manager()`, and the deployer balance; ends with `PREFLIGHT OK` or `PREFLIGHT FAILED: <reason>`. The RPC URL is passed through `ETH_RPC_URL` and redacted from every printed line.
- `contracts/script/PrintAttackTx.s.sol`: view-only helper (not in the task list; added on purpose). It prints the exact target and calldata of the protected attack, so `cast mktx` signs the same bytes the attack script would send.
- `docs/evidence/m3/sepolia-phase1-verify.txt`: raw output of every check below.
- `docs/AI-USAGE-LOG.md`: one appended entry.

`DeployTestRouters` was not written: both routers were supplied.

## Seen (TESTED (LOCAL), loopback anvil only; raw output in the verify file)
- `FOUNDRY_PROFILE=script forge build`: exit 0, 8 scripts compile.
- Default `forge build --sizes` (no profile): exit 0, no script contract in the size table.
- `forge fmt --check` on the new .sol, `bash -n` on the new shell script, `scripts/check-secrets.sh` and its self-test: clean. shellcheck is not installed (not run).
- `git diff origin/main --stat -- contracts/src contracts/test docs/interfaces.md .github`: empty.
- `PrintAttackTx` calldata is byte-equal to the input of the mined reverting transactions of a local dry-run (DOT and GALA).
- N1 command forms ran on a local chain (their numbers are not N1 results).
- The preflight was run against a local node reporting chain id 11155111: OK path, wrong chain, unreachable endpoint, address without code, zero balance, wrong router manager, URL unset. No URL or key text in any output.

## Not done / UNVERIFIED
- The preflight was **not** run against Sepolia (no `SEPOLIA_RPC_URL` in this environment).
- The three addresses are not checked against the Uniswap v4 deployments page; Sepolia's active hardfork is UNVERIFIED.
- The `--account` keystore path is not rehearsed locally; N1 (G_min, L) is not done.
- Funding numbers use an assumed 1 gwei (ESTIMATE from the local dry-run gas figures).

## Open questions
1. Add `contracts/broadcast/*/11155111/` to `.gitignore`? Only `*/31337/` is ignored today, so `git add -A` after a Sepolia run could stage broadcast files.
2. The RPC key was pasted into the task prompt; rotate it after the run.
3. N7 deviation (one keystore for three roles) is recorded in the run sheet; confirm it is accepted for the demo.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
