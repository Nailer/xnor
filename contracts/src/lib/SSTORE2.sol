// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Minimal SSTORE2: store immutable bytes as the runtime code of a tiny contract.
/// The same technique TapeOut uses for netlists and DeWEB files (a STOP byte, then the data).
library SSTORE2 {
    error WriteFailed();

    function write(bytes memory data) internal returns (address pointer) {
        // Runtime = 0x00 (STOP, so the data can never execute) ++ data.
        bytes memory runtime = abi.encodePacked(hex"00", data);
        // Init code (14 bytes): PUSH4 len, DUP1, PUSH1 0x0e, PUSH1 0, CODECOPY, PUSH1 0, RETURN.
        bytes memory init = abi.encodePacked(hex"63", uint32(runtime.length), hex"80600e6000396000f3", runtime);
        assembly ("memory-safe") {
            pointer := create(0, add(init, 0x20), mload(init))
        }
        if (pointer == address(0)) revert WriteFailed();
    }

    function read(address pointer) internal view returns (bytes memory data) {
        uint256 size = pointer.code.length;
        if (size == 0) return data;
        unchecked {
            size -= 1;
        }
        data = new bytes(size);
        assembly ("memory-safe") {
            extcodecopy(pointer, add(data, 0x20), 1, size)
        }
    }

    /// @dev Reads `len` bytes of stored data starting at `start` (0 = first data byte). Bytes past the end read as 0.
    function readRange(address pointer, uint256 start, uint256 len) internal view returns (bytes memory data) {
        data = new bytes(len);
        assembly ("memory-safe") {
            extcodecopy(pointer, add(data, 0x20), add(start, 1), len)
        }
    }
}
