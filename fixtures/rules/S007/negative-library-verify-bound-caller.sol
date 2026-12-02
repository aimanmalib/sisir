// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

// A verify library is called from a contract in the same file that binds everything.
library PqLib {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;

    function verify(bytes memory pubkey, bytes memory signature, bytes memory message) internal view returns (bool) {
        (bool ok, bytes memory ret) = PQC_VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubkey, signature, message));
        return ok && ret.length == 32 && abi.decode(ret, (bool));
    }
}

contract UsesLib {
    bytes public key;
    uint256 public nonce;

    function act(bytes calldata sig, bytes32 what) external {
        require(PqLib.verify(key, sig, abi.encode(block.chainid, address(this), nonce, what)), "sig");
        nonce++;
    }
}
