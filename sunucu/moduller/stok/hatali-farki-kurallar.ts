import type { KaliteKarariLotu } from './sorgular/uretim-lotu/sorgular.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

// 5395: hatalı lota ayrılan pay ile lotta duran pay arasındaki fark. Çıkıştan sonra sayımla geri gelen parça önce çıkışı kapatır: parça
// eldeyse çıkış yanlıştır. sayim: artı fazla, eksi eksik.
export function payFarkiBol(p: { beklenen: bigint; duran: bigint; cikis: bigint }): { sayim: bigint; cikis: bigint } {
  const sayim = p.duran - p.beklenen + p.cikis;
  const kapanan = sayim <= 0n ? 0n : sayim < p.cikis ? sayim : p.cikis;
  return { sayim: sayim - kapanan, cikis: p.cikis - kapanan };
}

// Aynı sayımda üst lota ters yönde yazılan fark. kullanilan: başka hatalı lotun kararı bu harekete karşılık saydığı miktar.
export interface SayimKarsiligi {
  hataliHareketId: number; hataliMiktar: bigint; hareketId: number; malzemeId: number; statuId: number | null; konumId: number; kalite: KaliteDurumu; miktar: bigint; kullanilan: bigint;
}
export function karsilikPayi(aranan: bigint, adaylar: readonly SayimKarsiligi[]): { aday: SayimKarsiligi; miktar: bigint }[] {
  const satirda = new Map<number, bigint>();
  const pay: { aday: SayimKarsiligi; miktar: bigint }[] = [];
  let kalan = aranan;
  for (const a of adaylar) {
    const satirdaKalan = satirda.get(a.hataliHareketId) ?? a.hataliMiktar;
    const miktar = [kalan, satirdaKalan, a.miktar - a.kullanilan].reduce((en, x) => (x < en ? x : en));
    if (miktar <= 0n) continue;
    pay.push({ aday: a, miktar });
    satirda.set(a.hataliHareketId, satirdaKalan - miktar);
    kalan -= miktar;
  }
  return pay;
}

// Karşılığı sayılan hareketin kimliği taşımanın açıklamasındadır; ikinci karar kullanılan miktarı oradan okur.
export const KARSILIK_ONEKI = 'Sayım karşılığı #';
export const karsilikAciklamasi = (hareketId: number, lotNo: string): string => `${KARSILIK_ONEKI}${String(hareketId)} kalite kararıyla düzeltildi · ${lotNo}`;
export const SAYIM_FARKI_ONEKI = 'Sayım farkı kalite kararıyla düzeltildi';
export const sayimFarkiAciklamasi = (lotNo: string): string => `${SAYIM_FARKI_ONEKI} · ${lotNo}`;
export const cikisAciklamasi = (lotNo: string): string => `Karardan önceki çıkış hurdayla birleştirildi · ${lotNo}`;

export const SAYIM_KARARLA_DUZELDI = 'Bu fark kalite kararıyla düzeltildi; geri alınmaz. Sayım yanlışsa gözü yeniden sayın.';
export const CIKIS_KARARDAN_ONCE = 'Bu çıkıştan sonra parçanın kalite kararı verildi; çıkış geri alınmaz.';

// Pay adedi tam bölüyorsa adet, bölmüyorsa malzemenin kendi miktarı yazılır.
export function payMetni(miktar: bigint, p: { beklenen: bigint; adet: number; birim: string | null }): string {
  const adet = p.beklenen > 0n && (miktar * BigInt(p.adet)) % p.beklenen === 0n ? (miktar * BigInt(p.adet)) / p.beklenen : null;
  if (adet !== null) return `${String(adet)} adet`;
  const metin = `${String(miktar / 1000n)}${miktar % 1000n === 0n ? '' : `,${String(miktar % 1000n).padStart(3, '0').replace(/0+$/, '')}`}`;
  return p.birim === null ? metin : `${metin} ${p.birim}`;
}
export const cikisEngeli = (lotNo: string, pay: string, tarih: string): string =>
  `${lotNo} parçasından ${pay} ${tarih} tarihinde stoktan çıkarılmış. Stok Merkezi, Hareketler'den o çıkışı geri alın, sonra yeniden karar verin. Çıkış geri alınamıyorsa karar hurda olmalı.`;
export const eksikDuzeldi = (lotNo: string, pay: string): string => `${lotNo} sayımda ${pay} eksik yazılmıştı; karar stokta düzeltti.`;
export const fazlaDuzeldi = (lotNo: string, pay: string): string => `${lotNo} sayımda ${pay} fazla yazılmıştı; karar stokta düzeltti.`;
export const karsilikIlerledi = (lotNo: string, ustNo: string, pay: string): string =>
  `${lotNo} parçasının ${pay} kadarı sayımda ${ustNo} lotuna yazılmış ve ilerlemiş; stokta ayrıca aranmadı.`;
export const cikisBirlesti = (pay: string, karar: KaliteKarariLotu): string =>
  (karar === 'hurda' ? `${pay} karardan önce stoktan çıkarılmıştı; hurdayla birleştirildi.` : `${pay} karardan önce stoktan çıkarılmış; stok değişmedi.`);
