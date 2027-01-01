// 5834: alt parçaya sonradan verilen karar, onu kararını beklerken almış üst işin parçasına ve ürününe de işler. Yalnız kararı beklediği için bekleyen
// çevrilir: üst işin kendi kararını, öteki malzemesinin kararını ya da fason dönüşünü bekleyen bekler.
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, adimGecisi, bolunmeAilesi, emirlerinKatildigi, emirleriStoktanOnceKilitle, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import { MALZEMENIN_KARARINI_BEKLER } from '../gecen-karar-kurallar.ts';
import { KALITE_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bulunamayanUrunIletisi } from '../ust-ise-karar-kurallar.ts';
import { hesabinPayi, kollariyla, type PaySahibi } from './aile-payi.ts';
import { alanIsler, alinanKusurlular, altParcaGirdileri, katilanKollar, tasinanKararsiz } from './alt-parca-bugun.ts';
import { bekleyenSartli } from './bekleyen-sarti.ts';
import { kararaBagla } from './gecen-karar.ts';
import { altIsleri } from './girdi-kaynaklari.ts';
import { giristekiler, type Hal, halleriKilitle, hallerinTeslimleri, isinHalleri, karantinasiz, karantinayiOku, stoktaOku } from './isin-halleri.ts';
import { duranPay, serbestteniCevir } from './isin-payi.ts';
import { sirasizinKalitesiniYaz } from './kusurlu-gecis.ts';
import { korumali } from './ortak.ts';
import { besledigiEmreAyir } from './rezerve.ts';
import { type BekleyenHal, kararIsleyicisi } from './uygunsuzluk-karari.ts';

const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Alt işin parçasını kararını beklerken almış üst işler. Yoksa hiçbir satır okunmaz, kilitlenmez.
export async function kararsizAlanlar(db: Db, altEmri: number): Promise<{ malzemeId: number; ustler: number[]; tasinan: bigint } | null> {
  const alt = await uretimEmriOzeti(db, altEmri), besledigi = alt?.besledigiEmirId ?? null;
  const kok = besledigi !== null || alt === null ? besledigi : await kokununBesledigi(db, altEmri);
  if (alt === null || alt.malzemeNo === null || kok === null) return null;
  const alinanlar = (await sorgular.altParcaAlinanlari(db, await alanIsler(db, [kok]), alt.malzemeNo)).filter((x) => x.kalite === 'karar_bekliyor' && binde(x.miktar) > 0n);
  // Dönmüş kolun parçası katıldığı işindir.
  const katildigi = await emirlerinKatildigi(db, alinanlar.map((x) => x.emirId));
  return alinanlar.length === 0 ? null : { malzemeId: alt.malzemeNo, ustler: [...new Set(alinanlar.map((x) => katildigi.get(x.emirId)?.emirId ?? x.emirId))], tasinan: topla(alinanlar.filter((x) => x.partiId !== null), (x) => binde(x.miktar)) };
}
export async function kokununBesledigi(db: Db, emirId: number): Promise<number | null> {
  for (const { emirId: e } of await bolunmeAilesi(db, emirId)) { const b = (await uretimEmriOzeti(db, e))?.besledigiEmirId ?? null; if (b !== null) return b; }
  return null;
}

