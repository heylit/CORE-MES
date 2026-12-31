// Adımda sayılanlar, hedefler, devralınan pay ve yuvarlama.
import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  adimKararSayaclari,
  adimdaKatilmisKollar,
  adimdakiAdet,
  adimdakiParcaKollari,
  adimHedefleri as isinAdimHedefleri,
  araAdimKokleri,
  aralikAdetleri,
  bitmisAdimHedefleri,
  bolunmeAileleri,
  hataliKolKararlari,
  bolunmeAilesi,
  emirDurumlari,
  emirlerinIsEmriIdleri,
  emrinBirlesmisKollari,
  hataliGirdileri,
  hurdaKararlari,
  isEmriOzetleri,
  parcayiUsttenAlanKollar,
  stogaYansiyanlari,
  uretimEmriOzeti,
  uretimEmriOzetleri,
} from '../../uretim-emirleri/disari.ts';
import {
  type MirasHali,
  type OncekiHurda,
  type PlanMirasi,
  adetMiktari,
  binde,
  bindenMetin,
  birikimliMiktar,
  bolunmePayi,
  eksilenAdet,
  hurdaDahaCok,
  hurdaliIhtiyac,
  hurdayaGiden,
  hurdayiCevir,
  mirasEksigi,
  mirasEksigiUyarisi,
  mirastanCekilecek,
  tasinanMahsubu,
  tekSeferdekiMiktar,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleSarfi, firesizIhtiyac } from './elle-payi.ts';
import { hesapKapsaminda } from './adim-okumasi.ts';
import { type AdimBilgisi, adimBilgileri, adimBilgisi, adimGirdiPayi, adimStatusu, yuvarlananGirdiler } from './adim-plani.ts';
import { acikRezerveler, aileninStatusuzu, kalanAyrilan, kullanilabilirStatu } from './rezerve.ts';
import { type UretimYazimi, cikisToplami } from './yazim-tipleri.ts';

// 4919: bakiyeden seçilen yetmiyorsa işin istasyondaki lotsuz satırda duran, başka işin eksisi yüzünden bakiyede görünmeyen kendi parçası da
// alınır. Satır hiç olmayabilir: o zaman kilitlenecek bakiye yoktur, eksinin kapanışıyla ortak yer kilidi alınır ve yeniden seçilir (eksi o arada
// kapandıysa parça artık bakiyededir). 5109: görünmeyen parça sağlamdır, işin red ya da karar bekleyen parçasından önce alınır.
// 5106: bölünmüş işin lotsuz parçası bir üyenin adıyla durur; öteki üye payından fazla sayıp onaylı eksi yazsa da satır artıda kalır, açık sıradaki
// haklı işte çıkardı. fazlaninOrttugu: işin payı içinde kalan eksiğinden, ötekilerin fazlasının açtığı kısım. Kapanış ve ayrılanlar bunu okumaz.
// 5174: üst işte elle verilenle yapılmış parça stokta hiç olmamıştır (mirastaKabulEdilen); eksiğin o kadarı öteki üyenin parçasından alınmaz.
export type MirasKabulu = () => Promise<bigint>;
export const kabulYok: MirasKabulu = () => Promise.resolve(0n);
export const mirasKabulu = (db: Db, y: UretimYazimi, k: YazilanKalem): MirasKabulu => async () => (k.miras === undefined || k.statuId === null ? 0n
  : k.miras.tur === 'ust' ? sifirdan(k.miktar - await kalanAyrilan(db, k.malzemeId, k.statuId, y.uretimEmriId))
  : mirasEksigi({ ...await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, k.miras), oncekiIstenen: await mirastanOncekiIstenen(db, y, k.miras, k.miktar) }));

