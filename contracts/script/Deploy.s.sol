// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {Xnor} from "../src/Xnor.sol";
import {XLayer} from "./XLayer.sol";

/// @notice Step 1: deploy Xnor. Fee 2.5% of bounties to the treasury; minimum claim deposit 0.0002 OKB.
///   forge script script/Deploy.s.sol --rpc-url xlayer --broadcast
/// Refuses to run twice for the same DEPLOY_NAME; REDEPLOY=true overrides.
contract Deploy is XLayer {
    function run() external {
        if (vm.exists(_out()) && !vm.envOr("REDEPLOY", false)) {
            revert(string.concat(_out(), " exists: Xnor is already deployed. Set REDEPLOY=true to deploy again."));
        }
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address treasury = vm.envOr("TREASURY", deployer);
        require(FACTORY.isCPU(address(CPU0)), "processor 0 is not listed by the TapeOut factory");
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = CPU0.circuitInfo(NAND_CELL);
        require(nIn == 2 && nOut == 1 && nState == 0 && gates == 1, "circuit #105 is not a one-gate NAND");

        vm.startBroadcast(pk);
        Xnor xnor = new Xnor(FACTORY, deployer, treasury, 250, 0.0002 ether);
        vm.stopBroadcast();

        string memory o = "deploy";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "block", block.number);
        vm.serializeAddress(o, "deployer", deployer);
        vm.serializeAddress(o, "treasury", treasury);
        vm.serializeAddress(o, "factory", address(FACTORY));
        vm.serializeAddress(o, "cpu0", address(CPU0));
        vm.serializeUint(o, "nandCell", NAND_CELL);
        string memory out = vm.serializeAddress(o, "xnor", address(xnor));
        vm.writeJson(out, _out());
        console2.log("Xnor:", address(xnor));
    }
}
