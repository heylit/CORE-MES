import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { adimdaAyrilanHatalilar, emriStoktanOnceKilitle, kollarVeAltlari, planlamaKoluVar, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, birikimliMiktar, lotReddiAdedi, lotReddiDagit, lotReddindenDus, stoklanirMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type LotPayi, RET_KALKINCA_VERILDI } from '../red-paylari-kurallar.ts';
import type { PayKalemi } from '../hatali-pay-kurallar.ts';
import type { EmirSerbesti, HavuzYeri, LotReddiSatiri } from '../sorgular/lot-reddi/sorgular.ts';
import { adimParcasi } from './dis-akis.ts';
import { lotlarinGeldigi } from './lot-soyu.ts';
import { acikUygunsuzlukTutar } from './uygunsuzluk-tutar.ts';
import { kaliteDegistir } from './hareket.ts';
import { emrinTutulani, type KalkanSatir, tutulaniReddet, uygunsuzlukTutanlar } from './uygunsuzluktan-red.ts';
import { uygunsuzlugaGeriVer } from './uygunsuzluk-karari.ts';
import { korumali, siraliKilitle } from './ortak.ts';
import { sinirAilesi } from './sinir-ailesi.ts';
import { adimaGelenParcalar, adimBilgisi, adimParcasininEmirleri, adimStatusu, oncekiSayilan } from './uretim.ts';

