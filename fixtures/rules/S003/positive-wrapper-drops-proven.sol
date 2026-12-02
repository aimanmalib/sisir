// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface IQorePQC {
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

// The wrapper returns registered only: possessionProven is neither read nor handed back.
library KeyStatus {
    IQorePQC internal constant KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);

    function registeredOnly(address account) internal view returns (bool registered) {
        (registered, , , ) = KEYS.pqcKeyStatus(account); // expect S003
    }
}
