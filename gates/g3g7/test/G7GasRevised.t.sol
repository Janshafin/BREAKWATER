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
import {G7StubHook} from "../src/G7StubHook.sol";
import {G7MockSafe, G7MockLzEndpoint} from "./G7Gas.t.sol";

/// @notice MOCK ERC-20 + AccessControlEnumerable with a configurable number of admins and minters, served through a
///         real OZ 4.9.6 TransparentUpgradeableProxy. It is a real ERC-20 so it can be a pool currency.
contract G7MockTokenERC20 is AccessControlEnumerable {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    function init(address[] calldata admins, address[] calldata minters, address holder, address c1, address c2)
        external
    {
        require(totalSupply == 0, "once");
        for (uint256 i; i < admins.length; ++i) {
            _grantRole(DEFAULT_ADMIN_ROLE, admins[i]);
        }
        for (uint256 i; i < minters.length; ++i) {
            _grantRole(keccak256("MINTER_ROLE"), minters[i]);
        }
        balanceOf[c1] = 5e24;
        balanceOf[c2] = 5e24;
        balanceOf[holder] = 1e30;
        totalSupply = 1e25 + 1e30;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        _move(msg.sender, to, a);
        return true;
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        uint256 al = allowance[f][msg.sender];
        if (al != type(uint256).max) {
            require(al >= a, "allowance");
            allowance[f][msg.sender] = al - a;
        }
        _move(f, to, a);
        return true;
    }

    function _move(address f, address to, uint256 a) internal {
        require(balanceOf[f] >= a, "balance");
        balanceOf[f] -= a;
        balanceOf[to] += a;
    }
}

