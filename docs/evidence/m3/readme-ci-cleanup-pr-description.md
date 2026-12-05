# PR: README Layout/Setup match the repo; CI runs the script build, m3 and integration

**Title:** README Layout/Setup cleanup and CI jobs for the script, m3 and integration profiles

Docs and CI only. No change under `contracts/src`, `contracts/test` or `docs/interfaces.md`. No Sepolia transaction, no signing, no key.

## What changed

- **README "Layout" and "Setup":** rewritten to match the repo today. They now cover the five Foundry profiles (default, pending, m3, integration, script) with the command and the real test count for each, the `script/`, `config/`, `deployments/` and `scripts/` folders, the deploy runbook, and the TypeScript packages. The M1-era "EXPECTED to fail until M3/M4" and "expected red" lines are removed. The claims table, Build status and Known limits are unchanged (checked section by section against `origin/main`).
- **`.github/workflows/ci.yml`:** three new jobs, each with the same checkout, `foundry-rs/foundry-toolchain@v1` (v1.9.0) and `scripts/vendor-deps.sh` steps as the existing jobs:
  - `contracts-script`: `FOUNDRY_PROFILE=script forge build`
  - `contracts-m3`: `FOUNDRY_PROFILE=m3 forge test` (includes the 105,000-gas gate test)
  - `contracts-integration`: `FOUNDRY_PROFILE=integration forge test`

  The four existing jobs and their names are unchanged.

## Verification (raw output: `docs/evidence/m3/readme-ci-cleanup-verify.txt`, forge 1.9.0)

| Check | Result |
|---|---|
| `forge build` | exit 0 |
| default (`forge test`) | 53 passed |
| pending | 121 passed |
| m3 | 56 passed |
| integration | 16 passed |
| `FOUNDRY_PROFILE=script forge build` | exit 0 |
| `scripts/check-secrets.sh` / `--self-test` | clean / 9 of 9 caught |
| workflow YAML parse (Ruby Psych) | parses; 7 jobs; the 4 existing jobs identical to `origin/main` |
| `git diff origin/main --stat -- contracts/src contracts/test docs/interfaces.md` | empty |

## For review

- The new jobs have not run on GitHub yet; this PR is their first run.
- Left unchanged on purpose: the `contracts-pending` job's name still says "tests expected red until then" and it keeps `continue-on-error: true`, and the workflow header still says "local file only at M1". Renaming the job or making it blocking would change an existing job; say if you want that.
- An `m3` run rewrites the tracked file `docs/evidence/m3/hook-stage2-invariant-coverage.txt` (in CI this only touches the runner's checkout).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
