// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface IQorePQC {
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

// A library hands both fields back to its caller through named returns, and the caller checks both.
library KeyStatus {
    IQorePQC internal constant KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);

    function status(address account) internal view returns (bool registered, bool possessionProven) {
        (registered, , , possessionProven) = KEYS.pqcKeyStatus(account);
    }
}

contract WrapperReturnsBoth {
    error NotReady();

    function requireReady(address account) external view {
        (bool registered, bool proven) = KeyStatus.status(account);
        if (!registered || !proven) revert NotReady();
    }
}
