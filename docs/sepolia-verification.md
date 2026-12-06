# Sepolia claims checked against Sepolia (read-only), 2026-12-05, re-run 2026-12-06

**Result: 331 checks, 331 PASS, 0 FAIL** (run 2026-12-06, head block 12282234): sections 1–9, the SNAPSHOT run, 200 checks (the same 200 as the 2026-12-05 run); section 10, the MANAGED setup and live demo, 131 checks. Raw output: `docs/evidence/m5-verify/verify-output.txt`. Script: `docs/evidence/m5-verify/verify_sepolia.py`.
Label for everything in this file: **MEASURED (read-only)**. The script sends only read calls (`eth_getTransactionReceipt`, `eth_getTransactionByHash`, `eth_getBlockByNumber`, `eth_getCode`, `eth_getBalance`, `eth_getTransactionCount`, `eth_getStorageAt`, `eth_call`). It signs nothing and sends no transaction. The RPC URL is read from `SEPOLIA_RPC_URL`, is never printed, and was grepped out of the saved output (0 matches).

Re-run: `zsh docs/evidence/m5-verify/run-verify.zsh` from the repo root. It asks for the RPC URL without echoing it, never stores it, and writes `verify-output.txt`. The node must serve historical state (the one used did).

## What was checked

| Area | What the chain was asked | Result |
|---|---|---|
| Transactions | all 42 mined transactions named in the Sepolia docs: block, gasUsed, status on every doc line that carries a hash and a block (27 lines in README, replays, gas-report, both phase summaries, the orphaned-set file) | all equal |
| The four attacks | sender = deployer, nonce 36 to 39, gas limit sent (2102014 and 832402 for the protected ones), block, gasUsed, status (0, 0, 1, 1), fee = gasUsed x effectiveGasPrice | all equal; the four fees sum to 398749895828480 wei |
| The two hook deployments | gas limit sent 44482224 and 44469350 (both above 16,777,216), blocks, gasUsed 32204326 and 32195006 | all equal |
| Balance and nonce | deployer nonce 36 at block 12275766 and 40 at 12275955; balance 99922937669069573 then 99524187773241093; the decrease equals the four fees; 0.1 ETH minus the fees of the 36 Phase 2 transactions equals the balance after 2.7 | all equal (the 0.1 ETH step assumes the account was funded with exactly 0.1 ETH and received nothing else) |
| Contracts | code exists at all 8 contracts of `deployments/11155111.json`; the deployer has no code; both hooks are 19909 bytes on chain; both hook addresses have low 14 bits = 10368; PoolManager code size 24009 | all equal |
| Pools | the four pool ids recomputed from (currency0, currency1, 3000, 60, hooks); liquidity 440000000000000000 in each at block 12275766; mUSD is currency0 | all equal |
| Reserves | position reserves recomputed from the PoolManager's pool state (`eth_getStorageAt`, my own port of TickMath/SqrtPriceMath, rounded up) before the attacks and after: all four pools at all the blocks the docs name | all equal to the docs' numbers |
| Drains | the hookless attack receipts contain a mUSD transfer out of the PoolManager of exactly 949895586242 (to ReplayDOTAttacker) and 89506265119 (to ReplayGALAMinter); bps = floor(drain x 10000 / 987262184075) = 9621 and 906; the two contracts still hold those balances | all equal |
| Token supply | ReplayDOT 430000000000000000000000 then 5430000000000000000000000; ReplayGALA 430000000000000000000000 then 449609785842369039708560 (= 5 x cap 3921957168473807941712); the mint amounts appear as Transfer logs from the zero address in the two hookless attack transactions | all equal |
| Revert decodes | each protected attack re-run with `eth_call` at receipt block - 1 (same from, to, data, gas limit): `WrappedError(hook, beforeSwap 0x575e24b4, inner, HookCallFailed 0xa9e35b2f)`; DOT inner is `ControlDrift` field 1 with the expected and live field hashes in `replays.md`; GALA inner is `VelocityExceeded(uint256,uint256)` with moved 19609785842369039708560 and cap 3921957168473807941712 | all equal |
| N1 | at `G_min` (1051007 and 332402) the expected inner error appears; one gas below it does not | holds for both |
| Orphaned set, first account | code at the six orphaned addresses; the old signer carries the EIP-7702 designator `0xef0100` + `63c0c19a282a1b52b07dd5a65b58948a07dae32b` (state today); the two first-attempt transactions were sent by the old signer | all equal |
| Links | 10 Etherscan transaction links: each link's hash equals the hash in its row and is a mined transaction | all equal (the pages themselves were not opened) |
| Gas per byte | gas-report (e): the five ratios recomputed (floor) from the receipts and sizes the table uses | all equal |
| Section 10: MANAGED setup and live demo (131 checks) | every transaction row in `docs/evidence/m7-live-demo/README.md` (block and status against the receipt); sender, target and decoded event of each demo transaction; ENS `breakwater.manifest` at each `setText` block and at the A2-1 and HR-3 grant blocks; F, the grant at F + 120 s and the promotion at F + 132 s; the LP exit (liquidity 2243777691081831 → 0); the reopen; the I3b and I6a reverts by `eth_call` replay (`ControlDrift(2, …)`, `PoolQuarantined()`); the final state pinned at block 12281732 (QUARANTINED, live S4, ENS M3, supply unchanged, minters D, X, Y, Z, nonces 73/12/6); the M6 deploy receipts | all equal. INFO, not a check: at head block 12282234 the hook was still QUARANTINED (state 2), QA + 7212 s, so no one had poked it into EXIT_ONLY yet |

