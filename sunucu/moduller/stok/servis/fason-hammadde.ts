// 5464: ilk operasyonu fason olan işin malzemesi gönderimle firmaya geçer; dönüşte oradan düşer, gönderim azalınca geldiği yere döner.
import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emrinBirlesmisKollari, fasonFirmadaki, type FasonHareketiOlayi } from '../../uretim-emirleri/disari.ts';
import {
  adetMiktari, binde, bindenMetin, birimTopla, type FasonMalzemeSatiri, gelenBirimi, gonderilenMalzemeYok, kotuMalzemeGitmez, tamAdetSayisi, yetenAdet,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { adimBilgisi } from './adim-plani.ts';
import type { YariParca } from './dis-akis.ts';
import { birimi, type ElleStogu, elleHavuzunuOnceKilitle, elleSarfi, elleyiStogaGecir, fasonaElleVerilen, sayimIhtiyaci } from './elle-payi.ts';
import { basindanAl, dusulecekSatirlar, firmadakiHam, firmayaTasi } from './fason-malzemesi.ts';
import { sahibininIsineVer } from './musteri-mali.ts';
import { korumali } from './ortak.ts';
import { acikRezerveler } from './rezerve.ts';
import { ustMalzemesi } from './ust-malzemesi.ts';

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (a: bigint): bigint => (a > 0n ? a : 0n);

// Fason operasyonunda yazılı bütün malzemeler, işlenen (taşınan) başta. Malzemesiz öndeki operasyonda yalnız taşınan vardır (5470).
export async function ilkAdimMalzemeleri(db: Db, isEmriId: number, tasinan: YariParca): Promise<YariParca[]> {
  const digerleri = [...(await adimBilgisi(db, isEmriId))?.girdiler ?? []];
  const kendisi = digerleri.findIndex((g) => g.malzemeNo === tasinan.malzemeId);
  if (kendisi < 0) return [tasinan];
  digerleri.splice(kendisi, 1);
  const parcalar: YariParca[] = [{ ...tasinan }];
  for (const g of digerleri) {
    const birim = gelenBirimi(g.miktar, g.bolen, undefined);
    const ayni = parcalar.find((p) => p.malzemeId === g.malzemeNo);
    if (ayni === undefined) parcalar.push({ malzemeId: g.malzemeNo, statuId: null, emirPartisi: false, birim, hammadde: true });
    else ayni.birim = birimTopla(ayni.birim, birim);
  }
  return parcalar;
}

interface HamGonderimi { uretimEmriId: number; isEmriId: number; adet: number }
// gereken: n adedin stoktan gidecek miktarı. İşlenmeyen malzemenin elle verilen kısmı stoktan çoktan çıkmıştır, sayımda ondan düşer.
interface Kalem { p: YariParca; gereken: (n: number) => bigint; elle: ElleStogu | null; elleden: bigint; satirlar: FasonMalzemeSatiri[]; olan: bigint; yeten: number }

async function gereken(db: Db, g: HamGonderimi, p: YariParca, oncekiAdet: bigint, tasinanMi: boolean): Promise<Kalem['gereken']> {
  // Önceki dönüşte düşen malzeme o dönüşündür, elle verilmiş sayılmaz.
  const elle = tasinanMi ? 0n : (await elleSarfi(db, g.uretimEmriId, p.malzemeId)).elle - binde(await sorgular.fasonDonusundeDusen(db, await birimi(db, g.uretimEmriId), p.malzemeId));
  const ihtiyac = elle <= 0n ? undefined : (await sayimIhtiyaci(db, g.uretimEmriId)).get(p.malzemeId);
  if (ihtiyac === undefined) return (n) => adetMiktari(BigInt(n) * 1000n, p.birim, 1, oncekiAdet);
  const stoktan = (toplam: bigint): bigint => enAz(adetMiktari(toplam, p.birim), sifirdan(ihtiyac - elle));
  return (n) => stoktan(oncekiAdet + BigInt(n) * 1000n) - stoktan(oncekiAdet);
}

// Giden adedin malzemeleri ve stokta alınacakları yerler; gönderim ve penceresi aynı hesabı okur. yalnizOku: pencere kilit almaz.
async function kalemleriOku(db: Db, g: HamGonderimi & { oncekiAdet: bigint; kaynakKonumId?: number; yalnizOku?: true }, hamlar: readonly YariParca[]): Promise<Kalem[]> {
  const oku = g.yalnizOku === true ? { yalnizOku: true as const } : {};
  const kalemler: Kalem[] = [];
  for (const [i, p] of hamlar.entries()) {
    const gerek = await gereken(db, g, p, g.oncekiAdet, i === 0);
    const elle = i > 0 ? null : await fasonaElleVerilen(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, malzemeId: p.malzemeId, statuId: null, hammadde: true, yalnizKendi: true, ...oku });
    const elleden = enAz(sifirdan(elle?.olan ?? 0n), gerek(g.adet));
    const istenen = gerek(g.adet) - elleden;
    // Doğrudan sevkte işlenen malzeme aynı kayıttaki girişten çıkar.
    const satirlar = i === 0 && g.kaynakKonumId !== undefined
      ? basindanAl((await sorgular.konumdakiHam(db, p.malzemeId, g.kaynakKonumId)).map((b) => ({ ...b, konum: b.konumKod, parti: null, miktar: binde(b.miktar) })), istenen)
      : istenen <= 0n ? [] : await dusulecekSatirlar(db, { uretimEmriId: g.uretimEmriId, malzemeId: p.malzemeId, miktar: istenen, ...oku });
    const olan = elleden + satirlar.reduce((t, s) => t + s.miktar, 0n);
    kalemler.push({ p, gereken: gerek, elle, elleden, satirlar, olan, yeten: yetenAdet(g.adet, gerek, olan) });
  }
  return kalemler;
}
// Gidemeyen (kırmızı, kararını bekleyen) malzeme; bir adede yetmeyeni sayılmaz. emirler'in ilki işin kendisidir.
async function gidemeyen(db: Db, p: YariParca, emirler: readonly number[]): Promise<Record<'red' | 'bekleyen', { miktar: string; adet: number }>> {
  const [kotu, { fazla }] = [await sorgular.gidemeyenHam(db, p.malzemeId, emirler), await ustMalzemesi(db, p.malzemeId, emirler[0]!)];
  const say = (m: bigint): { miktar: string; adet: number } => { const adet = Number(tamAdetSayisi(m, p.birim)); return { miktar: adet > 0 ? bindenMetin(m) : '0', adet }; };
  return { red: say(binde(kotu.red) + fazla.red), bekleyen: say(binde(kotu.bekleyen) + fazla.bekleyen) };
}
// Gönderim penceresinin yazdığı: adet kadar gidişte hangi malzemeden ne kadar, nereden gider.
export async function gidecekMalzemeler(db: Db, g: Pick<HamGonderimi, 'uretimEmriId' | 'isEmriId' | 'adet'>, hamlar: readonly YariParca[]): Promise<NonNullable<DepoGonderimBilgisi['malzemeler']>> {
  const { giden } = await fasonFirmadaki(db, g.isEmriId);
  const kalemler = await kalemleriOku(db, { ...g, oncekiAdet: BigInt(giden) * 1000n, yalnizOku: true }, hamlar);
  const kartlar = await malzemeOzetleri(db, hamlar.map((p) => p.malzemeId));
  const emirler = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const kotu = new Map<number, Awaited<ReturnType<typeof gidemeyen>>>();
  for (const k of kalemler) kotu.set(k.p.malzemeId, await gidemeyen(db, k.p, emirler));
  return kalemler.map((k) => ({
    malzemeId: k.p.malzemeId, ad: kartlar.get(k.p.malzemeId)?.kod ?? kartlar.get(k.p.malzemeId)?.ad ?? null, birim: kartlar.get(k.p.malzemeId)?.birim ?? null, adet: g.adet, miktar: bindenMetin(k.gereken(g.adet)),
    yeten: k.yeten, kirmizi: kotu.get(k.p.malzemeId)!.red.miktar, bekleyen: kotu.get(k.p.malzemeId)!.bekleyen.miktar,
    yerler: [...(k.elleden > 0n ? [{ yer: null, parti: null, miktar: bindenMetin(k.elleden) }] : []), ...k.satirlar.map((s) => ({ yer: s.konum, parti: s.parti, miktar: bindenMetin(s.miktar) }))],
  }));
}

