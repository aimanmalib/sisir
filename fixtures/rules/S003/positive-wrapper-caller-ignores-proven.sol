// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface IQorePQC {
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

library KeyStatus {
    IQorePQC internal constant KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);

    function status(address account) internal view returns (bool registered, bool possessionProven) {
        (registered, , , possessionProven) = KEYS.pqcKeyStatus(account);
    }
}

// The wrapper is fine; the caller drops possessionProven, so the finding is on the caller.
contract CallerIgnoresProven {
    error NotReady();

    function requireReady(address account) external view {
        (bool registered, ) = KeyStatus.status(account); // expect S003
        if (!registered) revert NotReady();
    }
}
