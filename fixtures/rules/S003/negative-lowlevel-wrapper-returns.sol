// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

// A low-level wrapper returns both fields with a return statement; the caller in the same file checks both.
contract LowLevelWrapper {
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    function keyStatus(address account) public view returns (bool, bool) {
        (bool ok, bytes memory ret) = PQC_KEY_STATUS.staticcall(abi.encodeWithSignature("pqcKeyStatus(address)", account));
        require(ok && ret.length >= 160, "pqc");
        (bool registered, , , bool proven) = abi.decode(ret, (bool, uint8, bytes, bool));
        return (registered, proven);
    }

    function isReady(address account) external view returns (bool) {
        (bool r, bool p) = keyStatus(account);
        return r && p;
    }
}
