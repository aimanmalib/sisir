import { toEvmAddress } from '@qorechain/evm/window';
import { qorexSignAndBroadcast, type QorexNativeProvider } from '@qorechain/qorex-types';
import { config } from '../config.js';
import { selfSendMessage } from './selfSend.js';

export { MSG_SEND_TYPE_URL, selfSendMessage } from './selfSend.js';

/**
 * The account has no ML-DSA-87 key with a proof of possession on chain yet. QoreX 0.4.6 simulates a dApp's
 * `MsgCrossVMCall` before it registers the key, so the call reverts and no popup appears (decision 0018). The page
 * stops before the wallet and offers "Register my key" instead.
 */
export class KeyMissingError extends Error {
  readonly account: string;
  constructor(account: string) {
    super(`${account} has no registered ML-DSA-87 key yet`);
    this.name = 'KeyMissingError';
    this.account = account;
  }
}

export interface KeySetupResult {
  txHash: string;
  code: number;
  height?: number;
  shield: string;
  account: `0x${string}`;
}

/**
 * "Register my key": a tiny send to the account itself. A bank send has no contract to simulate, so QoreX registers
 * the account's ML-DSA-87 key in a transaction of its own and then signs this one with both keys.
 */
export async function registerKeyFromNative(native: QorexNativeProvider): Promise<KeySetupResult> {
  const chainId = config.chain.nativeId;
  await native.enable(chainId);
  const { bech32Address } = await native.getKey(chainId);
  const k = config.anchor.keySetup;
  const out = await qorexSignAndBroadcast(
    { chainId, messages: [selfSendMessage(bech32Address, k.denom, k.amount)], gasLimit: k.gas },
    { native },
  );
  return {
    txHash: out.txHash,
    code: out.code,
    ...(out.height !== undefined ? { height: out.height } : {}),
    shield: out.shield,
    account: toEvmAddress(bech32Address) as `0x${string}`,
  };
}
