import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari, emirlerinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, eksiNeti, karsilanmayanEksiler, lotsuzSatirEksileri, ortuluPay } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { hamNetleriniDuzelt } from './ham-payi.ts';
import { emirAilesi, emirleriyle } from './kol-emri.ts';
import { sartliPaylari } from './sartli-pay.ts';

// 4975: lotsuz satır emirlerin ortağıdır; açık eksi ve duran parça satırın toplamından değil, emir emir okunur (kurallar: lotsuzSatirEksileri).
// ortulen: satırın gösterdiğinden fazlası orada duran parça; satırdaki emirlerin parçası bakiye + ortulen kadardır.
interface Yer { malzemeId: number; konumId: number; statuId: number | null }
export interface LotsuzEksi extends Yer { konumKod: string; bakiye: bigint; ortulen: bigint; eksiler: ReadonlyMap<number, bigint>; netler: ReadonlyMap<number, bigint> }
const yerNo = (y: Yer): string => [y.malzemeId, y.konumId, y.statuId].join(':');
function yereGore<T extends Yer>(l: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of l) m.set(yerNo(x), [...(m.get(yerNo(x)) ?? []), x]);
  return m;
}
const toplamlar = (l: readonly { uretimEmriId: number | null; net: string | null }[]): Map<number, bigint> => {
  const m = new Map<number, bigint>();
  for (const x of l) if (x.uretimEmriId !== null && x.net !== null) m.set(x.uretimEmriId, (m.get(x.uretimEmriId) ?? 0n) + binde(x.net));
  return m;
};
// 5048: açık işe ayrılmış ama işin duran parçasıyla karşılanmayan miktar, malzeme ve hâl başına: sahibi yazılmamış parçanın ayrıldığı işler.
// Yalnız `ilgili` ayrılanlara bakılır; hiçbiri değilse tek okumadır.
async function karsiliksizAyrilanlar(db: Db, malzemeler: readonly number[], ilgili: (r: { malzemeId: number; statuId: number | null; uretimEmriId: number }) => boolean): Promise<Map<string, Map<number, bigint>>> {
  const rezervler = await emirleriyle(db, (await sorgular.rezerveler(db, malzemeler)).filter((r) => r.statuId !== null && binde(r.miktar) > 0n && ilgili(r)));
  if (rezervler.length === 0) return new Map();
  const durumlar = await emirDurumlari(db, [...new Set(rezervler.map((r) => r.uretimEmriId))]);
  const acik = rezervler.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  const m = new Map<string, Map<number, bigint>>();
  if (acik.length === 0) return m;
  const emirler = [...new Set(acik.map((r) => r.uretimEmriId))];
  const kollar = [...(await emirlerinBirlesmisKollari(db, emirler)).values()].flat();
  const duranlar = await emirleriyle(db, await sorgular.emirlerinSatirNetleri(db, malzemeler, [...new Set([...emirler, ...kollar])]));
  const sartli = await sartliPaylari(db, [...new Set(acik.map((r) => r.malzemeId))]);
  for (const r of acik) {
    const duran = duranlar.reduce((t, d) => (d.uretimEmriId === r.uretimEmriId && d.malzemeId === r.malzemeId && d.statuId === r.statuId && binde(d.net) > 0n ? t + binde(d.net) : t), 0n);
    const kalan = binde(r.miktar) - duran - sartli.toplam(r.uretimEmriId, r.malzemeId, r.statuId!);
    if (kalan <= 0n) continue;
    const a = [r.malzemeId, r.statuId].join(':');
    m.set(a, (m.get(a) ?? new Map<number, bigint>()).set(r.uretimEmriId, kalan));
  }
  return m;
}
export async function lotsuzEksiler(db: Db, malzemeler: readonly number[], g: { halsiz?: true } = {}): Promise<LotsuzEksi[]> {
  if (malzemeler.length === 0) return [];
  const satirlar = await emirleriyle(db, await sorgular.eksiliLotsuzNetler(db, malzemeler, g.halsiz === true));
  if (satirlar.length === 0) return [];
  const { ustleri } = await emirAilesi(db, [...new Set(satirlar.map((x) => x.uretimEmriId))]);
  const yerler = [...yereGore(satirlar).values()].map((l) => {
    const tuketilenler = toplamlar(l.map((x) => ({ uretimEmriId: x.uretimEmriId, net: x.tuketilen })));
    const [netler, bakiye] = [toplamlar(l), binde(l[0]!.bakiye)];
    const hesap = new Map([...netler].map(([emir, net]) => [emir, eksiNeti(net, tuketilenler.get(emir) ?? 0n)]));
    const eksili = [...hesap].flatMap(([emir, net]) => (net < 0n ? [emir] : []));
    return { ...l[0]!, bakiye, netler, hesap, eksili, sahipsiz: l[0]!.statuId === null || eksili.length === 0 ? 0n : [...hesap.values()].reduce((t, x) => t - x, bakiye) };
  });
  const sahipsizler = [...new Set(yerler.flatMap((y) => (y.sahipsiz > 0n ? [y.malzemeId] : [])))];
  const koku = (emir: number): number => ustleri(emir).at(-1) ?? emir;
  // Eksideki işin (ve ailesinin) ayrılanı kendi eksisini kapatan parçadır; yalnız öteki işlerinki korunur.
  const korunur = (y: (typeof yerler)[number], emir: number): boolean => !y.eksili.some((e) => koku(e) === koku(emir));
  const ayrilanlar = sahipsizler.length === 0 ? null : await karsiliksizAyrilanlar(db, sahipsizler, (r) =>
    yerler.some((y) => y.sahipsiz > 0n && y.malzemeId === r.malzemeId && y.statuId === r.statuId && korunur(y, r.uretimEmriId)));
  const ayrilmisi = (y: (typeof yerler)[number]): bigint => {
    let kalan = y.sahipsiz;
    const ayrilan = ayrilanlar?.get([y.malzemeId, y.statuId].join(':'));
    if (ayrilan === undefined || kalan <= 0n) return 0n;
    for (const [emir, m] of ayrilan) {
      if (kalan <= 0n || !korunur(y, emir)) continue;
      const al = m < kalan ? m : kalan;
      ayrilan.set(emir, m - al);
      kalan -= al;
    }
    return y.sahipsiz - kalan;
  };
  return yerler.flatMap((y) => {
    const { malzemeId, konumId, konumKod, statuId, bakiye, netler } = y;
    const eksiler = lotsuzSatirEksileri(bakiye, y.hesap, ustleri, ayrilmisi(y));
    return eksiler.size === 0 ? [] : [{ malzemeId, konumId, konumKod, statuId, bakiye, ortulen: [...eksiler.values()].reduce((t, x) => t + x, 0n), eksiler, netler }];
  });
}
// 4919: başka işin eksisi satırın bakiyesini azaltır; işin orada duran kendi parçası bakiyeden çoktur, satır hiç olmayabilir de. Döner: işin
// (emirler) o satırda, gorunen dışında kullanabileceği parçası. Eksili satır yoksa tek okumadır.
export type OrtuluParcaOkuyucu = (yer: Yer, emirler: readonly number[], gorunen: bigint) => bigint;
export async function ortuluParcalar(db: Db, malzemeler: readonly number[]): Promise<OrtuluParcaOkuyucu> {
  const satirlar = new Map((await lotsuzEksiler(db, malzemeler, { halsiz: true })).map((x) => [yerNo(x), x]));
  if (satirlar.size === 0) return () => 0n;
  const yolda = yereGore(await emirleriyle(db, await sorgular.lotsuzYoldakiler(db, [...satirlar.values()])));
  return (yer, emirler, gorunen) => {
    const s = satirlar.get(yerNo(yer));
    if (s === undefined) return 0n;
    const cikan = yolda.get(yerNo(yer)) ?? [];
    const topla = (m: Iterable<[number, bigint]>, bizim: boolean): bigint => [...m].reduce((t, [e, x]) => (emirler.includes(e) === bizim ? t + x : t), 0n);
    return ortuluPay({
      kendi: topla(s.netler, true), kendiYolda: topla(toplamlar(cikan), true),
      bakiye: s.bakiye, yolda: cikan.reduce((t, x) => t + binde(x.net), 0n), otekiEksi: topla(s.eksiler, false),
    }, gorunen);
  };
}
export interface IstasyonEksisi extends Yer { uretimEmriId: number; konumKod: string; miktar: bigint; karsiliklar: { konumKod: string; miktar: bigint }[] }
// Kapanışın istasyon eksileri: emrin (ve ona katılmış kolun) onaylı eksiye düştüğü yerde hâlâ açık olan, oradaki lotlu parçayla karşılanmayan kısmı.
export async function istasyonEksileri(db: Db, emirler: readonly number[]): Promise<IstasyonEksisi[]> {
  const kollar = [...(await emirlerinBirlesmisKollari(db, emirler)).values()].flat();
  const yerler = await emirleriyle(db, await sorgular.emirlerinEksiIstasyonlari(db, [...new Set([...emirler, ...kollar])]));
  const malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  const acik = new Map((await lotsuzEksiler(db, malzemeler, { halsiz: true })).map((x) => [yerNo(x), x]));
  const eksili = [...yereGore(yerler)].filter(([no]) => acik.has(no));
  if (eksili.length === 0) return [];
  const oteki = await emirleriyle(db, await sorgular.yerlerinOtekiSatirlari(db, malzemeler, eksili.map(([, l]) => l[0]!)));
  const { ustleri } = await emirAilesi(db, [...new Set([...oteki.flatMap((x) => x.uretimEmriId ?? []), ...eksili.flatMap(([no]) => [...acik.get(no)!.eksiler.keys()])])]);
  const otekiler = yereGore(oteki);
  const statuler = [...new Set(eksili.flatMap(([no]) => acik.get(no)!.statuId ?? []))];
  const duranlar = statuler.length === 0 ? [] : await sorgular.statulerinIstasyonlari(db, statuler);
  return eksili.flatMap(([no, l]) => {
    const y = acik.get(no)!;
    const satirlar = new Map<number, typeof oteki>();
    for (const x of otekiler.get(no) ?? []) satirlar.set(x.satirId, [...(satirlar.get(x.satirId) ?? []), x]);
    const kalan = karsilanmayanEksiler(y.eksiler, [...satirlar.values()].map((s) => ({ bakiye: binde(s[0]!.bakiye), netler: toplamlar(s) })), (e) => ustleri(e).at(-1) ?? e);
    const karsiliklar = y.statuId === null ? [] : duranlar.filter((d) => d.malzemeId === y.malzemeId && d.statuId === y.statuId && d.konumId !== y.konumId).map((d) => ({ konumKod: d.konumKod, miktar: binde(d.miktar) }));
    return [...new Set(l.map((x) => x.uretimEmriId))].flatMap((uretimEmriId) => {
      const eksi = emirler.includes(uretimEmriId) ? kalan.get(uretimEmriId) : undefined;
      return eksi === undefined ? [] : [{ uretimEmriId, konumId: y.konumId, konumKod: y.konumKod, malzemeId: y.malzemeId, statuId: y.statuId, miktar: -eksi, karsiliklar }];
    });
  }).sort((a, b) => a.konumKod.localeCompare(b.konumKod) || a.malzemeId - b.malzemeId || (a.statuId ?? Infinity) - (b.statuId ?? Infinity));
}
export interface IstasyonArtisi extends Yer { uretimEmriId: number; konumKod: string; miktar: bigint; bekleyen: bigint; beklenenler: readonly number[] }
// Kapanışın istasyon artıları (K-2 a): emrin orada duran parçası. Başka emrin eksisi onu azaltmaz; yalnız o emrin kapanışında "istasyonda eksi"
// diye yazılan kadar, yoksa kapanış nedeni hiçbir yerde yazmayan bir parçayı bekler. bekleyen: satırda görünmeyen, beklenenler teslim alınca taşınabilen kısım.
export async function istasyonArtilari(db: Db, emirler: readonly number[]): Promise<IstasyonArtisi[]> {
  const satirlar = (await hamNetleriniDuzelt(db, (await sorgular.emirlerinIstasyonNetleri(db, emirler)).map((x) => ({ ...x, net: binde(x.net), bakiye: binde(x.bakiye) })))).filter((x) => x.net > 0n);
  const eksik = satirlar.filter((x) => x.ortak && x.net > x.bakiye);
  const eksililer = (await lotsuzEksiler(db, [...new Set(eksik.map((x) => x.malzemeId))], { halsiz: true })).flatMap((x) => [...x.eksiler.keys()]);
  const yazilanlar = yereGore(eksililer.length === 0 ? [] : await istasyonEksileri(db, [...new Set(eksililer)]));
  const sonuc = new Map<string, IstasyonArtisi>();
  for (const { uretimEmriId, konumId, konumKod, malzemeId, statuId, ortak, net, bakiye } of satirlar) {
    const yer = { malzemeId, konumId, statuId };
    const eksiler = ortak ? yazilanlar.get(yerNo(yer)) ?? [] : [];
    const duran = eksiler.reduce((t, x) => t - x.miktar, bakiye);
    const miktar = net < duran ? net : duran;
    if (miktar <= 0n) continue;
    const gorunen = bakiye > 0n ? bakiye : 0n;
    const bekleyen = miktar > gorunen ? miktar - gorunen : 0n;
    const no = `${String(uretimEmriId)}:${yerNo(yer)}`;
    const onceki = sonuc.get(no);
    sonuc.set(no, {
      uretimEmriId, konumKod, ...yer, miktar: miktar + (onceki?.miktar ?? 0n), bekleyen: bekleyen + (onceki?.bekleyen ?? 0n),
      beklenenler: bekleyen > 0n ? eksiler.map((x) => x.uretimEmriId) : onceki?.beklenenler ?? [],
    });
  }
  return [...sonuc.values()];
}
