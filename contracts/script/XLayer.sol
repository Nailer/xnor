// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {ITapeCircuits, ITapeFactory} from "../src/interfaces/ITapeOut.sol";

/// @notice TapeOut on X Layer mainnet (chainId 196), checked on chain on 2026-12-06.
abstract contract XLayer is Script {
    ITapeFactory internal constant FACTORY = ITapeFactory(0x1f09DAeFA827f02CBb40967cc91b259763760761);
    /// @dev Processor 0. Its circuit #105 is one NAND gate; the compiler builds circuits from REFs to it.
    ITapeCircuits internal constant CPU0 = ITapeCircuits(0x839bdD6fa7A66416A609A735e11DE5411B98574e);
    uint256 internal constant NAND_CELL = 105;

    string internal constant DEMO = "../web/src/lib/specs/demo.json";

    /// @dev "xlayer" for mainnet (default), "local" for a rehearsal on an anvil fork.
    function _name() internal view returns (string memory) {
        return vm.envOr("DEPLOY_NAME", string("xlayer"));
    }

    function _out() internal view returns (string memory) {
        return string.concat("deployments/", _name(), ".json");
    }

    function _key(string memory list, uint256 i, string memory field) internal pure returns (string memory) {
        return string.concat(".", list, "[", vm.toString(i), "].", field);
    }
}
