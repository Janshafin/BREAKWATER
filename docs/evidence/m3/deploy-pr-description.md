# D1: deploy scripts and local dry-run (re-based on main)

PR title: "D1: deploy scripts and local dry-run (re-based on main)". Base `main`, head `d1/deploy-scripts-v2`.
This text is saved here because the PR could not be opened from the CLI (`gh` is not logged in; the GitHub tool earlier returned 403).

This branch was merged with `main` after PR #7 (`d3/mock-chain`) was merged: merge commit `b032c48`, `origin/main` at `5d9d721`.
The only conflict was `docs/AI-USAGE-LOG.md` (both sides kept).

TESTED (LOCAL) only. Nothing is DEMONSTRATED (SEPOLIA). Local anvil (chain 31337, not a fork); no key, no public RPC.

## What was added
- `[profile.script]` in `contracts/foundry.toml` (`bytecode_hash = "none"`, the P24 workaround; no other profile touched).
- `contracts/script/`: LocalBootstrap (31337 only), DeployReplays, MineHookSalt (no broadcast), DeployHook (asserts
  deployed == mined; aborts in MANAGED mode if the manifest is not published), CreateTwinPools, AttackDOT, AttackGALA,
  and two script-only helpers in `contracts/script/lib/`.
- `scripts/local-dryrun.sh`: one local entry point (loopback, chain 31337, fresh chain only).
- `contracts/config/gala-managed.example.json` (fake registry, example only), `.gitignore` entry for the local
  `contracts/deployments/31337.json`, `contracts/deployments/README.md`.
- `docs/deploy-runbook.md`, the dry-run evidence `docs/evidence/m3/deploy-*.txt` (index: `deploy-dryrun-INDEX.md`), and an
  AI-USAGE-LOG entry.

## What was seen (raw output in `docs/evidence/m3/`)
- Salts 1784 (DOT) and 35665 (GALA); mined address == deployed address; hook address low 14 bits 0x2880 for both.
- Protected attack first, fresh chain: DOT `ControlDrift` field 1; GALA `VelocityExceeded` moved = 5 x cap. Equal to the integration tests.
- Protected after the hookless drain (side observation): GALA moved = 10 x cap, DOT unchanged.

## Real test counts after the merge with main (raw output in `docs/evidence/m3/deploy-v2-after-main-merge.txt`)
- default: 53 passed
- pending: 121 passed
- m3: 56 passed
- integration: 16 passed
- mock-chain (`npm test -w @breakwater/mock-chain`, vitest): 4 files, 92 tests passed; typecheck clean
- `forge fmt --check` on the script files: clean. `scripts/check-secrets.sh` (and its self-test): clean.
- Diff against main: additions only, 0 deleted lines; nothing under `contracts/src`, `contracts/test` or `docs/interfaces.md`.
  (Before the merge: `deploy-v2-*.txt`.)

## Not changed
No contract source (`contracts/src`), interface, `docs/interfaces.md`, test file, vector, schema or ABI changed.

## Not done
No Sepolia run, no public RPC or fork, no N1 gas procedure (`GAS_LIMIT=1000000` is an arbitrary local value), no MANAGED run
against a real registry.

## History
This branch was re-created from GitHub main by applying a patch, because the earlier local branch had no common history
with GitHub main (see `docs/evidence/m3/deploy-history-diagnostics.txt` and `deploy-history-diff-list.txt`). No history was
rewritten and no content other than the deploy work was carried over.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