// 564 6 a: kalite istasyonunun lot kararı (Kalite Merkezi lot kaydıyla birlikte çağrılır). Ret, emrin istasyondaki serbest parçasını en çok
// lot adedi kadar red kalitesine geçirir; kabul parçayı olduğu gibi bırakır (zaten serbesttir). Döner: redde geçen adet.
// Karar sayımdan önce verilir: istasyonda duran adımın girdisidir. Lotun önceden sayılanı ise adımın çıktısındadır (4823).
// sayilan: lotun bu adımda sayılmışı (tam adet). Bölünmüş işte iki lot aynı adımdadır, sayılanı çağıran verir; verilmezse adımınki okunur.
export interface IstasyonLotKarari {
  uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; karar: 'kabul' | 'ret'; adet: string; lotNo: string;
  sayilan?: { saglam: number; hurda: number };
}
interface Yer { malzemeId: number; statuler: readonly (number | null)[] | null; adet: bigint; miktar: bigint }
async function adiminGirdisi(db: Db, malzemeNo: number, uretimEmriId: number, isEmriId: number, adet: bigint, onceki: bigint): Promise<{ statuId: number | null; yerler: Yer[] } | null> {
  const bilgi = await adimBilgisi(db, isEmriId);
  if (bilgi === null) return null;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId });
  const yerler: Yer[] = [];
  for (const p of (await adimaGelenParcalar(db, malzemeNo, bilgi, uretimEmriId, statuId)).parcalar) {
    if (!stoklanirMi((await malzemeOzeti(db, p.malzemeId))?.tur ?? '')) continue;
    // Adım statüsündeki parça girdi değil, sayılmış çıktıdır.
    yerler.push({ malzemeId: p.malzemeId, statuler: p.statuler.filter((x) => x === null || x !== statuId), adet, miktar: birikimliMiktar(adet, onceki, p.miktar, p.bolen, p.oran) });
  }
  return { statuId, yerler };
}
// Adımda hatalı ayrılmış, kararı bekleyen ya da reworkteki parçaların girdiden payı, kayıt başına; red: payın ayrılmadan önce lot reddiyle red
// olmuş kısmı (rework kararı reddi kaldırdığından yalnız karar bekleyende). Ayrıldıktan sonraki lot reddi parçaya dokunmaz. Payı kendi lotuna
// geçmiş kayıt sayılmaz: o pay girdide durmuyor.
interface AyrilanPay { kayitId: number; hedefEmirId: number; yerler: (Yer & { red: bigint })[] }
async function ayrilanHatalilar(db: Db, malzemeNo: number, g: { uretimEmriId: number; isEmriId: number; konum: number; emirler: readonly number[] }, redDahil = false): Promise<AyrilanPay[]> {
  const sayilan = new Map<string, bigint>();
  const sonuc: AyrilanPay[] = [];
  const ayrilanlar = await adimdaAyrilanHatalilar(db, g.isEmriId, redDahil);
  const payiGecen = new Set(await sorgular.payiAyrilanKayitlar(db, ayrilanlar.filter((a) => !a.kararli).map((a) => a.id)));
  for (const a of ayrilanlar.filter((x) => !payiGecen.has(x.id))) {
    const yerler = (await adiminGirdisi(db, malzemeNo, g.uretimEmriId, g.isEmriId, BigInt(a.adet) * 1000n, 0n))?.yerler ?? [];
    const redler = a.kararli || yerler.length === 0 ? [] : await sorgular.lotReddiNetleri(db, g.konum, [...new Set(yerler.map((y) => y.malzemeId))], g.emirler, a.zaman);
    sonuc.push({ kayitId: a.id, hedefEmirId: a.hedefEmirId, yerler: yerler.map((y, n) => {
      const once = sayilan.get(yerAnahtari(y, n)) ?? 0n;
      const kalan = toplam(redler, y) - once;
      const red = kalan <= 0n ? 0n : kalan < y.miktar ? kalan : y.miktar;
      sayilan.set(yerAnahtari(y, n), once + red);
      return { ...y, red };
    }) });
  }
  return sonuc;
}
const yerAnahtari = (y: Yer, n: number): string => `${String(n)}:${String(y.malzemeId)}`;
// Lot reddinin dokunmadığı girdi: ayrılan hatalıların red olmayan payı, kolun buradan aldığı düşülmüş. Rework stok hareketi yazmaz, parça ana
// emrin netinde durur; redde geçseydi kol parçasını red alır, kolun ayrılanı da başka emrin parçasını tutardı.
async function lotDisiPay(db: Db, malzemeNo: number, g: { uretimEmriId: number; isEmriId: number; konum: number; emirler: readonly number[] }): Promise<Yer[]> {
  const ayrilanlar = await ayrilanHatalilar(db, malzemeNo, g);
  const pay = new Map<string, Yer>();
  for (const [n, y] of ayrilanlar.flatMap((a) => [...a.yerler.entries()])) {
    pay.set(yerAnahtari(y, n), { ...y, miktar: (pay.get(yerAnahtari(y, n))?.miktar ?? 0n) + y.miktar - y.red });
  }
  const kollar = [...new Set(ayrilanlar.map((x) => x.hedefEmirId))].filter((id) => !g.emirler.includes(id));
  if (pay.size === 0 || kollar.length === 0) return [...pay.values()];
  const alinan = await sorgular.kollarinAldigi(db, g.konum, [...new Set([...pay.values()].map((y) => y.malzemeId))], await kollarVeAltlari(db, kollar));
  return [...pay.values()].map((y) => ({ ...y, miktar: y.miktar - toplam(alinan, y) }));
}
const toplam = (satirlar: readonly { malzemeId: number; statuId: number | null; miktar: string }[], y: Yer): bigint =>
  satirlar.filter((x) => x.malzemeId === y.malzemeId && (y.statuler === null || y.statuler.includes(x.statuId))).reduce((t, x) => t + binde(x.miktar), 0n);
