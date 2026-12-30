import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { KucukResim } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { DurumGosterimi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { AdimMatrisiCevabi, BitenEmirlerCevabi, BitenEmirlerSorgusu, EmirDurumu, IzlemeEmri, IzlemeListeCevabi, KapanisListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  Dugme, DurumKutusu, Kart, Rozet, Sekmeler, Tablo, kayitIziSutunu, uretimGirisiVarMi, UretimGirisiYuvasi, useGenisEkran, useIzgaraListesi, Yenile, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { sutunSiralanir } from '../../ortak/arayuz/yerel-siralama.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { KucukResimKutusu, useKucukResimler } from '../belge-merkezi/disari.ts';
import { SmartesEksikTablosu, smartesEksikSayisi, useSmartesEksik } from '../smartes/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ADIMLI_OKUMA_ISLEMLERI, bitenUrun, durumMetni, durumRozetleri, musteriTerminiNotu, parcaRevMetni, rotaMetni, seritTonu, zamanMetni, type ListedenGelis } from './gorunum.ts';
import { SmartesEmirHucresi, useSmartesRozetleri } from './SmartesRozeti.tsx';
import { gonderilmeyiBekler, TopluGonder, useSmartesGonderir } from './SmartesIslemleri.tsx';
import { yazilamayanCsv, yazilamayanHucresi } from './YazilamayanSayim.tsx';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { beklemeNedeniKisa, beklemeSuresi } from './Bekletme.tsx';
import { isEmriSutunlari, useIsEmriAltSatirlari, type EmirSatiri } from './is-emri-alt-satirlari.tsx';
import { IsEmriDuzenle, isEmriYetkisi } from './IsEmriDuzenle.tsx';
import { EmirDuzenle } from './EmirDuzenle.tsx';
import { SonDurumHucresi, StatuHucresi } from './DurumHucreleri.tsx';
import { AdimDurumuSekmesi } from './AdimDurumu.tsx';
import { STATU } from './adim-durumu.ts';
import { adimOzeti } from './adim-ozeti.ts';
import { BekleyenIsler, useBekleyenIsler } from './bekleyen-isler/BekleyenIsler.tsx';
import { IsAcmaPenceresi } from './is-acma/IsAcmaPenceresi.tsx';
import { useIsAcmaTurleri, type IsAcmaTuru, type IsAcmaYuvalari } from './is-acma/ortak.tsx';
import { kisaEmir } from './kisa-emir.tsx';
import './uretim-emirleri.css';

type Gorunum = 'acik' | 'bekleyen' | 'bitenler' | 'akis' | 'adim-durumu' | 'smartes';
const ACIK_SEKMESI = { anahtar: 'acik', baslik: 'Açık emirler', simge: 'list' } as const;
const BITENLER_SEKMESI = { anahtar: 'bitenler', baslik: 'Bitenler', simge: 'check' } as const;
// Planlamanın onaylayacağı rework önerileri, dolduracağı adımlar ve açacağı telafiler; sayı liste gelince yazılır.
const bekleyenSekmesi = (sayi: number | undefined) => ({ anahtar: 'bekleyen', baslik: 'Bekleyen işler', simge: 'clipboard-check', ...(sayi === undefined ? {} : { sayi }) }) as const;
// 4770: operasyon toplamlarıyla girişin yapıldığı ve sorunları gösteren tablo (stok modülünden, yuvayla).
const URETIM_GIRISI_SEKMESI = { anahtar: 'akis', baslik: 'Üretim girişi', simge: 'edit' } as const;
// 4626: Adım Durumu ayrı sayfa değil, bu sayfanın sekmesidir (matris ve tek emrin adım tablosu); görmek için Adım Durumu okuma yetkisi yeter.
const ADIM_DURUMU_SEKMESI = { anahtar: 'adim-durumu', baslik: 'Adım durumu', simge: 'kanban' } as const;
// 4556: SmartES'ten gelip CORE'a alınamayan iş emirleri (Logo'da eksik düzeni); iş emri senkronu kapalıysa ya da okuma yetkisi yoksa sekme yok.
const smartesSekmesi = (sayi: number) => ({ anahtar: 'smartes', baslik: 'SmartES’te eksik', simge: 'alert', sayi }) as const;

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
    return <>OP {c.isEmri.opNo} {c.isEmri.ad}{hal}<small className="tc-emir-alt-satir">{[`${String(c.saglam)} sağlam`, e.istasyon?.ad].filter(Boolean).join(' · ')}</small></>;
  }
  const sirada = e.acikAdimlar?.[0] ?? null;
  if (sirada) return <>Sırada: OP {sirada.opNo} {sirada.ad}{sirada.istasyon && <small className="tc-emir-alt-satir">{sirada.istasyon.ad}</small>}</>;
  return '—';
}