// Doğrusal rotada taşınanın zincir hesabı kurulamazsa (bir hâl iki kez beslenir) mahsup adımın birikimli miktarından gelir.
export async function tasinanMahsubuOku(db: Db, uretimEmriId: number, malzemeId: number, istenen: bigint, oncekiTasinan: bigint): Promise<bigint> {
  const { elle } = await elleSarfi(db, uretimEmriId, malzemeId);
  if (elle <= 0n) return 0n;
  return tasinanMahsubu({ istenen, elle, oncekiTasinan, ihtiyac: (await firesizIhtiyac(db, uretimEmriId)).get(malzemeId) ?? null });
}
// Zincir mirasında öncül adımın bıraktığı ve bu adımın çektiği.
export async function mirasHali(db: Db, y: UretimYazimi, malzemeId: number, statuId: number, hedefStatuId: number | null, miras: PlanMirasi): Promise<MirasHali> {
  return emirlerinMirasi(db, [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)], malzemeId, statuId, hedefStatuId, miras);
}
export async function emirlerinMirasi(db: Db, emirler: readonly number[], malzemeId: number, statuId: number, hedefStatuId: number | null, miras: PlanMirasi): Promise<MirasHali> {
  const akis = (await sorgular.emrinHavuzAkisi(db, emirler, malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) }));
  const sayilan = [...(await adimSayilanlari(db, emirler, miras.opNo)).values()].reduce((x, s) => x + s.saglam, 0n);
  return { beklenen: adetMiktari(sayilan, miras.miktar, miras.bolen), akis, statuId, hedefStatuId };
}
// Adımda bu yazımdan önce sayılanların istediği. Çekilen hurdanın çıkışını ve birleşen kolun çektiğini içerir, istenen de onlarla sayılır; yoksa
// önceki sayımda hiç kabul edilmemiş eksik ikinci kez kabul edilmiş görünür.
async function mirastanOncekiIstenen(db: Db, y: UretimYazimi, miras: PlanMirasi, buYazim: bigint): Promise<bigint> {
  const adim = y.isEmriId == null ? null : await adimBilgisi(db, y.isEmriId);
  if (adim === null) return miras.oncekiIstenen;
  const l = await adimSayilanlari(db, [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)], adim.yerineOpNo ?? adim.opNo);
  const butunu = birikimliMiktar([...l.values()].reduce((t, s) => t + s.saglam + s.hurda, 0n), 0n, miras.miktar, miras.bolen, miras.oran) - buYazim;
  return butunu > miras.oncekiIstenen ? butunu : miras.oncekiIstenen;
}
// 5152: üst işin parçasını kullanan sayımın düzeltmesi. Çekilen ile sayılan aynı işlerden okunur: birleşen kolun, kabul edilen ve rework'ten geçen
// parçanın sayımı da adımındır. azalan: bu düzeltmede geri alınan adet; kalan sağlam satırından okunmaz (sınırlı yansıma).
export interface MirasDuzeltmesi { opNo: number; isEmriId: number | null; saglam: bigint; azalan: bigint }
export const duzeltilenOp = async (db: Db, d: MirasDuzeltmesi): Promise<number> => (d.isEmriId === null ? null : await adimBilgisi(db, d.isEmriId))?.yerineOpNo ?? d.opNo;
export async function kalanSayilan(db: Db, isler: readonly number[], d: MirasDuzeltmesi): Promise<{ saglam: bigint; hurda: bigint }> {
  const l = await adimSayilanlari(db, isler, await duzeltilenOp(db, d));
  if (d.isEmriId !== null) l.set(d.isEmriId, { hurda: l.get(d.isEmriId)?.hurda ?? 0n, saglam: d.saglam });
  return [...l.values()].reduce((t, s) => ({ saglam: t.saglam + s.saglam, hurda: t.hurda + s.hurda }), { saglam: 0n, hurda: 0n });
}
// 5274: üst işte elle verilenle yapılmış parçadan, işe katılmamış kolların kararının kullandığı (düşülmemiş eksiği). O pay işin kalan sayımının
// değildir: iki kez sayılırsa geri alma fazla parça döndürür. kullanilan: geldiği hâl başına. borc: eksiğin onu aşanı, kart başına; yalnız o
// kadarı dönen parçadan karara verilir.
export interface KararKabulleri { kullanilan: ReadonlyMap<number, bigint>; borc: ReadonlyMap<number, bigint> }
export const kararsiz: KararKabulleri = { kullanilan: new Map(), borc: new Map() };
export const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
export const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);
export const kabuldenSonra = (h: MirasHali, { kullanilan }: KararKabulleri): MirasHali => ({ ...h, beklenen: h.beklenen - (kullanilan.get(h.statuId) ?? 0n) });
// Aynı işten bölünmüş öteki partiler, katılmış kollarıyla (birimId); işin kendi kolları girmez.
export async function otekiPartiler(db: Db, uretimEmriId: number): Promise<{ emirId: number; birimId: number }[]> {
  const kendi = new Set([uretimEmriId, ...(await parcayiUsttenAlanKollar(db, uretimEmriId, false)).map((u) => u.emirId)]);
  return (await bolunmeAilesi(db, uretimEmriId)).filter((e) => !kendi.has(e.emirId) && !kendi.has(e.birimId));
}
// miktar: bu yazımın istediği.
export type YazilanKalem = MirasKalemi & { miktar: bigint };
export type MirasKalemi = { malzemeId: number; statuId: number | null; hedefStatuId: number | null; miras?: PlanMirasi };
// İşin adımda (düzeltmeden sonra) sayılanı ve yapacağı adet.
export async function adimSayisi(db: Db, uretimEmriId: number, d: MirasDuzeltmesi): Promise<{ butunu: { saglam: bigint; hurda: bigint }; hedef: bigint }> {
  const butunu = await kalanSayilan(db, [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)], d);
  return { butunu, hedef: await adimHedefi(db, uretimEmriId, await duzeltilenOp(db, d)) };
}
// Kolu açık hatalı parça bu adette yoktur (adimHedefleri); sayısı ve malzemesi kendi kolundadır. Birleşen kolun yaptığı da adetten düşülüdür (5211):
// sayılanı işinkine eklendiğinden adedi de eklenir. Kolun eksik saydığı, işin fazlasını örtmez.
export async function adimHedefi(db: Db, uretimEmriId: number, opNo: number): Promise<bigint> {
  let hedef = 0n;
  for (const h of await adimHedefleri(db, [uretimEmriId], opNo)) hedef += h.adet;
  const kollar = await emrinBirlesmisKollari(db, uretimEmriId);
  if (kollar.length === 0) return hedef;
  // Hurda kararının adımı hatalının ayrıldığı işten okunur: sayılanlar işle birlikte istenir.
  const sayilanlar = await adimSayilanlari(db, [uretimEmriId, ...kollar], opNo);
  const adimlar = await adimBilgileri(db, [...sayilanlar.keys()]);
  for (const kol of kollar) {
    const sayilan = [...sayilanlar].reduce((t, [id, s]) => (adimlar.get(id)?.uretimEmriId === kol ? t + s.saglam + s.hurda : t), 0n);
    const [kendi] = await adimHedefleri(db, [kol], opNo);
    hedef += kendi === undefined ? sayilan : enAzi(sayilan, kendi.adet);
  }
  return hedef;
}
// Emirlerin bu hâlden onaylı eksiyle düştüğü, geri alınan düşülmüş (kapanmış olsa da).
async function eksiyeYazilan(db: Db, emirler: readonly number[], k: MirasKalemi): Promise<bigint> {
  let yazilan = 0n;
  for (const uretimEmriId of emirler) {
    yazilan += k.hedefStatuId === null
      ? cikisToplami((await sorgular.geriAlinmamisSarflar(db, uretimEmriId, k.malzemeId)).filter((h) => h.statuId === k.statuId && h.onayliEksi))
      : binde(await sorgular.emrinEksiCevirmesi(db, { uretimEmriId, malzemeId: k.malzemeId, konumId: null, kaynakStatuId: k.statuId, hedefStatuId: k.hedefStatuId }));
  }
  return yazilan;
}
// gereken: kalan sağlamın çekmiş olması gereken miktar. fazla: düzeltmeden önce işin adedini (hurda dahil) aşan sayının miktarı; yalnız o
// kadarının eksiye yazılmayanı hiç düşülmemiş sayılır. Fazlası olmayan eksik, parçası eski kuralla düşülmemiş sayımdandır: son sayımların çektiği geri verilir (K15).
export async function mirasHesabi(db: Db, y: UretimYazimi, k: MirasKalemi, emirler: readonly number[], d: MirasDuzeltmesi, kabuller: KararKabulleri = kararsiz): Promise<{ gereken: bigint; fazla: bigint }> {
  const miras = k.miras!;
  const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, miras.miktar, miras.bolen, miras.oran);
  const kendi = await kalanSayilan(db, emirler, d);
  const gereken = miras.tur !== 'zincir' || k.statuId === null ? miktari(kendi.saglam)
    : mirastanCekilecek(kabuldenSonra(await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, miras), kabuller), miktari(kendi.saglam));
  const { butunu, hedef } = await adimSayisi(db, y.uretimEmriId, d);
  const fazla = miktari(butunu.saglam + butunu.hurda + d.azalan) - miktari(hedef);
  if (miras.tur !== 'ust') return { gereken, fazla: sifirdan(fazla) };
  // Üst işten gelen parçada aşan, kardeşin parçasından eksiye yazılmış olabilir (duranPay). Geri alınan önce odur: düşülmemiş sayı ondan sonra gelir.
  const yazilan = fazla > 0n ? await eksiyeYazilan(db, emirler, k) : 0n;
  const isin = yazilan > 0n ? enAzi(sifirdan(fazla - yazilan), sifirdan(miktari(d.azalan) - yazilan)) : sifirdan(fazla);
  const ailenin = await elleyiAsan(db, y, k, d, miktari);
  if (isin <= ailenin || (await elleVerilen(db, y, k)) <= 0n) return { gereken, fazla: isin > ailenin ? isin : ailenin };
  // Elle verileni kardeş kullanmış, eksiyi o yazmış olabilir: bu hâlde açık eksi durdukça geri alınan parça önce onu kapatır.
  const kapanan = enAzi(await acikEksi(db, y, k), miktari(d.azalan) - ailenin);
  return { gereken, fazla: enAzi(isin, miktari(d.azalan) - kapanan) };
}
const elleVerilen = async (db: Db, y: UretimYazimi, k: MirasKalemi): Promise<bigint> =>
  binde((await sorgular.emrinStatusuzSarfi(db, (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId), k.malzemeId)).elle);
