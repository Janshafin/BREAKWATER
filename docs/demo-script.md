# Demo script and judge Q&A (about 4 minutes)

**Rule for this file:** every fact below was checked, and the check is named in square brackets. `[chain]` = we re-read it from Sepolia: the SNAPSHOT run on 2026-12-05 and both runs again on 2026-12-06 (`docs/sepolia-verification.md`: 331 of 331 checks, 200 SNAPSHOT + 131 MANAGED, output in `docs/evidence/m5-verify/verify-output.txt`), and the MANAGED live demo on 2026-12-06 (`docs/evidence/m7-live-demo/reread.zsh`, output in `docs/evidence/m7-live-demo/HR-I-transcript.txt`). `[local]` = a named test that we re-ran on 2026-12-06 and that passed (default 53, pending 121, m3 56, integration 16; `docs/evidence/docs-final/`). `[fork]` = TESTED (FORK): it ran on a local anvil fork of Sepolia (block 12278600), every transaction went to the fork only, and nothing was sent to Sepolia (`docs/evidence/agents-fork/fork-story-transcript.txt`). `[doc]` = stated in the repo and **not** re-checked; we say so when we use it. Nothing here is invented, simulated or taken from a mock: every transaction on screen is a real Sepolia transaction. Anything not built is said as not built.

Before you start: open the four Etherscan pages in tabs (we checked their hashes against Sepolia, not the pages themselves), and have a terminal ready. If you show a terminal, never `echo` or print `SEPOLIA_RPC_URL`; the commands below only name the variable.

## The numbers you may say out loud

| Fact | Value | Source |
|---|---|---|
| Chain, date | Sepolia 11155111, run on 2026-12-05 | [chain] |
| Pool manager | the Uniswap v4 PoolManager `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`, 24009 bytes of code | [chain]; listed as the Sepolia PoolManager on the Uniswap v4 deployments page (we read it only through a summary; we check the page ourselves before we say "official") |
| Two hooks | DOT `0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880`, GALA `0xa804c25B26543F47B991fb0EF7145ffe13Ed6880`; each 19,909 bytes; address low 14 bits 10368 | [chain] |
| Twin pools | per token, one hookless and one protected pool; fee 3000, tickSpacing 60, same price, liquidity 440000000000000000 each | [chain] |
| DOT attack, hookless pool | tx `0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7`, block 12275930, success; 949,895.586242 mUSD taken = **9621 bps (96.21%)** of the pool's mUSD; 5,000,000 tokens minted | [chain] |
| DOT attack, protected pool | tx `0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8`, block 12275839, **reverted**, `ControlDrift` field 1 (admin set); gasUsed 264,203 | [chain] status and gas; the error name comes from an `eth_call` replay one block earlier, not a trace |
| GALA attack, hookless pool | tx `0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2`, block 12275950, success; 89,506.265119 mUSD = **906 bps (9.06%)**; mint = 5 x the cap | [chain] |
| GALA attack, protected pool | tx `0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976`, block 12275909, **reverted**, `VelocityExceeded`; moved 19609785842369039708560 vs cap 3921957168473807941712; gasUsed 133,407 | [chain] |
| Protected pools untouched | reserves of both protected pools equal before and after | [chain] |
| Same as local | the Sepolia drain numbers equal the local replay numbers | [chain] vs `ReplayDOT.t.sol` / `ReplayGALA.t.sol` [local] |
| Cost of the four attacks | 398,749,895,828,480 wei in total (about 0.0004 ETH) | [chain] |
| Hook swap overhead | worst asserted case 86,566 gas steady, 89,546 with an F7 write, target 105,000 | [doc] `gas-report.md` (a); the gate test is in the m3 profile, which passed when we re-ran it on 2026-12-05 |
| Hook deployment | about 32.2M gas each (a 44.5M gas limit was mined) | [chain] |
| MANAGED live demo, step H | notice period T = 60 s; change live at F + 120 s; keeper promoted at F + 132 s; the next protected swap succeeded | [chain] `docs/evidence/m7-live-demo/README.md` (HR-1 to HR-4, I0) |
| MANAGED live demo, step I | unannounced minter: swap reverted `ControlDrift` field 2; keeper quarantined; swap reverted `PoolQuarantined`; hookless twin trade succeeded | [chain] `docs/evidence/m7-live-demo/README.md` (I2 to I6b) |
| MANAGED quarantine limit | Q = 900 s (fifteen minutes): from `quarantinedAt + Q` the first `poke` moves the hook to EXIT_ONLY; the demo pool was left QUARANTINED at block 12281732 | [doc] `contracts/config/gala-managed-sepolia.json`; [chain] `docs/evidence/m7-live-demo/README.md` |
| MANAGED live demo, what went wrong | attempt 1 missed the grant window; attempt 2 sent the grant before its manifest, so the pool was quarantined, the LP agent withdrew, and the pool was reopened later | [chain] `docs/evidence/m7-live-demo/README.md` (A1, A2 rows) |
| mUSD, tokens | test tokens with no value | [doc] and visible in the code |

