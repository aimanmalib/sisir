import { toEvmAddress, toQorAddress } from '@qorechain/evm/window';
import type { QorexNativeProvider } from '@qorechain/qorex-types';
import { decodeFunctionData, toHex } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { config } from '../config.js';
import { anchorCallMessage, CROSS_VM_CALL_TYPE_URL } from './anchorCall.js';
import { sisirLedgerAbi } from './ledger.js';
import { KeyMissingError, MSG_SEND_TYPE_URL, registerKeyFromNative, selfSendMessage } from './keySetup.js';
import { anchorFromNative } from './nativeAnchor.js';

const SENDER = toQorAddress('0x0102030405060708090a0b0c0d0e0f1011121314');
const LEDGER = '0x00000000000000000000000000000000000000ab' as const;
const DIGEST = { reportHash: `0x${'11'.repeat(32)}`, sourceHash: `0x${'22'.repeat(32)}`, findings: 2, canonical: '{}' } as const;

/** Read back the protobuf fields of a message: field number to raw bytes. Written here so the test does not reuse the encoder. */
function fields(bytes: Uint8Array): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>();
  let i = 0;
  const varint = () => {
    let v = 0;
    let shift = 0;
    for (;;) {
      const b = bytes[i++]!;
      v += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return v;
      shift += 7;
    }
  };
  while (i < bytes.length) {
    const key = varint();
    expect(key & 7, 'wire type').toBe(2);
    const len = varint();
    out.set(key >> 3, bytes.slice(i, i + len));
    i += len;
  }
  return out;
}

const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe('anchorCallMessage', () => {
  it('is one MsgCrossVMCall from the sender into the ledger, carrying the anchor call', () => {
    const calldata = Uint8Array.from(Array.from({ length: 300 }, (_, i) => i % 256));
    const msg = anchorCallMessage({ sender: SENDER, ledger: LEDGER, calldata });
    expect(msg.typeUrl).toBe(CROSS_VM_CALL_TYPE_URL);
    const f = fields(msg.value);
    expect(text(f.get(1))).toBe(SENDER);
    expect(text(f.get(2))).toBe('cosmwasm');
    expect(text(f.get(3))).toBe('evm');
    expect(text(f.get(4))).toBe(LEDGER);
    expect(Array.from(f.get(5) ?? [])).toEqual(Array.from(calldata));
  });

  it('refuses a sender, a ledger or a call it cannot send', () => {
    const calldata = Uint8Array.of(1);
    expect(() => anchorCallMessage({ sender: '0xabc', ledger: LEDGER, calldata })).toThrow(/QoreChain account/);
    expect(() => anchorCallMessage({ sender: SENDER, ledger: 'qor1x', calldata })).toThrow(/contract address/);
    expect(() => anchorCallMessage({ sender: SENDER, ledger: LEDGER, calldata: new Uint8Array() })).toThrow(/Empty/);
  });
});

function wallet(answer = { txHash: 'AB12', code: 0, height: 77, shield: 'shielded' }) {
  const signAndBroadcast = vi.fn(async () => answer);
  const native = {
    capabilities: ['signAndBroadcast'],
    enable: vi.fn(async () => undefined),
    getKey: vi.fn(async () => ({ bech32Address: SENDER })),
    signAndBroadcast,
  } as unknown as QorexNativeProvider;
  return { native, signAndBroadcast };
}

function chain(ready: boolean) {
  return {
    readContract: vi.fn(async () => ready),
    simulateContract: vi.fn(async () => ({ result: 0n, request: {} })),
  };
}

describe('anchorFromNative', () => {
  it('simulates for a ready account, then sends one hybrid-signed Native call with the configured gas', async () => {
    const { native, signAndBroadcast } = wallet();
    const client = chain(true);
    const out = await anchorFromNative(native, client as never, LEDGER, DIGEST);
    const account = toEvmAddress(SENDER);
    expect(client.readContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'isQuantumReady', args: [account] }));
    expect(client.simulateContract).toHaveBeenCalledWith(expect.objectContaining({ account, functionName: 'anchor' }));
    expect(signAndBroadcast).toHaveBeenCalledTimes(1);
    const req = (signAndBroadcast.mock.calls[0] as unknown as [{ chainId: string; gasLimit: number; messages: { typeUrl: string; value: Uint8Array }[] }])[0];
    expect(req.chainId).toBe(config.chain.nativeId);
    expect(req.gasLimit).toBe(config.anchor.nativeAnchorGas);
    expect(req.messages).toHaveLength(1);
    expect(req.messages[0]!.typeUrl).toBe(CROSS_VM_CALL_TYPE_URL);
    const call = decodeFunctionData({ abi: sisirLedgerAbi, data: toHex(fields(req.messages[0]!.value).get(5)!) });
    expect(call.functionName).toBe('anchor');
    expect(call.args).toEqual([DIGEST.reportHash, DIGEST.sourceHash, DIGEST.findings]);
    expect(out).toEqual({ txHash: 'AB12', code: 0, height: 77, shield: 'shielded', account });
  });

  it('stops before the wallet for an account with no key yet: QoreX 0.4.6 would only revert the call', async () => {
    const { native, signAndBroadcast } = wallet();
    const client = chain(false);
    await expect(anchorFromNative(native, client as never, LEDGER, DIGEST)).rejects.toBeInstanceOf(KeyMissingError);
    expect(client.simulateContract).not.toHaveBeenCalled();
    expect(signAndBroadcast).not.toHaveBeenCalled();
  });

  it('asks the wallet nothing when the ledger would refuse', async () => {
    const { native, signAndBroadcast } = wallet();
    const client = chain(true);
    client.simulateContract.mockRejectedValueOnce(new Error('reverted: EmptyReportHash()'));
    await expect(anchorFromNative(native, client as never, LEDGER, DIGEST)).rejects.toThrow(/EmptyReportHash/);
    expect(signAndBroadcast).not.toHaveBeenCalled();
  });
});

describe('Register my key (decision 0018)', () => {
  it('is one bank send of the configured amount from the account to itself', () => {
    const msg = selfSendMessage(SENDER, 'uqor', '1');
    expect(msg.typeUrl).toBe(MSG_SEND_TYPE_URL);
    const f = fields(msg.value);
    expect(text(f.get(1))).toBe(SENDER);
    expect(text(f.get(2))).toBe(SENDER);
    const coin = fields(f.get(3)!);
    expect(text(coin.get(1))).toBe('uqor');
    expect(text(coin.get(2))).toBe('1');
  });

  it('refuses an address or amount it cannot send', () => {
    expect(() => selfSendMessage('0xabc', 'uqor', '1')).toThrow(/QoreChain account/);
    expect(() => selfSendMessage(SENDER, 'uqor', '0')).toThrow(/positive amount/);
  });

  it('asks QoreX to sign the send with the configured gas and reports the account', async () => {
    const { native, signAndBroadcast } = wallet();
    const out = await registerKeyFromNative(native);
    const req = (signAndBroadcast.mock.calls[0] as unknown as [{ chainId: string; gasLimit: number; messages: { typeUrl: string }[] }])[0];
    expect(req.chainId).toBe(config.chain.nativeId);
    expect(req.gasLimit).toBe(config.anchor.keySetup.gas);
    expect(req.messages.map((m) => m.typeUrl)).toEqual([MSG_SEND_TYPE_URL]);
    expect(out).toEqual({ txHash: 'AB12', code: 0, height: 77, shield: 'shielded', account: toEvmAddress(SENDER) });
  });
});
