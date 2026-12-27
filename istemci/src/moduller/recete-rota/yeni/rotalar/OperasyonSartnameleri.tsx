import { useQuery } from '@tanstack/react-query';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Rozet } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { sartnameDegerMetni } from '#paylasilan/sartname-degeri.ts';
import { useRevizyonSartnameleri } from '../sartnameler/veri.ts';
import './rotalar.css';

// Ürünün standart rotasının yürürlükteki revizyonu: SOP ve emir bu revizyondan kurulur (sunucu rota/sorgular.ts yururluktekiRevizyonId
// yalnız standart rotaya bakar). Standart rota yoksa revizyon da yoktur; başka rotanın revizyonu seçilmez.
export function yururluktekiRevizyonId(c: Pick<UrunRevizyonlariCevabi, 'rotalar' | 'revizyonlar'>): number | null {
  const standart = c.rotalar.find((r) => r.standart);
  if (standart === undefined) return null;
  return c.revizyonlar.find((r) => r.durum === 'yururlukte' && r.rotaId === standart.id)?.id ?? null;
}

export const useUrunRevizyonlari = (urunId: number, acik = true) => useQuery({
  queryKey: ['recete-rota', 'yeni', 'urun-revizyonlari', urunId] as const,
  enabled: acik,
  queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunId)}`),
});

// Operasyonun yürürlükteki revizyondaki şartnameleri, yalnız okunur (4209 A): bağlama taslak revizyonda, Reçete ve Rota'da kalır.
export function OperasyonSartnameleri({ urunId, opNo }: { urunId: number; opNo: number }) {
  const urun = useUrunRevizyonlari(urunId);
  const revizyonId = urun.data === undefined ? null : yururluktekiRevizyonId(urun.data);
  const okuma = useRevizyonSartnameleri(revizyonId);
  const satirlar = okuma.data?.adimlar.find((a) => a.opNo === opNo)?.sartnameler ?? [];
  const hata = urun.error ?? okuma.error;
  return (
    <section className="tc-rr1-op-sartname" aria-label="Şartnameler">
      <h4>Şartnameler</h4>
      {hata !== null && <p className="tc-rr1-hata" role="alert">{hataIletisi(hata, 'Operasyonun şartnameleri okunamadı.')}</p>}
      {urun.isSuccess && revizyonId === null && <p className="tc-rr1-ipucu">Standart rotanın yürürlükte revizyonu yok; şartname gösterilmez.</p>}
      {okuma.isSuccess && satirlar.length === 0 && <p className="tc-rr1-ipucu">Bu operasyona bağlı şartname yok.</p>}
      {satirlar.length > 0 && (
        <ul className="tc-rr1-sartnameler">
          {satirlar.map((x) => {
            const degerler = (x.yururlukte?.parametreler ?? [])
              .map((p) => { const m = sartnameDegerMetni(p, p.adimdaDegisir ? (x.degerler[p.anahtar] ?? null) : p.varsayilan); return m === null ? null : `${p.ad}: ${m}`; })
              .filter((m) => m !== null);
            return (
              <li key={x.sartname.id} className="tc-rr1-sartname">
                <div className="tc-rr1-sartname-ust">
                  <span className="tc-rr1-sartname-ad">
                    <b>{`${x.sartname.kod} · ${x.sartname.ad}`}</b>
                    {degerler.length > 0 && <small className="tc-rr1-ipucu">{degerler.slice(0, 4).join(' · ')}</small>}
                  </span>
                  {x.yururlukte ? <Rozet ton="tamam" gorunum="cizgi">{`Sürüm ${String(x.yururlukte.surumNo)}`}</Rozet>
                    : <Rozet ton="uyari" gorunum="cizgi">Yayında değil</Rozet>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="tc-rr1-ipucu">Şartname rota revizyonuna bağlıdır; yürürlükteki revizyonda değişmez, taslak revizyonda Reçete ve Rota'da bağlanır.</p>
    </section>
  );
}
