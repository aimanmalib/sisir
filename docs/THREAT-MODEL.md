# Threat model

What Sisir protects, against whom, and where it stops. Every claim points to a file, a test name or a transaction you
can check. Testnet only: nothing here holds value.

## The attacker this fest is about

**Q-Day attacker:** can recover any secp256k1 private key from its public key, so can sign anything an account signs
with its ordinary key. Cannot forge ML-DSA-87 (FIPS 204) signatures and does not hold the account's ML-DSA-87 key.

## What each part does against that attacker

| Part | Can the Q-Day attacker abuse it? | Why | Check it |
|---|---|---|---|
| SisirSealV2 (QoreX signs in the QoreSign format) | **No.** | `anchorSigned` reads the sender's key with `pqcKeyStatus` (registered, ML-DSA-87, 2,592 bytes, proof of possession) and checks a 4,627-byte ML-DSA-87 signature with `pqcVerify` over `"qorechain-msg-v1\|" + chainId + "\|" + data`; the data binds `block.chainid`, the contract, the account and its nonce, and the nonce moves on every seal | [`SisirSealV2.sol`](../contracts/src/SisirSealV2.sol) lines 94–110; Foundry `test_forgedSignatureIsRejected`, `test_replayedSignatureIsRejected`, `test_signatureByAnotherKeyIsRejected`, `test_signatureCannotBeUsedByAnotherAccount`, `test_rawPayloadSignatureIsRejected`, `test_keyWithoutProofOfPossessionIsRejected` in [`SisirSealV2.t.sol`](../contracts/test/SisirSealV2.t.sol) |
| SisirSeal (v1, script-signed) | **No.** | Same checks; the message is v1's own packed bytes (`SisirSeal:anchor:v1` ‖ chain ‖ contract ‖ account ‖ nonce ‖ report) | [`SisirSeal.sol`](../contracts/src/SisirSeal.sol) lines 84–100; `test_forgedSignatureIsRejected`, `test_replayedSignatureIsRejected`, `test_signatureForAnotherChainIsRejected` in [`SisirSeal.t.sol`](../contracts/test/SisirSeal.t.sol); on chain: the forged, keyless and replayed refusals in [`evidence/testnet.json`](../evidence/testnet.json) `seals` |
| SisirLedger, Native lane (what the playground uses) | **No.** | The anchor is one `MsgCrossVMCall` that QoreX signs with secp256k1 and ML-DSA-87 together; the chain checks both (`pqc_hybrid_verify status=verified`) | real QoreX anchor [`1B32FEC5…F0373C`](https://explore.qore.network/tx/1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C?network=testnet), extension `/qorechain.pqc.v1.PQCHybridSignature` |
| SisirLedger, EVM lane (fallback for wallets without the Native lane) | **Yes, while the account's own EVM window is open.** | Opening the window takes a hybrid-signed `MsgOpenEVMWindow`, but the EVM transactions inside it carry only an ordinary secp256k1 signature. An attacker who sees the window open can spend it first: one transaction, to the ledger only, for up to 600 blocks (`anchor.windowMaxTxs`, `anchor.windowBlocks` in [`config/app.json`](../config/app.json)). The worst they can do is a false anchor in the account's name. They cannot move funds: the ledger has no payable function and the window allows no other target | anchor 0 went this way: window `MsgOpenEVMWindow` [`A16A3BC1…2CF8A7`](https://explore.qore.network/tx/A16A3BC1071F757CD5AD75E0133443CC7A6849FA0F11D8E6AADF1CAD432CF8A7?network=testnet) (block 10607873), EVM anchor [`0xb3befb41…d0f343`](https://explore.qore.network/tx/0xb3befb410e8f3bb490e546494cb9d475d650161776740c0110a0313d88d0f343?network=testnet); `test_ledgerHoldsNoValue` in [`SisirLedger.t.sol`](../contracts/test/SisirLedger.t.sol) |
| SisirLedger without any window | **No.** | `anchor` reverts with `NotQuantumReady` unless `pqcKeyStatus` says `registered` and `possessionProven`; an account with no key cannot open a window at all | [`SisirLedger.sol`](../contracts/src/SisirLedger.sol) line 49; `test_accountWithoutKeyIsRejected`, `test_registeredWithoutProofIsRejected`; on chain: the keyless `eth_call` at block 10607871 in [`evidence/testnet.json`](../evidence/testnet.json) |

That last EVM-lane row is why SisirSeal exists: an anchor says "this account recorded this report", a seal says "this
account's ML-DSA-87 key signed this report", and only the second survives Q-Day on every lane.

## The ML-DSA-87 signing domain

QoreSign message-signing-v1 says a wallet must never sign raw bytes with the ML-DSA-87 key without a domain prefix.
SisirSeal v1 signs its own packed bytes from a script, which predates that rule; it is kept as a record and not
changed. SisirSealV2 signs only `"qorechain-msg-v1|qorechain-diana|" ‖ data`, the same bytes QoreX's `signArbitrary`
signs, and refuses a v1-style raw signature (`test_rawPayloadSignatureIsRejected`, `test_v1SignatureIsRejected`)
([decision 0017](decisions/0017-sign-and-seal-with-qorex.md)).

## The linter itself

- **It is a heuristic.** Eight syntax-level rules ([`docs/rules.md`](rules.md) lists what each one misses). No findings
  does not mean safe; Sisir complements the official auditor and an audit.
- **False positives and false negatives exist.** Wrappers that hand `pqcKeyStatus` or the `pqcVerify` message to a
  caller are judged at the caller (S003, S007), but a check spread across files can still be missed or misread.
- **Your code does not leave your machine.** The CLI and the GitHub Action read files locally; the Action uploads only
  the SARIF report to your repository's code scanning. The playground lints in the browser: no request carries the
  source. An anchor or seal puts two hashes and a findings count on chain, never the code.
- **Supply chain.** The Action's own steps pin third-party actions by commit SHA ([`action.yml`](../action.yml),
  [`ci.yml`](../.github/workflows/ci.yml)). Pin Sisir itself by commit SHA in your workflow too; the README example
  shows `@main` only for readability.

## Wallet and page

- The playground only ever asks QoreX to sign: an anchor `MsgCrossVMCall`, a 1 uqor send to yourself to register your
  key ([decision 0018](decisions/0018-register-the-key-before-the-first-anchor.md)), or a `signArbitrary` of a
  short hex string. QoreX shows each request before signing.
- Every call is simulated before the wallet is asked, so a refusal by the contract is explained without a popup.
- The site serves only static files (and `X-Frame-Options: DENY`); there is no account, cookie or server-side state to steal.

## Out of scope

Mainnet, real funds, denial of service on the testnet, a compromised QoreX extension, and bugs in the chain's own
precompiles.