// Hâlin başka işe ayrılı olmayan toplamı eksiyse, bu işin partilerinin eksiye yazdığı kadarı: başka işin eksisi bu işin parçasıyla kapanmaz.
async function acikEksi(db: Db, y: UretimYazimi, k: MirasKalemi): Promise<bigint> {
  if (k.statuId === null) return 0n;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const baskasinin = [...await acikRezerveler(db, k.malzemeId, k.statuId)].reduce((t, [emir, m]) => (aile.includes(emir) ? t : t + m), 0n);
  const ailenin = (await sorgular.emirlerinAcikEksileri(db, { emirler: aile, malzemeId: k.malzemeId, statuId: k.statuId, teslimId: null })).reduce((t, e) => t + binde(e.miktar), 0n);
  return enAzi(sifirdan(baskasinin - binde(await sorgular.statuToplami(db, k.malzemeId, k.statuId))), ailenin);
}
// Elle malzemesi olan işte bütün partilerin düşülmemiş sayısının elle verileni aşanı: hiçbir malzemenin karşılamadığı, geri de gelmeyecek olan.
async function elleyiAsan(db: Db, y: UretimYazimi, k: MirasKalemi, d: MirasDuzeltmesi, miktari: (adet: bigint) => bigint): Promise<bigint> {
  if (k.statuId === null) return 0n;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const elle = binde((await sorgular.emrinStatusuzSarfi(db, aile, k.malzemeId)).elle);
  return elle <= 0n ? 0n : sifirdan(await dusulmemisPay(db, aile, { malzemeId: k.malzemeId, statuId: k.statuId, miras: k.miras! }, await duzeltilenOp(db, d), -miktari(d.azalan)) - elle);
}
// 5019: bölünen işe üst emirden gelen parça stokta eksikse sayım durmaz, eksiye de yazılmaz: bölmeden önce eski kuralla sayılmış iş o parçayı hiç
// bırakmamış olabilir ve canlıda yürüyen iş durmamalıdır. Döner: kabul edilen eksik. Eksik elle verilenle açıklanıyorsa (elle verilen kadar
// parça o adımda çevrilmez) uyarı da yoktur. yazilan: bu sayımın düştüğü; hareketleri okunan akışın içindedir.
export async function mirastaKabulEdilen(
  db: Db, y: UretimYazimi, k: YazilanKalem, eksik: bigint, yazilan: bigint,
): Promise<bigint> {
  if (k.miras === undefined || eksik <= 0n) return 0n;
  if (k.miras.tur === 'zincir') {
    if (k.statuId === null) return 0n;
    const kabul = mirasEksigi({ ...await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, k.miras), oncekiIstenen: await mirastanOncekiIstenen(db, y, k.miras, k.miktar) + yazilan });
    return kabul < eksik ? kabul : eksik;
  }
  const duran = await hesapKapsaminda(db, () => duranPay(db, y, { ...k, miras: k.miras! }, eksik));
  const kabul = eksik - duran - await kararinBekledigi(db, y, k.miras, k.malzemeId, k.statuId, yazilan + duran);
  if (kabul <= 0n) return 0n;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const kart = await malzemeOzeti(db, k.malzemeId);
  if (binde((await sorgular.emrinStatusuzSarfi(db, aile, k.malzemeId)).elle) < kabul) {
    y.uyarilar?.add(mirasEksigiUyarisi(k.miras.opNo, bindenMetin(kabul), kart?.birim ?? null, kart?.kod ?? null));
  }
  return kabul;
}
// 5739: hatalı parça, önceki operasyonu daha sayılmamışken ayrılmış olabilir. toplam: o operasyondan geçmiş olacak adet (açıksa hedefi, bittiyse
// sağlamı); sayilacak: açık operasyonda daha sayılmamış olan.
async function oncekiAdimdaki(db: Db, emir: number, opNo: number): Promise<{ toplam: bigint; sayilacak: bigint; hedefler: ReadonlyMap<number, number> }> {
  const hedefler = await isinAdimHedefleri(db, [emir]), bitenler = await bitmisAdimHedefleri(db, [emir]), sayilanlar = await adimSayilanlari(db, [emir], opNo);
  let toplam = 0n, sayilacak = 0n;
  for (const [id, b] of await adimBilgileri(db, [...hedefler.keys()])) {
    if (b.opNo !== opNo) continue;
    const s = sayilanlar.get(id) ?? { saglam: 0n, hurda: 0n }, hedef = BigInt(hedefler.get(id) ?? 0) * 1000n;
    toplam += bitenler.has(id) ? s.saglam : hedef;
    if (!bitenler.has(id)) sayilacak += sifirdan(hedef - s.saglam - s.hurda);
  }
  return { toplam, sayilacak, hedefler };
}
// Kararın kabul edilmeyip eksiye yazılan payı: sayılacak adet kadarı, operasyon sayılınca kapanır (5732), ve ailedeki öteki kararların açık eksisi.
// İkisi birlikte stoktan gelecek olanı aşmaz: aşan, elle verilenle yapılan parçadır, eksisi kapanmazdı.
async function kararinBekledigi(db: Db, y: UretimYazimi, miras: PlanMirasi, malzemeId: number, statuId: number | null, yazilan: bigint): Promise<bigint> {
  if (y.parcaninAdimi === undefined) return 0n;
  const { sayilacak } = await oncekiAdimdaki(db, y.parcaninAdimi.uretimEmriId, miras.opNo);
  const pay = (sayilacak <= 0n ? 0n : birikimliMiktar(sayilacak, 0n, miras.miktar, miras.bolen, miras.oran))
    + (statuId === null ? 0n : (await kararlarinEksisi(db, y.uretimEmriId, malzemeId, statuId)).oteki);
  const stoktan = pay <= 0n ? null : await stoktanGelecek(db, { kol: y.uretimEmriId, parti: y.parcaninAdimi.uretimEmriId, yazilan }, malzemeId, statuId);
  return stoktan === null ? pay : enAzi(pay, stoktan);
}
// Ailede ayrılan parçalara verilen kararların bu hâlde açık eksisi: işin kendi ayırdıklarının dışındakiler (oteki). kendiKollari: işin ayırdıkları.
export async function kararlarinEksisi(db: Db, emir: number, malzemeId: number, statuId: number): Promise<{ oteki: bigint; kendiKollari: number[] }> {
  const ayrilanlar = (await bolunmeAileleri(db, [emir], true)).filter((x) => x.ayrildigiEmirId != null);
  const kararli = new Set((await hataliKolKararlari(db, ayrilanlar.map((x) => x.id))).map((k) => k.kolId));
  const kendi = ayrilanlar.filter((x) => x.id === emir || x.ayrildigiEmirId === emir).map((x) => x.id);
  const otekiler = [...kararli].filter((id) => !kendi.includes(id));
  const eksiler = otekiler.length === 0 ? [] : await sorgular.emirlerinAcikEksileri(db, { emirler: otekiler, malzemeId, statuId, teslimId: null });
  return { oteki: eksiler.reduce((t, e) => t + binde(e.miktar), 0n), kendiKollari: kendi };
}
// 5739: malzemesinin bir kısmı elle verilmiş işte parçanın bu hâline stoktan girecek olanın kullanılmamışı; elle verilenle yapılacak parça stoğa hiç
// girmez, ona eksi yazılsa kapanmazdı. parti: parçayı ayıran iş. Elle verilen yoksa ya da ihtiyaç bilinmiyorsa null.
export async function stoktanGelecek(db: Db, y: { kol: number; parti: number; yazilan?: bigint }, malzemeId: number, statuId: number | null): Promise<bigint | null> {
  if (statuId === null) return null;
  const emir = y.parti, isler = await ihtiyaciOrtakIsler(db, emir, malzemeId);
  if (isler === null) return null;
  const { elle } = await elleSarfi(db, isler.sahip, malzemeId);
  if (elle <= 0n) return null;
  const cekilenler = new Map<number, bigint>();
  for (const id of isler.hepsi) cekilenler.set(id, (await sorgular.emrinHavuzAkisi(db, [id], malzemeId)).reduce((t, a) => (a.kaynakStatuId === statuId ? t + binde(a.miktar) : t), 0n));
  // Kararın bu yazımda alacağı duran parçanın hareketi daha yoktur.
  cekilenler.set(y.kol, enCok(cekilenler.get(y.kol) ?? 0n, y.yazilan ?? 0n));
  const cekilen = [...cekilenler.values()].reduce((t, x) => t + x, 0n);
  const kalan = sifirdan(sifirdan(isler.ihtiyac - elle) - cekilen);
  // Bölünen işin stoğu bölmede ona ayrılmıştır: bölüm kendi ayrılanı kadar bekler. İhtiyacın sahibi ve ayrılanı kaldırılmış bölüm, ötekilere
  // ayrılandan kalanı bekler; bölümünki 0 sayılsaydı parça elle verilenden sanılır, önceki operasyon sayılınca serbest kalırdı.
  const ayrilan = async (id: number): Promise<bigint> => (await sorgular.emrinRezerveToplamlari(db, id)).reduce((t, x) => (x.malzemeId === malzemeId ? t + binde(x.miktar) : t), 0n);
  // Karara giden ayrılmış parça işin ayrılanından düşmeyebilir (akış kapalı): iş ayrılanından en çok, kendisinin ve ayırdıklarının daha çekmediği kadarını bekler.
  const ozetler = await uretimEmriOzetleri(db, isler.hepsi), birimler = new Map((await bolunmeAilesi(db, emir)).map((a) => [a.emirId, a]));
  const adedi = (l: readonly number[]): bigint => l.reduce((t, id) => (birimler.get(id)?.birimId === id && birimler.get(id)?.iptalUstId === null ? t + BigInt(ozetler.get(id)?.adet ?? 0) : t), 0n);
  const toplam = adedi(isler.hepsi);
  const bekledigi = async (id: number): Promise<bigint> => {
    const a = await ayrilan(id), onun = isler.hepsi.filter((x) => x === id || isler.ayiran.get(x) === id);
    if (a <= 0n || toplam <= 0n) return a;
    return enAzi(a, sifirdan(isler.ihtiyac * adedi(onun) / toplam - onun.reduce((t, x) => t + cekilenler.get(x)!, 0n)));
  };
  const kendi = emir === isler.sahip ? 0n : await ayrilan(emir);
  if (kendi > 0n) return enAzi(kalan, kendi);
  let otekiler = 0n;
  for (const id of isler.hepsi) if (id !== emir && id !== y.kol) otekiler += await bekledigi(id);
  return sifirdan(kalan - otekiler);
}
// Malzemeyi geçtikten sonra bölünen iş ve ayrılan parça ihtiyaç taşımaz: ihtiyaç da elle verilen de bölündüğü iştedir, hâle gireni birlikte kullanırlar.
async function ihtiyaciOrtakIsler(db: Db, emirId: number, malzemeId: number): Promise<{ sahip: number; ihtiyac: bigint; hepsi: number[]; ayiran: ReadonlyMap<number, number | null> } | null> {
  const aile = new Map((await bolunmeAileleri(db, [emirId], true)).map((x) => [x.id, { ustId: x.ustId, ayrildigiEmirId: x.ayrildigiEmirId }]));
  if (aile.size === 0) aile.set(emirId, { ustId: null, ayrildigiEmirId: null });
  const ihtiyaci = async (id: number): Promise<bigint | undefined> => (await firesizIhtiyac(db, id)).get(malzemeId);
  const sahibi = async (id: number): Promise<number | null> => {
    for (let x: number | null = id; x !== null && aile.has(x); x = aile.get(x)!.ustId) if (await ihtiyaci(x) !== undefined) return x;
    return null;
  };
  const sahip = await sahibi(emirId), hepsi: number[] = [];
  if (sahip === null) return null;
  for (const id of aile.keys()) if (await sahibi(id) === sahip) hepsi.push(id);
  return { sahip, ihtiyac: (await ihtiyaci(sahip))!, hepsi, ayiran: new Map([...aile].map(([id, x]) => [id, x.ayrildigiEmirId])) };
}
// Mirası olmayan (düz rota) kararın eksiğinden elle verilenle karşılanan.
export async function elledenGelecek(db: Db, y: UretimYazimi, k: { malzemeId: number; statuId: number | null; miras?: unknown }, eksik: bigint, yazilan: bigint): Promise<bigint> {
  const parti = y.parcaninAdimi?.uretimEmriId ?? (y.aciklama.startsWith(sorgular.HURDA_ACIKLAMASI) ? y.uretimEmriId : undefined);
  const stoktan = parti === undefined || k.miras !== undefined || eksik <= 0n ? null : await stoktanGelecek(db, { kol: y.uretimEmriId, parti, yazilan }, k.malzemeId, k.statuId);
  return stoktan === null ? 0n : sifirdan(eksik - stoktan);
}
// Kararla hurda olan parça önceki operasyondan geçmiştir: o operasyondan (opNo; dallı rotada parçanın geldiği dalın sonu), parçanın ayrıldığı adıma gerekmeyen adet. Kalanı hammaddeden düşebilir.
// sayilacak: bunun o operasyonda daha sayılmamış olanı. Hepsi sayılmışsa parça ancak elle çevrildiği hâldedir.
export async function oncekindenGelecek(db: Db, y: UretimYazimi, opNo: number | null): Promise<{ gelecek: bigint; sayilacak: bigint }> {
  const yok = { gelecek: 0n, sayilacak: 0n };
  const parca = y.parcaninAdimi;
  if (opNo === null) return yok;
  if (parca === undefined) {
    const { sayilacak } = await oncekiAdimdaki(db, y.uretimEmriId, opNo);
    return { gelecek: sayilacak, sayilacak };
  }
  const { toplam, sayilacak, hedefler } = await oncekiAdimdaki(db, parca.uretimEmriId, opNo);
  const gelecek = sifirdan(toplam - BigInt(hedefler.get(parca.isEmriId) ?? 0) * 1000n);
  return { gelecek, sayilacak: enAzi(gelecek, sayilacak) };
}
// Eksiğin, gerçekten var olan bir parçanın karşıladığı kadarı kabul edilmez, istasyonda eksiye yazılır; parça gelince ya da kardeş onu bırakınca
// kapanır. 5298: önce işe ayrılı olup istasyona daha gelmemiş olandır (yolda ya da başka yerde duran). Kabul edilseydi teslim alındığında bitmiş
// işin üstünde kalırdı. 5300: sonra kardeşlerin kalan sayımına gerekmeyen ayrılanı, kendi adetlerini aşarak çektikleri (o parça bu işindir, fazla
// geri alınınca döner) ve bu işin adımdaki adedini aşan sayısı. Eski kodla sayılmış iş en çok kendi adedi kadar parçayı bırakmamıştır; aşanın
// parçası kardeşinindir; elle verilenin karşıladığı fazla stoktan düşmez (5106). Ailenin hiç parçası yoksa eksiyi kapatacak bir şey de yoktur. Hatalıya verilen kararın adımı, parçanın ayrıldığı adımdır.
async function duranPay(db: Db, y: UretimYazimi, k: YazilanKalem & { miras: PlanMirasi }, eksik: bigint): Promise<bigint> {
  if (k.statuId === null) return 0n;
  const yer = { malzemeId: k.malzemeId, statuId: k.statuId };
  const kendi = enAzi(await kalanAyrilan(db, k.malzemeId, k.statuId, y.uretimEmriId), await kullanilabilirStatu(db, k.malzemeId, k.statuId, y.uretimEmriId, eksik));
  const adim = await parcaninAdimBilgisi(db, y);
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId), kardesler = aile.filter((e) => e !== y.uretimEmriId);
  if (adim === null || kendi >= eksik || kardesler.length === 0) return enAzi(sifirdan(kendi), eksik);
  const ayrilanlar = await acikRezerveler(db, k.malzemeId, k.statuId), opNo = adim.yerineOpNo ?? adim.opNo;
  let bosta = sifirdan(kendi);
  for (const a of await adimdaKalanlar(db, kardesler, opNo, yer, ayrilanlar)) bosta += artanAyrilan(a, ayrilanlar);
  const baskasinin = [...ayrilanlar].reduce((t, [emir, m]) => (aile.includes(emir) ? t : t + m), 0n);
  const duran = sifirdan(binde(await sorgular.statuToplami(db, k.malzemeId, k.statuId)) - baskasinin);
  const { cekilen, asan } = await kardeslerinCektigi(db, y, { ...yer, miras: k.miras }, opNo);
  let olan = enAzi(bosta, duran), fazlasi = duran + cekilen > 0n ? await adediAsanPay(db, y, k.miras, opNo) : 0n;
  const elle = asan + fazlasi > 0n ? binde((await sorgular.emrinStatusuzSarfi(db, aile, k.malzemeId)).elle) : 0n;
  // Eksik önce elle verilenin kullanılmamışından karşılanır.
  const acik = elle > 0n ? sifirdan(eksik - olan - sifirdan(elle - await dusulmemisPay(db, aile, { ...yer, miras: k.miras }, opNo, eksik))) : eksik;
  olan += enAzi(asan, acik);
  if (elle > 0n) fazlasi = enAzi(sifirdan(fazlasi - elle), sifirdan(acik - asan));
  const pay = olan + fazlasi;
  // Binde beşe kadar fark yuvarlamadır.
  return pay > 0n && eksik - pay <= 5n ? eksik : enAzi(pay, eksik);
}
export const parcaninAdimBilgisi = async (db: Db, y: UretimYazimi) => {
  const id = y.parcaninAdimi?.isEmriId ?? y.isEmriId;
  return id == null ? null : adimBilgisi(db, id);
};
// İşlerin bu adımda daha sayacağı parçanın miktarı (gereken) ve bu hâle kendi soktuğundan ne kendisinin ne hatalısının kolunun kullandığı ya da
// elinde tuttuğu (kendi). Bu hâli kendi adımında yapan işin gerekeni onu aşmaz: önceki adımı bitmemiş işin parçası henüz yoktur, eksik değildir. Kapalı işin ve biten adımın gerekeni sıfırdır.
interface AdimdaKalan { emirId: number; gereken: bigint; kendi: bigint }
export async function adimdaKalanlar(
  db: Db, emirler: readonly number[], opNo: number, k: { malzemeId: number; statuId: number | null }, ayrilanlar: ReadonlyMap<number, bigint>,
): Promise<AdimdaKalan[]> {
  const hedefler = await adimHedefleri(db, emirler, opNo);
  const sayilan = await adimSayilanlari(db, emirler, opNo);
  const adimlar = await isEmriOzetleri(db, hedefler.map((h) => h.isEmriId));
  const durumlar = await emirDurumlari(db, emirler);
  const kalanlar: AdimdaKalan[] = [];
  for (const h of hedefler) {
    const s = sayilan.get(h.isEmriId), bitti = adimlar.get(h.isEmriId)?.durum === 'tamam' || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(h.uretimEmriId) ?? '');
    const adet = bitti ? 0n : h.adet - (s?.saglam ?? 0n) - (s?.hurda ?? 0n);
    const pay = adet <= 0n ? [] : await adimGirdiPayi(db, h.uretimEmriId, h.isEmriId, Number(adet) / 1000) ?? [];
    const gereken = pay.filter((x) => x.malzemeId === k.malzemeId && x.statuId === k.statuId).reduce((t, x) => t + x.miktar, 0n);
    const kollar = [...new Set((await parcayiUsttenAlanKollar(db, h.uretimEmriId, false)).map((x) => x.emirId))];
    const akis = await sorgular.emrinHavuzAkisi(db, [h.uretimEmriId, ...kollar], k.malzemeId);
    const giren = akis.reduce((t, a) => (a.hedefStatuId === k.statuId && a.kaynakStatuId !== k.statuId ? t + binde(a.miktar) : t), 0n);
    const kullanilan = akis.reduce((t, a) => (a.kaynakStatuId === k.statuId && a.hedefStatuId !== k.statuId ? t + binde(a.miktar) : t), 0n);
    const kendi = sifirdan(giren - kullanilan - kollar.reduce((t, id) => t + (ayrilanlar.get(id) ?? 0n), 0n));
    const kendiYapar = gereken > kendi && await halinAdimiVarMi(db, h.uretimEmriId, k.statuId);
    kalanlar.push({ emirId: h.uretimEmriId, gereken: kendiYapar ? kendi : gereken, kendi });
  }
  return kalanlar;
}
// İşin ayrılanından, sayacağına ve kendi soktuğuna gerekmeyen.
export const artanAyrilan = (a: AdimdaKalan, ayrilanlar: ReadonlyMap<number, bigint>): bigint =>
  sifirdan((ayrilanlar.get(a.emirId) ?? 0n) - (a.kendi > a.gereken ? a.kendi : a.gereken));
