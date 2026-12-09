import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Düğüm yolundan dal adı ("0.1.2" -> "K1.2"); rota modülünün emirdeki dal kuralıyla aynıdır.
export const dalAdi = (dugum: string): string => `K${dugum.slice(2)}`;

// 4309 D2: seviyede patlatılan emrin künyesinde besleme bağı. Ana emirde "Alt parça emirleri", ayrı açılan alt parça emrinde "Beslediği emir"
// (beslenen emir silindiyse düğüm iz olarak kalır). Bağ yoksa görünmez.
export function BeslemeBagi({ emirId }: { emirId: number }) {
  const d = useQuery({
    queryKey: anahtarlar.adimli(emirId),
    queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(emirId)}`),
  });
  const e = d.data?.emir;
  const altlar = e?.altParcaEmirleri ?? [];
  const besleme = e?.besleme ?? null;
  if (altlar.length === 0 && besleme === null) return null;
  return (
    <dl className="tc-emir-besleme">
      {altlar.length > 0 && (
        <div>
          <dt>Alt parça emirleri</dt>
          <dd>
            {altlar.map((a, i) => (
              <span key={a.id}>
                {i > 0 && ', '}
                <Link to={`/uretim-emirleri/${String(a.id)}`}>{a.emirNo}</Link> <small>{dalAdi(a.dugum)}{a.durum === 'iptal' ? ', iptal' : ''}</small>
              </span>
            ))}
          </dd>
        </div>
      )}
      {besleme !== null && (
        <div>
          <dt>Beslediği emir</dt>
          <dd>
            {besleme.emir === null ? <span>Silinmiş emir</span> : <Link to={`/uretim-emirleri/${String(besleme.emir.id)}`}>{besleme.emir.emirNo}</Link>}
            {' '}<small>{dalAdi(besleme.dugum)}</small>
          </dd>
        </div>
      )}
    </dl>
  );
}
