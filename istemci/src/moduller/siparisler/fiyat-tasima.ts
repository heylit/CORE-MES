import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import type { KosulDegerleri } from './TeklifKosullari.tsx';

export type FiyatDegerleri = KosulDegerleri & { fiyatlar: string[] };
export interface FormTabani { teklif: TeklifAyrintiCevabi; ilk: FiyatDegerleri }
type Satir = TeklifAyrintiCevabi['satirlar'][number];

// Biri yazılınca öteki ondan hesaplanır; ayrı taşınırsa birbirini tutmayan ikili kalır.
const IKILI: readonly (keyof KosulDegerleri)[] = ['teslimGun', 'terminTarihi'];
const farkli = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
const ayniKalem = (a: Satir, b: Satir): boolean => (a.malzemeNo === null && b.malzemeNo === null ? a.tanim.trim() === b.tanim.trim() : a.malzemeNo === b.malzemeNo);
// Fiyat bu birime yazılır; birimi değişen kalemde eski fiyat başka bir tutardır.
const ayniBirim = (a: Satir, b: Satir): boolean => !farkli([a.birim, a.siparisBirimi?.ad, a.siparisBirimi?.katsayi], [b.birim, b.siparisBirimi?.ad, b.siparisBirimi?.katsayi]);

/**
 * Kayıt form açıkken yenilenince: kişinin değiştirdiği değer kalır, dokunmadığı yeni kayıttan gelir. Karşılığı kalmayan (kalemi
 * silinmiş, birimi ya da para birimi değişmiş) fiyat taşınmaz, `tasinmayan`da adıyla döner; sessizce silinmez.
 */
export function yazilaniTasi(yazilan: FiyatDegerleri, eski: FormTabani, yeni: FormTabani): { degerler: FiyatDegerleri; tasinmayan: string[] } {
  const { fiyatlar: _eskiFiyat, ...kosullar } = yazilan;
  const degisen = (Object.keys(kosullar) as (keyof KosulDegerleri)[]).filter((k) => farkli(yazilan[k], eski.ilk[k]));
  const kalan = degisen.some((k) => IKILI.includes(k)) ? [...new Set([...degisen, ...IKILI])] : degisen;
  const fiyatlar = [...yeni.ilk.fiyatlar];
  const tasinmayan: string[] = [];
  // Talep kaydedilince kalemler yeni kimlikle yazılır: önce kimlikle, yoksa aynı kart ya da aynı tanımla, sırayla eşlenir.
  const bos = new Set(yeni.teklif.satirlar.map((_, i) => i));
  const esler = eski.teklif.satirlar.map((s) => {
    const i = yeni.teklif.satirlar.findIndex((y) => y.id === s.id);
    if (i >= 0) bos.delete(i);
    return i;
  });
  eski.teklif.satirlar.forEach((s, e) => {
    let i = esler[e]!;
    if (i < 0) { i = yeni.teklif.satirlar.findIndex((y, j) => bos.has(j) && ayniKalem(s, y)); bos.delete(i); }
    const fiyat = yazilan.fiyatlar[e] ?? '';
    if (fiyat === (eski.ilk.fiyatlar[e] ?? '')) return;
    const y = yeni.teklif.satirlar[i];
    if (y !== undefined && ayniBirim(s, y) && eski.teklif.paraBirimi === yeni.teklif.paraBirimi) fiyatlar[i] = fiyat;
    else if (fiyat.trim() !== '') tasinmayan.push(`${s.tanim}: ${fiyat} ${eski.teklif.paraBirimi}`);
  });
  return { degerler: { ...yeni.ilk, ...Object.fromEntries(kalan.map((k) => [k, yazilan[k]])), fiyatlar }, tasinmayan };
}

/** Yenilenen kaydın formda yazan açıklaması; kişinin kendi kaydından sonra taşınmayan fiyat da yoksa söylenecek bir şey yoktur. */
export function yenilenmeNotu(eski: TeklifAyrintiCevabi, yeni: TeklifAyrintiCevabi, tasinmayan: readonly string[], cakisti: boolean): string | null {
  const surumlu = yeni.sonSurumNo !== null && yeni.sonSurumNo !== eski.sonSurumNo;
  const parcalar = [
    surumlu ? `Siz yazarken bu teklife sürüm ${String(yeni.sonSurumNo)} verildi. Yazdıklarınız duruyor, dokunmadığınız alanlara o sürümün değeri geldi; denetleyip verin.`
      : cakisti ? 'Siz yazarken bu teklif değiştirildi. Yazdıklarınız duruyor; denetleyip yeniden verin.' : null,
    tasinmayan.length === 0 ? null : `Kalemi, birimi ya da para birimi değiştiği için alınmayan fiyat: ${tasinmayan.join('; ')}.`,
  ].filter((x) => x !== null);
  return parcalar.length === 0 ? null : parcalar.join(' ');
}
