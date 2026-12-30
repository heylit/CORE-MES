// 5695: fasona şimdi gönderilebilen sağlam adet. Gidişin (parcayiGonder) kaynakları aynı sorgulardan, taşımadan okunur: ekranın gösterdiği,
// pencerenin izin verdiği ve sunucunun kabul ettiği adet birdir. Hiçbir satır kilitlenmez.
import type { Db } from '#cekirdek/db.ts';
import { rotaKontrollu } from '#paylasilan/fason-kontrol.ts';
import { fasonFirmadaki, fasonGidisKaynagi, isEmriOzeti, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { elleTamamlama } from '../elle-payi-kurallar.ts';
import { adetMiktari, binde, FASON_ALANI, tasinanAdet } from '../kurallar.ts';
import type { FasonKaynakYerleri } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import {
  birlesenDallar, emrinPayi, fasonaGidemeyenAdet, fasonDepoYerleri, gitmeyeneGereken, isinParcasi, kontrolOncesiStatu, ortakElle, type DalParcasi, type YariParca,
} from './dis-akis.ts';
import { fasonaElleVerilen } from './elle-payi.ts';
import { gidecekMalzemeler, ilkAdimMalzemeleri } from './fason-hammadde.ts';
import { type FasonAdimi, FASON_KALITELERI, fasonPartiEmirleri, fasonUrunSatirlari, fasonYariSatirlari, kendiEmirleri } from './fason-payi.ts';
import { gidebilecekUrun } from './malzemesiz-fason.ts';
import { ailedenOrtulen, emrinOrtuluPayi } from './rezerv-emri.ts';

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);

// Lot satırı başına alınabilecek miktar. Aynı satır iki okumada görünürse (emrin partisi, sonra kendi adıyla duranı) ilkinin aldığı ikincisinden
// de düşer: büyük olan sayılır. bos: satırda yoldaki teslime ayrılmamış miktar.
interface LotPayi { pay: bigint; bos: bigint }
type Lotlar = Map<string, LotPayi>;
interface Satir { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string; ayrilan: string; pay?: string }
const lotu = (p: Pick<YariParca, 'malzemeId' | 'statuId'>, s: Pick<Satir, 'konumId' | 'partiId' | 'kaliteDurumu'>): string => [p.malzemeId, p.statuId, s.konumId, s.partiId, s.kaliteDurumu].join(':');
function ekle(lotlar: Lotlar, p: Pick<YariParca, 'malzemeId' | 'statuId'>, satirlar: readonly Satir[]): void {
  const okunan = new Map<string, LotPayi>();
  for (const s of satirlar) {
    const bos = binde(s.miktar) - binde(s.ayrilan);
    okunan.set(lotu(p, s), { pay: (okunan.get(lotu(p, s))?.pay ?? 0n) + (s.pay === undefined ? bos : binde(s.pay)), bos });
  }
  for (const [k, o] of okunan) lotlar.set(k, { pay: enCok(lotlar.get(k)?.pay ?? 0n, o.pay), bos: o.bos });
}

async function depodakiler(db: Db, lotlar: Lotlar, p: YariParca, adim: FasonAdimi, yerler: FasonKaynakYerleri): Promise<void> {
  for (const k of FASON_KALITELERI) {
    if (p.emirPartisi) {
      const konumlar = new Set<number>();
      for (const e of await fasonPartiEmirleri(db, adim)) for (const id of await sorgular.emrinDepodakiKonumlari(db, p.malzemeId, p.statuId, e, yerler, k)) konumlar.add(id);
      for (const konumId of konumlar) ekle(lotlar, p, (await fasonYariSatirlari(db, konumId, p, adim, [k])).map((s) => ({ ...s, konumId })));
      await kendiAdiyla(db, lotlar, p, adim, yerler, k);
    } else {
      const satirlar: Satir[] = [];
      for (const e of await fasonPartiEmirleri(db, adim)) satirlar.push(...await emrinPayi(db, p, e, yerler, k));
      ekle(lotlar, p, satirlar);
    }
  }
}
async function kendiAdiyla(db: Db, lotlar: Lotlar, p: YariParca, adim: FasonAdimi, yerler: FasonKaynakYerleri, kalite: (typeof FASON_KALITELERI)[number]): Promise<void> {
  const satirlar: Satir[] = [];
  for (const e of await kendiEmirleri(db, adim)) satirlar.push(...await sorgular.emrinDepodakiPaylari(db, p.malzemeId, p.statuId, e, yerler, kalite));
  ekle(lotlar, p, satirlar);
}
async function istasyondakiler(db: Db, lotlar: Lotlar, yari: YariParca | null, p: YariParca, adim: FasonAdimi, konumId: number): Promise<void> {
  if (yari === null) ekle(lotlar, p, (await fasonUrunSatirlari(db, konumId, p.malzemeId, adim)).filter((s) => FASON_KALITELERI.includes(s.kaliteDurumu)).map((s) => ({ ...s, konumId })));
  else ekle(lotlar, p, (await fasonYariSatirlari(db, konumId, yari, adim, FASON_KALITELERI)).map((s) => ({ ...s, konumId })));
  if (p.emirPartisi) for (const k of FASON_KALITELERI) await kendiAdiyla(db, lotlar, p, adim, { turler: [], istasyonlar: [], konumlar: [konumId] }, k);
  if (yari === null || yari.emirPartisi || yari.statuId === null) return;
  // Başka işin eksisinin örttüğü lotsuz parça bakiyede görünmez; görünenle birlikte sayılmaz, büyüğü alınır.
  const yer = { malzemeId: yari.malzemeId, konumId, statuId: yari.statuId };
  const ortulu = enCok(await emrinOrtuluPayi(db, yer, adim.uretimEmriId), await ailedenOrtulen(db, yer, adim.uretimEmriId, true));
  const k = lotu(yari, { konumId, partiId: null, kaliteDurumu: 'serbest' }), gorunen = lotlar.get(k);
  if (ortulu > (gorunen === undefined ? 0n : enAz(gorunen.pay, gorunen.bos))) lotlar.set(k, { pay: ortulu, bos: ortulu });
}
async function kabuldekiler(db: Db, lotlar: Lotlar, p: YariParca, statuId: number | null | undefined, adim: FasonAdimi): Promise<void> {
  const netler = await sorgular.emrinKabuldekiNeti(db, p.malzemeId, await fasonPartiEmirleri(db, adim), statuId === undefined ? {} : { statuId });
  for (const n of netler) {
    const b = await sorgular.bakiyeOku(db, p.malzemeId, n.konumId, n.partiId, n.statuId, n.kaliteDurumu);
    ekle(lotlar, { malzemeId: p.malzemeId, statuId: n.statuId }, [{ ...n, miktar: b?.miktar ?? '0', ayrilan: '0', pay: n.miktar }]);
  }
}

