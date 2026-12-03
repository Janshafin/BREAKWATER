# Upstream sources for Breakwater's external and token-side interfaces (M1)

> **Status: PROPOSED (M1).** This covers BUILD_PLAN Step 4 and the interfaces row of `docs/interfaces.md` §8.
>
> Each function declared in `contracts/src/interfaces/IControlEpoch.sol`, `IGlassProxy.sol` and `contracts/src/interfaces/external/*.sol` is checked against upstream source at a pinned commit.
>
> `contracts/test/m1/InterfaceSelectors.t.sol` checks three things:
> - each selector equals a literal computed with `cast sig "<exact upstream signature>"` (cast 1.9.0);
> - each interface declares nothing else: `type(I).interfaceId` equals the XOR of the expected selectors;
> - each storage slot or constant equals both `keccak256("<upstream string>")` and the hex literal in the upstream source.

## Pinned upstream revisions

| Upstream | Ref | Commit SHA | How it was pinned |
|---|---|---|---|
| `ensdomains/contracts-v2` | `07e55a0` ("Sepolia v2 redeploy (2026-10-01) and fixes from the live run (#460)", 2026-10-02) | `07e55a056f5b6a9c90119f501bdd05714e67dddd` | GitHub API `commits/07e55a0` |
| `ensdomains/ens-contracts` | submodule `contracts/lib/ens-contracts` of contracts-v2 @ `07e55a0` | `121dc232df06be28e5eabb34ebfc4bc788498c05` | contracts-v2 git tree at `07e55a0` |
| `LayerZero-Labs/LayerZero-v2` | `main` HEAD as of 2026-02-27 ("sync modules (#202)"). This is the commit fetched; no release tag was chosen | `9c741e7f9790639537b1710a203bcdfd73b0b9ac` | GitHub API `commits/main` |
| `safe-fndn/safe-smart-account` (renamed from `safe-global/safe-smart-account`; GitHub redirects) | tag `v1.4.1` | `bf943f80fec5ac647159d26161446ac5d716a294` | GitHub API `git/ref/tags/v1.4.1` (lightweight tag → commit) |
| `safe-fndn/safe-smart-account` | tag `v1.5.0` | `dc437e8fba8b4805d76bcbd1c668c9fd3d1e83be` | GitHub API `git/ref/tags/v1.5.0` |
| `OpenZeppelin/openzeppelin-contracts` | tag `v4.9.6`, vendored at `contracts/lib/openzeppelin-contracts-4.9.6` | `dc44c9f1a4c3b10af99492eed84f83ed244203f6` | `contracts/deps.lock` |
| `OpenZeppelin/openzeppelin-contracts` | tag `v5.5.0`, vendored at `contracts/lib/openzeppelin-contracts` | `fcbae5394ae8ad52d8e580a3477db99814b9d565` | `contracts/deps.lock` |

**URL prefixes used in the table below:**
- `ENS2` = `https://github.com/ensdomains/contracts-v2/blob/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/src`
- `ENS1` = `https://github.com/ensdomains/ens-contracts/blob/121dc232df06be28e5eabb34ebfc4bc788498c05/contracts`
- `LZ` = `https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm`
- `SAFE141` = `https://github.com/safe-fndn/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts`
- `SAFE150` = `https://github.com/safe-fndn/safe-smart-account/blob/dc437e8fba8b4805d76bcbd1c668c9fd3d1e83be/contracts`
- `OZ49` = `https://github.com/OpenZeppelin/openzeppelin-contracts/blob/dc44c9f1a4c3b10af99492eed84f83ed244203f6/contracts`
- `OZ55` = `https://github.com/OpenZeppelin/openzeppelin-contracts/blob/fcbae5394ae8ad52d8e580a3477db99814b9d565/contracts`

## Functions and constants

