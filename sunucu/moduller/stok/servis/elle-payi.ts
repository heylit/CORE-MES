import { type Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  hataliGirdileri, adimdakiAdet, adimKararSayaclari, ayrildigiKardesKol, adimdakiLotSayimlari, aralikAdetleri, bolunmeAileleri, elleKanalindaMi, emirDugumleri, emirDurumlari, emirMalzemeIhtiyaci, emirlerinFiresizIhtiyaci, emirNolari, emirlerinIsEmriIdleri, emriStoktanOnceKilitle, emrinBirlesmisKollari, hataliKolKararlari, isEmriOzeti, istekiAdimlar, reddedilenHatalilar, uretimEmriOzeti, UST_KAYIT_ISLEM,
} from '../../uretim-emirleri/disari.ts';
import { birimPaylari, emreVerilenler, ellePaylariBol, payToplami, siraylaAl, tamBolunur, type EllePayi } from '../elle-payi-kurallar.ts';
import { adetMiktari, binde, bindenMetin, birikimliMiktar, dalYolu, type GelenOrani, gelenOrani, havuzAkisi, havuzGeriPayi, havuzPayi, hurdaninGirdisi, ihtiyacToplami, onuMalzemesiz, parcaOncekileri } from '../kurallar.ts';
import type { ElleVerilen, ReceteGirdisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirOzeti } from './adim-okumasi.ts';
import { ustLotlariniKilitle, ustLotundanAl } from './bolunen-lot.ts';
import { type AdimBilgisi, acikRezerveler, adimBilgileri, adimCiktisi, dalliTasima, adimStatusu, ayrilaniDevret, cikislariGeriAl, statuTasi, tasinanStatusu, reworkYerleri } from './uretim.ts';
import { lotaDevret } from './uretim-lotu.ts';

// ---- 4235 (2522 a): doğrusal rotada elle verilen taşınanın havuz hesabı ---------------------------------------------------------------
// Zincir: emrin taşınanı (ilk adımın ilk girdisi) ilk çıktılı ya da son adıma kadar statüden statüye geçer. Adımın kaynağı taşınanı çektiği
// havuz, hedefi çevirdiği havuz ('tuketim': son ya da çıktılı adım taşınanı tüketir). Kaynak ile hedef aynıysa sağlam sayım taşınanı
// oynatmaz, yalnız hurda çeker. Elle verilen yoksa, ihtiyaç bilinmiyorsa ya da zincirde bir statü iki kez beslenirse (statüsüz havuz dahil)
// hesap yoktur: eski yol geçerlidir.
// 5010: bölünen işin zinciri üst emirde başlar; ilk adımı üstün son geçtiği adımın hâlinden çeker (miras). Elle verilen üst emirdedir ve iki
// yoldan geçer: hammaddenin payı bölmede (planlama da görsün), işlenmiş parçanınki sayımda, bölünen işe ayrılan yetmediği kadar. Böylece
// kullanılmamış işlenmiş payı hep üstte durur; iptalde, yeniden bölmede ve kardeşler arasında taşınacak bir şey kalmaz.
// oran: dalda bir mamuldeki parça sayısı değişiyorsa adımın adedinden zincirin ilk adımının adedine.
interface HavuzAdimi { opNo: number; zincirde: boolean; kaynak: number | null; hedef: number | null | 'tuketim'; girdiler: ReceteGirdisi[]; oran?: GelenOrani }
export interface ElleZinciri {
  // ilkOpNo: hammaddenin girdiği adım (hatalı parça kolunda kalite ve rework adımından sonraki).
  uretimEmriId: number; malzemeId: number; tasinan: ReceteGirdisi; opNo: number; ilkOpNo: number | null; adimlar: HavuzAdimi[]; sayilan: Map<number, { saglam: bigint; hurda: bigint }>;
  // birim: emir ve ona katılmış kollar. ustler: bölündüğü emirler, en yakından. cocuklu: kendinden bölünmüş, katılmamış iş var.
  birim: number[]; ustler: number[]; cocuklu: boolean;
  // saglayanlar: işlenmiş parçanın elle verileni aranan işler: yanına ayrıldığı kollar (hatalı parçanın kardeş kolu, 5091), sonra üstler.
  saglayanlar: number[];
  // elle: hammadde hâlindeki elle verilen (kendi, bölmede gelen eksi giden); ihtiyac: emrin hammadde ihtiyacı (firesiz); fireli: fire payıyla.
  elle: bigint; ihtiyac: bigint; fireli: bigint; gelen: Map<number | null, bigint>; giden: Map<number | null, bigint>;
  miras: { havuz: number | null } | null;
  // dalOp: dallı rotada zincir tek dalın yoludur (yalnız fasonda kurulur); dal başının rotadaki op numarası.
  dalOp: number | null;
}
const ELLE_HAVUZU_KILIDI = 'stok_elle_havuzu';
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);

// Oku-hesapla-yaz aynı elle verileni kullanan sayımlar, bölme ve geri alma arasında sıraya girer. Üst emrin kimliği bölünenden küçüktür: artan
// sıra bütün yollarda aynıdır.
export async function elleHavuzuKilidi(db: Db, emirler: readonly number[]): Promise<void> {
  for (const id of [...new Set(emirler)].sort((a, b) => a - b)) await islemKilidiAl(db, ELLE_HAVUZU_KILIDI, id);
}
export async function ustEmirleri(db: Db, uretimEmriId: number): Promise<number[]> {
  const sonuc: number[] = [];
  for (let id = (await emirOzeti(db, uretimEmriId))?.ustEmirId ?? null; id !== null && !sonuc.includes(id); id = (await emirOzeti(db, id))?.ustEmirId ?? null) sonuc.push(id);
  return sonuc;
}
// Üste katılmış kardeşin elle verileni üstün birimindedir, ayrıca aranmaz.
async function saglayanEmirler(db: Db, uretimEmriId: number, ustler: readonly number[]): Promise<number[]> {
  const kardesler: number[] = [];
  if (ustler.length > 0) for (let k = await ayrildigiKardesKol(db, uretimEmriId); k !== null; k = await ayrildigiKardesKol(db, k.id)) if (!k.katildi) kardesler.push(k.id);
  return [...kardesler, ...ustler];
}
export const birimi = async (db: Db, uretimEmriId: number): Promise<number[]> => [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)];
export async function birimPaylariOku(db: Db, birim: readonly number[], malzemeId: number): Promise<{ gelen: Map<number | null, bigint>; giden: Map<number | null, bigint> }> {
  return birimPaylari(birim, (await sorgular.ellePaylari(db, birim, malzemeId)).map((p): EllePayi => ({ ...p, miktar: binde(p.miktar) })));
}
// Emre elle verilen hammadde ve bütün net sarfı (katılmış kolları ve bölmede geçen payıyla).
export async function elleSarfi(db: Db, uretimEmriId: number, malzemeId: number): Promise<{ elle: bigint; net: bigint }> {
  const birim = await birimi(db, uretimEmriId);
  const s = await sorgular.emrinStatusuzSarfi(db, birim, malzemeId);
  if (!s.payli) return { elle: binde(s.elle), net: binde(s.net) };
  const { gelen, giden } = await birimPaylariOku(db, birim, malzemeId);
  const pay = (gelen.get(null) ?? 0n) - (giden.get(null) ?? 0n);
  return { elle: binde(s.elle) + pay, net: binde(s.net) + pay };
}
// Emirlere verilmiş malzeme, planlama gözüyle: elle verilenin bölünen işe geçen payı onundur. Maliyet ve sarf fişi hareketi okur, bunu değil.
export async function emirlereVerilen(db: Db, emirler: readonly number[]): Promise<{ emirId: number; malzemeId: number; miktar: string }[]> {
  return emreVerilenler(await sorgular.emirlerinNetSarfi(db, emirler), await sorgular.emirlerinEllePayi(db, emirler));
}
// Kart değiştirmeden önce sorulan: hareketi bu emirde duran ya da bölmede ona geçen miktar, büyüğü.
export async function emirdeKullanilan(db: Db, uretimEmriId: number, malzemeId: number): Promise<string> {
  const oku = (l: readonly { malzemeId: number; miktar: string }[]): bigint => binde(l.find((x) => x.malzemeId === malzemeId)?.miktar ?? '0');
  return bindenMetin(enCok(oku(await sorgular.emirlerinNetSarfi(db, [uretimEmriId])), oku(await emirlereVerilen(db, [uretimEmriId]))));
}
// Sayımın hesabı firesiz ihtiyaca bakar (5029): fire payı eklenirse hurda çıkmadan da stoktan o kadar fazla düşülür. Bölmede geçen pay, başlatma
// denetimi ve malzeme isteği fireli ihtiyaçladır.
export const firesizIhtiyac = async (db: Db, uretimEmriId: number): Promise<Map<number, bigint>> =>
  ihtiyacToplami(((await emirlerinFiresizIhtiyaci(db, [uretimEmriId])).get(uretimEmriId) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut })));
// Malzeme bu işler arasında bütün parça olarak mı bölünür (tamBolunur)? emirler: bölünen ile ondan doğanlar; hammaddeyi geçmiş parti reçetesinde
// onu taşımaz.
export async function tamBolunenler(db: Db, emirler: readonly number[], malzemeler: readonly number[]): Promise<(malzemeId: number) => boolean> {
  const kartlar = await malzemeOzetleri(db, [...malzemeler]);
  const adetli = malzemeler.filter((m) => tamBolunur(kartlar.get(m)?.birim ?? null, []));
  if (adetli.length === 0) return () => false;
  const girdiler = [...(await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat())).values()].flatMap((b) => b.girdiler);
  const tam = new Set(adetli.filter((m) => tamBolunur('adet', girdiler.filter((x) => x.malzemeNo === m).map((x) => x.miktar))));
  return (m) => tam.has(m);
}
const hamIhtiyaci = async (db: Db, uretimEmriId: number): Promise<Map<number, bigint>> =>
  ihtiyacToplami(((await emirMalzemeIhtiyaci(db, uretimEmriId)) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut })));

