// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title IBreakwaterHook (core, Plan v3)
/// @notice Public surface of the Breakwater Uniswap v4 hook: one pool per hook, no owner, no admin functions.
///         Permissions: beforeInitialize | beforeAddLiquidity | beforeSwap only (no afterSwap, no return deltas),
///         so LP removals are expected never to call the hook (v4-core Hooks.sol; PLANNED until test A2 passes).
/// @dev    STATUS: PROPOSED (M1) — frozen only after D1–D4 approve (docs/interfaces.md §10).
///         Source: TECHNICAL_ARCHITECTURE §6 reconciled with Plan v3 §C/§D/§F. P2/P3 additions live in
///         IBreakwaterHookVariants.sol. Field ids: FieldIds.sol.
interface IBreakwaterHook {
    // ------------------------------------------------------------------ types
    /// @notice Pool state (TA §3). EXIT_ONLY is absorbing.
    enum State {
        ACTIVE,
        PENDING,
        QUARANTINED,
        EXIT_ONLY
    }

    /// @notice MANAGED reads the issuer manifest from ENSv2; SNAPSHOT (ensNode == 0) never touches ENS.
    enum Mode {
        MANAGED,
        SNAPSHOT
    }

    /// @notice Snapshot of the state machine returned by `status()`.
    struct Status {
        State state; // current state
        bytes32 activeSwapHash; // swap-tier fingerprint swaps must match
        bytes32 activeTripHash; // trip-tier fingerprint (constant in the MVP: all trip fields masked)
        bytes32 pendingSwapHash; // single pending slot (0 if none)
        bytes32 pendingTripHash; // trip hash of the pending manifest
        uint64 pendingFirstSeen; // start of the notice clock T
        uint64 pendingLastSeen; // last poke that saw the pending value (heartbeat P)
        uint64 quarantinedAt; // 0 unless QUARANTINED/EXIT_ONLY
        uint64 reopenedAt; // last successful reopen (0 if never)
    }

    // ------------------------------------------------------------------ actions
    /// @notice Permissionless. Applies the Q limit first, reads live fields, reads the ENS manifest fail-frozen,
    ///         runs the pending/heartbeat/grace logic and promotes a matured pending manifest. Never reverts on ENS data.
    function poke() external;

    /// @notice Permissionless. Leaves QUARANTINED for ACTIVE when, before `quarantinedAt + Q`, a matured pending
    ///         manifest first seen after `quarantinedAt` equals the live fingerprint and ENS still confirms it.
    ///         Resets the F7 checkpoint to the live totalSupply.
    function reopen() external;

    // ------------------------------------------------------------------ views
    /// @notice Full state-machine snapshot.
    function status() external view returns (Status memory);

    /// @notice swapHash recomputed from live reads (reverts FieldUnreadable if a getter misbehaves).
    function liveSwapHash() external view returns (bytes32);

    /// @notice Immutable operating mode.
    function mode() external view returns (Mode);

    /// @notice Immutable specHash computed in the constructor (docs/interfaces.md §4).
    function specHash() external view returns (bytes32);

    /// @notice True for QUARANTINED **or** EXIT_ONLY (integrators such as QuarantineGate must refuse both).
    function isQuarantined() external view returns (bool);

    // ------------------------------------------------------------------ events (Plan v3: indexed caller first)
    /// @notice A new manifest value was recorded in the pending slot; the notice clock starts at `firstSeen`.
    event ManifestPending(address indexed caller, bytes32 swapHash, bytes32 tripHash, uint64 firstSeen);
    /// @notice The pending slot was cleared. reason: 0 REVERTED_TO_ACTIVE, 1 EXPIRED (firstSeen+T+G), 2 REPLACED.
    event ManifestCancelled(address indexed caller, bytes32 swapHash, uint8 reason);
    /// @notice A matured pending manifest became active (promotion happens only in poke/reopen, never in a swap).
    event ManifestActivated(address indexed caller, bytes32 swapHash, bytes32 tripHash);
    /// @notice The pool entered QUARANTINED because `field` drifted, was unreadable, or a rule was exceeded.
    event Quarantined(address indexed caller, uint8 field, bytes32 expected, bytes32 live);
    /// @notice The pool reached EXIT_ONLY (quarantined for Q without a valid reopen). Absorbing.
    event ExitOnly(address indexed caller);
    /// @notice The pool left QUARANTINED; F7 checkpoint moved from `oldSupply` to `newSupply` (evidence, R6).
    event Reopened(address indexed caller, bytes32 swapHash, uint64 at, uint256 oldSupply, uint256 newSupply);

    // ------------------------------------------------------------------ errors: swap path
    /// @notice Live field `field` differs from the active fingerprint (and from any pending one).
    error ControlDrift(uint8 field, bytes32 expected, bytes32 live);
    /// @notice Live state equals the pending manifest but its notice period T has `remaining` seconds left.
    error NoticeNotElapsed(uint64 remaining);
    /// @notice Live state equals a matured pending manifest that has not been promoted yet; call `poke()` first.
    error PromotionRequired();
    /// @notice F7: supply grew by `minted` beyond the leaky-bucket allowance (`cap` per window).
    error VelocityExceeded(uint256 minted, uint256 cap);
    /// @notice Swaps are paused while QUARANTINED.
    error PoolQuarantined();
    /// @notice Swaps and adds are paused forever (EXIT_ONLY). The hook does not gate removals.
    error PoolExitOnly();
    /// @notice Adds are paused outside ACTIVE.
    error AddsPaused();
    /// @notice A bounded read of `field` failed (revert, gas cap, returndata cap, dirty address, too many members).
    error FieldUnreadable(uint8 field);

    // ------------------------------------------------------------------ errors: deployment / initialisation
    /// @notice Upgrade class outside {U0, U2} or a codehash mismatch at deploy (Plan v3 §F.1, BUILD_PLAN Step 9).
    error UnreadableUpgradePath();
    /// @notice Token shape unsupported in the MVP: fieldMask bits outside FIELD_MASK_MVP, more than 8 role members, ...
    error UnsupportedToken();
    /// @notice Constructor parameters violate docs/interfaces.md §2 V1–V12 (e.g. Q < T + 2P, T == 0) or set cut parameters.
    error InvalidSpec();
    /// @notice MANAGED constructor: ENS manifest absent/unparseable.
    error ManifestMalformed();
    /// @notice MANAGED constructor: manifest specHash/hashes differ; beforeInitialize: wrong PoolKey/fee/second pool.
    error SpecMismatch();

    // ------------------------------------------------------------------ errors: reopen (PROPOSED, §10 item 8)
    /// @notice reopen() outside QUARANTINED.
    error NotQuarantined();
    /// @notice reopen() at or after `quarantinedAt + Q` (= `deadline`).
    error ReopenWindowClosed(uint64 deadline);
    /// @notice reopen() with no pending manifest first seen after `quarantinedAt`.
    error NoEligiblePending();
    /// @notice reopen() while the live fingerprint differs from the pending manifest.
    error LiveNotPending(bytes32 pendingSwapHash, bytes32 liveSwapHash);
    /// @notice reopen() while ENS no longer returns the pending manifest (or is unreadable).
    error ManifestNotConfirmed();
}