| Interface | Function / constant (ABI signature → returns) | Selector or value (`cast`) | Upstream file@commit | Line | Verified |
|---|---|---|---|---|---|
| `IControlEpoch` (MVP, optional F0) | `controlEpoch() → uint256` | `0xb2c82495` | none: Breakwater-defined token-side interface (TECHNICAL_ARCHITECTURE §6) | — | YES (matches TA §6) |
| `IGlassProxy` (U3, not in MVP) | `implementation() → address` | `0x5c60da1b` | none: Breakwater-defined (TA §6) | — | YES (matches TA §6) |
| `IGlassProxy` | `upgradeCount() → uint256` | `0xc4128b6d` | none: Breakwater-defined (TA §6) | — | YES (matches TA §6) |
| `IENSv2Registry` (MVP) | `getSubregistry(string) → address` (upstream returns `IRegistry`, whose ABI type is `address`) | `0x35af6216` | `ENS2/registry/interfaces/IRegistry.sol` | L11 | YES. The label is a **`string`**, not a labelhash. ERC-165 id `0x51f67f40` (L6) = `getSubregistry ^ getResolver ^ getParent()` (`0x80f76021`), asserted in the test |
| `IENSv2Registry` (MVP) | `getResolver(string) → address` | `0xe4ae7d77` | `ENS2/registry/interfaces/IRegistry.sol` | L16 | YES (`string` label) |
| `IResolverResolve` (MVP) | `resolve(bytes,bytes) → bytes` (ENSIP-10) | `0x9061b923` | `ENS1/resolvers/profiles/IExtendedResolver.sol`. Implemented at `ENS2/resolver/AbstractRecordResolver.sol` L108–L110 | L4–L9 | YES. The implementation ignores the `node` inside `data` and keys the record by `NameCoder.namehash(name, 0)` |
| `IENSTextProfile` (**addition**, encode-only) | `text(bytes32,string) → string` | `0x59d1d43c` | `ENS1/resolvers/profiles/ITextResolver.sol`. Dispatched at `ENS2/resolver/AbstractRecordResolver.sol` L129–L131 | L16–L19 | YES |
| `IEndpointV2Subset` (P3) | `delegates(address) → address` (public mapping) | `0x587cde1e` | `LZ/protocol/contracts/EndpointV2.sol` | L40 | YES |
| `IEndpointV2Subset` (P3) | `getSendLibrary(address,uint32) → address` | `0xb96a277f` | `LZ/protocol/contracts/MessageLibManager.sol`; `.../interfaces/IMessageLibManager.sol` L50 | L83 | YES. Reverts `LZ_DefaultSendLibUnavailable` when the default is unset |
| `IEndpointV2Subset` (P3) | `getReceiveLibrary(address,uint32) → (address lib, bool isDefault)` | `0x402f8468` | `LZ/protocol/contracts/MessageLibManager.sol`; `IMessageLibManager.sol` L56 | L96 | YES. Reverts `LZ_DefaultReceiveLibUnavailable` when the default is unset |
| `IEndpointV2Subset` (P3) | `receiveLibraryTimeout(address,uint32) → (address lib, uint256 expiry)` | `0xef667aa1` | `LZ/protocol/contracts/MessageLibManager.sol` (public `mapping(...) => Timeout`); `struct Timeout` at `IMessageLibManager.sol` L12–L15; declared at L60 | L28 | YES. The struct getter returns its members flat, which a mock test proves. `expiry` is a block number |
| `IEndpointV2Subset` (P3) | `isDefaultSendLibrary(address,uint32) → bool` | `0xdc93c8a2` | `LZ/protocol/contracts/MessageLibManager.sol`; `IMessageLibManager.sol` L52 | L91 | YES |
| `IEndpointV2Subset` (P3) | `getConfig(address,address,uint32,uint32) → bytes` (`oapp, lib, eid, configType`) | `0x2b3197b9` | `LZ/protocol/contracts/MessageLibManager.sol`; `IMessageLibManager.sol` L64–L69 | L314–L321 | YES. `onlyRegistered(_lib)` |
| `IEndpointV2Subset.sol` constant | `LZ_CONFIG_TYPE_EXECUTOR = 1` | `1` | `LZ/messagelib/contracts/uln/uln302/SendUln302.sol` (`CONFIG_TYPE_EXECUTOR`) | L16 | YES |
| `IEndpointV2Subset.sol` constant | `LZ_CONFIG_TYPE_ULN = 2` | `2` | `LZ/messagelib/contracts/uln/uln302/SendUln302.sol` L17; `.../ReceiveUln302.sol` L19–L20 | L17 | YES |
| `IOAppPeers` (P3) | `peers(uint32) → bytes32` (public mapping) | `0xbb0b6a53` | `LZ/oapp/contracts/oapp/OAppCore.sol`; `.../interfaces/IOAppCore.sol` L38 | L17 | YES |
| `ISafeSubset` (P3) | `masterCopy() → address` | `0xa619486e` | `SAFE141/proxies/SafeProxy.sol` (`IProxy`, L9). The fallback answers it itself at L36–L39 (full 32-byte word compare). v1.5.0: `SAFE150/proxies/SafeProxy.sol` L10, fallback L43–L45 (`shr(224, …)`) | L9 | YES. The upstream literal `0xa619486e` is asserted |
| `ISafeSubset` (P3) | `getOwners() → address[]` | `0xa0e67e2b` | `SAFE141/base/OwnerManager.sol`; v1.5.0 L134 | L148 | YES |
| `ISafeSubset` (P3) | `getThreshold() → uint256` | `0xe75235b8` | `SAFE141/base/OwnerManager.sol`; v1.5.0 L120 | L132 | YES |
| `ISafeSubset` (P3) | `getModulesPaginated(address,uint256) → (address[] array, address next)` | `0xcc2f8452` | `SAFE141/base/ModuleManager.sol`; v1.5.0 L203 | L144 | YES |
| `ISafeSubset` (P3) | `getStorageAt(uint256,uint256) → bytes` (`offset` and `length` in 32-byte words) | `0x5624b25b` | `SAFE141/common/StorageAccessible.sol`; v1.5.0 L16 | L17 | YES |
| `ISafeSubset.sol` constant | `SAFE_GUARD_STORAGE_SLOT = keccak256("guard_manager.guard.address")` | `0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8` | `SAFE141/base/GuardManager.sol`; v1.5.0 L65–L66 | L41–L42 | YES (literal and keccak both asserted) |
| `ISafeSubset.sol` constant | `SAFE_FALLBACK_HANDLER_STORAGE_SLOT = keccak256("fallback_manager.handler.address")` | `0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5` | `SAFE141/base/FallbackManager.sol`; v1.5.0 L12–L13 | L13–L14 | YES (literal and keccak both asserted) |
| `ISafeSubset.sol` constant | `SAFE_MODULE_GUARD_STORAGE_SLOT = keccak256("module_manager.module_guard.address")` | `0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947` | `SAFE150/base/ModuleManager.sol` (v1.5.0 only; 1.4.1 has no module guard, so the slot reads 0) | L64–L65 | YES. The BUILD_PLAN guess was correct |
| `ISafeSubset.sol` constant | `SAFE_SENTINEL = address(0x1)` | `0x…01` | `SAFE141/base/OwnerManager.sol` L17 (`SENTINEL_OWNERS`), `SAFE141/base/ModuleManager.sol` L22 (`SENTINEL_MODULES`); v1.5.0 `ModuleManager.sol` L62 | L17, L22 | YES |
| `IProxyAdmin49` (MVP, U2) | `getProxyImplementation(address) → address` (upstream parameter type `ITransparentUpgradeableProxy`, whose ABI type is `address`) | `0x204e1c7a` | `OZ49/proxy/transparent/ProxyAdmin.sol` | L21 | YES. Upstream requires the ProxyAdmin to be the proxy's admin. Its `staticcall(hex"5c60da1b")` literal (L23–L24) is asserted to equal `implementation()` |
| `IProxyAdmin49` (MVP, U2) | `getProxyAdmin(address) → address` | `0xf3b7dead` | `OZ49/proxy/transparent/ProxyAdmin.sol` | L36 | YES |
| `IProxyAdmin49` (MVP, U2) | `owner() → address` | `0x8da5cb5b` | `OZ49/access/Ownable.sol` (`ProxyAdmin is Ownable`, ProxyAdmin.sol L13) | L43 | YES |
| `IBeacon` (P3, U1) | `implementation() → address` | `0x5c60da1b` | `OZ55/proxy/beacon/UpgradeableBeacon.sol` L38; `OZ49/proxy/beacon/UpgradeableBeacon.sol` L35 | L38 / L35 | YES |
| `IBeacon` (P3, U1) | `owner() → address` | `0x8da5cb5b` | `OZ55/access/Ownable.sol` L56; `OZ49/access/Ownable.sol` L43 | L56 / L43 | YES |
| `ITimelockSubset` (P3, U4) | `getMinDelay() → uint256` | `0xf27a0c92` | `OZ55/governance/TimelockController.sol` L224; `OZ49/governance/TimelockController.sol` L178 | L224 / L178 | YES |
| `ITimelockSubset` (P3, U4) | `hasRole(bytes32,address) → bool` | `0x91d14854` | `OZ55/access/AccessControl.sol` L76; `OZ49/access/AccessControl.sol` L85 | L76 / L85 | YES |