// Emrin kendi üreteceği adet (binde): bütünüyle dağıtılmış emir üretmez.
async function uretilecek(db: Db, uretimEmriId: number): Promise<bigint> {
  const e = await uretimEmriOzeti(db, uretimEmriId);
  return e === null || e.ustKayit ? 0n : BigInt(e.adet) * 1000n;
}
async function altiylaUretilecek(db: Db, uretimEmriId: number): Promise<bigint> {
  let t = 0n;
  const aile = (await bolunmeAileleri(db, [uretimEmriId], true)).filter((u) => !u.iptal);
  for (const kuyruk = [uretimEmriId]; kuyruk.length > 0;) {
    const id = kuyruk.pop()!;
    t += await uretilecek(db, id);
    kuyruk.push(...aile.filter((u) => u.ustId === id).map((u) => u.id));
  }
  return t;
}
// 5103: tekrar adımından bölünen partinin girdisi üstteki hatalı adımındır, parti onu ihtiyaç olarak taşımaz: ihtiyaç partiye eklenir, bölünen
// işinkinden düşülür.
async function tekrardaCekilecek(db: Db, uretimEmriId: number): Promise<Map<number, bigint>> {
  const sonuc = new Map<number, bigint>();
  const bilgiler = await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? []);
  const kendi = new Set([...bilgiler.values()].map((b) => b.opNo));
  let yazili: { malzemeNo: number; opNo: number }[] | undefined;
  for (const [id, b] of bilgiler) {
    if (b.zincirDisi || b.yerineOpNo === null || kendi.has(b.yerineOpNo)) continue;
    yazili ??= (await emirlerinFiresizIhtiyaci(db, [uretimEmriId])).get(uretimEmriId) ?? [];
    const adet = await uretilecek(db, uretimEmriId) * BigInt(await adimdakiAdet(db, id, 1));
    // 5085: hatalı parçanın kolunda tekrar adımı malzemesini taşır, ihtiyacı zaten kolundur.
    for (const g of b.girdiler.filter((x) => !yazili!.some((y) => y.malzemeNo === x.malzemeNo && y.opNo === b.opNo))) sonuc.set(g.malzemeNo, (sonuc.get(g.malzemeNo) ?? 0n) + adetMiktari(adet, g.miktar, g.bolen));
  }
  await ondenBolunenin(db, uretimEmriId, bilgiler, sonuc);
  return sonuc;
}
// Malzemesiz dal başından bölünen partinin malzemesi de üst işin adımındadır; o adımı sonradan alan parti ihtiyacını kendi taşır.
async function ondenBolunenin(db: Db, uretimEmriId: number, bilgiler: ReadonlyMap<number, AdimBilgisi>, sonuc: Map<number, bigint>): Promise<void> {
  const emir = await emirOzeti(db, uretimEmriId);
  if (emir === null || emir.malzemeNo === null || emir.ustEmirId === null) return;
  const asil = [...bilgiler].filter(([, b]) => b.onculOpNolari !== null && !b.zincirDisi);
  const ilk = asil.find(([, b]) => b.emirAdimlari.find((a) => asil.some(([, x]) => x.opNo === a.opNo))?.opNo === b.opNo);
  if (ilk === undefined) return;
  const onde = (await dalliTasima(db, emir.malzemeNo, ilk[1], uretimEmriId))?.ondeki ?? null;
  if (onde === null || (await firesizIhtiyac(db, uretimEmriId)).has(onde.malzemeNo)) return;
  const adet = await uretilecek(db, uretimEmriId) * BigInt(await adimdakiAdet(db, ilk[0], 1));
  sonuc.set(onde.malzemeNo, (sonuc.get(onde.malzemeNo) ?? 0n) + adetMiktari(adet, onde.miktar, onde.bolen));
}
async function tekrarFarki(db: Db, uretimEmriId: number): Promise<Map<number, bigint>> {
  const fark = await tekrardaCekilecek(db, uretimEmriId);
  const birim = await birimi(db, uretimEmriId);
  const aile = (await bolunmeAileleri(db, birim, true)).filter((u) => !u.iptal && !birim.includes(u.id));
  for (const kuyruk = [...birim]; kuyruk.length > 0;) {
    const ustId = kuyruk.pop()!;
    for (const u of aile.filter((x) => x.ustId === ustId)) {
      kuyruk.push(u.id);
      for (const [m, n] of await tekrardaCekilecek(db, u.id)) fark.set(m, (fark.get(m) ?? 0n) - n);
    }
  }
  return fark;
}
const farkla = (ihtiyac: ReadonlyMap<number, bigint>, fark: ReadonlyMap<number, bigint>): Map<number, bigint> => {
  const sonuc = new Map(ihtiyac);
  for (const [m, n] of fark) if (sonuc.has(m) || n > 0n) sonuc.set(m, sifirdan((sonuc.get(m) ?? 0n) + n));
  return sonuc;
};
// Zincir hesabı olmayan sayımın (dallı rota, taşınan olmayan girdi) ihtiyacı.
export const sayimIhtiyaci = async (db: Db, uretimEmriId: number): Promise<Map<number, bigint>> => farkla(await firesizIhtiyac(db, uretimEmriId), await tekrarFarki(db, uretimEmriId));

// Bölünen işin ilk adımı, üstün zincirinde hammaddenin hâlâ hammadde olduğu bir adımdan sonra mı? Malzemenin girdiği adımın önünde (5470)
// bölünen iş malzemeyi ancak o adım kendisindeyse taşır.
async function hamGecer(db: Db, uretimEmriId: number, malzemeId: number, ustAdimlari: readonly HavuzAdimi[], malzemeli: (opNo: number) => boolean): Promise<boolean> {
  const idler = (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  const bilgiler = [...(await adimBilgileri(db, idler)).values()], ilk = bilgiler[0]?.emirAdimlari[0]?.opNo;
  // Kolun başına eklenen kalite ve rework adımı üstte yoktur; parçanın yeri kolun rotadaki ilk adımından okunur.
  const asil = bilgiler[0]?.emirAdimlari.find((a) => bilgiler.find((b) => b.opNo === a.opNo)?.zincirDisi !== true)?.opNo;
  const onde = ustAdimlari.findIndex((a) => a.opNo === asil);
  const giren = ustAdimlari.findIndex((a) => malzemeli(a.opNo));
  if (onde >= 0 && onde < giren) return !(await firesizIhtiyac(db, uretimEmriId)).has(malzemeId);
  // Malzemenin girdiği adımdan bölünen iş ihtiyacını o adımla kendisi taşır.
  const sira = ustAdimlari.findIndex((a) => a.opNo === ilk);
  return sira > 0 && sira > giren && ustAdimlari[sira]!.zincirde && ustAdimlari[sira]!.kaynak === null;
}

type Statu = (opNo: number) => Promise<number | null>;
// Yazarken statü satırı yoksa açılır; okurken açılmaz, açılmamış statüde stok yoktur ve hiçbir havuzla karışmaz.
const statuOku = (db: Db, malzemeNo: number, uretimEmriId: number, yalnizOku: boolean): Statu => async (opNo) => {
  if (!yalnizOku) return adimStatusu === null ? null : adimStatusu(db, { malzemeNo, opNo, uretimEmriId });
  const s = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo, uretimEmriId });
  return s === 'acilmamis' ? -opNo : s;
};

const sayimEkle = (sayilan: ElleZinciri['sayilan'], opNo: number, s: { saglam: bigint; hurda: bigint }): void => {
  const once = sayilan.get(opNo) ?? { saglam: 0n, hurda: 0n };
  sayilan.set(opNo, { saglam: once.saglam + s.saglam, hurda: once.hurda + s.hurda });
};
async function sayilanlar(db: Db, birim: readonly number[], bilgiler: ReadonlyMap<number, AdimBilgisi>): Promise<ElleZinciri['sayilan']> {
  const adetler = await aralikAdetleri(db, 'is_emri', [...bilgiler.keys()], '-infinity', 'infinity');
  const kararlar = [...(await adimKararSayaclari(db, birim)).values()].flat();
  const sayilan: ElleZinciri['sayilan'] = new Map();
  // Kola elle eklenen adım, ana işin hatalı parça için açılan adımıyla aynı numarayı almış olabilir: o adımın sayılanı değildir (5103).
  const anaEklenen = new Set([...bilgiler.values()].filter((b) => b.uretimEmriId === birim[0] && (b.zincirDisi || b.yerineOpNo !== null)).map((b) => b.opNo));
  const anaAdimlar = [...bilgiler].filter(([, b]) => b.uretimEmriId === birim[0] && !b.zincirDisi && b.yerineOpNo === null).sort(([, a], [, b]) => a.opNo - b.opNo);
  // 5085: katılmış kolun adımı işin hangi adımıysa onun sayımıdır; tekrar adımından ayrılan kolun op numarası asıl adımınkinden ayrıdır.
  const isteki = new Map(birim.length < 2 ? [] : (await istekiAdimlar(db, birim[0]!, [...bilgiler].filter(([, b]) => b.uretimEmriId !== birim[0]).map(([id]) => id))).map((a) => [a.isEmriId, a.opNo]));
  for (const [id, bilgi] of bilgiler) {
    if (bilgi.uretimEmriId !== birim[0] && !bilgi.zincirDisi && bilgi.yerineOpNo === null && anaEklenen.has(bilgi.opNo)) continue;
    // Katılmış kolun kalite ve rework adımı birimin adımı değildir (op numarası çakışabilir); hurdası parçanın geldiği hâldendir: sonraki adımın.
    // Hepsi hurda olan kolda sonraki adım kalmaz: ana işin, parçanın geçtiklerinden sonraki ilk adımınındır (5090).
    const yabanci = bilgi.zincirDisi && bilgi.uretimEmriId !== birim[0];
    const sonraki = !yabanci ? undefined : bilgi.emirAdimlari.slice(bilgi.emirAdimlari.findIndex((a) => a.opNo === bilgi.opNo) + 1)
      .flatMap((a) => [...bilgiler].filter(([, b]) => b.uretimEmriId === bilgi.uretimEmriId && b.opNo === a.opNo && !b.zincirDisi))[0]
      ?? anaAdimlar.find(([, b]) => !bilgi.oncekiOpNolari.includes(b.opNo));
    // Tekrar adımından yeniden ayrılan parçanın önünde hatalı adım da görünür; hurdası yine o adımındır (5118).
    const hataliOp = yabanci && (adetler.get(id)?.hurda ?? 0) > 0 ? (await reworkYerleri(db, birim))(id, bilgi) : null;
    const opNo = yabanci ? hataliOp ?? (sonraki === undefined ? bilgi.opNo : isteki.get(sonraki[0]) ?? sonraki[1].opNo)
      : isteki.get(id) ?? (bilgi.zincirDisi ? null : bilgi.yerineOpNo) ?? bilgi.opNo;
    const k = kararlar.find((x) => x.isEmriId === id);
    const a = adetler.get(id);
    const saglam = BigInt((a?.saglam ?? 0) + (k?.kararBekliyor ?? 0) + (k?.red ?? 0)) * 1000n;
    // Aynı op numarasında birden çok iş emri (pay, katılan kol) toplanır.
    sayimEkle(sayilan, opNo, { saglam: bilgi.zincirDisi ? 0n : saglam, hurda: BigInt(a?.hurda ?? 0) * 1000n });
    // Kabul edilen hatalı parça hatalı adımı kalite kararıyla geçti: sağlamı o adımındır (5058).
    if (bilgi.zincirDisi && bilgi.yerineOpNo !== null) sayimEkle(sayilan, bilgi.yerineOpNo, { saglam, hurda: 0n });
  }
  return sayilan;
}

// Dal başındaki hatalı adımın yerine tekrarı geçince ya da parti rework ve tekrar adımından bölününce (5103) yolda yalnız tekrar durur;
// sayılanı hatalı adımın numarasında toplanmıştır.
function tekraraTasi(sayilan: ElleZinciri['sayilan'], yolda: ReadonlySet<number>, kendi: readonly AdimBilgisi[]): (opNo: number) => number {
  const yeri = new Map(kendi.flatMap((b) => (b.zincirDisi || b.yerineOpNo === null || yolda.has(b.yerineOpNo) || !yolda.has(b.opNo) ? [] : [[b.yerineOpNo, b.opNo] as const])));
  for (const [opNo, tekrar] of yeri) {
    const s = sayilan.get(opNo);
    if (s === undefined) continue;
    sayilan.delete(opNo);
    sayimEkle(sayilan, tekrar, s);
  }
  return (opNo) => yeri.get(opNo) ?? opNo;
}

// Kolda kabul edilen parça hatalı adımı kalite kararıyla geçti, adım koldan silindi (4694). Malzemenin yolu yine o adımdan sürer: kalite
// adımının arkasına konur, sayılanı zaten onun numarasındadır (5091).
function kabulleGecilen(adimlar: AdimBilgisi['emirAdimlari'], kendi: readonly AdimBilgisi[]): { opNo: number; adimlar: AdimBilgisi['emirAdimlari'] } | null {
  const kalite = kendi.find((b) => b.zincirDisi && b.yerineOpNo !== null && !adimlar.some((a) => a.opNo === b.yerineOpNo));
  const yer = adimlar.findIndex((a) => a.opNo === kalite?.opNo);
  if (kalite?.yerineOpNo == null || yer < 0) return null;
  return { opNo: kalite.yerineOpNo, adimlar: adimlar.toSpliced(yer + 1, 0, { ...adimlar[yer]!, opNo: kalite.yerineOpNo, girdiler: [] }) };
}

// Üst işin zinciri aynı dalın yoludur.
const dalEki = (z: ElleZinciri): { fasonda?: true; dalOp?: number } => (z.dalOp === null ? {} : { fasonda: true, dalOp: z.dalOp });