// Parçayı bu hâle getiren adım bu işte mi: önceki adımdan sonra bölünen partinin ve hatalının kolunun parçası üst işte yapılmıştır.
async function halinAdimiVarMi(db: Db, uretimEmriId: number, statuId: number | null): Promise<boolean> {
  const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null || adimStatusu === null) return false;
  for (const b of (await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? [])).values()) {
    if (!b.zincirDisi && await adimStatusu(db, { malzemeNo, opNo: b.opNo, uretimEmriId }) === statuId) return true;
  }
  return false;
}
// Öteki partilerin bu hâlden çektiği ve onun kendi adetlerini aşanı.
export async function kardeslerinCektigi(db: Db, y: UretimYazimi, k: { malzemeId: number; statuId: number; miras: PlanMirasi }, opNo: number): Promise<{ cekilen: bigint; asan: bigint }> {
  const partiler = new Map<number, bigint>();
  for (const e of await otekiPartiler(db, y.uretimEmriId)) partiler.set(e.birimId, (partiler.get(e.birimId) ?? 0n) + binde(await sorgular.emrinStatudenIlerlettigi(db, e.emirId, k.malzemeId, k.statuId)));
  const aile = new Set((await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId));
  // Yalnız hatalıya verilen kararda: sayımda elle verilenin kullanılmamışı eksiği zaten karşılar (5106).
  const elle = y.parcaninAdimi === undefined ? 0n : binde((await sorgular.emrinStatusuzSarfi(db, [...aile], k.malzemeId)).elle);
  let cekilen = 0n, asan = 0n, sayilanAsan = 0n;
  for (const [parti, m] of partiler) {
    if (m <= 0n || (await adimHedefleri(db, [parti], opNo)).length === 0) continue;
    const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, k.miras.miktar, k.miras.bolen, k.miras.oran);
    const payi = miktari(await adimHedefi(db, parti, opNo));
    cekilen += m;
    asan += sifirdan(m - payi);
    if (elle > 0n) sayilanAsan += sifirdan(miktari([...(await adimSayilanlari(db, [parti, ...await emrinBirlesmisKollari(db, parti)], opNo)).values()].reduce((t, s) => t + s.saglam + s.hurda, 0n)) - payi);
  }
  // Kardeşin payı elle verilenle dolmuş olabilir: çektiği adedini aşmasa da fazla saydığı bu işindir.
  if (elle > 0n) asan = enAzi(sayilanAsan, asan + elle);
  if (asan <= 0n) return { cekilen, asan };
  // Bu hâlde açık duran net eksi, aşanın daha önce karşılık gösterildiği kadardır: aynı fazla iki eksiğe sayılmaz. Yoldaki parça toplamdadır.
  const baskasinin = [...await acikRezerveler(db, k.malzemeId, k.statuId)].reduce((t, [emir, m]) => (aile.has(emir) ? t : t + m), 0n);
  return { cekilen, asan: sifirdan(asan - sifirdan(baskasinin - binde(await sorgular.statuToplami(db, k.malzemeId, k.statuId)))) };
}
// Ailenin bu adımda, bu eksikten önce sayıp stoktan düşmediği: elle verilenin o kadarı kullanılmıştır.
async function dusulmemisPay(db: Db, aile: readonly number[], k: { malzemeId: number; statuId: number; miras: PlanMirasi }, opNo: number, eksik: bigint): Promise<bigint> {
  const sayilan = [...(await adimSayilanlari(db, aile, opNo)).values()].reduce((t, s) => t + s.saglam + s.hurda, 0n);
  let kalan = birikimliMiktar(sayilan, 0n, k.miras.miktar, k.miras.bolen, k.miras.oran) - eksik;
  for (const e of aile) kalan -= binde(await sorgular.emrinStatudenIlerlettigi(db, e, k.malzemeId, k.statuId));
  return sifirdan(kalan);
}
// Bu sayımla işin adımdaki adedini aşan sayının istediği.
async function adediAsanPay(db: Db, y: UretimYazimi, miras: PlanMirasi, opNo: number): Promise<bigint> {
  const sayilanlar = [...(await adimSayilanlari(db, [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)], opNo)).values()];
  const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, miras.miktar, miras.bolen, miras.oran);
  return sifirdan(miktari(sayilanlar.reduce((t, s) => t + s.saglam + s.hurda, 0n)) - miktari(await adimHedefi(db, y.uretimEmriId, opNo)));
}
// Verilen emirlerin bir adımında sayılanlar (binde), adım kaydı başına. Hatalı adımın yerine geçen tekrar adımı ile kabul ve hurda kararının
// kalite adımı da o adımın sayılanıdır. saglam: oncekiSayilan'ın toplamı; 4514 b: sınıra girmiş adımın stoğa yansıyanı sayılanın yerine geçer (dal
// payı ve mahsup stoktaki parça üzerinden).
// Rework'ün ara adımları planda yoktur; oradaki hurda, parçanın hatalı ayrıldığı adımınkidir (o adımın gelen parçası çekilir). Sağlamı tekrar adımında sayılır.
// Kolu olmayan işte (bütün parçalar hatalı) ara adım işin kendisindedir: yeri hatalı kaydından, kopyalanmış adımınki kolun ayrıldığı adımdan okunur.
export async function reworkYerleri(db: Db, emirler: readonly number[]): Promise<(isEmriId: number, b: AdimBilgisi) => number | null> {
  const yer = new Map<number, number>();
  for (const e of emirler) for (const k of await parcayiUsttenAlanKollar(db, e, false)) yer.set(k.emirId, k.isEmriId);
  const kokler = new Map((await araAdimKokleri(db, [...new Set([...emirler, ...yer.keys()])])).map((k) => [k.isEmriId, k.hataliIsEmriId]));
  const hatalilar = await adimBilgileri(db, [...new Set([...yer.values(), ...kokler.values()])]);
  const bul = (isEmriId: number, b: AdimBilgisi | undefined, derinlik: number): number | null => {
    if (b === undefined || derinlik > yer.size + kokler.size) return null;
    if (b.yerineOpNo != null || !b.zincirDisi) return b.yerineOpNo ?? b.opNo;
    const ustu = kokler.get(isEmriId) ?? yer.get(b.uretimEmriId) ?? 0;
    return bul(ustu, hatalilar.get(ustu), derinlik + 1);
  };
  return (isEmriId, b) => bul(isEmriId, b, 0);
}
export async function adimSayilanlari(db: Db, emirler: readonly number[], opNo: number): Promise<Map<number, { saglam: bigint; hurda: bigint }>> {
  const bilgiler = await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat());
  const hurdalar = new Map((await hurdaKararlari(db, emirler)).map((h) => [h.isEmriId, bilgiler.get(h.hataliIsEmriId)]));
  const adiminIsi = (b: AdimBilgisi | undefined): boolean => b !== undefined && ((b.opNo === opNo && !b.zincirDisi) || b.yerineOpNo === opNo);
  const idler = [...bilgiler].filter(([id, b]) => adiminIsi(b) || adiminIsi(hurdalar.get(id))).map(([id]) => id);
  const aralar = [...bilgiler].filter(([id, b]) => b.zincirDisi && b.yerineOpNo == null && !hurdalar.has(id));
  const adetler = await aralikAdetleri(db, 'is_emri', [...idler, ...aralar.map(([id]) => id)], '-infinity', 'infinity');
  const hurdali = aralar.filter(([id]) => (adetler.get(id)?.hurda ?? 0) > 0);
  const yeri = hurdali.length === 0 ? null : await reworkYerleri(db, emirler);
  const reworkte = hurdali.filter(([id, b]) => yeri?.(id, b) === opNo).map(([id]) => [id, { saglam: 0n, hurda: BigInt(adetler.get(id)!.hurda) * 1000n }] as const);
  if (idler.length === 0) return new Map(reworkte);
  const kararlar = new Map([...(await adimKararSayaclari(db, emirler)).values()].flat().map((k) => [k.isEmriId, k]));
  const yansiyan = await stogaYansiyanlari(db, idler);
  return new Map([...reworkte, ...idler.map((id) => {
    const a = adetler.get(id), k = kararlar.get(id);
    const saglam = yansiyan.get(id) ?? (a?.saglam ?? 0) + (k?.kararBekliyor ?? 0) + (k?.red ?? 0);
    return [id, { saglam: BigInt(saglam) * 1000n, hurda: BigInt(a?.hurda ?? 0) * 1000n }] as const;
  })]);
}
const parcaninOpNosu = async (db: Db, aile: readonly number[], isEmriId: number, adim: AdimBilgisi): Promise<number> =>
  adim.yerineOpNo ?? (adim.zincirDisi ? (await reworkYerleri(db, aile))(isEmriId, adim) : null) ?? adim.opNo;
