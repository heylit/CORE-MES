// Hurda sayımının ve kalite kararının stoğa yansıması.
import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  adimdakiPay,
  araAdimKokleri,
  bolunmeAilesi,
  emirDurumlari,
  emirlerinIsEmriIdleri,
  parcayiBirakanEmirler,
  parcayiUsttenAlanKollar,
  stogaYansiyanlari,
} from '../../uretim-emirleri/disari.ts';
import {
  type GelenOrani,
  type MirasParca,
  type PlanMirasi,
  type UretimAdimPlani,
  binde,
  bindenMetin,
  birikimliMiktar,
  enAzGeriPayi,
  gelecekHamPayi,
  gelenBirimi,
  girdiSec,
  kalanSarfi,
  kendiHaldenHurda,
  satirBasinaTek,
  stoklanirMi,
} from '../kurallar.ts';
import { cozumKapsaminda, emirOzeti, hesapKapsaminda } from './adim-okumasi.ts';
import { eksiKapandiysaAdetYaz, kapananLotStogunuTasi } from './uretim-lotu.ts';
import * as sorgular from '../sorgular.ts';
import { fazlaGirisleriKaldir } from './donen-fazla.ts';
import {
  type DonenHurdasi,
  azalaninHurdasiniDus,
  donenHurdayiDus,
  donenHurdayiGeriAl,
} from './donen-hurda.ts';
import { kardestenGelebilir } from './kardes-kapanisi.ts';
import { ilerleyinceEksiyiKapat, lotsuzAcik } from './eksi-kapat.ts';
import { geriDonenAyirmayiSinirla } from './verilen.ts';
import { adiminHavuzu, birimi, elleSarfi, elleZinciri, havuzMahsubu } from './elle-payi.ts';
import { elleMahsubu, havuzdaAsan } from './elle-sayimi.ts';
import { bakiyeDegistir, hareket, korumali, siraliKilitle } from './ortak.ts';
import { aileSiniri } from './rezerv-emri.ts';
import { istasyonKonumuBul } from './teslim.ts';
import {
  adimGirdiPayi,
  type AdimBilgisi,
  adimBilgileri,
  adimBilgisi,
  adimPlaniKur,
  adimStatusu,
  adimTasinani,
  dalliTasima,
  emrindekiKarsiligi,
  oncekiSayilan,
} from './adim-plani.ts';
import {
  type GeriYeri,
  bosaCikaniGeriAl,
  mirasFazlasiniKapat,
  netCevrilen,
  otekiSayiminEksisiniGeriAl,
  saglamiTamamla,
  uretimAdiminiYaz,
  zincirinYeri,
} from './adim-yazimi.ts';
import { artanPayiGecir, ayrilaniDevret, ustPayiniGecir } from './emir-kapanisi.ts';
import {
  dusumAdaylari,
  eksikGirdiReddi,
  eksikseKilitliSec,
  eksiyeDus,
  elleEksiyeDus,
  gorunenMiktar,
  hurdaninParcasiOnce,
  kilitliPayYeter,
  ortuluyleTamamla,
  yoldakiniBekle,
} from './girdi-secimi.ts';
import {
  type MirasDuzeltmesi,
  type YazilanKalem,
  adimSayilanlari,
  adimSayisi,
  duzeltilenOp,
  elledenGelecek,
  enAzi,
  kabulYok,
  kardeslerinCektigi,
  mirasKabulu,
  mirastaKabulEdilen,
  oncekindenGelecek,
  parcaninAdimBilgisi,
  reworkYerleri,
  sifirdan,
  tasinanMahsubuOku,
  yuvarlamaDisi,
} from './miras.ts';
import {
  type DalGeriIstegi,
  cikislariGeriAl,
  dalParcalariniGeriAl,
  eksiOnceCikislariGeriAl,
  kalanAyrilan,
  stokHakki,
  rezerveDegistir,
} from './rezerve.ts';
import { azaltmadaDonenler } from './donen-girdi.ts';
import {
  type AzaltmaDonusu,
  type DonenHali,
  type HurdaSayimiYansimasi,
  type HurdaYansimasi,
  type KararBorclari,
  type KararBorcu,
  type SayimKarti,
  type UretimYazimi,
  cikisToplami,
  kararOpu,
  kilitliYeter,
  kolunAdimi,
  sayimKarti,
} from './yazim-tipleri.ts';

// Adıma gelen parçalar: dallı emirde (1348 a) birleştirmede her dalın parçası, öteki adımda taşınan; adımın statüsü yalnız taşınanındır.
// Hurda sayımı ve kalite istasyonunun lot reddi (4823) aynı listeyi okur. gelenOpNo: gelen hâli (statuler[0]) veren operasyon.
export interface AdimaGelenParca { malzemeId: number; miktar: string; bolen?: number; statuler: (number | null)[]; gelenOpNo: number | null; oran?: GelenOrani; tasinan: boolean; miras?: MirasParca }
export async function adimaGelenParcalar(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number, statuId: number | null,
): Promise<{ dalli: boolean; parcalar: AdimaGelenParca[] }> {
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli?.kaynak.tur === 'birlesme') {
    return { dalli: true, parcalar: dalli.gelenler.map((p) => ({ malzemeId: p.malzemeId, miktar: p.miktar, bolen: p.bolen, statuler: p.miras === undefined ? [p.statuId, null] : [p.statuId], gelenOpNo: p.opNo, oran: p.oran, tasinan: true, miras: p.miras })) };
  }
  if (dalli !== null) {
    const p = dalli.gelenler[0], t = dalli.tasinan ?? dalli.ondeki;
    // Taşınanın miktarı adımın adediyledir (oran içinde); oran ayrıca verilirse iki kez uygulanır.
    return { dalli: true, parcalar: t === null ? [] : [{ malzemeId: t.malzemeNo, miktar: t.miktar, bolen: t.bolen, statuler: [p?.statuId ?? null, null, statuId], gelenOpNo: p?.opNo ?? null, ...(p ? { miras: p.miras } : {}), tasinan: dalli.kaynak.tur === 'oncul' }] };
  }
  const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  const oncekiStatuId = oncekiOpNo === null || adimStatusu === null || (await cikti(oncekiOpNo)) !== null
    ? null : await adimStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId });
  return { dalli: false, parcalar: tasinan === null ? [] : [{ malzemeId: tasinan.malzemeNo, miktar: tasinan.miktar, statuler: [oncekiStatuId, null, statuId], gelenOpNo: oncekiOpNo, tasinan: oncekiOpNo !== null }] };
}
// Hatalı parçanın döndüğü adımda (rework'ün ara adımı ya da hatalı adımın tekrarı) parçanın hatalı ayrıldığı adım; sıradan adımda null.
// Ayrılan kolda tekrar adımı hatalı adımın kendi numarasını taşır: kolun parçası o adımdan geçmiştir.
export async function hatalininAdimi(db: Db, isEmriId: number, b: AdimBilgisi): Promise<number | null> {
  if (b.yerineOpNo != null) return b.yerineOpNo;
  const birakanlar = await parcayiBirakanEmirler(db, b.uretimEmriId);
  if (b.zincirDisi) return (await reworkYerleri(db, birakanlar))(isEmriId, b) ?? b.opNo;
  for (const e of birakanlar) {
    const kol = (await parcayiUsttenAlanKollar(db, e, false)).find((k) => k.emirId === b.uretimEmriId);
    const hatali = kol === undefined ? null : await adimBilgisi(db, kol.isEmriId);
    if (hatali !== null) return (await reworkYerleri(db, birakanlar))(kol!.isEmriId, hatali) === b.opNo ? b.opNo : null;
  }
  return null;
}
// Dallı rotada rework'ün ara adımının öncülü yoktur, gelen parçası rotadan okunamaz: oradaki parça, hatalı ayrıldığı adıma gelen parçadır (5112).
export async function reworktekiParcaninAdimi(db: Db, isEmriId: number, bilgi: AdimBilgisi): Promise<AdimBilgisi> {
  if (!bilgi.zincirDisi || bilgi.yerineOpNo != null) return bilgi;
  const birakanlar = await parcayiBirakanEmirler(db, bilgi.uretimEmriId);
  const opNo = (await reworkYerleri(db, birakanlar))(isEmriId, bilgi);
  const idler = (await emirlerinIsEmriIdleri(db, [bilgi.uretimEmriId])).get(bilgi.uretimEmriId) ?? [];
  const adimlar = opNo === null ? [] : [...(await adimBilgileri(db, idler)).values()].filter((b) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  if (!bilgi.emirAdimlari.some((a) => a.onculOpNolari != null)) {
    // Düz rotada tekrar adımından yeniden ayrılan parçanın önünde hatalı adım da görünür; parça o adımdan geçmemiştir (5118). Rework'teyken bölünen
    // partide o adımın yerinde tekrar adımının kopyası durur, numarası onunkidir (5140).
    const i = bilgi.oncekiOpNolari.findIndex((o) => o === opNo || adimlar.some((a) => a.opNo === o));
    return i < 0 ? bilgi : { ...bilgi, oncekiOpNolari: bilgi.oncekiOpNolari.slice(0, i), oncekiMalzemeli: bilgi.oncekiMalzemeli.slice(0, i), oncekiParcali: bilgi.oncekiParcali.slice(0, i) };
  }
  if (adimlar.length > 0 || opNo === null) return adimlar[0] ?? bilgi;
  // 5209: hepsi hurda olan kol kapanınca adımları silinir; hatalı adım parçayı bırakan işte durur.
  const bulunanlar = [...(await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, birakanlar)).values()].flat())).values()].filter((b) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  return birakanlar.flatMap((e) => bulunanlar.filter((b) => b.uretimEmriId === e))[0] ?? bilgi;
}

