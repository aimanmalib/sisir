// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SisirSeal} from "../src/SisirSeal.sol";

/// Stand-in for both post-quantum precompiles. Etch it at 0x…0a01 (pqcVerify) and 0x…0a02 (pqcKeyStatus); keys are
/// set on the 0x…0a02 copy. ML-DSA-87 is not computed: a "signature" is valid when it is 4627 bytes long and starts
/// with keccak256(pubkey, message). Tests can then make valid and invalid signatures for any key without key material.
/// The real precompile is exercised on the testnet (evidence/testnet.json `seal`).
contract MockPqc {
    struct Key {
        bool registered;
        uint8 algorithmId;
        bytes pubkey;
        bool possessionProven;
    }

    mapping(address => Key) internal keys;

    function setKey(address account, bool registered, uint8 algorithmId, bytes calldata pubkey, bool proven) external {
        keys[account] = Key(registered, algorithmId, pubkey, proven);
    }

    function pqcKeyStatus(address account) external view returns (bool, uint8, bytes memory, bool) {
        Key storage k = keys[account];
        return (k.registered, k.algorithmId, k.pubkey, k.possessionProven);
    }

    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        pure
        returns (bool)
    {
        if (pubkey.length != 2592 || signature.length != 4627) return false;
        return bytes32(signature[:32]) == keccak256(abi.encode(pubkey, message));
    }
}

/// Precompile stand-in that answers with the three-value layout used before possession proofs existed.
contract MockKeyStatusLegacy {
    function pqcKeyStatus(address) external pure returns (bool, uint8, bytes memory) {
        return (true, 1, new bytes(2592));
    }
}

/// Precompile stand-in that succeeds with a 32-byte answer that is not a bool of true.
contract MockVerifyFalse {
    fallback(bytes calldata) external returns (bytes memory) {
        return abi.encode(false);
    }
}

