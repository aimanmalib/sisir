import { useReadContract } from 'wagmi';
import { sisirSealAbi } from '../anchor/ledger.js';
import { config } from '../config.js';
import { appChainId } from '../wagmi.js';
import { useI18n } from '../i18n/i18n.js';
import { short } from './AnchorPanel.js';

/**
 * The newest signed reports, read from SisirSeal over the public EVM RPC (decision 0016). SisirSeal records a report
 * only after the pqcVerify precompile accepts the anchoring account's ML-DSA-87 signature, so every row carries that
 * check. Hidden until the contract is deployed. No wallet needed.
 */
export function SignedSeals({ seal }: { seal: `0x${string}` | null }) {
  const { t, lang } = useI18n();
  const { data, isPending, isError } = useReadContract({
    address: seal ?? undefined,
    abi: sisirSealAbi,
    functionName: 'latest',
    args: [BigInt(config.anchor.recentLimit)],
    chainId: appChainId,
    query: { enabled: seal !== null },
  });
  if (seal === null) return null;
  const date = new Intl.DateTimeFormat(lang === 'ms' ? 'ms-MY' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  let body;
  if (isError) body = <p className="recent__note">{t('seal.error')}</p>;
  else if (isPending) body = <p className="recent__note">{t('seal.loading')}</p>;
  else if (data.length === 0) body = <p className="recent__note">{t('seal.empty')}</p>;
  else
    body = (
      <ol className="recent__list">
        {data.map((s) => (
          <li key={`${s.account}-${s.nonce}`} className="recent__item">
            <code className="recent__hash" title={s.reportHash}>
              {short(s.reportHash)}
            </code>
            <span className="seal__check">{t('seal.checked')}</span>
            <span className="recent__meta">
              <span title={s.account}>
                {t('anchor.col.account')} {short(s.account)}
              </span>
              <span>
                {t('anchor.col.findings')} {s.findings}
              </span>
              <span>
                {t('seal.nonce')} {s.nonce.toString()}
              </span>
              <span>
                {t('anchor.col.block')} {s.blockNumber.toString()}
              </span>
            </span>
            <time className="recent__time" dateTime={new Date(Number(s.timestamp) * 1000).toISOString()}>
              {date.format(new Date(Number(s.timestamp) * 1000))}
            </time>
          </li>
        ))}
      </ol>
    );

  return (
    <section className="recent seal" aria-labelledby="seal-title">
      <h3 id="seal-title" className="anchor__title">
        {t('seal.title')}
      </h3>
      <p className="recent__note">
        {t('seal.intro')}{' '}
        <code className="seal__address" title={seal}>
          {short(seal)}
        </code>
      </p>
      {body}
    </section>
  );
}
