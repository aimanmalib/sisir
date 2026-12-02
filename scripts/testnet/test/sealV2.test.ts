import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pqcVerify } from '@qorechain/sdk';
import { createQorexMock } from '@qorechain/qorex-wallet-mock';
import { hexToBytes, keccak256, stringToHex, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { pqSignatureBytes, type QoreSignMessageSignature } from '../../../web/src/anchor/sealV2.js';
import { checkSealV2, qoreSignMessage } from '../src/sealV2.js';

/** Official QoreSign vectors (qorechain/qoresign vectors/qoresign-v1.json, field `message`), copied unchanged. */
const vectors = JSON.parse(readFileSync(fileURLToPath(new URL('./vectors/qoresign-v1-message.json', import.meta.url)), 'utf8')) as {
  chainId: string;
  message: { signer: string; cases: { data: string; text?: string; pqSignBytes: string; signature: QoreSignMessageSignature }[] };
  signerPublicKey: { address: string; publicKey: string };
};
const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const root = fileURLToPath(new URL('../../..', import.meta.url));
const testnetJson = JSON.parse(readFileSync(`${root}/config/testnet.json`, 'utf8')) as { sealV2: unknown };

/** The two methods the tests call. QoreX's published types still declare signArbitrary as refused (Promise<never>). */
interface Signer {
  getKey(chainId: string): Promise<{ bech32Address: string }>;
  signArbitrary(chainId: string, signer: string, data: string | Uint8Array): Promise<QoreSignMessageSignature>;
}

function wallet(profile: 'current' | 'planned'): Signer {
  const win = Object.assign(new EventTarget(), { CustomEvent, navigator: {} }) as unknown as Window & typeof globalThis;
  createQorexMock({ mnemonic, accountIndex: 0, profile, chainId: 'qorechain-diana', autoApprove: true } as Parameters<typeof createQorexMock>[0]).install(win);
  return (win as unknown as { qorex: { native: Signer } }).qorex.native;
}

describe('QoreSign message-signing-v1 (official vectors)', () => {
  it('builds the ML-DSA-87 sign-bytes of every vector case', () => {
    for (const c of vectors.message.cases) {
      expect(qoreSignMessage(vectors.chainId, hexToBytes(`0x${c.data}`))).toBe(`0x${c.pqSignBytes}`);
    }
    expect(qoreSignMessage('qorechain-diana', 'Approve export of report 2026-10')).toBe(`0x${vectors.message.cases[0]!.pqSignBytes}`);
  });

  it('accepts every vector signature under the signer key, and refuses it over other bytes', () => {
    const pk = hexToBytes(`0x${vectors.signerPublicKey.publicKey}`);
    expect(vectors.signerPublicKey.address).toBe(vectors.message.signer);
    for (const c of vectors.message.cases) {
      const sig = hexToBytes(pqSignatureBytes(c.signature));
      expect(pqcVerify(pk, hexToBytes(`0x${c.pqSignBytes}`), sig)).toBe(true);
      // The raw data without the QoreSign prefix is not what was signed.
      expect(pqcVerify(pk, hexToBytes(`0x${c.data}`), sig)).toBe(false);
    }
  });

  it('refuses a chain id that could break the prefix', () => {
    expect(() => qoreSignMessage('qorechain|diana', 'x')).toThrow(/invalid chain id/);
    expect(() => qoreSignMessage('', 'x')).toThrow(/invalid chain id/);
  });
});

describe('the QoreX wallet mock, profile planned', () => {
  it('signs exactly the official vector signature for the vector account', async () => {
    const q = wallet('planned');
    const signer = (await q.getKey('qorechain-diana')).bech32Address;
    expect(signer).toBe(vectors.message.signer);
    const c = vectors.message.cases[0]!;
    const sig = await q.signArbitrary('qorechain-diana', signer, c.text!);
    expect(sig.pq?.signature).toBe(c.signature.pq?.signature);
  });

  it('signs seal data that SisirSealV2 can check: the signature verifies over the QoreSign message', async () => {
    const q = wallet('planned');
    const signer = (await q.getKey('qorechain-diana')).bech32Address;
    const data = keccak256(stringToHex('a seal payload'));
    const sig = pqSignatureBytes(await q.signArbitrary('qorechain-diana', signer, data));
    const pk = hexToBytes(`0x${vectors.signerPublicKey.publicKey}`);
    expect(pqcVerify(pk, hexToBytes(qoreSignMessage('qorechain-diana', data)), hexToBytes(sig))).toBe(true);
    expect(pqcVerify(pk, hexToBytes(data as Hex), hexToBytes(sig))).toBe(false);
  });

  it('is refused by the current profile, which still says "not yet supported"', async () => {
    const q = wallet('current');
    const signer = (await q.getKey('qorechain-diana')).bech32Address;
    await expect(q.signArbitrary('qorechain-diana', signer, '0x00')).rejects.toThrow(/signArbitrary not yet supported/);
  });
});

describe('pqSignatureBytes', () => {
  it('needs an ML-DSA-87 part of 4,627 bytes', () => {
    const base = vectors.message.cases[0]!.signature;
    expect(() => pqSignatureBytes({ ...base, pq: undefined })).toThrow(/without an ML-DSA-87 signature/);
    expect(() => pqSignatureBytes({ ...base, pq: { algorithmId: 1, signature: btoa('short') } })).toThrow(/5 bytes, not 4627/);
    expect(pqSignatureBytes(base)).toMatch(/^0x[0-9a-f]{9254}$/);
  });
});

describe('config/testnet.json sealV2', () => {
  it('is valid as committed', () => {
    expect(checkSealV2(testnetJson.sealV2).artifact).toBe('contracts/out/SisirSealV2.sol/SisirSealV2.json');
  });

  it('refuses paths outside the repository and a bad gas value', () => {
    const ok = checkSealV2(testnetJson.sealV2);
    expect(() => checkSealV2({ ...ok, evidence: '../x.json' })).toThrow(/evidence/);
    expect(() => checkSealV2({ ...ok, target: '/etc' })).toThrow(/target/);
    expect(() => checkSealV2({ ...ok, deployGas: 0 })).toThrow(/deployGas/);
    expect(() => checkSealV2(undefined)).toThrow(/missing/);
  });
});