## Script

**0:00 to 0:30. The problem.** *Say:* "A token's issuer can change who controls it: new admin, new minter, replaced code. A Uniswap pool does not notice. Breakwater is a v4 hook that makes a swap revert when the token's control plane has changed without the issuer's public notice." *Show:* the first paragraph of `README.md`. *Be clear:* "We replay the patterns of the DOT/Hyperbridge admin change and the GALA mint with our own test tokens, ReplayDOT and ReplayGALA. They are not the real tokens." [doc]

**0:30 to 1:30. Without the hook (the attack is real).** *Show:* the DOT hookless tx on Etherscan, then run:
`cast receipt 0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7 --rpc-url "$SEPOLIA_RPC_URL"` (status 1, block 12275930).
*Say:* "One transaction: a forged message to a flawed gateway grants the attacker the admin role (`docs/replays.md`, local-replay description [doc]), the attacker mints 5,000,000 tokens [chain: Transfer log from the zero address], and swaps them into the hookless pool for 96.21% of its mUSD [chain]." *Then* the GALA one: "A minter that already had the role mints five times the velocity cap and takes 9.06%." [chain]

**1:30 to 2:30. With the hook (same attack, protected twin pool).** *Show:* the DOT protected tx, status Fail, and the GALA protected tx. *Say:* "The same attack against the identical pool with our hook reverts. DOT: `ControlDrift` on field 1, the admin set. GALA: `VelocityExceeded`, moved 19.6 thousand tokens against a cap of 3.9 thousand. The protected pools' reserves did not change." *Be precise:* "The revert reason is decoded by replaying the same call one block earlier; a mined revert carries no reason in its receipt." [chain] (a reverted receipt carries no revert reason; the decode is an `eth_call` at block - 1)

**2:30 to 3:00. Prove it yourself.** *Just before recording,* run `zsh docs/evidence/m5-verify/run-verify.zsh` in a second terminal from the repo root (it asks for the RPC URL without echoing it, never stores it, and is read-only; it takes a few minutes). *Show:* the subtotal for sections 1 to 9, `PASS: 200   FAIL: 0`, the line `Section 10 alone: PASS 131   FAIL 0`, and the summary `PASS: 331   FAIL: 0`. *Say:* "This script re-reads the numbers in our docs from Sepolia, 331 checks, including every transaction of the live MANAGED demo." The recorded run (2026-12-06, `docs/evidence/m5-verify/verify-output.txt`) gave exactly these counts; if your run differs, say only the counts on screen. [chain]

**3:00 to 3:30. The MANAGED live demo.** *Say:* "We then ran the MANAGED mode live on Sepolia. The issuer published a new manifest in ENS; our keeper poked it to PENDING; the new minter was granted after the 60-second notice period; the keeper promoted it, and swaps kept working. Then we granted a minter with no announcement: the next swap reverted with ControlDrift, the keeper quarantined the pool, swaps reverted with PoolQuarantined, and the same trade on the hookless twin went through. It did not go cleanly: our first attempt missed the grant window, and in the second we sent the grant before its manifest, so the pool was quarantined and our LP agent withdrew. We published the manifest afterwards and the pool reopened after a full notice period." [chain] `docs/evidence/m7-live-demo/README.md`.

