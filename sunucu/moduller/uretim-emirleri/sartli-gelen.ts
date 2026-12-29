import type { Db } from '#cekirdek/db.ts';
import { adimaGiren } from './is-emri-servis.ts';
import * as s from './sorgular.ts';

// 5536: parçası stokta görünmeyen işin son adımına, önceki adımlarda şartlı kabul edilmiş gelen adet. giren: o adıma gelenin hepsi, hurdası ve reddi
// düşülmüş; null: bilinmiyor. emirler: gelen parçayı ürüne sayan emirler (katılan kollar ve bu adımdan hatalı ayrılanlar). Yoksa null.
export async function sonAdimaSartliGelen(db: Db, isEmriId: number): Promise<{ sartli: number; giren: number | null; emirler: number[] } | null> {
  const asil = await s.parcaninAyrildigiAdim(db, isEmriId);
  const hepsi = await s.isEmirleriGetir(db, [asil.emirId]), adim = hepsi.find((i) => i.id === asil.isEmriId);
  if (adim === undefined) return null;
  const emirler = [asil.emirId, ...await s.birlesmisKolKimlikleri(db, asil.emirId)];
  const sartli = await s.oncekiSartliKabuller(db, emirler, adim.opNo);
  if (sartli === 0) return null;
  const giren = await adimaGiren(db, asil.emirId, hepsi, adim), cikan = await s.adimdanCikan(db, adim.id);
  return { sartli, giren: giren === null ? null : giren - cikan.adet, emirler: [...new Set([...emirler, ...cikan.emirler])] };
}
