import { Fragment, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Simge, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { ayrintiyiBirlestir, useKartSatirlari } from '../merkez/kart-satirlari.ts';
import { fmtDate, tsDate } from '../merkez/util.ts';
import { TalepCizimleri } from './Cizimler.tsx';
import { revYaz } from '../rev-yaz.ts';

// 3437-2: kalemin daraltılmış kabul sınırı tek satırda; sınırsız kalemde (kartın sınırı) satır yok.
const kabulOzeti = (k: NonNullable<Talebim['kalemler'][number]['kabul']>): string => (k.yalnizAyni ? 'yalnız aynı malzeme' : [
  k.kaliteler === null ? null : k.kaliteler.length === 0 ? 'kalite yalnız istenen' : `kalite muadili ${k.kaliteler.join(', ')}`,
  k.durumlar === null ? null : k.durumlar.length === 0 ? 'durum yalnız istenen' : `durum muadili ${k.durumlar.join(', ')}`,
  k.payMm === null ? null : `ölçü en çok +${k.payMm.toLocaleString('tr-TR')} mm`,
  k.sartliKabul ? 'şartlı muadil kabul' : null,
].filter(Boolean).join(' · '));
import { DURUM, KAYNAK, SURE, anahtarlar, cagri, gunYaz, karsilikYaz } from './ortak.ts';
import { SartliAlternatifler, bekleyenSartli } from './SartliAlternatifler.tsx';
import './talep.css';
import { TaleplerimKalemleri } from './TaleplerimKalemleri.tsx';
import { miktarMetni, type KalemSuzgeci } from './nerede.ts';

const SON = 10;
export const HEPSI = 500;

// Sayfa sekmesindeki açık talep sayısı: teslim alınmamış ve iptal olmayan talep.
export const acikTalepMi = (t: Talebim): boolean => t.durum !== 'teslim_alindi' && t.durum !== 'iptal';

// 3121: kartın kalite, durum, işlem ve ölçüsü ayrı sütunlarda; dar ekranda sütunlar gizlenir, değerler kalem adının altında etiketli satırdır.
type Ozellik = NonNullable<Talebim['kalemler'][number]['malzeme']>;
type OzellikAlani = 'kalite' | 'durum' | 'islem' | 'olcu' | 'aciklama';
const OZELLIKLER: readonly [OzellikAlani, string][] = [['kalite', 'Kalite'], ['durum', 'Durum'], ['islem', 'İşlem'], ['olcu', 'Ölçü'], ['aciklama', 'Açıklama']];
// 3133: malzeme kartının föyündeki ayrıntılar; 4086'dan beri kalem satırı açılınca görünür.
export function KartAyrintisi({ m }: { m: Ozellik }) {
  useKartSatirlari(m.kart); // hazır olunca yeniden çizilir
  const satirlar = ayrintiyiBirlestir(m.ayrinti, m.kart);
  if (!satirlar.length) return <p className="sa-talep-not">Kart ayrıntısı yok.</p>;
  return (
    <div className="sa-talep-ayrinti">
      <span className="sa-talep-not"><Simge ad="list" boyut="k" /> Kart ayrıntısı</span>
      <dl>
        {satirlar.map((x) => <Fragment key={x.ad}><dt>{x.ad}</dt><dd>{x.deger}</dd></Fragment>)}
      </dl>
    </div>
  );
}

// 3711: siparişli kalemin termin notu (düz yazı): istenen gün farklıysa gösterilir, sipariş istenenden sonraysa kaç gün geç olduğu yazılır.
const gunNo = (g: string) => Math.round(Date.parse(`${g.slice(0, 10)}T00:00:00Z`) / 86400000);
type TerminKalemi = Talebim['kalemler'][number];
function terminNotlari(x: TerminKalemi): string[] {
  if (!x.siparisTermini || !x.ihtiyacTarihi || x.ihtiyacTarihi.slice(0, 10) === x.siparisTermini.slice(0, 10)) return [];
  const fark = gunNo(x.siparisTermini) - gunNo(x.ihtiyacTarihi);
  return [`istenen ${gunYaz(x.ihtiyacTarihi)}`, ...(fark > 0 ? [`${String(fark)} gün geç`] : [])];
}
const enGecPay = (x: TerminKalemi): string | undefined => ((x.siparisPayAdedi ?? 1) > 1 ? 'Birden çok firmaya bölünmüş; en geç payın günü' : undefined);

// 3710: talebin açıldığı gün, öteki satın alma listeleriyle aynı biçimde. Kayıt zamanı (timestamptz) yerel güne çevrilir; gunYaz tarihin
// ilk on harfini aldığından gece yarısı sonrası açılan talebi bir gün önceye yazardı.
const talepGunu = (zaman: string) => fmtDate(tsDate(Date.parse(zaman)));

export type Duzenleme = 'duzenle' | 'guncelle';
// 3748-2: kalem tablosu ortak tablodur: sayı sağda, malzeme kartının bütün kalemlerde boş alanları gizli, dar kapta kayıt kartı.
type Kalem = Talebim['kalemler'][number];
const ozellikSutunu = ([k, b]: readonly [OzellikAlani, string]): Sutun<Kalem> => ({ anahtar: k, baslik: b, bossaGizle: true, hucre: (x) => x.malzeme?.[k] ?? null });
// 4086: kalem listesi ızgara tablodur; her değer kendi sütunundadır (işlenen malzeme, fason adım, karşılık, kabul sınırı, not).
// Bütün kalemlerde boş olan sütun gizlenir; kart ayrıntısı satır açılınca, şartlı alternatif onayı tablonun altında durur.
const KALEM_TABLOSU = 'taleplerim-kalemler';
const islenenMetni = (x: Kalem) => (x.uygulanan ? [x.uygulananKod, x.uygulananAd].filter(Boolean).join(' ') || x.uygulanan : null);
// 4414: talep sayfasının kalem tablosu da bu sütunları taşır (bütün kalemlerde boşsa gizli).
export const KALEM_BAG_SUTUNLARI: readonly Sutun<Kalem>[] = [
  { anahtar: 'islenen', baslik: 'İşlenen malzeme', kes: true, bossaGizle: true, csv: islenenMetni, hucre: (x) => (x.uygulanan ? (
    <span className="sa-talep-kalem-hucre">
      <span>{x.uygulananAd || x.uygulananKod || x.uygulanan}</span>
      {(x.uygulananKod && x.uygulananAd) || x.uygulananRevizyon
        ? <span className="sa-talep-not">{[x.uygulananAd ? x.uygulananKod : null, revYaz(x.uygulananRevizyon)].filter(Boolean).join(' · ')}</span> : null}
    </span>
  ) : null) },
  { anahtar: 'fason', baslik: 'Fason adım', bossaGizle: true, hucre: (x) => x.fasonAdim },
];
export const KARSILIK_SUTUNU: Sutun<Kalem> = { anahtar: 'karsilik', baslik: 'Karşılık', hizala: 'sag', mono: true, kirilmaz: true, bossaGizle: true,
  csv: (x) => (x.karsilik ? karsilikYaz(x.karsilik) : null), hucre: (x) => (x.karsilik ? karsilikYaz(x.karsilik) : null) };
export const KALEM_EK_SUTUNLARI: readonly Sutun<Kalem>[] = [
  { anahtar: 'emir', baslik: 'Üretim emri', mono: true, kirilmaz: true, bossaGizle: true, hucre: (x) => x.uretimEmriNo ?? null },
  { anahtar: 'kabul', baslik: 'Kabul sınırı', kes: true, bossaGizle: true, csv: (x) => (x.kabul ? kabulOzeti(x.kabul) : null), hucre: (x) => (x.kabul ? kabulOzeti(x.kabul) : null) },
  { anahtar: 'not', baslik: 'Not', kes: true, bossaGizle: true, hucre: (x) => x.aciklama || null },
  { anahtar: 'alternatif', baslik: 'Alternatif', bossaGizle: true, csv: (x) => (bekleyen(x) > 0 ? 'Onayınızda' : null),
    hucre: (x) => (bekleyen(x) > 0 ? <Rozet ton="uyari">Onayınızda</Rozet> : null) },
];
function KalemTablosu({ t }: { t: Talebim }) {
  const sutunlar: Sutun<Kalem>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', sabit: 'sol', kes: true, csv: (x) => x.ad, hucre: (x) => x.ad },
    ...KALEM_BAG_SUTUNLARI,
    ...OZELLIKLER.map(ozellikSutunu),
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, csv: (x) => (x.miktar === null ? null : `${x.miktar} ${x.birim}`),
      hucre: (x) => (x.miktar === null ? null : `${miktarMetni(x.miktar)} ${x.birim}`) },
    KARSILIK_SUTUNU,
    {
      anahtar: 'termin', baslik: 'Termin', kirilmaz: true, bossaGizle: true, csv: (x) => x.siparisTermini ?? x.ihtiyacTarihi ?? null,
      hucre: (x) => (x.siparisTermini ? (
        <span className="sa-talep-kalem-hucre">
          <span title={enGecPay(x)}>{gunYaz(x.siparisTermini)}</span>
          <span className="sa-talep-not">{['sipariş', ...terminNotlari(x)].join(' · ')}</span>
        </span>
      ) : x.ihtiyacTarihi ? gunYaz(x.ihtiyacTarihi) : null),
    },
    ...KALEM_EK_SUTUNLARI,
  ];
  const sartlilar = t.kalemler.filter((x) => (x.sartliAlternatifler ?? []).length > 0);
  return (
    <>
      <Tablo etiket={`${t.no} kalemleri`} kip="kaydir" izgara={{ anahtar: KALEM_TABLOSU }} sutunlar={sutunlar} satirlar={t.kalemler}
        satirAnahtari={(x) => x.id ?? `${x.ad}:${x.miktar ?? ''}`} ayrinti={(x) => (x.malzeme ? <KartAyrintisi m={x.malzeme} /> : null)} />
      {sartlilar.map((x) => (
        <div key={x.id ?? x.ad} className="sa-talep-sartli-kalem">
          <span className="sa-talep-not">{x.ad}</span>
          <SartliAlternatifler talepId={t.id} kalem={x} />
        </div>
      ))}
    </>
  );
}
const bekleyen = (x: Kalem) => (x.sartliAlternatifler ?? []).filter((s) => s.izin === null).length;

