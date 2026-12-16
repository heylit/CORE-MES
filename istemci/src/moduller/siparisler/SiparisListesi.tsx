import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { SiparisFormu } from './SiparisFormu.tsx';
import { YeniFormDuzeni, useYeniForm } from './yeni-form.tsx';
import type { SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { SiparisAyrintisi, SiparisListeKalemi, SiparisListeSatiri, SiparisListesiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import {
  Dugme, DurumKutusu, Kart, KilitliSutunNotu, LOGO_DURUM_ADI, LogoRozetHucresi, Rozet, Sekmeler, Tablo, YETKI_ADI, useBildirim, useLogoRozetleri, type Sekme, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { LogoAynaTablosu, LogoSenkronDugmesi, logoEksikSayisi, useLogoAyna } from '../logo/disari.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { SIPARIS_DURUMU, SIPARIS_SEKMELERI, fiyatMetni, kalanGun, miktarMetni, paraMetni, tarihMetni, zamanMetni, type SiparisSekmesi } from './gorunum.ts';
import { AsamaRozeti } from './SiparisAkisi.tsx';
import { SAYFA_BOYLARI, sunucuSuzgecli, useListeIzgarasi } from './liste-izgarasi.tsx';
import { useFiyatGorur, useYazabilir } from './yazma.ts';
import { kayittanKagit, pdfSutunu } from './pdf-sutunu.tsx';
import { siparisPdfIndir } from './siparis-pdf.ts';
import './siparisler.css';

const SIRALAMA_ALANLARI = ['no', 'siparisTarihi', 'termin'] as const;
// 4457 D4: kalem satırı siparişin alanlarını taşır (satıra basınca sipariş açılır); hücreler `kalemi` varken kalemin değerini yazar.
type Siparis = SiparisListeSatiri & { kalemi?: SiparisListeKalemi };
type KalemSevki = NonNullable<SiparisAsamalariCevabi['asamalar'][number]['kalemler']>[number];
// Akış ucunun bir istekte aldığı en çok sipariş (sözleşmedeki SIPARIS_ASAMA_SINIRI); sayfa 200 satırda iki istek gider.
const AKIS_PARCASI = 100;

const sayiMetni = (n: number): string => miktarMetni(String(n));
const kalemAdi = (k: SiparisListeKalemi): string => [k.malzemeKodu, k.malzemeAdi].filter(Boolean).join(' · ') || '—';
// Sipariş biriminde girilen kalem o birimle yazılır (sipariş içindeki gibi); sevk adedi kartın birimindedir.
const kalemMiktari = (k: SiparisListeKalemi): string => (k.siparisBirimi === null
  ? `${miktarMetni(k.miktar)}${k.birim ? ` ${k.birim}` : ''}` : `${miktarMetni(k.siparisBirimi.miktar)} ${k.siparisBirimi.ad}`);
const kalemFiyati = (k: SiparisListeKalemi, pb: string): string | null => (k.siparisBirimi?.birimFiyat != null
  ? `${fiyatMetni(k.siparisBirimi.birimFiyat, pb)} / ${k.siparisBirimi.ad}` : k.birimFiyat === null ? null : fiyatMetni(k.birimFiyat, pb));
const birimli = (n: number, k: SiparisListeKalemi): string => `${sayiMetni(n)}${k.birim ? ` ${k.birim}` : ''}`;
const sevkTamam = (k: SiparisListeKalemi, v: KalemSevki): boolean => v.sevkEdilen !== null && v.sevkEdilen >= Number(k.miktar);
const DURUMLAR = ['tumu', 'taslak', 'onayli', 'kapandi', 'iptal', 'arsiv'] as const;

const SUTUNLAR: Sutun<Siparis>[] = [
  {
    anahtar: 'no',
    baslik: 'Sipariş',
    sirala: true,
    sabit: 'sol',
    csv: (s) => [s.no, s.musteriSiparisNo].filter(Boolean).join(' '),
    hucre: (s) => (
      <span className="tc-sp-ad">
        <strong className="mono tc-sp-kod">{s.no}</strong>
        {s.musteriSiparisNo && <span className="tc-sp-soluk tc-sp-tek" title={`Müşteri no: ${s.musteriSiparisNo}`}>Müşteri no: {s.musteriSiparisNo}</span>}
        {s.logoBaglanacak === true && <span className="tc-sp-soluk">Logo'ya bağlanacak</span>}
      </span>
    ),
  },
  { anahtar: 'firma', baslik: 'Firma', hucre: (s) => s.firmaAd ?? `Firma ${s.firmaId}` },
  { anahtar: 'firmaKodu', baslik: 'Firma kodu', kirilmaz: true, hucre: (s) => s.firmaKodu ?? '—' },
  { anahtar: 'siparisTarihi', baslik: 'Tarih', sirala: true, kirilmaz: true, hucre: (s) => tarihMetni(s.siparisTarihi) },
  {
    anahtar: 'termin',
    baslik: 'Termin',
    sirala: true,
    csv: (s) => tarihMetni(s.termin),
    hucre: (s) => {
      const acik = s.durum === 'taslak' || s.durum === 'onayli';
      const kalan = acik ? kalanGun(s.termin) : null;
      return (
        <span className="tc-sp-ad tc-sp-termin-hucre">
          <span>{tarihMetni(s.termin)}</span>
          {kalan && <span className={kalan.gecikti ? 'tc-sp-gecikme' : 'tc-sp-soluk'}>{kalan.metin}</span>}
        </span>
      );
    },
  },
  { anahtar: 'tutar', baslik: 'Tutar (KDV dahil)', hizala: 'sag', kirilmaz: true, hucre: (s) => paraMetni(s.genelToplam, s.paraBirimi) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton={SIPARIS_DURUMU[s.durum].ton}>{SIPARIS_DURUMU[s.durum].etiket}</Rozet> },
];

const firmaMi = (d: unknown): d is SecilenFirma => typeof d === 'object' && d !== null && typeof (d as SecilenFirma).id === 'number' && typeof (d as SecilenFirma).ad === 'string';

const ARSIV_SUTUNU: Sutun<Siparis> = {
  anahtar: 'arsivleyen',
  baslik: 'Arşivleyen',
  hucre: (s) => (s.arsiv === null ? '—' : (
    <span className="tc-sp-ad">
      <span>{s.arsiv.kisi ?? '—'}</span>
      <span className="tc-sp-soluk">{zamanMetni(s.arsiv.an)}</span>
    </span>
  )),
  csv: (s) => (s.arsiv === null ? '' : `${s.arsiv.kisi ?? '—'} · ${zamanMetni(s.arsiv.an)}`),
};

// Satış siparişleri (asıl sayfa): durum sekmeleri, arama ve firma süzgeci; satır ayrıntıya gider.
export function SiparisListesi() {
  const gezin = useNavigate();
  const yazabilir = useYazabilir();
  const yeni = useYeniForm(yazabilir);
  const fiyatGorur = useFiyatGorur();
  // 4515 (A): Logo'dan gelip CORE'a alınamayan siparişler "Logo'da eksik" sekmesinde salt okunur; senkron kapalıysa sekme yoktur.
  const [logoSekme, logoSekmeYaz] = useState(false);
  const logoEksik = logoEksikSayisi(useLogoAyna('satis-siparisi').data);
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: '' as string },
    suzgecDegerleri: { durum: ['taslak', 'onayli', 'kapandi', 'iptal', 'arsiv'] },
    siralamaAlanlari: SIRALAMA_ALANLARI,
    sayfaBoyu: SAYFA_BOYLARI[0],
    sayfaBoyuSecenekleri: SAYFA_BOYLARI,
    adres: true,
  });
  const [arama, aramaYaz] = useState(liste.suzgecler.ara);
  const [firma, firmaYaz] = useState<SecilenFirma | null>(null);

  useEffect(() => {
    const sayac = setTimeout(() => { if (arama !== liste.suzgecler.ara) liste.suzgecDegistir({ ara: arama }); }, 300);
    return () => clearTimeout(sayac);
  }, [arama]);

  const sekme: SiparisSekmesi = DURUMLAR.find((d) => d === liste.suzgecler.durum) ?? 'tumu';
  // Firma süzgeci adrese yazılmaz: seçili firmanın adı yalnız bu oturumda bellidir.
  // 3425 a: arşiv sekmesi durum süzgeci değil, ayrı sorgu alanıdır; öbür sekmeler arşivdekileri göstermez.
  const arsivde = sekme === 'arsiv';
  const sorgu = { ...liste.sorgu, ...(arsivde ? { durum: undefined, arsiv: 'evet' } : { arsiv: 'hayir' }), ...(firma === null ? {} : { firmaId: firma.id }) };
  const suzulu = liste.suzulu || firma !== null;
  const siparisler = useQuery({
    queryKey: anahtarlar.siparisListe(sorgu),
    queryFn: () => api.get<SiparisListesiCevabi>(`/siparisler${sorguMetni(sorgu)}`),
  });
  useEffect(() => { if (siparisler.data) liste.sayfaEsitle(siparisler.data.sayfa, liste.sorgu.sayfa); }, [siparisler.data]);
  // 3344: Logo'ya gidiş rozeti, görünen satırlar için tek istek.
  const logo = useLogoRozetleri('satis-siparisi', (siparisler.data?.satirlar ?? []).map((s) => s.id));
  const logoSutunu: Sutun<Siparis> = {
    anahtar: 'logo', baslik: 'Logo', suzgecsiz: true, hucre: (s) => <LogoRozetHucresi bilgi={logo.durum(s.id)} hata={logo.hata} />,
    csv: (s) => { const d = logo.durum(s.id); return d === null ? '' : LOGO_DURUM_ADI[d.durum]; },
  };
  // 3429-1 (B), 3429-2 (D): onaylı satırların aşaması ve termin riski; 4457 D4: taslak dışındaki satırların kalem sevki. Görünen sayfa
  // için 100'erli istek; okunamazsa rozet ve sevk sütunları boş kalır, liste yine görünür.
  const akistakiler = (siparisler.data?.satirlar ?? []).filter((s) => s.durum !== 'taslak').map((s) => s.id);
  const asamalar = useQuery({
    queryKey: anahtarlar.siparisAsamalari(akistakiler),
    queryFn: async (): Promise<SiparisAsamalariCevabi> => {
      const parcalar: number[][] = [];
      for (let i = 0; i < akistakiler.length; i += AKIS_PARCASI) parcalar.push(akistakiler.slice(i, i + AKIS_PARCASI));
      const cevaplar = await Promise.all(parcalar.map((p) => api.get<SiparisAsamalariCevabi>(`/akis/siparis-asamalari?idler=${p.join(',')}`)));
      return { asamalar: cevaplar.flatMap((c) => c.asamalar) };
    },
    enabled: akistakiler.length > 0,
  });
  const asama = new Map((asamalar.data?.asamalar ?? []).map((a) => [a.siparisId, a]));
  const sevk = new Map((asamalar.data?.asamalar ?? []).flatMap((a) => (a.kalemler ?? []).map((k) => [k.satirId, k] as const)));
  // Sevk bilgisi yoksa (taslak, okunamadı, ölçülmeyen kalem) hücre boş kalır; sıfır uydurulmaz.
  const kalemSevki = (s: Siparis, k: SiparisListeKalemi): KalemSevki | null => {
    const v = s.durum === 'taslak' ? undefined : sevk.get(k.id);
    return v === undefined || v.sevkEdilen === null ? null : v;
  };
  const sevkHucresi = (s: Siparis, k: SiparisListeKalemi): ReactNode => {
    const v = kalemSevki(s, k);
    if (v === null || v.sevkEdilen === null) return null;
    return (
      <span className="tc-sp-ad">
        <span>{`${sayiMetni(v.sevkEdilen)} / ${birimli(Number(k.miktar), k)}`}</span>
        {v.yolda > 0 && <span className="tc-sp-soluk">{`${sayiMetni(v.yolda)} yolda`}</span>}
      </span>
    );
  };
  const kalanHucresi = (s: Siparis, k: SiparisListeKalemi): string | null => {
    const v = kalemSevki(s, k);
    return v === null || v.sevkEdilen === null ? null : birimli(Math.max(0, Number(k.miktar) - v.sevkEdilen), k);
  };
  // Çok kalemli siparişin üst satırı kalem sayısıyla yazar: sevk edilen tamamlanan kalem, kalan bitmemiş kalemdir (ölçülen kalemler).
  const olculenler = (s: Siparis) => (s.kalemler ?? []).flatMap((k) => { const v = kalemSevki(s, k); return v === null ? [] : [{ k, v }]; });
  const tek = (s: Siparis): SiparisListeKalemi | null => (s.kalemler?.length === 1 ? s.kalemler[0] ?? null : null);
  const kalemSutunlari: Sutun<Siparis>[] = [
    {
      anahtar: 'kalem', baslik: 'Kalem', kes: true,
      hucre: (s) => { const k = tek(s); return k !== null ? kalemAdi(k) : s.kalemler === undefined || s.kalemler.length === 0 ? null : `${String(s.kalemler.length)} kalem`; },
    },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (s) => { const k = tek(s); return k === null ? null : kalemMiktari(k); } },
    { anahtar: 'birimFiyat', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, hucre: (s) => { const k = tek(s); return k === null ? null : kalemFiyati(k, s.paraBirimi); } },
    {
      anahtar: 'sevk', baslik: 'Sevk edilen', hizala: 'sag', kirilmaz: true,
      hucre: (s) => {
        const k = tek(s);
        if (k !== null) return sevkHucresi(s, k);
        const o = olculenler(s);
        return o.length === 0 ? null : `${String(o.filter((x) => sevkTamam(x.k, x.v)).length)} / ${String(o.length)} kalem`;
      },
      csv: (s) => { const o = olculenler(s); return o.length === 0 ? '' : `${String(o.filter((x) => sevkTamam(x.k, x.v)).length)}/${String(o.length)}`; },
    },
    {
      anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', kirilmaz: true,
      hucre: (s) => {
        const k = tek(s);
        if (k !== null) return kalanHucresi(s, k);
        const o = olculenler(s);
        return o.length === 0 ? null : `${String(o.filter((x) => !sevkTamam(x.k, x.v)).length)} kalem`;
      },
    },
  ];
  // Alt satırda yalnız kaleme ait hücreler dolar; öteki hücreler boş kalır (siparişin değeri üstteki satırdadır).
  const kalemHucresi: Record<string, (k: SiparisListeKalemi, s: Siparis) => ReactNode> = {
    no: (k) => <span className="tc-sp-soluk">{`${String(k.sira)}. kalem`}</span>,
    kalem: (k) => kalemAdi(k),
    miktar: (k) => kalemMiktari(k),
    birimFiyat: (k, s) => kalemFiyati(k, s.paraBirimi),
    // Kalem tutarı KDV hariçtir; sütun başlığı siparişin KDV dahil tutarını söyler, karışmasın diye "+ KDV" yazılır.
    tutar: (k, s) => (k.tutar === null ? null : `${paraMetni(k.tutar, s.paraBirimi)} + KDV`),
    sevk: (k, s) => sevkHucresi(s, k),
    kalan: (k, s) => kalanHucresi(s, k),
    termin: (k, s) => tarihMetni(k.termin ?? s.termin),
    durum: (k, s) => {
      const v = kalemSevki(s, k);
      if (v === null) return null;
      return sevkTamam(k, v) ? <Rozet ton="tamam">Sevk edildi</Rozet> : (v.sevkEdilen ?? 0) > 0 ? <Rozet ton="bilgi">Kısmi sevk</Rozet> : v.yolda > 0 ? <Rozet ton="bilgi" gorunum="cizgi">Yolda</Rozet> : null;
    },
  };
  const durumSutunu: Sutun<Siparis> = {
    anahtar: 'durum', baslik: 'Durum', kartTamSatir: true,
    hucre: (s) => (
      <span className="tc-sp-parti-cipleri">
        <Rozet ton={SIPARIS_DURUMU[s.durum].ton}>{SIPARIS_DURUMU[s.durum].etiket}</Rozet>
        {s.durum === 'onayli' && <AsamaRozeti asama={asama.get(s.id)?.asama} terminRiski={asama.get(s.id)?.terminRiski} />}
      </span>
    ),
    csv: (s) => SIPARIS_DURUMU[s.durum].etiket,
  };
  // Arşivde yalnız iptal edilmiş sipariş durur; hep aynı olan Durum sütunu yerine arşivleyen gösterilir.
  // 3768: Firma kodu bizim firma kodumuzdur (3399 a), müşteri kodu değil. Görünen satırların hiçbirinde yoksa sütun çizilmez: kod
  // listesi tanımlı olmayan kurulumda boş sütun müşterinin kodu eksikmiş gibi okunuyordu.
  const kodlu = (siparisler.data?.satirlar ?? []).some((s) => s.firmaKodu !== null);
  const FIYATLI: ReadonlySet<string> = new Set(['tutar', 'birimFiyat']);
  // Önce kalem, sevk ve termin; fiyat ve tarih sağda (ızgarada sıra kullanıcıya göre değişir).
  const SIRA = ['no', 'firma', 'firmaKodu', 'kalem', 'miktar', 'sevk', 'kalan', 'termin', 'durum', 'birimFiyat', 'tutar', 'siparisTarihi'];
  const sirali = SIRA.flatMap((a) => [...SUTUNLAR, ...kalemSutunlari].filter((k) => k.anahtar === a));
  const temel = sirali.filter((k) => (fiyatGorur || !FIYATLI.has(k.anahtar)) && (!arsivde || k.anahtar !== 'durum') && (kodlu || k.anahtar !== 'firmaKodu'));
  // 4423-D5: satırın PDF'i kayıttan basılır (formdaki "PDF indir" ile aynı kâğıt); fiyatı görmeyene tutarsız.
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pdfMesgul, pdfMesgulYaz] = useState<number | null>(null);
  const pdfIndir = (s: Siparis) => {
    pdfMesgulYaz(s.id);
    istemci.fetchQuery({ queryKey: anahtarlar.siparis(s.id), queryFn: () => api.get<SiparisAyrintisi>(`/siparisler/${String(s.id)}`) })
      .then((a) => siparisPdfIndir(kayittanKagit(a, fiyatGorur), a.id))
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfMesgulYaz(null); });
  };
  const pdf = pdfSutunu<Siparis>({ etiket: (s) => `${s.no} sipariş PDF`, ipucu: 'Sipariş formu (PDF)', ac: pdfIndir, mesgul: pdfMesgul });
  const sutunlar: Sutun<Siparis>[] = [...temel.map((k) => (k.anahtar === 'durum' ? durumSutunu : k)), logoSutunu, ...(arsivde ? [ARSIV_SUTUNU] : []), pdf]
    .map((x) => ({ ...x, hucre: (r: Siparis) => (r.kalemi ? (kalemHucresi[x.anahtar]?.(r.kalemi, r) ?? null) : x.hucre(r)) }));
  // Tek kalemli siparişin satırı zaten kalemin kendisidir; açılacak alt satır yoktur.
  const kalemSatirlari = (s: Siparis): Siparis[] | null => (s.kalemi || (s.kalemler?.length ?? 0) <= 1 ? null
    : (s.kalemler ?? []).map((k): Siparis => ({ ...s, kalemi: k })));
  const izgara = useListeIzgarasi({
    anahtar: 'satis-siparisleri', etiket: 'Satış siparişleri', sutunlar, satirlar: (siparisler.data?.satirlar ?? []) as Siparis[],
    siralama: liste.siralama, siralamaDegistir: liste.siralamaDegistir, sayfaBoyu: liste.sayfaBoyu, sayfaBoyuDegistir: liste.sayfaBoyuDegistir,
    gorunum: {
      varsayilan: { ara: '', durum: '', firma: null as SecilenFirma | null },
      simdiki: () => ({ ara: liste.suzgecler.ara, durum: liste.suzgecler.durum, firma }),
      uygula: (d) => {
        const ara = typeof d.ara === 'string' ? d.ara : '';
        aramaYaz(ara);
        liste.suzgecDegistir({ ara, durum: typeof d.durum === 'string' && (DURUMLAR as readonly string[]).includes(d.durum) && d.durum !== 'tumu' ? d.durum : '' });
        firmaYaz(firmaMi(d.firma) ? d.firma : null);
      },
    },
  });

  const sunucuSuzgec = sunucuSuzgecli(izgara.izgara, {
    ara: { sutun: 'no', deger: arama, degistir: aramaYaz },
    firma: { deger: firma, degistir: (f) => { firmaYaz(f); liste.sayfaDegistir(1); } },
  });

  const sekmeler: readonly Sekme<SiparisSekmesi | 'logo'>[] = logoEksik === null
    ? SIPARIS_SEKMELERI : [...SIPARIS_SEKMELERI, { anahtar: 'logo', baslik: 'Logo\'da eksik', sayi: logoEksik }];
  const sekmeSecici = (
    <Sekmeler etiket="Sipariş durumu" sekmeler={sekmeler} secili={logoSekme && logoEksik !== null ? 'logo' : sekme}
      sec={(d) => { logoSekmeYaz(d === 'logo'); if (d !== 'logo') liste.suzgecDegistir({ durum: d === 'tumu' ? '' : d }); }} />
  );
  return (
    <YeniFormDuzeni
      acik={yeni.acik}
      form={() => <SiparisFormu kapat={yeni.kapat} />}
      liste={(
      <Kart
        baslik="Satış siparişleri"
        sag={(
          <span className="tc-sp-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={yeni.ac}>Yeni sipariş</Dugme>}
            {/* 4515: Logo durumu ve yenile tek kutu; yenile yazabilende Logo turunu da ister. "Logo'da ara" kalktı. */}
            <LogoSenkronDugmesi tur="satis-siparisi" turIster={yazabilir} tazeleniyor={siparisler.isFetching} tabloda={() => logoSekmeYaz(true)}
              yenilendi={() => { void siparisler.refetch(); void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satis-siparisi'] }); }} />
          </span>
        )}
      >
        {izgara.gorunumler}
        {!fiyatGorur && <KilitliSutunNotu ne="Birim fiyat ve tutar sütunları" yetki={YETKI_ADI.siparisFiyati} />}
        {izgara.suzgecNotu}
        {logoSekme && logoEksik !== null ? (
          <>
            <div className="tc-ayna-sekmeler">{sekmeSecici}</div>
            <LogoAynaTablosu tur="satis-siparisi" alabilir={yazabilir && fiyatGorur} />
          </>
        ) : siparisler.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(siparisler.error, 'Siparişler alınamadı')} yenile={() => { void siparisler.refetch(); }} />
        ) : (
          <Tablo
            etiket="Satış siparişleri"
            sutunlar={sutunlar}
            satirlar={izgara.satirlar}
            kip="kaydir"
            izgara={sunucuSuzgec}
            arac={{
              ...izgara.arac,
              sol: sekmeSecici,
            }}
            satirAnahtari={(s) => (s.kalemi ? `k${String(s.kalemi.id)}` : s.id)}
            altSatirlar={kalemSatirlari}
            satirTuru={(s) => (s.kalemi ? 'kalem' : undefined)}
            satirSec={(s) => { void gezin(`/siparisler/${s.id}`); }}
            mesgul={siparisler.isPending}
            bosMesaj={siparisler.isPending ? 'Yükleniyor' : izgara.suzgecli ? 'Sütun süzgecine uyan sipariş yok.' : arsivde ? 'Arşivde sipariş yok.' : suzulu ? 'Bu süzgece uyan sipariş yok.' : 'Henüz satış siparişi yok.'}
            bosEylem={siparisler.isPending ? undefined : suzulu || izgara.suzgecli
              ? <Dugme simge="x" onClick={() => { liste.suzgecleriTemizle(); aramaYaz(''); firmaYaz(null); izgara.suzgecTemizle(); }}>Süzgeci temizle</Dugme>
              : yazabilir && <Dugme simge="plus" onClick={yeni.ac}>Yeni sipariş</Dugme>}
            siralama={liste.siralama}
            siralamaDegistir={liste.siralamaDegistir}
            {...(siparisler.data
              ? { sayfalama: { sayfa: siparisler.data.sayfa, sayfaBoyu: siparisler.data.sayfaBoyu, toplam: siparisler.data.toplam, degistir: liste.sayfaDegistir, boy: izgara.sayfaBoyuSecimi } }
              : {})}
          />
        )}
      </Kart>
      )}
    />
  );
}
