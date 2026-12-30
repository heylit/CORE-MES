import { useQuery } from '@tanstack/react-query';
import { FASON_SIPARISI_YOK } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirDetayiCevabi, EmirYoluSatiri, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EYLEM, LOT_KALITESI, eylemEtiketi, satirNedeni, type IsHedefi } from './Isler.tsx';
import { hataMetni } from './ortak.tsx';

// 4746: Üretim emri işlerinde satırın altında açılan ayrıntı: adım adım yapılacak işler, malzemenin ve parçanın yeri, siparişler. İşler
// Depo işlerindeki satırlardır: hangi sayfadan yapılırsa öbüründe de kapanır. O an yapılamayan iş gizlenmez, nedeni yazar.
type Adim = EmirDetayiCevabi['adimlar'][number];
type AdimMalzemesi = Adim['malzemeler'][number];
type Yapilamayan = Adim['yapilamayan'][number] | EmirDetayiCevabi['sevk']['yapilamayan'][number];
type Malzeme = EmirDetayiCevabi['malzemeler'][number];
type Siparis = EmirDetayiCevabi['siparisler'][number];
type Op = EmirYoluSatiri['operasyonlar'][number];
const OKUNAMAYAN_ADI: Record<EmirDetayiCevabi['okunamayanlar'][number], string> = {
  malzeme: 'malzeme ihtiyacı', siparis: 'sipariş ve firma', sevk: 'sevk', konum: 'malzemenin yeri', depo: 'fason ve sevk işleri',
};
const sayi = (m: string) => m.replace('.', ',');
const miktar = (m: string | null, birim: string | null) => (m === null ? '—' : `${sayi(m)}${birim ? ` ${birim}` : ''}`);
const SIPARIS_TURU: Record<Siparis['tur'], string> = { satis: 'Müşteri siparişi', malzeme: 'Malzeme alımı', fason: 'Fason' };

const isBilgisi = (s: IsSatiri): string => [
  s.malzeme, s.miktar === null ? null : miktar(s.miktar, s.birim ?? 'adet'), [s.nereden, s.nereye].filter((x) => x !== null).join(' › '), s.durum,
].filter(Boolean).join(' · ');
const malzemeBilgisi = (m: AdimMalzemesi): string => [
  `Verilen ${sayi(m.verilen)} / ${miktar(m.ihtiyac, m.birim)}`, m.rezerve === '0' ? null : `rezerve ${miktar(m.rezerve, m.birim)}`,
  m.istek === null ? null : `istek ${m.istek.no}`, m.durum,
].filter(Boolean).join(' · ');
const soluk = (y: Yapilamayan) => <Dugme key={y.eylem} simge={EYLEM[y.eylem].simge} disabled title={y.neden}>{EYLEM[y.eylem].etiket}</Dugme>;