function TalepAyrintisi({ t, duzenle }: { t: Talebim; duzenle: ((t: Talebim, kip: Duzenleme) => void) | undefined }) {
  return (
    <div className="sa-talep-acik">
      {t.guncellemeGrubu && (
        <p className="sa-talep-not">
          <Simge ad="layers" boyut="k" /> {t.guncellemeGrubu.find((x) => x.kok)?.id === t.id ? 'Güncellemeleri' : 'Güncelleme grubu'}:{' '}
          {t.guncellemeGrubu.filter((x) => x.id !== t.id).map((x) => `${x.no}${x.kok ? ' (ilk talep)' : ''} ${DURUM[x.durum].metin.toLocaleLowerCase('tr-TR')}`).join(', ')}
        </p>
      )}
      <div className="sa-talep-kalem-tablo"><KalemTablosu t={t} /></div>
      <div className="sa-talep-cizim-blok"><TalepCizimleri talepId={t.id} yazabilir={t.duzenlenebilir === true} /></div>
      {t.duzenlenebilir && duzenle && (
        <div className="sa-talep-duzenle"><Dugme simge="edit" onClick={() => duzenle(t, 'duzenle')}>Düzenle</Dugme></div>
      )}
      {t.guncellenebilir && duzenle && (
        <div className="sa-talep-duzenle">
          <span className="sa-talep-not">Teklif toplanıyor: talep değişmez, değişiklik yeni bir güncelleme talebiyle gider; satın alma ikisini birlikte görür.</span>
          <Dugme simge="layers" onClick={() => duzenle(t, 'guncelle')}>Güncelleme talebi aç</Dugme>
        </div>
      )}
    </div>
  );
}

