import type { KmIsOlcusu, KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import type { KmOlcumGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { sinirMetni } from '../ppap/ppap-kurallari.ts';

// Panelin gösterdiği ölçü, karar ve bekleme metinleri. Kararın geçerliliğini sunucu denetler; buradaki yalnız hangi düğmenin
// sunulacağını ve gerekçenin istenip istenmeyeceğini seçer.
const sayi = (m: string): string => { const n = Number(m); return Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: 6 }) : m; };

export const KAYNAK_ADI = { operator: 'operatör', kalite: 'kalite', cmm: 'CMM' } as const;

export const olcuSiniri = (o: Pick<KmIsOlcusu, 'alt' | 'ust'>): string => (o.alt === null && o.ust === null ? 'Geçer / geçmez' : sinirMetni({ ...o, tolerans: null }));

export function olculenMetni(son: Pick<NonNullable<KmIsOlcusu['son']>, 'deger' | 'nitel'> | null): string {
  if (son === null) return 'Ölçülmedi';
  if (son.deger !== null) return sayi(son.deger);
  return son.nitel === 'gecer' ? 'Geçer' : 'Geçmez';
}
export const olculenTonu = (son: { uygun: boolean } | null): RozetTonu => (son === null ? 'pasif' : son.uygun ? 'tamam' : 'hata');

export function olcuOzeti(o: { beklenen: number; girilen: number; sinirDisi: number }): { metin: string; ton: RozetTonu } {
  const metin = `${String(o.girilen)}/${String(o.beklenen)} ölçü`;
  if (o.sinirDisi > 0) return { metin: `${metin}, ${String(o.sinirDisi)} sınır dışı`, ton: 'hata' };
  return { metin, ton: o.girilen < o.beklenen ? 'uyari' : 'tamam' };
}

export function beklemeMetni(zaman: string, simdi: number): string {
  const dk = Math.max(0, Math.floor((simdi - Date.parse(zaman)) / 60_000));
  if (dk < 60) return `${String(dk)} dk bekliyor`;
  if (dk < 1440) return `${String(Math.floor(dk / 60))} sa bekliyor`;
  return `${String(Math.floor(dk / 1440))} gün bekliyor`;
}

export type IsKarari = 'onay' | 'ret' | 'sapma';
export interface KararDugmesi { karar: IsKarari; etiket: string; gerekceIster: boolean }
export interface KararDurumu { dugmeler: KararDugmesi[]; not: string | null }

// Numunenin kararı: ret en az bir ölçü, onay bütün ölçüler ister; sınır dışı ölçüyle ancak sapma onayı verilir.
export function numuneKararlari(is: Pick<KmOlcumIsi, 'beklenen' | 'girilen' | 'sinirDisi' | 'ilkParca' | 'emirBitti'>, onaylayabilir: boolean): KararDurumu {
  if (!onaylayabilir) return { dugmeler: [], not: 'Kararı kalite onay yetkisi olan kişi verir.' };
  if (is.ilkParca && !is.emirBitti) return { dugmeler: [], not: 'Kararı ilk parça onayında verilir; üretim ilk parçayı bildirince listede "İlk parça" satırı çıkar.' };
  const eksik = is.beklenen - is.girilen;
  const ret: KararDugmesi[] = is.girilen > 0 ? [{ karar: 'ret', etiket: 'Reddet', gerekceIster: true }] : [];
  if (eksik > 0) return { dugmeler: ret, not: `Önce ${String(eksik)} ölçü daha girin.` };
  if (is.sinirDisi > 0) return { dugmeler: [...ret, { karar: 'sapma', etiket: 'Sapmayla onayla', gerekceIster: false }], not: 'Sınır dışı ölçü var: reddedin ya da sapmayla onaylayın; nedenini yazmanız önerilir.' };
  return { dugmeler: [...ret, { karar: 'onay', etiket: 'Onayla', gerekceIster: false }], not: null };
}

// Aynı adımın ilk parça satırı listedeyse numunesi ikinci satır olmaz: kararı da ölçüsü de o satırdadır.
export function gosterilenOlcumIsleri(isler: readonly KmOlcumIsi[], ilkParcalar: readonly { uretimEmriId: number; opNo: number | null }[]): KmOlcumIsi[] {
  return isler.filter((i) => !(i.ilkParca && ilkParcalar.some((e) => e.uretimEmriId === i.uretimEmriId && (e.opNo === null || e.opNo === i.opNo))));
}

export type OlcumSatiri = KmOlcumGovdesi['olcumler'][number];
const sinirsiz = (o: Pick<KmIsOlcusu, 'alt' | 'ust'>): boolean => o.alt === null && o.ust === null;
const sinir = (m: string | null): number | null => (m === null ? null : Number(m));

// Ortak ölçü girişinin beklediği biçim: sınırı olmayan ölçü mastardır, yalnız geçer / geçmez alır.
export const girisOlcusu = (o: KmIsOlcusu) => ({ nom: o.nominal, gauge: sinirsiz(o), min: sinirsiz(o) ? 0 : sinir(o.alt), max: sinirsiz(o) ? 0 : sinir(o.ust) });
export const olcumSatiri = (o: KmIsOlcusu, k: { v: number | string; ok: boolean }): OlcumSatiri =>
  (sinirsiz(o) ? { balonId: o.balonId, nitel: k.ok ? 'gecer' : 'gecmez' } : { balonId: o.balonId, deger: String(k.v) });

// `sonra` verilen ölçüden başlayarak ilk ölçülmemiş ölçü; sona gelince baştan bakılır. `girilen`: kaydı ekrana dönmemiş ölçüler.
export function sonrakiEksik(olculer: readonly KmIsOlcusu[], sonra: number | null, girilen: ReadonlySet<number>): number | null {
  const yer = olculer.findIndex((o) => o.balonId === sonra);
  return [...olculer.slice(yer + 1), ...olculer.slice(0, Math.max(yer, 0))].find((o) => o.son === null && !girilen.has(o.balonId))?.balonId ?? null;
}

export type YazimDurumu = 'gidiyor' | 'yazildi' | 'hata';
export function kayitEngeli(yarim: boolean, durumlar: readonly YazimDurumu[]): string | null {
  const hatali = durumlar.filter((d) => d === 'hata').length;
  if (hatali > 0) return `Kaydedilmemiş ölçü var: ${String(hatali)}`;
  if (yarim) return 'Girdiğiniz ölçü henüz kaydedilmedi.';
  return durumlar.length > 0 ? 'Ölçü kaydediliyor.' : null;
}
