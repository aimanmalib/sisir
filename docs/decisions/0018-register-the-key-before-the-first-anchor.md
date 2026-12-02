# 0018. Register the ML-DSA-87 key before the first anchor from QoreX

- Status: accepted
- Date: 2026-12-02
- Changes one point of [0015](0015-anchor-through-the-native-lane.md)

## Context

[0015](0015-anchor-through-the-native-lane.md) said an account with no ML-DSA-87 key could skip the simulation,
because QoreX registers the key in its own transaction before it sends the anchor. That came from the wallet mock.

On 2 December 2026 a fresh account in the real QoreX extension (0.4.6, testnet "diana") pressed "Anchor this report"
on sisir.sasateguh.com. No popup appeared, and the page said "Something went wrong". The error from
`window.qorex.native.signAndBroadcast` was:

> Transaction rejected by the network (crossvm 14): failed to execute message; message index: 0: execution
> reverted: EVM contract execution failed

QoreX simulates a dApp's `MsgCrossVMCall` before it registers the key. SisirLedger refuses an account without a
proven key (`NotQuantumReady`), so the simulation reverts and QoreX gives up before it asks the user. After a send
from inside QoreX registered the key (`5D759164A52A79FFCBA2B229EE57D5717E649C33C05B7E4DAB3A9C8CA166570F`), the same
button showed the QoreX popup and anchored:
[`1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C`](https://explore.qore.network/tx/1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C?network=testnet),
block 11146722.

## Decision

- `anchorFromNative` reads `isQuantumReady` and, when it is false, throws `KeyMissingError` before QoreX is asked.
  Every anchor is simulated first.
- The Native anchor step then shows "Register my key": one `cosmos.bank.v1beta1.MsgSend` of `anchor.keySetup.amount`
  `anchor.keySetup.denom` (1 uqor) from the account to itself, at `anchor.keySetup.gas` (`config/app.json`). A bank
  send has no contract to simulate, so QoreX registers the key first and then signs the send with both keys. After
  it, the page asks the user to anchor again.
- The message is encoded in the page (`web/src/anchor/keySetup.ts`); a `scripts/testnet` test checks the bytes against
  `@qorechain/sdk`.
- `classifyAnchorError` names the QoreX revert above (`reverted`, with the advice "send any amount from inside QoreX")
  and an unfunded account (`unfunded`, "use the faucet"), instead of the generic failure.

## Consequences

- A judge with a fresh QoreX account sees why, before anything is sent, and two ways out: a send of any amount from
  inside QoreX (measured: that is how `5D759164…` registered the key), or the page's "Register my key".
- Measured with the real QoreX extension on 2 December 2026, 17:06 UTC, on an account never used before: the page
  stopped before the wallet; "Register my key" brought up the QoreX prompt "wants to send 1uqor to <self>" (fee 0.06
  QOR); QoreX sent its own `MsgRegisterPQCKeyV2`, signed classically by design since the key is not yet on chain (`68B9034DC75DE8DF41497F7233DC5AF5BBC068E0F21C72B17E6E08D6B3C6FF2B`,
  block 11157892) and then the send (`DAD4C52A007442BC3EB1FBFB461C58D0CA3B6BB58C8BE2AA8D27628C03BDDC54`); the anchor
  that followed ran (`AD459E994A2BA1538FE9E44077C3872C1D93CABAEFFE59E899E0A827FA6B394E`). So QoreX 0.4.6 does register
  the key before a dApp's bank send; only contract calls are simulated first (`evidence/qorex-real.json`).
- The key step costs about 0.06 QOR (400,000 gas at 0.15 uqor per gas) plus QoreX's own registration transaction.

## How to undo

In `web/src/anchor/nativeAnchor.ts` replace the `KeyMissingError` line with `if (ready)` before the simulation, and
remove `<KeySetup>` from `web/src/components/AnchorPanel.tsx`.
