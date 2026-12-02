// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

// A public verify wrapper takes the message as a parameter; its only caller binds the chain, the contract and a nonce.
contract BoundCaller {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    mapping(address => uint256) public nonces;

    function check(bytes memory pubkey, bytes memory signature, bytes memory message) public view returns (bool) {
        (bool ok, bytes memory ret) = PQC_VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubkey, signature, message));
        return ok && ret.length == 32 && abi.decode(ret, (bool));
    }

    function withdraw(bytes calldata pk, bytes calldata sig, uint256 amount) external {
        require(check(pk, sig, abi.encodePacked(block.chainid, address(this), msg.sender, nonces[msg.sender]++, amount)), "sig");
    }
}
