import { z } from 'zod';

// numeric sütunu metin taşınır: number'a çevrilen değer 15-17 basamaktan sonrasını yitirir.
// Biçim PostgreSQL'in sonlu numeric çıktısıdır. NaN ve Infinity de geçerli numeric değeridir ama
// burada reddedilir: ölçü ve tutar olarak anlamları yoktur, sessizce geçmek yerine cevap düşer.
const ONDALIK = /^-?\d+(\.\d+)?$/;

export const ondalikMetinSemasi = z.string().regex(ONDALIK, 'Ondalık sayı bekleniyor (örnek: 12.50)');

export type OndalikMetin = z.output<typeof ondalikMetinSemasi>;

// Ondalık değer metin olarak 10^basamak ölçekli tamsayıya çevrilir; kayan noktaya hiç uğramaz. Fazla basamak yarım
// sıfırdan uzağa yuvarlanır (PostgreSQL round(numeric) ile aynı: 1.005 -> 1.01, -1.235 -> -1.24). Önce kayan noktaya
// çevirip yuvarlamak çift yuvarlama yapar ('1.0049999' 1.01 olur). number verilirse JavaScript'in en kısa ondalık
// yazımı esas alınır (0.1 + 0.2 -> '0.30000000000000004'); üslü yazım açılır. Sayı olmayan değer sessizce sıfır
// sayılmaz, RangeError atar.
const SAYI_METNI = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,4}))?$/;

export function olcekle(deger: string | number, basamak: number): bigint {
  if (!Number.isInteger(basamak) || basamak < 0) throw new RangeError(`Geçersiz basamak sayısı: ${basamak}`);
  if (typeof deger === 'number' && !Number.isFinite(deger)) throw new RangeError(`Sonlu sayı bekleniyor: ${deger}`);
  const metin = typeof deger === 'number' ? String(deger) : deger.trim();
  const m = SAYI_METNI.exec(metin);
  const [, isaret = '', tam = '', kesir = '', us = '0'] = m ?? [];
  if (m === null || (tam === '' && kesir === '')) throw new RangeError(`Ondalık sayı bekleniyor: ${JSON.stringify(metin)}`);
  let rakamlar = tam + kesir;
  let nokta = tam.length + Number(us);
  if (nokta < 0) { rakamlar = '0'.repeat(-nokta) + rakamlar; nokta = 0; }
  if (nokta > rakamlar.length) rakamlar = rakamlar.padEnd(nokta, '0');
  const kalan = rakamlar.slice(nokta).padEnd(basamak + 1, '0');
  const mutlak = BigInt(rakamlar.slice(0, nokta) + kalan.slice(0, basamak) || '0') + ((kalan[basamak] ?? '0') >= '5' ? 1n : 0n);
  return isaret === '-' ? -mutlak : mutlak;
}

// Ölçekli tamsayıyı basamak sayısı kadar kesirli metne çevirir (sondaki sıfırlar kalır: 100n, 2 -> '1.00').
export function olcekliMetin(olcekli: bigint, basamak: number): string {
  if (!Number.isInteger(basamak) || basamak < 0) throw new RangeError(`Geçersiz basamak sayısı: ${basamak}`);
  const isaret = olcekli < 0n ? '-' : '';
  const rakamlar = (olcekli < 0n ? -olcekli : olcekli).toString().padStart(basamak + 1, '0');
  return basamak === 0 ? isaret + rakamlar : `${isaret}${rakamlar.slice(0, -basamak)}.${rakamlar.slice(-basamak)}`;
}

// Tek yuvarlama işlevi: ondalık değeri basamak sayısına PostgreSQL round(numeric) ile aynı yuvarlar, metin döner.
export const yuvarla = (deger: string | number, basamak: number): string => olcekliMetin(olcekle(deger, basamak), basamak);