export interface FasonGidecegi { uretimEmriId: number; isEmriId: number; malzemeNo: number; gidecek: number }
type Kaynak = NonNullable<Awaited<ReturnType<typeof fasonGidisKaynagi>>>;
// Bir parçanın (birleştirmede bir dalın) sağlamından karşılanan adet. alinan: önceki dalların aynı satırlardan aldığı.
async function parcaninSaglami(
  db: Db, g: FasonGidecegi, d: { yari: YariParca | DalParcasi | null; istasyonKonumu: number | null; kaynak: Kaynak }, alinan: Map<string, bigint>,
): Promise<{ adet: number; statuId: number | null | undefined; parca: YariParca; hareket: number }> {
  const adim: FasonAdimi = { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId };
  const parca: YariParca = d.yari ?? { malzemeId: g.malzemeNo, statuId: null, emirPartisi: true, birim: '1' };
  const f = await fasonFirmadaki(db, g.isEmriId);
  const onceki = BigInt(f.giden) * 1000n;
  const istenen = adetMiktari(BigInt(g.gidecek) * 1000n, parca.birim, 1, onceki);
  const depo = await fasonDepoYerleri(db, adim, d.istasyonKonumu);
  const lotlar: Lotlar = new Map();
  const kabulden = d.istasyonKonumu === null && rotaKontrollu((await uretimEmriOzeti(db, g.uretimEmriId))?.kontrolModeli);
  const statuId = !kabulden ? parca.statuId : d.yari === null || d.kaynak.statuOpNo === undefined ? d.yari?.statuId : await kontrolOncesiStatu(db, g.malzemeNo, d.kaynak.statuOpNo, g.uretimEmriId);
  const aranan = kabulden ? { ...parca, statuId: statuId ?? null } : parca;
  await depodakiler(db, lotlar, aranan, adim, FASON_ALANI);
  await depodakiler(db, lotlar, aranan, adim, depo);
  if (kabulden) await kabuldekiler(db, lotlar, parca, statuId, adim);
  else if (d.istasyonKonumu !== null) await istasyondakiler(db, lotlar, d.yari, parca, adim, d.istasyonKonumu);
  const tavan = d.yari !== null ? istenen
    : enAz(istenen, enCok(0n, (await gidebilecekUrun(db, { ...adim, malzemeId: g.malzemeNo, istasyonlu: d.istasyonKonumu !== null }, { istenen, hak: BigInt(g.gidecek) * 1000n, gidecek: g.gidecek })).miktar));
  let bulunan = 0n;
  for (const [k, l] of lotlar) {
    const m = enAz(enAz(l.pay, l.bos - (alinan.get(k) ?? 0n)), tavan - bulunan);
    if (m <= 0n) continue;
    bulunan += m;
    alinan.set(k, (alinan.get(k) ?? 0n) + m);
  }
  // Emre elle verilenden üretilmiş parça stokta görünmez; gidiş onu da gönderir.
  if (d.yari !== null && bulunan < istenen) {
    const e = await fasonaElleVerilen(db, {
      ...adim, malzemeId: aranan.malzemeId, statuId: aranan.statuId, yalnizOku: true, ...(d.yari.hammadde === undefined ? {} : { hammadde: d.yari.hammadde }), ...(d.yari.dalOp === undefined ? {} : { dalOp: d.yari.dalOp }),
    });
    if (e !== null) bulunan += elleTamamlama({ adet: BigInt(g.gidecek) * 1000n, onceki, birim: parca.birim, mevcut: bulunan, olan: e.olan, ortak: ortakElle(e), digerleri: await gitmeyeneGereken(db, aranan, adim, g.gidecek) });
  }
  return { adet: tasinanAdet(bulunan, g.gidecek, parca.birim, onceki, f.hareket + 1), statuId, parca, hareket: f.hareket + 1 };
}