// Dallı rotada elle verilen sayımda emir geneli birikimle düşülür (adimPlaniKur); hâl hâl hesap yalnız fasona giden parça için, o dalın
// yolunda kurulur (5019 A4).
// kilitle: yazan yol; verilmezse yalnız okur. opNo: hesabı isteyen adım (bilgi verilmezse emrin ilk adımı).
// Dal başka işten sorulur: tekrar adımının numarası yalnız kendi işindedir, aradaki ortak ad hatalı adımın numarasıdır (5197).
const dalAdi = (opNo: number | undefined, kendi: readonly AdimBilgisi[]): number | null => (opNo === undefined ? null : kendi.find((b) => b.opNo === opNo)?.yerineOpNo ?? opNo);
const dalAdimi = (dalOp: number, bilgi: AdimBilgisi, kendi: readonly AdimBilgisi[]): number =>
  (bilgi.emirAdimlari.some((a) => a.opNo === dalOp) ? dalOp : kendi.find((b) => !b.zincirDisi && b.yerineOpNo === dalOp)?.opNo ?? dalOp);
export async function zinciriKur(db: Db, uretimEmriId: number, urunNo: number, g: { bilgi?: AdimBilgisi; malzemeId?: number; kilitle: boolean; yalnizOku: boolean; fasonda?: true; dalOp?: number }): Promise<ElleZinciri | null> {
  if (g.bilgi !== undefined && ((g.bilgi.onculOpNolari !== null && g.fasonda !== true) || g.bilgi.tasinan === null)) return null;
  const birim = await birimi(db, uretimEmriId);
  const ustler = await ustEmirleri(db, uretimEmriId);
  const aranan = g.malzemeId ?? g.bilgi?.tasinan?.malzemeNo;
  if (!(await sorgular.elleMalzemeleri(db, [...birim, ...ustler])).some((x) => x.malzemeId === aranan)) return null;
  // Kilitten sonra yeniden okunur.
  const saglayanlar = await saglayanEmirler(db, uretimEmriId, ustler);
  if (g.kilitle) await elleHavuzuKilidi(db, [uretimEmriId, ...saglayanlar]);
  const idler = [...(await emirlerinIsEmriIdleri(db, birim)).values()].flat();
  const bilgiler = await adimBilgileri(db, idler);
  const kendi = [...bilgiler.values()].filter((b) => b.uretimEmriId === uretimEmriId);
  const bilgi = g.bilgi ?? kendi[0];
  if (bilgi === undefined || bilgi.tasinan === null) return null;
  const dalli = bilgi.onculOpNolari !== null;
  if (dalli && g.fasonda !== true) return null;
  const yol = !dalli || (await emirDugumleri(db, uretimEmriId)).size > 0 ? null : dalYolu(bilgi.emirAdimlari, dalAdimi(g.dalOp ?? bilgi.opNo, bilgi, kendi));
  if (dalli && yol === null) return null;
  const tasinan: ReceteGirdisi = yol === null ? bilgi.tasinan : yol.girdi;
  if (tasinan.malzemeNo !== aranan) return null;
  const malzemeId = aranan;
  const gecilen = yol === null ? kabulleGecilen(bilgi.emirAdimlari, kendi) : null;
  const yolAdimlari = yol === null ? gecilen?.adimlar ?? bilgi.emirAdimlari : yol.adimlar.filter((a) => a.miras === undefined);
  const statuOf = statuOku(db, urunNo, uretimEmriId, g.yalnizOku);
  const ciktiVar = async (opNo: number): Promise<boolean> => adimCiktisi !== null && (await adimCiktisi(db, { malzemeNo: urunNo, opNo, uretimEmriId })) !== null;
  // İlk adımın öncekileri üst emirlerin adımlarıdır; op numarası kendi adımıyla aynı olabilir (hatalı parça kolunun kalite adımı).
  const ilkAdim = kendi.find((b) => b.opNo === bilgi.emirAdimlari[0]?.opNo);
  const tumOncekiler = yol !== null ? yol.adimlar.filter((a) => a.miras !== undefined).map((a) => a.opNo) : ilkAdim === undefined ? [] : parcaOncekileri(ilkAdim);
  // Malzemesi yazılı adım; kabulle geçilen hatalı adım kolda yoktur, önceki listesinden okunur.
  const malzemeli = (opNo: number): boolean => (kendi.find((b) => b.opNo === opNo)?.girdiler.length ?? 0) > 0 || (gecilen?.opNo === opNo && kendi.some((b) => b.oncekiMalzemeli[b.oncekiOpNolari.indexOf(opNo)] === true));
  const oncekiler = gecilen === null || !tumOncekiler.includes(gecilen.opNo) ? tumOncekiler : tumOncekiler.slice(0, tumOncekiler.indexOf(gecilen.opNo));
  // Çıktılı adımdan sonra taşınan malzeme artık yoktur.
  for (const op of oncekiler) if (await ciktiVar(op)) return null;
  // 5103: ilk adımın rework ya da tekrarından bölünen parti hiçbir adımdan geçmemiştir ve ihtiyaç taşımaz: hammaddeyi üstünkünden kullanır.
  const hamdanBolundu = yol === null && gecilen === null && ustler.length > 0 && oncekiler.length === 0 && (await firesizIhtiyac(db, uretimEmriId)).get(malzemeId) === undefined;
  const miras = hamdanBolundu ? { havuz: null } : ustler.length === 0 || oncekiler.length === 0 ? null : { havuz: await statuOf(oncekiler.at(-1)!) };
  const s = await sorgular.emrinStatusuzSarfi(db, birim, malzemeId);
  const { gelen, giden } = await birimPaylariOku(db, birim, malzemeId);
  const elle = binde(s.elle) + (gelen.get(null) ?? 0n) - (giden.get(null) ?? 0n);
  // Fasonda üst işin zinciri, elle verileninin hepsi bölünenlere geçmişken de gerekir: geçen pay ondan geri alınır.
  if (miras === null && elle <= 0n && (g.fasonda !== true || g.bilgi !== undefined)) return null;
  const kendiIhtiyaci = (await firesizIhtiyac(db, uretimEmriId)).get(malzemeId)
    ?? (gecilen !== null && oncekiler.length === 0 ? adetMiktari(await uretilecek(db, uretimEmriId), tasinan.miktar, tasinan.bolen) : null);
  if (miras === null && kendiIhtiyaci === null) return null;
  const sonrakilerHalsiz = async (l: readonly { opNo: number; girdiler: readonly unknown[] }[]): Promise<boolean> => {
    for (const a of l) if (a.girdiler.length > 0 || await statuOf(a.opNo) !== null) return false;
    return true;
  };
  const adimlar: HavuzAdimi[] = [];
  let kaynak: number | null = miras?.havuz ?? null;
  let zincirde = true;
  // 5470: malzemesi yazılı ilk adıma kadar parça başlamamıştır; önündeki adım havuzdan yalnız hurdasıyla çeker, hâl değiştirmez.
  let basladi = yol !== null || (hamdanBolundu ? false : miras !== null || !yolAdimlari.some((a) => malzemeli(a.opNo)));
  // Asıl adımın çektiği hâl; ilk asıl adıma kadar yok.
  let asilHal: number | null | undefined;
  const beslenen = new Set<number | null>([null, kaynak]);
  // Hatalı parça için adımın arkasına kalite, rework ve tekrar adımı eklenir (5073, 5086): parça o adımdan geçmemiştir, eklenenler onun geldiği
  // hâlden çeker; son adımın arkasındaysalar da parçayı son adım tüketir.
  // Yolda hatalı adım yoksa yerini tekrarı almıştır (tekraraTasi): tekrar asıl adımdır.
  const eklenen = (opNo: number): boolean => {
    const b = kendi.find((x) => x.opNo === opNo);
    return b !== undefined && (b.zincirDisi || (b.yerineOpNo !== null && yolAdimlari.some((a) => a.opNo === b.yerineOpNo)));
  };
  const sonSira = yolAdimlari.findLastIndex((a) => !eklenen(a.opNo));
  // Üste katılacak kolun son adımı rotanın son adımı değildir; bunu kolun fiilen en arkadaki adımı bilir.
  const katilacak = kendi.find((b) => b.opNo === yolAdimlari.at(-1)?.opNo)?.sonAdim === false;
  for (const [i, a] of yolAdimlari.entries()) {
    const adim = kendi.find((b) => b.opNo === a.opNo);
    if (asilHal !== undefined && eklenen(a.opNo)) {
      adimlar.push({ opNo: a.opNo, zincirde: true, kaynak: asilHal, hedef: asilHal, girdiler: a.girdiler, ...(yol === null ? {} : { oran: gelenOrani(yol.adimlar[0]!, a) }) });
      continue;
    }
    const son = i === (sonSira < 0 ? yolAdimlari.length - 1 : sonSira) && (yol?.birlesir === true || miras === null || !katilacak);
    const cikti = !son && zincirde && await ciktiVar(a.opNo);
    // Hatalı parçanın kalite ve rework adımı parçanın hâlini değiştirmez; hurdası parçanın geldiği hâlden çeker.
    basladi ||= cikti || malzemeli(a.opNo);
    let hedef: HavuzAdimi['hedef'] = !basladi ? kaynak : son || cikti ? 'tuketim' : !zincirde ? null : adim?.zincirDisi === true ? kaynak : await statuOf(a.opNo);
    // Son üretim adımının arkasında yalnız kontrol adımı varsa (eski kontrol modeli) parçayı son üretim adımı tüketir; hâli yoktur.
    if (g.fasonda === true && zincirde && hedef === null && kaynak !== null && await sonrakilerHalsiz(yolAdimlari.slice(i + 1))) hedef = 'tuketim';
    if (zincirde && hedef !== 'tuketim' && hedef !== kaynak) {
      if (beslenen.has(hedef)) return null;
      beslenen.add(hedef);
    }
    adimlar.push({ opNo: a.opNo, zincirde, kaynak, hedef, girdiler: a.girdiler, ...(yol === null ? {} : { oran: gelenOrani(yol.adimlar[0]!, a) }) });
    if (!eklenen(a.opNo)) asilHal = zincirde ? kaynak : undefined;
    if (hedef === 'tuketim') zincirde = false; else kaynak = hedef;
  }
  const zincirdekiler = adimlar.filter((a) => kendi.find((b) => b.opNo === a.opNo)?.zincirDisi !== true);
  const ilkOpNo = (zincirdekiler.find((a) => yol === null && malzemeli(a.opNo)) ?? zincirdekiler[0])?.opNo ?? null;
  const cocuklar = (await bolunmeAileleri(db, birim, true)).filter((u) => u.ustId !== null && birim.includes(u.ustId) && !birim.includes(u.id) && !u.iptal);
  const firePayi = kendiIhtiyaci === null ? 0n : ((await hamIhtiyaci(db, uretimEmriId)).get(malzemeId) ?? 0n) - kendiIhtiyaci;
  let ihtiyac = kendiIhtiyaci ?? 0n;
  const dalBasindaUretilecek = async (): Promise<bigint> => {
    const ilk = yol === null ? undefined : [...bilgiler].find(([, b]) => b.uretimEmriId === uretimEmriId && b.opNo === adimlar[0]?.opNo)?.[0];
    const adet = await uretilecek(db, uretimEmriId);
    return ilk === undefined ? adet : adet * BigInt(await adimdakiAdet(db, ilk, 1));
  };
  // Üstün adımları hammaddeyi hâl değiştirmeden geçirdiyse bölünen işin kopyasında ihtiyaç yazmaz (üstünkündedir); adedinden bulunur.
  if (miras !== null) { if (miras.havuz === null) ihtiyac += birikimliMiktar(await dalBasindaUretilecek(), 0n, tasinan.miktar, tasinan.bolen, adimlar[0]?.oran); }
  else for (const c of cocuklar) if (await hamGecer(db, c.id, malzemeId, adimlar, malzemeli)) ihtiyac -= adetMiktari(await altiylaUretilecek(db, c.id), tasinan.miktar, tasinan.bolen);
  const sayilan = await sayilanlar(db, birim, bilgiler);
  const yeri = tekraraTasi(sayilan, new Set(adimlar.map((a) => a.opNo)), kendi);
  return {
    uretimEmriId, malzemeId, tasinan, opNo: yeri((bilgi.zincirDisi ? null : bilgi.yerineOpNo) ?? bilgi.opNo), ilkOpNo, adimlar, sayilan, birim, ustler, saglayanlar, cocuklu: cocuklar.length > 0,
    elle, ihtiyac: sifirdan(ihtiyac), fireli: sifirdan(ihtiyac + firePayi), gelen, giden, miras, dalOp: dalAdi(yol?.adimlar[0]!.opNo, kendi),
  };
}
const parcaMiktari = (z: ElleZinciri, a: HavuzAdimi, adet: bigint): bigint => birikimliMiktar(adet, 0n, z.tasinan.miktar, z.tasinan.bolen, a.oran);
// Havuzdan çeken sayımların toplam payı (bu sayım dahil; sayım satırı olaydan önce yazılır). Zincirdeki adım sağlamıyla (kaynağı hedefinden
// ayrıysa) ve hurdasıyla kaynağından çeker; statüsüz havuzdan ayrıca adımların taşınan dışındaki aynı malzemeli girdileri sağlamla çeker.
export function havuzSayilani(z: ElleZinciri, havuz: number | null): bigint {
  let t = 0n;
  for (const a of z.adimlar) {
    const s = z.sayilan.get(a.opNo) ?? { saglam: 0n, hurda: 0n };
    if (havuz === null) {
      // Bölünen işte zincirin ilk girdisi üst emirde çekilmiştir; buradaki aynı malzemeli girdi ayrı bir girdidir.
      let tasinanAtlandi = a.opNo !== z.ilkOpNo || z.miras !== null;
      for (const g of a.girdiler) {
        if (g.malzemeNo !== z.malzemeId) continue;
        if (!tasinanAtlandi) { tasinanAtlandi = true; continue; }
        t += adetMiktari(s.saglam, g.miktar, g.bolen);
      }
    }
    if (!a.zincirde || a.kaynak !== havuz) continue;
    if (a.hedef !== a.kaynak) t += parcaMiktari(z, a, s.saglam);
    t += parcaMiktari(z, a, s.hurda);
  }
  return t;
}

