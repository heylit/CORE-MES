import type { ReactNode } from 'react';
import type { BirlesikTeklifSatiri, TeklifListeKalemi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LogoRozetHucresi, LogodanIsareti, Rozet, kayitIziSutunu, kaynakSutunu, onaylayanSutunu, type LogoRozetBilgisi, type Sutun, logoRozetAdi } from '../../ortak/arayuz/index.ts';
import { eksikHucreMetni, eksikHucresi } from '../logo/disari.ts';
import { TEKLIF_ARSIV_NEDENI, TEKLIF_DURUMU, miktarMetni, paraMetni, tarihMetni, zamanMetni } from './gorunum.ts';
import { kalemSayisiHucresi, projeAdi, projeHucresi } from './liste-hucreleri.tsx';
import { logoCsv, logoHucresi, logoKalemSatirlari, logoSatiri, type LogoSatiri } from './logo-satiri.tsx';

// Teklifler listesinin satırı ve sütunları. 4763: liste, tekliflerle birlikte eksiği yüzünden henüz teklif olmamış Logo tekliflerini de
// taşır; onların hücreleri logo-satiri.tsx'tedir (İstenen teslim Logo'daki termin, Açılış Logo'daki tarihtir).
// 5045: kalem satırı teklifin alanlarını taşır (satıra basınca teklif açılır); hücreler `kalemi` varken yalnız kalemin değerini yazar.
type Teklif = Extract<BirlesikTeklifSatiri, { kaynak: 'core' }> & { kalemi?: TeklifListeKalemi };
export type TeklifSatiri = Teklif | LogoSatiri;
export const teklifSatiriYap = (x: BirlesikTeklifSatiri): TeklifSatiri => (x.kaynak === 'logo' ? logoSatiri(x) : x);
export const teklifNo = (s: TeklifSatiri): string => (s.kaynak === 'logo' ? s.no ?? s.logoNo : s.no);
export const teklifKimlikleri = (l: readonly TeklifSatiri[]): number[] => l.flatMap((s) => (s.kaynak === 'core' ? [s.id] : []));
export const teklifKalemSatiriMi = (s: TeklifSatiri): boolean => (s.kaynak === 'logo' ? s.logoKalemi !== undefined : s.kalemi !== undefined);
export const teklifSatirAnahtari = (s: TeklifSatiri): string | number => (s.kaynak === 'logo'
  ? (s.logoKalemi === undefined ? s.id : `l${String(s.logoKayitNo)}-${String(s.logoKalemi.sira)}`) : s.kalemi ? `k${String(s.kalemi.id)}` : s.id);
// Tek kalemli satır zaten kalemin kendisidir; açılacak alt satır yoktur.
export const teklifKalemSatirlari = (s: TeklifSatiri): TeklifSatiri[] | null => (s.kaynak === 'logo' ? logoKalemSatirlari(s)
  : s.kalemi || (s.kalemler?.length ?? 0) <= 1 ? null : (s.kalemler ?? []).map((k): Teklif => ({ ...s, kalemi: k })));

// Kartı bağlanmamış kalemi tanımı anlatır.
const kalemAdi = (k: TeklifListeKalemi): string => (k.malzemeKodu === null ? k.tanim : [k.malzemeKodu, k.malzemeAdi].filter(Boolean).join(' · '));
const kalemMiktari = (k: TeklifListeKalemi): string => (k.siparisBirimi === null
  ? `${miktarMetni(k.miktar)}${k.birim ? ` ${k.birim}` : ''}` : `${miktarMetni(k.siparisBirimi.miktar)} ${k.siparisBirimi.ad}`);
const tek = (t: Teklif): TeklifListeKalemi | null => (t.kalemler?.length === 1 ? t.kalemler[0] ?? null : null);
const KALEM_HUCRESI: Readonly<Record<string, (k: TeklifListeKalemi, t: Teklif) => ReactNode>> = {
  no: (k) => <span className="tc-sp-soluk">{`${String(k.sira)}. kalem`}</span>,
  kalem: kalemAdi,
  miktar: kalemMiktari,
  proje: (k, t) => (k.proje ? projeHucresi(k.proje, [], [t.baslik]) : null),
};

const LOGO_SUTUNU: Readonly<Record<string, string>> = { istenen: 'termin', olusturma: 'siparisTarihi' };