contract SisirSealTest is Test {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    SisirSeal internal seal;
    MockPqc internal keys = MockPqc(PQC_KEY_STATUS);

    address internal ready = makeAddr("ready");
    address internal other = makeAddr("other");
    address internal unproven = makeAddr("unproven");
    address internal keyless = makeAddr("keyless");

    bytes internal readyKey;
    bytes internal otherKey;

    bytes32 internal constant REPORT = keccak256("report");
    bytes32 internal constant SOURCE = keccak256("source");

    event Sealed(
        uint256 indexed id,
        address indexed account,
        bytes32 indexed reportHash,
        bytes32 sourceHash,
        uint16 findings,
        uint256 nonce
    );

    function setUp() public {
        seal = new SisirSeal();
        vm.etch(PQC_VERIFY, type(MockPqc).runtimeCode);
        vm.etch(PQC_KEY_STATUS, type(MockPqc).runtimeCode);
        readyKey = _key(1);
        otherKey = _key(2);
        keys.setKey(ready, true, 1, readyKey, true);
        keys.setKey(other, true, 1, otherKey, true);
        keys.setKey(unproven, true, 1, _key(3), false);
    }

    // ------------------------------------------------------------------ helpers

    function _key(uint8 tag) internal pure returns (bytes memory k) {
        k = new bytes(2592);
        k[0] = bytes1(tag);
        k[2591] = bytes1(tag);
    }

    function _sign(bytes memory pubkey, bytes memory message) internal pure returns (bytes memory sig) {
        sig = new bytes(4627);
        bytes32 h = keccak256(abi.encode(pubkey, message));
        assembly {
            mstore(add(sig, 32), h)
        }
    }

    function _signFor(address account, bytes memory pubkey, bytes32 report, bytes32 source, uint16 findings)
        internal
        view
        returns (bytes memory)
    {
        return _sign(pubkey, seal.sealMessage(account, report, source, findings));
    }

    // ------------------------------------------------------------------ accepted

    function test_signedReportIsSealed() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        vm.expectEmit(address(seal));
        emit Sealed(0, ready, REPORT, SOURCE, 2, 0);
        vm.prank(ready);
        uint256 id = seal.anchorSigned(REPORT, SOURCE, 2, sig);

        assertEq(id, 0);
        assertEq(seal.sealCount(), 1);
        assertEq(seal.nonces(ready), 1);
        SisirSeal.Seal memory s = seal.sealOf(0);
        assertEq(s.account, ready);
        assertEq(s.reportHash, REPORT);
        assertEq(s.sourceHash, SOURCE);
        assertEq(s.findings, 2);
        assertEq(s.nonce, 0);
        assertEq(s.blockNumber, block.number);
        assertEq(s.timestamp, block.timestamp);
    }

    function test_zeroFindingsAndZeroSourceAreAllowed() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, bytes32(0), 0);
        vm.prank(ready);
        seal.anchorSigned(REPORT, bytes32(0), 0, sig);
        assertEq(seal.sealOf(0).findings, 0);
    }

    function test_nextSignatureUsesTheNextNonce() public {
        vm.startPrank(ready);
        seal.anchorSigned(REPORT, SOURCE, 1, _signFor(ready, readyKey, REPORT, SOURCE, 1));
        seal.anchorSigned(REPORT, SOURCE, 1, _signFor(ready, readyKey, REPORT, SOURCE, 1));
        vm.stopPrank();
        assertEq(seal.nonces(ready), 2);
        assertEq(seal.sealOf(1).nonce, 1);
    }

    function test_noncesAreKeptPerAccount() public {
        bytes memory sigReady = _signFor(ready, readyKey, REPORT, SOURCE, 1);
        bytes memory sigOther = _signFor(other, otherKey, REPORT, SOURCE, 1);
        vm.prank(ready);
        seal.anchorSigned(REPORT, SOURCE, 1, sigReady);
        assertEq(seal.nonces(other), 0);
        vm.prank(other);
        seal.anchorSigned(REPORT, SOURCE, 1, sigOther);
        assertEq(seal.sealOf(1).account, other);
        assertEq(seal.sealOf(1).nonce, 0);
    }

    // ------------------------------------------------------------------ forged and replayed signatures

    function test_forgedSignatureIsRejected() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        sig[0] = bytes1(uint8(sig[0]) ^ 0x01);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureByAnotherKeyIsRejected() public {
        bytes memory sig = _signFor(ready, otherKey, REPORT, SOURCE, 2);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureCannotBeUsedByAnotherAccount() public {
        // `other` replays the signature `ready` made: the message names the account, and `other`'s key is checked.
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, other));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_replayedSignatureIsRejected() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        vm.startPrank(ready);
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
        vm.stopPrank();
        assertEq(seal.sealCount(), 1);
    }

    function test_signatureForAnotherReportIsRejected() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        vm.startPrank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(keccak256("other report"), SOURCE, 2, sig);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, keccak256("other source"), 2, sig);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 3, sig);
        vm.stopPrank();
    }

    function test_signatureForAnotherDeploymentIsRejected() public {
        SisirSeal second = new SisirSeal();
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        second.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureForAnotherChainIsRejected() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 2);
        vm.chainId(block.chainid + 1);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_wrongSignatureLengthIsRejected() public {
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignatureLength.selector, 4626));
        seal.anchorSigned(REPORT, SOURCE, 2, new bytes(4626));
    }

    // ------------------------------------------------------------------ key checks

    function test_keylessAccountIsRejected() public {
        bytes memory sig = _signFor(keyless, readyKey, REPORT, SOURCE, 0);
        vm.prank(keyless);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, keyless));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_keyWithoutProofOfPossessionIsRejected() public {
        // Even with a signature that verifies against the unproven key.
        bytes memory sig = _signFor(unproven, _key(3), REPORT, SOURCE, 0);
        vm.prank(unproven);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, unproven));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_otherAlgorithmIsRejected() public {
        keys.setKey(ready, true, 2, readyKey, true);
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 0);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_shortKeyIsRejected() public {
        keys.setKey(ready, true, 1, new bytes(1312), true);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, new bytes(4627));
    }

    function test_unregisteredFlagIsRejected() public {
        keys.setKey(ready, false, 1, readyKey, true);
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 0);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_legacyThreeValueAnswerIsNotReady() public {
        vm.etch(PQC_KEY_STATUS, type(MockKeyStatusLegacy).runtimeCode);
        assertFalse(seal.isQuantumReady(ready));
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, new bytes(4627));
    }

    function test_inactiveKeyStatusPrecompileIsNotReady() public {
        vm.etch(PQC_KEY_STATUS, "");
        assertFalse(seal.isQuantumReady(ready));
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.NotQuantumReady.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, new bytes(4627));
    }

    function test_inactiveVerifyPrecompileIsUnavailable() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 0);
        vm.etch(PQC_VERIFY, "");
        vm.prank(ready);
        vm.expectRevert(SisirSeal.PqcUnavailable.selector);
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_verifyAnsweringFalseIsABadSignature() public {
        bytes memory sig = _signFor(ready, readyKey, REPORT, SOURCE, 0);
        vm.etch(PQC_VERIFY, type(MockVerifyFalse).runtimeCode);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_isQuantumReady() public view {
        assertTrue(seal.isQuantumReady(ready));
        assertFalse(seal.isQuantumReady(unproven));
        assertFalse(seal.isQuantumReady(keyless));
    }

    // ------------------------------------------------------------------ inputs and views

    function test_emptyReportHashIsRejected() public {
        vm.prank(ready);
        vm.expectRevert(SisirSeal.EmptyReportHash.selector);
        seal.anchorSigned(bytes32(0), SOURCE, 0, new bytes(4627));
    }

    function test_messageLayout() public view {
        bytes memory m = seal.sealMessage(ready, REPORT, SOURCE, 7);
        assertEq(
            m,
            abi.encodePacked(
                "SisirSeal:anchor:v1", block.chainid, address(seal), ready, uint256(0), REPORT, SOURCE, uint16(7)
            )
        );
        assertEq(m.length, 19 + 32 + 20 + 20 + 32 + 32 + 32 + 2);
    }

    function test_unknownSealReverts() public {
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.UnknownSeal.selector, 0));
        seal.sealOf(0);
    }

    function test_latestIsNewestFirstAndCapped() public {
        vm.startPrank(ready);
        for (uint16 i = 0; i < 3; i++) {
            seal.anchorSigned(REPORT, SOURCE, i, _signFor(ready, readyKey, REPORT, SOURCE, i));
        }
        vm.stopPrank();
        SisirSeal.Seal[] memory list = seal.latest(2);
        assertEq(list.length, 2);
        assertEq(list[0].findings, 2);
        assertEq(list[1].findings, 1);
        assertEq(seal.latest(10).length, 3);
        assertEq(seal.latest(0).length, 0);
    }

    // ------------------------------------------------------------------ fuzz

    function testFuzz_validSignatureIsSealed(bytes32 report, bytes32 source, uint16 findings) public {
        vm.assume(report != bytes32(0));
        bytes memory sig = _signFor(ready, readyKey, report, source, findings);
        vm.prank(ready);
        uint256 id = seal.anchorSigned(report, source, findings, sig);
        SisirSeal.Seal memory s = seal.sealOf(id);
        assertEq(s.reportHash, report);
        assertEq(s.sourceHash, source);
        assertEq(s.findings, findings);
    }

    function testFuzz_randomSignatureIsRejected(bytes32 report, bytes32 head, uint16 findings) public {
        vm.assume(report != bytes32(0));
        vm.assume(head != keccak256(abi.encode(readyKey, seal.sealMessage(ready, report, SOURCE, findings))));
        bytes memory sig = new bytes(4627);
        assembly {
            mstore(add(sig, 32), head)
        }
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(report, SOURCE, findings, sig);
    }

    function testFuzz_signatureDoesNotCarryToAnotherReport(bytes32 signed, bytes32 sent) public {
        vm.assume(signed != bytes32(0) && sent != bytes32(0) && signed != sent);
        bytes memory sig = _signFor(ready, readyKey, signed, SOURCE, 1);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignature.selector, ready));
        seal.anchorSigned(sent, SOURCE, 1, sig);
    }

    function testFuzz_wrongLengthIsRejected(uint16 length) public {
        vm.assume(length != 4627);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSeal.BadSignatureLength.selector, uint256(length)));
        seal.anchorSigned(REPORT, SOURCE, 0, new bytes(length));
    }
}
