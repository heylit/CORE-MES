import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { SAYIM_AKTARIMI_AYARI } from './kurallar.ts';
import { gecmisSayimNedeni, sayimKipi } from './servis.ts';
import { acikSayimlar, gecmisSayimDurumlari } from './sorgular.ts';
import { takiliSayimOzetleri, type TakiliSayim } from './takili-sayim-kurallar.ts';

export interface TakiliSayimAdimi { isEmriId: number; emirKapali: boolean }

// 4770: verilen adımların CORE'a yazılmamış SmartES sayımları. Yalnız CORE'daki izi okur; SmartES'e istek atmaz. Yetkiyi çağıranın ucu denetler.
export async function takiliSayimlar(db: Db, adimlar: readonly TakiliSayimAdimi[]): Promise<Map<number, TakiliSayim>> {
  const idler = adimlar.map((a) => a.isEmriId);
  if (idler.length === 0) return new Map();
  const kapali = new Set(adimlar.filter((a) => a.emirKapali).map((a) => a.isEmriId));
  const gecmis = new Map<number, { metin: string; kendiliginden: boolean }>();
  for (const g of await gecmisSayimDurumlari(db, idler)) {
    // Kapanan emrin geçmişi bir daha okunmaz: beklenecek sayım yoktur, eksik elle girilir.
    if (g.bitti !== null || kapali.has(g.adim)) continue;
    const metin = gecmisSayimNedeni(g, 0, 'basladi');
    if (metin !== null) gecmis.set(g.adim, { metin, kendiliginden: g.hata === null });
  }
  const ayar = { kip: await sayimKipi(db), aktarimAcik: await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI) };
  return takiliSayimOzetleri(await acikSayimlar(db, idler), ayar, gecmis);
}