**3:30 to 4:00. What is not done.** *Say, from the README "Caveats, and what is not done" list:* "The attacks ran in SNAPSHOT mode, with our own tokens and one burner key. We left the MANAGED pool quarantined; fifteen minutes after a quarantine, the first poke from anyone moves it to exit-only, by design, and we did not show that step. We have not shown on Sepolia a change made live before the notice period ends. The revert reasons come from replaying the call one block earlier. No external audit." [doc] `README.md`; [chain] `docs/evidence/m7-live-demo/README.md`.

## Judge Q&A

**Is this the real DOT or GALA token, or a mock?** Neither. They are our own test tokens (`ReplayDOT`, `ReplayGALA`) that reproduce the pattern, and a test stablecoin with no value. The transactions, the pools and the Uniswap v4 PoolManager are real, on Sepolia. [chain][doc]

**Is anything simulated?** The Sepolia transactions are not. The revert *reason* is not read from the mined transaction (a mined revert has none): we replayed the same call one block earlier and decoded it. The local suites are tests, labelled TESTED (LOCAL). [chain]

**What exactly does the hook check?** Before each swap it compares the token's current admin and minter sets and its code against the issuer's recorded fingerprint, and rate-limits net supply growth per window (F7). A mismatch reverts with `ControlDrift` (which field changed) or `VelocityExceeded`. [doc] README claims table; the DOT and GALA behaviours are [chain].

