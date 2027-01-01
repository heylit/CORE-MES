import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { adetOlaylari, adimdaAyrilanHatalilar, adimKokleri, emriStoktanOnceKilitle, kollarVeAltlari, planlamaKoluVar, planlamaUstleri, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, birikimliMiktar, lotReddiAdedi, lotReddiDagit, lotReddindenDus, stoklanirMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type LotPayi, RET_KALKINCA_VERILDI } from '../red-paylari-kurallar.ts';
import type { KarmaPay, PayKalemi } from '../hatali-pay-kurallar.ts';
import type { EmirSerbesti, HavuzYeri, LotReddiSatiri } from '../sorgular/lot-reddi/sorgular.ts';
import { adimParcasi } from './dis-akis.ts';
import { lotlarinGeldigi } from './lot-soyu.ts';
import { acikUygunsuzlukTutar } from './uygunsuzluk-tutar.ts';
import { kaliteDegistir } from './hareket.ts';
import { emrinTutulani, type KalkanSatir, tutulaniReddet, uygunsuzlukTutanlar } from './uygunsuzluktan-red.ts';
import { lotReddiKaydi, lotRetleriniBirak, tutmaHareketiniYaz } from './tutan.ts';
import { uygunsuzlugaGeriVer } from './uygunsuzluk-karari.ts';
import { korumali, siraliKilitle } from './ortak.ts';
import { sinirAilesi } from './sinir-ailesi.ts';
import { adimHedefleri, adimSayilanlari, emirlerinAdimi } from './miras.ts';
import { adimaGelenParcalar, adimBilgisi, adimParcasininEmirleri, adimStatusu, oncekiSayilan } from './uretim.ts';