// Kararın baktığı parçalar: adımın istasyonda duran girdisi ile lotun sayılmış çıktısı (ilk `cikti` yer). Emrin kilidi alınmış olmalıdır.
// kabulden (5572): kabul edilen adet, girdisi kırmızı dururken sayılmıştır (sayım girdiyi eksiye düşürür); girdi lotun hepsi için aranır.
interface LotYerleri { konum: number; malzemeNo: number; emirNo: string; emirler: number[]; malzemeler: number[]; yerler: Yer[]; cikti: number }
async function lotunYerleri(db: Db, g: Omit<IstasyonLotKarari, 'karar' | 'kisiId' | 'lotNo'> & { kabulden?: boolean }): Promise<LotYerleri | null> {
  const adet = binde(g.adet);
  const [parca, konum, emir] = [await adimParcasi(db, g.uretimEmriId, g.isEmriId, adet), await sorgular.istasyonKonumu(db, g.istasyonId), await uretimEmriOzeti(db, g.uretimEmriId)];
  if (konum === null || emir === null || emir.malzemeNo === null || adet <= 0n) return null;
  const sayilan = g.isEmriId === null ? { saglam: 0n, hurda: 0n }
    : g.sayilan !== undefined ? { saglam: BigInt(g.sayilan.saglam) * 1000n, hurda: BigInt(g.sayilan.hurda) * 1000n }
    : { saglam: await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n), hurda: await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', 0n) };
  const saglam = sayilan.saglam < adet ? sayilan.saglam : adet;
  const kalan = adet - saglam - sayilan.hurda;
  const girdi = g.isEmriId === null ? null : await adiminGirdisi(db, emir.malzemeNo, g.uretimEmriId, g.isEmriId, ...(g.kabulden ? [adet, 0n] as const : [kalan > 0n ? kalan : 0n, saglam + sayilan.hurda] as const));
  // Taşınanı olmayan rotada (ve adımsız emirde) girdi ile çıktı aynı karttır; istasyondaki her statüsü aranır.
  const yerler: Yer[] = girdi === null || girdi.yerler.length === 0
    ? (parca === null ? [] : [{ malzemeId: parca.malzemeId, statuler: null, adet, miktar: parca.miktar }])
    : [...(parca === null || saglam === 0n ? [] : [{ malzemeId: parca.malzemeId, statuler: [parca.statuId], adet: saglam, miktar: (await adimParcasi(db, g.uretimEmriId, g.isEmriId, saglam))!.miktar }]), ...girdi.yerler];
  if (yerler.length === 0) return null;
  return {
    konum, malzemeNo: emir.malzemeNo, emirNo: emir.emirNo, malzemeler: [...new Set(yerler.map((y) => y.malzemeId))], yerler,
    emirler: [g.uretimEmriId, ...await adimParcasininEmirleri(db, g.uretimEmriId, g.isEmriId)],
    cikti: saglam > 0n && girdi !== null && girdi.yerler.length > 0 && parca !== null ? 1 : 0,
  };
}
const lotAciklamasi = (lotNo: string): string => `${sorgular.LOT_REDDI} ${lotNo} · `;
export async function istasyonLotKarari(db: Db, g: IstasyonLotKarari): Promise<string> {
  if (g.karar === 'kabul') return bindenMetin(0n);
  // Sayım ve hatalı parça kararı önce emri kilitler; ret de aynı sırada alır.
  await emriStoktanOnceKilitle(db, g.uretimEmriId);
  const y = await lotunYerleri(db, g);
  if (y === null) return bindenMetin(0n);
  const { konum, malzemeler, emirler } = y;
  const aile = await sinirAilesi(db, g.uretimEmriId, emirler);
  const aciklama = `${lotAciklamasi(g.lotNo)}emir ${y.emirNo}`;
  return bindenMetin(await korumali(async () => {
    const kirmizilariOku = () => sorgular.konumdakiEmirKirmizisi(db, konum, malzemeler, emirler, aile);
    const adaylar = [...await sorgular.konumdakiEmirSerbesti(db, konum, malzemeler, emirler, aile), ...await kirmizilariOku()];
    await siraliKilitle(db, ...adaylar.flatMap((x) => (['serbest', 'red'] as const).map((kaliteDurumu) => ({ ...x, konumId: konum, kaliteDurumu }))));
    // Miktar kilitten sonra okunur: aynı anda gönderilen ya da sayılan parça redde geçmez.
    const kilitli = new Set(adaylar.map(satirAnahtari));
    const dokunulmaz = g.isEmriId === null ? [] : await lotDisiPay(db, y.malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler });
    const serbestler: (EmirSerbesti & { pay?: LotPayi })[] = await sorgular.konumdakiEmirSerbesti(db, konum, malzemeler, emirler, aile);
    const satirlar = lotReddindenDus([...serbestler, ...await emrinTutulani(db, konum, await kirmizilariOku(), emirler, serbestler)], dokunulmaz);
    const plan = lotReddiDagit(y.yerler, satirlar.filter((x) => kilitli.has(satirAnahtari(x))));
    for (const x of plan.flatMap((p) => p.alinan)) {
      if (x.pay !== undefined) await tutulaniReddet(db, g.kisiId, x.pay, x.alinan, { malzemeId: x.malzemeId, uretimEmriId: g.uretimEmriId, aciklama });
      else await kaliteDegistir(db, g.kisiId, { malzemeId: x.malzemeId, konumId: konum, partiId: x.partiId, statuId: x.statuId, kaynak: 'serbest', hedef: 'red', miktar: x.alinan, uretimEmriId: g.uretimEmriId, aciklama });
    }
    return lotReddiAdedi(plan, y.cikti);
  }));
}
// 5293: redde geçmeyen parça kişiye yalnız lotun parçası stokta izleniyorsa söylenir; izlenmiyorsa redde geçecek bir şey zaten yoktur.
export async function lotStoktaIzleniyorMu(db: Db, g: Omit<IstasyonLotKarari, 'karar' | 'kisiId' | 'lotNo'>): Promise<boolean> {
  const y = await lotunYerleri(db, g);
  return y !== null && sorgular.emirlerinHareketiVarMi(db, y.malzemeler, y.emirler);
}

