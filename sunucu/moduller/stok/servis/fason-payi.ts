import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, kaliteSirasi, oncelikliSec } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, istemeyenUstler, paylaraBol } from './kol-emri.ts';
import { kaynakPaylari } from './rezerv-emri.ts';
import { adimParcasininEmirleri, emrinAlabilecekleri, type AlinabilirPay } from './uretim.ts';

// 4758: fasona giden, firmadan dönen, aktarılan ve hurdaya düşen parça yalnız fason adımının emrinindir. Aynı kart ve statü bir istasyonda ya
// da firmada başka emirle yan yana durabilir; satın alma lotunda emri partiden okunmaz.
// yalnizKendi (5051): onaylı fazla gönderimde parça, üst işin (ve orada payı duran kardeş partinin) payından alınmaz.
export interface FasonAdimi { uretimEmriId: number; isEmriId: number; yalnizKendi?: true }
// aileLotu: firmada, bölünen işin öteki emirlerinin lotu da okunur; onların adıyla duran pay yine düşülür.
interface FasonParcasi { malzemeId: number; statuId: number | null; emirPartisi: boolean; aileLotu?: true }
interface Satir { partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; pay: string }

// Firmaya giriş ve çıkış hep emriyle yazılır: satırdan öteki emirlerin orada duranı düşülür. Emirsiz taşınan (elle düzeltme) alınabilir; öteki
// emrin kaydı bakiyeden büyük kalmışsa emrin kendi girdiği kadar yine alınır. Kalite null: lotun bütün kaliteleri birlikte.
export async function firmadakiPay(
  db: Db, b: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu | null }, serbest: bigint, emirler: readonly number[],
): Promise<bigint> {
  const netler = [...await paylaraBol(db, await sorgular.yerdekiEmirNetleri(db, b))];
  const topla = (kendi: boolean): bigint => netler.filter(([e]) => emirler.includes(e) === kendi).reduce((t, [, net]) => t + net, 0n);
  const kalan = serbest - topla(false), kendi = topla(true);
  const pay = kalan > kendi ? kalan : kendi;
  return pay < serbest ? pay : serbest;
}
export const kendiEmirleri = async (db: Db, a: FasonAdimi): Promise<number[]> => [a.uretimEmriId, ...await emrinBirlesmisKollari(db, a.uretimEmriId)];
// Adımın parçasının partisi emrin, üste katılmış kollarının ya da (kolun ilk adımında) parçayı bırakan üst emrin olabilir.
export const fasonPartiEmirleri = async (db: Db, a: FasonAdimi): Promise<number[]> =>
  a.yalnizKendi === true ? kendiEmirleri(db, a) : [a.uretimEmriId, ...await adimParcasininEmirleri(db, a.uretimEmriId, a.isEmriId)];
// 5219: üst işte parçayı isteyen kalmamışsa onaylı fazla, emrin kendi parçasından sonra o üstün artanından gider.
export async function fazlaninUstleri(db: Db, a: FasonAdimi): Promise<number[]> {
  if (a.yalnizKendi !== true) return [];
  const [kendi, hepsi] = [await kendiEmirleri(db, a), await adimParcasininEmirleri(db, a.uretimEmriId, a.isEmriId)];
  return istemeyenUstler(db, [...new Set(hepsi)].filter((e) => !kendi.includes(e)), kendi);
}

// İstasyondan fasona giden kalite: serbest, sonra şartlı kabul. Karar bekleyen ve red parça fasona gitmez (5432).
export const FASON_KALITELERI: readonly KaliteDurumu[] = ['serbest', 'sartli'];
const BUTUN_KALITELER: readonly KaliteDurumu[] = [...FASON_KALITELERI, 'karar_bekliyor', 'red'];

