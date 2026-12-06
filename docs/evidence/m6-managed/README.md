# M6: one Breakwater hook in MANAGED mode on Sepolia, reading a real ENS text record (setup phase)

**Status: setup A1 to G3 complete (2026-12-06).** This page records the setup only. **Update:** the demo steps H and I ran later on 2026-12-06; their transactions are in `docs/evidence/m7-live-demo/README.md`.

Public data only: addresses, transaction hashes, blocks, gas and decoded reads. No key, password, RPC URL or commitment secret is recorded here. Every transaction was signed by Jan in his own terminal with the `breakwater-sepolia` keystore. The agent only prepared the commands and checked the results read-only.

- Chain: Sepolia (11155111).
- Branch: `d1/managed-sepolia`, cut from `main` at `f7909a4`. No change to `contracts/src`.
- Spec: `contracts/config/gala-managed-sepolia.json`, mode 0 (MANAGED), with:
  - T 60 s, P 300 s, G 300 s, Q 900 s;
  - fieldMask 4 (HAS_MINTERS), upgrade class U0;
  - issuer name `breakwater-demo.eth`.
- Deployer, also issuer, token admin and ENS owner: `0x575A92875ebf31A89674dD6788577572A42252c4`. One key plays every role, the same deviation as the SNAPSHOT run.

## Transactions

| Step | What | Tx hash | Block | Status | Gas used |
|---|---|---|---|---|---|
| A1 | Fresh ReplayGALA (admin = minter = deployer), deployer nonce 40, at `0x74831703B39D60d45cB3eB4b24132D4ACBB91448` | `0xbe7f210ed5f46eb61af90eed499a4cc9a75af32a5e5f2cd3177c37cc491c7f82` | 12,277,296 | 1 (success) | 9,045,017 |
| A2 | `mint(deployer, 430,000e18)` on the A1 token: the LP funding, minted before any hook exists. Deployer nonce 41 | `0xe6fd0561f841808fa27030d8440f17ba22ff4399450884d2b2380a1f9837b6db` | 12,277,327 | 1 (success) | 240,818 |
| A3 | `mint(deployer, 1,400,000e6)` on MockUSD `0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE` (open mint): mUSD top-up for the twin pools. Deployer nonce 42 | `0x5cfed8fceca63ee1f20b66000e84cc2d68d65328944d07ad11ca443024dde7f2` | 12,277,328 | 1 (success) | 42,543 |
| B1 | `mint(deployer, 10e6)` on MockUSDC `0x240b0316df57887dbbe58b586508b19e633a14aa` (open mint): 10 USDC to pay for the name. Deployer nonce 43 | `0xc7cd45525aa09ade1de6d661d5cd4b8aec20930fa295deddb3693e5b2c9ec247` | 12,277,330 | 1 (success) | 140,589 |
| B2 | `approve(ETHRegistrar 0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3, 10e6)` on MockUSDC. Deployer nonce 44 | `0xa82eb919bc50a3ef30a8b1c0e8b51df5be1b63017955f77f32e3c54f245a363a` | 12,277,332 | 1 (success) | 128,274 |
| B3 | `VerifiableFactory.deployProxy(PermissionedResolverImpl 0x115eb53f0c60696633855f90b138178fb40b2b2c, keccak256("breakwater-demo.eth"), initialize([(deployer, 1<<132 \| 1<<4)], []))`: our resolver, at `0xC8Cc69230608844166767da2eF2a1525351f309F`. Deployer nonce 45 | `0xa64814342157c03c21197e002600c68c5856b0cf461b0af31823e657e62829da` | 12,277,389 | 1 (success) | 791,010 |
| B4 | `ETHRegistrar.commit(0x471c8cc769c7b67745ce79a8bfe9c948523d4d876b2bbeec3a13b96f8b226c2a)`, the commitment for `breakwater-demo` (owner = deployer, resolver = B3, 1 year, no subregistry, no referrer), computed offline. Deployer nonce 46 | `0xd9657e565e4f6ec9cdadf1017102587a7e6dccfd9cb212a312c718a4a7dcfb9a` | 12,277,419 | 1 (success) | 127,458 |
| B6 | `ETHRegistrar.register("breakwater-demo", deployer, <secret>, 0x0, resolver B3, 31536000, MockUSDC, 0x0)`: registers `breakwater-demo.eth` for one year, paid in MockUSDC. Deployer nonce 47 | `0x04f44d93013b3c496316e91796d8e24a56997c54e175173dbf95a3d90742981d` | 12,277,443 | 1 (success) | 680,794 |

