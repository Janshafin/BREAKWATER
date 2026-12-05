## Sepolia Phase 2 evidence (D1): replay contracts, two hooks, four pools, N1 numbers

Evidence only. No change to `contracts/src`, `contracts/test`, `docs/interfaces.md` or `.github`.

### What happened on Sepolia (DEMONSTRATED (SEPOLIA): every item below has a transaction hash in `docs/evidence/m4-sepolia/phase2-summary.md`)
- Fresh burner deployer `0x575A92875ebf31A89674dD6788577572A42252c4` (the first signer had an EIP-7702 delegation and Sepolia refused its in-flight transactions).
- DeployReplays (second run in use): MockUSD `0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE`, ReplayDOT `0x1Aa6324112a57ec8c184B9251963535D238532Dc`, ReplayGALA `0x46552a0762eA72802353476a874549A3AdA657E2` and three more contracts (`deployments/11155111.json`).
- Hooks: DOT `0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880` (salt 92311), GALA `0xa804c25B26543F47B991fb0EF7145ffe13Ed6880` (salt 70436). Deployed == mined, low 14 bits 10368, runtime code 19909 bytes each.
- Pools (hookless / protected): DOT `0x5b2407d5...acf69` / `0x970eb1c5...f474`, GALA `0x3834c0bf...5336` / `0x4620050e...a78c` (full ids in the summary). Each pair has the same fee, tick spacing, price and liquidity (440000000000000000), read from the PoolManager.

### Observed facts
- Both hook deployments were sent with a gas limit of about 44.5M (above 16,777,216, EIP-7825) and were mined (gasUsed about 32.2M for DOT). The per-transaction cap is not enforced on Sepolia as of these blocks. The run sheet's cap note is therefore out of date (not edited here).
- The first DeployReplays run was repeated by mistake (`--start-fresh`): its six contracts are ORPHANED and recorded in `2.1-orphaned-first-set.md`. The 2.4 command was also repeated; the repeats reverted in simulation (`PoolAlreadyInitialized`) and sent nothing. `2.4-twin-pools-dot.txt` was rebuilt from receipts because its console output was overwritten (stated in its header).
- A tool output once showed the RPC URL; no saved file contains it (grep 0 on every committed file). Rotate the key.

### Phase 3 (N1), read-only, MEASURED (eth_call on Sepolia, not mined)
| | G_min | L = max(2 x G_min, G_min + 500000) | decoded error |
|---|---|---|---|
| DOT | 1,051,007 | 2,102,014 | WrappedError(hook, beforeSwap, ControlDrift field 1, HookCallFailed) |
| GALA | 332,402 | 832,402 | WrappedError(hook, beforeSwap, VelocityExceeded, HookCallFailed) |

Ceiling check at 30,000,000 decoded to the expected error for both; G_min-1 fails; three values above G_min pass. The decode helper was adapted to the node's error format (stated in both files). No attack of any kind was sent; the deployer nonce is 36 (the Phase 2 transactions only).

### Not in this PR
`contracts/broadcast/` and `cache-script/` (git-ignored now for chain 11155111), any `signed-*.hex`, and the failed attempt's broadcast folder (kept on disk only). Phase 4 (the attacks) has not been started.
