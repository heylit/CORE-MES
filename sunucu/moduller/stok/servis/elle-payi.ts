import { type Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  adimKararSayaclari, aralikAdetleri, bolunmeAileleri, elleKanalindaMi, emirMalzemeIhtiyaci, emirNolari, emirlerinIsEmriIdleri, emriStoktanOnceKilitle, emrinBirlesmisKollari, uretimEmriOzeti, UST_KAYIT_ISLEM,
} from '../../uretim-emirleri/disari.ts';
import { birimPaylari, emreVerilenler, ellePayiKullanildi, ellePaylariBol, payToplami, siraylaAl, type EllePayi } from '../elle-payi-kurallar.ts';
import { adetMiktari, binde, bindenMetin, havuzAkisi, havuzGeriPayi, havuzPayi, ihtiyacToplami } from '../kurallar.ts';
import type { ElleVerilen, ReceteGirdisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type AdimBilgisi, acikRezerveler, adimBilgileri, adimCiktisi, adimStatusu, tasinanStatusu } from './uretim.ts';

// ---- 4235 (2522 a): doğrusal rotada elle verilen taşınanın havuz hesabı ---------------------------------------------------------------
// Zincir: emrin taşınanı (ilk adımın ilk girdisi) ilk çıktılı ya da son adıma kadar statüden statüye geçer. Adımın kaynağı taşınanı çektiği
// havuz, hedefi çevirdiği havuz ('tuketim': son ya da çıktılı adım taşınanı tüketir). Kaynak ile hedef aynıysa sağlam sayım taşınanı
// oynatmaz, yalnız hurda çeker. Elle verilen yoksa, ihtiyaç bilinmiyorsa ya da zincirde bir statü iki kez beslenirse (statüsüz havuz dahil)
// hesap yoktur: eski yol geçerlidir.
// 5010: bölünen işin zinciri üst emirde başlar; ilk adımı üstün son geçtiği adımın hâlinden çeker (miras). Elle verilen üst emirdedir ve iki
// yoldan geçer: hammaddenin payı bölmede (planlama da görsün), işlenmiş parçanınki sayımda, bölünen işe ayrılan yetmediği kadar. Böylece
// kullanılmamış işlenmiş payı hep üstte durur; iptalde, yeniden bölmede ve kardeşler arasında taşınacak bir şey kalmaz.
interface HavuzAdimi { opNo: number; zincirde: boolean; kaynak: number | null; hedef: number | null | 'tuketim'; girdiler: ReceteGirdisi[] }
export interface ElleZinciri {
  // ilkOpNo: hammaddenin girdiği adım (hatalı parça kolunda kalite ve rework adımından sonraki).
  uretimEmriId: number; malzemeId: number; tasinan: ReceteGirdisi; opNo: number; ilkOpNo: number | null; adimlar: HavuzAdimi[]; sayilan: Map<number, { saglam: bigint; hurda: bigint }>;
  // birim: emir ve ona katılmış kollar. ustler: bölündüğü emirler, en yakından. cocuklu: kendinden bölünmüş, katılmamış iş var.
  birim: number[]; ustler: number[]; cocuklu: boolean;
  // elle: hammadde hâlindeki elle verilen (kendi, bölmede gelen eksi giden); ihtiyac: emrin hammadde ihtiyacı.
  elle: bigint; ihtiyac: bigint; gelen: Map<number | null, bigint>; giden: Map<number | null, bigint>;
  miras: { havuz: number | null } | null;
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
async function ustEmirleri(db: Db, uretimEmriId: number): Promise<number[]> {
  const sonuc: number[] = [];
  for (let id = (await uretimEmriOzeti(db, uretimEmriId))?.ustEmirId ?? null; id !== null && !sonuc.includes(id); id = (await uretimEmriOzeti(db, id))?.ustEmirId ?? null) sonuc.push(id);
  return sonuc;
}
const birimi = async (db: Db, uretimEmriId: number): Promise<number[]> => [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)];
async function birimPaylariOku(db: Db, birim: readonly number[], malzemeId: number): Promise<{ gelen: Map<number | null, bigint>; giden: Map<number | null, bigint> }> {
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
// Bölünen işin ilk adımı, üstün zincirinde hammaddenin hâlâ hammadde olduğu bir adımdan sonra mı?
async function hamGecer(db: Db, uretimEmriId: number, ustAdimlari: readonly HavuzAdimi[]): Promise<boolean> {
  const idler = (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  const ilk = [...(await adimBilgileri(db, idler)).values()][0]?.emirAdimlari[0]?.opNo;
  const sira = ustAdimlari.findIndex((a) => a.opNo === ilk);
  return sira > 0 && ustAdimlari[sira]!.zincirde && ustAdimlari[sira]!.kaynak === null;
}

type Statu = (opNo: number) => Promise<number | null>;
// Yazarken statü satırı yoksa açılır; okurken açılmaz, açılmamış statüde stok yoktur ve hiçbir havuzla karışmaz.
const statuOku = (db: Db, malzemeNo: number, uretimEmriId: number, yalnizOku: boolean): Statu => async (opNo) => {
  if (!yalnizOku) return adimStatusu === null ? null : adimStatusu(db, { malzemeNo, opNo, uretimEmriId });
  const s = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo, uretimEmriId });
  return s === 'acilmamis' ? -opNo : s;
};

