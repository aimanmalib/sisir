import { getQorexNative } from '@qorechain/qorex-types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { usePublicClient } from 'wagmi';
import type { ReportDigest } from '@sisir/report';
import { classifyAnchorError } from '../anchor/errors.js';
import { SealError, sealFromNative, type SealResult } from '../anchor/sealV2.js';
import { config } from '../config.js';
import { useI18n } from '../i18n/i18n.js';
import { appChainId } from '../wagmi.js';
import { short } from './AnchorPanel.js';

type SealErrorKind = 'rejected' | 'notInstalled' | 'cannotSign' | 'noKey' | 'badSignature' | 'chainRefused' | 'failed';

type State =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'done'; result: SealResult; reportHash: string }
  | { status: 'error'; kind: SealErrorKind; detail?: string };

/** Sorts a failure into a line the panel can explain in either language. */
export function classifySealError(error: unknown): SealErrorKind {
  if (error instanceof SealError) return error.kind === 'noPqSignature' ? 'cannotSign' : error.kind;
  const all = JSON.stringify(error, Object.getOwnPropertyNames(error ?? {})) + String((error as { message?: unknown })?.message ?? '');
  if (/signArbitrary not yet supported/i.test(all)) return 'cannotSign';
  if (/BadSignature/.test(all)) return 'badSignature';
  if (/NotQuantumReady/.test(all)) return 'noKey';
  const kind = classifyAnchorError(error);
  return kind === 'rejected' || kind === 'notInstalled' || kind === 'chainRefused' ? kind : 'failed';
}

/**
 * "Sign and seal with QoreX" (decision 0017): QoreX signs the report with the account's ML-DSA-87 key in the QoreSign
 * message format, and SisirSealV2 checks that signature on chain with pqcVerify before it records the report.
 */
export function SignSeal({ digest, seal }: { digest: ReportDigest | null; seal: `0x${string}` | null }) {
  const { t } = useI18n();
  const client = usePublicClient({ chainId: appChainId });
  const queries = useQueryClient();
  const [state, setState] = useState<State>({ status: 'idle' });
  const reportHash = digest?.reportHash ?? null;
  useEffect(() => {
    setState((s) => (s.status === 'done' && s.reportHash === reportHash ? s : { status: 'idle' }));
  }, [reportHash]);
  if (seal === null) return null;

  const onSeal = async () => {
    if (!digest || !client) return;
    setState({ status: 'pending' });
    try {
      const native = getQorexNative();
      if (!native) throw new Error('QoreX is not installed');
      const result = await sealFromNative(native, client, { seal, chainId: config.chain.nativeId, gasLimit: config.anchor.nativeSealGas }, digest);
      if (result.code !== 0) {
        setState({ status: 'error', kind: 'chainRefused', detail: `code ${result.code}, ${result.txHash}` });
        return;
      }
      setState({ status: 'done', result, reportHash: digest.reportHash });
      await queries.invalidateQueries();
    } catch (e) {
      const kind = getQorexNative() ? classifySealError(e) : 'notInstalled';
      setState({ status: 'error', kind });
    }
  };

  return (
    <section className="anchor signseal" aria-labelledby="signseal-title">
      <h3 id="signseal-title" className="anchor__title">
        {t('seal2.heading')}
      </h3>
      <p className="anchor__intro">{t('seal2.intro')}</p>
      <button type="button" className="btn btn--primary" onClick={() => void onSeal()} disabled={!digest || state.status === 'pending'}>
        {state.status === 'pending' ? t('seal2.waiting') : t('seal2.button')}
      </button>
      <p className="step__hint">{t('seal2.hint')}</p>
      {state.status === 'error' ? (
        <p className="step__error" role="alert">
          {t(`seal2.error.${state.kind}`, { detail: state.detail ?? '' })}
        </p>
      ) : null}
      {state.status === 'done' ? (
        <div role="status">
          <p className="step__ok">
            {state.result.height !== undefined ? t('seal2.sealed', { block: String(state.result.height) }) : t('seal2.sealedNoBlock')}{' '}
            <code title={state.result.txHash}>{t('anchor.tx', { hash: short(state.result.txHash) })}</code>
          </p>
          <p className="step__aside">
            <span className="seal__check">{t('seal.checked')}</span>{' '}
            {t('seal2.signedAs', { account: short(state.result.account), nonce: state.result.nonce.toString() })}
          </p>
        </div>
      ) : null}
    </section>
  );
}
