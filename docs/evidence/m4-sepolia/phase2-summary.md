# Phase 2 summary: Sepolia deployment of the replay contracts, two hooks and four pools

Chain: Sepolia (11155111). Deployer / signer (fresh burner keystore `breakwater-sepolia`, no code): `0x575A92875ebf31A89674dD6788577572A42252c4`.
Every item with a transaction hash is **DEMONSTRATED (SEPOLIA)**. gasUsed and blocks below come from `cast receipt`, not from the broadcast folder.
Items without a hash carry their real label (see the end). Nothing in this file touches Phase 3 or Phase 4; no attack was sent.

## 1. Current set (the one in use; `contracts/deployments/11155111.json`)

| Contract | Address |
|---|---|
| MockUSD | `0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE` |
| ReplayDOT | `0x1Aa6324112a57ec8c184B9251963535D238532Dc` |
| FlawedGateway | `0x34E228A4f3B2eD8Ac861E113035249111E4bAe2A` |
| ReplayDOTAttacker | `0x997A097C35F9bb2fA4c5FEb4210dc8D803B6702f` |
| ReplayGALA | `0x46552a0762eA72802353476a874549A3AdA657E2` |
| ReplayGALAMinter | `0xb66e9A3C36Dc6995cbd79F2224e244f48A90524A` |

## 2. Hooks and salts (SNAPSHOT mode, mined against the current set's tokens)

| Hook | Address | Salt (decimal / bytes32) | Low 14 bits |
|---|---|---|---|
| DOT | `0xd00fDF57e59FbBF810Ad4a28Bf802B56044ca880` | 92311 / `0x0000000000000000000000000000000000000000000000000000000000016897` | 10368 |
| GALA | `0xa804c25B26543F47B991fb0EF7145ffe13Ed6880` | 70436 / `0x0000000000000000000000000000000000000000000000000000000000011324` | 10368 |

Deployed address equals the mined address for both (`2.2`, `2.3`, `2.5`, `2.6`); runtime code size on chain is 19909 bytes for both; `2.8-bits.txt` shows 10368 for both.

## 3. Pool ids (fee 3000, tickSpacing 60, same price, liquidity 440000000000000000 in each, read from the PoolManager)

| Pool | Id |
|---|---|
| DOT hookless | `0x5b2407d53b9c7e03adeff42a1cbb0214bf45cfc05f237390e3dc0b41b09acf69` |
| DOT protected | `0x970eb1c599034b60fe4a0b1c562968bf5357a7949c937428caa829d10932f474` |
| GALA hookless | `0x3834c0bfff4d7618d4ddfd2e8b6b7d105b9332230e6aca6a54de071d52845336` |
| GALA protected | `0x4620050e1be64f98d386f87734c8dfe82772109637371834aca9935acba7a78c` |

## 4. Transactions of the current set (DEMONSTRATED (SEPOLIA))

### 4.1 DeployReplays (2.1, second run; 11 transactions)

| # | Transaction hash | Item | Block | gasUsed |
|---|---|---|---|---|
| 1 | `0x68be0d190f3b2fa1c8671188055004ccdf68eaa8b2facecd67bf3e6f8a4bf6c7` | MockUSD deploy | 12275514 | 4160145 |
| 2 | `0x26bb4c257735b3fea62dbcbbe9167efa3c63d4d10f9748864458bbe2b4aaf5bc` | ReplayDOT deploy | 12275515 | 9359478 |
| 3 | `0x5c826480764bf1952544cc4b6ce6d9d52bc4f96770d03f7654eda6058568f790` | FlawedGateway deploy | 12275516 | 1045722 |
| 4 | `0xc6a66128eb238fc24751e72636f29ccf4465c1bcadc96ace4647a3ac1148d20a` | ReplayDOT grantRole(bytes32,address) | 12275517 | 378293 |
| 5 | `0xc429e078054c9c5bccb56f87f0bc65be554aee854525f25b238c3dede5ee86dc` | ReplayDOTAttacker deploy | 12275518 | 4902682 |
| 6 | `0x2d70e908afadd779645e270ffb4bd58f640a8183cf7f53767a69b67725315eea` | ReplayGALA deploy | 12275519 | 9045017 |
| 7 | `0x41d1d05f5ed08246b30e41dd9ec87dfa397f9e79c40290345f856183fe8c05b5` | ReplayGALAMinter deploy | 12275520 | 3508006 |
| 8 | `0x0420108e05f95ecb2ecf5e1e6efe0c41dd1dbb076333d0949a186afac87af145` | ReplayGALA grantRole(bytes32,address) | 12275521 | 366327 |
| 9 | `0xd4d5b41bf1f823e6297f4805d525ceeb2dc01c05607197cad67234931dd88e37` | ReplayDOT mint(address,uint256) | 12275522 | 240796 |
| 10 | `0x13830d3ed08661bb8f4a4619634bed21523c056394cb5c3581aeaa67c6d9b0dd` | ReplayGALA mint(address,uint256) | 12275523 | 240818 |
| 11 | `0x817f5ae77a5619dcc74487d187148d39c0031e24a8774cd73337950268244983` | MockUSD mint(address,uint256) | 12275524 | 238383 |
| | | **sum** | | **33485667** |