// 5758: işin kendi satırında kırmızıya alınan parça bu havuzda durur ama kullanılamaz: işin payından çıkmış ve kullanılmış sayılır. Sayılmasaydı
// sayım onu stokta bekler, elle verilenin kalanını saklar ve dururdu.
export async function kirmizidakiPay(db: Db, birim: readonly number[], malzemeId: number, havuz: number | null): Promise<bigint> {
  const kayitlar = (await reddedilenHatalilar(db, birim)).map((k) => k.kayitId);
  const kirmizi = (await sorgular.ayrilanReddiCikanlari(db, kayitlar, [malzemeId])).reduce((t, c) => (c.statuId === havuz ? t + binde(c.kirmizi) : t), 0n);
  return kirmizi === 0n ? 0n : sifirdan(kirmizi - binde(await sorgular.kirmizidanElleCikan(db, birim, malzemeId, havuz)));
}
// 5735: reddedilen parçanın adedi işe geri döner, malzemesi hatalı lotunda kalır: işin payından kullanılmıştır, yerine elle verilenden saklanmaz.
async function reddedilenPay(db: Db, birim: readonly number[], malzemeId: number, havuz: number | null): Promise<bigint> {
  const paylar = await sorgular.ayrilanPaylar(db, birim, malzemeId, havuz);
  if (paylar.length === 0) return 0n;
  const red = new Set((await hataliGirdileri(db, paylar.map((p) => p.kayitId))).filter((k) => k.karar === 'red').map((k) => k.id));
  return paylar.reduce((t, p) => (red.has(p.kayitId) ? t + binde(p.miktar) : t), 0n);
}

// 5739: işten hatalı ayrılıp kararı verilen parçaların bu hâlden çektiği. Üretim lotu akışı kapalıyken parça önce gitmiş, iş sonra saymışsa işin
// ayrılanı giden parçayı da içerir; iş onu bir daha beklemez.
export async function ayrilanlarinCektigi(db: Db, birim: readonly number[], malzemeId: number, statuId: number): Promise<bigint> {
  const altlar = (await bolunmeAileleri(db, birim, true)).filter((x) => !birim.includes(x.id) && ((x.ustId !== null && birim.includes(x.ustId)) || (x.ayrildigiEmirId != null && birim.includes(x.ayrildigiEmirId)))).map((x) => x.id);
  const kollar = altlar.length === 0 ? [] : [...new Set((await hataliKolKararlari(db, altlar)).map((k) => k.kolId))];
  if (kollar.length === 0) return 0n;
  return sifirdan(havuzAkisi((await sorgular.emrinHavuzAkisi(db, kollar, malzemeId)).map((x) => ({ ...x, miktar: binde(x.miktar) })), statuId).cekilen);
}
export interface HavuzDurumu { havuz: number | null; kota: bigint; cekilen: bigint; sayilan: bigint; giren: bigint; gecen: bigint }
// yalnizSayilan: elle giriş yolunda da yalnız besleyen adımın sayılmışı geçmiş sayılır.
// kota: sayımın önce gerçek stoktan alacağı; gecen: ondan sonra elle verilenden karşılanabilecek (yalnız birimin kendisindeki).
export async function havuzDurumu(db: Db, z: ElleZinciri, havuz: number | null, yalnizSayilan = false): Promise<HavuzDurumu | null> {
  const besleyen = havuz === null ? undefined : z.adimlar.find((a) => a.zincirde && a.hedef === havuz && a.kaynak !== havuz);
  const mirastan = besleyen === undefined && havuz !== null;
  if (mirastan && z.miras?.havuz !== havuz) return null;
  const akis = havuzAkisi((await sorgular.emrinHavuzAkisi(db, z.birim, z.malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) })), havuz, besleyen?.kaynak);
  const red = await reddedilenPay(db, z.birim, z.malzemeId, havuz), kirmizi = await kirmizidakiPay(db, z.birim, z.malzemeId, havuz);
  const { giren } = akis, cekilen = akis.cekilen + red + kirmizi, sayilan = havuzSayilani(z, havuz) + red + kirmizi;
  if (havuz === null) return { havuz, kota: sifirdan(z.ihtiyac - z.elle), cekilen, sayilan, giren, gecen: z.elle };
  const ayrilan = async (emirler: readonly number[]): Promise<bigint> => {
    const l = await acikRezerveler(db, z.malzemeId, havuz);
    return emirler.reduce((t, id) => t + (l.get(id) ?? 0n), 0n);
  };
  const verilen = z.giden.get(havuz) ?? 0n;
  // Bölünen işin stoktan beklediği, ona ve üstlerine bu hâlde ayrılmış parçadır (sayım üstün ayrılanını kola geçirir: ustPayiniGecir).
  // Retten dönen adede ayrılan, kırmızı lotta kalan payı da içerir; o pay kotaya ikinci kez eklenmez.
  if (mirastan) return { havuz, kota: akis.cekilen + kirmizi + await ayrilan([z.uretimEmriId, ...z.ustler]), cekilen, sayilan, giren, gecen: mirasElle(z, havuz) };
  // 4275 D2c: elle giriş önceki adım sayılmadan gelebilir; besleyenin henüz geçirmediği elle verilen de bu havuzdan geçmiş sayılır
  // (üst sınır elle verilen). Sayılmasaydı ara adımın elle eksisi geç gelen sayımın mahsup ettiği kadar kalıcı kalırdı.
  const gecen = !yalnizSayilan && elleKanalindaMi(db) ? (z.miras === null || z.miras.havuz === null ? z.elle : mirasElle(z, z.miras.havuz)) - verilen
    : parcaMiktari(z, besleyen!, z.sayilan.get(besleyen!.opNo)?.saglam ?? 0n) - giren - verilen + (z.gelen.get(havuz) ?? 0n);
  // Havuza girenin bir kısmı bölünen işe ayrıldıysa emir onu kullanmaz: kota kendisine kalandır.
  const kota = z.cocuklu ? enAzi(enAzi(giren, akis.cekilen + kirmizi + await ayrilan([z.uretimEmriId])), sifirdan(giren - await ayrilanlarinCektigi(db, z.birim, z.malzemeId, havuz))) : giren;
  return { havuz, kota, cekilen, sayilan, giren, gecen: sifirdan(gecen) };
}
// Bölünen işin geldiği hâldeki elle verileni: sayımlarında üstten aldığı ve (kendi hammadde ihtiyacından artan) kendisine verilen.
const mirasElle = (z: ElleZinciri, havuz: number): bigint => sifirdan(z.elle - z.ihtiyac) + (z.gelen.get(havuz) ?? 0n) - (z.giden.get(havuz) ?? 0n);
export const kullanilan = (d: HavuzDurumu): bigint => sifirdan(d.sayilan - enCok(d.cekilen, 0n));
// Geri alınmış elle verilen parçaya geçmiş görünse de verilmez: emirde duran toplam (bölünenlere geçen düşülmüş) sınırdır.
const kullanilmayan = (z: ElleZinciri, d: HavuzDurumu): bigint => {
  // 5763: sonraki hâllerden verilen, bu hâlden sayımla geçmiştir: kullanılanın içindedir, eldekinden bir daha düşülmez.
  let sonra = 0n;
  const cekilenHal = z.adimlar.findIndex((a) => a.zincirde && a.kaynak === d.havuz && a.hedef !== d.havuz);
  if (cekilenHal >= 0) for (const a of z.adimlar.slice(cekilenHal)) if (a.zincirde && a.hedef !== 'tuketim' && a.hedef !== a.kaynak) sonra += z.giden.get(a.hedef) ?? 0n;
  const eldeki = z.elle + payToplami(z.gelen) - (z.gelen.get(null) ?? 0n) - (payToplami(z.giden) - (z.giden.get(null) ?? 0n)) + sonra;
  return sifirdan(enAzi(d.gecen, eldeki) - enCok(kullanilan(d), sonra));
};

// 5739: hatalı parça ayrıldığı işindir. O iş bölümse ve parçayı bu hâle daha geçirmemişse, üst işin geçirdiği elle verilen ona sayılmaz: sayılsaydı
// bölümün kendi sayımına yetmezdi. Döner: bölümün bu hâle geçirip kullanmadığı.
async function ayiraninGecirdigi(db: Db, z: ElleZinciri, havuz: number, urunNo: number, yalnizOku: boolean): Promise<{ veren: number | null; gecirdigi: bigint }> {
  const sinirsiz = { veren: null, gecirdigi: 1n << 62n };
  if (z.ustler.length < 2) return sinirsiz;
  const veren = (await bolunmeAileleri(db, [z.uretimEmriId], true)).find((x) => x.id === z.uretimEmriId)?.ayrildigiEmirId ?? null;
  const v = veren === null || !z.ustler.includes(veren) ? null : await zinciriKur(db, veren, urunNo, { malzemeId: z.malzemeId, kilitle: false, yalnizOku, ...dalEki(z) });
  const besleyen = v?.adimlar.find((a) => a.zincirde && a.hedef === havuz && a.kaynak !== havuz);
  if (v === null || besleyen === undefined) return sinirsiz;
  // 5779: ayıran işin bu hâlde stokta duran parçası karara stoktan gider; elle verilenden ikinci kez karşılanmaz.
  const stokta = havuzAkisi((await sorgular.emrinHavuzAkisi(db, v.birim, z.malzemeId)).map((x) => ({ ...x, miktar: binde(x.miktar) })), havuz);
  return { veren, gecirdigi: sifirdan(parcaMiktari(v, besleyen, v.sayilan.get(besleyen.opNo)?.saglam ?? 0n) - havuzSayilani(v, havuz) - (v.giden.get(havuz) ?? 0n) - sifirdan(stokta.giren - stokta.cekilen)) };
}
// Üst emirlerin bu hâldeki kullanılmamış elle verileni, en yakından.
async function usttekiKullanilmayan(db: Db, z: ElleZinciri, havuz: number, urunNo: number, yalnizOku: boolean, yalnizSayilan = false): Promise<{ emirId: number; olan: bigint }[]> {
  const sonuc: { emirId: number; olan: bigint }[] = [];
  const { veren, gecirdigi } = await ayiraninGecirdigi(db, z, havuz, urunNo, yalnizOku);
  for (const emirId of z.saglayanlar) {
    const ust = await zinciriKur(db, emirId, urunNo, { malzemeId: z.malzemeId, kilitle: false, yalnizOku, ...dalEki(z) });
    const d = ust === null ? null : await havuzDurumu(db, ust, havuz, yalnizSayilan);
    if (ust === null || d === null) continue;
    sonuc.push({ emirId, olan: emirId === veren ? kullanilmayan(ust, d) : enAzi(kullanilmayan(ust, d), gecirdigi) });
  }
  return sonuc;
}