// anaIs: tabloda "Sıradaki iş" sütununda yazan düğmenin anahtarı. Yalnız o birincildir; ötekiler ikincil kalır, göz sıradaki işe gider.
function IsSatirlari({ op, malzemeler, isler, yapilamayan, emirId, anaIs, git }: {
  op: Op | null; malzemeler: readonly AdimMalzemesi[]; isler: readonly IsSatiri[]; yapilamayan: readonly Yapilamayan[]; emirId: number; anaIs: string | null; git: (h: IsHedefi) => void;
}) {
  if (malzemeler.length === 0 && isler.length === 0 && yapilamayan.length === 0) return null;
  // Emrin "Malzeme hazırla"sı ilk adımın bütün eksiklerini ister; burada malzeme tek tek istenir, birincil olan ilk eksiktir.
  const ilkEksik = malzemeler.find((m) => m.eylem === 'malzeme-hazirla');
  const anaMalzeme = (m: AdimMalzemesi) => (m.eylem === 'malzeme-hazirla' ? m === ilkEksik && anaIs === `malzeme:malzeme-hazirla:${String(emirId)}`
    : anaIs === `malzeme:teslim-et:${String(m.istek?.id)}`);
  return (
    <ul className="tc-stok-emir-isler">
      {malzemeler.map((m) => (
        <li key={`malzeme:${String(m.malzemeId)}`}>
          <span className="tc-stok-emir-is-metin">
            <strong>{m.ad ?? 'Adsız malzeme'}</strong>
            <span className="tc-stok-alt">{malzemeBilgisi(m)}</span>
            {m.neden !== null && <span className="tc-stok-emir-neden">{m.neden}</span>}
          </span>
          <span className="tc-stok-eylem">
            {m.eylem !== null && (
              <Dugme tur={anaMalzeme(m) ? 'birincil' : undefined} simge="box" aria-label={`${EMIR_MALZEME_EYLEMI[m.eylem]}: ${m.ad ?? 'adsız malzeme'}`}
                onClick={() => git(m.eylem === 'teslim-et' ? { pencere: 'teslim', ek: { istek: String(m.istek?.id) } } : { hazirla: emirId, ...(op === null ? {} : { opNo: op.opNo }), malzemeId: m.malzemeId })}>{EMIR_MALZEME_EYLEMI[m.eylem]}</Dugme>
            )}
            {m.neden !== null && <Dugme simge="box" disabled title={m.neden}>{EMIR_MALZEME_EYLEMI['malzeme-hazirla']}</Dugme>}
          </span>
        </li>
      ))}
      {isler.map((s) => (
        <li key={s.anahtar}>
          <span className="tc-stok-emir-is-metin">
            <strong>{s.ozet}</strong>
            <span className="tc-stok-alt">{isBilgisi(s)}</span>
            {satirNedeni(s) !== null && <span className="tc-stok-emir-neden">{satirNedeni(s)}</span>}
          </span>
          <span className="tc-stok-eylem">
            {s.eylemler.map((e) => {
              const h = EYLEM[e.anahtar].hedef(s, e.kayitId);
              return h === null ? null : (
                <Dugme key={`${e.anahtar}:${String(e.kayitId)}`} tur={anaIs === isEylemiAnahtari(s, e) ? 'birincil' : undefined} simge={EYLEM[e.anahtar].simge} onClick={() => git(h)}>{eylemEtiketi(s, e.anahtar)}</Dugme>
              );
            })}
            {s.pasifEylemler?.map((p) => <Dugme key={`yok:${p.anahtar}`} simge={EYLEM[p.anahtar].simge} disabled title={p.neden}>{eylemEtiketi(s, p.anahtar)}</Dugme>)}
          </span>
        </li>
      ))}
      {yapilamayan.map((y) => (
        <li key={`yok:${y.eylem}`}>
          <span className="tc-stok-emir-is-metin"><span className="tc-stok-emir-neden">{y.neden}</span></span>
          <span className="tc-stok-eylem">{soluk(y)}</span>
        </li>
      ))}
    </ul>
  );
}
export const EMIR_MALZEME_EYLEMI = { 'malzeme-hazirla': 'Malzeme hazırla', 'teslim-et': 'Malzeme teslim et' } as const;
export const isEylemiAnahtari = (s: IsSatiri, e: IsSatiri['eylemler'][number]): string => `${s.anahtar}:${e.anahtar}:${String(e.kayitId ?? '')}`;

const altli = (ust: string, alt: readonly (string | null)[]) => <span className="tc-stok-emir-ad"><strong>{ust}</strong><span className="tc-stok-alt">{alt.filter((x) => x !== null).join(' · ')}</span></span>;
const MALZEME: Sutun<Malzeme>[] = [
  { anahtar: 'ad', baslik: 'Malzeme / parça', csv: (m) => m.ad, hucre: (m) => altli(m.ad ?? '—', [m.hal, m.lotNo, m.verildi ? null : 'emre verilmedi']) },
  { anahtar: 'yer', baslik: 'Yeri', kartta: true, hucre: (m) => m.yer },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (m) => `${miktar(m.miktar, m.birim)}${m.yolda === null ? '' : ` (${sayi(m.yolda)} yolda)`}` },
  { anahtar: 'kalite', baslik: 'Kalite', kirilmaz: true, kartRozet: true, hucre: (m) => <Rozet ton={LOT_KALITESI[m.kalite].ton}>{LOT_KALITESI[m.kalite].ad}</Rozet> },
];
const SIPARIS: Sutun<Siparis>[] = [
  { anahtar: 'no', baslik: 'Sipariş', csv: (s) => s.no, hucre: (s) => altli(s.no ?? 'Nosu yok', [SIPARIS_TURU[s.tur], s.firma, s.kalem]) },
  { anahtar: 'miktar', baslik: 'Adet', kirilmaz: true, kartta: true, hucre: (s) => `${miktar(s.miktar, s.birim)} · ${s.tur === 'satis' ? 'giden' : 'gelen'} ${miktar(s.gelen, null)} · kalan ${miktar(s.kalan, null)}` },
  { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, kartta: true, hucre: (s) => (s.termin === null ? '—' : tarihMetni(s.termin)) },
  { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, hucre: (s) => <Rozet ton={s.ton}>{s.durum}</Rozet> },
];

