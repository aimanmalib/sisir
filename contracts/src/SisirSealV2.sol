// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {IQorePqc} from "./SisirSeal.sol";

/// @title SisirSealV2
/// @notice Signed Sisir lint reports, in the message format QoreX signs. SisirSeal (v1) signs its own raw bytes,
/// which no wallet produces; v2 asks the account to sign a QoreSign message-signing-v1 message instead:
/// `"qorechain-msg-v1|" + nativeChainId + "|" + data`, where `data` is the text `"0x"` + 64 lowercase hex digits of
/// keccak256 of the seal payload (domain tag, EVM chain id, this contract, the account, its nonce, the report hash,
/// the source hash and the number of findings). QoreX's `signArbitrary(nativeChainId, signer, data)` returns exactly
/// that ML-DSA-87 signature, so a report can be sealed from the browser. The key comes from the PQC Key Status
/// precompile (registered, ML-DSA-87, proof of possession) and the signature is checked by pqcVerify, as in v1.
/// A signature works once: the nonce moves on every seal.
/// @dev No owner, no pause, no upgrade, nothing payable. A defect means a new deployment. v1 stays as it is.
contract SisirSealV2 {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    uint8 internal constant ML_DSA_87 = 1;
    uint256 internal constant PUBKEY_LENGTH = 2592;
    uint256 internal constant SIGNATURE_LENGTH = 4627;
    uint256 internal constant KEY_STATUS_MIN_LENGTH = 160;
    uint256 internal constant KEY_STATUS_PUBKEY_OFFSET = 128;

    /// Domain tag at the start of every seal payload.
    string public constant DOMAIN = "SisirSeal:anchor:v2";

    /// Domain of the ML-DSA-87 part of a QoreSign message signature (message-signing-v1).
    string public constant MESSAGE_PREFIX = "qorechain-msg-v1|";

    /// The Native chain id the wallet signs for, e.g. `qorechain-diana`.
    string public nativeChainId;

    struct Seal {
        address account;
        bytes32 reportHash;
        bytes32 sourceHash;
        uint16 findings;
        uint256 nonce;
        uint256 blockNumber;
        uint256 timestamp;
    }

    /// Number of seals so far. Seal ids run from 0 to sealCount - 1.
    uint256 public sealCount;

    /// The nonce the next signature of each account must carry.
    mapping(address account => uint256) public nonces;

    mapping(uint256 id => Seal) private _seals;

    event Sealed(
        uint256 indexed id,
        address indexed account,
        bytes32 indexed reportHash,
        bytes32 sourceHash,
        uint16 findings,
        uint256 nonce
    );

    error BadChainId();
    error EmptyReportHash();
    error NotQuantumReady(address account);
    error BadSignatureLength(uint256 length);
    error BadSignature(address account);
    error PqcUnavailable();
    error UnknownSeal(uint256 id);

    /// @param nativeChainId_ The Native chain id: letters, digits, `.`, `_` and `-` only, as message-signing-v1 says.
    constructor(string memory nativeChainId_) {
        bytes memory id = bytes(nativeChainId_);
        bool ok = id.length > 0;
        for (uint256 i = 0; i < id.length; i++) {
            bytes1 c = id[i];
            ok = ok
                && ((c >= "a" && c <= "z")
                    || (c >= "A" && c <= "Z")
                    || (c >= "0" && c <= "9")
                    || c == "."
                    || c == "_"
                    || c == "-");
        }
        if (!ok) revert BadChainId();
        nativeChainId = nativeChainId_;
    }

    /// @notice Anchor a report signed in the QoreSign message format by the sender's registered ML-DSA-87 key.
    /// @param reportHash keccak256 of the canonical JSON report.
    /// @param sourceHash keccak256 of the linted source.
    /// @param findings Number of findings in the report.
    /// @param signature ML-DSA-87 signature of `sealMessage(msg.sender, reportHash, sourceHash, findings)`.
    /// @return id The new seal id.
    function anchorSigned(bytes32 reportHash, bytes32 sourceHash, uint16 findings, bytes calldata signature)
        external
        returns (uint256 id)
    {
        if (reportHash == bytes32(0)) revert EmptyReportHash();
        if (signature.length != SIGNATURE_LENGTH) revert BadSignatureLength(signature.length);
        bytes memory pubkey = _provenKey(msg.sender);
        uint256 nonce = nonces[msg.sender];
        bytes memory message = sealMessage(msg.sender, reportHash, sourceHash, findings);

        (bool ok, bytes memory ret) =
            PQC_VERIFY.staticcall(abi.encodeCall(IQorePqc.pqcVerify, (pubkey, signature, message)));
        if (!ok || ret.length != 32) revert PqcUnavailable();
        bool valid = abi.decode(ret, (bool));
        if (!valid) revert BadSignature(msg.sender);

        nonces[msg.sender] = nonce + 1;
        id = sealCount++;
        _seals[id] = Seal({
            account: msg.sender,
            reportHash: reportHash,
            sourceHash: sourceHash,
            findings: findings,
            nonce: nonce,
            blockNumber: block.number,
            timestamp: block.timestamp
        });
        emit Sealed(id, msg.sender, reportHash, sourceHash, findings, nonce);
    }

    /// @notice What the seal commits to now: the domain tag, the EVM chain, this contract, the account, its current
    /// nonce, then the report hash, source hash and number of findings.
    function sealPayload(address account, bytes32 reportHash, bytes32 sourceHash, uint16 findings)
        public
        view
        returns (bytes memory)
    {
        return abi.encodePacked(
            DOMAIN, block.chainid, address(this), account, nonces[account], reportHash, sourceHash, findings
        );
    }

    /// @notice The text the wallet is asked to sign (`data` of `signArbitrary`): "0x" and the 64 lowercase hex
    /// digits of keccak256(sealPayload).
    function sealData(address account, bytes32 reportHash, bytes32 sourceHash, uint16 findings)
        public
        view
        returns (string memory)
    {
        return _hex(keccak256(sealPayload(account, reportHash, sourceHash, findings)));
    }

    /// @notice The bytes the account's ML-DSA-87 key signs to seal a report now.
    function sealMessage(address account, bytes32 reportHash, bytes32 sourceHash, uint16 findings)
        public
        view
        returns (bytes memory)
    {
        return qoreSignMessage(bytes(sealData(account, reportHash, sourceHash, findings)));
    }

    /// @notice QoreSign message-signing-v1: the bytes ML-DSA-87 signs for `data` on this contract's Native chain.
    function qoreSignMessage(bytes memory data) public view returns (bytes memory) {
        // The chain id cannot hold "|" (checked in the constructor), so the prefix ends at the second "|".
        return bytes.concat(bytes(MESSAGE_PREFIX), bytes(nativeChainId), "|", data);
    }

    /// @notice True when `account` has a registered ML-DSA-87 key of the right length with a verified proof of
    /// possession. An empty or short answer (inactive precompile) or the older three-value answer counts as not ready.
    function isQuantumReady(address account) public view returns (bool) {
        (bool ready,) = _keyStatus(account);
        return ready;
    }

    /// @notice One seal by id.
    function sealOf(uint256 id) external view returns (Seal memory) {
        if (id >= sealCount) revert UnknownSeal(id);
        return _seals[id];
    }

    /// @notice The most recent seals, newest first, at most `limit` of them.
    function latest(uint256 limit) external view returns (Seal[] memory list) {
        uint256 total = sealCount;
        uint256 n = limit < total ? limit : total;
        list = new Seal[](n);
        for (uint256 i = 0; i < n; i++) {
            list[i] = _seals[total - 1 - i];
        }
    }

    function _hex(bytes32 value) private pure returns (string memory) {
        bytes memory digits = "0123456789abcdef";
        bytes memory out = new bytes(66);
        out[0] = "0";
        out[1] = "x";
        for (uint256 i = 0; i < 32; i++) {
            uint8 b = uint8(value[i]);
            out[2 + 2 * i] = digits[b >> 4];
            out[3 + 2 * i] = digits[b & 0x0f];
        }
        return string(out);
    }

    function _provenKey(address account) private view returns (bytes memory pubkey) {
        bool ready;
        (ready, pubkey) = _keyStatus(account);
        if (!ready) revert NotQuantumReady(account);
    }

    function _keyStatus(address account) private view returns (bool ready, bytes memory pubkey) {
        (bool ok, bytes memory ret) = PQC_KEY_STATUS.staticcall(abi.encodeCall(IQorePqc.pqcKeyStatus, (account)));
        if (!ok || ret.length < KEY_STATUS_MIN_LENGTH) return (false, pubkey);
        // The pubkey offset tells the four-value answer from the older three-value one before a full decode.
        (,, uint256 pubkeyOffset) = abi.decode(ret, (bool, uint8, uint256));
        if (pubkeyOffset != KEY_STATUS_PUBKEY_OFFSET) return (false, pubkey);
        bool registered;
        uint8 algorithmId;
        bool possessionProven;
        (registered, algorithmId, pubkey, possessionProven) = abi.decode(ret, (bool, uint8, bytes, bool));
        ready = registered && possessionProven && algorithmId == ML_DSA_87 && pubkey.length == PUBKEY_LENGTH;
    }
}
