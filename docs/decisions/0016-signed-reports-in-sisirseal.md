# 0016. Signed reports go to a new contract, SisirSeal, which checks the signature with pqcVerify

- Status: accepted
- Date: 2026-12-02
- Adds to [0004](0004-sisir-ledger.md) and [0013](0013-ledger-deploy-and-anchor.md); SisirLedger is unchanged

## Context

`SisirLedger` records who anchored a report, and lets only accounts with a registered, possession-proven ML-DSA-87
key do it (`pqcKeyStatus`). It never sees a post-quantum signature over the report itself: the account's hybrid
transaction signature is checked by the chain, not by the contract. Sisir's own rules S004 and S007 are about
exactly that contract-level check (`pqcVerify` answered, message bound to the chain, the contract and a counter), and
Sisir's own contracts did not use it.

`SisirLedger` has no upgrade path (decision 0004), and its deployment and anchors are the evidence in the README.

## Decision

- A second contract, `contracts/src/SisirSeal.sol`, deployed next to the ledger. `anchorSigned(reportHash,
  sourceHash, findings, signature)` records a report only when:
  1. the sender's key in `pqcKeyStatus` is registered, ML-DSA-87 (`algorithmId` 1), 2,592 bytes and possession-proven
     (the four-value answer only, as in the ledger);
  2. `pqcVerify(pubkey, signature, message)` answers true, where `message` is `sealMessage(sender, reportHash,
     sourceHash, findings)`: the tag `SisirSeal:anchor:v1`, `block.chainid`, the contract address, the sender, the
     sender's nonce, then the three report values, packed;
  3. the signature is 4,627 bytes.
  The nonce moves on every accepted seal, so a signature works once. Errors: `NotQuantumReady`, `BadSignature`,
  `BadSignatureLength`, `PqcUnavailable` (no answer from the precompile), `EmptyReportHash`.
- No owner, no pause, no upgrade, nothing payable, like the ledger.
- `scripts/testnet` gets `deploy-seal` and `seal [path]` (default `ledger.defaultTarget`, the workshop 2 vault in
  draft and fixed form). `seal` reads `nonces` and `sealMessage` from the contract and stops if the bytes differ from
  the ones it builds; signs with the project account's ML-DSA-87 key (derived from the phrase in the file named by
  `SISIR_ACCOUNTS`, outside the repository); checks the signature locally; then records, in order: a forged
  signature (one byte changed, `eth_call`, must be `BadSignature`), the keyless account signing with its own
  unregistered key (`eth_call`, must be `NotQuantumReady`), the signed anchor (a one-transaction window scoped to
  SisirSeal), and the same signature sent again (`eth_call`, must be `BadSignature`). Evidence goes to
  `evidence/testnet.json` (`seal`, `seals`); the record keeps hashes of the message and signature, and the signature
  itself is in the transaction's calldata.
- Values live in `config/testnet.json` `seal` (artifact, `deployGas`, `anchorGas`) and the address in
  `config/app.json` `contracts.sisirSeal`.
- The playground lists the newest seals under the recent anchors, each marked "Signature checked on chain by
  pqcVerify" (both languages). It does not sign: QoreX signs transactions, and does not offer a page an ML-DSA-87
  signature over arbitrary bytes.
- A test lints both contracts with Sisir and expects no findings, and removes one check at a time from SisirSeal
  (nonce, chain id, the `pqcVerify` answer, `possessionProven`) to show the matching rule then reports.

## Consequences

- Foundry tests use a stand-in for both precompiles that does not compute ML-DSA-87; the real precompile is shown by
  the testnet run. The `scripts/testnet` tests sign and verify with real ML-DSA-87 keys from the SDK.
- A signed anchor costs more gas than a plain one: 4,627 bytes of calldata, a 2,592-byte key read and the
  verification.

## How to undo

Set `contracts.sisirSeal` to `""`: the playground hides the panel. Remove `SisirSeal.sol`, its test, `src/seal.ts`,
`test/seal.test.ts`, the two commands in `native.ts` and the `seal` blocks in both config files. A deployed SisirSeal
and its seals stay on chain.
