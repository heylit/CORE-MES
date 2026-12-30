import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import {
  adimliEmirAyrintisi,
  emirDurumlari,
  emirlerinAdimIstasyonlari,
  emirlerinBirlesmisKollari,
  bekleyenHataliKollari,
  birakilanHataliKollari,
  hataliKolKokleri,
  planlamaKollarininUstleri,
} from '../../uretim-emirleri/disari.ts';
import { durandanArtan } from '../artan-kurallar.ts';
import {
  type AileHakki,
  type EmirPayi,
  binde,
  bindenMetin,
  emirsizStatuPaylari,
  kolEksisiUstten,
  planaSayilirMi,
  sartliSatirPaylari,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { BakiyeHam } from '../sorgular.ts';
import { biraktigiPay } from './birakilan-parca.ts';
import { emirAilesi, emirleriyle, type EmirAilesi } from './kol-emri.ts';
import { lotsuzEksiler, type LotsuzEksi } from './lotsuz-eksi.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { artanDefteri, type ArtanDefteri } from './artan-defteri.ts';
import { sartliPaylari, type SartliPaylar } from './sartli-pay.ts';
import type { KapaliIs } from './kapali-is.ts';
import { adimGirdiPayi } from './uretim.ts';

// Bakiye numeric(14,3) metni gibi üç haneli yazılır: serbest ve yolda bakiye satırıyla aynı biçimde döner.
export function ucHane(b: bigint): string {
  const [tam, kesir = ''] = bindenMetin(b).split('.');
  return `${tam}.${kesir.padEnd(3, '0')}`;
}
// Yoldaki teslim kaynağında ayrılmıştır (kart #1410): konumdaki satırlar serbest miktarla verilir, yoldaki ayrıca yazılır.
export async function konumdakiSerbest(db: Db, konumId: number): Promise<(BakiyeHam & { yolda: string })[]> {
  const yolda = await sorgular.konumdakiYoldaAyrilanlar(db, konumId);
  return (await emirleriyle(db, await sorgular.konumunIsBakiyeleri(db, konumId))).flatMap((x) => {
    const y = binde(yolda.find((t) => t.malzemeId === x.malzemeId && t.partiId === x.partiId && t.statuId === x.statuId && t.kaliteDurumu === x.kaliteDurumu)?.miktar ?? '0');
    const serbest = binde(x.miktar) - y;
    return binde(x.miktar) > 0n ? [{ ...x, miktar: ucHane(serbest > 0n ? serbest : 0n), yolda: ucHane(y) }] : [];
  });
}
// 4700: açık emirlerin statülü serbest satırlardaki kendi parçası ve oradan yola çıkardığı. Üste birleşmiş kolun hareketi üst emrindir (4335).
// gelen: emrin o konuma aynı hâlde başka yerden getirdiği; konumun bütün lotları birlikte (lot numarası orada değişebilir).
export type PaySatiri = Pick<BakiyeHam, 'id' | 'malzemeId' | 'konumId' | 'konumKod' | 'partiId' | 'statuId' | 'miktar'>;
// ugradi: emrin satırda hareketi var; neti sıfıra inmiş olabilir.
export interface EmirNeti { net: bigint; yolda: bigint; gelen: bigint; ugradi: boolean }
export type EmirNetleri = (satir: Pick<PaySatiri, 'malzemeId' | 'konumId' | 'partiId' | 'statuId'>, uretimEmriId: number) => EmirNeti;
export async function emirNetleri(db: Db, malzemeler: readonly number[], emirler: readonly number[], ustleri: EmirAilesi['ustleri'] = () => []): Promise<EmirNetleri> {
  const ust = new Map(emirler.map((id) => [id, id]));
  // Kolun kolu da listede olabilir: her hareket katılmamış en yakın emrindir.
  const kollar = await emirlerinBirlesmisKollari(db, emirler);
  const katilmis = new Set([...kollar.values()].flat());
  for (const [emir, l] of kollar) if (!katilmis.has(emir)) for (const kol of l) ust.set(kol, emir);
  const satirNo = (x: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null }): string => [x.malzemeId, x.konumId, x.partiId, x.statuId].join(':');
  const yerNo = (x: { malzemeId: number; konumId: number; statuId: number | null }, emir: number): string => [x.malzemeId, x.konumId, x.statuId, emir].join(':');
  const [netler, yolda, gelen] = [new Map<string, Map<number, bigint>>(), new Map<string, bigint>(), new Map<string, bigint>()];
  for (const x of await sorgular.emirlerinSatirNetleri(db, malzemeler, [...ust.keys()])) {
    const [satir, emir] = [satirNo(x), ust.get(x.uretimEmriId)!];
    const m = netler.get(satir) ?? new Map<number, bigint>();
    netler.set(satir, m.set(emir, (m.get(emir) ?? 0n) + binde(x.net)));
    yolda.set(`${satir}:${String(emir)}`, (yolda.get(`${satir}:${String(emir)}`) ?? 0n) + binde(x.yolda));
    gelen.set(yerNo(x, emir), (gelen.get(yerNo(x, emir)) ?? 0n) + binde(x.gelen));
  }
  for (const [satir, m] of netler) netler.set(satir, kolEksisiUstten(m, ustleri));
  return (x, emir) => ({ net: netler.get(satirNo(x))?.get(emir) ?? 0n, yolda: yolda.get(`${satirNo(x)}:${String(emir)}`) ?? 0n, gelen: gelen.get(yerNo(x, emir)) ?? 0n,
    ugradi: netler.get(satirNo(x))?.has(emir) === true });
}
// 4823: emrin red ve karar bekleyen parçası kullanılabilir stokta sayılmaz; ayrılanından da düşülür, yoksa o ayrılan başka emrin ya da kimsenin
// parçasını tutar. Kayıtlı ayrılan değişmez: parça sayılınca, reddi kalkınca ya da karantinadan çıkınca sonuç kendiliğinden doğrudur. Statüsüz
// ayrılan depodaki stoktandır (istasyona verilirken düşer), ona uygulanmaz.
export interface Rezerv { malzemeId: number; statuId: number | null; uretimEmriId: number; miktar: string }
const rezervAnahtari = (x: { malzemeId: number; statuId: number | null; uretimEmriId: number }): string => [x.malzemeId, x.statuId, x.uretimEmriId].join(':');
export async function kullanilabilirRezervler<T extends Rezerv>(db: Db, rezervler: readonly T[]): Promise<T[]> {
  const statulu = rezervler.filter((r) => r.statuId !== null);
  if (statulu.length === 0) return [...rezervler];
  const emirler = [...new Set(statulu.map((r) => r.uretimEmriId))];
  const kollar = await hataliKolKokleri(db, emirler);
  const kokler = new Map(kollar.map((x) => [x.emirId, x.kokEmirId]));
  // Ailenin öteki üyesinin reddi de okunur: karşıladığı üyenin değil, parçası eksik kalan üyenin ayrılanından düşer.
  const kapali = await sorgular.emirlerinKullanilamayani(db, [...new Set(statulu.map((r) => r.malzemeId))], null);
  if (kapali.length === 0) return [...rezervler];
  const kapaliAdet = new Map(kapali.map((x) => [rezervAnahtari(x), binde(x.miktar)]));
  await hataliPayiniKolaYaz(db, kapaliAdet);
  await kendiParcasiDuraniKoru(db, kapali, kapaliAdet);
  const kalan = new Map(rezervler.map((r) => {
    const m = binde(r.miktar) - (r.statuId === null ? 0n : kapaliAdet.get(rezervAnahtari(r)) ?? 0n);
    return [r, m > 0n ? m : 0n] as const;
  }));
  await kolunReddiniTasi(db, statulu, kalan, kollar, kapaliAdet);
  await bolunenKolunReddiniTasi(db, statulu, kalan, kollar, kapaliAdet);
  await hataliKollariDus(db, statulu, kalan, kokler, kapaliAdet);
  return rezervler.flatMap((r) => {
    const m = kalan.get(r)!;
    return m > 0n ? [{ ...r, miktar: bindenMetin(m) }] : [];
  });
}
// 5349: kararı bekleyen hatalı parçanın payı ayrıldığı işin partisinde durur ama ayrılanı kolundadır; kolunkinden düşer. Yoksa kolun ayrılanı
// sağlam parçayı tutar, kararı verilen öteki parça hakkını bulamaz.
async function hataliPayiniKolaYaz(db: Db, kapali: Map<string, bigint>): Promise<void> {
  const malzemeler = [...new Set([...kapali.keys()].map((k) => Number(k.split(':')[0])))];
  const paylar = await sorgular.hataliPaylari(db, malzemeler);
  if (paylar.length === 0) return;
  const kollar = new Map((await bekleyenHataliKollari(db, [...new Set(paylar.map((x) => x.kayitId))])).map((x) => [x.kayitId, x.kolEmirId]));
  for (const x of paylar) {
    const kol = kollar.get(x.kayitId);
    if (kol === undefined) continue;
    const [isin, kolun, m] = [rezervAnahtari(x), rezervAnahtari({ ...x, uretimEmriId: kol }), binde(x.miktar)];
    kapali.set(isin, (kapali.get(isin) ?? 0n) - m);
    kapali.set(kolun, (kapali.get(kolun) ?? 0n) + m);
  }
}
// 5116: kolun kendi adıyla taşınmış sağlam parçası onun ayrılanını karşılar; adına başka yerde yazılan red ondan değil, ailede sağlamı eksik kalan
// üyeden (önce ana emir) düşer. Yoksa kol önündeki kendi parçasını sayamazdı. Düşülen toplam değişmez; karşılayacak üye yoksa kolda kalır.
async function kendiParcasiDuraniKoru(db: Db, redler: readonly { malzemeId: number; statuId: number; uretimEmriId: number }[], kapali: Map<string, bigint>): Promise<void> {
  const { uyeler, ustleri } = await emirAilesi(db, [...new Set(redler.map((x) => x.uretimEmriId))]);
  const bolunmus = redler.filter((x) => uyeler.includes(x.uretimEmriId));
  if (bolunmus.length === 0) return;
  const malzemeler = [...new Set(bolunmus.map((x) => x.malzemeId))];
  const redYerleri = new Set((await sorgular.kullanilamayanYerler(db, malzemeler)).map((x) => [x.malzemeId, x.statuId, x.konumId].join(':')));
  const hatalilar = new Set((await hataliKolKokleri(db, uyeler)).map((x) => x.emirId));
  const ayrilanlar = new Map((await sorgular.rezerveler(db, malzemeler)).filter((r) => uyeler.includes(r.uretimEmriId)).map((r) => [rezervAnahtari(r), binde(r.miktar)]));
  const netler = await sorgular.emirlerinSatirNetleri(db, malzemeler, uyeler);
  const duran = new Map<string, bigint>();
  const ekle = (n: (typeof netler)[number], m: bigint): void => { if (m > 0n) duran.set(rezervAnahtari(n), (duran.get(rezervAnahtari(n)) ?? 0n) + m); };
  for (const n of netler) if (ustleri(n.uretimEmriId).length > 0) ekle(n, binde(n.net));
  // Ana emrin adıyla kolların parçası da durur: onda yalnız, red bulunmayan yere kendi adıyla getirilen sayılır; kolların oradan aldığı ve
  // beklediği düşülür. Kol, ana emrin kendi adımına getirdiğini en son bekler: önce ana emrin adıyla başka yerde duran (oradaki red
  // de kollarındır).
  const adimYerleri = await kollarinAdimYerleri(db, { uyeler });
  type Net = (typeof netler)[number];
  const ayniHal = (x: Net, y: Net): boolean => x.malzemeId === y.malzemeId && x.statuId === y.statuId;
  const yeri = (n: Net): string => [n.malzemeId, n.statuId, n.konumId].join(':');
  const topla = (l: readonly bigint[]): bigint => l.reduce((t, m) => t + (m > 0n ? m : 0n), 0n);
  const kollarin = new Map<string, bigint>();
  for (const n of netler) {
    if (ustleri(n.uretimEmriId).length > 0 || redYerleri.has(yeri(n)) || binde(n.net) <= 0n) continue;
    const [net, gelen, anahtar] = [binde(n.net), binde(n.gelen), `${yeri(n)}:${String(n.uretimEmriId)}`];
    const kollari = uyeler.filter((e) => ustleri(e).includes(n.uretimEmriId));
    const bekledigi = (l: readonly number[]): bigint => topla(l.map((e) => { const k = rezervAnahtari({ ...n, uretimEmriId: e }); return (ayrilanlar.get(k) ?? 0n) - (duran.get(k) ?? 0n); }));
    const aldigi = (burada: boolean): bigint => topla(netler.filter((x) => kollari.includes(x.uretimEmriId) && ayniHal(x, n) && (x.konumId === n.konumId) === burada).map((x) => -binde(x.net)));
    const dusulen = (): bigint => {
      const ustunYeri = kollari.filter((e) => adimYerleri.ust(e, n.uretimEmriId) === n.konumId);
      const baskaYerde = topla(netler.filter((x) => x.uretimEmriId === n.uretimEmriId && ayniHal(x, n) && x.konumId !== n.konumId).map((x) => binde(x.net)))
        + topla([n.uretimEmriId, ...kollari].map((e) => kapali.get(rezervAnahtari({ ...n, uretimEmriId: e })) ?? 0n)) - aldigi(false);
      return aldigi(true) + bekledigi(kollari.filter((e) => !ustunYeri.includes(e) && adimYerleri.kol(e) === n.konumId)) + topla([bekledigi(ustunYeri) - topla([baskaYerde])]);
    };
    const kalan = net - (kollarin.get(anahtar) ?? dusulen());
    kollarin.set(anahtar, kalan < 0n ? -kalan : 0n);
    ekle(n, gelen < kalan ? gelen : kalan);
  }
  const kendi = (k: string): bigint => { const [a, d] = [ayrilanlar.get(k) ?? 0n, duran.get(k) ?? 0n]; return d < a ? d : a; };
  for (const x of bolunmus) {
    const k = rezervAnahtari(x);
    if (hatalilar.has(x.uretimEmriId) || kendi(k) <= 0n) continue;
    let fazla = kapali.get(k)! - ((ayrilanlar.get(k) ?? 0n) - kendi(k));
    const kok = ustleri(x.uretimEmriId).at(-1) ?? x.uretimEmriId;
    const alacaklar = uyeler.filter((e) => e !== x.uretimEmriId && !hatalilar.has(e) && (e === kok || ustleri(e).at(-1) === kok)).sort((a, b) => Number(b === kok) - Number(a === kok) || a - b);
    for (const e of alacaklar) {
      if (fazla <= 0n) break;
      const y = rezervAnahtari({ ...x, uretimEmriId: e });
      const yer = (ayrilanlar.get(y) ?? 0n) - kendi(y) - (kapali.get(y) ?? 0n);
      const m = yer < fazla ? yer : fazla;
      if (m <= 0n) continue;
      kapali.set(y, (kapali.get(y) ?? 0n) + m);
      kapali.set(k, kapali.get(k)! - m);
      fazla -= m;
    }
  }
}
// Hatalı ayrılan parçanın ayrılanı kola geçer, stoktaki hareketi ana emirde kalır. Reddedilmiş lottan ayrılıp karar bekleyen parçanın reddi
// kolundur: ana emirden değil kolun ayrılanından düşülür. Yoksa ayıklanıp kabul edilen lotun parçası ana emirde eksik, kolda fazla görünür ve
// sayım ayrılan red parçayı da alırdı (4816). Taşınan kısım `kapali`da ana emirden düşer.
async function kolunReddiniTasi<T extends Rezerv>(
  db: Db, rezervler: readonly T[], kalan: Map<T, bigint>, kollar: readonly { emirId: number; kokEmirId: number; bekleyen: string | null }[], kapali: Map<string, bigint>,
): Promise<void> {
  const bekleyen = kollar.flatMap((k) => (k.bekleyen === null ? [] : [{ ...k, bekleyen: k.bekleyen }]));
  if (bekleyen.length === 0) return;
  const redler = new Map((await sorgular.koklerinLotReddi(db, [...new Set(rezervler.map((r) => r.malzemeId))], bekleyen)).map((x) => [rezervAnahtari({ ...x, uretimEmriId: x.emirId }), binde(x.miktar)]));
  const tasinan = new Map<string, bigint>();
  const kokler = new Map(bekleyen.map((k) => [k.emirId, k.kokEmirId]));
  for (const r of [...rezervler].sort((a, b) => a.uretimEmriId - b.uretimEmriId)) {
    const kok = kokler.get(r.uretimEmriId);
    if (kok === undefined) continue;
    const a = rezervAnahtari({ ...r, uretimEmriId: kok }), once = tasinan.get(a) ?? 0n;
    const m = [kalan.get(r)!, (redler.get(rezervAnahtari(r)) ?? 0n) - once, kapali.get(a) ?? 0n].reduce((x, y) => (y < x ? y : x));
    if (m <= 0n) continue;
    tasinan.set(a, once + m);
    kapali.set(a, kapali.get(a)! - m);
    kalan.set(r, kalan.get(r)! - m);
  }
  tasinaninKalani(rezervler, kalan, kapali, tasinan);
}
// 5641: iş, lotu reddedildikten sonra bölündüyse kolun parçası da üst işin adıyla reddedilmiştir. Üst iş kendi payını kabul edince kalan red kolundur:
// üstten değil, kolun ayrılanından düşer. Yoksa kabul edilen parçayı kolun ayrılanı tutar, üst işin sayımı kolun reddedilmiş parçasını alır.
// Kolun kendi kararıyla kalkan, henüz saymadığı kadar, reddinden düşülür. Kolda ayrılıp karar bekleyen parça da kolun payındandır ve kolun
// kırmızısından ayrılır: red önce onun ayrılanından düşer.
async function bolunenKolunReddiniTasi<T extends Rezerv>(
  db: Db, rezervler: readonly T[], kalan: Map<T, bigint>, kollar: readonly { emirId: number; kokEmirId: number; bekleyen: string | null }[], kapali: Map<string, bigint>,
): Promise<void> {
  const ustler = await planlamaKollarininUstleri(db, [...new Set([...rezervler.map((r) => r.uretimEmriId), ...kollar.map((k) => k.kokEmirId)])]);
  if (ustler.length === 0) return;
  const tasinan = new Map<string, bigint>();
  for (const x of await sorgular.planlamaKollarininReddi(db, [...new Set(rezervler.map((r) => r.malzemeId))], ustler)) {
    const a = rezervAnahtari({ ...x, uretimEmriId: x.ustEmirId });
    const hatalilar = kollar.filter((k) => k.kokEmirId === x.emirId), ayrilan = (karari: boolean): number[] => hatalilar.filter((k) => (k.bekleyen === null) === karari).map((k) => k.emirId);
    const payi = [...ayrilan(false), x.emirId, ...ayrilan(true)]
      .flatMap((e) => rezervler.find((y) => rezervAnahtari(y) === rezervAnahtari({ ...x, uretimEmriId: e })) ?? []);
    if (payi.length === 0 || x.statuId === null || (kapali.get(a) ?? 0n) <= 0n) continue;
    let kirmizi = payi.reduce((t, r) => t + binde(r.miktar), 0n);
    // Bölünürken kolun lotuna geçen serbest parça da reddin dışındadır (5500); kabulle kalkıp geçen iki kez sayılmaz.
    const gecen = (await sorgular.lotlaraGecen(db, [x.emirId])).filter((y) => y.malzemeId === x.malzemeId && y.statuId === x.statuId).reduce((t, y) => t + binde(y.miktar), 0n);
    let sayilmamis = gecen > binde(x.kalkan) ? gecen : binde(x.kalkan);
    if (sayilmamis > 0n) {
      for (const e of [x.emirId, ...(await birakilanHataliKollari(db, x.emirId)).map((k) => k.emirId)]) sayilmamis -= binde(await sorgular.emrinStatudenIlerlettigi(db, e, x.malzemeId, x.statuId));
      if (sayilmamis > 0n) kirmizi -= sayilmamis;
    }
    for (const r of payi) {
      const once = tasinan.get(a) ?? 0n;
      const m = [kalan.get(r)!, kirmizi, binde(x.miktar) - once, kapali.get(a)!].reduce((p, y) => (y < p ? y : p));
      if (m <= 0n) continue;
      kirmizi -= m;
      tasinan.set(a, once + m);
      kapali.set(a, kapali.get(a)! - m);
      kalan.set(r, kalan.get(r)! - m);
    }
  }
  tasinaninKalani(rezervler, kalan, kapali, tasinan);
}
function tasinaninKalani<T extends Rezerv>(rezervler: readonly T[], kalan: Map<T, bigint>, kapali: ReadonlyMap<string, bigint>, tasinan: ReadonlyMap<string, bigint>): void {
  for (const r of rezervler) {
    const a = rezervAnahtari(r);
    if (!tasinan.has(a)) continue;
    const m = binde(r.miktar) - kapali.get(a)!;
    kalan.set(r, m > 0n ? m : 0n);
  }
}
// Kalanda ana emrin kullanılamayanı kendi ayrılanını yine aşarsa kolların ayrılanı, ailenin serbestteki parçası kadar sayılır.
async function hataliKollariDus<T extends Rezerv>(
  db: Db, rezervler: readonly T[], kalan: Map<T, bigint>, kokler: ReadonlyMap<number, number>, kapali: ReadonlyMap<string, bigint>,
): Promise<void> {
  const kayitli = new Map(rezervler.map((r) => [rezervAnahtari(r), binde(r.miktar)]));
  const gruplar = new Map<string, { malzemeId: number; statuId: number | null; kok: number; kollar: T[] }>();
  for (const r of rezervler) {
    const kok = kokler.get(r.uretimEmriId);
    if (kok === undefined) continue;
    const a = rezervAnahtari({ ...r, uretimEmriId: kok });
    if ((kapali.get(a) ?? 0n) <= (kayitli.get(a) ?? 0n)) continue;
    const g = gruplar.get(a) ?? { malzemeId: r.malzemeId, statuId: r.statuId, kok, kollar: [] };
    g.kollar.push(r);
    gruplar.set(a, g);
  }
  for (const g of gruplar.values()) {
    const aile = [g.kok, ...g.kollar.map((r) => r.uretimEmriId)];
    const birlesmis = [...(await emirlerinBirlesmisKollari(db, aile)).values()].flat();
    const serbest = (await sorgular.emirlerinSatirNetleri(db, [g.malzemeId], [...new Set([...aile, ...birlesmis])])).filter((x) => x.statuId === g.statuId).reduce((t, x) => t + binde(x.net), 0n);
    let duran = serbest > 0n ? serbest : 0n;
    for (const r of g.kollar) {
      const m = kalan.get(r)!;
      const sayilan = m < duran ? m : duran;
      kalan.set(r, sayilan);
      duran -= sayilan;
    }
  }
}
const acikDurum = (durum: string | undefined): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum ?? '');
// 4481 D2: partisinin emri olmayan statülü satır açık emirlerin rezervi kadar o emirlerin satırlarına bölünür; payın dağılımı bütün
// konumlardaki emirsiz satırlar üzerindendir (emirsizStatuPaylari). Kalan emirsiz kalır (rota dışı). Statüsüz, kalite
// kararı bekleyen ve red satır bölünmez; şartlı satır rezervle değil emirlerin oradaki kendi parçasıyla bölünür. Yoldaki teslim önce kendi emrinin payından düşer (4700), yoksa başka emrin
// parçası onunmuş gibi görünür; satırın serbesti (yolda düşülmüş) payları sırayla karşılar.
// baskaYerde: emrin burada ürettiği parça emirsiz hareketle başka konuma gidince payı da oradaki satıra geçer; satır ürettiğinden az
// gösterir, eksik kısmın yeri yazılır. Emriyle taşınan parça orada kendi parçasıdır, buraya yazılmaz.
export interface RezervPayi { rezervPayi?: true; baskaYerde?: { konumKod: string; miktar: string }[] }
const emirsizKalite = (kalite: KaliteDurumu) => (x: BakiyeHam): boolean => x.uretimEmriId === null && x.statuId !== null && x.kaliteDurumu === kalite;
const aday = emirsizKalite('serbest');
const sartliAday = emirsizKalite('sartli');
interface StatuPayi { malzemeId: number; statuId: number; uretimEmriId: number; pay: bigint; eksi: bigint }
// 4975: lotsuz satırda bir emrin eksisi ötekinin parçasını gizler: paylaşılan miktar satırın gösterdiğiyle örttüğünün toplamıdır. Satır bütünüyle
// örtülmüşse bakiye satırı yoktur, parçalar yine oradadır. Ekranda bölünen miktar kayıttaki kadar kalır.
export type GizliSatir = Pick<LotsuzEksi, 'malzemeId' | 'konumId' | 'statuId' | 'ortulen'> & { konumKod?: string };
export function ortulenleriyle(satirlar: readonly BakiyeHam[], lotsuzlar: readonly GizliSatir[]): PaySatiri[] {
  const satiri = (y: GizliSatir) => (x: PaySatiri): boolean => x.partiId === null && x.malzemeId === y.malzemeId && x.konumId === y.konumId && x.statuId === y.statuId;
  const olan = satirlar.map((x) => { const y = lotsuzlar.find((l) => satiri(l)(x)); return y === undefined ? x : { ...x, miktar: ucHane(binde(x.miktar) + y.ortulen) }; });
  return [...olan, ...lotsuzlar.flatMap((y, i) => (satirlar.some(satiri(y)) ? [] : [{ id: -1 - i, malzemeId: y.malzemeId, konumId: y.konumId, konumKod: y.konumKod ?? '', partiId: null, statuId: y.statuId, miktar: ucHane(y.ortulen) }]))];
}
export const eksiToplamlari = (yerler: readonly LotsuzEksi[]): Map<number, bigint> => {
  const m = new Map<number, bigint>();
  for (const y of yerler) for (const [emir, eksi] of y.eksiler) m.set(emir, (m.get(emir) ?? 0n) + eksi);
  return m;
};
interface EmirPaylari { netler: EmirNetleri; sartli: SartliPaylar; paylar: Map<number, EmirPayi[]>; dagitilan: { yer: PaySatiri; pay: EmirPayi }[]; toplamlar: StatuPayi[]; ustLotunda: Map<string, bigint> }
// kol: kolun, üst emrin adıyla duran parçayı alacağı ilk adımının konumu; ust: aynı adımın üst emirdeki konumu.
// tasinan: kol ayrıldıktan sonra üst emrin satıra kendi adıyla getirdiği.
type YeriSatiri = Pick<PaySatiri, 'malzemeId' | 'konumId' | 'partiId' | 'statuId'>;
interface AdimYerleri { kol: (kol: number) => number | undefined; ust: (kol: number, ust: number) => number | undefined }
type Tasinanlar = (x: YeriSatiri, kol: number, ust: number) => bigint;
async function kollarinAdimYerleri(db: Db, aile: Pick<EmirAilesi, 'uyeler'>): Promise<AdimYerleri> {
  const adimlar = await emirlerinAdimIstasyonlari(db, aile.uyeler);
  const istasyonlar = [...new Set([...adimlar.values()].flatMap((a) => a.adimlar.flatMap((x) => x.istasyon?.id ?? [])))];
  const konumlar = new Map((istasyonlar.length === 0 ? [] : await sorgular.istasyonKonumlari(db, istasyonlar)).map((x) => [x.istasyonId, x.konumId]));
  const ilkAdim = (kol: number) => (adimlar.get(kol)?.adimlar ?? []).filter((x) => !x.ugramaz).sort((x, y) => x.sira - y.sira)[0];
  const ilkler = new Map(aile.uyeler.map((e) => [e, ilkAdim(e)]));
  return {
    kol: (kol) => konumlar.get(ilkler.get(kol)?.istasyon?.id ?? 0),
    ust: (kol, ust) => konumlar.get(adimlar.get(ust)?.adimlar.find((x) => x.opNo === ilkler.get(kol)?.opNo)?.istasyon?.id ?? 0),
  };
}
async function tasinanlar(db: Db, malzemeler: readonly number[], kollar: readonly number[], aile: EmirAilesi): Promise<Tasinanlar> {
  const ustler = [...new Set(kollar.flatMap((e) => aile.ustleri(e)))];
  const katilanlar = await emirlerinBirlesmisKollari(db, ustler);
  const ciftler = kollar.flatMap((kol) => aile.ustleri(kol).flatMap((ust) => [ust, ...katilanlar.get(ust) ?? []].filter((e) => e !== kol).map((emir) => ({ ust, emir, kol, ayrilma: aile.ayrilma(kol)! }))));
  const no = (x: YeriSatiri, kol: number, ust: number): string => [x.malzemeId, x.statuId, x.konumId, x.partiId, kol, ust].join(':');
  const m = new Map((await sorgular.ayrilmadanSonraGelenler(db, malzemeler, ciftler)).map((x) => [no(x, x.kol, x.ust), binde(x.yeni)]));
  return (x, kol, ust) => m.get(no(x, kol, ust)) ?? 0n;
}
// 4822: bölünen adımın parçası üst emrin adıyla durur (4748). Kol onu teslim almadan saymışsa eksi kolundur; payı, üstün o satırlarda duran ve
// üstün kendi payına (ayrılanı, eksisi) girmeyen parçasından gelir. 4980: kolun almadığı parçası da üstün satırlarında kolun adına ayrılır, yoksa
// üst kendi aldığını değil kolun bıraktığını kullanır görünür. Sıra: kolun yola çıkardığı, hatalı ayrıldığı istasyon, üretildiği yerde duran, en son
// üstün teslim aldığı; aynı sıradakilerde yenisinden (eskisi üstte kalır). 5226: kol ayrıldıktan sonra üstün başka yere götürdüğü üstündür, kola en son
// o verilir; yoksa üst, aynı yerden bir de kolun parçasını götürür. 5230: götürdüğünün sahipsiz karşılığı aynı lotta üstün geçtiği yerde duruyorsa üst
// sahipsizi götürmüştür: kola oradaki verilir, götürülen gittiği yerde sahipsiz kalır.
function kollariniPaylastir(
  yerler: readonly PaySatiri[], talepler: { uretimEmriId: number; miktar: bigint; eksi: bigint }[], kendi: ReadonlyMap<number, Map<number, bigint>>, netler: EmirNetleri,
  aile: EmirAilesi, ayrildigiKonum: (emir: number) => number | null, eksiHaklari: ReadonlyMap<number, bigint>, adimYerleri: AdimYerleri | null, tasinan: Tasinanlar,
  istasyonMu: (konumId: number) => boolean, sahipsiz: (x: PaySatiri) => bigint,
): void {
  const { ustleri } = aile;
  const art = (x: bigint): bigint => (x > 0n ? x : 0n);
  const kucuk = (...l: bigint[]): bigint => l.reduce((a, b) => (b < a ? b : a));
  const dolu = yerler.filter((x) => binde(x.miktar) > 0n);
  const yeniden = [...dolu].reverse();
  const verilen = new Map<string, bigint>();
  const degisen = new Map<number, bigint>();
  const duran = (x: PaySatiri, e: number): bigint => art(netler(x, e).net - (verilen.get(`${String(x.id)}:${String(e)}`) ?? 0n));
  const uretilen = (x: PaySatiri, e: number): bigint => art(dolu.reduce((t, y) => (y.konumId === x.konumId ? t + duran(y, e) : t), 0n) - art(netler(x, e).gelen));
  const artan = (e: number): bigint => dolu.reduce((t, x) => t + duran(x, e), 0n) - art(talepler.find((r) => r.uretimEmriId === e)?.miktar ?? 0n);
  // 5082: fazla sayımın eksisi, aynı işin öteki emirlerine ayrılmış ve hâlâ üstün adıyla duran parçadan karşılanmaz.
  const karsilanan = new Map<number, bigint>();
  // Ayrılan, işin parçasından fazlaysa (müdür başka işin bıraktığını verdi) fazlası işin dışında kalan parçadan gelir. Boş parça, bölünmüş işlere bir
  // kez paylaştırılır; ikisine birden sayılsa birinin kolu kardeşinin parçasını alırdı.
  const koku = (e: number): number => ustleri(e).at(-1) ?? e;
  const isinParcasi = new Map<number, bigint>();
  for (const e of aile.uyeler) isinParcasi.set(koku(e), (isinParcasi.get(koku(e)) ?? 0n) + dolu.reduce((t, x) => t + art(netler(x, e).net), 0n));
  const isinTalebi = new Map<number, bigint>();
  for (const r of talepler) if (aile.uyeler.includes(r.uretimEmriId)) isinTalebi.set(koku(r.uretimEmriId), (isinTalebi.get(koku(r.uretimEmriId)) ?? 0n) + art(r.miktar) + r.eksi);
  let bos = art(dolu.reduce((t, x) => t + binde(x.miktar), 0n) - [...isinParcasi.values()].reduce((t, m) => t + m, 0n)
    - talepler.reduce((t, r) => (aile.uyeler.includes(r.uretimEmriId) ? t : t + art(r.miktar) + r.eksi), 0n));
  const disarida = new Map<number, bigint>();
  for (const [kok, talep] of isinTalebi) {
    const al = kucuk(bos, art(talep - (isinParcasi.get(kok) ?? 0n)));
    disarida.set(kok, al);
    bos -= al;
  }
  const kollarinAyrilani = (ust: number, haric: number): bigint => art(talepler.reduce((t, r) => (r.uretimEmriId !== haric && ustleri(r.uretimEmriId).includes(ust) ? t + art(-artan(r.uretimEmriId) - (karsilanan.get(r.uretimEmriId) ?? 0n)) : t), 0n)
    - (disarida.get(koku(ust)) ?? 0n));
  // 5092: birden çok emir eksideyken fazla sayan, öteki emirlerin adedine düşen parçayı almaz. Önce herkesin kendi adedi kadarı, sonra kalan sırayla.
  const oncelikli = (r: { uretimEmriId: number; eksi: bigint }): bigint => kucuk(r.eksi, eksiHaklari.get(r.uretimEmriId) ?? r.eksi);
  const kollarinEksisi = (ust: number): bigint => talepler.reduce((t, r) => (ustleri(r.uretimEmriId).includes(ust) ? t + art(oncelikli(r) - artan(r.uretimEmriId)) : t), 0n);
  for (const r of talepler) if (aile.uyeler.includes(r.uretimEmriId) && ustleri(r.uretimEmriId).length === 0) {
    const kalan = art(artan(r.uretimEmriId) - kollarinAyrilani(r.uretimEmriId, r.uretimEmriId));
    const [once, sonra] = [kucuk(oncelikli(r), kalan), eksiHaklari.size === 0 ? kalan : art(kalan - kollarinEksisi(r.uretimEmriId))];
    r.eksi = kucuk(r.eksi, sonra > once ? sonra : once);
  }
  const ayriYerde = (kol: number, ust: number): boolean => adimYerleri !== null && adimYerleri.kol(kol) !== adimYerleri.ust(kol, ust);
  // Üst kolundan önce: üstün eksisi kendi parçasından ayrıldıktan sonra artan kola kalır.
  const sirali = [...talepler].sort((a, b) => ustleri(a.uretimEmriId).length - ustleri(b.uretimEmriId).length || a.uretimEmriId - b.uretimEmriId);
  for (const { r, eksi } of [...(eksiHaklari.size === 0 ? [] : sirali.map((x) => ({ r: x, eksi: oncelikli(x) }))), ...sirali.map((x) => ({ r: x, eksi: x.eksi }))]) {
    const kol = r.uretimEmriId;
    let eksik = eksi - artan(kol) - (karsilanan.get(kol) ?? 0n);
    const sinirlar: ((x: PaySatiri, ust: number) => bigint)[] = [
      (x) => netler(x, kol).yolda, (x) => (x.konumId === ayrildigiKonum(kol) ? eksik : 0n), uretilen,
      (x, ust) => (ayriYerde(kol, ust) && x.konumId === adimYerleri?.kol(kol) ? eksik : 0n), (x, ust) => duran(x, ust) - tasinan(x, kol, ust), () => eksik,
    ];
    for (const ust of ustleri(kol)) {
      // 5144: kolunki önce kendi adımının istasyonunda, en son üstün kendi adımında aranır; en yeni satır üstün taşıdığı olurdu. 5226: adımları aynı
      // istasyondaysa depoda bekleyenden sonra o istasyondan alır; başka istasyona gitmiş parça üstün ileri götürdüğüdür.
      const [kolYeri, ustYeri] = [adimYerleri?.kol(kol), adimYerleri?.ust(kol, ust)];
      const sira = (x: PaySatiri): number => (kolYeri === ustYeri ? (!istasyonMu(x.konumId) ? 0 : x.konumId === kolYeri ? 1 : 2) : x.konumId === kolYeri ? 0 : x.konumId === ustYeri ? 2 : 1);
      const kolunkiOnce = [...yeniden].sort((a, b) => sira(a) - sira(b));
      let kalan = artan(ust) - (talepler.find((t) => t.uretimEmriId === ust)?.eksi ?? 0n) - kollarinAyrilani(ust, kol);
      for (const sinir of sinirlar) {
        for (const x of sinirlar.indexOf(sinir) >= 4 ? kolunkiOnce : yeniden) {
          const al = kucuk(eksik, kalan, sinir(x, ust), duran(x, ust) - netler(x, ust).yolda);
          if (al <= 0n) continue;
          eksik -= al;
          kalan -= al;
          const [anahtar, m] = [`${String(x.id)}:${String(ust)}`, kendi.get(x.id)!];
          verilen.set(anahtar, (verilen.get(anahtar) ?? 0n) + al);
          karsilanan.set(kol, (karsilanan.get(kol) ?? 0n) + al);
          m.set(ust, (m.get(ust) ?? 0n) - al);
          let yerinde = al;
          if (sinirlar.indexOf(sinir) >= 4) for (const y of kolunkiOnce.slice(0, sinir === sinirlar.at(-1) ? undefined : kolunkiOnce.indexOf(x))) {
            if (y === x || y.partiId !== x.partiId || !netler(y, ust).ugradi) continue;
            const d = kucuk(yerinde, art(sahipsiz(y) - (degisen.get(y.id) ?? 0n)));
            if (d <= 0n) continue;
            yerinde -= d;
            degisen.set(y.id, (degisen.get(y.id) ?? 0n) + d);
            const n = kendi.get(y.id)!;
            n.set(kol, art(n.get(kol) ?? 0n) + d);
          }
          if (yerinde > 0n) m.set(kol, art(m.get(kol) ?? 0n) + yerinde);
        }
      }
    }
  }
}
// Bölünen işin parçası üst emrin kendi lotunda kalır, ayrılanın bir kısmı kola geçer. Üstün lotunda kendi eksisi ve ayrılanından artan (ustArtani)
// kolun eksisini, sonra ayrılanını karşılar; yoksa kol aynı parçayı emirsiz satırda da tutar ve onu başka emir kullanamaz. Üst kolundan önce gelir.
function kollariUstLotundanKarsila(talepler: { uretimEmriId: number; miktar: bigint; eksi: bigint }[], aile: EmirAilesi, ustArtani: (emir: number) => bigint): Map<number, bigint> {
  const artan = new Map<number, bigint>();
  const verilen = new Map<number, bigint>();
  for (const r of [...talepler].sort((a, b) => aile.ustleri(a.uretimEmriId).length - aile.ustleri(b.uretimEmriId).length || a.uretimEmriId - b.uretimEmriId)) {
    for (const ust of aile.ustleri(r.uretimEmriId)) {
      let kalan = artan.get(ust) ?? ustArtani(ust);
      for (const alan of ['eksi', 'miktar'] as const) {
        const al = r[alan] < kalan ? r[alan] : kalan;
        if (al <= 0n) continue;
        r[alan] -= al;
        kalan -= al;
        verilen.set(r.uretimEmriId, (verilen.get(r.uretimEmriId) ?? 0n) + al);
      }
      artan.set(ust, kalan);
    }
  }
  return verilen;
}
// 5092: aynı bölünmüş işte birden çok emir eksideyse her birinin adedine düşenden lotuyla aldığı çıkınca kalan: eksisinin haklı kısmı. Adımı ya da
// planı okunamayan emirde yazılmaz, eksisi bugünkü sırayla karşılanır. Tek eksili ailede okuma yapılmaz.
async function eksiHaklari(db: Db, malzemeId: number, statuId: number, talepler: readonly { uretimEmriId: number; eksi: bigint }[], aile: EmirAilesi): Promise<Map<number, bigint>> {
  const haklar = new Map<number, bigint>();
  const koku = (e: number): number => aile.ustleri(e).at(-1) ?? e;
  const eksililer = talepler.filter((r) => r.eksi > 0n);
  for (const r of eksililer) {
    if (!eksililer.some((x) => x !== r && koku(x.uretimEmriId) === koku(r.uretimEmriId))) continue;
    const emir = await adimliEmirAyrintisi(db, r.uretimEmriId);
    for (const adim of emir.isEmirleri) {
      const pay = (await adimGirdiPayi(db, r.uretimEmriId, adim.id, emir.adet) ?? []).filter((x) => x.malzemeId === malzemeId && x.statuId === statuId).reduce((t, x) => (x.miktar > t ? x.miktar : t), 0n);
      if (pay === 0n) continue;
      const kalan = pay - (binde(await sorgular.emrinStatudenIlerlettigi(db, r.uretimEmriId, malzemeId, statuId)) - r.eksi);
      haklar.set(r.uretimEmriId, kalan > 0n ? kalan : 0n);
      break;
    }
  }
  return haklar;
}
// Açık emirlerin malzemelerdeki payı; hiçbir emrin ayrılanı ya da açık eksisi yoksa null. toplamlar: emrin statüdeki bütün payı (kendi lotu
// ve şartlı parçası dahil) ve duran açık eksisi. gizliler: lotsuz satırın örtülen miktarı buradan alınır. sartliMalzemeler: şartlı parçasının emirleri ayrıca okunacak malzemeler.
export async function emirPaylari(db: Db, malzemeler: readonly number[], sartliMalzemeler: Iterable<number> = [], defter?: ArtanDefteri, gizliler: readonly GizliSatir[] = []): Promise<EmirPaylari | null> {
  const kayitli = (await sorgular.rezerveler(db, malzemeler)).filter((r) => r.statuId !== null && binde(r.miktar) > 0n);
  const lotsuzlar = await lotsuzEksiler(db, malzemeler);
  const eksililer = lotsuzlar.flatMap(({ malzemeId, statuId, eksiler }) => [...eksiler.keys()].map((uretimEmriId) => ({ malzemeId, statuId: statuId!, uretimEmriId })));
  const durumlar = await emirDurumlari(db, [...new Set([...kayitli, ...eksililer].map((r) => r.uretimEmriId))]);
  const acikMi = (r: { uretimEmriId: number }): boolean => acikDurum(durumlar.get(r.uretimEmriId));
  const rezervler = await kullanilabilirRezervler(db, kayitli.filter(acikMi));
  const istekler = new Map(rezervler.map((r) => [[r.malzemeId, r.statuId, r.uretimEmriId].join(':'), { malzemeId: r.malzemeId, statuId: r.statuId!, uretimEmriId: r.uretimEmriId, ayrilan: binde(r.miktar) }]));
  for (const x of eksililer.filter(acikMi)) {
    const k = [x.malzemeId, x.statuId, x.uretimEmriId].join(':');
    if (!istekler.has(k)) istekler.set(k, { ...x, ayrilan: 0n });
  }
  const acik = [...istekler.values()];
  if (acik.length === 0) return null;
  const emirIdler = [...new Set(acik.map((r) => r.uretimEmriId))];
  const aile = await emirAilesi(db, emirIdler);
  const netler = await emirNetleri(db, [...new Set(acik.map((r) => r.malzemeId))], [...new Set([...emirIdler, ...aile.uyeler])], aile.ustleri);
  const istasyonlar = emirIdler.flatMap((e) => aile.ayrildigiIstasyon(e) ?? []);
  const konumlar = new Map((istasyonlar.length === 0 ? [] : await sorgular.istasyonKonumlari(db, [...new Set(istasyonlar)])).map((x) => [x.istasyonId, x.konumId]));
  const ayrildigiKonum = (emir: number): number | null => konumlar.get(aile.ayrildigiIstasyon(emir) ?? 0) ?? null;
  const bakiyeler = new Map([...new Set(acik.map((r) => r.malzemeId))].map((id) => [id, [] as BakiyeHam[]]));
  for (const x of await emirleriyle(db, await sorgular.malzemelerinBakiyeleri(db, [...bakiyeler.keys()]))) bakiyeler.get(x.malzemeId)!.push(x);
  // Parça tek yerdeyse kolunkini nereden aldığı değişmez: adımlar okunmaz.
  const cokYerde = [...bakiyeler.values()].some((b) => new Set(b.filter((x) => x.statuId !== null && binde(x.miktar) > 0n).map((x) => x.konumId)).size > 1);
  const adimYerleri = aile.uyeler.length > 0 && cokYerde ? await kollarinAdimYerleri(db, aile) : null;
  const tasinan: Tasinanlar = adimYerleri === null ? () => 0n : await tasinanlar(db, [...bakiyeler.keys()], emirIdler.filter((e) => aile.ustleri(e).length > 0), aile);
  const sartliDuran = [...bakiyeler].filter(([, b]) => b.some((x) => sartliAday(x) && binde(x.miktar) > 0n)).map(([id]) => id);
  // Rezerv şartlı parçayı da kapsar: emrin serbest satırlardaki payından düşülür, yoksa aynı parça iki satırda birden pay olur.
  const sartli = await sartliPaylari(db, [...sartliMalzemeler, ...sartliDuran]);
  const artanlar = defter ?? await artanDefteri(db, [...bakiyeler.keys()]);
  const c: EmirPaylari = { netler, sartli, paylar: new Map(), dagitilan: [], toplamlar: [], ustLotunda: new Map() };
  for (const [malzemeId, hepsi] of bakiyeler) {
    for (const statuId of new Set(acik.filter((r) => r.malzemeId === malzemeId).map((r) => r.statuId))) {
      const serbest = hepsi.filter((x) => x.statuId === statuId && x.kaliteDurumu === 'serbest');
      const emirler = acik.filter((r) => r.malzemeId === malzemeId && r.statuId === statuId).sort((a, b) => a.uretimEmriId - b.uretimEmriId);
      const burada = lotsuzlar.filter((y) => y.malzemeId === malzemeId && y.statuId === statuId);
      const eksiler = eksiToplamlari(burada);
      // 4768: emrin (ve ona katılmış kolun) kendi lotundaki ve şartlı satırdaki parçası ayrılanını zaten karşılar; yalnız artanı emirsiz serbest
      // satırlarda pay olur. Açık eksisi (teslim alınmadan sayılan) parçadan henüz çıkmamış ama ayrılandan düşmüştür: o kadarı ayrılanı
      // karşılamaz, eksinin ayrı duranı aşan kısmı emirsiz satırlardadır (4822).
      const ayriDuran = (e: number): bigint => hepsi.reduce((t, x) => (x.uretimEmriId === e && x.statuId === statuId && planaSayilirMi(x.kaliteDurumu) ? t + binde(x.miktar) : t),
        sartli.toplam(e, malzemeId, statuId));
      const gizli = gizliler.filter((y) => y.malzemeId === malzemeId && y.statuId === statuId);
      const yerler = ortulenleriyle(serbest.filter(aday), [...gizli, ...burada.filter((y) => !gizli.some((x) => x.konumId === y.konumId))]);
      const talepler = emirler.map((r) => {
        const [ayri, eksi] = [ayriDuran(r.uretimEmriId), eksiler.get(r.uretimEmriId) ?? 0n];
        return { uretimEmriId: r.uretimEmriId, miktar: r.ayrilan - (ayri > eksi ? ayri - eksi : 0n), eksi: eksi > ayri ? eksi - ayri : 0n };
      });
      const ustLotundan = kollariUstLotundanKarsila(talepler, aile, (e) => ayriDuran(e) - (eksiler.get(e) ?? 0n) - (emirler.find((r) => r.uretimEmriId === e)?.ayrilan ?? 0n));
      const artani = (x: PaySatiri): bigint => artanlar(x).reduce((t, a) => t + a.miktar, 0n);
      const art = (m: bigint): bigint => (m > 0n ? m : 0n);
      // Başka açık işin bütün yerlerdeki parçasından ayrılanını aşan kısım da kimsenin değildir.
      const disari = talepler.filter((r) => !aile.uyeler.includes(r.uretimEmriId))
        .map((r) => ({ emir: r.uretimEmriId, fazla: art(yerler.reduce((t, x) => t + art(netler(x, r.uretimEmriId).net), 0n) - art(r.miktar) - r.eksi) }));
      const sahipsiz = (x: PaySatiri): bigint => disari.reduce((t, { emir, fazla }) => t - art(art(netler(x, emir).net) - fazla),
        aile.uyeler.reduce((t, e) => t - art(netler(x, e).net), binde(x.miktar) - artani(x)));
      const kendi = new Map(yerler.map((x) => [x.id, new Map(emirIdler.map((e) => [e, netler(x, e).net]))]));
      if (aile.uyeler.length > 0) kollariniPaylastir(yerler, talepler, kendi, netler, aile, ayrildigiKonum, await eksiHaklari(db, malzemeId, statuId, talepler.filter((r) => aile.uyeler.includes(r.uretimEmriId)), aile), adimYerleri, tasinan,
        (konumId) => hepsi.some((x) => x.konumId === konumId && x.konumTur === 'istasyon'), sahipsiz);
      const p = emirsizStatuPaylari(yerler.map((x) => ({ id: x.id, miktar: binde(x.miktar), artan: artani(x) })), talepler,
        new Map([...kendi].map(([id, m]) => [id, [...m].map(([uretimEmriId, miktar]) => ({ uretimEmriId, miktar }))])));
      const pay = new Map(emirler.map((r) => [r.uretimEmriId, ayriDuran(r.uretimEmriId) + (ustLotundan.get(r.uretimEmriId) ?? 0n)]));
      for (const yer of yerler) {
        const x = p.get(yer.id) ?? [];
        if (x.length > 0) c.paylar.set(yer.id, x);
        c.dagitilan.push(...x.map((y) => ({ yer, pay: y })));
        for (const y of x) pay.set(y.uretimEmriId, (pay.get(y.uretimEmriId) ?? 0n) + y.miktar);
      }
      // Kolun üst lotlarından yola çıkardığı, teslim alınana kadar eksisini açık tutar; aynı parça ikinci kez gönderilmesin diye payından düşülür.
      for (const [e, m] of ustLotundan) {
        const kalan = hepsi.reduce((t, x) => (x.statuId === statuId && x.uretimEmriId !== null && aile.ustleri(e).includes(x.uretimEmriId) ? t - netler(x, e).yolda : t), m);
        c.ustLotunda.set([malzemeId, statuId, e].join(':'), kalan > 0n ? kalan : 0n);
      }
      c.toplamlar.push(...emirler.map(({ uretimEmriId }) => ({ malzemeId, statuId, uretimEmriId, pay: pay.get(uretimEmriId)!, eksi: eksiler.get(uretimEmriId) ?? 0n })));
    }
  }
  return c;
}
// 4822: emrin statüdeki payı ve açık eksisi; sepetin gösterdiği payla aynı yerden okunur.
export const emrinStatuPayi = async (db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<{ pay: bigint; eksi: bigint }> =>
  (await emirPaylari(db, [malzemeId]))?.toplamlar.find((x) => x.statuId === statuId && x.uretimEmriId === uretimEmriId) ?? { pay: 0n, eksi: 0n };
// 5082: açık emrin eksisinden, parçası gerçekten duran kısmı: payın ayrılanı aşanı. Fazla sayılanın parçası yoktur. Emrin payı okunamıyorsa null.
async function duranEksisi(db: Db, x: StatuPayi | undefined): Promise<{ pay: bigint; duranEksi: bigint } | null> {
  if (x === undefined) return null;
  const rezervler = (await sorgular.rezerveler(db, [x.malzemeId])).filter((r) => r.statuId === x.statuId && r.uretimEmriId === x.uretimEmriId && binde(r.miktar) > 0n);
  const fazlasi = x.pay - (await kullanilabilirRezervler(db, rezervler)).reduce((t, r) => t + binde(r.miktar), 0n);
  return { pay: x.pay, duranEksi: fazlasi <= 0n ? 0n : fazlasi < x.eksi ? fazlasi : x.eksi };
}
export const emrinDuranEksisi = async (db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<{ pay: bigint; duranEksi: bigint } | null> =>
  duranEksisi(db, (await emirPaylari(db, [malzemeId]))?.toplamlar.find((y) => y.statuId === statuId && y.uretimEmriId === uretimEmriId));
// 5092: bölünmüş işte bir emrin, ailenin (üstü, kolları, kardeşleri) duran parçasından alabileceği: kendi payı ve hiçbir üyeye düşmeyen artan.
// Aile dışındaki boş parça buna girmez. Hatalı ayrılan parçanın kolunda reddin düşürdüğü ayrılan da kolundur: red ana emrindir, kararla serbest kalan
// parça paylaşımda ana emre düşer; sayılmazsa kabul edilenin yerine red parça alınırdı. Bölünmemiş işte null.
// kusurlu (5116): ailenin red ve karar bekleyen parçasından alabileceği: reddin onun ayrılanından düşürdüğü ve öteki üyelerin ayrılanı
// çıkınca artan. Fazla sayan üye ötekinin reddini alsa, son sayan haklı üye eksik kalırdı.
export async function aileSiniri(db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<AileHakki | null> {
  const { uyeler } = await emirAilesi(db, [uretimEmriId]);
  if (uyeler.length < 2) return null;
  const paylar = ((await emirPaylari(db, [malzemeId]))?.toplamlar ?? []).filter((x) => x.statuId === statuId && uyeler.includes(x.uretimEmriId));
  const kendi = await duranEksisi(db, paylar.find((x) => x.uretimEmriId === uretimEmriId));
  const [satirlar, lotsuzlar] = [new Map<string, bigint>(), new Map<string, bigint>()];
  for (const n of await sorgular.emirlerinSatirNetleri(db, [malzemeId], uyeler)) {
    if (n.statuId !== statuId) continue;
    const [hedef, k] = [n.partiId === null ? lotsuzlar : satirlar, [n.konumId, n.partiId].join(':')];
    hedef.set(k, (hedef.get(k) ?? 0n) + binde(n.net));
  }
  const topla = (l: ReadonlyMap<string, bigint>): bigint => [...l.values()].reduce((t, x) => (x > 0n ? t + x : t), 0n);
  const duran = topla(satirlar);
  const artan = duran - paylar.reduce((t, x) => t + x.pay, 0n);
  const { dusen, kusurlu, otekilerden } = await reddinDusurdugu(db, malzemeId, statuId, uretimEmriId, uyeler, duran + topla(lotsuzlar));
  const hataliKolun = dusen > 0n && (await hataliKolKokleri(db, [uretimEmriId])).length > 0 ? dusen : 0n;
  const kendiPayi = kendi === null ? 0n : kendi.pay - kendi.duranEksi;
  const serbest = kendiPayi + (artan > 0n ? artan : 0n);
  // Reddin düşürdüğü ayrılan hem kabul edilenden hem redden karşılanabilir, ama bir kez; ötekilerin red yüzünden düşen ayrılanı da artan değildir.
  const birlikte = serbest + kusurlu;
  const enCok = otekilerden === null || otekilerden > birlikte ? birlikte : otekilerden;
  return { serbest: serbest + hataliKolun, kusurlu, toplam: enCok > kendiPayi + dusen ? enCok : kendiPayi + dusen };
}
// dusen: reddin emrin ayrılanından düşürdüğü. otekilerden: duran sağlam ve red parçadan öteki üyelerin ayrılanı çıkınca kalan; red yoksa null.
async function reddinDusurdugu(db: Db, malzemeId: number, statuId: number, uretimEmriId: number, uyeler: readonly number[], serbestDuran: bigint): Promise<{ dusen: bigint; kusurlu: bigint; otekilerden: bigint | null }> {
  const kusurlular = binde(await sorgular.birlikteKullanilamayan(db, malzemeId, statuId, uyeler));
  if (kusurlular <= 0n) return { dusen: 0n, kusurlu: 0n, otekilerden: null };
  const kayitli = (await sorgular.rezerveler(db, [malzemeId])).filter((r) => r.statuId === statuId && uyeler.includes(r.uretimEmriId) && binde(r.miktar) > 0n);
  const kalan = await kullanilabilirRezervler(db, kayitli);
  const ayrilan = (l: readonly Rezerv[], emir?: number): bigint => l.reduce((t, r) => (emir === undefined || r.uretimEmriId === emir ? t + binde(r.miktar) : t), 0n);
  const dusen = ayrilan(kayitli, uretimEmriId) - ayrilan(kalan, uretimEmriId);
  const otekilerden = serbestDuran + kusurlular - (ayrilan(kayitli) - ayrilan(kayitli, uretimEmriId));
  const sinirli = kusurlular < otekilerden ? kusurlular : otekilerden;
  return { dusen, kusurlu: sinirli > dusen ? sinirli : dusen, otekilerden };
}
// 4985: eksinin artan parçayı gizlediği lotsuz satırlarda, gizlenen de sayılınca açık emirlerin orada duran (yola çıkmamış) payı.
export async function gizliSatirlarinAcikPayi(db: Db, malzemeler: readonly number[], gizliler: readonly GizliSatir[], defter: ArtanDefteri): Promise<(y: Pick<GizliSatir, 'malzemeId' | 'konumId' | 'statuId'>) => bigint> {
  const c = malzemeler.length === 0 ? null : await emirPaylari(db, malzemeler, [], defter, gizliler);
  return (y) => (c?.dagitilan ?? []).filter((d) => d.yer.partiId === null && d.yer.malzemeId === y.malzemeId && d.yer.konumId === y.konumId && d.yer.statuId === y.statuId)
    .reduce((t, { yer, pay }) => { const m = pay.miktar - c!.netler(yer, pay.uretimEmriId).yolda; return m > 0n ? t + m : t; }, 0n);
}
export async function emirsizSatirlariBol<T extends BakiyeHam & { yolda: string }>(db: Db, satirlar: readonly T[], defter?: ArtanDefteri): Promise<(T & RezervPayi)[]> {
  const malzemeler = [...new Set(satirlar.filter(aday).map((x) => x.malzemeId))];
  const sartliMalzemeler = new Set(satirlar.filter(sartliAday).map((x) => x.malzemeId));
  const c = malzemeler.length === 0 ? null : await emirPaylari(db, malzemeler, sartliMalzemeler, defter);
  if (c === null && sartliMalzemeler.size === 0) return [...satirlar];
  const sartli = c?.sartli ?? await sartliPaylari(db, [...sartliMalzemeler]);
  const baskaYerde = (x: BakiyeHam, emir: number): { konumKod: string; miktar: string }[] => {
    const m = new Map<string, bigint>();
    for (const { yer, pay } of c?.dagitilan ?? []) {
      if (pay.uretimEmriId !== emir || yer.malzemeId !== x.malzemeId || yer.statuId !== x.statuId || yer.konumId === x.konumId) continue;
      const { net } = c!.netler(yer, emir);
      const kayan = pay.miktar - (net > 0n ? net : 0n);
      if (kayan > 0n) m.set(yer.konumKod, (m.get(yer.konumKod) ?? 0n) + kayan);
    }
    return [...m].map(([konumKod, miktar]) => ({ konumKod, miktar: ucHane(miktar) }));
  };
  return satirlar.flatMap((x) => {
    if (sartliAday(x)) {
      const p = sartliSatirPaylari(binde(x.miktar), sartli.acikEmirler(x));
      const kalan = p.reduce((t, y) => t - y.miktar, binde(x.miktar));
      const emirli = p.map((y): T & RezervPayi => ({ ...x, uretimEmriId: y.uretimEmriId, miktar: ucHane(y.miktar), yolda: ucHane(0n), rezervPayi: true }));
      return kalan > 0n || binde(x.yolda) > 0n || emirli.length === 0 ? [...emirli, { ...x, miktar: ucHane(kalan) }] : emirli;
    }
    const p = aday(x) ? c?.paylar.get(x.id) : undefined;
    if (c === null || p === undefined) return [x];
    let serbest = binde(x.miktar);
    const emirli: (T & RezervPayi)[] = [];
    for (const pay of p) {
      const { net, yolda } = c.netler(x, pay.uretimEmriId);
      const kalan = pay.miktar - yolda;
      const m = kalan < serbest ? kalan : serbest;
      if (m <= 0n) continue;
      serbest -= m;
      const baska = m < net - yolda ? baskaYerde(x, pay.uretimEmriId) : [];
      emirli.push({ ...x, uretimEmriId: pay.uretimEmriId, miktar: ucHane(m), yolda: ucHane(0n), rezervPayi: true, ...(baska.length > 0 ? { baskaYerde: baska } : {}) });
    }
    return serbest > 0n || binde(x.yolda) > 0n ? [...emirli, { ...x, miktar: ucHane(serbest) }] : emirli;
  });
}
// 4716: emirsiz partinin statülü serbest ve şartlı satırları emirlere sepetteki gibi bölünür (kalite verilmezse serbest); `uretimEmriId` null olan pay hiçbir emre ayrılmamıştır. Teslim
// listesi, alma ve iş panosu aynı bölmeyi okur. 4985: ayrılmamış kalandaki, bitmiş işten artan parça o işin payıdır; başka iş onu kullanamaz. Bakiye tek sorguda okunur; sorgu malzeme, emir ve konumla artmaz.
export interface EmirsizKaynak { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null; kaliteDurumu?: KaliteDurumu; serbest: string }
export type KaynakPaylari = (k: EmirsizKaynak) => { uretimEmriId: number | null; miktar: bigint }[];
export async function kaynakPaylari(db: Db, kaynaklar: readonly EmirsizKaynak[], okunan?: ArtanDefteri): Promise<KaynakPaylari> {
  const anahtar = (x: Omit<EmirsizKaynak, 'serbest'>): string => [x.malzemeId, x.konumId, x.partiId, x.statuId, x.kaliteDurumu ?? 'serbest'].join(':');
  const serbestler = new Map(kaynaklar.map((k) => [anahtar(k), binde(k.serbest)]));
  const satirlar: (BakiyeHam & { yolda: string })[] = [];
  for (const x of await sorgular.malzemelerinBakiyeleri(db, [...new Set(kaynaklar.map((k) => k.malzemeId))])) {
    const serbest = serbestler.get(anahtar(x));
    if (serbest !== undefined) satirlar.push({ ...x, miktar: ucHane(serbest), yolda: ucHane(binde(x.miktar) - serbest) });
  }
  const paylar = new Map<string, { uretimEmriId: number | null; miktar: bigint }[]>();
  const defter = okunan ?? await artanDefteri(db, satirlar.map((x) => x.malzemeId));
  for (const x of await emirsizSatirlariBol(db, satirlar, defter)) {
    const artanlar = x.uretimEmriId === null ? durandanArtan(binde(x.miktar), defter(x)).map((a) => ({ uretimEmriId: a.emirId, miktar: a.miktar })) : [];
    const kalan = artanlar.reduce((t, a) => t - a.miktar, binde(x.miktar));
    paylar.set(anahtar(x), [...(paylar.get(anahtar(x)) ?? []), ...artanlar, { uretimEmriId: x.uretimEmriId, miktar: kalan }]);
  }
  return (k) => paylar.get(anahtar(k)) ?? [];
}
// 5048: başka işin eksisi satırın bakiyesini azaltır, işin orada duran parçası bakiyede görünmez. pay: işin o lotsuz satırdan taşıyabileceği, yola
// çıkardığı düşülmüş; satırda başka işin eksisi yoksa 0. Payı kendi neti ile ayrılanından büyük olanıdır, satırda gerçekten duranı aşmaz.
export interface OrtuluPaylar { yerler: LotsuzEksi[]; isler: (y: LotsuzEksi) => number[]; pay: (y: OrtuluYer, uretimEmriId: number) => bigint }
type OrtuluYer = Pick<LotsuzEksi, 'malzemeId' | 'konumId' | 'statuId'>;
export async function ortuluPaylar(db: Db, malzemeler: readonly number[]): Promise<OrtuluPaylar> {
  const yerler = (await lotsuzEksiler(db, malzemeler)).filter((s) => s.eksiler.size > 0);
  if (yerler.length === 0) return { yerler, isler: () => [], pay: () => 0n };
  const ayni = (x: OrtuluYer, y: OrtuluYer): boolean => x.malzemeId === y.malzemeId && x.konumId === y.konumId && x.statuId === y.statuId;
  const yolda = await emirleriyle(db, await sorgular.lotsuzYoldakiler(db, yerler));
  const dagitilan = ((await emirPaylari(db, [...new Set(yerler.map((s) => s.malzemeId))]))?.dagitilan ?? []).filter((d) => d.yer.partiId === null);
  return {
    yerler,
    isler: (y) => [...new Set([...[...y.netler].flatMap(([emir, net]) => (net > 0n ? [emir] : [])), ...dagitilan.filter((d) => ayni(d.yer, y)).map((d) => d.pay.uretimEmriId)])].sort((a, b) => a - b),
    pay: (y, uretimEmriId) => {
      const s = yerler.find((x) => ayni(x, y));
      const otekiEksi = s === undefined ? 0n : baskaEksi(s, uretimEmriId);
      if (s === undefined || otekiEksi === 0n) return 0n;
      const giden = yolda.filter((x) => ayni(x, s));
      const ayrilan = dagitilan.find((d) => ayni(d.yer, s) && d.pay.uretimEmriId === uretimEmriId)?.pay.miktar ?? 0n;
      const net = s.netler.get(uretimEmriId) ?? 0n;
      const kalan = giden.reduce((t, x) => (x.uretimEmriId === uretimEmriId ? t - binde(x.net) : t), net > ayrilan ? net : ayrilan);
      const duran = giden.reduce((t, x) => t - binde(x.net), s.bakiye + otekiEksi);
      const sinir = kalan < duran ? kalan : duran;
      return sinir > 0n ? sinir : 0n;
    },
  };
}
export const emrinOrtuluPayi = async (db: Db, y: OrtuluYer, uretimEmriId: number): Promise<bigint> => (y.statuId === null ? 0n : (await ortuluPaylar(db, [y.malzemeId])).pay(y, uretimEmriId));
// Lotsuz satırda, ailenin sayılmadan onayla gönderdiği açık fazlanın örttüğüyle birlikte gerçekten duran; öyle bir fazla yoksa 0.
// kilitsiz: yalnız okuyan ekran; taşıyan, satırı kilitleyip okur.
export async function ailedenOrtulen(db: Db, y: { malzemeId: number; konumId: number; statuId: number }, uretimEmriId: number, kilitsiz = false): Promise<bigint> {
  const emirler = (await emirAilesi(db, [uretimEmriId])).uyeler;
  if (emirler.every((e) => e === uretimEmriId)) return 0n;
  const satir = await (kilitsiz ? sorgular.bakiyeOku : sorgular.bakiyeKilitle)(db, y.malzemeId, y.konumId, null, y.statuId);
  const duran = binde(satir?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, y.malzemeId, y.konumId, null, y.statuId, 'serbest'));
  const fazla = binde(await sorgular.onayliFazlaGiden(db, { ...y, emirler }));
  const ortak = fazla > 0n ? duran + fazla : 0n;
  // 5628: işin sonradan saydığı parça ailenin toplamında kardeşinin fazlasını kapatmış görünür; oysa kendi netidir ve kardeşi onu örtmektedir.
  let kardesin = 0n;
  for (const e of emirler) if (e !== uretimEmriId) kardesin += binde(await sorgular.onayliFazlaGiden(db, { ...y, emirler: [e], getiren: uretimEmriId }));
  const kendi = kardesin <= 0n ? 0n : binde((await sorgular.lotsuzSatirNetleri(db, { ...y, kaliteDurumu: 'serbest', aile: [uretimEmriId] })).kendi);
  const payi = kendi < duran + kardesin ? kendi : duran + kardesin;
  const enCok = payi > ortak ? payi : ortak;
  return enCok > 0n ? enCok : 0n;
}
// Yerin satırlarına açık işlerin örtülü payı da eklenir: gönderme listesi ve istasyon sepeti, sunucunun göndermeye izin verdiği kadarını gösterir.
type YerSatiri = BakiyeHam & { yolda: string; kapaliIs?: KapaliIs } & RezervPayi;
export async function ortuluPaylarla(db: Db, konumId: number, bolum: readonly YerSatiri[]): Promise<YerSatiri[]> {
  const o = await ortuluPaylar(db, await sorgular.konumunLotsuzEksiliMalzemeleri(db, konumId));
  const yerler = o.yerler.filter((y) => y.konumId === konumId);
  if (yerler.length === 0) return [...bolum];
  const konumTur = (await sorgular.konumBul(db, konumId))!.tur;
  const durumlar = await emirDurumlari(db, [...new Set(yerler.flatMap(o.isler))]);
  const sonuc = [...bolum];
  for (const y of yerler) {
    for (const emir of o.isler(y).filter((e) => acikDurum(durumlar.get(e)))) {
      const pay = o.pay(y, emir);
      const i = sonuc.findIndex((x) => x.partiId === null && x.kaliteDurumu === 'serbest' && x.malzemeId === y.malzemeId && x.statuId === y.statuId && x.uretimEmriId === emir);
      if (pay <= (i < 0 ? 0n : binde(sonuc[i]!.miktar))) continue;
      if (i >= 0) sonuc[i] = { ...sonuc[i]!, miktar: ucHane(pay) };
      else sonuc.push({
        id: -sonuc.length - 1, malzemeId: y.malzemeId, konumId, konumKod: y.konumKod, konumTur, partiId: null, lotNo: null, tedarikciPartiNo: null, dokumNo: null, uretimEmriId: emir,
        miktar: ucHane(pay), yolda: ucHane(0n), ilkGiris: '', ambalajTur: null, ambalajOlcu: null, ambalajAdet: null, statuId: y.statuId, kaliteDurumu: 'serbest', sonKullanma: null, konumaGelis: null, sahipFirmaId: null, rezervPayi: true,
      });
    }
  }
  return sonuc;
}
const baskaEksi = (s: LotsuzEksi, uretimEmriId: number): bigint => [...s.eksiler].reduce((t, [emir, m]) => (emir === uretimEmriId ? t : t + m), 0n);
// Yoldaki parça alınırken kaynakta gerçekten duran: gönderen işin parçasını başka işin eksisi gizliyorsa bakiyeden çoktur (5048).
export async function lotsuzdaDuran(db: Db, y: { malzemeId: number; konumId: number; statuId: number | null }, uretimEmriId: number, bakiye: bigint): Promise<bigint> {
  const s = y.statuId === null ? undefined : (await lotsuzEksiler(db, [y.malzemeId])).find((x) => x.konumId === y.konumId && x.statuId === y.statuId);
  return s === undefined ? bakiye : bakiye + baskaEksi(s, uretimEmriId);
}
// Emrin tek satırdaki payı, sepetin gösterdiği bölmeyle: yer değiştiren teslimin tabanı (4822, 5059). Başka satırdaki payı buradan alınamaz.
export async function emrinSatirPayi(db: Db, malzemeId: number, statuId: number, uretimEmriId: number, k: { konumId: number; partiId: number | null; kalite: KaliteDurumu }): Promise<bigint> {
  const satir = (await konumdakiSerbest(db, k.konumId)).filter((x) => x.malzemeId === malzemeId && x.partiId === k.partiId && x.statuId === statuId && x.kaliteDurumu === k.kalite);
  if (satir.length === 0) return 0n;
  // Üst işin kendi lotu emirlere bölünmez; kol oradan yalnız o lottan karşılanan payını taşır (5042).
  const sahibi = satir[0]!.uretimEmriId;
  if (sahibi !== null && sahibi !== uretimEmriId && (await emirAilesi(db, [uretimEmriId])).ustleri(uretimEmriId).includes(sahibi)) {
    const [pay, duran] = [(await emirPaylari(db, [malzemeId]))?.ustLotunda.get([malzemeId, statuId, uretimEmriId].join(':')) ?? 0n, satir.reduce((t, x) => t + binde(x.miktar), 0n)];
    return pay < duran ? pay : duran;
  }
  const burada = (await emirsizSatirlariBol(db, satir)).reduce((t, x) => (x.uretimEmriId === uretimEmriId ? t + binde(x.miktar) : t), 0n);
  if (burada <= 0n) return 0n;
  // Kendi lotu ayrılmasa da işin satırında görünür; ayrılanı kaldırılmış ya da kapanmış işin payı yoktur.
  const { pay } = await emrinStatuPayi(db, malzemeId, statuId, uretimEmriId);
  return pay < burada ? pay : burada;
}
// 5051: emirsiz partinin statülü serbest satırından yer değiştiren gönderimde iş, orada başka işe ayrılmış parçayı alamaz. Ayrılan malzemenin
// toplamında sayılır; işin parçası başka yerdeyken buradaki parça da onunmuş gibi geçerdi. Sınır ailenin (iş, üstü ve kolları) payı ile sahipsiz
// kalan, ya da ailenin buradaki kendi neti: iş yazılmadan taşınan parçadan sonra kalanın kimin olduğu bilinmez, pay sıradaki işe yazılır.
// Aile içinde pay satıra bağlı değildir (iş kolun lotundan gönderirse kolun payı öteki lota geçer): iş, fasonda durmayan bütün payı
// kadarını gönderir; parçası fasondayken kolununkini gönderemez. Kapanmış işin sınırı eksisidir (5000).
export async function yerdekiPayiniAsmasin(db: Db, t: { malzemeId: number; statuId: number; uretimEmriId: number; miktar: bigint; konumId: number; partiId: number | null }, kendiParcasiMi: () => Promise<boolean>): Promise<void> {
  const serbestler = async (konumId: number) => (await konumdakiSerbest(db, konumId)).filter((x) => x.malzemeId === t.malzemeId && x.statuId === t.statuId && x.kaliteDurumu === 'serbest' && x.uretimEmriId === null);
  const satirlar = (await serbestler(t.konumId)).filter((x) => x.partiId === t.partiId);
  if (satirlar.length === 0) return;
  const paylar = new Map<number | null, bigint>();
  for (const x of await emirsizSatirlariBol(db, satirlar)) paylar.set(x.uretimEmriId, (paylar.get(x.uretimEmriId) ?? 0n) + binde(x.miktar));
  const pay = (id: number | null): bigint => paylar.get(id) ?? 0n;
  const buyuk = (x: bigint, y: bigint): bigint => (x > y ? x : y);
  if (t.miktar <= pay(t.uretimEmriId) + pay(null)) return;
  if (t.partiId === null && t.miktar <= await emrinOrtuluPayi(db, t, t.uretimEmriId)) return;
  const aile = await emirAilesi(db, [t.uretimEmriId]);
  const uyeler = [...new Set([t.uretimEmriId, ...aile.uyeler])];
  const netler = await emirNetleri(db, [t.malzemeId], uyeler, aile.ustleri);
  const net = uyeler.map((e) => netler(satirlar[0]!, e)).reduce((s, n) => s + n.net - n.yolda, 0n);
  const akraba = uyeler.reduce((s, e) => (e === t.uretimEmriId ? s : s + pay(e)), 0n);
  const aileninki = buyuk(akraba + pay(t.uretimEmriId) + pay(null), net);
  let sinir = aileninki;
  if (akraba > 0n) {
    const konumlar = new Set((await sorgular.malzemeBakiyeleri(db, t.malzemeId)).filter((x) => x.statuId === t.statuId && x.kaliteDurumu === 'serbest' && x.uretimEmriId === null).map((x) => x.konumId));
    const yerler: Awaited<ReturnType<typeof serbestler>> = [];
    for (const konumId of konumlar) if (!(await sorgular.firmaYeriMi(db, konumId))) yerler.push(...await serbestler(konumId));
    const kendi = (await emirsizSatirlariBol(db, yerler)).filter((x) => x.uretimEmriId === t.uretimEmriId).reduce((s, x) => s + binde(x.miktar), 0n);
    const baskaYerde = yerler.filter((x) => x.konumId !== t.konumId).reduce((s, x) => s + buyuk(netler(x, t.uretimEmriId).net, 0n), 0n);
    const isin = buyuk(buyuk(kendi - baskaYerde, 0n) + pay(null), aileninki - akraba);
    if (isin < sinir) sinir = isin;
  }
  if (t.miktar <= sinir || await kendiParcasiMi()) return;
  const digerleri = [...paylar].filter((x): x is [number, bigint] => x[0] !== null && x[0] !== t.uretimEmriId && x[1] > 0n);
  const nolar = await emirNoHaritasi(db, digerleri.map(([e]) => e));
  throw dogrulama(baskaIsinParcasi(bindenMetin(sinir), digerleri.map(([e, m]) => `${emirNoDe(nolar, e) ?? String(e)} (${bindenMetin(m)})`)), 'miktar');
}
export const baskaIsinParcasi = (sinir: string, isler: readonly string[]): string =>
  `Burada bu iş için ${sinir} var; kalanı ${isler.join(', ')} işinin. O parçayı kendi işinin adıyla gönderin.`;

export const SARTLI_PAY_DEGISTI = 'Şartlı parçanın payı az önce değişti; yeniden deneyin.';
export const TESLIM_EMIR_SECIMI = 'Bu parça emirlere ayrılmış; hangi emir için gönderildiğini seçin.';
// 4494 D1: emri verilmeden gönderilen satırın emri, ekranın gösterdiği bölmeyle (emirsizSatirlariBol) bulunur: satırın emirsiz kalanı
// (rezervden artan) emirsiz gider; miktar kalanı aşarsa ve payı yeten tek emir varsa o emir yazılır; yoksa emir uydurulmaz, seçim döner.
// Gövdede emir verilmişse (Risk U1, Test tur 3): o emrin satırda payı varsa miktar payını aşamaz (seçim döner); payı yoksa satırın emirsiz
// kalanını aşamaz; 4700: payı yola çıktığı için bitmişse sınırı burada söylenir, çünkü rezervi yoldakini de sayar. Satırda hiç pay
// yoksa (rezervsiz stok) bugünkü gibi geçer. Yalnız statülü, serbest ya da şartlı, partisi emirsiz satır; ötekiler null. Şartlı satırda
// payı olmayan emir de kalanı aşamaz: rezerv denetimi şartlı ile serbesti ayırmaz, aşan miktarı başka emrin şartlı parçasından geçirirdi.
export type TeslimEmriSonucu = { tur: 'emir'; uretimEmriId: number } | { tur: 'emirsiz' } | { tur: 'secim'; secenekler: { uretimEmriId: number; emirNo: string | null; pay: string }[]; emirsizKalan: string };
export async function teslimEmriCoz(
  db: Db, t: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kalite: string; miktar: bigint; uretimEmriId: number | null },
): Promise<TeslimEmriSonucu | null> {
  if (t.statuId === null || (t.kalite !== 'serbest' && t.kalite !== 'sartli')) return null;
  const ayni = (x: BakiyeHam): boolean => x.malzemeId === t.malzemeId && x.partiId === t.partiId && x.statuId === t.statuId && x.kaliteDurumu === t.kalite;
  const satirlar = (await konumdakiSerbest(db, t.konumId)).filter(ayni);
  if (satirlar.length === 0 || satirlar.some((x) => x.uretimEmriId !== null)) return null;
  const bolum = await emirsizSatirlariBol(db, satirlar);
  const paylar = bolum.filter((x) => x.rezervPayi === true && x.uretimEmriId !== null);
  if (paylar.length === 0) return null;
  const kalan = bolum.filter((x) => x.rezervPayi !== true).reduce((s, x) => s + binde(x.miktar), 0n);
  const pay = (id: number): bigint => paylar.filter((x) => x.uretimEmriId === id).reduce((s, x) => s + binde(x.miktar), 0n);
  const emirler = [...new Set(paylar.map((x) => x.uretimEmriId!))];
  const secim = async (): Promise<TeslimEmriSonucu> => {
    const nolar = await emirNoHaritasi(db, emirler);
    return { tur: 'secim', secenekler: emirler.map((id) => ({ uretimEmriId: id, emirNo: emirNoDe(nolar, id), pay: ucHane(pay(id)) })), emirsizKalan: ucHane(kalan) };
  };
  // Payı olmayan emir için sınır satırın emirsiz kalanıdır; onu bugünkü rezerveyiAsmasin aynı sonuçla (başka emre ayrılan) söyler.
  if (t.uretimEmriId !== null) {
    const { statuId, uretimEmriId } = { statuId: t.statuId, uretimEmriId: t.uretimEmriId };
    // Lotlu satırda işin depoya bıraktığı parça (5220): kolun payı görünse de işindir.
    const ortulu = async (): Promise<boolean> => t.kalite === 'serbest'
      && t.miktar <= (t.partiId === null ? await emrinOrtuluPayi(db, t, uretimEmriId) : await biraktigiPay(db, { ...t, statuId }, uretimEmriId));
    if (!emirler.includes(t.uretimEmriId)) {
      if (t.kalite === 'sartli') return t.miktar > kalan ? secim() : null;
      const { yolda } = (await emirNetleri(db, [t.malzemeId], [t.uretimEmriId]))(satirlar[0]!, t.uretimEmriId);
      if (yolda === 0n || t.miktar <= kalan) return null;
      // Kapanmış emrin sınırı eksisidir (5000); rezerveyiAsmasin kilit altında söyler.
      return acikDurum((await emirDurumlari(db, [t.uretimEmriId])).get(t.uretimEmriId)) && !await ortulu() ? secim() : null;
    }
    return t.miktar <= pay(t.uretimEmriId) || await ortulu() ? { tur: 'emir', uretimEmriId: t.uretimEmriId } : secim();
  }
  if (t.miktar <= kalan) return { tur: 'emirsiz' };
  if (emirler.length === 1 && t.miktar <= pay(emirler[0]!)) return { tur: 'emir', uretimEmriId: emirler[0]! };
  return secim();
}
export function emirSecimiIste(c: TeslimEmriSonucu | null): void {
  if (c?.tur === 'secim') throw dogrulama(TESLIM_EMIR_SECIMI, 'uretimEmriId', { emirSecimi: { secenekler: c.secenekler, emirsizKalan: c.emirsizKalan } });
}
// Şartlı parçanın payı bakiye satırı kilitliyken yeniden okunur: kilidi bekleyen ikinci gönderim birincinin aldığı payı görür. İstekli ve
// kartlı gönderim emri kendi yolundan bulur; pay sınırı onlarda da buradadır. Emri verilmeden gidenin emri kilitten önce bulunmuştu.
export async function sartliPayiniDenetle(db: Db, t: Parameters<typeof teslimEmriCoz>[1]): Promise<void> {
  if (t.kalite !== 'sartli') return;
  const c = await teslimEmriCoz(db, t);
  emirSecimiIste(c);
  if (c?.tur === 'emir' && t.uretimEmriId === null) throw cakisma(SARTLI_PAY_DEGISTI);
}