async function sayilanlar(db: Db, birim: readonly number[], bilgiler: ReadonlyMap<number, AdimBilgisi>): Promise<ElleZinciri['sayilan']> {
  const adetler = await aralikAdetleri(db, 'is_emri', [...bilgiler.keys()], '-infinity', 'infinity');
  const kararlar = [...(await adimKararSayaclari(db, birim)).values()].flat();
  const sayilan: ElleZinciri['sayilan'] = new Map();
  for (const [id, bilgi] of bilgiler) {
    // Katılmış kolun kalite ve rework adımı birimin adımı değildir (op numarası çakışabilir); hurdası parçanın geldiği hâldendir: sonraki adımın.
    const yabanci = bilgi.zincirDisi && bilgi.uretimEmriId !== birim[0];
    const opNo = !yabanci ? bilgi.opNo : bilgi.emirAdimlari.slice(bilgi.emirAdimlari.findIndex((a) => a.opNo === bilgi.opNo) + 1)
      .find((a) => ![...bilgiler.values()].some((b) => b.uretimEmriId === bilgi.uretimEmriId && b.opNo === a.opNo && b.zincirDisi))?.opNo ?? bilgi.opNo;
    const k = kararlar.find((x) => x.isEmriId === id);
    const a = adetler.get(id);
    // Aynı op numarasında birden çok iş emri (pay, katılan kol) toplanır.
    const once = sayilan.get(opNo) ?? { saglam: 0n, hurda: 0n };
    sayilan.set(opNo, {
      saglam: once.saglam + (yabanci ? 0n : BigInt((a?.saglam ?? 0) + (k?.kararBekliyor ?? 0) + (k?.red ?? 0)) * 1000n), hurda: once.hurda + BigInt(a?.hurda ?? 0) * 1000n,
    });
  }
  return sayilan;
}

