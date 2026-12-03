// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {G2ReaderProbe} from "../../src/G2ReaderProbe.sol";
import {G2Ref} from "../utils/G2Ref.sol";

/// @title G2 fork test: READ-ONLY against live ENSv2 on Sepolia (public RPC, no key, no transaction)
/// @notice This is the LIVE half of G2. It forks Sepolia at the latest block (publicnode does not serve old state
///         reliably; the block number is logged into the evidence), deploys only the spike reader INSIDE THE LOCAL
///         FORK, and reads real ENSv2 names that third parties registered. Nothing is broadcast.
///         Run: `cd gates/g2 && forge test --match-path 'test/fork/*' -vv` (needs network).
contract G2ForkTest is Test {
    /// @dev Full address, from contracts-v2@07e55a0 deployments/sepolia/RootRegistry.json AND docs.ens.domains
    ///      "Sepolia (ENSv2)" (docs/evidence/g2/). Never the shortened form.
    address internal constant ROOT = 0xB458D6a3a77919449d03e7A6903C26827c1eC43f;
    address internal constant ETH_REGISTRY = 0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4;

    G2ReaderProbe internal probe;

    function setUp() public {
        vm.createSelectFork("sepolia");
        console.log("G2F fork block", block.number);
        console.log("G2F fork chainid", block.chainid);
        probe = new G2ReaderProbe(); // exists only in the local fork
    }

    function test_G2F_chainAndRootRegistryWiring() public view {
        assertEq(block.chainid, 11155111, "Sepolia");
        assertGt(ROOT.code.length, 0, "RootRegistry has code");
        (bool ok, bytes memory ret) = ROOT.staticcall(abi.encodeWithSignature("getSubregistry(string)", "eth"));
        assertTrue(ok);
        assertEq(abi.decode(ret, (address)), ETH_REGISTRY, "root.getSubregistry(eth) == ETHRegistry");
    }

    /// @notice Two-level walk (root -> eth -> getResolver("crymeow")) plus resolve(): the spike reader returns the
    ///         same text a direct read returns. Value observed in docs/evidence/g2/cast-crymeow-reads.txt.
    function test_G2F_twoLevelReadThroughSpikeReader() public view {
        string[] memory l = G2Ref.labels2("crymeow", "eth");
        (bool ok, string memory text) =
            probe.readText(ROOT, l, G2Ref.dnsEncode(l), G2Ref.namehash(l), "com.twitter");
        console.log("G2F crymeow.eth com.twitter =", text);
        assertTrue(ok, "live two-level read ok");
        assertEq(text, "hhhhhh", "live value (third-party record; may change if its owner edits it)");
    }

    /// @notice Three-level walk (root -> eth -> mysteryshopper-x402 subregistry -> getResolver("auditor")).
    ///         Closes the "subname walk" gap from m2-assessment §6 for a THIRD-PARTY name. Value observed in
    ///         docs/evidence/g2/cast-three-level-walk.txt.
    function test_G2F_threeLevelReadThroughSpikeReader() public view {
        string[] memory l = G2Ref.labels3("auditor", "mysteryshopper-x402", "eth");
        (bool okR, address res) = probe.findResolver(ROOT, l);
        assertTrue(okR, "three-level walk found a resolver");
        console.log("G2F auditor.mysteryshopper-x402.eth resolver", res);
        (bool ok, string memory text) =
            probe.readText(ROOT, l, G2Ref.dnsEncode(l), G2Ref.namehash(l), "agentmarket.role");
        console.log("G2F auditor.mysteryshopper-x402.eth agentmarket.role =", text);
        assertTrue(ok, "live three-level read ok");
        assertEq(text, "auditor", "live value (third-party record)");
    }

    /// @notice On a live name with no `breakwater.manifest`, the manifest read is fail-frozen (ok = false, zeros),
    ///         and readText reports "unset" as ok + empty (distinct from unreadable).
    function test_G2F_missingManifestIsFailFrozenLive() public view {
        string[] memory l = G2Ref.labels2("crymeow", "eth");
        bytes memory dns = G2Ref.dnsEncode(l);
        bytes32 n = G2Ref.namehash(l);
        (bool ok, bytes32 s, bytes32 t, bytes32 p) = probe.read(ROOT, l, dns, n);
        assertFalse(ok);
        assertEq(s | t | p, bytes32(0));
        (bool okText, string memory text) = probe.readText(ROOT, l, dns, n, G2Ref.MANIFEST_KEY);
        assertTrue(okText);
        assertEq(bytes(text).length, 0, "unset key -> empty string");
    }

    /// @notice A label that is not registered: the walk fails closed (resolver 0 -> ok = false).
    function test_G2F_unregisteredNameIsNotOkLive() public view {
        string[] memory l = G2Ref.labels2("breakwater-m2-unregistered-label-zz9", "eth");
        (bool ok,) = probe.findResolver(ROOT, l);
        assertFalse(ok);
        (bool okRead,,,) = probe.read(ROOT, l, G2Ref.dnsEncode(l), G2Ref.namehash(l));
        assertFalse(okRead);
    }

    /// @notice FACT CHECK (not a design assumption): the live resolver answers by DNS name and ignores the node
    ///         inside `text(node,key)`. A wrong node returns the same text. Consequence: the binding the hook can
    ///         rely on is the DNS name, not the node argument.
    function test_G2F_liveResolverIgnoresNodeInsideData() public view {
        string[] memory l = G2Ref.labels2("crymeow", "eth");
        bytes memory dns = G2Ref.dnsEncode(l);
        (bool ok1, string memory a) = probe.readText(ROOT, l, dns, G2Ref.namehash(l), "com.twitter");
        (bool ok2, string memory b) = probe.readText(ROOT, l, dns, bytes32(0), "com.twitter");
        assertTrue(ok1 && ok2);
        assertEq(a, b, "node inside data is ignored by the live resolver");
    }

    /// @notice Cold gas of the real resolver's resolve() under the ENS_GAS cap (the number G2 must check against
    ///         the 120k design value), and of each registry hop.
    function test_G2F_coldGasOfLiveCallsAgainstEnsGas() public {
        string[] memory l = G2Ref.labels3("auditor", "mysteryshopper-x402", "eth");
        (, address res) = probe.findResolver(ROOT, l);
        address sub = 0xB6B2eAAa705c7FF9D1A5dA53eeEb601e27a03D00;

        uint256 gRoot = _cold(ROOT, abi.encodeWithSignature("getSubregistry(string)", "eth"));
        uint256 gEth = _cold(ETH_REGISTRY, abi.encodeWithSignature("getSubregistry(string)", "mysteryshopper-x402"));
        uint256 gSub = _cold(sub, abi.encodeWithSignature("getResolver(string)", "auditor"));
        uint256 gRes = _cold(
            res,
            abi.encodeWithSignature(
                "resolve(bytes,bytes)",
                G2Ref.dnsEncode(l),
                abi.encodeWithSignature("text(bytes32,string)", G2Ref.namehash(l), "agentmarket.role")
            )
        );
        console.log("G2F cold gas root.getSubregistry(eth)", gRoot);
        console.log("G2F cold gas eth.getSubregistry(label)", gEth);
        console.log("G2F cold gas sub.getResolver(label)", gSub);
        console.log("G2F cold gas resolver.resolve(text)", gRes);
        console.log("G2F cold gas, 3-level walk + resolve, sum", gRoot + gEth + gSub + gRes);
        assertLt(gRes, 120_000, "live resolve() fits ENS_GAS");
        assertLt(gRoot, 120_000);
        assertLt(gEth, 120_000);
        assertLt(gSub, 120_000);
    }

    function _cold(address target, bytes memory cd) internal returns (uint256 used) {
        vm.cool(target);
        bool ok;
        (ok,, used) = probe.measureTryRead(target, cd, 120_000, 1024);
        assertTrue(ok, "live call ok under the cap");
    }
}