### 4.2 DeployHook (2.3 DOT and 2.6 GALA)

| Hook | Transaction hash | Block | gasUsed | gas limit sent |
|---|---|---|---|---|
| DOT | `0x8b44b71434bae9707fcd9ad09b6895ff3928771202e6d13085d74e359d2f994e` | 12275554 | 32204326 | 44482224 |
| GALA | `0x1e502d52a2c4012da3d6578c500150891449dceba96ace2074abcde265718403` | 12275608 | 32195006 | 44469350 |

### 4.3 CreateTwinPools DOT (2.4; 6 transactions)

| # | Transaction hash | Item | Block | gasUsed |
|---|---|---|---|---|
| 1 | `0xbaa20588832a635735ba760ee4dd7b4968692bec361e8babb4f5adcf16d0f6d1` |  approve(address,uint256) | 12275574 | 128535 |
| 2 | `0x2f3d83f52ef3366e454f3636bb1c8d273d083502e6cd6dcca1d9c3896ef94eda` |  approve(address,uint256) | 12275575 | 128550 |
| 3 | `0x756da58eabdf37937ee1b24482b3c709439401b150faa3a8a20c845f42a0c546` |  initialize((address,address,uint24,int24,address),uint160) | 12275576 | 133996 |
| 4 | `0x534dda125943c9f3651f043fb3cf11c219b13cab569acefcb3290c9de47207ef` |  modifyLiquidity((address,address,uint24,int24,address),(int24,int24,int256,bytes32),bytes) | 12275577 | 1008568 |
| 5 | `0x4d2e3cd235a770c225d6b8f17e4deb1f48a6e12e2542fdcd0162be8eb07c75f3` |  initialize((address,address,uint24,int24,address),uint160) | 12275578 | 249366 |
| 6 | `0x2ca0b2d409ccd2f2e094a18b5c527f38a68a6549e2d348d88b122956b364fe8d` |  modifyLiquidity((address,address,uint24,int24,address),(int24,int24,int256,bytes32),bytes) | 12275579 | 820008 |
| | | **sum** | | **2469023** |

### 4.4 CreateTwinPools GALA (2.7; 6 transactions)

| # | Transaction hash | Item | Block | gasUsed |
|---|---|---|---|---|
| 1 | `0x6bec7572ed0ec1f370e2c6e256b36455be4571c54a14ef71418a52072ec4ef52` |  approve(address,uint256) | 12275620 | 128535 |
| 2 | `0xb50090960ed0fb68c5630b040017776c01869d1779393e22c3632d666b0b82cd` |  approve(address,uint256) | 12275621 | 20630 |
| 3 | `0xc24f03df3dba109c535a6dd859490375e807f7f3b328b40d5973b7d21826f807` |  initialize((address,address,uint24,int24,address),uint160) | 12275622 | 133996 |
| 4 | `0xef4d084e5da75fb00217608a1c3b7811d2fb69554ef0d3765095fdfd7f4af934` |  modifyLiquidity((address,address,uint24,int24,address),(int24,int24,int256,bytes32),bytes) | 12275623 | 910476 |
| 5 | `0x301437ffad0fdf6a7df10a44558c6ca0bfe63f2b0faac99efcbdab750d94eefe` |  initialize((address,address,uint24,int24,address),uint160) | 12275624 | 249366 |
| 6 | `0x4fb8cc26a872abe574d9876bf953571c194ff370c276e5dda4c84cf7729ac194` |  modifyLiquidity((address,address,uint24,int24,address),(int24,int24,int256,bytes32),bytes) | 12275625 | 819836 |
| | | **sum** | | **2262839** |

## 5. ORPHANED sets (NOT used by any later step)

### 5.1 First DeployReplays run, same signer, deployed by mistake by a repeated command

Full list (six addresses, 11 hashes, gasUsed): `2.1-orphaned-first-set.md`. Six addresses:

| Contract | Address |
|---|---|
| MockUSD | `0xa90276C848c0E4f516989CD5236084058Ad0e1fa` |
| ReplayDOT | `0x6E973Ae79Afa119884e313Be78B8134D44E62D6a` |
| FlawedGateway | `0xD04f49Af7e585C618f6Ab3F38E088d34667f8539` |
| ReplayDOTAttacker | `0x9BfeD48715f97Bbc3B0d4219eC3F6868555174b1` |
| ReplayGALA | `0x52CF60Cf796f8D9f9E3a83Dd76ec5D3DEc8ad083` |
| ReplayGALAMinter | `0x3515a603A5A852f222bF2f55Be20Ed64728F478A` |

### 5.2 First attempt, old signer `0xF181E84FD8273f6fd8bb9C32a67497cfCCdCa039` (EIP-7702 delegation `0xef0100` + `63c0c19a282a1b52b07dd5a65b58948a07dae32b`)

DeployReplays failed after two mined transactions with "in-flight transaction limit reached for delegated accounts". Output: `2.1-FAILED-first-attempt.txt`; broadcast folder: `2.1-failed-broadcast-folder/`. Mined before the failure (DEMONSTRATED (SEPOLIA)):

| # | Transaction hash | Item | Block | gasUsed |
|---|---|---|---|---|
| 1 | `0x5e5d59757e0b296e9e4c7279800fa8b37d1d8ac06e761d4775ec7c2d8354dfc6` | MockUSD deploy | 12274763 | 4160145 |
| 2 | `0xec279d42d5deab54d235b4e8b2b4438643fa295bda93dbc636871cc1482c7bd5` | ReplayDOT deploy | 12274764 | 9359478 |
| | | **sum** | | **13519623** |

MockUSD `0xa4346b8e596DBE7495dEAeA9a2c0727D732665cD`, ReplayDOT `0xd2f30C0ee335b94042aB1262a351C59334523C02`. That keystore is renamed `breakwater-sepolia-old`; the fresh account is used for everything else.

## 6. OBSERVED facts

1. **Per-transaction gas cap not enforced on Sepolia (as of these blocks).** The DOT hook deployment was sent with gas limit 44,482,224 and mined in block 12275554 (gasUsed 32204326); the GALA hook deployment was sent with gas limit 44,469,350 and mined in block 12275608. Both are above 16,777,216 (EIP-7825). This is an observation of two transactions at these blocks, not a statement about Sepolia's rules in general.
2. **Delegated-account failure.** The first signer had an EIP-7702 delegation; Sepolia refused further in-flight transactions ("in-flight transaction limit reached for delegated accounts"). The run switched to a fresh account with no code (S12 checked: `cast code` printed 0x).
3. **Repeated commands.** (a) The second DeployReplays run (`--start-fresh`) created the orphaned set of section 5.1 and overwrote `2.1-deploy-replays.txt` and `deployments/11155111.json`; the salt mined for the first set's token was discarded and mined again (DOT 21425 was for the first set; the DOT salt in section 2 is 92311). (b) The 2.4 command was run three times; the first run mined, the two repeats reverted in simulation with `PoolAlreadyInitialized()` and sent nothing. The first run's console output was overwritten, so `2.4-twin-pools-dot.txt` was rebuilt from the broadcast json, `cast receipt` and a state read, and says so in its header. The failed repeats are in `2.4-rerun-FAILED-PoolAlreadyInitialized.txt`.
4. **Dry runs used `--sender` only** (no `--account`), because the keystore prompt cannot be shown to the agent; the real runs used `--account breakwater-sepolia --slow`.
5. **Run sheet text to update:** its note that the largest transaction is below the 16,777,216 cap applied to the local estimates; the Sepolia hook transactions are about 44.5M gas.

## 7. Labels of the items without a transaction hash

- `2.2-mine-dot.txt`, `2.5-mine-gala.txt`, `2.8-bits.txt`, the pool-id and liquidity reads: MEASURED (read-only, Sepolia state or local computation).
- Preflight (`docs/evidence/m3/sepolia-preflight-*-new-deployer.txt`): MEASURED (read-only).
- Funding estimate of the run sheet: ESTIMATE (the real total is in section 8).
- The RPC key appeared in a tool output inside the chat once (an error text printed by `cast`); no saved file contains it (grep 0). Rotate the key after the run.

## 8. Cost

Fresh deployer funded with 0.1 ETH; balance after 2.7: 0.099922937669069573 ETH (MEASURED, `cast balance`), so Phase 2 on the fresh account cost about 0.0000771 ETH (all 36 transactions sent by the fresh account: the current set, the orphaned set, the hooks and the pools; the old signer's two transactions were paid by the old account). The run sheet's 2x-margin estimate for Phase 2 was 0.0458 ETH at an assumed 1 gwei; the real gas price was about 0.0005 gwei, and the total gas used was far above the local estimate (hooks about 32M each instead of about 7M).
