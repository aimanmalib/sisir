// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface IQorePQC {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message) external view returns (bool valid);
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

// A view helper returns readiness; require() decides on it before the key bytes are read.
contract CheckedByGuard {
    IQorePQC constant KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);
    IQorePQC constant PQC = IQorePQC(0x0000000000000000000000000000000000000a01);
    mapping(address => uint256) public nonces;

    function isReady(address account) public view returns (bool) {
        (bool registered, , , bool possessionProven) = KEYS.pqcKeyStatus(account);
        return registered && possessionProven;
    }

    function act(address signer, bytes calldata signature) external {
        require(isReady(signer), "not ready");
        (, , bytes memory pubkey, ) = KEYS.pqcKeyStatus(signer);
        bytes memory message = abi.encode(block.chainid, address(this), signer, nonces[signer]++);
        require(PQC.pqcVerify(pubkey, signature, message), "bad signature");
    }
}