// Malzemeyi firmaya taşır. En az yeten malzeme adedi belirler; eksik kalanın gönderimi yine yazılır ve söylenir (4000). Kırmızı ve kararını
// bekleyen malzeme gitmez; eksiği o açıklıyorsa gönderim reddedilir (5432).
export async function hammaddeyiGonder(db: Db, olay: FasonHareketiOlayi, g: HamGonderimi & { emirNo: string; opNo: number; hedef: number; aciklama: string }, hamlar: readonly YariParca[]): Promise<void> {
  const sirali = [...hamlar].sort((a, b) => a.malzemeId - b.malzemeId);
  for (const p of sirali) await elleHavuzunuOnceKilitle(db, g.uretimEmriId, p.malzemeId);
  for (const p of sirali) await sorgular.rezerveKilidi(db, p.malzemeId);
  // Seçilen malzemeyi o anda başka bir kayıt alıyorsa beklenir, kalan üstünden seçilir.
  for (const p of sirali) await sorgular.malzemeBakiyeleriniKilitle(db, p.malzemeId);
  const emirler = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const f = await fasonFirmadaki(db, g.isEmriId);
  const kalemler = await kalemleriOku(db, { ...g, oncekiAdet: BigInt(f.giden - g.adet) * 1000n, ...(olay.dogrudanSevk === undefined ? {} : { kaynakKonumId: olay.dogrudanSevk.kaynakKonumId }) }, hamlar);
  const hazir = Math.min(...kalemler.map((k) => k.yeten));
  const kartlar = await malzemeOzetleri(db, hamlar.map((p) => p.malzemeId));
  const ad = (no: number): string => kartlar.get(no)?.kod ?? kartlar.get(no)?.ad ?? '';
  for (const k of kalemler.filter((x) => x.yeten === hazir && hazir < g.adet)) {
    const kotu = await gidemeyen(db, k.p, emirler);
    const ret = kotuMalzemeGitmez({ ad: ad(k.p.malzemeId), adet: g.adet, hazir, red: kotu.red.adet, bekleyen: kotu.bekleyen.adet });
    if (ret !== null) throw cakisma(olay.sevkKalemiId === null ? ret : `${g.emirNo} OP ${String(g.opNo)}: ${ret}`, { hazirAdet: hazir });
  }
  // Depodan firmaya gidiş işe vermedir. Elle verilmiş malın kime verildiği verilirken denetlendi (5459).
  for (const k of [...kalemler].sort((a, b) => a.p.malzemeId - b.p.malzemeId)) {
    if (k.gereken(hazir) <= k.elleden) continue;
    await sahibininIsineVer(db, k.p.malzemeId, g.uretimEmriId);
    for (const partiId of new Set(basindanAl(k.satirlar.map((s) => ({ ...s })), k.gereken(hazir) - k.elleden).map((s) => s.partiId))) if (partiId !== null) await sahibininIsineVer(db, k.p.malzemeId, g.uretimEmriId, partiId);
  }
  const eksikler: { ad: string; miktar: string }[] = [];
  for (const k of kalemler) {
    const y = { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, malzemeId: k.p.malzemeId, kisiId: olay.kisiId };
    const miktar = k.gereken(hazir);
    const elleden = k.elle === null || k.elleden <= 0n || miktar <= 0n ? 0n
      : await korumali(() => elleyiStogaGecir(db, k.elle!, { kisiId: olay.kisiId, miktar: enAz(k.elleden, miktar), hedefKonumId: g.hedef, aciklama: g.aciklama }));
    await korumali(() => firmayaTasi(db, y, miktar > elleden ? basindanAl(k.satirlar, miktar - elleden) : [], g.hedef, g.aciklama));
    await firmadakiniAyir(db, { ...y, emirler, neden: g.aciklama });
    const eksik = k.gereken(g.adet) - k.olan;
    if (eksik > 0n) eksikler.push({ ad: ad(k.p.malzemeId), miktar: `${bindenMetin(eksik)} ${kartlar.get(k.p.malzemeId)?.birim ?? ''}`.trim() });
  }
  if (hazir === g.adet) return;
  if (olay.dogrudanSevk !== undefined) olay.tasinamayan = g.adet - hazir;
  else olay.uyari = gonderilenMalzemeYok({ emirNo: g.emirNo, opNo: g.opNo, adet: g.adet - hazir, kalemler: eksikler });
}

