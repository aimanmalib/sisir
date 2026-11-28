import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkWalletRun, findAnchor, needsFunds } from '../src/walletRun.js';

const good = { accountIndex: 10, fundUqor: '500000', evidence: 'evidence/wallet-native.json' };

describe('walletRun settings', () => {
  it('accepts the committed block of config/testnet.json', () => {
    const raw = JSON.parse(readFileSync(new URL('../../../config/testnet.json', import.meta.url), 'utf8')) as { walletRun: unknown };
    expect(() => checkWalletRun(raw.walletRun)).not.toThrow();
  });

  it('refuses a block it cannot run', () => {
    expect(() => checkWalletRun(undefined)).toThrow(/missing/);
    expect(() => checkWalletRun({ ...good, accountIndex: -1 })).toThrow(/accountIndex/);
    expect(() => checkWalletRun({ ...good, fundUqor: '0.5' })).toThrow(/fundUqor/);
    expect(() => checkWalletRun({ ...good, evidence: '../out.json' })).toThrow(/evidence/);
    expect(() => checkWalletRun({ ...good, evidence: '/tmp/out.json' })).toThrow(/evidence/);
  });
});

describe('needsFunds', () => {
  it('tops up below half of one top-up, not at it', () => {
    expect(needsFunds(249_999n, '500000')).toBe(true);
    expect(needsFunds(250_000n, '500000')).toBe(false);
  });
});

describe('findAnchor', () => {
  const list = [
    { account: '0xAAAA000000000000000000000000000000000001', reportHash: '0x01' },
    { account: '0xbbbb000000000000000000000000000000000002', reportHash: '0x02' },
    { account: '0xbbbb000000000000000000000000000000000002', reportHash: '0x01' },
  ];
  it('matches account and report, ignoring case, newest first', () => {
    expect(findAnchor(list, '0xBBBB000000000000000000000000000000000002', '0x01')).toBe(2);
    expect(findAnchor(list, '0xaaaa000000000000000000000000000000000001', '0x01')).toBe(0);
    expect(findAnchor(list, '0xaaaa000000000000000000000000000000000001', '0x02')).toBe(-1);
  });
});
