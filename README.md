<p align="center"><img src="brand/logo-512.png" width="112" height="112" alt="Sisir"></p>

<h1 align="center">Sisir</h1>

<p align="center"><a href="https://github.com/aimanmalib/sisir/actions/workflows/ci.yml"><img src="https://github.com/aimanmalib/sisir/actions/workflows/ci.yml/badge.svg" alt="CI"></a> <a href="https://github.com/aimanmalib/sisir/blob/main/LICENSE"><img src="https://img.shields.io/badge/licence-Apache--2.0-2e6a3b" alt="Licence: Apache-2.0"></a> <img src="https://img.shields.io/badge/QoreChain-Diana%20testnet-1e201e" alt="QoreChain Diana testnet"> <img src="https://img.shields.io/badge/category-Quantum%20Pass-e6cc8a" alt="Category: Quantum Pass"></p>

<p align="center"><b>A linter for QoreChain Solidity. It catches post-quantum mistakes before you deploy.</b> · <i>Linter untuk Solidity QoreChain. Ia menangkap kesilapan pasca-kuantum sebelum anda deploy.</i><br>
<a href="https://sisir.sasateguh.com"><b>playground</b></a> · <a href="https://sisir.sasateguh.com/video/sisir.mp4">▶︎ demo video, 89 s</a> · <a href="#try-it">try it</a> · <a href="#the-eight-rules">the eight rules</a> · <a href="#limits">limits</a> · <a href="AI_USAGE.md">AI usage</a> · <a href="CHANGELOG.md">changelog</a> · <a href="#bahasa-melayu">Bahasa Melayu</a><br>
Built in Malaysia by <a href="https://aimanmalib.com">Aiman Malib</a> · <a href="https://sasateguh.com">Sasa Teguh</a></p>

<p align="center"><img src="docs/images/terminal.gif" width="760" alt="A terminal runs Sisir on the first draft of the workshop 2 vault and gets two errors, S003 and S007, each with a fix and a link to the QoreChain docs. Then it runs Sisir on the fixed vault and gets no findings."></p>

The fest FAQ says jurors check post-quantum calls in Solidity by hand. Sisir does that check with one command.

QoreChain gives Solidity contracts precompiles for post-quantum keys and signatures (`pqcKeyStatus`, `pqcVerify`) and
a bridge to the Native lane at `0x…0901`. The docs and the workshops list the ways these go wrong: trusting a key
without proof of possession, ignoring the result of `pqcVerify`, signing a message that can be replayed, calling the
bridge with the wrong kind of call. Sisir reads your contracts and flags eight of these mistakes. Every finding gives
the file and line, one sentence on the problem, one sentence on the fix, and a link to the official page it comes from.

I built Sisir for Build Before Q-Day: The QoreChain Developer Fest, in the Quantum Pass category. It complements the
official AI auditor. It does not replace an audit.

## Judges in 2 minutes

