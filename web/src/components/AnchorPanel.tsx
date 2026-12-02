import { getQorexNative } from '@qorechain/qorex-types';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { useState, type ReactNode } from 'react';
import { useAccount } from 'wagmi';
import type { AnchorDockProps } from '../anchor/AnchorDock.js';
import { useAnchor, type AnchorReceipt, type StepState } from '../anchor/useAnchor.js';
import { config } from '../config.js';
import { useI18n } from '../i18n/i18n.js';

/** 0x1234…cdef: enough to recognise, with the full value in the title and the copy button. */
export function short(hex: string): string {
  return hex.length > 14 ? `${hex.slice(0, 8)}…${hex.slice(-6)}` : hex;
}

/** A transaction hash that opens the testnet explorer in a new tab. */
export function TxLink({ hash }: { hash: string }) {
  const { t } = useI18n();
  return (
    <a href={config.chain.explorerTx.replace('{hash}', hash)} target="_blank" rel="noopener noreferrer" title={hash}>
      <code>{t('anchor.tx', { hash: short(hash) })}</code>
    </a>
  );
}

/** An address that opens the testnet explorer in a new tab. */
export function AddressLink({ address, children }: { address: string; children: ReactNode }) {
  return (
    <a className="addr-link" href={config.chain.explorerAddress.replace('{address}', address)} target="_blank" rel="noopener noreferrer" title={address}>
      {children}
    </a>
  );
}

type CopyState = 'idle' | 'copied' | 'blocked';
const COPY_TEXT: Record<CopyState, string> = { idle: 'anchor.copy', copied: 'anchor.copied', blocked: 'anchor.copyBlocked' };

