// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {CurrencySettler} from "@uniswap/v4-core/test/utils/CurrencySettler.sol";

/// @title OwnerWallet — a batch-executing smart account (the ANKR ProxyAdmin owner)
/// @notice Lets a compromised key run "upgrade + mint + approve + swap" in ONE transaction (Plan v3 §J S1, MUST-1.10).
///         Reverts bubble up verbatim so the test can match the exact v4 `WrappedError`.
contract OwnerWallet {
    struct Call {
        address target;
        bytes data;
    }

    address public immutable keyHolder;

    constructor(address keyHolder_) {
        keyHolder = keyHolder_;
    }

    function execute(Call[] calldata calls) external returns (bytes[] memory results) {
        require(msg.sender == keyHolder, "OwnerWallet: not key holder");
        results = new bytes[](calls.length);
        for (uint256 i = 0; i < calls.length; i++) {
            (bool ok, bytes memory ret) = calls[i].target.call(calls[i].data);
            if (!ok) {
                assembly {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
            results[i] = ret;
        }
    }
}

/// @title ExitRouter — core-only LP router reproducing periphery's exit paths (Plan v3 Correction A, A3)
/// @notice `removeTakeBoth` == DECREASE + TAKE_PAIR; `exitForfeitToken` == DECREASE + TAKE(paired) + CLEAR(token),
///         i.e. the CLEAR_OR_TAKE (0x13) fallback that recovers the paired asset when the token blocks transfers.
///         The position is owned by this router (keyed by its address + salt 0).
contract ExitRouter is IUnlockCallback {
    using CurrencySettler for Currency;

    enum Action {
        ADD,
        REMOVE_TAKE_BOTH,
        EXIT_FORFEIT_TOKEN
    }

    struct Data {
        Action action;
        PoolKey key;
        ModifyLiquidityParams params;
        address user;
        Currency forfeit;
    }

    IPoolManager public immutable manager;

    constructor(IPoolManager manager_) {
        manager = manager_;
    }

    function add(PoolKey calldata key, ModifyLiquidityParams calldata params) external returns (BalanceDelta) {
        return _run(Data(Action.ADD, key, params, msg.sender, Currency.wrap(address(0))));
    }

    function removeTakeBoth(PoolKey calldata key, ModifyLiquidityParams calldata params)
        external
        returns (BalanceDelta)
    {
        return _run(Data(Action.REMOVE_TAKE_BOTH, key, params, msg.sender, Currency.wrap(address(0))));
    }

    function exitForfeitToken(PoolKey calldata key, ModifyLiquidityParams calldata params, Currency token)
        external
        returns (BalanceDelta)
    {
        return _run(Data(Action.EXIT_FORFEIT_TOKEN, key, params, msg.sender, token));
    }

    function _run(Data memory d) internal returns (BalanceDelta) {
        return abi.decode(manager.unlock(abi.encode(d)), (BalanceDelta));
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        require(msg.sender == address(manager), "ExitRouter: only manager");
        Data memory d = abi.decode(raw, (Data));
        (BalanceDelta delta,) = manager.modifyLiquidity(d.key, d.params, "");
        _settleOrTake(d, d.key.currency0, delta.amount0());
        _settleOrTake(d, d.key.currency1, delta.amount1());
        return abi.encode(delta);
    }

    function _settleOrTake(Data memory d, Currency c, int128 amount) internal {
        if (amount < 0) {
            c.settle(manager, d.user, uint256(uint128(-amount)), false);
        } else if (amount > 0) {
            if (d.action == Action.EXIT_FORFEIT_TOKEN && Currency.unwrap(c) == Currency.unwrap(d.forfeit)) {
                manager.clear(c, uint256(uint128(amount)));
            } else {
                c.take(manager, d.user, uint256(uint128(amount)), false);
            }
        }
    }
}
