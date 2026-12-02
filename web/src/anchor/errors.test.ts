import { describe, expect, it } from 'vitest';
import { classifyAnchorError } from './errors.js';
import { KeyMissingError } from './keySetup.js';

function wrapped(inner: unknown): Error {
  // viem wraps the wallet's answer: the cause chain carries it.
  return Object.assign(new Error('The contract function "anchor" reverted.'), { cause: inner });
}

describe('anchor error kinds', () => {
  it('reads a user rejection through the cause chain', () => {
    expect(classifyAnchorError(wrapped({ code: 4001, message: 'User rejected the request.' }))).toBe('rejected');
    // QoreX declines without a code.
    expect(classifyAnchorError(new Error('QoreX: signature rejected'))).toBe('rejected');
  });

  it('tells QoreX refusing an EVM signing method apart from a chain refusal', () => {
    expect(classifyAnchorError(wrapped(new Error('QoreX: EVM method eth_sendTransaction not yet supported')))).toBe('unsupported');
  });

  it('names the ledger refusing an account without a proven key', () => {
    expect(classifyAnchorError(wrapped(new Error('reverted with custom error NotQuantumReady(0xabc)')))).toBe('notReady');
  });

  it('asks for the key step before the wallet when the account has no key yet', () => {
    expect(classifyAnchorError(new KeyMissingError('0xabc'))).toBe('needKey');
  });

  it('names the revert QoreX 0.4.6 returns for a call it could not simulate (measured 2 Dec 2026)', () => {
    const real =
      'Transaction rejected by the network (crossvm 14): failed to execute message; message index: 0: execution reverted: EVM contract execution failed';
    expect(classifyAnchorError(new Error(real))).toBe('reverted');
    expect(classifyAnchorError(new Error('crossvm 14 without the rest'))).toBe('failed');
  });

  it('tells an account with no testnet QOR to use the faucet', () => {
    expect(classifyAnchorError(new Error('insufficient funds: 0uqor is smaller than 60000uqor'))).toBe('unfunded');
    expect(classifyAnchorError(new Error('account qor1abc not found'))).toBe('unfunded');
  });

  it('falls back to a plain failure for anything else', () => {
    expect(classifyAnchorError(new Error('socket hang up'))).toBe('failed');
  });
});
