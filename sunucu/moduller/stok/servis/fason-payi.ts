import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { adimParcasininEmirleri, emrinAlabilecekleri } from './uretim.ts';

// 4758: fasona giden, firmadan dönen, aktarılan ve hurdaya düşen parça yalnız fason adımının emrinindir. Aynı kart ve statü bir istasyonda ya
// da firmada başka emirle yan yana durabilir; satın alma lotunda emri partiden okunmaz.
export interface FasonAdimi { uretimEmriId: number; isEmriId: number }
interface Satir { partiId: number | null; miktar: string; ayrilan: string; pay: string }

// Firmaya giriş ve çıkış hep emriyle yazılır: satırdan öteki emirlerin orada duranı düşülür. Emirsiz taşınan (elle düzeltme) alınabilir; öteki
// emrin kaydı bakiyeden büyük kalmışsa emrin kendi girdiği kadar yine alınır.
async function firmadakiPay(
  db: Db, b: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }, serbest: bigint, emirler: readonly number[],
): Promise<bigint> {
  const netler = await sorgular.yerdekiEmirNetleri(db, b);
  const topla = (kendi: boolean): bigint => netler.filter((n) => emirler.includes(n.uretimEmriId) === kendi).reduce((t, n) => t + binde(n.net), 0n);
  const kalan = serbest - topla(false), kendi = topla(true);
  const pay = kalan > kendi ? kalan : kendi;
  return pay < serbest ? pay : serbest;
}
const kendiEmirleri = async (db: Db, a: FasonAdimi): Promise<number[]> => [a.uretimEmriId, ...await emrinBirlesmisKollari(db, a.uretimEmriId)];
// Adımın parçasının partisi emrin, üste katılmış kollarının ya da (kolun ilk adımında) parçayı bırakan üst emrin olabilir.
export const fasonPartiEmirleri = async (db: Db, a: FasonAdimi): Promise<number[]> => [a.uretimEmriId, ...await adimParcasininEmirleri(db, a.uretimEmriId, a.isEmriId)];

// Yarı parçanın konumdaki satırları: istasyonda emrin payı ve hiçbir emre ayrılmamış kalan (sayımla aynı bölme, 4719); firmada emrin orada
// duranı. Başka emrin partisi hiç girmez.
export async function fasonYariSatirlari(
  db: Db, konumId: number, p: { malzemeId: number; statuId: number | null; emirPartisi: boolean }, a: FasonAdimi,
): Promise<Satir[]> {
  const emirler = await fasonPartiEmirleri(db, a);
  const satirlar = (await sorgular.konumdakiParcaBakiyeleri(db, konumId, p.malzemeId, p.statuId))
    .filter((b) => (b.partiEmriId === null ? !p.emirPartisi : emirler.includes(b.partiEmriId)));
  const serbest = (b: (typeof satirlar)[number]): bigint => binde(b.miktar) - binde(b.ayrilan);
  if (satirlar.length === 0) return [];
  if (await sorgular.konumFirmasi(db, konumId) !== null) {
    const kendi = await kendiEmirleri(db, a);
    const l: Satir[] = [];
    for (const b of satirlar) l.push({ ...b, pay: bindenMetin(await firmadakiPay(db, { malzemeId: p.malzemeId, konumId, partiId: b.partiId, statuId: p.statuId, kaliteDurumu: 'serbest' }, serbest(b), kendi)) });
    return l;
  }
  const alinabilir = await emrinAlabilecekleri(db, p.malzemeId, p.statuId, emirler,
    satirlar.map((b) => ({ konumId, partiId: b.partiId, partiEmriId: b.partiEmriId, donen: false, kaliteDurumu: 'serbest', serbest: bindenMetin(serbest(b)) })));
  // Kolun payı üstün ürettiği lotta değil, en eski ayrılmamış lotta görünebilir; sayımla aynı biçimde emrin oraya bıraktığı lot önce gider (4753).
  const kendi = new Set((await sorgular.emrinKonumdakiNeti(db, emirler, [], konumId, p.malzemeId, p.statuId)).map((n) => n.partiId));
  return [...alinabilir].sort(([x], [y]) => Number(kendi.has(y)) - Number(kendi.has(x)))
    .map(([partiId, pay]) => ({ ...satirlar.find((b) => b.partiId === partiId)!, pay: bindenMetin(pay) }));
}
// Emrin ürünü (girdisiz rota) emrin partisindedir; kolla üstün parçası aynı partide aynı firmada durabilir.
export async function fasonUrunSatirlari(db: Db, konumId: number, malzemeId: number, a: FasonAdimi) {
  const satirlar = await sorgular.istasyondakiEmirBakiyeleri(db, konumId, malzemeId, await fasonPartiEmirleri(db, a));
  const firmada = await sorgular.konumFirmasi(db, konumId) !== null;
  const kendi = firmada ? await kendiEmirleri(db, a) : [];
  const l: ((typeof satirlar)[number] & { pay: string })[] = [];
  for (const b of satirlar) {
    const serbest = binde(b.miktar) - binde(b.ayrilan);
    l.push({ ...b, pay: bindenMetin(firmada ? await firmadakiPay(db, { malzemeId, konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu }, serbest, kendi) : serbest) });
  }
  return l;
}
