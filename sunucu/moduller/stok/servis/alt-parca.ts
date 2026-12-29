import type { Db } from '#cekirdek/db.ts';
import { besleyenIsler, emirleriStoktanOnceKilitle, emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { besleyeninPartisiMi } from './girdi-kaynaklari.ts';
import { besledigiEmreAyir } from './rezerve.ts';
import { devirSoyu, lotaDevret, lotPartisiSagla } from './uretim-lotu.ts';

// 5551: işi besleyen alt işin parçası. Verişte üst işin lotuna geçer (verisLotDogurur); iş adı yazılmadan gelmişse sayımda geçer.
// Lotu olmayan işte parça alt işin partisinde işlenir. Döner: parçanın bugünkü partisi.
export async function altParcayiLotaGecir(db: Db, kisiId: number, g: { uretimEmriId: number; lotId: number | null; malzemeId: number; konumId: number; partiId: number; miktar: bigint }): Promise<number> {
  if (g.lotId === null || !(await besleyeninPartisiMi(db, g.partiId, g.uretimEmriId))) return g.partiId;
  const lot = await sorgular.refakatPartisiBul(db, g.lotId);
  // Kartı başka malzemenin lotunda parça kendi numarasını alır ve alt lota verilen ret ona ulaşmazdı.
  if (lot === null || lot.uretimLotNo === null || lot.malzemeId !== g.malzemeId) return g.partiId;
  const hedefParti = await lotPartisiSagla(db, kisiId, { id: lot.id, lotNo: lot.uretimLotNo, uretimEmriId: lot.uretimEmriId, malzemeId: lot.malzemeId }, g.malzemeId);
  const miktar = bindenMetin(g.miktar);
  const hareketId = await lotaDevret(db, kisiId, { malzemeId: g.malzemeId, konumId: g.konumId, kaynakParti: g.partiId, hedefParti, miktar, uretimEmriId: g.uretimEmriId, lotNo: lot.uretimLotNo });
  await devirSoyu(db, kisiId, { ustParti: g.partiId, altLot: lot.id, miktar, hareketId });
  return hedefParti;
}

// Alt işin sayısı azalınca, üst işin lotuna geçmiş ama aynı istasyonda işlenmeden duran parçadan eksik kadarı alt lota döner; azaltma onu düşer.
// Üst işler stok satırlarından önce kilitlenir: üst işin sayımı da önce kendi satırını kilitler.
export async function verileniGeriAl(db: Db, kisiId: number, g: { uretimEmriId: number; malzemeId: number; konumId: number; azalan: bigint }): Promise<void> {
  const bagli = async (emirler: readonly number[]): Promise<Set<number>> =>
    new Set((await besleyenIsler(db, [...new Set(emirler)])).filter((b) => b.id === g.uretimEmriId && b.malzemeId === g.malzemeId).map((b) => b.emirId));
  const verilen = async (): Promise<Awaited<ReturnType<typeof sorgular.devredilenParcalar>>> => {
    const l = await sorgular.devredilenParcalar(db, g);
    if (l.length === 0) return [];
    const ustler = await bagli(l.map((x) => x.hedefEmirId));
    return l.filter((x) => ustler.has(x.hedefEmirId));
  };
  const once = await verilen();
  if (once.length === 0) return;
  await emirleriStoktanOnceKilitle(db, [...new Set(once.map((x) => x.hedefEmirId))]);
  const duran = async (emirler: readonly number[]) => (await sorgular.istasyondakiEmirBakiyeleri(db, g.konumId, g.malzemeId, emirler))
    .filter((b) => b.statuId === null && b.kaliteDurumu === 'serbest').map((b) => ({ partiId: b.partiId, miktar: binde(b.miktar) - binde(b.ayrilan) })).filter((b) => b.miktar > 0n);
  let eksik = g.azalan - (await duran([g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)])).reduce((t, b) => t + b.miktar, 0n);
  if (eksik <= 0n) return;
  const donebilir = await verilen();
  const ustte = new Map((await duran([...new Set(donebilir.map((x) => x.hedefEmirId))])).map((b) => [b.partiId, b.miktar]));
  for (const x of donebilir) {
    const al = [eksik, binde(x.miktar), ustte.get(x.hedefPartiId) ?? 0n].reduce((a, b) => (b < a ? b : a));
    if (al <= 0n) continue;
    const miktar = bindenMetin(al);
    const hareketId = await lotaDevret(db, kisiId, { malzemeId: g.malzemeId, konumId: g.konumId, kaynakParti: x.hedefPartiId, hedefParti: x.partiId, miktar, uretimEmriId: x.hedefEmirId, aciklama: 'Alt parçanın sayısı azaltıldı' });
    const altLot = (await sorgular.partiLotlari(db, [x.hedefPartiId])).get(x.hedefPartiId);
    if (altLot !== undefined) await devirSoyu(db, kisiId, { ustParti: x.partiId, altLot, miktar: `-${miktar}`, hareketId });
    await besledigiEmreAyir(db, kisiId, x.hedefEmirId, g.malzemeId, al);
    ustte.set(x.hedefPartiId, ustte.get(x.hedefPartiId)! - al);
    eksik -= al;
    if (eksik <= 0n) return;
  }
}