Notes:
- **A1:** the gas used equals the Phase 2 receipt for the same creation bytes (9,045,017). Effective gas price 41,740 wei, so the cost was 0.000000377539 ETH.
- **A2:** the gas used equals the plan's figure from our own Sepolia receipt for the same call shape (240,818). One `Transfer(0x0 → deployer, 430,000e18)` log. Effective gas price 15,127 wei, so the cost was 0.000000003643 ETH.
- **A3:** 42,543 gas, below the plan's live estimate of 42,906. One `Transfer(0x0 → deployer, 1,400,000,000,000)` log. Effective gas price 15,964 wei, so the cost was 0.000000000679 ETH.
- **B1:** 140,589 gas, below the plan's live estimate of 141,730. One `Transfer(0x0 → deployer, 10,000,000)` log. Effective gas price 16,102 wei, so the cost was 0.000000002264 ETH.
- **B2:** 128,274 gas, below the plan's live estimate of 129,715. One `Approval(deployer → ETHRegistrar, 10,000,000)` log. Effective gas price 17,457 wei, so the cost was 0.000000002239 ETH.
- **B3:** 791,010 gas, below the plan's live estimate of 816,973. Sent to the VerifiableFactory `0xDa70306C98E97eCe36F997a21368e53298572991` with selector `0x5d84121a` (`deployProxy(address,uint256,bytes)`). Five logs: four from the new proxy, including `Upgraded(0x115e…2b2c)` and `Initialized`, and one from the factory with the deployer and the proxy as indexed topics. Effective gas price 17,889 wei, so the cost was 0.000000014150 ETH. Read afterwards: the proxy has 77 bytes of code, at the address the plan predicted; deployer nonce 46, pending 46.
- **B4:** 127,458 gas, below the plan's live estimate of 128,547. Calldata is selector `0xf14fcbc8` (`commit(bytes32)`) followed by the commitment. One `CommitmentMade` log (topic `0x561e…dbcb`) whose data is the same commitment. Effective gas price 28,567 wei, so the cost was 0.000000003641 ETH. Read afterwards: `commitmentAt(commitment)` = 1,796,494,272, the timestamp of block 12,277,419. So `register` may run from timestamp 1,796,494,332 (+60 s) and must run before 1,796,580,672 (+86,400 s). The commit secret was generated and kept in Jan's terminal only; it was not sent in any RPC call and is not recorded here.
- **B6:** 680,794 gas, 9,498 above the G1 fork receipt of 671,296. Selector `0xcff3e7c2` (`register(string,address,bytes32,address,address,uint64,address,bytes32)`). Nine logs, among them a MockUSDC `Transfer(deployer → 0x84d3a426d4e12e955d1df95db0b24fe26afe39d3, 8,000,021)` and an ERC-1155 `TransferSingle(operator = ETHRegistrar, from = 0x0, to = deployer, id = 0x167527e1acff1ac034b94ed5c3de158d1f0c3b4a3853c693af571f2b00000000, value = 1)` from the ETHRegistry. Effective gas price 32,761 wei, so the cost was 0.000000022303 ETH. The secret is in the calldata, as commit-reveal requires; it is not copied here.
- Each call's calldata was decoded with its known signature (`mint(address,uint256)`, selector `0x40c10f19`; `approve(address,uint256)`, selector `0x095ea7b3`) and matches the plan's command.
- **Worktree deployments file** (`contracts/deployments/11155111.json`, after A1): `replayGALA` now names the A1 token, and `hookGALA` is removed so that `DeployHook` can deploy the MANAGED hook. The other keys are unchanged. **Correction (2026-12-06):** that worktree copy was committed in PR #26 and overwrote `main`'s `contracts/deployments/11155111.json`, so the verifier on `main` failed (2 FAIL, then a crash). The fix PR restored `main`'s SNAPSHOT addresses from `f7909a4` and moved the MANAGED addresses to `contracts/deployments/11155111-managed.json`, which the verifier and the forge scripts do not read. The `bw-managed` worktree keeps its own copy for the demo.

## Gates

### Gate 1: fresh token codehash (after A1): PASS