// kilitle: yazan yol; verilmezse yalnız okur. opNo: hesabı isteyen adım (bilgi verilmezse emrin ilk adımı).
async function zinciriKur(db: Db, uretimEmriId: number, urunNo: number, g: { bilgi?: AdimBilgisi; malzemeId?: number; kilitle: boolean; yalnizOku: boolean }): Promise<ElleZinciri | null> {
  if (g.bilgi !== undefined && (g.bilgi.onculOpNolari !== null || g.bilgi.tasinan === null)) return null;
  const birim = await birimi(db, uretimEmriId);
  const ustler = await ustEmirleri(db, uretimEmriId);
  const aranan = g.bilgi?.tasinan?.malzemeNo ?? g.malzemeId;
  if (!(await sorgular.elleMalzemeleri(db, [...birim, ...ustler])).some((x) => x.malzemeId === aranan)) return null;
  // Kilitten sonra yeniden okunur.
  if (g.kilitle) await elleHavuzuKilidi(db, [uretimEmriId, ...ustler]);
  const idler = [...(await emirlerinIsEmriIdleri(db, birim)).values()].flat();
  const bilgiler = await adimBilgileri(db, idler);
  const kendi = [...bilgiler.values()].filter((b) => b.uretimEmriId === uretimEmriId);
  const bilgi = g.bilgi ?? kendi[0];
  if (bilgi === undefined || bilgi.onculOpNolari !== null || bilgi.tasinan === null || bilgi.tasinan.malzemeNo !== aranan) return null;
  const malzemeId = aranan, tasinan: ReceteGirdisi = bilgi.tasinan;
  const statuOf = statuOku(db, urunNo, uretimEmriId, g.yalnizOku);
  const ciktiVar = async (opNo: number): Promise<boolean> => adimCiktisi !== null && (await adimCiktisi(db, { malzemeNo: urunNo, opNo, uretimEmriId })) !== null;
  // İlk adımın öncekileri üst emirlerin adımlarıdır; op numarası kendi adımıyla aynı olabilir (hatalı parça kolunun kalite adımı).
  const oncekiler = kendi.find((b) => b.opNo === bilgi.emirAdimlari[0]?.opNo)?.oncekiOpNolari ?? [];
  // Çıktılı adımdan sonra taşınan malzeme artık yoktur.
  for (const op of oncekiler) if (await ciktiVar(op)) return null;
  const miras = ustler.length === 0 || oncekiler.length === 0 ? null : { havuz: await statuOf(oncekiler.at(-1)!) };
  const s = await sorgular.emrinStatusuzSarfi(db, birim, malzemeId);
  const { gelen, giden } = await birimPaylariOku(db, birim, malzemeId);
  const elle = binde(s.elle) + (gelen.get(null) ?? 0n) - (giden.get(null) ?? 0n);
  if (miras === null && elle <= 0n) return null;
  const kendiIhtiyaci = (await hamIhtiyaci(db, uretimEmriId)).get(malzemeId) ?? null;
  if (miras === null && kendiIhtiyaci === null) return null;
  const adimlar: HavuzAdimi[] = [];
  let kaynak: number | null = miras?.havuz ?? null;
  let zincirde = true;
  const beslenen = new Set<number | null>([null, kaynak]);
  for (const [i, a] of bilgi.emirAdimlari.entries()) {
    const adim = kendi.find((b) => b.opNo === a.opNo);
    const son = i === bilgi.emirAdimlari.length - 1 && (miras === null || adim?.sonAdim !== false);
    const cikti = !son && zincirde && await ciktiVar(a.opNo);
    // Hatalı parçanın kalite ve rework adımı parçanın hâlini değiştirmez; hurdası parçanın geldiği hâlden çeker.
    const hedef: HavuzAdimi['hedef'] = son || cikti ? 'tuketim' : !zincirde ? null : ustler.length > 0 && adim?.zincirDisi === true ? kaynak : await statuOf(a.opNo);
    if (zincirde && hedef !== 'tuketim' && hedef !== kaynak) {
      if (beslenen.has(hedef)) return null;
      beslenen.add(hedef);
    }
    adimlar.push({ opNo: a.opNo, zincirde, kaynak, hedef, girdiler: a.girdiler });
    if (hedef === 'tuketim') zincirde = false; else kaynak = hedef;
  }
  const ilkOpNo = adimlar.find((a) => kendi.find((b) => b.opNo === a.opNo)?.zincirDisi !== true)?.opNo ?? null;
  const cocuklar = (await bolunmeAileleri(db, birim, true)).filter((u) => u.ustId !== null && birim.includes(u.ustId) && !birim.includes(u.id) && !u.iptal);
  let ihtiyac = kendiIhtiyaci ?? 0n;
  // Üstün adımları hammaddeyi hâl değiştirmeden geçirdiyse bölünen işin kopyasında ihtiyaç yazmaz (üstünkündedir); adedinden bulunur.
  if (miras !== null) { if (miras.havuz === null) ihtiyac += adetMiktari(await uretilecek(db, uretimEmriId), tasinan.miktar, tasinan.bolen); }
  else for (const c of cocuklar) if (await hamGecer(db, c.id, adimlar)) ihtiyac -= adetMiktari(await altiylaUretilecek(db, c.id), tasinan.miktar, tasinan.bolen);
  return {
    uretimEmriId, malzemeId, tasinan, opNo: bilgi.opNo, ilkOpNo, adimlar, sayilan: await sayilanlar(db, birim, bilgiler), birim, ustler, cocuklu: cocuklar.length > 0,
    elle, ihtiyac: sifirdan(ihtiyac), gelen, giden, miras,
  };
}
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
    if (a.hedef !== a.kaynak) t += adetMiktari(s.saglam, z.tasinan.miktar, z.tasinan.bolen);
    t += adetMiktari(s.hurda, z.tasinan.miktar);
  }
  return t;
}

