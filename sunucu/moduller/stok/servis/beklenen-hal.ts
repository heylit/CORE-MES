import type { Db } from '#cekirdek/db.ts';
import { butunOnculler, type EmirAdimi, emirAdimlari, isEmriRotaBaglari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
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

// Bir emrin adımları sırasıyla (emirAdimlari sıralı verir) ve öncülleriyle: operasyonun numarası sıra değildir, araya giren operasyon en büyük
// numarayı alır.
export const siraliAdimlar = (adimlar: readonly EmirAdimi[]) => adimlar.map((a, sira) => ({ id: a.isEmriId, sira, opNo: a.opNo, onculler: a.onculIsEmriIdleri?.map((id) => ({ id })) ?? null }));

// Malzeme İhtiyacı için: artan parça (üretim lotunda ya da değil) hangi işe verilebilir ve o işin hangi operasyonları yapılmış sayılır. Kural vermenin
// kuralıdır (artanDevirEngeli, hedefDevirEngeli); ürün, çizim revizyonu ve müşteri çağıranda.
export interface ArtanParca { id: number; uretimEmriId: number; haller: readonly number[]; numarali: boolean; rotaRevizyonuId: number | null; sonOpNo: number | null }
// opNo: parçayı çıkaran operasyonun o işteki numarası, kolun önündeyse null; gecilen: o işte bir daha yapılmayacak operasyonlar.
export interface UyanIs { opNo: number | null; gecilen: readonly number[] }
export const gecilenler = (adimlar: readonly EmirAdimi[], opNo: number | null): number[] => {
  const sirali = siraliAdimlar(adimlar), son = sirali.find((a) => a.opNo === opNo);
  if (son === undefined) return [];
  const onculler = butunOnculler(sirali, son);
  return sirali.filter((a) => a === son || onculler.has(a.id)).map((a) => a.opNo);
};
const emirlereAyir = (adimlar: readonly EmirAdimi[]): Map<number, EmirAdimi[]> => {
  const m = new Map<number, EmirAdimi[]>();
  for (const a of adimlar) m.set(a.uretimEmriId, [...m.get(a.uretimEmriId) ?? [], a]);
  return m;
};
export async function artanlarinIsleri(db: Db, artanlar: readonly ArtanParca[], isler: readonly number[]): Promise<Map<number, Map<number, UyanIs>>> {
  const sonuc = new Map<number, Map<number, UyanIs>>(artanlar.map((x) => [x.id, new Map()]));
  if (artanlar.length === 0 || isler.length === 0) return sonuc;
  const emirler = [...new Set([...isler, ...artanlar.map((x) => x.uretimEmriId)])];
  const [haller, ozetler, adimlar] = [await beklenenHaller(db, emirler), await uretimEmriOzetleri(db, emirler), emirlereAyir(await emirAdimlari(db, isler))];
  for (const x of artanlar) {
    const [hal] = x.haller;
    if (hal === undefined || x.rotaRevizyonuId === null) continue;
    for (const is of isler) {
      const bekleyen = haller.get(is)!;
      if ((ozetler.get(is)?.kaynakRotaRevizyonId ?? null) === null || !x.haller.every((h) => bekleyen.has(h))) continue;
      if (x.numarali && !x.haller.every((h) => haldeAyniNumara(haller, x.uretimEmriId, is, h))) continue;
      const opNo = bekleyen.get(hal) ?? null;
      sonuc.get(x.id)!.set(is, { opNo, gecilen: gecilenler(adimlar.get(is) ?? [], opNo) });
    }
  }
  return sonuc;
}
// Henüz açılmamış işin rotasında parçanın yeri: parçayı çıkaran operasyon ve revizyonu. Doğduğu revizyon değil, çünkü rota güncellenince parça yeni
// revizyonun hâlini alır; işin revizyonu da değil, çünkü güncellemeden önce sayılan parça eski hâlinde kalır. operasyonId null: iş operasyon kimliği
// taşımıyor, numarası revizyonunkidir.
export interface ArtanYeri { revizyonId: number; operasyonId: number | null }
export async function artanlarinYeri(db: Db, artanlar: readonly ArtanParca[]): Promise<Map<number, ArtanYeri>> {
  const emirler = [...new Set(artanlar.map((x) => x.uretimEmriId))], sonuc = new Map<number, ArtanYeri>();
  if (emirler.length === 0) return sonuc;
  const adimlar = await emirAdimlari(db, emirler);
  const [baglar, ozetler] = [await isEmriRotaBaglari(db, adimlar.map((a) => a.isEmriId)), await uretimEmriOzetleri(db, emirler)];
  for (const x of artanlar) {
    const son = adimlar.find((a) => a.uretimEmriId === x.uretimEmriId && a.opNo === x.sonOpNo), bag = son === undefined ? undefined : baglar.get(son.isEmriId);
    const revizyonId = bag?.statuRevizyonId ?? ozetler.get(x.uretimEmriId)?.kaynakRotaRevizyonId ?? null;
    if (bag !== undefined && revizyonId !== null) sonuc.set(x.id, { revizyonId, operasyonId: bag.operasyonId });
  }
  return sonuc;
}
