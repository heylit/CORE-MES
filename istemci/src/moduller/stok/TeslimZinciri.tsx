import { useQuery } from '@tanstack/react-query';
import type { Teslim, TeslimZinciriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni } from './ortak.tsx';

// 4404 D6: kartın malzeme akışı; her teslim (malzeme etiketi) bir satır, gönderim sırasıyla. Satır nereden nereye, kim verdi kim aldı,
// ne kadar gitti ne kadar alındı söyler. Lotu ayrılamayan teslim emrin öteki lot kartında da görünür: "iki kartta ortak" (toplanırsa çift sayılır).
const yer = (u: Teslim['kaynak']): string => u.ad ?? u.kod;
export function farkMetni(t: Pick<Teslim, 'miktar' | 'alinan'>): string | null {
  if (t.alinan === null) return null;
  const fark = Math.round((Number(t.alinan) - Number(t.miktar)) * 1000) / 1000;
  return fark === 0 ? null : `fark ${fark > 0 ? '+' : '−'}${miktarMetni(String(Math.abs(fark)))}`;
}
export function durumMetni(t: Pick<Teslim, 'durum' | 'miktar' | 'alinan' | 'redNedeni'>): string {
  if (t.durum === 'yolda') return 'Yolda';
  if (t.durum === 'iptal') return 'İptal edildi';
  if (t.durum === 'red') return `Reddedildi${t.redNedeni ? `: ${t.redNedeni}` : ''}`;
  const fark = farkMetni(t);
  return fark === null ? 'Alındı' : `Alındı ${miktarMetni(t.alinan)} · ${fark}`;
}

// 4494 D2: kart emrin tek lotuyla açılınca lotu ayrılmadan giden teslim satırı kartın lotunu almaz (stok partisi değişmez); "lotsuz" yazar.
export function TeslimZinciri({ id, lotlu = false }: { id: number; lotlu?: boolean }) {
  const q = useQuery({ queryKey: [...anahtarlar.hepsi, 'teslim-zinciri', id], queryFn: () => api.get<TeslimZinciriCevabi>(`/stok/refakat-partileri/${id}/akis`), retry: false });
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} />;
  const { teslimler, ortakIdler, sinirda } = q.data;
  if (teslimler.length === 0) return <p className="tc-stok-not">Henüz teslim yok.</p>;
  const ortak = new Set(ortakIdler);
  return (
    <>
      <ol className="tc-stok-akis-liste" aria-label="Teslim zinciri">
        {teslimler.map((t) => (
          <li key={t.id} data-durum={t.durum}>
            <span>
              {t.no} · {yer(t.kaynak)} → {yer(t.hedef)}
              <small>
                {durumMetni(t)} · {t.gonderenAd ?? '—'}{t.aliciAd ?? t.kapatanAd ? ` → ${t.aliciAd ?? t.kapatanAd}` : ''} · {zamanMetni(t.kapanis ?? t.gonderim)}
                {lotlu && t.partiId === null ? ' · lotsuz' : ''}
                {ortak.has(t.id) ? ' · iki kartta ortak' : ''}
              </small>
            </span>
            <strong>{miktarMetni(t.miktar)}</strong>
          </li>
        ))}
      </ol>
      {sinirda && <p className="tc-stok-not">İlk {teslimler.length} teslim gösteriliyor.</p>}
    </>
  );
}
