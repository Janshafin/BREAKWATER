# Hook stage 1: findings, conflicts and open questions

Branch `d1/hook-core`. Raw output for every number is in `docs/evidence/m3/hook-stage1-*.txt`.

## Findings

**HK-1. Invariant I1 fails for a reason outside the hook (needs Jan).**
`invariant_M4_I1_removalNeverBlocked` fails with the shrunk sequence `removeLiquidity(1)`. The handler removes 1 wei of
liquidity. `PoolManager.modifyLiquidity` returns deltas `(0, 0)`, and the v4 test router `PoolModifyLiquidityTest`
(`lib/v4-core/src/test/PoolModifyLiquidityTest.sol:82-86`) then runs `assert(delta0 < 0 || delta1 < 0)`, which panics
(`Panic(1)`). The hook is never called in that trace (the hook has no remove permission). The handler records the panic as
`ghostRemovalBlocked`. This is a flaw in the pending handler (`PoolHandler.removeLiquidity` does not skip dust removals),
and it is not an approved expectation change, so I did not edit it. Options for Jan: (a) approve a handler fix that skips
removals whose deltas are zero (for example a minimum of 1e12 liquidity), or (b) treat panics from the router as not
hook-caused. Until then I1 stays red. Evidence: `hook-stage1-pending-run1.txt` and the trace quoted above.

**HK-2. I2, I3 and I4 pass vacuously at stage 1.** `poke()` and `reopen()` are stubs that revert, so the handler can never
change the state, and the ghost flags can never be set. They become meaningful only with stage 2.

## Conflicts between sources

- **Plan v3 is not on this machine.** The prompt's path is a placeholder, and no file named Plan v3 exists under `~` or in
  `~/Desktop/ethglobal-agentic-markets-research/` (the `BREAKWATER/` folder there is empty). `beforeSwap` therefore follows the
  repo's own restatement: `docs/interfaces.md` §10/§11, the pending tests, and BUILD_PLAN Step 15 / TECHNICAL_ARCHITECTURE §3
  for the order of steps. Step 15's text has the swap path promote a matured manifest after re-reading ENS. `docs/interfaces.md`
  §10 (Correction D) and tests D4/D5 replace that with `PromotionRequired()`, and the hook follows them. Please confirm against
  Plan v3 §F.2 steps 1-6 (open question 1).
- BUILD_PLAN Step 15 also lists `afterSwap`, `DYNAMIC_FEE_FLAG` and an F8/F9 swap path. `docs/interfaces.md` §10 item 6
  supersedes them: three flags, a static fee of 3000. Followed.

## Decisions I made inside the spec (please check)

1. **F0 (`HAS_EPOCH`) is implemented.** The prompt lists F1, F2, F4, F7 for `beforeSwap`, but `docs/interfaces.md` §2 lists
   `HAS_EPOCH` as MVP-deployable, and F7-c (P17) names `HAS_EPOCH` as the way to support tokens with a permissionless mint
   path. Without F0 that option would not exist. The pending fixture never sets the bit, so the only tests are mine
   (`test_F0_*`, with a small `EpochToken` mock). Remove it if you want the narrower scope.
2. **V13 uses `block.chainid`, not `spec.chainId`.** A spec cannot claim the testnet floor on mainnet.
3. **`spec.chainId` is hashed into `specHash` but not checked against `block.chainid`.** The V-rules do not list such a
   check, so I did not add one. A wrong value only gives a different `specHash`, which cannot match a manifest.
4. **The role cap at swap time** (P13): the admin set alone above 10 gives `FieldUnreadable(1)`; the total above 10 gives
   `FieldUnreadable(2)`; exactly 10 in total is readable (a change is then ordinary drift).
5. **Stage-1 `poke()` and `reopen()` revert with a hook-local error `NotImplementedYet()`.** It is declared in
   `BreakwaterHook.sol`, not in the interface, and goes away in stage 2.

## Open questions for Jan

1. Please check the `beforeSwap` order against Plan v3 §F.2 steps 1-6 (path missing, see above). Mine: state check
   (QUARANTINED, EXIT_ONLY) → live read (unreadable field reverts `FieldUnreadable`) → live == active, else
   `NoticeNotElapsed` / `PromotionRequired` / `ControlDrift` → F7 (`VelocityExceeded`).
2. HK-1: which option for the I1 handler?
3. F0 kept or removed (decision 1)?

## Not covered in stage 1

`poke`, `reopen`, promotion, quarantine, the F7 exit rules and events (stage 2). Gas, salt mining, the replay and the
G2-LIVE fork test (out of scope). Fuzzing of the hook itself (the libraries have fuzz suites; the hook has none yet).