interface HavuzDurumu { kota: bigint; cekilen: bigint; sayilan: bigint; giren: bigint; gecen: bigint }
// kota: sayımın önce gerçek stoktan alacağı; gecen: ondan sonra elle verilenden karşılanabilecek (yalnız birimin kendisindeki).
async function havuzDurumu(db: Db, z: ElleZinciri, havuz: number | null): Promise<HavuzDurumu | null> {
  const besleyen = havuz === null ? undefined : z.adimlar.find((a) => a.zincirde && a.hedef === havuz && a.kaynak !== havuz);
  const mirastan = besleyen === undefined && havuz !== null;
  if (mirastan && z.miras?.havuz !== havuz) return null;
  const { giren, cekilen } = havuzAkisi((await sorgular.emrinHavuzAkisi(db, z.birim, z.malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) })), havuz, besleyen?.kaynak);
  const sayilan = havuzSayilani(z, havuz);
  if (havuz === null) return { kota: sifirdan(z.ihtiyac - z.elle), cekilen, sayilan, giren, gecen: z.elle };
  const ayrilan = async (emirler: readonly number[]): Promise<bigint> => {
    const l = await acikRezerveler(db, z.malzemeId, havuz);
    return emirler.reduce((t, id) => t + (l.get(id) ?? 0n), 0n);
  };
  const verilen = z.giden.get(havuz) ?? 0n;
  // Bölünen işin stoktan beklediği, ona ve üstlerine bu hâlde ayrılmış parçadır (sayım üstün ayrılanını kola geçirir: ustPayiniGecir).
  if (mirastan) return { kota: cekilen + await ayrilan([z.uretimEmriId, ...z.ustler]), cekilen, sayilan, giren, gecen: mirasElle(z, havuz) };
  // 4275 D2c: elle giriş önceki adım sayılmadan gelebilir; besleyenin henüz geçirmediği elle verilen de bu havuzdan geçmiş sayılır
  // (üst sınır elle verilen). Sayılmasaydı ara adımın elle eksisi geç gelen sayımın mahsup ettiği kadar kalıcı kalırdı.
  const gecen = elleKanalindaMi(db) ? (z.miras === null || z.miras.havuz === null ? z.elle : mirasElle(z, z.miras.havuz)) - verilen
    : adetMiktari(z.sayilan.get(besleyen!.opNo)?.saglam ?? 0n, z.tasinan.miktar, z.tasinan.bolen) - giren - verilen;
  // Havuza girenin bir kısmı bölünen işe ayrıldıysa emir onu kullanmaz: kota kendisine kalandır.
  const kota = z.cocuklu ? enAzi(giren, cekilen + await ayrilan([z.uretimEmriId])) : giren;
  return { kota, cekilen, sayilan, giren, gecen: sifirdan(gecen) };
}
// Bölünen işin geldiği hâldeki elle verileni: sayımlarında üstten aldığı ve (kendi hammadde ihtiyacından artan) kendisine verilen.
const mirasElle = (z: ElleZinciri, havuz: number): bigint => sifirdan(z.elle - z.ihtiyac) + (z.gelen.get(havuz) ?? 0n) - (z.giden.get(havuz) ?? 0n);
const kullanilan = (d: HavuzDurumu): bigint => sifirdan(d.sayilan - enCok(d.cekilen, 0n));