export const partininIsi = async (db: Db, partiId: number): Promise<number | null> => (await sorgular.partiBul(db, partiId))?.uretimEmriId ?? null;
// Karar yazılmadan önce çağrılır: üst işler stok satırlarından önce kilitlenir. isle, karar yazıldıktan sonra çağrılır. gecen: parçanın
// üst işlerde işlenmiş, artık alt işin stoğunda aranmayacak miktarı; önceden karar almış olanı sayılmaz. once: alt işin bu karardan önceki hesabı.
export async function ustIsiHazirla(db: Db, altEmri: number, once: AdimGecisi | null = null): Promise<{ isle: (kisiId: number) => Promise<string[]>; gecen: bigint }> {
  const alanlar = await kararsizAlanlar(db, altEmri);
  if (alanlar === null) return { isle: () => Promise.resolve([]), gecen: 0n };
  await emirleriStoktanOnceKilitle(db, alanlar.ustler);
  const gecen = once === null ? alanlar.tasinan : await tasinanKararsiz(db, { ...alanlar, altEmri, once });
  return { isle: (kisiId) => usteIsle(db, kisiId, altEmri, alanlar), gecen };
}
async function usteIsle(db: Db, kisiId: number, altEmri: number, { malzemeId, ustler }: { malzemeId: number; ustler: readonly number[] }): Promise<string[]> {
  const altNo = (await uretimEmriOzeti(db, altEmri))!.emirNo, iletiler: string[] = [], hesaplar = new Set<number>();
  for (const ust of ustler) {
    const gecis = await adimGecisi(db, ust, { kararsiz: true });
    if (gecis === null || hesaplar.has(gecis.kok)) continue;
    hesaplar.add(gecis.kok);
    const ustteki = await ustIsiHazirla(db, ust);
    iletiler.push(...await korumali(() => isle(db, { kisiId, ust, malzemeId, gecis, altNo, usteGecen: ustteki.gecen })));
    await korumali(() => sirasizinKalitesiniYaz(db, { uretimEmriId: ust, kisiId }));
    iletiler.push(...await ustteki.isle(kisiId));
  }
  return iletiler;
}

// Karardan sonraki sayım ve azaltma, dönen ve yeniden giren parçayı alındığı hâliyle yazar: karar o parçaya da işler.
export async function alinanKararlariniYaz(db: Db, { uretimEmriId: ust, kisiId }: { uretimEmriId: number; kisiId: number }): Promise<void> {
  for (const malzemeId of await sorgular.beklerkenAlinanlar(db, [ust, ...await katilanKollar(db, [ust])])) {
    const [alt] = await altIsleri(db, [ust], malzemeId), gecis = alt === undefined ? null : await adimGecisi(db, ust, { kararsiz: true });
    if (alt !== undefined && gecis !== null) await isle(db, { kisiId, ust, malzemeId, gecis, altNo: (await uretimEmriOzeti(db, alt))!.emirNo });
  }
}

interface Islenen { kisiId: number; ust: number; malzemeId: number; gecis: AdimGecisi; altNo: string; usteGecen?: bigint; beklet?: bigint; kayip?: Kusur }
// Alt parçanın kararına göre kırmızı ya da bekler olması gereken, üst işte öyle bulunamayan adet.
export interface Kusur { red: number; bekleyen: number }
export const bulunamayanKusur = async (db: Db, g: Islenen): Promise<Kusur> => (await ustunHali(db, g, false))?.acik() ?? { red: 0, bekleyen: 0 };