// 4816: reddedilmiş lot ayıklanıp yeniden sunulur ve kabul edilirse kalan parça serbeste döner. Yalnız bu lotun kendi retlerinin (redler)
// kızarttığı ve hâlâ red duran parça; ayıklanan (hatalı ayrılan) parça kendi kararını bekler, red kalır. Yoldaki, başka nedenle red ve açık
// uygunsuzluğu olan parça dönmez. Döner: serbeste geçen adet, uygunsuzluk yüzünden red kalan varsa uyarısı.
// kabulden (5572): lot daha önce kabul edilmiş, parçası kırmızı kalmıştır; redler lotun bütün kararlarıdır, sunulan bugün sunulan adet. Bölünmüş işte öteki
// payın reddettiği, reddedildikten sonra bölünmüş işte kolun parçası (5625) kalkmaz; reddine karar verilen hatalı parçaya da dokunulmaz (kapalı ayarda lotun numarasındadır).
export interface YenidenKabul extends Omit<IstasyonLotKarari, 'karar'> { redler: readonly string[]; kabulden?: boolean; sunulan?: number }
// Kabulle birlikte sayılan parça kırmızı duruyorsa adımın girdisinden çıktısına (sonraki operasyona ya da ürüne) kırmızı geçmiştir; ikisi birlikte
// aranır. Girdi işlenmemiş malzemeyse kırmızısı sayımda kullanılmaz. Ürüne geçiş yalnız tek girdili, bire bir adımda izlenir.
function sayilaninHavuzu(yerler: readonly Yer[], cikti: number): HavuzYeri[] {
  const [cikan, ...oteki] = yerler;
  if (cikti !== 1 || cikan === undefined) return [];
  const birebir = oteki.length === 1 && [cikan, oteki[0]!].every((y) => y.miktar === y.adet);
  const girdi = oteki.filter((y) => y.malzemeId === cikan.malzemeId || birebir).flatMap((y) => (y.statuler ?? []).filter((x) => x !== null).map((statuId) => ({ malzemeId: y.malzemeId, statuId })));
  return girdi.length === 0 ? [] : [...(cikan.statuler ?? []).map((statuId) => ({ malzemeId: cikan.malzemeId, statuId })), ...girdi];
}
// ureten: kırmızı girdiden ürün yapan işler. lot: yeniden kabulün en çok kaldıracağı adet ve yerlerin ilk kaçının çıktı olduğu.
interface HavuzPayi { ureten?: readonly number[]; lot?: { enCok: bigint; cikti: number } }
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const kalkmaBasligi = (lotNo: string): string => `${sorgular.LOT_REDDI_KALKTI} · yeniden sunulan lot ${lotNo} · `;
async function kabulPayi(db: Db, g: Omit<YenidenKabul, 'kisiId' | 'lotNo'>, { konum, malzemeNo, malzemeler, emirler, yerler, cikti }: LotYerleri) {
  const ayrilanlar = g.isEmriId === null ? [] : await ayrilanHatalilar(db, malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler }, g.kabulden);
  const havuz = g.kabulden ? sayilaninHavuzu(yerler, cikti) : [], urunlu = new Set(havuz.map((h) => h.malzemeId)).size > 1;
  const kalkan = g.kabulden ? await sorgular.lotunKalkani(db, konum, malzemeler, emirler, g.redler.map(lotAciklamasi), g.redler.map(kalkmaBasligi), await planlamaKoluVar(db, g.uretimEmriId)) : null;
  const sunulan = g.sunulan === undefined ? binde(g.adet) : enAz(BigInt(g.sunulan) * 1000n, binde(g.adet));
  const kalkmis = kalkan === null ? 0n : lotReddiAdedi(yerler.map((yer) => ({ yer, alinan: [{ alinan: toplam(kalkan, yer) }] })), cikti);
  return {
    oku: () => sorgular.lotReddiKalanlari(db, konum, malzemeler, emirler, g.redler.map(lotAciklamasi), havuz),
    dokunulmaz: ayrilanlar.flatMap((a) => a.yerler.map((x) => ({ ...x, miktar: x.red }))),
    ureten: urunlu ? emirler : [], ...(g.kabulden ? { lot: { enCok: kalkmis < sunulan ? sunulan - kalkmis : 0n, cikti } } : {}),
  };
}
// 5572: kabul edilmiş lotun bugün yeniden kabulle kalkacak kırmızı parçası (salt okunur); engel: parçayı yalnız açık uygunsuzluk tutuyorsa nedeni.
export async function yenidenKabulDurumu(db: Db, g: Omit<YenidenKabul, 'kisiId' | 'lotNo'>): Promise<{ kalkacak: number; engel: string | null }> {
  const lot = { ...g, kabulden: true }, y = await lotunYerleri(db, lot);
  if (y === null) return { kalkacak: 0, engel: null };
  const { oku, dokunulmaz, ...pay } = await kabulPayi(db, lot, y);
  const r = await redPlani(db, { konum: y.konum, ...pay }, y.yerler, await oku(), dokunulmaz);
  const parca = (plan: ReturnType<typeof lotReddiDagit<KalkanSatir>>): number => Math.floor(Number(bindenMetin(lotReddiAdedi(plan, y.cikti))) + 0.05);
  const kalkacak = parca(r.serbest);
  return { kalkacak, engel: kalkacak === 0 && parca(r.acilinca) > 0 ? LOT_REDDI_NCR_ACIK : null };
}
export async function yenidenSunulanLotuKabulEt(db: Db, g: YenidenKabul): Promise<{ serbest: string; uyari: string | null }> {
  await emriStoktanOnceKilitle(db, g.uretimEmriId);
  const y = await lotunYerleri(db, g);
  if (y === null) return { serbest: bindenMetin(0n), uyari: null };
  const { konum, malzemeler, emirler } = y;
  const { oku, dokunulmaz, ...pay } = await kabulPayi(db, g, y);
  const r = await redKalksin(db, { ...pay, kisiId: g.kisiId, uretimEmriId: g.uretimEmriId, konum, hedef: 'serbest', aciklama: `${kalkmaBasligi(g.lotNo)}emir ${y.emirNo}` },
    y.yerler, oku, dokunulmaz);
  // Ayıklanıp kararını bekleyen kırmızı da kabulün dışındadır, eksik sayılmaz.
  const kirmizi = r.eksik && !r.ncr && !r.hurda && (r.kirmizi || (await sorgular.konumdakiEmirKirmizisi(db, konum, malzemeler, emirler, [])).some((x) => x.emrinLotu && !x.hatalinin && !r.reddi.has(satirAnahtari(x))));
  return { serbest: bindenMetin(lotReddiAdedi(r.plan, y.cikti)), uyari: r.ncr ? LOT_REDDI_NCR_LOT : r.hurda ? LOT_REDDI_HURDA_LOT : kirmizi ? LOT_REDDI_BASKA_LOT : null };
}
export const LOT_REDDI_NCR_LOT = 'Lotta açık uygunsuzluk (NCR) var; kabul edilen parça stokta red kaldı. Uygunsuzluk kapanınca kararı yeniden verin.';
export const LOT_REDDI_NCR_ACIK = 'Lotta açık uygunsuzluk (NCR) var; kapanınca karar yeniden verilebilir.';
export const LOT_REDDI_BASKA_LOT = 'Lotun bir kısmı başka nedenle red; o parça kabule rağmen stokta red kaldı.';
export const LOT_REDDI_HURDA_LOT = 'Lotun uygunsuzluğu (NCR) parçayı serbest bırakmayan bir kararla kapanmış; o kayıttaki parça stokta red kaldı.';