// Üst emirlerin bu hâldeki kullanılmamış elle verileni, en yakından.
async function usttekiKullanilmayan(db: Db, z: ElleZinciri, havuz: number, urunNo: number, yalnizOku: boolean): Promise<{ emirId: number; olan: bigint }[]> {
  const sonuc: { emirId: number; olan: bigint }[] = [];
  for (const emirId of z.ustler) {
    const ust = await zinciriKur(db, emirId, urunNo, { malzemeId: z.malzemeId, kilitle: false, yalnizOku });
    const d = ust === null ? null : await havuzDurumu(db, ust, havuz);
    if (ust === null || d === null) continue;
    // Geri alınmış elle verilen parçaya geçmiş görünse de verilmez: emirde duran toplam sınırdır.
    const eldeki = ust.elle + payToplami(ust.gelen) - (ust.gelen.get(null) ?? 0n) - (payToplami(ust.giden) - (ust.giden.get(null) ?? 0n));
    sonuc.push({ emirId, olan: sifirdan(enAzi(d.gecen, eldeki) - kullanilan(d)) });
  }
  return sonuc;
}

export const elleZinciri = (db: Db, uretimEmriId: number, urunNo: number, bilgi: AdimBilgisi): Promise<ElleZinciri | null> =>
  zinciriKur(db, uretimEmriId, urunNo, { bilgi, kilitle: true, yalnizOku: false });

// Bu sayımın havuz payının mahsubu (ileri) ya da geri verilmeyecek kısmı (geri). Malzeme zincirin taşınanı değilse ya da bu adım o havuzdan
// çekmiyorsa null: eski yol geçerlidir. Üst emrin elle verileninden karşılanan (ve geri almada ona dönen) kısım pay kaydıyla yazılır.
export async function havuzMahsubu(
  db: Db, y: { kisiId: number; malzemeId: number }, z: ElleZinciri | null, malzemeId: number, havuz: number | null, q: bigint, yon: 'ileri' | 'geri',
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
    const mahsup = havuzGeriPayi({ q, kota: d.kota, cekilen: d.cekilen, sayilanOnce: d.sayilan + q });
    if (mirastan && mahsup > 0n) {
      const alinan = await ustlerdenAlinan(db, z, havuz);
      await yaz(siraylaAl(mahsup, z.ustler.map((emirId) => ({ emirId, olan: alinan.get(emirId) ?? 0n })).reverse()), true);
    }
    return mahsup;
  }
  const sayilanOnce = d.sayilan - q;
  const ustte = mirastan ? await usttekiKullanilmayan(db, z, havuz, y.malzemeId, false) : [];
  const mahsup = havuzPayi({ q, kota: d.kota, cekilen: d.cekilen, elleGecen: d.gecen + ustte.reduce((t, x) => t + x.olan, 0n), sayilanOnce });
  const kendi = sifirdan(d.gecen - sifirdan(sayilanOnce - d.cekilen));
  if (mahsup > kendi) await yaz(siraylaAl(mahsup - kendi, ustte), false);
  return mahsup;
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
interface HamDurumu { elle: bigint; ihtiyac: bigint; sayilan: bigint; cekilen: bigint }
async function hamDurumu(db: Db, uretimEmriId: number, malzemeId: number, yalnizOku: boolean): Promise<HamDurumu> {
  const e = await uretimEmriOzeti(db, uretimEmriId);
  const z = e?.malzemeNo == null ? null : await zinciriKur(db, uretimEmriId, e.malzemeNo, { malzemeId, kilitle: false, yalnizOku });
  const ihtiyacsiz = e?.ustKayit === true;
  if (z !== null) {
    const d = (await havuzDurumu(db, z, null))!;
    return { elle: z.elle, ihtiyac: ihtiyacsiz ? 0n : z.ihtiyac, sayilan: d.sayilan, cekilen: d.cekilen };
  }
  const birim = await birimi(db, uretimEmriId);
  const bilgiler = await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, birim)).values()].flat());
  const sayimlar = await sayilanlar(db, birim, bilgiler);
  const kendi = [...bilgiler.values()].filter((b) => b.uretimEmriId === uretimEmriId);
  let sayilan = 0n;
  for (const b of kendi) {
    const s = sayimlar.get(b.opNo);
    for (const [i, g] of b.girdiler.entries()) {
      if (g.malzemeNo !== malzemeId) continue;
      sayilan += adetMiktari(s?.saglam ?? 0n, g.miktar, g.bolen) + (i === 0 && b.oncekiOpNolari.length === 0 ? adetMiktari(s?.hurda ?? 0n, g.miktar) : 0n);
    }
  }
  const { cekilen } = havuzAkisi((await sorgular.emrinHavuzAkisi(db, birim, malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) })), null);
  return { elle: (await elleSarfi(db, uretimEmriId, malzemeId)).elle, ihtiyac: ihtiyacsiz ? 0n : (await hamIhtiyaci(db, uretimEmriId)).get(malzemeId) ?? 0n, sayilan, cekilen };
}
const hamKullanilmayan = (d: HamDurumu): bigint => sifirdan(d.elle - sifirdan(d.sayilan - enCok(d.cekilen, 0n)));

