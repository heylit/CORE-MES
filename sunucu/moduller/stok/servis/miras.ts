// Adımda sayılanlar, hedefler, devralınan pay ve yuvarlama.
import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  acikKolaAyrilan,
  adimKararSayaclari,
  adimdaKatilmisKollar,
  adimdakiAdet,
  adimdakiParcaKollari,
  araAdimKokleri,
  aralikAdetleri,
  bolunmeAilesi,
  emirDurumlari,
  emirlerinIsEmriIdleri,
  emrinBirlesmisKollari,
  hurdaKararlari,
  parcayiUsttenAlanKollar,
  stogaYansiyanlari,
  uretimEmriOzeti,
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
  hurdayiCevir,
  mirasEksigi,
  mirasEksigiUyarisi,
  mirastanCekilecek,
  tasinanMahsubu,
  tekSeferdekiMiktar,
  yuvarlamaPayi,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleSarfi, firesizIhtiyac } from './elle-payi.ts';
import { type AdimBilgisi, adimBilgileri, adimBilgisi } from './adim-plani.ts';
import { acikRezerveler, kalanAyrilan, kullanilabilirStatu } from './rezerve.ts';
import type { UretimYazimi } from './yazim-tipleri.ts';

// 4919: bakiyeden seçilen yetmiyorsa işin istasyondaki lotsuz satırda duran, başka işin eksisi yüzünden bakiyede görünmeyen kendi parçası da
// alınır. Satır hiç olmayabilir: o zaman kilitlenecek bakiye yoktur, eksinin kapanışıyla ortak yer kilidi alınır ve yeniden seçilir (eksi o arada
// kapandıysa parça artık bakiyededir). 5109: görünmeyen parça sağlamdır, işin red ya da karar bekleyen parçasından önce alınır.
// 5106: bölünmüş işin lotsuz parçası bir üyenin adıyla durur; öteki üye payından fazla sayıp onaylı eksi yazsa da satır artıda kalır, açık sıradaki
// haklı işte çıkardı. fazlaninOrttugu: işin payı içinde kalan eksiğinden, ötekilerin fazlasının açtığı kısım. Kapanış ve ayrılanlar bunu okumaz.
// 5174: üst işte elle verilenle yapılmış parça stokta hiç olmamıştır (mirastaKabulEdilen); eksiğin o kadarı öteki üyenin parçasından alınmaz.
export type MirasKabulu = () => Promise<bigint>;
export const kabulYok: MirasKabulu = () => Promise.resolve(0n);
export const mirasKabulu = (db: Db, y: UretimYazimi, k: YazilanKalem): MirasKabulu => async () => (k.miras?.tur !== 'zincir' || k.statuId === null ? 0n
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
export const kabuldenSonra = (h: MirasHali, { kullanilan }: KararKabulleri): MirasHali => ({ ...h, beklenen: h.beklenen - (kullanilan.get(h.statuId) ?? 0n) });
// miktar: bu yazımın istediği.
export type YazilanKalem = MirasKalemi & { miktar: bigint };
export type MirasKalemi = { malzemeId: number; statuId: number | null; hedefStatuId: number | null; miras?: PlanMirasi };
// İşin adımda (düzeltmeden sonra) sayılanı ve yapacağı adet.
export async function adimSayisi(db: Db, uretimEmriId: number, d: MirasDuzeltmesi): Promise<{ butunu: { saglam: bigint; hurda: bigint }; hedef: bigint }> {
  const butunu = await kalanSayilan(db, [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)], d);
  return { butunu, hedef: await adimHedefi(db, uretimEmriId, await duzeltilenOp(db, d)) };
}
// 5173: karar bekleyen parça da işin payından çıkmıştır; sayısı ve malzemesi kendi kolundadır. Birleşen kolun yaptığı da adetten düşülüdür (5211):
// sayılanı işinkine eklendiğinden adedi de eklenir. Kolun eksik saydığı, işin fazlasını örtmez.
async function adimHedefi(db: Db, uretimEmriId: number, opNo: number): Promise<bigint> {
  let hedef = 0n;
  for (const h of await adimHedefleri(db, [uretimEmriId], opNo)) hedef += h.adet - BigInt(await acikKolaAyrilan(db, h.isEmriId)) * 1000n;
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
// gereken: kalan sağlamın çekmiş olması gereken miktar. fazla: düzeltmeden önce işin adedini (hurda dahil) aşan sayının miktarı; yalnız o
// kadarı hiç düşülmemiş sayılır. Fazlası olmayan eksik, parçası eski kuralla düşülmemiş sayımdandır: son sayımların çektiği geri verilir (K15).
export async function mirasHesabi(db: Db, y: UretimYazimi, k: MirasKalemi, emirler: readonly number[], d: MirasDuzeltmesi, kabuller: KararKabulleri = kararsiz): Promise<{ gereken: bigint; fazla: bigint }> {
  const miras = k.miras!;
  const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, miras.miktar, miras.bolen, miras.oran);
  const kendi = await kalanSayilan(db, emirler, d);
  const gereken = miras.tur !== 'zincir' || k.statuId === null ? miktari(kendi.saglam)
    : mirastanCekilecek(kabuldenSonra(await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, miras), kabuller), miktari(kendi.saglam));
  const { butunu, hedef } = await adimSayisi(db, y.uretimEmriId, d);
  const fazla = miktari(butunu.saglam + butunu.hurda + d.azalan) - miktari(hedef);
  return { gereken, fazla: fazla > 0n ? fazla : 0n };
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
  const kabul = eksik - await baskaYerdekiPayi(db, y, k, eksik);
  if (kabul <= 0n) return 0n;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const kart = await malzemeOzeti(db, k.malzemeId);
  if (binde((await sorgular.emrinStatusuzSarfi(db, aile, k.malzemeId)).elle) < kabul) {
    y.uyarilar?.add(mirasEksigiUyarisi(k.miras.opNo, bindenMetin(kabul), kart?.birim ?? null, kart?.kod ?? null));
  }
  return kabul;
}
// 5298: eksiğin, işe ayrılı olup istasyona daha gelmemiş (yolda ya da başka yerde duran) kadarı. O parça vardır: kabul edilirse teslim
// alındığında bitmiş işin üstünde fazladan kalır. Ayrılanı durup kendisi stokta olmayan parça sayılmaz.
async function baskaYerdekiPayi(db: Db, y: UretimYazimi, k: YazilanKalem, eksik: bigint): Promise<bigint> {
  if (k.statuId === null) return 0n;
  const ayrili = await kalanAyrilan(db, k.malzemeId, k.statuId, y.uretimEmriId);
  if (ayrili <= 0n) return 0n;
  const hak = await kullanilabilirStatu(db, k.malzemeId, k.statuId, y.uretimEmriId, eksik);
  return [ayrili, hak, eksik].reduce((a, b) => (b < a ? b : a));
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
// Emirlerin bir adımda yapacağı adet (binde; önceki adımlarda hurda olan düşülür), emir başına; o adımı olmayan ve bütünüyle dağıtılmış emir girmez.
export async function adimHedefleri(db: Db, emirler: readonly number[], opNo: number): Promise<{ uretimEmriId: number; isEmriId: number; adet: bigint; hurdalar: OncekiHurda[] }[]> {
  const hedefler: { uretimEmriId: number; isEmriId: number; adet: bigint; hurdalar: OncekiHurda[] }[] = [];
  // Rework'teyken bölünen partide hatalı adım yoktur, yerinde tekrar adımının kopyası durur (5139). İkisi de olan işte asıl adım okunur.
  const adimlar = [...await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat())].filter(([, b]) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  const asli = new Set(adimlar.filter(([, b]) => b.opNo === opNo).map(([, b]) => b.uretimEmriId));
  for (const [id, b] of adimlar) {
    if (b.opNo !== opNo && asli.has(b.uretimEmriId)) continue;
    const emir = await uretimEmriOzeti(db, b.uretimEmriId);
    if (emir === null || emir.ustKayit) continue;
    const kollar = [...new Set([...(await parcayiUsttenAlanKollar(db, b.uretimEmriId, false)).map((k) => k.emirId), ...await adimdaKatilmisKollar(db, id)])];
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
// Ailenin bu adıma yetecek malzemesi: bu sayım dahil çektikleri (elle verilenin hepsi çekilmiş sayılır), bu hâlde başka işe ayrılmamış kalan ve
// önceki hâllerde ona ayrılı duran (öteki partiler geride ya da firmada olabilir; fasona gidişte yuvarlanan birkaç gram da önceki hâlde kalır).
async function aileninMalzemesi(db: Db, aile: readonly number[], k: YuvarlananKalem): Promise<{ cekilen: bigint; toplam: bigint }> {
  const akis = await sorgular.emrinHavuzAkisi(db, aile, k.malzemeId);
  const gecen = (kaynak: number | null, hedef: number | null): bigint => akis.reduce((t, a) => (a.tur === 'transfer' && a.kaynakStatuId === kaynak && a.hedefStatuId === hedef ? t + binde(a.miktar) : t), 0n);
  // Hurdada ve sarfta hedef hâl bilinmez: bu hâlden net çıkış olan hâller sonrakidir.
  const sonrakiler = new Set(k.hedefStatuId !== null ? [k.hedefStatuId]
    : akis.flatMap((a) => (a.tur === 'transfer' && a.kaynakStatuId === k.statuId && a.hedefStatuId !== null && gecen(k.statuId, a.hedefStatuId) > gecen(a.hedefStatuId, k.statuId) ? [a.hedefStatuId] : [])));
  let toplam = akis.reduce((t, a) => (a.elle || (a.tur === 'cikis' && a.kaynakStatuId === k.statuId) ? t + binde(a.miktar) : t), 0n);
  for (const hal of sonrakiler) toplam += gecen(k.statuId, hal) - gecen(hal, k.statuId);
  const cekilen = toplam;
  const haller = new Set([k.statuId]);
  for (const hal of haller) {
    let ayrili = 0n, eldeki = binde(await sorgular.statuToplami(db, k.malzemeId, hal));
    for (const [emir, m] of await acikRezerveler(db, k.malzemeId, hal)) if (aile.includes(emir)) ayrili += m; else eldeki -= m;
    toplam += hal === k.statuId || eldeki < ayrili ? eldeki : ayrili;
    for (const a of akis) if (a.tur === 'transfer' && a.hedefStatuId === hal && a.kaynakStatuId !== null && !sonrakiler.has(a.kaynakStatuId)) haller.add(a.kaynakStatuId);
  }
  return { cekilen, toplam };
}
interface YuvarlananKalem { malzemeId: number; statuId: number | null; hedefStatuId: number | null; birim?: string | undefined }
// 5072: eksik, işlerin ve hurdanın ayrı ayrı yuvarlanmasından doğuyorsa sayım durmaz, eksiye ve uyarıya da yazılmaz: olan kadar düşülür.
// bu: yazılan sayım. Satırından okunmaz: kararın hurdası henüz yazılmamıştır, sınırlı yansımada satır stoğa yansıyandan büyüktür.
export async function yuvarlamaDisi(
  db: Db, y: Pick<UretimYazimi, 'uretimEmriId' | 'isEmriId' | 'parcaninAdimi'>, { birim, ...kalem }: YuvarlananKalem, eksik: bigint, bu: { akis: 'saglam' | 'hurda'; sayilan: bigint } | null,
): Promise<bigint> {
  if (eksik <= 0n || birim === undefined || y.isEmriId == null) return eksik;
  // Kararda sayım, parçanın geçtiği hatalı adımındır.
  const adimId = y.parcaninAdimi?.isEmriId ?? y.isEmriId;
  const adim = await adimBilgisi(db, adimId);
  if (adim === null) return eksik;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const opNo = adim.yerineOpNo ?? (adim.zincirDisi ? (await reworkYerleri(db, aile))(adimId, adim) : null) ?? adim.opNo;
  const sayilanlar = await adimSayilanlari(db, aile, opNo);
  if (bu !== null) {
    const id = bu.akis === 'saglam' && y.parcaninAdimi?.uretimEmriId === y.uretimEmriId ? y.parcaninAdimi.isEmriId : y.isEmriId;
    sayilanlar.set(id, { saglam: 0n, hurda: 0n, ...sayilanlar.get(id), [bu.akis]: bu.sayilan });
  }
  // Pay ailenindir, her işe baştan verilmez: çekilenlerin toplamı sayılanın tek seferdeki ihtiyacından az olamaz.
  const sayilan = [...sayilanlar.values()].flatMap((s) => [s.saglam, s.hurda]);
  const { cekilen, toplam } = await aileninMalzemesi(db, aile, kalem);
  if (eksik <= bolunmePayi(birim, sayilan) && cekilen >= tekSeferdekiMiktar(birim, sayilan.reduce((t, a) => t + a, 0n))) return 0n;
  // Tek seferde yuvarlanmış parça sonradan bölünen işlere paylaşılmış olabilir (fasona ayrı ayrı giden partiler): eksik ilk işin sayımında da çıkar.
  // Aile eksiğin gerçeğini burada görmezse sonraki partiler fasona gidemez: malzemesi planın tek seferdeki ihtiyacını karşılamalıdır.
  // Ayrılan partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir. Önceki adımın hurdası da ayrı yuvarlanıp düşülmüştür.
  const hedefler = await adimHedefleri(db, aile, opNo);
  const plan = hurdaliIhtiyac(birim, hedefler);
  const bolme = hedefler.length > 1 ? yuvarlamaPayi(birim, 1) : 0n;
  const sayimda = bolunmePayi(birim, sayilan);
  return eksik <= (plan.pay > sayimda ? plan.pay : sayimda) + bolme && toplam >= plan.gereken ? 0n : eksik;
}
