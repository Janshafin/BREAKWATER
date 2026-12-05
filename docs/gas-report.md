# Gas report: the real BreakwaterHook, P18/P19 prototypes, F7 cap versus pool depth

Branch `d1/gas-ci`, 2026-12-05. Local Foundry runs only: no network, no deployment.
`contracts/src/BreakwaterHook.sol` is unchanged.

- **Raw output:** `docs/evidence/m3/gas-*.txt`.
- **Labels:**
  - **MEASURED:** the real hook in a real run.
  - **ESTIMATE:** a prototype copy, or arithmetic on measured numbers.
  - **PROPOSED:** not decided.
- **Target:** 105,000 gas of overhead at the role cap, on the conservative path (decisions G-3a and G-3b). It is unchanged and was not tuned.

## Method (G7, `docs/gates.md` §G7)

**Overhead.** One cold swap through the hooked pool, minus the same cold swap through a hookless twin with the same liquidity.
- Pools are created in `setUp`.
- The measured swap runs in a later block than the hook's constructor (`vm.roll` + `vm.warp`, U-1).
- Every swap runs from one `vm.snapshotState()`, with every touched account cooled (`vm.cool`).
- The swap is an exact-input sell of 1e15 of the protected token.
- The twin is measured twice per cell, within ±100.

**Token and hook.**
- The hook is the real `BreakwaterHook`, deployed by the fixture helper `_deployHook`.
- The token is the fixture's plain U0 `MockAccessControlToken`. The HAS_EPOCH cells use the m3 suite's `EpochToken`, which is the same token plus `controlEpoch()`.
- Member order is controlled exactly. The first member of each role is given to the constructor, and only a role's sole member is ever removed, so the set is never reordered.

**Two settlement paths.**
- **In pool:** `PoolSwapTest`, with ERC-20 settlement.
- **Not in pool:** this cell cannot be built literally with the real hook, because its `beforeInitialize` reverts `SpecMismatch` for a pool that does not hold the token.
  - It is measured with a test-only router that settles both sides in ERC-6909 claims and makes no ERC-20 call. That is the case G7 says "not in pool" stands for ("claims settlement / middle hop").
  - `PoolSwapTest` cannot stand in for it, because it calls `balanceOf` on both currencies before `manager.swap`.
  - Check: the not-in-pool minus in-pool difference is 2,498–2,500 in every cell, against 2,516 on the G7 U0 stub.

**F7 write.** The real hook rewrites the F7 word only when `totalSupply` moved since the last observation. Every G7 stub figure included that write.
- Each cell with a minter is therefore measured twice: **steady** (no mint), and **F7 write** (a minter minted 1e18 after the snapshot).
- The gate test asserts that the word is unchanged in the steady case and changed in the write case.

## (a) The real hook: MEASURED

**Gate test:** `test_gas_worstCaseAtCap_notInPool_within105k` in `contracts/test/m3/HookGas.t.sol`, run `gas-hook-matrix.txt`. 10 minters (0 admins), descending addresses, not in pool:

| Case | Overhead | Target | Result | Headroom |
|---|---|---|---|---|
| steady | **86,566** | 105,000 | **PASS** | 18,434 |
| F7 write | **89,546** | 105,000 | **PASS** | 15,454 |

**The highest MEASURED MVP cell is not the asserted one.** HAS_EPOCH, 0+10 descending, not in pool, with an F7 write costs **92,450** (headroom 12,550).
- It is within 105,000, but only the matrix logs it; no test asserts it.
- HAS_EPOCH is a supported deploy policy (P17).

**Matrix:** `test_gas_matrix_logOnly`, report only. Overhead in gas, from the same run.

| Members (admins + minters) | Order | In pool, steady | Not in pool, steady | In pool, F7 write | Not in pool, F7 write |
|---|---|---|---|---|---|
| 1 + 2 = 3 | ascending | 36,047 | 38,546 | 39,027 | 41,528 |
| 1 + 8 = 9 | ascending | 60,170 | 62,669 | 63,150 | 65,650 |
| 2 + 8 = 10 | ascending | 64,179 | 66,679 | 67,160 | 69,659 |
| 0 + 10 | ascending | 64,258 | 66,757 | 67,239 | 69,738 |
| **0 + 10** | **descending** | 84,066 | **86,566** | 87,047 | **89,547** |
| 10 + 0 | descending | 84,067 | 86,565 | n/a (no minter, so no mint) | n/a |
| 0 + 10, HAS_EPOCH (F0 read) | descending | 86,970 | 89,469 | 89,951 | **92,450** |

The matrix's own F7-write measurement of the worst cell (89,547) differs by 1 gas from the gate test's (89,546). Both are in the same file.

**Derived (ESTIMATE, arithmetic on the table above, not in pool, steady; every formula is in `gas-derived-arithmetic.txt`):**