// İlk operasyonu fason iş (5464): en az yeten malzeme adedi belirler; eksiği kırmızı ya da kararını bekleyen malzemeyse gidiş reddedilir.
async function hamdanHazir(db: Db, g: FasonGidecegi, hamlar: readonly YariParca[]): Promise<number> {
  const kotuHalMi = await kotuHalOkuyucu(db, hamlar.map((p) => p.malzemeId));
  if (!hamlar.some((p) => kotuHalMi(p.malzemeId, undefined))) return g.gidecek;
  const l = await gidecekMalzemeler(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, adet: g.gidecek }, hamlar);
  const hazir = Math.min(...l.map((m) => m.yeten));
  return hazir < g.gidecek && l.some((m) => m.yeten === hazir && binde(m.kirmizi) + binde(m.bekleyen) > 0n) ? hazir : g.gidecek;
}

// Gidecek adedin sunucunun yazacağı kadarı. Tek parçalı işte kötü (kırmızı, kararını bekleyen) parça yoksa stokta bulunamayan bugünkü gibi
// uyarıyla gider (4000), adet kısılmaz; birleştirmede eksik dal her durumda durdurur (5057). kotuHalMi: malzemenin bu hâlinde işin
// kötü parçası olabilir mi; olamazsa sağlam parçanın yerleri hiç aranmaz.
export async function fasonaHazirAdet(db: Db, g: FasonGidecegi, kotuHalMi: KotuHal): Promise<number> {
  if (g.gidecek <= 0) return 0;
  const yari = await isinParcasi(db, g.uretimEmriId, g.malzemeNo, g.isEmriId);
  if (yari?.hammadde === true) return hamdanHazir(db, g, await ilkAdimMalzemeleri(db, g.isEmriId, yari));
  const dallar = yari === null ? await birlesenDallar(db, g.uretimEmriId, g.malzemeNo, g.isEmriId) : null;
  if (dallar === null && !kotuHalMi(yari?.malzemeId ?? g.malzemeNo, undefined, g.uretimEmriId)) return g.gidecek;
  const kaynak = await fasonGidisKaynagi(db, g.isEmriId);
  if (kaynak === null) return g.gidecek;
  if (dallar !== null) {
    const alinan = new Map<string, bigint>();
    let hazir = g.gidecek;
    for (const dal of dallar) hazir = Math.min(hazir, (await parcaninSaglami(db, g, { yari: dal, istasyonKonumu: dal.istasyonKonumId, kaynak }, alinan)).adet);
    return hazir;
  }
  if (kaynak.oncekiIsEmriId === null) return g.gidecek;
  // Lotsuz stokta kötü parçanın kimin olduğu ancak işin netinden anlaşılır; çoğu zaman başka işindir.
  const parca = yari ?? { malzemeId: g.malzemeNo, birim: '1' };
  const hepsi = await fasonaGidemeyenAdet(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId }, { malzemeId: parca.malzemeId, birim: parca.birim, statuId: undefined }, 1);
  if (hepsi.miktar === 0n) return g.gidecek;
  const onceki = await isEmriOzeti(db, kaynak.oncekiIsEmriId);
  const s = await parcaninSaglami(db, g, { yari, istasyonKonumu: onceki?.istasyonId == null ? null : await sorgular.istasyonKonumu(db, onceki.istasyonId), kaynak }, new Map());
  if (s.adet >= g.gidecek || !kotuHalMi(s.parca.malzemeId, s.statuId, g.uretimEmriId)) return g.gidecek;
  const kotu = await fasonaGidemeyenAdet(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId }, { ...s.parca, statuId: s.statuId }, s.hareket);
  return kotu.red + kotu.bekleyen > 0 ? s.adet : g.gidecek;
}
// Birçok iş için aynı süzgeç: kötü hâller tek sorguda okunur. uretimEmriId verilirse yalnız o emrin eline geçmiş kötü parça sayılır; bölünen işte
// (bolunen) parça ailenin öteki emrinin adında olabileceğinden hepsi sayılır.
export type KotuHal = (malzemeId: number, statuId: number | null | undefined, uretimEmriId?: number) => boolean;
export async function kotuHalOkuyucu(db: Db, malzemeIdler: readonly number[], bolunen: ReadonlySet<number> = new Set()): Promise<KotuHal> {
  const haller = malzemeIdler.length === 0 ? [] : await sorgular.kotuParcaliHaller(db, malzemeIdler);
  return (malzemeId, statuId, emir) => haller.some((h) => h.malzemeId === malzemeId && (statuId === undefined || h.statuId === statuId) && (emir === undefined || bolunen.has(emir) || h.uretimEmriId === emir));
}
