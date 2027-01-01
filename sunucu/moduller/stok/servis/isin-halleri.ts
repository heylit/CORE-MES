// İşin parçasının stoktaki hâlleri ve oralarda duran payı (5401). Yalnız okur: kararı gecen-karar.ts işler, uygunsuzluğu uygunsuzluk-kapanisi.ts kapatır.
import type { Db } from '#cekirdek/db.ts';
import { adimGecisi, type AdimGecisi, emirlerinBirlesmisKollari, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { kokuyle, netleriTopla } from '../aile-payi-kurallar.ts';
import { DONEN_PARCA_RETI, KUSKULU_PARCA, MALZEMENIN_KARARINI_BEKLER, ONCEKI_KARARI_BEKLER, stoktaDuran, type StoktakiPay } from '../gecen-karar-kurallar.ts';
import { binde, fasonGkkBekleyeni, kararinTeslimleri, type KararNeti, kararPayi } from '../kurallar.ts';
import { OLCEK_TABANI, type ParcaOlcegi, parcaOlcegi } from '../olcum-ayirmasi-kurallar.ts';
import { ayniLot, ILK_PARCA_RETI, type LotYeri, OLCUM_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kirmiziNedenleri, type KirmiziNedenleri } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { alinanKusurlular } from './alt-parca-bugun.ts';
import { hesabinPayi, type PaySahibi, teslimleriyle } from './aile-payi.ts';
import { adimParcasiBirimi, type AdimParcasi } from './dis-akis.ts';
import { butunNetler, duranPay, HEPSI, isinEksisi, type ParcaHali } from './isin-payi.ts';
import { type BekleyenHal, bekleyenPaylar, type KararIsleyici, lotlarinRedPaylari, uygunsuzluksuzOku } from './uygunsuzluk-karari.ts';

const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
export type YoldakiBekleyen = Awaited<ReturnType<typeof sorgular.kararBekleyenTeslimler>>[number];

// Parçanın bir hâli: rota sırasıyla sayılan adımlar, aynı malzeme ve statüde duranlar bir arada (rework adımı öncekinin statüsünü taşır). Adımlar hesabın
// kökündeki emrindir (5386).
// kendi: kararı verilen adımın hâli. sonrasi: bir sonraki sayılan adıma kadarki sayılmayan adımların (fason, kontrol) hâlleri.
interface AdimHali extends AdimParcasi { adimlar: number[]; olcek: ParcaOlcegi }
export interface Hal extends AdimHali { kendi: boolean; sonrasi: readonly AdimHali[] }
const ayniHal = (a: ParcaHali, b: ParcaHali): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
// İzlenmeyen adımın parçası stokta yoktur, hâli de olmaz.
async function adimHalleri(db: Db, uretimEmriId: number, adimlar: readonly number[]): Promise<AdimHali[]> {
  const haller: AdimHali[] = [];
  for (const id of adimlar) {
    const birim = await adimParcasiBirimi(db, uretimEmriId, id), hal = birim === null ? undefined : haller.find((h) => ayniHal(h, birim));
    if (hal !== undefined) hal.adimlar.push(id);
    else if (birim !== null) haller.push({ ...birim, adimlar: [id], olcek: parcaOlcegi(birim.miktari(OLCEK_TABANI * 1000n)) });
  }
  return haller;
}
export async function isinHalleri(db: Db, gecis: AdimGecisi, isEmriId: number | null, adimlar = gecis.adimlar()): Promise<Hal[]> {
  const kararin = isEmriId === null ? null : gecis.asilAdim(isEmriId), sayilanlar = await adimHalleri(db, gecis.kok, adimlar), haller: Hal[] = [];
  for (const h of sayilanlar) {
    // Statüsüz duran aynı malzeme işlenmemiş hammaddedir, adımın parçası değildir.
    const sonrasi = (await adimHalleri(db, gecis.kok, gecis.atlananlar(h.adimlar))).filter((a) => !sayilanlar.some((x) => ayniHal(x, a)) && (a.statuId !== null || a.malzemeId !== h.malzemeId));
    haller.push({ ...h, kendi: kararin !== null && h.adimlar.includes(kararin), sonrasi });
  }
  return haller;
}
const isinHaliMi = (haller: readonly Hal[]) => (x: ParcaHali): boolean => haller.some((h) => ayniHal(h, x) || h.sonrasi.some((a) => ayniHal(a, x)));
const BIRIM_ADEDI = 1_000;
// Hatalı ayrılıp kabul edilen (ya da yeniden işlenen) parça işe döner, ham maddesini kolu almıştır. Dönmemiş ve reddedilmiş kol katılmamıştır.
const donenKollar = async (db: Db, emirler: readonly number[]): Promise<sorgular.KusurluAlinan[]> => {
  const kollar = [...new Set([...(await emirlerinBirlesmisKollari(db, emirler)).values()].flat())].filter((k) => !emirler.includes(k));
  return kollar.length === 0 ? [] : alinanKusurlular(db, kollar);
};
// İşin aldığı malzeme hâlâ karar bekliyor ya da alındıktan sonra şartlı kabul edilmiş mi: ilk parça onayı o parçayı serbest yapamaz (5787).
export async function malzemesiSerbestDegil(db: Db, emirler: readonly number[], gecis: AdimGecisi): Promise<boolean> {
  const alinanlar = [...await alinanKusurlular(db, emirler), ...await donenKollar(db, emirler)].filter((x) => Number(x.bekleyen) > 0 || Number(x.sonraSartli) > 0);
  if (alinanlar.length === 0) return false;
  const isinki = isinHaliMi(await isinHalleri(db, gecis, null, gecis.butunAdimlar()));
  return alinanlar.some((x) => !isinki(x));
}
// İşe başka yerden (hammadde, yan malzeme, üst emir) kararını beklerken ya da şartlı girmiş girdi; onu bu işin kararları çözmez. bekleyen, sartli: kararı
// verilen adımdan (isEmriId; null: hepsi) sonra girenin düştüğü parça, her hâlde oraya kadar girenler. Ret (retMi) adımda ve sonra girenin kararı değildir;
// onay önceden gireninkini de vermez: malzemesi bekleyen parça bekler (5787). sonraSartli: beklerken girip
// sonradan şartlı kabul edilmiş kadarı; onay onu şartlı yapar.
export async function disaridanGirenler(
  db: Db, g: { sahip: PaySahibi; isEmriId: number | null; haller: readonly Hal[]; gecis: AdimGecisi; retMi?: boolean },
): Promise<{ bekleyenVar: boolean; bekleyen: number[]; sartli: number[]; sonraSartli: number[] }> {
  const { haller, gecis } = g, isinki = isinHaliMi(haller), butun = await isinHalleri(db, gecis, null, gecis.butunAdimlar()), oncekiHali = isinHaliMi(butun);
  const kendi = (await alinanKusurlular(db, g.sahip.uyeler)).filter((x) => !isinki(x)), sira = gecis.adimlar(), kararin = g.isEmriId === null ? -1 : sira.indexOf(gecis.asilAdim(g.isEmriId));
  const donenler = (await donenKollar(db, g.sahip.uyeler)).filter((x) => !isinki(x));
  const hali = (x: sorgular.KusurluAlinan): Hal | undefined => [...haller, ...butun].find((h) => ayniHal(h, { malzemeId: x.malzemeId, statuId: x.hedefStatuId }));
  const parcasi = (x: sorgular.KusurluAlinan, adim: number | undefined, adedi: (miktar: number) => (son: number) => number) => {
    const yeri = adim === undefined ? -1 : sira.indexOf(adim), onceki = yeri < kararin || (yeri === kararin && g.retMi !== true);
    return adim === undefined || (onceki && (g.retMi === true || oncekiHali(x))) ? [] : [{ yeri, bekleyen: adedi(Number(x.bekleyen)), sartli: adedi(onceki ? 0 : Number(x.sartli) - Number(x.sonraSartli)), sonraSartli: adedi(Number(x.sonraSartli)) }];
  };
  const parcalar = [...kendi.flatMap((x) => {
    // Adımı yazılmamış girdi kararın hemen ardındaki adımda girmiş sayılır.
    const adim = x.isEmriId === null ? hali(x)?.adimlar[0] ?? sira[kararin + 1] : gecis.asilAdim(x.isEmriId);
    const sayilan = adim === undefined ? 0 : gecis.sayilani(x.isEmriId === null ? gecis.esleri(adim) : [x.isEmriId]);
    return parcasi(x, adim, (miktar) => () => (miktar <= 0 ? 0 : gecis.birebir() ? Math.ceil(sayilan * miktar / Number(x.hepsi) - 1e-9) : Infinity));
  }), ...donenler.flatMap((x) => {
    // Ayrılıp dönen parçanın girdisini kol almıştır, hangi kolun parçası olduğu bilinmez: en çok katılan kadarı. Katılma girdinin adımından sonra da olabilir.
    const h = hali(x), butunSira = gecis.butunAdimlar(), adim = h?.adimlar[0] ?? butunSira[0], ilk = butunSira.indexOf(adim!);
    const katilan = (son: number): number => gecis.disaridanKatilan(butunSira.slice(ilk, butunSira.indexOf(sira[son]!) + 1));
    const birim = h === undefined ? Number(x.hepsi) / Math.max(1, gecis.disaridanKatilan(butunSira)) : Number(h.olcek.birim(BIRIM_ADEDI)) / BIRIM_ADEDI / 1000;
    return parcasi(x, adim, (miktar) => (son) => (miktar <= 0 ? 0 : gecis.birebir() ? Math.min(katilan(son), Math.ceil(miktar / birim - 1e-9)) : Infinity));
  })];
  const orayaKadar = (hangi: 'bekleyen' | 'sartli' | 'sonraSartli'): number[] => haller.map((h) => {
    const son = Math.max(...h.adimlar.map((a) => sira.indexOf(a)));
    return parcalar.reduce((t, p) => (p.yeri <= son ? t + p[hangi](son) : t), 0);
  });
  return { bekleyenVar: [...kendi, ...donenler].some((x) => Number(x.bekleyen) > 0), bekleyen: orayaKadar('bekleyen'), sartli: orayaKadar('sartli'), sonraSartli: orayaKadar('sonraSartli') };
}
// Şartlı ya da kararını bekleyen malzemenin girdiği hâl (yeri), orada sayılan, bekleyenden yapılmış ve sağlamdan yapılmış olabilecek adet.
export function kusurluGirenler(alinanlar: readonly sorgular.KusurluAlinan[], haller: readonly Hal[], gecis: AdimGecisi): { yeri: number; sayilan: number; bekleyen: number; saglam: number; sartli: boolean }[] {
  const isinki = isinHaliMi(haller);
  return alinanlar.filter((x) => !isinki(x)).flatMap((x) => {
    const adim = x.isEmriId === null ? undefined : gecis.asilAdim(x.isEmriId);
    const yeri = haller.findIndex((h) => (adim === undefined ? ayniHal(h, { malzemeId: x.malzemeId, statuId: x.hedefStatuId }) : h.adimlar.includes(adim)));
    if (yeri < 0) return [];
    const sayilan = gecis.sayilani(haller[yeri]!.adimlar.flatMap((a) => gecis.esleri(a)));
    return [{ yeri, sayilan, bekleyen: Math.ceil(sayilan * Number(x.bekleyen) / Number(x.hepsi) - 1e-9), saglam: Math.floor(sayilan * (1 - Number(x.sartli) / Number(x.hepsi)) + 1e-9), sartli: Number(x.sartli) > 0 }];
  });
}
// Hepsi kilitlenir: bekleyen teslimler, sonra satırlar; aynı işin iki kararı birbirini ters sırada beklemez. Aynı malzemeyi o anda yazan başka iş ters
// sırada beklerse veritabanı birini keser, komut yeniden denenir (kilitlenmedeYinele).
export async function halleriKilitle<T extends ParcaHali>(db: Db, haller: readonly T[], bosu: number | null = null): Promise<Map<T, YoldakiBekleyen[]>> {
  const teslimler = await hallerinTeslimleri(db, haller);
  await sorgular.parcaSatirlariniKilitle(db, haller, null, bosu);
  return teslimler;
}
export async function hallerinTeslimleri<T extends ParcaHali>(db: Db, haller: readonly T[]): Promise<Map<T, YoldakiBekleyen[]>> {
  const teslimler = new Map<T, YoldakiBekleyen[]>();
  for (const h of [...haller].sort((a, b) => a.malzemeId - b.malzemeId || (a.statuId ?? 0) - (b.statuId ?? 0))) teslimler.set(h, await sorgular.kararBekleyenTeslimler(db, h.malzemeId, h.statuId));
  return teslimler;
}
// Karantina konumunda bekleyen, fason dönüşünün giriş kontrolünü bekler; ilk parça kararı ona işlemez. Kararı verilen adımın kendi hâlinde yalnız dönen
// parça böyledir (giristekiler): ilk parçayı bekleyen de elle karantinaya konmuş olabilir.
export interface Karantina { konumlar: ReadonlySet<number>; donusler: readonly (ParcaHali & LotYeri & { uretimEmriId: number; opNo: number; miktar: bigint })[] }
export async function karantinayiOku(db: Db, { uyeler }: PaySahibi): Promise<Karantina> {
  const konumlar = await sorgular.karantinaKonumlari(db), anahtarlar: Awaited<ReturnType<typeof sorgular.fasonGkkAnahtarlari>> = [];
  if (konumlar.size > 0) for (const e of uyeler) anahtarlar.push(...await sorgular.fasonGkkAnahtarlari(db, e));
  return { konumlar, donusler: anahtarlar.map((x) => ({ ...x, miktar: fasonGkkBekleyeni(x.giren, x.kararlanan, x.bakiye) })).filter((x) => x.miktar > 0n) };
}
export const giristekiler = (h: ParcaHali, { konumlar, donusler }: Karantina): Karantina['donusler'] => donusler.filter((d) => ayniHal(d, h) && konumlar.has(d.konumId));
export const karantinasiz = <T extends { satirlar: readonly { konumId: number }[]; netler: readonly KararNeti[] }>(x: T, h: Hal, { konumlar }: Karantina): T =>
  (h.kendi || konumlar.size === 0 ? x : { ...x, satirlar: x.satirlar.filter((s) => !konumlar.has(s.konumId)), netler: x.netler.filter((n) => !konumlar.has(n.konumId)) });

export interface HalStogu { pay: StoktakiPay; bekleyen: bigint; yoldakiler: string[]; red: KirmiziNedenleri }
type Alinan = LotYeri & { alinan: bigint };
const bekleyenYerler = ({ satirlar, netler, tasimalar }: BekleyenHal, { kok }: PaySahibi): Alinan[] => kararPayi(satirlar, netler, tasimalar, kok, HEPSI);
// İşin kırmızı duran payı, nedenine göre. bekleyen: uygunsuzluk hiç açılmamış gibi; serbestler: işin serbest bulunanı.
async function kirmizidaki(db: Db, h: Hal, sahip: PaySahibi, bekleyen: BekleyenHal, serbestler: readonly Alinan[]): Promise<KirmiziNedenleri> {
  const satirlar = await sorgular.kaliteBakiyeleri(db, h.malzemeId, h.statuId, ['red'], sahip.is), lotunIsi = new Map(satirlar.flatMap((x) => (x.partiId === null ? [] : [[x.partiId, x.partiEmriId] as const])));
  const paylar = [...await lotlarinRedPaylari(db, [...lotunIsi.keys()])].flatMap(([partiId, l]) => l.paylar.filter((p) => p.statuId === h.statuId).map((p) => ({ ...p, partiId })));
  const netler = paylar.some((p) => p.tur === 'uygunsuzluk' && p.uretimEmriId === null) ? await butunNetler(db, h) : [];
  const adina = await duranPay(db, h, 'red', sahip), duranlar = [...bekleyenYerler(bekleyen, sahip), ...serbestler];
  const koku = await sahip.koku([...lotunIsi.values(), ...[...paylar, ...netler].map((x) => x.uretimEmriId)]);
  const alinan = (l: readonly Alinan[], yer: LotYeri): bigint => topla(l.filter((x) => ayniLot(x, yer)), (x) => x.alinan);
  return kirmiziNedenleri(
    satirlar.map((s) => ({ konumId: s.konumId, partiId: s.partiId, adina: alinan(adina, s), duran: alinan(duranlar, s) })), kokuyle(paylar, koku), netleriTopla(netler, koku), bekleyen, sahip.kok,
    new Map([...lotunIsi].map(([parti, is]) => [parti, is === null ? null : koku(is)])),
  );
}
export async function stoktaOku(
  db: Db, h: Hal, { oku }: Pick<KararIsleyici, 'oku'>, g: { sahip: PaySahibi; gecis: AdimGecisi; teslimler: readonly YoldakiBekleyen[]; karantina: Karantina },
): Promise<HalStogu> {
  const { sahip } = g;
  // Parça başına yuvarlanan miktarların toplamı bütün adedi küsurlu gösterir; hesapta küsur (dallı rotada oran) yoksa adet de bütündür.
  const butun = g.gecis.yerler().every((y) => !h.adimlar.includes(y.adim) || Number.isInteger(y.adet));
  const adedi = (miktar: bigint, olcek = h.olcek): number => { const n = (miktar < 0n ? -olcek.adede(-miktar * 1000n) : olcek.adede(miktar * 1000n)) / 1000; return butun ? Math.round(n) : n; };
  const netler = await sorgular.isinHalNetleri(db, sahip.uyeler, [h, ...h.sonrasi].map((x) => x.malzemeId));
  const neti = (x: ParcaHali, olcek: ParcaOlcegi): number => adedi(binde(netler.find((n) => ayniHal(n, x))?.net ?? '0'), olcek);
  // Uygunsuzluğa alınmış: beklerken alınan bekleyendedir (oku), serbestken alınanı hesap serbest bilir.
  const hepsi = await oku(sahip), ayrilan = karantinasiz(hepsi, h, g.karantina);
  // İşin bekleyen payı, yoldaki teslimleriyle.
  const bekleyen = topla(kararinTeslimleri(await teslimleriyle(sahip, g.teslimler), ayrilan.satirlar, ayrilan.netler, sahip.kok, HEPSI), (t) => binde(t.miktar)) + topla(bekleyenYerler(ayrilan, sahip), (x) => x.alinan);
  const serbestler = [...await duranPay(db, h, 'serbest', sahip), ...await duranPay(db, h, 'sartli', sahip)];
  const yoldakiler = await sorgular.serbestYoldaki(db, h.malzemeId, h.statuId, sahip.uyeler);
  const red = await kirmizidaki(db, h, sahip, hepsi, serbestler);
  // Hesap dönen parçayı firmaya gittiği adımda bilir; o adımın hâlinde duruyorsa kararını beklemeyen parçadır.
  const giristeki = giristekiler(h, g.karantina), sonrakiler = giristeki.length === 0 ? [] : [...(await isEmriOzetleri(db, g.gecis.atlananlar(h.adimlar))).values()].map((i) => i.opNo);
  const nedensiz = await sorgular.nedensizBekleyenGirisi(db, h.malzemeId, h.statuId, sahip.uyeler, [ONCEKI_KARARI_BEKLER, MALZEMENIN_KARARINI_BEKLER]);
  return {
    bekleyen, yoldakiler: yoldakiler.map((t) => t.no), red,
    pay: {
      bekleyen: adedi(bekleyen), serbest: adedi(topla(serbestler, (x) => x.alinan)), yolda: adedi(topla(yoldakiler, (t) => binde(t.miktar))), uygunsuzlukta: adedi(red.uygunsuzlukta),
      giriste: adedi(topla(giristeki.filter((d) => sonrakiler.includes(d.opNo)), (d) => d.miktar)),
      red: adedi(red.kararli), acik: adedi(await isinEksisi(db, h, sahip)),
      tekKalitede: Math.max(0, adedi(binde(nedensiz)) - g.gecis.kendiBekleyeni(h.adimlar)), net: neti(h, h.olcek), atlananNet: h.sonrasi.reduce((t, a) => t + neti(a, a.malzemeId === h.malzemeId ? h.olcek : a.olcek), 0),
    },
  };
}

// İşin hesabı stokla uzlaştırılır; uygunsuzlukta duran parça hiç alınmamış gibi okunur. Döner: haller sırasıyla, stokta bulunan.
export async function stoklaUzlastir(db: Db, sahip: PaySahibi, gecis: AdimGecisi, haller: readonly Hal[]): Promise<HalStogu[]> {
  const karantina = await karantinayiOku(db, sahip), stok: HalStogu[] = [];
  for (const h of haller) {
    const paylar = await bekleyenPaylar(db, h), uygunsuzYerler = new Set(paylar.map((p) => p.konumId));
    stok.push(await stoktaOku(db, h, { oku: (kimin) => uygunsuzluksuzOku(db, h, paylar, kimin) }, {
      sahip, gecis, teslimler: await sorgular.kararBekleyenTeslimler(db, h.malzemeId, h.statuId, { kilitle: false }), karantina: { ...karantina, konumlar: new Set([...karantina.konumlar].filter((k) => !uygunsuzYerler.has(k))) },
    }));
  }
  gecis.uzlastir(haller.map((h, j) => ({ adimlar: h.adimlar, ...stoktaDuran(stok[j]!.pay) })));
  return stok;
}

// İşin bu hâldeki parçasından karar bekleyen (beklenen: hangi adımların kararını) ile reddedilmiş olup kırmızıya alınmamış miktar. Uygunsuzlukta
// duran da içindedir: beklerken alınan bekler, reddi işlenmemiş olan alınmamış sayılır. birim: bir adedin miktarı. adimlar: parçanın buraya kadar
// geçtikleri, hesaptaki bütün emirlerin. ret: o adımların hepsinde kararla reddedilmiş adet.
export interface HaldekiKararlar { bekleyen: bigint; beklenen: number[]; reddedilen: bigint; birim: bigint; adimlar: number[] }
export async function haldekiKararlar(db: Db, uretimEmriId: number, { malzemeId, statuId }: ParcaHali, ret: number): Promise<HaldekiKararlar | null> {
  const gecis = await adimGecisi(db, uretimEmriId, { verilmisler: true });
  if (gecis === null) return null;
  const sahip = await hesabinPayi(db, uretimEmriId, gecis), haller = await isinHalleri(db, gecis, null), i = haller.findIndex((h) => h.malzemeId === malzemeId && h.statuId === statuId), hal = haller[i];
  if (hal === undefined) return null;
  const stok = await stoklaUzlastir(db, sahip, gecis, haller);
  const burada = gecis.yerler().filter((y) => hal.adimlar.includes(y.adim)), bekleyenler = burada.filter((y) => y.hal === 'bekleyen');
  const miktari = (l: typeof burada): bigint => hal.miktari(BigInt(Math.round(l.reduce((t, y) => t + y.adet, 0) * 1000)));
  // Sayılınca lota yeni giren (ürün, çıktı kartı) reddedilmiş parça baştan kırmızıdır, hareketinde karar yazmaz.
  const yeniGiren = i === 0 ? hal.adimlar[0] !== gecis.adimlar()[0] : haller[i - 1]!.malzemeId !== malzemeId;
  const { kararla, girerken } = stok[i]!.red, hesapta = miktari(burada.filter((y) => y.hal === 'red')) - kararla - (yeniGiren ? girerken : 0n);
  // Kırmızıya alındıktan sonra hurdaya çıkmış parçayı ve hatalı parça kurulunun reddini hesap burada sanır: işin işlenmemiş reddinden çoğu aranmaz.
  const enCok = hesapta <= 0n ? 0n : await islenmemisRet(db, sahip, gecis.birebir(), haller, hal, ret);
  return {
    bekleyen: miktari(bekleyenler), beklenen: [...new Set(bekleyenler.flatMap((y) => y.bekler))], reddedilen: enCok === null || hesapta < enCok ? hesapta : enCok, birim: hal.miktari(1000n),
    adimlar: haller.slice(0, i + 1).flatMap((h) => h.adimlar.flatMap((id) => gecis.esleri(id))),
  };
}
// İşin ret kararlarından hiçbir hâlde kırmızıya alınmamış olanı, bu hâlin miktarıyla. null: adetler adımdan adıma değişiyor, bilinmez.
async function islenmemisRet(db: Db, { uyeler }: PaySahibi, birebir: boolean, haller: readonly Hal[], hal: Hal, ret: number): Promise<bigint | null> {
  if (!birebir) return null;
  const islenen = (await sorgular.islenmisRetler(db, uyeler, [ILK_PARCA_RETI, OLCUM_KARARI], [DONEN_PARCA_RETI, KUSKULU_PARCA]))
    .reduce((t, x) => t + (haller.find((h) => h.malzemeId === x.malzemeId && h.statuId === x.statuId)?.olcek.adede(binde(x.miktar)) ?? 0), 0);
  return hal.miktari(BigInt(Math.max(0, ret - islenen)) * 1000n);
}