// Ana sayfadaki kısa liste (son on talep); Taleplerim sayfası tablodur (TalepTablosu).
function Satir({ t }: { t: Talebim }) {
  const d = DURUM[t.durum];
  const bekleyen = t.kalemler.filter((k) => k.kartBekliyor).length;
  const sartli = bekleyenSartli(t);
  return (
    <li className="sa-talep-satir">
      <div className="sa-talep-satir-ust">
        <span className="sa-talep-no">{t.no}</span>
        <Rozet ton={d.ton}>{d.metin}</Rozet>
        {t.kaynak !== 'elle' && <Rozet ton="uyari" gorunum="cizgi">{KAYNAK[t.kaynak].metin}</Rozet>}
        {bekleyen > 0 && <Rozet ton="uyari">{bekleyen} kalem kart bekliyor</Rozet>}
        {sartli > 0 && <span className="sa-talep-rozet-sar"><Rozet ton="uyari">{sartli > 1 ? `${String(sartli)} alternatif` : 'Alternatif'} onayınızda</Rozet></span>}
      </div>
      <div><b>{t.baslik}</b></div>
      <div className="sa-talep-not">
        {t.kalemler.map((x) => `${x.ad}${x.miktar === null ? '' : ` ${x.miktar} ${x.birim}`}${x.karsilik ? ` (${karsilikYaz(x.karsilik)})` : ''}`).join(', ')}
        {` · talep ${talepGunu(t.olusturma)}`}
        {t.ihtiyacTarihi && <> · istenen {gunYaz(t.ihtiyacTarihi)}</>}
        {t.uretimEmriNo && <> · üretim emri {t.uretimEmriNo}</>}
      </div>
    </li>
  );
}

