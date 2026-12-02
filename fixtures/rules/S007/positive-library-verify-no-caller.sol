// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

// A verify library with no caller in this file: the message comes from whoever calls it. S007 says so as a note
// (level info), not as an error.
library PqLib {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;

    function verify(bytes memory pubkey, bytes memory signature, bytes memory message) public view returns (bool) {
        (bool ok, bytes memory ret) = PQC_VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubkey, signature, message)); // expect S007
        return ok && ret.length == 32 && abi.decode(ret, (bool));
    }
}
