# 0017. SisirSealV2: the account signs the seal in QoreX, in the QoreSign message format

- Status: accepted
- Date: 2026-12-02
- Adds to [0016](0016-signed-reports-in-sisirseal.md); SisirSeal (v1) and SisirLedger are unchanged

## Context

SisirSeal v1 checks an ML-DSA-87 signature over its own packed bytes (`SisirSeal:anchor:v1` ‖ chain ‖ contract ‖
account ‖ nonce ‖ report). Only a script holding the key can make that signature: QoreX never signs raw bytes with
the ML-DSA-87 key. QoreSign message-signing-v1 (status stable, `qorechain/qoresign` `spec/message-signing-v1.md`) says
every ML-DSA-87 signature an account makes starts with a domain of its own, and that a wallet must never sign raw bytes
without one. For `signArbitrary(chainId, signer, data)` the ML-DSA-87 part is
`ML-DSA-87.Sign(sk, "qorechain-msg-v1|" + chainId + "|" ‖ data)`. The specification says QoreX signs this way; I have
since seen it from the QoreX extension itself: on 2 December 2026 at 17:07 UTC QoreX 0.4.6 signed a seal on the live page that SisirSealV2 accepted (`21C47581CD1FC9938F035BEF829279A1F5F9EFC2DDAB4F350252F5049706E833`, block 11157933). The published test double `@qorechain/qorex-wallet-mock@0.1.0` does it in its `planned` profile and
refuses it in `current` ("signArbitrary not yet supported").

## Decision

- A third contract, `contracts/src/SisirSealV2.sol`, next to v1. Same checks and errors as v1 (`pqcKeyStatus`:
  registered, ML-DSA-87, 2,592 bytes, possession proven; `pqcVerify`; 4,627-byte signature; nonce per account), with
  one change: the signed message.
  - `sealPayload(account, report, source, findings)` = `SisirSeal:anchor:v2` ‖ `block.chainid` ‖ contract ‖ account ‖
    nonce ‖ report ‖ source ‖ findings, packed.
  - `sealData(...)` = the text `"0x"` + 64 lowercase hex digits of keccak256(payload). This is what the page passes to
    `signArbitrary`, so the wallet shows a short hash, not binary.
  - `sealMessage(...)` = `qoreSignMessage(bytes(sealData))` = `"qorechain-msg-v1|"` ‖ `nativeChainId` ‖ `"|"` ‖ data.
  - `nativeChainId` is a constructor argument, checked against message-signing-v1's alphabet (letters, digits, `.`,
    `_`, `-`), so the prefix always ends at the second `|`.
- The playground gets "Sign and seal with QoreX" under the anchor steps (`web/src/anchor/sealV2.ts`,
  `components/SignSeal.tsx`): read `isQuantumReady`, `sealData`, `nonces`; `signArbitrary`; take `pq.signature`;
  simulate `anchorSigned` (the precompiles run in the simulation, so a bad signature is explained before the wallet is
  asked to send); send one `MsgCrossVMCall` into `anchorSigned` with `signAndBroadcast`, as the Native anchor does
  (decision 0015). A second list, "Signed with QoreSign (signArbitrary)", reads v2 (renamed from "Signed in QoreX" on 2 December: no seal in it was signed by the extension yet). Both languages.
- `scripts/testnet/seal-v2.ts` (`npm run seal-v2 -- deploy | run`) deploys v2 from the project account and runs the
  page's own module on the testnet with the QoreX mock in profile `planned` on the walletRun account; then it reads
  four refusals with `eth_call`: replayed, forged (one byte), keyless account, and the project key signing the data
  without the QoreSign prefix. Evidence: `evidence/seal-v2.json`. Settings: `config/testnet.json` `sealV2`,
  `config/app.json` `contracts.sisirSealV2` and `anchor.nativeSealGas`.
- Tests: Foundry checks `qoreSignMessage` against both cases of the official vectors and that v1 signatures and
  unprefixed signatures fail; `scripts/testnet` checks the vectors with real ML-DSA-87, and that the mock (`planned`)
  returns exactly the vector signature; the e2e fake chain checks every seal with real ML-DSA-87 over the QoreSign
  message.

## Consequences

- What the testnet shows is the page's code path signed by the QoreX test double in its `planned` profile, not the
  QoreX extension. A seal from the extension is the owner's step; until then the README says so.
- A QoreX build that still refuses `signArbitrary` gets a plain message in the panel; anchoring is unaffected.
- The seal is a Native transaction that carries 4,627 bytes of signature in calldata; it used 760,395 gas on the
  testnet, and `nativeSealGas` is 1,200,000.

## How to undo

Set `contracts.sisirSealV2` to `""`: the playground hides the button and the list. Remove `SisirSealV2.sol`, its
test, `web/src/anchor/sealV2.ts`, `components/SignSeal.tsx`, `e2e/seal-v2.spec.ts`, `scripts/testnet/seal-v2.ts`,
`src/sealV2.ts`, `test/sealV2.test.ts` and the `sealV2` / `seal2` blocks in config and locales. The deployed contract
and its seals stay on chain.
