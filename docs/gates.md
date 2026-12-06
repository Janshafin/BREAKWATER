# M2 gate results

Each gate is a runnable command plus a recorded result. Raw output is under `docs/evidence/<gate>/`.
Status values: **PASS**, **FAIL** (with fallback status), **BLOCKED**. A **MOCK** never counts toward a live gate.
Gate code lives under `gates/` and is spike code, not Breakwater's implementation.

- **Run every M2a gate:** `gates/run-gates.sh`.
- **Compiler settings for every gate project:** the same as `contracts/foundry.toml` (solc 0.8.26, cancun, optimizer on, 1,000,000 runs, `via_ir = false`).
  - This matters for G7: its gas numbers come from the settings M3 will use.

| Gate | Status | Evidence |
|---|---|---|
| G2 manifest read | **PASS** (MOCK bounds + LIVE read-only fork) | `docs/evidence/g2/` |
| G3 HookMiner | **PASS** | `docs/evidence/g3/` |
| G5 upgrade path + T12 | **PASS, 38/38 in run 5 (2026-12-04)**, including the pinned known-limit test (P24 option (a), R29): `G5KnownLimitTrailer.t.sol` asserts that the frozen honest token whose trailer hash starts with `0xf4` **is refused**, and that the same code with another hash is accepted. The positive control now builds with `bytecode_hash = "none"`. Runs 3 and 4 were 34/35 (finding F-R3-1; see "Runs 3 and 4" and "Run 5" at the end). Before run 3: **PASS** (reads, same-tx property, refusals). **U0 only: U2 is refused at deploy (decision U2-a), which fixes S-1/S-1′** (`docs/evidence/g5/g5-u0-only.log`, 34/34; 35/35 after R2-1, run 2) · T12 is **bounded, not blocked** (scoped wording in §G5) · Q4 closed by the P6 walk + S-2 check (DECIDED) | `docs/evidence/g5/` |
| G7 gas feasibility | **PARTIAL.** After the decisions (P13: at most 10 members; U2-a: U0 only), the **asserted MVP gate is the U0 configuration at the cap, PASS**: 63,572 at 9 members and 67,639 at 10 with ascending members; **87,508 at 10 in the worst sort order** (≤ 105k, token not in pool; reviewer 2 R2-3). TA full (a U2-based record) is **141,157, FAIL as recorded**; 132,220 in pool, so it stays **INDETERMINATE** (MOCK Safe). The U2-based MVP and TA configurations remain as records of a refused class | `docs/evidence/m2-decisions/g7-figures.log` |
| G8 fingerprint E2E | **PASS** | `docs/evidence/g8/` |
| G1 ENS write (M2b) | **BLOCKED** (needs "APPROVE M2b"). Dry run on a local Sepolia fork: **PASS** | `docs/evidence/g1/` |
| G4 Trading API quote (M2b) | **BLOCKED** (needs "APPROVE M2b" + API key + Terms, which return HTTP 403 to us). Offline dry run: **PASS** | `docs/evidence/g4/`, `docs/evidence/g4-research/` |
| G6 LayerZero OFT hop | **NOT RUN** (out of scope per directive) | none |

> **After reviewer S (2026-12-03, after kickoff).** Reviewer S's findings are in `docs/m2-review-findings.md` §S.
> - **G5:** the U2 rows of this file hold **only for honest implementations**. S-1 (CRITICAL) shows that the ProxyAdmin owner can make every U2 read return the pinned values. **Since 2026-12-04 (decision P15 = U2-a), the deploy check refuses U2**, so S-1 can no longer fool deploy: `gates/g5/test/G5U0Only.t.sol`, `G5ReviewerS_S1*.t.sol` (renamed from `G5ReviewerS_OpenS1*.t.sol`).
> - **G7:** every non-NOOP figure is **+32 gas** after the S-4 stub fix: MVP **59,123**, no-F3/F9 **87,192**, TA full **140,651** (`docs/evidence/g7/g7-post-s4.log`). The figures quoted in the G7 section below are the pre-S-4 ones. Use the log and `docs/m2-decisions-needed.md` §1.1 for the current numbers.
> - **Final full run:** see "Final full run after reviewer S" at the end of this file.
> - **Superseded 2026-12-04:** the G7 figures in this callout. The current figures are in "Run after jan's decisions" at the end of this file.

---

## G3: HookMiner — PASS

**Command:** `cd gates/g3g7 && forge test --match-contract G3HookMinerTest -vv`
**Raw output:** `docs/evidence/g3/g3-forge-test.log`. Result: 11 passed, 0 failed, including one fuzz test at 1,000 runs.

**HookMiner import path:**
- `@uniswap/v4-periphery/src/utils/HookMiner.sol`, from v4-periphery `7ebd04b` (`contracts/deps.lock` line 8).
- The file's sha256 is in `docs/evidence/g3/hookminer-path.txt`.
- `MAX_LOOP = 160_444`.

**Deployer:** the canonical CREATE2 proxy `0x4e59b44847b379578588920cA78FbF26c0B4956C`.
- The forge test EVM already holds its 69-byte runtime, which the test asserts byte-for-byte. Nothing was etched.
- The deploy is a raw `call` to the proxy (`salt ‖ initcode`), not `new X{salt:}`. So the address really is CREATE2 from 0x4e59.
- The address is also recomputed independently from `keccak256(0xff ‖ deployer ‖ salt ‖ keccak256(initcode))`.

| Set | Flags | Salt (candidates tried) | Miner wall time (`vm.unixTime`) | Deployed (local EVM only) |
|---|---|---|---|---|
| Directive / BUILD_PLAN: `BEFORE_INITIALIZE \| BEFORE_ADD_LIQUIDITY \| BEFORE_SWAP \| AFTER_SWAP` | `0x28C0` (10432) | 28845 (28,846) | 171 ms | `0xAA7e…68c0` |
| Plan v3 core: `BEFORE_INITIALIZE \| BEFORE_ADD_LIQUIDITY \| BEFORE_SWAP` | `0x2880` (10368) | 69008 (69,009) | 388 ms | `0xdECb…e880` |

Miner wall times are the evidence-log values (`g3-forge-test.log`). An earlier unsaved run printed 176 ms and 394 ms, and that run's shell timing (5.45 s including compilation) was not saved, so it is not claimed.

**What the tests prove:**
- **Mined, deployed and validated.** For both sets, the mined address's low 14 bits equal the flags exactly.
  - BaseHook's constructor `validateHookAddress` passed at deploy.
  - `Hooks.hasPermission` matches for all 14 flags.
  - `getHookPermissions()` matches.
- **Smoke test on a real local PoolManager** (v4-core `Deployers`): initialise, add liquidity, swap both ways, remove liquidity.
  - The callbacks are counted, and `afterSwap` is called only on the 4-flag probe.
  - Removal succeeds with no removal flag, so the hook is not on the removal path.
- **Rejection:**
  - Every single-bit deviation (14 per probe, 28 in all) reverts with the exact data `HookAddressNotValid(target)`.
  - The named cases (an extra `beforeRemoveLiquidity`, an extra `afterSwap` on the 3-flag probe, a missing `beforeSwap`) are covered.
  - 3-flag code at a 4-flag-mined address reverts at the deployer with empty data, and nothing is deployed.
- **Fuzz (1,000 runs):** construction succeeds if and only if the low 14 bits equal the flags, checked against a bit-by-bit reference predicate.

**Limits:**
- The salts belong to the probe init code and the local PoolManager address. **They are not the M3 salt** (open item O8).
- M3 mines again against the real init code and the Sepolia PoolManager.

**Risks affected:** O8 (feasibility re-proven for both sets). Conflict **C1** (3 vs 4 flags) stays **NEEDS-APPROVAL**, and both sets are mineable.

**Fallback status:** none needed.

---

## G2: Manifest read — PASS

G2 has two halves, and they are reported separately because they prove different things.

### G2-MOCK (offline): the reader's bounds

**Command:** `cd gates/g2 && forge test --no-match-path 'test/fork/*' -vv`
**Raw output:** `docs/evidence/g2/g2-offline-mock.log`.
**Result:** 51 passed, 0 failed, across 3 suites:
- `G2BoundedCall`: 18 tests;
- `G2ManifestReader`: 32 tests, 6 of them fuzz at 1,000 runs each;
- `G2Invariant`: 1 invariant, 256 runs, 16,384 calls, 0 reverts.

**Everything in this half is MOCK** (`MockENSRegistry`, `MockENSResolver`, `MockGetterTarget`). It proves the bounds of our reader. It proves nothing about how ENS behaves.

| Directive case | Test | Result |
|---|---|---|
| success | `test_G2M_success` | ok, with exact hashes |
| empty record | `test_G2M_emptyRecordIsNotOk` | not ok, zero hashes. `readText` returns (ok, ""), so "unset" and "unreadable" are distinguishable |
| oversized record | `…oversizedRecordWithinMaxRetIsNotOk` (205 chars), `…AboveMaxRet…` (1,000 chars), `…validPrefixPaddedAboveMaxRet…` | not ok. A valid prefix with ≤ MAX_RET trailing bytes is accepted, exactly as `abi.decode` accepts it |
| reverting resolver | `…revertingResolverIsNotOk`, `…offchainLookupResolverIsNotOk` | not ok. CCIP-read is never followed |
| gas-griefing resolver | `…gasGriefingResolverIsNotOkAndBounded`, `…resolverJustUnderCapIsOk_justOverIsNot` | not ok. A looping resolver costs the caller **186,893 gas** on a 5M budget |
| huge returndata | `…oneMegabyteReturnBombIsNotOkAndBounded`, `…RevertBomb…` | not ok. A 1 MB return or revert bomb costs the caller **186,893 gas**, and nothing is copied |

**Also covered:**
- Every registry level in each hostile mode (REVERT, LOOP, DIRTY address word, SHORT, LONG, 1 MB RETURN_BOMB).
- Expired or missing names, codeless registries and resolvers, empty labels and a zero root.
- Malformed ABI offsets and lengths, uppercase hex, the version prefix, and all 12 fixed template positions.

**Fuzz (1,000 runs each):**
- The parser matches an independent reference parser (`G2Ref.refParse`, built on `vm.parseBytes32`) on arbitrary bytes and on single-character mutations.
- The manual two-level decoder accepts exactly what Solidity's `abi.decode(abi.decode(x,(bytes)),(string))` accepts, both ways, and never reverts.
- With arbitrary resolver output, `ok` implies a template-valid manifest.

**Invariant (`invariant_G2_readIsFailClosed`, fail-on-revert):** the fuzzer flips hostile modes on all four components and writes arbitrary, mutated or valid records. Three things hold throughout:
- `read` never reverts;
- `ok == (all components honest && the record is template-valid && its encoding fits MAX_RET)`;
- `!ok` always comes with zero hashes.

**Gas (caller-side, cold, measured):**

| Measurement | Gas |
|---|---|
| Bounded call, immediate return (control) | 7,967 |
| Looping callee at ENS_GAS (120k) | 127,597 (cap + 7,597 overhead; asserted ≤ cap + control) |
| Looping callee at GETTER_GAS (30k), 5M budget | 41,606 (≤ 5M/64 = 78,125, A-B4 holds) |
| MOCK resolver's honest cold `resolve()` | 30,699 |
| **Worst honest 3-label read** (each of 4 hops ~5k under ENS_GAS) | **566,317 ≤ 600k (A-MR3), margin 33,683** |
| Worst failing 3-label read (3 slow hops + looping resolver) | 491,675 |

