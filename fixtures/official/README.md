# Official example: workshop 3 cross-VM checkout

`CrossVmCheckout.sol` is the EVM side of the workshop 3 cross-VM example, copied unchanged. The playground offers it as
an example, and `test/official-examples.test.ts` checks the hash and what Sisir reports.

- Repository: https://github.com/qorechain/build-before-qday (Apache-2.0, credited in `NOTICE`; the file's own SPDX
  line says MIT)
- Commit: `e8e7b93a6094ee4b5f01ad8af660d51c3e5b1d67` (27 November 2026)
- Path: `workshop-3/02-cross-vm/evm/src/CrossVmCheckout.sol`

| File | sha256 |
|---|---|
| `CrossVmCheckout.sol` | `1cf47e3320b8adae26ad879e2a16f6ff763dfee15cc4c2824a7bacd85ae1db8c` |

Sisir reports no findings on it. It calls the bridge with a plain `call` and no value (S005), checks the note before it
goes into the JSON payload (S006) and reads the length of the bridge's answer (S002). The test removes the note check
and changes the call to `staticcall` to show that S006 and S005 then report. Results for every Solidity file in the
repository are in [`docs/official-examples.md`](../../docs/official-examples.md).
