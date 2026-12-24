import type { KmIsOlcusu, KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { sinirMetni } from '../ppap/ppap-kurallari.ts';

// Panelin gösterdiği ölçü, karar ve bekleme metinleri. Kararın geçerliliğini sunucu denetler; buradaki yalnız hangi düğmenin
// sunulacağını ve gerekçenin istenip istenmeyeceğini seçer.
const sayi = (m: string): string => { const n = Number(m); return Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: 6 }) : m; };

export const olcuSiniri = (o: Pick<KmIsOlcusu, 'alt' | 'ust'>): string => (o.alt === null && o.ust === null ? 'Geçer / geçmez' : sinirMetni({ ...o, tolerans: null }));

export function olculenMetni(son: KmIsOlcusu['son']): string {
  if (son === null) return 'Ölçülmedi';
  if (son.deger !== null) return sayi(son.deger);
  return son.nitel === 'gecer' ? 'Geçer' : 'Geçmez';
}
export const olculenTonu = (son: KmIsOlcusu['son']): RozetTonu => (son === null ? 'pasif' : son.uygun ? 'tamam' : 'hata');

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