Read-only, after A1 mined:

| Read | Expected | Result |
|---|---|---|
| `keccak256(code)` of `0x7483…1448` | `0x3f4037358e171cadcaa65e49b5ad933d27f573dce3ead5e77ad168be7c7daac5` (the live ReplayGALA, accepted by C1) | `0x3f4037358e171cadcaa65e49b5ad933d27f573dce3ead5e77ad168be7c7daac5` |
| Code size | – | 4,992 bytes |
| `name()`, `symbol()` | – | "Replay GALA (test only)", "rGALA" |
| `totalSupply()` | 0 | 0 |
| `getRoleMemberCount(DEFAULT_ADMIN_ROLE)`, member 0 | 1, the deployer | 1, `0x575A92875ebf31A89674dD6788577572A42252c4` |
| `getRoleMemberCount(MINTER_ROLE)`, member 0 | 1, the deployer | 1, `0x575A92875ebf31A89674dD6788577572A42252c4` |
| Deployer nonce after A1 | 41 | 41 |

## Checks after A2 to B2

Read-only, at block 12,277,357 unless a block is named. Token amounts are raw units: the A1 token has 18 decimals, MockUSD and MockUSDC have 6.

| Read | Expected | Result |
|---|---|---|
| A1 token `totalSupply()` | 430,000e18, all minted in A2 before any hook exists | 430000000000000000000000 |
| A1 token `balanceOf(deployer)` | 430,000e18 | 430000000000000000000000 |
| MockUSD `balanceOf(deployer)` at block 12,277,327 (before A3) | – | 650,951,263,696 (650,951.263696 mUSD) |
| MockUSD `balanceOf(deployer)` | the A3 amount more; at least the ~1,974,524 mUSD the twin pools need (plan §6) | 2,050,951,263,696 (2,050,951.263696 mUSD) |
| MockUSDC `symbol()`, `decimals()` | – | "USDC", 6 |
| MockUSDC `balanceOf(deployer)` at block 12,277,329 (before B1) | – | 0 |
| MockUSDC `balanceOf(deployer)` | at least the 8.000021 USDC that B6 pays | 10,000,000 (10.000000 USDC) |
| MockUSDC `allowance(deployer, ETHRegistrar 0xf633…a3d3)` | 10,000,000 | 10,000,000 |
| Deployer nonce, latest and pending | 45 and 45 (nonces 40 to 44 used by A1 to B2, nothing pending) | 45 and 45 |
| Deployer ETH balance | the plan's read at block 12,277,044 (0.099524187773241093, nonce 40) minus the A1 to B2 costs (386,364,063,214 wei) | 0.099523801409177879, equal to the wei |
| B3 pre-read: `VerifiableFactory.predictProxyAddress(deployer, keccak256("breakwater-demo.eth"))` | `0xC8Cc69230608844166767da2eF2a1525351f309F` (plan §3) | `0xC8Cc69230608844166767da2eF2a1525351f309F`, code `0x` (no proxy yet) |

Gas so far: A1 to B2, 9,597,241; A1 to B3, 10,388,251.

### Before B4: the commitment formula, checked without the secret

The live ETHRegistrar computes `makeCommitment` as `keccak256(abi.encode(label, owner, secret, subregistry, resolver, duration, referrer))` (upstream source in `docs/evidence/g1/upstream/src/registrar_ETHRegistrar.sol`). Read-only, at block 12,277,394, with a throwaway secret `0x1111…1111` that is never used for the real commitment:

| Read | Result |
|---|---|
| Offline `cast keccak (cast abi-encode …)` with the throwaway secret | `0xf988f276ed536cb15d8059bc27349f79a44c32ae3636f640687778b921a4ccae` |
| Live `makeCommitment(…)` with the same inputs | `0xf988f276ed536cb15d8059bc27349f79a44c32ae3636f640687778b921a4ccae` (equal) |
| `isAvailable("breakwater-demo")` | true |
| `MIN_COMMITMENT_AGE()`, `MAX_COMMITMENT_AGE()` | 60, 86,400 |
| `eth_estimateGas` for `commit(bytes32)` from the deployer | 128,547 |

So B4 computes the real commitment offline, and the real secret never goes into any RPC call before B6.

### Before B6 (read-only, block 12,277,426, timestamp 1,796,494,356)

