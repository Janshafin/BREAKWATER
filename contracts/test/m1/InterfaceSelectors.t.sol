// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IControlEpoch} from "../../src/interfaces/IControlEpoch.sol";
import {IGlassProxy} from "../../src/interfaces/IGlassProxy.sol";
import {IENSv2Registry} from "../../src/interfaces/external/IENSv2Registry.sol";
import {IResolverResolve, IENSTextProfile} from "../../src/interfaces/external/IResolverResolve.sol";
import {
    IEndpointV2Subset,
    LZ_CONFIG_TYPE_EXECUTOR,
    LZ_CONFIG_TYPE_ULN
} from "../../src/interfaces/external/IEndpointV2Subset.sol";
import {
    ISafeSubset,
    SAFE_GUARD_STORAGE_SLOT,
    SAFE_FALLBACK_HANDLER_STORAGE_SLOT,
    SAFE_MODULE_GUARD_STORAGE_SLOT,
    SAFE_SENTINEL
} from "../../src/interfaces/external/ISafeSubset.sol";
import {IProxyAdmin49} from "../../src/interfaces/external/IProxyAdmin49.sol";
import {IOAppPeers} from "../../src/interfaces/external/IOAppPeers.sol";
import {IBeacon} from "../../src/interfaces/external/IBeacon.sol";
import {ITimelockSubset} from "../../src/interfaces/external/ITimelockSubset.sol";

/// @notice Copies the upstream declaration shape of LayerZero `MessageLibManager.receiveLibraryTimeout`
///         (a public nested mapping to `struct Timeout {address lib; uint256 expiry;}`), so the test can prove
///         the auto-generated getter's ABI return shape against IEndpointV2Subset.
/// @dev    https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/protocol/contracts/MessageLibManager.sol#L28
///         https://github.com/LayerZero-Labs/LayerZero-v2/blob/9c741e7f9790639537b1710a203bcdfd73b0b9ac/packages/layerzero-v2/evm/protocol/contracts/interfaces/IMessageLibManager.sol#L12-L15
contract ReceiveLibraryTimeoutShapeMock {
    struct Timeout {
        address lib;
        uint256 expiry;
    }

    mapping(address receiver => mapping(uint32 srcEid => Timeout)) public receiveLibraryTimeout;

    function setTimeout(address receiver, uint32 srcEid, address lib, uint256 expiry) external {
        receiveLibraryTimeout[receiver][srcEid] = Timeout(lib, expiry);
    }
}