export const elleZinciri = (db: Db, uretimEmriId: number, urunNo: number, bilgi: AdimBilgisi): Promise<ElleZinciri | null> =>
  zinciriKur(db, uretimEmriId, urunNo, { bilgi, kilitle: true, yalnizOku: false });

// Bu sayımın havuz payının mahsubu (ileri) ya da geri verilmeyecek kısmı (geri). Malzeme zincirin taşınanı değilse ya da bu adım o havuzdan
// çekmiyorsa null: eski yol geçerlidir. enCok: geri almada mahsubun üst sınırı (kalanı parçanın kendisi olarak döner, enAzGeriPayi). Üst emrin elle verileninden karşılanan (ve geri almada ona dönen) kısım pay kaydıyla yazılır.
export async function havuzMahsubu(
  db: Db, y: { kisiId: number; malzemeId: number }, z: ElleZinciri | null, malzemeId: number, havuz: number | null, q: bigint, yon: 'ileri' | 'geri', enCok = q,
): Promise<bigint | null> {
  if (z === null || malzemeId !== z.malzemeId || q <= 0n) return null;
  const bu = z.adimlar.find((a) => a.opNo === z.opNo);
  const cekiyor = bu !== undefined && ((bu.zincirde && bu.kaynak === havuz) || (havuz === null && bu.girdiler.some((g) => g.malzemeNo === malzemeId)));
  if (!cekiyor) return null;
  const d = await havuzDurumu(db, z, havuz);
  if (d === null) return null;
  const mirastan = havuz !== null && z.miras?.havuz === havuz;
  const yaz = (l: readonly { emirId: number; miktar: bigint }[], geri: boolean) => paylariYaz(db, l.map((x) => ({
    malzemeId, statuId: havuz, miktar: x.miktar, geri, kisiId: y.kisiId, neden: geri ? 'Sayım azaldı' : 'Sayımda üst işe elle verilenden',
    ...(geri ? { kaynakEmirId: z.uretimEmriId, hedefEmirId: x.emirId } : { kaynakEmirId: x.emirId, hedefEmirId: z.uretimEmriId }),
  })));
  if (yon === 'geri') {
    // 5106: bölünmüş işte kota öteki üyelerin payını da sayar, fazlanın eksisi kotanın içinde görünür. Geri almada önce o eksi kapanır.
    const eksi = havuz === null || !(mirastan || z.cocuklu) ? 0n
      : (await sorgular.emirlerinAcikEksileri(db, { emirler: [z.uretimEmriId], malzemeId, statuId: havuz, teslimId: null })).reduce((t, x) => (x.cikis === null ? t : t + binde(x.miktar)), 0n)
        + (bu.hedef === 'tuketim' || bu.hedef === havuz ? 0n : binde(await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: z.uretimEmriId, malzemeId, konumId: null, kaynakStatuId: havuz, hedefStatuId: bu.hedef })));
    const kota = enAzi(d.kota, d.cekilen - enAzi(eksi, sifirdan(d.cekilen)));
    const mahsup = enAzi(enCok, havuzGeriPayi({ q, kota, cekilen: d.cekilen, sayilanOnce: d.sayilan + q }));
    if (mirastan && mahsup > 0n) {
      const alinan = await ustlerdenAlinan(db, z, havuz);
      await yaz(siraylaAl(mahsup, z.saglayanlar.map((emirId) => ({ emirId, olan: alinan.get(emirId) ?? 0n })).reverse()), true);
    }
    return mahsup;
  }
  const sayilanOnce = d.sayilan - q;
  const ustte = mirastan ? await usttekiKullanilmayan(db, z, havuz, y.malzemeId, false) : [];
  const elleGecen = d.gecen + ustte.reduce((t, x) => t + x.olan, 0n);
  const hesap = { q, kota: d.kota, cekilen: d.cekilen, elleGecen, sayilanOnce };
  const mahsup = enAzi(havuzPayi(hesap), await fazlaninSiniri(db, z, havuz, y.malzemeId, hesap));
  const kendi = sifirdan(d.gecen - sifirdan(sayilanOnce - d.cekilen));
  if (mahsup > kendi) await yaz(siraylaAl(mahsup - kendi, ustte), false);
  return mahsup;
}
// Emrin bu havuzdan kendi adediyle çekeceği toplam; havuzdan çeken adım yoksa 0.
async function havuzIhtiyaci(db: Db, z: ElleZinciri, havuz: number): Promise<bigint> {
  const a = z.adimlar.find((x) => x.zincirde && x.kaynak === havuz && x.hedef !== havuz);
  return a === undefined ? 0n : parcaMiktari(z, a, await uretilecek(db, z.uretimEmriId));
}
// 5106: bölünmüş işte payından fazla sayanın elle verilenden alabileceği: kendi payından kalan ve ailede kimsenin beklemediği. Payı kadar sayan
// kesilmez. Sınır yoksa fazlayı sayan durmaz, eksik son sayan haklı işte çıkardı. Başkasının beklediği: adedi eksi saydığı eksi onun adına
// ayrılmış stok. Hatalı parça kolu yeni malzeme istemez. Kök emrin elle havuzu kilidi alınmıştır, aile o kilitle sıradadır.
async function fazlaninSiniri(db: Db, z: ElleZinciri, havuz: number | null, urunNo: number, h: { q: bigint; kota: bigint; cekilen: bigint; elleGecen: bigint; sayilanOnce: bigint }): Promise<bigint> {
  if (havuz === null || (z.miras?.havuz !== havuz && !z.cocuklu)) return h.q;
  const hakki = enAzi(h.q, sifirdan(await havuzIhtiyaci(db, z, havuz) - h.sayilanOnce));
  if (hakki === h.q) return h.q;
  const aile = (await bolunmeAileleri(db, [z.uretimEmriId], true)).filter((u) => !u.iptal && !z.birim.includes(u.id)).map((u) => u.id);
  const durumlar = await emirDurumlari(db, aile);
  const ayrilanlar = await acikRezerveler(db, z.malzemeId, havuz);
  let beklenen = 0n;
  for (const id of aile) {
    if (!(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(id) ?? '')) continue;
    const o = await zinciriKur(db, id, urunNo, { malzemeId: z.malzemeId, kilitle: false, yalnizOku: true, ...dalEki(z) });
    if (o === null) continue;
    const kendi = o.miras?.havuz === havuz ? mirasElle(o, havuz) : 0n;
    beklenen += sifirdan(await havuzIhtiyaci(db, o, havuz) - enCok(havuzSayilani(o, havuz), kendi) - (ayrilanlar.get(id) ?? 0n));
  }
  const stoktan = enAzi(h.q, sifirdan(h.kota - h.cekilen));
  const bos = sifirdan(h.elleGecen - sifirdan(h.sayilanOnce - h.cekilen)) - beklenen;
  return enCok(sifirdan(hakki - stoktan), bos);
}
async function ustlerdenAlinan(db: Db, z: ElleZinciri, havuz: number): Promise<Map<number, bigint>> {
  const sonuc = new Map<number, bigint>();
  for (const p of await sorgular.ellePaylari(db, [z.uretimEmriId], z.malzemeId)) {
    if (p.statuId !== havuz) continue;
    if (p.hedefEmirId === z.uretimEmriId && !p.geri) sonuc.set(p.kaynakEmirId, (sonuc.get(p.kaynakEmirId) ?? 0n) + binde(p.miktar));
    if (p.kaynakEmirId === z.uretimEmriId && p.geri) sonuc.set(p.hedefEmirId, (sonuc.get(p.hedefEmirId) ?? 0n) - binde(p.miktar));
  }
  return sonuc;
}
// Bu adımın taşınanı çektiği havuz (hurda için); zincirde değilse undefined.
export const adiminHavuzu = (z: ElleZinciri | null): number | null | undefined => {
  const a = z?.adimlar.find((x) => x.opNo === z.opNo);
  return a?.zincirde === true ? a.kaynak : undefined;
};

interface PayYazimi { malzemeId: number; statuId: number | null; kaynakEmirId: number; hedefEmirId: number; miktar: bigint; geri: boolean; neden: string; kisiId: number }
async function paylariYaz(db: Db, l: readonly PayYazimi[]): Promise<void> {
  for (const p of l) if (p.miktar > 0n) await sorgular.ellePayiYaz(db, { ...p, miktar: bindenMetin(p.miktar) });
}

// ---- 5010: hammaddenin payı bölmede geçer -------------------------------------------------------------------------------------------------
// Emrin bir malzemesinin hammadde hâlindeki durumu. Zincir hesabı yoksa (dallı rota, taşınan olmayan malzeme) sayılan, adımların girdisinden.
// ihtiyac fire payıyladır (bölmede geçen pay, başlatma denetimi); firesiz: sayımın düşeceği.
interface HamDurumu { elle: bigint; ihtiyac: bigint; firesiz: bigint; sayilan: bigint; cekilen: bigint }
async function hamDurumu(db: Db, uretimEmriId: number, malzemeId: number, yalnizOku: boolean): Promise<HamDurumu> {
  const e = await uretimEmriOzeti(db, uretimEmriId);
  const z = e?.malzemeNo == null ? null : await zinciriKur(db, uretimEmriId, e.malzemeNo, { malzemeId, kilitle: false, yalnizOku });
  const ihtiyacsiz = e?.ustKayit === true;
  if (z !== null) {
    const d = (await havuzDurumu(db, z, null))!;
    return { elle: z.elle, ihtiyac: ihtiyacsiz ? 0n : z.fireli, firesiz: ihtiyacsiz ? 0n : z.ihtiyac, sayilan: d.sayilan, cekilen: d.cekilen };
  }
  const birim = await birimi(db, uretimEmriId);
  const bilgiler = await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, birim)).values()].flat());
  const sayimlar = await sayilanlar(db, birim, bilgiler);
  const kendi = [...bilgiler.values()].filter((b) => b.uretimEmriId === uretimEmriId);
  tekraraTasi(sayimlar, new Set(kendi.map((b) => b.opNo)), kendi);
  let sayilan = 0n;
  for (const b of kendi) {
    const s = sayimlar.get(b.opNo);
    for (const g of b.girdiler) if (g.malzemeNo === malzemeId) sayilan += adetMiktari(s?.saglam ?? 0n, g.miktar, g.bolen);
    const h = hurdaninGirdisi(b);
    if (h?.malzemeNo === malzemeId) sayilan += adetMiktari(s?.hurda ?? 0n, h.miktar, h.bolen);
  }
  const { cekilen } = havuzAkisi((await sorgular.emrinHavuzAkisi(db, birim, malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) })), null);
  const fark = await tekrarFarki(db, uretimEmriId);
  const ihtiyaci = (m: ReadonlyMap<number, bigint>): bigint => (ihtiyacsiz ? 0n : farkla(m, fark).get(malzemeId) ?? 0n);
  return { elle: (await elleSarfi(db, uretimEmriId, malzemeId)).elle, ihtiyac: ihtiyaci(await hamIhtiyaci(db, uretimEmriId)), firesiz: ihtiyaci(await firesizIhtiyac(db, uretimEmriId)), sayilan, cekilen };
}
// 5470: malzemenin girdiği adım kola sonradan gelir; o adımdan önce bölünen kolun hammadde payı bölmede geçmiştir. Döner: kolda kullanılmamış duran.
export async function ondenGecenPay(db: Db, ustEmirId: number, kolEmirId: number, opNolari: readonly number[]): Promise<Map<number, bigint>> {
  const sonuc = new Map<number, bigint>();
  for (const b of (await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [kolEmirId])).get(kolEmirId) ?? [])).values()) {
    const dalli = b.onculOpNolari !== null, m = dalli ? b.girdiler[0]?.malzemeNo : b.tasinan?.malzemeNo;
    if (m === undefined || (dalli ? !onuMalzemesiz(b) : parcaOncekileri(b).length > 0) || !opNolari.includes(b.opNo) || !b.girdiler.some((x) => x.malzemeNo === m)) continue;
    await elleHavuzuKilidi(db, [ustEmirId, kolEmirId]);
    sonuc.set(m, hamKullanilmayan(await hamDurumu(db, kolEmirId, m, false)));
  }
  return sonuc;
}
const hamKullanilmayan = (d: HamDurumu): bigint => sifirdan(d.elle - sifirdan(d.sayilan - enCok(d.cekilen, 0n)));

