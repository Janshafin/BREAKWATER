# Deploy scripts, salt mining and a local dry-run (TESTED (LOCAL))

Branch `d1/deploy-scripts`. Local anvil only (chain 31337, not a fork). No key, no public RPC, no Sepolia, no change to
`BreakwaterHook.sol`, interfaces, `FieldIds`, `docs/interfaces.md`, vectors, schemas, ABI or existing test expectations.

## What is in it
- `[profile.script]` (`bytecode_hash = "none"`, the P24 workaround; other profiles untouched).
- `contracts/script/`: LocalBootstrap (31337 only), DeployReplays, MineHookSalt (no broadcast), DeployHook (asserts
  deployed == mined; aborts in MANAGED if the manifest is not published), CreateTwinPools, AttackDOT, AttackGALA.
- `scripts/local-dryrun.sh`: one local entry point (loopback, chain 31337, fresh chain only).
- `docs/deploy-runbook.md` and `docs/evidence/m3/deploy-*.txt` (index: `deploy-dryrun-INDEX.md`).

## Seen
- Salts 1784 (DOT), 35665 (GALA); hook address low 14 bits 0x2880 for both.
- Protected first on a fresh chain: DOT `ControlDrift` field 1; GALA `VelocityExceeded` moved = 5 x cap. Equal to the integration tests.
- Protected after the hookless drain (side observation): GALA moved = 10 x cap, DOT unchanged.
- Profiles: default 53, pending 121, m3 56, integration 16 (equal to the baseline).

## Needs a decision
- **History:** the local `origin/main` and this branch have no common ancestor. A PR cannot be compared until this is resolved; nothing was rebased or force-pushed.
- Ordering rule (protected attack first) is enforced by the scripts.
- The N1 gas procedure is not done; `GAS_LIMIT=1000000` is a local value only.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