async function ustunHali(db: Db, g: Islenen, kilitle: boolean) {
  const { kisiId, ust, malzemeId, gecis } = g, hesap = await hesabinPayi(db, ust, gecis), kollar = await katilanKollar(db, hesap.uyeler), emir = (await uretimEmriOzeti(db, hesap.kok))!;
  // Dönen parça yeniden sayılana kadar stokta kolunun adına durur.
  const sahip = kollariyla(hesap, kollar);
  const haller = await isinHalleri(db, gecis, null, gecis.butunAdimlar()), teslimler = await (kilitle ? halleriKilitle : hallerinTeslimleri)(db, haller), karantina = await karantinayiOku(db, sahip);
  const butun = await altParcaGirdileri(db, sahip.uyeler, malzemeId, await altIsleri(db, hesap.uyeler, malzemeId));
  const girdiler = butun.filter((x) => !kollar.includes(x.emirId)), kolunki = butun.filter((x) => kollar.includes(x.emirId));
  const yeri = (x: { malzemeId: number; isEmriId: number | null; hedefStatuId: number | null }, kol = false): number =>
    haller.findIndex((h) => (x.isEmriId === null || kol ? h.malzemeId === x.malzemeId && h.statuId === x.hedefStatuId : h.adimlar.includes(gecis.asilAdim(x.isEmriId))));
  const bas = Math.min(...[...girdiler.map((x) => yeri(x)), ...kolunki.map((x) => yeri(x, true))].filter((y) => y >= 0));
  if (!Number.isFinite(bas)) return null;
  // Alınanın adedi: bir üründe birden çok parça varsa kusurlusu ayrı ürüne düşer, yarım ürün serbest kalmaz. Aynı operasyonda alan partiler bir arada
  // sayılır: operasyonun sayılanı partilerin toplamıdır.
  const adedi = <X extends Parameters<typeof yeri>[0]>(l: readonly X[], ne: (x: X) => bigint, hepsi: (x: X) => bigint): number => {
    const yerler = new Map<string, X[]>();
    for (const x of l) { const y = `${String(yeri(x))}|${String(x.malzemeId)}`; yerler.set(y, [...(yerler.get(y) ?? []), x]); }
    return [...yerler.values()].reduce((t, k) => {
      const h = haller[yeri(k[0]!)], alinan = topla(k, hepsi), sayilan = h === undefined || alinan <= 0n ? 0 : gecis.sayilani(h.adimlar.flatMap((a) => gecis.esleri(a)), true);
      return t + (sayilan === 0 ? 0 : Math.ceil(sayilan * Number(topla(k, ne)) / Number(alinan) - 1e-9));
    }, 0);
  };
  const kolAdedi = (ne: 'red' | 'bekleyen' | 'sartli'): number => kolunki.reduce((t, x) => { const h = haller[yeri(x, true)]; return h === undefined ? t : t + Math.ceil(h.olcek.adede(x[ne]) - 1e-9); }, 0);
  const say = (ne: 'red' | 'bekleyen' | 'sartli'): number => adedi(girdiler, (x) => x[ne], (x) => x.hepsi) + kolAdedi(ne);
  const otekiler = adedi((await alinanKusurlular(db, hesap.uyeler)).filter((x) => x.malzemeId !== malzemeId && !haller.some((h) => h.malzemeId === x.malzemeId && h.statuId === x.statuId)),
    (x) => binde(x.bekleyen), (x) => binde(x.hepsi));
  const okunan: { h: Hal; bekleyen: number; miktar: bigint; red: number; sartli: number }[] = [];
  const isleyicisi = async (h: Hal, hedef: KaliteDurumu) => {
    const i = await kararIsleyicisi(db, {
      kisiId, malzemeId: h.malzemeId, statuId: h.statuId, sahip, donusler: giristekiler(h, karantina), tutan: null, hedef, aciklama: `${KALITE_KARARI}: alt parça ${hedef === 'red' ? 'ret' : 'onay'} · ${g.altNo}`, emirNo: emir.emirNo,
    });
    return { ...i, oku: async (kimin: PaySahibi): Promise<BekleyenHal> => karantinasiz(await i.oku(kimin), { ...h, kendi: false }, karantina) };
  };
  for (const h of haller.slice(bas)) {
    const s = await stoktaOku(db, h, await isleyicisi(h, 'red'), { sahip, gecis, teslimler: teslimler.get(h)!, karantina });
    okunan.push({ h, bekleyen: s.pay.bekleyen, miktar: s.bekleyen, red: s.pay.red, sartli: h.olcek.adede(topla(await duranPay(db, h, 'sartli', sahip), (x) => x.alinan)) });
  }
  const adimlar = haller.slice(bas).flatMap((h) => h.adimlar), kendi = (hal: string): number => gecis.yerler().reduce((t, y) => (adimlar.includes(y.adim) && y.hal === hal ? t + y.adet : t), 0);
  const toplam = (ne: 'bekleyen' | 'red' | 'sartli'): number => okunan.reduce((t, x) => t + x[ne], 0);
  const acik = (): Kusur => ({ red: Math.max(0, say('red') - Math.max(0, toplam('red') - kendi('red'))), bekleyen: kendi('bekleyen') + otekiler + say('bekleyen') - toplam('bekleyen') });
  return { sahip, emir, butun, otekiler, okunan, teslimler, isleyicisi, say, kendi, toplam, acik };
}
export async function isle(db: Db, g: Islenen): Promise<string[]> {
  const { kisiId } = g, hal = await ustunHali(db, g, true);
  if (hal === null) return [];
  const { sahip, emir, butun, otekiler, okunan, teslimler, isleyicisi, say, kendi, toplam, acik } = hal, { red } = acik();
  // Ürüne en yakın olan önce: sevke ya da üst işe gidebilecek olan odur.
  const cevir = async (hedef: 'red' | 'serbest', istenen: number, sartli: number): Promise<{ kalan: number; urun: bigint }> => {
    let kalan = istenen, sartliKalan = sartli, urun = 0n;
    for (const x of [...okunan].reverse()) {
      const adet = Math.min(kalan, x.bekleyen);
      if (adet <= 0) continue;
      const miktar = adet >= x.bekleyen - 1e-6 ? x.miktar : enAzi(x.miktar, x.h.miktari(BigInt(Math.round(adet * 1000)))), kalanlar = [{ kart: undefined, kalan: miktar }];
      const isleyici = await isleyicisi(x.h, hedef);
      await kararaBagla(db, isleyici, hedef, teslimler.get(x.h)!, kalanlar, sahip, hedef === 'red' ? null : { bekleyen: (kimin) => bekleyenSartli(db, x.h, kimin.uyeler), sonradan: x.h.miktari(BigInt(Math.max(0, sartliKalan)) * 1000n) });
      const cevrilen = miktar - kalanlar[0]!.kalan, cevrilenAdet = cevrilen === x.miktar ? x.bekleyen : x.h.olcek.adede(cevrilen);
      x.bekleyen -= cevrilenAdet;
      x.miktar -= cevrilen;
      kalan -= cevrilenAdet;
      sartliKalan -= cevrilenAdet;
      if (x.h.malzemeId === emir.malzemeNo && hedef === 'serbest') urun += cevrilen - isleyici.uygunsuzluktan();
    }
    return { kalan, urun };
  };
  const serbestten = async (hedef: 'karar_bekliyor' | 'red', istenen: number): Promise<number> => {
    let kalan = istenen;
    for (const { h } of [...okunan].reverse()) {
      if (kalan <= 1e-9) break;
      const cevrilenler = await serbestteniCevir(db, h, hedef, { kisiId, sahip, miktar: h.miktari(BigInt(Math.round(kalan * 1000))), aciklama: `${KALITE_KARARI}: alt parça ${hedef === 'red' ? 'ret' : 'bekliyor'} · ${g.altNo}${hedef === 'red' ? '' : MALZEMENIN_KARARINI_BEKLER}`, tutan: null });
      kalan -= h.olcek.adede(topla(cevrilenler, (x) => x.miktar));
    }
    return kalan;
  };
  const bekleyenden = await cevir('red', red, 0);
  // Sayımı azaltılan üründen dönen, önceki operasyona girdiği sağlam hâliyle yazılır: yalnız bu azaltmayla kaybolan kusur sağlamdan geri alınır.
  const redKaybi = g.kayip === undefined ? 0 : Math.min(bekleyenden.kalan, Math.max(0, red - g.kayip.red));
  const kalan = bekleyenden.kalan - redKaybi + await serbestten('red', redKaybi);
  const cozulen = Math.max(0, toplam('bekleyen') - kendi('bekleyen') - otekiler - say('bekleyen') - kalan);
  const { urun } = await cevir('serbest', cozulen, say('sartli') - toplam('sartli'));
  if (g.kayip !== undefined) await serbestten('karar_bekliyor', acik().bekleyen - Math.max(0, g.kayip.bekleyen));
  if (g.beklet !== undefined) await serbestten('karar_bekliyor', Math.min(acik().bekleyen, Math.ceil(say('bekleyen') * Number(g.beklet) / Number(topla(butun, (x) => x.bekleyen)) - 1e-9)));
  if (urun > 0n) await besledigiEmreAyir(db, kisiId, emir.besledigiEmirId, emir.malzemeNo!, urun);
  // Bir üst işe geçmiş ürüne karar orada işler.
  const gecen = okunan.find((x) => x.h.malzemeId === emir.malzemeNo)?.h.olcek.adede(g.usteGecen ?? 0n) ?? 0;
  return kalan > gecen ? [bulunamayanUrunIletisi(emir.emirNo, kalan - gecen)] : [];
}