**Correction to the builder's draft:**
- The first version of `test_G2B_loopAtEnsGasCostsAboutEnsGas` asserted `≤ ENS_GAS + 10k` with no control. It failed at 131,606. That figure was seen in the session terminal; **its raw output was not saved**.
- The test now cools both accounts, measures a control call on the same path, and asserts `≤ ENS_GAS + control`.
- This changed a test's tolerance, not the code under test.

**Design note:** A-B4's "≤ 5M/64" wording holds only at GETTER_GAS. At ENS_GAS, one griefing hop costs about ENS_GAS, and the bound that matters is A-MR3's 600k. That bound holds for 3 labels, but **not for 4 or more**: (n+1)·120k exceeds 600k at n = 4. So M3 must either cap labels at 3 or restate A-MR3 as `(n+1)·(ENS_GAS+8k)`. This is an approval item.

### G2-LIVE: read-only fork of ENSv2 on Sepolia

**Command:** `cd gates/g2 && forge test --match-path 'test/fork/*' -vv`
- Public RPC `https://ethereum-sepolia-rpc.publicnode.com`; no key, nothing broadcast.
- Fork at the latest block: **12263800** (first run) and **12263802** (evidence run). The block is logged in every test.

**Raw output:** `docs/evidence/g2/g2-fork-live-readonly.log`. Result: 7 passed, 0 failed.

**RootRegistry:** `0xB458D6a3a77919449d03e7A6903C26827c1eC43f`, the full address.
- Two sources agree: `contracts-v2@07e55a0` `deployments/sepolia/RootRegistry.json`, and the ENS docs' "Sepolia (ENSv2)" section. See `docs/evidence/g2/ens-docs-deployments-extract.txt`.
- The live bytecode equals `07e55a0` with immutables masked (`live-bytecode-vs-07e55a0.txt`).

| Live fact | Test | Observed |
|---|---|---|
| `root.getSubregistry("eth")` == ETHRegistry `0xD4eB…4B4` | `test_G2F_chainAndRootRegistryWiring` | yes |
| 2-level walk + `resolve()` through **our spike reader** | `test_G2F_twoLevelReadThroughSpikeReader` | `crymeow.eth` `com.twitter` = `hhhhhh` |
| **3-level walk** + `resolve()` through our spike reader | `test_G2F_threeLevelReadThroughSpikeReader` | `auditor.mysteryshopper-x402.eth` `agentmarket.role` = `auditor`, resolver `0x5DdA…A2A2` |
| Missing `breakwater.manifest` on a live name is fail-frozen | `test_G2F_missingManifestIsFailFrozenLive` | ok = false, zero hashes; `readText` = (ok, "") |
| Unregistered label | `test_G2F_unregisteredNameIsNotOkLive` | not ok |
| **The live resolver ignores the `node` inside `text(node,key)`** | `test_G2F_liveResolverIgnoresNodeInsideData` | the same text with `node = 0` |
| Cold gas of live calls (via the bounded call) | `test_G2F_coldGasOfLiveCallsAgainstEnsGas` | root hop 8,101 · eth hop 8,101 · sub `getResolver` 13,845 · **`resolve()` 19,784** · sum **49,831** |

**What G2-LIVE does NOT prove:**
- **Writing our own records.** That is G1, which is BLOCKED.
- **That our own names will resolve this way.** The names read here belong to third parties, and their records can change.
- **The `TextUpdated` / `TextChanged` topic on our writes.** The topic hashes are in `text-event-topics.txt`, but no write was made.

`cast-crymeow-settext-tx.txt` is a read of an **existing third-party** transaction, and `cast-crymeow-settext-simulation.txt` is an `eth_call` **simulation**. Neither is a write by us, and neither counts toward G1.

### G2 findings for approval

