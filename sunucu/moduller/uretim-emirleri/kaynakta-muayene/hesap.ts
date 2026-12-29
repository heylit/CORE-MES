import type { Db } from '#cekirdek/db.ts';
import * as s from '../sorgular.ts';
import type { IsEmriSatiri } from '../sorgular.ts';
import { type MuayeneHesabi, muayeneHesabi, type MuayeneOlayi } from './kurallar.ts';

export type HesapAdimi = Pick<IsEmriSatiri, 'id' | 'durum' | 'saglamAdet' | 'bitis' | 'muayene'>;
// Firmadaki muayenelerin hesabı (muayene adımı -> hesap): gidiş, dönüş, aktarım ve kararlar tek çağrıda okunur.
export async function firmaMuayeneHesaplari(db: Db, ciftler: readonly { muayene: HesapAdimi; fasonId: number }[]): Promise<Map<number, MuayeneHesabi>> {
  if (ciftler.length === 0) return new Map();
  const hareketler = await s.fasonHareketleriGetir(db, ciftler.map((c) => c.fasonId));
  const onaylar = await s.muayeneOnayOlaylari(db, ciftler.map((c) => c.muayene.id));
  return new Map(ciftler.map(({ muayene: m, fasonId }) => {
    const kararlar = onaylar.filter((o) => o.isEmriId === m.id);
    const olaylar: MuayeneOlayi[] = [
      ...hareketler.filter((h) => h.isEmriId === fasonId).map((h): MuayeneOlayi => (h.yon === 'gidis'
        ? { tur: 'gidis', zaman: h.zaman, adet: h.adet }
        : { tur: 'donus', zaman: h.zaman, adet: h.adet, ret: h.retAdet, hasar: h.hurdaAdet ?? 0 })),
      ...kararlar.map((o): MuayeneOlayi => (o.tur === 'karar' ? { tur: 'karar', zaman: o.zaman, saglam: o.saglam, red: o.red } : { tur: o.tur, zaman: o.zaman, adet: o.firmada })),
    ];
    // Onay satırı tutulmadan önce onaylanmış adımın sağlamı yalnız kendisindedir; reddi hiçbir yerde yazılı değildir.
    const satirsiz = m.durum === 'tamam' && m.bitis !== null ? (m.saglamAdet ?? 0) - kararlar.reduce((t, o) => t + o.saglam, 0) : 0;
    if (satirsiz > 0) olaylar.push({ tur: 'karar', zaman: m.bitis!, saglam: satirsiz, red: 0 });
    return [m.id, muayeneHesabi(olaylar, m.muayene != null)];
  }));
}
export const firmaMuayeneHesabi = async (db: Db, muayene: HesapAdimi, fasonId: number): Promise<MuayeneHesabi> =>
  (await firmaMuayeneHesaplari(db, [{ muayene, fasonId }])).get(muayene.id)!;