| Quantity | Value | How it is computed |
|---|---|---|
| Per member, ascending | about **+4,019 gas** | 1+2 → 2+8 |
| Worst sort order at the cap | **+19,809** | descending minus ascending, 0+10 |
| F7 write | **+2,980** | gate cells |
| HAS_EPOCH | **+2,903** | F0 read |
| Headroom, worst cell with HAS_EPOCH and an F7 write | 105,000 − 92,450 = **12,550** | |

**Against the G7 stub** (`docs/m2-decisions-needed.md` §1.0, MVP_U0, not in pool):
- At 2+8 the stub measured 67,572; the real hook measures 66,679 steady and 69,659 with an F7 write.
- At the worst case the stub measured 87,508; the real hook measures 86,566 steady and 89,546 with an F7 write.
- The stub always wrote F7. The real hook with an F7 write is +2,038 above the stub's worst case.

## (b) P18 and P19 prototypes: ESTIMATE

**Prototype:** `contracts/test/m3/proto/HookP18P19Proto.sol`. It is a copy of the hook with every change marked `PROTO`, and it is not the shipped hook. Same worst-case cell, not in pool. Runs: `gas-proto-p18p19.txt`, and `gas-proto-p18-sortedlist.txt` for the first P18 layout.

**What the prototype does:**
- **P18:** a live minter set that is a strict subset of the pinned set, with every other field equal, is not drift. Only the swap path is prototyped; `poke` would still quarantine on a shrink. The pinned set is stored as `mapping(address => bool)` plus an immutable count. The first layout, a sorted list, was dropped (see below).
- **P19:** exact-input sells of the token are counted in a leaky bucket in a **second storage word**.
  - The F7 word has no free bits: marker, 127-bit supply, 96-bit level, 32-bit timestamp.
  - The word starts nonzero, so each sell writes nonzero to nonzero.
  - The cap is a constructor argument, set to 1,000,000e18 here. **Exact-output sells are not counted** (see the open questions).
- **Copy drift:** with both features off, the prototype costs +73 over the real hook (86,639 against 86,566).

| Variant | Overhead | Minus the real hook (steady 86,566) | Headroom to 105,000 |
|---|---|---|---|
| Real hook, F7 write (reference) | 89,546 | +2,980 | 15,454 |
| Prototype, both off, steady (copy drift) | 86,639 | +73 | 18,361 |
| **P18, steady (no shrink)** | 86,628 | +62 | 18,372 |
| **P18, shrunk** (9 of the 10 pinned minters) | 102,536 | **+15,970** | 2,464 |
| **P18, shrunk + F7 write** | **105,518** | +18,952 | **−518 (over)** |
| **P19, steady** | 92,315 | **+5,749** | 12,685 |
| **P19, F7 write** | **95,296** | +8,730 | **9,704** |
| P18 + P19, steady | 92,315 | +5,749 | 12,685 |
| P18 + P19, F7 write | 95,296 | +8,730 | 9,704 |
| **P18 + P19, shrunk + F7 write** | **111,204** | +24,638 | **−6,204 (over)** |

- **P18 costs nothing until a minter leaves.** In the shrunk state every swap pays one cold SLOAD per live member, the active fh2 and one extra swapHash. The real hook reverts `ControlDrift(2)` in that state; the S-5 outage is asserted in `test_proto_p18_shrinkIsDriftOnTheRealHookOnly`.
- **The first P18 layout** stored the pinned minters as a sorted list and re-sorted the live set. In the shrunk state it cost **131,964 (+45,398)** (`gas-proto-p18-sortedlist.txt`). So the layout decides whether P18 is affordable.
- **P19 with HAS_EPOCH** (ESTIMATE, arithmetic in `gas-derived-arithmetic.txt`): the worst HAS_EPOCH cell with an F7 write (92,450), plus P19's cost over the prototype with both off (95,296 − 89,620 = 5,676), gives about **98,126**, a headroom of about 6,874. This combination was not measured directly.

## (c) F7 cap versus pool depth (local, ReplayDOT setup)

`contracts/test/integration/ReplayDOTCapDepth.t.sol`, run `gas-f7-cap-depth.txt`.
- **Setup:** the same pool as ReplayDOT, with an rDOT reserve of 196,097,858,423,690,397,085,633 raw (≈196,097.86) and an mUSD reserve of 987,262,184,075 raw (≈987,262.18).
- **Hook:** without HAS_EPOCH, with `velocityCap` overridden in the test only. `config/dot.json` is unchanged.
- **Attack:** Replay 1b (restore before the swap), minting exactly the cap.

