// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface IQorePQC {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message) external view returns (bool valid);
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

// The helper checks the owner, but the key bytes read are the signer's: the signer's key is never checked.
contract CheckedOtherAccount {
    IQorePQC constant KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);
    IQorePQC constant PQC = IQorePQC(0x0000000000000000000000000000000000000a01);
    address public owner;
    mapping(address => uint256) public nonces;
    error NotReady();

    function _requireReady(address account) internal view {
        (bool registered, , , bool possessionProven) = KEYS.pqcKeyStatus(account);
        if (!registered || !possessionProven) revert NotReady();
    }

    function act(address signer, bytes calldata signature) external {
        _requireReady(owner);
        (, , bytes memory pubkey, ) = KEYS.pqcKeyStatus(signer); // expect S003
        bytes memory message = abi.encode(block.chainid, address(this), signer, nonces[signer]++);
        require(PQC.pqcVerify(pubkey, signature, message), "bad signature");
    }
}
