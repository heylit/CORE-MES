import { KALITE_DURUM_KODLARI } from '#paylasilan/etiket-kodu.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { FormKaydi } from '../tipler.ts';
import { alanAnahtari, dslCoz, SONUC_ALANI } from './dsl.ts';

// Eski ürün durum etiketi: formdaki seçim stoktaki durum değildir; görüntü onu "Formda yazılan" diye anar, içeriği değişmez.
const ESKI_DURUM_ETIKETI = 'KF-19';
export const eskiDurumEtiketiMi = (r: { kod?: unknown }): boolean => typeof r.kod === 'string' && r.kod.trim() === ESKI_DURUM_ETIKETI;

// Kaydın alanları formdaki sırayla; boş alanın değeri ''. Tasarım metni olmayan eski kayıtta alan adı cevabın anahtarıdır.
function alanlar(r: Partial<FormKaydi>): { etiket: string; deger: string }[] {
  const ciftler: [string, unknown][] = typeof r.dsl === 'string' && r.dsl
    ? dslCoz(r.dsl).flatMap((b, si) => b.alanlar.map((a, ai): [string, unknown] => [a.etiket, r.veri?.[alanAnahtari(si, ai)]]))
    : Object.entries((r.cevaplar ?? {}) as Record<string, unknown>);
  return ciftler.map(([etiket, v]) => ({ etiket, deger: typeof v === 'string' ? v.trim() : '' }));
}

// Tasarım metni olan kayıtta `sonuc` alandan türetilir (boş Durum "Tamamlandı" olur), yazılmış sayılmaz; metinsiz eski kayıtta seçimin kendisidir.
export function formdaYazilan(r: Partial<FormKaydi>): string | null {
  const alan = alanlar(r).find((a) => a.deger !== '' && SONUC_ALANI.test(a.etiket));
  if (alan) return alan.deger;
  return !r.dsl && typeof r.sonuc === 'string' && r.sonuc.trim() !== '' ? r.sonuc.trim() : null;
}

// "Lot no", "Lot / seri no", "Parti / lot no": lotun numarası. Lotun miktarı ya da tarihi, tedarikçinin ya da müşterinin lotu stoktaki lot değildir.
const LOT_ADI = /(^|[\s/(])lot([\s/)*:._-]|no|numara|$)/;
const LOT_NO_DEGIL = /miktar|adet|adedi|büyüklü|boyut|sayısı|tarih|durum|kontrol|tedarikçi|müşteri/;
const lotAlaniMi = (etiket: string): boolean => {
  const e = etiket.toLocaleLowerCase('tr');
  return LOT_ADI.test(e) && !LOT_NO_DEGIL.test(e);
};
export const formdakiLot = (r: Partial<FormKaydi>): string | null => alanlar(r).find((a) => a.deger !== '' && lotAlaniMi(a.etiket))?.deger ?? null;
export const lotAlaniVar = (r: Partial<FormKaydi>): boolean => alanlar(r).some((a) => lotAlaniMi(a.etiket));

export interface DurumToplami { durum: KaliteDurumu | null; miktar: string }

const DURUM_SIRASI = Object.keys(KALITE_DURUM_KODLARI) as KaliteDurumu[];
// Stok miktarı üç basamaklıdır; toplama binde birin tamsayısıyla yapılır, kesir kaymaz.
const binde = (m: string): number => Math.round(Number(m) * 1000);
// Lotun satırları kalite durumuna göre toplanır; eksi satır düşülür, toplamı sıfır olan durum yazılmaz. Durumu gelmeyen satır serbest sayılmaz.
export function durumaGoreTopla(satirlar: readonly { kaliteDurumu?: KaliteDurumu | undefined; miktar: string }[]): DurumToplami[] {
  return [...DURUM_SIRASI, null].flatMap((durum) => {
    const toplam = satirlar.filter((s) => (s.kaliteDurumu ?? null) === durum).reduce((t, s) => t + binde(s.miktar), 0);
    return toplam === 0 ? [] : [{ durum, miktar: (toplam / 1000).toFixed(3) }];
  });
}

// Basılan etiketteki yazım: SERBEST, KARAR BEKLİYOR, ŞARTLI KABUL, RED.
export const durumAdi = (d: KaliteDurumu | null): string => (d === null ? 'DURUMU OKUNAMADI' : KALITE_DURUM_KODLARI[d].ad.toLocaleUpperCase('tr'));