/// @title G7 revised (post-review findings U-2 and U-3). REPORT-ONLY matrix, same method as G7GasTest:
///        pools created in setUp, the measured swap in a later block (U-1), every account cooled, snapshot and
///        revert per swap, overhead = hooked cold swap - hookless twin cold swap.
///   - token placement (U-2): NOT a pool currency (claims settlement / middle hop: the token is not transferred) vs
///     a pool currency settled by ERC-20 transfer (the swap itself already pays the token's cold proxy reads);
///   - role members (U-3): 1 admin + 2 minters (the G7GasTest fixture), 3 + 4, and 8 + 8 (the stub's cap).
///   Targets are NOT asserted here (choosing which path is "the gate" is the user's decision). Asserted: the twin is
///   reproducible, in-pool overhead < not-in-pool overhead, and overhead rises with the member count.
///   MOCK Safe and MOCK LayerZero endpoint, as in G7GasTest.
contract G7GasRevisedTest is Deployers {
    uint160 internal constant FLAGS3 =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;

    uint256 internal constant NM = 3; // member settings
    // Settings after decision P13 (jan 2026-12-03: at most 10 members in total): 3, 9 and 10 members.
    // (The pre-decision settings 3+4 and 8+8 are in docs/evidence/g7/g7-post-s4.log; 8+8 = 16 is now refused.)
    uint256[NM] internal ADMINS = [uint256(1), 1, 2];
    uint256[NM] internal MINTERS = [uint256(2), 8, 8];
    uint256 internal constant TARGET_MVP = 105_000; // TA §4, unchanged (not tuned)

    address internal tokenImpl;
    ProxyAdmin internal pa;
    G7MockSafe internal safe;
    address internal singleton;
    G7MockLzEndpoint internal ep;
    address[NM] internal tokens;
    PoolKey internal twinOut; // (currency0, currency1), no hook: shared by every not-in-pool case
    PoolKey[NM] internal twinIn; // (token_m, currency1), no hook
    address[NM] internal tokensU0; // the same token deployed WITHOUT a proxy (U0), for Config.MVP_U0
    PoolKey[NM] internal twinInU0; // (tokenU0_m, currency1), no hook
    // Reviewer 2 finding R2-3: the fixtures above list members in ASCENDING address order, the best case for the
    // F1/F2 insertion sort. Worst case at the cap: 10 members of ONE role inserted in DESCENDING order.
    PoolKey[2] internal poolsWorst; // [0] = 0+10 descending, [1] = 10+0 descending; MVP_U0, token not in pool
    address[2] internal hooksWorst;
    address[] internal coolList;

    mapping(bytes32 => PoolKey) internal pools;
    mapping(bytes32 => address) internal hooks;
    uint160 internal salt = 0x9000;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();
        tokenImpl = address(new G7MockTokenERC20());
        pa = new ProxyAdmin();
        singleton = address(new G7MockLzEndpoint()); // any contract with code stands in for the Safe singleton
        safe = new G7MockSafe(singleton);
        ep = new G7MockLzEndpoint();

        (twinOut,) = initPoolAndAddLiquidity(currency0, currency1, IHooks(address(0)), 3000, SQRT_PRICE_1_1);
        coolList.push(address(manager));
        coolList.push(address(swapRouter));
        coolList.push(Currency.unwrap(currency0));
        coolList.push(Currency.unwrap(currency1));
        coolList.push(tokenImpl);
        coolList.push(address(pa));
        coolList.push(address(safe));
        coolList.push(singleton);
        coolList.push(address(ep));

        for (uint256 m; m < NM; ++m) {
            address[] memory admins = new address[](ADMINS[m]);
            address[] memory minters = new address[](MINTERS[m]);
            for (uint256 i; i < admins.length; ++i) {
                admins[i] = address(uint160(0xA000 + 0x100 * m + i));
            }
            for (uint256 i; i < minters.length; ++i) {
                minters[i] = address(uint160(0xB000 + 0x100 * m + i));
            }
            address t = address(
                new TransparentUpgradeableProxy(
                    tokenImpl,
                    address(pa),
                    abi.encodeCall(
                        G7MockTokenERC20.init, (admins, minters, address(this), address(0xC1), address(0xC2))
                    )
                )
            );
            tokens[m] = t;
            coolList.push(t);
            G7MockTokenERC20(t).approve(address(swapRouter), type(uint256).max);
            G7MockTokenERC20(t).approve(address(modifyLiquidityRouter), type(uint256).max);
            ep.set(t, 30101, address(0x5E1), address(0), 0, address(0xDE1));
            ep.set(t, 30184, address(0x5E2), address(0x5E3), 123, address(0xDE1));
            (Currency a, Currency b) = _sorted(t, Currency.unwrap(currency1));
            (twinIn[m],) = initPoolAndAddLiquidity(a, b, IHooks(address(0)), 3000, SQRT_PRICE_1_1);
            for (uint8 c = 1; c <= 3; ++c) {
                _setupHook(m, false, G7StubHook.Config(c));
                _setupHook(m, true, G7StubHook.Config(c));
            }
            // U0: a non-proxy token with the same roles and balances.
            G7MockTokenERC20 u0 = new G7MockTokenERC20();
            u0.init(admins, minters, address(this), address(0xC1), address(0xC2));
            tokensU0[m] = address(u0);
            coolList.push(address(u0));
            u0.approve(address(swapRouter), type(uint256).max);
            u0.approve(address(modifyLiquidityRouter), type(uint256).max);
            (Currency a0, Currency b0) = _sorted(address(u0), Currency.unwrap(currency1));
            (twinInU0[m],) = initPoolAndAddLiquidity(a0, b0, IHooks(address(0)), 3000, SQRT_PRICE_1_1);
            _setupHook(m, false, G7StubHook.Config.MVP_U0);
            _setupHook(m, true, G7StubHook.Config.MVP_U0);
        }
        for (uint256 w; w < 2; ++w) {
            address[] memory none = new address[](0);
            address[] memory desc = new address[](10);
            for (uint256 i; i < 10; ++i) {
                desc[i] = address(uint160(0xD000 + 0x100 * w + 10 - i));
            }
            G7MockTokenERC20 tw = new G7MockTokenERC20();
            tw.init(w == 0 ? none : desc, w == 0 ? desc : none, address(this), address(0xC1), address(0xC2));
            coolList.push(address(tw));
            salt += 1;
            address at = address((salt << 144) | FLAGS3);
            deployCodeTo(
                "G7StubHook.sol:G7StubHook",
                abi.encode(
                    manager, G7StubHook.Config.MVP_U0, address(tw), address(pa), address(safe), address(ep),
                    address(0xC1), address(0xC2), 30101, 30184
                ),
                at
            );
            G7StubHook(at).pin();
            (poolsWorst[w],) = initPoolAndAddLiquidity(currency0, currency1, IHooks(at), 3000, SQRT_PRICE_1_1);
            hooksWorst[w] = at;
        }
    }

    function _sorted(address x, address y) internal pure returns (Currency, Currency) {
        return x < y ? (Currency.wrap(x), Currency.wrap(y)) : (Currency.wrap(y), Currency.wrap(x));
    }

    function _id(uint256 m, bool inPool, G7StubHook.Config c) internal pure returns (bytes32) {
        return keccak256(abi.encode(m, inPool, c));
    }

    function _tok(uint256 m, G7StubHook.Config c) internal view returns (address) {
        return c == G7StubHook.Config.MVP_U0 ? tokensU0[m] : tokens[m];
    }

    function _setupHook(uint256 m, bool inPool, G7StubHook.Config c) internal {
        salt += 1;
        address at = address((salt << 144) | FLAGS3);
        bytes memory args = abi.encode(
            manager, c, _tok(m, c), address(pa), address(safe), address(ep), address(0xC1), address(0xC2), 30101, 30184
        );
        deployCodeTo("G7StubHook.sol:G7StubHook", args, at);
        G7StubHook(at).pin();
        (Currency a, Currency b) =
            inPool ? _sorted(_tok(m, c), Currency.unwrap(currency1)) : (currency0, currency1);
        (PoolKey memory k,) = initPoolAndAddLiquidity(a, b, IHooks(at), 3000, SQRT_PRICE_1_1);
        pools[_id(m, inPool, c)] = k;
        hooks[_id(m, inPool, c)] = at;
    }

    function _label(uint256 m, bool inPool, G7StubHook.Config c) internal view returns (string memory) {
        string memory cfg = c == G7StubHook.Config.MVP
            ? "MVP_U2(refused class, record)"
            : c == G7StubHook.Config.TA_NO_F3_F9 ? "TA_NO_F3_F9" : c == G7StubHook.Config.TA_FULL ? "TA_FULL" : "MVP_U0";
        return string.concat(
            "G7R|members=",
            vm.toString(ADMINS[m]),
            "+",
            vm.toString(MINTERS[m]),
            "|tokenInPool=",
            inPool ? "1" : "0",
            "|",
            cfg
        );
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

    function _measure(uint256 m, bool inPool, G7StubHook.Config c) internal returns (uint256 overhead) {
        PoolKey memory tw = inPool ? (c == G7StubHook.Config.MVP_U0 ? twinInU0[m] : twinIn[m]) : twinOut;
        overhead = _measureRaw(pools[_id(m, inPool, c)], hooks[_id(m, inPool, c)], tw, _label(m, inPool, c));
    }

    function _measureRaw(PoolKey memory k, address hook, PoolKey memory tw, string memory l)
        internal
        returns (uint256 overhead)
    {
        uint256 before = G7StubHook(hook).bucket();
        uint256 snap = vm.snapshotState();
        uint256 gTwin = _coldSwap(tw, hook);
        vm.revertToState(snap);
        uint256 gHook = _coldSwap(k, hook);
        assertTrue(G7StubHook(hook).bucket() != before, "F7 write changes the slot (U-1)");
        vm.revertToState(snap);
        uint256 gTwin2 = _coldSwap(tw, hook);
        vm.revertToState(snap);
        assertApproxEqAbs(gTwin, gTwin2, 100, "twin measurement is reproducible from the snapshot");
        overhead = gHook - gTwin;
        console2.log(string.concat(l, "|twin"), gTwin);
        console2.log(string.concat(l, "|hooked"), gHook);
        console2.log(string.concat(l, "|OVERHEAD"), overhead);
    }

    function test_G7R_matrix() public {
        vm.warp(block.timestamp + 12); // U-1: measured swaps are in a later block than pin()
        uint256[3][2][NM] memory o; // [member setting][inPool][config-1]
        uint256[2][NM] memory u0; // [member setting][inPool], Config.MVP_U0
        for (uint256 m; m < NM; ++m) {
            for (uint256 p; p < 2; ++p) {
                for (uint8 c = 1; c <= 3; ++c) {
                    o[m][p][c - 1] = _measure(m, p == 1, G7StubHook.Config(c));
                }
                u0[m][p] = _measure(m, p == 1, G7StubHook.Config.MVP_U0);
            }
        }
        for (uint256 m; m < NM; ++m) {
            for (uint256 c; c < 3; ++c) {
                assertLt(o[m][1][c], o[m][0][c], "token in pool: the swap already pays the token's cold reads");
                console2.log(
                    string.concat("G7R|members=", vm.toString(ADMINS[m]), "+", vm.toString(MINTERS[m]), "|config#", vm.toString(c + 1), "|not-in-pool minus in-pool"),
                    o[m][0][c] - o[m][1][c]
                );
            }
        }
        for (uint256 p; p < 2; ++p) {
            for (uint256 c; c < 3; ++c) {
                assertGt(o[1][p][c], o[0][p][c], "more members cost more (1+8 > 1+2)");
                assertGt(o[2][p][c], o[1][p][c], "more members cost more (2+8 > 1+8)");
                uint256 extra = (ADMINS[2] + MINTERS[2]) - (ADMINS[0] + MINTERS[0]);
                console2.log(
                    string.concat("G7R|tokenInPool=", p == 1 ? "1" : "0", "|config#", vm.toString(c + 1), "|gas per extra member (1+2 -> 2+8)"),
                    (o[2][p][c] - o[0][p][c]) / extra
                );
            }
            assertGt(u0[2][p], u0[0][p], "MVP_U0: more members cost more");
            assertLt(u0[0][p], o[0][p][0], "MVP_U0 is cheaper than the U2 MVP (no ProxyAdmin reads, no proxy hop)");
            console2.log(
                string.concat("G7R|tokenInPool=", p == 1 ? "1" : "0", "|MVP_U0|gas per extra member (1+2 -> 2+8)"),
                (u0[2][p] - u0[0][p]) / ((ADMINS[2] + MINTERS[2]) - (ADMINS[0] + MINTERS[0]))
            );
        }
    }

    /// @notice The asserted MVP gate after decisions U2-a and P13: Config.MVP_U0 at 9 and at 10 members (the cap),
    ///         on the conservative path (token NOT a pool currency), against the unchanged 105k target.
    function test_G7R_u0MvpAtCap_within105k() public {
        vm.warp(block.timestamp + 12); // U-1
        for (uint256 m = 1; m < NM; ++m) {
            uint256 ov = _measure(m, false, G7StubHook.Config.MVP_U0);
            console2.log(string.concat(_label(m, false, G7StubHook.Config.MVP_U0), "|target"), TARGET_MVP);
            assertLe(ov, TARGET_MVP, "MVP_U0 overhead exceeds the 105k target (target NOT tuned)");
        }
        // R2-3: the worst-case insertion order at the cap (10 members of one role, descending addresses).
        string[2] memory wl = ["G7R|members=0+10 descending|tokenInPool=0|MVP_U0", "G7R|members=10+0 descending|tokenInPool=0|MVP_U0"];
        for (uint256 w; w < 2; ++w) {
            uint256 ov = _measureRaw(poolsWorst[w], hooksWorst[w], twinOut, wl[w]);
            console2.log(string.concat(wl[w], "|target"), TARGET_MVP);
            assertLe(ov, TARGET_MVP, "MVP_U0 worst-case overhead exceeds the 105k target (target NOT tuned)");
        }
    }
}