const opBilgisi = (o: Op, adet: number): string => [
  o.fason ? `Fason · ${o.yer ?? 'firma seçilmedi'}` : o.yer ?? 'İstasyon seçilmedi', `Hazır ${String(o.hazir ?? '—')} / ${String(adet)}`, o.hurda ? `Hurda ${String(o.hurda)}` : null,
  o.siparisler?.length === 0 && o.durum !== 'Döndü' ? FASON_SIPARISI_YOK : null,
].filter(Boolean).join(' · ');

export function EmirDetayi({ s, anaIs, git }: { s: EmirYoluSatiri; anaIs: string | null; git: (h: IsHedefi) => void }) {
  // Listenin anahtarıyla başlar: listeyi tazeleyen her iş ayrıntıyı da tazeler.
  const l = useQuery({ queryKey: [...anahtarlar.liste('uretim-emri-isleri', {}), s.emirId], queryFn: () => api.get<EmirDetayiCevabi>(`/stok/uretim-emri-isleri/${String(s.emirId)}`) });
  if (l.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />;
  if (l.data === undefined) return <DurumKutusu durum="yukleniyor" />;
  const { adimlar, sevk, malzemeler, siparisler, okunamayanlar } = l.data;
  const ortak = { emirId: s.emirId, anaIs, git };
  return (
    <div className="tc-stok-emir-detay">
      {okunamayanlar.length > 0 && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Okunamadı: {okunamayanlar.map((t) => OKUNAMAYAN_ADI[t]).join(', ')}.</p>}
      <section className="tc-stok-emir-bolum" aria-label={`${s.emirNo} yapılacak işler`}>
        <h3>Yapılacak işler</h3>
        <ol className="tc-stok-emir-adimlar">
          {s.operasyonlar.map((o) => {
            const a = adimlar.find((x) => x.isEmriId === o.isEmriId);
            return (
              <li key={o.isEmriId}>
                <div className="tc-stok-emir-adim">
                  <strong>OP {o.opNo} · {o.ad}</strong>
                  <span className="tc-stok-alt">{opBilgisi(o, s.adet)}</span>
                  <Rozet ton={o.ton}>{o.durumMetni}</Rozet>
                </div>
                <IsSatirlari op={o} malzemeler={a?.malzemeler ?? []} isler={a?.isler ?? []} yapilamayan={a?.yapilamayan ?? []} {...ortak} />
              </li>
            );
          })}
          <li>
            <div className="tc-stok-emir-adim">
              <strong>Sevk</strong>
              <span className="tc-stok-alt">{s.firma ?? 'Müşteri yok'}</span>
              <Rozet ton={sevk.ton}>{sevk.durum}</Rozet>
            </div>
            <IsSatirlari op={null} malzemeler={[]} isler={sevk.isler} yapilamayan={sevk.yapilamayan} {...ortak} />
          </li>
        </ol>
      </section>
      <div className="tc-stok-emir-tablolar">
        <section className="tc-stok-emir-bolum" aria-label={`${s.emirNo} malzeme nerede`}>
          <h3>Malzeme nerede</h3>
          <Tablo etiket={`${s.emirNo} malzemesinin yeri`} kip="kayit" sutunlar={MALZEME} satirlar={malzemeler} satirAnahtari={(m) => m.anahtar} bosMesaj="Emre ait stok yok." />
        </section>
        <section className="tc-stok-emir-bolum" aria-label={`${s.emirNo} siparişler`}>
          <h3>Siparişler</h3>
          <Tablo etiket={`${s.emirNo} siparişleri`} kip="kayit" sutunlar={SIPARIS} satirlar={siparisler} satirAnahtari={(x) => x.anahtar} bosMesaj="Bu emre bağlı sipariş yok." />
        </section>
      </div>
    </div>
  );
}
