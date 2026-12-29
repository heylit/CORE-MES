// İşin parçasının stoktaki hâlleri ve oralarda duran payı (5401). Yalnız okur: kararı gecen-karar.ts işler, uygunsuzluğu uygunsuzluk-kapanisi.ts kapatır.
import type { Db } from '#cekirdek/db.ts';
import { adimGecisi, type AdimGecisi, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { DONEN_PARCA_RETI, KUSKULU_PARCA, MALZEMENIN_KARARINI_BEKLER, ONCEKI_KARARI_BEKLER, stoktaDuran, type StoktakiPay } from '../gecen-karar-kurallar.ts';
import { binde, fasonGkkBekleyeni, kararinTeslimleri, type KararNeti, kararPayi } from '../kurallar.ts';
import { OLCEK_TABANI, type ParcaOlcegi, parcaOlcegi } from '../olcum-ayirmasi-kurallar.ts';
import { ayniLot, ILK_PARCA_RETI, type LotYeri, OLCUM_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kirmiziNedenleri, type KirmiziNedenleri } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { adimParcasiBirimi, type AdimParcasi } from './dis-akis.ts';
import { butunNetler, duranPay, HEPSI, isinEksisi, type ParcaHali } from './isin-payi.ts';
import { type BekleyenHal, bekleyenPaylar, type KararIsleyici, lotlarinRedPaylari, uygunsuzluksuzOku } from './uygunsuzluk-karari.ts';

const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
export type YoldakiBekleyen = Awaited<ReturnType<typeof sorgular.kararBekleyenTeslimler>>[number];

// Parçanın bir hâli: rota sırasıyla sayılan adımlar, aynı malzeme ve statüde duranlar bir arada (rework adımı öncekinin statüsünü taşır).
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
export async function isinHalleri(db: Db, uretimEmriId: number, isEmriId: number | null, gecis: AdimGecisi): Promise<Hal[]> {
  const sayilanlar = await adimHalleri(db, uretimEmriId, gecis.adimlar()), haller: Hal[] = [];
  for (const h of sayilanlar) {
    // Statüsüz duran aynı malzeme işlenmemiş hammaddedir, adımın parçası değildir.
    const sonrasi = (await adimHalleri(db, uretimEmriId, gecis.atlananlar(h.adimlar))).filter((a) => !sayilanlar.some((x) => ayniHal(x, a)) && (a.statuId !== null || a.malzemeId !== h.malzemeId));
    haller.push({ ...h, kendi: isEmriId !== null && h.adimlar.includes(isEmriId), sonrasi });
  }
  return haller;
}
// İşe başka yerden (hammadde, yan malzeme, üst emir) kararını beklerken ya da şartlı girmiş girdi; onu bu işin kararları çözmez. bekleyen, sartli: kararı
// verilen adımdan (isEmriId; null: hepsi) sonra girenin düştüğü parça, her hâlde oraya kadar girenler. Karar adımın kendi girdisini ve öncekileri de kapsar.
export async function disaridanGirenler(
  db: Db, g: { uretimEmriId: number; isEmriId: number | null; haller: readonly Hal[]; gecis: AdimGecisi },
): Promise<{ bekleyenVar: boolean; bekleyen: number[]; sartli: number[] }> {
  const { haller, gecis } = g, isinki = (x: ParcaHali): boolean => haller.some((h) => ayniHal(h, x) || h.sonrasi.some((a) => ayniHal(a, x)));
  const girenler = (await sorgular.kusurluAlinanlar(db, g.uretimEmriId)).filter((x) => !isinki(x)), sira = gecis.adimlar(), kararin = g.isEmriId === null ? -1 : sira.indexOf(g.isEmriId);
  const parcalar = girenler.flatMap((x) => {
    // Adımı yazılmamış girdi kararın hemen ardındaki adımda girmiş sayılır.
    const adim = x.isEmriId ?? haller.find((h) => ayniHal(h, { malzemeId: x.malzemeId, statuId: x.hedefStatuId }))?.adimlar[0] ?? sira[kararin + 1], yeri = adim === undefined ? -1 : sira.indexOf(adim);
    const adedi = (miktar: number): number => (miktar <= 0 ? 0 : gecis.birebir() ? Math.ceil(gecis.sayilani(adim!) * miktar / Number(x.hepsi) - 1e-9) : Infinity);
    return adim === undefined || yeri <= kararin ? [] : [{ yeri, bekleyen: adedi(Number(x.bekleyen)), sartli: adedi(Number(x.sartli)) }];
  });
  const orayaKadar = (hangi: 'bekleyen' | 'sartli'): number[] => haller.map((h) => parcalar.reduce((t, p) => (p.yeri <= Math.max(...h.adimlar.map((a) => sira.indexOf(a))) ? t + p[hangi] : t), 0));
  return { bekleyenVar: girenler.some((x) => Number(x.bekleyen) > 0), bekleyen: orayaKadar('bekleyen'), sartli: orayaKadar('sartli') };
}
// Hepsi kilitlenir: bekleyen teslimler, sonra satırlar; aynı işin iki kararı birbirini ters sırada beklemez. Aynı malzemeyi o anda yazan başka iş ters
// sırada beklerse veritabanı birini keser, komut yeniden denenir (kilitlenmedeYinele).
export async function halleriKilitle(db: Db, haller: readonly Hal[]): Promise<Map<Hal, YoldakiBekleyen[]>> {
  const teslimler = new Map<Hal, YoldakiBekleyen[]>();
  for (const h of [...haller].sort((a, b) => a.malzemeId - b.malzemeId || (a.statuId ?? 0) - (b.statuId ?? 0))) teslimler.set(h, await sorgular.kararBekleyenTeslimler(db, h.malzemeId, h.statuId));
  await sorgular.parcaSatirlariniKilitle(db, haller, null);
  return teslimler;
}
// Karantina konumunda bekleyen, fason dönüşünün giriş kontrolünü bekler; ilk parça kararı ona işlemez. Kararı verilen adımın kendi hâlinde yalnız dönüşün
// durduğu konum böyledir: ilk parçayı bekleyen de elle karantinaya konmuş olabilir.
export interface Karantina { konumlar: ReadonlySet<number>; donusler: readonly (ParcaHali & { konumId: number; opNo: number; miktar: bigint })[] }
export async function karantinayiOku(db: Db, uretimEmriId: number): Promise<Karantina> {
  const konumlar = await sorgular.karantinaKonumlari(db), anahtarlar = konumlar.size === 0 ? [] : await sorgular.fasonGkkAnahtarlari(db, uretimEmriId);
  return { konumlar, donusler: anahtarlar.map((x) => ({ ...x, miktar: fasonGkkBekleyeni(x.giren, x.kararlanan, x.bakiye) })).filter((x) => x.miktar > 0n) };
}
const giristekiler = (h: Hal, { konumlar, donusler }: Karantina): Karantina['donusler'] => donusler.filter((d) => ayniHal(d, h) && konumlar.has(d.konumId));
export function karantinasiz<T extends { satirlar: readonly { konumId: number }[]; netler: readonly KararNeti[] }>(x: T, h: Hal, karantina: Karantina): T {
  const haric = h.kendi ? new Set(giristekiler(h, karantina).map((d) => d.konumId)) : karantina.konumlar;
  return haric.size === 0 ? x : { ...x, satirlar: x.satirlar.filter((s) => !haric.has(s.konumId)), netler: x.netler.filter((n) => !haric.has(n.konumId)) };
}

export interface HalStogu { pay: StoktakiPay; bekleyen: bigint; yoldakiler: string[]; red: KirmiziNedenleri }
type Alinan = LotYeri & { alinan: bigint };
const bekleyenYerler = ({ satirlar, netler, tasimalar }: BekleyenHal, uretimEmriId: number): Alinan[] => kararPayi(satirlar, netler, tasimalar, uretimEmriId, HEPSI);
// İşin kırmızı duran payı, nedenine göre. bekleyen: uygunsuzluk hiç açılmamış gibi; serbestler: işin serbest bulunanı.
async function kirmizidaki(db: Db, h: Hal, uretimEmriId: number, bekleyen: BekleyenHal, serbestler: readonly Alinan[]): Promise<KirmiziNedenleri> {
  const satirlar = await sorgular.kaliteBakiyeleri(db, h.malzemeId, h.statuId, ['red'], uretimEmriId), lotunIsi = new Map(satirlar.flatMap((x) => (x.partiId === null ? [] : [[x.partiId, x.partiEmriId] as const])));
  const paylar = [...await lotlarinRedPaylari(db, [...lotunIsi.keys()])].flatMap(([partiId, l]) => l.paylar.filter((p) => p.statuId === h.statuId).map((p) => ({ ...p, partiId })));
  const netler = paylar.some((p) => p.tur === 'uygunsuzluk' && p.uretimEmriId === null) ? await butunNetler(db, h) : [];
  const adina = await duranPay(db, h, 'red', uretimEmriId), duranlar = [...bekleyenYerler(bekleyen, uretimEmriId), ...serbestler];
  const alinan = (l: readonly Alinan[], yer: LotYeri): bigint => topla(l.filter((x) => ayniLot(x, yer)), (x) => x.alinan);
  return kirmiziNedenleri(satirlar.map((s) => ({ konumId: s.konumId, partiId: s.partiId, adina: alinan(adina, s), duran: alinan(duranlar, s) })), paylar, netler, bekleyen, uretimEmriId, lotunIsi);
}
export async function stoktaOku(
  db: Db, h: Hal, { oku }: Pick<KararIsleyici, 'oku'>, g: { uretimEmriId: number; gecis: AdimGecisi; teslimler: readonly YoldakiBekleyen[]; karantina: Karantina },
): Promise<HalStogu> {
  // Parça başına yuvarlanan miktarların toplamı bütün adedi küsurlu gösterir; hesapta küsur (dallı rotada oran) yoksa adet de bütündür.
  const butun = g.gecis.yerler().every((y) => !h.adimlar.includes(y.adim) || Number.isInteger(y.adet));
  const adedi = (miktar: bigint, olcek = h.olcek): number => { const n = (miktar < 0n ? -olcek.adede(-miktar * 1000n) : olcek.adede(miktar * 1000n)) / 1000; return butun ? Math.round(n) : n; };
  const netler = await sorgular.isinHalNetleri(db, g.uretimEmriId, [h, ...h.sonrasi].map((x) => x.malzemeId));
  const neti = (x: ParcaHali, olcek: ParcaOlcegi): number => adedi(binde(netler.find((n) => ayniHal(n, x))?.net ?? '0'), olcek);
  // Uygunsuzluğa alınmış: beklerken alınan bekleyendedir (oku), serbestken alınanı hesap serbest bilir.
  const hepsi = await oku(), ayrilan = karantinasiz(hepsi, h, g.karantina);
  // İşin bekleyen payı, yoldaki teslimleriyle.
  const bekleyen = topla(kararinTeslimleri(g.teslimler, ayrilan.satirlar, ayrilan.netler, g.uretimEmriId, HEPSI), (t) => binde(t.miktar)) + topla(bekleyenYerler(ayrilan, g.uretimEmriId), (x) => x.alinan);
  const serbestler = [...await duranPay(db, h, 'serbest', g.uretimEmriId), ...await duranPay(db, h, 'sartli', g.uretimEmriId)];
  const yoldakiler = await sorgular.serbestYoldaki(db, h.malzemeId, h.statuId, g.uretimEmriId);
  const red = await kirmizidaki(db, h, g.uretimEmriId, hepsi, serbestler);
  // Hesap dönen parçayı firmaya gittiği adımda bilir; o adımın hâlinde duruyorsa kararını beklemeyen parçadır.
  const giristeki = giristekiler(h, g.karantina), sonrakiler = giristeki.length === 0 ? [] : [...(await isEmriOzetleri(db, g.gecis.atlananlar(h.adimlar))).values()].map((i) => i.opNo);
  const nedensiz = await sorgular.nedensizBekleyenGirisi(db, h.malzemeId, h.statuId, g.uretimEmriId, [ONCEKI_KARARI_BEKLER, MALZEMENIN_KARARINI_BEKLER]);
  return {
    bekleyen, yoldakiler: yoldakiler.map((t) => t.no), red,
    pay: {
      bekleyen: adedi(bekleyen), serbest: adedi(topla(serbestler, (x) => x.alinan)), yolda: adedi(topla(yoldakiler, (t) => binde(t.miktar))), uygunsuzlukta: adedi(red.uygunsuzlukta),
      giriste: adedi(topla(giristeki.filter((d) => sonrakiler.includes(d.opNo)), (d) => d.miktar)),
      red: adedi(red.kararli), acik: adedi(await isinEksisi(db, h, g.uretimEmriId)),
      tekKalitede: Math.max(0, adedi(binde(nedensiz)) - g.gecis.kendiBekleyeni(h.adimlar)), net: neti(h, h.olcek), atlananNet: h.sonrasi.reduce((t, a) => t + neti(a, a.malzemeId === h.malzemeId ? h.olcek : a.olcek), 0),
    },
  };
}

// İşin hesabı stokla uzlaştırılır; uygunsuzlukta duran parça hiç alınmamış gibi okunur. Döner: haller sırasıyla, stokta bulunan.
export async function stoklaUzlastir(db: Db, uretimEmriId: number, gecis: AdimGecisi, haller: readonly Hal[]): Promise<HalStogu[]> {
  const karantina = await karantinayiOku(db, uretimEmriId), stok: HalStogu[] = [];
  for (const h of haller) {
    const paylar = await bekleyenPaylar(db, h), uygunsuzYerler = new Set(paylar.map((p) => p.konumId));
    stok.push(await stoktaOku(db, h, { oku: () => uygunsuzluksuzOku(db, h, paylar, uretimEmriId) }, {
      uretimEmriId, gecis, teslimler: await sorgular.kararBekleyenTeslimler(db, h.malzemeId, h.statuId, { kilitle: false }), karantina: { ...karantina, konumlar: new Set([...karantina.konumlar].filter((k) => !uygunsuzYerler.has(k))) },
    }));
  }
  gecis.uzlastir(haller.map((h, j) => ({ adimlar: h.adimlar, ...stoktaDuran(stok[j]!.pay) })));
  return stok;
}

// İşin bu hâldeki parçasından karar bekleyen (beklenen: hangi adımların kararını) ile reddedilmiş olup kırmızıya alınmamış miktar. Uygunsuzlukta
// duran da içindedir: beklerken alınan bekler, reddi işlenmemiş olan alınmamış sayılır. birim: bir adedin miktarı. adimlar: parçanın buraya kadar
// geçtikleri. ret: işin bütün adımlarında kararla reddedilmiş adet.
export interface HaldekiKararlar { bekleyen: bigint; beklenen: number[]; reddedilen: bigint; birim: bigint; adimlar: number[] }
export async function haldekiKararlar(db: Db, uretimEmriId: number, { malzemeId, statuId }: ParcaHali, ret: number): Promise<HaldekiKararlar | null> {
  const gecis = await adimGecisi(db, uretimEmriId, { verilmisler: true });
  if (gecis === null) return null;
  const haller = await isinHalleri(db, uretimEmriId, null, gecis), i = haller.findIndex((h) => h.malzemeId === malzemeId && h.statuId === statuId), hal = haller[i];
  if (hal === undefined) return null;
  const stok = await stoklaUzlastir(db, uretimEmriId, gecis, haller);
  const burada = gecis.yerler().filter((y) => hal.adimlar.includes(y.adim)), bekleyenler = burada.filter((y) => y.hal === 'bekleyen');
  const miktari = (l: typeof burada): bigint => hal.miktari(BigInt(Math.round(l.reduce((t, y) => t + y.adet, 0) * 1000)));
  // Sayılınca lota yeni giren (ürün, çıktı kartı) reddedilmiş parça baştan kırmızıdır, hareketinde karar yazmaz.
  const yeniGiren = i === 0 ? hal.adimlar[0] !== gecis.adimlar()[0] : haller[i - 1]!.malzemeId !== malzemeId;
  const { kararla, girerken } = stok[i]!.red, hesapta = miktari(burada.filter((y) => y.hal === 'red')) - kararla - (yeniGiren ? girerken : 0n);
  // Kırmızıya alındıktan sonra hurdaya çıkmış parçayı ve hatalı parça kurulunun reddini hesap burada sanır: işin işlenmemiş reddinden çoğu aranmaz.
  const enCok = hesapta <= 0n ? 0n : await islenmemisRet(db, uretimEmriId, gecis.birebir(), haller, hal, ret);
  return {
    bekleyen: miktari(bekleyenler), beklenen: [...new Set(bekleyenler.flatMap((y) => y.bekler))], reddedilen: enCok === null || hesapta < enCok ? hesapta : enCok, birim: hal.miktari(1000n),
    adimlar: haller.slice(0, i + 1).flatMap((h) => h.adimlar),
  };
}
// İşin ret kararlarından hiçbir hâlde kırmızıya alınmamış olanı, bu hâlin miktarıyla. null: adetler adımdan adıma değişiyor, bilinmez.
async function islenmemisRet(db: Db, uretimEmriId: number, birebir: boolean, haller: readonly Hal[], hal: Hal, ret: number): Promise<bigint | null> {
  if (!birebir) return null;
  const islenen = (await sorgular.islenmisRetler(db, uretimEmriId, [ILK_PARCA_RETI, OLCUM_KARARI], [DONEN_PARCA_RETI, KUSKULU_PARCA]))
    .reduce((t, x) => t + (haller.find((h) => h.malzemeId === x.malzemeId && h.statuId === x.statuId)?.olcek.adede(binde(x.miktar)) ?? 0), 0);
  return hal.miktari(BigInt(Math.max(0, ret - islenen)) * 1000n);
}