// 5596: rework'ün ara adımında yeniden hatalı ayrılan parçanın stoktaki karşılığı; adımın kendi planı yoktur, hurdası da bu parçadan düşer.
export async function reworktekiParcaPayi(db: Db, uretimEmriId: number, isEmriId: number, adet: number): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint }[] | null> {
  const bilgi = await adimBilgisi(db, isEmriId), malzemeNo = (await emirOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const hatali = bilgi === null ? null : await reworktekiParcaninAdimi(db, isEmriId, bilgi);
  if (hatali === null || hatali === bilgi || malzemeNo === null) return null;
  const { parcalar } = await adimaGelenParcalar(db, malzemeNo, hatali, uretimEmriId, null);
  return parcalar.map((p) => ({ malzemeId: p.malzemeId, statuId: p.statuler[0] ?? null, miktar: birikimliMiktar(BigInt(adet) * 1000n, 0n, p.miktar, p.bolen, p.oran) }));
}

// Rework'ün ara adımındaki parçaya hatalı adımda giren girdi.
export async function reworktekiGirdiPayi(db: Db, uretimEmriId: number, isEmriId: number, adet: number): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint }[]> {
  const bilgi = await adimBilgisi(db, isEmriId);
  if (bilgi === null || !bilgi.zincirDisi) return [];
  const birakanlar = await parcayiBirakanEmirler(db, uretimEmriId), opNo = (await reworkYerleri(db, birakanlar))(isEmriId, bilgi);
  if (opNo === null) return [];
  for (const emirId of [uretimEmriId, ...birakanlar]) {
    const adimlar = await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? []);
    const adim = [...adimlar].find(([, b]) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
    if (adim !== undefined) return await adimGirdiPayi(db, emirId, adim[0], adet) ?? [];
  }
  return [];
}
// Hatalı parçanın hurdası yazılırken sayımın kendisinin düştüğü malzemeler; adımda takılan öteki girdi bunların dışındadır (5713).
export async function hurdasiDusenler(db: Db, uretimEmriId: number, isEmriId: number): Promise<{ malzemeId: number; statuId: number | null }[]> {
  const bilgi = await adimBilgisi(db, isEmriId), malzemeNo = (await emirOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (bilgi === null || malzemeNo === null) return [];
  const { parcalar } = await adimaGelenParcalar(db, malzemeNo, await reworktekiParcaninAdimi(db, isEmriId, bilgi), uretimEmriId, null);
  return parcalar.map((p) => ({ malzemeId: p.malzemeId, statuId: p.statuler[0] ?? null }));
}

export async function hurdaSayimiYansit(db: Db, g: HurdaSayimiYansimasi): Promise<{ uyari: string | null }> {
  if (binde(g.fark) > 0n) return hurdayiYaz(db, g, null);
  let sonuc: { uyari: string | null } = { uyari: null };
  await geriDonenAyirmayiSinirla(db, g.uretimEmriId, async () => { sonuc = await hurdayiYaz(db, g, null); });
  await artanPayiGecir(db, g);
  await eksiKapandiysaAdetYaz(db, g.uretimEmriId);
  return sonuc;
}
// 5153: bütün parçalar sayıldıktan sonra girilen hurda, parçasını gelen hâlin dışından (sayılmış olandan) düşmüştür (4865). Sağlam azaltılınca o
// parça zaten hurdadır: hurdanın o payı önce yerine döner ('al'), sağlam azalır, pay gelen hâlden yeniden düşer ('yaz'). Sayım kaydı değişmez.
// eksikler: üst işin parçası stokta bulunmadığı için hiç düşülmemiş hurda payı (5019); azaltmada dönen parça kadarı 'yaz'da düşer.
// donenHali: 'al'da yerine konan parçanın bugünkü kararı. yeniden: önceki operasyonun bitişi değişti, hurdanın
// yeri baştan seçilir.
export interface HurdaDuzeltmesi { asama: 'al' | 'yaz'; miktarlar: Map<number, bigint>; eksikler: Map<number, bigint>; partiler: Set<number>; karar?: KararYeri; donenHali?: DonenHali; yeniden?: 'bitti' | 'acildi' | undefined }
// birakan: parçayı bırakan iş, payı ondan geçer. eksi: yalnız açık eksi yazılmış hurda. acilan: ham maddeden düşmüş ve açık eksi yazılmış hurda. enCok: malzeme
// başına yerine konabilecek en çok miktar.
interface KararYeri { birakan: number; eksi: boolean; acilan?: true; enCok?: ReadonlyMap<number, bigint> }
export async function hurdayiYerineKoy(db: Db, g: HurdaYansimasi, azalan: bigint, { karar, azaltmaDonusu }: { karar?: KararYeri; azaltmaDonusu?: AzaltmaDonusu }): Promise<HurdaDuzeltmesi | null> {
  if (g.isEmriId === null) return null;
  const sayilan = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', 0n), adet = sayilan < azalan ? sayilan : azalan;
  const duzeltme: HurdaDuzeltmesi = {
    asama: 'al', miktarlar: new Map(), eksikler: new Map(), partiler: new Set(), ...(karar === undefined ? {} : { karar }), ...(azaltmaDonusu === undefined ? {} : { donenHali: azaltmaDonusu.yerineKonan(adet) }),
  };
  if (adet > 0n) await hurdayiYaz(db, { ...g, fark: bindenMetin(-adet) }, duzeltme);
  return duzeltme.miktarlar.size + duzeltme.eksikler.size === 0 ? null : duzeltme;
}
export async function kararBorclari(db: Db, g: HurdaYansimasi & { isEmriId: number }, d: MirasDuzeltmesi): Promise<KararBorclari> {
  const { butunu, hedef } = await adimSayisi(db, g.uretimEmriId, d);
  const fazla = butunu.saglam + butunu.hurda + d.azalan - hedef;
  if (fazla <= 0n) return { adet: 0n, bekleyen: 0n, borclar: [] };
  const opNo = await duzeltilenOp(db, d);
  const ayrilanlar = await parcayiUsttenAlanKollar(db, g.uretimEmriId, false), kollar = [...new Set(ayrilanlar.map((k) => k.emirId))];
  const sayilanlar = [...await adimSayilanlari(db, [g.uretimEmriId, ...kollar], opNo)].filter(([id, s]) => id !== g.isEmriId && s.saglam + s.hurda > 0n);
  const kokler = new Map((await araAdimKokleri(db, [g.uretimEmriId, ...kollar])).map((k) => [k.isEmriId, k.hataliIsEmriId]));
  const bilgiler = await adimBilgileri(db, sayilanlar.flatMap(([id]) => [id, kokler.get(id) ?? id]));
  const durumlar = await emirDurumlari(db, kollar);
  const acik = (emirId: number): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(emirId) ?? '');
  const borclar: KararBorcu[] = [];
  const adimdan = new Set<number>();
  for (const k of ayrilanlar) if (k.isEmriId === g.isEmriId || adimdan.has(k.adimEmriId)) adimdan.add(k.emirId);
  let bekleyen = 0n;
  for (const kol of adimdan) if (acik(kol)) bekleyen += BigInt(Math.round(await adimdakiPay(db, g.isEmriId, kol) * 1000));
  for (const [isEmriId, s] of sayilanlar) {
    const b = bilgiler.get(isEmriId), hatali = kokler.get(isEmriId), kok = hatali === undefined ? undefined : bilgiler.get(hatali);
    if (b === undefined) continue;
    if (adimdan.has(b.uretimEmriId) && acik(b.uretimEmriId)) bekleyen -= s.saglam + s.hurda;
    const karar = b.zincirDisi && kok !== undefined ? { parcaninAdimi: { uretimEmriId: kok.uretimEmriId, isEmriId: hatali! } } : {};
    borclar.push({ sayim: { ...g, uretimEmriId: b.uretimEmriId, isEmriId, ...karar }, ...s });
  }
  return { adet: d.azalan < fazla ? d.azalan : fazla, bekleyen: bekleyen > 0n ? bekleyen : 0n, borclar };
}
// Dallı rotada kabul edilenin parçası stokta bulunmadığı için düşülmemişse dönen parçadan düşer; katılmış kolun yapılmış parçası işindir.
const kararaDevret = (db: Db, k: { malzemeId: number; statuId: number | null; miktar: bigint; kisiId: number }, kaynakId: number, hedefId: number): Promise<bigint> =>
  (kaynakId === hedefId ? Promise.resolve(k.miktar) : ayrilaniDevret(db, { ...k, kaynakId, hedefId, neden: 'Kararı verilen hatalı parçanın payı', payNedeni: 'karar' }));
