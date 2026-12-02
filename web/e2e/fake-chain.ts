import type { Page, Route } from "@playwright/test";
import {
  decodeFunctionData,
  encodeFunctionResult,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  toFunctionSelector,
  toHex,
  type Hex,
  type TransactionSerialized,
} from "viem";
import { toEvmAddress } from "@qorechain/evm/window";
import { addressFromBytes, deriveCanonicalPqKey, messagePqSignBytes, pqVerify } from "@qorechain/qoresign";
import { PUBLIC_TEST_MNEMONIC } from "@qorechain/qorex-wallet-mock";
import { encodeErrorResult, encodePacked } from "viem";
import { sisirLedgerAbi, sisirSealAbi, sisirSealV2Abi } from "../src/anchor/abi.js";
import { CROSS_VM_CALL_TYPE_URL } from "../src/anchor/anchorCall.js";

/** The ledger address the e2e build points at (VITE_SISIR_LEDGER). Nothing is deployed there: the fake answers. */
export const E2E_LEDGER = "0x00000000000000000000000000000000005151a1";

/** The SisirSeal address the e2e build points at (VITE_SISIR_SEAL). The fake answers `latest` with E2E_SEALS. */
export const E2E_SEAL = "0x00000000000000000000000000000000005ea150";

/** One signed report SisirSeal holds in the fake chain (decision 0016). */
export const E2E_SEALS = [
  {
    account: "0x35D2B041f578b6A627681e2dbc911405aB47d503" as Hex,
    reportHash: `0x${"9f".repeat(32)}` as Hex,
    sourceHash: `0x${"41".repeat(32)}` as Hex,
    findings: 2,
    nonce: 0n,
    blockNumber: 11_000_000n,
    timestamp: 1_764_000_000n,
  },
];

/** The SisirSealV2 address the e2e build points at (VITE_SISIR_SEAL_V2). The fake checks real ML-DSA-87 signatures. */
export const E2E_SEAL_V2 = "0x00000000000000000000000000000000005ea152";

const EVM = "https://evm-testnet.qore.host";
const REST = "https://api-testnet.qore.host";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };

interface StoredAnchor {
  account: Hex;
  reportHash: Hex;
  sourceHash: Hex;
  findings: number;
  blockNumber: bigint;
  timestamp: bigint;
}

/** What the page sent, for the test to check. */
export interface FakeChain {
  /** Native transactions broadcast through REST, as raw bytes. */
  nativeTxs: Uint8Array[];
  /** Anchors the ledger accepted, oldest first. */
  anchors: StoredAnchor[];
  /** JSON-RPC methods the fake did not know. */
  unknown: string[];
  /** Seals SisirSealV2 accepted, oldest first, each after a real ML-DSA-87 check of the QoreSign message. */
  seals: (StoredAnchor & { nonce: bigint })[];
  /** Signatures the fake SisirSealV2 refused. */
  refused: number;
}

/**
 * SisirSealV2 in the fake chain. The account's ML-DSA-87 key is the canonical key of the QoreX mock's phrase, as
 * QoreX would have registered it; the signature is checked with ML-DSA-87 over the QoreSign message, as pqcVerify does.
 */
function sealV2(chain: FakeChain) {
  const keys = new Map<string, Uint8Array>();
  const keyOf = (account: Hex, native?: string) => {
    if (native && !keys.has(account.toLowerCase())) keys.set(account.toLowerCase(), deriveCanonicalPqKey({ mnemonic: PUBLIC_TEST_MNEMONIC, address: native }).publicKey);
    return keys.get(account.toLowerCase());
  };
  const nonce = (a: Hex) => BigInt(chain.seals.filter((x) => x.account.toLowerCase() === a.toLowerCase()).length);
  const data = (a: Hex, r: Hex, src: Hex, f: number) =>
    keccak256(encodePacked(["string", "uint256", "address", "address", "uint256", "bytes32", "bytes32", "uint16"], ["SisirSeal:anchor:v2", 9800n, E2E_SEAL_V2, a, nonce(a), r, src, f]));
  const check = (a: Hex, r: Hex, src: Hex, f: number, sig: Hex): boolean => {
    const pk = keyOf(a);
    return !!pk && pqVerify(pk, messagePqSignBytes("qorechain-diana", data(a, r, src, f)), Buffer.from(sig.slice(2), "hex"));
  };
  return { keyOf, nonce, data, check };
}

const SEAL_SELECTOR = Buffer.from(toFunctionSelector("anchorSigned(bytes32,bytes32,uint16,bytes)").slice(2), "hex");
/** anchorSigned calldata with a 4,627-byte signature: selector, four head words, the length word, 145 data words. */
const SEAL_CALL_LENGTH = 4 + 32 * 5 + 32 * 145;

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
}

const ANCHOR_SELECTOR = Buffer.from(toFunctionSelector("anchor(bytes32,bytes32,uint16)").slice(2), "hex");

/**
 * A Native transaction that carries a `MsgCrossVMCall` into the ledger: the signer and the `anchor` call inside it.
 * Read from the signed bytes by search, which is enough for the one message shape the page sends.
 */
