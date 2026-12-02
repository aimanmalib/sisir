# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). `SisirLedger` cannot be upgraded: a fix to a deployed
contract is a new deployment, listed here with its new address.

## [Unreleased]

### Changed

- The README, decision 0018 and the evidence say that QoreX's key registration (`68B9034D…`) is signed classically by
  design: the ML-DSA-87 key is not on chain until that transaction puts it there. Every later transaction carries the
  hybrid signature. Accounts and contract addresses in the playground's lists open the testnet explorer.

## [1.2.2] - 2026-12-02

### Added

- The panels fall back to the host's last good copy of the three on-chain lists when the public RPC read fails, and
  say when it was saved. `deploy/uptime.sh` writes the copy every 15 minutes and alerts once when the chain read fails
  (decision 0019).
- Evidence of a fresh account in the real QoreX extension (0.4.6) running the whole page on the testnet: QoreX's key
  registration `68B9034D…`, "Register my key" `DAD4C52A…`, the anchor `AD459E99…` and a QoreSign seal accepted by
  SisirSealV2 `21C47581…` (`evidence/qorex-real.json`, `evidence/seal-v2.json`). The README, decisions 0017 and 0018
  and the key step's text now state this as measured.

### Changed

- S003 no longer reports a call that reads only the key bytes when the same function has already checked
  `registered` and `possessionProven` for the same account (its own call, or a same-file helper that reverts or
  whose answer is required). A check of another account, or one in another transaction, still counts as missing; why
  is in `docs/rules.md`. Four new fixtures; the workshop draft still gives S003 on line 29 and S007 on line 31.

### Documentation

- Demo video: the key step and the QoreSign seal now show the real QoreX extension on a fresh account (the prompts
  and the transactions above), and the terminal shows the 1.2.2 CLI.

## [1.2.1] - 2026-12-02

### Documentation

- README: "Judges in 2 minutes" at the top (English and Malay) and a link to the 89-second demo video in the header.
- Demo video, GIF and screenshots regenerated from 1.2.1 and the live site. The video's key step now says it is shown
  with the QoreX test wallet.

### Changed

- Dates on the page are in UTC and say so. The QoreSign list is now called "Signed with QoreSign (signArbitrary)": no
  seal in it was signed by the QoreX extension yet. The key step's text and the README name a send from inside QoreX
  as the proven way to register a fresh account's key; "Register my key" is tested with the QoreX test wallet only.

## [1.2.0] - 2026-12-02

### Added

- `SisirSealV2`, a third contract next to `SisirSeal` and `SisirLedger`, which stay as they were. It checks the same
  key (`pqcKeyStatus`) and signature (`pqcVerify`) as v1, over the QoreSign message-signing-v1 bytes
  `"qorechain-msg-v1|" + chainId + "|" + data`, where `data` is `"0x"` + keccak256 of the seal payload. QoreX's
  `signArbitrary` produces that signature. Deployed on the testnet at `0x84d802687550fc0e9e585bbe3f3cf4d85acd4688`
  (decision 0017).
- "Sign and seal with QoreX" in the playground: `signArbitrary`, a simulation of `anchorSigned`, then one
  hybrid-signed `MsgCrossVMCall`. A list "Signed in QoreX" reads v2. English and Bahasa Melayu.
- `npm run seal-v2 -- deploy | run` in `scripts/testnet`: the page's module on the testnet, signed by the QoreX test
  wallet in its `planned` profile, with replay, forged, keyless and unprefixed signatures refused by the contract.
  Evidence in `evidence/seal-v2.json`.
- Tests against the official QoreSign test vectors (Foundry, and `scripts/testnet` with real ML-DSA-87); the
  end-to-end fake chain checks each seal with real ML-DSA-87.

### Changed

- S003 no longer reports a function that hands `registered` and `possessionProven` back to its caller (named
  returns or `return (a, b)`). It looks one hop out instead: each caller in the same file must read both, and a
  caller that drops one is reported on its call.
- S007 judges a message that is a parameter of the function calling `pqcVerify` (a verify library, a public check
  helper) at each caller in the same file. A public or external wrapper with no caller in the file gets a note at
  level `info`, which does not change the exit code. New fixtures for both rules; the workshop 2 draft still gives
  S003 on line 29 and S007 on line 31, and the official examples are unchanged.

