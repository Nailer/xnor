// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The parts of the TapeOut protocol on X Layer that Xnor uses. Signatures follow TAP-02 §6 and were
/// checked against the deployed processors on X Layer mainnet (chainId 196) on 2026-12-06.

/// @dev A TapeOut processor ("cpu"): an ERC-721 contract that stores circuit netlists and evaluates them.
interface ITapeCircuits {
    /// @return nIn input bits, nOut output bits, nState state bits (0 = combinational),
    ///         gateCount NAND+LATCH count including gates reached through REF sub-circuits.
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);

    /// @notice One combinational beat. Inputs and outputs are LSB-first bit vectors (TAP-02 §5).
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory outputs);

    function netlist(uint256 id) external view returns (bytes memory);

    function ownerOf(uint256 id) external view returns (address);

    /// @dev On X Layer this returns the NEWEST circuit id (ids 1..nextId exist), not the next one.
    function nextId() external view returns (uint256);

    function TAPEOUT_FEE() external view returns (uint256);

    function tapeout(bytes calldata netlistBytes, uint32 nIn, uint32 nOut) external payable returns (uint256 id);
}

/// @dev TapeOut processor factory: the registry of genuine processors.
interface ITapeFactory {
    function isCPU(address cpu) external view returns (bool);

    function cpuAt(uint256 index) external view returns (address);

    function cpuCount() external view returns (uint256);
}
