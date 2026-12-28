import { cm1Coz } from '#paylasilan/etiket-kodu.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import type { FASON_EKSIK_NEDENLERI, FasonTasimaCevabi } from '#paylasilan/sozlesme/stok.ts';

export type Birakma = FasonTasimaCevabi['birakmalar'][number];
// Sözleşmedeki liste değer olarak ithal edilmez (istemciye zod girmesin); tip aynı kalmasını sağlar.
export const EKSIK_NEDENLERI: readonly (typeof FASON_EKSIK_NEDENLERI)[number][] = ['Yerinde eksik', 'Yerinde yok', 'Hatalı parça var', 'Yanlış yere bırakılmış'];

const duz = (m: string): string => m.replace(/\s+/g, '').toLocaleUpperCase('en');
// Okutulan etiketin bırakmaları. Üretim etiketinin kodunda etiket numarası yoktur: lotuyla, lot yazmıyorsa emriyle bulunur. Etiket okunmuyorsa
// üstündeki numara elle yazılır. Birden çoksa kişi seçer.
export function okutulanBirakmalar(kod: string, d: Pick<FasonTasimaCevabi, 'uretimEmriId' | 'birakmalar'>): Birakma[] {
  const numarali = d.birakmalar.filter((b) => b.etiketler.some((e) => duz(e) === duz(kod)));
  if (numarali.length > 0) return numarali;
  const ozet = cm1Coz(kod);
  const tur = kodTuru(kod);
  const alan = (a: string): string | null => ozet?.alanlar.find((x) => x.anahtar === a)?.deger ?? null;
  const lot = alan('LOT') ?? (tur.tur === 'lot' ? tur.deger : null);
  const malzemesi = d.birakmalar.filter((b) => tur.tur !== 'malzeme' || String(b.malzemeId) === tur.deger);
  if (lot !== null) return malzemesi.filter((b) => b.lotlar.some((l) => duz(l) === duz(lot)));
  return alan('UE') === String(d.uretimEmriId) ? malzemesi : [];
}