### Fixed

- A fresh QoreX account (no ML-DSA-87 key on chain yet) pressing "Anchor this report" got no popup and "Something
  went wrong": QoreX 0.4.6 simulates the call before it registers the key, and the ledger refuses a keyless account.
  The page now checks the key first and offers "Register my key" (1 uqor to the account itself, so QoreX registers
  the key), then the anchor. The QoreX revert and an unfunded account get their own messages. Transaction hashes on
  the page open the testnet explorer (decision 0018).
- With no QoreX in the browser, the ledger band now shows the main route (one hybrid-signed Native transaction) and
  says where to get QoreX; the three-step EVM window route is only for a QoreX without the Native lane.

### Documentation

- A new 90-second demo video at the same address: CLI 1.2.0, the playground in English and Malay, an anchor signed in
  the real QoreX extension (`1B32FEC5…`), the key step, SisirSealV2 and its four refusals on chain.
- `docs/THREAT-MODEL.md`: what a Q-Day attacker holding only the secp256k1 key can and cannot do to each contract and
  lane. README: a checklist for judges with every transaction hash in full and linked, and the first anchor from the
  real QoreX extension (`evidence/qorex-real.json`).

## [1.1.0] - 2026-12-02

### Added

- `SisirSeal`, a second contract next to `SisirLedger`, which stays as it was. `anchorSigned` records a report only when
  the sender's key in `pqcKeyStatus` is a registered, possession-proven ML-DSA-87 key and `pqcVerify` accepts the
  report's signature over a message bound to the chain, the contract, the sender and the sender's nonce. A signature
  works once. Deployed on the testnet at `0x43315cc1ddeaca4f3064ac2dcac13cfc05a4ff69` (decision 0016).
- `npm run native -- deploy-seal` and `npm run native -- seal [path]` in `scripts/testnet`. `seal` signs with the
  project account's ML-DSA-87 key, checks its bytes against the contract's `sealMessage`, and records a forged
  signature, an account with no key and a replay, each refused by the contract. Seals 0 (the workshop 2 vault, draft
  and fixed) and 1 (the fixed vault) and the refusals are in `evidence/testnet.json`.
- The playground lists the newest signed reports under the recent anchors, each marked "Signature checked on chain by
  pqcVerify", in English and Bahasa Melayu. The address is `contracts.sisirSeal` in `config/app.json`.
- A test lints Sisir's own two contracts and expects no findings, then removes one check at a time from `SisirSeal`
  and expects the matching rule to report.
- The playground serves the demo video at `/video/sisir.mp4` from a read-only host folder, with byte ranges and no
  compression. `deploy/deploy.sh` checks the file's size and SHA-256 first (decision 0014).
- The playground masthead and footer link the demo video, in English and Bahasa Melayu. The README links it at the top,
  in "The playground" and in the Malay section.
- With a QoreX that signs Native transactions, the playground anchors a report with one hybrid-signed
  `MsgCrossVMCall` into `SisirLedger.anchor`, with no EVM window, so the flow finishes in QoreX today. Gas is
  `anchor.nativeAnchorGas` in `config/app.json` (decision 0015).
- `npm run wallet-run` in `scripts/testnet`: the same Native anchor on the testnet, signed by the QoreX wallet mock.
  Anchor 1 (block 10926121) and the first, out-of-gas try are in `evidence/wallet-native.json`.
- `scripts/release.sh` publishes the `CHANGELOG.md` section of the `package.json` version as the GitHub release, on
  the existing tag. The release title is `releaseTitle` in `config/repo.json`.

### Changed

- The 1.0.0 section lists its fixes under one "Fixed" heading. The fixes themselves are unchanged.

## [1.0.0] - 2026-11-23

### Changed

- CI pins `actions/checkout` v7.0.1 and `actions/setup-node` v7.1.0 by commit. Both run on Node 24.

### Fixed

- The testnet setup creates `evidence/` before its first write, so the first transfer is always recorded.
- S003 no longer flags a contract that decodes the raw `pqcKeyStatus` answer twice, for example the head first and
  the full answer after. All decodes of one answer are now judged together.
