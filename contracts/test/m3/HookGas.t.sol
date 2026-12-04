// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {BreakwaterFixture} from "../pending/utils/BreakwaterFixture.sol";
import {Ref} from "../pending/utils/Ref.sol";
import {IMintable, MockAccessControlToken} from "../pending/mocks/MockTokens.sol";
import {EpochToken} from "./HookStage1.t.sol";
import {FieldIds} from "src/lib/FieldIds.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice TEST-ONLY swap router that settles BOTH sides in ERC-6909 claims and makes NO ERC-20 call (not even
///         `balanceOf`). Through it the protected token's account is touched only by the hook: the G7 "token not in
///         pool" path (docs/gates.md G7: "claims settlement / middle hop: the token is never transferred").
///         `PoolSwapTest` cannot stand in for it: its `_fetchBalances` calls `balanceOf` on both currencies BEFORE
///         `manager.swap`, which warms the token account before the hook runs.
contract ClaimsSwapRouter is IUnlockCallback {
    IPoolManager public immutable manager;

    constructor(IPoolManager manager_) {
        manager = manager_;
    }

    function swap(PoolKey memory key, SwapParams memory params) external {
        manager.unlock(abi.encode(key, params));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(manager), "manager only");
        (PoolKey memory key, SwapParams memory params) = abi.decode(data, (PoolKey, SwapParams));
        BalanceDelta d = manager.swap(key, params, "");
        _settle(key.currency0, d.amount0());
        _settle(key.currency1, d.amount1());
        return "";
    }

    /// @dev Negative = owed to the pool: burn our claims. Positive = owed to us: mint claims.
    function _settle(Currency c, int128 a) internal {
        if (a < 0) manager.burn(address(this), c.toId(), uint256(uint128(-a)));
        else if (a > 0) manager.mint(address(this), c.toId(), uint256(uint128(a)));
    }
}