## Differences from BUILD_PLAN Step 4

- **Signatures and selectors: no differences.** Every BUILD_PLAN Step 4 signature has the same ABI as upstream. The only changes are Solidity-level, and none changes a selector:
  - `getSubregistry` returns `IRegistry` upstream;
  - `ProxyAdmin` takes `ITransparentUpgradeableProxy`;
  - `IExtendedResolver.resolve` uses `bytes memory name`.
- **Additions** (strike at review if unwanted):
  - `IENSTextProfile.text(bytes32,string)` in `IResolverResolve.sol`. It is encode-only: it lets the hook build `resolve()`'s `data` with type-checked `abi.encodeCall`. The deployed PermissionedResolver has no `text()` function at `07e55a0`; it only dispatches the selector inside `resolve()`.
  - File-level constants: `LZ_CONFIG_TYPE_EXECUTOR`, `LZ_CONFIG_TYPE_ULN`, `SAFE_GUARD_STORAGE_SLOT`, `SAFE_FALLBACK_HANDLER_STORAGE_SLOT`, `SAFE_MODULE_GUARD_STORAGE_SLOT` and `SAFE_SENTINEL`.
- **Resolved:**
  - `docs/interfaces.md` §10 **Q1** / X11: ENSv2 labels are `string` at the source level (`IRegistry.sol` L11/L16 @ `07e55a0`).
  - The Safe 1.5 module-guard slot string is `"module_manager.module_guard.address"`.

## Remaining for M2 (not source-level)

- **G2 live read.** This document verifies source at `07e55a0`, whose commit message is the Sepolia v2 redeploy. It does not prove that the deployed Sepolia RootRegistry, ETHRegistry and PermissionedResolver bytecode matches that commit. The M2 G2 script (`getSubregistry("eth")` → … → `resolve(...)`) is the on-chain confirmation. The RootRegistry full address is still open (`docs/interfaces.md` Q2).
- **`IBeacon` name clash.** OpenZeppelin also defines `IBeacon` (`implementation()` only). A source file that needs both must alias one, for example `import {IBeacon as BwBeacon} from …`. OZ's `IBeacon` is not compiled in the current build.