// Lot reddiyle red olmuş parça satırlardan sırayla kararın kalitesine geçer. dokunulmaz: red kalacak pay (ayrılan hatalılar). ncr: açık
// uygunsuzluk yüzünden aranan miktar serbest kalamadı; hurda: bırakmayan kararla kapanmış uygunsuzluk yüzünden. Reddedilirken açık uygunsuzluktan
// çekilmiş parçanın reddi kalkar, parça kararın hâliyle uygunsuzluğa döner (kapanışı bırakabilsin diye); kırmızı kalır, serbest sayılmaz.
async function redKalksin(
  db: Db, g: { kisiId: number; uretimEmriId: number; konum: number; hedef: 'serbest' | 'sartli'; aciklama: string; payKendi?: number; partiler?: ReadonlySet<number> } & HavuzPayi,
  yerler: readonly Yer[], kalanlar: () => Promise<LotReddiSatiri[]>, dokunulmaz: readonly Yer[] = [],
): Promise<{ plan: ReturnType<typeof lotReddiDagit<KalkanSatir>>; ncr: boolean; hurda: boolean; eksik: boolean; kirmizi: boolean; reddi: ReadonlySet<string> }> {
  const adaylar = await kalanlar();
  if (adaylar.length === 0) return { plan: [], ncr: false, hurda: false, eksik: yerler.length > 0, kirmizi: false, reddi: new Set() };
  const kilitli = new Set(adaylar.map(satirAnahtari));
  return korumali(async () => {
    await siraliKilitle(db, ...adaylar.flatMap((x) => (['red', g.hedef] as const).map((kaliteDurumu) => ({ ...x, konumId: g.konum, kaliteDurumu }))));
    const { plan, serbest, ncr, hurda } = await redPlani(db, { ...g, kilitli }, yerler, await kalanlar(), dokunulmaz);
    for (const x of plan.flatMap((p) => p.alinan)) {
      await kaliteDegistir(db, g.kisiId, {
        malzemeId: x.malzemeId, konumId: g.konum, partiId: x.partiId, statuId: x.statuId, kaynak: 'red', hedef: g.hedef, miktar: x.alinan, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama, ...(g.payKendi === undefined ? {} : { payKendi: g.payKendi }),
        ...(x.pay === undefined ? {} : { izlenmeyen: x.alinan }),
      });
      if (x.pay !== undefined) await uygunsuzlugaGeriVer(db, g.kisiId, x.malzemeId, x.pay, x.alinan, g.hedef, `${RET_KALKINCA_VERILDI} · ${g.aciklama}`);
    }
    const eksik = serbest.some(({ yer, alinan }) => alinan.reduce((t, x) => t + x.alinan, 0n) < yer.miktar);
    return { plan: serbest, ncr: eksik && ncr, hurda: eksik && hurda, eksik, kirmizi: topla(adaylar.map((x) => binde(x.satirDurani))) > topla([...serbest.flatMap((p) => p.alinan.map((x) => x.alinan)), ...dokunulmaz.map((x) => x.miktar)]), reddi: kilitli };
  });
}
// Kırmızı satırlardan kalkacak pay. serbest: uygunsuzluğa dönmeden kalkanı; acilinca: açık uygunsuzluk tutmasa serbeste kalkacak olan.
async function redPlani(db: Db, g: { konum: number; partiler?: ReadonlySet<number>; kilitli?: ReadonlySet<string> } & HavuzPayi, yerler: readonly Yer[], kalanlar: readonly LotReddiSatiri[], dokunulmaz: readonly Yer[]) {
  const tutulan = await tutulanLotlar(db, kalanlar);
  const { birakilabilir, cekili, hurda, bekleyenLotlar } = await uygunsuzlukTutanlar(db, g.konum, kalanlar, g.ureten);
  const dagit = (satirlar: readonly KalkanSatir[]) => {
    const kalan = lotReddindenDus(satirlar.filter((x) => (g.kilitli === undefined || g.kilitli.has(satirAnahtari(x))) && (g.partiler === undefined || (x.partiId !== null && g.partiler.has(x.partiId)))), dokunulmaz);
    if (g.lot === undefined) return lotReddiDagit(yerler, kalan);
    // Girdi lotun hepsi için arandı; çıktıda bulunan ondan düşülür, toplam enCok'u aşmaz.
    const { enCok, cikti } = g.lot, sinirli = (y: Yer, n: bigint): Yer => (n >= y.adet ? y : { ...y, adet: n, miktar: y.miktar * n / y.adet }), ciktilar = yerler.slice(0, cikti).map((y) => sinirli(y, enCok));
    const bulunan = lotReddiAdedi(lotReddiDagit(ciktilar, kalan), cikti);
    return lotReddiDagit([...ciktilar, ...yerler.slice(cikti).map((y) => sinirli(y, enCok - bulunan))], kalan);
  };
  const plan = dagit([...birakilabilir.filter((x) => x.partiId === null || !(tutulan.has(x.partiId) || bekleyenLotlar.has(x.partiId))), ...cekili]);
  return {
    plan, serbest: plan.map((p) => ({ ...p, alinan: p.alinan.filter((x) => x.pay === undefined) })), acilinca: dagit([...birakilabilir, ...cekili]),
    ncr: tutulan.size > 0 || cekili.length > 0, hurda,
  };
}
// 5573: açık uygunsuzluk parçayı eski lot numarasındayken saymış olabilir; o lottan gelen lot da tutulur.
async function tutulanLotlar(db: Db, satirlar: readonly LotReddiSatiri[]): Promise<ReadonlySet<number>> {
  const partiler = [...new Set(satirlar.flatMap((s) => s.partiId ?? []))];
  // 5572: kırmızı girdiden yapılmış ürünü girdinin lotunu tutan uygunsuzluk da tutar.
  const gelinen = [...await lotlarinGeldigi(db, partiler), ...satirlar.flatMap((s) => (s.partiId === null ? [] : (s.havuzYerleri ?? []).map((y) => ({ sorulan: s.partiId!, partiId: y.partiId }))))];
  const tutulan = await acikUygunsuzlukTutar(db, [...satirlar, ...gelinen], satirlar.flatMap((s) => (s.havuzYerleri ?? []).map((y) => y.partiId)));
  return new Set(partiler.filter((p) => tutulan.has(p) || gelinen.some((x) => x.sorulan === p && tutulan.has(x.partiId))));
}
const topla = (l: readonly bigint[]): bigint => l.reduce((t, x) => t + x, 0n);
const satirAnahtari = (x: { malzemeId: number; partiId: number | null; statuId: number | null }): string => [x.malzemeId, x.partiId, x.statuId].join(':');