// Önceki adımlarda hurda olan parçalar, ayrı ayrı yuvarlanıp düşülen hurda başına ve bu adımın birimiyle (üçü bir mamul olan parçanın biri 1/3
// mamuldür). Ayrı dallarda eksilen aynı mamuldür: en çoğu sayılır. Kalite kararının ve tekrar adımının hurdası, işten ayrılan hatalı parçanın
// kolunda yazılıdır; işin adedinden o da eksilir.
async function oncedenHurda(db: Db, b: AdimBilgisi, kollar: readonly number[]): Promise<OncekiHurda[]> {
  const emirler = [b.uretimEmriId, ...kollar];
  const adim = (opNo: number) => b.emirAdimlari.find((a) => a.opNo === opNo);
  const carpan = (opNo: number): number => adim(opNo)?.adetCarpani ?? 1;
  // Bütün parçalar hatalı ayrılınca öncül tekrar adımıdır, hatalı adım zincirde olmayabilir: zincir tekrardan yürür, hurda yerine geçtiği adımdan okunur.
  const emrinAdimlari = (await emirlerinIsEmriIdleri(db, [b.uretimEmriId])).get(b.uretimEmriId) ?? [];
  const yerineGectigi = new Map([...(await adimBilgileri(db, emrinAdimlari)).values()].map((a) => [a.opNo, a.yerineOpNo ?? a.opNo]));
  const oncekilerde = async (opNo: number, okunan: readonly number[]): Promise<OncekiHurda[]> => {
    const once = b.emirAdimlari.slice(0, b.emirAdimlari.findIndex((a) => a.opNo === opNo)).at(-1);
    let enCok: OncekiHurda[] = [];
    for (const o of adim(opNo)?.onculOpNolari ?? (once === undefined ? [] : [once.opNo])) {
      const asil = yerineGectigi.get(o) ?? o;
      const sayilanlar = okunan.includes(asil) ? [] : [...(await adimSayilanlari(db, emirler, asil)).values()];
      const burada = sayilanlar.flatMap((s) => (s.hurda > 0n ? [{ adet: s.hurda, bolen: 1n }] : []));
      const kayip = [...burada, ...await oncekilerde(o, [...okunan, asil])].map((h) => hurdayiCevir(h, carpan(o), carpan(opNo)));
      if (hurdaDahaCok(kayip, enCok)) enCok = kayip;
    }
    return enCok;
  };
  return oncekilerde(b.opNo, []);
}
// Emirlerin bir adımı. Rework'teyken bölünen partide hatalı adım yoktur, yerinde tekrar adımının kopyası durur (5139). İkisi de olan işte asıl adım okunur.
export async function emirlerinAdimi(db: Db, emirler: readonly number[], opNo: number): Promise<[number, AdimBilgisi][]> {
  const adimlar = [...await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat())].filter(([, b]) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  const asli = new Set(adimlar.filter(([, b]) => b.opNo === opNo).map(([, b]) => b.uretimEmriId));
  return adimlar.filter(([, b]) => b.opNo === opNo || !asli.has(b.uretimEmriId));
}
const oncekiAdimlar = async (db: Db, emirler: readonly number[], opNo: number): Promise<number[]> =>
  [...await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat())].filter(([, b]) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) < opNo).map(([id]) => id);
