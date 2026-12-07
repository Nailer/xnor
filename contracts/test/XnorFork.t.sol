// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";
import {Xnor} from "../src/Xnor.sol";
import {ITapeCircuits, ITapeFactory} from "../src/interfaces/ITapeOut.sol";
import {MockCPU} from "./mocks/MockTapeOut.sol";

/// @notice End to end on a fork of X Layer mainnet: real TapeOut tape-outs on processor 0, real `eval` checks.
/// The circuits are the compiler's REF builds from web/src/lib/specs/demo.json (no transistor tokens needed).
///   forge test --match-contract XnorFork -vv
contract XnorForkTest is Test {
    ITapeFactory internal constant FACTORY = ITapeFactory(0x1f09DAeFA827f02CBb40967cc91b259763760761);
    ITapeCircuits internal constant CPU0 = ITapeCircuits(0x839bdD6fa7A66416A609A735e11DE5411B98574e);

    Xnor internal xnor;
    string internal json;
    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    function setUp() public {
        // XLAYER_RPC_URL picks another node when the default one cannot be reached from this network.
        vm.createSelectFork(vm.envOr("XLAYER_RPC_URL", string("xlayer")));
        json = vm.readFile("../web/src/lib/specs/demo.json");
        xnor = new Xnor(FACTORY, owner, treasury, 250, 0.0002 ether);
        vm.deal(alice, 1 ether);
        vm.deal(bob, 1 ether);
        vm.deal(carol, 1 ether);
    }

    function _key(string memory list, uint256 i, string memory field) internal pure returns (string memory) {
        return string.concat(".", list, "[", vm.toString(i), "].", field);
    }

    function _tape(address who, uint256 i) internal returns (uint256 id) {
        bytes memory netlist = vm.parseJsonBytes(json, _key("circuits", i, "ref"));
        uint256 nIn = vm.parseJsonUint(json, _key("circuits", i, "nIn"));
        uint256 nOut = vm.parseJsonUint(json, _key("circuits", i, "nOut"));
        uint256 fee = CPU0.TAPEOUT_FEE();
        vm.prank(who);
        // forge-lint: disable-next-line(unsafe-typecast)
        id = CPU0.tapeout{value: fee}(netlist, uint32(nIn), uint32(nOut));
        assertEq(CPU0.ownerOf(id), who);
    }

    function _post(uint256 i) internal returns (uint256) {
        // forge-lint: disable-next-line(unsafe-typecast)
        uint8 nIn = uint8(vm.parseJsonUint(json, _key("specs", i, "nIn")));
        // forge-lint: disable-next-line(unsafe-typecast)
        uint8 nOut = uint8(vm.parseJsonUint(json, _key("specs", i, "nOut")));
        return xnor.postSpec(
            vm.parseJsonString(json, _key("specs", i, "name")),
            vm.parseJsonString(json, _key("specs", i, "source")),
            nIn,
            nOut,
            vm.parseJsonBytes(json, _key("specs", i, "table"))
        );
    }

    /// Steers prevrandao so the claim's random row avoids the rows in `avoid`.
    function _steer(uint256 salt, uint256 nIn, uint256 avoid) internal {
        for (uint256 r = 1; r < 500; ++r) {
            // forge-lint: disable-next-line(incorrect-shift)
            uint256 row = uint256(keccak256(abi.encode(r, block.number, salt, address(xnor)))) % (1 << nIn);
            if ((avoid >> row) & 1 == 0) {
                vm.prevrandao(bytes32(r));
                return;
            }
        }
        revert("no randao found");
    }

    function test_Fork_TapeOutClaimCatchSettle() public {
        uint256 good = _tape(alice, 0); // majority-6
        uint256 cheat = _tape(bob, 1); // a and (b or c): wrong on row 6 only
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = CPU0.circuitInfo(good);
        assertEq(nIn, 3);
        assertEq(nOut, 1);
        assertEq(nState, 0);
        assertEq(gates, 6);

        uint256 specId = _post(0);
        vm.prank(carol);
        uint256 bountyId = xnor.fundBounty{value: 0.01 ether}(specId, uint40(block.timestamp + 2 days));

        vm.prank(alice);
        uint256 goodClaim = xnor.claim{value: 0.0002 ether}(specId, address(CPU0), good);
        _steer(2, 3, 1 << 6);
        vm.prank(bob);
        uint256 cheatClaim = xnor.claim{value: 0.0002 ether}(specId, address(CPU0), cheat);
        assertEq(xnor.leaderOf(bountyId), cheatClaim, "the 5-gate cheat leads until caught");

        for (uint256 row; row < 8; ++row) {
            uint256 g0 = gasleft();
            assertTrue(xnor.check(goodClaim, row, address(0)), "TapeOut eval agrees with the spec");
            if (row == 0) console2.log("gas for one on-chain row check (6 REF gates):", g0 - gasleft());
        }

        uint256 before = carol.balance;
        vm.prank(carol);
        assertFalse(xnor.check(cheatClaim, 6, address(0)));
        assertEq(carol.balance, before + 0.0002 ether, "the catcher keeps the deposit");
        assertEq(xnor.leaderOf(bountyId), goodClaim);

        vm.warp(block.timestamp + 3 days + 1);
        uint256 aliceBefore = alice.balance;
        assertEq(xnor.settle(bountyId), goodClaim);
        assertEq(alice.balance, aliceBefore + 0.00975 ether);
    }

    function test_Fork_AdultGateHoldsOnAll128Rows() public {
        uint256 id = _tape(alice, 2); // adult-gate
        uint256 specId = _post(1);
        vm.prank(alice);
        uint256 claimId = xnor.claim{value: 0.0002 ether}(specId, address(CPU0), id);
        for (uint256 row; row < 128; ++row) {
            assertTrue(xnor.check(claimId, row, address(0)));
        }
        assertEq(xnor.getClaim(claimId).checks, 129);
    }

    function test_Fork_LookAlikeProcessorIsRefused() public {
        MockCPU fake = new MockCPU();
        bytes memory majority = vm.parseJsonBytes(json, _key("circuits", 0, "nand"));
        vm.prank(alice);
        uint256 id = fake.tapeout{value: 0.0013 ether}(majority, 3, 1);
        uint256 specId = _post(0);
        vm.prank(alice);
        vm.expectRevert(Xnor.NotTapeOutProcessor.selector);
        xnor.claim{value: 0.0002 ether}(specId, address(fake), id);
    }
}