// Emir bölündü: kullanılmamış elle verilen, bölünenlerin hammadde ihtiyacına geçer. Döner: malzeme başına bölünenlerin stoktan beklediği
// (yalnız elle verileni olan malzeme); ayrılan bu ağırlıkla bölünür. Çağıran ayrılan kilidini bundan sonra alır.
// ihtiyac: bölünenin bütünü değil, yalnız verilen ihtiyacı paylaşılır (5022, sonradan eklenen adımlar).
export async function elleHamPaylastir(
  db: Db, g: { uretimEmriId: number; bolunenler: readonly { emirId: number; adet: number; ihtiyac?: ReadonlyMap<number, bigint> }[]; kisiId: number; neden?: string },
): Promise<Map<number, bigint[]>> {
  const sonuc = new Map<number, bigint[]>();
  const birim = await birimi(db, g.uretimEmriId);
  if ((await sorgular.elleMalzemeleri(db, birim)).length === 0) return sonuc;
  await elleHavuzuKilidi(db, [g.uretimEmriId]);
  const malzemeler = [...new Set((await sorgular.elleMalzemeleri(db, birim)).map((x) => x.malzemeId))].sort((a, b) => a - b);
  const tamMi = await tamBolunenler(db, [g.uretimEmriId, ...g.bolunenler.map((b) => b.emirId)], malzemeler);
  for (const malzemeId of malzemeler) {
    const ust = await hamDurumu(db, g.uretimEmriId, malzemeId, false);
    const elle = hamKullanilmayan(ust);
    if (elle <= 0n) continue;
    const ihtiyaclar: bigint[] = [];
    for (const b of g.bolunenler) ihtiyaclar.push(b.ihtiyac === undefined ? (await hamDurumu(db, b.emirId, malzemeId, false)).ihtiyac : b.ihtiyac.get(malzemeId) ?? 0n);
    if (ihtiyaclar.every((n) => n === 0n)) continue;
    // Ana iş elinde yalnız kendi parçasının gerektirdiğini tutar; fire payını da tutsa kol o kadarını stoktan çekerdi (5029).
    const paylar = ellePaylariBol({
      ihtiyaclar, agirliklar: g.bolunenler.map((b) => b.adet), elle, ayrica: sifirdan(ust.firesiz - ust.sayilan), tamSayi: tamMi(malzemeId),
    });
    await paylariYaz(db, g.bolunenler.map((b, i) => ({
      malzemeId, statuId: null, kaynakEmirId: g.uretimEmriId, hedefEmirId: b.emirId, miktar: paylar[i]!.elle, geri: false, neden: g.neden ?? 'İş bölündü', kisiId: g.kisiId,
    })));
    sonuc.set(malzemeId, paylar.map((p) => p.stok));
  }
  return sonuc;
}
// Bölünen iş iptal oldu ya da geri alındı: kullanılmamış hammadde payı geldiği işe döner. Sayımda kullanılan onda kalır.
export async function elleHamGeriVer(db: Db, g: { uretimEmriId: number; hedefEmirId: number; kisiId: number }): Promise<void> {
  if ((await sorgular.ellePaylari(db, [g.uretimEmriId])).length === 0) return;
  await elleHavuzuKilidi(db, [g.hedefEmirId, g.uretimEmriId]);
  const birim = await birimi(db, g.uretimEmriId);
  for (const malzemeId of [...new Set((await sorgular.ellePaylari(db, birim)).map((p) => p.malzemeId))]) {
    const gelen = (await birimPaylariOku(db, birim, malzemeId)).gelen.get(null) ?? 0n;
    const miktar = enAzi(gelen, hamKullanilmayan(await hamDurumu(db, g.uretimEmriId, malzemeId, false)));
    await paylariYaz(db, [{ malzemeId, statuId: null, kaynakEmirId: g.uretimEmriId, hedefEmirId: g.hedefEmirId, miktar, geri: true, neden: 'Bölünen iş iptal', kisiId: g.kisiId }]);
  }
}
// 5022: kol, sonradan aldığı adımları bırakıyor. O adımlar için üstten geçen ve kullanılmamış pay, bırakılan ihtiyaç kadar geri döner; döner:
// malzeme başına dönen. Bölmede gelen ve kola doğrudan verilen kolda kalır.
export async function elleAdimPayiniGeriVer(
  db: Db, g: { uretimEmriId: number; hedefEmirId: number; ihtiyac: ReadonlyMap<number, bigint>; gidis: string; donus: string; kisiId: number },
): Promise<Map<number, bigint>> {
  const sonuc = new Map<number, bigint>();
  if ((await sorgular.ellePaylari(db, [g.uretimEmriId])).length === 0) return sonuc;
  await elleHavuzuKilidi(db, [g.hedefEmirId, g.uretimEmriId]);
  const gecenler = await sorgular.nedenliEllePayi(db, { kaynakEmirId: g.hedefEmirId, hedefEmirId: g.uretimEmriId, gidis: g.gidis, donus: g.donus });
  for (const { malzemeId, miktar } of gecenler) {
    const sinir = enAzi(g.ihtiyac.get(malzemeId) ?? 0n, binde(miktar));
    if (sinir <= 0n) continue;
    const donen = enAzi(sinir, hamKullanilmayan(await hamDurumu(db, g.uretimEmriId, malzemeId, false)));
    await paylariYaz(db, [{ malzemeId, statuId: null, kaynakEmirId: g.uretimEmriId, hedefEmirId: g.hedefEmirId, miktar: donen, geri: true, neden: g.donus, kisiId: g.kisiId }]);
    sonuc.set(malzemeId, donen);
  }
  return sonuc;
}
// Bölünen iş üstüne ya da kardeşine katıldı: bütün hammadde payı katıldığı işindir (planlama emir emir okur).
export async function elleHamBirlestir(db: Db, g: { uretimEmriId: number; hedefEmirId: number; kisiId: number }): Promise<void> {
  if ((await sorgular.ellePaylari(db, [g.uretimEmriId])).length === 0) return;
  await elleHavuzuKilidi(db, [g.hedefEmirId, g.uretimEmriId]);
  const geri = (await ustEmirleri(db, g.uretimEmriId)).includes(g.hedefEmirId);
  await paylariYaz(db, (await sorgular.emirlerinEllePayi(db, [g.uretimEmriId])).map((p) => ({
    malzemeId: p.malzemeId, statuId: null, kaynakEmirId: g.uretimEmriId, hedefEmirId: g.hedefEmirId, miktar: binde(p.miktar), geri, neden: 'Bölünen iş katıldı', kisiId: g.kisiId,
  })));
}

// Emre elle malzeme verme: bütünüyle dağıtılmış emir üretmez, ona verilen hiçbir sayımdan düşmezdi. Emir bakiyeden önce kilitlenir; dağıtım ya
// verileni görür ya da verme dağıtılmış emri.
export async function elleVerilebilirMi(db: Db, uretimEmriId: number | null, cikisNedeni: string | null): Promise<void> {
  if (uretimEmriId === null || cikisNedeni !== 'uretime_sarf') return;
  await emriStoktanOnceKilitle(db, uretimEmriId);
  if ((await uretimEmriOzeti(db, uretimEmriId))?.ustKayit === true) throw cakisma(UST_KAYIT_ISLEM);
}
// Elle verilenin geri alınması bakiyeden önce sıraya girer; bölünenler de kilitlenir (payı geri çekilebilir). Emir kilidi yetmez: geri alma ile
// elle verme emri paylaşımlı kilitler, birbirini orada beklemez; biri bakiyeyi, öteki havuzu önce alsaydı karşılıklı beklerlerdi.
export async function elleGeriAlmaKilidi(db: Db, emirler: readonly number[]): Promise<void> {
  const hepsi = new Set(emirler);
  await elleHavuzuKilidi(db, emirler);
  for (let sinir = [...hepsi]; sinir.length > 0;) {
    const yeni = [...new Set((await sorgular.ellePaylari(db, sinir)).filter((p) => !p.geri && sinir.includes(p.kaynakEmirId)).map((p) => p.hedefEmirId))].filter((id) => !hepsi.has(id));
    await elleHavuzuKilidi(db, yeni);
    for (const id of yeni) hepsi.add(id);
    sinir = yeni;
  }
}
// Emre elle verilen azaldı: bölünenlere geçmiş pay açıkta kaldıysa en son bölünenden başlayarak kullanılmamış paylar geri çekilir; yetmezse geri
// alma yazılmaz. Pay kaydı olmayan emirde bir şey değişmez.
export async function ellePayiniGeriCek(db: Db, g: { uretimEmriId: number; malzemeId: number; kisiId: number }): Promise<{ eksik: bigint; kullananlar: { emirNo: string; miktar: string }[] } | null> {
  const birim = await birimi(db, g.uretimEmriId);
  const { gelen, giden } = await birimPaylariOku(db, birim, g.malzemeId);
  if (payToplami(giden) <= 0n) return null;
  const eldeki = binde((await sorgular.emrinStatusuzSarfi(db, birim, g.malzemeId)).elle) + payToplami(gelen);
  const acik = payToplami(giden) - eldeki;
  const eksik = acik <= 0n ? 0n : acik - await bolunendenCek(db, { ...g, birim, acik });
  if (eksik <= 0n) return null;
  const paylar = new Map<number, bigint>();
  for (const p of await sorgular.ellePaylari(db, birim, g.malzemeId)) {
    if (!p.geri && birim.includes(p.kaynakEmirId) && !birim.includes(p.hedefEmirId)) paylar.set(p.hedefEmirId, (paylar.get(p.hedefEmirId) ?? 0n) + binde(p.miktar));
    if (p.geri && birim.includes(p.hedefEmirId) && !birim.includes(p.kaynakEmirId)) paylar.set(p.kaynakEmirId, (paylar.get(p.kaynakEmirId) ?? 0n) - binde(p.miktar));
  }
  const kullananlar = [...paylar].filter(([, m]) => m > 0n);
  const nolar = await emirNolari(db, kullananlar.map(([id]) => id));
  return { eksik, kullananlar: kullananlar.map(([id, m]) => ({ emirNo: nolar.get(id) ?? String(id), miktar: bindenMetin(m) })) };
}
export async function bolunendenCek(db: Db, g: { uretimEmriId: number; malzemeId: number; kisiId: number; birim: readonly number[]; acik: bigint }): Promise<bigint> {
  const paylar = new Map<string, { kaynak: number; hedef: number; miktar: bigint }>();
  for (const p of await sorgular.ellePaylari(db, g.birim, g.malzemeId)) {
    const [kaynak, hedef] = p.geri ? [p.hedefEmirId, p.kaynakEmirId] : [p.kaynakEmirId, p.hedefEmirId];
    if (p.statuId !== null || !g.birim.includes(kaynak) || g.birim.includes(hedef)) continue;
    const once = paylar.get(`${String(kaynak)}:${String(hedef)}`)?.miktar ?? 0n;
    paylar.set(`${String(kaynak)}:${String(hedef)}`, { kaynak, hedef, miktar: once + (p.geri ? -binde(p.miktar) : binde(p.miktar)) });
  }
  let cekilen = 0n;
  for (const p of [...paylar.values()].filter((x) => x.miktar > 0n).sort((a, b) => b.hedef - a.hedef)) {
    const istenen = enAzi(g.acik - cekilen, p.miktar);
    if (istenen <= 0n) break;
    const olan = hamKullanilmayan(await hamDurumu(db, p.hedef, g.malzemeId, false));
    const altBirim = await birimi(db, p.hedef);
    const alttan = olan >= istenen ? 0n : await bolunendenCek(db, { ...g, uretimEmriId: p.hedef, birim: altBirim, acik: istenen - olan });
    const miktar = enAzi(istenen, olan + alttan);
    await paylariYaz(db, [{ malzemeId: g.malzemeId, statuId: null, kaynakEmirId: p.hedef, hedefEmirId: p.kaynak, miktar, geri: true, neden: 'Elle verilen geri alındı', kisiId: g.kisiId }]);
    cekilen += miktar;
  }
  return cekilen;
}

