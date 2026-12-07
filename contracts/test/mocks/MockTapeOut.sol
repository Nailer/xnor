// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ITapeCircuits, ITapeFactory} from "../../src/interfaces/ITapeOut.sol";

/// @dev A processor factory that lists whatever the test adds.
contract MockFactory is ITapeFactory {
    mapping(address => bool) public isCPU;
    address[] internal _cpus;

    function add(address cpu) external {
        isCPU[cpu] = true;
        _cpus.push(cpu);
    }

    function cpuAt(uint256 i) external view returns (address) {
        return _cpus[i];
    }

    function cpuCount() external view returns (uint256) {
        return _cpus.length;
    }
}

/// @dev A TapeOut processor that stores NAND-only netlists and evaluates them exactly as TAP-02 §4 says.
/// Test switches make a circuit stateful, gas-hungry, or return malformed data.
contract MockCPU is ITapeCircuits {
    uint256 public constant TAPEOUT_FEE = 0.0013 ether;

    struct Circuit {
        bytes netlist;
        uint32 nIn;
        uint32 nOut;
        uint32 nState;
        address owner;
        bool hog;
        bool malformed;
        bool reverts;
    }

    mapping(uint256 => Circuit) internal _c;
    uint256 internal _newest;

    function tapeout(bytes calldata netlistBytes, uint32 nIn, uint32 nOut) external payable returns (uint256 id) {
        require(msg.value == TAPEOUT_FEE, "tapeout fee");
        require(netlistBytes.length % 7 == 0 && netlistBytes.length / 7 >= nOut, "bad netlist");
        id = ++_newest;
        _c[id] = Circuit(netlistBytes, nIn, nOut, 0, msg.sender, false, false, false);
    }

    function setState(uint256 id, uint32 nState) external {
        _c[id].nState = nState;
    }

    function setHog(uint256 id, bool on) external {
        _c[id].hog = on;
    }

    function setMalformed(uint256 id, bool on) external {
        _c[id].malformed = on;
    }

    function setReverts(uint256 id, bool on) external {
        _c[id].reverts = on;
    }

    function transferFrom(address from, address to, uint256 id) external {
        require(_c[id].owner == from && msg.sender == from, "not owner");
        _c[id].owner = to;
    }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        Circuit storage c = _c[id];
        require(c.owner != address(0), "no circuit");
        return (c.nIn, c.nOut, c.nState, uint32(c.netlist.length / 7));
    }

    function netlist(uint256 id) external view returns (bytes memory) {
        return _c[id].netlist;
    }

    function ownerOf(uint256 id) external view returns (address) {
        return _c[id].owner;
    }

    function nextId() external view returns (uint256) {
        return _newest;
    }

    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory out) {
        Circuit storage c = _c[id];
        require(c.owner != address(0), "no circuit");
        require(c.nState == 0, "has latch: use step");
        require(!c.reverts, "boom");
        if (c.hog) {
            uint256 x;
            while (gasleft() > 0) {
                x++;
            }
        }
        if (c.malformed) {
            assembly {
                mstore(0, 1)
                return(0, 1)
            }
        }
        bytes memory n = c.netlist;
        uint256 gates = n.length / 7;
        uint256 total = 2 + c.nIn + gates;
        uint8[] memory s = new uint8[](total);
        s[1] = 1;
        for (uint256 i; i < c.nIn; ++i) {
            uint256 byteIndex = i >> 3;
            s[2 + i] = byteIndex < inputs.length ? (uint8(inputs[byteIndex]) >> (i & 7)) & 1 : 0;
        }
        for (uint256 g; g < gates; ++g) {
            uint256 p = g * 7 + 1;
            uint256 a = (uint256(uint8(n[p])) << 16) | (uint256(uint8(n[p + 1])) << 8) | uint8(n[p + 2]);
            uint256 b = (uint256(uint8(n[p + 3])) << 16) | (uint256(uint8(n[p + 4])) << 8) | uint8(n[p + 5]);
            s[2 + c.nIn + g] = 1 - (s[a] & s[b]);
        }
        out = new bytes((c.nOut + 7) / 8);
        for (uint256 o; o < c.nOut; ++o) {
            // forge-lint: disable-next-line(incorrect-shift)
            if (s[total - c.nOut + o] == 1) out[o >> 3] |= bytes1(uint8(1 << (o & 7)));
        }
    }
}

/// @dev A wallet that refuses OKB, to test the pull fallback.
contract Refuser {
    function call(address target, uint256 value, bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        require(ok, "inner call failed");
        return ret;
    }

    receive() external payable {
        revert("no thanks");
    }
}