export async function kabulunPayiniYaz(
  db: Db, y: UretimYazimi, { sayim, saglam }: KararBorcu, statuId: number | null, enCok: bigint, gelenler: Map<number, bigint>,
): Promise<bigint> {
  const adet = saglam < enCok ? saglam : enCok;
  if (adet <= 0n || sayim.uretimEmriId === y.uretimEmriId || sayim.isEmriId === null) return 0n;
  const adimi = await adimBilgisi(db, sayim.parcaninAdimi?.isEmriId ?? sayim.isEmriId);
  if (adimi === null || adimi.onculOpNolari === null) return 0n;
  const kolunki = await emrindekiKarsiligi(db, sayim.uretimEmriId, adimi);
  const plan = await adimPlaniKur(db, kolunki.uretimEmriId, y.malzemeId, statuId, kolunki, saglam);
  if (plan === null) return 0n;
  const kolYazimi: UretimYazimi = { ...y, uretimEmriId: sayim.uretimEmriId, isEmriId: sayim.isEmriId, ...(sayim.parcaninAdimi === undefined ? {} : { parcaninAdimi: sayim.parcaninAdimi }) };
  const payi = async (k: { malzemeId: number; statuId: number | null; miktar: bigint }, cekilen: bigint): Promise<bigint> => {
    const eksik = k.miktar - cekilen, gelen = gelenler.get(k.malzemeId) ?? 0n;
    const pay = [eksik, gelen, kalanSarfi(k.miktar, { onceki: adet, adet: saglam })].reduce((a, b) => (b < a ? b : a));
    if (pay <= 5n) return 0n;
    const devredilen = await kararaDevret(db, { ...k, miktar: pay, kisiId: y.kisiId }, y.uretimEmriId, sayim.uretimEmriId);
    gelenler.set(k.malzemeId, gelen - devredilen);
    return devredilen;
  };
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const x of plan.sarflar) {
    if (x.tasinan !== true) continue;
    const miktar = await payi(x, cikisToplami((await sorgular.geriAlinmamisSarflar(db, sayim.uretimEmriId, x.malzemeId)).filter((h) => h.statuId === x.statuId)));
    if (miktar > 0n) sarflar.push({ ...x, miktar });
  }
  const c = plan.cevirme;
  const cevrilecek = c?.tasinan !== true ? 0n : await payi({ ...c, statuId: c.kaynakStatuId }, await netCevrilen(db, [sayim.uretimEmriId], c));
  if (sarflar.length === 0 && cevrilecek <= 0n) return 0n;
  await uretimAdiminiYaz(db, kolYazimi, { sarflar, cevirme: cevrilecek > 0n ? { ...c!, miktar: cevrilecek } : null, giris: null });
  if (cevrilecek > 0n) await ayrilaniDevret(db, { malzemeId: c!.malzemeId, statuId: c!.hedefStatuId, miktar: cevrilecek, kaynakId: sayim.uretimEmriId, hedefId: y.uretimEmriId, neden: 'Katılan kolun parçası', payNedeni: 'birles', kisiId: y.kisiId });
  return adet;
}
// Elle verilen boşa çıkınca, onun yerine eksiye yazılmış kararın hurdası ondan sayılır; eksi hâlâ açıksa yeniden hesaplanır.
export async function kararEksisiniKapat(db: Db, { sayim, hurda }: KararBorcu, enCok: bigint, birakan: number): Promise<void> {
  const adet = hurda < enCok ? hurda : enCok;
  if (adet <= 0n || sayim.parcaninAdimi === undefined) return;
  const yerine = await hurdayiYerineKoy(db, sayim, adet, { karar: { birakan, eksi: true } });
  if (yerine !== null) await hurdayiYaz(db, { ...sayim, fark: bindenMetin(adet) }, { ...yerine, asama: 'yaz' });
}
// 5764, 5790: hurdanın yeri, önceki operasyonun daha sayacağı parçaya göre seçilir; bitiş ve bitişin geri alınması bunu değiştirir, hurda yeniden
// yazılır. Bitince: operasyonun çıkışında karşılığı hiç gelmeyecek eksi ham maddeden düşer. Açılınca: ham maddeden düşmüş sonraki hurda, sayılacak
// kadar önceki operasyonun çıkışına geçer; yoksa parça sayılınca ham madde ikinci kez düşerdi. Eksisi de yeniden hesaplanır: elle verilenle
// yapılacak parçanınki kapanmazdı.
export const hurdalariYenidenYaz = (db: Db, g: { uretimEmriId: number; isEmriId: number; kisiId: number }, neden: 'bitti' | 'acildi'): Promise<void> => cozumKapsaminda(db, async () => {
  const bilgi = await adimBilgisi(db, g.isEmriId), urunNo = (await emirOzeti(db, g.uretimEmriId))?.malzemeNo ?? null;
  if (bilgi === null || bilgi.zincirDisi || urunNo === null) return;
  const kollar = (await parcayiUsttenAlanKollar(db, g.uretimEmriId, false)).map((k) => k.emirId), emirler = [...new Set([g.uretimEmriId, ...kollar])];
  const enCok = neden === 'bitti' ? await kapanmayanEksiler(db, emirler, async () => (adimStatusu === null ? null : adimStatusu(db, { malzemeNo: urunNo, opNo: bilgi.opNo, uretimEmriId: g.uretimEmriId }))) : null;
  const hurdalar = new Map((enCok?.hurdalar ?? (await sorgular.ailedenHurdalar(db, emirler, false, true))
    .filter((h) => ![sorgular.KARDESTEN_BEKLENEN, sorgular.REWORK_HURDASI].some((ek) => h.aciklama.includes(ek)))).map((h) => [h.isEmriId, h]));
  if (hurdalar.size === 0) return;
  const kokler = new Map((await araAdimKokleri(db, emirler)).map((k) => [k.isEmriId, k.hataliIsEmriId]));
  const adimlar = await adimBilgileri(db, [...hurdalar.keys(), ...kokler.values()]);
  for (const [isEmriId, { uretimEmriId, konumId }] of hurdalar) {
    const hataliId = kokler.get(isEmriId), adimi = adimlar.get(hataliId ?? isEmriId), istasyonId = await sorgular.konumunIstasyonu(db, konumId);
    if (istasyonId === null || adimi === undefined || (neden === 'acildi' && !adimi.oncekiOpNolari.includes(bilgi.opNo))) continue;
    const sayim: HurdaYansimasi = { uretimEmriId, isEmriId, istasyonId, kisiId: g.kisiId, fark: '0', ...(hataliId === undefined ? {} : { parcaninAdimi: { uretimEmriId: adimi.uretimEmriId, isEmriId: hataliId } }) };
    const adet = await oncekiSayilan(db, uretimEmriId, isEmriId, 'hurda', 0n);
    await geriDonenAyirmayiSinirla(db, uretimEmriId, async () => {
      const yerine = await hurdayiYerineKoy(db, sayim, adet, { karar: { birakan: g.uretimEmriId, ...(enCok === null ? { eksi: false, acilan: true } : { eksi: true, enCok: enCok.miktarlar }) } });
      if (yerine === null) return;
      const donenler = [...yerine.miktarlar.keys()];
      if (enCok !== null) for (const [malzemeId, miktar] of yerine.miktarlar) enCok.miktarlar.set(malzemeId, sifirdan((enCok.miktarlar.get(malzemeId) ?? 0n) - miktar));
      await hurdayiYaz(db, { ...sayim, fark: bindenMetin(adet) }, { ...yerine, asama: 'yaz', yeniden: neden });
      // Hurdası ham maddeden çıkan kol iş yapmaz: yerine dönen ham madde onun adına ayrılı kalmaz.
      if (neden === 'bitti' || uretimEmriId === g.uretimEmriId) return;
      for (const r of await sorgular.rezerveler(db, donenler)) if (r.uretimEmriId === uretimEmriId && r.statuId === null) await rezerveDegistir(db, { ...r, fark: -binde(r.miktar) });
    });
  }
});
// Yolda, başka istasyonda ya da kararda duran parça eksiyi sonra kapatır; yalnız karşılığı hiç olmayan kadarı alınır. Eksisi olmayan iş
// rotayı okumaz: her operasyon bitişinde çağrılır.
async function kapanmayanEksiler(db: Db, emirler: readonly number[], ciktisi: () => Promise<number | null>): Promise<{ hurdalar: { isEmriId: number; uretimEmriId: number; konumId: number }[]; miktarlar: Map<number, bigint> }> {
  const miktarlar = new Map<number, bigint>(), hurdalar: { isEmriId: number; uretimEmriId: number; konumId: number }[] = [];
  const malzemeler = await sorgular.emirlerinEksiMalzemeleri(db, emirler), statuId = malzemeler.length === 0 ? null : await ciktisi();
  for (const x of statuId === null ? [] : await sorgular.isinHalNetleri(db, emirler, malzemeler)) if (x.statuId === statuId && binde(x.net) < 0n) miktarlar.set(x.malzemeId, -binde(x.net));
  for (const malzemeId of miktarlar.keys()) {
    for (const e of await sorgular.emirlerinAcikEksileri(db, { emirler, malzemeId, statuId, teslimId: null })) {
      if (e.cikis?.neden === 'fire' && e.cikis.isEmriId !== null && e.aciklama?.startsWith(sorgular.HURDA_ACIKLAMASI) === true) hurdalar.push({ ...e, isEmriId: e.cikis.isEmriId });
    }
  }
  return { hurdalar, miktarlar };
}
// Düz rotada kabul edilenin eksisi de öyle: açık eksi çıkışı olan kabulün parçası, fazla geri alındıktan sonraki sayımlarla yeniden düşer.
export async function kabulEksisiniKapat(db: Db, y: UretimYazimi, { sayim, saglam }: KararBorcu, enCok: bigint, statuId: number | null): Promise<void> {
  const { uretimEmriId, isEmriId, parcaninAdimi } = sayim;
  if (saglam <= 0n || enCok <= 0n || isEmriId === null || parcaninAdimi === undefined) return;
  const adimi = await adimBilgisi(db, parcaninAdimi.isEmriId);
  if (adimi === null || adimi.onculOpNolari !== null) return;
  // Kolda parça ayrı sayılır (uretimSayimiYansit'taki gibi sıfırdan).
  const onceki = parcaninAdimi.uretimEmriId === uretimEmriId ? await oncekiSayilan(db, uretimEmriId, parcaninAdimi.isEmriId, 'saglam', 0n) : 0n;
  const plan = await adimPlaniKur(db, parcaninAdimi.uretimEmriId, y.malzemeId, statuId, adimi, saglam, onceki);
  const kabul: UretimYazimi = { ...y, uretimEmriId, isEmriId, parcaninAdimi };
  let aile: Awaited<ReturnType<typeof bolunmeAilesi>> | null = null;
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const x of plan?.sarflar ?? []) {
    if (x.tasinan !== true) continue;
    const cikislar = (await sorgular.geriAlinmamisSarflar(db, uretimEmriId, x.malzemeId)).filter((h) => h.isEmriId === isEmriId && h.statuId === x.statuId);
    if ((await suz(cikislar, (h) => eksideMi(db, x.malzemeId, h, async () => aile ??= await bolunmeAilesi(db, uretimEmriId)))).length === 0) continue;
    await cikislariGeriAl(db, kabul, x.malzemeId, cikislar, cikisToplami(cikislar), 'uretime_sarf');
    sarflar.push(x);
  }
  if (sarflar.length === 0) return;
  // Karar verilince kolun tekrar adımı kalkar; elle verilenin zinciri kalite adımından okunur.
  const z = await elleZinciri(db, uretimEmriId, y.malzemeId, uretimEmriId === parcaninAdimi.uretimEmriId ? adimi : (await adimBilgisi(db, isEmriId))!);
  await uretimAdiminiYaz(db, kabul, { ...plan!, sarflar, cevirme: null, giris: null }, z);
}
const eksideMi = async (db: Db, malzemeId: number, h: sorgular.GeriAlinacakCikis, aile: () => ReturnType<typeof bolunmeAilesi>): Promise<boolean> => h.onayliEksi && h.partiId === null
  && await lotsuzAcik(db, malzemeId, { konumId: h.konumId, statuId: h.statuId, kaliteDurumu: 'serbest' }, await aile()) > 0n;
