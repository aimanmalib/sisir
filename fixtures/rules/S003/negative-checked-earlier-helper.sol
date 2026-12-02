// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface IQorePQC {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message) external view returns (bool valid);
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

// A helper checks registered and possessionProven first; the same function then reads only the key bytes.
contract CheckedByHelper {
    IQorePQC constant KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);
    IQorePQC constant PQC = IQorePQC(0x0000000000000000000000000000000000000a01);
    mapping(address => uint256) public nonces;
    error NotReady();

    function _requireReady(address account) internal view {
        (bool registered, , , bool possessionProven) = KEYS.pqcKeyStatus(account);
        if (!registered || !possessionProven) revert NotReady();
    }

    function act(bytes calldata signature) external {
        _requireReady(msg.sender);
        (, , bytes memory pubkey, ) = KEYS.pqcKeyStatus(msg.sender);
        bytes memory message = abi.encode(block.chainid, address(this), msg.sender, nonces[msg.sender]++);
        require(PQC.pqcVerify(pubkey, signature, message), "bad signature");
    }
}