// Parça adının yanında malzeme kartının küçük resmi (kart #688); resim çizim merkezinden tek istekte gelir.
// 3346: açık emirlerde "SmartES" sütunu (emrin SmartES'e giden adımlarının toplamı); `smartes` yoksa sütun yoktur.
// 4070: liste Malzeme kataloğu gibi ızgaradır (sütun genişliği, sırası, gizleme, sıralama, sütun süzgeci); her değer kendi sütunundadır.
// 4081: planlanan başlangıç ve bitiş (canlı plan), termin, kapanış anı ve hatalı adet sunucudan gelir; yoksa çizgi, uydurulmaz.
// Telefonda kayıt kartıdır (3676): başlık emir no, rozet durum, altında malzeme no ve adı, emir adedi, biten adet ve "Şu an".
// 4761: "Yazılamayan sayım" iki sekmede de vardır; sayfaGorur ise hücre SmartES sayfasındaki listeyi o emre süzülmüş açar.
type SmartesSutunu = { emir: (id: number) => Parameters<typeof SmartesEmirHucresi>[0]['bilgi']; hata: boolean; sayfaGorur: boolean };
const YOK = '—';
const IZGARA = 'uretim-emirleri-liste';
const bitenSayisi = (e: IzlemeEmri): number | null => bitenUrun(e).adet;
const hurdaSayisi = (e: IzlemeEmri): number | null => e.canli?.hurda ?? e.birlestigiEmir?.hurda ?? null;
const hataliSayisi = (e: IzlemeEmri): number | null => e.hataliAdet ?? null;
const sayiHucresi = (n: number | null) => (n === null ? YOK : n);
const zamanHucresi = (iso: string | null) => zamanMetni(iso) ?? YOK;
const zamanSutunu = (anahtar: string, baslik: string, al: (e: IzlemeEmri) => string | null, ek?: Partial<Sutun<IzlemeEmri>>): Sutun<IzlemeEmri> => ({
  anahtar, baslik, kirilmaz: true, sirala: true, csv: (e) => zamanMetni(al(e)), hucre: (e) => zamanHucresi(al(e)), ...ek,
});
// 4702: Termin emrin teslim günüdür; altında bunun sipariş termini olup olmadığı, farklıysa sipariş termininin kendisi yazılır.
function terminHucresi(e: IzlemeEmri): ReactNode {
  const alt = musteriTerminiNotu(e);
  const gun = e.termin == null ? YOK : tarihMetni(e.termin);
  return alt === null ? gun : <span className="tc-emir-yigin"><span>{gun}</span><small className="tc-emir-alt-satir">{alt}</small></span>;
}
// Tarih sütunları ekranda yerel metindir; sıra ISO zamanla yapılır.
const SIRA_DEGERLERI: Readonly<Record<string, (e: IzlemeEmri) => string | number | null>> = {
  acilma: (e) => e.acilma, baslama: (e) => e.baslama, bitis: (e) => e.bitis, iptal: (e) => e.iptal,
  planBaslangic: (e) => e.planBaslangic ?? null, planBitis: (e) => e.planBitis ?? null, termin: (e) => e.termin ?? null, kapanis: (e) => e.kapanis ?? null,
  saglam: bitenSayisi, hurda: hurdaSayisi, hatali: hataliSayisi, durum: durumMetni, parca: (e) => e.parcaNo,
};
const BITEN_SIRALANAN: ReadonlySet<string> = new Set(['emirNo', 'parca', 'termin', 'adet', 'saglam'] satisfies NonNullable<BitenEmirlerSorgusu['sirala']>[]);
type MatrisEmri = AdimMatrisiCevabi['emirler'][number];
// 4626: açık emirde "Adım durumu" (ilk bitmemiş adım ve statüsü, biten / toplam); Adım Durumu matrisinden okunur.
function adimDurumuHucresi(m: MatrisEmri | undefined): ReactNode {
  if (m === undefined) return YOK;
  const o = adimOzeti(m);
  const sayi = <small className="tc-emir-alt-satir">{o.biten} / {o.toplam} adım bitti</small>;
  if (o.statu === null) return <span className="tc-emir-yigin">{o.toplam === 0 ? YOK : 'Adımlar bitti'}{o.toplam > 0 && sayi}</span>;
  const g = STATU[o.statu];
  return (
    <span className="tc-emir-yigin">
      <span className="tc-emir-adim-durumu" title={o.elle ? `${g.ad} (elle yazıldı)` : g.ad}>OP {o.opNo} <Rozet ton={g.ton}>{g.kisa}{o.elle ? ' · elle' : ''}</Rozet></span>
      {sayi}
    </span>
  );
}
// 5656: Durum ve Son durum, emirde de iş emrinde de aynı hücredir; yazma yetkisi olan üstüne basıp değiştirir. Emrin uyarıları (beklemede, parça
// kalmadı) elle durumun yanında kalır.
interface YaziYetkisi { okur: boolean; yazar: boolean }
const yazmaEngeli = (e: IzlemeEmri): string | null => (e.bekletme != null ? 'Emir beklemede; önce bekletme kaldırılır.' : e.ustKayit === true ? 'Partilere bölünmüş emrin durumu partilerinden gelir.' : null);
function emirDurumHucresi(e: IzlemeEmri, yetki: YaziYetkisi): ReactNode {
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
const sutunlar = (resimler: ReadonlyMap<number, KucukResim>, smartes: SmartesSutunu | null, acik: boolean, yetki: YaziYetkisi, matris: ReadonlyMap<number, MatrisEmri> | null = null): Sutun<IzlemeEmri>[] => [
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
  // Planlamada en çok bakılan tarihler ilk ekranda, Durum'un hemen ardından (4081-2); termin telefon kartında da görünür.
  // 4702: hesaplanan gün (plan) önde, sipariş termini yanında bilgidir.
  zamanSutunu('planBaslangic', 'Planlanan başlangıç', (e) => e.planBaslangic ?? null),
  zamanSutunu('planBitis', 'Planlanan bitiş', (e) => e.planBitis ?? null, { kartta: true }),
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
  ...(acik ? [{ anahtar: 'suAn', kartta: true, kartTamSatir: true, baslik: 'Şu an', suzgecsiz: true, csv: false as const, hucre: suAnMetni }] : []),
  ...(matris ? [
    { anahtar: 'adimDurumu', kartta: true, kartTamSatir: true, baslik: 'Adım durumu', csv: (e: IzlemeEmri) => adimDurumuMetni(matris.get(e.id)), hucre: (e: IzlemeEmri) => adimDurumuHucresi(matris.get(e.id)) },
  ] : []),
  { anahtar: 'istasyon', baslik: 'İstasyon', sirala: true, bossaGizle: true, csv: (e) => e.istasyon?.ad ?? null, hucre: (e) => e.istasyon?.ad ?? null },
  ...(smartes && acik ? [{ anahtar: 'smartes', kartRozet: true, baslik: 'SmartES', suzgecsiz: true, csv: false as const, hucre: (e: IzlemeEmri) => <SmartesEmirHucresi bilgi={smartes.emir(e.id)} hata={smartes.hata} /> }] : []),
  ...(smartes ? [{ anahtar: 'yazilamayan', kartta: true, kartTamSatir: true, baslik: 'Yazılamayan sayım', bossaGizle: true, csv: (e: IzlemeEmri) => yazilamayanCsv(smartes.emir(e.id)),
    hucre: (e: IzlemeEmri) => yazilamayanHucresi({ emirId: e.id, bilgi: smartes.emir(e.id), hata: smartes.hata, sayfaGorur: smartes.sayfaGorur }) }] : []),
  // Süzgeç açanın adıyla çalışır; sıra son dokunulan zamana göredir.
  { ...kayitIziSutunu<IzlemeEmri>((e) => e.iz ?? { acan: { ad: e.acan.ad, zaman: e.acilma }, duzenleyen: null }), anahtar: 'acan', sirala: true, suzgecMetni: (e) => e.acan.ad },
  zamanSutunu('acilma', 'Açılma', (e) => e.acilma),
  zamanSutunu('baslama', 'Üretim başlangıcı', (e) => e.baslama),
  zamanSutunu('bitis', 'Üretim bitişi', (e) => e.bitis),
  zamanSutunu('kapanis', 'Kapanış', (e) => e.kapanis ?? null, { bossaGizle: true, hucre: (e) => zamanMetni(e.kapanis ?? null) }),
  zamanSutunu('iptal', 'İptal', (e) => e.iptal, { bossaGizle: true, hucre: (e) => zamanMetni(e.iptal) }),
];

// Açık emir çipleri (3039): sunucudaki durumdan türetilir, yeni durum yok. "Duran" duraklatılmış ya da durmuş emirdir.
type AcikCip = '' | 'parca-kalmadi' | 'taslak' | 'planli' | 'basladi' | 'duran' | 'beklemede' | 'parca-rev' | 'smartes-gitmeyen';
const ACIK_CIPLER: readonly { deger: AcikCip; baslik: string; uyar: (e: IzlemeEmri) => boolean }[] = [
  { deger: '', baslik: 'Tümü', uyar: () => true },
  { deger: 'taslak', baslik: 'Taslak', uyar: (e) => e.durum === 'taslak' },
  { deger: 'planli', baslik: 'Planlı', uyar: (e) => e.durum === 'planli' },
  { deger: 'basladi', baslik: 'Üretimde', uyar: (e) => e.durum === 'basladi' },
  { deger: 'duran', baslik: 'Duran', uyar: (e) => e.durum === 'basladi' && (e.canli?.calisma === 'durakli' || e.canli?.calisma === 'durdu') },
];
// Sıradaki adıma sağlam parça kalmayan emir; bir dalı kesilen de sayılır. Operatörün durdurduğu iş "Duran"dadır.
const PARCASI_KALMAYAN = { deger: 'parca-kalmadi', baslik: 'Parça kalmadı', uyar: (e: IzlemeEmri) => e.parcaKalmadi != null } as const;
// Bekletme durum değil işarettir (3050 a): ayrı süzgeçtir; bekleyen emir Planlı ya da Üretimde sayısında da kalır.
const BEKLEMEDE = { deger: 'beklemede', baslik: 'Beklemede', uyar: (e: IzlemeEmri) => e.bekletme != null } as const;
// 3755: göç öncesi açılmış ya da çizimsiz açılmış açık emir; seçim emrin ayrıntısındadır (emir düzenleme yetkisi).
const PARCA_REV_SECILMEMIS = { deger: 'parca-rev', baslik: 'Parça revizyonu seçilmemiş', uyar: (e: IzlemeEmri) => e.parcaRevizyonuSecimGerekli === true } as const;
const BITEN_CIPLER: readonly { deger: '' | 'bitti' | 'iptal'; baslik: string }[] = [
  { deger: '', baslik: 'Tümü' }, { deger: 'bitti', baslik: 'Bitti' }, { deger: 'iptal', baslik: 'İptal' },
];

// Emrin ana yeri burasıdır (3003 a): emir burada açılır, ayrıntısında plana alınır, bölünür ve iptal edilir. Yeni emir ve ek adım formu
// Reçete ve Rota'nındır (rota seçimi ve plan onun köprüsünde); bu modül alt kattadır (ADR 0006), formları üstteki modül parametre olarak
// verir (`emirAcma`). Düğme yalnız bir iş açabilene görünür; yeni emir açamayan emir seçerek iş ekler. `?yeni=1` (Ctrl K, Reçete ve Rota) pencereyi açar, `urun=` ürünü seçili getirir,
// `tur=` ve `adet=` formu doldurur (3296: başlamış emirden ayrılamayan parti için "FAI için yeni emir aç");
// istek bir kez karşılanır ve adresten düşer.
export interface YeniEmirIstegi { urun: string | null; tur?: string | null; adet?: string | null; rota?: string | null }
export interface EmirAcmaYuvasi {
  acabilir: boolean;
  // Başlıktaki ek düğmeler (Excel); yalnız yeni emir açabilene çizilir.
  ustDugmeler: ReactNode;
  // Düğmeleri ve pencereyi üst modülün köprüsüyle sarar.
  sar: (icerik: ReactNode) => ReactNode;
  yeniEmir: (istek: YeniEmirIstegi, kapat: () => void) => ReactNode;
  isAcma: IsAcmaYuvalari;
}
const YUVASIZ: IsAcmaYuvalari = {};
const icerigiVer = (icerik: ReactNode) => icerik;
interface AcikPencere { ilk: IsAcmaTuru | null; istek: YeniEmirIstegi; emirId?: number }

const ACIK_SAYFA_BOYU = 50;

// Adresteki tanınmayan çip "Tümü" sayılır.
function acikCipOku(deger: string | null): AcikCip {
  if (deger === 'smartes-gitmeyen' || deger === 'parca-kalmadi' || deger === 'beklemede' || deger === 'parca-rev') return deger;
  return ACIK_CIPLER.find((c) => c.deger === deger)?.deger ?? '';
}

// 5425: kayıt listesi kendi sayfasındadır; eski adresi (görünümü yazmayan aramalı bağlantı da) aramasıyla oraya gider.
export function UretimEmirleri({ emirAcma }: { emirAcma?: EmirAcmaYuvasi }) {
  const [adres] = useSearchParams();
  const akis = adres.get('akis');
  const ara = adres.get('ara') ?? '';
  if (adres.get('gorunum') === 'akis' && (akis === 'kayitlar' || (akis === null && ara !== ''))) {
    return <Navigate replace to={{ pathname: '/uretim-emirleri/kayitlar', search: ara === '' ? '' : new URLSearchParams({ ara }).toString() }} />;
  }
  return <EmirListesi {...(emirAcma === undefined ? {} : { emirAcma })} />;
}

function EmirListesi({ emirAcma }: { emirAcma?: EmirAcmaYuvasi }) {
  const yonlendir = useNavigate();
  const { search } = useLocation();
  const emriAc = (e: IzlemeEmri) => { void yonlendir(`/uretim-emirleri/${e.id}`, { state: { liste: search } satisfies ListedenGelis }); };
  const acabilir = emirAcma?.acabilir ?? false;
  const genis = useGenisEkran();
  const [adres, adresYaz] = useSearchParams();
  const isTurleri = useIsAcmaTurleri({ yeni: acabilir, yuvalar: emirAcma?.isAcma ?? YUVASIZ });
  const [pencere, setPencere] = useState<AcikPencere | null>(null);
  const pencereKapat = () => { setPencere(null); };
  useEffect(() => {
    if (!adres.has('yeni')) return;
    if (adres.get('yeni') === '1' && acabilir) {
      setPencere({ ilk: 'yeni', istek: { urun: adres.get('urun'), tur: adres.get('tur'), adet: adres.get('adet'), rota: adres.get('rota') } });
    }
    adresYaz((a) => { const y = new URLSearchParams(a); for (const k of ['yeni', 'urun', 'tur', 'adet', 'rota']) y.delete(k); return y; }, { replace: true });
  }, [adres, acabilir]);
  const adresGorunumu = adres.get('gorunum');
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const adimliOkur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  const duzenler = islemler.includes('uretim-emirleri.duzenle');
  const smartesEksik = smartesEksikSayisi(useSmartesEksik(1, adimliOkur).data);
  const adimDurumuOkur = adimliOkur || islemler.includes('sayfa.adim-durumu');
  const yaziYetkisi: YaziYetkisi = { okur: adimDurumuOkur, yazar: islemler.includes('uretim-emirleri.adim-durumu-yaz') };
  const girisGorur = adimliOkur && uretimGirisiVarMi();
  const bekleyen = useBekleyenIsler();
  const gorunum: Gorunum = adresGorunumu === 'bitenler' ? 'bitenler'
    : adresGorunumu === 'bekleyen' && bekleyen.gorur ? 'bekleyen'
    : adresGorunumu === 'akis' && girisGorur ? 'akis'
    : adresGorunumu === 'adim-durumu' && adimDurumuOkur ? 'adim-durumu'
      : adresGorunumu === 'smartes' && smartesEksik !== null ? 'smartes' : 'acik';
  const sekmeler = [ACIK_SEKMESI, ...(bekleyen.gorur ? [bekleyenSekmesi(bekleyen.sorgu.data?.isler.length)] : []), BITENLER_SEKMESI, ...(girisGorur ? [URETIM_GIRISI_SEKMESI] : []), ...(adimDurumuOkur ? [ADIM_DURUMU_SEKMESI] : []), ...(smartesEksik === null ? [] : [smartesSekmesi(smartesEksik)])];
  const [durum, setDurum] = useState<EmirDurumu | ''>('');
  const [sayfa, setSayfa] = useState(1);
  const [bitenSirasi, setBitenSirasi] = useState<Siralama | null>(null);
  const araGirdi = adres.get('ara') ?? '';
  const araHam = araGirdi.trim();
  // 4284: tablo araması adreste tutulur; açık ve biten emirler aynı aramayı paylaşır ("Bitenlerde ara").
  const araYaz = (d: string) => {
    setSayfa(1);
    adresYaz((a) => { const y = new URLSearchParams(a); if (d === '') y.delete('ara'); else y.set('ara', d); return y; }, { replace: true });
  };
  const gorunumSec = (g: Gorunum) => {
    setDurum('');
    setSayfa(1);
    // Sekmelerin kendi adres değerleri (Adım durumu: emir, mercek, madde; Üretim girişi: akis; Açık: cip, sayfa) başka sekmeye taşınmaz.
    adresYaz((a) => { const y = new URLSearchParams(a); for (const k of ['emir', 'mercek', 'madde', 'akis', 'cip', 'sayfa']) y.delete(k); if (g === 'acik') y.delete('gorunum'); else y.set('gorunum', g); if (g === 'akis') y.set('akis', 'giris'); return y; }, { replace: true });
  };
  // 5368: açık emirlerin çipi ve sayfası birlikte adrestedir; emirden Geri'ye basan aynı listenin aynı sayfasını görür.
  const cip = acikCipOku(adres.get('cip'));
  const setCip = (c: AcikCip) => { adresYaz((a) => { const y = new URLSearchParams(a); y.delete('sayfa'); if (c === '') y.delete('cip'); else y.set('cip', c); return y; }, { replace: true }); };
  const setAcikSayfa = (n: number) => { adresYaz((a) => { const y = new URLSearchParams(a); if (n <= 1) y.delete('sayfa'); else y.set('sayfa', String(n)); return y; }, { replace: true }); };
  // Açık emirler tek okumadır; çipler istemcide süzer (sayılar aynı listeden).
  const liste = useQuery({
    queryKey: anahtarlar.liste(''),
    queryFn: () => api.get<IzlemeListeCevabi>('/uretim-emirleri?istasyonsuz=1'),
    enabled: gorunum === 'acik',
  });
  const bitenler = useQuery({
    queryKey: anahtarlar.bitenler(durum, araHam, sayfa, bitenSirasi),
    queryFn: () => {
      const q = new URLSearchParams({ istasyonsuz: '1', sayfa: String(sayfa) });
      if (durum !== '') q.set('durum', durum);
      if (araHam !== '') q.set('ara', araHam);
      if (bitenSirasi !== null) { q.set('sirala', bitenSirasi.alan); q.set('yon', bitenSirasi.yon); }
      return api.get<BitenEmirlerCevabi>(`/uretim-emirleri/bitenler?${q.toString()}`);
    },
    enabled: gorunum === 'bitenler',
    placeholderData: (onceki) => onceki,
  });
  // Kapanış bekleyen emirler açık listede değildir (üretimi bitti); sayısı kapanış kuyruğundan, çip o sayfayı açar.
  const kapanis = useQuery({
    queryKey: anahtarlar.kapanislar('', '', 1),
    queryFn: () => api.get<KapanisListeCevabi>('/kapanislar?sayfa=1'),
    enabled: gorunum === 'acik',
    retry: false,
  });
  // Bitenler'de sayılar sunucunun durum süzgecinden (toplam); her çip kendi ilk sayfasıdır, seçilen çip aynı sorgudur.
  const bitenSayilari = useQueries({
    queries: BITEN_CIPLER.map((c) => ({
      queryKey: anahtarlar.bitenler(c.deger, '', 1),
      queryFn: () => api.get<BitenEmirlerCevabi>(`/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1${c.deger ? `&durum=${c.deger}` : ''}`),
      enabled: gorunum === 'bitenler',
    })),
  });
  const tumAcik = liste.data?.emirler ?? [];
  const secilenCip = cip === 'parca-kalmadi' ? PARCASI_KALMAYAN : cip === 'beklemede' ? BEKLEMEDE : cip === 'parca-rev' ? PARCA_REV_SECILMEMIS : ACIK_CIPLER.find((c) => c.deger === cip) ?? ACIK_CIPLER[0]!;
  const [topluAcik, setTopluAcik] = useState(false);
  const gitmeyenRozet = useSmartesRozetleri(gorunum === 'acik' && adimliOkur ? tumAcik.map((e) => e.id) : [], gorunum === 'acik' && adimliOkur);
  // Emrin toplamı başka adımı öne çıkarabilir (ör. Durdu); gönderilmeyi bekleyen adımı olan her emir sayılır.
  const smartesGonderir = useSmartesGonderir();
  const smartesGitmeyen = tumAcik.filter((e) => gitmeyenRozet.emir(e.id)?.adimlar.some(gonderilmeyiBekler) === true);
  const emirler = cip === 'smartes-gitmeyen' ? smartesGitmeyen : tumAcik.filter(secilenCip.uyar);
  const sorgu = gorunum === 'acik' ? liste : bitenler;
  const gorunen = gorunum === 'acik' ? emirler : bitenler.data?.satirlar ?? [];
  const resimler = useKucukResimler('malzemeler', gorunen.flatMap((e) => (e.malzemeNo == null ? [] : [e.malzemeNo])));
  const smartesGorur = (gorunum === 'acik' || gorunum === 'bitenler') && adimliOkur;
  const smartesOkuma = useSmartesRozetleri(smartesGorur ? gorunen.map((e) => e.id) : [], smartesGorur);
  const smartes = smartesGorur ? { ...smartesOkuma, sayfaGorur: islemler.includes('sayfa.smartes') } : null;
  // Adım Durumu matrisiyle aynı okuma (aynı önbellek anahtarı); yetkisi yoksa sütunlar yoktur.
  const matrisOkuma = useQuery({
    queryKey: anahtarlar.adimMatrisi(false),
    queryFn: () => api.get<AdimMatrisiCevabi>('/adimli-emirler/adim-matrisi'),
    enabled: gorunum === 'acik' && adimDurumuOkur,
  });
  const matris = adimDurumuOkur ? new Map((matrisOkuma.data?.emirler ?? []).map((m) => [m.emirId, m])) : null;
  const acikSutunlari = sutunlar(resimler, smartes, true, yaziYetkisi, matris);
  const isEmirleri = useIsEmriAltSatirlari();
  const [duzenlenen, setDuzenlenen] = useState<{ emirId: number; isEmriId: number } | null>(null);
  const [emirDuzenlenen, setEmirDuzenlenen] = useState<number | null>(null);
  const altSutunlar = isEmriSutunlari(acikSutunlari, { matris, yazar: yaziYetkisi.yazar }, duzenler ? (x) => { setDuzenlenen({ emirId: x.emir.id, isEmriId: x.i.id }); } : null);
  const duzenEmri = duzenlenen === null ? null : isEmirleri.emir(duzenlenen.emirId);
  const duzenIsEmri = duzenEmri?.isEmirleri.find((i) => i.id === duzenlenen?.isEmriId);
  const emirDuzenEmri = emirDuzenlenen === null ? null : isEmirleri.emir(emirDuzenlenen);
  const izgara = useIzgaraListesi({
    anahtar: IZGARA, sutunlar: acikSutunlari, satirlar: emirler, siraDegeri: SIRA_DEGERLERI, degerListesi: true,
    arama: { deger: araGirdi, degistir: araYaz, etiket: 'Emirlerde ara', yerTutucu: 'Emir, malzeme, durum, istasyon' },
  });

  // 5368: bütün açık emirler tarayıcıdadır; arama, süzgeç, sıralama, sayaç ve CSV hepsine uyar, yalnız çizilen satır sayfalanır.
  const sayfaMetni = adres.get('sayfa');
  const istenenSayfa = /^[1-9]\d*$/.test(sayfaMetni ?? '') ? Number(sayfaMetni) : 1;
  const acikSayfa = Math.min(istenenSayfa, Math.max(1, Math.ceil(izgara.satirlar.length / ACIK_SAYFA_BOYU)));
  const sayfaSatirlari = izgara.satirlar.slice((acikSayfa - 1) * ACIK_SAYFA_BOYU, acikSayfa * ACIK_SAYFA_BOYU);
  // Tablo yalnız verilen sayfayı görür. Boş sütunun gizlenmesi ve sıralama düğmesi bütün emirlere bakar; sayfa değişince sütun gelip gitmez.
  const sayfaSutunlari = altSutunlar.map((s) => ({
    ...s,
    ...(sutunSiralanir(s, izgara.satirlar) ? { sirala: true } : {}),
    ...(s.bossaGizle ? { bossaGizle: izgara.satirlar.every((e) => { const h = s.hucre(e); return h === null || h === undefined || h === ''; }) } : {}),
  }));
  // Emir kapanıp sayfa sayısı azalınca (ya da elle yazılan sayfa yoksa) adres görünen sayfayı söyler.
  const listeGeldi = gorunum === 'acik' && liste.data !== undefined;
  useEffect(() => {
    if (listeGeldi && sayfaMetni !== null && sayfaMetni !== String(acikSayfa)) setAcikSayfa(acikSayfa);
  }, [listeGeldi, sayfaMetni, acikSayfa]);

  // 4133: durum çipleri ve sayaç tablonun araç satırının solundadır; ayrı süzgeç ya da düğme satırı yoktur. 4284: "Emirlerde ara" da
  // araç satırındadır, çiplerin yanına sığmazsa altlarına iner.
  const acikCipler = (
    <div className="tc-tablo-cipler tc-emir-durum-cipleri" role="group" aria-label="Duruma göre süz">
      {ACIK_CIPLER.map((c) => (
        <Dugme key={c.deger} aria-pressed={cip === c.deger} onClick={() => { setCip(c.deger); }}>
          {c.baslik} {tumAcik.filter(c.uyar).length}
        </Dugme>
      ))}
      {kapanis.data && (
        <Dugme simge="clipboard-check" onClick={() => { void yonlendir('/uretim-emirleri/kapanis'); }}>Kapanış bekliyor {kapanis.data.toplam}</Dugme>
      )}
      <span className="tc-emir-cip-ayirici" aria-hidden="true" />
      <Dugme simge="pause" aria-pressed={cip === 'beklemede'} onClick={() => { setCip('beklemede'); }}>
        {BEKLEMEDE.baslik} {tumAcik.filter(BEKLEMEDE.uyar).length}
      </Dugme>
      {/* Böyle emir yokken görünmez; seçiliyken son emir düzelirse kullanıcı görünmeyen süzgeçle boş listede kalmaz. */}
      {(cip === 'parca-kalmadi' || tumAcik.some(PARCASI_KALMAYAN.uyar)) && (
        <Dugme simge="alert" aria-pressed={cip === 'parca-kalmadi'} onClick={() => { setCip('parca-kalmadi'); }}>
          {PARCASI_KALMAYAN.baslik} {tumAcik.filter(PARCASI_KALMAYAN.uyar).length}
        </Dugme>
      )}
      {(cip === 'smartes-gitmeyen' || smartesGitmeyen.length > 0) && (
        <Dugme className="tc-smartes-cip" simge="upload" aria-pressed={cip === 'smartes-gitmeyen'} onClick={() => { setCip('smartes-gitmeyen'); }}>SmartES'e gitmeyen {smartesGitmeyen.length}</Dugme>
      )}
      {/* Seçilmemiş emir yokken çip görünmez (göçten sonra eski emirler bitince kendiliğinden kalkar). */}
      {(cip === 'parca-rev' || tumAcik.some(PARCA_REV_SECILMEMIS.uyar)) && (
        <Dugme simge="file" aria-pressed={cip === 'parca-rev'} onClick={() => { setCip('parca-rev'); }}>
          {PARCA_REV_SECILMEMIS.baslik} {tumAcik.filter(PARCA_REV_SECILMEMIS.uyar).length}
        </Dugme>
      )}
    </div>
  );
  const bitenCipler = (
    <div className="tc-tablo-cipler tc-emir-durum-cipleri" role="group" aria-label="Duruma göre süz">
      {BITEN_CIPLER.map((c, i) => (
        <Dugme key={c.deger} aria-pressed={durum === c.deger}
          onClick={() => { setDurum(c.deger); setSayfa(1); }}>
          {c.baslik} {bitenSayilari[i]?.data?.toplam ?? ''}
        </Dugme>
      ))}
    </div>
  );

  return (
    <Kart>
      {/* Kartın kendi başlığı yerine: genişlik değişince (tablet dönünce) düğme satır değiştirir ama yeniden kurulmaz, açık form kaybolmaz. */}
      <div className="tc-emir-sekme-satiri">
        {(!genis || isTurleri.length > 0) && (
          <header className="tc-kart-ust">
            {!genis && <div className="tc-kart-bas"><h2 className="tc-kart-baslik">Üretim Emirleri</h2></div>}
            {emirAcma && isTurleri.length > 0 && (
              <div className="tc-kart-sag" key="sag">
                <div className="tc-emir-ust tc-emir-ust-sag">
                  {(acabilir || pencere !== null) && emirAcma.sar(
                    <>
                      {acabilir && emirAcma.ustDugmeler}
                      {pencere !== null && (
                        <IsAcmaPenceresi
                          ilk={pencere.ilk} emirId={pencere.emirId ?? null} turler={isTurleri} kapat={pencereKapat}
                          yuvalar={{ ...emirAcma.isAcma, yeniEmir: (kapat) => emirAcma.yeniEmir(pencere.istek, kapat) }}
                        />
                      )}
                    </>,
                  )}
                  <Dugme tur="birincil" simge="plus" onClick={() => { setPencere({ ilk: acabilir ? 'yeni' : null, istek: { urun: null } }); }}>
                    {acabilir ? 'Yeni üretim emri' : 'Emre iş ekle'}
                  </Dugme>
                </div>
              </div>
            )}
          </header>
        )}
        <Sekmeler etiket="Liste" sekmeler={sekmeler} secili={gorunum} sec={gorunumSec} />
      </div>
      {gorunum === 'akis' && <UretimGirisiYuvasi ara={araHam} />}
      {gorunum === 'bekleyen' && (emirAcma?.sar ?? icerigiVer)(
        <BekleyenIsler yuvalar={emirAcma?.isAcma ?? YUVASIZ} telafiAc={(emirId) => { setPencere({ ilk: 'telafi', istek: { urun: null }, emirId }); }} />,
      )}
      {gorunum === 'smartes' && <SmartesEksikTablosu ara={araGirdi} araYaz={araYaz} />}
      {gorunum === 'adim-durumu' && <AdimDurumuSekmesi />}
      {(gorunum === 'acik' || gorunum === 'bitenler') && <Yenile sorgu={sorgu} ad="Üretim emirleri" />}
      {(gorunum === 'acik' || gorunum === 'bitenler') && sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {(gorunum === 'acik' || gorunum === 'bitenler') && sorgu.isError && !sorgu.data && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Emirler alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {gorunum === 'acik' && liste.data && (
        <>
          <Tablo<EmirSatiri> etiket="Üretim emirleri" kip="kayit" sikisik kisa={kisaEmir(smartes, matris)} serit={(e) => (e.ie ? undefined : seritTonu(e))} sutunlar={sayfaSutunlari} satirlar={sayfaSatirlari}
            satirAnahtari={(e) => (e.ie ? `ie${String(e.ie.i.id)}` : e.id)}
            satirSec={emriAc}
            satirTuru={(e) => (e.ie ? 'is-emri' : undefined)}
            altSatirlar={isEmirleri.altSatirlar}
            ayrinti={(e) => isEmirleri.ayrinti(e, (d) => (duzenler && d.smartesKaynakli !== true && ['taslak', 'planli', 'basladi'].includes(d.durum) && !d.arsiv
              ? <div className="tc-ie-acilim-ust"><Dugme simge="edit" onClick={() => { setEmirDuzenlenen(d.id); }}>Emri düzenle</Dugme></div> : null))}
            bosMesaj={izgara.suzuluyor ? 'Sütun süzgeciyle eşleşen emir yok' : 'Açık emir yok'}
            bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
            siralama={izgara.siralama} siralamaDegistir={(s) => { izgara.siralamaDegistir(s); setAcikSayfa(1); }} izgara={izgara.izgara}
            sayfalama={izgara.satirlar.length > ACIK_SAYFA_BOYU ? { sayfa: acikSayfa, sayfaBoyu: ACIK_SAYFA_BOYU, toplam: izgara.satirlar.length, degistir: setAcikSayfa, etiket: 'Açık emir sayfaları' } : undefined}
            arac={{
              sol: (
                <>
                  {acikCipler}
                  <span className="tc-emir-sayac" role="status">{izgara.satirlar.length === emirler.length ? `${emirler.length} açık emir` : `${izgara.satirlar.length} / ${emirler.length} açık emir`}</span>
                  {smartesGonderir && cip === 'smartes-gitmeyen' && smartesGitmeyen.length > 0 && <Dugme tur="birincil" simge="upload" onClick={() => { setTopluAcik(true); }}>SmartES'e gönder</Dugme>}
                </>
              ),
              gorunum: izgara.gorunum, csv: { ad: 'uretim-emirleri', satirlar: izgara.satirlar }, arama: izgara.arama,
            }} />
          {topluAcik && <TopluGonder emirler={smartesGitmeyen.map((e) => ({ id: e.id, emirNo: e.emirNo, parca: e.parcaAd, bilgi: gitmeyenRozet.emir(e.id)! }))} kapat={() => { setTopluAcik(false); }} />}
          {duzenlenen !== null && duzenEmri && duzenIsEmri && (
            <IsEmriDuzenle emir={duzenEmri} isEmri={duzenIsEmri} yetki={isEmriYetkisi(islemler)} kapat={() => { setDuzenlenen(null); }} />
          )}
          {emirDuzenEmri && (
            <EmirDuzenle emir={emirDuzenEmri} kunye={tumAcik.find((e) => e.id === emirDuzenEmri.id) ?? {}} kapat={() => { setEmirDuzenlenen(null); }}
              adetDegistir={emirAcma ? () => { void yonlendir(`/uretim-emirleri/${String(emirDuzenEmri.id)}?islem=adet`); } : undefined} />
          )}
          {araHam !== '' && izgara.satirlar.length === 0 && (
            <Dugme simge="search" onClick={() => gorunumSec('bitenler')}>Bitenlerde ara</Dugme>
          )}
        </>
      )}
      {gorunum === 'bitenler' && bitenler.data && (
        // Bitenler sunucuda sayfalıdır: sıralama da sunucuda, yalnız kabul ettiği sütunlardadır. Sütun süzgeci yalnız görünen sayfaya uyacağı için yoktur;
        // düzen açık listeyle ortaktır.
        <Tablo etiket="Biten üretim emirleri" kip="kayit" sikisik serit={seritTonu} sutunlar={sutunlar(resimler, smartes, false, yaziYetkisi).map((s) => ({ ...s, sirala: BITEN_SIRALANAN.has(s.anahtar) }))} satirlar={bitenler.data.satirlar} satirAnahtari={(e) => e.id}
          izgara={{ anahtar: IZGARA }} arac={{ sol: bitenCipler, gorunum: { anahtar: IZGARA }, arama: { deger: araGirdi, degistir: araYaz, etiket: 'Bitenlerde ara', yerTutucu: 'Emir no, malzeme' } }}
          satirSec={emriAc} bosMesaj="Biten emir yok" mesgul={bitenler.isPlaceholderData}
          siralama={bitenSirasi} siralamaDegistir={(s) => { setBitenSirasi(s); setSayfa(1); }}
          sayfalama={{ sayfa: bitenler.data.sayfa, sayfaBoyu: bitenler.data.sayfaBoyu, toplam: bitenler.data.toplam, degistir: setSayfa, etiket: 'Biten emir sayfaları' }} />
      )}
    </Kart>
  );
}