// Emir bölündü: kullanılmamış elle verilen, bölünenlerin hammadde ihtiyacına geçer. Döner: malzeme başına bölünenlerin stoktan beklediği
// (yalnız elle verileni olan malzeme); ayrılan bu ağırlıkla bölünür. Çağıran ayrılan kilidini bundan sonra alır.
export async function elleHamPaylastir(db: Db, g: { uretimEmriId: number; bolunenler: readonly { emirId: number; adet: number }[]; kisiId: number }): Promise<Map<number, bigint[]>> {
  const sonuc = new Map<number, bigint[]>();
  const birim = await birimi(db, g.uretimEmriId);
  if ((await sorgular.elleMalzemeleri(db, birim)).length === 0) return sonuc;
  await elleHavuzuKilidi(db, [g.uretimEmriId]);
  const malzemeler = [...new Set((await sorgular.elleMalzemeleri(db, birim)).map((x) => x.malzemeId))].sort((a, b) => a - b);
  const kartlar = await malzemeOzetleri(db, malzemeler);
  for (const malzemeId of malzemeler) {
    const ust = await hamDurumu(db, g.uretimEmriId, malzemeId, false);
    const elle = hamKullanilmayan(ust);
    if (elle <= 0n) continue;
    const ihtiyaclar: bigint[] = [];
    for (const b of g.bolunenler) ihtiyaclar.push((await hamDurumu(db, b.emirId, malzemeId, false)).ihtiyac);
    if (ihtiyaclar.every((n) => n === 0n)) continue;
    const paylar = ellePaylariBol({
      ihtiyaclar, agirliklar: g.bolunenler.map((b) => b.adet), elle, ayrica: sifirdan(ust.ihtiyac - ust.sayilan), tamSayi: kartlar.get(malzemeId)?.birim?.toLocaleLowerCase('tr') === 'adet',
    });
    await paylariYaz(db, g.bolunenler.map((b, i) => ({
      malzemeId, statuId: null, kaynakEmirId: g.uretimEmriId, hedefEmirId: b.emirId, miktar: paylar[i]!.elle, geri: false, neden: 'İş bölündü', kisiId: g.kisiId,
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
// Elle verileni azaltan işi (geri alma, miktar düzeltme) sarar: kilitler bakiyeden önce alınır, iş bitince bölünenlerin payı denetlenir.
export async function elleGeriAlmayla<T>(
  db: Db, kisiId: number, hareketler: readonly { tur: string; cikisNedeni: string | null; uretimEmriId: number | null; malzemeId: number }[], is: () => Promise<T>,
): Promise<T> {
  const sarflar = new Map(hareketler.flatMap((h) => (h.tur === 'cikis' && h.cikisNedeni === 'uretime_sarf' && h.uretimEmriId !== null
    ? [[`${String(h.uretimEmriId)}:${String(h.malzemeId)}`, { uretimEmriId: h.uretimEmriId, malzemeId: h.malzemeId }] as const] : [])));
  const emirler = [...new Set([...sarflar.values()].map((x) => x.uretimEmriId))].sort((a, b) => a - b);
  for (const id of emirler) await emriStoktanOnceKilitle(db, id);
  if (emirler.length > 0) await elleGeriAlmaKilidi(db, emirler);
  const sonuc = await is();
  for (const x of sarflar.values()) await ellePayiniGeriCek(db, { ...x, kisiId });
  return sonuc;
}
// Elle verilenin geri alınması bakiyeden önce sıraya girer; bölünenler de kilitlenir (payı geri çekilebilir). Emir kilidi yetmez: geri alma ile
// elle verme emri paylaşımlı kilitler, birbirini orada beklemez; biri bakiyeyi, öteki havuzu önce alsaydı karşılıklı beklerlerdi.
async function elleGeriAlmaKilidi(db: Db, emirler: readonly number[]): Promise<void> {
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
async function ellePayiniGeriCek(db: Db, g: { uretimEmriId: number; malzemeId: number; kisiId: number }): Promise<void> {
  const birim = await birimi(db, g.uretimEmriId);
  const { gelen, giden } = await birimPaylariOku(db, birim, g.malzemeId);
  if (payToplami(giden) <= 0n) return;
  const eldeki = binde((await sorgular.emrinStatusuzSarfi(db, birim, g.malzemeId)).elle) + payToplami(gelen);
  const acik = payToplami(giden) - eldeki;
  if (acik <= 0n || await bolunendenCek(db, { ...g, birim, acik }) >= acik) return;
  const paylar = new Map<number, bigint>();
  for (const p of await sorgular.ellePaylari(db, birim, g.malzemeId)) {
    if (!p.geri && birim.includes(p.kaynakEmirId) && !birim.includes(p.hedefEmirId)) paylar.set(p.hedefEmirId, (paylar.get(p.hedefEmirId) ?? 0n) + binde(p.miktar));
    if (p.geri && birim.includes(p.hedefEmirId) && !birim.includes(p.kaynakEmirId)) paylar.set(p.kaynakEmirId, (paylar.get(p.kaynakEmirId) ?? 0n) - binde(p.miktar));
  }
  const kullananlar = [...paylar].filter(([, m]) => m > 0n);
  const nolar = await emirNolari(db, kullananlar.map(([id]) => id));
  throw cakisma(ellePayiKullanildi(kullananlar.map(([id, m]) => ({ emirNo: nolar.get(id) ?? String(id), miktar: bindenMetin(m) }))));
}
async function bolunendenCek(db: Db, g: { uretimEmriId: number; malzemeId: number; kisiId: number; birim: readonly number[]; acik: bigint }): Promise<bigint> {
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
          hal.set(havuz, { elle, ihtiyac: z.ihtiyac, cekilen: d.cekilen, sayilan: d.sayilan, aile: { kota: d.kota, elleGecen: d.gecen + ustte.reduce((t, x) => t + x.olan, 0n) } });
        }
      }
      if (hal.size > 0) malzemeler.set(malzemeId, hal);
    }
    sonuc.set(emirId, malzemeler);
  }
  return sonuc;
}