- **F-G2-1 (resolver ignores `node`).**
  - The live PermissionedResolver keys by the DNS name, so the `node` inside `text(node,key)` binds nothing on the live deployment.
  - The spec hashes `ensNode` (specHash parameter 26, `docs/interfaces.md` §3), **not** the DNS-encoded name the hook actually sends.
  - A hook whose stored `dnsName` and `ensNode` disagree would therefore read one name while its specHash commits to another.
  - **Proposed fix:** the M3 constructor requires `namehash(dnsName) == ensNode`, and/or the DNS name becomes a hashed spec parameter.
  - **NEEDS-APPROVAL** (it changes the constructor's validity rules), proposal P9.
- **F-G2-2 (A-MR3 holds only for ≤ 3 labels).** Covered in the design note above. **NEEDS-APPROVAL**, proposal P10.
- **F-G2-3 (ENS_GAS has headroom).**
  - The live cold `resolve()` costs 19,784, about 6× under the 120k cap.
  - The cap could be lowered to reduce griefing cost on `poke()`. That would change a PROPOSED constant, so it is **NEEDS-APPROVAL** (P11).
  - Recommendation: keep 120k, because resolver implementations can be upgraded.

**Risks affected:** O3 and Q2 are answered. Devil's advocate #2 and #6 are now evidenced (§8 of the assessment).

**Fallback status:** none needed. Snapshot-only mode was **not** adopted.

---

## G5: Upgrade path and T12 — PASS for the gate; two design findings for approval

> **Decided and applied 2026-12-04 (jan's directive of 2026-12-03; in-session answer "U0 only").**
> - `G5Reader.assertReadable` (what the constructor would run) accepts **U0 only** (with code, since R2-1), through the P6 walk with the S-2 7702 check. U2 is refused with the designed error `UnreadableUpgradePath`; U1, U3 and U4 are refused exactly as before.
> - Tests (`gates/g5/test/G5U0Only.t.sol`): a U2 proxy is refused; the same proxy declared U0 is refused; after S-1 (`upgrade(Evil)` + `changeProxyAdmin(outsideWallet)`) no class 0–4 and no U0 declaration is accepted; a plain token is accepted; a wrong pin is refused; U1/U3/U4 are unchanged.
> - Expectation changes, each with the reason U2-a: `test_G5_U2_realSetupIsRefusedAtDeploy` (was `…assertReadableAcceptsTheRealSetup`) and `test_G5_Q4_uupsDeclaredU0IsRefusedAndItsUpgradeWouldBeInvisible` (was `…IsAccepted…`). The S-1/S-1′ tests are now `test_S1_FIXED_…`, `test_S1b_FIXED_…`, `test_S11_FIXED_…`, `test_S12_FIXED_…`.
> - Run: **34 passed, 0 failed** (`docs/evidence/g5/g5-u0-only.log`); **35/35 after reviewer 2's R2-1 fix (U0 must have code; `test_U0Only_R2_1_codelessAndPrecompileRefused`), run 2**. The U2 library-level rows below remain as MEASURED records of a refused class.

> **Amended after reviewer S (DOCUMENTED, not fixed):**
> - "`changeProxyAdmin` makes the read `FieldUnreadable(4)` (A-U2)" and the refusal row "direct-admin UUPS declared U2 → refused" hold **only when the implementation is honest**.
> - An implementation that answers `implementation()`/`admin()` itself defeats both (S-1, S-1′). So T12(a) "BLOCKED by F4" also holds only for honest implementations.
> - Recorded as passing negative tests: `test_S1_OPEN_…`, `test_S1b_OPEN_…`, `test_S11_OPEN_…`, `test_S12_OPEN_…` (since 2026-12-04 these are the `_FIXED_` deploy-refusal tests above).
> - The Q4 candidate now also refuses EIP-7702 accounts (S-2, FIXED, `test_S2_FIXED_…`). `scan`'s cost is unchanged.
> - Not claimed (S-12): facade tokens that CALL an owner-settable ledger; the U2 implementation's own code; contract role members whose internals change.
> - Current log: `docs/evidence/g5/g5-local-post-s.log`, **28 passed** (22 original + 6 reviewer-S).

**Commands:**
- `cd gates/g5 && forge test -vv` (local forge EVM);
- the same suite against a **fresh local anvil node**: `anvil --port 8547 --silent` (stdout discarded, so no dev keys are captured), then `forge test --fork-url http://127.0.0.1:8547 -vv`.

**Raw output:** `docs/evidence/g5/g5-local.log` and `docs/evidence/g5/g5-anvil.log`. Each run: **22 passed, 0 failed** (2 suites, including one fuzz at 1,000 runs).

**Tokens and drivers:**
- The tokens are **MOCK** (`G5MockToken*`).
- The proxies are the **real vendored OZ 4.9.6** `TransparentUpgradeableProxy`, `ProxyAdmin` and `ERC1967Proxy`/`UUPSUpgradeable`, and the **real OZ 5.5.0** `TransparentUpgradeableProxy`.
- The swap-time check is `G5StubSwapGuard`, a **STUB** of the v3 MVP checks (F4, F2, F7), not the hook.
  - F7 is modelled as a per-transaction cap: no time passes inside one transaction, so a leaky bucket reduces to its cap.
  - F8 and F9 are absent because they are cut from the MVP.

### Reads from a contract (OZ 4.9.6 U2)

| Read | How it is cross-checked |
|---|---|
| `EXTCODEHASH(proxy)` | `proxy.codehash` |
| `ProxyAdmin.getProxyImplementation(proxy)` | the raw ERC-1967 implementation slot (`vm.load`) |
| `ProxyAdmin.getProxyAdmin(proxy)` | the raw ERC-1967 admin slot |
| `ProxyAdmin.owner()` | the expected owner |
| `EXTCODEHASH(ProxyAdmin)` | `admin.codehash` |
| live fh4 | equals M1 `FingerprintEncoding.hashF4U2(...)` of the tuple |

### The property the design depends on

`test_G5_U2_upgradeChangesReadInSameTransaction`: one external call reads fh4, runs `ProxyAdmin.upgrade` and reads fh4 again.
- **fh4 changes within the same transaction.**
- `EXTCODEHASH(proxy)` does **not** change.

Also covered:
- an ownership transfer changes fh4;
- `changeProxyAdmin` makes the read `FieldUnreadable(4)` (A-U2);
- the token codehash is checked first, giving `ControlDrift(4, pinned, live)` with raw codehashes (A-U1).

### Refused classes (designed deploy-time error `UnreadableUpgradePath()`)

| Class | Test | Result |
|---|---|---|
| Direct-admin UUPS (OZ 4.9.6 `ERC1967Proxy`) declared **U2**, with aux = an admin account, the proxy itself, or a real ProxyAdmin | `test_G5_refuse_directAdminUupsDeclaredU2` | refused |
| **OZ 5.5.0** transparent proxy declared U2 (its own ProxyAdmin has no `getProxyImplementation`) | `test_G5_refuse_oz5TransparentDeclaredU2` | refused at deploy; `FieldUnreadable(4)` at read |
| A foreign ProxyAdmin that does not administer the token | `test_G5_U2_foreignProxyAdminIsRefused` | refused |
| Non-MVP classes U1, U3, U4, 5, 255 | `test_G5_refuse_nonMvpClasses` | refused |

### Q4: a UUPS proxy declared U0 — the gap is real

`test_G5_Q4_uupsDeclaredU0IsAcceptedAndItsUpgradeIsInvisible` shows the current design **accepts** it. After a real UUPS `upgradeTo`, the U0 fh4 is **unchanged**, so the upgrade is invisible to F4.

**The candidate fix, a deploy-time opcode walk for DELEGATECALL/CALLCODE (`G5BytecodeWalker`):**
- **Detection:**
  - It finds the opcode in the OZ 4.9.6 TUP and in `ERC1967Proxy`.
  - It ignores `0xf4` inside PUSH data.
  - It matches a plain-Solidity reference sweep over 1,000 fuzz runs.
  - It does not flag the plain MOCK token.
- **Cost on max-size code (EIP-170, 24,576 bytes, measured):**
  - all one-byte instructions: **2,982,332 gas** (`scanLive`: 4,850,113);
  - PUSH32 chains: 98,781 gas.
  - **The m2-assessment hypothesis of ≤ 1.5M is REFUTED.** About 3.0M is a one-time constructor cost, under 1/4 of the EIP-7825 per-transaction cap of 2^24 (the activation date is still to be verified at M3).
- **False refusal:** a plain OZ 5.5 `ERC20 + Multicall` token is refused (its DELEGATECALL is at offset 2343 of 3369 bytes; scan gas 141,775). That is fail-safe, but it reduces coverage.

### T12 restore-before-swap: measured outcomes (measured against the STUB swap check `G5StubSwapGuard.checkSwap()`, not a v4 swap through a real hook; one transaction each)

The attacker holds **both** keys: the ProxyAdmin owner and the token's `DEFAULT_ADMIN_ROLE`. CAP = 1,000e18.

| Case | Sequence in one tx | Outcome | Test |
|---|---|---|---|
| (a) | upgrade → mint → swap | **Swap reverts** on F4 for an honest implementation: `ControlDrift(4, pinnedFh4, liveFh4(evil))`. S-1 defeats it with one extra call. Not reachable for an accepted token under U2-a | `test_G5_T12a_upgradeMintSwap_isBlockedByF4` |
| (a′) | upgrade → mint → downgrade → swap | **BOUNDED by F7 only**: CAP passes; CAP+1 gives `VelocityExceeded(CAP+1, CAP)` | `…T12a2_…` (2 tests) |
| (b) | grant minter → mint → revoke → swap | **BOUNDED by F7 only**: the same CAP / CAP+1 split; F2 is restored | `…T12b_…` (2 tests) |
| (c) | upgrade to an implementation that credits a balance **without touching `totalSupply`** and rewrites the ERC-1967 slot itself → swap | **UNBOUNDED**: the attacker holds 1e30 (10^12 × CAP), `totalSupply` is unchanged, the implementation is restored, F4 and F2 equal their pins, and the swap check passes. Not reachable for an accepted token under U2-a; this result is why U2 is refused | `test_G5_T12c_stealthCreditRestoreSwap_isUNBOUNDEDinMvp` |

**Conclusion (MEASURED, kept):** T12(c) confirmed Plan v3 §H for U2 tokens, and contradicted RISK_REGISTER T12's "bounded for legacy tokens".

### T12 wording (DECIDED, P7: jan, 2026-12-03, "describe it as bounded, not blocked, in every doc")

This replaces the earlier pitch rule "never say bounded". Restore-before-swap is **bounded, not blocked**, scoped as follows:
- **Mint and role-change path (T12(b), MEASURED):** on an accepted (U0) token, a minter that is granted, used and revoked between two observations is not detected. The **net `totalSupply` increase between observations** is **rate-bounded by the F7 cap per window, and repeatable each window** (S-10), so the total over many windows is not bounded. Mints offset by burns in the same window are not counted (reviewer 2, R2-6). Never say "blocked".
- **Upgrade paths (T12(a), (a′), (c)):** the MVP accepts U0 only, with code, and refuses every other class at deploy (U2-a; the P6 walk with the S-2 check; R2-1). These paths are therefore **not reachable through proxy patterns**. A CALL-based facade (S-12, not claimed) is accepted as U0 and re-opens them: swapping its ledger gives (a)/(a′) bounded by F7 only and (c) unbounded (reviewer 2, R2-2, CONFIRMED). The measured (c) result stands for U2.
- **Not bounded:** balance credits that leave `totalSupply` unchanged. F7 sees only `totalSupply`. On a U0 token this needs a facade whose pinned code reads an owner-settable ledger (S-12, not claimed) or code that is a backdoor itself.
- **Pitch line:** "Breakwater detects control-plane drift that persists to an observation (a swap or a `poke`). Drift undone before then is not detected; the net supply it adds is rate-bounded by the F7 cap per window and repeatable each window. Balance credits that do not change `totalSupply`, and tokens whose code CALLs a replaceable ledger, are not covered."
- No mitigation is approved: three flags are kept (P5 DECIDED), so no F8; the per-window sell cap (P19) stays OPEN.

### G5 findings for approval

- **F-G5-1 (T12(c) unbounded in the MVP):** wording change in the pitch and RISK_REGISTER, and/or reinstating F8 (needs `afterSwap`, which is C1). **DECIDED: wording, three flags** (P7, P5; above). RISK_REGISTER is outside this repository: jan must apply the wording there.
- **F-G5-2 (Q4 gap is real):** adopt the opcode walk (about 3.0M at deploy worst case; refuses Multicall tokens) and/or the off-chain ERC-1967 slot check. **DECIDED: the walk with the S-2 check** (P6).
- **F-G5-3:** A-U5 (ProxyAdmin codehash drift at read time) is implemented in the spike as `ControlDrift(4, pinned[1], live)`, mirroring A-U1. The spec names no error for it. **Moot under U2-a; not ruled on (OPEN, P12).**

**Fallback status:** "refuse U2" (BUILD_PLAN G5 fallback) was not adopted in M2. **It is adopted since 2026-12-04 by decision P15 = U2-a.**

---

## G7: Swap-path gas feasibility — PARTIAL (revised after review U-1 to U-3)

> **Amended 2026-12-04 (decisions P13 and U2-a; P22). MEASURED in `docs/evidence/m2-decisions/g7-figures.log`, from a clean tree.**
> - **Cap (P13):** `G7StubHook` refuses more than 10 admins + minters in total with `FieldUnreadable(2)`. `G7RoleCapTest`: 9 and 10 members are accepted and swap on both paths; 1 + 9 is accepted; 2 + 9 and 1 + 10 are refused at deploy (`pin()`); a set grown to 11 after deploy makes swaps revert `FieldUnreadable(2)` while LP removal succeeds.
> - **Worst case at the cap (reviewer 2, R2-3):** the fixtures list members in ascending order, the best case for the F1/F2 insertion sort. The asserted test now also measures 10 members of one role in descending order: **87,508 (0+10) and 87,504 (10+0), PASS ≤ 105,000**. This is the figure to quote at the cap; headroom is 17,492 (`docs/evidence/reviewer-2/g7-after-r2-fixes.log`). Above the cap the error is `FieldUnreadable(2)`, or `(1)` when admins alone exceed 10 (R2-4).
> - **New configuration `MVP_U0`** (F1, F2, F4-U0 = EXTCODEHASH of a non-proxy token, F7). This is the asserted MVP gate now, `test_G7R_u0MvpAtCap_within105k`, token not in pool: **63,572 at 9 members, 67,639 at 10, PASS ≤ 105,000** (target not tuned). Matrix: 39,134 / 63,529 / 67,572 not in pool and 36,620 / 61,015 / 65,056 in pool at 3 / 9 / 10 members; **+4,062 gas per member**.
> - **U2-based configurations (records of a refused class):** MVP 59,450 at 1 + 2 (asserted test) and 92,027 at 10 members; TA without F3/F9 87,590 at 1 + 2 and **120,181 at 10 (over 105k)**; TA full **141,157 (FAIL as recorded)**, 141,235 / 132,220 matrix, 173,896 at 10. A U0 variant of the TA configurations was not measured. U2 slope: +4,660–4,665 per member.
> - **Drift of the recorded figure:** 140,651 → 140,881 (+230: the total-cap check and `_f4U2` refactor) → **141,157** (+276: P22's empty-return check on every strict read). The runner's needle pins 141157.
> - `test_S_LPexit_…` now uses 1 + 10 members (`elevenMembers`), because 9 minters are within the cap.

> **Amended after reviewer S:**
> - **S-4 fixed in `G7StubHook._f7`:** the marker bit moved to 255, and supply ≥ 2^127 gives `FieldUnreadable(7)`. This adds **+32 gas** to every non-NOOP cell (log `docs/evidence/g7/g7-post-s4.log`).
>   - Asserted: MVP 59,123, no-F3/F9 87,192, TA full **140,651 > 135,000 (FAIL as recorded)**.
>   - Matrix: 8+8 MVP 119,586 / 110,574; TA full 140,729 not in pool / 131,720 in pool.
>   - The per-member slope (+4,654–4,659) and the in-pool delta (9,009–9,011) are unchanged.
> - The tables below keep the pre-S-4 figures for the record.
> - New suite `G7ReviewerSTest`, always run with `--match-test test_S`: S-4 fixed (2 tests + 1 control), S-3 and S-5 recorded gaps, and LP removal verified at 9 minters.

**Commands:**
- `cd gates/g3g7 && forge test --match-contract 'G7GasTest|G7GasRevisedTest' -vv`
- **Raw output (current):** `docs/evidence/g7/g7-postreview.log`
  - `G7GasTest`: 6 passed, **1 failed** (`test_G7_taFull_within135k`, the recorded honest FAIL).
  - `G7GasRevisedTest`: 1 passed (report-only matrix).
- **SUPERSEDED:** `docs/evidence/g7/g7-forge-test.log`, the pre-review run. It is kept for the record; its numbers are **2,800 low** (U-1). Do not quote it.

**What is measured:** overhead = cold swap gas through a **STUB** hook minus cold swap gas through the **hookless twin**, on a real local v4 PoolManager (v4-core `Deployers`), with a 1e15 exact-input swap. This is the TA §4 definition.
- The stub measures **gas only**. No gate shows a v4 swap reverting on drift; that is M3.

**Method:**
- Every pool is created in `setUp`, which is a separate transaction.
- **The measured swap is in a later block than `pin()` (12 s warp; review fix U-1).** `test_G7_f7WriteChangesTheBucketSlot` proves two things: without the warp, the F7 SSTORE was a same-value write; with it, the write is a real nonzero → different-nonzero change.
- Each swap runs from the same `vm.snapshotState()` with every involved account and its storage cooled (`vm.cool`).
- The twin is measured twice per case; the tolerance is ±100. The few-gas difference between the two runs has **no established cause** (U-7: the earlier "memory growth" explanation was withdrawn).
- The twin baseline was 146,965 in the post-review run, against 146,925 before. That 40-gas shift has no established cause either; each overhead is taken against the twin **of the same run**.

**Corrections:**
- **First run, method error.** The hooked pools were created inside the test, and the cheaper of two twin swaps was taken. That baseline differed by 24,867 gas from dirty-slot pricing. Those numbers (160,716 and 107,257) are **invalid**. They were seen in the session terminal; **the raw output was not saved**.
- **Second run, same-value write (U-1).** MVP 56,291, no-F3/F9 84,360 and TA full 137,819 were each **2,800 low**, because `pin()` and the measured swap ran at the same `block.timestamp`. Superseded by the table below.

**The stub's reads:** `G7StubHook.sol`, every read a bounded STATICCALL (30k gas cap, 1,024-byte return cap).

| Field | Reads |
|---|---|
| F1 | `getRoleMemberCount` + n members (DEFAULT_ADMIN_ROLE), via the M1 `hashF1Admins` |
| F2 | `getRoleMemberCount` + n members (MINTER_ROLE), via `hashF2` |
| F3 | MOCK Safe: 4 × `getStorageAt` (singleton, guard, fallback handler, module guard), `getOwners` (3), `getThreshold`, `getModulesPaginated` (1), plus EXTCODEHASH(singleton) |
| F4 U2 | 2 × EXTCODEHASH plus 3 ProxyAdmin getters, on the real OZ 4.9.6 TUP + ProxyAdmin |
| F5 | MOCK LZ endpoint `delegates` |
| F6 | 2 eids × (`getReceiveLibrary` + `receiveLibraryTimeout`) |
| F7 | `totalSupply` + bucket arithmetic + one cold nonzero → different-nonzero SSTORE |
| F9 | 2 × `balanceOf(custody)` |

All of it is then compared against M1 `FingerprintEncoding.swapHash` and a pinned swapHash (cold SLOAD).

**ENS:** not on the swap path (Correction D).
- G2-LIVE measured **49,831** gas for a cold 3-level walk plus `resolve()`, within TA's "about 40–70k".
- **Caveat:** that read returned a 7-character third-party record. A 204-character manifest `resolve` is estimated at 50,485 by `eth_estimateGas` (warm, including 21k intrinsic gas and calldata; G1 dry run).

### G7 result A: the asserted gate (`G7GasTest`)

Token **not** a pool currency, 1 admin + 2 minters, 3 flags.

| Configuration (STUB hook) | Hooked cold swap | Overhead vs twin | Target (unchanged) | Result |
|---|---|---|---|---|
| NOOP hook (3 flags) | 151,666 | **4,701** | — | the cost of having a hook |
| NOOP hook (4 flags, no-op `afterSwap`) | 153,894 | 6,922 | — | **`afterSwap` adds 2,221** (C1) |
| **Plan v3 MVP** (F1, F2, F4-U2, F7) | 206,056 | **59,091** | ≤105k | **PASS at 1+2 members** (margin 45,909) |
| MVP + no-op `afterSwap` | 208,282 | 61,317 | — | — |
| TA without F3/F9 (MVP + F5 + F6, 2 eids) | 234,125 | **87,160** | ≤105k | **PASS at 1+2 members** (margin 17,840) |
| **TA full** (+F3 Safe, +F9 2 custody) | 287,584 | **140,619** | ≤135k | **FAIL (+5,619, +4.2%)** |

### G7 result B: report-only matrix (`G7GasRevisedTest`; review findings U-2 and U-3)

Overhead vs the twin of the same pair. "In pool" means the protected token is a pool currency, settled by ERC-20 transfer (`Deployers` default). "Not in pool" stands for ERC-6909 claims settlement or a middle hop, where the token is never transferred.

| Members (admins + minters) | Token | MVP | TA without F3/F9 | TA full |
|---|---|---|---|---|
| 1 + 2 | not in pool | 59,046 | 87,110 | **140,697** |
| 1 + 2 | **in pool** | **50,035** | **78,100** | **131,688** |
| 3 + 4 | not in pool | 77,649 | **105,725** | 159,325 |
| 3 + 4 | in pool | 68,638 | 96,715 | 150,315 |
| 8 + 8 (stub cap) | not in pool | **119,554** | 147,650 | 201,275 |
| 8 + 8 (stub cap) | in pool | **110,542** | 138,638 | 192,263 |

**Asserted** in `test_G7R_matrix`:
- in pool < not in pool in every cell, by 9,009–9,012 gas;
- overhead rises with member count, by 4,654–4,659 gas per extra member;
- the F7 write changes the slot in every case.

**Honest reading (facts only; the verdicts that need a decision are on the approval list):**
- **The member count dominates.**
  - "PASS" for the MVP and for no-F3/F9 holds only for the 1+2 fixture.
  - At the stub's own 8+8 cap, **the MVP fails 105k on both paths**.
  - Linear in the measured slope (DERIVED from 3 measured points, not measured at every n), the 105k budget allows these total member counts:

    | Configuration | Not in pool | In pool |
    |---|---|---|
    | MVP | ≤ 12 | ≤ 14 |
    | no-F3/F9 | ≤ 6 | ≤ 8 |

  - Proposal **P13**.
- **TA full depends on the settlement path:**
  - **131,688 (under 135k)** with a direct ERC-20 settle;
  - **140,697 (over)** with claims or a middle hop;
  - both with a **MOCK** Safe, which is cheaper than a real one (no proxy delegatecall, no linked-list walk).
  - The earlier argument "it fails even with a MOCK Safe, so it fails" **does not hold on the direct path**.
  - With a real Safe 1.4.1 unmeasured (not vendored, so measuring it needs a new dependency, which needs approval), the TA-full verdict is **INDETERMINATE**.
  - The asserted gate keeps the **conservative** path, not in pool. Which path defines the gate is the user's decision.
- **Margins not in the stub (PLAUSIBLE, from review; not measured):**
  - **U-4:** the real `beforeSwap` must also read pool state, at least one more cold SLOAD (+2,100), or about +4.2k on the PENDING path, unless State is packed into the bucket word.
  - **U-5:** the MOCK LZ endpoint always returns an explicit library; a real EndpointV2 default-library fallback may add about +2,100 per eid.
- **Liveness (U-9, PLAUSIBLE):** the stub reverts every swap with `FieldUnreadable` when a role has more than 8 members, or when a getter needs more than 30k gas (for example, a Safe with many owners). This is permanent, even after notice. Part of P13.
- **Candidate cuts if F3 returns** (NEEDS-APPROVAL; the targets are not changed by me):
  - move F3 to the trip tier or to `poke()`;
  - cap the Safe owners and modules;
  - or restate the target from a real Safe measurement at M3.

**Risks affected:** devil's advocate #3. C1: `afterSwap` costs 2,221 gas as a no-op; any real F8 logic comes on top. Mineability is not a criterion for C1, since any 14-bit flag set mines in about 16k expected tries (U-8).

**Fallback status:** none adopted.

---

## G8: Fingerprint end to end — PASS

G8 has three parts.

### 1. The 15 golden vectors, Solidity vs TypeScript vs `cast`

`packages/fingerprint/vectors.json` sha256 is `8255158d…4fda2`, unchanged since M1 (`docs/evidence/g8/vectors-sha256.txt`).

| Command | Result | Log |
|---|---|---|
| `cd contracts && forge test --match-path test/m1/FingerprintVectors.t.sol -vv` | 1 test over the 15 vectors, PASS | `golden-forge-vectors.log` |
| `cd packages/fingerprint && npx vitest run test/vectors.test.ts` | 135 tests passed | `golden-vitest-vectors.log` |
| `cd packages/fingerprint && npm run -s check:cast` | **15/15 cases match**, constants match, 253 `cast` invocations | `golden-cast-check.log` |

### 2. On-chain fingerprint contract (Solidity, local EVM)

**Command:** `cd gates/g8 && forge test -vv` (`g8-forge-test.log`). Result: 15 passed, including one fuzz at 1,000 runs (grant order does not change the hashes).

`G8OnchainFingerprint` reads the raw fields from a real OZ 4.9.6 TUP + ProxyAdmin and a MOCK ENS registry/resolver, then hashes them **on chain** with M1 `FingerprintEncoding`. The tests check four things:
- the hashes equal an independent encoding;
- each mutation changes exactly the expected hashes;
- the manifest round-trips through the MOCK resolver;
- the code fails when there is no resolver or too many role members.

### 3. TypeScript vs Solidity against live local chain data

**Command:** `npx tsx gates/ts/scripts/g8-e2e.ts --port 8548`. It uses a silent anvil (`stdio: "ignore"`, `--silent`), unlocked dev accounts by address only, and no key material.
**Log:** `docs/evidence/g8/g8-e2e.log`. Machine-readable result: `docs/evidence/g8/e2e-result.json`.
**Result:** **`G8 RESULT: PASS (0 failed checks)`**, with 145 checks reported `ok`.

**What the run did:**
- **Deployments:** the REAL OZ 4.9.6 proxy stack, a MOCK ENS registry and resolver, and `G8OnchainFingerprint`.
- **Role grants:** admins and minters are granted in **unsorted** order, so the sorting rules are exercised.
- **Four states:** initial, grant minter, upgrade implementation, change ProxyAdmin owner. At one pinned block per state:
  - viem reads the raw fields;
  - `packages/fingerprint` hashes them;
  - every value (raw fields, fh0–fh6, th1–th3, swapHash, tripHash, specHash) is compared byte for byte with the on-chain computation.
- **Mutations:** each one changes exactly the expected hashes on both sides, for example `[fh4, swapHash]` for an owner change.
- **Manifest:** for each state, the 204-character manifest is written to the MOCK resolver with `eth_sendTransaction` on anvil, read back by TS and by Solidity, parsed, and compared with the on-chain hashes.

**Fix applied by the orchestrator:**
- Builder D's script had pinned a stale block. viem's `getBlockNumber()` caches its result for about 4 s by default, so the first run failed with `ENS_NODE returned no data`. That failing log was **overwritten** by the re-run, so no raw output of the failure survives.
- The fix is `getBlockNumber({ cacheTime: 0 })`, 3 call sites, in `gates/ts/scripts/g8-e2e.ts`. Typecheck still passes.
- This fixes the harness only, not the code under test.

**Limits:**
- The ENS side is **MOCK**. It proves encoding parity, not live ENS behaviour, which is covered by G2-LIVE.
- Only the U2 + AccessControl MVP shape is exercised end to end. SNAPSHOT and the other shapes are covered by the golden vectors only.

**Fallback status:** none needed.

---

## G1 (M2b): ENSv2 Sepolia text write + read-back — BLOCKED. Dry run PASS on a local fork

**Live status:** **BLOCKED** until the user writes "APPROVE M2b" and names the signer. Nothing was broadcast to Sepolia. No key was created or read, and no environment variable was read.

**Dry-run command:** `npx tsx gates/ts/scripts/g1-dryrun.ts --port 8549`
**Log (current, after review fixes J-4, J-8 and J-10):** `docs/evidence/g1/g1-dryrun-postreview.log` (fork block 12264234). Its machine-readable result is `docs/evidence/g1/dryrun-result.json`, written by that same run.
**Result:** **`G1 DRY RUN: PASS (0 failed checks)`**, 19 checks.
- Added after review:
  - read-back via UniversalResolverV2;
  - "UniversalResolverV2 reports our resolver";
  - a second `setText`;
  - a negative check that now requires the specific `EACUnauthorizedAccountRoles` revert data.
- Earlier runs (`g1-dryrun.log`, 16 checks, block 12263941; `g1-dryrun-rerun.log`, block 12263978) are kept for the record. Their JSON was overwritten by later runs.

**Setup:**
- A **local anvil fork** of Sepolia at block **12263941** (public RPC, read-only), started with `--accounts 1`, because publicnode's HTTP/2 limits break anvil's 10-account genesis fetch.
- Writes come from an **impersonated, keyless** throwaway address (`anvil_impersonateAccount`), funded on the local fork only.
- The fork runs the **live deployed ENSv2 code**, so this rehearses the real contracts, not mocks.

| Step | Observed on the fork |
|---|---|
| `MockUSDC.mint` (open mint) + approve | success |
| Own PermissionedResolver via `VerifiableFactory.deployProxy(PermissionedResolverImpl, salt, initialize([{owner, ROLE_SET_TEXT \| ROLE_SET_TEXT_ADMIN}], []))` | success; proxy at the predicted address (791,010 gas) |
| `ETHRegistrar.commit`, then time warp past `MIN_COMMITMENT_AGE` (**60 s**), then `register(…, MockUSDC, …)` | success (671,296 gas); **charged 8,000,021 MockUSDC base units** |
| `ETHRegistry.getResolver(label)` | == our resolver |
| `setText(dnsName, "breakwater.manifest", <204 chars>)` | success, **1,147,946 gas** on the **first** write (2 logs: `TextUpdated` and `Linked`) |
| A **second** `setText` overwriting a same-length manifest | success, **133,904 gas** (1 log) |
| Read-back: `UniversalResolverV2.resolve(dns, text(node,key))` (the ENS app's path) | === the written manifest, and it reports our resolver |
| `eth_estimateGas` of `resolve(text)` for the 204-char manifest | 50,485 (warm, including 21k intrinsic gas and calldata) |
| Event topic (conflict **C2**) | receipt carries **`TextUpdated(uint256,string,string,string)`** `0x14cf…4015`, and **not** `TextChanged` |
| Read-back: RootRegistry → ETHRegistry → `resolve(dns, text(node,key))` | === the written manifest |
| `setText` from an address with no role | reverts with **`EACUnauthorizedAccountRoles`** (revert data `0x4b27a133…`) |

**Role API names (from the 07e55a0 ABI, used successfully on the fork):**
- `initialize((address account,uint256 roleBitmap)[] grants, bytes[] calls)`
- `setText(bytes name,string key,string value)`, which is keyed by the **DNS name**, consistent with F-G2-1
- `grantRootRoles(uint256,address)`
- `ROLE_SET_TEXT = 1<<4`, `ROLE_SET_TEXT_ADMIN = ROLE_SET_TEXT<<128`

**Findings:**
- **C2 resolved by observation:** the topic is `TextUpdated`, as Plan v3 says. The directive's "TextChanged" is the ENSv1 name.
- **F-G1-1 (cost), restated after review J-8:** the **first** 204-character `setText` on a fresh resolver cost 1,147,946 gas. It also emitted `Linked(uint256,bytes32,bytes)`, so it is PLAUSIBLY a one-time link cost. A **repeat** write cost **133,904**.
  - The v3 decision log writes the agent-status text record repeatedly. Sepolia ETH spend per write needs budgeting against the 0.02 ETH balance-floor guard (M0 notes v1.1).
  - Status: DOC-ONLY.
- **Not rehearsed:** key-scoped (per-text-key) EAC grants for the agents (v3 "decision log under a key-scoped EAC grant"). The dry run used a root-resource text grant. This is a gap; add it to the M2b run.

---

## G4 (M2b): Uniswap Trading API quote on Sepolia — BLOCKED. Offline dry run PASS

**Live status:** **BLOCKED**. It needs "APPROVE M2b", a free API key the user names, **and the API Terms of Use**.
- `https://support.uniswap.org/hc/en-us/articles/43018872248589-API-Terms-of-Use` returned **HTTP 403** to curl, to the WebFetch agent, and to the Zendesk JSON API (session 1, 2026-12-03 ~12:49 UTC).
- **We have not read the Terms, so we cannot say what they say.** The user must open the page in a browser and paste the text, or confirm the terms.
- The FAQ states the API "is free to integrate" and that integrators must comply with the Terms (`md_faqs.md` line 446).

**Dry-run command:** `npx tsx gates/ts/scripts/g4-dryrun.ts`. No network call, no key, no env read.
**Log:** `docs/evidence/g4/g4-dryrun.log`. Result: `dryrun-result.json`, **PASS** (41 checks).
- It builds the exact `/check_approval` and `/quote` bodies.
- It validates every field name, every required field and every enum value against the saved OpenAPI spec (`trading-api-openapi.json`, fetched with HTTP 200).

**Facts (from the saved OpenAPI spec and docs, not from a live call):**

| Question | Answer | Source |
|---|---|---|
| Sepolia support | `11155111` is in the `ChainId` enum. The supported-chains table lists Ethereum Sepolia with router `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3` ("All listed testnets above are accessible via the API") | `openapi-extract.txt`, `md_supported-chains.md` l.40, 45 |
| Base URL | `https://trade-api.gateway.uniswap.org/v1`; auth header `x-api-key` | OpenAPI `servers`, `securitySchemes` |
| The field that excludes v4 hook pools | `hooksOptions`: `V4_NO_HOOKS` excludes **all** hooked pools, Breakwater's included. `V4_HOOKS_INCLUSIVE` is the default when `V4` is in `protocols`, and it is what the LP-exit agent needs (P8) | `openapi-extract.txt` |
| Permit2 approval flow | `POST /check_approval` (walletAddress, token, amount, chainId), then `/quote`, then sign the permit, then `POST /swap` | OpenAPI paths, `md_concepts_permit2.md` |

**Not known until a live call:** whether the API actually returns a v4 route on Sepolia for a fresh token pair with a hooked pool. Testnet liquidity routing is unverified.

---

## Integration and final verification (orchestrator)

> **SUPERSEDED** by "Final full run after reviewer S" at the end of this file. This section records the pre-kickoff run, including its G1 RPC failure and the old `140619` needle.

### All gates in one command

**Command:** `gates/run-gates.sh`. Log: `docs/evidence/run-gates.log`.

| Line | Result |
|---|---|
| G2-MOCK, G2-LIVE, G3, G7 (except TA full), G5 local, G5 on anvil, G8 ×5, gates/ts typecheck, G4 dry run | PASS |
| G7 TA full ≤ 135k | **FAIL-AS-RECORDED**: the runner requires the expected over-target assertion. The recorded run measured `140619 > 135000`; the current environment measured `140651 > 135000`. A different failure, such as a compile error, is reported as `FAIL-FOR-ANOTHER-REASON`. |
| G1 dry run | **FAIL** in that run. The cause was a public-RPC timeout on the first `eth_blockNumber` to publicnode (log excerpt in `run-gates.log`), not a gate check |

**G1 fix:** a bounded retry (3 attempts) for that single read. The G1 dry run was then re-run alone and gave **PASS (0 failed checks)** (`docs/evidence/g1/g1-dryrun-rerun.log`).

### M1 suite re-run at the end of M2

**Command:** `scripts/m1-verify.sh`. Log: `docs/evidence/m2-final/m1-verify.log`, exit 0.

| Suite | Phase 0 | End of M2 |
|---|---|---|
| Solidity M1 (`test/m1`) | 53 pass | **53 passed, 0 failed** |
| TypeScript (vitest) | 373 pass | **373 passed** |
| Pending (tests-first) | 119 fail | **119 failed, 0 passed** |
| Pending failure reasons | `docs/evidence/phase0/pending-failure-reasons.txt` | `docs/evidence/m2-final/pending-failure-reasons.txt`: **identical (diff empty)**. Deduplicated by test name, because forge prints each failure twice |
| Secret scanner and its self-test | pass | **pass**; covers `gates/` and `docs/evidence/` (it prunes only node_modules, .git, contracts/lib, contracts/out\*, contracts/cache\* and broadcast) |
| deps digests, fmt, build, `cast` cross-check | pass | pass |

**M1 files changed by M2: none.**
- `find … -newer docs/evidence/phase0/m1-verify.log` lists only `packages/fingerprint/vectors.json` and `schemas/examples/**`.
- Those are rewritten by `m1-verify.sh`'s own reproducibility gate, which regenerates them and `cmp`/`diff`s them against a pre-run copy. That gate passed **byte-identical**, and the vectors.json sha256 is still `8255158d…`.
- `docs/interfaces.md` was **not edited**.

### Test count added by M2 (spike/gate code only)

| Suite | Tests |
|---|---|
| G2 | 51 offline (including 6 fuzz at 1,000 runs and 1 invariant at 256×64) + 7 live-fork |
| G3 | 11 (1 fuzz at 1,000 runs) |
| G7 | 7 (1 honest FAIL) + 1 report-only matrix (18 measurements) |
| G5 | 22 (1 fuzz at 1,000 runs) |
| G8 | 15 forge (1 fuzz at 1,000 runs) + 145 TS end-to-end checks |
| G1 dry run | 16 checks |
| G4 dry run | 41 checks |

**No coverage claim:** the coverage tool was not run.

### Changes to code the builders wrote (all inside `gates/`)

| File | Change | Reason | Test that proves it |
|---|---|---|---|
| `gates/g3g7/test/G3HookMiner.t.sol` | split `_mineAndDeploy` into `_mineLogged` + `_deployAndCheck` | stack-too-deep without via_ir; via_ir is not enabled because G7 must use M1's settings | G3 11/11 |
| `gates/g2/test/G2BoundedCall.t.sol` | ENS_GAS loop bound is now relative to a measured, cooled control | the builder's fixed +10k tolerance failed at 131,606 | `test_G2B_loopAtEnsGasCostsAboutEnsGas` |
| `gates/ts/scripts/g8-e2e.ts` | `getBlockNumber({ cacheTime: 0 })` ×3 | viem's ~4 s block-number cache pinned a pre-deploy block | G8 end-to-end PASS |
| `gates/g3g7/test/G7Gas.t.sol` | `vm.warp(+12)` before measuring; a new `test_G7_f7WriteChangesTheBucketSlot`; the twin-noise comment no longer states a cause | review U-1: the F7 SSTORE was a same-value write, so every non-NOOP figure was 2,800 low. U-7: the stated cause was unverified | `test_G7_f7WriteChangesTheBucketSlot` (asserts both the old same-value and the new changed write); `g7-postreview.log` |
| `gates/g3g7/test/G7GasRevised.t.sol` (new) | report-only matrix: token placement × member count | review U-2 and U-3 | `test_G7R_matrix` |
| `gates/ts/scripts/g1-dryrun.ts` | UniversalResolverV2 read-back; second `setText`; a manifest `resolve` estimate; the negative check requires `EACUnauthorizedAccountRoles` | review J-4, J-8, J-10 | `g1-dryrun-postreview.log` (19/19) |
| `gates/run-gates.sh` | `expect_fail` must match the exact assertion text; a G7R line was added | review J-6 | the final full run |
| `gates/ts/src/anvil.ts` | optional `devAccounts` → `anvil --accounts N` | a publicnode fork with 10 dev accounts fails genesis with HTTP/2 stream errors | G1 dry run PASS; G8 unchanged (default) |

### What M2 did NOT do

- no git;
- no deployment to any public network;
- **no transaction broadcast**: every write went to local anvil or a local fork;
- no key or API key created, read or requested;
- no environment variable read by gate code;
- no M3 code;
- no Bloxchain work.

---

## Final full run after reviewer S (2026-12-03, after kickoff, from clean)

**Clean start:** `rm -rf contracts/out* contracts/cache*`, after `forge clean` in `contracts/` and every gate project. That removes every M1, pending and gate build output; `contracts/lib` is untouched. The two scripts were then run one after the other, each with its output captured.

### `scripts/m1-verify.sh`: exit 0

Log: `docs/evidence/m2-final/m1-verify-post-s.log`. It started after the clean and ended at 19:15:42Z.

| Suite | Phase 0 | This run |
|---|---|---|
| Solidity M1 (`test/m1`) | 53 pass | **53 passed, 0 failed** |
| TypeScript (vitest) | 373 pass | **373 passed** (6 files) |
| Pending (tests-first) | 119 fail | **119 failed, 0 passed** |
| Pending failure reasons | `docs/evidence/phase0/pending-failure-reasons.txt` | `docs/evidence/m2-final/pending-failure-reasons-post-s.txt`: **diff empty** |
| deps digests, secret scan + self-test, fmt, build, reproducible vectors, `cast` cross-check | PASS | **PASS** (all 10 gates) |

**How the failure reasons were counted:** deduplicated by test name, then each line was cut after "not found", and the `setUp()` and fuzz-counterexample suffixes were folded in, to match the phase-0 file.

**Checksums:**
- `vectors.json` sha256 is still `8255158d…`.
- `docs/interfaces.md` sha256 at this run is `2c8e01e5e3dcf0dd…`.
  - The file was **modified on disk at 18:47 UTC outside this session**. There is no earlier checksum to diff against, so what changed is **unknown**.
  - M2 did not edit it.
  - M1's vectors and encoders are still byte-identical, so the encoding did not change.
  - **Partial check (not a diff):** lines 1–30 match a copy printed in this session before 18:47 UTC (header, sources, field table), and the lines reviewer S cites (`:31` HAS_MINTERS, `:86-103` V1–V12) still hold that content. The rest of the file was not compared.

### `gates/run-gates.sh`: exit 0, first attempt (no RPC retry needed)

Log: `docs/evidence/m2-final/run-gates-post-s.log` (2026-12-03T19:15:59Z → 19:17:50Z).

| Line | Result | Count |
|---|---|---|
| G2-MOCK (bounded call, reader, fuzz, invariant, reviewer S) | PASS | 55/55 (51 + 4 reviewer-S) |
| G2-LIVE (read-only Sepolia fork) | PASS | 7/7 |
| G3 HookMiner | PASS | 11/11 |
| G7 gas (NOOP, afterSwap, MVP, no-F3/F9) | PASS | 6/6 (MVP 59,123; no-F3/F9 87,192) |
| G7 TA full ≤ 135k | **FAIL-AS-RECORDED** | `140651 > 135000` |
| G7R matrix (report-only) | PASS | 1/1 |
| G7-S reviewer S (`--match-test test_S`) | PASS | 6/6 |
| G5 local EVM | PASS | 28/28 (22 + 6 reviewer-S) |
| G5 on a fresh anvil node | PASS | 28/28 |
| G8 forge / Solidity vectors / TS vectors / `cast` / end to end | PASS | 15 / 1 / 135 / PASS / PASS (0 failed checks) |
| gates/ts typecheck | PASS | — |
| G1 dry run (local fork, impersonation, nothing broadcast) | PASS | 0 failed checks |
| G4 dry run (offline) | PASS | 0 failed checks |

**Not run:** G1 live and G4 live are BLOCKED (they need "APPROVE M2b"). G6 is out of scope.

**Runner change noticed:** the `expect_fail` needle in `gates/run-gates.sh` no longer contains the number. It now matches `overhead exceeds the TA target (target NOT tuned):`. M2 did not make that edit. It still requires the failure to be the TA-target assertion, but no longer a specific figure. The figure is checked here by reading the log: `140651 > 135000`.

### Verbatim output, final full run after reviewer S (extracted with `sed`/`grep` from the logs, not retyped)

`docs/evidence/m2-final/run-gates-post-s.log`, the summary block to the end:

```
================ M2 gate summary ================
G2-MOCK  forge (bounded call, reader, fuzz, invariant)                 PASS
G2-LIVE  read-only Sepolia fork                                        PASS
G3       HookMiner (3- and 4-flag sets)                                PASS
G7       gas: NOOP, afterSwap, MVP, TA without F3/F9                   PASS
G7       gas: TA full <= 135k (token not in pool, 1+2 members)         FAIL-AS-RECORDED
G7R      revised matrix: token placement x role members (report-only)  PASS
G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 9 minters PASS
G5       upgrade path, refusals, Q4, T12 (local EVM)                   PASS
G5       on a fresh anvil node                                         PASS
G8       on-chain fingerprint (forge)                                  PASS
G8       golden vectors (Solidity)                                     PASS
G8       golden vectors (TypeScript)                                   PASS
G8       golden vectors (cast cross-check)                             PASS
G8       TS vs Solidity end to end (silent anvil)                      PASS
gates/ts typecheck (strict)                                            PASS
G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)      PASS
G4 DRY RUN (offline, OpenAPI validation)                               PASS
G1 live / G4 live: BLOCKED (need "APPROVE M2b"). G6: NOT RUN (out of scope).
exit=0
END 2026-12-03T19:17:50Z
```

`docs/evidence/m2-final/m1-verify-post-s.log`, the count lines and the summary:

```
Ran 7 test suites in 3.06s (5.33s CPU time): 53 tests passed, 0 failed, 0 skipped (53 total tests)
 Test Files  6 passed (6)
      Tests  373 passed (373)
Ran 10 test suites in 41.83ms (200.12ms CPU time): 0 tests passed, 119 failed, 0 skipped (119 total tests)
=== SUMMARY
PASS  deps: digests match contracts/deps.lock
PASS  secrets: check-secrets.sh --self-test
PASS  secrets: check-secrets.sh
PASS  forge fmt --check (src, test/m1)
PASS  forge build (default)
PASS  forge test (M1 gate, test/m1)
PASS  ts typecheck
PASS  ts vitest
PASS  vectors + generated examples reproducible
PASS  cast cross-check (independent encoder)
exit=0
END 2026-12-03T19:15:42Z
```

### Test count added by M2 (updated)

| Suite | Tests |
|---|---|
| G2 | 55 offline (including 6 fuzz at 1,000 runs, 1 invariant, and 4 reviewer-S) + 7 live-fork |
| G3 | 11 |
| G7 | 7 (1 honest FAIL) + 1 report-only matrix + 6 reviewer-S |
| G5 | 28 (including 6 reviewer-S: 4 recorded gaps, 1 recorded gap in `scan`, 1 fix) |
| G8 | 15 forge + 145 TS end-to-end checks |
| G1 / G4 dry runs | 19 / 41 checks |

**No coverage claim:** the coverage tool was not run.

---

## Run after jan's decisions (2026-12-04, from clean)

**What changed since the reviewer-S run:** U2 refused at deploy (U2-a), the 10-member cap (P13) with a U0 MVP configuration in G7, P21 in the M1 TS parser, P22 in the G7 strict read, and the P23 F7-trip removal test. Before the run, `forge clean` was run in `contracts` and every gate directory, and `contracts/{out,cache}*` were removed.

**Logs:** `docs/evidence/m2-decisions/m1-verify.log`, `docs/evidence/m2-decisions/run-gates.log`, `docs/evidence/m2-decisions/g7-figures.log` (G7 with `-vv`, same tree, after the runner), `docs/evidence/m2-decisions/pending-failure-reasons.txt`.

**Result:**
- M1 holds with no regression: **53 Solidity / 380 TS (373 + 7 new P21 tests) / 119 pending failing**.
- The pending failure histogram is **identical** to phase 0 (`diff docs/evidence/phase0/pending-failure-reasons.txt docs/evidence/m2-decisions/pending-failure-reasons.txt` printed nothing).
- `run-gates.sh` exits 0. TA full fails **as recorded**, at exactly 141157 > 135000.

### Verbatim output, run after jan's decisions (extracted with `sed`/`grep` from the logs, not retyped)

`sed -n '/=== SUMMARY/,$p' docs/evidence/m2-decisions/m1-verify.log` and the count lines:

```
=== SUMMARY
PASS  deps: digests match contracts/deps.lock
PASS  secrets: check-secrets.sh --self-test
PASS  secrets: check-secrets.sh
PASS  forge fmt --check (src, test/m1)
PASS  forge build (default)
PASS  forge test (M1 gate, test/m1)
PASS  ts typecheck
PASS  ts vitest
PASS  vectors + generated examples reproducible
PASS  cast cross-check (independent encoder)
EXIT 0
Ran 7 test suites in 3.10s (9.03s CPU time): 53 tests passed, 0 failed, 0 skipped (53 total tests)
      Tests  380 passed (380)
Ran 10 test suites in 48.49ms (243.16ms CPU time): 0 tests passed, 119 failed, 0 skipped (119 total tests)
```

`cat docs/evidence/m2-decisions/pending-failure-reasons.txt`:

```
4 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != InvalidSpec()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != ManifestMalformed()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != SpecMismatch()
1 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != UnreadableUpgradePath()
44 [FAIL: M3: BreakwaterHook not implemented
24 [FAIL: M3: harness artifact 'BoundedCallHarness.sol:BoundedCallHarness' not found
27 [FAIL: M3: harness artifact 'ManifestReaderHarness.sol:ManifestReaderHarness' not found
15 [FAIL: M3: harness artifact 'UpgradePathHarness.sol:UpgradePathHarness' not found
```

`sed -n '/M2 gate summary/,$p' docs/evidence/m2-decisions/run-gates.log` and the recorded failure:

```
================ M2 gate summary ================
G2-MOCK  forge (bounded call, reader, fuzz, invariant)                 PASS
G2-LIVE  read-only Sepolia fork                                        PASS
G3       HookMiner (3- and 4-flag sets)                                PASS
G7       gas: NOOP, afterSwap, MVP, TA without F3/F9                   PASS
G7       gas: TA full <= 135k (token not in pool, 1+2 members)         FAIL-AS-RECORDED
G7R      matrix (3/9/10 members) + asserted MVP_U0 at the cap <= 105k  PASS
G7-CAP   role cap 10: 9/10 accepted, 1+9 accepted, 11 refused, grown to 11 fail-closed + LP exit PASS
G7-P22   strict read: codeless target is FieldUnreadable               PASS
G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 11 members PASS
G5       upgrade path, refusals, Q4, T12 (local EVM)                   PASS
G5       on a fresh anvil node                                         PASS
G8       on-chain fingerprint (forge)                                  PASS
G8       golden vectors (Solidity)                                     PASS
G8       golden vectors (TypeScript)                                   PASS
G8       golden vectors (cast cross-check)                             PASS
G8       TS vs Solidity end to end (silent anvil)                      PASS
gates/ts typecheck (strict)                                            PASS
G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)      PASS
G4 DRY RUN (offline, OpenAPI validation)                               PASS
G1 live / G4 live: BLOCKED (need "APPROVE M2b"). G6: NOT RUN (out of scope).
EXIT 0
[FAIL: overhead exceeds the TA target (target NOT tuned): 141157 > 135000] test_G7_taFull_within135k() (gas: 721167)
[FAIL: overhead exceeds the TA target (target NOT tuned): 141157 > 135000] test_G7_taFull_within135k() (gas: 721167)
```

G7 figures (`grep -E 'G7\|[A-Z_0-9]+\|OVERHEAD|G7R\|.*(OVERHEAD|per extra)' docs/evidence/m2-decisions/g7-figures.log | sort -u`):

```
  G7R|members=1+2|tokenInPool=0|MVP_U0|OVERHEAD 39134
  G7R|members=1+2|tokenInPool=0|MVP_U2(refused class, record)|OVERHEAD 59404
  G7R|members=1+2|tokenInPool=0|TA_FULL|OVERHEAD 141235
  G7R|members=1+2|tokenInPool=0|TA_NO_F3_F9|OVERHEAD 87540
  G7R|members=1+2|tokenInPool=1|MVP_U0|OVERHEAD 36620
  G7R|members=1+2|tokenInPool=1|MVP_U2(refused class, record)|OVERHEAD 50389
  G7R|members=1+2|tokenInPool=1|TA_FULL|OVERHEAD 132220
  G7R|members=1+2|tokenInPool=1|TA_NO_F3_F9|OVERHEAD 78525
  G7R|members=1+8|tokenInPool=0|MVP_U0|OVERHEAD 63529
  G7R|members=1+8|tokenInPool=0|MVP_U0|OVERHEAD 63572
  G7R|members=1+8|tokenInPool=0|MVP_U2(refused class, record)|OVERHEAD 87387
  G7R|members=1+8|tokenInPool=0|TA_FULL|OVERHEAD 169250
  G7R|members=1+8|tokenInPool=0|TA_NO_F3_F9|OVERHEAD 115538
  G7R|members=1+8|tokenInPool=1|MVP_U0|OVERHEAD 61015
  G7R|members=1+8|tokenInPool=1|MVP_U2(refused class, record)|OVERHEAD 78371
  G7R|members=1+8|tokenInPool=1|TA_FULL|OVERHEAD 160237
  G7R|members=1+8|tokenInPool=1|TA_NO_F3_F9|OVERHEAD 106523
  G7R|members=2+8|tokenInPool=0|MVP_U0|OVERHEAD 67572
  G7R|members=2+8|tokenInPool=0|MVP_U0|OVERHEAD 67639
  G7R|members=2+8|tokenInPool=0|MVP_U2(refused class, record)|OVERHEAD 92027
  G7R|members=2+8|tokenInPool=0|TA_FULL|OVERHEAD 173896
  G7R|members=2+8|tokenInPool=0|TA_NO_F3_F9|OVERHEAD 120181
  G7R|members=2+8|tokenInPool=1|MVP_U0|OVERHEAD 65056
  G7R|members=2+8|tokenInPool=1|MVP_U2(refused class, record)|OVERHEAD 83013
  G7R|members=2+8|tokenInPool=1|TA_FULL|OVERHEAD 164881
  G7R|members=2+8|tokenInPool=1|TA_NO_F3_F9|OVERHEAD 111166
  G7R|tokenInPool=0|MVP_U0|gas per extra member (1+2 -> 2+8) 4062
  G7R|tokenInPool=0|config#1|gas per extra member (1+2 -> 2+8) 4660
  G7R|tokenInPool=0|config#2|gas per extra member (1+2 -> 2+8) 4663
  G7R|tokenInPool=0|config#3|gas per extra member (1+2 -> 2+8) 4665
  G7R|tokenInPool=1|MVP_U0|gas per extra member (1+2 -> 2+8) 4062
  G7R|tokenInPool=1|config#1|gas per extra member (1+2 -> 2+8) 4660
  G7R|tokenInPool=1|config#2|gas per extra member (1+2 -> 2+8) 4663
  G7R|tokenInPool=1|config#3|gas per extra member (1+2 -> 2+8) 4665
  G7|MVP_4FLAG|OVERHEAD vs twin 61676
  G7|MVP|OVERHEAD vs twin 59450
  G7|NOOP_3FLAG|OVERHEAD vs twin 4701
  G7|NOOP_4FLAG|OVERHEAD vs twin 6922
  G7|NOOP|OVERHEAD vs twin 4701
  G7|TA_FULL|OVERHEAD vs twin 141157
  G7|TA_NO_F3_F9|OVERHEAD vs twin 87590
```

### Second run after reviewer 2's fixes (2026-12-04, from clean)

Reviewer 2's fixes changed gate code (R2-1 in `G5Fixtures.sol`; R2-3 worst-case pools in `G7GasRevisedTest.setUp`), so task 7 was repeated from a clean tree. Logs: `docs/evidence/m2-decisions/run2/`. Both runs are kept.

- M1: **53 / 380 / 119**. The pending histogram is identical to phase 0 (the `diff` printed nothing).
- `run-gates.sh` exits 0. TA full again fails as recorded at exactly 141157. G5 is now 35 tests (+1, R2-1).
- **Asserted MVP_U0 at 9 / 10 members, ascending:** 63,570 / 67,637 in run 2, against 63,572 / 67,639 in run 1 (−2 gas). The only change is the extra worst-case pools in `setUp`, and the drift is within the stated ±100 twin tolerance (U-7: cause not established). The worst case at the cap is **87,508**. The figures quoted above are run 1's except where marked; run 2's are below.

```
=== SUMMARY
PASS  deps: digests match contracts/deps.lock
PASS  secrets: check-secrets.sh --self-test
PASS  secrets: check-secrets.sh
PASS  forge fmt --check (src, test/m1)
PASS  forge build (default)
PASS  forge test (M1 gate, test/m1)
PASS  ts typecheck
PASS  ts vitest
PASS  vectors + generated examples reproducible
PASS  cast cross-check (independent encoder)
EXIT 0
Ran 7 test suites in 5.22s (10.09s CPU time): 53 tests passed, 0 failed, 0 skipped (53 total tests)
      Tests  380 passed (380)
Ran 10 test suites in 125.59ms (668.60ms CPU time): 0 tests passed, 119 failed, 0 skipped (119 total tests)
--- pending-failure-reasons.txt
4 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != InvalidSpec()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != ManifestMalformed()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != SpecMismatch()
1 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != UnreadableUpgradePath()
44 [FAIL: M3: BreakwaterHook not implemented
24 [FAIL: M3: harness artifact 'BoundedCallHarness.sol:BoundedCallHarness' not found
27 [FAIL: M3: harness artifact 'ManifestReaderHarness.sol:ManifestReaderHarness' not found
15 [FAIL: M3: harness artifact 'UpgradePathHarness.sol:UpgradePathHarness' not found
--- run-gates summary
================ M2 gate summary ================
G2-MOCK  forge (bounded call, reader, fuzz, invariant)                 PASS
G2-LIVE  read-only Sepolia fork                                        PASS
G3       HookMiner (3- and 4-flag sets)                                PASS
G7       gas: NOOP, afterSwap, MVP, TA without F3/F9                   PASS
G7       gas: TA full <= 135k (token not in pool, 1+2 members)         FAIL-AS-RECORDED
G7R      matrix (3/9/10 members) + asserted MVP_U0 at the cap <= 105k  PASS
G7-CAP   role cap 10: 9/10 accepted, 1+9 accepted, 11 refused, grown to 11 fail-closed + LP exit PASS
G7-P22   strict read: codeless target is FieldUnreadable               PASS
G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 11 members PASS
G5       upgrade path, refusals, Q4, T12 (local EVM)                   PASS
G5       on a fresh anvil node                                         PASS
G8       on-chain fingerprint (forge)                                  PASS
G8       golden vectors (Solidity)                                     PASS
G8       golden vectors (TypeScript)                                   PASS
G8       golden vectors (cast cross-check)                             PASS
G8       TS vs Solidity end to end (silent anvil)                      PASS
gates/ts typecheck (strict)                                            PASS
G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)      PASS
G4 DRY RUN (offline, OpenAPI validation)                               PASS
G1 live / G4 live: BLOCKED (need "APPROVE M2b"). G6: NOT RUN (out of scope).
EXIT 0
[FAIL: overhead exceeds the TA target (target NOT tuned): 141157 > 135000] test_G7_taFull_within135k() (gas: 721167)
--- G7 (MVP_U0 asserted rows, worst case, TA full)
  G7|TA_FULL|OVERHEAD vs twin 141157
  G7R|members=1+8|tokenInPool=0|MVP_U0|OVERHEAD 63529
  G7R|members=2+8|tokenInPool=0|MVP_U0|OVERHEAD 67572
  G7R|members=1+8|tokenInPool=0|MVP_U0|OVERHEAD 63570
  G7R|members=1+8|tokenInPool=0|MVP_U0|target 105000
  G7R|members=2+8|tokenInPool=0|MVP_U0|OVERHEAD 67637
  G7R|members=2+8|tokenInPool=0|MVP_U0|target 105000
  G7R|members=0+10 descending|tokenInPool=0|MVP_U0|OVERHEAD 87508
  G7R|members=0+10 descending|tokenInPool=0|MVP_U0|target 105000
  G7R|members=10+0 descending|tokenInPool=0|MVP_U0|OVERHEAD 87504
  G7R|members=10+0 descending|tokenInPool=0|MVP_U0|target 105000
```

### Runs 3 and 4 after jan's decisions of 2026-12-04 (from clean)

jan's decisions changed the spec and code, so the full gates were repeated from a clean tree:
- commits: 91c78bf (spec), 0ed9a97 (V13, V14, U0-only MVP, `MAX_ROLE_MEMBERS = 10`);
- clean method: `forge clean` in every Foundry project, then the M1 out/cache folders removed;
- logs: `docs/evidence/m2-decisions/run3/` (HEAD 0f4e8a1) and `run4/` (HEAD c41ae79). Both runs are kept.

**Run 3: three gate lines red (exit 1).**
- **G8 end to end** still asserted that the U2 demo spec is MVP-deployable. That expectation is now wrong under P15. Fixed in d48a0ba as an expectation change (reason P15): the spec is now asserted valid under V1–V14 and not MVP-deployable.
- **G5 (local EVM and fresh anvil)** failed in one test, `test_U0Only_plainTokenAccepted`: `G5MockTokenV2` is refused with `UnreadableUpgradePath()`.
  - **Cause, MEASURED:** the token's code did not change, but its solc metadata hash did, because the imported `FieldIds.sol` changed. The new hash puts `0xf4` at an opcode-aligned offset inside the CBOR trailer (offset 4003; the trailer starts at 3993). A control build with the old `FieldIds.sol` gives the same layout with no hit (`docs/evidence/m2-decisions/g5-metadata/walk-v2.txt`).
  - The walk logic did not regress; run 2 passed by luck. ESTIMATE: about 9.5% of random hashes trigger it (`trailer-rate-estimate.txt`).
  - This is finding **F-R3-1**, with proposal **P24** and register row **R29**, all OPEN.
  - **The test and the fixture were left unchanged.** Changing either would hide the finding.

**Run 4 (after d48a0ba and c41ae79): G5 is the only unexpected red.**
- M1 is **53 / 387 / 119**. TS is 380 + 7 new tests (V13, V14, P15). The pending histogram is identical to phase 0 (`diff` exit 0).
- TA full again fails as recorded at exactly 141157.
- G5 is 34/35 in both modes, with the F-R3-1 test failing.
- The G7 figures equal run 2's:
  - MVP_U0 ascending: 63,570 at 9 members and 67,637 at 10;
  - worst sort order at the cap: 87,508 (0+10 descending) and 87,504 (10+0 descending), within 105k.
- **The gates are not all green. Run 4 exits 1 because of F-R3-1.**

Run 3 summary (verbatim, `run3/run-gates.log`):
```
================ M2 gate summary ================
G2-MOCK  forge (bounded call, reader, fuzz, invariant)                 PASS
G2-LIVE  read-only Sepolia fork                                        PASS
G3       HookMiner (3- and 4-flag sets)                                PASS
G7       gas: NOOP, afterSwap, MVP, TA without F3/F9                   PASS
G7       gas: TA full <= 135k (token not in pool, 1+2 members)         FAIL-AS-RECORDED
G7R      matrix (3/9/10 members) + asserted MVP_U0 at the cap <= 105k  PASS
G7-CAP   role cap 10: 9/10 accepted, 1+9 accepted, 11 refused, grown to 11 fail-closed + LP exit PASS
G7-P22   strict read: codeless target is FieldUnreadable               PASS
G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 11 members PASS
G5       upgrade path, refusals, Q4, T12 (local EVM)                   FAIL
G5       on a fresh anvil node                                         FAIL
G8       on-chain fingerprint (forge)                                  PASS
G8       golden vectors (Solidity)                                     PASS
G8       golden vectors (TypeScript)                                   PASS
G8       golden vectors (cast cross-check)                             PASS
G8       TS vs Solidity end to end (silent anvil)                      FAIL
gates/ts typecheck (strict)                                            PASS
G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)      PASS
G4 DRY RUN (offline, OpenAPI validation)                               PASS
G1 live / G4 live: BLOCKED (need "APPROVE M2b"). G6: NOT RUN (out of scope).
EXIT 1
```

Run 4 (verbatim: `run4/m1-verify.log` summary, its suite counts, the pending histogram, and the `run4/run-gates.log` summary):
```
=== SUMMARY
PASS  deps: digests match contracts/deps.lock
PASS  secrets: check-secrets.sh --self-test
PASS  secrets: check-secrets.sh
PASS  forge fmt --check (src, test/m1)
PASS  forge build (default)
PASS  forge test (M1 gate, test/m1)
PASS  ts typecheck
PASS  ts vitest
PASS  vectors + generated examples reproducible
PASS  cast cross-check (independent encoder)
EXIT 0
Ran 7 test suites in 3.37s (7.63s CPU time): 53 tests passed, 0 failed, 0 skipped (53 total tests)
      Tests  387 passed (387)
Ran 10 test suites in 138.38ms (733.74ms CPU time): 0 tests passed, 119 failed, 0 skipped (119 total tests)
--- pending-failure-reasons.txt
4 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != InvalidSpec()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != ManifestMalformed()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != SpecMismatch()
1 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != UnreadableUpgradePath()
44 [FAIL: M3: BreakwaterHook not implemented
24 [FAIL: M3: harness artifact 'BoundedCallHarness.sol:BoundedCallHarness' not found
27 [FAIL: M3: harness artifact 'ManifestReaderHarness.sol:ManifestReaderHarness' not found
15 [FAIL: M3: harness artifact 'UpgradePathHarness.sol:UpgradePathHarness' not found
--- run-gates summary
================ M2 gate summary ================
G2-MOCK  forge (bounded call, reader, fuzz, invariant)                 PASS
G2-LIVE  read-only Sepolia fork                                        PASS
G3       HookMiner (3- and 4-flag sets)                                PASS
G7       gas: NOOP, afterSwap, MVP, TA without F3/F9                   PASS
G7       gas: TA full <= 135k (token not in pool, 1+2 members)         FAIL-AS-RECORDED
G7R      matrix (3/9/10 members) + asserted MVP_U0 at the cap <= 105k  PASS
G7-CAP   role cap 10: 9/10 accepted, 1+9 accepted, 11 refused, grown to 11 fail-closed + LP exit PASS
G7-P22   strict read: codeless target is FieldUnreadable               PASS
G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 11 members PASS
G5       upgrade path, refusals, Q4, T12 (local EVM)                   FAIL
G5       on a fresh anvil node                                         FAIL
G8       on-chain fingerprint (forge)                                  PASS
G8       golden vectors (Solidity)                                     PASS
G8       golden vectors (TypeScript)                                   PASS
G8       golden vectors (cast cross-check)                             PASS
G8       TS vs Solidity end to end (silent anvil)                      PASS
gates/ts typecheck (strict)                                            PASS
G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)      PASS
G4 DRY RUN (offline, OpenAPI validation)                               PASS
G1 live / G4 live: BLOCKED (need "APPROVE M2b"). G6: NOT RUN (out of scope).
EXIT 1
```

Run 4 G7 figures (`grep -E 'G7\|[A-Z_0-9]+\|OVERHEAD|G7R\|.*(OVERHEAD|per extra)' run4/g7-figures.log | sort -u | grep MVP_U0`):
```
  G7R|members=0+10 descending|tokenInPool=0|MVP_U0|OVERHEAD 87508
  G7R|members=1+2|tokenInPool=0|MVP_U0|OVERHEAD 39134
  G7R|members=1+2|tokenInPool=1|MVP_U0|OVERHEAD 36620
  G7R|members=1+8|tokenInPool=0|MVP_U0|OVERHEAD 63529
  G7R|members=1+8|tokenInPool=0|MVP_U0|OVERHEAD 63570
  G7R|members=1+8|tokenInPool=1|MVP_U0|OVERHEAD 61015
  G7R|members=10+0 descending|tokenInPool=0|MVP_U0|OVERHEAD 87504
  G7R|members=2+8|tokenInPool=0|MVP_U0|OVERHEAD 67572
  G7R|members=2+8|tokenInPool=0|MVP_U0|OVERHEAD 67637
  G7R|members=2+8|tokenInPool=1|MVP_U0|OVERHEAD 65056
  G7R|tokenInPool=0|MVP_U0|gas per extra member (1+2 -> 2+8) 4062
  G7R|tokenInPool=1|MVP_U0|gas per extra member (1+2 -> 2+8) 4062
```

### Run 5 after jan's third set of decisions (2026-12-04, from clean, HEAD 30426e4)

The decisions were R29 = P24 option (a), R26b, R28 and the deferrals.
- **The G5 changes (and only these; the walk in `gates/g5/src/` is unchanged):**
  1. `gates/g5/foundry.toml`: `bytecode_hash = "none"`.
     - With the default `ipfs`, solc's CBOR metadata trailer carries a hash of every imported source. An unrelated edit (`FieldIds.sol`) moved a `0xf4` into it, and the walk refused the positive-control `G5MockTokenV2` (F-R3-1).
     - With `none`, every one of the 59 G5 runtime artifacts ends in the same 12-byte trailer `a1 64 'solc' 43 00 08 1a 00 0a`, which the walk never flags.
  2. A separate fixture pins the real false refusal on frozen bytes:
     - `gates/g5/fixtures/G5MockTokenV2.trailer-f4.runtime.hex` holds the exact runtime refused in run 3 (codehash `0x593e…9091`);
     - `gates/g5/test/G5KnownLimitTrailer.t.sol` has three tests: the fixture's provenance, the honest token **refused** at offset 4003 (inside the trailer), and the same code with only the hash changed **accepted**.
  - Evidence: `docs/evidence/m2-decisions/g5-p24/g5-p24.log`.
- **Result: `scripts/m1-verify.sh` exits 0, and `gates/run-gates.sh` exits 0.**
- **M1:** 53 Solidity / 387 TS / 119 pending (expected red). The pending histogram is identical to phase 0 (`diff` exit 0).
- **Counts per gate:**
  - G2-MOCK 55/55; G2-LIVE 7/7; G3 11/11;
  - G7 6/6; G7R 2/2; G7-CAP 6/6; G7-P22 2/2; G7-S 7/7;
  - G7 TA full 1 test, failing as recorded at exactly 141157;
  - **G5 38/38 on the local EVM and 38/38 on a fresh anvil node** (35 + 3 pinned);
  - G8 forge 15/15; G8 Solidity vectors 1/1; G8 TS vectors 135/135; `cast` 15/15 cases; G8 end to end 0 failed checks.
- **The G7 figures are unchanged from runs 2 and 4:**
  - MVP_U0 ascending: 63,570 at 9 members and 67,637 at 10;
  - worst sort order at the cap: 87,508 and 87,504, within 105k.
- **One compiler warning:** solc 2018, `test_KnownLimit_fixtureIsTheRecordedHonestToken` could be `view`. It is a warning, not a failure, and was left as run.
- G1 live and G4 live stay BLOCKED (M2b). G6 was not run.

Run 5 (verbatim, `run5/m1-verify.log` summary, its suite counts, the pending histogram, and the `run5/run-gates.log` summary):
```
=== SUMMARY
PASS  deps: digests match contracts/deps.lock
PASS  secrets: check-secrets.sh --self-test
PASS  secrets: check-secrets.sh
PASS  forge fmt --check (src, test/m1)
PASS  forge build (default)
PASS  forge test (M1 gate, test/m1)
PASS  ts typecheck
PASS  ts vitest
PASS  vectors + generated examples reproducible
PASS  cast cross-check (independent encoder)
EXIT 0
Ran 7 test suites in 3.10s (8.33s CPU time): 53 tests passed, 0 failed, 0 skipped (53 total tests)
      Tests  387 passed (387)
Ran 10 test suites in 68.05ms (345.48ms CPU time): 0 tests passed, 119 failed, 0 skipped (119 total tests)
--- pending-failure-reasons.txt
4 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != InvalidSpec()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != ManifestMalformed()
2 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != SpecMismatch()
1 [FAIL: Error != expected error: M3: BreakwaterHook not implemented != UnreadableUpgradePath()
44 [FAIL: M3: BreakwaterHook not implemented
24 [FAIL: M3: harness artifact 'BoundedCallHarness.sol:BoundedCallHarness' not found
27 [FAIL: M3: harness artifact 'ManifestReaderHarness.sol:ManifestReaderHarness' not found
15 [FAIL: M3: harness artifact 'UpgradePathHarness.sol:UpgradePathHarness' not found
--- run-gates summary
================ M2 gate summary ================
G2-MOCK  forge (bounded call, reader, fuzz, invariant)                 PASS
G2-LIVE  read-only Sepolia fork                                        PASS
G3       HookMiner (3- and 4-flag sets)                                PASS
G7       gas: NOOP, afterSwap, MVP, TA without F3/F9                   PASS
G7       gas: TA full <= 135k (token not in pool, 1+2 members)         FAIL-AS-RECORDED
G7R      matrix (3/9/10 members) + asserted MVP_U0 at the cap <= 105k  PASS
G7-CAP   role cap 10: 9/10 accepted, 1+9 accepted, 11 refused, grown to 11 fail-closed + LP exit PASS
G7-P22   strict read: codeless target is FieldUnreadable               PASS
G7-S     reviewer S: S-4 fixed, S-3/S-5 recorded gaps, LP exit at 11 members PASS
G5       upgrade path, refusals, Q4, T12 (local EVM)                   PASS
G5       on a fresh anvil node                                         PASS
G8       on-chain fingerprint (forge)                                  PASS
G8       golden vectors (Solidity)                                     PASS
G8       golden vectors (TypeScript)                                   PASS
G8       golden vectors (cast cross-check)                             PASS
G8       TS vs Solidity end to end (silent anvil)                      PASS
gates/ts typecheck (strict)                                            PASS
G1 DRY RUN (local Sepolia fork, impersonation, nothing broadcast)      PASS
G4 DRY RUN (offline, OpenAPI validation)                               PASS
G1 live / G4 live: BLOCKED (need "APPROVE M2b"). G6: NOT RUN (out of scope).
EXIT 0
```

Register after run 5 (`docs/m2-decisions-needed.md` §0): **OPEN** none. **DEFERRED** R18, R19, R22b, R23. **BLOCKED** R20 (blocks the submission, not M3) and R24 (M2b; not needed for M3).
