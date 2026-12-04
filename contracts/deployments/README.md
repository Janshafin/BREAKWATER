# deployments/

`<chainId>.json` files written by `script/DeployReplays.s.sol`, `script/DeployHook.s.sol` and `script/CreateTwinPools.s.sol`
(only when run with `--broadcast`). They hold **public addresses only**: no keys, no mnemonics, no API keys.
`31337.json` (a local anvil chain) is git-ignored. See `docs/deploy-runbook.md`.
