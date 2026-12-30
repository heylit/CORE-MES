import { cm1Coz } from '#paylasilan/etiket-kodu.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import type { FASON_EKSIK_NEDENLERI, FasonTasimaCevabi } from '#paylasilan/sozlesme/stok.ts';

export type Birakma = FasonTasimaCevabi['birakmalar'][number];
// Sözleşmedeki liste değer olarak ithal edilmez (istemciye zod girmesin); tip aynı kalmasını sağlar.
export const EKSIK_NEDENLERI: readonly (typeof FASON_EKSIK_NEDENLERI)[number][] = ['Yerinde eksik', 'Yerinde yok', 'Hatalı parça var', 'Yanlış yere bırakılmış'];

const duz = (m: string): string => m.replace(/\s+/g, '').toLocaleUpperCase('en');
const alan = (kod: string, anahtar: string): string | null => cm1Coz(kod)?.alanlar.find((x) => x.anahtar === anahtar)?.deger ?? null;
const kodunLotu = (kod: string): string | null => { const tur = kodTuru(kod); return alan(kod, 'LOT') ?? (tur.tur === 'lot' ? tur.deger : null); };
const etiketNosu = (kod: string, b: Birakma): string | null => b.etiketler.find((e) => duz(e) === duz(kod)) ?? null;
// Okutulan etiketin bırakmaları. Üretim etiketinin kodunda etiket numarası yoktur: lotuyla, lot yazmıyorsa emriyle bulunur. Etiket okunmuyorsa
// üstündeki numara elle yazılır. Birden çoksa kişi seçer. Eski etiket, lotu bilinmeyen parçaya da emrin kartının lotunu yazıyordu (5703): lot
// yazan kodda işin lotsuz bırakması da adaydır.
export function okutulanBirakmalar(kod: string, d: Pick<FasonTasimaCevabi, 'uretimEmriId' | 'birakmalar'>): Birakma[] {
  const numarali = d.birakmalar.filter((b) => etiketNosu(kod, b) !== null);
  if (numarali.length > 0) return numarali;
  const tur = kodTuru(kod);
  const lot = kodunLotu(kod);
  const malzemesi = d.birakmalar.filter((b) => tur.tur !== 'malzeme' || String(b.malzemeId) === tur.deger);
  const buIsin = alan(kod, 'UE') === String(d.uretimEmriId);
  if (lot !== null) return malzemesi.filter((b) => (buIsin && b.lotsuz) || b.lotlar.some((l) => duz(l) === duz(lot)));
  return buIsin ? malzemesi : [];
}
// Okutulan etiketin bırakmadaki lotu, elle yazıldıysa numarası; sunucu eksik almada önce bu lottan düşer. Kod lot söylemiyorsa null.
export const okutulanParca = (kod: string, b: Birakma): string | null => {
  const lot = kodunLotu(kod);
  return etiketNosu(kod, b) ?? (lot === null ? null : b.lotlar.find((l) => duz(l) === duz(lot)) ?? null);
};