1. Watch the [▶︎ demo video, 89 s](https://sisir.sasateguh.com/video/sisir.mp4) (MP4, English captions in the video).
2. Open [sisir.sasateguh.com](https://sisir.sasateguh.com): the workshop 2 draft shows S003 on line 29 and S007 on line 31.
3. Or run `npx github:aimanmalib/sisir fixtures/workshop` in a clone: 2 errors, exit code 1.
4. Check the table below: each Quantum Pass requirement and where to see it. Every hash is in full and opens the
   testnet explorer.

| Requirement | Proof |
|---|---|
| Starts from `create-qorechain-dapp` | first commit of `web/` [`25dbb74`](https://github.com/aimanmalib/sisir/commit/25dbb74) is its unchanged output ([the command](#the-playground), [decision 0003](docs/decisions/0003-web-scaffold.md)) |
| QoreX integration | connect with `@qorechain/qorex-rainbowkit` ([`web/src/wagmi.ts:15`](web/src/wagmi.ts)); Native anchor with `qorexSignAndBroadcast` ([`web/src/anchor/nativeAnchor.ts:46`](web/src/anchor/nativeAnchor.ts)); QoreSign `signArbitrary` ([`web/src/anchor/sealV2.ts:98`](web/src/anchor/sealV2.ts)) |
| **Real QoreX extension, fresh account, end to end** | QoreX 0.4.6, an account never used before, on the live page: QoreX's key registration [`68B9034DC75DE8DF41497F7233DC5AF5BBC068E0F21C72B17E6E08D6B3C6FF2B`](https://explore.qore.network/tx/68B9034DC75DE8DF41497F7233DC5AF5BBC068E0F21C72B17E6E08D6B3C6FF2B?network=testnet) (block 11157892) → **Register my key** [`DAD4C52A007442BC3EB1FBFB461C58D0CA3B6BB58C8BE2AA8D27628C03BDDC54`](https://explore.qore.network/tx/DAD4C52A007442BC3EB1FBFB461C58D0CA3B6BB58C8BE2AA8D27628C03BDDC54?network=testnet) → **Anchor** [`AD459E994A2BA1538FE9E44077C3872C1D93CABAEFFE59E899E0A827FA6B394E`](https://explore.qore.network/tx/AD459E994A2BA1538FE9E44077C3872C1D93CABAEFFE59E899E0A827FA6B394E?network=testnet) (block 11157911) → **Sign and seal** with `signArbitrary`, checked by `pqcVerify` in SisirSealV2 [`21C47581CD1FC9938F035BEF829279A1F5F9EFC2DDAB4F350252F5049706E833`](https://explore.qore.network/tx/21C47581CD1FC9938F035BEF829279A1F5F9EFC2DDAB4F350252F5049706E833?network=testnet) (block 11157933). The key registration is signed classically by design (`pqc_hybrid_classical_only`): the ML-DSA-87 key does not exist on chain until that transaction puts it there. Every transaction after it (Register my key, Anchor, Sign and seal) carries the hybrid ML-DSA-87 signature, verified on chain: code 0, `PQCHybridSignature`, `pqc_hybrid_verify status=verified` ([`evidence/qorex-real.json`](evidence/qorex-real.json) `fresh_account_run`) |
| **Real QoreX extension, first run** | QoreX 0.4.6 anchor [`1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C`](https://explore.qore.network/tx/1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C?network=testnet), block 11146722, `MsgCrossVMCall` + `PQCHybridSignature`, `pqc_hybrid_verify status=verified`; QoreX's own key registration [`5D759164A52A79FFCBA2B229EE57D5717E649C33C05B7E4DAB3A9C8CA166570F`](https://explore.qore.network/tx/5D759164A52A79FFCBA2B229EE57D5717E649C33C05B7E4DAB3A9C8CA166570F?network=testnet) ([`evidence/qorex-real.json`](evidence/qorex-real.json)) |
| ML-DSA-87 key registration with proof of possession | project account [`623FAF6DB62E932F0555F5C8C9BF0919152512636541CF08DCB9E82F10D5E861`](https://explore.qore.network/tx/623FAF6DB62E932F0555F5C8C9BF0919152512636541CF08DCB9E82F10D5E861?network=testnet), block 10607084, `MsgRegisterPQCKeyV2` |
| Hybrid-signed transactions | EVM window `MsgOpenEVMWindow` [`A16A3BC1071F757CD5AD75E0133443CC7A6849FA0F11D8E6AADF1CAD432CF8A7`](https://explore.qore.network/tx/A16A3BC1071F757CD5AD75E0133443CC7A6849FA0F11D8E6AADF1CAD432CF8A7?network=testnet); wallet-native anchor (test wallet) [`D6E26BAC540B11206870CAA3FB1B0F57B645672419D8C617A018D5FD0AB10D26`](https://explore.qore.network/tx/D6E26BAC540B11206870CAA3FB1B0F57B645672419D8C617A018D5FD0AB10D26?network=testnet); QoreSign seal [`1F830E1B525272679C579A0235773BD8731242D7085A957398C4A289A4E403FF`](https://explore.qore.network/tx/1F830E1B525272679C579A0235773BD8731242D7085A957398C4A289A4E403FF?network=testnet) |
| Contracts on the testnet | SisirLedger [`0xd457db8651842898ca63784dfc006b6d85dacc50`](https://explore.qore.network/address/0xd457db8651842898ca63784dfc006b6d85dacc50?network=testnet) · SisirSeal [`0x43315cc1ddeaca4f3064ac2dcac13cfc05a4ff69`](https://explore.qore.network/address/0x43315cc1ddeaca4f3064ac2dcac13cfc05a4ff69?network=testnet) · SisirSealV2 [`0x84d802687550fc0e9e585bbe3f3cf4d85acd4688`](https://explore.qore.network/address/0x84d802687550fc0e9e585bbe3f3cf4d85acd4688?network=testnet) |
| `pqcKeyStatus` / `pqcVerify` in Solidity | [`SisirLedger.sol:65`](contracts/src/SisirLedger.sol) (`isQuantumReady`), [`SisirSeal.sol:95`](contracts/src/SisirSeal.sol) and [`SisirSealV2.sol:105`](contracts/src/SisirSealV2.sol) (`pqcVerify`) |
| On-chain refusals | keyless anchor `NotQuantumReady` at block 10607871; forged, keyless and replayed seals `BadSignature` / `NotQuantumReady` ([`evidence/testnet.json`](evidence/testnet.json), [`evidence/seal-v2.json`](evidence/seal-v2.json)) |
| Anchors and seals | anchor 0 [`0xb3befb410e8f3bb490e546494cb9d475d650161776740c0110a0313d88d0f343`](https://explore.qore.network/tx/0xb3befb410e8f3bb490e546494cb9d475d650161776740c0110a0313d88d0f343?network=testnet); seal 0 [`0x19e9c32c065fed4386426afc0c6ba17c73b4c13fc4ac12cc68a1dadba0d9ce1b`](https://explore.qore.network/tx/0x19e9c32c065fed4386426afc0c6ba17c73b4c13fc4ac12cc68a1dadba0d9ce1b?network=testnet); seal 1 [`0x466fdbf7bbf0c3ffd1682274425f66f2a7ab5d18818b67f8de5fab76ff3115a6`](https://explore.qore.network/tx/0x466fdbf7bbf0c3ffd1682274425f66f2a7ab5d18818b67f8de5fab76ff3115a6?network=testnet) |
| Code on chain = this repo's Foundry build | SisirLedger `0xbb0973b47bfe5fd5dd398d63163c90e925a42749ca69d76266be8cad697a282d`, SisirSeal `0x51bd75b9d6305e9f870828ce5181a45faa584a62e2e6ef8c107060b4664de7ab`, SisirSealV2 `0xb291a869c91c7cb409dc7378a2c8c830fe3bbca04b02f14938d2b94a1dbab82e` (keccak of runtime code; compare `cast code` with `forge inspect … deployedBytecode`) |
| Threat model | [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md) |

**Testing with your own QoreX:** a fresh account has no ML-DSA-87 key yet, and the page says so before anything is
sent. Press **Register my key** (1 uqor to yourself; QoreX registers the key first, measured above), then **Anchor this
report**, then **Sign and seal with QoreX**. Sending any amount from inside QoreX also registers the key. Fees: about 0.15 testnet QOR for an anchor, 0.18 for a QoreSign seal, and a little for the key step.

## Try it

You need Node.js 20.10 or later. From the folder that holds your contracts:

```sh
npx github:aimanmalib/sisir contracts/
```

npm installs Sisir from this repository and builds it on the way. Pass any mix of `.sol` files and folders.
In a folder, Sisir skips `node_modules` and `.git`, and skips dependency and build folders such as `lib`, `out` and
`artifacts` only next to `foundry.toml`, `hardhat.config.*` or `package.json`. Name a folder to lint it anyway.

```text
Usage: sisir [options] <file-or-folder>...

Options:
  -f, --format <text|json|sarif>  output format (default: text)
      --no-color                  plain text output
  -v, --version                   print the version
  -h, --help                      print this help

Exit codes: 0 no error-level findings, 1 error-level findings, 2 parse or usage error.
```

The exit code makes it a CI step: the job fails when there is an error. `--format sarif` writes `SARIF` 2.1.0, which
GitHub code scanning and most editors read. `--format json` gives the same findings for your own scripts.

### In GitHub Actions

Sisir is also a composite Action. It prints the findings in the job log, uploads the `SARIF` report to code scanning
so each finding shows on its line in a pull request, and fails the step on an error-level finding.

```yaml
permissions:
  contents: read
  security-events: write
steps:
  - uses: actions/checkout@v4
  - uses: aimanmalib/sisir@main # pin a commit SHA in your own workflow
    with:
      paths: contracts/src
```

Inputs: `paths` (spaces or new lines, default `.`), `upload-sarif` (default `true`, skipped on pull requests from
forks), `category` (default `sisir`), `fail-on-error` (default `true`). Outputs: `exit-code` and `sarif-file`. The
runner needs Node.js 20.10 or later, which GitHub's Ubuntu runners have. Sisir's own CI runs the Action on
`contracts/src` and checks that the workshop draft fails it.

To work on Sisir itself:

```sh
git clone --recurse-submodules https://github.com/aimanmalib/sisir.git
cd sisir
npm ci
node dist/cli.js fixtures/workshop
```

Or open the [playground](https://sisir.sasateguh.com): paste or upload a `.sol` file and the findings appear in the
browser. Your code is not sent to a server.

## The eight rules

| Id | Level | Catches | Source |
|---|---|---|---|
| S001 | warning | A precompile address written in mixed case | [build.qorechain.io/faq](https://build.qorechain.io/faq) |
| S002 | error | A low-level call to a precompile that uses the return data without checking its length | [EVM precompiles](https://docs.qorechain.io/developer-guide/evm-precompiles) |
| S003 | error | A `pqcKeyStatus` result used without checking `registered` and `possessionProven` | [EVM precompiles](https://docs.qorechain.io/developer-guide/evm-precompiles) |
| S004 | error | The result of `pqcVerify` is ignored, or only the call status is read | [Workshop 2](https://docs.qorechain.io/build-before-qday/workshop-2) |
| S005 | error | The bridge at `0x…0901` called with `staticcall`, `delegatecall` or value | [Cross-VM reference](https://docs.qorechain.io/developer-guide/cross-vm-reference) |
| S006 | warning | A bridge payload built by concatenating a `string` or `bytes` parameter the function never validates | [Workshop 3](https://docs.qorechain.io/build-before-qday/workshop-3) |
| S007 | error | A message checked by `pqcVerify` that does not bind `block.chainid`, `address(this)` or a changing counter | [Workshop 2](https://docs.qorechain.io/build-before-qday/workshop-2) |
| S008 | error | Value sent to a precompile address | [EVM precompiles](https://docs.qorechain.io/developer-guide/evm-precompiles) |

[`docs/rules.md`](docs/rules.md) explains each rule, with what it does not catch. Every rule has at least two
positive and two negative cases in [`fixtures/rules/`](fixtures/rules), and a test that names the rule. The rule text,
level and link live in [`src/rules/catalog.json`](src/rules/catalog.json); the precompile and bridge addresses live in
[`src/rules/qorechain.json`](src/rules/qorechain.json). There is no general Solidity rule here. Other tools already
cover those.

## Before and after: the workshop 2 vault

Workshop 2 of the fest audits a small vault with the official auditor and then fixes it. I copied both versions
unchanged into [`fixtures/workshop/`](fixtures/workshop) (Apache-2.0, credited in [`NOTICE`](NOTICE)).

| File | Errors | Warnings | Findings |
|---|---|---|---|
| `QDayVault_v0_buggy.sol` (first draft) | 2 | 0 | S003 line 29, S007 line 31 |
| `QDayVault_v1_fixed.sol` (fixed) | 0 | 0 | none |

Both draft findings match the workshop's own audit notes. S007 is the replay finding: the signed message does not bind
the chain, the contract or a nonce. S003 is the key check the notes list as fixed. The other draft findings in those
notes are general Solidity issues, which I leave to other tools. `test/workshop.test.ts` checks these numbers and the
file hashes on every run.

Sisir also ran over every Solidity file in the official examples repository: 10 files, and the only findings are the
two on the workshop 2 draft. The cross-VM checkout from workshop 3 is clean, and the playground offers it as an
example. [`docs/official-examples.md`](docs/official-examples.md) has the table and the command.

## The playground

[sisir.sasateguh.com](https://sisir.sasateguh.com) runs the same rule engine as the CLI, bundled for the browser. It
opens on the workshop draft, with each finding tied to its line. You can load the fixed vault, edit the code, paste
your own, or upload a file. It is in English and Bahasa Melayu. The 90-second
[demo video](https://sisir.sasateguh.com/video/sisir.mp4) (MP4) walks through it, including an anchor signed in the real
QoreX extension, and the masthead links to it too.

<p align="center"><img src="docs/images/screenshot-desktop.png" width="640" alt="The Sisir playground on desktop: the workshop 2 draft vault on the left with two findings tied to lines 29 and 31, and the inspection register for S001 to S008 on the right"> <img src="docs/images/screenshot-mobile.png" width="180" alt="The same playground on an iPhone, with the summary of findings above the code"></p>

The playground starts from the Quantum Pass scaffold. The first commit of `web/`,
[`25dbb74`](https://github.com/aimanmalib/sisir/commit/25dbb74), is the unchanged output of:

```sh
npx create-qorechain-dapp@0.14.0 web --template viem-wagmi --network testnet --package-manager npm --yes --no-install
```

[`docs/decisions/0003-web-scaffold.md`](docs/decisions/0003-web-scaffold.md) records the version, the date and how to
check it. Later commits build on that scaffold and never rewrite it.

Below the code there is a ledger band. It connects QoreX through RainbowKit. QoreX does not sign EVM transactions
yet, so the page sends the anchor as one hybrid-signed Native transaction: a `MsgCrossVMCall` that runs
`SisirLedger.anchor(reportHash, sourceHash, findings)`, with no EVM window
([decision 0015](docs/decisions/0015-anchor-through-the-native-lane.md)). A wallet without that Native capability gets
the older path: a hybrid-signed `MsgOpenEVMWindow`, then the EVM call.
If the public RPC is down, the panels show the copy the host saved within the last 15 minutes, with its time
([decision 0019](docs/decisions/0019-last-good-copy-of-the-chain-lists.md)).
The report hash leaves out the message text, so the English and Malay reports give the same hash, and the CLI computes
it the same way ([`src/report/hash.ts`](src/report/hash.ts)). Recent anchors are read from the public EVM RPC, with no
wallet needed. [`docs/decisions/0006-anchor-flow.md`](docs/decisions/0006-anchor-flow.md) has the details.

## SisirLedger

[`contracts/src/SisirLedger.sol`](contracts/src/SisirLedger.sol) keeps a public record of inspections. `anchor` only
accepts an account that is quantum-ready: it reads `pqcKeyStatus` and requires both `registered` and
`possessionProven`, and it treats an empty answer from the precompile as a refusal. It emits `Anchored` and keeps the
latest anchors for reading. It has no owner, no pause, no upgrade and no payable function. Sisir reports no findings
on it.

On the QoreChain testnet (`qorechain-diana`, EVM chain id 9800) I deployed it from the project account
`0x35D2B041f578b6A627681e2dbc911405aB47d503`, which holds an ML-DSA-87 key with proof of possession:

| What | Value |
|---|---|
| SisirLedger | `0xd457db8651842898ca63784dfc006b6d85dacc50`, block 10607847, tx [`0xbcf4b982860572222c756b730f6885ab6c93ca1705ea50aed56d0ed56023365b`](https://explore.qore.network/tx/0xbcf4b982860572222c756b730f6885ab6c93ca1705ea50aed56d0ed56023365b?network=testnet) |
| Anchor 0 | `fixtures/workshop` (2 files, 2 findings), block 10607876, tx [`0xb3befb410e8f3bb490e546494cb9d475d650161776740c0110a0313d88d0f343`](https://explore.qore.network/tx/0xb3befb410e8f3bb490e546494cb9d475d650161776740c0110a0313d88d0f343?network=testnet) |
| Refused | the same anchor from `0x6BB1152BB1720EEDBD0e7753874F78eF82E77d68`, an account with no key: `NotQuantumReady` |

Each EVM transaction went through an EVM access window for one transaction, opened by a hybrid-signed
`MsgOpenEVMWindow`. The anchor's window allowed the ledger address only. Full hashes, heights and gas used are in
[`evidence/testnet.json`](evidence/testnet.json). The refusal is an `eth_call` at block 10607871, because an account
with no key cannot open a window to send a transaction at all.
[`scripts/testnet`](scripts/testnet) did all of it ([decision 0013](docs/decisions/0013-ledger-deploy-and-anchor.md)).

Anchor 1 took the playground's route. `npm run wallet-run` in `scripts/testnet` built the same `MsgCrossVMCall` the page
builds and had the official QoreX test wallet (`@qorechain/qorex-wallet-mock`, profile `current`) sign it, from a fresh
account. The wallet registered the account's ML-DSA-87 key in its own transaction first. The anchor landed in block
10926121 (Cosmos tx [`D6E26BAC540B11206870CAA3FB1B0F57B645672419D8C617A018D5FD0AB10D26`](https://explore.qore.network/tx/D6E26BAC540B11206870CAA3FB1B0F57B645672419D8C617A018D5FD0AB10D26?network=testnet), code 0, with the `PQCHybridSignature` extension), recorded for the wallet's
account `0x672645194b16947e7a117efca4978d26b4df7767`. It used 447,052 gas; the first try at 400,000 ran out of gas
and anchored nothing. Both are in [`evidence/wallet-native.json`](evidence/wallet-native.json).

## SisirSeal: reports signed with ML-DSA-87, checked on chain

[`contracts/src/SisirSeal.sol`](contracts/src/SisirSeal.sol) sits next to the ledger, which is unchanged. Its
`anchorSigned(reportHash, sourceHash, findings, signature)` records a report only when the contract itself checks
two things:

1. `pqcKeyStatus` says the sender's key is registered, is ML-DSA-87, is 2,592 bytes and has a proof of possession;
2. `pqcVerify` accepts the 4,627-byte signature over `sealMessage`: the tag `SisirSeal:anchor:v1`, `block.chainid`, the
   contract address, the sender, the sender's nonce, and the report hash, source hash and number of findings.

The nonce moves on every seal, so each signature works once. The message carries the chain, the contract and a
counter, which is what Sisir's own rule S007 asks for, and Sisir reports no findings on the contract. A test removes
one check at a time (the nonce, the chain id, the `pqcVerify` answer, `possessionProven`) and the matching rule
then reports ([`test/own-contracts.test.ts`](test/own-contracts.test.ts)).

`npm run native -- seal` in `scripts/testnet` signs the report with the project account's ML-DSA-87 key, which it
derives from a phrase file outside the repository, and checks the bytes it signs against the contract's
`sealMessage` first. On the testnet:

| What | Value |
|---|---|
| SisirSeal | `0x43315cc1ddeaca4f3064ac2dcac13cfc05a4ff69`, block 11142819, tx [`0xfb4bdb959d1f2b7000ce993d8e8766dae77b06c016ffd57772bf2f23e9c12432`](https://explore.qore.network/tx/0xfb4bdb959d1f2b7000ce993d8e8766dae77b06c016ffd57772bf2f23e9c12432?network=testnet) |
| Seal 0 | `fixtures/workshop`, the workshop 2 vault in draft and fixed form (2 files, 2 findings), nonce 0, block 11142831, tx [`0x19e9c32c065fed4386426afc0c6ba17c73b4c13fc4ac12cc68a1dadba0d9ce1b`](https://explore.qore.network/tx/0x19e9c32c065fed4386426afc0c6ba17c73b4c13fc4ac12cc68a1dadba0d9ce1b?network=testnet) |
| Seal 1 | `fixtures/workshop/QDayVault_v1_fixed.sol` (0 findings), nonce 1, block 11142849, tx [`0x466fdbf7bbf0c3ffd1682274425f66f2a7ab5d18818b67f8de5fab76ff3115a6`](https://explore.qore.network/tx/0x466fdbf7bbf0c3ffd1682274425f66f2a7ab5d18818b67f8de5fab76ff3115a6?network=testnet) |
| Refused: forged | the signature with one byte changed: `BadSignature` |
| Refused: no key | the keyless account signing with its own unregistered key: `NotQuantumReady` |
| Refused: replay | the accepted signature sent again after the nonce moved: `BadSignature` |

The refusals are `eth_call`s answered by the deployed contract and the real precompiles, before and after each seal.
The runtime code on chain hashes to `0x51bd75b9d6305e9f870828ce5181a45faa584a62e2e6ef8c107060b4664de7ab`, the same as the Foundry build of this commit. Everything is in
[`evidence/testnet.json`](evidence/testnet.json) (`seal`, `seals`). The playground lists the newest seals under the
recent anchors, each marked "Signature checked on chain by pqcVerify"
([decision 0016](docs/decisions/0016-signed-reports-in-sisirseal.md)).

## SisirSealV2: sign and seal with QoreX

SisirSeal v1 checks a signature over its own raw bytes, which only a script holding the key can make. QoreSign
message-signing-v1 says a wallet signs with the ML-DSA-87 key only behind a domain prefix:
`"qorechain-msg-v1|" + chainId + "|" + data`. [`contracts/src/SisirSealV2.sol`](contracts/src/SisirSealV2.sol)
asks for exactly that, so a QoreX account can seal a report from the browser
([decision 0017](docs/decisions/0017-sign-and-seal-with-qorex.md)):

1. the page reads `sealData(account, report, source, findings)`: `"0x"` + keccak256 of `SisirSeal:anchor:v2`,
   `block.chainid`, the contract, the account, its nonce and the three report values;
2. QoreX signs it with `signArbitrary("qorechain-diana", account, data)`, and the page takes the 4,627-byte
   ML-DSA-87 part;
3. the page simulates `anchorSigned` (the precompiles run in the simulation), then sends it as one hybrid-signed
   `MsgCrossVMCall`; the contract reads the key with `pqcKeyStatus` and checks the signature with `pqcVerify`.

The message format is tested against the official QoreSign test vectors in Foundry and with real ML-DSA-87 in
`scripts/testnet`; the QoreX test wallet in its `planned` profile returns exactly the vector signature. On the testnet,
`npm run seal-v2 -- run` ran the page's own module with that test wallet:

| What | Value |
|---|---|
| SisirSealV2 | [`0x84d802687550fc0e9e585bbe3f3cf4d85acd4688`](https://explore.qore.network/address/0x84d802687550fc0e9e585bbe3f3cf4d85acd4688?network=testnet), deployed in [`0xc3573e53a0fcc25915f2408b9d5c9fb49517fc6dad3dd5cd7cb10c423834f377`](https://explore.qore.network/tx/0xc3573e53a0fcc25915f2408b9d5c9fb49517fc6dad3dd5cd7cb10c423834f377?network=testnet), block 11146142 |
| Seal 0 | `fixtures/workshop` (2 findings), signed with `signArbitrary` by `qor1vuny2x2tz628u7s30m72f9udy66d7am8d4w6e0`, nonce 0, block 11146210: [`1F830E1B525272679C579A0235773BD8731242D7085A957398C4A289A4E403FF`](https://explore.qore.network/tx/1F830E1B525272679C579A0235773BD8731242D7085A957398C4A289A4E403FF?network=testnet), code 0, `MsgCrossVMCall` with `PQCHybridSignature`, 760,395 gas |
| Refused: replay | the same signature again: `BadSignature` |
| Refused: forged | one byte changed: `BadSignature` |
| Refused: no key | an account with no registered key: `NotQuantumReady` |
| Refused: no prefix | the project key signing the data without `qorechain-msg-v1\|`, the v1 habit: `BadSignature` |

The runtime code on chain hashes to `0xb291a869c91c7cb409dc7378a2c8c830fe3bbca04b02f14938d2b94a1dbab82e`, the same as
the Foundry build. Everything is in [`evidence/seal-v2.json`](evidence/seal-v2.json). That seal was signed by the
official QoreX test wallet. On 2 December at 17:07 UTC the real QoreX extension (0.4.6) signed one from the live page:
[`21C47581CD1FC9938F035BEF829279A1F5F9EFC2DDAB4F350252F5049706E833`](https://explore.qore.network/tx/21C47581CD1FC9938F035BEF829279A1F5F9EFC2DDAB4F350252F5049706E833?network=testnet), block 11157933, nonce 0 → 1 (both in `evidence/seal-v2.json`). A QoreX build that still refuses `signArbitrary` gets a plain
message in the panel, and anchoring is unaffected. The playground lists these seals under "Signed with QoreSign (signArbitrary)".

## Tests

| Suite | Tests | What it covers |
|---|---|---|
| CLI and rules (vitest) | 181 | every rule on its fixtures (a key read after a check in the same function, wrappers that hand the key status or the message to a caller included), the workshop vault, the official workshop 3 cross-VM example, Sisir on its own three contracts with one check removed at a time, the three output formats against the `SARIF` 2.1.0 schema, exit codes, broken files, the report hash, the deploy script, the health watch and its chain read, the GitHub About box and release notes |
| Playground (vitest) | 48 | components, the Malay and English text, code highlighting, the window and Native anchor message bytes, the key step for a fresh QoreX account, the real QoreX revert text, the sign-and-seal flow |
| Playground end to end (Playwright) | 14 | the panels with the RPC down (last saved copy shown with its time), the ledger band with no QoreX installed (main route shown, in both languages), sign and seal with QoreX checked with real ML-DSA-87 by the fake chain, a forged signature, QoreX that refuses `signArbitrary`, the signed reports panels in both languages, the key step then the Native anchor in Chromium against the QoreX test wallet and a fake chain, for the wallet as it is today and as planned, the older EVM path for a QoreX without the Native capability, a declined signature, the wallet dialogs at 320 px |
| SisirLedger (Foundry) | 14 | a quantum-ready account, no proof, no key, an empty, missing or reverting precompile, the latest list, and fuzzed hashes and accounts |
| SisirSealV2 (Foundry) | 28 | the official QoreSign message vectors, a signed report, replayed, forged, unprefixed and v1 signatures, another key, account, deployment, EVM chain or Native chain id, keys without proof, inactive precompiles, and fuzzed signatures and hex data |
| SisirSeal (Foundry) | 30 | a signed report, forged and replayed signatures, a signature for another report, account, contract or chain, keys without proof, of another algorithm or length, inactive precompiles, and fuzzed signatures, hashes and lengths |
| Testnet setup (vitest) | 75 | funding once, the key registration, the deploy and anchor steps against an in-memory chain for both lanes, the keyless refusal, the Native anchor and key-step bytes against the SDK, SisirSeal's message bytes and the seal run with real ML-DSA-87 signatures, the QoreSign vectors and the QoreX test wallet's `signArbitrary` |

The numbers are from the last full run of [`scripts/gerbang-ujian.sh`](scripts/gerbang-ujian.sh), which CI runs. It
also type-checks, builds the playground and scans the history for secrets.

## Threat model

Against a Q-Day attacker who holds an account's secp256k1 key but not its ML-DSA-87 key
([`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md)): **SisirSeal and SisirSealV2 cannot be abused**, because the contract
checks an ML-DSA-87 signature with `pqcVerify` over a message bound to the chain, the contract, the account and a nonce.
**A Native anchor cannot be forged** either: QoreX signs it with both keys and the chain checks both. **The EVM-lane
fallback can**: while an account's own EVM window is open, its transactions need only the ordinary key, so an attacker
could spend that one-transaction window on a false anchor (no funds at risk). That gap is why SisirSeal exists.

## Limits

- Every rule is a syntax heuristic over one file. Sisir follows a value at most one call away (a helper that
  builds the message, a wrapper that hands the key status or the message to its caller), never across files, and does
  not run the code. It will miss a mistake that is spread over two functions, and it can flag code that is safe for a
  reason it cannot see. [`docs/rules.md`](docs/rules.md) lists what each rule does not catch.
- Eight rules is a short list. They are the QoreChain-specific mistakes the docs and workshops name. Sisir is not a
  general Solidity linter and not an audit.
- QoreX does not sign EVM transactions yet, so the playground anchors from QoreX's Native lane. On 2 December 2026 the
  real QoreX extension (0.4.6) anchored from the live page:
  [`1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C`](https://explore.qore.network/tx/1B32FEC5514CDE5161AE6A5083190B54B6472CCD3EE6935FCCCD6FA58FF0373C?network=testnet),
  block 11146722, with `pqc_hybrid_verify status=verified`. At 17:06–17:07 UTC a fresh
  QoreX account ran the whole page: key step, anchor and QoreSign seal (the judges' table above). The automated tests
  use the official QoreX test wallet against a fake chain.
- **A fresh QoreX account** has no ML-DSA-87 key on chain, and QoreX 0.4.6 checks a contract call before it registers
  the key, so the call cannot run. The page notices before anything is sent. Its **Register my key** button (1 uqor to yourself) makes QoreX
  register the key first (measured with the real extension, `68B9034D…` then `DAD4C52A…`); a send of any amount from
  inside QoreX does the same (`5D759164…`) ([decision 0018](docs/decisions/0018-register-the-key-before-the-first-anchor.md)).
- QoreX uses different accounts for the Native and EVM lanes. The ledger records a Native anchor for the EVM form of
  the Native account, and the page shows which address that is.
- The Native anchor's gas limit is 1,000,000 (`anchor.nativeAnchorGas` in `config/app.json`), and the fee is the
  whole limit: 0.15 testnet QOR. The one-time key step costs about 0.06 QOR more, plus QoreX's own key
  registration.
- Testnet only. Nothing here is meant for mainnet.

## AI disclosure

I built Sisir with AI coding agents (Claude Code). Almost all of the code, tests, documents and images in this
repository were generated by them, inside a pipeline I built and under rules I set, and checked by automated gates
and a separate reviewer agent before each commit was accepted. [`AI_USAGE.md`](AI_USAGE.md) describes the workflow, the generated work
and my contribution.

## Built during the fest

The first commit, [`de22e99`](https://github.com/aimanmalib/sisir/commit/de22e99), is from 22 November 2026, during
the fest. Every change since then is in the history, in small commits, with a decision record for each choice in
[`docs/decisions/`](docs/decisions).

## Credits

- The workshop 2 vault in `fixtures/workshop/` is from [qorechain/build-before-qday](https://github.com/qorechain/build-before-qday)
  (Apache-2.0). The source commit and file hashes are in [`fixtures/workshop/README.md`](fixtures/workshop/README.md).
- The playground starts from [`create-qorechain-dapp`](https://www.npmjs.com/package/create-qorechain-dapp) 0.14.0 and
  uses the QoreChain kits `@qorechain/evm`, `@qorechain/qorex-rainbowkit` and `@qorechain/qorex-types`, with
  `@qorechain/qorex-wallet-mock` in tests. The testnet scripts use `@qorechain/sdk`.
- [`@solidity-parser/parser`](https://github.com/solidity-parser/parser) (MIT) parses the Solidity.
- [RainbowKit](https://rainbowkit.com), [wagmi](https://wagmi.sh), [viem](https://viem.sh), React and Vite run the
  playground. [Foundry](https://getfoundry.sh) builds and tests the contract.
- The fonts are [Archivo](https://fonts.google.com/specimen/Archivo) and
  [JetBrains Mono](https://www.jetbrains.com/lp/mono/) (both SIL Open Font License 1.1), served from Fontsource packages.
- The music in the demo video is by Sascha Ende, [ende.app](https://ende.app) (CC BY 4.0). The narration is an AI clone of
  my own voice (see [`AI_USAGE.md`](AI_USAGE.md)).
- The `SARIF` 2.1.0 schema used in tests is the official schema, copied unchanged (see `NOTICE`).

Full notices are in [`NOTICE`](NOTICE). Other packages keep their own licences and are listed with their versions in
`package.json` and `web/package.json`.

## Contributing

Issues and pull requests are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md). To report a security issue, see
[`SECURITY.md`](SECURITY.md).

## Licence

[Apache License 2.0](LICENSE). Copyright 2026 Aiman Malib.

## Bahasa Melayu

**Juri dalam 2 minit:** tonton [▶︎ video demo, 89 s](https://sisir.sasateguh.com/video/sisir.mp4); buka
[sisir.sasateguh.com/?lang=ms](https://sisir.sasateguh.com/?lang=ms) (draf vault bengkel 2: S003 baris 29, S007 baris 31); semak
jadual [Judges in 2 minutes](#judges-in-2-minutes) untuk setiap keperluan Quantum Pass dengan hash penuh berpautan.

Sisir ialah linter untuk kontrak Solidity di QoreChain. Ia menyemak lapan kesilapan pasca-kuantum dan jambatan
Cross-VM sebelum anda deploy, dan setiap dapatan memaut ke dokumen rasmi. Cuba dalam pelayar, dalam Bahasa Melayu, di
[sisir.sasateguh.com/?lang=ms](https://sisir.sasateguh.com/?lang=ms). Video demo selama 90 saat (MP4, bahasa Inggeris)
ada di [sisir.sasateguh.com/video/sisir.mp4](https://sisir.sasateguh.com/video/sisir.mp4). Panel lejar di laman itu menyauh
laporan dari QoreX dengan satu transaksi Native bertandatangan hibrid (secp256k1 + ML-DSA-87) yang menjalankan
`SisirLedger.anchor`, kerana QoreX belum menandatangani transaksi EVM. Kontrak kedua, SisirSeal
(`0x43315cc1ddeaca4f3064ac2dcac13cfc05a4ff69`), hanya merekod laporan yang ditandatangani dengan kunci ML-DSA-87 akaun:
kontrak itu sendiri menyemak tandatangan dengan `pqcVerify` atas mesej yang terikat pada rantaian, kontrak dan nonce
akaun. Panel di laman menandakan setiap laporan itu "Tandatangan disemak dalam rantaian oleh pqcVerify". Kontrak ketiga, SisirSealV2
(`0x84d802687550fc0e9e585bbe3f3cf4d85acd4688`), menerima tandatangan dalam format mesej QoreSign
(`qorechain-msg-v1|`), jadi butang "Tandatangan dan meterai dengan QoreX" di laman meminta QoreX menandatangani laporan
dengan `signArbitrary`, dan kontrak menyemaknya dengan `pqcVerify`. Pada 2 Disember 2026 (17:06–17:07 UTC) sambungan QoreX
sebenar (0.4.6), dengan akaun yang belum pernah digunakan, menjalankan seluruh laman: "Daftar kunci saya" (QoreX mendaftar
kunci ML-DSA-87 dahulu, tx `68B9034DC75DE8DF41497F7233DC5AF5BBC068E0F21C72B17E6E08D6B3C6FF2B`, ditandatangani secara klasik
mengikut reka bentuk kerana kunci itu belum wujud di rantaian; setiap transaksi selepasnya membawa tandatangan hibrid ML-DSA-87), sauh
(tx `AD459E994A2BA1538FE9E44077C3872C1D93CABAEFFE59E899E0A827FA6B394E`) dan meterai QoreSign yang disemak `pqcVerify`
(tx `21C47581CD1FC9938F035BEF829279A1F5F9EFC2DDAB4F350252F5049706E833`). Akaun QoreX yang baharu belum ada kunci di
rantaian: laman memberitahu anda sebelum apa-apa dihantar, kemudian tekan "Daftar kunci saya". Model ancaman ada dalam [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md). Dokumentasi lain dalam repositori ini dalam
bahasa Inggeris.
