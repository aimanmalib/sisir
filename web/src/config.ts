import raw from '../../config/app.json';

export interface Sample {
  id: string;
  /** Path from the repository root, as listed in config/app.json. */
  file: string;
}

export interface AppConfig {
  /** explorerTx: a transaction page, `{hash}` replaced; it must name the testnet or the explorer opens mainnet. */
  chain: { id: number; name: string; evmRpc: string; nativeId: string; explorerTx: string; explorerAddress: string };
  /** Deployed contracts; an empty string until deployed. sisirSeal: decision 0016; sisirSealV2: decision 0017. */
  contracts: { sisirLedger: string; sisirSeal: string; sisirSealV2: string };
  links: { repo: string; rules: string };
  /** The public address and the share card that link previews read from the page head. */
  site: {
    url: string;
    ogImage: string;
    ogImageWidth: number;
    ogImageHeight: number;
    /** scripts/og-image.mjs and its test fail when the card grows past this. */
    ogImageMaxBytes: number;
    twitterCard: string;
    /** Page language to Open Graph locale, such as en to en_US. */
    locales: Record<string, string>;
  };
  playground: { lintDelayMs: number; maxSourceBytes: number; defaultLanguage: string; samples: Sample[] };
  /** How the playground opens an EVM window and anchors a report. Gas values are for one `anchor` call. */
  anchor: {
    windowBlocks: number;
    windowMaxTxs: number;
    gasLimit: number;
    maxFeePerGasWei: string;
    /** Gas hint for the native window transaction; QoreX clamps it to 100,000 to 5,000,000. */
    nativeGasLimit: number;
    /** Gas for the Native anchor, one `MsgCrossVMCall` into SisirLedger.anchor (decision 0015). The fee is the whole limit. */
    nativeAnchorGas: number;
    /** Gas for a signed seal, one `MsgCrossVMCall` into SisirSealV2.anchorSigned carrying the 4,627-byte signature (decision 0017). */
    nativeSealGas: number;
    /** Register my key (decision 0018): a send of `amount` `denom` to the account itself, at `gas`. */
    keySetup: { denom: string; amount: string; gas: number };
    recentLimit: number;
    /** Last good copy of the three lists, served by the site (decision 0019). */
    snapshot: { path: string };
  };
  /** The demo video this site serves from a host folder (decision 0014). path is a same-origin route. */
  video: { path: string; bytes: number; sha256: string; cacheSeconds: number };
}

/** Every value the playground may change without touching code. Read from config/app.json at build time. */
export const config: AppConfig = raw;
