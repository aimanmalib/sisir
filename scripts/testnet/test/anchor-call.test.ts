import { crossvm, qorechainRegistry } from '@qorechain/sdk';
import { encodeFunctionData, hexToBytes, parseAbi } from 'viem';
import { describe, expect, it } from 'vitest';
import { anchorCallMessage, CROSS_VM_CALL_TYPE_URL } from '../../../web/src/anchor/anchorCall.js';

/** The playground encodes its Native anchor call itself; the bytes must be the ones the chain SDK would produce. */
const registry = qorechainRegistry();
const SENDER = 'qor1xhftqs040zm2vfmgrckmeyg5qk4504gr2kx7es';
const LEDGER = '0xd457db8651842898ca63784dfc006b6d85dacc50';
const abi = parseAbi(['function anchor(bytes32 reportHash, bytes32 sourceHash, uint16 findings) returns (uint256)']);

function both(findings: number) {
  const data = encodeFunctionData({ abi, functionName: 'anchor', args: [`0x${'ab'.repeat(32)}`, `0x${'cd'.repeat(32)}`, findings] });
  const ours = anchorCallMessage({ sender: SENDER, ledger: LEDGER, calldata: hexToBytes(data) });
  const sdk = crossvm.crossVmCall({ sender: SENDER, sourceVm: 'cosmwasm', targetVm: 'evm', targetContract: LEDGER, payload: hexToBytes(data) });
  return { ours, sdk };
}

describe('the Native anchor call built in the page', () => {
  it("encodes SisirLedger.anchor as the SDK's MsgCrossVMCall", () => {
    const { ours, sdk } = both(2);
    expect(ours.typeUrl).toBe(CROSS_VM_CALL_TYPE_URL);
    expect(sdk.typeUrl).toBe(CROSS_VM_CALL_TYPE_URL);
    expect(Buffer.from(ours.value).toString('hex')).toBe(Buffer.from(registry.encode(sdk as never)).toString('hex'));
  });

  it('matches for the largest findings count too', () => {
    const { ours, sdk } = both(65535);
    expect(Buffer.from(ours.value).equals(Buffer.from(registry.encode(sdk as never)))).toBe(true);
  });
});

describe('the Register my key send built in the page (decision 0018)', () => {
  it("encodes a 1 uqor send to the account itself as the SDK's MsgSend", async () => {
    const { selfSendMessage, MSG_SEND_TYPE_URL } = await import('../../../web/src/anchor/selfSend.js');
    const ours = selfSendMessage(SENDER, 'uqor', '1');
    const sdk = { typeUrl: MSG_SEND_TYPE_URL, value: { fromAddress: SENDER, toAddress: SENDER, amount: [{ denom: 'uqor', amount: '1' }] } };
    expect(Buffer.from(ours.value).toString('hex')).toBe(Buffer.from(registry.encode(sdk as never)).toString('hex'));
  });
});
