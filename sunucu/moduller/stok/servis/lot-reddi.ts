import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { adimdaAyrilanHatalilar, bolunmeAilesi, emriStoktanOnceKilitle, kollarVeAltlari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, birikimliMiktar, lotReddiAdedi, lotReddiDagit, lotReddindenDus, stoklanirMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { acikNcrPartileri, adimParcasi } from './dis-akis.ts';
import { kaliteDegistir } from './hareket.ts';
import { korumali, siraliKilitle } from './ortak.ts';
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
// olmuş kısmı (rework kararı reddi kaldırdığından yalnız karar bekleyende). Ayrıldıktan sonraki lot reddi parçaya dokunmaz.
interface AyrilanPay { kayitId: number; hedefEmirId: number; yerler: (Yer & { red: bigint })[] }
async function ayrilanHatalilar(db: Db, malzemeNo: number, g: { uretimEmriId: number; isEmriId: number; konum: number; emirler: readonly number[] }): Promise<AyrilanPay[]> {
  const sayilan = new Map<string, bigint>();
  const sonuc: AyrilanPay[] = [];
  for (const a of await adimdaAyrilanHatalilar(db, g.isEmriId)) {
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
export async function istasyonLotKarari(db: Db, g: IstasyonLotKarari): Promise<string> {
  if (g.karar === 'kabul') return bindenMetin(0n);
  // Sayım ve hatalı parça kararı önce emri kilitler; ret de aynı sırada alır.
  await emriStoktanOnceKilitle(db, g.uretimEmriId);
  const adet = binde(g.adet);
  const [parca, konum, emir] = [await adimParcasi(db, g.uretimEmriId, g.isEmriId, adet), await sorgular.istasyonKonumu(db, g.istasyonId), await uretimEmriOzeti(db, g.uretimEmriId)];
  if (konum === null || emir === null || emir.malzemeNo === null || adet <= 0n) return bindenMetin(0n);
  const malzemeNo = emir.malzemeNo;
  const sayilan = g.isEmriId === null ? { saglam: 0n, hurda: 0n }
    : g.sayilan !== undefined ? { saglam: BigInt(g.sayilan.saglam) * 1000n, hurda: BigInt(g.sayilan.hurda) * 1000n }
    : { saglam: await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n), hurda: await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', 0n) };
  const saglam = sayilan.saglam < adet ? sayilan.saglam : adet;
  const kalan = adet - saglam - sayilan.hurda;
  const girdi = g.isEmriId === null ? null : await adiminGirdisi(db, emir.malzemeNo, g.uretimEmriId, g.isEmriId, kalan > 0n ? kalan : 0n, saglam + sayilan.hurda);
  // Taşınanı olmayan rotada (ve adımsız emirde) girdi ile çıktı aynı karttır; istasyondaki her statüsü aranır.
  const yerler: Yer[] = girdi === null || girdi.yerler.length === 0
    ? (parca === null ? [] : [{ malzemeId: parca.malzemeId, statuler: null, adet, miktar: parca.miktar }])
    : [...(parca === null || saglam === 0n ? [] : [{ malzemeId: parca.malzemeId, statuler: [parca.statuId], adet: saglam, miktar: (await adimParcasi(db, g.uretimEmriId, g.isEmriId, saglam))!.miktar }]), ...girdi.yerler];
  if (yerler.length === 0) return bindenMetin(0n);
  const malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  const emirler = [g.uretimEmriId, ...await adimParcasininEmirleri(db, g.uretimEmriId, g.isEmriId)];
  const aile = await bolunmeAilesi(db, g.uretimEmriId);
  const aciklama = `${sorgular.LOT_REDDI} ${g.lotNo} · emir ${emir.emirNo}`;
  return bindenMetin(await korumali(async () => {
    const adaylar = await sorgular.konumdakiEmirSerbesti(db, konum, malzemeler, emirler, aile);
    await siraliKilitle(db, ...adaylar.flatMap((x) => (['serbest', 'red'] as const).map((kaliteDurumu) => ({ ...x, konumId: konum, kaliteDurumu }))));
    // Miktar kilitten sonra okunur: aynı anda gönderilen ya da sayılan parça redde geçmez.
    const kilitli = new Set(adaylar.map(satirAnahtari));
    const dokunulmaz = g.isEmriId === null ? [] : await lotDisiPay(db, malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler });
    const satirlar = lotReddindenDus(await sorgular.konumdakiEmirSerbesti(db, konum, malzemeler, emirler, aile), dokunulmaz);
    const plan = lotReddiDagit(yerler, satirlar.filter((x) => kilitli.has(satirAnahtari(x))));
    for (const x of plan.flatMap((p) => p.alinan)) {
      await kaliteDegistir(db, g.kisiId, { malzemeId: x.malzemeId, konumId: konum, partiId: x.partiId, statuId: x.statuId, kaynak: 'serbest', hedef: 'red', miktar: x.alinan, uretimEmriId: g.uretimEmriId, aciklama });
    }
    return lotReddiAdedi(plan, saglam > 0n && girdi !== null && girdi.yerler.length > 0 && parca !== null ? 1 : 0);
  }));
}
const satirAnahtari = (x: { malzemeId: number; partiId: number | null; statuId: number | null }): string => [x.malzemeId, x.partiId, x.statuId].join(':');

// 4823: hatalı ayrılan parçanın kabul, şartlı kabul ya da rework kararı o parçanın lot reddinin yerine geçer: parça karar anında red kalitesinden
// kararın kalitesine döner, sayım bugünkü kuralla işler. Yalnız ayrılmadan önce bu emrin lot reddiyle red olmuş ve kalkmamış miktarı kadar; başka nedenle red ve
// açık uygunsuzluğu olan parça red kalır. Döner: uygunsuzluk yüzünden red kalan varsa uyarısı.
export const LOT_REDDI_NCR = 'Parçanın lotunda açık uygunsuzluk (NCR) var; kalite kararına rağmen stokta red kaldı.';
export async function lotReddiniKaldir(
  db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number | null; kisiId: number; hataliKaydiId: number; hedef: 'serbest' | 'sartli' },
): Promise<string | null> {
  const konum = g.istasyonId === null ? null : await sorgular.istasyonKonumu(db, g.istasyonId);
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (konum === null || emir === null || emir.malzemeNo === null) return null;
  const emirler = [g.uretimEmriId, ...await adimParcasininEmirleri(db, g.uretimEmriId, g.isEmriId)];
  const kayit = (await ayrilanHatalilar(db, emir.malzemeNo, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konum, emirler })).find((x) => x.kayitId === g.hataliKaydiId);
  const yerler: Yer[] = (kayit?.yerler ?? []).filter((y) => y.red > 0n).map((y) => ({ ...y, miktar: y.red }));
  if (yerler.length === 0) return null;
  const malzemeler = [...new Set(yerler.map((y) => y.malzemeId))];
  const adaylar = await sorgular.lotReddiKalanlari(db, konum, malzemeler, emirler);
  if (adaylar.length === 0) return null;
  const ncr = await acikNcrPartileri(db, adaylar);
  const serbestKalabilir = adaylar.filter((x) => x.partiId === null || !ncr.has(x.partiId));
  const kilitli = new Set(serbestKalabilir.map(satirAnahtari));
  const tamam = await korumali(async () => {
    await siraliKilitle(db, ...serbestKalabilir.flatMap((x) => (['red', g.hedef] as const).map((kaliteDurumu) => ({ ...x, konumId: konum, kaliteDurumu }))));
    const plan = lotReddiDagit(yerler, (await sorgular.lotReddiKalanlari(db, konum, malzemeler, emirler)).filter((x) => kilitli.has(satirAnahtari(x))));
    for (const x of plan.flatMap((p) => p.alinan)) {
      await kaliteDegistir(db, g.kisiId, {
        malzemeId: x.malzemeId, konumId: konum, partiId: x.partiId, statuId: x.statuId, kaynak: 'red', hedef: g.hedef, miktar: x.alinan, uretimEmriId: g.uretimEmriId,
        aciklama: `${sorgular.LOT_REDDI_KALKTI} · hatalı parça kararı · emir ${emir.emirNo}`,
      });
    }
    return plan.every(({ yer, alinan }) => alinan.reduce((t, x) => t + x.alinan, 0n) >= yer.miktar);
  });
  return !tamam && ncr.size > 0 ? LOT_REDDI_NCR : null;
}