/// @notice M1 / BUILD_PLAN Step 4: every declared external/token-side function has the selector of its exact
///         upstream signature, every interface declares nothing else (ERC-165 id == XOR of the expected selectors),
///         and every storage-slot / config-type constant equals its upstream value. Upstream pins:
///         docs/upstream-interfaces.md. Every selector literal below was computed with the `cast` command beside it
///         (cast 1.9.0); every slot literal was copied from the cited upstream source and re-checked with `cast keccak`.
contract InterfaceSelectorsTest is Test {
    // ------------------------------------------------------------------ token-side (Breakwater-defined, TA §6)
    bytes4 internal constant SEL_CONTROL_EPOCH = 0xb2c82495; // cast sig "controlEpoch()"
    bytes4 internal constant SEL_IMPLEMENTATION = 0x5c60da1b; // cast sig "implementation()"
    bytes4 internal constant SEL_UPGRADE_COUNT = 0xc4128b6d; // cast sig "upgradeCount()"

    // ------------------------------------------------------------------ ENSv2 (contracts-v2 @ 07e55a0)
    bytes4 internal constant SEL_GET_SUBREGISTRY = 0x35af6216; // cast sig "getSubregistry(string)"
    bytes4 internal constant SEL_GET_RESOLVER = 0xe4ae7d77; // cast sig "getResolver(string)"
    bytes4 internal constant SEL_GET_PARENT = 0x80f76021; // cast sig "getParent()"  (upstream only; not declared)
    /// @dev Upstream literal: contracts-v2 @ 07e55a0 contracts/src/registry/interfaces/IRegistry.sol#L6
    ///      "/// @dev Interface selector: `0x51f67f40`".
    bytes4 internal constant ENS_IREGISTRY_INTERFACE_ID_UPSTREAM = 0x51f67f40;

    // ------------------------------------------------------------------ ENSIP-10 / ENSIP-5 (ens-contracts @ 121dc23)
    bytes4 internal constant SEL_RESOLVE = 0x9061b923; // cast sig "resolve(bytes,bytes)"
    bytes4 internal constant SEL_TEXT = 0x59d1d43c; // cast sig "text(bytes32,string)"

    // ------------------------------------------------------------------ LayerZero-v2 @ 9c741e7
    bytes4 internal constant SEL_DELEGATES = 0x587cde1e; // cast sig "delegates(address)"
    bytes4 internal constant SEL_GET_SEND_LIBRARY = 0xb96a277f; // cast sig "getSendLibrary(address,uint32)"
    bytes4 internal constant SEL_GET_RECEIVE_LIBRARY = 0x402f8468; // cast sig "getReceiveLibrary(address,uint32)"
    bytes4 internal constant SEL_RECEIVE_LIBRARY_TIMEOUT = 0xef667aa1; // cast sig "receiveLibraryTimeout(address,uint32)"
    bytes4 internal constant SEL_IS_DEFAULT_SEND_LIBRARY = 0xdc93c8a2; // cast sig "isDefaultSendLibrary(address,uint32)"
    bytes4 internal constant SEL_GET_CONFIG = 0x2b3197b9; // cast sig "getConfig(address,address,uint32,uint32)"
    bytes4 internal constant SEL_PEERS = 0xbb0b6a53; // cast sig "peers(uint32)"

    // ------------------------------------------------------------------ Safe v1.4.1 (bf943f8) / v1.5.0 (dc437e8)
    bytes4 internal constant SEL_MASTER_COPY = 0xa619486e; // cast sig "masterCopy()"
    /// @dev Upstream literal compared by the SafeProxy fallback: v1.4.1 SafeProxy.sol#L36-L37, v1.5.0 SafeProxy.sol#L43-L45.
    bytes4 internal constant SAFE_PROXY_MASTER_COPY_UPSTREAM = 0xa619486e;
    bytes4 internal constant SEL_GET_OWNERS = 0xa0e67e2b; // cast sig "getOwners()"
    bytes4 internal constant SEL_GET_THRESHOLD = 0xe75235b8; // cast sig "getThreshold()"
    bytes4 internal constant SEL_GET_MODULES_PAGINATED = 0xcc2f8452; // cast sig "getModulesPaginated(address,uint256)"
    bytes4 internal constant SEL_GET_STORAGE_AT = 0x5624b25b; // cast sig "getStorageAt(uint256,uint256)"

    /// @dev Upstream literals (GuardManager.sol v1.4.1#L42 / v1.5.0#L66; FallbackManager.sol v1.4.1#L14 / v1.5.0#L13;
    ///      ModuleManager.sol v1.5.0#L65). Each also equals `cast keccak "<string>"` (strings in the tests below).
    bytes32 internal constant SAFE_GUARD_SLOT_UPSTREAM =
        0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8; // cast keccak "guard_manager.guard.address"
    bytes32 internal constant SAFE_FALLBACK_HANDLER_SLOT_UPSTREAM =
        0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5; // cast keccak "fallback_manager.handler.address"
    bytes32 internal constant SAFE_MODULE_GUARD_SLOT_UPSTREAM =
        0xb104e0b93118902c651344349b610029d694cfdec91c589c91ebafbcd0289947; // cast keccak "module_manager.module_guard.address"

    // ------------------------------------------------------------------ OpenZeppelin 4.9.6 (dc44c9f) / 5.5.0 (fcbae53)
    bytes4 internal constant SEL_GET_PROXY_IMPLEMENTATION = 0x204e1c7a; // cast sig "getProxyImplementation(address)"
    bytes4 internal constant SEL_GET_PROXY_ADMIN = 0xf3b7dead; // cast sig "getProxyAdmin(address)"
    bytes4 internal constant SEL_OWNER = 0x8da5cb5b; // cast sig "owner()"
    /// @dev Upstream literal: OZ 4.9.6 ProxyAdmin.sol#L23-L24 `staticcall(hex"5c60da1b")` for implementation().
    bytes4 internal constant OZ49_IMPLEMENTATION_UPSTREAM = 0x5c60da1b;
    bytes4 internal constant SEL_GET_MIN_DELAY = 0xf27a0c92; // cast sig "getMinDelay()"
    bytes4 internal constant SEL_HAS_ROLE = 0x91d14854; // cast sig "hasRole(bytes32,address)"

    // ================================================================== token-side
    function test_controlEpochSelector() public pure {
        assertEq(IControlEpoch.controlEpoch.selector, SEL_CONTROL_EPOCH);
        assertEq(type(IControlEpoch).interfaceId, SEL_CONTROL_EPOCH);
    }

    function test_glassProxySelectors() public pure {
        assertEq(IGlassProxy.implementation.selector, SEL_IMPLEMENTATION);
        assertEq(IGlassProxy.upgradeCount.selector, SEL_UPGRADE_COUNT);
        assertEq(type(IGlassProxy).interfaceId, SEL_IMPLEMENTATION ^ SEL_UPGRADE_COUNT);
    }

    // ================================================================== ENS
    function test_ensV2RegistrySelectors() public pure {
        assertEq(IENSv2Registry.getSubregistry.selector, SEL_GET_SUBREGISTRY);
        assertEq(IENSv2Registry.getResolver.selector, SEL_GET_RESOLVER);
        assertEq(type(IENSv2Registry).interfaceId, SEL_GET_SUBREGISTRY ^ SEL_GET_RESOLVER);
    }

    /// @notice Ties the two declared selectors to the ERC-165 id published in the upstream IRegistry source.
    function test_ensV2RegistryMatchesUpstreamInterfaceId() public pure {
        bytes4 upstreamId =
            IENSv2Registry.getSubregistry.selector ^ IENSv2Registry.getResolver.selector ^ SEL_GET_PARENT;
        assertEq(upstreamId, ENS_IREGISTRY_INTERFACE_ID_UPSTREAM);
    }

    function test_resolverResolveSelector() public pure {
        assertEq(IResolverResolve.resolve.selector, SEL_RESOLVE);
        assertEq(type(IResolverResolve).interfaceId, SEL_RESOLVE);
    }

    function test_ensTextProfileSelector() public pure {
        assertEq(IENSTextProfile.text.selector, SEL_TEXT);
        assertEq(type(IENSTextProfile).interfaceId, SEL_TEXT);
    }

    // ================================================================== LayerZero
    function test_endpointV2SubsetSelectors() public pure {
        assertEq(IEndpointV2Subset.delegates.selector, SEL_DELEGATES);
        assertEq(IEndpointV2Subset.getSendLibrary.selector, SEL_GET_SEND_LIBRARY);
        assertEq(IEndpointV2Subset.getReceiveLibrary.selector, SEL_GET_RECEIVE_LIBRARY);
        assertEq(IEndpointV2Subset.receiveLibraryTimeout.selector, SEL_RECEIVE_LIBRARY_TIMEOUT);
        assertEq(IEndpointV2Subset.isDefaultSendLibrary.selector, SEL_IS_DEFAULT_SEND_LIBRARY);
        assertEq(IEndpointV2Subset.getConfig.selector, SEL_GET_CONFIG);
        assertEq(
            type(IEndpointV2Subset).interfaceId,
            SEL_DELEGATES ^ SEL_GET_SEND_LIBRARY ^ SEL_GET_RECEIVE_LIBRARY ^ SEL_RECEIVE_LIBRARY_TIMEOUT
                ^ SEL_IS_DEFAULT_SEND_LIBRARY ^ SEL_GET_CONFIG
        );
    }

    /// @notice The auto-generated getter of a public mapping to a value-type struct returns the members flat.
    function test_receiveLibraryTimeoutReturnShape() public {
        ReceiveLibraryTimeoutShapeMock mock = new ReceiveLibraryTimeoutShapeMock();
        IEndpointV2Subset endpoint = IEndpointV2Subset(address(mock));
        address receiver = address(0xA11CE);
        uint32 eid = 40161;
        address oldLib = address(0xB0B);
        uint256 expiry = 123_456_789;

        (address unsetLib, uint256 unsetExpiry) = endpoint.receiveLibraryTimeout(receiver, eid);
        assertEq(unsetLib, address(0));
        assertEq(unsetExpiry, 0);

        mock.setTimeout(receiver, eid, oldLib, expiry);
        (address lib, uint256 exp) = endpoint.receiveLibraryTimeout(receiver, eid);
        assertEq(lib, oldLib);
        assertEq(exp, expiry);
        assertEq(mock.receiveLibraryTimeout.selector, SEL_RECEIVE_LIBRARY_TIMEOUT);
    }

    function test_lzConfigTypeConstants() public pure {
        assertEq(LZ_CONFIG_TYPE_EXECUTOR, uint32(1)); // SendUln302.sol#L16
        assertEq(LZ_CONFIG_TYPE_ULN, uint32(2)); // SendUln302.sol#L17, ReceiveUln302.sol#L20
    }

    function test_oappPeersSelector() public pure {
        assertEq(IOAppPeers.peers.selector, SEL_PEERS);
        assertEq(type(IOAppPeers).interfaceId, SEL_PEERS);
    }

    // ================================================================== Safe
    function test_safeSubsetSelectors() public pure {
        assertEq(ISafeSubset.masterCopy.selector, SEL_MASTER_COPY);
        assertEq(ISafeSubset.masterCopy.selector, SAFE_PROXY_MASTER_COPY_UPSTREAM);
        assertEq(ISafeSubset.getOwners.selector, SEL_GET_OWNERS);
        assertEq(ISafeSubset.getThreshold.selector, SEL_GET_THRESHOLD);
        assertEq(ISafeSubset.getModulesPaginated.selector, SEL_GET_MODULES_PAGINATED);
        assertEq(ISafeSubset.getStorageAt.selector, SEL_GET_STORAGE_AT);
        assertEq(
            type(ISafeSubset).interfaceId,
            SEL_MASTER_COPY ^ SEL_GET_OWNERS ^ SEL_GET_THRESHOLD ^ SEL_GET_MODULES_PAGINATED ^ SEL_GET_STORAGE_AT
        );
    }

    function test_safeStorageSlots() public pure {
        assertEq(SAFE_GUARD_STORAGE_SLOT, keccak256("guard_manager.guard.address"));
        assertEq(SAFE_GUARD_STORAGE_SLOT, SAFE_GUARD_SLOT_UPSTREAM);

        assertEq(SAFE_FALLBACK_HANDLER_STORAGE_SLOT, keccak256("fallback_manager.handler.address"));
        assertEq(SAFE_FALLBACK_HANDLER_STORAGE_SLOT, SAFE_FALLBACK_HANDLER_SLOT_UPSTREAM);

        assertEq(SAFE_MODULE_GUARD_STORAGE_SLOT, keccak256("module_manager.module_guard.address"));
        assertEq(SAFE_MODULE_GUARD_STORAGE_SLOT, SAFE_MODULE_GUARD_SLOT_UPSTREAM);
    }

    function test_safeSentinel() public pure {
        assertEq(SAFE_SENTINEL, address(0x1)); // OwnerManager.sol#L17, ModuleManager.sol#L22 (v1.4.1)
    }

    // ================================================================== OpenZeppelin
    function test_proxyAdmin49Selectors() public pure {
        assertEq(IProxyAdmin49.getProxyImplementation.selector, SEL_GET_PROXY_IMPLEMENTATION);
        assertEq(IProxyAdmin49.getProxyAdmin.selector, SEL_GET_PROXY_ADMIN);
        assertEq(IProxyAdmin49.owner.selector, SEL_OWNER);
        assertEq(type(IProxyAdmin49).interfaceId, SEL_GET_PROXY_IMPLEMENTATION ^ SEL_GET_PROXY_ADMIN ^ SEL_OWNER);
    }

    function test_beaconSelectors() public pure {
        assertEq(IBeacon.implementation.selector, SEL_IMPLEMENTATION);
        assertEq(IBeacon.implementation.selector, OZ49_IMPLEMENTATION_UPSTREAM);
        assertEq(IBeacon.owner.selector, SEL_OWNER);
        assertEq(type(IBeacon).interfaceId, SEL_IMPLEMENTATION ^ SEL_OWNER);
    }

    function test_timelockSubsetSelectors() public pure {
        assertEq(ITimelockSubset.getMinDelay.selector, SEL_GET_MIN_DELAY);
        assertEq(ITimelockSubset.hasRole.selector, SEL_HAS_ROLE);
        assertEq(type(ITimelockSubset).interfaceId, SEL_GET_MIN_DELAY ^ SEL_HAS_ROLE);
    }
}
