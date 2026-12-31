import type { KmEtkilenenSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { KAPALI } from '../sabitler.ts';
import type { Ncr } from '../tipler.ts';

// Uygunsuzluk (NCR) ekranının saf kuralları; uygulamadaki karşılığı adıyla yazılı.

type NcrAlanlari = Partial<Ncr>;

const MIKTAR = /^\d{1,11}(\.\d{1,3})?$/;

// Etkilenen miktar stok miktarıdır. Eski kayıtta duran okunamayan miktar yalnız kendisi ya da stoğun arandığı bir alan değişince sorulur;
// kapanışı ve not düzeltmesini durdurmaz (sunucu da aynı kuralı koşar).
export function etkilenenMiktarHatasi(d: NcrAlanlari, onceki: NcrAlanlari | null): string | undefined {
  const metin = (v: unknown): string => String(v ?? '').trim();
  const miktar = metin(d.miktar).replace(',', '.');
  if (miktar === '' || MIKTAR.test(miktar)) return undefined;
  const degisen = (k: 'miktar' | 'lot' | 'emir' | 'parcaNo'): boolean => onceki === null || metin(d[k]) !== metin(onceki[k]);
  const aranir = d.durum !== KAPALI && (metin(d.lot) !== '' || metin(d.emir) !== '') && (degisen('lot') || degisen('emir') || degisen('parcaNo'));
  return degisen('miktar') || aranir ? 'Miktar 0 ya da daha büyük olmalı, en çok üç ondalıkla yazılır.' : undefined;
}

// Tespit yerine göre adet; müşteride ya da sahada bulunan kötü tonla.
export function tespitYerleri(liste: readonly NcrAlanlari[]): { etiket: string; deger: number; ton?: 'hata' }[] {
  const sayi = new Map<string, number>();
  for (const n of liste) { const k = n.kaynak || '—'; sayi.set(k, (sayi.get(k) ?? 0) + 1); }
  return [...sayi.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (/Müşteri/.test(k) ? { etiket: k, deger: v, ton: 'hata' as const } : { etiket: k, deger: v }));
}

// DÖF açarken öndeğerler (capaFromNcr).
export const dofOnDegerleri = (n: Ncr) => ({ ncrRef: n._id, baslik: `${n.parcaNo ?? ''}: ${n.hataTipi ?? ''}`, sorumlu: n.sorumlu ?? '' });

// Serbest bırakılan miktar red miktarını geçmez, en çok üç ondalıktır. Sıfır da adettir: kayıt kapanır, lot kırmızı kalır (5383).
export function serbestMiktarHatasi(girilen: string, red: number | string): string | null {
  const v = girilen.trim().replace(',', '.');
  if (!MIKTAR.test(v) || Number(v) > Number(red)) return `Miktarı 0 ile ${String(red)} arasında, en çok üç ondalıkla yazın.`;
  return null;
}

// ---- 5385: etkilenen parçaların adetleri ----------------------------------------------------------------------------------------
// Satır anahtarı → kutuda yazan. Boş kutu sıfırdır.
export type EtkilenenDegerleri = Readonly<Record<string, string>>;
type EtkilenenSorusu = KmEtkilenenSorusu['etkilenenParcalar'];

const duz = (v: string | undefined): string => (v ?? '').trim().replace(',', '.');
// Ondalıklı adetler binde tam sayıyla toplanır.
const bindesi = (v: string | undefined): number => (MIKTAR.test(duz(v)) ? Math.round(Number(duz(v)) * 1000) : 0);
const bindeYaz = (n: number): string => String(n / 1000).replace('.', ',');
const SECILMEYEN: readonly string[] = ['yolda', 'hatali', 'kendi'];
const secilir = (s: EtkilenenSorusu['satirlar'][number]): boolean => !SECILMEYEN.includes(s.hal);

export function etkilenenAlanHatasi(girilen: string, enCok: string): string | null {
  if (duz(girilen) === '') return null;
  if (!MIKTAR.test(duz(girilen))) return 'Sayı yazın, en çok üç ondalık.';
  return bindesi(girilen) > bindesi(enCok) ? `En çok ${enCok.replace('.', ',')}.` : null;
}
// eksik: miktardan az yazıldıysa ayrılmayacak olan; hiç yazılmamışken söylenmez.
export function etkilenenToplami(soru: EtkilenenSorusu, degerler: EtkilenenDegerleri): { ayrilacak: string; zaten: string; yazilan: string; eksik: string | null; fazla: boolean } {
  const topla = (kirmizi: boolean) => soru.satirlar.filter((s) => secilir(s) && (s.hal === 'kirmizi') === kirmizi).reduce((t, s) => t + bindesi(degerler[s.anahtar]), 0);
  const ayrilacak = topla(false), zaten = topla(true), kalan = bindesi(soru.miktar) - ayrilacak - zaten;
  const yazildi = soru.satirlar.some((s) => duz(degerler[s.anahtar]) !== '');
  return { ayrilacak: bindeYaz(ayrilacak), zaten: bindeYaz(zaten), yazilan: bindeYaz(ayrilacak + zaten), eksik: kalan > 0 && yazildi ? bindeYaz(kalan) : null, fazla: kalan < 0 };
}
export const etkilenenCevabi = (soru: EtkilenenSorusu, degerler: EtkilenenDegerleri): { anahtar: string; miktar: string }[] =>
  soru.satirlar.filter((s) => secilir(s) && duz(degerler[s.anahtar]) !== '').map((s) => ({ anahtar: s.anahtar, miktar: duz(degerler[s.anahtar]) }));
// Stok değişince yeniden sorulur; satırı duran ve hâlâ sığan cevap kutuda kalır.
export const siganCevap = (soru: EtkilenenSorusu, onceki: readonly { anahtar: string; miktar: string }[]): EtkilenenDegerleri =>
  Object.fromEntries(onceki.filter((o) => soru.satirlar.some((s) => s.anahtar === o.anahtar && secilir(s) && bindesi(o.miktar) <= bindesi(s.enCok))).map((o) => [o.anahtar, o.miktar.replace('.', ',')]));