async function suz<T>(l: readonly T[], kosul: (x: T) => Promise<boolean>): Promise<T[]> {
  const kalan: T[] = [];
  for (const x of l) if (await kosul(x)) kalan.push(x);
  return kalan;
}
async function yersizHurdalar(
  db: Db, uretimEmriId: number, isEmriId: number, parcalar: readonly AdimaGelenParca[], sayilan: bigint, dalli: boolean, karar: KararYeri | undefined,
): Promise<Map<number, { cikislar: sorgular.GeriAlinacakCikis[]; eksik: bigint }>> {
  const sonuc = new Map<number, { cikislar: sorgular.GeriAlinacakCikis[]; eksik: bigint }>(), eksi = karar?.eksi, acilan = karar?.acilan === true;
  let aile: Awaited<ReturnType<typeof bolunmeAilesi>> | null = null;
  for (const malzemeId of new Set(parcalar.map((p) => p.malzemeId))) {
    const bunlar = parcalar.filter((p) => p.malzemeId === malzemeId);
    const hepsi = await sorgular.geriAlinmamisHurdaCikislari(db, uretimEmriId, isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI);
    const ekside = (h: sorgular.GeriAlinacakCikis): Promise<boolean> => eksideMi(db, malzemeId, h, async () => aile ??= await bolunmeAilesi(db, uretimEmriId));
    const gelenden = (h: sorgular.GeriAlinacakCikis): boolean => bunlar.some((p) => (p.statuler[0] ?? null) === h.statuId);
    const cikislar = eksi === true ? await suz(hepsi, ekside) : acilan ? await suz(hepsi, async (h) => (gelenden(h) ? ekside(h) : h.statuId === null)) : hepsi.filter((h) => !gelenden(h));
    const gereken = eksi === true || acilan ? 0n : (eksi === false && dalli) || bunlar.every((p) => p.miras !== undefined) ? bunlar.reduce((t, p) => t + birikimliMiktar(sayilan, 0n, p.miktar, p.bolen, p.oran), 0n) : 0n;
    const eksik = gereken - cikisToplami(hepsi);
    if (cikislar.length > 0 || eksik > 0n) sonuc.set(malzemeId, { cikislar, eksik });
  }
  return sonuc;
}
export const donenHurdasi = (
  isEmriId: number, malzemeId: number, konumId: number, statuId: number | null, emirNo: string, opNo: number, g: { uretimEmriId: number; kisiId: number }, hataliAdim: number | null = null,
): DonenHurdasi => ({ malzemeId, uretimEmriId: g.uretimEmriId, isEmriId, kisiId: g.kisiId, konumId, statuId, aciklama: `${sorgular.HURDA_ACIKLAMASI} · emir ${emirNo} · OP ${String(opNo)}`, hataliAdim });
export async function hurdayiYaz(db: Db, g: HurdaYansimasi, duzeltme: HurdaDuzeltmesi | null): Promise<{ uyari: string | null }> {
  const yok = { uyari: null };
  const fark = binde(g.fark);
  if (fark === 0n) return yok;
  // Mamul hurdası üretimden giriş fişinin "Hurda" satırıdır; hareket yazılmasa da fiş değişir.
  await sorgular.emirFisiDegisti(db, g.uretimEmriId, 'uretim_girisi');
  if (g.isEmriId === null) return yok;
  const isEmriId = g.isEmriId;
  const refakat: SayimKarti = duzeltme === null
    ? { ...(await sayimKarti(db, g.uretimEmriId, g.refakatPartisiId, g.kaliteKarariLotu === true, fark > 0n)), ...(g.kartSistemden === true ? { sistemden: true as const } : {}) }
    : { id: null, partiler: [...duzeltme.partiler] };
  const emir = await emirOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return yok;
  const o = await malzemeOzeti(db, emir.malzemeNo);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return yok;
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return yok;
  // Kalite kararında (4694) hurda kalite adımına yazılır ama parça hatalı adımın parçasıdır: girdisi, statüsü ve yeri o adımdan okunur.
  const parca = g.parcaninAdimi;
  const parcaBilgisi = await reworktekiParcaninAdimi(db, parca?.isEmriId ?? g.isEmriId, parca === undefined ? bilgi : await adimBilgisi(db, parca.isEmriId) ?? bilgi);
  const parcaEmri = parca?.uretimEmriId ?? g.uretimEmriId;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: emir.malzemeNo, opNo: parcaBilgisi.opNo, uretimEmriId: parcaEmri });
  // Dallı kolda parça üst emirden gelir (uretimSayimiYansit'teki gibi): kolun aynı adımından okunur.
  const kolunki = parcaEmri === g.uretimEmriId || parcaBilgisi.onculOpNolari === null ? null : await emrindekiKarsiligi(db, g.uretimEmriId, parcaBilgisi);
  const { dalli, parcalar } = await adimaGelenParcalar(db, emir.malzemeNo, kolunki ?? parcaBilgisi, kolunki?.uretimEmriId ?? parcaEmri, statuId);
  const sayilan = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', fark);
  const yersiz = duzeltme?.asama === 'al' ? await yersizHurdalar(db, g.uretimEmriId, isEmriId, parcalar, sayilan, dalli, duzeltme.karar) : null;
  if (yersiz !== null) {
    if (yersiz.size === 0) return yok;
    // Azaltmanın ve yeniden yazmanın bütün satırları baştan, tek sırayla kilitlenir.
    await sorgular.parcaSatirlariniKilitle(db, parcalar.flatMap((p) => [...new Set([...p.statuler, statuId])].map((s) => ({ malzemeId: p.malzemeId, statuId: s }))), null);
  }
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const uyarilar = new Set<string>();
  if (parcalar.length === 0 && !dalli && duzeltme === null) {
    const h = donenHurdasi(isEmriId, emir.malzemeNo, konumId, statuId, emir.emirNo, bilgi.opNo, g, parca?.isEmriId ?? null);
    await korumali(async () => {
      if (fark > 0n) {
        const { uyari } = await donenHurdayiDus(db, h, fark);
        if (uyari !== null) uyarilar.add(uyari);
        return;
      }
      const gelen = await donenHurdayiGeriAl(db, h, -fark);
      if (parca !== undefined) return;
      const { uyari } = await fazlaGirisleriKaldir(db, { malzemeId: emir.malzemeNo!, uretimEmriId: g.uretimEmriId, kisiId: g.kisiId }, gelen);
      if (uyari !== null) uyarilar.add(uyari);
      await azalaninHurdasiniDus(db, h, -fark);
    });
  }
  const donduguAdim = parca === undefined ? await hatalininAdimi(db, isEmriId, bilgi) : null;
  const lotsuzDusen = new Set<number>();
  const onceki = yersiz === null ? sayilan : sayilan + fark;
  const z = dalli ? null : await elleZinciri(db, g.uretimEmriId, emir.malzemeNo, bilgi);
  const havuz = adiminHavuzu(z);
  // 5055: hurdası geri alınan parçalar aynı karttansa hangi dalınki olduğu hâlinden bilinir; tek parçalı kartta en yeni çıkış geri alınır.
  const karisabilir = (malzemeId: number): boolean => duzeltme === null && fark < 0n && parcalar.filter((p) => p.malzemeId === malzemeId).length > 1;
  const dalIstekleri: DalGeriIstegi[] = [];
  let dalYazimi: UretimYazimi | null = null;
  const donenHali = duzeltme === null && fark < 0n && parcalar.length > 0 ? (await azaltmadaDonenler(db, g))?.hali : duzeltme?.donenHali;
  for (const p of parcalar) {
    if (!stoklanirMi((await malzemeOzeti(db, p.malzemeId))?.tur ?? '')) continue;
    const y: UretimYazimi = {
      uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, kisiId: g.kisiId, konumId, malzemeId: p.malzemeId, aciklama: `${sorgular.HURDA_ACIKLAMASI} · emir ${emir.emirNo} · OP ${String(bilgi.opNo)}${donduguAdim === null ? '' : sorgular.REWORK_HURDASI}${kararOpu(parca, parcaBilgisi.opNo)}`,
      kart: refakat, uyarilar, lotsuzDusen, ...(parca === undefined ? {} : { parcaninAdimi: parca }), ...(fark < 0n && donenHali !== undefined ? { donenHali } : {}),
    };
    const tam = birikimliMiktar(fark > 0n ? fark : -fark, onceki, p.miktar, p.bolen, p.oran);
    if (yersiz !== null && duzeltme !== null) {
      const { cikislar, eksik } = yersiz.get(p.malzemeId) ?? { cikislar: [], eksik: 0n };
      const duran = cikisToplami(cikislar);
      const al = enAzi(enAzi(tam, duran), duzeltme.karar?.enCok?.get(p.malzemeId) ?? tam);
      if (eksik > 0n) duzeltme.eksikler.set(p.malzemeId, eksik);
      if (al <= 0n) continue;
      for (const h of cikislar) if (h.partiId !== null) duzeltme.partiler.add(h.partiId);
      await eksiOnceCikislariGeriAl(db, y, p.malzemeId, cikislar, al, 'fire');
      yersiz.set(p.malzemeId, { cikislar: [], eksik });
      duzeltme.miktarlar.set(p.malzemeId, al);
      continue;
    }
    // 4235: doğrusal rotada elle verilen taşınanın hurdası adımın kaynak havuzundan çeker (havuz dışı statüye düşmez; düşseydi bir havuzun
    // çekileni öbürünün sayılanı olurdu). Geri almada da aynı aralığın mahsubu düşülür: mahsup edilen pay için fire çıkışı yazılmamıştır.
    const kayitli = fark > 0n || duzeltme !== null ? [] : await sorgular.geriAlinmamisHurdaCikislari(db, g.uretimEmriId, isEmriId, p.malzemeId, sorgular.HURDA_ACIKLAMASI);
    // Gelen hâli ve elle verileni bitiren fazla hurda yedek hâlden (hammadde, sayılmış parça) çeker: geri almada ilk o döner. Üst işten gelen parçada
    // yedek yalnız hammaddedir.
    const yedekMi = (h: sorgular.GeriAlinacakCikis): boolean => havuz === undefined && (p.miras === undefined || h.statuId === null) && h.statuId !== (p.statuler[0] ?? null);
    const yedek = cikisToplami(kayitli.filter(yedekMi));
    const asan = enAzGeriPayi(tam, cikisToplami(kayitli), birikimliMiktar(onceki, 0n, p.miktar, p.bolen, p.oran));
    const enAz = yedek <= asan ? asan : yedek < tam ? yedek : tam;
    const havuzdan = havuz === undefined ? null : await havuzMahsubu(db, { kisiId: g.kisiId, malzemeId: emir.malzemeNo }, z, p.malzemeId, havuz, tam, fark > 0n ? 'ileri' : 'geri', tam - enAz);
    let miktar = tam - (havuzdan ?? await hurdaElleMahsubu(db, g, { urunNo: emir.malzemeNo, opNo: bilgi.opNo, dalli, p, istenen: tam, onceki, fark }));
    if (miktar < enAz) miktar = enAz;
    const yerineKonan = duzeltme === null ? miktar : duzeltme.miktarlar.get(p.malzemeId) ?? 0n;
    const alinan = yerineKonan + (duzeltme?.karar === undefined ? 0n : duzeltme.eksikler.get(p.malzemeId) ?? 0n);
    if (alinan < miktar) miktar = alinan;
    duzeltme?.miktarlar.delete(p.malzemeId);
    if (karisabilir(p.malzemeId)) {
      dalYazimi = y;
      dalIstekleri.push({ malzemeId: p.malzemeId, statuId: p.statuler[0] ?? null, miktar, gereken: birikimliMiktar(onceki, 0n, p.miktar, p.bolen, p.oran) });
      continue;
    }
    if (miktar > 0n && fark > 0n && donduguAdim !== null && g.fazlasi !== undefined) miktar -= await g.fazlasi(db, y, isEmriId, fark, miktar);
    if (miktar <= 0n) continue;
    // 4865: hurdaya ayrılan parça adıma gelen hâldedir; kendi hâlindeki, sayılmış başka bir parçadır. Kendi hâlinden yalnız gelen hâldeki payı
    // aşan kadar alınır (sayılmış parça sonradan hurda çıkmıştır); kalite kararında o da yalnız ayrılmamış serbest parçadan (elle çevrilmiş).
    // 4866: ilk adıma gelen hâl hammaddedir; payı emrin adıyla yola çıkmış, henüz sayılmamış olanıdır (gelecekHamPayi).
    const gelen = p.statuler[0] ?? null;
    const kendiAyri = statuId !== null && gelen !== statuId;
    const adaylar = havuzdan !== null ? [havuz ?? null] : [...new Set(p.statuler)];
    const kendiHali = havuzdan === null && kendiAyri ? { gelen, kendi: statuId, karar: parca !== undefined } : null;
    if (duzeltme?.karar !== undefined && gelen !== null) {
      // Hiç düşülmemiş hurda yalnız gerçekten dönen parçadan düşer; eksiye yazılmaz.
      const devredilen = await kararaDevret(db, { malzemeId: p.malzemeId, statuId: gelen, miktar, kisiId: g.kisiId }, duzeltme.karar.birakan, g.uretimEmriId);
      const enCok = devredilen > yerineKonan ? devredilen : yerineKonan;
      if (enCok < miktar) miktar = enCok;
      if (miktar <= 0n) continue;
    }
    await korumali(async () => {
      // Yerine konan parça stoktan gerçekten çıkmıştı: üst işte karşılanmış sayılıp kabul edilmez.
      const yerinden = duzeltme !== null && !duzeltme.eksikler.has(p.malzemeId);
      if (fark > 0n) await hurdaHmDus(db, y, miktar, adaylar, p.tasinan, kendiHali, p.miras === undefined || yerinden ? undefined : { ...p.miras, miktar: p.miktar, ...(p.bolen === undefined ? {} : { bolen: p.bolen }), ...(p.oran === undefined ? {} : { oran: p.oran }), oncekiIstenen: await hurdadanOnceIstenen(db, g, p, onceki) }, { gelenOpNo: p.gelenOpNo, birim: gelenBirimi(p.miktar, p.bolen, p.oran), sayilan: onceki + fark, yerine: duzeltme?.karar !== undefined && duzeltme.yeniden === undefined, yeniden: duzeltme?.yeniden });
      else {
        const gereken = await hurdadanOnceIstenen(db, g, p, onceki);
        const yer = p.miras !== undefined ? null : (havuzdan === null ? null : zincirinYeri(z, havuz, gereken)) ?? { malzemeId: p.malzemeId, havuz: gelen, hedef: statuId, aile: await birimi(db, g.uretimEmriId), gereken,
          ...(dalli ? { asan: () => havuzdaAsan(db, g.uretimEmriId, emir.malzemeNo!, { uretimEmriId: g.uretimEmriId, opNo: bilgi.opNo, hurda: onceki }, p.malzemeId, gelen) } : {}) };
        await hurdaHmGeriAl(db, y, isEmriId, miktar, yer, yedekMi);
        if (havuzdan === null && parca === undefined && yer !== null) await bosaCikaniGeriAl(db, y, yer, isEmriId, tam - miktar);
        await kapananLotStogunuTasi(db, g.kisiId, g.uretimEmriId);
      }
    });
  }
  if (dalYazimi !== null) {
    const y = dalYazimi;
    await korumali(async () => {
      await dalParcalariniGeriAl(db, y, dalIstekleri, (malzemeId) => sorgular.geriAlinmamisHurdaCikislari(db, y.uretimEmriId, isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI), 'fire');
      await kapananLotStogunuTasi(db, g.kisiId, g.uretimEmriId);
    });
  }
  if (duzeltme === null && fark < 0n && parca === undefined && parcalar.some((p) => p.miras !== undefined)) {
    const yansiyan = (await stogaYansiyanlari(db, [isEmriId])).get(isEmriId);
    const saglam = yansiyan === undefined ? await oncekiSayilan(db, g.uretimEmriId, isEmriId, 'saglam', 0n) : BigInt(yansiyan) * 1000n;
    // Sağlam sayılmamışsa plan yalnız gelen parçayı bilmek içindir.
    const plan = await adimPlaniKur(db, g.uretimEmriId, emir.malzemeNo, statuId, bilgi, saglam > 0n ? saglam : 1000n);
    const donen = new Map<number, bigint>();
    for (const p of parcalar) donen.set(p.malzemeId, (donen.get(p.malzemeId) ?? 0n) + birikimliMiktar(-fark, onceki, p.miktar, p.bolen, p.oran));
    const y: UretimYazimi = { uretimEmriId: g.uretimEmriId, isEmriId, kisiId: g.kisiId, konumId, malzemeId: emir.malzemeNo, aciklama: `${sorgular.URETIM_SAYIMI}${emir.emirNo} · OP ${String(bilgi.opNo)}`, kart: refakat, uyarilar, lotsuzDusen };
    const d: MirasDuzeltmesi = { opNo: bilgi.opNo, isEmriId, saglam, azalan: -fark };
    if (plan !== null) await korumali(async () => {
      if (saglam > 0n) await saglamiTamamla(db, y, plan, d, donen);
      await mirasFazlasiniKapat(db, y, plan, d);
    });
  }
  for (const kart of lotsuzDusen) await ilerleyinceEksiyiKapat(db, g.kisiId, g.uretimEmriId, kart);
  return { uyari: uyarilar.size === 0 ? null : [...uyarilar].join(' ') };
}