| `velocityCap` (% of the rDOT reserve) | Cap (raw rDOT) | mUSD taken (raw) | Share of the mUSD reserve |
|---|---|---|---|
| 1% | 1,960,978,584,236,903,970,856 | 9,745,837,970 | **98 bps** |
| 2% | 3,921,957,168,473,807,941,712 | 19,301,143,155 | **195 bps** |
| 5% | 9,804,892,921,184,519,854,281 | 46,878,144,378 | **474 bps** |
| 10% | 19,609,785,842,369,039,708,563 | 89,506,265,119 | **906 bps** |
| *for reference:* the demo cap, 1,000,000 rDOT (about 509% of the reserve) | 1,000,000e18 | 824,995,527,879 | **8,356 bps** (`docs/replays.md`) |

Each figure is **per window**. The attack can be repeated every `velocityWindow`: bounded, not blocked (P7).

## (d) Decision for Jan

**Update 2026-12-05:** Jan's decision on this table is recorded in section (f) below. The table is kept as it was written.

The numbers are at the cap, worst sort order, not in pool. This section gives no recommendation; the choice is Jan's.

| Option | Gas cost (from the tables above) | Security effect | What the numbers allow |
|---|---|---|---|
| **Adopt P18** (F2 strict subset) | Free while nothing changed (+62, within copy drift). After a shrink: +15,970 steady, **105,518 with an F7 write in the same swap** (mapping layout, ESTIMATE) | Removes the S-5 outage: one `renounceRole` no longer pauses swaps. Removal only reduces power. No effect on a HAS_EPOCH token whose epoch moves on revoke, because F0 differs first (ReplayDOT is such a token). `poke` and the spec text must also change; only the swap path was prototyped | **Does not strictly fit** at the cap: the worst path (shrunk + F7 write) is 518 over 105,000. It fits (headroom 2,464) only if that combination is excluded or the layout gets cheaper |
| **Adopt P19** (per-window sell cap) | +5,749 steady; **95,296 with an F7 write** (ESTIMATE); about 98,126 with HAS_EPOCH (arithmetic) | Rate-bounds what a restore-before-swap or a balance credit can extract through THIS pool per window, whatever happens to `totalSupply`. It needs no `afterSwap`. It throttles large honest sells, does nothing for other venues, and in this prototype does not count exact-output sells | **Fits**: headroom **9,704** without HAS_EPOCH, about **6,874** with HAS_EPOCH (arithmetic). Needs a new spec parameter (an interface change, not approved here) |
| **Adopt both** | 95,296 without a shrink; **111,204** shrunk + F7 write (ESTIMATE) | The sum of both effects | **Does not fit** at the cap on the shrunk path (6,204 over) |
| **Adopt neither; document the limit** | 0. The real hook stays at **86,566 / 89,546** (MEASURED) | S-5 (a single renounce pauses swaps for at least T) and T12 / S-10 ("bounded, not blocked", repeatable each window) stay documented limits | Headroom stays free: **15,454** without HAS_EPOCH, **12,550** with HAS_EPOCH (both MEASURED cells) |
| **Resize the demo cap and pool depth only** | 0 gas; a parameter change in the demo spec and pool | Lowers the per-window extraction in proportion to cap / depth: 98 / 195 / 474 / 906 bps at 1 / 2 / 5 / 10% of the rDOT reserve, against 8,356 bps at the current demo cap. Still repeatable each window; does nothing for S-5 | Always allowed. It can be combined with any option above |

## (e) Sepolia observations (OBSERVED, one network, one date: 2026-12-05)

Source: `docs/evidence/m4-sepolia/` (`phase2-summary.md`, `3-n1-DOT.txt`, `3-n1-GALA.txt`). These are observations, not rules of Sepolia and not a gas model.

**1. Deployment gas per runtime byte (arithmetic on recorded numbers).** The total `gasUsed` of a deployment transaction divided by the runtime size of what it deployed:

| Contract | gasUsed (Sepolia receipt) | Runtime bytes | gas per byte |
|---|---|---|---|
| BreakwaterHook (DOT) | 32,204,326 | 19,909 (on chain) | 1,617 |
| BreakwaterHook (GALA) | 32,195,006 | 19,909 (on chain) | 1,617 |
| ReplayGALA | 9,045,017 | 5,033 | 1,797 |
| MockUSD | 4,160,145 | 2,451 | 1,697 |
| ReplayDOT | 9,359,478 | 5,164 | 1,812 |

