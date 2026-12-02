import { describe, expect, it, vi } from 'vitest';
import { classifySealError } from '../components/SignSeal.js';
import { pqSignatureBytes, SealError, sealFromNative, SIGNATURE_LENGTH, type QoreSignMessageSignature } from './sealV2.js';

const sig = (n: number): QoreSignMessageSignature => ({
  signatureType: 'ml-dsa-87-hybrid',
  classical: { keyType: 'secp256k1', publicKey: '', signature: '' },
  pq: { algorithmId: 1, signature: btoa(String.fromCharCode(...new Uint8Array(n).fill(7))) },
});

const digest = { reportHash: `0x${'11'.repeat(32)}`, sourceHash: `0x${'22'.repeat(32)}`, findings: 2 } as const;
const target = { seal: '0x00000000000000000000000000000000005ea152', chainId: 'qorechain-diana', gasLimit: 1_200_000 } as const;
const bech32 = 'qor1vuny2x2tz628u7s30m72f9udy66d7am8d4w6e0';

function native(signArbitrary?: (...a: unknown[]) => Promise<unknown>) {
  return { enable: vi.fn(async () => {}), getKey: vi.fn(async () => ({ bech32Address: bech32 })), ...(signArbitrary ? { signArbitrary } : {}) } as never;
}

function client(ready: boolean) {
  return {
    readContract: vi.fn(async ({ functionName }: { functionName: string }) => (functionName === 'isQuantumReady' ? ready : functionName === 'nonces' ? 0n : `0x${'ab'.repeat(32)}`)),
    simulateContract: vi.fn(async () => ({})),
  } as never;
}

describe('pqSignatureBytes', () => {
  it('takes the 4,627-byte ML-DSA-87 part as hex', () => {
    expect(pqSignatureBytes(sig(SIGNATURE_LENGTH))).toBe(`0x${'07'.repeat(SIGNATURE_LENGTH)}`);
  });
  it('refuses a missing or short part', () => {
    expect(() => pqSignatureBytes({ ...sig(1), pq: undefined })).toThrow(SealError);
    expect(() => pqSignatureBytes(sig(64))).toThrow(/64 bytes/);
  });
});

describe('sealFromNative', () => {
  it('asks QoreX to sign the contract’s sealData for the account, on the Native chain id', async () => {
    const sign = vi.fn(async () => sig(SIGNATURE_LENGTH));
    const c = client(true);
    await expect(sealFromNative(native(sign), c, target, digest)).rejects.toThrow(/QoreX|qorex|provider/i);
    expect(sign).toHaveBeenCalledWith('qorechain-diana', bech32, `0x${'ab'.repeat(32)}`);
    expect((c as { simulateContract: ReturnType<typeof vi.fn> }).simulateContract).toHaveBeenCalledOnce();
  });
  it('stops before signing when the account has no proven key', async () => {
    const sign = vi.fn();
    await expect(sealFromNative(native(sign), client(false), target, digest)).rejects.toMatchObject({ kind: 'noKey' });
    expect(sign).not.toHaveBeenCalled();
  });
  it('says so when the wallet has no signArbitrary', async () => {
    await expect(sealFromNative(native(), client(true), target, digest)).rejects.toMatchObject({ kind: 'cannotSign' });
  });
});

describe('classifySealError', () => {
  it('sorts the refusals the panel explains', () => {
    expect(classifySealError(new SealError('noPqSignature', 'x'))).toBe('cannotSign');
    expect(classifySealError(new Error('QoreX: signArbitrary not yet supported'))).toBe('cannotSign');
    expect(classifySealError(new Error('reverted with BadSignature(0x01)'))).toBe('badSignature');
    expect(classifySealError({ code: 4001, message: 'User rejected the request' })).toBe('rejected');
    expect(classifySealError(new Error('boom'))).toBe('failed');
  });
});
