// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {AccessControlEnumerable} from "oz49/access/AccessControlEnumerable.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {TransparentUpgradeableProxy} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {G7StubHook, G7StubHook4} from "../src/G7StubHook.sol";

/// @notice MOCK token implementation (AccessControlEnumerable; 1 admin, 2 minters), served through a real OZ 4.9.6
///         TransparentUpgradeableProxy so every token read pays the proxy's delegatecall, as on a real U2 token.
contract G7MockToken is AccessControlEnumerable {
    mapping(address => uint256) public balanceOf;
    uint256 public totalSupply;

    function init(address admin, address m1, address m2, address c1, address c2) external {
        require(totalSupply == 0, "once");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(keccak256("MINTER_ROLE"), m1);
        _grantRole(keccak256("MINTER_ROLE"), m2);
        balanceOf[c1] = 5e24;
        balanceOf[c2] = 5e24;
        totalSupply = 1e25;
    }
}

/// @notice MOCK Safe (NOT Safe): storage-backed getters shaped like Safe 1.4.1 (getOwners, getThreshold,
///         getModulesPaginated, getStorageAt). Slot 0 = singleton.
contract G7MockSafe {
    address internal singleton; // slot 0
    address[] internal owners;
    uint256 internal threshold;
    address[] internal modules;

    constructor(address s) {
        singleton = s;
        owners.push(address(0x0A1));
        owners.push(address(0x0A2));
        owners.push(address(0x0A3));
        threshold = 2;
        modules.push(address(0x0B1));
        bytes32 g = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;
        bytes32 f = 0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5;
        assembly {
            sstore(f, 0x0C1) // fallback handler set; guard and module guard unset
        }
        g; // guard slot left empty
    }

    function getOwners() external view returns (address[] memory) {
        return owners;
    }

    function getThreshold() external view returns (uint256) {
        return threshold;
    }

    function getModulesPaginated(address, uint256) external view returns (address[] memory, address) {
        return (modules, address(1));
    }

    function getStorageAt(uint256 offset, uint256 length) external view returns (bytes memory r) {
        r = new bytes(length * 32);
        for (uint256 i; i < length; ++i) {
            uint256 v;
            assembly {
                v := sload(add(offset, i))
            }
            assembly {
                mstore(add(add(r, 0x20), mul(i, 0x20)), v)
            }
        }
    }
}

/// @notice MOCK LayerZero EndpointV2 (NOT LayerZero): storage-backed delegates / receive library / timeout getters.
contract G7MockLzEndpoint {
    struct Timeout {
        address lib;
        uint256 expiry;
    }

    mapping(address => address) public delegates;
    mapping(address => mapping(uint32 => address)) internal _recv;
    mapping(address => mapping(uint32 => Timeout)) internal _timeout;

    function set(address oapp, uint32 eid, address recv, address tlib, uint256 exp, address delegate) external {
        delegates[oapp] = delegate;
        _recv[oapp][eid] = recv;
        _timeout[oapp][eid] = Timeout(tlib, exp);
    }

    function getReceiveLibrary(address oapp, uint32 eid) external view returns (address lib, bool isDefault) {
        lib = _recv[oapp][eid];
        isDefault = false;
    }

    function receiveLibraryTimeout(address oapp, uint32 eid) external view returns (address lib, uint256 expiry) {
        Timeout memory t = _timeout[oapp][eid];
        return (t.lib, t.expiry);
    }
}

