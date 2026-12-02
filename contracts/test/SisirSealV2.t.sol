// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SisirSeal} from "../src/SisirSeal.sol";
import {SisirSealV2} from "../src/SisirSealV2.sol";
import {MockPqc} from "./SisirSeal.t.sol";

/// SisirSealV2 against the same precompile stand-in as v1 (a "signature" is valid when it starts with
/// keccak256(pubkey, message)). The message format is checked against the official QoreSign test vectors
/// (qorechain/qoresign vectors/qoresign-v1.json, field `message`, commit d146c71); the real ML-DSA-87 check runs on
/// the testnet and in scripts/testnet against QoreX's test double.
contract SisirSealV2Test is Test {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    string internal constant CHAIN = "qorechain-diana";

    SisirSealV2 internal seal;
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
        seal = new SisirSealV2(CHAIN);
        vm.etch(PQC_VERIFY, type(MockPqc).runtimeCode);
        vm.etch(PQC_KEY_STATUS, type(MockPqc).runtimeCode);
        readyKey = _key(1);
        otherKey = _key(2);
        keys.setKey(ready, true, 1, readyKey, true);
        keys.setKey(other, true, 1, otherKey, true);
        keys.setKey(unproven, true, 1, _key(3), false);
    }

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

    function _signFor(SisirSealV2 s, address account, bytes memory pubkey, bytes32 report, bytes32 source, uint16 n)
        internal
        view
        returns (bytes memory)
    {
        return _sign(pubkey, s.sealMessage(account, report, source, n));
    }

    // ------------------------------------------------------------------ QoreSign message-signing-v1 format

    function test_officialVectorTextMessage() public view {
        // "Approve export of report 2026-10"
        assertEq(
            seal.qoreSignMessage(hex"417070726f7665206578706f7274206f66207265706f727420323032362d3130"),
            hex"716f7265636861696e2d6d73672d76317c716f7265636861696e2d6469616e617c417070726f7665206578706f7274206f66207265706f727420323032362d3130"
        );
    }

    function test_officialVectorBinaryMessage() public view {
        assertEq(
            seal.qoreSignMessage(hex"000102feff"),
            hex"716f7265636861696e2d6d73672d76317c716f7265636861696e2d6469616e617c000102feff"
        );
    }

    function test_sealDataIsTheHexOfThePayloadHash() public view {
        bytes memory payload = seal.sealPayload(ready, REPORT, SOURCE, 7);
        assertEq(
            payload,
            abi.encodePacked(
                "SisirSeal:anchor:v2", block.chainid, address(seal), ready, uint256(0), REPORT, SOURCE, uint16(7)
            )
        );
        string memory data = seal.sealData(ready, REPORT, SOURCE, 7);
        assertEq(bytes(data).length, 66);
        assertEq(data, vm.toString(keccak256(payload)));
    }

    function test_sealMessageIsTheQoreSignMessageOfTheData() public view {
        string memory data = seal.sealData(ready, REPORT, SOURCE, 7);
        assertEq(
            seal.sealMessage(ready, REPORT, SOURCE, 7), abi.encodePacked("qorechain-msg-v1|qorechain-diana|", data)
        );
    }

    function test_pqcVerifyGetsTheRegisteredKeyAndTheQoreSignMessage() public {
        bytes memory message = seal.sealMessage(ready, REPORT, SOURCE, 2);
        bytes memory sig = _sign(readyKey, message);
        vm.expectCall(PQC_VERIFY, abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", readyKey, sig, message));
        vm.prank(ready);
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_chainIdMustBeQoreSignSafe() public {
        vm.expectRevert(SisirSealV2.BadChainId.selector);
        new SisirSealV2("");
        vm.expectRevert(SisirSealV2.BadChainId.selector);
        new SisirSealV2("qorechain|diana");
        vm.expectRevert(SisirSealV2.BadChainId.selector);
        new SisirSealV2("qorechain diana");
        assertEq(new SisirSealV2("Q.c_9-x").nativeChainId(), "Q.c_9-x");
    }

    // ------------------------------------------------------------------ accepted

    function test_signedReportIsSealed() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        vm.expectEmit(address(seal));
        emit Sealed(0, ready, REPORT, SOURCE, 2, 0);
        vm.prank(ready);
        uint256 id = seal.anchorSigned(REPORT, SOURCE, 2, sig);
        assertEq(id, 0);
        assertEq(seal.nonces(ready), 1);
        SisirSealV2.Seal memory s = seal.sealOf(0);
        assertEq(s.account, ready);
        assertEq(s.reportHash, REPORT);
        assertEq(s.sourceHash, SOURCE);
        assertEq(s.findings, 2);
        assertEq(s.nonce, 0);
        assertEq(s.blockNumber, block.number);
    }

    function test_latestIsNewestFirstAndCapped() public {
        vm.startPrank(ready);
        for (uint16 i = 0; i < 3; i++) {
            seal.anchorSigned(REPORT, SOURCE, i, _signFor(seal, ready, readyKey, REPORT, SOURCE, i));
        }
        vm.stopPrank();
        SisirSealV2.Seal[] memory list = seal.latest(2);
        assertEq(list.length, 2);
        assertEq(list[0].findings, 2);
        assertEq(list[1].nonce, 1);
        assertEq(seal.latest(10).length, 3);
    }

    // ------------------------------------------------------------------ refused

    function test_forgedSignatureIsRejected() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        sig[0] = bytes1(uint8(sig[0]) ^ 0x01);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_replayedSignatureIsRejected() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        vm.startPrank(ready);
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
        vm.stopPrank();
        assertEq(seal.sealCount(), 1);
    }

    function test_signatureByAnotherKeyIsRejected() public {
        bytes memory sig = _signFor(seal, ready, otherKey, REPORT, SOURCE, 2);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureCannotBeUsedByAnotherAccount() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, other));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureForAnotherNativeChainIsRejected() public {
        SisirSealV2 mainnet = new SisirSealV2("qorechain-mainnet");
        // Same EVM chain, same nonce, same report: only the Native chain id in the QoreSign prefix differs.
        bytes memory payload = mainnet.sealPayload(ready, REPORT, SOURCE, 2);
        bytes memory sig =
            _sign(readyKey, abi.encodePacked("qorechain-msg-v1|qorechain-diana|", vm.toString(keccak256(payload))));
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        mainnet.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureForAnotherEvmChainIsRejected() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        vm.chainId(block.chainid + 1);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureForAnotherReportIsRejected() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        vm.startPrank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(keccak256("other report"), SOURCE, 2, sig);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 3, sig);
        vm.stopPrank();
    }

    function test_rawPayloadSignatureIsRejected() public {
        // A key that signs the payload without the QoreSign prefix (the v1 habit) does not seal in v2.
        bytes memory sig = _sign(readyKey, seal.sealPayload(ready, REPORT, SOURCE, 2));
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_v1SignatureIsRejected() public {
        SisirSeal v1 = new SisirSeal();
        bytes memory sig = _sign(readyKey, v1.sealMessage(ready, REPORT, SOURCE, 2));
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_signatureForAnotherDeploymentIsRejected() public {
        SisirSealV2 second = new SisirSealV2(CHAIN);
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 2);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        second.anchorSigned(REPORT, SOURCE, 2, sig);
    }

    function test_keylessAccountIsRejected() public {
        bytes memory sig = _signFor(seal, keyless, readyKey, REPORT, SOURCE, 0);
        vm.prank(keyless);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.NotQuantumReady.selector, keyless));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_keyWithoutProofOfPossessionIsRejected() public {
        bytes memory sig = _signFor(seal, unproven, _key(3), REPORT, SOURCE, 0);
        vm.prank(unproven);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.NotQuantumReady.selector, unproven));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_otherAlgorithmIsRejected() public {
        keys.setKey(ready, true, 2, readyKey, true);
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 0);
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.NotQuantumReady.selector, ready));
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_inactiveVerifyPrecompileIsUnavailable() public {
        bytes memory sig = _signFor(seal, ready, readyKey, REPORT, SOURCE, 0);
        vm.etch(PQC_VERIFY, "");
        vm.prank(ready);
        vm.expectRevert(SisirSealV2.PqcUnavailable.selector);
        seal.anchorSigned(REPORT, SOURCE, 0, sig);
    }

    function test_inactiveKeyStatusPrecompileIsNotReady() public {
        vm.etch(PQC_KEY_STATUS, "");
        assertFalse(seal.isQuantumReady(ready));
    }

    function test_emptyReportAndWrongLengthAreRejected() public {
        vm.startPrank(ready);
        vm.expectRevert(SisirSealV2.EmptyReportHash.selector);
        seal.anchorSigned(bytes32(0), SOURCE, 0, new bytes(4627));
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignatureLength.selector, 4626));
        seal.anchorSigned(REPORT, SOURCE, 0, new bytes(4626));
        vm.stopPrank();
    }

    function test_unknownSealReverts() public {
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.UnknownSeal.selector, 0));
        seal.sealOf(0);
    }

    // ------------------------------------------------------------------ fuzz

    function testFuzz_validSignatureIsSealed(bytes32 report, bytes32 source, uint16 findings) public {
        vm.assume(report != bytes32(0));
        bytes memory sig = _signFor(seal, ready, readyKey, report, source, findings);
        vm.prank(ready);
        uint256 id = seal.anchorSigned(report, source, findings, sig);
        assertEq(seal.sealOf(id).reportHash, report);
    }

    function testFuzz_randomSignatureIsRejected(bytes32 report, bytes32 head) public {
        vm.assume(report != bytes32(0));
        vm.assume(head != keccak256(abi.encode(readyKey, seal.sealMessage(ready, report, SOURCE, 1))));
        bytes memory sig = new bytes(4627);
        assembly {
            mstore(add(sig, 32), head)
        }
        vm.prank(ready);
        vm.expectRevert(abi.encodeWithSelector(SisirSealV2.BadSignature.selector, ready));
        seal.anchorSigned(report, SOURCE, 1, sig);
    }

    function testFuzz_sealDataIsLowercaseHex(bytes32 report, uint16 findings) public view {
        bytes memory data = bytes(seal.sealData(ready, report, SOURCE, findings));
        assertEq(data.length, 66);
        assertEq(data[0], "0");
        assertEq(data[1], "x");
        for (uint256 i = 2; i < 66; i++) {
            bytes1 c = data[i];
            assertTrue((c >= "0" && c <= "9") || (c >= "a" && c <= "f"));
        }
    }
}
