# Local dry-run evidence index (TESTED (LOCAL), plain anvil 31337, not a fork)

All outputs are raw. No transaction hashes (they are left out of the files that would print them). Nothing here is
DEMONSTRATED (SEPOLIA).

## Chain B: the headline run, protected attack FIRST (final scripts)

| File | What it is |
|---|---|
| `deploy-dryrun-B-fresh-chain-protected-first.txt` | `scripts/local-dryrun.sh` with `SIDE_OBS=1` on a fresh chain: bootstrap, DeployReplays, mine/deploy/pools for DOT and GALA, the protected attacks (mined reverts), the hookless drains, then the side observation |
| `deploy-dryrun-C-refusals.txt` | the refusal paths: POOL_MANAGER unset, hookless before protected, MANAGED with no manifest (nonce unchanged) |
| `deploy-dryrun-D-hook-bits-check.txt` | the hook address bits check: only the three flags |

## Chain A: the first run, HOOKLESS attack FIRST on a shared token (observation, not the headline)

Made before the ordering rule existed. Kept because it shows what the ordering rule is for: after the hookless attack the
token is already changed.

| File | What it is |
|---|---|
| `deploy-dryrun-1-bootstrap.txt` ... `-5-twin-pools-dot.txt`, `-7-mine-gala.txt` ... `-9-twin-pools-gala.txt` | the setup steps |
| `deploy-dryrun-6a-attack-dot-combined-aborted.txt` | a combined run (hookless + protected in one `forge script --broadcast`): forge aborted with "Simulated execution failed"; nothing was mined (checked on chain). This is why the two attacks are separate runs |
| `deploy-dryrun-6b-attack-dot-hookless.txt`, `-6c-...-protected.txt`, `-6d-...-receipt.txt` | DOT: hookless drain, then protected (ControlDrift field 1, mined with status 0) |
| `deploy-dryrun-10a-attack-gala-hookless.txt`, `-10b-...-protected.txt`, `-10c-...-receipt.txt` | GALA: hookless drain, then protected: `VelocityExceeded` with moved = 10 x cap (the hookless mint of 5 x cap is counted too) |