- The token sizes (last three rows) come from the default-profile size table in `docs/evidence/m3/m1-gate-repro-deploy-v2.txt`. Sepolia used the `bytecode_hash = "none"` build, so those three ratios are approximate. The hook size is the on-chain size.
- **Checked on chain, 2026-12-05 (`docs/sepolia-verification.md`):** the three token rows use sizes from the default-profile table. The on-chain runtime sizes are ReplayGALA 4,992, MockUSD 2,410 and ReplayDOT 5,123 bytes (41 bytes smaller each), which gives 1,811, 1,726 and 1,826 gas per byte. The hook rows are exact. The range below is therefore about 1,600 to 1,830.
- So the observed cost is about 1,600 to 1,800 gas per runtime byte. The ratio is the whole transaction (constructor execution, calldata, storage writes and the code deposit together). It does **not** isolate the code-deposit charge, and the cause of the high ratio was not investigated. The usual EIP-170 deposit charge is 200 gas per byte, which would be 3,981,800 gas of the hook's 32.2M.
- Consequence for planning: the local estimate in the run sheet put each hook at about 7M gas; the real figure is about 32M. Budget a deployment from the Sepolia receipts, not from the local estimate.

**2. The 16,777,216 per-transaction gas cap was not enforced in these blocks.**
- The DOT hook deployment was sent with gas limit 44,482,224 and mined in block 12275554 (gasUsed 32,204,326). The GALA hook deployment was sent with gas limit 44,469,350 and mined in block 12275608 (gasUsed 32,195,006). Both are above 16,777,216 (EIP-7825).
- The block gas limit read at block 12275650 was 200,000,000 (`3-n1-DOT.txt`).
- This is an observation of two transactions at these blocks, not a statement about Sepolia's rules in general, and it says nothing about other networks.

**3. N1 values (the gas limit of the reverting attack; `eth_call` on Sepolia itself, no fork):**

| Replay | G_min | L = max(2 x G_min, G_min + 500,000) | Gas used by the mined revert |
|---|---|---|---|
| DOT (`ControlDrift` field 1) | 1,051,007 | 2,102,014 | 264,203 |
| GALA (`VelocityExceeded`) | 332,402 | 832,402 | 133,407 |

`G_min` is the smallest gas limit at which the hook's bounded calls still run: one gas below it, the inner error is no longer the expected one (`3-n1-*.txt`). It is not the gas the reverting transaction consumes, which is far lower. Both values were taken on `eth_call` against Sepolia, so they are MEASURED for that call and not a rehearsal on a fork.

## (f) Decisions recorded as Jan's (2026-12-05)

Recorded from Jan's brief for this docs change. Jan edits or removes any he disagrees with before this is merged.

1. **P18 and P19 are not adopted. The hook stays frozen.** The S-5 limit (a single `renounceRole` can pause swaps for at least T) and the T12 / S-10 limit (see 2) remain documented limits. Section (d) is closed on this basis.
2. **F7 limits are documented as "bounded, not blocked".** A mint of exactly the cap is accepted and can repeat each window. Only the cap size and the pool depth decide how much it can take (section (c)).
3. **HK-3 is accepted and documented as a known limit.** A heartbeat gap does not restart the notice period while the hook is QUARANTINED (`docs/evidence/m3/hook-stage2-findings.md`; pinned by `test_HK3_quarantinedPokeAfterGapKeepsFirstSeen_reopenNeedsFreshHeartbeat`). The hook can no longer prove that the manifest stayed published for all of T during a quarantine if nobody poked; `reopen` still re-reads ENS and still needs a fresh heartbeat. Tests R2 and R6 were not edited.
4. **A stale comment is a known stale comment and is not changed.** `contracts/src/interfaces/IBreakwaterHook.sol` line 101 still says "more than 8 role members". The enforced limit is 10 role members in total (decision P13, `test_C3_tenMembersInTotalDeploy_elevenAreUnsupportedToken`). The interfaces are frozen, so the comment stays.

## Open questions for Jan

1. **P18 scope.** `docs/interfaces.md` §11 says "a live minter **or admin** set". The P18 register entry and S-5 speak of F2 only. The prototype is F2 only, as the brief asked.
2. **P18 layout and the 518 gas.** Is the shrunk + F7-write path part of the gate? If it is, P18 needs a cheaper layout, or a gas target for the shrunk state that is explicitly accepted.
3. **P19 is under-specified.**
   - The §4 spec has no cap parameter.
   - Exact-output sells are capped in paired-out units, which needs a second cap or a conversion.
   - "Reuse the F7 word" is not possible as the word is laid out: all 256 bits are used.
   - Should the window be `velocityWindow`?
4. **The gate is not in CI.** `.github/workflows/ci.yml` runs the default profile (blocking) and builds and runs pending (non-blocking). It does not run m3 (where the gate test lives) or integration, and `forge fmt --check` covers only `src` and `test/m1`. No change was made to the workflow.
5. **The "not in pool" stand-in.** Should the gate keep ERC-6909 claims settlement as its definition of "not in pool" for the real hook?

## Not covered

- U2 tokens (refused at deploy).
- TA configurations (F3, F5, F6, F9 are not in the MVP).
- A real Safe.
- Exact-output swaps.
- P18 inside `poke`.
- Deployment, salt mining, network.