const SUTUNLAR: Sutun<Teklif>[] = [
  {
    anahtar: 'no',
    baslik: 'Teklif',
    sirala: true,
    sabit: 'sol',
    csv: (t) => `${t.no} · ${t.baslik}`,
    hucre: (t) => (
      <span className="tc-sp-ad">
        <strong className="tc-sp-uzun">{t.baslik}</strong>
        <span className="tc-sp-soluk mono tc-sp-kod">{t.no}{t.logodanAlindi === true && <span className="tc-kaynak-dar"><LogodanIsareti /></span>}</span>
      </span>
    ),
  },
  // 4423-D5: durum rozeti 1280'de sağdaki PDF sütununun altında kesilmesin; Teklif'ten hemen sonra (RFQ'daki gibi, 4424).
  { anahtar: 'durum', baslik: 'Durum', sirala: true, hucre: (t) => <Rozet ton={TEKLIF_DURUMU[t.durum].ton}>{TEKLIF_DURUMU[t.durum].etiket}</Rozet>, csv: (t) => TEKLIF_DURUMU[t.durum].etiket },
  { anahtar: 'firma', baslik: 'Firma', sirala: true, hucre: (t) => t.firmaAd ?? `Firma ${t.firmaId}` },
  { anahtar: 'firmaKodu', baslik: 'Firma kodu', sirala: true, kirilmaz: true, hucre: (t) => t.firmaKodu ?? '—' },
  { anahtar: 'proje', baslik: 'Proje', sirala: true, kartta: true, hucre: (t) => projeHucresi(t.proje, t.kalemler, [t.baslik]), csv: (t) => projeAdi(t.proje) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (t) => { const k = tek(t); return k === null ? null : kalemMiktari(k); } },
  {
    anahtar: 'tutar', baslik: 'Tutar (KDV hariç)', sirala: true, hizala: 'sag', kirilmaz: true,
    // Tutar kabul edilen sürümündür; daha yeni sürüm varsa Son sürüm sütunuyla karışmasın diye numarası yazılır.
    hucre: (t) => (t.tutar == null ? null : t.tutarSurumNo == null || t.tutarSurumNo === t.sonSurumNo ? paraMetni(t.tutar, t.paraBirimi)
      : <span className="tc-sp-ad"><span>{paraMetni(t.tutar, t.paraBirimi)}</span><span className="tc-sp-soluk">{`Sürüm ${String(t.tutarSurumNo)}`}</span></span>),
    csv: (t) => (t.tutar == null ? '' : paraMetni(t.tutar, t.paraBirimi)),
  },
  { anahtar: 'istenen', baslik: 'İstenen teslim', sirala: true, kirilmaz: true, hucre: (t) => tarihMetni(t.istenenTarih) },
  { anahtar: 'surum', baslik: 'Son sürüm', sirala: true, kirilmaz: true, hucre: (t) => (t.sonSurumNo === null ? '—' : `Sürüm ${t.sonSurumNo}`) },
  { anahtar: 'olusturma', baslik: 'Açılış', sirala: true, kirilmaz: true, hucre: (t) => tarihMetni(t.olusturma) },
  { anahtar: 'siparis', baslik: 'Sipariş', sirala: true, kirilmaz: true, bossaGizle: true, hucre: (t) => t.siparisNo ?? null },
  { anahtar: 'musteriSiparisNo', baslik: 'Müşteri sipariş no', sirala: true, kirilmaz: true, bossaGizle: true, hucre: (t) => t.musteriSiparisNo ?? null },
  { anahtar: 'musteriRfqNo', baslik: 'Müşteri talep no', sirala: true, kirilmaz: true, bossaGizle: true, hucre: (t) => t.musteriRfqNo ?? null },
];

// 3275 a: 1280'de tablo sığsın diye neden ve arşivleyen tek sütunda; arşiv sekmesinde firma kodu düşer.
const ARSIV_SUTUNU: Sutun<Teklif> = {
  anahtar: 'arsiv',
  baslik: 'Arşiv',
  hucre: (t) => (t.arsiv === null ? '—' : (
    <span className="tc-sp-ad">
      <span>{TEKLIF_ARSIV_NEDENI[t.arsiv.neden]}</span>
      <span className="tc-sp-soluk">{`${t.arsiv.kisi ?? '—'} · ${zamanMetni(t.arsiv.an)}`}</span>
    </span>
  )),
  csv: (t) => (t.arsiv === null ? '' : `${TEKLIF_ARSIV_NEDENI[t.arsiv.neden]} · ${t.arsiv.kisi ?? '—'} · ${zamanMetni(t.arsiv.an)}`),
};

const IZ_SUTUNU: Sutun<Teklif> = { ...kayitIziSutunu<Teklif>((t) => t.iz), sirala: true };
// Onay yalnız eşiği aşan iskonto ve terminde istenir, çoğu teklifte boştur: sütun seçimden açılır.
const ONAYLAYAN: Sutun<Teklif> = { ...onaylayanSutunu<Teklif>((t) => t.onaylar), sirala: true, ilkGizli: true };

