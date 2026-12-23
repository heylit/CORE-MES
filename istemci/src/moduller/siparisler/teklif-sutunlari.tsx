import type { ReactNode } from 'react';
import type { Teklif } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikTeklifSatiri } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LOGO_DURUM_ADI, LogoRozetHucresi, Rozet, type LogoRozetBilgisi, type Sutun } from '../../ortak/arayuz/index.ts';
import { eksikHucreMetni, eksikHucresi } from '../logo/disari.ts';
import { TEKLIF_ARSIV_NEDENI, TEKLIF_DURUMU, tarihMetni, zamanMetni } from './gorunum.ts';
import { logoCsv, logoHucresi, logoSatiri, type LogoSatiri } from './logo-satiri.tsx';

// Teklifler listesinin satırı ve sütunları. 4763: liste, tekliflerle birlikte eksiği yüzünden henüz teklif olmamış Logo tekliflerini de
// taşır; onların hücreleri logo-satiri.tsx'tedir (İstenen teslim Logo'daki termin, Açılış Logo'daki tarihtir).
export type TeklifSatiri = Extract<BirlesikTeklifSatiri, { kaynak: 'core' }> | LogoSatiri;
export const teklifSatiriYap = (x: BirlesikTeklifSatiri): TeklifSatiri => (x.kaynak === 'logo' ? logoSatiri(x) : x);
export const teklifNo = (s: TeklifSatiri): string => (s.kaynak === 'logo' ? s.no ?? s.logoNo : s.no);
export const teklifKimlikleri = (l: readonly TeklifSatiri[]): number[] => l.flatMap((s) => (s.kaynak === 'core' ? [s.id] : []));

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
        <span className="tc-sp-soluk mono tc-sp-kod">{t.no}</span>
      </span>
    ),
  },
  // 4423-D5: durum rozeti 1280'de sağdaki PDF sütununun altında kesilmesin; Teklif'ten hemen sonra (RFQ'daki gibi, 4424).
  { anahtar: 'durum', baslik: 'Durum', sirala: true, hucre: (t) => <Rozet ton={TEKLIF_DURUMU[t.durum].ton}>{TEKLIF_DURUMU[t.durum].etiket}</Rozet>, csv: (t) => TEKLIF_DURUMU[t.durum].etiket },
  { anahtar: 'firma', baslik: 'Firma', sirala: true, hucre: (t) => t.firmaAd ?? `Firma ${t.firmaId}` },
  { anahtar: 'firmaKodu', baslik: 'Firma kodu', sirala: true, kirilmaz: true, hucre: (t) => t.firmaKodu ?? '—' },
  { anahtar: 'istenen', baslik: 'İstenen teslim', sirala: true, kirilmaz: true, hucre: (t) => tarihMetni(t.istenenTarih) },
  { anahtar: 'surum', baslik: 'Son sürüm', sirala: true, kirilmaz: true, hucre: (t) => (t.sonSurumNo === null ? '—' : `Sürüm ${t.sonSurumNo}`) },
  { anahtar: 'olusturma', baslik: 'Açılış', sirala: true, kirilmaz: true, hucre: (t) => tarihMetni(t.olusturma) },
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

export function teklifSutunlariKur({ satirlar, arsivde, logo, eksigiAc, pdf }: {
  satirlar: readonly TeklifSatiri[]; arsivde: boolean; logo: { durum: (id: number) => LogoRozetBilgisi | null; hata: boolean };
  eksigiAc: (s: TeklifSatiri) => void; pdf: Sutun<TeklifSatiri> | null;
}): Sutun<TeklifSatiri>[] {
  // 3768: Firma kodu bizim firma kodumuzdur (3399 a), müşteri kodu değil. Görünen satırların hiçbirinde yoksa sütun çizilmez: kod
  // listesi tanımlı olmayan kurulumda boş sütun müşterinin kodu eksikmiş gibi okunuyordu.
  const kodlu = !arsivde && satirlar.some((t) => t.kaynak === 'core' && t.firmaKodu !== null);
  const logoSutunu: Sutun<Teklif> = {
    anahtar: 'logo', baslik: 'Logo', suzgecsiz: true, hucre: (t) => <LogoRozetHucresi bilgi={logo.durum(t.id)} hata={logo.hata} />,
    csv: (t) => { const d = logo.durum(t.id); return d === null ? '' : LOGO_DURUM_ADI[d.durum]; },
  };
  const birlesik = (x: Sutun<Teklif>): Sutun<TeklifSatiri> => {
    const { csv, siraDegeri: _sunucudaSiralanir, ...oteki } = x;
    const logoda = LOGO_SUTUNU[x.anahtar] ?? x.anahtar;
    return {
      ...oteki,
      suzgecMetni: undefined,
      // Logo teklifinde teslim tarihi izlenmez: siparişteki "Termin yok" eksiği burada yazılmaz, boş tarih tekliflerdeki gibidir.
      hucre: (s): ReactNode => (s.kaynak !== 'logo' ? x.hucre(s) : x.anahtar === 'istenen' ? tarihMetni(s.termin) : logoHucresi(logoda, s)),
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
    hucre: (s) => eksikHucresi({ no: teklifNo(s), eksik: s.eksik, bekleyen: s.kaynak === 'logo' ? s : null, ac: () => { eksigiAc(s); } }),
  };
  const temel = SUTUNLAR.filter((x) => kodlu || x.anahtar !== 'firmaKodu').map(birlesik);
  return [...temel.slice(0, 2), eksik, ...temel.slice(2), birlesik(logoSutunu), ...(arsivde ? [birlesik(ARSIV_SUTUNU)] : []), ...(pdf === null ? [] : [pdf])];
}
