// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {MockUSD} from "src/replay/MockUSD.sol";
import {ReplayDOT} from "src/replay/ReplayDOT.sol";
import {FlawedGateway} from "src/replay/FlawedGateway.sol";
import {ReplayDOTAttacker} from "src/replay/ReplayDOTAttacker.sol";
import {ReplayGALA} from "src/replay/ReplayGALA.sol";
import {ReplayGALAMinter} from "src/replay/ReplayGALAMinter.sol";
import {ReplayScriptBase} from "./lib/ReplayScriptBase.sol";

/// @title DeployReplays: the replay tokens, the flawed gateway and the two attackers (TEST-ONLY contracts).
/// @notice Deploys MockUSD, ReplayDOT, FlawedGateway, ReplayDOTAttacker, ReplayGALA and ReplayGALAMinter and records their
///         PUBLIC addresses in `deployments/<chainId>.json`. The attackers take the swap router (POOL_SWAP_TEST) as a
///         constructor argument. The signer is the one given on the command line; the script has no key.
///         Roles at the end (the same shape as the tests):
///         - ReplayDOT: admins {deployer, FlawedGateway}, minter {deployer};
///         - ReplayGALA: admin {deployer}, minters {deployer, ReplayGALAMinter}: the compromised key is a minter FROM THE
///           START, so it is in the set the hook will pin.
///         The LP funding is minted HERE, before any hook exists, so it is part of each hook's F7 checkpoint.
///         Build with the `script` profile (bytecode_hash = "none"): the hook's C1 walk refuses a token whose metadata
///         trailer holds a 0xf2 byte (P24), and the hook must be built the same way (docs/deploy-runbook.md).
contract DeployReplays is ReplayScriptBase {
    function run() external {
        _manager(); // refuses without POOL_MANAGER
        address router = _swapRouter();

        vm.startBroadcast();
        address me = _broadcaster();
        MockUSD usd = new MockUSD();

        ReplayDOT dot = new ReplayDOT(me, me);
        FlawedGateway gateway = new FlawedGateway(dot);
        dot.grantRole(DEFAULT_ADMIN_ROLE, address(gateway)); // two admins (deployer, gateway), one minter
        ReplayDOTAttacker dotAttacker = new ReplayDOTAttacker(router, dot, gateway);

        ReplayGALA gala = new ReplayGALA(me, me);
        ReplayGALAMinter galaMinter = new ReplayGALAMinter(router, gala);
        gala.grantRole(MINTER_ROLE, address(galaMinter)); // the compromised key: a minter from the start

        // LP funding for two pools per token (a hookless one and a protected one), minted before the hooks exist.
        dot.mint(me, 2 * POOL_TOKEN + EXTRA_TOKEN);
        gala.mint(me, 2 * POOL_TOKEN + EXTRA_TOKEN);
        usd.mint(me, 4 * POOL_USD + 2 * EXTRA_USD);
        vm.stopBroadcast();

        console2.log("DeployReplays on chain", block.chainid);
        console2.log("  deployer / signer :", me);
        console2.log("  MockUSD           :", address(usd));
        console2.log("  ReplayDOT         :", address(dot));
        console2.log("  FlawedGateway     :", address(gateway));
        console2.log("  ReplayDOTAttacker :", address(dotAttacker));
        console2.log("  ReplayGALA        :", address(gala));
        console2.log("  ReplayGALAMinter  :", address(galaMinter));
        console2.log("  router (constructor arg of both attackers):", router);
        console2.log("  ReplayDOT codehash :");
        console2.logBytes32(address(dot).codehash);
        console2.log("  ReplayGALA codehash:");
        console2.logBytes32(address(gala).codehash);

        _setDep("deployer", me);
        _setDep("mockUSD", address(usd));
        _setDep("replayDOT", address(dot));
        _setDep("flawedGateway", address(gateway));
        _setDep("dotAttacker", address(dotAttacker));
        _setDep("replayGALA", address(gala));
        _setDep("galaMinter", address(galaMinter));
    }
}
