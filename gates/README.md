# gates/: M2 feasibility gates (spike code, NOT production)

Everything under `gates/` exists to **prove or disprove a feasibility gate** (docs/gates.md). It is not the
Breakwater implementation and must never be imported by `contracts/src`, `packages/*` or any future M3 code.

| Dir | Gate(s) | Owner (M2) |
|---|---|---|
| `g2/` | G2 manifest read: bounded ENS reader spike, MOCK registry/resolvers, read-only Sepolia fork read | builder A |
| `g3g7/` | G3 HookMiner flags; G7 swap-path gas feasibility (stub hook, hookless twin) | builder B |
| `g5/` | G5 upgrade-path reads, refused classes, T12 restore-before-swap | builder C |
| `g8/` + `ts/` | G8 fingerprint end-to-end (Solidity vs TS against live anvil data); M2b dry-run scripts (G1, G4) | builder D |

Rules:
- Each Foundry project is isolated (own `foundry.toml`, `remappings.txt`); build output goes to
  `contracts/out-gates-*` / `contracts/cache-gates-*`, which the secret scanner prunes and git ignores.
- Every mock is named `Mock*` and labelled **MOCK** (it is not ENS, Safe or LayerZero). MOCK results never count
  toward a live gate.
- No keys: anvil is only driven through its unlocked dev accounts or impersonation; its banner is never captured.
- `gates/ts` has no dependencies of its own; it uses the repo-root `node_modules` (no new packages).
- Run everything: `gates/run-gates.sh` (added by the orchestrator at integration).