export function teklifSutunlariKur({ satirlar, ara, fiyatGorur, arsivde, logo, eksigiAc, pdf }: {
  satirlar: readonly TeklifSatiri[]; ara: string; fiyatGorur: boolean; arsivde: boolean; logo: { durum: (id: number) => LogoRozetBilgisi | null; hata: boolean };
  eksigiAc: (s: TeklifSatiri) => void; pdf: Sutun<TeklifSatiri> | null;
}): Sutun<TeklifSatiri>[] {
  // 3768: Firma kodu bizim firma kodumuzdur (3399 a), müşteri kodu değil. Görünen satırların hiçbirinde yoksa sütun çizilmez: kod
  // listesi tanımlı olmayan kurulumda boş sütun müşterinin kodu eksikmiş gibi okunuyordu.
  const kodlu = !arsivde && satirlar.some((t) => t.kaynak === 'core' && t.firmaKodu !== null);
  const logoSutunu: Sutun<Teklif> = {
    anahtar: 'logo', baslik: 'Logo', suzgecsiz: true, hucre: (t) => <LogoRozetHucresi bilgi={logo.durum(t.id)} hata={logo.hata} />,
    csv: (t) => { const d = logo.durum(t.id); return d === null ? '' : logoRozetAdi(d); },
  };
  const birlesik = (x: Sutun<Teklif>): Sutun<TeklifSatiri> => {
    const { csv, siraDegeri: _sunucudaSiralanir, ...oteki } = x;
    const logoda = LOGO_SUTUNU[x.anahtar] ?? x.anahtar;
    return {
      ...oteki,
      suzgecMetni: undefined,
      // Logo teklifinde teslim tarihi izlenmez: siparişteki "Termin yok" eksiği burada yazılmaz, boş tarih tekliflerdeki gibidir.
      hucre: (s): ReactNode => {
        if (s.kaynak !== 'logo') return s.kalemi ? (KALEM_HUCRESI[x.anahtar]?.(s.kalemi, s) ?? null) : x.hucre(s);
        if (x.anahtar === 'istenen') return s.logoKalemi === undefined ? tarihMetni(s.termin) : null;
        // Logo'da sipariş bağı yoktur; "Müşteri sipariş no" boşken sütun yalnız Logo satırı yüzünden çizilmesin.
        return x.anahtar === 'musteriSiparisNo' && s.logoKalemi === undefined ? s.musteriSiparisNo : logoHucresi(logoda, s, ara);
      },
      csv: (s) => {
        if (s.kaynak === 'logo') return logoCsv(logoda, s);
        if (typeof csv === 'function') return csv(s);
        const h = x.hucre(s);
        return typeof h === 'string' || typeof h === 'number' ? h : '';
      },
    };
  };
  // Eksik, durumun yanındadır; gösterilecek eksik yoksa sütun çizilmez.
  const eksik: Sutun<TeklifSatiri> = {
    anahtar: 'eksik', baslik: 'Eksik', bossaGizle: true, kirilmaz: true,
    csv: (s) => (s.kaynak === 'logo' ? logoCsv('eksik', s) : eksikHucreMetni(s.eksik) ?? ''),
    hucre: (s) => (s.kaynak === 'core' && s.kalemi ? null : s.kaynak === 'logo' && s.logoKalemi ? logoHucresi('eksik', s, ara) : eksikHucresi({ no: teklifNo(s), eksik: s.eksik, bekleyen: s.kaynak === 'logo' ? s : null, ac: () => { eksigiAc(s); } })),
  };
  const kalem: Sutun<Teklif> = {
    anahtar: 'kalem', baslik: 'Kalem', kes: true,
    hucre: (t) => { const k = tek(t); return k !== null ? kalemAdi(k) : kalemSayisiHucresi(ara, (t.kalemler ?? []).map((x) => ({ ad: kalemAdi(x), aranan: [[x.malzemeKodu, x.malzemeAdi], [x.tanim]], proje: x.proje }))); },
    csv: (t) => { const k = tek(t); return k !== null ? kalemAdi(k) : (t.kalemler?.length ?? 0) === 0 ? '' : `${String(t.kalemler?.length)} kalem`; },
  };
  const temel = SUTUNLAR.flatMap((x) => (x.anahtar === 'miktar' ? [kalem, x] : [x]))
    .filter((x) => (kodlu || x.anahtar !== 'firmaKodu') && (fiyatGorur || x.anahtar !== 'tutar')).map(birlesik);
  const kaynak = { ...kaynakSutunu<TeklifSatiri>((s) => (teklifKalemSatiriMi(s) ? null : s.kaynak === 'logo' || s.logodanAlindi === true ? 'logo' : 'core')), sirala: true };
  return [...temel.slice(0, 1), kaynak, ...temel.slice(1, 2), eksik, ...temel.slice(2), birlesik(logoSutunu), ...(arsivde ? [birlesik(ARSIV_SUTUNU)] : []), birlesik(IZ_SUTUNU), birlesik(ONAYLAYAN), ...(pdf === null ? [] : [pdf])];
}