function crossVmAnchor(tx: Buffer): { sender: string; data: Hex } | null {
  if (!tx.includes(Buffer.from(CROSS_VM_CALL_TYPE_URL)) || !tx.includes(Buffer.from(E2E_LEDGER))) return null;
  const sender = /qor1[02-9ac-hj-np-z]{38}/.exec(tx.toString("latin1"))?.[0];
  const at = tx.indexOf(ANCHOR_SELECTOR);
  if (!sender || at < 0) return null;
  return { sender, data: `0x${tx.subarray(at, at + 4 + 96).toString("hex")}` };
}

/** Answers the testnet REST and EVM endpoints inside the browser, so the anchor flow runs offline. */
export async function installFakeChain(page: Page): Promise<FakeChain> {
  const chain: FakeChain = { nativeTxs: [], anchors: [], unknown: [], seals: [], refused: 0 };
  const v2 = sealV2(chain);
  let block = 1000n;
  const receipts = new Map<Hex, { block: bigint; from: Hex }>();

  await page.route(`${REST}/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/qorechain/pqc/v1/account/")) return json(route, { found: false }, 404);
    if (path.startsWith("/cosmos/auth/v1beta1/account_info/")) return json(route, { info: { account_number: "42", sequence: String(chain.nativeTxs.length) } });
    if (path.startsWith("/cosmos/upgrade/v1beta1/applied_plan/")) return json(route, { height: "0" });
    if (path === "/cosmos/tx/v1beta1/txs" && req.method() === "POST") {
      const bytes = Buffer.from((req.postDataJSON() as { tx_bytes: string }).tx_bytes, "base64");
      chain.nativeTxs.push(new Uint8Array(bytes));
      const sealAt = bytes.includes(Buffer.from(E2E_SEAL_V2)) ? bytes.indexOf(SEAL_SELECTOR) : -1;
      if (sealAt >= 0) {
        const sender = /qor1[02-9ac-hj-np-z]{38}/.exec(bytes.toString("latin1"))![0];
        const account = toEvmAddress(sender) as Hex;
        v2.keyOf(account, sender);
        const callData = `0x${bytes.subarray(sealAt, sealAt + SEAL_CALL_LENGTH).toString("hex")}` as Hex;
        const [r, src, f, sig] = decodeFunctionData({ abi: sisirSealV2Abi, data: callData }).args as readonly [Hex, Hex, number, Hex];
        if (!v2.check(account, r, src, f, sig)) {
          chain.refused += 1;
          return json(route, { tx_response: { code: 7, codespace: "evm", raw_log: "BadSignature", txhash: keccak256(bytes).slice(2).toUpperCase() } });
        }
        block += 1n;
        chain.seals.push({ account, reportHash: r, sourceHash: src, findings: f, nonce: v2.nonce(account), blockNumber: block, timestamp: 1_764_000_000n });
      }
      const call = crossVmAnchor(bytes);
      if (call) {
        const args = decodeFunctionData({ abi: sisirLedgerAbi, data: call.data }).args as readonly [Hex, Hex, number];
        block += 1n;
        chain.anchors.push({ account: toEvmAddress(call.sender) as Hex, reportHash: args[0], sourceHash: args[1], findings: args[2], blockNumber: block, timestamp: 1_764_000_000n });
      }
      return json(route, { tx_response: { code: 0, codespace: "", raw_log: "", txhash: keccak256(bytes).slice(2).toUpperCase() } });
    }
    if (path.startsWith("/cosmos/tx/v1beta1/txs/")) {
      block += 1n;
      return json(route, {
        tx_response: { code: 0, height: String(block) },
        tx: { body: { extension_options: [{ "@type": "/qorechain.pqc.v1.PQCHybridSignature" }] } },
      });
    }
    return json(route, { code: 5, message: `fake chain: no answer for ${path}` }, 404);
  });

  async function answer(method: string, params: unknown[]): Promise<unknown> {
    switch (method) {
      case "eth_chainId":
        return "0x2648";
      case "eth_blockNumber":
        return toHex(block);
      case "eth_gasPrice":
        return toHex(112_500_000_000n);
      case "eth_getBalance":
        // RainbowKit shows the connected account's balance: 10 test QOR.
        return toHex(10n * 10n ** 18n);
      case "eth_maxPriorityFeePerGas":
        return "0x0";
      case "eth_getBlockByNumber":
        return {
          number: toHex(block),
          hash: keccak256(toHex(block)),
          parentHash: keccak256(toHex(block - 1n)),
          timestamp: toHex(1_764_000_000n),
          baseFeePerGas: toHex(100_000_000_000n),
          gasLimit: "0x1c9c380",
          gasUsed: "0x0",
          miner: E2E_LEDGER,
          transactions: [],
        };
      case "eth_feeHistory":
        return { oldestBlock: toHex(block), baseFeePerGas: [toHex(100_000_000_000n), toHex(100_000_000_000n)], gasUsedRatio: [0], reward: [["0x0"]] };
      case "eth_estimateGas":
        return toHex(180_000n);
      case "eth_getTransactionCount":
        return toHex(chain.nativeTxs.length);
      case "eth_call": {
        const { data, to, from } = params[0] as { data: Hex; to?: string; from?: Hex };
        if (to?.toLowerCase() === E2E_SEAL_V2) {
          const c = decodeFunctionData({ abi: sisirSealV2Abi, data });
          const res = (functionName: string, result: unknown) => encodeFunctionResult({ abi: sisirSealV2Abi, functionName, result } as never);
          switch (c.functionName) {
            case "latest":
              return res("latest", [...chain.seals].reverse().slice(0, Number(c.args[0])));
            case "isQuantumReady":
              // QoreX registers the key in its own transaction before the first one it sends, as for the ledger.
              return res("isQuantumReady", chain.nativeTxs.length > 0 || v2.keyOf(c.args[0]) !== undefined);
            case "nonces":
              return res("nonces", v2.nonce(c.args[0]));
            case "sealData": {
              const [a, r, src, f] = c.args;
              return res("sealData", v2.data(a, r, src, f));
            }
            case "anchorSigned": {
              const [r, src, f, sig] = c.args;
              const account = from as Hex;
              // The page simulates before it sends; the sender's key is the mock's canonical key for that account.
              v2.keyOf(account, addressFromBytes(Buffer.from(account.slice(2), "hex")).bech32);
              if (v2.check(account, r, src, f, sig)) return res("anchorSigned", BigInt(chain.seals.length));
              chain.refused += 1;
              throw Object.assign(new Error("execution reverted"), { code: 3, data: encodeErrorResult({ abi: sisirSealV2Abi, errorName: "BadSignature", args: [account] }) });
            }
            default:
              throw new Error(`fake chain: SisirSealV2 ${c.functionName}`);
          }
        }
        if (to?.toLowerCase() === E2E_SEAL) {
          const seal = decodeFunctionData({ abi: sisirSealAbi, data });
          return encodeFunctionResult({ abi: sisirSealAbi, functionName: "latest", result: E2E_SEALS.slice(0, Number(seal.args[0])) });
        }
        const call = decodeFunctionData({ abi: sisirLedgerAbi, data });
        // QoreX registers the key in its own transaction before the first one it sends; any earlier Native transaction counts.
        if (call.functionName === "isQuantumReady") return encodeFunctionResult({ abi: sisirLedgerAbi, functionName: "isQuantumReady", result: chain.nativeTxs.length > 0 });
        if (call.functionName === "anchor") return encodeFunctionResult({ abi: sisirLedgerAbi, functionName: "anchor", result: BigInt(chain.anchors.length) });
        if (call.functionName !== "latest") throw new Error(`fake chain: eth_call ${data.slice(0, 10)}`);
        const list = [...chain.anchors].reverse().slice(0, Number(call.args[0]));
        return encodeFunctionResult({ abi: sisirLedgerAbi, functionName: "latest", result: list });
      }
      case "eth_sendRawTransaction": {
        const raw = params[0] as TransactionSerialized;
        const tx = parseTransaction(raw);
        const from = await recoverTransactionAddress({ serializedTransaction: raw });
        const call = decodeFunctionData({ abi: sisirLedgerAbi, data: tx.data ?? "0x" });
        if (call.functionName !== "anchor" || tx.to?.toLowerCase() !== E2E_LEDGER) throw new Error("fake chain: unexpected transaction");
        block += 1n;
        const [reportHash, sourceHash, findings] = call.args;
        chain.anchors.push({ account: from, reportHash, sourceHash, findings, blockNumber: block, timestamp: 1_764_000_000n });
        const hash = keccak256(raw);
        receipts.set(hash, { block, from });
        return hash;
      }
      case "eth_getTransactionReceipt": {
        const hash = params[0] as Hex;
        const r = receipts.get(hash);
        if (!r) return null;
        return {
          transactionHash: hash,
          transactionIndex: "0x0",
          blockHash: keccak256(toHex(r.block)),
          blockNumber: toHex(r.block),
          from: r.from,
          to: E2E_LEDGER,
          cumulativeGasUsed: "0x2bf20",
          gasUsed: "0x2bf20",
          effectiveGasPrice: toHex(112_500_000_000n),
          contractAddress: null,
          logs: [],
          logsBloom: `0x${"00".repeat(256)}`,
          status: "0x1",
          type: "0x0",
        };
      }
      default:
        chain.unknown.push(method);
        throw Object.assign(new Error(`fake chain: ${method} not answered`), { code: -32601 });
    }
  }

  await page.route(`${EVM}/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = req.postDataJSON() as { id: number; method: string; params?: unknown[] } | { id: number; method: string; params?: unknown[] }[];
    const one = async (r: { id: number; method: string; params?: unknown[] }) => {
      try {
        return { jsonrpc: "2.0", id: r.id, result: await answer(r.method, r.params ?? []) };
      } catch (e) {
        const err = e as { code?: number; data?: Hex; message: string };
        return { jsonrpc: "2.0", id: r.id, error: { code: err.code ?? -32000, message: err.message, ...(err.data ? { data: err.data } : {}) } };
      }
    };
    return json(route, Array.isArray(body) ? await Promise.all(body.map(one)) : await one(body));
  });

  return chain;
}
