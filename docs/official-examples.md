# Sisir on the official workshop examples

On 2 December 2026 I ran Sisir 1.1.0, and again 1.2.0, over every Solidity file in the official examples repository,
[qorechain/build-before-qday](https://github.com/qorechain/build-before-qday) (Apache-2.0), at commit
`e8e7b93a6094ee4b5f01ad8af660d51c3e5b1d67` (27 November 2026). Only these official examples and my own code are
scanned; no other team's repository.

```sh
git clone https://github.com/qorechain/build-before-qday
cd build-before-qday && git checkout e8e7b93a6094ee4b5f01ad8af660d51c3e5b1d67
npx github:aimanmalib/sisir workshop-1 workshop-2 workshop-3
# sisir 1.2.0: 10 files, 2 errors, 0 warnings, 0 info   (exit code 1)
```

| File | What it is | Findings |
|---|---|---|
| `workshop-1/01-qday-counter/contracts/Counter.sol` | a counter, no precompile | none |
| `workshop-1/02-qday-guestbook/contracts-app/contracts/QDayGuestbook.sol` | a guestbook, no precompile | none |
| `workshop-2/01-qday-vault/audit/QDayVault_v0_buggy.sol` | the audit demo's first draft | S003 line 29, S007 line 31 |
| `workshop-2/01-qday-vault/audit/QDayVault_v1_fixed.sol` | the fixed vault | none |
| `workshop-2/01-qday-vault/src/QDayVault.sol` | the vault as shipped (same bytes as the fixed file) | none |
| `workshop-2/01-qday-vault/test/QDayVault.t.sol` | its Foundry test | none |
| `workshop-2/01-qday-vault/script/QDayVault.s.sol` | its deploy script | none |
| `workshop-3/02-cross-vm/evm/src/CrossVmCheckout.sol` | EVM side of the cross-VM checkout | none |
| `workshop-3/02-cross-vm/evm/test/CrossVmCheckout.t.sol` | its Foundry test | none |
| `workshop-3/02-cross-vm/evm/script/CrossVmCheckout.s.sol` | its deploy script | none |

The two findings are the two the workshop 2 audit notes describe for the draft (see
[`fixtures/workshop/README.md`](../fixtures/workshop/README.md)). Both vault files have the same hashes as the copies in
`fixtures/workshop/`, taken at an earlier commit.

The cross-VM checkout is the one official example that calls the bridge. Sisir has three rules for that code (S002,
S005, S006) and reports nothing, which is right: it uses a plain `call` with no value, checks the note before it goes
into the JSON payload, and reads the length of the answer. To show the silence is not blindness, `test/official-examples.test.ts`
removes the note check (S006 then reports) and turns the call into a `staticcall` (S005 then reports). The file is in
[`fixtures/official/`](../fixtures/official/README.md), and the playground offers it as the example "Workshop 3
cross-VM checkout".

Every rule is a syntax heuristic over one file, so "none" means none of Sisir's eight checks fired, not that a file is
safe. [`rules.md`](rules.md) lists what each rule does not catch.