// 564 6 a: kalite istasyonunun lot kararı (Kalite Merkezi lot kaydıyla birlikte çağrılır). Ret, emrin istasyondaki serbest parçasını en çok
// lot adedi kadar red kalitesine geçirir; kabul parçayı olduğu gibi bırakır (zaten serbesttir). Döner: redde geçen adet.
// Karar sayımdan önce verilir: istasyonda duran adımın girdisidir. Lotun önceden sayılanı ise adımın çıktısındadır (4823).
// sayilan: lotun bu adımda sayılmışı (tam adet). Bölünmüş işte iki lot aynı adımdadır, sayılanı çağıran verir; verilmezse adımınki okunur.
export interface IstasyonLotKarari {
  uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; karar: 'kabul' | 'ret'; adet: string; lotNo: string;
  sayilan?: { saglam: number; hurda: number };
  // Retten önce lota verilmiş kararların kayıtları: bölünmüş işte zaten kırmızı duranı bulmak için (5625).
  redler?: readonly string[];
  // 5682: lot, bölünmemiş işin kontrol lotlarından biridir; öteki lotların parçası aynı adımda durur.
  ayriLot?: boolean;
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
interface AyrilanPay { kayitId: number; zaman: string; redZamani: string | null; hedefEmirId: number; yerler: (Yer & { red: bigint })[] }
async function ayrilanHatalilar(db: Db, malzemeNo: number, g: { uretimEmriId: number; isEmriId: number; konum: number; emirler: readonly number[] }, redDahil = false): Promise<AyrilanPay[]> {
  const sayilan = new Map<string, bigint>();
  const sonuc: AyrilanPay[] = [];
  const ayrilanlar = await adimdaAyrilanHatalilar(db, g.isEmriId, redDahil);
  const payiGecen = new Set(await sorgular.payiAyrilanKayitlar(db, ayrilanlar.filter((a) => !a.kararli).map((a) => a.id)));
  const adim = ayrilanlar.length > 0 && await bolunmusMu(db, g.uretimEmriId) ? await adimBilgisi(db, g.isEmriId) : null;
  for (const a of ayrilanlar.filter((x) => !payiGecen.has(x.id))) {
    const yerler = (await adiminGirdisi(db, malzemeNo, g.uretimEmriId, g.isEmriId, BigInt(a.adet) * 1000n, 0n))?.yerler ?? [];
    const redler = a.kararli || yerler.length === 0 ? [] : await sorgular.lotReddiNetleri(db, g.konum, [...new Set(yerler.map((y) => y.malzemeId))], g.emirler, a.zaman);
    // 5625: iş bölünmüşse netin bir kısmı öteki payındır; işin ya da kolun kaldırmadığını aşan pay bu parçanın değildir.
    const acik = adim === null || redler.length === 0 ? null : await kaldirmadigi(db, {
      emirId: g.uretimEmriId, opNo: adim.yerineOpNo ?? adim.opNo, konum: g.konum, ...parcaSayisi(malzemeNo, yerler[0]!), once: a.zaman,
    });
    sonuc.push({ kayitId: a.id, zaman: a.zaman, redZamani: a.redZamani, hedefEmirId: a.hedefEmirId, yerler: yerler.map((y, n) => {
      const once = sayilan.get(yerAnahtari(y, n)) ?? 0n, net = toplam(redler, y);
      const kalan = acik === null ? net - once : enAz(net - once, y.miktar * acik / y.adet);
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
    const adaylari = satirlar.filter((x) => kilitli.has(satirAnahtari(x)));
    const plan = sinirliDagit(y.yerler, adaylari, enCogu(binde(g.adet) - await zatenKirmizisi(db, g), 0n), y.cikti);
    const tutan = lotReddiKaydi(g.uretimEmriId, g.lotNo);
    for (const x of plan.flatMap((p) => p.alinan)) {
      if (x.pay !== undefined) await tutulaniReddet(db, g.kisiId, x.pay, x.alinan, { malzemeId: x.malzemeId, uretimEmriId: g.uretimEmriId, aciklama, tutan });
      else {
        const hareketId = await kaliteDegistir(db, g.kisiId, { malzemeId: x.malzemeId, konumId: konum, partiId: x.partiId, statuId: x.statuId, kaynak: 'serbest', hedef: 'red', miktar: x.alinan, uretimEmriId: g.uretimEmriId, aciklama });
        await tutmaHareketiniYaz(db, { ...tutan, olay: 'tut', hareketId, kisiId: g.kisiId });
      }
    }
    return lotReddiAdedi(plan, y.cikti);
  }));
}
// 5625: bölünmüş işte lotun kendi parçası önceki retle zaten kırmızı durabilir; ret onun yerine istasyondaki öteki lotun kabul edilmişini almaz.
async function zatenKirmizisi(db: Db, g: IstasyonLotKarari): Promise<bigint> {
  if (g.isEmriId === null || !(g.ayriLot || await bolunmusMu(db, g.uretimEmriId))) return 0n;
  const lot = { ...g, redler: g.redler ?? [], kabulden: true }, y = await lotunYerleri(db, lot);
  if (y === null) return 0n;
  const { oku, dokunulmaz, ...pay } = await kabulPayi(db, lot, y, true);
  return lotReddiAdedi((await redPlani(db, { konum: y.konum, ...pay }, y.yerler, await oku(), dokunulmaz)).acilinca, y.cikti);
}
const bolunmusMu = async (db: Db, uretimEmriId: number): Promise<boolean> => await planlamaKoluVar(db, uretimEmriId) || (await planlamaUstleri(db, uretimEmriId)).length > 0;
// Hatalı ayrılan parçanın girdiden payı ve payın, ayrılmadan önce lot reddiyle kırmızı olup hâlâ öyle duran kısmı. null: payı girdide durmuyor.
export async function ayrilaninKirmizisi(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number; kayitId: number }): Promise<{ yerler: Yer[]; red: bigint[]; emirler: number[]; onceki: AyrilanPay[]; havuz: (n: number, adet: bigint) => Promise<bigint> } | null> {
  const emir = await uretimEmriOzeti(db, g.uretimEmriId), ustler = await planlamaUstleri(db, g.uretimEmriId);
  if (emir === null || emir.malzemeNo === null) return null;
  const emirler = [...new Set([g.uretimEmriId, ...await adimParcasininEmirleri(db, g.uretimEmriId, g.isEmriId), ...ustler.map((u) => u.emirId)])];
  const ayrilanlar = await ayrilanHatalilar(db, emir.malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum: g.konumId, emirler }, true);
  const kayit = ayrilanlar.find((a) => a.kayitId === g.kayitId);
  const yerler = kayit?.yerler ?? [], [girdi] = yerler;
  if (girdi === undefined) return null;
  // Kolun kırmızısı, bölmeden önceki üst ret ile kendi reddinin henüz kaldırmadığıdır; üst işin sonraki reddi kolunkini kızartmaz.
  const malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  const havuz = async (n: number, adet: bigint): Promise<bigint> => {
    const y = yerler[n]!;
    return y.adet === 0n ? 0n : y.miktar * await kolunKirmizisi(db, { ...g, once: kayit!.zaman }, ustler, malzemeler, { ...girdi, adet, miktar: girdi.adet === 0n ? 0n : girdi.miktar * adet / girdi.adet }) / y.adet;
  };
  const red = ustler.length === 0 ? kayit!.yerler.map((y) => y.red) : await Promise.all(yerler.map((y, n) => havuz(n, y.adet)));
  const once = (a: AyrilanPay): boolean => a.redZamani !== null && (kayit!.redZamani === null || a.redZamani < kayit!.redZamani || a.redZamani === kayit!.redZamani && a.kayitId < g.kayitId);
  const onceki = ustler.length === 0 ? [] : ayrilanlar.filter((a) => a.kayitId !== g.kayitId && a.zaman === kayit!.zaman && once(a));
  return { yerler, red, emirler, onceki, havuz };
}
// Payın, ayrılmadan önce lotuyla kızarmış kısmı. Sayılmış sağlamdan ayrılan kırmızı değildi: sayımı ayırmanın işleminde geri alınmış, parça serbest dönmüştür.
// Kısım kısım karar kaydı böler, kırmızı tektir: kolda önce reddedilen kardeşten artanı bu kaydındır.
export async function ayrilaninLotReddi(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number; kayitId: number }): Promise<{ yerler: Yer[]; red: bigint[] } | null> {
  const pay = await ayrilaninKirmizisi(db, g);
  if (pay === null || pay.red.every((n) => n === 0n)) return pay;
  const sayilandan = await sayilandanAyrilanlar(db, g, pay.yerler), kardesler = pay.onceki;
  const red: bigint[] = [];
  for (const [n, y] of pay.yerler.entries()) {
    const sayilmamis = (kayitId: number, miktar: bigint): bigint => enCogu(miktar - (sayilandan[n]!.get(kayitId) ?? 0n), 0n);
    const alinan = topla(kardesler.map((k) => sayilmamis(k.kayitId, k.yerler[n]?.miktar ?? 0n)));
    const kalan = kardesler.length === 0 ? pay.red[n]! : enCogu(await pay.havuz(n, y.adet + topla(kardesler.map((k) => k.yerler[n]?.adet ?? 0n))) - alinan, 0n);
    red.push(enAz(kalan, sayilmamis(g.kayitId, y.miktar)));
  }
  return { yerler: pay.yerler, red };
}
// Adımın hatalı kayıtlarının sayılmış sağlamdan ayrılan miktarı; yer başına, kayıtla. Bölünen kayıtta dönüş tektir, artanı ötekinindir.
async function sayilandanAyrilanlar(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number }, yerler: readonly Yer[]): Promise<Map<number, bigint>[]> {
  const ayrilanlar = (await adetOlaylari(db, g.uretimEmriId, [g.isEmriId])).filter((o) => o.kayitId !== null).sort((a, b) => a.kayitId! - b.kayitId!);
  const sonuc: Map<number, bigint>[] = [];
  for (const y of yerler) {
    const donenler = (await sorgular.sayimdanDonenler(db, g.konumId, y.malzemeId, g.uretimEmriId)).filter((d) => d.serbest).map((d) => ({ an: d.zaman, miktar: binde(d.miktar) }));
    sonuc.push(new Map(ayrilanlar.map((o) => {
      const hepsi = y.adet === 0n ? 0n : BigInt(o.adet) * 1000n * y.miktar / y.adet;
      let kalan = hepsi;
      for (const d of donenler.filter((x) => x.an === o.islemAni)) {
        const m = enAz(kalan, d.miktar);
        d.miktar -= m;
        kalan -= m;
      }
      return [o.kayitId!, hepsi - kalan];
    })));
  }
  return sonuc;
}
// 5625: bölünmüş işte hatalı ayrılan parçanın payı işin kendi kırmızısından mı serbestinden mi; ikisi aynı yerde öteki lotunkiyle birlikte durur.
// Pay ikisine de yayılıyorsa ne kadarının kırmızıdan olduğu (5686). null: iş bölünmemiş ya da ret yok.
export async function ayrilanKirmizidanMi(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number; kayitId: number }): Promise<boolean | KarmaPay | null> {
  if (!await bolunmusMu(db, g.uretimEmriId)) return null;
  const pay = await ayrilaninKirmizisi(db, g);
  if (pay === null) return null;
  const { yerler, red, emirler } = pay, girdi = yerler[0]!, malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  if (red.every((n) => n === 0n)) {
    // İstasyonda lot reddi yoksa kırmızı başka nedendendir (açık uygunsuzluk); hangisinden ayrıldığı bilinmez.
    const retli = await sorgular.lotReddiNetleri(db, g.konumId, malzemeler, [...new Set([...emirler, ...await kollarVeAltlari(db, emirler)])], 'infinity');
    return yerler.some((y) => toplam(retli, y) > 0n) ? false : null;
  }
  return yerler.every((y, n) => red[n] === y.miktar) ? true : { red: red[0]!, adet: girdi.miktar };
}
async function kolunKirmizisi(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number; once: string }, ustler: readonly { emirId: number; sinir: string }[], malzemeler: readonly number[], girdi: Yer): Promise<bigint> {
  let ustun = 0n;
  for (const u of ustler) for (const h of await sorgular.lotReddiHareketleri(db, g.konumId, malzemeler, u.emirId, u.sinir)) if (h.once && h.malzemeId === girdi.malzemeId) ustun += h.ret ? binde(h.miktar) : -binde(h.miktar);
  const adim = await adimBilgisi(db, g.isEmriId);
  if (adim === null || ustun <= 0n && !(await sorgular.lotReddiHareketleri(db, g.konumId, malzemeler, g.uretimEmriId, 'infinity')).some((h) => h.ret)) return 0n;
  return enAz(girdi.adet, await kaldirmadigi(db, { emirId: g.uretimEmriId, opNo: adim.yerineOpNo ?? adim.opNo, konum: g.konumId, malzemeler: [girdi.malzemeId], girdi, once: g.once, ilkRet: true }));
}
// 5293: redde geçmeyen parça kişiye yalnız lotun parçası stokta izleniyorsa söylenir; izlenmiyorsa redde geçecek bir şey zaten yoktur.
export async function lotStoktaIzleniyorMu(db: Db, g: Omit<IstasyonLotKarari, 'karar' | 'kisiId' | 'lotNo'>): Promise<boolean> {
  const y = await lotunYerleri(db, g);
  return y !== null && sorgular.emirlerinHareketiVarMi(db, y.malzemeler, y.emirler);
}
// 5682: kontrol lotu karara bağlanırken adımın istasyonunda duran sayılmamış parça: serbest ve şartlı olanlar (en çok `gereken` kadarı aranır) ile
// lotun yeniden sunulan kendi kırmızısı. Stok hangi parçanın hangi lottan olduğunu bilmez. İzlenmeyen işte null. Yalnız okur; emir kilitli olmalı.
export async function lotunDurani(db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number; gereken: number; lotun: number; redler: readonly string[] }): Promise<number | null> {
  const adim = { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, istasyonId: g.istasyonId, sayilan: { saglam: 0, hurda: 0 } };
  const y = await lotunYerleri(db, { ...adim, adet: String(g.gereken) });
  if (y === null || !await sorgular.emirlerinHareketiVarMi(db, y.malzemeler, y.emirler)) return null;
  const { konum, malzemeNo, malzemeler, emirler } = y;
  const aile = await sinirAilesi(db, g.uretimEmriId, emirler);
  const serbest = lotReddindenDus(
    [...await sorgular.konumdakiEmirSerbesti(db, konum, malzemeler, emirler, aile), ...await sorgular.konumdakiEmirSerbesti(db, konum, malzemeler, emirler, aile, 'sartli')],
    await lotDisiPay(db, malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler }),
  );
  const kirmizi = g.redler.length === 0 || g.lotun <= 0 ? 0n
    : await zatenKirmizisi(db, { ...adim, adet: String(g.lotun), kisiId: 0, karar: 'ret', lotNo: '', redler: g.redler, ayriLot: true });
  return Math.floor(Number(bindenMetin(lotReddiAdedi(lotReddiDagit(y.yerler, serbest), y.cikti) + kirmizi)) + 0.05);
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
// ustun (5625): üst işin aynı kırmızıdan kaldıracağı; kol ondan artanı kaldırır.
interface LotSiniri { enCok: bigint; cikti: number; ustun: bigint }
// reddedilen: reddine karar verilmiş ayrılan parçalar; kabul, hâlâ duranını bırakmaz.
interface HavuzPayi { ureten?: readonly number[]; lot?: () => Promise<LotSiniri>; reddedilen?: { emirler: readonly number[]; paylar: readonly AyrilanPay[] } }
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b), enCogu = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const kalkmaBasligi = (lotNo: string): string => `${sorgular.LOT_REDDI_KALKTI} · yeniden sunulan lot ${lotNo} · `;
// 5625, 5708: bölünmüş işin kendi kırmızı hesabı. Lotun reddi stokta tek satırdır, hangi payın kırmızı olduğu yazılı değildir; işin retleri, kabulleri,
// bölmeleri ve hatalı ayırmaları oluş sırasıyla yürünerek bulunur. adet: işin adımda elindeki, ayrılan hatalı parça dışındadır. kalkan: bunun son
// retten beri kabul edilmişi. Bölmede yeşil parça kolun kendi lotuna geçtiyse (üretim lotu akışı) o kadarı kolundur; geçmediyse kalkan önce bölünen
// işte kalır, artanı kolundur. Kol işe dönünce geri gelir. Hatalı ayrılan önce kırmızıdan
// (sayılmıştan ayrılan kalkmıştan) gider, kabul edilince kalkmış döner. İşin ve bölündüğü işlerin hiç reddi yoksa (retli değilse) kırmızısı da yoktur. once: yalnız o andan önceki hâl.
// ilkRet: işin ilk reddi lotunun yalnız bir kısmıysa kalanı yeşil sayılır (ayrılan parçanın payı); kabulün sınırı için bütün lot karar bekler.
// bulunan: aynı hesapta bir işin aynı andaki payı bir kez bulunur; yoksa bölünüp birleşen işte süre her turda iki katına çıkar.
// 5821: iki malzemeli adımda parça, ilerleyen malzemeyle ve çıkan ürünle sayılır; takılanın kırmızısı da sayılsaydı iş, elindekinden çok parça tutuyor
// görünür, bölünen işin payına bir şey kalmazdı.
const parcaSayisi = (urunNo: number, girdi: Yer): Pick<PayYeri, 'malzemeler' | 'girdi'> => ({ malzemeler: [...new Set([urunNo, girdi.malzemeId])], girdi });
interface PayYeri { emirId: number; opNo: number; konum: number; malzemeler: readonly number[]; girdi: Yer; once?: string; ilkRet?: boolean; bulunan?: Map<string, IsinPayi> }
interface IsinPayi { adet: bigint; kalkan: bigint; retli: boolean }
type PayOlayi = { an: bigint } & ({ tur: 'ayir'; adet: bigint; islemAni: bigint | null } | { tur: 'don' | 'ret' | 'kabul'; adet: bigint } | { tur: 'bol'; adet: bigint; kolEmirId: number } | { tur: 'katil'; adet: bigint; donusZamani: string; kolEmirId: number });
// Bölme ve ayırmalar ile işin bunlardan önceki adedi; adet bugünkünden geriye yürünerek bulunur (hurda bugünkünden düşülmüştür).
async function adetinOlaylari(db: Db, emirId: number, opNo: number): Promise<{ ilk: bigint; olaylar: PayOlayi[] }> {
  const olaylar: PayOlayi[] = [], adimlar = (await emirlerinAdimi(db, [emirId], opNo)).map(([id]) => id);
  let bugun = topla((await adimHedefleri(db, [emirId], opNo)).map((h) => h.adet)) - topla([...(await adimSayilanlari(db, [emirId], opNo)).values()].map((x) => x.hurda));
  for (const o of await adetOlaylari(db, emirId, adimlar)) {
    const an = BigInt(o.an), donus = o.donus === null ? null : BigInt(o.donus);
    if (o.kolEmirId !== null) {
      const kol = await adetinOlaylari(db, o.kolEmirId, opNo);
      olaylar.push({ tur: 'bol', an, adet: kol.ilk, kolEmirId: o.kolEmirId });
      if (donus !== null) olaylar.push({ tur: 'katil', an: donus, adet: kol.ilk + adetFarki(kol.olaylar.filter((x) => x.an < donus)), donusZamani: o.donusZamani!, kolEmirId: o.kolEmirId });
      continue;
    }
    const adet = BigInt(o.adet) * 1000n;
    olaylar.push({ tur: 'ayir', an, adet, islemAni: o.islemAni === null ? null : BigInt(o.islemAni) }, ...(donus === null ? [] : [{ tur: 'don' as const, an: donus, adet }]));
    // Adımda kalanın hepsi ayrılınca kol açılmaz, parça işin hedefinde durur.
    if (o.kolda && donus !== null) bugun += adet;
    if (!o.kolda && donus === null) bugun -= adet;
  }
  olaylar.sort((a, b) => (a.an < b.an ? -1 : a.an > b.an ? 1 : 0));
  return { ilk: enCogu(bugun, 0n) - adetFarki(olaylar), olaylar };
}
const adetFarki = (olaylar: readonly PayOlayi[]): bigint => topla(olaylar.map((o) => (o.tur === 'bol' || o.tur === 'ayir' ? -o.adet : o.tur === 'katil' || o.tur === 'don' ? o.adet : 0n)));
const parcaAdedi = (g: PayYeri, h: { malzemeId: number; miktar: string }): bigint => (h.malzemeId === g.girdi.malzemeId && g.girdi.miktar > 0n ? binde(h.miktar) * g.girdi.adet / g.girdi.miktar : binde(h.miktar));
const kolaGecen = async (db: Db, g: PayYeri, kolEmirId: number, an: bigint): Promise<bigint> => topla((await sorgular.bolmedeGecen(db, g.malzemeler, kolEmirId, an)).map((h) => parcaAdedi(g, h)));
async function isinPayi(db: Db, yer: PayYeri): Promise<IsinPayi> {
  const g = { ...yer, bulunan: yer.bulunan ?? new Map<string, IsinPayi>() }, anahtar = `${String(g.emirId)}:${g.once ?? ''}:${String(g.ilkRet ?? false)}`;
  const pay = g.bulunan.get(anahtar) ?? await isinPayiniYuru(db, g);
  g.bulunan.set(anahtar, pay);
  return pay;
}
async function isinPayiniYuru(db: Db, { ilkRet, ...g }: PayYeri): Promise<IsinPayi> {
  const { ilk, olaylar } = await adetinOlaylari(db, g.emirId, g.opNo), an = g.once === undefined ? null : await sorgular.mikrosaniye(db, g.once);
  const hareketler = (await sorgular.lotReddiHareketleri(db, g.konum, g.malzemeler, g.emirId, 'infinity')).filter((h) => !h.aciklama.startsWith(sorgular.KARARLA_KALKTI)).map((h): PayOlayi => ({
    tur: h.ret ? 'ret' : 'kabul', an: BigInt(h.zaman), adet: parcaAdedi(g, h),
  }));
  const donenler = (await sorgular.sayimdanDonenler(db, g.konum, g.girdi.malzemeId, g.emirId)).map((h) => ({ an: BigInt(h.zaman), adet: parcaAdedi(g, h) }));
  let { adet, kalkan, retli } = { adet: ilk, ...await devralinan(db, g, ilk) };
  for (const o of [...olaylar, ...hareketler].sort((a, b) => (a.an < b.an ? -1 : a.an > b.an ? 1 : 0))) {
    if (an !== null && o.an >= an) break;
    adet += adetFarki([o]);
    // 5750, 5756: ölçümle ya da operatörün sağlam sayılandan ayırdığı parça kırmızıdan değil kalkmıştan gider. Sayımı ayırmanın işleminde geri alınmıştır;
    // kısım kısım karar kaydı böler, dönüş tektir: artanı bölünen ötekinindir.
    if (o.tur === 'ayir') {
      let kalan = o.adet;
      for (const d of donenler) {
        const n = d.an !== o.islemAni ? 0n : enAz(kalan, d.adet);
        d.adet -= n;
        kalan -= n;
        kalkan = enCogu(kalkan - n, enAz(kalkan, 0n));
      }
    }
    // Elindekinden çoğunu kırmızıya alan ret, aldığı kadarını kendi kabulüyle geri verir.
    if (o.tur === 'ret') { if (!retli && ilkRet) kalkan = adet; retli = true; kalkan = enCogu(kalkan - o.adet, enAz(adet - o.adet, 0n)); continue; }
    // Eksi kalkan elindekinden çok reddedilen işte durur (iptal edilen kolun parçası); bölme onu silmez.
    if (o.tur === 'bol') kalkan = enCogu(kalkan - await kolaGecen(db, g, o.kolEmirId, o.an), enAz(kalkan, 0n));
    if (o.tur === 'kabul' || o.tur === 'don') kalkan += o.adet;
    if (o.tur === 'katil') { const kol = await isinPayi(db, { ...g, emirId: o.kolEmirId, once: o.donusZamani }); kalkan += kol.kalkan; retli ||= kol.retli; }
    kalkan = enAz(kalkan, adet);
  }
  return { adet: enCogu(adet, 0n), kalkan: retli ? kalkan : enCogu(adet, 0n), retli };
}
// Kolun, bölündüğü işten kabul edilmiş olarak aldığı parça.
async function devralinan(db: Db, g: PayYeri, adet: bigint): Promise<{ kalkan: bigint; retli: boolean }> {
  const [ust] = await planlamaUstleri(db, g.emirId);
  if (ust === undefined) return { kalkan: 0n, retli: false };
  const ustun = await isinPayi(db, { ...g, emirId: ust.emirId, once: ust.sinir });
  if (!ustun.retli) return { kalkan: 0n, retli: false };
  const gecen = await kolaGecen(db, g, g.emirId, await sorgular.mikrosaniye(db, ust.sinir));
  return { kalkan: enAz(gecen > 0n ? gecen : enCogu(ustun.kalkan - enCogu(ustun.adet - adet, 0n), 0n), adet), retli: true };
}
async function kaldirmadigi(db: Db, g: PayYeri): Promise<bigint> {
  const { adet, kalkan } = await isinPayi(db, g);
  return adet - kalkan;
}
// 5625: iş, lotu reddedildikten sonra bölündüyse kolun parçası üst işin reddindedir. Kolun kararı o retleri de kendi reddi sayar; üst işin henüz
// kaldırmadığı kendi adedi kolun değildir. Bölmeden sonraki üst ret kolunkini kızartmaz, kalkmışı sayılmaz.
interface UstRetleri { basliklar: string[]; emirler: number[]; ayrilanlar: AyrilanPay[]; ustun: (kabulde: boolean) => Promise<bigint> }
async function ustRetleri(db: Db, g: { uretimEmriId: number; isEmriId: number | null }, { konum, malzemeNo, malzemeler, emirler, yerler, cikti }: LotYerleri): Promise<UstRetleri | null> {
  const adim = g.isEmriId === null ? null : await adimBilgisi(db, g.isEmriId), ustler = adim === null ? [] : await planlamaUstleri(db, g.uretimEmriId), basliklar: string[] = [], reddeden = new Set<number>();
  for (const u of ustler) for (const h of await sorgular.lotReddiHareketleri(db, konum, malzemeler, u.emirId, u.sinir)) if (h.ret && h.once) { basliklar.push(h.aciklama); reddeden.add(u.emirId); }
  if (adim === null || basliklar.length === 0) return null;
  const adimlar = new Map((await adimKokleri(db, [g.isEmriId!])).map((k) => [k.kokEmirId, k.kokIsEmriId]));
  const girdi = yerler[cikti]!, ayrilanlar: AyrilanPay[] = [];
  for (const u of ustler) {
    const isEmriId = adimlar.get(u.emirId);
    if (isEmriId !== undefined) ayrilanlar.push(...await ayrilanHatalilar(db, malzemeNo, { uretimEmriId: u.emirId, isEmriId, konum, emirler }, true));
  }
  return {
    basliklar: [...new Set(basliklar)], emirler: ustler.map((u) => u.emirId), ayrilanlar,
    ustun: async (kabulde) => {
      let toplami = 0n;
      // 5727: bölmeden sonra ilk kez reddeden üst işin kırmızısı bu retlerde yoktur, sayılmaz. Üst iş kendi retlerinin kızartıp kaldırmadığından çoğunu
      // tutmaz: lotun bir kısmını reddedip kaldırmışsa kolun kırmızısında payı kalmamıştır. Bu sınır, kırmızıyı bölünürken devralan ya da geri katılan
      // kolundan alan işte aranmaz: o kırmızı kendi reddi değildir.
      for (const [i, u] of ustler.entries()) {
        const devralan = ustler.slice(i + 1).some((x) => reddeden.has(x.emirId));
        if (!devralan && !reddeden.has(u.emirId)) continue;
        const yer = { emirId: u.emirId, opNo: adim.yerineOpNo ?? adim.opNo, konum, ...parcaSayisi(malzemeNo, girdi) }, tuttugu = await kaldirmadigi(db, yer);
        if (devralan || (await adetinOlaylari(db, u.emirId, yer.opNo)).olaylar.some((o) => o.tur === 'katil')) { toplami += tuttugu; continue; }
        const kizaran = topla((await sorgular.lotReddiHareketleri(db, konum, yer.malzemeler, u.emirId, 'infinity')).map((h) => (h.ret ? parcaAdedi(yer, h) : -parcaAdedi(yer, h))))
          - topla((await sorgular.kirmizidanAyrilanlar(db, konum, yer.malzemeler, u.emirId)).map((h) => parcaAdedi(yer, h)));
        // 5734: bölmeden sonra yeniden kızarttığı bu retlerde değildir, kolun kabulünden düşülmez. Ret sorulurken sayılır: yoksa üst işin kırmızısı kolun sanılır.
        const kararlar = kabulde ? await sorgular.lotReddiHareketleri(db, konum, yer.malzemeler, u.emirId, u.sinir) : [];
        const sonradan = kararlar.filter((h) => !h.once).reduce((t, h) => enCogu(t + (h.ret ? parcaAdedi(yer, h) : -parcaAdedi(yer, h)), 0n), 0n);
        // Bölmeden önce kaldırdığı kadarı, yeniden kızarınca eski retin satırında yine durur.
        const eskide = enAz(sonradan, topla(kararlar.filter((h) => h.once && !h.ret).map((h) => parcaAdedi(yer, h))));
        toplami += enCogu(enAz(tuttugu, enCogu(kizaran, 0n)) - (sonradan - eskide), 0n);
      }
      return toplami;
    },
  };
}
async function kabulPayi(db: Db, g: Omit<YenidenKabul, 'kisiId' | 'lotNo'>, { konum, malzemeNo, malzemeler, emirler, yerler, cikti }: LotYerleri, ilkRet = false) {
  const ust = await ustRetleri(db, g, { konum, malzemeNo, malzemeler, emirler, yerler, cikti, emirNo: '' });
  const ayrilanlar = [...(ust?.ayrilanlar ?? []), ...(g.isEmriId === null ? [] : await ayrilanHatalilar(db, malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler }, true))];
  const korunan = g.kabulden || ust !== null ? [] : ayrilanlar.filter((a) => a.redZamani !== null);
  // Kendi ret kararıyla kızaran pay lotun reddinde değildir: sayılmış sağlamdan ayrılan parça, lotun kırmızısından pay almaz.
  const kizaran = korunan.length === 0 ? [] : await sorgular.ayrilanReddiCikanlari(db, korunan.map((a) => a.kayitId), malzemeler);
  const kendiyle = (a: AyrilanPay, y: Yer): bigint => topla(kizaran.filter((c) => c.kayitId === a.kayitId && c.malzemeId === y.malzemeId && (y.statuler === null || y.statuler.includes(c.statuId))).map((c) => binde(c.kirmizi)));
  const paylar = korunan.map((a) => ({ ...a, yerler: a.yerler.map((y) => ({ ...y, red: enAz(y.red, enCogu(y.miktar - kendiyle(a, y), 0n)) })) }));
  // Partilere dağıtılan işte kırmızı parça, partinin değil dağıtılan işin adındadır.
  const retli = [...new Set([...emirler, ...(ust?.emirler ?? [])])];
  const havuz = g.kabulden ? sayilaninHavuzu(yerler, cikti) : [], urunlu = new Set(havuz.map((h) => h.malzemeId)).size > 1;
  const redler = [...g.redler.map(lotAciklamasi), ...(ust?.basliklar ?? [])];
  const bolunmus = ust !== null || await bolunmusMu(db, g.uretimEmriId);
  const lot = async (): Promise<LotSiniri> => {
    const kalkan = await sorgular.lotunKalkani(db, konum, malzemeler, retli, g.redler.map(lotAciklamasi), g.redler.map(kalkmaBasligi), bolunmus);
    const sunulan = g.sunulan === undefined ? binde(g.adet) : enAz(BigInt(g.sunulan) * 1000n, binde(g.adet));
    const kalkmis = kalkan === null ? 0n : lotReddiAdedi(yerler.map((yer) => ({ yer, alinan: [{ alinan: toplam(kalkan, yer) }] })), cikti);
    // 5704: sunulan adet, hatalı ayrılıp kararla kabul edilen parçayı da içerir; bölünmüş işte o fazla öteki payın kırmızısına uzanmaz.
    const adim = bolunmus && g.isEmriId !== null ? await adimBilgisi(db, g.isEmriId) : null;
    // 5719: reddedilmeden bölünmüş kolun kırmızısı yalnız kendi retlerinin kızarttığıdır; hepsini kaldırdıysa sonraki kabulü üst işin reddine uzanmaz.
    const yalnizKendi = ilkRet || adim !== null && ust === null && (await planlamaUstleri(db, g.uretimEmriId)).length > 0;
    const kendi = adim === null ? sunulan : await kaldirmadigi(db, { emirId: g.uretimEmriId, opNo: adim.yerineOpNo ?? adim.opNo, konum, ...parcaSayisi(malzemeNo, yerler[cikti] ?? yerler[0]!), ilkRet: yalnizKendi });
    return { enCok: enCogu(enAz(sunulan - kalkmis, kendi), 0n), cikti, ustun: await ust?.ustun(!ilkRet) ?? 0n };
  };
  // 5727: kolun kırmızısı önce kendi lotunda, sonra bölündüğü işlerin lotunda aranır; üst işin kendi reddinin kızarttığı satır yerine geçmez.
  const yakin = [g.uretimEmriId, ...(ust?.emirler ?? [])];
  const oku = async (): Promise<LotReddiSatiri[]> => {
    const satirlar = await sorgular.lotReddiKalanlari(db, konum, malzemeler, retli, redler, havuz);
    if (ust === null) return satirlar;
    const isler = await partilerinIsleri(db, satirlar), sira = (x: LotReddiSatiri): number => { const n = x.partiId === null ? -1 : yakin.indexOf(isler.get(x.partiId) ?? -1); return n < 0 ? yakin.length : n; };
    return [...satirlar].sort((a, b) => sira(a) - sira(b));
  };
  return {
    oku,
    ...(korunan.length === 0 ? {} : { reddedilen: { emirler: retli, paylar } }),
    dokunulmaz: [...ayrilanlar.filter((a) => !korunan.includes(a)).flatMap((a) => a.yerler.map((x) => ({ ...x, miktar: x.red }))), ...(g.isEmriId === null ? [] : await reddedileninTakilani(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konumId: konum }))],
    kalkanRetler: { emirler: retli, basliklar: redler }, ureten: urunlu ? retli : [], ...(redler.length > 0 && (g.kabulden || bolunmus) ? { lot } : {}),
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
export interface LotKabulSonucu { serbest: string; uyari: string | null; kalkan: { emirId: number; adet: number }[] }
export async function yenidenSunulanLotuKabulEt(db: Db, g: YenidenKabul): Promise<LotKabulSonucu> {
  const yok = { serbest: bindenMetin(0n), uyari: null, kalkan: [] };
  // İlk kabul yalnız üst işin reddinden ayrılmış kolda parça kaldırır (5625).
  if (g.redler.length === 0 && (await planlamaUstleri(db, g.uretimEmriId)).length === 0) return yok;
  await emriStoktanOnceKilitle(db, g.uretimEmriId);
  const y = await lotunYerleri(db, g);
  if (y === null) return yok;
  const { konum, malzemeler, emirler } = y;
  const { oku, dokunulmaz, ...pay } = await kabulPayi(db, g, y);
  if (g.redler.length === 0 && !('lot' in pay)) return yok;
  const r = await redKalksin(db, { ...pay, kisiId: g.kisiId, uretimEmriId: g.uretimEmriId, konum, hedef: 'serbest', aciklama: `${kalkmaBasligi(g.lotNo)}emir ${y.emirNo}` },
    y.yerler, oku, dokunulmaz);
  // Ayıklanıp kararını bekleyen kırmızı da kabulün dışındadır, eksik sayılmaz.
  const kirmizi = r.baska || r.eksik && !r.ncr && !r.hurda && (r.kirmizi || (await sorgular.konumdakiEmirKirmizisi(db, konum, malzemeler, emirler, [])).some((x) => x.emrinLotu && !x.hatalinin && !r.reddi.has(satirAnahtari(x))));
  const isler = await partilerinIsleri(db, r.plan.flatMap((p) => p.alinan)), kalkan = [...new Set(isler.values())].map((emirId) => ({
    emirId, adet: Number(bindenMetin(lotReddiAdedi(r.plan.map((p) => ({ ...p, alinan: p.alinan.filter((x) => x.partiId !== null && isler.get(x.partiId) === emirId) })), y.cikti))),
  }));
  return { kalkan, serbest: bindenMetin(lotReddiAdedi(r.plan, y.cikti)), uyari: r.ncr ? LOT_REDDI_NCR_LOT : r.hurda ? LOT_REDDI_HURDA_LOT : kirmizi ? LOT_REDDI_BASKA_LOT : null };
}
async function partilerinIsleri(db: Db, satirlar: readonly { partiId: number | null }[]): Promise<Map<number, number>> {
  const isler = new Map<number, number>();
  for (const id of new Set(satirlar.flatMap((x) => x.partiId ?? []))) {
    const lot = await sorgular.partininUretimLotu(db, id);
    if (lot !== null) isler.set(id, lot.uretimEmriId);
  }
  return isler;
}
export const LOT_REDDI_NCR_LOT = 'Lotta açık uygunsuzluk (NCR) var; kabul edilen parça stokta red kaldı. Uygunsuzluk kapanınca kararı yeniden verin.';
export const LOT_REDDI_NCR_ACIK = 'Lotta açık uygunsuzluk (NCR) var; kapanınca karar yeniden verilebilir.';
export const LOT_REDDI_BASKA_LOT = 'Lotun bir kısmı başka nedenle red; o parça kabule rağmen stokta red kaldı.';
export const LOT_REDDI_HURDA_LOT = 'Lotun uygunsuzluğu (NCR) parçayı serbest bırakmayan bir kararla kapanmış; o kayıttaki parça stokta red kaldı.';

