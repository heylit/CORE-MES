import type { LogoSiparisFarki } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LOGO_SATIS_ONERI } from './kurallar.ts';
import { belgeGosterimi } from '../logodan-alma-kurallari.ts';
import { LOGO_SATIR_MALZEME, LOGO_SIPARIS_ONERI, satinAlmaGosterimi, type SatinAlmaIcerigi } from '../logodan-satin-alma-kurallari.ts';
import type { SatisSiparisiIcerigi } from '../satis-siparisi-sozlesmesi.ts';

// 4763 S5 (saf): sipariş olmuş Logo belgesinin Logo'da sonradan değişen yerleri. Siparişe geçmiş satır değiştirilmez, yalnız fark yazılır.
export interface FarkSatiri { ref: number; kod: string | null; miktar: string | null; fiyat: string | null; termin: string | null; iptal: boolean; malzeme: boolean }
// terminBilinir: terminler okunamadıysa false; okunamayan tarih "kalktı" sayılmaz. oneri: belge Logo'da öneri durumunda.
export interface FarkBelgesi { paraBirimi: string | null; cariKodu: string | null; iptal: boolean; oneri: boolean; terminBilinir: boolean; satirlar: readonly FarkSatiri[] }

// Sipariş tarihinden önceki termin hatalıdır, siparişe boş yazılmıştır; burada da yok sayılır.
const gecerliTermin = (termin: string | null, tarih: string | null): string | null => (termin !== null && (tarih === null || termin >= tarih) ? termin : null);

export function satisFarkBelgesi(i: SatisSiparisiIcerigi): FarkBelgesi {
  const g = belgeGosterimi(i);
  return {
    paraBirimi: g.paraBirimi, cariKodu: i.cariKodu, iptal: i.iptal, oneri: i.durum === LOGO_SATIS_ONERI, terminBilinir: true,
    satirlar: i.satirlar.map((r, n) => ({
      ref: r.logoKayitNo, kod: r.kod, miktar: r.miktar, fiyat: g.satirlar[n]?.birimFiyat ?? null, termin: gecerliTermin(r.termin, i.tarih), iptal: r.iptal, malzeme: !r.hizmet,
    })),
  };
}
export function satinAlmaFarkBelgesi(i: SatinAlmaIcerigi, terminler: Readonly<Record<string, string | null>> | null): FarkBelgesi {
  const g = satinAlmaGosterimi(i, terminler);
  return {
    terminBilinir: terminler !== null, paraBirimi: g.paraBirimi, cariKodu: i.cariKodu, iptal: i.iptal, oneri: i.durum === LOGO_SIPARIS_ONERI,
    satirlar: i.satirlar.map((r, n) => ({
      ref: r.logoKayitNo, kod: r.kod, miktar: r.miktar, fiyat: g.satirlar[n]?.birimFiyat ?? null, termin: gecerliTermin(terminler?.[String(r.logoKayitNo)] ?? null, i.tarih),
      iptal: false, malzeme: i.satirTurleri[n] === LOGO_SATIR_MALZEME,
    })),
  };
}

const ayniSayi = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : Number(a) === Number(b));
const ayniMetin = (a: string | null, b: string | null): boolean => (a ?? '').trim() === (b ?? '').trim();

// Farklar siparişe alındığı andaki değerden sayılır: önceki farkın eski değeri korunur, Logo eski değere dönerse fark kalkar. sipariste:
// siparişte olan Logo satırları; ötekilerin değişmesi yeniden değerlendirmede işlenir. yeniSatirYazilir: siparişin eksiği yokken Logo'ya
// eklenen satır fark olur (eksiği olan siparişte yeni satır da eksik satır gibi tamamlanır).
export function farklariBul(
  onceki: readonly LogoSiparisFarki[], eski: FarkBelgesi, yeni: FarkBelgesi,
  a: { sipariste: ReadonlySet<number>; yeniSatirYazilir: boolean },
): LogoSiparisFarki[] {
  const oncekisi = (ref: number | null, alan: LogoSiparisFarki['alan']) => onceki.find((f) => f.ref === ref && f.alan === alan);
  const sonuc: LogoSiparisFarki[] = [];
  const karsilastir = (
    ref: number | null, kod: string | null, alan: LogoSiparisFarki['alan'], e: string | null, y: string | null, ayni: (a: string | null, b: string | null) => boolean,
  ): void => {
    const ilk = oncekisi(ref, alan);
    const temel = ilk === undefined ? e : ilk.eski;
    if (!ayni(temel, y)) sonuc.push({ ref, kod, alan, eski: temel, yeni: y });
  };
  if (yeni.oneri && (!eski.oneri || oncekisi(null, 'durum') !== undefined)) sonuc.push({ ref: null, kod: null, alan: 'durum', eski: null, yeni: 'oneri' });
  karsilastir(null, null, 'firma', eski.cariKodu, yeni.cariKodu, ayniMetin);
  karsilastir(null, null, 'para', eski.paraBirimi, yeni.paraBirimi, ayniMetin);
  const eskiler = new Map(eski.satirlar.map((r) => [r.ref, r]));
  const yeniler = new Map(yeni.satirlar.map((r) => [r.ref, r]));
  for (const ref of a.sipariste) {
    const e = eskiler.get(ref);
    const y = yeniler.get(ref);
    const yazili = oncekisi(ref, 'satir');
    if (y === undefined || y.iptal) {
      // Kişinin gördüğü silinme ya da iptal yeniden yazılmaz: eski içerikte de satır yok ya da iptaldir.
      if (yazili !== undefined || (e !== undefined && !e.iptal)) {
        sonuc.push({ ref, kod: e?.kod ?? y?.kod ?? yazili?.kod ?? null, alan: 'satir', eski: null, yeni: y === undefined ? 'silindi' : 'iptal' });
      }
      continue;
    }
    if (e === undefined) continue;
    karsilastir(ref, y.kod, 'malzeme', e.kod, y.kod, ayniMetin);
    karsilastir(ref, y.kod, 'miktar', e.miktar, y.miktar, ayniSayi);
    karsilastir(ref, y.kod, 'fiyat', e.fiyat, y.fiyat, ayniSayi);
    if (eski.terminBilinir && yeni.terminBilinir) karsilastir(ref, y.kod, 'termin', e.termin, y.termin, ayniMetin);
    else { const f = oncekisi(ref, 'termin'); if (f !== undefined) sonuc.push(f); }
  }
  for (const y of yeni.satirlar) {
    if (y.iptal || !y.malzeme || a.sipariste.has(y.ref)) continue;
    const zatenYazili = oncekisi(y.ref, 'satir')?.yeni === 'eklendi';
    if (zatenYazili || (a.yeniSatirYazilir && !eskiler.has(y.ref))) sonuc.push({ ref: y.ref, kod: y.kod, alan: 'satir', eski: null, yeni: 'eklendi' });
  }
  return sonuc;
}

// CORE'da boş kalmış termin Logo'dan doldurulduysa farkı kalmaz.
export const terminiDolanlariDus = (farklar: readonly LogoSiparisFarki[], dolan: ReadonlySet<number>): LogoSiparisFarki[] =>
  farklar.filter((f) => !(f.alan === 'termin' && f.eski === null && f.ref !== null && dolan.has(f.ref)));

export const LOGO_IPTAL_ILETILERI = {
  iptal: 'Logo\'da iptal edildi.',
  silindi: 'Logo\'da silindi.',
  kaldi: (olay: string, engel: string) => `${olay} CORE siparişi iptal edilmedi: ${engel}`,
} as const;
