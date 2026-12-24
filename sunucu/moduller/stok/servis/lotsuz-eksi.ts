import type { Db } from '#cekirdek/db.ts';
import { emirlerinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, karsilanmayanEksiler, lotsuzSatirEksileri, ortuluPay } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, emirleriyle } from './kol-emri.ts';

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
export async function lotsuzEksiler(db: Db, malzemeler: readonly number[], g: { halsiz?: true } = {}): Promise<LotsuzEksi[]> {
  if (malzemeler.length === 0) return [];
  const satirlar = await emirleriyle(db, await sorgular.eksiliLotsuzNetler(db, malzemeler, g.halsiz === true));
  if (satirlar.length === 0) return [];
  const { ustleri } = await emirAilesi(db, [...new Set(satirlar.map((x) => x.uretimEmriId))]);
  return [...yereGore(satirlar).values()].flatMap((l) => {
    const [{ malzemeId, konumId, konumKod, statuId }, bakiye] = [l[0]!, binde(l[0]!.bakiye)];
    const netler = toplamlar(l);
    const eksiler = lotsuzSatirEksileri(bakiye, netler, ustleri);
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
  const satirlar = (await sorgular.emirlerinIstasyonNetleri(db, emirler)).map((x) => ({ ...x, net: binde(x.net), bakiye: binde(x.bakiye) }));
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
