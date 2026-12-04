// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {ProxyAdmin} from "oz49/proxy/transparent/ProxyAdmin.sol";
import {TransparentUpgradeableProxy} from "oz49/proxy/transparent/TransparentUpgradeableProxy.sol";
import {IBreakwaterHook} from "src/interfaces/IBreakwaterHook.sol";
import {Ref, LiveRef} from "./Ref.sol";
import {MockEnsRegistry, MockEnsResolver} from "../mocks/MockENS.sol";
import {
    IMintable,
    MockAccessControlToken,
    MockOwnableToken,
    MockPausableAccessControlToken,
    ProxiedAccessControlTokenV1
} from "../mocks/MockTokens.sol";
import {OwnerWallet} from "../mocks/Actors.sol";

/// @title BreakwaterFixture — shared scenario fixture for the pending hook suites (M3/M4)
/// @notice Builds everything a BreakwaterHook needs EXCEPT the hook itself: a v4 PoolManager + test routers, the
///         protected token (AccessControl / Ownable / Pausable / OZ 4.9.6 U2 proxy), a paired currency, standalone
///         ENSv2 mocks, the §4 spec, and the issuer's initial manifest (computed from the §3 formulas, Ref.sol).
///         The ONLY M3 deliverable in this file is the body of {_deployHook}; until then every hook test fails with
///         "M3: BreakwaterHook not implemented". Demo parameters: Plan v3 §F.2 ("demonstration values, not
///         recommendations").
abstract contract BreakwaterFixture is Deployers {
    // ------------------------------------------------------------------ demo parameters (Plan v3 §F.2)
    uint64 internal constant T = 300;
    uint64 internal constant P = 150;
    uint64 internal constant G = 300;
    uint64 internal constant Q = 720;
    uint256 internal constant VELOCITY_CAP = 1_000_000e18;
    uint64 internal constant VELOCITY_WINDOW = 3600;
    uint24 internal constant FEE = 3000; // static 0.30% (no DYNAMIC_FEE_FLAG)
    int24 internal constant TICK_SPACING = 60;

    uint8 internal constant MANAGED = 0;
    uint8 internal constant SNAPSHOT = 1;

    /// @notice beforeInitialize | beforeAddLiquidity | beforeSwap — nothing else (docs §10 item 6).
    uint160 internal constant HOOK_FLAGS =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG;

    uint256 internal constant START_TS = 1_700_000_000;
    uint256 internal constant INITIAL_SUPPLY = 10_000_000e18;
    int24 internal constant TICK_LOWER = -6000;
    int24 internal constant TICK_UPPER = 6000;
    int256 internal constant LP_LIQUIDITY = 1_000_000e18;
    uint256 internal constant SWAP_AMOUNT = 1_000e18;

    enum TokenKind {
        ACCESS_CONTROL, // OZ 5.5 ERC20 + AccessControlEnumerable, U0
        OWNABLE, // OZ 5.5 ERC20 + Ownable, U0 (ADMIN_OWNABLE)
        PAUSABLE, // AccessControl + Pausable, U0 (A3)
        U2_PROXY // OZ 4.9.6 TransparentUpgradeableProxy + ProxyAdmin owned by an OwnerWallet (ANKR shape)
    }

    // ------------------------------------------------------------------ actors
    address internal issuerAdmin; // DEFAULT_ADMIN_ROLE / Ownable owner / OwnerWallet key holder
    address internal issuerMinter;
    address internal newMinter; // the announced (or unannounced) control change
    address internal attacker;
    address internal poker; // any permissionless caller

    // ------------------------------------------------------------------ deployed
    TokenKind internal tokenKind;
    address internal token;
    Currency internal pairedCurrency;
    bool internal tokenIsCurrency0;
    IBreakwaterHook internal hook;

    MockEnsRegistry internal ensRoot;
    MockEnsRegistry internal ensEth;
    MockEnsRegistry internal ensIssuer;
    MockEnsResolver internal resolver;
    string[] internal ensLabels;
    bytes internal ensDnsName;
    bytes32 internal ensNode;

    ProxyAdmin internal proxyAdmin;
    OwnerWallet internal adminWallet;
    address internal implV1;

    Ref.SpecParams internal spec;
    uint256 internal hookDeployments;

    // =================================================================================================================
    // M3 IMPLEMENTS THIS (and nothing else in this file).
    // Deploy BreakwaterHook for spec `s` and return it. Requirements:
    //  * deploy at `_nextHookAddress()` (its low 14 bits are exactly HOOK_FLAGS) — a fresh address per call;
    //  * the constructor's revert data must bubble up UNCHANGED (InvalidSpec, SpecMismatch, ManifestMalformed,
    //    UnreadableUpgradePath are asserted by HookConstructor.t.sol) — use {_deployCodeToBubbling}, not forge-std
    //    `deployCodeTo`, whose generic require message hides the reason;
    //  * MANAGED: the constructor reads `breakwater.manifest` via `s.rootRegistry`, `labels` (leaf-first) and
    //    `dnsName`; `s.ensNode == namehash(labels)`. SNAPSHOT: `s.rootRegistry == 0`, `s.ensNode == 0`.
    // Example body:
    //   address where = _nextHookAddress();
    //   _deployCodeToBubbling("BreakwaterHook.sol:BreakwaterHook", abi.encode(manager, <ctor args from s, labels,
    //                         dnsName>), where);
    //   return IBreakwaterHook(where);
    // =================================================================================================================
    function _deployHook(Ref.SpecParams memory s, string[] memory labels, bytes memory dnsName)
        internal
        virtual
        returns (IBreakwaterHook deployed)
    {
        // M3: under P9 (C5) the constructor takes the issuer name as `labels` only and derives the DNS name and the
        // namehash itself, so `dnsName` is not passed (it stays a parameter here for the existing callers).
        dnsName;
        address where = _nextHookAddress();
        _deployCodeToBubbling("BreakwaterHook.sol:BreakwaterHook", abi.encode(manager, s, labels), where);
        deployed = IBreakwaterHook(where);
    }

    /// @notice A fresh hook address carrying exactly HOOK_FLAGS in its low 14 bits.
    function _nextHookAddress() internal returns (address) {
        hookDeployments++;
        uint160 base = uint160(uint256(keccak256(abi.encode("breakwater.pending.hook", hookDeployments))));
        return address((base & ~Hooks.ALL_HOOK_MASK) | HOOK_FLAGS);
    }

    /// @notice Like forge-std `deployCodeTo`, but bubbles the constructor's revert data verbatim.
    function _deployCodeToBubbling(string memory artifact, bytes memory args, address where) internal {
        require(where.code.length == 0, "fixture: hook address already used");
        vm.etch(where, bytes.concat(vm.getCode(artifact), args));
        (bool ok, bytes memory runtime) = where.call("");
        if (!ok) {
            assembly {
                revert(add(runtime, 0x20), mload(runtime))
            }
        }
        vm.etch(where, runtime);
    }

    /// @notice External entry so constructor reverts can be matched with `vm.expectRevert` (see HookConstructor.t.sol).
    function deployHookExternal() external returns (address) {
        require(msg.sender == address(this), "fixture: self only");
        return address(_deployHook(spec, ensLabels, ensDnsName));
    }

    // =================================================================================================================
    // setup
    // =================================================================================================================
    /// @notice Everything up to (excluding) the hook: routers, tokens, ENS, spec, initial manifest.
    function _prepare(TokenKind kind, uint8 mode) internal {
        vm.warp(START_TS);
        issuerAdmin = makeAddr("issuerAdmin");
        issuerMinter = makeAddr("issuerMinter");
        newMinter = makeAddr("newMinter");
        attacker = makeAddr("attacker");
        poker = makeAddr("poker");

        deployFreshManagerAndRouters();
        pairedCurrency = deployMintAndApproveCurrency();
        _deployToken(kind);
        if (uint160(token) < uint160(Currency.unwrap(pairedCurrency))) {
            (currency0, currency1, tokenIsCurrency0) = (Currency.wrap(token), pairedCurrency, true);
        } else {
            (currency0, currency1, tokenIsCurrency0) = (pairedCurrency, Currency.wrap(token), false);
        }
        IERC20(token).approve(address(swapRouter), type(uint256).max);
        IERC20(token).approve(address(modifyLiquidityRouter), type(uint256).max);

        if (mode == MANAGED) _deployEns();
        _buildSpec(kind, mode);
        if (mode == MANAGED) _publish(_liveSwapHash());
    }

    /// @notice Deploy the hook (M3), initialise the single pool and seed liquidity.
    function _deployAndInitialize() internal {
        hook = _deployHook(spec, ensLabels, ensDnsName);
        key = _poolKey(FEE, TICK_SPACING);
        manager.initialize(key, SQRT_PRICE_1_1);
        _addLiquidity(LP_LIQUIDITY);
    }

    function _setUpPool(TokenKind kind, uint8 mode) internal {
        _prepare(kind, mode);
        _deployAndInitialize();
    }

    function _poolKey(uint24 fee, int24 tickSpacing) internal view returns (PoolKey memory) {
        return PoolKey({
            currency0: currency0, currency1: currency1, fee: fee, tickSpacing: tickSpacing, hooks: IHooks(address(hook))
        });
    }

    function _deployToken(TokenKind kind) internal {
        tokenKind = kind;
        if (kind == TokenKind.ACCESS_CONTROL) {
            token = address(new MockAccessControlToken(issuerAdmin, issuerMinter));
        } else if (kind == TokenKind.OWNABLE) {
            token = address(new MockOwnableToken(issuerAdmin));
        } else if (kind == TokenKind.PAUSABLE) {
            token = address(new MockPausableAccessControlToken(issuerAdmin, issuerMinter));
        } else {
            implV1 = address(new ProxiedAccessControlTokenV1());
            adminWallet = new OwnerWallet(issuerAdmin);
            vm.prank(address(adminWallet));
            proxyAdmin = new ProxyAdmin(); // OZ 4.9.6: owner = deployer = adminWallet
            token = address(
                new TransparentUpgradeableProxy(
                    implV1,
                    address(proxyAdmin),
                    abi.encodeCall(ProxiedAccessControlTokenV1.initialize, (issuerAdmin, issuerMinter))
                )
            );
        }
        _mintTo(address(this), INITIAL_SUPPLY);
    }

    function _deployEns() internal {
        ensRoot = new MockEnsRegistry();
        ensEth = new MockEnsRegistry();
        ensIssuer = new MockEnsRegistry();
        resolver = new MockEnsResolver();
        ensRoot.setSubregistry("eth", address(ensEth));
        ensEth.setSubregistry("issuer", address(ensIssuer));
        ensIssuer.setResolver("ankr", address(resolver));
        ensLabels.push("ankr");
        ensLabels.push("issuer");
        ensLabels.push("eth");
        ensDnsName = Ref.dnsEncode(ensLabels);
        ensNode = Ref.namehash(ensLabels);
        resolver.setExpectedName(ensDnsName);
    }

    function _buildSpec(TokenKind kind, uint8 mode) internal {
        Ref.SpecParams memory s;
        s.chainId = block.chainid;
        s.rootRegistry = mode == MANAGED ? address(ensRoot) : address(0);
        s.token = token;
        s.aux = kind == TokenKind.U2_PROXY ? address(proxyAdmin) : address(0);
        s.T = T;
        s.Q = Q;
        s.P = P;
        s.mode = mode;
        s.upgradeClass = kind == TokenKind.U2_PROXY ? Ref.U2 : Ref.U0;
        s.pinnedCodehashes[0] = token.codehash;
        if (kind == TokenKind.U2_PROXY) s.pinnedCodehashes[1] = address(proxyAdmin).codehash;
        s.velocityCap = VELOCITY_CAP;
        s.velocityWindow = VELOCITY_WINDOW;
        s.G = G;
        s.baseFeePips = FEE;
        s.ensNode = mode == MANAGED ? ensNode : bytes32(0);
        s.manifestKeyHash = keccak256(bytes(Ref.MANIFEST_KEY));
        s.fpVersion = Ref.FP_VERSION;
        s.fieldMask = kind == TokenKind.OWNABLE ? Ref.ADMIN_OWNABLE : Ref.HAS_MINTERS;
        spec = s;
    }

    // =================================================================================================================
    // reference fingerprints (docs §3, computed from live token state — never from the hook)
    // =================================================================================================================
    function _liveFieldHashes() internal view returns (bytes32[7] memory) {
        return LiveRef.fieldHashes(token, spec.fieldMask, spec.upgradeClass, spec.aux);
    }

    function _liveSwapHash() internal view returns (bytes32) {
        return Ref.swapHashMvp(_liveFieldHashes());
    }

    function _specHash() internal view returns (bytes32) {
        return Ref.specHash(spec);
    }

    /// @notice fh2 of the current minter set plus `extra`.
    function _fh2WithMinter(address extra) internal view returns (bytes32) {
        address[] memory m = LiveRef.roleMembers(token, Ref.MINTER_ROLE);
        address[] memory m2 = new address[](m.length + 1);
        for (uint256 i = 0; i < m.length; i++) {
            m2[i] = m[i];
        }
        m2[m.length] = extra;
        return Ref.fhAddressSet(m2);
    }

    /// @notice swapHash of "live, plus `extra` as a minter" — an announced change M'.
    function _swapHashWithMinter(address extra) internal view returns (bytes32) {
        bytes32[7] memory fh = _liveFieldHashes();
        fh[2] = _fh2WithMinter(extra);
        return Ref.swapHashMvp(fh);
    }

    // =================================================================================================================
    // issuer / attacker / keeper actions
    // =================================================================================================================
    function _publish(bytes32 swapHash) internal {
        resolver.setText(ensNode, Ref.MANIFEST_KEY, Ref.manifest(swapHash, Ref.tripHashMvp(), _specHash()));
    }

    function _publishRaw(string memory value) internal {
        resolver.setText(ensNode, Ref.MANIFEST_KEY, value);
    }

    function _mintTo(address to, uint256 amount) internal {
        vm.prank(tokenKind == TokenKind.OWNABLE ? issuerAdmin : issuerMinter);
        IMintable(token).mint(to, amount);
    }

    function _grantMinter(address who) internal {
        vm.prank(issuerAdmin);
        IAccessControl(token).grantRole(Ref.MINTER_ROLE, who);
    }

    function _revokeMinter(address who) internal {
        vm.prank(issuerAdmin);
        IAccessControl(token).revokeRole(Ref.MINTER_ROLE, who);
    }

    function _poke() internal {
        vm.prank(poker);
        hook.poke();
    }

    function _pokeAs(address who) internal {
        vm.prank(who);
        hook.poke();
    }

    /// @notice Current block time. Always read time through this after a `vm.warp`: the optimizer may reuse a
    ///         cached `block.timestamp` within one call frame (forge lint environment-read-across-mutation).
    function _now() internal view returns (uint256) {
        return vm.getBlockTimestamp();
    }

    function _warpBy(uint256 dt) internal {
        vm.warp(_now() + dt);
    }

    /// @notice Heartbeat: poke every P seconds from now; the last poke lands exactly on `untilTs`.
    function _heartbeatUntil(uint256 untilTs) internal {
        while (_now() + P < untilTs) {
            _warpBy(P);
            _poke();
        }
        if (_now() < untilTs) {
            vm.warp(untilTs);
            _poke();
        }
    }

    /// @notice Issuer publishes M' = live + `newMinter` and a keeper pokes: ACTIVE -> PENDING. Returns M'.
    function _announceNewMinter() internal returns (bytes32 mPrime) {
        mPrime = _swapHashWithMinter(newMinter);
        _publish(mPrime);
        _poke();
        IBreakwaterHook.Status memory st = hook.status();
        _assertState(IBreakwaterHook.State.PENDING);
        assertEq(st.pendingSwapHash, mPrime, "fixture: pending != M'");
        assertEq(st.pendingFirstSeen, uint64(_now()), "fixture: firstSeen != now");
    }

    /// @notice Unannounced control change (new minter) + poke: -> QUARANTINED. Returns quarantinedAt.
    function _quarantineByUnannouncedMinter() internal returns (uint64 tq) {
        _grantMinter(newMinter);
        _poke();
        tq = uint64(_now());
        _assertState(IBreakwaterHook.State.QUARANTINED);
        assertEq(hook.status().quarantinedAt, tq, "fixture: quarantinedAt");
    }

    /// @notice QUARANTINED at tq (unannounced minter); at tq+10 the issuer acknowledges by publishing M' == live;
    ///         heartbeat pokes until tq + `heartbeatUntilOffset`. Reopen-eligible once tq+10+T <= now < tq+Q.
    function _quarantineThenAcknowledge(uint256 heartbeatUntilOffset)
        internal
        returns (uint64 tq, bytes32 mPrime, uint64 firstSeen)
    {
        tq = _quarantineByUnannouncedMinter();
        _warpBy(10);
        mPrime = _liveSwapHash();
        _publish(mPrime);
        _poke();
        firstSeen = uint64(_now());
        _heartbeatUntil(uint256(tq) + heartbeatUntilOffset);
        IBreakwaterHook.Status memory st = hook.status();
        _assertState(IBreakwaterHook.State.QUARANTINED);
        assertEq(st.quarantinedAt, tq, "fixture: pokes while QUARANTINED must not move quarantinedAt");
        assertEq(st.pendingSwapHash, mPrime, "fixture: acknowledged manifest not pending");
        assertEq(st.pendingFirstSeen, firstSeen, "fixture: pending firstSeen");
    }

    // =================================================================================================================
    // pool actions
    // =================================================================================================================
    function _swap(bool sellToken, uint256 amountIn) internal returns (BalanceDelta) {
        bool zeroForOne = sellToken == tokenIsCurrency0;
        return swapRouter.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }

    function _swapSellToken() internal returns (BalanceDelta) {
        return _swap(true, SWAP_AMOUNT);
    }

    function _addLiquidity(int256 liquidity) internal {
        modifyLiquidityRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({tickLower: TICK_LOWER, tickUpper: TICK_UPPER, liquidityDelta: liquidity, salt: 0}),
            ZERO_BYTES
        );
    }

    function _removeLiquidity(int256 liquidity) internal {
        modifyLiquidityRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({tickLower: TICK_LOWER, tickUpper: TICK_UPPER, liquidityDelta: -liquidity, salt: 0}),
            ZERO_BYTES
        );
    }

    /// @notice Zero-delta modify (fee collection): routed as a removal by v4, so the hook must not be called.
    function _pokePosition() internal {
        modifyLiquidityRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({tickLower: TICK_LOWER, tickUpper: TICK_UPPER, liquidityDelta: 0, salt: 0}),
            ZERO_BYTES
        );
    }

    function _balances() internal view returns (uint256 tokenBal, uint256 pairedBal) {
        return (IERC20(token).balanceOf(address(this)), pairedCurrency.balanceOf(address(this)));
    }

    // =================================================================================================================
    // expectations (v4 wraps every hook revert: ERC-7751 WrappedError(hook, selector, reason, HookCallFailed()))
    // =================================================================================================================
    function _hookError(bytes4 hookSelector, bytes memory reason) internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector,
            address(hook),
            hookSelector,
            reason,
            abi.encodeWithSelector(Hooks.HookCallFailed.selector)
        );
    }

    /// @notice Expect the next call to revert inside `beforeSwap` with `reason` (BUILD_PLAN Step 21 helper).
    function expectHookRevert(bytes memory reason) internal {
        vm.expectRevert(_hookError(IHooks.beforeSwap.selector, reason));
    }

    function expectHookRevert(bytes4 hookSelector, bytes memory reason) internal {
        vm.expectRevert(_hookError(hookSelector, reason));
    }

    function _expectAddRevert(bytes memory reason) internal {
        expectHookRevert(IHooks.beforeAddLiquidity.selector, reason);
    }

    function _expectInitRevert(bytes memory reason) internal {
        expectHookRevert(IHooks.beforeInitialize.selector, reason);
    }

    function _errControlDrift(uint8 field, bytes32 expected, bytes32 live) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.ControlDrift.selector, field, expected, live);
    }

    function _errNoticeNotElapsed(uint256 remaining) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.NoticeNotElapsed.selector, uint64(remaining));
    }

    function _errVelocity(uint256 minted, uint256 cap) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IBreakwaterHook.VelocityExceeded.selector, minted, cap);
    }

    function _err(bytes4 selector) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(selector);
    }

    function _assertState(IBreakwaterHook.State expected) internal view {
        assertEq(uint8(hook.status().state), uint8(expected), "unexpected hook state");
    }
}