## Findings (nothing here changes a result; two are precision notes)

1. **Drain rounding, DOT.** The pool's mUSD position (rounded-up read) fell by 949895586244; the attacker received 949895586242. The 2 raw-unit difference is rounding of the position read and is already stated in `4.6-hookless-dot.txt`. GALA matches exactly. The drained amounts themselves are the transfer-log values.
2. **gas-report (e): token sizes are approximate, as that section says.** On chain the runtime sizes today are ReplayGALA 4992, MockUSD 2410, ReplayDOT 5123 bytes (the table used 5033, 2451, 5164, each 41 bytes larger). With the on-chain sizes the ratios are 1811, 1726 and 1826 gas per byte instead of 1797, 1697 and 1812. The hook rows (on-chain size) are exact. The conclusion "about 1,600 to 1,800 gas per runtime byte" holds; the top of the range is about 1,830.
3. **Two addresses in `replays.md` have no code on Sepolia** (`0xe8627ba7...`, `0xDe6F53a2...`): they are the local-test hook addresses in the "ReplayDOT (local test)" and "ReplayGALA (local test)" sections, not Sepolia claims. Of the 20 64-hex values in the docs that are not transactions, 4 are Sepolia pool ids and 2 are field hashes (both checked above), 2 are salts (`phase2-summary.md`, local computation), and 12 are local-test, anvil-runbook or upstream-constant hashes that make no Sepolia claim.
4. **The PoolManager address.** `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` is the address the run sheet marked UNVERIFIED (gate S3). A web search and a fetch of the Uniswap v4 deployments page both return it as the Sepolia (11155111) PoolManager. The fetch tool read only part of the page verbatim and gave the Sepolia section as a summary, so Jan should still glance at the page himself. On chain it has 24009 bytes of code (equal to the preflight file), and the pool state read through it reproduces every reserve number in the docs.

## NEW read-only measurement: the hooks now (not a claim in the docs)

`README.md` says the hook state was not re-read after the Sepolia attacks. Today, with read calls only (no `poke`, no `reopen`):

| | state | isQuarantined | mode | stored activeSwapHash | liveSwapHash() now | live equals stored |
|---|---|---|---|---|---|---|
| DOT hook | 0 (ACTIVE) | false | 1 (SNAPSHOT) | `0xf79dc86819f5321144fd34195099db965321aa56552a477285e7a7bf8a5f0fce` | `0x3314804db51a5658eb5dfe35bfe784542f33451c5e90a3626667b722d771c2ca` | **no** |
| GALA hook | 0 (ACTIVE) | false | 1 (SNAPSHOT) | `0xdf89d20cbeb298037e1d03210e7016a786cb97b29fa299cd1148d81b984295cb` | `0xdf89d20cbeb298037e1d03210e7016a786cb97b29fa299cd1148d81b984295cb` | yes |

Reading: the stored hashes are unchanged from `4.0-pre-attack-state.txt`. For DOT the token's admin set changed (the attacker kept the roles), so the hook's live fingerprint no longer equals the stored one, which is what a swap would revert on. For GALA no role changed (only supply), so the control fingerprint is unchanged, and F7 is the check that caught it. The hooks stay ACTIVE because nothing has called `poke`; QUARANTINE is a state change that needs a transaction, and none was sent. This is **MEASURED**, not **DEMONSTRATED (SEPOLIA)** (no transaction hash). The README "Not done" and "Next steps" lines are left as they are: a `poke`/`reopen` run on Sepolia is still not done.

## Not checked

- The Etherscan pages were not opened (only that each link's hash is a mined transaction equal to its row).
- Local test results (TESTED (LOCAL)) are not on-chain claims; see the section "Local tests re-run" below.
- Anything about MANAGED mode or ENS: there is no on-chain ENS activity to check (docs say none was run).
- The deployer's funding transaction (who sent the 0.1 ETH) was not identified; only the arithmetic above.

## Local tests re-run (TESTED (LOCAL), forge 1.9.0, offline, today)

The README's counts were re-run from `contracts/` with `SEPOLIA_RPC_URL` unset. All passed and equalled the README at the time: default 53, pending 121 (`FOUNDRY_PROFILE=pending`), m3 56, integration 16. (m3 has 63 tests since `HookGapClosers.t.sol` was added; current run: `docs/evidence/docs-final/2026-12-06-final3-forge-m3.txt`.) The m3 run rewrote the tracked file `docs/evidence/m3/hook-stage2-invariant-coverage.txt`; it was restored with `git checkout --` and is not part of this change. Raw forge output was kept in the session scratchpad, not in the repo; the saved runs in `docs/evidence/m3/deploy-v2-*.txt` remain the repo's evidence.
