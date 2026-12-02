// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// QoreChain post-quantum precompiles (published interface; active on the qorechain-diana testnet).
interface IQorePqc {
    /// ML-DSA-87 (FIPS 204) verification: 2592-byte public key, 4627-byte signature.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);

    /// The post-quantum key an account registered on chain.
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

/// @title SisirSeal
/// @notice A public record of signed Sisir lint reports. It sits next to SisirLedger, which records who anchored a
/// report. SisirSeal also checks that the anchoring account signed the report with its ML-DSA-87 key: the key is
/// read from the PQC Key Status precompile (registered, ML-DSA-87, proof of possession), and the signature is
/// checked by the pqcVerify precompile over a message bound to this chain, this contract, the signer's nonce and
/// the report. A signature works once: the nonce moves on every anchor.
/// @dev No owner, no pause, no upgrade, nothing payable. A defect means a new deployment.
contract SisirSeal {
    address internal constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    /// `algorithmId` of ML-DSA-87 in the key registry.
    uint8 internal constant ML_DSA_87 = 1;
    uint256 internal constant PUBKEY_LENGTH = 2592;
    uint256 internal constant SIGNATURE_LENGTH = 4627;

    /// Smallest valid ABI encoding of (bool, uint8, bytes, bool): four head words plus the length word of `bytes`.
    uint256 internal constant KEY_STATUS_MIN_LENGTH = 160;

    /// Where `pubkey` starts in a four-value answer. The older three-value answer puts it at 96.
    uint256 internal constant KEY_STATUS_PUBKEY_OFFSET = 128;

    /// Domain tag at the start of every signed message.
    string public constant DOMAIN = "SisirSeal:anchor:v1";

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

    error EmptyReportHash();
    error NotQuantumReady(address account);
    error BadSignatureLength(uint256 length);
    error BadSignature(address account);
    error PqcUnavailable();
    error UnknownSeal(uint256 id);

    /// @notice Anchor a report signed by the sender's registered ML-DSA-87 key.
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

    /// @notice The bytes `account` signs to anchor a report now: the domain tag, the chain, this contract, the
    /// account, its current nonce, then the report hash, source hash and number of findings.
    function sealMessage(address account, bytes32 reportHash, bytes32 sourceHash, uint16 findings)
        public
        view
        returns (bytes memory)
    {
        return abi.encodePacked(
            DOMAIN, block.chainid, address(this), account, nonces[account], reportHash, sourceHash, findings
        );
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
