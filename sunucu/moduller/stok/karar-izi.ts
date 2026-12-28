import type { Db } from '#cekirdek/db.ts';
import type { KararIzi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirNolari, kararSayaclari } from '../uretim-emirleri/disari.ts';
import { kararIzleri } from './karar-izi-kurallar.ts';
import { bindenMetin } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Bu kadar günden eski karara bakılmaz; parça o sürede kullanılmış ya da sayılmıştır.
export const KARAR_IZI_GUN = 365;

export async function ilkParcaKararIzleri(db: Db): Promise<KararIzi[]> {
  const kararlar = await sorgular.kararHareketleri(db, KARAR_IZI_GUN);
  if (kararlar.length === 0) return [];
  const malzemeler = [...new Set(kararlar.map((k) => k.malzemeId))];
  const [netler, yerler, duzeltmeler] = [await sorgular.kararNetleri(db, malzemeler), await sorgular.kararYerleri(db, malzemeler), await sorgular.kararDuzeltmeleri(db, malzemeler, KARAR_IZI_GUN)];
  const sayaclar = await kararSayaclari(db, [...new Set(netler.map((n) => n.uretimEmriId))]);
  const izler = kararIzleri(kararlar, netler, yerler, new Set([...sayaclar].filter(([, s]) => s.kararBekliyor > 0).map(([id]) => id)), duzeltmeler);
  if (izler.length === 0) return [];
  const nolar = await emirNolari(db, [...new Set(izler.flatMap((i) => [i.uretimEmriId, ...i.sahipler]))]);
  const kartlar = await malzemeOzetleri(db, [...new Set(izler.map((i) => i.malzemeId))]);
  const emir = (id: number): { emirId: number; emirNo: string } => ({ emirId: id, emirNo: nolar.get(id) ?? `#${String(id)}` });
  return izler.map((i) => {
    const kart = kartlar.get(i.malzemeId), yer = yerler.find((y) => y.konumId === i.konumId && y.partiId === i.partiId);
    return {
      ...emir(i.uretimEmriId), tur: i.tur, karar: i.hedef === 'red' ? 'ret' : 'onay', zaman: i.zaman, malzemeId: i.malzemeId, malzemeKod: kart?.kod ?? null, malzemeAd: kart?.ad ?? null,
      statuId: i.statuId, konumId: i.konumId, konumKod: yer?.konumKod ?? null, lotNo: yer?.lotNo ?? null, miktar: bindenMetin(i.miktar), yerde: bindenMetin(i.yerde), sahipler: i.sahipler.map(emir),
    };
  });
}