/// @title Shared set-up for the gas tests of the REAL BreakwaterHook (and of the P18/P19 prototype)
/// @notice G7 method (docs/gates.md G7): overhead = cold swap through the hooked pool minus the same cold swap through
///         a hookless twin with the same liquidity; pools are created in setUp; the measured swap runs in a later
///         block (vm.roll + vm.warp, review fix U-1); every swap runs from the same `vm.snapshotState()` with every
///         touched account cooled (`vm.cool`); exact-input swap of 1e15; the twin is measured twice (+-100).
///         Every cell SELLS the protected token (the direction P19 would act on).
abstract contract HookGasBase is BreakwaterFixture {
    int256 internal constant SWAP_IN = 1e15;
    uint256 internal constant TARGET = 105_000; // TA section 4 / docs/m2-decisions-needed.md G-3a, NOT tuned
    uint256 internal constant SMALL_MINT = 1e18; // "a minter minted since the last observation": an F7 bucket write
    bytes32 internal constant BUCKET_SLOT = bytes32(uint256(2)); // BreakwaterHook._bucket (forge inspect)

    enum Path {
        IN_POOL, // PoolSwapTest, ERC-20 settlement: the token is a pool currency and is transferred
        NOT_IN_POOL // ClaimsSwapRouter, ERC-6909 settlement: the token account is touched only by the hook
    }

    struct Cell {
        string name;
        address tok;
        address hk;
        PoolKey hooked;
        PoolKey twin;
        bool tokIs0;
        uint256 admins;
        uint256 minters;
        address firstMinter;
    }

    struct Result {
        uint256 twin;
        uint256 hooked;
        uint256 overhead;
        bool bucketChanged;
    }

    Cell[] internal cells;
    ClaimsSwapRouter internal claims;
    address[] internal coolList;
    mapping(address => PoolKey) internal twinOf;
    mapping(address => bool) internal hasTwin;

    function _baseSetUp() internal {
        vm.warp(START_TS);
        deployFreshManagerAndRouters();
        pairedCurrency = deployMintAndApproveCurrency();
        claims = new ClaimsSwapRouter(manager);
        coolList.push(address(manager));
        coolList.push(address(swapRouter));
        coolList.push(address(claims));
        coolList.push(Currency.unwrap(pairedCurrency));
    }

    /// @dev `n` member addresses from `base`, ascending or descending (descending = worst case of the insertion sort).
    function _members(uint160 base, uint256 n, bool desc) internal pure returns (address[] memory m) {
        m = new address[](n);
        for (uint256 i; i < n; ++i) {
            m[i] = address(base + uint160(desc ? n - i : i + 1));
        }
    }

    /// @dev A plain U0 token (OZ ERC20 + AccessControlEnumerable; EpochToken adds `controlEpoch()`) with exactly these
    ///      members, in this enumeration order. The first wanted member of each role is given to the constructor, and
    ///      only a role's SOLE member is ever removed, so EnumerableSet's swap-and-pop never reorders a set.
    function _deployToken(address[] memory admins, address[] memory minters, bool epoch)
        internal
        returns (address t, address firstMinter)
    {
        address a0 = admins.length > 0 ? admins[0] : address(this);
        address m0 = minters.length > 0 ? minters[0] : address(this);
        t = epoch ? address(new EpochToken(a0, m0)) : address(new MockAccessControlToken(a0, m0));
        for (uint256 i = 1; i < admins.length; ++i) {
            vm.prank(a0);
            IAccessControl(t).grantRole(Ref.DEFAULT_ADMIN_ROLE, admins[i]);
        }
        for (uint256 i = 1; i < minters.length; ++i) {
            vm.prank(a0);
            IAccessControl(t).grantRole(Ref.MINTER_ROLE, minters[i]);
        }
        vm.prank(m0);
        IMintable(t).mint(address(this), 1e24);
        if (admins.length == 0) IAccessControl(t).renounceRole(Ref.DEFAULT_ADMIN_ROLE, address(this));
        if (minters.length == 0) IAccessControl(t).renounceRole(Ref.MINTER_ROLE, address(this));
        firstMinter = minters.length > 0 ? m0 : address(0);
        IERC20(t).approve(address(swapRouter), type(uint256).max);
        IERC20(t).approve(address(modifyLiquidityRouter), type(uint256).max);
        IERC20(t).approve(address(claimsRouter), type(uint256).max);
        // ERC-6909 claims of the token for the claims router (it sells the token).
        claimsRouter.deposit(Currency.wrap(t), address(this), 1e18);
        manager.transfer(address(claims), Currency.wrap(t).toId(), 1e18);
        coolList.push(t);
    }

    /// @dev The fixture's SNAPSHOT spec for token `t` (HAS_MINTERS, plus HAS_EPOCH when `epoch`).
    function _specFor(address t, bool epoch) internal returns (Ref.SpecParams memory s) {
        token = t;
        _buildSpec(TokenKind.ACCESS_CONTROL, SNAPSHOT);
        if (epoch) spec.fieldMask = FieldIds.HAS_EPOCH | FieldIds.HAS_MINTERS;
        s = spec;
    }

    /// @dev Hooked pool and hookless twin for `t`, same fee, price and liquidity (Deployers LIQUIDITY_PARAMS). Several
    ///      hooks on one token share one twin (a second hookless pool with the same key cannot be initialised).
    function _pools(address t, address hk) internal returns (PoolKey memory hooked, PoolKey memory twin, bool tokIs0) {
        tokIs0 = t < Currency.unwrap(pairedCurrency);
        (Currency c0, Currency c1) = tokIs0 ? (Currency.wrap(t), pairedCurrency) : (pairedCurrency, Currency.wrap(t));
        (hooked,) = initPoolAndAddLiquidity(c0, c1, IHooks(hk), FEE, SQRT_PRICE_1_1);
        if (!hasTwin[t]) {
            (twinOf[t],) = initPoolAndAddLiquidity(c0, c1, IHooks(address(0)), FEE, SQRT_PRICE_1_1);
            hasTwin[t] = true;
        }
        twin = twinOf[t];
    }

    /// @dev Adds a cell with the REAL hook, deployed by the fixture helper `_deployHook`.
    function _addCell(string memory name, uint256 nA, uint256 nM, bool desc, bool epoch) internal returns (uint256) {
        uint160 k = uint160(cells.length);
        address[] memory admins = _members(0xA000 + 0x100 * k, nA, desc);
        address[] memory minters = _members(0xB000 + 0x100 * k, nM, desc);
        (address t, address m0) = _deployToken(admins, minters, epoch);
        address hk = address(_deployHook(_specFor(t, epoch), new string[](0), ""));
        return _pushCell(name, t, hk, nA, nM, m0);
    }

    function _pushCell(string memory name, address t, address hk, uint256 nA, uint256 nM, address m0)
        internal
        returns (uint256)
    {
        (PoolKey memory hooked, PoolKey memory twin, bool tokIs0) = _pools(t, hk);
        assertEq(IAccessControlEnumerableCount(t).getRoleMemberCount(Ref.DEFAULT_ADMIN_ROLE), nA, "admin count");
        assertEq(IAccessControlEnumerableCount(t).getRoleMemberCount(Ref.MINTER_ROLE), nM, "minter count");
        cells.push(Cell(name, t, hk, hooked, twin, tokIs0, nA, nM, m0));
        return cells.length - 1;
    }

    // ------------------------------------------------------------------ measuring
    function _later() internal {
        vm.roll(block.number + 1);
        vm.warp(_now() + 12); // U-1: the measured swap is in a later block than the hook's constructor (its "pin")
    }

    /// @dev Exact-input sell of SWAP_IN of the protected token.
    function _sellParams(bool tokIs0) internal pure returns (SwapParams memory) {
        return SwapParams({
            zeroForOne: tokIs0, amountSpecified: -SWAP_IN, sqrtPriceLimitX96: tokIs0 ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT
        });
    }

    function _swapCold(PoolKey memory k, bool tokIs0, Path p, address hk) internal returns (uint256 used) {
        for (uint256 i; i < coolList.length; ++i) {
            vm.cool(coolList[i]);
        }
        vm.cool(hk);
        SwapParams memory sp = _sellParams(tokIs0);
        PoolSwapTest.TestSettings memory ts = PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false});
        uint256 g0 = gasleft();
        if (p == Path.IN_POOL) swapRouter.swap(k, sp, ts, ZERO_BYTES);
        else claims.swap(k, sp);
        used = g0 - gasleft();
    }

    /// @dev Optional state change applied after the snapshot and before every swap of one measurement.
    function _prepareState(Cell storage c, bool mintFirst) internal virtual {
        if (mintFirst) {
            require(c.firstMinter != address(0), "cell has no minter");
            vm.prank(c.firstMinter);
            IMintable(c.tok).mint(address(this), SMALL_MINT);
        }
    }

    function _measure(uint256 i, Path p, bool mintFirst) internal returns (Result memory r) {
        Cell storage c = cells[i];
        uint256 snap = vm.snapshotState();
        _prepareState(c, mintFirst);
        r.twin = _swapCold(c.twin, c.tokIs0, p, c.hk);
        vm.revertToState(snap);
        _prepareState(c, mintFirst);
        bytes32 before = vm.load(c.hk, BUCKET_SLOT);
        r.hooked = _swapCold(c.hooked, c.tokIs0, p, c.hk);
        r.bucketChanged = vm.load(c.hk, BUCKET_SLOT) != before;
        vm.revertToState(snap);
        _prepareState(c, mintFirst);
        uint256 twin2 = _swapCold(c.twin, c.tokIs0, p, c.hk);
        vm.revertToState(snap);
        assertApproxEqAbs(r.twin, twin2, 100, "twin measurement is reproducible from the snapshot");
        r.overhead = r.hooked - r.twin;
        string memory l = string.concat(
            "GAS|",
            c.name,
            "|members=",
            vm.toString(c.admins),
            "+",
            vm.toString(c.minters),
            "|path=",
            p == Path.IN_POOL ? "in-pool" : "not-in-pool(claims)",
            "|f7write=",
            mintFirst ? "1" : "0"
        );
        console2.log(string.concat(l, "|twin"), r.twin);
        console2.log(string.concat(l, "|hooked"), r.hooked);
        console2.log(string.concat(l, "|OVERHEAD"), r.overhead);
    }
}

