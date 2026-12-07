// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Xnor} from "../src/Xnor.sol";
import {ITapeFactory} from "../src/interfaces/ITapeOut.sol";
import {MockCPU, MockFactory, Refuser} from "./mocks/MockTapeOut.sol";

contract XnorTest is Test {
    Xnor internal xnor;
    MockFactory internal factory;
    MockCPU internal cpu;
    MockCPU internal fakeCpu; // not listed by the factory

    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice"); // designer
    address internal bob = makeAddr("bob"); // designer
    address internal carol = makeAddr("carol"); // checker
    address internal sponsor = makeAddr("sponsor");

    uint256 internal constant MIN_DEPOSIT = 0.0002 ether;
    // Majority of three: row r has a = bit 0, b = bit 1, c = bit 2.
    bytes internal constant MAJ_TABLE = hex"0000000100010101";

    function setUp() public {
        factory = new MockFactory();
        cpu = new MockCPU();
        fakeCpu = new MockCPU();
        factory.add(address(cpu));
        xnor = new Xnor(ITapeFactory(address(factory)), owner, treasury, 250, MIN_DEPOSIT);
        for (uint256 i; i < 6; ++i) {
            address who = [alice, bob, carol, sponsor, owner, treasury][i];
            vm.deal(who, 10 ether);
        }
    }

    // ───────────── netlist helpers (TAP-02 NAND records) ─────────────

    function _nand(uint256 a, uint256 b) internal pure returns (bytes memory) {
        // forge-lint: disable-next-line(unsafe-typecast)
        return abi.encodePacked(uint8(0), uint24(a), uint24(b));
    }

    /// 6 NANDs: inputs 2,3,4 → output signal 10.
    function _majority() internal pure returns (bytes memory) {
        return bytes.concat(_nand(2, 3), _nand(2, 4), _nand(3, 4), _nand(5, 6), _nand(8, 8), _nand(9, 7));
    }

    /// 2 NANDs computing a AND b: wrong for majority on rows 5 and 6 only.
    function _aAndB() internal pure returns (bytes memory) {
        return bytes.concat(_nand(2, 3), _nand(5, 5));
    }

    /// 7 NANDs: majority with a redundant double inversion; correct but bigger.
    function _majorityBig() internal pure returns (bytes memory) {
        return bytes.concat(
            _nand(2, 3), _nand(2, 4), _nand(3, 4), _nand(5, 6), _nand(8, 8), _nand(9, 9), _nand(10, 10), _nand(11, 7)
        );
    }

    function _tape(address who, bytes memory n, uint32 nIn, uint32 nOut) internal returns (uint256 id) {
        vm.prank(who);
        id = cpu.tapeout{value: 0.0013 ether}(n, nIn, nOut);
    }

    function _postMajority() internal returns (uint256) {
        vm.prank(sponsor);
        return xnor.postSpec("Majority of three", "in a, b, c\nout yes = maj", 3, 1, MAJ_TABLE);
    }

    /// Sets prevrandao so that the random row picked for `salt` is not one of the rows in `avoid` (bit mask).
    function _steerRandom(uint256 salt, uint256 nIn, uint256 avoid) internal {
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

    /// Sets prevrandao so that the random row picked for `salt` IS one of the rows in `want`.
    function _forceRandom(uint256 salt, uint256 nIn, uint256 want) internal {
        _steerRandom(salt, nIn, ~want);
    }

    function _claim(address who, uint256 specId, uint256 id) internal returns (uint256) {
        vm.prank(who);
        return xnor.claim{value: MIN_DEPOSIT}(specId, address(cpu), id);
    }

    // ───────────── specs ─────────────

    function test_PostSpec_StoresAnswerSheet() public {
        uint256 specId = _postMajority();
        assertEq(specId, 1);
        Xnor.Spec memory s = xnor.getSpec(specId);
        assertEq(s.nIn, 3);
        assertEq(s.nOut, 1);
        assertEq(s.author, sponsor);
        assertEq(s.name, "Majority of three");
        assertEq(s.tableHash, keccak256(MAJ_TABLE));
        assertEq(xnor.tableOf(specId), MAJ_TABLE);
        assertEq(xnor.rowOf(specId, 0), hex"00");
        assertEq(xnor.rowOf(specId, 5), hex"01");
        assertEq(xnor.rowOf(specId, 7), hex"01");
        vm.expectRevert(Xnor.BadRow.selector);
        xnor.rowOf(specId, 8);
        assertEq(s.blockNumber, block.number);
        assertEq(xnor.sourceOf(specId), "in a, b, c\nout yes = maj");
        vm.expectRevert(Xnor.NoSpec.selector);
        xnor.sourceOf(9);
    }

    function test_PostSpec_EmptySourceStoresNothing() public {
        uint256 specId = xnor.postSpec("Majority, no source", "", 3, 1, MAJ_TABLE);
        assertEq(xnor.getSpec(specId).source, address(0));
        assertEq(xnor.sourceOf(specId), "");
    }

    function test_PostSpec_RefusesDuplicates() public {
        _postMajority();
        vm.expectRevert(abi.encodeWithSelector(Xnor.SpecExists.selector, 1));
        xnor.postSpec("Same sheet, new name", "", 3, 1, MAJ_TABLE);
    }

    function test_PostSpec_ChecksShape() public {
        vm.expectRevert(Xnor.BadPins.selector);
        xnor.postSpec("x", "", 0, 1, hex"00");
        vm.expectRevert(Xnor.BadPins.selector);
        xnor.postSpec("x", "", 13, 1, hex"00");
        vm.expectRevert(Xnor.BadPins.selector);
        xnor.postSpec("x", "", 1, 33, hex"00");
        vm.expectRevert(Xnor.BadName.selector);
        xnor.postSpec("", "", 1, 1, hex"0001");
        vm.expectRevert(Xnor.BadTable.selector);
        xnor.postSpec("x", "", 3, 1, hex"00000001000101"); // 7 rows, needs 8
        // padding bits above nOut must be zero
        vm.expectRevert(Xnor.BadTable.selector);
        xnor.postSpec("x", "", 1, 1, hex"0003");
        // 9 outputs: 2 bytes per row, the second byte may only use bit 0
        vm.expectRevert(Xnor.BadTable.selector);
        xnor.postSpec("x", "", 1, 9, hex"ffffff03");
        uint256 id = xnor.postSpec("nine wide", "", 1, 9, hex"ff010001");
        assertEq(xnor.rowOf(id, 1), hex"0001");
    }

    function test_PostSpec_TwelveInputs() public {
        bytes memory table = new bytes(4096);
        for (uint256 r; r < 4096; ++r) {
            // forge-lint: disable-next-line(unsafe-typecast)
            table[r] = bytes1(uint8(r % 2));
        }
        uint256 id = xnor.postSpec("Is odd", "", 12, 1, table);
        assertEq(xnor.rowOf(id, 4095), hex"01");
        assertEq(xnor.rowOf(id, 4094), hex"00");
    }

    // ───────────── claims ─────────────

    function test_Claim_Works() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(alice, _majority(), 3, 1);
        uint256 claimId = _claim(alice, specId, id);
        Xnor.Claim memory c = xnor.getClaim(claimId);
        assertEq(c.claimant, alice);
        assertEq(c.cpu, address(cpu));
        assertEq(c.circuitId, id);
        assertEq(c.gates, 6);
        assertEq(c.deposit, MIN_DEPOSIT);
        assertEq(uint8(c.status), uint8(Xnor.Status.Active));
        assertEq(c.checks, 1);
        (bool ok, uint256 cid) = xnor.matches(specId, address(cpu), id);
        assertTrue(ok);
        assertEq(cid, claimId);
        assertEq(xnor.activeClaimsOf(specId).length, 1);
        assertEq(address(xnor).balance, MIN_DEPOSIT);
    }

    function test_Claim_Guards() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(alice, _majority(), 3, 1);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Xnor.DepositTooLow.selector, MIN_DEPOSIT));
        xnor.claim{value: MIN_DEPOSIT - 1}(specId, address(cpu), id);

        vm.prank(bob);
        vm.expectRevert(Xnor.NotCircuitOwner.selector);
        xnor.claim{value: MIN_DEPOSIT}(specId, address(cpu), id);

        vm.prank(alice);
        vm.expectRevert(Xnor.NoSpec.selector);
        xnor.claim{value: MIN_DEPOSIT}(99, address(cpu), id);

        // a look-alike processor the factory does not list
        vm.prank(alice);
        uint256 fakeId = fakeCpu.tapeout{value: 0.0013 ether}(_majority(), 3, 1);
        vm.prank(alice);
        vm.expectRevert(Xnor.NotTapeOutProcessor.selector);
        xnor.claim{value: MIN_DEPOSIT}(specId, address(fakeCpu), fakeId);

        // wrong pin counts
        uint256 two = _tape(alice, _nand(2, 3), 2, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Xnor.PinMismatch.selector, uint32(2), uint32(1)));
        xnor.claim{value: MIN_DEPOSIT}(specId, address(cpu), two);

        // circuits with state cannot be evaluated in one beat
        uint256 stateful = _tape(alice, _majority(), 3, 1);
        cpu.setState(stateful, 1);
        vm.prank(alice);
        vm.expectRevert(Xnor.HasState.selector);
        xnor.claim{value: MIN_DEPOSIT}(specId, address(cpu), stateful);

        _claim(alice, specId, id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Xnor.AlreadyClaimed.selector, 1));
        xnor.claim{value: MIN_DEPOSIT}(specId, address(cpu), id);
    }

    function test_Claim_RandomRowMustMatch() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(alice, _aAndB(), 3, 1);
        _forceRandom(1, 3, (1 << 5) | (1 << 6));
        vm.prank(alice);
        vm.expectRevert(); // RowDiffers(5 or 6)
        xnor.claim{value: MIN_DEPOSIT}(specId, address(cpu), id);
    }

    function test_Claim_GasHogCannotBeClaimed() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(alice, _majority(), 3, 1);
        cpu.setHog(id, true);
        vm.prank(alice);
        vm.expectRevert();
        xnor.claim{value: MIN_DEPOSIT, gas: 20_000_000}(specId, address(cpu), id);
    }

    /// There is no cap on standing claims: filling a spec with big correct circuits cannot keep a smaller one out.
    function test_Claim_NoCapKeepsSmallerCircuitsIn() public {
        uint256 specId = _postMajority();
        for (uint256 i; i < 70; ++i) {
            _claim(alice, specId, _tape(alice, _majorityBig(), 3, 1)); // 8 gates each, more than the old cap of 64
        }
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        uint256 small = _claim(bob, specId, _tape(bob, _majority(), 3, 1)); // 6 gates, made after all of them
        assertEq(xnor.activeClaimsOf(specId).length, 71);
        assertEq(xnor.leaderOf(bountyId), small);
    }

    // ───────────── checking ─────────────

    function test_Check_MatchingRowCounts() public {
        uint256 specId = _postMajority();
        uint256 claimId = _claim(alice, specId, _tape(alice, _majority(), 3, 1));
        for (uint256 row; row < 8; ++row) {
            vm.prank(carol);
            assertTrue(xnor.check(claimId, row, address(0)));
        }
        assertEq(xnor.getClaim(claimId).checks, 9);
        vm.expectRevert(Xnor.BadRow.selector);
        xnor.check(claimId, 8, address(0));
    }

    function test_Check_WrongRowBreaksClaimAndPaysChecker() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(bob, _aAndB(), 3, 1);
        _steerRandom(1, 3, (1 << 5) | (1 << 6));
        uint256 claimId = _claim(bob, specId, id);

        uint256 before = carol.balance;
        vm.prank(carol);
        vm.expectEmit(true, true, false, true, address(xnor));
        emit Xnor.ClaimBroken(claimId, carol, carol, 5, hex"01", hex"00", MIN_DEPOSIT);
        assertFalse(xnor.check(claimId, 5, address(0)));
        assertEq(carol.balance, before + MIN_DEPOSIT);
        Xnor.Claim memory c = xnor.getClaim(claimId);
        assertEq(uint8(c.status), uint8(Xnor.Status.Broken));
        assertEq(c.deposit, 0);
        assertEq(c.brokenRow, 5);
        assertEq(c.closedBlock, block.number);
        assertEq(xnor.activeClaimsOf(specId).length, 0);
        assertEq(xnor.claimsBroken(), 1);
        assertEq(xnor.paidToCheckers(), MIN_DEPOSIT);
        assertEq(xnor.rowsChecked(), 2, "the claim's spot check and this check");
        (bool ok,) = xnor.matches(specId, address(cpu), id);
        assertFalse(ok);

        vm.expectRevert(Xnor.NotActive.selector);
        xnor.check(claimId, 6, address(0));
    }

    function test_Check_PaysChosenBeneficiary() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(bob, _aAndB(), 3, 1);
        _steerRandom(1, 3, (1 << 5) | (1 << 6));
        uint256 claimId = _claim(bob, specId, id);
        uint256 before = treasury.balance;
        vm.prank(carol);
        xnor.check(claimId, 6, treasury);
        assertEq(treasury.balance, before + MIN_DEPOSIT);
    }

    function test_Check_StarvedCallerCannotBreakCorrectClaim() public {
        uint256 specId = _postMajority();
        uint256 claimId = _claim(alice, specId, _tape(alice, _majority(), 3, 1));
        vm.prank(carol);
        vm.expectRevert(Xnor.NotEnoughGas.selector);
        xnor.check{gas: 2_000_000}(claimId, 3, address(0));
        assertEq(uint8(xnor.getClaim(claimId).status), uint8(Xnor.Status.Active));
    }

    function test_Check_RevertingOrMalformedCircuitFailsClosed() public {
        uint256 specId = _postMajority();
        uint256 id1 = _tape(alice, _majority(), 3, 1);
        uint256 id2 = _tape(alice, _majorityBig(), 3, 1);
        uint256 c1 = _claim(alice, specId, id1);
        uint256 c2 = _claim(alice, specId, id2);
        cpu.setReverts(id1, true);
        cpu.setMalformed(id2, true);
        vm.startPrank(carol);
        assertFalse(xnor.check(c1, 0, address(0)));
        assertFalse(xnor.check(c2, 0, address(0)));
        vm.stopPrank();
        assertEq(uint8(xnor.getClaim(c1).status), uint8(Xnor.Status.Broken));
        assertEq(uint8(xnor.getClaim(c2).status), uint8(Xnor.Status.Broken));
    }

    // ───────────── deposits ─────────────

    function test_WithdrawDeposit_AfterLock() public {
        uint256 specId = _postMajority();
        uint256 claimId = _claim(alice, specId, _tape(alice, _majority(), 3, 1));

        vm.prank(bob);
        vm.expectRevert(Xnor.NotClaimant.selector);
        xnor.withdrawDeposit(claimId);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Xnor.Locked.selector, block.timestamp + 3 days));
        xnor.withdrawDeposit(claimId);

        vm.warp(block.timestamp + 3 days);
        uint256 before = alice.balance;
        vm.prank(alice);
        xnor.withdrawDeposit(claimId);
        assertEq(alice.balance, before + MIN_DEPOSIT);
        assertEq(uint8(xnor.getClaim(claimId).status), uint8(Xnor.Status.Withdrawn));
        assertEq(xnor.activeClaimsOf(specId).length, 0);

        vm.prank(alice);
        vm.expectRevert(Xnor.NotActive.selector);
        xnor.withdrawDeposit(claimId);
    }

    // ───────────── bounties ─────────────

    function _fund(uint256 specId, uint256 amount, uint256 inSeconds) internal returns (uint256) {
        vm.prank(sponsor);
        // forge-lint: disable-next-line(unsafe-typecast)
        return xnor.fundBounty{value: amount}(specId, uint40(block.timestamp + inSeconds));
    }

    function test_FundBounty_TakesFee() public {
        uint256 specId = _postMajority();
        uint256 before = treasury.balance;
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        Xnor.Bounty memory b = xnor.getBounty(bountyId);
        assertEq(b.reward, 0.975 ether);
        assertEq(treasury.balance, before + 0.025 ether);
        assertEq(xnor.bountiesOf(specId).length, 1);

        vm.prank(sponsor);
        vm.expectRevert(Xnor.BadDeadline.selector);
        xnor.fundBounty{value: 1 ether}(specId, uint40(block.timestamp + 10 minutes));
        vm.prank(sponsor);
        vm.expectRevert(Xnor.BadDeadline.selector);
        xnor.fundBounty{value: 1 ether}(specId, uint40(block.timestamp + 91 days));
        vm.prank(sponsor);
        vm.expectRevert(Xnor.NoSpec.selector);
        xnor.fundBounty{value: 1 ether}(7, uint40(block.timestamp + 2 days));
        vm.prank(sponsor);
        vm.expectRevert(Xnor.NoReward.selector);
        xnor.fundBounty{value: 0}(specId, uint40(block.timestamp + 2 days));
    }

    function test_Settle_SmallestStandingClaimWins() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);

        uint256 big = _claim(alice, specId, _tape(alice, _majorityBig(), 3, 1)); // 8 gates
        uint256 small = _claim(bob, specId, _tape(bob, _majority(), 3, 1)); // 6 gates
        assertEq(xnor.leaderOf(bountyId), small);

        vm.expectRevert(abi.encodeWithSelector(Xnor.CatchWindowOpen.selector, block.timestamp + 3 days));
        xnor.settle(bountyId);

        vm.warp(block.timestamp + 3 days);
        uint256 before = bob.balance;
        assertEq(xnor.settle(bountyId), small);
        assertEq(bob.balance, before + 0.975 ether);
        assertEq(xnor.getBounty(bountyId).winner, small);
        assertTrue(xnor.getBounty(bountyId).settled);
        assertEq(xnor.getBounty(bountyId).settledBlock, block.number);
        assertEq(xnor.paidToWinners(), 0.975 ether);
        vm.expectRevert(Xnor.Settled.selector);
        xnor.settle(bountyId);
        assertTrue(big != small);
    }

    function test_Settle_CaughtCheaterLosesToCorrectClaim() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        uint256 good = _claim(alice, specId, _tape(alice, _majority(), 3, 1)); // 6 gates
        _steerRandom(2, 3, (1 << 5) | (1 << 6));
        uint256 cheat = _claim(bob, specId, _tape(bob, _aAndB(), 3, 1)); // 2 gates, wrong
        assertEq(xnor.leaderOf(bountyId), cheat);

        vm.prank(carol);
        xnor.check(cheat, 6, address(0));
        assertEq(xnor.leaderOf(bountyId), good);

        vm.warp(block.timestamp + 3 days);
        assertEq(xnor.settle(bountyId), good);
    }

    function test_Settle_SpotCheckBreaksUncaughtCheater() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        uint256 good = _claim(alice, specId, _tape(alice, _majority(), 3, 1));
        _steerRandom(2, 3, (1 << 5) | (1 << 6));
        uint256 cheat = _claim(bob, specId, _tape(bob, _aAndB(), 3, 1));

        vm.warp(block.timestamp + 3 days);
        // make settle's spot check on the cheater land on a wrong row
        _forceRandom(bountyId ^ (cheat << 128), 3, (1 << 5) | (1 << 6));
        uint256 before = carol.balance;
        vm.prank(carol);
        assertEq(xnor.settle(bountyId), good);
        assertEq(carol.balance, before + MIN_DEPOSIT); // the settler keeps the cheater's deposit
        assertEq(uint8(xnor.getClaim(cheat).status), uint8(Xnor.Status.Broken));
    }

    function test_Settle_TieGoesToEarliest() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        uint256 first = _claim(alice, specId, _tape(alice, _majority(), 3, 1));
        _claim(bob, specId, _tape(bob, _majority(), 3, 1));
        vm.warp(block.timestamp + 3 days);
        assertEq(xnor.settle(bountyId), first);
    }

    function test_Settle_LateClaimsDoNotCount() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        uint256 early = _claim(alice, specId, _tape(alice, _majorityBig(), 3, 1));
        vm.warp(block.timestamp + 2 days + 1);
        _claim(bob, specId, _tape(bob, _majority(), 3, 1)); // smaller, but after the deadline
        vm.warp(block.timestamp + 1 days);
        assertEq(xnor.settle(bountyId), early);
    }

    /// Settling reads every standing claim once; this measures what each one costs, with cold storage as on chain.
    function test_Settle_ManyClaimsStillSettle() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        uint256 n = 300;
        for (uint256 i; i < n; ++i) {
            _claim(alice, specId, _tape(alice, _majorityBig(), 3, 1));
        }
        uint256 small = _claim(bob, specId, _tape(bob, _majority(), 3, 1));
        vm.warp(block.timestamp + 3 days);
        vm.cool(address(xnor));
        uint256 g = gasleft();
        assertEq(xnor.settle(bountyId), small);
        uint256 used = g - gasleft();
        emit log_named_uint("settle gas, 301 standing claims", used);
        emit log_named_uint("per standing claim", used / (n + 1));
        // About 5,000 gas per standing claim: one 210M-gas X Layer block fits a settle over about 40,000.
        assertLt(used / (n + 1), 6_000);
    }

    function test_Settle_NoClaimRefundsSponsor() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 2 days);
        vm.warp(block.timestamp + 3 days);
        uint256 before = sponsor.balance;
        assertEq(xnor.settle(bountyId), 0);
        assertEq(sponsor.balance, before + 0.975 ether);
    }

    function test_Settle_WithdrawnClaimDoesNotWin() public {
        uint256 specId = _postMajority();
        uint256 bountyId = _fund(specId, 1 ether, 10 days);
        uint256 small = _claim(bob, specId, _tape(bob, _majority(), 3, 1));
        uint256 big = _claim(alice, specId, _tape(alice, _majorityBig(), 3, 1));
        vm.warp(block.timestamp + 3 days);
        vm.prank(bob);
        xnor.withdrawDeposit(small);
        vm.warp(block.timestamp + 8 days);
        assertEq(xnor.settle(bountyId), big);
    }

    // ───────────── payouts ─────────────

    function test_RefusingWalletIsCredited() public {
        Refuser r = new Refuser();
        vm.deal(address(r), 1 ether);
        uint256 specId = _postMajority();
        uint256 id = _tape(bob, _aAndB(), 3, 1);
        _steerRandom(1, 3, (1 << 5) | (1 << 6));
        uint256 claimId = _claim(bob, specId, id);
        // the checker names a wallet that refuses OKB: it is credited, not lost
        vm.prank(carol);
        xnor.check(claimId, 5, address(r));
        assertEq(xnor.owed(address(r)), MIN_DEPOSIT);
        vm.expectRevert(Xnor.NothingOwed.selector);
        vm.prank(carol);
        xnor.withdrawOwed();
    }

    function test_OwedCanBePulled() public {
        uint256 specId = _postMajority();
        uint256 id = _tape(bob, _aAndB(), 3, 1);
        _steerRandom(1, 3, (1 << 5) | (1 << 6));
        uint256 claimId = _claim(bob, specId, id);
        // carol's wallet refuses pushes while she checks, then accepts pulls
        RefuseOnce w = new RefuseOnce();
        vm.prank(carol);
        xnor.check(claimId, 5, address(w));
        assertEq(xnor.owed(address(w)), MIN_DEPOSIT);
        w.open();
        w.pull(xnor);
        assertEq(address(w).balance, MIN_DEPOSIT);
        assertEq(xnor.owed(address(w)), 0);
    }

    // ───────────── owner ─────────────

    function test_OwnerControlsAreBounded() public {
        vm.expectRevert();
        xnor.setFee(100);
        vm.startPrank(owner);
        vm.expectRevert(Xnor.FeeTooHigh.selector);
        xnor.setFee(1001);
        xnor.setFee(1000);
        assertEq(xnor.feeBps(), 1000);
        vm.expectRevert(Xnor.ZeroAddress.selector);
        xnor.setTreasury(address(0));
        xnor.setTreasury(carol);
        vm.expectRevert(Xnor.TooMuch.selector);
        xnor.setMinDeposit(11 ether);
        xnor.setMinDeposit(0.001 ether);
        // ownership moves in two steps
        xnor.transferOwnership(alice);
        vm.stopPrank();
        assertEq(xnor.owner(), owner);
        vm.prank(alice);
        xnor.acceptOwnership();
        assertEq(xnor.owner(), alice);
    }

    // ───────────── packing ─────────────

    function testFuzz_PackRowIsLittleEndianBits(uint256 nIn, uint256 row) public view {
        nIn = bound(nIn, 1, 12);
        // forge-lint: disable-next-line(incorrect-shift)
        row = bound(row, 0, (1 << nIn) - 1);
        bytes memory p = xnor.packRow(nIn, row);
        assertEq(p.length, (nIn + 7) / 8);
        for (uint256 i; i < nIn; ++i) {
            uint256 bit = (uint8(p[i >> 3]) >> (i & 7)) & 1;
            assertEq(bit, (row >> i) & 1);
        }
    }

    function testFuzz_CorrectCircuitHoldsOnEveryRow(uint256 row) public {
        row = bound(row, 0, 7);
        uint256 specId = _postMajority();
        uint256 claimId = _claim(alice, specId, _tape(alice, _majority(), 3, 1));
        assertTrue(xnor.check(claimId, row, address(0)));
    }
}

contract RefuseOnce {
    bool internal _open;

    function open() external {
        _open = true;
    }

    function pull(Xnor x) external {
        x.withdrawOwed();
    }

    receive() external payable {
        require(_open, "closed");
    }
}