// 4823: hatalı ayrılan parçanın kabul, şartlı kabul ya da rework kararı o parçanın lot reddinin yerine geçer: parça karar anında red kalitesinden
// kararın kalitesine döner, sayım bugünkü kuralla işler. Yalnız ayrılmadan önce bu emrin lot reddiyle red olmuş ve kalkmamış miktarı kadar; başka nedenle red ve
// açık uygunsuzluğu olan parça red kalır. Döner: uygunsuzluk yüzünden red kalan varsa uyarısı; kalkti: parçanın hepsi.
export const LOT_REDDI_NCR = 'Parçanın lotunda açık uygunsuzluk (NCR) var; kalite kararına rağmen stokta red kaldı.';
export const LOT_REDDI_BASKA = 'Parça lot reddi dışında bir nedenle red; kalite kararına rağmen stokta red kaldı.';
export const LOT_REDDI_HURDA = 'Parçanın lotundaki uygunsuzluk (NCR) serbest bırakmayan bir kararla kapanmış; kalite kararına rağmen stokta red kaldı.';
export async function lotReddiniKaldir(
  db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number | null; kisiId: number; hataliKaydiId: number; hedef: 'serbest' | 'sartli'; donen: readonly PayKalemi[] },
): Promise<{ uyari: string | null; kalkti: boolean }> {
  const yok = { uyari: null, kalkti: false };
  const konum = g.istasyonId === null ? null : await sorgular.istasyonKonumu(db, g.istasyonId);
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (konum === null || emir === null || emir.malzemeNo === null) return yok;
  const emirler = [g.uretimEmriId, ...await adimParcasininEmirleri(db, g.uretimEmriId, g.isEmriId)];
  // Payı kendi lotuna geçmiş parça az önce lotuna döndü (donen); sınırı lotun reddidir.
  const donen = g.donen.filter((d) => d.kalite === 'red' && d.konumId === konum);
  const kayit = g.donen.length > 0 ? { hedefEmirId: undefined, yerler: donen.map((d) => ({ malzemeId: d.malzemeId, statuler: [d.statuId], adet: d.miktar, miktar: d.miktar, red: d.miktar })) }
    : (await ayrilanHatalilar(db, emir.malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler })).find((x) => x.kayitId === g.hataliKaydiId);
  const yerler: Yer[] = (kayit?.yerler ?? []).filter((y) => y.red > 0n).map((y) => ({ ...y, miktar: y.red }));
  if (kayit === undefined || yerler.length === 0) return yok;
  const malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  const { ncr, hurda, eksik } = await redKalksin(db, { ...g, konum, ...(kayit.hedefEmirId === undefined ? {} : { payKendi: kayit.hedefEmirId }), ...(donen.length === 0 ? {} : { partiler: new Set(donen.map((d) => d.partiId)) }), aciklama: `${sorgular.LOT_REDDI_KALKTI} · hatalı parça kararı · emir ${emir.emirNo}` }, yerler,
    () => sorgular.lotReddiKalanlari(db, konum, malzemeler, emirler));
  return { uyari: ncr ? LOT_REDDI_NCR : hurda ? LOT_REDDI_HURDA : eksik && donen.length > 0 ? LOT_REDDI_BASKA : null, kalkti: !eksik };
}