// Yarı parçanın konumdaki satırları, istenen kalitelerin sırasıyla: istasyonda emrin payı ve hiçbir emre ayrılmamış kalan (sayımla aynı
// bölme, 4719); firmada emrin orada duranı. Başka emrin partisi hiç girmez. İstasyonda önce bütün satırlardaki kendi payı alınsın diye (4980)
// `istenen` verilince o kadarı sırasıyla ayrılır, satırların kalanı arkadan gelir.
export async function fasonYariSatirlari(
  db: Db, konumId: number, p: FasonParcasi, a: FasonAdimi, kaliteler: readonly KaliteDurumu[] = FASON_KALITELERI, istenen = 0n,
): Promise<Satir[]> {
  const firmada = await sorgular.firmaYeriMi(db, konumId);
  const emirler = [...await fasonPartiEmirleri(db, a), ...(firmada && p.aileLotu === true ? (await emirAilesi(db, [a.uretimEmriId])).uyeler : [])];
  const bakiyeler = await sorgular.konumdakiParcaBakiyeleri(db, konumId, p.malzemeId, p.statuId, firmada ? BUTUN_KALITELER : kaliteler);
  const emrinLotu = (b: { partiEmriId: number | null }): boolean => (b.partiEmriId === null ? !p.emirPartisi : emirler.includes(b.partiEmriId));
  // 5228: bölünen işin parçası sonraki adımlarda da üst işin lotundadır; firmada kolun kendi adıyla duranının lotu da okunur, pay aşağıda sınırlanır.
  const kolunLotlari = firmada && !bakiyeler.every(emrinLotu)
    ? new Set((await sorgular.emrinKonumdakiNeti(db, await kendiEmirleri(db, a), [], konumId, p.malzemeId, p.statuId)).map((n) => n.partiId)) : new Set<number | null>();
  const hepsi = bakiyeler.filter((b) => emrinLotu(b) || (b.partiEmriId !== null && kolunLotlari.has(b.partiId)));
  const satirlar = hepsi.filter((b) => kaliteler.includes(b.kaliteDurumu));
  const serbest = (b: (typeof satirlar)[number]): bigint => binde(b.miktar) - binde(b.ayrilan);
  if (satirlar.length === 0) return [];
  if (firmada) {
    // Kalitesi firmadayken değişen parça yeni kalitesinde emirsiz görünür; satır başına pay, öteki emrin parçasını da verirdi. Lotun
    // kaliteler toplamındaki pay sınırdır.
    const kendi = await kendiEmirleri(db, a);
    const lotPayi = new Map<number | null, bigint>();
    const l: Satir[] = [];
    for (const b of satirlar) {
      const yer = { malzemeId: p.malzemeId, konumId, partiId: b.partiId, statuId: p.statuId };
      const lot = lotPayi.get(b.partiId)
        ?? await firmadakiPay(db, { ...yer, kaliteDurumu: null }, hepsi.filter((x) => x.partiId === b.partiId).reduce((t, x) => t + serbest(x), 0n), kendi);
      const kendiPayi = await firmadakiPay(db, { ...yer, kaliteDurumu: b.kaliteDurumu }, serbest(b), kendi);
      const pay = kendiPayi < lot ? kendiPayi : lot;
      lotPayi.set(b.partiId, pay > 0n ? lot - pay : lot);
      l.push({ ...b, pay: bindenMetin(pay) });
    }
    // Emrin kendi lotu önce çıkar: dönüşte ona geçirilen parça, üst işin lotunda kalandan önce taşınır.
    const kendiLotu = new Set(satirlar.filter((b) => b.partiEmriId === a.uretimEmriId).map((b) => b.partiId));
    return l.sort((x, y) => Number(kendiLotu.has(y.partiId)) - Number(kendiLotu.has(x.partiId)));
  }
  // Kolun payı üstün ürettiği lotta değil, en eski ayrılmamış lotta görünebilir; sayımla aynı biçimde emrin oraya bıraktığı lot önce gider (4753).
  const kendi = new Set((await sorgular.emrinKonumdakiNeti(db, emirler, [], konumId, p.malzemeId, p.statuId)).map((n) => n.partiId));
  const l: Satir[] = [];
  let kalan = istenen;
  for (const kaliteDurumu of kaliteler) {
    const bu = satirlar.filter((b) => b.kaliteDurumu === kaliteDurumu);
    if (bu.length === 0) continue;
    const alinabilir = kaliteDurumu === 'serbest'
      ? await emrinAlabilecekleri(db, p.malzemeId, p.statuId, emirler,
        bu.map((b) => ({ konumId, partiId: b.partiId, partiEmriId: b.partiEmriId, donen: false, kaliteDurumu, serbest: bindenMetin(serbest(b)) })))
      : await kaliteliPaylar(db, { konumId, malzemeId: p.malzemeId, statuId: p.statuId, kaliteDurumu }, emirler, bu.map((b) => ({ partiId: b.partiId, partiEmriId: b.partiEmriId, serbest: serbest(b) })));
    const kendiLotu = (partiId: number | null): boolean => bu.some((b) => b.partiId === partiId && b.partiEmriId === a.uretimEmriId);
    const sirali = [...alinabilir].sort((x, y) => x.sira - y.sira || Number(kendiLotu(y.partiId)) - Number(kendiLotu(x.partiId)) || Number(kendi.has(y.partiId)) - Number(kendi.has(x.partiId)));
    const secim = oncelikliSec(sirali, kalan);
    kalan = secim.eksik;
    l.push(...secim.satirlar.map((x) => ({ ...bu.find((b) => b.partiId === x.partiId)!, pay: bindenMetin(x.miktar) })));
  }
  return l;
}
// Emrin firmada duran parçası, kalitesine bakılmadan: firmanın bütün konumları (yolda, fason) birlikte, en iyi kalite önce. Konum başına
// sıralansaydı ilk konumdaki red, ikincideki serbestten önce çıkardı.
export async function firmadakiYariSatirlari(
  db: Db, konumlar: readonly number[], p: FasonParcasi, a: FasonAdimi,
): Promise<(Satir & { konumId: number })[]> {
  const l: (Satir & { konumId: number })[] = [];
  for (const konumId of konumlar) l.push(...(await fasonYariSatirlari(db, konumId, p, a, BUTUN_KALITELER)).map((b) => ({ ...b, konumId })));
  return l.sort((x, y) => kaliteSirasi(x.kaliteDurumu, y.kaliteDurumu));
}
// İstasyondaki şartlı satırdan emrin alabileceği: emirsiz partide kendi parçası ve sahipsiz kalan (sepetle aynı bölme), kendi partisinde hepsi.
async function kaliteliPaylar(
  db: Db, yer: { konumId: number; malzemeId: number; statuId: number | null; kaliteDurumu: KaliteDurumu }, emirler: readonly number[],
  satirlar: readonly { partiId: number | null; partiEmriId: number | null; serbest: bigint }[],
): Promise<AlinabilirPay[]> {
  const bolunur = (b: (typeof satirlar)[number]): boolean => yer.statuId !== null && b.partiEmriId === null && b.serbest > 0n;
  const kaynak = (b: (typeof satirlar)[number]) => ({ ...yer, partiId: b.partiId, serbest: bindenMetin(b.serbest) });
  const pay = await kaynakPaylari(db, satirlar.filter(bolunur).map(kaynak));
  return satirlar.flatMap((b): AlinabilirPay[] => (!bolunur(b) ? [{ partiId: b.partiId, sira: b.partiEmriId !== null ? 0 : 2, miktar: b.serbest }]
    : pay(kaynak(b)).filter((x) => x.uretimEmriId === null || emirler.includes(x.uretimEmriId)).map((x) => ({ partiId: b.partiId, sira: x.uretimEmriId === null ? 2 : x.uretimEmriId === emirler[0] ? 0 : 1, miktar: x.miktar }))));
}
// Emrin ürünü (girdisiz rota) emrin partisindedir; kolla üstün parçası aynı partide aynı firmada durabilir. Firmadan önce serbest çıkar.
export async function fasonUrunSatirlari(db: Db, konumId: number, malzemeId: number, a: FasonAdimi) {
  const satirlar = await sorgular.istasyondakiEmirBakiyeleri(db, konumId, malzemeId, await fasonPartiEmirleri(db, a));
  const firmada = await sorgular.firmaYeriMi(db, konumId);
  const kendi = firmada ? await kendiEmirleri(db, a) : [];
  const l: ((typeof satirlar)[number] & { pay: string })[] = [];
  for (const b of satirlar) {
    const serbest = binde(b.miktar) - binde(b.ayrilan);
    l.push({ ...b, pay: bindenMetin(firmada ? await firmadakiPay(db, { malzemeId, konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu }, serbest, kendi) : serbest) });
  }
  if (!firmada) return l;
  const okunan = new Set(satirlar.map((b) => b.partiId));
  for (const b of await fasonYariSatirlari(db, konumId, { malzemeId, statuId: null, emirPartisi: true }, a, BUTUN_KALITELER)) {
    if (b.partiId !== null && !okunan.has(b.partiId)) l.push({ ...b, partiId: b.partiId, statuId: null });
  }
  return l.sort((x, y) => kaliteSirasi(x.kaliteDurumu, y.kaliteDurumu));
}
