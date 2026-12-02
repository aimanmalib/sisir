import { bytesField, stringField, type EncodedMessage } from './proto.js';

export const MSG_SEND_TYPE_URL = '/cosmos.bank.v1beta1.MsgSend';

/**
 * `cosmos.bank.v1beta1.MsgSend` of `amount` `denom` from the account to itself (from 1, to 2, amount 3 = Coin{denom 1,
 * amount 2}). A scripts/testnet test checks these bytes against the SDK's encoder.
 */
export function selfSendMessage(address: string, denom: string, amount: string): EncodedMessage {
  if (!address.startsWith('qor1')) throw new Error(`Not a QoreChain account: ${address}`);
  if (!/^[1-9][0-9]*$/.test(amount)) throw new Error(`Not a positive amount: ${amount}`);
  const coin: number[] = [];
  stringField(coin, 1, denom);
  stringField(coin, 2, amount);
  const out: number[] = [];
  stringField(out, 1, address);
  stringField(out, 2, address);
  bytesField(out, 3, Uint8Array.from(coin));
  return { typeUrl: MSG_SEND_TYPE_URL, value: Uint8Array.from(out) };
}