/** One hash on the report slip. A browser that refuses the clipboard gets a plain answer, not a silent button. */
export function HashRow({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const [copy, setCopy] = useState<CopyState>('idle');
  const onCopy = () => {
    const write = navigator.clipboard?.writeText(value) ?? Promise.reject(new Error('no clipboard'));
    write.then(
      () => setCopy('copied'),
      () => setCopy('blocked'),
    );
  };
  return (
    <div className="slip__row">
      <dt>{label}</dt>
      <dd>
        <code title={value}>{short(value)}</code>
        <button type="button" className="slip__copy" onClick={onCopy} aria-label={`${t('anchor.copy')}: ${label}`}>
          {t(COPY_TEXT[copy])}
        </button>
        {copy === 'blocked' ? (
          <span className="slip__blocked" role="status">
            {t('anchor.copyBlockedHint')}
            <code className="slip__full">{value}</code>
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function Step({ n, title, hint, state, children }: { n: number; title: string; hint: string; state: 'todo' | 'now' | 'done'; children?: ReactNode }) {
  return (
    <li className="step" data-state={state}>
      <span className="step__n" aria-hidden="true">
        {n}
      </span>
      <div className="step__body">
        <h4 className="step__title">{title}</h4>
        <p className="step__hint">{hint}</p>
        {children}
      </div>
    </li>
  );
}

function StepError({ step }: { step: StepState<unknown> }) {
  const { t } = useI18n();
  if (step.status !== 'error') return null;
  return (
    <p className="step__error" role="alert">
      {t(`anchor.error.${step.kind}`, { detail: step.detail ?? '' })}
    </p>
  );
}

/** The ledger call's button: the same label on both lanes. */
function AnchorButton({ step, enabled, onClick }: { step: StepState<AnchorReceipt>; enabled: boolean; onClick: () => Promise<void> }) {
  const { t } = useI18n();
  return (
    <button type="button" className={step.status === 'done' ? 'btn' : 'btn btn--primary'} onClick={() => void onClick()} disabled={!enabled || step.status === 'pending'}>
      {step.status === 'pending' ? t('anchor.sending') : t('anchor.send')}
    </button>
  );
}

/** Where the anchor landed. The Native lane also says whether the ML-DSA-87 layer is in the transaction, and for which account. */
function AnchorDone({ step }: { step: StepState<AnchorReceipt> }) {
  const { t } = useI18n();
  if (step.status !== 'done') return null;
  const r = step.receipt;
  return (
    <>
      <p className="step__ok" role="status">
        {r.blockNumber !== null ? t('anchor.anchored', { block: r.blockNumber.toString() }) : t('anchor.anchoredNoBlock')}{' '}
        {r.shield ? `${t('anchor.shieldLabel', { state: t(`anchor.shield.${r.shield}`) })} ` : null}
        <TxLink hash={r.txHash} />
      </p>
      {r.account ? <p className="step__aside">{t('anchor.nativeAccount', { account: short(r.account) })}</p> : null}
    </>
  );
}

/**
 * "Register my key" (decision 0018): shown once the anchor step finds the account has no ML-DSA-87 key on chain, and
 * kept with its receipt after the send so the next click on Anchor has a reason to work.
 */
function KeySetup({ anchorStep, keyStep, onRegister }: { anchorStep: StepState<AnchorReceipt>; keyStep: StepState<{ txHash: string }>; onRegister: () => Promise<void> }) {
  const { t } = useI18n();
  const asked = anchorStep.status === 'error' && anchorStep.kind === 'needKey';
  if (!asked && keyStep.status === 'idle') return null;
  const k = config.anchor.keySetup;
  return (
    <div className="keysetup">
      <p className="step__hint">{t('anchor.keyHint', { amount: k.amount, denom: k.denom })}</p>
      {keyStep.status === 'done' ? (
        <p className="step__ok" role="status">
          {t('anchor.keyDone')} <TxLink hash={keyStep.receipt.txHash} />
        </p>
      ) : (
        <button type="button" className="btn btn--primary" onClick={() => void onRegister()} disabled={keyStep.status === 'pending'}>
          {keyStep.status === 'pending' ? t('anchor.sending') : t('anchor.registerKey')}
        </button>
      )}
      <StepError step={keyStep} />
    </div>
  );
}

/** "Anchor this report": the report slip, then connect and anchor (Native lane), or connect, open a window, anchor (EVM lane). */
export function AnchorPanel({ digest, fileName, reason, ledger }: AnchorDockProps & { ledger: `0x${string}` | null }) {
  const { t } = useI18n();
  const { isConnected, chainId, address } = useAccount();
  const { lane, windowStep, anchorStep, keyStep, openWindow, registerKey, anchor } = useAnchor(digest, ledger);
  const onChain = isConnected && chainId === config.chain.id;
  const live = ledger !== null && digest !== null;
  const windowDone = windowStep.status === 'done';
  const a = config.anchor;

  return (
    <section className="anchor" aria-labelledby="anchor-title">
      <h3 id="anchor-title" className="anchor__title">
        {t('anchor.heading')}
      </h3>
      <p className="anchor__intro">{t('anchor.intro')}</p>
      {digest ? (
        <dl className="slip">
          <div className="slip__row">
            <dt>{t('anchor.file')}</dt>
            <dd>{fileName}</dd>
          </div>
          <HashRow label={t('anchor.report')} value={digest.reportHash} />
          <HashRow label={t('anchor.source')} value={digest.sourceHash} />
          <div className="slip__row">
            <dt>{t('anchor.findings')}</dt>
            <dd>{digest.findings}</dd>
          </div>
        </dl>
      ) : (
        <p className="anchor__note">{t(reason === 'parse' ? 'anchor.parse' : 'anchor.empty')}</p>
      )}
      {ledger === null ? <p className="anchor__note">{t('anchor.noLedger')}</p> : null}
      <ol className="steps" data-live={live || undefined}>
        <Step n={1} title={t('anchor.step1')} hint={t('anchor.step1Hint')} state={onChain ? 'done' : 'now'}>
          <ConnectButton.Custom>
            {({ account, chain, openConnectModal, openAccountModal, openChainModal, mounted }) => {
              if (!mounted) return null;
              if (!account)
                return (
                  <button type="button" className="btn btn--primary" onClick={openConnectModal} disabled={!live}>
                    {t('anchor.connect')}
                  </button>
                );
              if (chain?.unsupported || chain?.id !== config.chain.id)
                return (
                  <button type="button" className="btn" onClick={openChainModal}>
                    {t('anchor.wrongNetwork')}
                  </button>
                );
              return (
                <button type="button" className="btn btn--quiet" onClick={openAccountModal}>
                  {t('anchor.account', { address: account.displayName })}
                </button>
              );
            }}
          </ConnectButton.Custom>
        </Step>
        {lane === 'native' ? (
          <Step n={2} title={t('anchor.nativeStep')} hint={t('anchor.nativeHint')} state={anchorStep.status === 'done' ? 'done' : onChain ? 'now' : 'todo'}>
            {getQorexNative() ? null : <p className="step__aside">{t('anchor.noQorex')}</p>}
            <AnchorButton step={anchorStep} enabled={live && onChain && !(anchorStep.status === 'error' && anchorStep.kind === 'needKey')} onClick={anchor} />
            <AnchorDone step={anchorStep} />
            <StepError step={anchorStep} />
            <KeySetup anchorStep={anchorStep} keyStep={keyStep} onRegister={registerKey} />
          </Step>
        ) : (
          <>
            <Step
              n={2}
              title={t('anchor.step2')}
              hint={t('anchor.step2Hint', { txs: a.windowMaxTxs, blocks: a.windowBlocks })}
              state={windowDone ? 'done' : onChain ? 'now' : 'todo'}
            >
              <button type="button" className={windowDone ? 'btn' : 'btn btn--primary'} onClick={() => void openWindow()} disabled={!live || !onChain || windowStep.status === 'pending'}>
                {windowStep.status === 'pending' ? t('anchor.opening') : t('anchor.open')}
              </button>
              {windowStep.status === 'done' ? (
                <p className="step__ok" role="status">
                  {t('anchor.windowOpen', { account: short(windowStep.receipt.account) })}{' '}
                  {t('anchor.shieldLabel', { state: t(`anchor.shield.${windowStep.receipt.shield}`) })}{' '}
                  <TxLink hash={windowStep.receipt.txHash} />
                </p>
              ) : null}
              {windowStep.status === 'done' && address && windowStep.receipt.account.toLowerCase() !== address.toLowerCase() ? (
                <p className="step__aside">{t('anchor.windowOther', { evm: short(address) })}</p>
              ) : null}
              <StepError step={windowStep} />
            </Step>
            <Step n={3} title={t('anchor.step3')} hint={t('anchor.step3Hint')} state={anchorStep.status === 'done' ? 'done' : windowDone ? 'now' : 'todo'}>
              <AnchorButton step={anchorStep} enabled={live && onChain && windowDone} onClick={anchor} />
              <AnchorDone step={anchorStep} />
              <StepError step={anchorStep} />
            </Step>
          </>
        )}
      </ol>
    </section>
  );
}