// ---- 5020: fasonda elle verilen ------------------------------------------------------------------------------------------------------------
// Elle verilen hammadde stoktan çıkmıştır; ondan üretilen parça sayımda mahsupla ilerler, stokta görünmez. Atölyede bu yeter, fasonda yetmez:
// firmaya giden, dönen, karantinaya giren ve hurdaya düşen parça stoktan izlenir. Fasona giden kısım bu yüzden gerçek stoğa döner: elle verme o
// kadar geri alınır, parça geçtiği adımların hâlinden geçirilir.
// sayimda: kendi içinde, dallı işin sayımında üst işlerin elle verileninden karşılanmış ama payı yazılmamış kısım.
export interface ElleStogu { urunNo: number; z: ElleZinciri; statuId: number | null; kendi: bigint; sayimda: { emirId: number; olan: bigint }[]; ustte: { emirId: number; olan: bigint }[]; olan: bigint }
interface ElleLotu { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }

// Adımın parçasının elle verileni varsa havuz kilidi bakiyelerden önce alınır.
export async function elleHavuzunuOnceKilitle(db: Db, uretimEmriId: number, malzemeId: number): Promise<void> {
  const ustler = await ustEmirleri(db, uretimEmriId);
  if (!(await sorgular.elleMalzemeleri(db, [...await birimi(db, uretimEmriId), ...ustler])).some((x) => x.malzemeId === malzemeId)) return;
  await elleHavuzuKilidi(db, [uretimEmriId, ...await saglayanEmirler(db, uretimEmriId, ustler)]);
  await ustLotlariniKilitle(db, ustler);
}
// hammadde (5464): ilk operasyonun ham maddesi; öbür hâlsiz parça (çıktı kartı) elle verilenin zincirinde değildir.
// Adımın çektiği hâlde kullanılmamış elle verilen: emrin kendisindeki ve üst işlerdeki. Kapanmış işin elle verileni geri alınmaz.
export async function fasonaElleVerilen(db: Db, g: { uretimEmriId: number; isEmriId: number; malzemeId: number; statuId: number | null; hammadde?: true; yalnizKendi?: true; yalnizOku?: true; dalOp?: number }): Promise<ElleStogu | null> {
  const urunNo = (await uretimEmriOzeti(db, g.uretimEmriId))?.malzemeNo ?? null;
  const bilgi = (await adimBilgileri(db, [g.isEmriId])).get(g.isEmriId);
  if (urunNo === null || (g.statuId === null && g.hammadde !== true) || bilgi === undefined) return null;
  const e = await statudekiElle(db, await zinciriKur(db, g.uretimEmriId, urunNo, { bilgi, malzemeId: g.malzemeId, kilitle: g.yalnizOku !== true, yalnizOku: g.yalnizOku === true, fasonda: true, ...(g.dalOp === undefined ? {} : { dalOp: g.dalOp }) }), { ...g, urunNo });
  return e === null || g.yalnizKendi !== true ? e : { ...e, ustte: [], olan: e.kendi };
}
const acikMi = (durum: string | undefined): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum ?? '');
async function statudekiElle(db: Db, z: ElleZinciri | null, g: { malzemeId: number; statuId: number | null; urunNo: number }): Promise<ElleStogu | null> {
  if (z === null || z.malzemeId !== g.malzemeId) return null;
  const d = await havuzDurumu(db, z, g.statuId, true);
  if (d === null) return null;
  const ustte = g.statuId !== null && z.miras?.havuz === g.statuId ? await usttekiKullanilmayan(db, z, g.statuId, g.urunNo, false, true) : [];
  const durumlar = await emirDurumlari(db, [z.uretimEmriId, ...z.ustler]);
  const acik = (id: number): boolean => acikMi(durumlar.get(id));
  // Kolun elle verileni üstlerden de gelmiş olabilir: kapalı üst varsa yalnız kendisine verilen sayılır.
  const kayitli = z.ustler.every(acik) ? kullanilmayan(z, d) : enAzi(kullanilmayan(z, d), binde((await sorgular.emrinStatusuzSarfi(db, z.birim, z.malzemeId)).elle));
  const sayimda = z.miras?.havuz === g.statuId ? [] : siraylaAl(sifirdan(d.gecen - kullanilan(d) - kayitli), (await sayimdaUstten(db, z, g.urunNo)).filter((u) => acik(u.emirId))).map((u) => ({ emirId: u.emirId, olan: u.miktar }));
  const kendi = kayitli + sayimda.reduce((t, u) => t + u.olan, 0n);
  const verilebilen = acik(z.uretimEmriId) ? kendi : 0n;
  const acikUstte = ustte.filter((u) => acik(u.emirId));
  return { urunNo: g.urunNo, z, statuId: g.statuId, kendi: verilebilen, sayimda, ustte: acikUstte, olan: verilebilen + acikUstte.reduce((t, u) => t + u.olan, 0n) };
}
// Dallı işin sayımı elle verileni emir geneli birikimle düşer, üst işten aldığı payı yazmaz: bölünen iş üstte sayılmış parçayı ilerlettiyse
// stoktan çekmediği kadarı üst işlerin elle verilenindendir.
async function sayimdaUstten(db: Db, z: ElleZinciri, urunNo: number): Promise<{ emirId: number; olan: bigint }[]> {
  const havuz = z.miras?.havuz ?? null;
  const d = z.dalOp === null || havuz === null ? null : await havuzDurumu(db, z, havuz, true);
  if (havuz === null || d === null) return [];
  return siraylaAl(sifirdan(kullanilan(d) - mirasElle(z, havuz)), await usttekiKullanilmayan(db, z, havuz, urunNo, false, true)).map((u) => ({ emirId: u.emirId, olan: u.miktar }));
}
// Elle verilenin `miktar`ı bu hâldeki parça olarak hedefe girer; giren döner. Son hareket emrindir: firmadaki parçanın sahibi ondan okunur.
export async function elleyiStogaGecir(db: Db, e: ElleStogu, g: { kisiId: number; miktar: bigint; hedefKonumId: number; aciklama: string }): Promise<bigint> {
  const y = { kisiId: g.kisiId, aciklama: `Elle verilen stoğa alındı · emir ${(await emirNolari(db, [e.z.uretimEmriId])).get(e.z.uretimEmriId) ?? e.z.uretimEmriId}`, urunNo: e.urunNo };
  const kendinden = enAzi(g.miktar, e.kendi);
  const kayitli = e.kendi - e.sayimda.reduce((t, u) => t + u.olan, 0n);
  await paylariYaz(db, siraylaAl(kendinden - kayitli, e.sayimda).map((u) => ({
    malzemeId: e.z.malzemeId, statuId: e.z.miras!.havuz, kaynakEmirId: u.emirId, hedefEmirId: e.z.uretimEmriId, miktar: u.miktar, geri: false, neden: 'Sayımda üst işe elle verilenden', kisiId: g.kisiId,
  })));
  const lotlar = await halineGetir(db, y, e.z, e.statuId, kendinden);
  for (const u of siraylaAl(g.miktar - lotToplami(lotlar), e.ustte)) {
    const ust = await zinciriKur(db, u.emirId, e.urunNo, { malzemeId: e.z.malzemeId, kilitle: false, yalnizOku: false, fasonda: true, ...dalEki(e.z) });
    if (ust !== null) lotlar.push(...await usttenGetir(db, y, e.z, ust, e.statuId, u.miktar));
  }
  for (const l of await ustLotundanAl(db, g.kisiId, { uretimEmriId: e.z.uretimEmriId, ustler: e.z.ustler, malzemeId: e.z.malzemeId, statuId: e.statuId }, lotlar)) {
    if (l.konumId === g.hedefKonumId) continue;
    await statuTasi(db, g.kisiId, {
      malzemeId: e.z.malzemeId, partiId: l.partiId, kaynakKonumId: l.konumId, hedefKonumId: g.hedefKonumId, kaynakStatuId: e.statuId, hedefStatuId: e.statuId,
      kaynakKalite: l.kaliteDurumu, hedefKalite: l.kaliteDurumu, miktar: l.miktar, aciklama: g.aciklama, uretimEmriId: e.z.uretimEmriId,
    });
  }
  return lotToplami(lotlar);
}
type Getirme = { kisiId: number; aciklama: string; urunNo: number };
const lotToplami = (l: readonly ElleLotu[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
// Emrin elle verileninden `miktar`, elle verildiği yerde bu hâldeki parça olur. Hâl değişimi parçayı o adımda sayan emrin hareketidir.
async function halineGetir(db: Db, y: Getirme, z: ElleZinciri, havuz: number | null, miktar: bigint): Promise<ElleLotu[]> {
  if (miktar <= 0n) return [];
  const besleyen = havuz === null ? undefined : z.adimlar.find((a) => a.zincirde && a.hedef === havuz && a.kaynak !== havuz);
  if (besleyen !== undefined) return cevir(db, y, z, await halineGetir(db, y, z, besleyen.kaynak as number | null, miktar), besleyen.kaynak as number | null, havuz);
  const lotlar: ElleLotu[] = [];
  if (havuz === null) lotlar.push(...await elleCikislariniGeriAl(db, y, z, miktar));
  // Üst işten geçen pay önce geri döner: parça üstün elle verileninden gelir. Kapanmış üstünkü yerinde kalır.
  const durumlar = await emirDurumlari(db, z.ustler);
  const ustler = z.ustler.filter((id) => acikMi(durumlar.get(id)));
  const alinan = new Map((await sorgular.ellePaylari(db, z.birim, z.malzemeId)).filter((p) => p.statuId === havuz)
    .reduce((m, p) => {
      const [ust, isaret] = z.birim.includes(p.hedefEmirId) ? [p.kaynakEmirId, 1n] : [p.hedefEmirId, -1n];
      if (ustler.includes(ust) && p.geri === (isaret < 0n)) m.set(ust, (m.get(ust) ?? 0n) + isaret * binde(p.miktar));
      return m;
    }, new Map<number, bigint>()));
  for (const u of siraylaAl(miktar - lotToplami(lotlar), ustler.map((emirId) => ({ emirId, olan: alinan.get(emirId) ?? 0n })))) {
    const ust = await zinciriKur(db, u.emirId, y.urunNo, { malzemeId: z.malzemeId, kilitle: false, yalnizOku: false, fasonda: true, ...dalEki(z) });
    const alinanLotlar = ust === null ? [] : await usttenGetir(db, y, z, ust, havuz, u.miktar);
    if (alinanLotlar.length === 0) continue;
    lotlar.push(...alinanLotlar);
    await paylariYaz(db, [{
      malzemeId: z.malzemeId, statuId: havuz, kaynakEmirId: z.uretimEmriId, hedefEmirId: u.emirId, miktar: lotToplami(alinanLotlar), geri: true, neden: 'Fasona giden parça stoğa alındı', kisiId: y.kisiId,
    }]);
  }
  // Parça gelmiş hâliyle bekleyen işe hammadde olarak verilen (üst işten geçen dahil: kabul edilen hatalı parça), o hâle bu işte geçer.
  if (havuz !== null) lotlar.push(...await cevir(db, y, z, await halineGetir(db, y, z, null, miktar - lotToplami(lotlar)), null, havuz));
  return lotlar;
}
// Üst işin elle verileninden gelen parça onun ayrılanına girer; işe devredilir (bölmedeki gibi).
async function usttenGetir(db: Db, y: Getirme, z: ElleZinciri, ust: ElleZinciri, havuz: number | null, miktar: bigint): Promise<ElleLotu[]> {
  const lotlar = await halineGetir(db, y, ust, havuz, miktar);
  const nolar = await emirNolari(db, [ust.uretimEmriId, z.uretimEmriId]);
  const no = (id: number): string | number => nolar.get(id) ?? id;
  await ayrilaniDevret(db, {
    malzemeId: z.malzemeId, statuId: havuz, miktar: lotToplami(lotlar), kaynakId: ust.uretimEmriId, hedefId: z.uretimEmriId, kisiId: y.kisiId, payNedeni: 'ustten', neden: `Kola ayrıldı: ${no(ust.uretimEmriId)} -> ${no(z.uretimEmriId)}`,
  });
  return lotlar;
}
async function cevir(db: Db, y: Getirme, z: ElleZinciri, lotlar: readonly ElleLotu[], kaynakStatuId: number | null, hedefStatuId: number | null): Promise<ElleLotu[]> {
  const cevrilen = kaynakStatuId === null && hedefStatuId !== null ? await uretimLotunaAl(db, y, z, lotlar, hedefStatuId) : [...lotlar];
  for (const l of cevrilen) {
    await statuTasi(db, y.kisiId, {
      malzemeId: z.malzemeId, partiId: l.partiId, kaynakKonumId: l.konumId, hedefKonumId: l.konumId, kaynakStatuId, hedefStatuId, kaynakKalite: l.kaliteDurumu, hedefKalite: l.kaliteDurumu,
      miktar: l.miktar, aciklama: y.aciklama, uretimEmriId: z.uretimEmriId,
    });
  }
  return cevrilen;
}
// Hammaddenin girdiği adımda parça üretim lotuna sayılmışsa elle verilen de o lotun partisine geçer (lotta sayılıp partisine girmemiş kadar):
// firmadaki, dönen ve soyu izlenen parça aynı lotun olur.
async function uretimLotunaAl(db: Db, y: Getirme, z: ElleZinciri, lotlar: readonly ElleLotu[], statuId: number): Promise<ElleLotu[]> {
  if (z.ilkOpNo === null || lotlar.every((l) => l.partiId === null)) return [...lotlar];
  const sayimlar = new Map((await adimdakiLotSayimlari(db, z.birim, z.ilkOpNo)).map((x) => [x.refakatPartisiId, BigInt(x.saglam) * 1000n]));
  const gecen = sayimlar.size === 0 ? [] : await sorgular.lotlarinGecen(db, { refakatIdler: [...sayimlar.keys()], malzemeId: z.malzemeId, statuId });
  const acik = gecen.map((g) => ({ partiId: g.partiId, olan: sifirdan(adetMiktari(sayimlar.get(g.refakatPartisiId) ?? 0n, z.tasinan.miktar, z.tasinan.bolen) - binde(g.gecen)) }));
  // Müşterinin malı ile bizimki aynı lotta toplanmaz; öyleyse elle verilen kendi partisinde kalır.
  const sahipler = acik.length === 0 ? new Map<number, number>() : await sorgular.partiSahipleri(db, [...lotlar.flatMap((l) => l.partiId ?? []), ...acik.map((a) => a.partiId)]);
  const sonuc: ElleLotu[] = [];
  for (const l of lotlar) {
    let kalan = l.miktar;
    for (const a of gecen.some((g) => g.partiId === l.partiId) ? [] : acik) {
      const miktar = enAzi(kalan, a.olan);
      if (l.partiId === null || miktar <= 0n || sahipler.get(l.partiId) !== sahipler.get(a.partiId)) continue;
      await lotaDevret(db, y.kisiId, {
        malzemeId: z.malzemeId, konumId: l.konumId, kaynakParti: l.partiId, hedefParti: a.partiId, miktar: bindenMetin(miktar), uretimEmriId: z.uretimEmriId, kalite: l.kaliteDurumu, aciklama: y.aciklama,
      });
      a.olan -= miktar;
      kalan -= miktar;
      sonuc.push({ ...l, partiId: a.partiId, miktar });
    }
    if (kalan > 0n) sonuc.push({ ...l, miktar: kalan });
  }
  return sonuc;
}
// Pasif göze stok yazılamaz: malzeme oradan elle verildikten sonra göz kapatılmışsa işin ilk istasyonundan geçirilir.
async function geriAlmaYeri(db: Db, uretimEmriId: number, konumId: number): Promise<number> {
  if ((await sorgular.konumBul(db, konumId))?.aktif !== false) return konumId;
  for (const id of (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? []) {
    const istasyonId = (await isEmriOzeti(db, id))?.istasyonId ?? null;
    const yer = istasyonId === null ? null : await sorgular.istasyonKonumu(db, istasyonId);
    if (yer !== null && (await sorgular.konumBul(db, yer))?.aktif === true) return yer;
  }
  return konumId;
}
// En yeni elle vermeden başlayarak geri alınır; artanı aynı yerden, yine iş emri adımı olmadan (elle verilen olarak) yeniden yazılır.
async function elleCikislariniGeriAl(db: Db, y: Getirme, z: ElleZinciri, miktar: bigint): Promise<ElleLotu[]> {
  const lotlar: ElleLotu[] = [];
  let kalan = miktar;
  for (const h of kalan <= 0n ? [] : await sorgular.elleCikislari(db, z.birim, z.malzemeId)) {
    if (kalan <= 0n) break;
    const al = enAzi(kalan, binde(h.miktar));
    const konumId = await geriAlmaYeri(db, z.uretimEmriId, h.konumId);
    await cikislariGeriAl(db, { uretimEmriId: h.uretimEmriId, kisiId: y.kisiId, konumId, malzemeId: y.urunNo, aciklama: y.aciklama, isEmriId: null }, z.malzemeId, [{ ...h, konumId }], al, 'uretime_sarf');
    if (h.uretimEmriId !== z.uretimEmriId) await ayrilaniDevret(db, { malzemeId: z.malzemeId, statuId: null, miktar: al, kaynakId: h.uretimEmriId, hedefId: z.uretimEmriId, neden: 'Katılan kola elle verilen', kisiId: y.kisiId });
    lotlar.push({ konumId, partiId: h.partiId, kaliteDurumu: h.kaliteDurumu, miktar: al });
    kalan -= al;
  }
  return lotlar;
}
// Parçası sayılmadan fasona gönderilmiş adım sonradan sayıldı: istasyonda gönderimin bıraktığı eksi, sayımın elle verilenden karşıladığı kadar
// stoğa dönen parçayla kapanır (sayım o kısmı stoğa yazmaz).
export async function sayilincaGidisEksisiniKapat(
  db: Db, z: ElleZinciri | null, g: { kisiId: number; urunNo: number; konumId: number; aciklama: string },
): Promise<void> {
  const hedef = z?.adimlar.find((a) => a.opNo === z.opNo && a.zincirde)?.hedef;
  if (z !== null && typeof hedef === 'number') await gidisEksisiniElledenTamamla(db, { ...g, uretimEmriId: z.uretimEmriId, malzemeId: z.malzemeId, statuId: hedef });
}
// Üretim lotu akışında sayılan parça lotlu satırdadır ve eksiyi dönüşte kapatır: o kadarı elle verilenden ikinci kez alınmaz. Lottaki parça
// sonraki gidişle ayrılınca hesap yenilenir (5619).
export async function gidisEksisiniElledenTamamla(db: Db, g: { uretimEmriId: number; malzemeId: number; statuId: number; urunNo: number; konumId: number; kisiId: number; aciklama: string }): Promise<void> {
  const yer = { uretimEmriId: g.uretimEmriId, malzemeId: g.malzemeId, konumId: g.konumId, statuId: g.statuId };
  if (!(await sorgular.gidisEksisiVarMi(db, yer))) return;
  const z = await zinciriKur(db, g.uretimEmriId, g.urunNo, { malzemeId: g.malzemeId, kilitle: false, yalnizOku: false, fasonda: true });
  if (z === null) return;
  const n = await sorgular.lotsuzSatirNetleri(db, { ...yer, kaliteDurumu: 'serbest', aile: z.birim });
  const lotta = (await sorgular.malzemeBakiyeleri(db, g.malzemeId))
    .filter((b) => b.konumId === g.konumId && b.statuId === g.statuId && b.partiId !== null && b.kaliteDurumu === 'serbest' && b.uretimEmriId !== null && z.birim.includes(b.uretimEmriId)).reduce((t, b) => t + binde(b.miktar), 0n);
  const eksi = enAzi(-binde(n.bakiye), -binde(n.kendi)) - lotta;
  if (eksi <= 0n) return;
  const e = await statudekiElle(db, z, { malzemeId: g.malzemeId, statuId: g.statuId, urunNo: g.urunNo });
  if (e !== null) await elleyiStogaGecir(db, e, { kisiId: g.kisiId, miktar: enAzi(eksi, e.olan), hedefKonumId: g.konumId, aciklama: g.aciklama });
}

// ---- 5010: okuma --------------------------------------------------------------------------------------------------------------------------
// Bölünmüş işlerin elle verilen okuması, sayımın hesabıyla ve kilitsiz: malzeme başına hammadde (null) ve parçanın geldiği hâller. Ailesinde
// elle verilen olmayan ya da bölünmemiş emir gelmez. Yalnız okur.
export async function aileElleOkumasi(db: Db, emirler: readonly number[]): Promise<Map<number, Map<number, Map<number | null, ElleVerilen>>>> {
  const sonuc = new Map<number, Map<number, Map<number | null, ElleVerilen>>>();
  const aile = await bolunmeAileleri(db, emirler, true);
  const verilenler = aile.length === 0 ? [] : await sorgular.elleMalzemeleri(db, aile.map((u) => u.id));
  if (verilenler.length === 0) return sonuc;
  const ustu = new Map(aile.map((u) => [u.id, u.ustId]));
  const kok = (id: number): number => { const u = ustu.get(id) ?? null; return u === null || !ustu.has(u) ? id : kok(u); };
  for (const emirId of emirler) {
    if (!ustu.has(emirId)) continue;
    const e = await uretimEmriOzeti(db, emirId);
    if (e?.malzemeNo == null) continue;
    const malzemeler = new Map<number, Map<number | null, ElleVerilen>>();
    for (const malzemeId of new Set(verilenler.filter((v) => kok(v.emirId) === kok(emirId)).map((v) => v.malzemeId))) {
      const hal = new Map<number | null, ElleVerilen>();
      const z = await zinciriKur(db, emirId, e.malzemeNo, { malzemeId, kilitle: false, yalnizOku: true });
      if (z === null) {
        const h = await hamDurumu(db, emirId, malzemeId, true);
        if (h.elle > 0n) hal.set(null, { elle: h.elle, ihtiyac: h.ihtiyac, cekilen: h.cekilen, sayilan: h.sayilan });
      } else {
        for (const havuz of new Set<number | null>([null, ...z.adimlar.filter((a) => a.zincirde).map((a) => a.kaynak)])) {
          const d = await havuzDurumu(db, z, havuz);
          if (d === null) continue;
          const ustte = havuz !== null && z.miras?.havuz === havuz ? await usttekiKullanilmayan(db, z, havuz, e.malzemeNo, true) : [];
          const elle = z.elle + (havuz === null ? 0n : payToplami(z.gelen) - (z.gelen.get(null) ?? 0n) - (payToplami(z.giden) - (z.giden.get(null) ?? 0n)));
          hal.set(havuz, { elle, ihtiyac: z.fireli, cekilen: d.cekilen, sayilan: d.sayilan, aile: { kota: havuz === null ? sifirdan(z.fireli - z.elle) : d.kota, elleGecen: d.gecen + ustte.reduce((t, x) => t + x.olan, 0n) } });
        }
      }
      if (hal.size > 0) malzemeler.set(malzemeId, hal);
    }
    sonuc.set(emirId, malzemeler);
  }
  return sonuc;
}