// Lot reddiyle red olmuş parça satırlardan sırayla kararın kalitesine geçer. dokunulmaz: red kalacak pay (ayrılan hatalılar). ncr: açık
// uygunsuzluk yüzünden aranan miktar serbest kalamadı; hurda: bırakmayan kararla kapanmış uygunsuzluk yüzünden. Reddedilirken açık uygunsuzluktan
// çekilmiş parçanın reddi kalkar, parça kararın hâliyle uygunsuzluğa döner (kapanışı bırakabilsin diye); kırmızı kalır, serbest sayılmaz.
// 5563: kalkan parçayı tutan retler: bu işlerin, hareketi bu başlıklardan biriyle yazılmış (null: bütün) retleri.
interface KalkanRetler { emirler: readonly number[]; basliklar: readonly string[] | null }
async function redKalksin(
  db: Db, g: { kisiId: number; uretimEmriId: number; konum: number; hedef: 'serbest' | 'sartli'; aciklama: string; payKendi?: number; partiler?: ReadonlySet<number>; kalkanRetler: KalkanRetler } & HavuzPayi,
  yerler: readonly Yer[], kalanlar: () => Promise<LotReddiSatiri[]>, dokunulmaz: readonly Yer[] = [],
): Promise<{ plan: ReturnType<typeof lotReddiDagit<KalkanSatir>>; ncr: boolean; hurda: boolean; eksik: boolean; baska: boolean; kirmizi: boolean; reddi: ReadonlySet<string> }> {
  const adaylar = await kalanlar();
  if (adaylar.length === 0) return { plan: [], ncr: false, hurda: false, eksik: yerler.length > 0, baska: false, kirmizi: false, reddi: new Set() };
  const kilitli = new Set(adaylar.map(satirAnahtari));
  return korumali(async () => {
    await siraliKilitle(db, ...adaylar.flatMap((x) => (['red', g.hedef] as const).map((kaliteDurumu) => ({ ...x, konumId: g.konum, kaliteDurumu }))));
    const { plan, serbest, ncr, hurda, kisildi } = await redPlani(db, { ...g, kilitli }, yerler, await kalanlar(), dokunulmaz);
    for (const x of plan.flatMap((p) => p.alinan)) {
      const hareketId = await kaliteDegistir(db, g.kisiId, {
        malzemeId: x.malzemeId, konumId: g.konum, partiId: x.partiId, statuId: x.statuId, kaynak: 'red', hedef: g.hedef, miktar: x.alinan, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama, ...(g.payKendi === undefined ? {} : { payKendi: g.payKendi }),
        ...(x.pay === undefined ? {} : { izlenmeyen: x.alinan }),
      });
      await lotRetleriniBirak(db, { hareketId, kisiId: g.kisiId, ...g.kalkanRetler });
      // Kayda dönecek parça, reddedilirken o kayıttan çekilmiş olandır; retten serbest kalanla karışmasın.
      if (x.pay !== undefined && x.pay.sahip !== null) await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', kayit: x.pay.sahip, olay: 'cek', hareketId, kisiId: g.kisiId });
      if (x.pay !== undefined) await uygunsuzlugaGeriVer(db, g.kisiId, x.malzemeId, x.pay, x.alinan, g.hedef, `${RET_KALKINCA_VERILDI} · ${g.aciklama}`);
    }
    const eksik = serbest.some(({ yer, alinan }) => alinan.reduce((t, x) => t + x.alinan, 0n) < yer.miktar);
    return { plan: serbest, ncr: eksik && ncr, hurda: eksik && hurda, eksik, baska: kisildi && adaylar.some((x) => binde(x.baska) > 0n), kirmizi: topla(adaylar.map((x) => binde(x.satirDurani))) > topla([...serbest.flatMap((p) => p.alinan.map((x) => x.alinan)), ...dokunulmaz.map((x) => x.miktar)]), reddi: kilitli };
  });
}
// Girdi lotun hepsi için aranır; çıktıda bulunan ondan düşülür, toplam enCok'u aşmaz.
function sinirliDagit<S extends Parameters<typeof lotReddiDagit>[1][number]>(yerler: readonly Yer[], satirlar: readonly S[], enCok: bigint, cikti: number, buyut = false): ReturnType<typeof lotReddiDagit<S>> {
  const sinirli = (y: Yer, n: bigint): Yer => ((buyut ? n === y.adet || y.adet === 0n : n >= y.adet) ? y : { ...y, adet: n, miktar: y.miktar * n / y.adet }), ciktilar = yerler.slice(0, cikti).map((y) => sinirli(y, enCok));
  const bulunan = lotReddiAdedi(lotReddiDagit(ciktilar, satirlar), cikti);
  return lotReddiDagit([...ciktilar, ...yerler.slice(cikti).map((y) => sinirli(y, enCok - bulunan))], satirlar);
}
// Kırmızı satırlardan kalkacak pay. serbest: uygunsuzluğa dönmeden kalkanı; acilinca: açık uygunsuzluk tutmasa serbeste kalkacak olan.
// Reddine karar verilen parçalardan hâlâ duranı düşülünce yerde kalan pay. Karardan sonra kırmızıdan çıkan, önce onlardandır.
async function reddedileniKoru(db: Db, konum: number, { emirler, paylar }: NonNullable<HavuzPayi['reddedilen']>, yerler: readonly Yer[], satirlar: readonly KalkanSatir[]): Promise<Yer[]> {
  const cikanlar = (await sorgular.kirmizidanCikanlar(db, konum, [...new Set(satirlar.flatMap((x) => x.partiId ?? []))])).filter((c) => c.hedefPartiId === null && !c.hataliya && (c.emirId === null || emirler.includes(c.emirId)));
  return yerler.map((y) => {
    const burada = (statuId: number | null): boolean => y.statuler === null || y.statuler.includes(statuId), payi = (a: AyrilanPay): bigint => topla(a.yerler.filter((x) => x.malzemeId === y.malzemeId && (x.statuler === null || x.statuler.some(burada))).map((x) => x.red));
    const cikan = cikanlar.filter((c) => burada(c.statuId)).map((c) => ({ zaman: c.zaman, miktar: -binde(c.miktar) }));
    const duran = [...paylar.map((a) => ({ zaman: a.redZamani!, miktar: payi(a) })), ...cikan].sort((a, b) => (a.zaman < b.zaman ? -1 : 1)).reduce((t, x) => enCogu(t + x.miktar, 0n), 0n);
    const miktar = duran === 0n ? y.miktar : enAz(y.miktar, enCogu(toplam(satirlar, y) - duran, 0n));
    return miktar === y.miktar ? y : { ...y, miktar, adet: y.adet * miktar / y.miktar };
  });
}
async function redPlani(db: Db, g: { konum: number; partiler?: ReadonlySet<number>; kilitli?: ReadonlySet<string> } & HavuzPayi, aranan: readonly Yer[], kalanlar: readonly LotReddiSatiri[], dokunulmaz: readonly Yer[]) {
  const tutulan = await tutulanLotlar(db, kalanlar), lot = await g.lot?.();
  const { birakilabilir, cekili, hurda, bekleyenLotlar } = await uygunsuzlukTutanlar(db, g.konum, kalanlar, g.ureten);
  const uygun = (satirlar: readonly KalkanSatir[]) => lotReddindenDus(satirlar.filter((x) => (g.kilitli === undefined || g.kilitli.has(satirAnahtari(x))) && (g.partiler === undefined || (x.partiId !== null && g.partiler.has(x.partiId)))), dokunulmaz);
  const yerler = g.reddedilen === undefined ? aranan : await reddedileniKoru(db, g.konum, g.reddedilen, aranan, uygun([...birakilabilir, ...cekili]));
  const dagit = (satirlar: readonly KalkanSatir[], enCok: bigint, buyut = false) => {
    const kalan = uygun(satirlar);
    return lot === undefined ? lotReddiDagit(yerler, kalan) : sinirliDagit(yerler, kalan, enCok, lot.cikti, buyut);
  };
  // Üst işin payı, açık uygunsuzluğun tuttuğu parça dahil bütün kırmızıdan düşülür: kola yalnız ondan artan kalır.
  const hepsi = [...birakilabilir, ...cekili];
  const enCok = lot === undefined ? 0n : lot.ustun === 0n ? lot.enCok : enAz(lot.enCok, enCogu(lotReddiAdedi(dagit(hepsi, lot.enCok + lot.ustun, true), lot.cikti) - lot.ustun, 0n));
  const plan = dagit([...birakilabilir.filter((x) => x.partiId === null || !(tutulan.has(x.partiId) || bekleyenLotlar.has(x.partiId))), ...cekili], enCok);
  return {
    plan, serbest: plan.map((p) => ({ ...p, alinan: p.alinan.filter((x) => x.pay === undefined) })), acilinca: dagit(hepsi, enCok), kisildi: lot !== undefined && enCok < lot.enCok,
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
  db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number | null; kisiId: number; hataliKaydiId: number; hedef: 'serbest' | 'sartli'; adet: number; donen: readonly PayKalemi[] },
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
  const aciklama = `${sorgular.KARARLA_KALKTI} · emir ${emir.emirNo}`;
  const dokunulmaz = await reddedileninTakilani(db, { ...g, konumId: konum });
  const { ncr, hurda, eksik } = await redKalksin(db, { ...g, konum, kalkanRetler: { emirler, basliklar: null }, ...(kayit.hedefEmirId === undefined ? {} : { payKendi: kayit.hedefEmirId }), ...(donen.length === 0 ? {} : { partiler: new Set(donen.map((d) => d.partiId)) }), aciklama }, yerler,
    () => sorgular.lotReddiKalanlari(db, konum, malzemeler, emirler), dokunulmaz);
  // 5808: parçayla birlikte tutulmamış takılan da aynı retle kırmızıdır: kaldırılmazsa sayım onu alır, kabul edilen parça ürüne kırmızı geçer.
  const takilan = donen.length === 0 ? [] : await takilaninKirmizisi(db, emir.malzemeNo, g);
  const takilani = takilan.length === 0 ? null : await redKalksin(db, { ...g, konum, hedef: 'serbest', kalkanRetler: { emirler, basliklar: null }, aciklama }, takilan, () => sorgular.lotReddiKalanlari(db, konum, [...new Set(takilan.map((y) => y.malzemeId))], emirler), dokunulmaz);
  return { uyari: ncr || takilani?.ncr === true ? LOT_REDDI_NCR : hurda || takilani?.hurda === true ? LOT_REDDI_HURDA : eksik && donen.length > 0 ? LOT_REDDI_BASKA : null, kalkti: !eksik };
}
const yerinde = (y: Yer, x: { malzemeId: number; statuId: number | null }): boolean => x.malzemeId === y.malzemeId && (y.statuler === null || y.statuler.includes(x.statuId));
// Adımın girdisinden, dönen payda bulunmayanların kırmızısı: parçanın kendi payı ne oranda kırmızı döndüyse o oranda.
async function takilaninKirmizisi(db: Db, malzemeNo: number, { donen, ...g }: { uretimEmriId: number; isEmriId: number; adet: number; donen: readonly PayKalemi[] }): Promise<Yer[]> {
  const girdi = async (adet: bigint): Promise<Yer[]> => (await adiminGirdisi(db, malzemeNo, g.uretimEmriId, g.isEmriId, adet, 0n))?.yerler ?? [];
  const tam = BigInt(g.adet) * 1000n, ana = (await girdi(tam)).find((y) => donen.some((d) => d.kalite === 'red' && yerinde(y, d)));
  if (ana === undefined) return [];
  const payi = (l: readonly PayKalemi[]): bigint => topla(l.filter((d) => yerinde(ana, d)).map((d) => d.miktar));
  return (await girdi(tam * payi(donen.filter((d) => d.kalite === 'red')) / payi(donen))).filter((y) => !donen.some((d) => yerinde(y, d)));
}
// Adımın girdileri ve her birinin lot reddiyle kırmızı duranı, parça adediyle.
async function girdininKirmizisi(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number }) {
  const malzemeNo = (await uretimEmriOzeti(db, g.uretimEmriId))?.malzemeNo ?? null;
  const yerler = malzemeNo === null ? [] : (await adiminGirdisi(db, malzemeNo, g.uretimEmriId, g.isEmriId, COK_ADET, 0n))?.yerler.filter((y) => y.miktar > 0n) ?? [], malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  if (malzemeler.length < 2) return null;
  const adetler = async (): Promise<(y: Yer) => bigint> => {
    const emirler = [...new Set([g.uretimEmriId, ...await adimParcasininEmirleri(db, g.uretimEmriId, g.isEmriId), ...(await planlamaUstleri(db, g.uretimEmriId)).map((u) => u.emirId)])];
    const { birakilabilir, cekili } = await uygunsuzlukTutanlar(db, g.konumId, await sorgular.lotReddiKalanlari(db, g.konumId, malzemeler, emirler));
    return (y) => (toplam([...birakilabilir, ...cekili], y) * COK_ADET * 2n + y.miktar * 1000n) / (y.miktar * 2000n);
  };
  const gecenler = async (kayitIdler: readonly number[]) => {
    const l = (await sorgular.ayrilanReddiCikanlari(db, kayitIdler, malzemeler)).filter((c) => c.ayrildi);
    return { ana: yerler.find((y) => l.some((c) => yerinde(y, c))), gecti: (kayitId: number, y: Yer): boolean => l.some((c) => c.kayitId === kayitId && yerinde(y, c)) };
  };
  return { yerler, adetler, gecenler };
}
// 5808: adımdaki takılanın lotuyla kırmızı durup, girdide reddedilmiş duran parçaya yetenden artanı (parça adedi). Artan, kendi lotuna geçerken
// takılanı tutulmamış ayrılanlarındır.
async function takilanArtani(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number }, kayitIdler: readonly number[]) {
  const girdi = kayitIdler.length === 0 ? null : await girdininKirmizisi(db, g), gecen = await girdi?.gecenler(kayitIdler);
  if (girdi === null || gecen?.ana === undefined) return null;
  const { ana, gecti } = gecen, adedi = await girdi.adetler();
  return { yerler: girdi.yerler, tutmadi: (kayitId: number, y: Yer): boolean => gecti(kayitId, ana) && !gecti(kayitId, y), artan: (y: Yer): bigint => enCogu(adedi(y) - adedi(ana), 0n) };
}
// 5826: kırmızı duran parça ayrılırken takılanı da kırmızı duruyorsa serbest satırdan alınmaz: o, işin kabul edilmiş payınındır. Kırmızısı, takılanı
// tutulmamış öteki ayrılanlara da yetmelidir.
export async function takilaniKirmizida(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number }, ana: { malzemeId: number; statuId: number | null }): Promise<(k: { malzemeId: number; statuId: number | null }) => boolean> {
  const girdi = await girdininKirmizisi(db, g), anaYeri = girdi?.yerler.find((y) => yerinde(y, ana));
  if (girdi === null || anaYeri === undefined) return () => false;
  const adedi = await girdi.adetler(), kayitlar = await adimdaAyrilanHatalilar(db, g.isEmriId, true), { gecti } = await girdi.gecenler(kayitlar.map((k) => k.id));
  return (k) => girdi.yerler.some((y) => yerinde(y, k) && adedi(anaYeri) > 0n
    && adedi(y) >= adedi(anaYeri) + topla(kayitlar.filter((x) => gecti(x.id, anaYeri) && !gecti(x.id, y)).map((x) => BigInt(x.adet))));
}
// Birim, küçük parçada yuvarlanmasın diye bin adetten okunur.
const COK_ADET = 1_000_000n;
// Reddine karar verilen ayrılanın takılanından zaten kırmızı duranı: artan önce, daha önce reddedilenlerindir.
export async function ayrilaninTakilani(
  db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number; kayitId: number; adet: number },
): Promise<(p: { malzemeId: number; statuId: number | null; istenen: bigint }) => bigint> {
  const kayitlar = await adimdaAyrilanHatalilar(db, g.isEmriId, true), bu = kayitlar.find((k) => k.id === g.kayitId);
  const onceki = kayitlar.filter((k) => k.id !== g.kayitId && k.redZamani !== null && (bu?.redZamani == null || k.redZamani < bu.redZamani || k.redZamani === bu.redZamani && k.id < g.kayitId));
  const t = await takilanArtani(db, g, [g.kayitId, ...onceki.map((k) => k.id)]);
  return (p) => {
    const y = t?.yerler.find((x) => yerinde(x, p));
    if (t === null || y === undefined || !t.tutmadi(g.kayitId, y)) return 0n;
    const kalan = enCogu(t.artan(y) - topla(onceki.filter((k) => t.tutmadi(k.id, y)).map((k) => BigInt(k.adet))), 0n);
    return p.istenen * enAz(kalan, BigInt(g.adet)) / BigInt(g.adet);
  };
}
// Lot yeniden kabul edilince reddedilen ayrılanın takılanı kırmızı kalır: ilerleyen malzemesi kendi lotundadır, kabulün adedi ona uzanmaz.
async function reddedileninTakilani(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number }): Promise<Yer[]> {
  const redler = (await adimdaAyrilanHatalilar(db, g.isEmriId, true)).filter((k) => k.redZamani !== null), t = await takilanArtani(db, g, redler.map((k) => k.id));
  return (t?.yerler ?? []).flatMap((y) => {
    const adet = enAz(t!.artan(y), topla(redler.filter((k) => t!.tutmadi(k.id, y)).map((k) => BigInt(k.adet))));
    return adet === 0n ? [] : [{ ...y, adet: adet * 1000n, miktar: y.miktar * adet * 1000n / COK_ADET }];
  });
}