// Firmadaki malzeme stok toplamından düşmez; işin ayrılanı onu örtmezse başka işler o kadarını serbest sanır ve kendi rafındakini kaybeder.
async function firmadakiniAyir(db: Db, d: { malzemeId: number; uretimEmriId: number; emirler: readonly number[]; neden: string; kisiId: number }): Promise<void> {
  const eksik = await firmadakiHam(db, d.malzemeId, d.emirler) - ((await acikRezerveler(db, d.malzemeId, null)).get(d.uretimEmriId) ?? 0n);
  if (eksik <= 0n) return;
  const r = { malzemeId: d.malzemeId, statuId: null, uretimEmriId: d.uretimEmriId, miktar: bindenMetin(eksik) };
  await sorgular.rezerveArtir(db, r);
  await sorgular.rezerveKaydiYaz(db, { ...r, tur: 'ayir', neden: d.neden, kisiId: d.kisiId });
}
// Gidiş azalınca onun için ayrılan da geri verilir; önceden ayrılmış olan kalır. neden: gidişin kendi açıklaması.
export async function gidisinAyirdiginiBirak(db: Db, d: { malzemeId: number; uretimEmriId: number; neden: string; kisiId: number }): Promise<void> {
  await sorgular.rezerveKilidi(db, d.malzemeId);
  const emirler = [d.uretimEmriId, ...await emrinBirlesmisKollari(db, d.uretimEmriId)];
  const fazla = ((await acikRezerveler(db, d.malzemeId, null)).get(d.uretimEmriId) ?? 0n) - await firmadakiHam(db, d.malzemeId, emirler);
  const miktar = enAz(fazla, binde(await sorgular.nedeninAyirdigi(db, d)));
  if (miktar <= 0n) return;
  const r = { malzemeId: d.malzemeId, statuId: null, uretimEmriId: d.uretimEmriId, miktar: bindenMetin(miktar) };
  await sorgular.rezerveAzalt(db, r);
  await sorgular.rezerveKaydiYaz(db, { ...r, tur: 'kaldir', neden: d.neden, kisiId: d.kisiId });
}