/// @title G7: swap-path gas feasibility. Overhead = cold swap gas through a STUB hook - cold swap gas through the
///        hookless twin, on a real local v4 PoolManager (v4-core Deployers). Compiler settings = contracts/foundry.toml.
contract G7GasTest is Deployers {
    uint160 internal constant FLAGS3 =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;
    uint160 internal constant FLAGS4 = FLAGS3 | Hooks.AFTER_SWAP_FLAG;
    uint256 internal constant TARGET_FULL = 135_000; // TA §4, unchanged
    uint256 internal constant TARGET_NO_F3_F9 = 105_000; // TA §4, unchanged

    address internal tokenProxy;
    address internal tokenImpl;
    ProxyAdmin internal pa;
    G7MockSafe internal safe;
    address internal singleton;
    G7MockLzEndpoint internal ep;
    PoolKey internal twin;
    address[] internal coolList;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();

        tokenImpl = address(new G7MockToken());
        pa = new ProxyAdmin();
        tokenProxy = address(
            new TransparentUpgradeableProxy(
                tokenImpl,
                address(pa),
                abi.encodeCall(G7MockToken.init, (address(0xAD), address(0x111), address(0x222), address(0xC1), address(0xC2)))
            )
        );
        singleton = address(new G7MockLzEndpoint()); // any contract with code stands in for the Safe singleton
        safe = new G7MockSafe(singleton);
        ep = new G7MockLzEndpoint();
        ep.set(tokenProxy, 30101, address(0x5E1), address(0), 0, address(0xDE1));
        ep.set(tokenProxy, 30184, address(0x5E2), address(0x5E3), 123, address(0xDE1));

        (twin,) = initPoolAndAddLiquidity(currency0, currency1, IHooks(address(0)), 3000, SQRT_PRICE_1_1);

        coolList.push(address(manager));
        coolList.push(address(swapRouter));
        coolList.push(Currency.unwrap(currency0));
        coolList.push(Currency.unwrap(currency1));
        coolList.push(tokenProxy);
        coolList.push(tokenImpl);
        coolList.push(address(pa));
        coolList.push(address(safe));
        coolList.push(singleton);
        coolList.push(address(ep));

        // Every hooked pool is created HERE (a separate transaction from the test), so at measurement time the
        // pools' storage is "clean" (current == original) exactly like a real swap transaction.
        _setupHook(G7StubHook.Config.NOOP, false);
        _setupHook(G7StubHook.Config.NOOP, true);
        _setupHook(G7StubHook.Config.MVP, false);
        _setupHook(G7StubHook.Config.MVP, true);
        _setupHook(G7StubHook.Config.TA_NO_F3_F9, false);
        _setupHook(G7StubHook.Config.TA_FULL, false);
    }

    mapping(bytes32 => PoolKey) internal pools;
    mapping(bytes32 => address) internal hooks;

    function _id(G7StubHook.Config c, bool four) internal pure returns (bytes32) {
        return keccak256(abi.encode(c, four));
    }

    function _setupHook(G7StubHook.Config c, bool four) internal {
        G7StubHook hook = _deployHook(c, four);
        hook.pin();
        (PoolKey memory k,) = initPoolAndAddLiquidity(currency0, currency1, IHooks(address(hook)), 3000, SQRT_PRICE_1_1);
        pools[_id(c, four)] = k;
        hooks[_id(c, four)] = address(hook);
    }

    // ------------------------------------------------------------------ measurements
    function test_G7_noopHookOverhead() public {
        _measure("NOOP", G7StubHook.Config.NOOP, false, type(uint256).max);
    }

    function test_G7_noopAfterSwapIncrement() public {
        uint256 three = _measure("NOOP_3FLAG", G7StubHook.Config.NOOP, false, type(uint256).max);
        uint256 four = _measure("NOOP_4FLAG", G7StubHook.Config.NOOP, true, type(uint256).max);
        console2.log("G7|afterSwap-noop increment (4 flags - 3 flags)", four > three ? four - three : 0);
        assertGe(four, three, "afterSwap is not free");
    }

    /// @notice Plan v3 MVP (F1, F2, F4-U2, F7). It is a subset of the "without F3 and F9" configuration, so the
    ///         105k target applies to it a fortiori.
    function test_G7_mvp_within105k() public {
        _measure("MVP", G7StubHook.Config.MVP, false, TARGET_NO_F3_F9);
    }

    function test_G7_taWithoutF3F9_within105k() public {
        _measure("TA_NO_F3_F9", G7StubHook.Config.TA_NO_F3_F9, false, TARGET_NO_F3_F9);
    }

    function test_G7_taFull_within135k() public {
        _measure("TA_FULL", G7StubHook.Config.TA_FULL, false, TARGET_FULL);
    }

    function test_G7_mvpWithAfterSwap_report() public {
        _measure("MVP_4FLAG", G7StubHook.Config.MVP, true, type(uint256).max);
    }

    /// @notice Review finding U-1: without a warp, the F7 write in the measured swap stores the word pin() stored
    ///         (same value); with a warp it stores a different non-zero word. Both facts are asserted.
    function test_G7_f7WriteChangesTheBucketSlot() public {
        G7StubHook hook = G7StubHook(hooks[_id(G7StubHook.Config.MVP, false)]);
        PoolKey memory k = pools[_id(G7StubHook.Config.MVP, false)];
        uint256 pinned = hook.bucket();
        assertTrue(pinned != 0, "bucket seeded non-zero by pin()");
        uint256 snap = vm.snapshotState();
        swap(k, true, -1e15, ZERO_BYTES);
        console2.log("G7|U-1|bucket unchanged by a same-block swap (pre-review method)", hook.bucket() == pinned ? 1 : 0);
        assertEq(hook.bucket(), pinned, "same timestamp: the F7 SSTORE is a same-value write");
        vm.revertToState(snap);
        vm.warp(block.timestamp + 12);
        swap(k, true, -1e15, ZERO_BYTES);
        console2.log("G7|U-1|bucket changed by a later-block swap (revised method)", hook.bucket() != pinned ? 1 : 0);
        assertTrue(hook.bucket() != pinned && hook.bucket() != 0, "later block: a real nonzero -> different-nonzero write");
    }

    // ------------------------------------------------------------------ helpers
    uint160 internal salt = 0x7000;

    function _measure(string memory label, G7StubHook.Config c, bool four, uint256 target)
        internal
        returns (uint256 overhead)
    {
        PoolKey memory k = pools[_id(c, four)];
        address hook = hooks[_id(c, four)];
        // Review fix U-1: the measured swap happens in a LATER block than pin() (setUp). Without this warp,
        // block.timestamp equals the pinned timestamp and the F7 SSTORE rewrites the same word (100 gas instead of
        // a real nonzero -> different-nonzero write). Proven by test_G7_f7WriteChangesTheBucketSlot.
        vm.warp(block.timestamp + 12);
        // Each swap runs from the SAME snapshot (state reverted in between), with every involved account and its
        // storage cooled, so no swap benefits from another's warm accounts or dirty slots (EIP-2929 / EIP-2200).
        uint256 snap = vm.snapshotState();
        uint256 gTwin = _coldSwap(twin, hook);
        vm.revertToState(snap);
        uint256 gHook = _coldSwap(k, hook);
        vm.revertToState(snap);
        uint256 gTwin2 = _coldSwap(twin, hook);
        vm.revertToState(snap);
        // Reproducibility: the two twin runs from the same snapshot differ by a few gas (observed <= ~17); the cause
        // is not established (review finding U-7), so the tolerance is stated, not explained.
        assertApproxEqAbs(gTwin, gTwin2, 100, "twin measurement is reproducible from the snapshot");
        console2.log(string.concat("G7|", label, "|twin cold swap gas (repeat)"), gTwin2);
        overhead = gHook - gTwin;
        console2.log(string.concat("G7|", label, "|twin cold swap gas"), gTwin);
        console2.log(string.concat("G7|", label, "|hooked cold swap gas"), gHook);
        console2.log(string.concat("G7|", label, "|OVERHEAD vs twin"), overhead);
        if (target != type(uint256).max) {
            console2.log(string.concat("G7|", label, "|target"), target);
            assertLe(overhead, target, "overhead exceeds the TA target (target NOT tuned)");
        }
    }

    function _deployHook(G7StubHook.Config c, bool four) internal returns (G7StubHook) {
        salt += 1;
        address at = address((salt << 144) | (four ? FLAGS4 : FLAGS3));
        bytes memory args = abi.encode(
            manager, c, tokenProxy, address(pa), address(safe), address(ep), address(0xC1), address(0xC2), 30101, 30184
        );
        deployCodeTo(four ? "G7StubHook.sol:G7StubHook4" : "G7StubHook.sol:G7StubHook", args, at);
        return G7StubHook(at);
    }

    function _coldSwap(PoolKey memory k, address hook) internal returns (uint256 used) {
        for (uint256 i; i < coolList.length; ++i) {
            vm.cool(coolList[i]);
        }
        vm.cool(hook);
        uint256 g0 = gasleft();
        swap(k, true, -1e15, ZERO_BYTES);
        used = g0 - gasleft();
    }
}
