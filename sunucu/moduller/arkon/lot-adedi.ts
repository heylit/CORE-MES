import type { Db } from '#cekirdek/db.ts';
import { adimHedefleri, adimKararSayaclari, adimSaglamVeRedleri, aralikAdetleri, isEmriOzeti, payinKolaAyrilani } from '../uretim-emirleri/disari.ts';
import { isEmriPaketKimligi, paketParcasi, parcaPaketKimligi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export async function ilkParcaDisi(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> {
  const sayaclar = [...(await adimKararSayaclari(db, [...new Set(emirIdleri)])).values()].flat();
  return new Map(sayaclar.flatMap((x) => (x.isEmriId === null ? [] : [[x.isEmriId, x.kararBekliyor + x.red] as const])));
}
export const adiminHurdasi = async (db: Db, isEmriId: number): Promise<number> =>
  (await aralikAdetleri(db, 'is_emri', [isEmriId], '-infinity', 'infinity')).get(isEmriId)?.hurda ?? 0;

async function lottanDusen(db: Db, kimlik: string, emirId: number, isEmriId: number | null, payNo: number | null): Promise<number> {
  if (payNo !== null) return (await sorgular.paketSayilani(db, kimlik)).hurda;
  if (isEmriId === null) return 0;
  return await adiminHurdasi(db, isEmriId) + ((await ilkParcaDisi(db, [emirId])).get(isEmriId) ?? 0);
}
// 4816: lotun yeniden sunulan adedi: bugün lotta duran parça, hurdası ve ilk parça kararı ret çıkan ya da bekleyen parçası dışında. Sayılmış
// sağlam lotun içindedir (ret onu da redde geçirir).
export const sunulanAdet = async (db: Db, kimlik: string, emirId: number, isEmriId: number | null, payNo: number | null, lottaki: number): Promise<number> =>
  Math.max(0, lottaki - await lottanDusen(db, kimlik, emirId, isEmriId, payNo));

// 5682: lotun adımda daha sağlam ya da hatalı yazılmamış parçası; terminalin "kalan" sayısıyla aynı. hedef: lotun bugünkü adedi.
export async function lottaKalan(db: Db, kimlik: string, isEmriId: number, payNo: number | null, hedef: number): Promise<number> {
  if (payNo !== null) {
    const { saglam, hurda } = await sorgular.paketSayilani(db, kimlik);
    return Math.max(0, hedef - await payinKolaAyrilani(db, isEmriId, payNo) - saglam - hurda);
  }
  const { saglam = 0, red = 0 } = (await adimSaglamVeRedleri(db, [isEmriId])).get(isEmriId) ?? {};
  return Math.max(0, hedef - saglam - red - await adiminHurdasi(db, isEmriId));
}
// Kararı emir sayfasından verilen lotun parçasını sunucu saydı. Bağlantısı kesik terminalin kuyruğundan sonra gelen sayım aynı parçalardır;
// kalanı aşan sayım satırı hiç yazılmaz, cevap kalanı söyler. Aşmıyorsa boş. Bölünmüş işin payında bunu payın kendi sınırı durdurur.
export async function lotuAsanSayim(db: Db, satir: Readonly<Record<string, unknown>>): Promise<number | null> {
  const parca = paketParcasi(satir['pkgId']), delta = satir['delta'];
  if (parca === null || parca.no !== null || satir['kind'] !== 'good' || typeof delta !== 'number' || delta <= 0 || satir['cid'] === undefined) return null;
  const kimlik = isEmriPaketKimligi(parca.isEmriId), kabul = await sorgular.emirdenKabulSayimi(db, kimlik);
  if (kabul === null || kabul === satir['cid']) return null;
  const emirId = (await isEmriOzeti(db, parca.isEmriId))?.uretimEmriId;
  const hedef = emirId === undefined ? undefined : (await adimHedefleri(db, [emirId])).get(parca.isEmriId);
  if (hedef === undefined) return null;
  const kalan = await lottaKalan(db, kimlik, parca.isEmriId, null, hedef);
  return delta > kalan ? kalan : null;
}

// 5682: son kararı ret olan lotlar ve lotun hedefinden yeniden sunulmayacak adet. hedef: payın ya da operasyonun adedi, Kalite Merkezi'nde.
export interface LotSunumu { parti: number | null; onceki: string; dusen: number }
export async function lotSunumlari(db: Db, isler: ReadonlyMap<number, readonly { no: number }[]>): Promise<Map<number, LotSunumu[]>> {
  const kimlikler = [...isler].flatMap(([id, paylar]) => (paylar.length === 0 ? [isEmriPaketKimligi(id)] : paylar.map((p) => parcaPaketKimligi(id, p.no))));
  const sonuc = new Map<number, LotSunumu[]>();
  for (const [kimlik, { no: onceki, redler }] of await sorgular.yenidenSunulabilirLotlar(db, kimlikler)) {
    if (redler !== null) continue;
    const p = paketParcasi(kimlik)!, emirId = (await isEmriOzeti(db, p.isEmriId))?.uretimEmriId;
    if (emirId === undefined) continue;
    const dusen = await lottanDusen(db, kimlik, emirId, p.isEmriId, p.no) + (p.no === null ? 0 : await payinKolaAyrilani(db, p.isEmriId, p.no));
    sonuc.set(p.isEmriId, [...(sonuc.get(p.isEmriId) ?? []), { parti: p.no, onceki, dusen }]);
  }
  return sonuc;
}