| Read | Expected | Result |
|---|---|---|
| `isAvailable("breakwater-demo")` | true | true |
| `getRegisterPrice("breakwater-demo", 31536000, MockUSDC)` | 8,000,021 base, 0 premium (G1 fork) | 8,000,021 and 0 |
| MockUSDC balance and allowance to the ETHRegistrar | at least 8,000,021 each | 10,000,000 and 10,000,000 |
| `ETHRegistry.getResolver("breakwater-demo")` | zero (not registered yet) | `0x0000000000000000000000000000000000000000` |
| Deployer nonce, latest and pending | 47 and 47 | 47 and 47 |
| B5 wait | latest timestamp ≥ 1,796,494,332 | 1,796,494,356: B5 already satisfied |

Gas so far, A1 to B4: 10,515,709.

## Checks after B6 (read-only, block 12,277,443 onwards)

| Read | Expected | Result |
|---|---|---|
| `RootRegistry.getSubregistry("eth")` | the ETHRegistry | `0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4` |
| `ETHRegistry.getResolver("breakwater-demo")` | the B3 resolver | `0xC8Cc69230608844166767da2eF2a1525351f309F` |
| `ETHRegistry.ownerOf(0x167527e1…00000000)` (the id in B6's `TransferSingle`) | the deployer | `0x575A92875ebf31A89674dD6788577572A42252c4` |
| `isAvailable("breakwater-demo")` | false | false |
| `commitmentAt(0x471c…6c2a)` | 0 (consumed) | 0 |
| MockUSDC balance, and allowance left to the ETHRegistrar | 10,000,000 − 8,000,021 = 1,999,979 each | 1,999,979 and 1,999,979 |
| `breakwater.manifest` and `breakwater.fields`, read through RootRegistry → ETHRegistry → resolver → `resolve(dnsName, text(node, key))` | empty (not published yet) | `""` and `""` |
| Deployer nonce, latest and pending | 48 and 48 | 48 and 48 |
| Deployer ETH balance | the plan's read (block 12,277,044) minus the A1 to B6 costs (426,459,026,024 wei) | 0.099523761314215069, equal to the wei |

Gas so far, A1 to B6: 11,196,503.

## E1: MineHookSalt (no broadcast)

Run by the agent in the worktree, read-only against Sepolia: `POOL_MANAGER=0xE03A1074c86CFeDd5C142C4F04F1a1536e203543 REPLAY=GALA SPEC_FILE=config/gala-managed-sepolia.json FOUNDRY_PROFILE=script forge script script/MineHookSalt.s.sol --rpc-url <RPC>`. Exit 0. The first attempt without `POOL_MANAGER` stopped at the script's own check ("POOL_MANAGER is not set"), before any computation; the value is the PoolManager of the earlier Sepolia runs (`docs/sepolia-run-sheet.md`).

| Output | Value |
|---|---|
| chain id, mode | 11155111, 0 (MANAGED) |
| token | `0x74831703B39D60d45cB3eB4b24132D4ACBB91448` |
| PoolManager, CREATE2 deployer | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`, `0x4e59b44847b379578588920cA78FbF26c0B4956C` |
| required flags, address low 14 bits | 10368, 10368 |
| velocityCap (2% of the token reserve) | 3921957168473807941712, equal to the config file |
| fieldMask | 4 |
| salt | `0x…029e` (670) |
| predicted hook address | `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` (no code at block 12,277,463) |
| init-code hash | `0x10fa81b2d08becbb855ca88f6c06d02e49d4aba514656d239f34d683eef35da3` |
| constructor-args hash | `0xc19d0f73a24032524b937e79535a308f58c05930ced0964b7c1f3ae87e07e3eb` |
| creation-code hash (no args) | `0x90ce79276ceba4431a20d5557dddee32bd0d80792547f705095cf4b1b119b781` |
| git blob id of `src/BreakwaterHook.sol` | `b5bb2dd041e6131ef4c6b0b3b5c4882c09546095`, the same as `main` |
| independent recomputation | matched the miner |

## C1: fingerprint M1 (offline)

Live reads at block 12,277,458:

| Read | Result |
|---|---|
| `getRoleMemberCount(DEFAULT_ADMIN_ROLE)`, member 0 | 1, the deployer |
| `MINTER_ROLE()` | `0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6` (equal to `keccak256("MINTER_ROLE")`) |
| `getRoleMemberCount(MINTER_ROLE)`, member 0 | 1, the deployer |
| `keccak256(code)` | `0x3f4037358e171cadcaa65e49b5ad933d27f573dce3ead5e77ad168be7c7daac5`, equal to `pinnedCodehashes[0]` |

Input `input-m1.json`: the config's 29 spec parameters unchanged, with `raw.f1.admins = [deployer]`, `raw.f2.minters = [deployer]` and `raw.f4.tokenCodehash` as read. `node tools/bw-cli/bin/bw.mjs fingerprint --from-fields docs/evidence/m6-managed/input-m1.json` exited 0 with nothing on stderr: no validity warning, no C-F4 mismatch, and the `fields` self-check passed. Its stdout is `fingerprint-m1.json`.

| Output | Value |
|---|---|
| F1 (admins), F2 (minters) | `0xf5b77c7c8262f00223946af974d1d6210c21981946c195e98733639d762436fc` each (both are the one-address set `[deployer]`) |
| F4 (code) | `0xb0f0d7292cfb989c3dcc446f8be6ce735f2b2d6ef310c0d23236bd3acd362c70` |
| F0, F3, F5, F6, T1 to T3 | zero (masked or unused) |
| swapHash | `0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7` |
| tripHash | `0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf` |
| specHash | `0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4` |
| manifest M1 (`manifest-m1.txt`, 204 characters) | `bw1:0x369f…98a7:0x64aa…4dbf:0xc387…73c4` |
| fields (`fields-m1.json`, 3,213 bytes) | keccak256 of the text `0xfd989bcd0cc6d96f46defa1198131dea65f1b0ff76072e72c4165c9991511b95` |

`manifest-m1.txt` and `fields-m1.json` hold the exact bytes, with no trailing newline; keccak256 of the manifest text is `0x3cf53afb3940e94d77d02f02dbfa995d1a58a1861d575cdbe19b83f4e66bcf73`.

## Before D1 and D2 (read-only, block 12,277,463)

- `cast calldata "setText(bytes,string,string)" …` built from each file, then decoded offline: the name is `0x0f627265616b77617465722d64656d6f0365746800` (`breakwater-demo.eth`, DNS-encoded), and the value bytes equal the file bytes, for both D1 and D2.
- `eth_estimateGas` from the deployer on the B3 resolver:
  - D1, `setText(dnsName, "breakwater.fields", fields-m1)`: **12,108,207** (plan ≈12.0 M, derived);
  - D2, `setText(dnsName, "breakwater.manifest", M1)`: **1,185,898** (plan ≈1.0 M, derived).
- Gas price 24,549 wei at that block: about 0.000000297 ETH for D1 and 0.000000029 ETH for D2.

## Checks after setup (plan §12)

## D1, D2 (signed by Jan)

| Step | What | Tx hash | Block | Status | Gas used |
|---|---|---|---|---|---|
| D1 | `setText(dnsName, "breakwater.fields", fields-m1)` on the B3 resolver. Deployer nonce 48 | `0x4075e3820799dbbabe96e2ec1b1703d05e63989b491ccc20c8f983b9b691f8ab` | 12,277,495 | 1 (success) | 11,571,734 |
| D2 | `setText(dnsName, "breakwater.manifest", M1)` on the B3 resolver. Deployer nonce 49 | `0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b` | 12,277,499 | 1 (success) | 927,090 |

Jan's read-backs printed EQUAL for both: D1 directly on the resolver; D2 through RootRegistry → ETHRegistry → resolver → `resolve`, compared byte for byte with `abi.encode(M1)`. Deployer nonce afterwards 50, pending 50.

## Gate 2: DeployHook simulation (no broadcast): PASS

Run by the agent in the worktree: `POOL_MANAGER=… REPLAY=GALA SPEC_FILE=config/gala-managed-sepolia.json FOUNDRY_PROFILE=script forge script script/DeployHook.s.sol --rpc-url <RPC> --sender <deployer>`, without `--broadcast`. Exit 0, "Script ran successfully", "SIMULATION COMPLETE". Full output (RPC URL filtered; checked absent) in `gate2-deployhook-simulation.txt`.

- hook address (== mined): `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`; salt 670; init-code hash `0x10fa…5da3`, both equal to E1.
- low 14 bits 10368 = required flags 10368; velocityCap 3921957168473807941712.
- hook specHash `0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4`, equal to C1's specHash. The constructor, including `_requireManifestPublished` and the production ManifestReader reading M1 from live ENS, ran without a revert.
- One CREATE2 transaction through `0x4e59…956C`. Forge's gas limit 47,773,488 (its 130% margin over about 36.7 M simulated), above the plan's derived ≈32.6 M. Forge estimated 0.0000416 ETH at most.
- Deployments file not written (simulation).

## E3: MANAGED hook deployed (signed by Jan)

| Step | What | Tx hash | Block | Status | Gas used |
|---|---|---|---|---|---|
| E3 | `DeployHook` (REPLAY=GALA, MANAGED spec): CREATE2 through `0x4e59…956C`, salt 670, hook at `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`. Deployer nonce 50 | `0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb` | 12,278,181 | 1 (success) | 32,665,633 |

Effective gas price 27,370 wei. 32,665,633 gas is close to the plan's derived ≈32.6 M; forge's simulated limit was 47,773,488. Jan reported code size 19,909 and `hookGALA` = the hook in the worktree's deployments file.

### Checks after E3 (plan §12; read-only, block 12,278,193): PASS

| Read | Expected | Result |
|---|---|---|
| code size | > 0 | 19,909 |
| `mode()` | 0 (MANAGED) | 0 |
| `specHash()` | C1 specHash `0xc387…73c4` | `0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4` |
| `status().state` | 0 (ACTIVE) | 0 |
| `status().activeSwapHash` | M1 swapHash `0x369f…98a7` | `0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7` |
| `status().activeTripHash` | M1 tripHash `0x64aa…4dbf` | `0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf` |
| `status()` pending hashes, timestamps | all zero | all zero |
| `liveSwapHash()` | M1 swapHash | `0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7` |
| Deployer nonce, latest and pending | 51 and 51 | 51 and 51 |

### CreateTwinPools simulation (agent, no broadcast)

Exit 0, "SIMULATION COMPLETE". Token is currency1 (`token is currency0: false`), as the plan assumed. Six transactions: approve token, approve mUSD, initialize hookless, add liquidity hookless, initialize protected, add liquidity protected; forge's total gas 3,125,540 (with its 130% margin).

- hookless pool id `0xc8bf4140ecf1bd52126041db8c72ea3d9962add432be3ac8580712e9927daeb8`;
- protected pool id `0x631c8808905389d0cf93b4facd90234a450fff5ce497090156fd324ff03d8e8d`;
- reserves in each (token raw, mUSD raw): 196097858423690397085633, 987262184075. 2% of that token reserve is the velocityCap 3921957168473807941712;
- "the two pools are identical".

## F1–F6 and G3: twin pools and swap approval (signed by Jan)

Labels: **MEASURED (SEPOLIA)** = a receipt or a read-only call on Sepolia, backed by the tx hash in the row; nothing below is a demo claim. No `poke()` was called.

| Step | What | Tx hash | Block | Status | Gas used | Label |
|---|---|---|---|---|---|---|
| F1 | `approve` the token to PoolModifyLiquidityTest (selector `0x095ea7b3`). Nonce 51 | `0xdd926b65e9fd414737c9aff404d75594e2ee8d0a2fae8124621ed058a8989288` | 12,278,208 | 1 (success) | 128,535 | MEASURED (SEPOLIA) |
| F2 | `approve` mUSD (`0x095ea7b3`). Nonce 52 | `0x63cb7b182ad96a0b376dfa11c44cdc7c8d12f1f0058c9f1e7c76626ef3720dba` | 12,278,209 | 1 (success) | 20,630 | MEASURED (SEPOLIA) |
| F3 | `PoolManager.initialize` hookless pool (`0x6276cbbe`). Nonce 53 | `0x92450ea5babb5be351a0a2278b1ef0f38df5fd7aceca3416707310cb28d38ded` | 12,278,210 | 1 (success) | 133,996 | MEASURED (SEPOLIA) |
| F4 | `modifyLiquidity` hookless pool (`0x5a6bcfda`). Nonce 54 | `0x5d9972fe47b05b5c7dc2b7dd2cacfcb3527187483e585d52c4871212d26dcc9a` | 12,278,211 | 1 (success) | 910,476 | MEASURED (SEPOLIA) |
| F5 | `PoolManager.initialize` protected pool (`0x6276cbbe`). Nonce 55 | `0xa0d81339a52729ff4bb2a047f6191f68499bbbabe8fd7dad292e3e93fe4b1ece` | 12,278,212 | 1 (success) | 249,366 | MEASURED (SEPOLIA) |
| F6 | `modifyLiquidity` protected pool (`0x5a6bcfda`). Nonce 56 | `0x797d7cd9e644717ba57e9fdf29f66bf4346d899c733f87250f730c3d687df7ba` | 12,278,214 | 1 (success) | 819,836 | MEASURED (SEPOLIA) |
| G3 | `approve(PoolSwapTest 0x9b6b46e2c869aa39918db7f52f5557fe577b6eee, max uint)` on the token. Nonce 57 | `0x6215c2432530613b716fafcd2e6b8ccdb523af245f08e9b661997d210c6bad4d` | 12,278,280 | 1 (success) | 128,535 | MEASURED (SEPOLIA) |

F total 2,262,839 gas, equal to the plan's figure from the SNAPSHOT run's receipts (S). All seven from the deployer, nonces 51 to 57 in order.

### Checks after F and G3 (read-only, block 12,278,356): PASS

| Read | Expected | Result | Label |
|---|---|---|---|
| `keccak256(abi.encode(PoolKey(mUSD, token, 3000, 60, hooks = 0)))` (offline) | hookless id | `0xc8bf4140ecf1bd52126041db8c72ea3d9962add432be3ac8580712e9927daeb8` | – |
| same with `hooks = 0x4365…2880` (offline) | protected id | `0x631c8808905389d0cf93b4facd90234a450fff5ce497090156fd324ff03d8e8d` | – |
| `Initialize` log in F3 | hookless id, fee 3000, tickSpacing 60, hooks 0 | id `0xc8bf…aeb8`, 3000, 60, `0x0000…0000`, sqrtPriceX96 35310165899753051554355964163283953, tick 260160 | MEASURED (SEPOLIA) |
| `Initialize` log in F5 | protected id, hooks = the MANAGED hook | id `0x631c…8e8d`, 3000, 60, `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880`, same sqrtPriceX96 and tick | MEASURED (SEPOLIA) |
| PoolManager `extsload` slot0, hookless | – | sqrtPriceX96 35310165899753051554355964163283953, tick 260160, protocolFee 0, lpFee 3000 | MEASURED (SEPOLIA) |
| PoolManager `extsload` slot0, protected | equal to hookless | identical: 35310165899753051554355964163283953, 260160, 0, 3000 | MEASURED (SEPOLIA) |
| PoolManager `extsload` liquidity, hookless and protected | equal | 440000000000000000 and 440000000000000000 | MEASURED (SEPOLIA) |
| Token held by the PoolManager | 2 × 196097858423690397085633 (simulated reserve per pool) | 392195716847380794171268 (= 2 × 196097858423690397085634, rounding up by 1 wei per pool) | MEASURED (SEPOLIA) |
| Hook `status()` | ACTIVE, M1 hashes, nothing pending | state 0 (ACTIVE); activeSwapHash `0x369f…98a7`; activeTripHash `0x64aa…4dbf`; pending hashes and all timestamps 0 | MEASURED (SEPOLIA) |
| Hook `liveSwapHash()` | M1 swapHash | `0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7` | MEASURED (SEPOLIA) |
| Token `allowance(deployer, PoolSwapTest)` | max uint | 115792089237316195423570985008687907145322777615575939309044024064031040839935 | MEASURED (SEPOLIA) |
| Deployer nonce, latest and pending | 58 and 58 | 58 and 58 | MEASURED (SEPOLIA) |

**Setup A1 to G3 is complete.** Nothing on this page DEMONSTRATES the hook blocking or allowing a swap on Sepolia: that is the live demo, in `docs/evidence/m7-live-demo/README.md`.

## Verifier on main (after setup)

`python3 -I docs/evidence/m5-verify/verify_sepolia.py` on `main` (`f7909a4`, main's own `contracts/deployments/11155111.json`, unchanged): exit 0, `PASS: 200   FAIL: 0`. The output was grepped for the RPC URL (0 matches). The SNAPSHOT deployment it checks is untouched by this run.