**Where does ENS come in?** The design: in MANAGED mode the issuer's notice is a text record in ENSv2, and the hook reads it in `poke`, `reopen` and the constructor, never in the swap path. What exists:
- **TESTED (LOCAL), against local ENS mocks:** that design, including "ENS is never read in the swap path" and the notice-period tests.
- **MEASURED (SEPOLIA):** the MANAGED setup (steps A1 to G3).
  - The issuer name `breakwater-demo.eth` was registered.
  - `breakwater.fields` and `breakwater.manifest` were written: txs `0x4075e3820799dbbabe96e2ec1b1703d05e63989b491ccc20c8f983b9b691f8ab` and `0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b`.
  - The MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` read the manifest from ENS in its constructor: deploy tx `0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb`, followed by a read-only check that it is ACTIVE with the manifest's hashes.

- **DEMONSTRATED (SEPOLIA), the live demo:** step H, an announced change promoted after T (HR-1 [`0xa956dee0…93d1`](https://sepolia.etherscan.io/tx/0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1), HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144)), and step I, an unannounced change reverting and quarantined (I3b [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28), I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56), I6a [`0x99431144…1b85`](https://sepolia.etherscan.io/tx/0x99431144848df2b8151f2d1db91ca706179c2c8ab299235b6d633eb425241b85)). Say plainly that attempt 1 missed the grant window and attempt 2 quarantined the pool by an operator error. [chain] `docs/evidence/m7-live-demo/README.md`; [local] tests pass.

**Why did the notice period tests only run locally?** They need a clock and manifest changes. The SNAPSHOT runs cannot show them. On Sepolia the MANAGED live demo showed the announced path: the change went live at F + 120 s and was promoted at F + 132 s, with T = 60 s. A change made live before T was not run on Sepolia, so that case is local only. [chain] `docs/evidence/m7-live-demo/README.md`

**Can an attacker get around it?** Yes in three documented ways, and we say so: (1) restore-before-swap: drift undone before the next swap or poke is not seen, and net supply growth is only rate-bounded by the F7 cap per window, so a mint of exactly the cap can repeat each window; (2) tokens whose code calls a replaceable ledger are not covered; (3) a role set grown past 10 pauses swaps. See README "Known limits". [doc]; the F7 limit is [local] only, not exercised on Sepolia.

**What does a swap cost with the hook?** 86,566 gas of overhead in the worst asserted local case (10 minters, not in pool), 89,546 when the F7 word is written, against a 105,000 target. A reverted attack used 264,203 gas (DOT) and 133,407 (GALA) on Sepolia. [doc] for the overhead (its gate test passed when we re-ran it on 2026-12-05); [chain] for the reverted gas.

**Deploying the hook cost 32 million gas. Is that a problem?** It is a one-time cost per pool: 32,204,326 and 32,195,006 gas on Sepolia, about 1,617 gas per runtime byte of the 19,909-byte hook, and the nodes mined a 44.5M gas limit. Our local estimate had been about 7M; the real figure is the Sepolia one. We did not investigate why the ratio is that high. [chain]

**Does it block liquidity removal?** The hook does not use a remove permission and never blocks removal; tested locally (A1, A2, A2b, A3, and the replays' LP-exit tests). Withdrawal is still subject to the token's own transfer rules. On Sepolia our LP exit agent withdrew its whole position from the quarantined MANAGED pool (A2-3 [`0x85c4e7b2…4996`](https://sepolia.etherscan.io/tx/0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996)). [local]; [chain]

**Who calls `poke`, and is there an LP agent?** Anyone can call `poke`; the hook has no owner. Two deterministic agents (no LLM) are on `main`: the keeper (`packages/keeper/`, 270 unit tests) and the LP exit agent (`packages/lp-exit-agent/`, 53 unit tests). On Sepolia, against the MANAGED hook, the keeper recorded manifests, promoted one after T, quarantined unannounced changes and reopened once; the LP agent withdrew its position. Never against the SNAPSHOT hooks. [local] `docs/evidence/agents-merged/`; [fork]

**Who controls the hook? One key played every role.** Yes: one burner key was deployer, issuer and attacker on Sepolia, a deviation from the plan that wanted separate holders. [doc]; the single sender on all four attacks is [chain].

**Why did the run have two sets of contracts?** A repeated command deployed the contracts twice; the first set is orphaned and unused (all six addresses have code on chain). The first signer also carried an EIP-7702 delegation and Sepolia refused its in-flight transactions, so the run moved to a fresh account. Both are recorded in `docs/evidence/m4-sepolia/phase2-summary.md`. [chain] code at the orphaned addresses and the delegation designator; [doc] for the sequence.

**Is the hook audited?** No audit is claimed anywhere in the repo. The repo has internal reviews and registered findings (`docs/m2-review-findings.md`). [doc]

**What would you do next?** The items in the README "Next steps":
- the MANAGED cases not run on Sepolia: a change made live before T, the hookless twin during PENDING, EXIT_ONLY;
- fixing the keeper's local anvil e2e test (first run: 1 of 3 passed; the failures are log-text assertions);
- a gas regression check in CI. [doc]

**How do I know the numbers are not made up?** `docs/sepolia-verification.md`: a read-only script re-reads 331 facts from Sepolia: 200 for the SNAPSHOT run (receipts, balances, pool state, supplies, revert data) and 131 for the MANAGED setup and live demo (receipts, events, timings, ENS text, revert replays, final state). The recorded run on 2026-12-06 gave 331 PASS, 0 FAIL (`docs/evidence/m5-verify/verify-output.txt`). Run it yourself. [chain]

## Do not say

- That the live demo went as planned. Attempt 1 missed the grant window; attempt 2 quarantined the pool by an operator error.
- That EXIT_ONLY, or a change made live before T, was shown on Sepolia.
- "The keeper protects the SNAPSHOT pools": it ran live against the MANAGED hook only.
- That the fork run's transactions are Sepolia transactions. They exist only on the local fork.
- "Audited", "production ready", "protects real tokens": none is claimed in the repo.
- "Blocks all mints": the F7 limit is bounded, not blocked.
- That the revert reason was read from the mined transaction.
- Any swap-overhead figure other than the ones above unless you re-read `docs/gas-report.md`.