interface IAccessControlEnumerableCount {
    function getRoleMemberCount(bytes32 role) external view returns (uint256);
}

/// @title Gas CI for the REAL BreakwaterHook (MEASURED). One asserting test (the worst case at the cap against the
///        unchanged 105,000 target) and one log-only matrix.
contract HookGasTest is HookGasBase {
    uint256 internal constant ASC_1_2 = 0;
    uint256 internal constant ASC_1_8 = 1;
    uint256 internal constant ASC_2_8 = 2;
    uint256 internal constant ASC_0_10 = 3;
    uint256 internal constant DESC_0_10 = 4; // the worst case at the cap (G7 R2-3)
    uint256 internal constant DESC_10_0 = 5;
    uint256 internal constant EPOCH_DESC_0_10 = 6;

    function setUp() public {
        _baseSetUp();
        _addCell("ascending", 1, 2, false, false);
        _addCell("ascending", 1, 8, false, false);
        _addCell("ascending", 2, 8, false, false);
        _addCell("ascending", 0, 10, false, false);
        _addCell("DESCENDING", 0, 10, true, false);
        _addCell("DESCENDING", 10, 0, true, false);
        _addCell("DESCENDING+HAS_EPOCH", 0, 10, true, true);
    }

    /// @notice THE GAS GATE: 10 members of one role in descending order (worst sort order), token not in pool (the
    ///         conservative path, decision G-3b), REAL hook, both with no supply movement and with an F7 bucket write
    ///         (a minter minted since the last observation). Target 105,000, unchanged and not tuned.
    function test_gas_worstCaseAtCap_notInPool_within105k() public {
        _later();
        Result memory steady = _measure(DESC_0_10, Path.NOT_IN_POOL, false);
        Result memory write = _measure(DESC_0_10, Path.NOT_IN_POOL, true);
        assertFalse(steady.bucketChanged, "no supply movement: the F7 word is not rewritten");
        assertTrue(write.bucketChanged, "after a mint: the F7 word changes (U-1, adapted)");
        console2.log("GAS|GATE|worst case at the cap, not in pool, steady|OVERHEAD", steady.overhead);
        console2.log("GAS|GATE|worst case at the cap, not in pool, F7 write|OVERHEAD", write.overhead);
        console2.log("GAS|GATE|target", TARGET);
        assertLe(steady.overhead, TARGET, "worst-case overhead exceeds 105,000 (target NOT tuned)");
        assertLe(write.overhead, TARGET, "worst-case overhead with an F7 write exceeds 105,000 (target NOT tuned)");
    }

    /// @notice REPORT ONLY (no target is asserted): every cell on both settlement paths, steady and (where the token has a
    ///         minter) with an F7 write. Logs "not in pool minus in pool" per cell (G7 U0 stub: 2,516).
    function test_gas_matrix_logOnly() public {
        _later();
        for (uint256 i; i < cells.length; ++i) {
            Result memory a = _measure(i, Path.IN_POOL, false);
            Result memory b = _measure(i, Path.NOT_IN_POOL, false);
            console2.log(
                string.concat(
                    "GAS|",
                    cells[i].name,
                    "|members=",
                    vm.toString(cells[i].admins),
                    "+",
                    vm.toString(cells[i].minters),
                    "|not-in-pool minus in-pool"
                ),
                int256(b.overhead) - int256(a.overhead)
            );
            if (cells[i].firstMinter != address(0)) {
                _measure(i, Path.IN_POOL, true);
                _measure(i, Path.NOT_IN_POOL, true);
            }
        }
    }
}
