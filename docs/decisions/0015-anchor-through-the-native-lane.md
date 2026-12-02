# 0015. The playground anchors through the Native lane

- Status: accepted; the key point is changed by [0018](0018-register-the-key-before-the-first-anchor.md)
- Date: 2026-11-28
- Changes the last step of [0006](0006-anchor-flow.md)

## Context

[0006](0006-anchor-flow.md) built "Anchor this report" in three steps: connect QoreX, open an EVM window with a
hybrid-signed `MsgOpenEVMWindow`, then send `SisirLedger.anchor` as an EVM transaction. QoreX does not sign EVM
transactions yet, so with the real wallet the third step was always refused and the flow stopped halfway.

QoreX does sign Native transactions today. `window.qorex.native` declares the `signAndBroadcast` capability: the page
hands it protobuf-encoded messages, QoreX shows them, adds the hybrid secp256k1 + ML-DSA-87 signature and broadcasts.
A `MsgCrossVMCall` from the Native lane runs an EVM contract call with no EVM window, and the contract sees
`msg.sender` as the EVM form of the Native signer. My other entry, Mentari, retires certificates this way from QoreX
(its decision 0042). SisirLedger needs nothing new: `anchor` checks `pqcKeyStatus(msg.sender)`, and that answers for
the Native account's key.

## Decision

- When QoreX declares `signAndBroadcast`, the ledger band has two steps: connect, then "Anchor from QoreX". The page
  reads the Native account with `native.getKey`, builds one `MsgCrossVMCall` into `SisirLedger.anchor(reportHash,
  sourceHash, findings)` (`web/src/anchor/anchorCall.ts`) and sends it with `qorexSignAndBroadcast`
  (`web/src/anchor/nativeAnchor.ts`). The result shows the block, whether the ML-DSA-87 layer is in the transaction,
  and the account the ledger recorded.
- When the account already has a proven key, the page simulates the call first, so a ledger refusal is explained
  before the wallet asks. An account with no key skips the simulation: QoreX registers the key in its own
  transaction before it sends the anchor.
- The message is encoded in the page, with the protobuf writers shared with the window message
  (`web/src/anchor/proto.ts`), so the site does not ship the chain SDK. A `scripts/testnet` test checks the bytes
  against `@qorechain/sdk`.
- Gas is `anchor.nativeAnchorGas` in `config/app.json` (1,000,000). The window keeps `anchor.nativeGasLimit`
  (400,000), so its fee does not grow.
- A QoreX without `signAndBroadcast` keeps the three steps of 0006.
- `npm run wallet-run` in `scripts/testnet` runs the same route on the testnet: the QoreX wallet mock in its
  `current` profile signs, on its own account of the shared phrase (`config/testnet.json` `walletRun`), and the run
  writes `evidence/wallet-native.json`. The project account sends that account its gas money when it runs low.

## Consequences

- On 28 November 2026 the first run funded the wallet account (`4E2CE366…`), the mock registered its key
  (`C3F825A7…`), and the anchor at 400,000 gas ran out of gas inside the cross-VM call (`B0092FEF…`, code 11, 446,949
  gas used); nothing was anchored. With `nativeAnchorGas` the second run anchored: `D6E26BAC…`, block 10926121,
  code 0, `PQCHybridSignature` extension, anchor 1 recorded for `0x672645194b16947e7a117efca4978d26b4df7767`,
  447,052 gas used.
- The signer was the wallet mock, whose `current` profile is published as what QoreX does today. I have not run it
  with the real QoreX extension.
- A judge's wallet needs testnet QOR: 0.15 QOR for the anchor (the whole gas limit at 0.15 uqor per gas), plus about
  0.06 QOR the first time, when QoreX registers the key.
- The e2e suite drives the Native lane with both mock profiles against a fake chain that reads the anchor out of the
  signed `MsgCrossVMCall`.

## How to undo

Make `nativeSender()` in `web/src/anchor/nativeAnchor.ts` return `null`: the band goes back to the three steps of
0006. Remove `anchor.nativeStep`, `nativeHint`, `anchoredNoBlock` and `nativeAccount` from both locale files.
