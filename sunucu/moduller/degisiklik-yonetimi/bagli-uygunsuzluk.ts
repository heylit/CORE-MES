import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KararHedefi, KararKodu, StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { uygunsuzlukEtkisi } from './kurallar.ts';

// 5411: stok kararı lotu kendisi ayırmaz, Kalite Merkezi'nde bağlı uygunsuzluk açar. Kalite Merkezi bu modülü okuduğu için bağı kablolama kurar.

type Hedef = { kararId: number; malzemeId: number | null; partiId: number | null };
// Açılan uygunsuzluğun numarasını döner; yeni kayıt gerekmediyse null.
export type StokKarariIsleyicisi = (
  db: Db, kullanici: Kullanici, k: Hedef & { emirNo: string; kod: KararKodu; not: string | null; ayirir: boolean; malzemeIdler: readonly number[] },
) => Promise<string | null>;
export type StokEtkisiOkuyucusu = (db: Db, malzemeIdler: readonly number[], hedefler: readonly Hedef[]) => Promise<ReadonlyMap<number, StokEtkisi>>;
let isleyici: StokKarariIsleyicisi | null = null;
let okuyucu: StokEtkisiOkuyucusu | null = null;
// Öncekini döner: sahte bağ kuran test gerçeğini geri koyar.
export function stokKarariIsleyicisiKaydet(i: StokKarariIsleyicisi | null): StokKarariIsleyicisi | null {
  const onceki = isleyici;
  isleyici = i;
  return onceki;
}
export function stokEtkisiOkuyucusuKaydet(o: StokEtkisiOkuyucusu | null): StokEtkisiOkuyucusu | null {
  const onceki = okuyucu;
  okuyucu = o;
  return onceki;
}

interface Karar { id: number; hedef: KararHedefi; hedefId: number }
const stokHedefi = (k: Karar): Hedef | null =>
  k.hedef === 'stok' ? { kararId: k.id, malzemeId: null, partiId: k.hedefId } : k.hedef === 'partisiz_stok' ? { kararId: k.id, malzemeId: k.hedefId, partiId: null } : null;

export async function uygunsuzlugaIsle(
  db: Db, kullanici: Kullanici, k: Karar, g: { emirNo: string; kod: KararKodu; not: string | null; malzemeIdler: readonly number[] },
): Promise<string | null> {
  const etki = uygunsuzlukEtkisi(k.hedef, g.kod), hedef = stokHedefi(k);
  if (etki === null || hedef === null) return null;
  // Bağsız sunucuda karar sessizce yalnız kayıt kalırdı.
  if (isleyici === null) throw new Error('Stok kararını uygunsuzluğa işleyen bağ kurulmamış.');
  return isleyici(db, kullanici, { ...hedef, ...g, ayirir: etki === 'ayirir' });
}

export async function stokEtkileri(db: Db, kararlar: readonly Karar[], malzemeIdler: readonly number[]): Promise<ReadonlyMap<number, StokEtkisi>> {
  const hedefler = kararlar.flatMap((k) => stokHedefi(k) ?? []);
  return okuyucu === null || hedefler.length === 0 ? new Map() : okuyucu(db, malzemeIdler, hedefler);
}
