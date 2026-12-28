import type { Db } from '#cekirdek/db.ts';
import { AdimGecisi, type GecisOnculu } from './adim-gecisi-kurallar.ts';
import { adimKolAkisi, topluGirenOkumasi } from './is-emri-servis.ts';
import { adetOnculleri, kolunGetirdigi } from './kurallar.ts';
import * as s from './sorgular.ts';
import type { IsEmriSatiri } from './sorgular.ts';

// 5401: işin parçalarının geçtiği adımlar ve beklediği kararlar. Hiçbir adımında karar bekleyen ya da kararla reddedilen yoksa null; verilmisler
// istenirse bekleyenlerinin hepsi onaylanmış iş de okunur; azaltmaBekler, AdimGecisi'nde.
export async function adimGecisi(db: Db, emirId: number, { verilmisler = false, azaltmaBekler = false } = {}): Promise<AdimGecisi | null> {
  const satirlar = await s.gecisSayimlari(db, emirId, verilmisler);
  if (satirlar.length === 0) return null;
  const hepsi = await s.isEmirleriGetir(db, [emirId]), sayilanlar = new Set(satirlar.map((x) => x.isEmriId));
  const okuma = topluGirenOkumasi(db, hepsi), parcaKollari = await okuma.parcaKollari(emirId);
  const kollar = new Map<number, Awaited<ReturnType<typeof adimKolAkisi>>>();
  for (const i of hepsi) kollar.set(i.id, await adimKolAkisi(emirId, i, okuma, parcaKollari));
  const carpan = (i: IsEmriSatiri): number => i.adetCarpani ?? 1;
  // Sayımı olmayan adım (fason, kontrol, atlanmış) hesapta yoktur: parça öncekinde durur, orada ayrılan ve katılan sonraki sayılan adımındır.
  // cikan ve giren yolda mamulün adediyle birikir.
  const onculleri = (hedef: IsEmriSatiri, adim: IsEmriSatiri, cikan: number, giren: number, atlanan: readonly number[] = []): GecisOnculu[] => adetOnculleri(hepsi, adim).flatMap((o) => {
    const kol = kollar.get(adim.id)!, c = cikan + kol.ayrilan / carpan(adim), g = giren + kol.getirilen / carpan(adim) + kolunGetirdigi(parcaKollari, adim, o) / carpan(o);
    return sayilanlar.has(o.id) ? [{ id: o.id, oran: carpan(o) / carpan(hedef), cikan: c * carpan(o), giren: g * carpan(o), atlanan }] : onculleri(hedef, o, c, g, [...atlanan, o.id]);
  });
  const adimlar = hepsi.filter((i) => sayilanlar.has(i.id)).sort((a, b) => a.sira - b.sira);
  return new AdimGecisi(adimlar.map((i) => ({ id: i.id, onculler: [...new Map(onculleri(i, i, 0, 0).map((o) => [o.id, o])).values()] })), satirlar, azaltmaBekler);
}
