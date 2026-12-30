import type { Db } from '#cekirdek/db.ts';
import { emirAdimlari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { topluOkumaKapsaminda } from './adim-okumasi.ts';
import { adimBilgileri, adimlariHazirla, adimStatusu } from './adim-plani.ts';
import { ayniNumara } from '../artan-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { beklenenTasinanlar } from './uretim-hazirligi.ts';

// İşin rotasında ilerleyebilecek parçanın hâlleri: adımlarının çıktısı ve adımlarının önünden gelen. Kolun ilk adımının önü üst iştedir;
// terminalin beklenen parçasıyla aynı okumadan (sıra ve dal, numara değil) gelir. Hâl operasyonu ve rota revizyonunu birlikte taşır; emrin
// revizyonuna bakmak yetmez, rota güncellenince parçanın revizyonu emrinkinden ayrılır. Değer: hâli çıkaran adımın bu işteki numarası; adım bu
// işte yoksa (kolun önündeki) null.
export type BeklenenHaller = ReadonlyMap<number, number | null>;
export const beklenenHaller = (db: Db, emirler: readonly number[]): Promise<Map<number, BeklenenHaller>> => topluOkumaKapsaminda(db, () => halleriOku(db, emirler));
async function halleriOku(db: Db, emirler: readonly number[]): Promise<Map<number, BeklenenHaller>> {
  const sonuc = new Map<number, Map<number, number | null>>(emirler.map((id) => [id, new Map()]));
  if (emirler.length === 0 || adimStatusu === null) return sonuc;
  const adimlar = await emirAdimlari(db, [...sonuc.keys()]), idler = adimlar.map((a) => a.isEmriId);
  await adimlariHazirla(db, idler);
  const [ozetler, bilgiler] = [await uretimEmriOzetleri(db, [...sonuc.keys()]), await adimBilgileri(db, idler)];
  for (const a of adimlar) {
    const malzemeNo = ozetler.get(a.uretimEmriId)?.malzemeNo ?? null, haller = sonuc.get(a.uretimEmriId)!;
    if (malzemeNo === null) continue;
    const kendi = await adimStatusu(db, { malzemeNo, opNo: a.opNo, uretimEmriId: a.uretimEmriId });
    if (kendi !== null) haller.set(kendi, a.opNo);
    for (const t of await beklenenTasinanlar(db, malzemeNo, bilgiler.get(a.isEmriId) ?? null, a.uretimEmriId)) if (t.statuId !== null && !haller.has(t.statuId)) haller.set(t.statuId, null);
  }
  return sonuc;
}
export const haldeAyniNumara = (haller: ReadonlyMap<number, BeklenenHaller>, eski: number, yeni: number, statuId: number): boolean => ayniNumara(haller.get(eski)?.get(statuId), haller.get(yeni)?.get(statuId));
export const rotasindaMi = async (db: Db, emir: number, statuId: number): Promise<boolean> => (await beklenenHaller(db, [emir])).get(emir)!.has(statuId);

// İşe başka işten verilmiş parçanın adımları: parça o adımın çıktısı hâlindedir. Değer: numaralı lotla gelen var mı (lot geri alınmaz).
export async function verilmisParcaliAdimlar(db: Db, uretimEmriId: number, adimlar: readonly { isEmriId: number; opNo: number }[]): Promise<ReadonlyMap<number, boolean>> {
  const haller = new Map<number, boolean>();
  for (const h of await sorgular.verilmisParcaHalleri(db, uretimEmriId)) haller.set(h.statuId, h.lotla || haller.get(h.statuId) === true);
  const malzemeNo = haller.size === 0 ? null : (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId)?.malzemeNo ?? null;
  const sonuc = new Map<number, boolean>();
  if (malzemeNo === null || adimStatusu === null) return sonuc;
  for (const a of adimlar) {
    const statu = await adimStatusu(db, { malzemeNo, opNo: a.opNo, uretimEmriId });
    const lotla = statu === null ? undefined : haller.get(statu);
    if (lotla !== undefined) sonuc.set(a.isEmriId, lotla);
  }
  return sonuc;
}
