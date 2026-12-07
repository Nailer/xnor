// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {Xnor} from "../src/Xnor.sol";
import {XLayer} from "./XLayer.sol";

/// @notice Step 2: real demo data, so the live app shows real records on its first load.
///   - posts six specs, one for each of the Lab's examples (gas only);
///   - tapes out three circuits on TapeOut processor 0 (0.0013 OKB each): the 6-gate majority, the 14-gate adult
///     check, and a 5-gate majority that is wrong on row 6 on purpose (for judges to catch);
///   - claims the three circuits (0.0002 OKB deposit each) and funds two small bounties open for 30 days;
///   - then, only if the wallet still holds enough OKB, two more 5-gate majorities that are each wrong on another row,
///     claimed too, so more judges each have a wrong claim of their own to catch.
///   forge script script/Seed.s.sol --rpc-url xlayer --broadcast --slow
/// Safe to run again: every step first looks on chain for its own earlier result and skips what is done, so a run
/// that stopped halfway just carries on. The wrong claims go last: each one's on-chain spot check lands on its one
/// wrong row 1 time in 8 (RowDiffers). Then run the same command again.
/// Writes deployments/<name>.seed.json.
contract Seed is XLayer {
    /// @dev claim, check and settle need EVAL_GAS (6M) available at the check; the gas actually used is far lower.
    uint256 internal constant CLAIM_GAS = 7_500_000;
    /// @dev demo.json lists 6 specs and 5 circuits: majority-6, majority-cheat, adult-gate, then the two extra
    /// wrong majorities.
    uint256 internal constant SPECS = 6;
    uint256 internal constant CIRCUITS = 5;
    uint256 internal constant ALWAYS = 3;
    /// @dev Kept back for gas before an extra wrong claim is made.
    uint256 internal constant GAS_RESERVE = 0.0005 ether;

    struct Ctx {
        Xnor xnor;
        string json;
        address me;
        uint256[] hints; // circuit ids from an earlier run's seed file
        uint256 bounty;
    }

    struct Out {
        uint256[] circuits; // in demo.json order; 0 = not made
        uint256[] specs;
        uint256[] claims; // claims[i] is the claim on circuits[i]
        uint256[] bounties;
    }

    function run() external {
        string memory seedFile = string.concat("deployments/", _name(), ".seed.json");
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        Ctx memory c;
        c.xnor = Xnor(vm.parseJsonAddress(vm.readFile(_out()), ".xnor"));
        c.json = vm.readFile(DEMO);
        c.me = vm.addr(pk);
        c.hints = vm.exists(seedFile) ? vm.parseJsonUintArray(vm.readFile(seedFile), ".circuits") : new uint256[](0);
        c.bounty = vm.envOr("BOUNTY_WEI", uint256(0.0005 ether));
        require(
            vm.keyExistsJson(c.json, ".specs[5]") && !vm.keyExistsJson(c.json, ".specs[6]"),
            "demo.json: expected 6 specs"
        );
        require(
            vm.keyExistsJson(c.json, ".circuits[4]") && !vm.keyExistsJson(c.json, ".circuits[5]"),
            "demo.json: expected 5 circuits"
        );
        Out memory o = Out(new uint256[](CIRCUITS), new uint256[](SPECS), new uint256[](CIRCUITS), new uint256[](2));

        vm.startBroadcast(pk);
        _seed(c, o);
        vm.stopBroadcast();
        _write(o, seedFile);
    }

    function _seed(Ctx memory c, Out memory o) internal {
        for (uint256 i; i < ALWAYS; ++i) {
            o.circuits[i] = _circuit(c.json, i, c.me, c.hints);
        }
        for (uint256 i; i < SPECS; ++i) {
            o.specs[i] = _spec(c.xnor, c.json, i);
        }
        o.claims[0] = _claim(c.xnor, o.specs[0], o.circuits[0]);
        o.claims[2] = _claim(c.xnor, o.specs[1], o.circuits[2]);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint40 deadline = uint40(block.timestamp + 30 days);
        o.bounties[0] = _bounty(c.xnor, o.specs[0], c.me, c.bounty, deadline);
        o.bounties[1] = _bounty(c.xnor, o.specs[1], c.me, c.bounty, deadline);
        o.claims[1] = _claim(c.xnor, o.specs[0], o.circuits[1]);
        // The extra wrong claims, only with OKB to spare: a circuit already taped out is always claimed.
        uint256 each = CPU0.TAPEOUT_FEE() + c.xnor.minDeposit();
        for (uint256 i = ALWAYS; i < CIRCUITS; ++i) {
            uint256 id = _found(c.json, i, c.me, c.hints);
            if (id == 0) {
                if (c.me.balance < each + GAS_RESERVE) {
                    console2.log(
                        "Not enough OKB left for another wrong claim: skipped. A launch with 0.015 OKB makes all three."
                    );
                    break;
                }
                id = _circuit(c.json, i, c.me, c.hints);
            }
            o.circuits[i] = id;
            o.claims[i] = _claim(c.xnor, o.specs[0], id);
        }
    }

    function _write(Out memory o, string memory seedFile) internal {
        uint256 made = ALWAYS;
        while (made < CIRCUITS && o.circuits[made] != 0) {
            ++made;
        }
        string memory k = "seed";
        vm.serializeUint(k, "circuits", _take(o.circuits, made));
        vm.serializeUint(k, "specs", o.specs);
        vm.serializeUint(k, "claims", _take(o.claims, made));
        vm.writeJson(vm.serializeUint(k, "bounties", o.bounties), seedFile);
        for (uint256 i; i < made; ++i) {
            console2.log("circuit", o.circuits[i], "claim", o.claims[i]);
        }
        for (uint256 i; i < SPECS; ++i) {
            console2.log("spec", o.specs[i]);
        }
        console2.log("bounties", o.bounties[0], o.bounties[1]);
    }

    /// @dev Reuses a circuit this wallet already taped out with the same netlist, else tapes out a new one.
    function _circuit(string memory json, uint256 i, address me, uint256[] memory hints) internal returns (uint256) {
        uint256 found = _found(json, i, me, hints);
        if (found != 0) return found;
        // forge-lint: disable-next-line(unsafe-typecast)
        uint32 nIn = uint32(vm.parseJsonUint(json, _key("circuits", i, "nIn")));
        // forge-lint: disable-next-line(unsafe-typecast)
        uint32 nOut = uint32(vm.parseJsonUint(json, _key("circuits", i, "nOut")));
        return CPU0.tapeout{value: CPU0.TAPEOUT_FEE()}(vm.parseJsonBytes(json, _key("circuits", i, "ref")), nIn, nOut);
    }

    /// @dev This wallet's earlier tape-out of circuit `i`, or 0.
    function _found(string memory json, uint256 i, address me, uint256[] memory hints) internal view returns (uint256) {
        bytes32 h = keccak256(vm.parseJsonBytes(json, _key("circuits", i, "ref")));
        if (hints.length > i && _mine(hints[i], me, h)) return hints[i];
        if (hints.length != 0) {
            // A run stopped halfway, or another wallet taped out in between: look through recent circuits.
            uint256 top = CPU0.nextId();
            uint256 low = top > 400 ? top - 400 : 1;
            for (uint256 id = top; id >= low; --id) {
                if (_mine(id, me, h)) return id;
                if (id == low) break;
            }
        }
        return 0;
    }

    function _mine(uint256 id, address me, bytes32 h) internal view returns (bool) {
        if (id == 0) return false;
        try CPU0.ownerOf(id) returns (address owner) {
            return owner == me && keccak256(CPU0.netlist(id)) == h;
        } catch {
            return false;
        }
    }

    function _spec(Xnor xnor, string memory json, uint256 i) internal returns (uint256) {
        // forge-lint: disable-next-line(unsafe-typecast)
        uint8 nIn = uint8(vm.parseJsonUint(json, _key("specs", i, "nIn")));
        // forge-lint: disable-next-line(unsafe-typecast)
        uint8 nOut = uint8(vm.parseJsonUint(json, _key("specs", i, "nOut")));
        bytes memory table = vm.parseJsonBytes(json, _key("specs", i, "table"));
        uint256 existing = xnor.specIdOf(keccak256(abi.encode(nIn, nOut, keccak256(table))));
        if (existing != 0) return existing;
        return xnor.postSpec(
            vm.parseJsonString(json, _key("specs", i, "name")),
            vm.parseJsonString(json, _key("specs", i, "source")),
            nIn,
            nOut,
            table
        );
    }

    function _claim(Xnor xnor, uint256 specId, uint256 circuitId) internal returns (uint256) {
        uint256 existing = xnor.claimIdOf(keccak256(abi.encode(specId, address(CPU0), circuitId)));
        if (existing != 0) return existing;
        return xnor.claim{value: xnor.minDeposit(), gas: CLAIM_GAS}(specId, address(CPU0), circuitId);
    }

    function _bounty(Xnor xnor, uint256 specId, address me, uint256 amount, uint40 deadline)
        internal
        returns (uint256)
    {
        uint256[] memory ids = xnor.bountiesOf(specId);
        for (uint256 j; j < ids.length; ++j) {
            Xnor.Bounty memory b = xnor.getBounty(ids[j]);
            if (b.sponsor == me && !b.settled) return ids[j];
        }
        return xnor.fundBounty{value: amount}(specId, deadline);
    }

    function _take(uint256[] memory a, uint256 n) internal pure returns (uint256[] memory r) {
        r = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            r[i] = a[i];
        }
    }
}
