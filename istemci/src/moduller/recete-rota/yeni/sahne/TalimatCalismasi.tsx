import { useQueries, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { GeometriModelListeCevabi, GeometriModelSatiri } from '#paylasilan/sozlesme/geometri.ts';
import type { RevizyonAyrintisi, TalimatlarCevabi, TalimatSahneleriCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Rozet } from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { revizyonEki, talimatYolu, anahtarlar as talimatAnahtarlari } from '../sartnameler/veri.ts';
import { useRrYetkisi } from '../yetki.ts';
import { useUrunRevizyonlari, yururluktekiRevizyonId } from '../rotalar/OperasyonSartnameleri.tsx';
import { anahtarlar as sahneAnahtarlari } from './veri.ts';
import { Studyo } from './Studyo.tsx';
import './sahne.css';

// 3D Atölyesi > Talimat (4210 A): parçanın rota adımları, talimat durumu ve 3B sahnesi; stüdyo bu sayfada tam pencere açılır. Sayfa
// rota verisidir ve Reçete ve Rota'nındır (ADR 0006: geometri ile recete-rota aynı kattadır, biri ötekini ithal etmez); menü maddesi
// 3D Atölyesi'nin ikinci menüsündedir (4099 emsali). Seçim adreste durur: ?urun=<malzeme no>&op=<OP>[&revizyon=<id>]. Revizyon
// verilmezse yürürlükteki (standart rota) revizyon; Reçete ve Rota taslak revizyonda düzenlerken revizyonu adrese yazar.

type Model = GeometriModelSatiri;

const sayi = (x: string | null): number | null => {
  const n = Number(x);
  return x !== null && Number.isSafeInteger(n) && n > 0 ? n : null;
};

// Aynı parçanın birden çok model revizyonu tek satır olur: listedeki ilk (en güncel) revizyon gösterilir.
function parcalar(satirlar: readonly Model[]): Model[] {
  const gorulen = new Set<number>();
  return satirlar.filter((s) => s.yayinda !== false && !gorulen.has(s.malzemeNo) && gorulen.add(s.malzemeNo));
}

function ModelListesi({ secili, sec }: { secili: number | null; sec: (m: Model) => void }) {
  const [ara, araYaz] = useAdresAramasi();
  const q = new URLSearchParams({ sayfaBoyu: '50', ...(ara.trim() === '' ? {} : { ara: ara.trim() }) });
  const liste = useQuery({
    queryKey: ['recete-rota', 'yeni', 'talimat-calismasi', 'modeller', ara.trim()] as const,
    queryFn: () => api.get<GeometriModelListeCevabi>(`/geometri/modeller?${q.toString()}`),
  });
  const satirlar = parcalar(liste.data?.satirlar ?? []);
  return (
    <div className="tc-tc-modeller">
      <Girdi etiket="Parça ara" type="search" value={ara} placeholder="Malzeme kodu ya da adı" onChange={(e) => { araYaz(e.target.value); }} />
      {liste.isPending ? <DurumKutusu durum="yukleniyor" />
        : liste.isError ? <DurumKutusu durum="hata" hata={liste.error} yenile={() => { void liste.refetch(); }} />
        : satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj="3B modeli yayında parça yok." />
        : (
          <ul className="tc-tc-liste" aria-label="Parçalar">
            {satirlar.map((m) => (
              <li key={m.malzemeNo}>
                <button type="button" className="tc-tc-parca" aria-pressed={m.malzemeNo === secili} onClick={() => { sec(m); }}>
                  <b>{m.malzemeKodu}</b>
                  <small>{[m.malzemeAdi, m.revKodu === null || m.revKodu === undefined ? null : `rev ${m.revKodu}`].filter((x) => x !== null).join(' · ')}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

function TalimatDurumu({ t }: { t: TalimatlarCevabi | undefined }) {
  if (t === undefined) return <span className="tc-rr1-ipucu">…</span>;
  const son = t.surumler[0];
  return (
    <span className="tc-tc-rozetler">
      {son === undefined ? <Rozet ton="hata" gorunum="cizgi">Talimat yok</Rozet> : <Rozet ton="tamam" gorunum="cizgi">{`Sürüm ${String(son.surum)}`}</Rozet>}
      {t.taslak !== null && <Rozet ton="uyari" gorunum="cizgi">{`Taslak ${String(t.taslak.surum)}`}</Rozet>}
    </span>
  );
}

// 3B sütunu: yayındaki sürümün son sahnesinin adım ve parça sayısı; sahne yoksa "yok".
function SahneOzeti({ t, s }: { t: TalimatlarCevabi | undefined; s: TalimatSahneleriCevabi | undefined }) {
  if (t === undefined || s === undefined) return <span className="tc-rr1-ipucu">…</span>;
  const yayinda = t.surumler[0]?.surum ?? null;
  const sahne = s.sahneler.find((x) => x.talimatSurum === yayinda) ?? null;
  // Telefonda satır karta döner ve sütun başlığı görünmez: değer "3B" ile başlar (Arayüz bakışı 4210).
  if (sahne === null) return <span className="tc-rr1-ipucu">3B sahne yok</span>;
  const parca = new Set(sahne.adimlar.flatMap((a) => a.hareket.parcalar)).size;
  return <span>{`3B: ${String(sahne.adimlar.length)} adım · ${String(parca)} parça`}</span>;
}

function Adimlar({ urunId, revizyonId, adresRevizyonu, opAc }: {
  urunId: number; revizyonId: number; adresRevizyonu: number | null; opAc: (op: number) => void;
}) {
  const yazabilir = useRrYetkisi().talimatYaz;
  const rev = useQuery({
    queryKey: ['recete-rota', 'yeni', 'talimat-calismasi', 'revizyon', revizyonId] as const,
    queryFn: () => api.get<RevizyonAyrintisi>(`/rota/revizyonlar/${String(revizyonId)}`),
  });
  const adimlar = rev.data?.adimlar ?? [];
  const talimatlar = useQueries({
    queries: adimlar.map((a) => ({
      queryKey: talimatAnahtarlari.talimat(urunId, a.opNo, adresRevizyonu),
      queryFn: () => api.get<TalimatlarCevabi>(talimatYolu(urunId, a.opNo, adresRevizyonu)),
    })),
  });
  const sahneler = useQueries({
    queries: adimlar.map((a) => ({
      queryKey: sahneAnahtarlari.sahneler(urunId, a.opNo, adresRevizyonu),
      queryFn: () => api.get<TalimatSahneleriCevabi>(`/rota/urunler/${String(urunId)}/talimatlar/${String(a.opNo)}/sahneler${revizyonEki(adresRevizyonu)}`),
    })),
  });
  if (rev.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (rev.isError) return <DurumKutusu durum="hata" hata={rev.error} yenile={() => { void rev.refetch(); }} />;
  const r = rev.data.revizyon;
  return (
    <>
      <p className="tc-tc-baslik">
        <b>{rev.data.urun.stokKodu ?? `Parça ${String(urunId)}`}</b>
        {` · rota rev ${r.harf}`}
        {r.durum === 'yururlukte' ? ' (yürürlükte)' : ` (${r.durum === 'taslak' ? 'taslak' : r.durum.replace('_', ' ')})`}
      </p>
      {adimlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu rota revizyonunda adım yok." /> : (
        <div className="tc-tc-tablo-kap">
          <table className="tc-tc-tablo" aria-label="Rota adımları">
            <thead><tr><th scope="col">OP</th><th scope="col">İşlem</th><th scope="col">Talimat</th><th scope="col">3B</th><th scope="col"><span className="tc-gizli-etiket">Stüdyo</span></th></tr></thead>
            <tbody>
              {adimlar.map((a, i) => {
                const t = talimatlar[i]?.data;
                const var_ = t !== undefined && (t.surumler.length > 0 || yazabilir);
                return (
                  <tr key={a.id}>
                    <td className="tc-tc-op">{a.opNo}</td>
                    <td>{a.ad}</td>
                    <td><TalimatDurumu t={t} /></td>
                    <td><SahneOzeti t={t} s={sahneler[i]?.data} /></td>
                    <td className="tc-tc-eylem">
                      {var_ && <Dugme tur="ikincil" simge="cube" onClick={() => { opAc(a.opNo); }}>{yazabilir ? '3B stüdyo' : '3B sahneyi izle'}</Dugme>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="tc-rr1-ipucu">Operatör yayınlanan sürümü görür: yayından sonra açılan emrin terminaline gelir. Taslağı operatör görmez.</p>
      <p className="tc-rr1-ipucu">Talimat metni ve kontrol noktaları Proses &gt; Parça SOP'si ve Reçete ve Rota'da da yazılır; üç yer aynı taslağı yazar.</p>
    </>
  );
}

function AcikStudyo({ urunId, opNo, revizyonId, kapat }: { urunId: number; opNo: number; revizyonId: number | null; kapat: () => void }) {
  const yazabilir = useRrYetkisi().talimatYaz;
  const t = useQuery({
    queryKey: talimatAnahtarlari.talimat(urunId, opNo, revizyonId),
    queryFn: () => api.get<TalimatlarCevabi>(talimatYolu(urunId, opNo, revizyonId)),
  });
  if (!t.isSuccess) return null;
  const son = t.data.surumler[0] ?? null;
  if (son === null && !yazabilir) return null;
  return <Studyo urunId={urunId} opNo={opNo} revizyonId={revizyonId} talimat={son} yazabilir={yazabilir} kapat={kapat} />;
}

export function TalimatCalismasi() {
  const [arama, aramaYaz] = useSearchParams();
  const urun = sayi(arama.get('urun'));
  const op = sayi(arama.get('op'));
  const adresRevizyonu = sayi(arama.get('revizyon'));
  const revizyonlar = useUrunRevizyonlari(urun ?? 0, urun !== null);
  const revizyonId = adresRevizyonu ?? (revizyonlar.data === undefined ? null : yururluktekiRevizyonId(revizyonlar.data));
  const yaz = (u: number | null, o: number | null) => {
    const y = new URLSearchParams();
    if (u !== null) y.set('urun', String(u));
    if (o !== null) y.set('op', String(o));
    if (u !== null && adresRevizyonu !== null && u === urun) y.set('revizyon', String(adresRevizyonu));
    aramaYaz(y);
  };
  return (
    <Kart baslik="Talimat" simge="cube">
      <p className="tc-rr1-ipucu">Rota adımlarının 3B montaj talimatı: parçayı seçin, adımın stüdyosunu açın.</p>
      <div className="tc-tc">
        <ModelListesi secili={urun} sec={(m) => { yaz(m.malzemeNo, null); }} />
        <section className="tc-tc-sag" aria-label="Talimat adımları">
          {urun === null ? <DurumKutusu durum="bos" mesaj="Talimatını görmek için parça seçin." />
            : revizyonlar.isPending ? <DurumKutusu durum="yukleniyor" />
            : revizyonlar.isError ? <DurumKutusu durum="hata" hata={revizyonlar.error} yenile={() => { void revizyonlar.refetch(); }} />
            : revizyonId === null ? <DurumKutusu durum="bos" mesaj="Parçanın yürürlükte rotası yok; talimat rota adımına yazılır." />
            : <Adimlar urunId={urun} revizyonId={revizyonId} adresRevizyonu={adresRevizyonu} opAc={(o) => { yaz(urun, o); }} />}
        </section>
      </div>
      {urun !== null && op !== null && <AcikStudyo urunId={urun} opNo={op} revizyonId={adresRevizyonu} kapat={() => { yaz(urun, null); }} />}
    </Kart>
  );
}