const parcayiAlanKollar = async (db: Db, emirId: number, isEmriId: number): Promise<number[]> =>
  [...new Set([...(await parcayiUsttenAlanKollar(db, emirId, false)).map((k) => k.emirId), ...await adimdaKatilmisKollar(db, isEmriId)])];
// Emirlerin bir adımda yapacağı adet (binde; önceki adımlarda hurda olan düşülür), emir başına; o adımı olmayan ve bütünüyle dağıtılmış emir girmez.
export async function adimHedefleri(db: Db, emirler: readonly number[], opNo: number): Promise<{ uretimEmriId: number; isEmriId: number; adet: bigint; hurdalar: OncekiHurda[] }[]> {
  const hedefler: { uretimEmriId: number; isEmriId: number; adet: bigint; hurdalar: OncekiHurda[] }[] = [];
  for (const [id, b] of await emirlerinAdimi(db, emirler, opNo)) {
    const emir = await uretimEmriOzeti(db, b.uretimEmriId);
    if (emir === null || emir.ustKayit) continue;
    const kollar = await parcayiAlanKollar(db, b.uretimEmriId, id);
    const durumlar = await emirDurumlari(db, kollar);
    const kapali = kollar.filter((k) => !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(k) ?? ''));
    const hurdalar = await oncedenHurda(db, b, kollar);
    // Kol kapanana kadar parçaları işin adedinde değildir; hurdası da adetten düşülmez. Parça sayan kolunki adettedir: kendi işlediği adımda
    // parçası, sonraki adımlarda hurdası düşer.
    const parca = await adimdakiParcaKollari(db, id);
    const eksilten = kollar.filter((k) => kapali.includes(k) || parca.islemeyen.includes(k));
    const dusulen = eksilten.length === kollar.length ? hurdalar : await oncedenHurda(db, b, eksilten);
    const adet = BigInt(await adimdakiAdet(db, id, emir.adet) - parca.islenen) * 1000n - eksilenAdet(dusulen);
    hedefler.push({ uretimEmriId: b.uretimEmriId, isEmriId: id, adet: adet > 0n ? adet : 0n, hurdalar });
  }
  return hedefler;
}
// 5443: hurdası yazıldıktan sonra bütünüyle dağıtılan işin önceki hurdası. Partiler yalnız sağlamı alır; hurda onların adedinde yoktur ama ailenin
// malzemesinden ayrı yuvarlanıp düşmüştür. Hedefi olan emrin hurdası kendi hedefindedir, buraya girmez.
async function dagitilanlarinHurdasi(db: Db, aile: readonly number[], opNo: number, hedefliler: ReadonlySet<number>): Promise<OncekiHurda[]> {
  const hurdalar: OncekiHurda[] = [];
  for (const [id, b] of await emirlerinAdimi(db, aile, opNo)) {
    if (hedefliler.has(b.uretimEmriId)) continue;
    hurdalar.push(...await oncedenHurda(db, b, (await parcayiAlanKollar(db, b.uretimEmriId, id)).filter((k) => !hedefliler.has(k))));
  }
  return hurdalar;
}
// Ailenin bu adıma yetecek malzemesi: bu sayım dahil çektikleri (elle verilenin hepsi çekilmiş sayılır), bu hâlde başka işe ayrılmamış kalan ve
// önceki hâllerde ona ayrılı duran (öteki partiler geride ya da firmada olabilir; fasona gidişte yuvarlanan birkaç gram da önceki hâlde kalır).
// islenen: hammaddesi sayılmamış olan dışında kalan, yani parçaya dönmüş olan; elle verileni olan işte ayrılamaz: null.
// Önceki adımın bu hâlden aldığı hurda (oncekiler) bu adıma yetmez: hammaddesi eksik hurda, eksiğini sayılmış parçadan alır.
async function aileninMalzemesi(db: Db, aile: readonly number[], k: YuvarlananKalem, oncekiler: readonly number[]): Promise<{ cekilen: bigint; toplam: bigint; islenen: bigint | null }> {
  const akis = await sorgular.emrinHavuzAkisi(db, aile, k.malzemeId);
  const gecen = (kaynak: number | null, hedef: number | null): bigint => akis.reduce((t, a) => (a.tur === 'transfer' && a.kaynakStatuId === kaynak && a.hedefStatuId === hedef ? t + binde(a.miktar) : t), 0n);
  // Hurdada ve sarfta hedef hâl bilinmez: bu hâlden net çıkış olan hâller sonrakidir.
  const sonrakiler = new Set(k.hedefStatuId !== null ? [k.hedefStatuId]
    : akis.flatMap((a) => (a.tur === 'transfer' && a.kaynakStatuId === k.statuId && a.hedefStatuId !== null && gecen(k.statuId, a.hedefStatuId) > gecen(a.hedefStatuId, k.statuId) ? [a.hedefStatuId] : [])));
  let toplam = akis.reduce((t, a) => (a.elle || (a.tur === 'cikis' && a.kaynakStatuId === k.statuId) ? t + binde(a.miktar) : t), 0n);
  for (const hal of sonrakiler) toplam += gecen(k.statuId, hal) - gecen(hal, k.statuId);
  if (k.statuId !== null) toplam -= binde(await sorgular.adimlarinHaldenHurdasi(db, oncekiler, k.malzemeId, k.statuId));
  const cekilen = toplam;
  let hamda = 0n;
  const haller = new Set([k.statuId]);
  for (const hal of haller) {
    const ayrilanlar = await acikRezerveler(db, k.malzemeId, hal);
    let ayrili = 0n, eldeki = hal === null ? await aileninStatusuzu(db, k.malzemeId, aile, ayrilanlar) : binde(await sorgular.statuToplami(db, k.malzemeId, hal));
    for (const [emir, m] of ayrilanlar) if (aile.includes(emir)) ayrili += m; else if (hal !== null) eldeki -= m;
    const olan = hal === k.statuId || eldeki < ayrili ? eldeki : ayrili;
    toplam += olan;
    if (hal === null) hamda = olan;
    for (const a of akis) if (a.tur === 'transfer' && a.hedefStatuId === hal && a.kaynakStatuId !== null && !sonrakiler.has(a.kaynakStatuId)) haller.add(a.kaynakStatuId);
  }
  return { cekilen, toplam, islenen: akis.some((a) => a.elle) ? null : toplam - hamda };
}
// Ailenin bu malzemeyle işlemeye başladığı adet (binde): hammaddesini harcayan adımın sayılanı. Yalnız malzemenin tek adımda girdiği, dalsız ve
// çarpansız rotada bilinir; ötekilerde null.
async function islenmeyeBaslanan(db: Db, aile: readonly number[], adim: AdimBilgisi, malzemeId: number): Promise<bigint | null> {
  if (adim.emirAdimlari.some((a) => (a.adetCarpani ?? 1) !== 1 || (a.onculOpNolari?.length ?? 0) > 1)) return null;
  const bilgiler = [...(await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, aile)).values()].flat())).values()];
  const giris = new Set(bilgiler.filter((b) => !b.zincirDisi && b.girdiler.some((g) => g.malzemeNo === malzemeId)).map((b) => b.yerineOpNo ?? b.opNo));
  const [opNo] = giris;
  if (giris.size !== 1 || opNo === undefined) return null;
  return [...(await adimSayilanlari(db, aile, opNo)).values()].reduce((t, s) => t + s.saglam + s.hurda, 0n);
}
// 5728: ailenin bu adımda hatalı ayrılmış, payı -H lotuna geçmiş bekleyen ve reddedilen parçaları. Lota sonradan giren fazla (sayım fazlası, elle düzeltme) işe yetmez:
// kaydın payı kendi adedinin ihtiyacını aşmaz. red: reddedilen parçanın işi kapanmıştır, ailenin yapacağı adette değildir.
interface HatalidaDuran { adet: bigint; miktar: bigint; red: boolean }
async function hatalidaDuran(db: Db, aile: readonly number[], opNo: number, birim: string, k: YuvarlananKalem): Promise<HatalidaDuran[]> {
  const paylar = new Map((await sorgular.ayrilanPaylar(db, aile, k.malzemeId, k.statuId)).map((d) => [d.kayitId, binde(d.miktar)]));
  if (paylar.size === 0) return [];
  const kayitlar = (await hataliGirdileri(db, [...paylar.keys()])).filter((h) => h.karar === null || h.karar === 'red');
  const adimlar = await adimBilgileri(db, [...new Set(kayitlar.map((h) => h.isEmriId))]), yeri = await reworkYerleri(db, aile);
  return kayitlar.flatMap((h) => {
    const b = adimlar.get(h.isEmriId), adet = BigInt(h.adet) * 1000n;
    if (b === undefined || (b.yerineOpNo ?? (b.zincirDisi ? yeri(h.isEmriId, b) : null) ?? b.opNo) !== opNo) return [];
    const miktar = paylar.get(h.id)!, enCok = tekSeferdekiMiktar(birim, adet);
    return [{ adet, miktar: miktar < enCok ? miktar : enCok, red: h.karar === 'red' }];
  });
}
// tasinan: önceki adımlardan gelen parça; statüsü olmayabilir.
interface YuvarlananKalem { malzemeId: number; statuId: number | null; hedefStatuId: number | null; birim?: string | undefined; tasinan?: true | undefined }
// Her hatalı ayırma payını ayrı yuvarlar: ayrılanla birlikte sayılan, tek seferdeki ihtiyacını almışsa eksik o yuvarlamadır.
function ayirmaYuvarlamasi(birim: string, ayrilan: readonly { adet: bigint; miktar: bigint }[], g: { sayilan: readonly bigint[]; cekilen: bigint; eksik: bigint }): boolean {
  const adetler = [...g.sayilan, ...ayrilan.map((a) => a.adet)];
  return ayrilan.length > 0 && g.eksik <= bolunmePayi(birim, adetler) && ayrilan.reduce((t, a) => t + a.miktar, g.cekilen) >= tekSeferdekiMiktar(birim, adetler.reduce((t, a) => t + a, 0n));
}
// Hatalı ayrılan parçanın payı, lotta kalan (elde) yuvarlama yüzünden birkaç binde eksikse kalan kadardır; gerçek eksikte null.
export async function ayrilanaKalan(db: Db, g: { uretimEmriId: number; isEmriId: number; adet: number }, k: { malzemeId: number; statuId: number | null; miktar: bigint }, elde: bigint): Promise<bigint | null> {
  if (elde <= 0n || elde >= k.miktar) return null;
  const girdi = (await yuvarlananGirdiler(db, g.uretimEmriId, g.isEmriId)).find((x) => x.malzemeId === k.malzemeId && x.statuId === k.statuId);
  const adim = girdi === undefined ? null : await adimBilgisi(db, g.isEmriId);
  if (girdi === undefined || adim === null) return null;
  const aile = (await bolunmeAilesi(db, g.uretimEmriId)).map((a) => a.emirId), opNo = await parcaninOpNosu(db, aile, g.isEmriId, adim);
  const sayilan = [...(await adimSayilanlari(db, aile, opNo)).values()].flatMap((s) => [s.saglam, s.hurda]);
  const { cekilen } = await aileninMalzemesi(db, aile, girdi, await oncekiAdimlar(db, aile, opNo));
  const ayrilan = [...await hatalidaDuran(db, aile, opNo, girdi.birim, girdi), { adet: BigInt(g.adet) * 1000n, miktar: elde }];
  if (ayirmaYuvarlamasi(girdi.birim, ayrilan, { sayilan, cekilen, eksik: k.miktar - elde })) return elde;
  // 5753: bölünen işin payı aşağı yuvarlanmıştır, eksiği kardeşinde durur: sayımdaki sınırla aranır.
  // Kırmızıya alınmış parça ailenindir, kullanılabilir stokta görünmez.
  return aile.length > 1 && await yuvarlamaDisi(db, g, girdi, k.miktar - elde, null, binde(await sorgular.aileninKirmizisi(db, aile, k.malzemeId, k.statuId))) === 0n ? elde : null;
}
// 5072: eksik, işlerin ve hurdanın ayrı ayrı yuvarlanmasından doğuyorsa sayım durmaz, eksiye ve uyarıya da yazılmaz: olan kadar düşülür.
// bu: yazılan sayım. Satırından okunmaz: kararın hurdası henüz yazılmamıştır, sınırlı yansımada satır stoğa yansıyandan büyüktür.
export async function yuvarlamaDisi(
  db: Db, y: Pick<UretimYazimi, 'uretimEmriId' | 'isEmriId' | 'parcaninAdimi'>, { birim, ...kalem }: YuvarlananKalem, eksik: bigint, bu: { akis: 'saglam' | 'hurda'; sayilan: bigint } | null,
  kirmizi = 0n,
): Promise<bigint> {
  if (eksik <= 0n || birim === undefined || y.isEmriId == null) return eksik;
  // Kararda sayım, parçanın geçtiği hatalı adımındır.
  const adimId = y.parcaninAdimi?.isEmriId ?? y.isEmriId;
  const adim = await adimBilgisi(db, adimId);
  if (adim === null) return eksik;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const opNo = await parcaninOpNosu(db, aile, adimId, adim);
  const sayilanlar = await adimSayilanlari(db, aile, opNo);
  if (bu !== null) {
    const id = bu.akis === 'saglam' && y.parcaninAdimi?.uretimEmriId === y.uretimEmriId ? y.parcaninAdimi.isEmriId : y.isEmriId;
    sayilanlar.set(id, { saglam: 0n, hurda: 0n, ...sayilanlar.get(id), [bu.akis]: bu.sayilan });
  }
  // Pay ailenindir, her işe baştan verilmez: çekilenlerin toplamı sayılanın tek seferdeki ihtiyacından az olamaz.
  const sayilan = [...sayilanlar.values()].flatMap((s) => [s.saglam, s.hurda]);
  const { cekilen, toplam, islenen } = await aileninMalzemesi(db, aile, kalem, await oncekiAdimlar(db, aile, opNo));
  if (eksik <= bolunmePayi(birim, sayilan) && cekilen >= tekSeferdekiMiktar(birim, sayilan.reduce((t, a) => t + a, 0n))) return 0n;
  const ayrilan = await hatalidaDuran(db, aile, opNo, birim, kalem);
  if (ayirmaYuvarlamasi(birim, ayrilan, { sayilan, cekilen, eksik })) return 0n;
  // Tek seferde yuvarlanmış parça sonradan bölünen işlere paylaşılmış olabilir (fasona ayrı ayrı giden partiler): eksik ilk işin sayımında da çıkar.
  // Aile eksiğin gerçeğini burada görmezse sonraki partiler fasona gidemez: malzemesi planın tek seferdeki ihtiyacını karşılamalıdır.
  // Ayrılan partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir. Önceki adımın hurdası da ayrı yuvarlanıp düşülmüştür.
  // İki istasyona azar azar gönderilen parçanın bir bindesi de öteki istasyonda kalabilir; biriken kayma bir parçayı bulursa eksik gerçektir.
  const hedefler = await adimHedefleri(db, aile, opNo);
  // Bu adımda ilk kez harcanan malzemeden önceki hurdaya bir şey gitmemiştir.
  const parca = kalem.tasinan === true || kalem.statuId !== null;
  const dagitilan = parca ? await dagitilanlarinHurdasi(db, aile, opNo, new Set(hedefler.map((h) => h.uretimEmriId))) : [];
  const isler = [
    ...hedefler.map((h) => ({ adet: h.adet, hurda: sayilanlar.get(h.isEmriId)?.hurda ?? 0n, hurdalar: parca ? h.hurdalar : [] })), { adet: 0n, hurdalar: dagitilan },
    ...ayrilan.filter((a) => a.red).map((a) => ({ adet: a.adet, hurdalar: [] })),
  ];
  const plan = hurdaliIhtiyac(birim, isler);
  const kayan = tekSeferdekiMiktar(birim, sayilan.reduce((t, a) => t + a, 0n)) - cekilen;
  const bolme = hedefler.length > 1 || (kalem.statuId !== null && kayan < tekSeferdekiMiktar(birim, 1000n)) ? 1n : 0n;
  const sayimda = bolunmePayi(birim, sayilan);
  if (eksik > (plan.pay > sayimda ? plan.pay : sayimda) + bolme) return eksik;
  // Kararı verilip kapanan parça yapılacak adette yoktur, malzemesi toplamdadır: sayılan ve ayrılanın ihtiyacı da karşılanmalıdır.
  const islenmis = ayrilan.length === 0 ? 0n : tekSeferdekiMiktar(birim, [...sayilan, ...ayrilan.map((a) => a.adet)].reduce((t, a) => t + a, 0n));
  if (ayrilan.reduce((t, a) => t + a.miktar, toplam + kirmizi) >= (islenmis > plan.gereken ? islenmis : plan.gereken)) return 0n;
  // Bir parti öne geçince ötekilerin hammaddesi boşta ya da henüz gelmemiş olabilir: işlenmeye başlamış adedin malzemesi tamsa eksik yoktur.
  const baslanan = kalem.statuId === null || islenen === null ? null : await islenmeyeBaslanan(db, aile, adim, kalem.malzemeId);
  return baslanan !== null && islenen !== null && islenen >= tekSeferdekiMiktar(birim, baslanan) - hurdayaGiden(birim, isler.flatMap((i) => i.hurdalar)) ? 0n : eksik;
}
