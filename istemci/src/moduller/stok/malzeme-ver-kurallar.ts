import type { IsMalzemeleriCevabi, OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { eldekiMalzeme } from '../../ortak/veri/is-malzemesi.ts';
import { teslimeUygun } from './sepet-kalitesi.ts';

// Malzeme verme formunun saf kuralları (5768): işin verilecek girdileri, malzemenin hangi raflarda durduğu, kutuya gelen miktar.
export type IsGirdisi = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
// Önceki operasyonun parçası depodan verilmez, o yüzden listede yoktur.
export const isinGirdileri = (c: IsMalzemeleriCevabi | undefined, emirId: number, opNo: number): IsGirdisi[] =>
  c?.isler.find((x) => x.uretimEmriId === emirId && x.opNo === opNo)?.malzemeler.filter((m) => !m.tasinan) ?? [];
// İstasyondaki ve ona yolda olan düşülür; istenmiş olan düşülmez, verilecek olan odur.
export const verilecek = (m: IsGirdisi): number => Math.max(0, Math.round((Number(m.gereken) - eldekiMalzeme(m) - Number(m.yolda ?? '0')) * 1000) / 1000);

export interface Raf { konumId: number; ad: string; miktar: string }
export interface Aranan { ad: string; malzemeId: number; partiId?: number | null; birim?: string | null }
const topla = (l: readonly Raf[]): Raf[] => {
  const m = new Map<number, Raf>();
  for (const r of l) m.set(r.konumId, { ...r, miktar: String(Math.round((Number(m.get(r.konumId)?.miktar ?? '0') + Number(r.miktar)) * 1000) / 1000) });
  return [...m.values()];
};
const acik = (raflar: ReadonlySet<number>, r: Raf): boolean => raflar.has(r.konumId) && Number(r.miktar) > 0;
export const girdininRaflari = (m: IsGirdisi, raflar: ReadonlySet<number>): Raf[] => topla(m.yerler.map((y) => ({ konumId: y.konumId, ad: y.konum, miktar: y.miktar })).filter((r) => acik(raflar, r)));
export const okutulanRaflar = (c: Extract<OkutCozCevabi, { tur: 'malzeme' }>, raflar: ReadonlySet<number>): Raf[] =>
  topla(c.yerler.filter((y) => y.istasyonId === null && teslimeUygun(y)).map((y) => ({ konumId: y.konumId, ad: y.ad ?? y.kod, miktar: y.miktar })).filter((r) => acik(raflar, r)));

// Kutuya gelen miktar: bir yere giderken ya da satır zaten bu işinse duranın tamamı, işe verilirken eksik kadarı. Eksiği bilinmeyen işte boş gelir.
export function gelenMiktar({ duran, isinSatiri, ise, eksik }: { duran: string; isinSatiri: boolean; ise: boolean; eksik: number | null }): string | null {
  if (!ise || isinSatiri) return duran;
  return eksik === null || eksik === 0 ? null : String(Math.min(eksik, Number(duran)));
}
