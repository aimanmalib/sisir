import { bytesField, stringField, type EncodedMessage } from './proto.js';

/** The chain's cross-VM call: a Native transaction that runs one EVM contract call. */
export const CROSS_VM_CALL_TYPE_URL = '/qorechain.crossvm.v1.MsgCrossVMCall';

export interface AnchorCallRequest {
  /** The `qor1…` account that signs. The contract sees it as `msg.sender` at the EVM form of the same bytes. */
  sender: string;
  /** The SisirLedger address. */
  ledger: string;
  /** ABI-encoded `SisirLedger.anchor(reportHash, sourceHash, findings)`. */
  calldata: Uint8Array;
}

/**
 * `SisirLedger.anchor` sent from the Native lane as one `MsgCrossVMCall`, which QoreX signs with secp256k1 and
 * ML-DSA-87 together. No EVM window and no EVM signature are needed. Field numbers follow
 * `qorechain.crossvm.v1.MsgCrossVMCall` (sender 1, source_vm 2, target_vm 3, target_contract 4, payload 5); a
 * scripts/testnet test checks these bytes against the SDK's encoder.
 */
export function anchorCallMessage({ sender, ledger, calldata }: AnchorCallRequest): EncodedMessage {
  if (!sender.startsWith('qor1')) throw new Error(`Not a QoreChain account: ${sender}`);
  if (!/^0x[0-9a-fA-F]{40}$/.test(ledger)) throw new Error(`Not a contract address: ${ledger}`);
  if (calldata.length === 0) throw new Error('Empty call');
  const out: number[] = [];
  stringField(out, 1, sender);
  // The chain ignores source_vm and reads the lane from the transaction; older clients set it, so it is kept.
  stringField(out, 2, 'cosmwasm');
  stringField(out, 3, 'evm');
  stringField(out, 4, ledger);
  bytesField(out, 5, calldata);
  return { typeUrl: CROSS_VM_CALL_TYPE_URL, value: Uint8Array.from(out) };
}
