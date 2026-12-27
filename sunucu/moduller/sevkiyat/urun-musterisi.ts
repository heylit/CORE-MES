// Ürün kaleminin firması kayıtta boştur: müşteri, emrin satış siparişinden okunur. Sipariş düzeltilirse kalem eskimiş müşteriyi taşımaz.
import type { Db } from '#cekirdek/db.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';

export interface EmirSiparisi { satirId: number; siparisNo: string; musteriSiparisNo: string | null; firmaId: number }
// Siparişe bağlı olmayan emir haritada yoktur.
export async function emirSiparisleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirSiparisi>> {
  if (emirIdleri.length === 0) return new Map();
  const emirler = [...(await uretimEmriOzetleri(db, [...new Set(emirIdleri)])).values()].flatMap((e) => (e.siparisSatiriId === null ? [] : [{ id: e.id, satirId: e.siparisSatiriId }]));
  const satirlar = await siparisSatiriOzetleri(db, emirler.map((e) => e.satirId));
  return new Map(emirler.flatMap((e) => { const s = satirlar.get(e.satirId); return s === undefined ? [] : [[e.id, { satirId: e.satirId, siparisNo: s.siparisNo, musteriSiparisNo: s.musteriSiparisNo, firmaId: s.firmaId }] as const]; }));
}
export const urunKalemiSiparisleri = (db: Db, kalemler: readonly { kaynak: string; uretimEmriId: number | null }[]): Promise<Map<number, EmirSiparisi>> =>
  emirSiparisleri(db, kalemler.flatMap((k) => (k.kaynak === 'urun' && k.uretimEmriId !== null ? [k.uretimEmriId] : [])));