- Folder scans no longer skip a `lib`, `out` or `build` folder of your own, such as `contracts/lib/Math.sol`. These
  names are now skipped only inside a toolchain root (a folder with `foundry.toml`, `hardhat.config.*`,
  `truffle-config.js` or `package.json`). `node_modules` and `.git` are still skipped everywhere. The lists live in
  `src/cli/walk.json`.
- The wallet dialogs in the playground now fit a 320 px browser window on a computer. RainbowKit gave such a window its
  desktop dialog, at least 368 px wide, so the right side was cut off. Phones keep RainbowKit's bottom sheet unchanged.

### Added

- `brand/sisir-cover.png`, the 1920 x 1080 cover image, drawn by `scripts/cover-image.mjs` from the site's colours,
  fonts and a real playground screenshot. Size and byte limit live in `config/app.json` `cover`.
- `SisirLedger` on `qorechain-diana` at `0xd457db8651842898ca63784dfc006b6d85dacc50` (block 10607847), set in
  `config/app.json`. Anchor 0 is the report of `fixtures/workshop`; the same anchor from the keyless account reverts
  with `NotQuantumReady`. Both are in `evidence/testnet.json`.
- `npm run native -- deploy` and `npm run native -- anchor [path]` in `scripts/testnet`, each EVM transaction through
  a one-transaction EVM window.
- Testnet setup in `scripts/testnet`: one transfer of gas money to the project account, its ML-DSA-87 key with
  proof of possession, and a status view. Values in `config/testnet.json`, record in `evidence/testnet.json`.
- `evidence/testnet.json`: the project account's funding transfer and its registered ML-DSA-87 key on
  `qorechain-diana`, with transaction hashes and heights.
- `sisir` CLI: lints `.sol` files and folders, prints text, `JSON` or `SARIF` 2.1.0, and exits 1 on error-level
  findings and 2 on a parse or usage error. Installs from GitHub with `npx github:aimanmalib/sisir`.
- Eight rules, S001 to S008, for QoreChain's post-quantum precompiles and Cross-VM bridge, each with the official page
  it comes from, positive and negative fixtures, and a list of what it does not catch in `docs/rules.md`.
- The workshop 2 audit vault, first draft and fixed version, as fixtures: two findings on the draft, none on the fix.
- Report and source hashes shared by the CLI and the playground (`sisir-report/1`).
- `SisirLedger` contract: anchors a report hash only from an account with a registered post-quantum key and proof of
  possession. No owner, pause, upgrade or payable function. 14 Foundry tests.
- Playground at https://sisir.sasateguh.com, started from `create-qorechain-dapp` 0.14.0 (`viem-wagmi` template): the
  same rule engine in the browser, English and Bahasa Melayu, QoreX through RainbowKit, and the anchor flow (an EVM
  access window opened with a hybrid-signed `MsgOpenEVMWindow`, then `SisirLedger.anchor`).
- GitHub Action (`action.yml`): runs Sisir on given paths, uploads `SARIF` to code scanning, fails on error-level
  findings. Sisir's own CI uses it.
- Static site image with nginx, a deploy script with rollback, and a health watch.
- README, `AI_USAGE.md`, contributing guide, security policy, code of conduct, and decision records in
  `docs/decisions/`.
- Link preview card `web/public/og.png` (1200 x 630), drawn by `scripts/og-image.mjs` from the default language's
  title and description, the colour tokens and the logo. The address and card size live in `config/app.json` `site`.
- The page head now names the share card: title, description, Open Graph and Twitter tags are filled at build time
  from `config/app.json` `site` and the default language's `meta` text. The image URL carries a hash of the card.

[Unreleased]: https://github.com/aimanmalib/sisir/compare/v1.2.2...HEAD
[1.2.2]: https://github.com/aimanmalib/sisir/releases/tag/v1.2.2
[1.2.1]: https://github.com/aimanmalib/sisir/releases/tag/v1.2.1
[1.2.0]: https://github.com/aimanmalib/sisir/releases/tag/v1.2.0
[1.1.0]: https://github.com/aimanmalib/sisir/releases/tag/v1.1.0
[1.0.0]: https://github.com/aimanmalib/sisir/releases/tag/v1.0.0
