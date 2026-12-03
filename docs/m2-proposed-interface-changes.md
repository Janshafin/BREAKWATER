# M2: proposed changes to `docs/interfaces.md` (NOT applied)

`docs/interfaces.md` is PROPOSED and was **not edited** in M2.
- Each item below is a proposal with evidence. Nothing here takes effect until the user (and D1–D4) approve it.
- Status values: **NEEDS-APPROVAL** (changes architecture, security model, an interface or encoding) or **DOC-ONLY** (records a verified fact; still needs approval because the file is PROPOSED).

| # | Proposal | Status | Evidence |
|---|---|---|---|
| P1 | Close **Q2**: ENSv2 Sepolia RootRegistry = `0xb458d6a3a77919449d03e7a6903c26827c1ec43f` (and ETHRegistry `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`); add them to §9 config | DOC-ONLY | `docs/evidence/g2/{upstream-07e55a0-deployments-sepolia-RootRegistry.json, ens-docs-deployments-extract.txt, live-bytecode-vs-07e55a0.txt}` |
| P2 | Close **Q1's live part**: deployed RootRegistry and ETHRegistry bytecode equals `07e55a0` (immutables masked). The `resolve()` path works on a real resolver | DOC-ONLY | `docs/evidence/g2/live-bytecode-vs-07e55a0.txt`, G2 fork tests |
| P3 | **Q5**: `ControlDrift(field, expected, live)` always carries **field hashes** `fh_i`; no raw-codehash payload. Pending test A-U1 changes to expect fh4 | NEEDS-APPROVAL | §7 of `docs/m2-assessment.md` |
| P4 | **Q6**: constructor floor `T ≥ 3600`, `P ≥ 600` except on chain IDs 11155111 and 31337 (`T ≥ 60`) | NEEDS-APPROVAL | §7 of `docs/m2-assessment.md` |
| P5 | **Hook permission set (conflict C1)**: keep the Plan v3 three flags, or adopt the directive's four (adds `afterSwap`) | NEEDS-APPROVAL | G3: both sets mined (salts 69008 / 28845). G7: no-op `afterSwap` costs +2,221 gas. G5: T12(c) unbounded without F8 |
| P6 | **Q4**: U0 refuses tokens whose runtime code contains `DELEGATECALL`/`CALLCODE` (opcode walk skipping PUSH data) → `UnreadableUpgradePath` | NEEDS-APPROVAL | G5: the gap is real (a UUPS proxy declared U0 is accepted, and its upgrade is invisible). The walk costs 2,982,332 gas worst case and falsely refuses `ERC20+Multicall` |
| P7 | **T12 restore-before-swap**: wording and/or a mitigation | NEEDS-APPROVAL | G5: (a) blocked by F4; (a′) and (b) bounded by the F7 cap only; **(c) unbounded** (1e30 credited, every pin unchanged) |
| P8 | **G4 note**: the Trading API field to exclude hook pools is `hooksOptions` (`V4_NO_HOOKS`). That excludes **all** hooked v4 pools, including Breakwater's | DOC-ONLY | `docs/evidence/g4-research/openapi-extract.txt` |
| P9 | **dnsName ↔ ensNode binding (F-G2-1).** The live PermissionedResolver keys by DNS name and ignores `node`, but specHash hashes only `ensNode` (param 26). The constructor should require `namehash(dnsName) == ensNode`, and/or the DNS name should become a hashed spec parameter | NEEDS-APPROVAL | G2-LIVE `test_G2F_liveResolverIgnoresNodeInsideData`; G1 dry run (`setText(bytes name,…)`) |
| P10 | **A-MR3 scope (F-G2-2).** The 600k worst case holds for ≤ 3 labels only (566,317 measured). Either cap the labels at 3, or restate the bound as `(n+1)·(ENS_GAS + ~8k)` | NEEDS-APPROVAL | G2-MOCK `test_G2M_worstHonestThreeLabelReadWithinAMR3` |
| P11 | **ENS_GAS (F-G2-3).** The live cold `resolve()` costs 19,784, against a cap of 120,000. Recommendation: keep 120k, because resolvers are upgradeable | NEEDS-APPROVAL (only if changed) | G2-LIVE |
| P12 | **A-U5 error.** A ProxyAdmin codehash drift at read time gives `ControlDrift(4, pinned[1], live)`, mirroring A-U1. The spec names no error for it | NEEDS-APPROVAL (part of Q5) | `gates/g5/src/G5UpgradePathLib.sol` |
| P13 | **Role-member cap derived from the gas budget (U-3, U-9).** Swap-path overhead rises by about 4,656 gas per role member. At the stub's cap of 8+8 the MVP is 119,554 (FAIL 105k). The spec names no member cap, and above any cap every swap reverts (`FieldUnreadable`), permanently, even after notice. Options: a cap derived from the budget (MVP ≤ 12 total members, not in pool; DERIVED), or hashing the members off the swap path at `poke()` and checking only the count plus a stored hash on the swap path. This also covers the 30k getter cap against a Safe with many owners (PLAUSIBLE) | NEEDS-APPROVAL | `docs/evidence/g7/g7-postreview.log` (`G7R\|members=…`) |
| P14 | **Which settlement path defines the G7 gate, and a real-Safe measurement.** TA full is 131,688 with a direct ERC-20 settle and 140,697 with claims or a middle hop (MOCK Safe). The asserted gate uses the conservative path. Measuring a real Safe 1.4.1 needs a new pinned dependency | NEEDS-APPROVAL | same log; `G7GasRevisedTest` |

Evidence for every item is in `docs/gates.md` and `docs/evidence/`.