// Kişinin kendi talepleri ve durumu (kart #375); fiyat, teklif ve tedarikçi sunucudan zaten gelmez. Ana sayfada son on talep;
// Taleplerim sayfasında kalem kalem: nerede ve ne zaman geleceği (TaleplerimKalemleri).
// 2871-1 a: `duzenle` verilirse teklif istenmemiş kendi talebinin ayrıntısında "Düzenle" çıkar; 2876: teklif toplanırken "Güncelleme talebi aç".
export function Taleplerim({ tam = false, suzgec, suzgecYaz, duzenle, yeniTalep }: {
  tam?: boolean; suzgec?: KalemSuzgeci; suzgecYaz?: (s: KalemSuzgeci) => void; duzenle?: (t: Talebim, kip: Duzenleme) => void; yeniTalep?: () => void;
} = {}) {
  const [hepsi, hepsiYaz] = useState(false);
  const [yerelSuzgec, yerelSuzgecYaz] = useState<KalemSuzgeci>('acik');
  const sinir = tam || hepsi ? HEPSI : SON;
  const liste = useQuery({
    queryKey: anahtarlar.taleplerim(sinir),
    queryFn: () => cagri.get('/satin-alma-taleplerim', { sorgu: { sinir }, ...SURE }),
    placeholderData: keepPreviousData,
  });
  const talepler = liste.data?.talepler ?? [];
  if (tam) {
    if (liste.isError) return <DurumKutusu durum="hata" mesaj="Talepler okunamadı." yenile={() => void liste.refetch()} />;
    if (liste.data && talepler.length === 0) {
      return <DurumKutusu durum="bos" mesaj="Henüz talep yok.">{yeniTalep && <Dugme tur="birincil" simge="plus" onClick={yeniTalep}>Yeni talep</Dugme>}</DurumKutusu>;
    }
    return (
      <TaleplerimKalemleri
        talepler={talepler} yukleniyor={liste.isPending} suzgec={suzgec ?? yerelSuzgec} suzgecYaz={suzgecYaz ?? yerelSuzgecYaz}
        ayrinti={(t) => <TalepAyrintisi t={t} duzenle={duzenle} />}
      />
    );
  }
  return (
    <Kart baslik="Taleplerim" sag={liste.data && liste.data.toplam > SON
      ? <Dugme simge="list" onClick={() => hepsiYaz((h) => !h)}>{hepsi ? 'Son 10' : `Tümü (${liste.data.toplam})`}</Dugme> : undefined}>
      {liste.isPending ? <DurumKutusu durum="yukleniyor" />
        : liste.isError ? <DurumKutusu durum="hata" mesaj="Talepler okunamadı." yenile={() => void liste.refetch()} />
          : talepler.length === 0 ? <DurumKutusu durum="bos" mesaj="Henüz talebiniz yok." />
            : <ul className="sa-talep-liste">{talepler.map((t) => <Satir key={t.id} t={t} />)}</ul>}
    </Kart>
  );
}
