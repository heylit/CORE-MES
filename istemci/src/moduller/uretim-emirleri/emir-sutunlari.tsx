import { Fragment, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { KucukResim } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { DurumGosterimi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { BitenEmirlerSorgusu, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Rozet, kayitIziSutunu, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { KucukResimKutusu } from '../belge-merkezi/disari.ts';
import { STATU } from './adim-durumu.ts';
import type { MatrisEmri } from './adim-matrisi.ts';
import { adimOzeti } from './adim-ozeti.ts';
import { gecikti } from './adim-tablosu.ts';
import { isAdi } from './dal-gruplari.ts';
import { EmirHazirligi, eksikSayisi } from './AdimSeridi.tsx';
import { BekleyenIsHucresi, bekleyenIsMetni } from './bekleyen-isler/BekleyenIsler.tsx';
import { beklemeNedeniKisa, beklemeSuresi } from './Bekletme.tsx';
import { SonDurumHucresi, StatuHucresi } from './DurumHucreleri.tsx';
import { bitenUrun, durumMetni, durumRozetleri, musteriTerminiNotu, parcaRevMetni, planBitisiMetni, rotaMetni, zamanMetni, type ListedenGelis } from './gorunum.ts';
import { SmartesEmirHucresi } from './SmartesRozeti.tsx';
import { yazilamayanCsv, yazilamayanHucresi } from './YazilamayanSayim.tsx';

// Emrin şu an nerede olduğu (3039): çalışan adım, yoksa sıradaki açık adım; istasyon ve duruş nedeni yanında. Adım bilgisi yoksa çizgi.
// Beklemedeki emirde (3050 a) önce bekletmenin nedeni ve bekleten kişi yazılır; değişiklik emri kararında (4943) bekleten kişi yoktur.
function suAnMetni(e: IzlemeEmri): ReactNode {
  const b = e.bekletme;
  if (b) {
    const sure = beklemeSuresi(b);
    return <><span className="tc-emir-hurda">Beklemede: {beklemeNedeniKisa(b)}</span>{b.neden !== 'degisiklik' && <small className="tc-emir-alt-satir">{b.kisi.ad}{sure && ` · ${sure}`}</small>}</>;
  }
  const c = e.canli;
  if (c?.isEmri) {
    const hal = c.durusNedeni ? <span className="tc-emir-hurda"> · Durdu: {c.durusNedeni.ad}</span>
      : c.calisma === 'durakli' ? <span className="tc-emir-hurda"> · Duraklı</span> : null;
    return <>{isAdi(c.isEmri, c.isEmri.ad)}{hal}<small className="tc-emir-alt-satir">{[`${String(c.saglam)} sağlam`, e.istasyon?.ad].filter(Boolean).join(' · ')}</small></>;
  }
  const sirada = e.acikAdimlar?.[0] ?? null;
  if (sirada) return <>Sırada: {isAdi(sirada, sirada.ad)}{sirada.istasyon && <small className="tc-emir-alt-satir">{sirada.istasyon.ad}</small>}</>;
  return '—';
}

// Parça adının yanında malzeme kartının küçük resmi (kart #688); resim çizim merkezinden tek istekte gelir.
// 3346: açık emirlerde "SmartES" sütunu (emrin SmartES'e giden adımlarının toplamı); `smartes` yoksa sütun yoktur.
// 4070: liste Malzeme kataloğu gibi ızgaradır (sütun genişliği, sırası, gizleme, sıralama, sütun süzgeci); her değer kendi sütunundadır.
// 4081: planlanan başlangıç ve bitiş (canlı plan), termin, kapanış anı ve hatalı adet sunucudan gelir; yoksa çizgi, uydurulmaz.
// Telefonda kayıt kartıdır (3676): başlık emir no, rozet durum, altında malzeme no ve adı, emir adedi, biten adet ve "Şu an".
// 4761: "Yazılamayan sayım" iki sekmede de vardır; sayfaGorur ise hücre SmartES sayfasındaki listeyi o emre süzülmüş açar.
export type SmartesSutunu = { emir: (id: number) => Parameters<typeof SmartesEmirHucresi>[0]['bilgi']; hata: boolean; sayfaGorur: boolean };
const YOK = '—';
const bitenSayisi = (e: IzlemeEmri): number | null => bitenUrun(e).adet;
const hurdaSayisi = (e: IzlemeEmri): number | null => e.canli?.hurda ?? e.birlestigiEmir?.hurda ?? null;
const hataliSayisi = (e: IzlemeEmri): number | null => e.hataliAdet ?? null;
const sayiHucresi = (n: number | null) => (n === null ? YOK : n);
const zamanHucresi = (iso: string | null) => zamanMetni(iso) ?? YOK;
const zamanSutunu = (anahtar: string, baslik: string, al: (e: IzlemeEmri) => string | null, ek?: Partial<Sutun<IzlemeEmri>>): Sutun<IzlemeEmri> => ({
  anahtar, baslik, kirilmaz: true, sirala: true, csv: (e) => zamanMetni(al(e)), hucre: (e) => zamanHucresi(al(e)), ...ek,
});
// 4702: Termin emrin teslim günüdür; altında bunun sipariş termini olup olmadığı, farklıysa sipariş termininin kendisi yazılır.
// Bitiş hesaplanamıyorsa çizgi yerine nedeni yazılır; uzun neden sütunu açmaz, alt satıra iner.
function planBitisiHucresi(e: IzlemeEmri): ReactNode {
  const metin = planBitisiMetni(e);
  return e.planBitis != null || metin === null ? metin ?? YOK : <small className="tc-emir-alt-satir tc-emir-plan-nedeni">{metin}</small>;
}
function terminHucresi(e: IzlemeEmri): ReactNode {
  const alt = musteriTerminiNotu(e);
  const gec = e.durum !== 'bitti' && e.durum !== 'iptal' && e.termin != null && gecikti(e.termin);
  const gun = e.termin == null ? YOK : <>{tarihMetni(e.termin)}{gec && <> <Rozet ton="hata">Gecikti</Rozet></>}</>;
  return alt === null ? gun : <span className="tc-emir-yigin"><span>{gun}</span><small className="tc-emir-alt-satir">{alt}</small></span>;
}
// Tarih sütunları ekranda yerel metindir; sıra ISO zamanla yapılır.
export const SIRA_DEGERLERI: Readonly<Record<string, (e: IzlemeEmri) => string | number | null>> = {
  acilma: (e) => e.acilma, baslama: (e) => e.baslama, bitis: (e) => e.bitis, iptal: (e) => e.iptal,
  planBaslangic: (e) => e.planBaslangic ?? null, planBitis: (e) => e.planBitis ?? null, termin: (e) => e.termin ?? null, kapanis: (e) => e.kapanis ?? null,
  saglam: bitenSayisi, hurda: hurdaSayisi, hatali: hataliSayisi, durum: durumMetni, parca: (e) => e.parcaNo,
};
export const BITEN_SIRALANAN: ReadonlySet<string> = new Set(['emirNo', 'parca', 'termin', 'adet', 'saglam'] satisfies NonNullable<BitenEmirlerSorgusu['sirala']>[]);
// 5656: Durum ve Son durum, emirde de iş emrinde de aynı hücredir; yazma yetkisi olan üstüne basıp değiştirir. Emrin uyarıları (beklemede, parça
// kalmadı) elle durumun yanında kalır.
export interface YaziYetkisi { okur: boolean; yazar: boolean }
const yazmaEngeli = (e: IzlemeEmri): string | null => (e.bekletme != null ? 'Emir beklemede; önce bekletme kaldırılır.' : e.ustKayit === true ? 'Partilere bölünmüş emrin durumu partilerinden gelir.' : null);
export function emirDurumHucresi(e: IzlemeEmri, yetki: YaziYetkisi): ReactNode {
  const durumlar = durumRozetleri(e);
  const ekler: DurumGosterimi[] = [...(e.bekletme ? [{ etiket: 'Beklemede', ton: 'uyari' } as const] : []), ...(e.rotaBekliyor === true ? [{ etiket: 'Rota bekliyor', ton: 'uyari' } as const] : [])];
  const ciz = (l: readonly DurumGosterimi[]) => l.map((d, i) => <Fragment key={d.etiket}>{i > 0 && ' '}<Rozet ton={d.ton}>{d.etiket}</Rozet></Fragment>);
  const rozetler = ciz([...durumlar, ...ekler]);
  return (
    <StatuHucresi emirId={e.id} emirNo={e.emirNo} emirDurumu={e.durum} adim={null} elle={e.emirElle ?? null} otomatik={durumlar.at(-1)!} engel={yazmaEngeli(e)} yazilir={yetki.yazar}
      rozetler={e.parcaKalmadi == null ? rozetler : <span className="tc-emir-durum-yigini">{rozetler}</span>} uyarilar={ciz([...durumlar.slice(0, -1), ...ekler])} />
  );
}
const adimDurumuMetni = (m: MatrisEmri | undefined): string | null => {
  if (m === undefined) return null;
  const o = adimOzeti(m);
  return o.statu === null ? null : `OP ${String(o.opNo)} ${STATU[o.statu].ad}`;
};
// Basış satıra geçerse emir geçmişe iki kez girer; Geri'ye iki kez basmak gerekirdi.
function EmirNo({ e }: { e: IzlemeEmri }) {
  const { search } = useLocation();
  return <Link to={`/uretim-emirleri/${e.id}`} state={{ liste: search } satisfies ListedenGelis} className="tc-emir-kod tc-emir-no" onClick={(o) => { o.stopPropagation(); }}>{e.emirNo}</Link>;
}
// 5655: adımları okuyana her listede adım şeridi, hazırlık ve son güncelleme; matris okunamadıysa hücre bunu söyler, "adım yok" demez.
export interface AdimSutunlari {
  emir: ReadonlyMap<number, MatrisEmri>;
  hal: 'bekliyor' | 'hata' | 'hazir';
  // Şeridin düğmesi: basınca adımın penceresi, toplu yazmada seçim ya da madde dokunuşu.
  serit: (m: MatrisEmri) => ReactNode;
}
const matrisHucresi = (a: AdimSutunlari, e: IzlemeEmri, ciz: (m: MatrisEmri) => ReactNode): ReactNode => {
  const m = a.emir.get(e.id);
  if (m !== undefined) return ciz(m);
  return a.hal === 'hata' ? <span className="tc-emir-alt-satir">Okunamadı</span> : YOK;
};
interface SutunGirdisi {
  resimler: ReadonlyMap<number, KucukResim>;
  smartes: SmartesSutunu | null;
  biten: boolean;
  yetki: YaziYetkisi;
  adimlar: AdimSutunlari | null;
  bekleyen: { isler: ReadonlyMap<number, readonly BekleyenIs[]>; tam: boolean; islem: (s: BekleyenIs) => ReactNode } | null;
}
export const emirSutunlari = ({ resimler, smartes, biten, yetki, adimlar, bekleyen }: SutunGirdisi): Sutun<IzlemeEmri>[] => [
  { anahtar: 'emirNo', baslik: 'Emir no', sabit: 'sol', kirilmaz: true, sirala: true, csv: (e) => e.emirNo,
    hucre: (e) => <EmirNo e={e} /> },
  // 4659 a: malzeme no ve adı tek sütunda iki satırdır (iş emri satırında OP ve operasyon); seçilen makine ilk ekranda kalır.
  { anahtar: 'parca', kartta: true, kartTamSatir: true, baslik: 'Malzeme', sirala: true, csv: (e) => `${e.parcaNo} ${e.parcaAd}`, hucre: (e) => (
    <span className="tc-emir-parca">
      {e.malzemeNo != null && <KucukResimKutusu resim={resimler.get(e.malzemeNo)} ad={e.parcaAd} />}
      <span className="tc-emir-yigin"><span className="tc-emir-kod">{e.parcaNo}</span><span>{e.parcaAd}</span></span>
    </span>
  ) },
  // 4484: emrin açıldığı rota ve parça (çizim) revizyonu ayrı sütunlardır; aynı rotada daha yeni revizyon yürürlükteyse alt satırda yazılır.
  { anahtar: 'rota', kartta: true, baslik: 'Rota', sirala: true, csv: (e) => (e.rota === null ? 'Rotasız' : rotaMetni(e.rota)), hucre: (e) => (e.rota === undefined ? null : e.rota === null ? <span className="tc-emir-alt-satir">Rotasız</span> : (
    <span>
      {rotaMetni(e.rota)}
      {e.rota.yururlukteHarf !== null && e.rota.yururlukteHarf !== e.rota.harf && <small className="tc-emir-alt-satir">{`Yürürlükte Rev ${e.rota.yururlukteHarf}`}</small>}
    </span>
  )) },
  { anahtar: 'parcaRev', kartta: true, baslik: 'Parça rev.', kirilmaz: true, sirala: true, csv: (e) => (e.parcaRevizyonu == null ? null : parcaRevMetni(e.parcaRevizyonu)),
    hucre: (e) => (e.parcaRevizyonu === undefined ? null
      : <span className="tc-emir-rev" data-bos={e.parcaRevizyonu === null ? '' : undefined}>{parcaRevMetni(e.parcaRevizyonu)}</span>) },
  { anahtar: 'durum', baslik: 'Durum', sirala: true, csv: durumMetni, hucre: (e) => emirDurumHucresi(e, yetki) },
  ...(yetki.okur ? [{ anahtar: 'sonDurum', kartta: true, kartTamSatir: true, baslik: 'Son durum', csv: (e: IzlemeEmri) => e.sonDurum?.metin ?? null,
    hucre: (e: IzlemeEmri) => <SonDurumHucresi emirId={e.id} emirNo={e.emirNo} isEmriId={null} sonDurum={e.sonDurum} yazilir={yetki.yazar} /> }] : []),
  // Planlamanın onaylayacağı rework önerisi, dolduracağı adım, açacağı telafi; işi olmayan listede sütun yoktur.
  ...(bekleyen ? [{ anahtar: 'bekleyenIs', kartta: true, kartTamSatir: true, baslik: 'Bekleyen iş', bossaGizle: true, csv: (e: IzlemeEmri) => bekleyen.isler.get(e.id)?.map(bekleyenIsMetni).join(' | ') ?? null,
    hucre: (e: IzlemeEmri) => { const l = bekleyen.isler.get(e.id); return l === undefined ? null : <BekleyenIsHucresi isler={l} tam={bekleyen.tam} islem={bekleyen.islem} />; } }] : []),
  // Planlamada en çok bakılan tarihler ilk ekranda, Durum'un hemen ardından (4081-2); termin telefon kartında da görünür.
  // 4702: hesaplanan gün (plan) önde, sipariş termini yanında bilgidir.
  zamanSutunu('planBaslangic', 'Planlanan başlangıç', (e) => e.planBaslangic ?? null),
  zamanSutunu('planBitis', 'Planlanan bitiş', (e) => e.planBitis ?? null, { kartta: true, csv: planBitisiMetni, hucre: planBitisiHucresi }),
  { anahtar: 'termin', kartta: true, baslik: 'Termin', kirilmaz: true, sirala: true, csv: (e) => e.termin ?? null,
    suzgecMetni: (e) => (e.termin == null ? null : tarihMetni(e.termin)), hucre: terminHucresi },
  { anahtar: 'adet', kartta: true, baslik: 'Emir adedi', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, hucre: (e) => e.adet },
  // 4922: emir satırında biten ürün, iş emri satırında adımın biteni; o anki adımın adedi "Şu an"dadır. Anahtar değişmez: kişinin sütun düzeni korunur.
  { anahtar: 'saglam', kartta: true, baslik: 'Biten adet', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, csv: bitenSayisi, hucre: (e) => sayiHucresi(bitenSayisi(e)) },
  { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, csv: hurdaSayisi, hucre: (e) => {
      const h = hurdaSayisi(e);
      return h !== null && h > 0 ? <span className="tc-emir-hurda-sayi">{h}</span> : sayiHucresi(h);
    } },
  { anahtar: 'hatali', baslik: 'Hatalı', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, csv: hataliSayisi, hucre: (e) => sayiHucresi(hataliSayisi(e)) },
  ...(!biten ? [{ anahtar: 'suAn', kartta: true, kartTamSatir: true, baslik: 'Şu an', suzgecsiz: true, csv: false as const, hucre: suAnMetni }] : []),
  ...(adimlar ? [
    { anahtar: 'adimDurumu', kartta: true, kartTamSatir: true, baslik: 'Adımlar', csv: (e: IzlemeEmri) => adimDurumuMetni(adimlar.emir.get(e.id)), hucre: (e: IzlemeEmri) => matrisHucresi(adimlar, e, adimlar.serit) },
    { anahtar: 'hazirlik', kartta: true, baslik: 'Hazırlık', csv: (e: IzlemeEmri) => { const m = adimlar.emir.get(e.id); return m === undefined ? null : eksikSayisi(m); },
      hucre: (e: IzlemeEmri) => matrisHucresi(adimlar, e, (m) => <EmirHazirligi emir={m} />) },
  ] : []),
  { anahtar: 'istasyon', baslik: 'İstasyon', sirala: true, bossaGizle: true, csv: (e) => e.istasyon?.ad ?? null, hucre: (e) => e.istasyon?.ad ?? null },
  ...(smartes && !biten ? [{ anahtar: 'smartes', kartRozet: true, baslik: 'SmartES', suzgecsiz: true, csv: false as const, hucre: (e: IzlemeEmri) => <SmartesEmirHucresi bilgi={smartes.emir(e.id)} hata={smartes.hata} /> }] : []),
  ...(smartes ? [{ anahtar: 'yazilamayan', kartta: true, kartTamSatir: true, baslik: 'Yazılamayan sayım', bossaGizle: true, csv: (e: IzlemeEmri) => yazilamayanCsv(smartes.emir(e.id)),
    hucre: (e: IzlemeEmri) => yazilamayanHucresi({ emirId: e.id, bilgi: smartes.emir(e.id), hata: smartes.hata, sayfaGorur: smartes.sayfaGorur }) }] : []),
  ...(adimlar ? [zamanSutunu('sonGuncelleme', 'Son güncelleme', (e) => adimlar.emir.get(e.id)?.sonGuncelleme ?? null, { siraDegeri: (e) => adimlar.emir.get(e.id)?.sonGuncelleme ?? null })] : []),
  // Süzgeç açanın adıyla çalışır; sıra son dokunulan zamana göredir.
  { ...kayitIziSutunu<IzlemeEmri>((e) => e.iz ?? { acan: { ad: e.acan.ad, zaman: e.acilma }, duzenleyen: null }), anahtar: 'acan', sirala: true, suzgecMetni: (e) => e.acan.ad },
  zamanSutunu('acilma', 'Açılma', (e) => e.acilma),
  zamanSutunu('baslama', 'Üretim başlangıcı', (e) => e.baslama),
  zamanSutunu('bitis', 'Üretim bitişi', (e) => e.bitis),
  zamanSutunu('kapanis', 'Kapanış', (e) => e.kapanis ?? null, { bossaGizle: true, hucre: (e) => zamanMetni(e.kapanis ?? null) }),
  zamanSutunu('iptal', 'İptal', (e) => e.iptal, { bossaGizle: true, hucre: (e) => zamanMetni(e.iptal) }),
];