// 4231 (2522 a): hurdaya giden parçanın payı da sağlam sayımdaki gibi elle verilenden mahsup edilir; geri almada aynı aralığın mahsubu düşülür.
async function hurdaElleMahsubu(
  db: Db, g: HurdaYansimasi, x: { urunNo: number; opNo: number; dalli: boolean; p: AdimaGelenParca; istenen: bigint; onceki: bigint; fark: bigint },
): Promise<bigint> {
  const { p, istenen } = x;
  if (x.dalli) {
    if (p.miras !== undefined) return 0n;
    const bu = { uretimEmriId: g.uretimEmriId, opNo: x.opNo, hurda: x.fark > 0n ? x.onceki + x.fark : x.onceki };
    return elleMahsubu(db, g.uretimEmriId, x.urunNo, bu, x.fark > 0n ? 'ileri' : 'geri')(p.malzemeId, p.statuler[0] ?? null, istenen);
  }
  if (g.isEmriId === null || (await elleSarfi(db, g.uretimEmriId, p.malzemeId)).elle <= 0n) return 0n;
  const yansiyan = (await stogaYansiyanlari(db, [g.isEmriId])).get(g.isEmriId);
  const saglam = yansiyan !== undefined ? BigInt(yansiyan) * 1000n : await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n);
  return tasinanMahsubuOku(db, g.uretimEmriId, p.malzemeId, istenen, birikimliMiktar(saglam + x.onceki, 0n, p.miktar, p.bolen, p.oran));
}
// 5019: adımın bu hurdadan önceki sağlam ve hurda sayımlarının istediği gelen parça.
async function hurdadanOnceIstenen(db: Db, g: HurdaYansimasi, p: { miktar: string; bolen?: number; oran?: GelenOrani }, oncekiHurda: bigint): Promise<bigint> {
  const saglam = g.isEmriId === null ? 0n : await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n);
  return birikimliMiktar(saglam + oncekiHurda, 0n, p.miktar, p.bolen, p.oran);
}
async function hurdaHmDus(
  db: Db, y: UretimYazimi, miktar: bigint, statuAdaylari: readonly (number | null)[], tasinan: boolean, kendiHali: { gelen: number | null; kendi: number; karar: boolean } | null,
  miras: PlanMirasi | undefined, hurda: { gelenOpNo: number | null; birim: string; sayilan: bigint; yerine: boolean; yeniden: HurdaDuzeltmesi['yeniden'] },
): Promise<void> {
  let kalan = miktar;
  if (tasinan) await ustPayiniGecir(db, kolunAdimi(y), statuAdaylari.map((statuId) => ({ malzemeId: y.malzemeId, statuId, miktar })));
  const mirasKalemi: YazilanKalem = { miktar, malzemeId: y.malzemeId, statuId: statuAdaylari[0] ?? null, hedefStatuId: kendiHali?.kendi ?? null, ...(miras === undefined ? {} : { miras }) };
  const kendiVar = kendiHali !== null && statuAdaylari.includes(kendiHali.kendi);
  const gelecek = kendiVar && kendiHali.gelen === null ? await sorgular.emrinGelecekHammaddesi(db, { malzemeId: y.malzemeId, konumId: y.konumId, uretimEmriId: y.uretimEmriId }) : null;
  const hamPayi = gelecek === null ? null : gelecekHamPayi(binde(gelecek.yolda), binde(gelecek.eksi));
  // Bölünmüş işte payını aşan hurda kardeşin artanından olabilir: sayılmış parçadan değil, sonuncu parti bitirene kadar lotsuz eksiye yazılır.
  const kardesten = gelecek !== null && !kendiHali!.karar && !hurda.yerine && miras === undefined && await kardestenGelebilir(db, y, hamPayi !== null);
  const ham = kardesten ? null : hamPayi;
  const gelenPayi = !kendiVar ? 0n : kendiHali.gelen === null ? ham ?? miktar : await kalanAyrilan(db, y.malzemeId, kendiHali.gelen, y.uretimEmriId);
  const dus = async (statuId: number | null, istenen: bigint): Promise<void> => {
    if (istenen <= 0n) return;
    const ayrilmamis = kendiHali !== null && statuId === kendiHali.kendi && kendiHali.karar;
    const sec = async () => {
      const h = await stokHakki(db, y.malzemeId, statuId, ayrilmamis ? null : y.uretimEmriId, istenen);
      const hak = h.toplam;
      const satirlar = await yoldakiniBekle(db, y, y.malzemeId, statuId, istenen, await hurdaninParcasiOnce(db, y, y.malzemeId, statuId, await dusumAdaylari(db, y, y.malzemeId, statuId, tasinan, { tekIs: hak < istenen, musteri: h.musteri })));
      return satirBasinaTek(girdiSec(ayrilmamis ? satirlar.flatMap(({ kendi: _kendi, ...x }) => (x.kaliteDurumu === 'serbest' ? [x] : [])) : satirlar, istenen, hak, ayrilmamis || statuId === null ? null : await aileSiniri(db, y.malzemeId, statuId, y.uretimEmriId), h.bizden));
    };
    const secilen = ayrilmamis ? await sec() : await eksikseKilitliSec(db, y, y.malzemeId, statuId, istenen, () => ortuluyleTamamla(db, y, y.malzemeId, statuId, istenen, sec, statuId === (statuAdaylari[0] ?? null) ? mirasKabulu(db, y, mirasKalemi) : kabulYok));
    if (secilen.length > 1) await siraliKilitle(db, ...secilen.map((a) => ({ malzemeId: y.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu })));
    for (const a of secilen) {
      const anahtar = { malzemeId: y.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu };
      await kilitliYeter(db, anahtar, gorunenMiktar(a));
      await kilitliPayYeter(db, y, y.malzemeId, statuId, a);
      await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId: y.malzemeId, miktar: bindenMetin(a.miktar), kisiId: y.kisiId, partiId: a.partiId, partiSecimi: a.partiId === null ? null : 'en_eski',
        kaynakKonumId: a.konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: a.kaliteDurumu, onayliEksi: false, cikisNedeni: 'fire', uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: y.aciklama,
      }));
      await bakiyeDegistir(db, { malzemeId: y.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu, fark: -a.miktar });
      await rezerveDegistir(db, { malzemeId: y.malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: -a.miktar });
      if (a.partiId === null && statuId !== null) y.lotsuzDusen?.add(y.malzemeId);
      kalan -= a.miktar;
    }
  };
  const yuvarlamasiz = (eksik: bigint): Promise<bigint> =>
    hesapKapsaminda(db, () => yuvarlamaDisi(db, y, { malzemeId: y.malzemeId, statuId: statuAdaylari[0] ?? null, hedefStatuId: kendiHali?.kendi ?? null, birim: hurda.birim, tasinan: true }, eksik, { akis: 'hurda', sayilan: hurda.sayilan }));
  let mirasSoruldu = miras === undefined;
  const mirassiz = async (): Promise<void> => {
    if (mirasSoruldu) return;
    mirasSoruldu = true;
    kalan -= await mirastaKabulEdilen(db, y, mirasKalemi, kalan, miktar - kalan);
  };
  let kardeste = 0n;
  // Önceki adımın parçası istasyona gelmemiş olsa da hurda odur; yerine hammadde düşerse parça gelince yarı mamul fazla, hammadde eksik kalır.
  const gelenHal = statuAdaylari[0] ?? null;
  const hamSinirli = gelenHal !== null && statuAdaylari.includes(null);
  // Kararı verilmiş hurda yerine konurken kolu kapanmıştır, ayrılanı okunmaz: parça gelen hâldendir.
  const gelmeyen = !hamSinirli ? 0n : hurda.yerine ? miktar : await kalanAyrilan(db, y.malzemeId, gelenHal, y.uretimEmriId);
  // 5739: parça önceki operasyondan geçmişse yerine hammadde ya da sayılmış parça düşülmez.
  const oncekinden = hamSinirli && hurda.yeniden !== 'bitti' ? await oncekindenGelecek(db, y, miras?.opNo ?? hurda.gelenOpNo) : { gelecek: 0n, sayilacak: 0n };
  const payi = (adet: bigint): bigint => enAzi(miktar, birikimliMiktar(adet, 0n, hurda.birim));
  const beklenen = payi(oncekinden.gelecek);
  let hamdan = 0n;
  for (const [i, statuId] of statuAdaylari.entries()) {
    // Yuvarlamadan doğan eksik sayılmış parçadan alınmaz: sonraki adım o kadar eksik kalırdı.
    if (i > 0 && miras === undefined) kalan = await yuvarlamasiz(kalan);
    // Üst işte elle verilenle yapılmış parçanın payı boştaki hammaddeden çekilmez.
    if (i > 0 && statuId === null) {
      kalan = await yuvarlamasiz(kalan);
      await mirassiz();
      // Kardeşin adedini aşarak çektiği parça bu hurdanındır, o fazlasını geri alınca döner: yerine hammadde düşülmez.
      const adim = kalan > 0n && miras?.tur === 'ust' && mirasKalemi.statuId !== null ? await parcaninAdimBilgisi(db, y) : null;
      if (adim !== null) kardeste = enAzi(kalan, (await hesapKapsaminda(db, () => kardeslerinCektigi(db, y, { malzemeId: y.malzemeId, statuId: mirasKalemi.statuId!, miras: miras! }, adim.yerineOpNo ?? adim.opNo))).asan);
    }
    if (hamSinirli && statuId === null) {
      const once = kalan;
      await dus(null, enAzi(kendiHaldenHurda(miktar, kalan, gelmeyen), sifirdan(kalan - kardeste - beklenen)));
      hamdan = once - kalan;
    } else await dus(statuId, kendiHali !== null && statuId === kendiHali.kendi ? kendiHaldenHurda(miktar - hamdan, sifirdan(kalan - (i > 0 ? payi(oncekinden.sayilacak) : 0n)), gelenPayi) : kalan - kardeste);
  }
  kalan = await yuvarlamasiz(kalan);
  await mirassiz();
  // Ayrılmadan yazılan hurdada elle verilenle yapılacak parça, önceki operasyonun daha sayacağıdır; hepsi sayılmışsa fazlası öteki işlerin payıdır.
  const elleden = await elledenGelecek(db, y, { malzemeId: y.malzemeId, statuId: gelenHal, ...(miras === undefined ? {} : { miras }) }, kalan, miktar - kalan);
  kalan -= elleden > 0n && y.parcaninAdimi === undefined ? enAzi(elleden, payi((await oncekindenGelecek(db, y, miras?.opNo ?? hurda.gelenOpNo)).gelecek)) : elleden;
  if (kardesten && kalan > 0n) {
    await eksiyeDus(db, { ...y, aciklama: y.aciklama + sorgular.KARDESTEN_BEKLENEN }, y.malzemeId, null, kalan, 'fire');
    return;
  }
  // Kart 3340: istasyonda yetmeyen hurda payı eksiye yazılmaz; hurda sayımı yazılmaz. Elle girişte Uyarıyla geç'te (4275 D2c) ve operatör
  // terminalinde "Malzeme istasyonda yok" Uyarır iken (4390, kurulum) eksiye düşer.
  // Yeniden yazılan hurda önceden sayılmıştır, yalnız yeri değişir: geçiş yeniden sorulmaz, ham madde yetmese de bitiş durmaz.
  if (kalan > 0n && hurda.yeniden !== undefined) await eksiyeDus(db, y, y.malzemeId, gelenHal, kalan, 'fire');
  else if (kalan > 0n && !(await elleEksiyeDus(db, y, y.malzemeId, statuAdaylari[0] ?? null, kalan, 'fire', (statuAdaylari[0] ?? null) === null))) {
    // Eksiye düşülemiyorsa kardeşteki parçanın yerine hammadde düşülür. Kararı olmayan hurda sayımı da önceki operasyon sayılmadı diye durmaz.
    await dus(null, enAzi(kalan, kardeste + (y.parcaninAdimi === undefined ? beklenen : 0n)));
    // 4866: hammadde eksiye düşemiyorsa hurda kaybolmaz, sayılmış parçadan gider.
    if (kendiVar && gelecek !== null && ham === null) await dus(kendiHali.kendi, kalan);
    if (kalan > 0n) await eksikGirdiReddi(db, y, y.malzemeId, statuAdaylari[0] ?? null, kalan, (statuAdaylari[0] ?? null) === null);
  }
}
async function hurdaHmGeriAl(db: Db, y: UretimYazimi, isEmriId: number, miktar: bigint, yer: GeriYeri | null, onceMi: (h: sorgular.GeriAlinacakCikis) => boolean): Promise<void> {
  const hepsi = await sorgular.geriAlinmamisHurdaCikislari(db, y.uretimEmriId, isEmriId, y.malzemeId, sorgular.HURDA_ACIKLAMASI);
  // Yedek hâlden düşen, açık eksiden de önce döner: eksi önce kapansa parça sonradan gelince hammadde eksik kalırdı.
  const yedekler = hepsi.filter(onceMi);
  const yedekten = enAzi(miktar, cikisToplami(yedekler));
  if (yedekten > 0n) await cikislariGeriAl(db, y, y.malzemeId, yedekler, yedekten, 'fire');
  if (miktar > yedekten) await eksiOnceCikislariGeriAl(db, y, y.malzemeId, hepsi.filter((h) => !onceMi(h)), miktar - yedekten, 'fire');
  await otekiSayiminEksisiniGeriAl(db, y, yer, miktar - cikisToplami(hepsi));
}
