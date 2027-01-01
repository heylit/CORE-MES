import { inspect } from 'node:util';
import { kayitNoktasi, vtHataIzi, type Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bolunmeAileleri, bolunmeAilesi, emirDurumlari, emirleriBeklemedenPaylas, emirlerinKatildigi, emrinBirlesmisKollari, hataliKolKararlari, kabulEdilenKaliteAdimlari, kollarinDallari, parcayiBirakanEmirler, parcayiUsttenAlanKollar, type UsttenAlanKol, uretimEmriOzeti, ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, eksiKapanisiCikisNotu, eksiKapanisiNotu, eksiKapanisPayi, etiketsizKalan, kirmizidanOncekiEksi, lotsuzSatirAcigi } from '../kurallar.ts';
import { birimlerinBiraktigi, type SatirHareketi } from '../birakilan-kurallar.ts';
import { girisinEki, ONCEKI_KARARI_BEKLER, SARTLI_GELDI } from '../gecen-karar-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { TeslimHam } from '../sorgular.ts';
import { kaliteDegistir } from './hareket.ts';
import { emirAilesi, istemeyenUstler } from './kol-emri.ts';
import { emrinDuranEksisi } from './rezerv-emri.ts';
import { bakiyeDegistir, hareket, icAkista, siraliKilitle } from './ortak.ts';
import { adimBilgisi, adimGirdiPayi } from './uretim.ts';
import { tutmaDonusumunuYaz } from './tutan.ts';

// 4748: teslim alınmadan sayılan parça istasyonda emrin adına lotsuz eksiye düşer; teslim alınınca lotlu satıra yazılır ve ikisi birbirini
// görmez. Açık kalırsa sayılmış parça sonraki emre boşta görünür. Emrin parçası istasyona alınırken emrin aynı malzeme ve statüdeki açık eksisi
// önce kapanır: eksi hareket lotsuz geri çevrilir, aynı miktar gelen lottan yeniden yazılır; ürün lotunu da geri kazanır. İki hareket birbirinin
// tersi olduğu için emrin ayrılanı ve malzemenin toplamı değişmez, ayrılan bu yüzden yazılmaz.
// Bölünen adımın parçası üst emrin adıyla gelir; kol onu alınmadan saymışsa eksi kolundur ve aynı teslimle kapanır. Kol sayarken payını
// üstten zaten almıştır (4756), ayrılan yine yazılmaz.
// D1b: lotsuz ürün sonraki adımda sarf edilmiş ya da hurda olmuşsa karşılık o çıkıştır: çıkış geri alınır, ürün lotuna kavuşur, aynı çıkış
// lotla yeniden yazılır. Lot geldiğinde ürün yolda, etiketli ya da fasondaysa eksi açık kalır, ürün ilerleyince kapanır (ilerleyinceEksiyiKapat).
// 4862: hatalı ayrılıp kabul edilen (ya da hurda) parçanın eksisi kendi kolundadır, aynı teslimle kapanır. Katılmış kolun parçasını katıldığı
// emir taşır ve kullanır: karşılık birimde (o emir ile ona katılmış kollar) aranır; çevirme eksinin sahibi, çıkış kendi emri adına yazılır.
// 4917: parça henüz katılmamış kolda ilerlemişse (fasondan dönmüş, sonraki adımda sayılmış, hatalı ayrılmış) karşılık orada da aranır. Önce kendi
// birimi. Kolun kendi çevirdiği ve kendi eksisinin beklediği parça üstün değildir: bu pay dal başınadır (kolun kolu, parçayı koldan almıştır).
interface Birim { id: number; uyeler: readonly number[] }
// Karşılığın sahibi: eksinin kendi birimi ya da parçayı alan kolun birimi. dal: kolun payı; kendi biriminde null, sınır yoktur.
interface Kaynak { birim: Birim; dal: { kalan: bigint } | null; urunler: sorgular.LotsuzUrun[]; cikislar: sorgular.LotsuzCikis[] }
// gidisSiniri (5219): eksi, onayla fasona fazla giden parçadır; bitmiş işin artanıyla en çok bu kadarı kapanır. Çevirme ve çıkış eksisinde yoktur.
interface EmirEksisi { uretimEmriId: number; birim: Birim; aile: Aile; eksiler: sorgular.AcikEksi[]; kaynaklar: Kaynak[]; gidisSiniri?: bigint }
export type EksiKapanisi = EmirEksisi[];
// Eksiyi kapatan parça: teslim alınan ya da (id ve no null) eksinin yerinde duran. kararin: KapanisSecenegi.
type Gelen = Pick<TeslimHam, 'malzemeId' | 'partiId' | 'statuId' | 'kaynakKonumId' | 'hedefKonumId' | 'uretimEmriId' | 'kaliteDurumu'> & { id: number | null; no: string | null; kararin?: true; uyarilar?: string[] };
type EmirliGelen = Gelen & { uretimEmriId: number };
// 5744: şartlı kabul edilmiş lot da eksiyi kapatır; karar bekleyen kapatmaz. 5771: sayılan parça kırmızıysa kırmızı lot kapatır.
// Lotuna kavuşan parça lotun kalitesini alır.
const kapatirMi = (kalite: string): kalite is 'serbest' | 'sartli' | 'red' => kalite === 'serbest' || kalite === 'sartli' || kalite === 'red';
const lotunKalitesi = <K extends string>(t: Pick<Gelen, 'kaliteDurumu'>, kalite: K): K | 'sartli' | 'red' =>
  (t.kaliteDurumu === 'red' ? 'red' : kalite === 'serbest' && t.kaliteDurumu === 'sartli' ? 'sartli' : kalite);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const EKSI_KAPANAN_YERLER = ['istasyon', 'ara_alan'];
export const eksiKapananYerMi = async (db: Db, konumId: number): Promise<boolean> => EKSI_KAPANAN_YERLER.includes((await sorgular.konumBul(db, konumId))?.tur ?? '');
type Anahtar = Parameters<typeof siraliKilitle>[1];

type Aile = Awaited<ReturnType<typeof bolunmeAilesi>>;
// 4940: iptal edilen (hiç başlamamış) kolun duran parçası üstünündür: hareketi kolun adında kalır, ayrılanı üste dönmüştür. Birimi üstünküdür.
async function emrinAilesi(db: Db, emirId: number): Promise<Aile> {
  const aile = await bolunmeAilesi(db, emirId);
  const birimi = (id: number, derinlik = 0): number => {
    const x = aile.find((y) => y.emirId === id);
    return x === undefined || x.birimId !== id || x.iptalUstId === null || derinlik > aile.length ? x?.birimId ?? id : birimi(x.iptalUstId, derinlik + 1);
  };
  return aile.map((x) => ({ ...x, birimId: birimi(x.emirId) }));
}
function emrinBirimi(aile: Aile, emirId: number): Birim {
  const id = aile.find((x) => x.emirId === emirId)?.birimId ?? emirId;
  return { id, uyeler: aile.filter((x) => x.birimId === id).map((x) => x.emirId) };
}
// Teslimin parçasını alanlar. kendi: teslimin emri ve katıldığı emirler; kolların payı adımlarına bakılarak bulunur.
interface TeslimiAlanlar { kendi: number[]; kollar: UsttenAlanKol[] }
// Lot ve bakiyeden önce çağrılır, teslimin emrini de kilitler: sayım ve karar da önce emirlerini, sonra lotu kilitler. Kararı bekleyen kol da
// kilitlenir ki karar ile teslim birbirini görsün. Kola katılmış kolun çıkışı da yeniden yazılabilir: o da kilitlenir. Hâlsiz (hammadde) teslimde bölünen adımın kolu parçasını kendi adıyla alır.
// 4917: bütün alt kollar kilitlenir (parçaları lotuna kavuşabilir), ama eksisi bu teslimle kapanan yalnız `kollar`dakilerdir.
export async function teslimdenAlanKollariKilitle(db: Db, t: TeslimHam): Promise<TeslimiAlanlar> {
  if (t.uretimEmriId === null) return { kendi: [], kollar: [] };
  // Kolun adıyla yola çıkan parça, kol o arada katılmışsa katıldığı emrindir: onun eksisi de aynı teslimle kapanır.
  const [katildigi, kendi] = [await ustleriyleStoktanOnceKilitle(db, [t.uretimEmriId]), [t.uretimEmriId]];
  for (let e = katildigi.get(t.uretimEmriId) ?? null; e !== null && !kendi.includes(e); e = katildigi.get(e) ?? null) kendi.push(e);
  if (t.partiId === null) return { kendi, kollar: [] };
  const kollar = await parcayiUsttenAlanKollar(db, t.uretimEmriId, t.statuId !== null);
  const altlar = await kollarinDallari(db, kendi);
  await ustleriyleStoktanOnceKilitle(db, [...new Set([...kollar, ...altlar].map((x) => x.emirId))], { katilanlar: true });
  return { kendi, kollar };
}
// Bakiye kilitlerinden önce çağrılır (emir satırları kilitlidir); kilitler teslimin satırlarıyla birlikte, tek sırada alınır. adimAliyorMu:
// kolun adımı bu parçayı (malzeme ve statü) alıyor mu; adım başına bir kez sorulur.
export async function eksiKapanisiHazirla(
  db: Db, t: TeslimHam, { kendi, kollar }: TeslimiAlanlar, adimAliyorMu: (kol: UsttenAlanKol) => Promise<boolean>,
): Promise<EksiKapanisi | null> {
  if (t.uretimEmriId === null || t.partiId === null || !kapatirMi(t.kaliteDurumu)) return null;
  if (!EKSI_KAPANAN_YERLER.includes((await sorgular.konumBul(db, t.hedefKonumId))?.tur ?? '')) return null;
  const emirler = [...new Set([...kendi, ...kollar.map((x) => x.emirId)])];
  const hepsi = await sorgular.emirlerinAcikEksileri(db, { emirler, malzemeId: t.malzemeId, statuId: t.statuId, teslimId: t.id });
  if (hepsi.length === 0) return null;
  const alanAdimlar = new Map<number, boolean>();
  const kolunMu = async (emirId: number): Promise<boolean> => {
    for (const kol of kollar.filter((x) => x.emirId === emirId)) {
      if (!alanAdimlar.has(kol.isEmriId)) alanAdimlar.set(kol.isEmriId, await adimAliyorMu(kol));
      if (alanAdimlar.get(kol.isEmriId) === true) return true;
    }
    return false;
  };
  const eksiliEmirler: number[] = [];
  for (const emirId of emirler) if (hepsi.some((e) => e.uretimEmriId === emirId) && (kendi.includes(emirId) || await kolunMu(emirId))) eksiliEmirler.push(emirId);
  if (eksiliEmirler.length === 0) return null;
  const aile = await emrinAilesi(db, t.uretimEmriId);
  const karsiliklar = new Map<number, Kaynak[]>();
  const kapanis: EksiKapanisi = [];
  for (const uretimEmriId of eksiliEmirler) {
    const [birim, eksiler] = [emrinBirimi(aile, uretimEmriId), hepsi.filter((e) => e.uretimEmriId === uretimEmriId)];
    if (!karsiliklar.has(birim.id) && cevirmeVarMi(eksiler)) karsiliklar.set(birim.id, await kilitliKarsilik(db, t, birim, aile, eksiler[0]!.konumId));
    kapanis.push({ uretimEmriId, birim, aile, eksiler, kaynaklar: karsiliklar.get(birim.id) ?? [] });
  }
  await eksiYerleriniKilitle(db, t.malzemeId, kapanis.flatMap((x) => x.eksiler.map((e) => ({ konumId: e.konumId, statuId: t.statuId }))));
  return kapanis;
}
// 4940: öteki emrin parçası eksiyi tam örtünce lotsuz satır yoktur, bakiye kilidi kapanışları sıraya koymaz: yer başına ayrı kilit. Bakiyeden önce.
export async function eksiYerleriniKilitle(db: Db, malzemeId: number, yerler: readonly { konumId: number; statuId: number | null }[]): Promise<void> {
  const sirali = [...yerler].sort((a, b) => a.konumId - b.konumId || (a.statuId ?? 0) - (b.statuId ?? 0));
  for (const ad of new Set(sirali.map((y) => `stok_eksi_kapanis:${String(y.konumId)}:${String(y.statuId ?? '')}`))) await islemKilidiAl(db, ad, malzemeId);
}
const cevirmeVarMi = (eksiler: readonly sorgular.AcikEksi[]): boolean => eksiler.some((e) => e.cikis === null);
type Dallar = Map<number, Awaited<ReturnType<typeof kollarinDallari>>>;
async function karsilikBul(db: Db, t: Gelen, birim: Birim, aile: Aile, onceKonumId: number, okunan: Dallar = new Map(), gidis = false): Promise<Kaynak[]> {
  const [malzemeId, statuId] = [t.malzemeId, t.statuId];
  const dallar = new Map<number, number>();
  if (!okunan.has(birim.id)) okunan.set(birim.id, await kollarinDallari(db, birim.uyeler));
  for (const { emirId, dalId } of okunan.get(birim.id)!) {
    const { id } = emrinBirimi(aile, emirId);
    if (id !== birim.id && !dallar.has(id)) dallar.set(id, dalId);
  }
  const birimler = [birim, ...[...dallar.keys()].sort((x, y) => x - y).map((id) => emrinBirimi(aile, id))];
  // 5219: fazla giden parça fasondan hâli değişmeden de dönebilir (kontrolü sonraki adımda olan işte).
  const urunler = (await sorgular.birimlerinLotsuzUrunleri(db, { birimler, malzemeId, haricStatuId: gidis ? null : statuId, onceKonumId, aile: aile.map((x) => x.emirId) }))
    .filter((u) => u.statuId !== statuId || donusYeriMi(u));
  const cikislar = await sorgular.birimLotsuzCikislari(db, { birim: birimler.flatMap((x) => x.uyeler), malzemeId, statuId, firmadan: gidis });
  const kaynaklar = birimler.map((x): Kaynak & { dalId: number | undefined } => ({
    birim: x, dalId: dallar.get(x.id), dal: null, urunler: urunler.filter((u) => u.birimId === x.id), cikislar: cikislar.filter((c) => x.uyeler.includes(c.uretimEmriId)),
  })).filter((x) => x.dalId === undefined || x.urunler.length > 0 || x.cikislar.length > 0);
  const dalUyeleri = [...dallar].filter(([, dal]) => kaynaklar.some((x) => x.dalId === dal)).flatMap(([id, dal]) => emrinBirimi(aile, id).uyeler.map((emir) => ({ emir, dal })));
  const kendi = new Map(dalUyeleri.length === 0 ? [] : (await sorgular.lotsuzKendiPaylari(db, { emirler: dalUyeleri.map((x) => x.emir), malzemeId, statuId })).map((x) => [x.uretimEmriId, binde(x.miktar)]));
  const paylar = new Map<number, { kalan: bigint }>();
  for (const { emir, dal } of dalUyeleri) paylar.set(dal, { kalan: (paylar.get(dal)?.kalan ?? 0n) - (kendi.get(emir) ?? 0n) });
  for (const k of kaynaklar) if (k.dalId !== undefined) paylar.get(k.dalId)!.kalan += [...k.urunler.map((u) => u.emrinki), ...k.cikislar.map((c) => c.miktar)].reduce((x, m) => x + binde(m), 0n);
  return kaynaklar.map(({ dalId, ...k }) => ({ ...k, dal: dalId === undefined ? null : paylar.get(dalId)! }));
}
// Birimin satırına etiket, katıldığı emrin adıyla basılır: eşzamanlı basım onun anahtarında bekler.
async function etiketleriKilitle(db: Db, malzemeId: number, kaynaklar: readonly Kaynak[]): Promise<void> {
  for (const k of kaynaklar) for (const u of k.urunler) await sorgular.uretimEtiketiSatiriniKilitle(db, { ...u, malzemeId, partiId: null, uretimEmriId: k.birim.id });
}
async function kilitliKarsilik(db: Db, t: Gelen, birim: Birim, aile: Aile, onceKonumId: number): Promise<Kaynak[]> {
  const k = await karsilikBul(db, t, birim, aile, onceKonumId);
  await etiketleriKilitle(db, t.malzemeId, k);
  return k;
}
// 5219: hedefKonumId eksinin, kaynakKonumId lotun yeridir.
async function emrinGidisEksisi(db: Db, t: Gelen, uretimEmriId: number, birim: Birim, aile: Aile, dallar?: Dallar): Promise<EmirEksisi> {
  const yer = { malzemeId: t.malzemeId, konumId: t.hedefKonumId, statuId: t.statuId };
  const miktar = yer.statuId === null ? '0' : await sorgular.onayliFazlaGiden(db, { ...yer, statuId: yer.statuId, emirler: [uretimEmriId] });
  // İşin kendi lotunda kardeşinin payı yoktur: kardeşin ayrılanı o lotu beklemez (5619).
  const kardesler = t.uretimEmriId !== null && birim.uyeler.includes(t.uretimEmriId) ? aile.map((x) => x.emirId) : [];
  const gidisSiniri = binde(miktar) > 0n ? await ayrilmamis(db, t, kardesler) : 0n;
  if (gidisSiniri <= 0n) return { uretimEmriId, birim, aile, eksiler: [], kaynaklar: [], gidisSiniri };
  return {
    uretimEmriId, birim, aile, gidisSiniri, eksiler: [{ uretimEmriId, konumId: yer.konumId, miktar, teslimdenOnce: true, aciklama: null, cikis: null }],
    kaynaklar: await karsilikBul(db, t, birim, aile, yer.konumId, dallar, true),
  };
}
// Yerde duran lottan, hiçbir işin ayrılanı beklemeyen kadarı: öteki yerlerde duran ayrılanlara yetmiyorsa aradaki, bu lotu bekleyen işindir.
async function ayrilmamis(db: Db, t: Pick<Gelen, 'malzemeId' | 'partiId' | 'statuId' | 'kaynakKonumId'>, beklemeyenler: readonly number[] = []): Promise<bigint> {
  const duranlar = (await sorgular.malzemeBakiyeleri(db, t.malzemeId)).filter((b) => b.statuId === t.statuId && b.kaliteDurumu === 'serbest' && binde(b.miktar) > 0n);
  const topla = (l: readonly { miktar: string }[]): bigint => l.reduce((x, b) => x + binde(b.miktar), 0n);
  const burada = (b: (typeof duranlar)[number]): boolean => b.konumId === t.kaynakKonumId && b.partiId === t.partiId;
  const bekleyen = topla((await sorgular.rezerveler(db, [t.malzemeId])).filter((r) => r.statuId === t.statuId && !beklemeyenler.includes(r.uretimEmriId))) - topla(duranlar.filter((b) => !burada(b)));
  return topla(duranlar.filter(burada)) - (bekleyen > 0n ? bekleyen : 0n);
}
// Artık parça istemeyen üstün yerdeki lota bıraktığından hiçbir işin ayrılanı beklemeyen: aynı lottaki başka işin parçası girmez.
export async function ustunArtani(db: Db, y: { malzemeId: number; konumId: number; partiId: number; statuId: number | null }, ust: number): Promise<bigint> {
  const aile = await emrinAilesi(db, ust);
  const birakilan = (await lotlarinBirakilani(db, { ...y, emirler: emrinBirimi(aile, ust).uyeler }, aile)).get(y.partiId) ?? 0n;
  const bos = await ayrilmamis(db, { ...y, kaynakKonumId: y.konumId });
  return bos < birakilan ? bos : birakilan;
}
async function emrinEksisi(db: Db, t: Gelen, uretimEmriId: number, birim: Birim, aile: Aile, dallar?: Dallar): Promise<EmirEksisi> {
  const eksiler = await sorgular.emirlerinAcikEksileri(db, { emirler: [uretimEmriId], malzemeId: t.malzemeId, statuId: t.statuId, teslimId: t.id });
  return { uretimEmriId, birim, aile, eksiler, kaynaklar: cevirmeVarMi(eksiler) ? await karsilikBul(db, t, birim, aile, eksiler[0]!.konumId, dallar) : [] };
}
// Fasondan dönen parça karantinada karar bekler, kararla mal kabul alanına çıkar.
const donusYeriMi = (u: sorgular.LotsuzUrun): boolean => u.konumTuru === 'karantina' || u.konumTuru === 'kabul';
export const eksiKapanisiKilitleri = (t: Gelen, k: EksiKapanisi | null): Anahtar[] => (k ?? []).flatMap((x) => [
  ...x.eksiler.flatMap((e) => [null, t.partiId].map((partiId) => ({ malzemeId: t.malzemeId, konumId: e.konumId, partiId, statuId: t.statuId, kaliteDurumu: partiId === null ? 'serbest' as const : t.kaliteDurumu }))),
  ...x.kaynaklar.flatMap((y) => [...y.urunler, ...y.cikislar]).flatMap((u) => [null, t.partiId].map((partiId) => ({ malzemeId: t.malzemeId, konumId: u.konumId, partiId, statuId: u.statuId, kaliteDurumu: partiId === null ? u.kaliteDurumu : lotunKalitesi(t, u.kaliteDurumu) }))),
  // Fason dönüşü ve kolun parçası eksinin yerinden geçer (lotaKavustur).
  ...x.kaynaklar.flatMap((y) => (y.dal === null ? y.urunler.filter(donusYeriMi) : [...y.urunler, ...y.cikislar])).flatMap((u) => x.eksiler.flatMap((e) => [null, t.partiId].map((partiId) => ({ malzemeId: t.malzemeId, konumId: e.konumId, partiId, statuId: u.statuId, kaliteDurumu: partiId === null ? 'serbest' as const : t.kaliteDurumu })))),
]);

export async function eksiyiKapat(db: Db, kisiId: number, t: Gelen, alinan: bigint, kapanis: EksiKapanisi, kardesler: readonly number[] = []): Promise<void> {
  // 5000: kapanmış emrin parçası yalnız eksisi için gelir ve bir daha sayılmaz: eksiyi gelenin kendisi kapatır, kaynakta artan yerinde kalır.
  const bitmis = alinan > 0n && !(ACIK_EMIR_DURUMLARI as readonly string[]).includes((await emirDurumlari(db, [t.uretimEmriId!])).get(t.uretimEmriId!) ?? '');
  const kaynaktaki = bitmis ? [] : await kaynaktaKalan(db, t, kardesler);
  for (const x of kaynaktaki) if (x.partiId !== t.partiId) await lotlaKapat(db, kisiId, { ...t, partiId: x.partiId }, { alinan: 0n, kaynakta: x.miktar }, kapanis);
  await lotlaKapat(db, kisiId, t, { alinan, kaynakta: kaynaktaki.find((x) => x.partiId === t.partiId)?.miktar ?? 0n }, kapanis);
}
async function lotlaKapat(db: Db, kisiId: number, t: Gelen, kalan: { alinan: bigint; kaynakta: bigint }, kapanis: EksiKapanisi): Promise<void> {
  const aciklar = new Map<number, bigint>();
  const otekiEksiler = new Map<string, bigint>();
  const dallar: Dallar = new Map();
  // Ailede başka emrin açık eksisi ya da ayrılanı yoksa duran parçanın hepsi eksinin sahibinindir. Kapanış ayrılanı değiştirmez: bir kez okunur.
  let ayrilanlar: number[] | null = null;
  const otekininPayiVar = async (k: EmirEksisi): Promise<boolean> => {
    if (kapanis.some((x) => x.birim.id !== k.birim.id && x.eksiler.length > 0)) return true;
    ayrilanlar ??= (await sorgular.rezerveler(db, [t.malzemeId])).filter((r) => r.statuId === t.statuId && binde(r.miktar) > 0n).map((r) => r.uretimEmriId);
    return k.aile.some((x) => x.birimId !== k.birim.id && ayrilanlar!.includes(x.emirId));
  };
  for (const k of kapanis) for (const e of k.eksiler) {
    if (!aciklar.has(e.konumId)) aciklar.set(e.konumId, await lotsuzAcik(db, t.malzemeId, { konumId: e.konumId, statuId: t.statuId, kaliteDurumu: 'serbest' }, k.aile));
  }
  for (const onceki of kapanis) {
    // Aynı emrin başka teslimi ya da sayımı bakiye kilidi beklenirken eksiyi kapatmış olabilir: yalnız kilitli satırlar, güncel hâliyle.
    const k = kilitliKalan(onceki, await (onceki.gidisSiniri === undefined ? emrinEksisi : emrinGidisEksisi)(db, t, onceki.uretimEmriId, onceki.birim, onceki.aile, dallar));
    const sahibi: EmirliGelen = { ...t, uretimEmriId: k.uretimEmriId };
    // 5082: üstün gelen parçası kolun yalnız duran parçasını beklediği eksisini kapatır; fazla sayılan, öteki kolların parçasıyla kapanmaz.
    // 5092: fazla sayan parçayı kendi getirse de sınır aynıdır; ailede payı olan başka emir yoksa eksisinin hepsini kapatır.
    const kendisinin = t.uretimEmriId !== null && k.birim.id === emrinBirimi(k.aile, t.uretimEmriId).id;
    const sinirli = k.gidisSiniri === undefined && k.eksiler.length > 0 && t.statuId !== null && t.uretimEmriId !== null && k.aile.length > 1 && (!kendisinin || await otekininPayiVar(k));
    let sinir = sinirli ? (await emrinDuranEksisi(db, t.malzemeId, t.statuId!, k.uretimEmriId))?.duranEksi ?? null : k.gidisSiniri ?? null;
    // Ayrılıp kabul edilen parçanın kararı verilmiştir: kırmızı lot onun yerine geçmez, eksisi sağlam parçayı bekler.
    if (t.kaliteDurumu === 'red' && k.eksiler.length > 0 && (await kabulEdilenKaliteAdimlari(db, [k.uretimEmriId])).some((x) => x.hataliEmirId !== k.uretimEmriId)) sinir = 0n;
    else if (t.kaliteDurumu === 'red' && k.eksiler.length > 0) {
      const kalanEksi = k.eksiler.reduce((x, e) => x + binde(e.miktar), 0n) - await kirmizidanOncekiler(db, t, k);
      if (sinir === null || kalanEksi < sinir) sinir = kalanEksi > 0n ? kalanEksi : 0n;
    }
    for (const e of k.eksiler) {
      const acik = aciklar.get(e.konumId)!;
      const pay = eksiKapanisPayi({ miktar: [binde(e.miktar), acik, ...(sinir === null ? [] : [sinir])].reduce((x, y) => (y < x ? y : x)), teslimdenOnce: e.teslimdenOnce }, kalan);
      const yerler = [{ konumId: t.kaynakKonumId, miktar: pay.kaynaktan }, { konumId: t.hedefKonumId, miktar: pay.alinandan }].filter((y) => y.miktar > 0n);
      if (yerler.length === 0) continue;
      const kapanan = e.cikis === null ? await cevirmeyiKapat(db, kisiId, sahibi, t, e, yerler, k, otekiEksiler) : await cikisiKapat(db, kisiId, sahibi, t, e, e.cikis, yerler);
      kalan.kaynakta -= kapanan.get(t.kaynakKonumId) ?? 0n;
      kalan.alinan -= kapanan.get(t.hedefKonumId) ?? 0n;
      const toplam = [...kapanan.values()].reduce((x, m) => x + m, 0n);
      aciklar.set(e.konumId, acik - toplam);
      // 5732: veren iş sayarken kolun parçasını da kendine ayırmıştı; parça gidince ayrılanı da iner. İnmezse elle verilenin payını ayrılanından
      // bulan iş, kalan sayımında giden parçayı da stoktan isterdi.
      if (t.kararin === true && toplam > 0n && t.uretimEmriId !== null && t.uretimEmriId !== k.uretimEmriId) {
        await sorgular.rezerveAzalt(db, { malzemeId: t.malzemeId, statuId: t.statuId, uretimEmriId: t.uretimEmriId, miktar: bindenMetin(toplam) });
      }
      if (sinir !== null) sinir -= toplam;
    }
  }
}

// 5771: sayım kırmızıdan önce sağlam ve kararını bekleyen parçayı alır. Birimin istasyona yoldaki parçası ve orada karar bekleyeni kadar eksi kırmızı
// lotla kapanmaz, kendi teslimini ya da kararını bekler; birimin emirleri o parçayı sırayla bekler. Üst işin adıyla gelen parçada kolun sınırı payıdır (5082).
async function kirmizidanOncekiler(db: Db, t: Gelen, k: EmirEksisi): Promise<bigint> {
  const [{ malzemeId, statuId }, emirler] = [t, [...new Set([k.uretimEmriId, ...k.birim.uyeler])]];
  let gelecek = (await sorgular.istasyonlaraYoldakiler(db, { emirler, malzemeId, statuId })).reduce((x, y) => x + binde(y.miktar), 0n);
  const yerler = new Set([t.hedefKonumId, ...k.eksiler.map((e) => e.konumId)]);
  const bekleyenler = (await sorgular.malzemeBakiyeleri(db, malzemeId)).filter((b) => yerler.has(b.konumId) && b.statuId === statuId && b.kaliteDurumu === 'karar_bekliyor' && b.partiId !== null && binde(b.miktar) > 0n);
  for (const konumId of new Set(bekleyenler.map((b) => b.konumId))) {
    const birakilan = await lotlarinBirakilani(db, { emirler, konumId, malzemeId, statuId, kalite: 'karar_bekliyor' }, k.aile);
    for (const b of bekleyenler) if (b.konumId === konumId) gelecek += birakilan.get(b.partiId!) ?? 0n;
  }
  // Kırmızı parça daha yokken sayılıp açık kalan, o gün üretilmiş sağlam parçadandır: işin başka istasyonda duran sağlamı kadarı onu bekler.
  if (statuId !== null && t.partiId !== null) {
    const once = kirmizidanOncekiEksi((await sorgular.eksininAkisi(db, { emirler, malzemeId, statuId, partiId: t.partiId })).map((x) => ({ ...x, miktar: binde(x.miktar) })));
    const duran = once <= 0n ? 0n : await baskaIstasyondakiSaglam(db, { emirler, malzemeId, statuId }, yerler, k.aile);
    gelecek += enAzi(duran, once);
  }
  const oncekiler = emirler.filter((e) => e < k.uretimEmriId);
  if (gelecek <= 0n || oncekiler.length === 0) return gelecek;
  for (const e of await sorgular.emirlerinAcikEksileri(db, { emirler: oncekiler, malzemeId, statuId, teslimId: t.id })) gelecek -= binde(e.miktar);
  return gelecek > 0n ? gelecek : 0n;
}

async function baskaIstasyondakiSaglam(db: Db, y: { emirler: readonly number[]; malzemeId: number; statuId: number }, haric: ReadonlySet<number>, aile: Aile): Promise<bigint> {
  let toplam = 0n;
  const satirlar = (await sorgular.malzemeBakiyeleri(db, y.malzemeId)).filter((b) => b.statuId === y.statuId && b.partiId !== null && !haric.has(b.konumId) && binde(b.miktar) > 0n);
  for (const kalite of ['serbest', 'sartli'] as const) for (const konumId of new Set(satirlar.filter((b) => b.kaliteDurumu === kalite).map((b) => b.konumId))) {
    if (!await eksiKapananYerMi(db, konumId)) continue;
    const birakilan = await lotlarinBirakilani(db, { ...y, konumId, kalite }, aile);
    for (const b of satirlar) if (b.konumId === konumId && b.kaliteDurumu === kalite) toplam += enAzi(binde(b.miktar), birakilan.get(b.partiId!) ?? 0n);
  }
  return toplam;
}

type LotsuzYer = { konumId: number; statuId: number | null; kaliteDurumu: sorgular.LotsuzUrun['kaliteDurumu'] };
// Lotsuz satırda ailenin açık eksisi: öteki emrin orada duran parçası eksiyi örtmez, öteki emrin eksisi aileninki sayılmaz.
export async function lotsuzAcik(db: Db, malzemeId: number, y: LotsuzYer, aile: readonly { emirId: number }[]): Promise<bigint> {
  await sorgular.bakiyeKilitle(db, malzemeId, y.konumId, null, y.statuId, y.kaliteDurumu);
  const n = await sorgular.lotsuzSatirNetleri(db, { ...y, malzemeId, aile: aile.map((x) => x.emirId) });
  return lotsuzSatirAcigi({ bakiye: binde(n.bakiye), kendi: binde(n.kendi), oteki: binde(n.oteki) });
}

function kilitliKalan(kilitli: EmirEksisi, simdi: EmirEksisi): EmirEksisi {
  const yer = (u: { konumId: number; statuId: number; kaliteDurumu: string }): string => [u.konumId, u.statuId, u.kaliteDurumu].join(':');
  const konumlar = new Set(kilitli.eksiler.map((e) => e.konumId));
  const yerler = new Map(kilitli.kaynaklar.map((k) => [k.birim.id, new Set([...k.urunler, ...k.cikislar].map(yer))]));
  return {
    ...simdi, eksiler: simdi.eksiler.filter((e) => konumlar.has(e.konumId)),
    kaynaklar: simdi.kaynaklar.map((k) => ({
      ...k, urunler: k.urunler.filter((u) => yerler.get(k.birim.id)?.has(yer(u)) === true), cikislar: k.cikislar.filter((c) => yerler.get(k.birim.id)?.has(yer(c)) === true),
    })),
  };
}

// Emirlerin (tek birim) yerdeki lot satırlarına kendi bıraktığı parça, lot başına; ailenin öteki birimlerinin sonradan aldığı düşülmüş.
async function lotlarinBirakilani(db: Db, y: { emirler: readonly number[]; konumId: number; malzemeId: number; statuId: number | null; kalite?: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red' }, aile: Aile): Promise<Map<number, bigint>> {
  const KENDI = 0;
  const birimi = (emirId: number): number => (y.emirler.includes(emirId) ? KENDI : aile.find((x) => x.emirId === emirId)?.birimId ?? emirId);
  const lotlar = new Map<number, SatirHareketi[]>();
  for (const h of await sorgular.lotSatiriHareketleri(db, { ...y, emirler: [...new Set([...y.emirler, ...aile.map((x) => x.emirId)])] })) {
    const l = lotlar.get(h.partiId) ?? [];
    l.push({ ...h, birim: birimi(h.uretimEmriId), miktar: binde(h.miktar) });
    lotlar.set(h.partiId, l);
  }
  const sonuc = new Map<number, bigint>();
  for (const [partiId, l] of lotlar) {
    const m = birimlerinBiraktigi(l).get(KENDI) ?? 0n;
    if (m > 0n) sonuc.set(partiId, m);
  }
  return sonuc;
}
// Aynı alıştan doğan lotların yerdeki işlenmemiş malzemesine emirlerin (tek birim) kendi bıraktığı. Lotun yerinde numara alması ya da bölünmesi
// payı değiştirmez.
async function gruptaBirakilan(db: Db, y: { emirler: readonly number[]; konumId: number; malzemeId: number; kalite: 'serbest' | 'sartli' | 'red' }, grup: readonly number[], aile: Aile): Promise<bigint> {
  const birimi = (emirId: number): number => (y.emirler.includes(emirId) ? 0 : aile.find((x) => x.emirId === emirId)?.birimId ?? emirId);
  const hareketler = await sorgular.lotSatiriHareketleri(db, { ...y, statuId: null, grup, emirler: [...new Set([...y.emirler, ...aile.map((x) => x.emirId)])] });
  return birimlerinBiraktigi(hareketler.map((h) => ({ ...h, birim: birimi(h.uretimEmriId), miktar: binde(h.miktar) }))).get(0) ?? 0n;
}
// Lot satırlarında (grup) öteki açık emirlerin kendi bıraktığı; her bölünme ailesi kendi içinde okunur.
async function otekilerinBirakilani(db: Db, y: { konumId: number; malzemeId: number; statuId: number | null; partiler: readonly number[]; emirler: readonly number[]; kalite: 'serbest' | 'sartli' | 'red' }): Promise<bigint> {
  const satirdakiler = (await sorgular.lotSatirininEmirleri(db, y)).filter((e) => !y.emirler.includes(e));
  if (satirdakiler.length === 0) return 0n;
  const aile = await emirAilesi(db, satirdakiler);
  const hepsi = [...new Set([...satirdakiler, ...aile.uyeler])];
  const katildigi = await emirlerinKatildigi(db, hepsi);
  const birimi = (e: number): number => katildigi.get(e)?.emirId ?? e;
  const durumlar = await emirDurumlari(db, [...new Set(hepsi.map(birimi))]);
  const acikMi = (birim: number): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(birim) ?? '');
  const koku = (e: number): number => aile.ustleri(e).at(-1) ?? e;
  const acikKokler = new Set(satirdakiler.filter((e) => acikMi(birimi(e))).map(koku));
  const okunan = hepsi.filter((e) => acikKokler.has(koku(e)));
  if (okunan.length === 0) return 0n;
  const aileler = new Map<number, SatirHareketi[]>();
  for (const h of await sorgular.lotSatiriHareketleri(db, { konumId: y.konumId, malzemeId: y.malzemeId, statuId: y.statuId, grup: y.partiler, emirler: okunan, kalite: y.kalite })) {
    const l = aileler.get(koku(h.uretimEmriId)) ?? [];
    l.push({ ...h, birim: birimi(h.uretimEmriId), miktar: binde(h.miktar) });
    aileler.set(koku(h.uretimEmriId), l);
  }
  const kendi = new Set(y.emirler.map(birimi));
  return [...aileler.values()].flatMap((l) => [...birimlerinBiraktigi(l)]).reduce((t, [birim, m]) => (acikMi(birim) && !kendi.has(birim) && !y.emirler.includes(birim) ? t + m : t), 0n);
}
// Kaynakta duran, emrin (ona katılmış kollarla) oraya bıraktığı parça; hangi lottan alınacağıyla. Başkasının parçası emrin eksisini kapatmaz:
// emrinki oradan emirsiz çıkmışsa aynı satırda kalan, öteki açık emrindir. İşlenmemiş malzeme alışından tanınır: geri dönen lot depoda
// bölünse de, yenisi gitse de bırakılan aynıdır; gönderilirken numara almış, eksik alındığı için duran malzeme ise bırakılmış değildir.
// Eksinin kendi yerinde duran lotta (teslim yoksa) numara ve bölünme, bölünen işin partisine geçen paydır: yalnız o lotun hareketleri okunur, sayılır.
// Önce ötekiler (kardesler): dönen malzeme onlarda durur, gönderilen lotta kalan en son alınır.
async function kaynaktaKalan(db: Db, t: Gelen, kardesler: readonly number[]): Promise<{ partiId: number; miktar: bigint }[]> {
  if (t.partiId === null) return [];
  const duran = async (partiId: number): Promise<bigint> => {
    const b = await sorgular.bakiyeKilitle(db, t.malzemeId, t.kaynakKonumId, partiId, t.statuId, t.kaliteDurumu);
    return b === null ? 0n : binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, t.malzemeId, t.kaynakKonumId, partiId, t.statuId, t.kaliteDurumu));
  };
  const alinacak: { partiId: number; miktar: bigint }[] = [];
  for (const partiId of [...kardesler, t.partiId]) alinacak.push({ partiId, miktar: await duran(partiId) });
  if (alinacak.every((x) => x.miktar <= 0n)) return [];
  const aile = await emrinAilesi(db, t.uretimEmriId!);
  const emirler = [...new Set([t.uretimEmriId!, ...emrinBirimi(aile, t.uretimEmriId!).uyeler])];
  const yer = { konumId: t.kaynakKonumId, malzemeId: t.malzemeId, statuId: t.statuId, emirler, kalite: t.kaliteDurumu === 'sartli' || t.kaliteDurumu === 'red' ? t.kaliteDurumu : 'serbest' as const };
  const alisla = t.statuId === null && t.id !== null;
  const partiler = alisla ? (await sorgular.ayniAlistanLotlar(db, t.malzemeId, t.partiId)).map((x) => x.partiId) : [t.partiId];
  const net = alisla ? await gruptaBirakilan(db, yer, partiler, aile) : (await lotlarinBirakilani(db, yer, aile)).get(t.partiId) ?? 0n;
  if (net <= 0n) return [];
  let toplam = 0n;
  // Öteki lotlar kilitsiz okunur: teslimin kilit sırasında yoklar, sonradan kilitlemek aynı alıştan alan işleri birbirine kilitler.
  const kilitsiz = partiler.length > alinacak.length ? await kaynaktakiLotlar(db, t) : new Map<number, bigint>();
  for (const p of partiler) toplam += alinacak.find((x) => x.partiId === p)?.miktar ?? kilitsiz.get(p) ?? 0n;
  const bos = toplam - await otekilerinBirakilani(db, { ...yer, partiler });
  let kalan = bos < net ? bos : net;
  return alinacak.flatMap((x) => {
    const miktar = x.miktar < kalan ? x.miktar : kalan;
    if (miktar <= 0n) return [];
    kalan -= miktar;
    return [{ partiId: x.partiId, miktar }];
  });
}
// Teslimin kaynağında lot başına, onun kalitesinde duran miktar, yolda ayrılanı düşülmüş; kilit almaz.
async function kaynaktakiLotlar(db: Db, t: Gelen): Promise<Map<number, bigint>> {
  const lotlar = new Map<number, bigint>();
  const ekle = (x: { partiId: number | null; statuId: number | null; kaliteDurumu: string }, miktar: bigint): void => {
    if (x.partiId !== null && x.statuId === t.statuId && x.kaliteDurumu === t.kaliteDurumu) lotlar.set(x.partiId, (lotlar.get(x.partiId) ?? 0n) + miktar);
  };
  for (const b of await sorgular.malzemeBakiyeleri(db, t.malzemeId)) if (b.konumId === t.kaynakKonumId) ekle(b, binde(b.miktar));
  for (const y of await sorgular.konumlardakiYoldaAyrilanlar(db, t.malzemeId, [t.kaynakKonumId])) ekle(y, -binde(y.miktar));
  return lotlar;
}
// Eksiyi, gönderilen lotla birlikte kapatabilecek lotlar: aynı alıştan doğmuş, işin (katılmış kollarla) kendi numaralı lotları.
export async function kardesLotlar(db: Db, t: Gelen): Promise<number[]> {
  if (t.partiId === null || t.statuId !== null || t.uretimEmriId === null) return [];
  const { uyeler } = emrinBirimi(await emrinAilesi(db, t.uretimEmriId), t.uretimEmriId);
  const isin = new Set([t.uretimEmriId, ...uyeler]);
  return (await sorgular.ayniAlistanLotlar(db, t.malzemeId, t.partiId)).filter((x) => x.partiId !== t.partiId && x.emirId !== null && isin.has(x.emirId)).map((x) => x.partiId);
}

type Yer = { konumId: number; miktar: bigint };

// Eksi başka yerdeyse (önceki istasyonda kalan parça ya da istasyondan ayrı giriş yeri) lot önce emrin adıyla oraya taşınır: lotlu düşüm lotun
// bulunmadığı yerde yazılmaz.
async function lotuGetir(db: Db, kisiId: number, t: Gelen, y: Yer, hedefKonumId: number, aciklama: string): Promise<void> {
  if (y.konumId === hedefKonumId) return;
  const { malzemeId, partiId, statuId, kaliteDurumu } = t;
  const b = await sorgular.bakiyeKilitle(db, malzemeId, y.konumId, partiId, statuId, kaliteDurumu);
  await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId, miktar: bindenMetin(y.miktar), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', uretimEmriId: t.uretimEmriId, aciklama,
    kaynakKonumId: y.konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: kaliteDurumu, hedefKonumId, hedefStatuId: statuId, hedefKaliteDurumu: kaliteDurumu,
  }));
  await bakiyeDegistir(db, { malzemeId, konumId: y.konumId, partiId, statuId, kaliteDurumu, fark: -y.miktar });
  await bakiyeDegistir(db, { malzemeId, konumId: hedefKonumId, partiId, statuId, kaliteDurumu, fark: y.miktar, ilkGiris: b?.ilkGiris ?? null });
}

// 5252: teslim yoldayken aynı işin (kolları dahil) lotsuz satırdan saydığı parça, alınandan yerine döner; kaynakta eksi kalmaz.
export async function yoldaykenSayilaniKapat(db: Db, t: TeslimHam, alinan: bigint): Promise<bigint> {
  if (t.uretimEmriId === null || t.partiId !== null || t.kaliteDurumu !== 'serbest' || alinan > binde(t.miktar)) return 0n;
  if (!EKSI_KAPANAN_YERLER.includes((await sorgular.konumBul(db, t.hedefKonumId))?.tur ?? '')) return 0n;
  const aile = (await emrinAilesi(db, t.uretimEmriId)).map((x) => x.emirId);
  const sayilan = binde(await sorgular.yoldaykenSayilan(db, { id: t.id, emirler: aile, malzemeId: t.malzemeId, statuId: t.statuId, konumId: t.kaynakKonumId }));
  if (sayilan <= 0n) return 0n;
  const n = await sorgular.lotsuzSatirNetleri(db, { konumId: t.kaynakKonumId, statuId: t.statuId, kaliteDurumu: 'serbest', malzemeId: t.malzemeId, aile });
  const eksik = alinan - (binde(n.bakiye) - binde(n.oteki));
  return eksik <= 0n ? 0n : eksik < sayilan ? eksik : sayilan;
}
export const alinandanYerineKoy = (db: Db, kisiId: number, t: TeslimHam, miktar: bigint): Promise<void> =>
  lotuGetir(db, kisiId, t, { konumId: t.hedefKonumId, miktar }, t.kaynakKonumId, eksiKapanisiNotu(t.no, null));

// Lotsuz sarf ya da hurda çıkışı bütün geri alınır; lotla payı gelen lottan (getir onu çıkışın yerine getirir), kalan yine lotsuz yazılır;
// kalanın hareketi döner.
type Cikis = Omit<sorgular.LotsuzCikis, 'statuId'> & { statuId: number | null };
async function cikisiLotla(
  db: Db, kisiId: number, t: EmirliGelen, c: Cikis, lotla: bigint, aciklama: string, getir: () => Promise<void>,
): Promise<number | null> {
  const { malzemeId } = t;
  let kalanId: number | null = null;
  const { uretimEmriId, konumId, statuId, kaliteDurumu } = c;
  await sorgular.hareketYaz(db, hareket({
    tur: 'geri_alma', malzemeId, miktar: c.miktar, kisiId, hedefKonumId: konumId, hedefStatuId: statuId, hedefKaliteDurumu: kaliteDurumu, uretimEmriId, geriAlinanId: c.hareketId, aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId, konumId, partiId: null, statuId, kaliteDurumu, fark: binde(c.miktar) });
  await getir();
  for (const [miktar, partiId] of [[lotla, t.partiId], [binde(c.miktar) - lotla, null]] as const) {
    if (miktar <= 0n) continue;
    const kalite = partiId === null ? kaliteDurumu : lotunKalitesi(t, kaliteDurumu);
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId, miktar: bindenMetin(miktar), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: konumId, kaynakStatuId: statuId,
      kaynakKaliteDurumu: kalite, onayliEksi: partiId === null && c.onayliEksi, cikisNedeni: c.neden, uretimEmriId, isEmriId: c.isEmriId, aciklama: eksiKapanisiCikisNotu(t.no, c.aciklama),
    }));
    await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId, kaliteDurumu: kalite, fark: -miktar });
    if (partiId === null) kalanId = id;
    else if ((t.kaliteDurumu === 'sartli' || t.kaliteDurumu === 'red') && (kaliteDurumu === 'serbest' || kaliteDurumu === 'karar_bekliyor') && c.neden === 'uretime_sarf' && c.isEmriId !== null) {
      const kalan = await urunuLotaUydur(db, kisiId, { uretimEmriId, isEmriId: c.isEmriId, malzemeId, statuId, partiId, miktar }, eksiKapanisiNotu(t.no, c.aciklama), t.kaliteDurumu);
      if (kalan > 0n) t.uyarilar?.push((t.kaliteDurumu === 'red' ? kirmizisizUrun : sartsizUrun)(bindenMetin(kalan)));
    }
  }
  return kalanId;
}
export const sartsizUrun = (adet: string): string => `Bu lotun şartlı kabul edilmiş parçasından yapılan ${adet} ürün sevke ayrılmış ya da stoktan çıkmış; şart o ürüne yazılamadı.`;
export const kirmizisizUrun = (adet: string): string => `Bu lotun reddedilmiş parçasından yapılan ${adet} ürün sevke ayrılmış ya da stoktan çıkmış; o ürün kırmızıya alınamadı, sevkten önce kontrol edin.`;
const PAY_ARTIGI = 3n;
// Bir adedin payı yukarı yuvarlanır, küçük kiloda fark adet adet birikir: birim çok adetten okunur.
const OLCEK = 10_000;
// İlk parça reddi, parçası henüz gelmemiş ürünü de kırmızıya alır; reddi biliniyorken önden sayılan ürün kırmızı girer. Parça sonra gelince ürünü zaten kırmızıdır, bir ürün daha alınmaz.
// Kırmızı girişin öteki malzemelerin kırmızısından yapılan kadarı bu redde sayılmaz; malzemeler ayrı ürünlere girmiş sayılır, eksik kırmızı kalmaz.
type GirdiPayi = { malzemeId: number; statuId: number | null; miktar: bigint };
async function redliUrunPayi(db: Db, c: { urun: number; emirler: readonly number[]; malzemeId: number; statuId: number | null; partiId: number; isEmriId: number; miktar: bigint; olcekte: bigint }, paylar: readonly GirdiPayi[], istenen: bigint): Promise<bigint> {
  const r = await sorgular.retteKirmizi(db, c), adede = (m: bigint, ek: bigint, olcekte = c.olcekte): bigint => ((m * BigInt(OLCEK) + ek) / olcekte) * 1000n;
  const oburden = (await sorgular.oburKirmiziSarflar(db, c.isEmriId, c)).map((o) => {
    const pay = paylar.find((k) => k.malzemeId === o.malzemeId && k.statuId === o.statuId)?.miktar ?? 0n;
    return pay <= 0n ? 0n : adede(binde(o.miktar), pay - 1n, pay);
  }).reduce((x, y) => x + y, 0n);
  const girenler = binde(r.giren), giren = girenler > oburden ? girenler - oburden : 0n;
  const sahipsiz = binde(r.urun) + giren - adede(binde(r.sarf) - c.miktar, c.olcekte - 1n), lotta = adede(binde(r.lotta), c.olcekte / 2n);
  const pay = [sahipsiz, lotta + giren, istenen].reduce((x, y) => (y < x ? y : x));
  return pay > 0n ? pay : 0n;
}
// Parça lotu gelmeden ürün olmuşsa lotun şartını ya da reddini ürün taşır; gönderilmek üzere ayrılmış ya da stoktan çıkmış ürün değişmez.
async function urunuLotaUydur(db: Db, kisiId: number, c: { uretimEmriId: number; isEmriId: number; malzemeId: number; statuId: number | null; partiId: number; miktar: bigint }, aciklama: string, hedef: 'sartli' | 'red'): Promise<bigint> {
  const urun = (await adimBilgisi(db, c.isEmriId))?.sonAdim === true ? (await uretimEmriOzeti(db, c.uretimEmriId))?.malzemeNo ?? null : null;
  const paylar = urun === null ? null : await adimGirdiPayi(db, c.uretimEmriId, c.isEmriId, OLCEK), olcekte = paylar?.find((k) => k.malzemeId === c.malzemeId && k.statuId === c.statuId)?.miktar;
  if (urun === null || paylar == null || olcekte === undefined || olcekte <= 0n) return 0n;
  // Şartlı payı yarım parçalık da olsa ürün şartlıdır; yuvarlama artığı pay sayılmaz.
  const pay = c.miktar - (olcekte > 2n * PAY_ARTIGI * BigInt(OLCEK) ? PAY_ARTIGI : 0n);
  let kalan = pay <= 0n ? 0n : ((pay * BigInt(OLCEK) + olcekte - 1n) / olcekte) * 1000n;
  const emirler = [c.uretimEmriId, ...await emrinBirlesmisKollari(db, c.uretimEmriId)];
  if (hedef === 'red') kalan -= await redliUrunPayi(db, { ...c, urun, emirler, olcekte }, paylar, kalan);
  const partiler = await sorgular.sayimGirisliPartiler(db, urun, emirler);
  const satirlar = (await sorgular.malzemeBakiyeleri(db, urun)).filter((x) => x.partiId !== null && partiler.includes(x.partiId) && binde(x.miktar) > 0n);
  const duran = async (y: { konumId: number; partiId: number | null; statuId: number | null }, kalite: 'serbest' | 'sartli' | 'karar_bekliyor'): Promise<bigint> =>
    binde((await sorgular.bakiyeKilitle(db, urun, y.konumId, y.partiId, y.statuId, kalite))?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, urun, y.konumId, y.partiId, y.statuId, kalite));
  for (const kaynak of hedef === 'red' ? ['serbest', 'sartli', 'karar_bekliyor'] as const : ['serbest'] as const) for (const b of satirlar.filter((x) => x.kaliteDurumu === kaynak)) {
    const yer = { malzemeId: urun, konumId: b.konumId, partiId: b.partiId, statuId: b.statuId };
    await siraliKilitle(db, { ...yer, kaliteDurumu: kaynak }, { ...yer, kaliteDurumu: hedef });
    const n = await duran(b, kaynak), miktar = n < kalan ? n : kalan;
    if (miktar <= 0n) continue;
    // Ürünün kalitesini terminaldeki sayım yazmıştı; şartı da onun akışında yazılır.
    await icAkista(db, 'terminal', () => kaliteDegistir(db, kisiId, { ...yer, miktar, uretimEmriId: c.uretimEmriId, aciklama, kaynak, hedef }));
    kalan -= miktar;
  }
  // Kararını bekleyen ürün bekler; girişi şartlıdan geldiği yazılarak yenilenir, onaylanınca şartlı olur.
  for (const g of kalan <= 0n || hedef === 'red' ? [] : await sorgular.sayimGirisSatirlari(db, urun, emirler)) {
    if (g.kaliteDurumu !== 'karar_bekliyor' || g.aciklama.includes(SARTLI_GELDI)) continue;
    const isaretli = (await sorgular.sayimGirisSatirlari(db, urun, emirler)).filter((x) => x.kaliteDurumu === 'karar_bekliyor' && x.partiId === g.partiId && x.konumId === g.konumId && x.aciklama.includes(SARTLI_GELDI)).reduce((t, x) => t + binde(x.miktar), 0n);
    const n = [await duran(g, 'karar_bekliyor') - isaretli, binde(g.miktar), kalan].reduce((x, y) => (y < x ? y : x));
    if (n <= 0n) continue;
    const ek = girisinEki(g.aciklama), oncekini = ek === ONCEKI_KARARI_BEKLER ? ek : '';
    const ortak = { malzemeId: urun, kisiId, partiId: g.partiId, uretimEmriId: g.uretimEmriId };
    const yeni = { ...ortak, tur: 'giris' as const, partiSecimi: 'giris' as const, hedefKonumId: g.konumId, hedefStatuId: g.statuId, hedefKaliteDurumu: 'karar_bekliyor' as const, girisKaynagi: 'uretim' as const };
    await sorgular.hareketYaz(db, hareket({ ...yeni, miktar: bindenMetin(n), aciklama: `${g.aciklama.slice(0, g.aciklama.length - ek.length)}${SARTLI_GELDI}${oncekini}` }));
    if (binde(g.miktar) > n) await sorgular.hareketYaz(db, hareket({ ...yeni, miktar: bindenMetin(binde(g.miktar) - n), aciklama: g.aciklama }));
    await sorgular.hareketYaz(db, hareket({
      ...ortak, tur: 'geri_alma', miktar: g.miktar, partiSecimi: 'kisi', kaynakKonumId: g.konumId, kaynakStatuId: g.statuId, kaynakKaliteDurumu: 'karar_bekliyor', geriAlinanId: g.id, aciklama,
    }));
    kalan -= n;
  }
  // Şart yazılamayan: sevke ayrılmış ya da stoktan çıkmış olan.
  if (kalan <= 0n) return 0n;
  const toplam = (l: readonly { miktar: string }[]): bigint => l.reduce((t, x) => t + binde(x.miktar), 0n);
  let gitmis = binde(await sorgular.sayimGirisleri(db, urun, emirler)) - toplam(satirlar);
  for (const b of satirlar) if (b.kaliteDurumu === 'serbest') gitmis += binde(await sorgular.yoldaAyrilan(db, urun, b.konumId, b.partiId, b.statuId, 'serbest'));
  return gitmis <= 0n ? 0n : gitmis < kalan ? gitmis : kalan;
}
// Eksinin kendisi sarf ya da hurda çıkışıysa çıkış lotla yeniden yazılır; kapanmayan kalan onaylı eksi kalır.
async function cikisiKapat(
  db: Db, kisiId: number, t: EmirliGelen, gelen: Gelen, e: sorgular.AcikEksi, c: NonNullable<sorgular.AcikEksi['cikis']>, yerler: readonly Yer[],
): Promise<Map<number, bigint>> {
  const aciklama = eksiKapanisiNotu(t.no, c.aciklama);
  await cikisiLotla(db, kisiId, t, { ...c, uretimEmriId: e.uretimEmriId, konumId: e.konumId, statuId: t.statuId, kaliteDurumu: 'serbest', miktar: e.miktar, onayliEksi: true }, yerler.reduce((x, y) => x + y.miktar, 0n), aciklama,
    async () => { for (const y of yerler) await lotuGetir(db, kisiId, gelen, y, e.konumId, aciklama); });
  return new Map(yerler.map((y) => [y.konumId, y.miktar]));
}

// Eksiden çevrilen parça lotsuzdur ve ilerlemiş olabilir: nerede, hangi statüdeyse orada lotuna kavuşur; sarf edilmiş ya da hurda olmuşsa çıkışı
// lotla yeniden yazılır. Üretim etiketi basılmış parça lotsuz kalır (etiket lotsuz satırı gösterir); lotsuz ürünü kalmayan pay açık kalır,
// uydurma karşılık yazılmaz.
async function cevirmeyiKapat(
  db: Db, kisiId: number, t: EmirliGelen, gelen: Gelen, e: sorgular.AcikEksi, yerler: readonly Yer[], k: EmirEksisi, otekiEksiler: Map<string, bigint>,
): Promise<Map<number, bigint>> {
  const { malzemeId, partiId, uretimEmriId } = t;
  const kapanan = new Map<number, bigint>();
  const bekleyen = yerler.map((y) => ({ ...y }));
  const aciklama = eksiKapanisiNotu(t.no, e.aciklama);
  const eksik = (): bigint => bekleyen.reduce((x, y) => x + y.miktar, 0n);
  type UrunYeri = { konumId: number; statuId: number; kaliteDurumu: sorgular.LotsuzUrun['kaliteDurumu'] };
  // Ürünün yerinde duran lotsuz parçanın miktar kadarı eksiye geri çevrilir ve gelen lottan yeniden yazılır. Fason dönüşü
  // bağını korur: giriş kontrolü ve sonraki adım parçayı ondan bulur. Parça eksinin sahibinin değilse (kol, birimin başka emri) istasyona kendi
  // emrinin adıyla gidip gelir.
  const lotaKavustur = async (u: UrunYeri, miktar: bigint, ilkGiris: string | null, parcanin: { uretimEmriId: number; bag: string | null }): Promise<void> => {
    let urun = miktar;
    for (const y of bekleyen) {
      const m = urun < y.miktar ? urun : y.miktar;
      if (m <= 0n) continue;
      type Yeri = { konumId: number; statuId: number | null; kalite: UrunYeri['kaliteDurumu'] };
      const tasi = async (parti: number | null, kaynak: Yeri, hedef: Yeri, kimin: number, not: string): Promise<number | null> => {
        // Kolun parçası eksinin yerinde de durabilir: olduğu yere taşıma yazılmaz.
        if (kaynak.konumId === hedef.konumId && kaynak.statuId === hedef.statuId && kaynak.kalite === hedef.kalite) return null;
        const id = await sorgular.hareketYaz(db, hareket({
          tur: 'transfer', malzemeId, miktar: bindenMetin(m), kisiId, partiId: parti, partiSecimi: parti === null ? null : 'kisi', uretimEmriId: kimin, aciklama: not,
          kaynakKonumId: kaynak.konumId, kaynakStatuId: kaynak.statuId, kaynakKaliteDurumu: kaynak.kalite, hedefKonumId: hedef.konumId, hedefStatuId: hedef.statuId, hedefKaliteDurumu: hedef.kalite,
          // Geri gelen ve yeniden giden parça depolar arasında yer değiştirmemiştir; Logo'ya ambar fişi çıkmaz.
          malzemeFissiz: true,
        }));
        await bakiyeDegistir(db, { malzemeId, konumId: kaynak.konumId, partiId: parti, statuId: kaynak.statuId, kaliteDurumu: kaynak.kalite, fark: -m });
        await bakiyeDegistir(db, { malzemeId, konumId: hedef.konumId, partiId: parti, statuId: hedef.statuId, kaliteDurumu: hedef.kalite, fark: m, ilkGiris });
        return id;
      };
      await lotuGetir(db, kisiId, gelen, { konumId: y.konumId, miktar: m }, e.konumId, aciklama);
      const eksiYeri = { konumId: e.konumId, statuId: t.statuId, kalite: 'serbest' as const };
      const urunYeri = { konumId: u.konumId, statuId: u.statuId, kalite: u.kaliteDurumu };
      const lotYeri = { ...eksiYeri, kalite: t.kaliteDurumu }, lotluUrun = { ...urunYeri, kalite: lotunKalitesi(t, u.kaliteDurumu) };
      const donusNotu = parcanin.bag === null ? aciklama : eksiKapanisiCikisNotu(t.no, parcanin.bag);
      let giden: number | null, gelenId: number | null;
      if (parcanin.uretimEmriId === uretimEmriId) {
        giden = await tasi(null, urunYeri, eksiYeri, uretimEmriId, donusNotu);
        gelenId = await tasi(partiId, lotYeri, lotluUrun, uretimEmriId, donusNotu);
      } else {
        const cevrildigiYer = { ...eksiYeri, statuId: u.statuId };
        giden = await tasi(null, urunYeri, cevrildigiYer, parcanin.uretimEmriId, donusNotu);
        await tasi(null, cevrildigiYer, eksiYeri, uretimEmriId, aciklama);
        await tasi(partiId, lotYeri, { ...lotYeri, statuId: u.statuId }, uretimEmriId, aciklama);
        gelenId = await tasi(partiId, { ...lotYeri, statuId: u.statuId }, lotluUrun, parcanin.uretimEmriId, donusNotu);
      }
      // Parça yerinden ayrılmamıştır: tutan kayıtları lotuna kavuşan parçada sürer (5563). Yazılmayan taşıma yalnız serbest parçadadır.
      if (u.kaliteDurumu !== 'serbest' && giden !== null && gelenId !== null) await tutmaDonusumunuYaz(db, { cikisHareketId: giden, girisHareketId: gelenId, miktar: bindenMetin(m), urunMiktari: bindenMetin(m) });
      kapanan.set(y.konumId, (kapanan.get(y.konumId) ?? 0n) + m);
      y.miktar -= m;
      urun -= m;
    }
  };
  // Kendi birimindeki parça eksinin sahibinin adıyla döner; kolunki kolun adıyla.
  const kimin = (y: Kaynak, emirId: number): number => (y.dal === null ? uretimEmriId : emirId);
  const sinir = (y: Kaynak, m: bigint): bigint => (y.dal === null || m < y.dal.kalan ? m : y.dal.kalan);
  const dus = (y: Kaynak, m: bigint): void => { if (y.dal !== null) y.dal.kalan -= m; };
  for (const y of k.kaynaklar) {
    for (const u of y.urunler) {
      if (eksik() <= 0n || sinir(y, 1n) <= 0n) break;
      const b = await sorgular.bakiyeKilitle(db, malzemeId, u.konumId, null, u.statuId, u.kaliteDurumu);
      // Öteki emirlerin eksisi bu parçayı satırda gizler; bu kapanış onu değiştirmez, yer başına bir kez okunur.
      const satir = [u.konumId, u.statuId, u.kaliteDurumu].join(':');
      let bakiye = binde(b?.miktar ?? '0');
      if (b === null || !otekiEksiler.has(satir)) {
        const n = await sorgular.lotsuzSatirNetleri(db, { ...u, malzemeId, aile: k.aile.map((x) => x.emirId) });
        bakiye = binde(n.bakiye);
        otekiEksiler.set(satir, binde(n.eksi));
      }
      const etiketli = (await sorgular.lotsuzSatirinAcikEtiketleri(db, { konumId: u.konumId, malzemeId, statuId: u.statuId, emirler: y.birim.uyeler })).reduce((x, p) => x + binde(p.acik), 0n);
      const serbest = bakiye + otekiEksiler.get(satir)! - binde(await sorgular.yoldaAyrilan(db, malzemeId, u.konumId, null, u.statuId, u.kaliteDurumu));
      const once = eksik();
      let kalan = sinir(y, etiketsizKalan(bindenMetin(serbest < binde(u.emrinki) ? serbest : binde(u.emrinki)), bindenMetin(etiketli)));
      for (const d of donusYeriMi(u) ? await sorgular.birimFasonDonusBaglari(db, { birim: y.birim.uyeler, malzemeId, ...u }) : []) {
        const pay = kalan < binde(d.miktar) ? kalan : binde(d.miktar);
        await lotaKavustur(u, pay, b?.ilkGiris ?? null, d);
        kalan -= pay;
      }
      await lotaKavustur(u, kalan, b?.ilkGiris ?? null, { uretimEmriId: kimin(y, y.birim.id), bag: null });
      const kavusan = once - eksik();
      u.emrinki = bindenMetin(binde(u.emrinki) - kavusan);
      dus(y, kavusan);
    }
    // Eksiye düşmüş çıkışın ürünü henüz gelmemiştir: satırda duran eksi kadarı kendi teslimini bekler.
    const aciklar = new Map<string, bigint>();
    for (const c of [...y.cikislar]) {
      if (eksik() <= 0n || sinir(y, 1n) <= 0n) break;
      const yer = [c.konumId, c.statuId, c.kaliteDurumu].join(':');
      if (!aciklar.has(yer)) aciklar.set(yer, await lotsuzAcik(db, malzemeId, c, k.aile));
      const acik = c.onayliEksi && aciklar.get(yer)! > 0n ? aciklar.get(yer)! : 0n;
      const gelmis = binde(c.miktar) - acik;
      if (acik > 0n) aciklar.set(yer, gelmis > 0n ? 0n : -gelmis);
      if (gelmis <= 0n) continue;
      const lotla = sinir(y, gelmis < eksik() ? gelmis : eksik());
      const kalanId = await cikisiLotla(db, kisiId, t, c, lotla, eksiKapanisiNotu(t.no, c.aciklama), () => lotaKavustur(c, lotla, null, { uretimEmriId: kimin(y, c.uretimEmriId), bag: null }));
      dus(y, lotla);
      // Emrin sıradaki eksisi de aynı çıkışın kalanından kapanabilir.
      y.cikislar.splice(y.cikislar.indexOf(c), 1, ...(kalanId === null ? [] : [{ ...c, hareketId: kalanId, miktar: bindenMetin(binde(c.miktar) - lotla) }]));
    }
  }
  return kapanan;
}

// Kısa beklenir: kapanma, onu tetikleyen sayımı ya da teslimi bekletmez ve kilitlenmeye sokmaz.
const KILIT_BEKLEME_MS = 200;
// Emrin lotsuz ürünü ilerleyince (teslim alındı, fasondan döndü, sonraki adımda düşüldü) lot geldiğinde kapanamayan eksi yeniden denenir.
// Lot, eksinin yerinde duran parçadandır: emrin (kolda üstünün) oraya bıraktığı, ilk giren önce; başka emrin parçası alınmaz. Tetikleyen işin
// bütün yazmalarından sonra çağrılır. Kapanamazsa iş sürer, eksi açık kalır ve ürünün sonraki ilerleyişinde yeniden denenir.
// Katılmış kolun parçasını emir ilerletir: birimin bütün açık eksileri denenir. 4917: kolun parçası üstünden de gelmiş olabilir: kendi eksisinden
// sonra yakından uzağa üstlerinin eksileri denenir. Stok satırları kilitlidir; emir burada kilitlenmez.
// veren: verilirse eksiyi yalnız onun lotu kapatır. kararin: eksi, hatalı ayrılan parçanın kararınındır; parça verenin ayrılanından da düşer.
// uyarilar: şartın yazılamadığı ürün buraya eklenir.
export interface KapanisSecenegi { veren?: number; kararin?: true; uyarilar?: string[] }
export async function ilerleyinceEksiyiKapat(db: Db, kisiId: number, uretimEmriId: number, malzemeId: number, secenek: KapanisSecenegi = {}): Promise<void> {
  const aile = await emrinAilesi(db, uretimEmriId);
  const birimler = [emrinBirimi(aile, uretimEmriId)];
  if (aile.length > 1) {
    for (const ust of (await parcayiBirakanEmirler(db, uretimEmriId)).map((x) => emrinBirimi(aile, x))) if (!birimler.some((x) => x.id === ust.id)) birimler.push(ust);
  }
  const hepsi = await sorgular.emirlerinEksiYerleri(db, birimler.flatMap((x) => x.uyeler), malzemeId, aile.map((x) => x.emirId));
  if (hepsi.length === 0) return;
  const yerler = birimler.flatMap((birim) => hepsi.filter((y) => birim.uyeler.includes(y.uretimEmriId)).map((y) => ({ ...y, birim })));
  const kapanmadi = (hata: unknown): void => { process.stderr.write(`Emrin (${String(uretimEmriId)}) eksisi kapatılamadı, açık kalır: ${inspect(vtHataIzi(hata) ?? hata)}\n`); };
  const yazilamayan: string[] = [];
  try {
    const r = await kayitNoktasi(db, async () => {
      await sorgular.kilitBeklemesiniSinirla(db, KILIT_BEKLEME_MS);
      await duranlaKapat(db, kisiId, aile, malzemeId, yerler, { ...secenek, uyarilar: yazilamayan });
      await sorgular.kilitBeklemesiniSinirla(db, null);
    });
    if (!r.tamam) kapanmadi(r.hata);
    else secenek.uyarilar?.push(...yazilamayan);
  } catch (hata) {
    kapanmadi(hata);
  }
}
// 5208: teslimi alınmayan ya da eksik alınan parça için bekleyen eksi yeniden denenir. 5771: üst işin parçasını kolun eksisi de beklemiş olabilir.
export async function donenleEksiyiKapat(db: Db, kisiId: number, uretimEmriId: number, malzemeId: number): Promise<void> {
  await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
  for (const { emirId } of await kollarinDallari(db, [uretimEmriId])) await ilerleyinceEksiyiKapat(db, kisiId, emirId, malzemeId);
}
// 5754: istasyonda kararını bekleyen lot kabul ya da reddedildi; parçası lot gelmeden sayılmışsa eksi şimdi kapanır.
// Dönen: şartın yazılamadığı ürün için uyarılar.
export async function kararVerilenleEksiyiKapat(db: Db, kisiId: number, partiIdler: readonly number[]): Promise<string[]> {
  const uyarilar: string[] = [];
  const eksiler = await sorgular.partilerinYanindakiEksiler(db, partiIdler);
  // Yeniden yazılan çıkışı terminaldeki sayım yazmıştı; kalite akışı parça tüketmez.
  for (const x of eksiler) {
    // Eksi, kararı verilen lotun işinin olmayabilir: o iş o anda sayılıyorsa donenlerinEksisiniKapat bir dakika içinde yeniden dener.
    if (!await emirleriBeklemedenPaylas(db, (await bolunmeAilesi(db, x.uretimEmriId)).map((y) => y.emirId))) continue;
    const secenek = { ...await kararinSecenegi(db, x.uretimEmriId), uyarilar };
    await icAkista(db, 'terminal', () => ilerleyinceEksiyiKapat(db, kisiId, x.uretimEmriId, x.malzemeId, secenek));
  };
  return uyarilar;
}
// 5500: partinin lotu payını aldı; parça gelmeden sayılmışsa eksisi kendi lotuyla kapanır, eksi başka istasyonda da olabilir.
export async function lotlaEksiyiKapat(db: Db, kisiId: number, g: { uretimEmriId: number; malzemeId: number; statuId: number | null; partiId: number; konumId: number }): Promise<void> {
  if (!await eksiKapananYerMi(db, g.konumId)) return;
  const aile = await emrinAilesi(db, g.uretimEmriId), birim = emrinBirimi(aile, g.uretimEmriId);
  const gelen: Gelen = { id: null, no: null, malzemeId: g.malzemeId, statuId: g.statuId, partiId: g.partiId, uretimEmriId: g.uretimEmriId, kaynakKonumId: g.konumId, hedefKonumId: g.konumId, kaliteDurumu: 'serbest' };
  const isler: EksiKapanisi = [];
  for (const uye of birim.uyeler) {
    const e = await emrinEksisi(db, gelen, uye, birim, aile);
    if (e.eksiler.length > 0) isler.push(e);
  }
  if (isler.length === 0) return;
  for (const e of isler) await etiketleriKilitle(db, g.malzemeId, e.kaynaklar);
  await eksiYerleriniKilitle(db, g.malzemeId, isler.flatMap((x) => x.eksiler.map((e) => ({ konumId: e.konumId, statuId: g.statuId }))));
  await siraliKilitle(db, ...eksiKapanisiKilitleri(gelen, isler), { malzemeId: g.malzemeId, konumId: g.konumId, partiId: g.partiId, statuId: g.statuId, kaliteDurumu: 'serbest' });
  await eksiyiKapat(db, kisiId, gelen, 0n, isler);
}
// 5619: parçası sayılmadan fasona giden adım sonradan sayıldı; parça firmadan dönmüşse eksi şimdi, dönmemişse dönüşünde kapanır.
export async function sayilanlaGidisEksisiniKapat(db: Db, kisiId: number, uretimEmriId: number, y: { konumId: number; statuId: number }): Promise<void> {
  for (const malzemeId of await sorgular.emirlerinEksiMalzemeleri(db, [uretimEmriId])) {
    if (await sorgular.gidisEksisiVarMi(db, { uretimEmriId, malzemeId, ...y })) await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
  }
}
// 5619: karar bekleyen parça serbest eksiyi kapatmaz; serbest kalınca kapatır.
export async function onaylananlaEksiyiKapat(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  for (const malzemeId of await sorgular.emirlerinEksiMalzemeleri(db, [uretimEmriId])) {
    const yerler = (await sorgular.malzemeBakiyeleri(db, malzemeId)).filter((b) => b.partiId === null && b.statuId !== null && b.kaliteDurumu === 'serbest' && binde(b.miktar) < 0n);
    for (const { konumId, statuId } of yerler) await sayilanlaGidisEksisiniKapat(db, kisiId, uretimEmriId, { konumId, statuId: statuId! });
  }
  await ayrilanlarinEksisiniKapat(db, kisiId, uretimEmriId);
}
// 5764: ayrılmadan yazılan hurda, önceki operasyon daha az sayılmışken onun çıkışından eksiye yazılır; operasyon sayılınca kapanır. Başka
// eksisi olan hâle dokunulmaz: fazla sayılmış parçanın eksisi teslimi ya da düzeltmeyi bekler.
export async function hurdaninEksisiniKapat(db: Db, kisiId: number, uretimEmriId: number, statuId: number): Promise<void> {
  for (const malzemeId of await sorgular.emirlerinEksiMalzemeleri(db, [uretimEmriId])) {
    const eksiler = await sorgular.emirlerinAcikEksileri(db, { emirler: [uretimEmriId], malzemeId, statuId, teslimId: null });
    if (eksiler.length > 0 && eksiler.every((e) => e.cikis?.neden === 'fire' && e.aciklama?.startsWith(sorgular.HURDA_ACIKLAMASI) === true)) await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
  }
}
// 5732: operasyon sayılmadan ilerletilip hatalı ayrılan parçanın kararı kolun adına eksi yazar. Parça sonradan ayrıldığı işte sayılır: eksi
// onun lotuyla kapanır, onun da ayrıldığı işin lotuyla değil: o iş kendi parçasını sayacaktır. Kardeş partinin kolu denenmez.
export async function ayrilanlarinEksisiniKapat(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  const altlar = (await bolunmeAileleri(db, [uretimEmriId], true)).filter((x) => x.ustId === uretimEmriId || x.ayrildigiEmirId === uretimEmriId).map((x) => x.id);
  if (altlar.length === 0 || (await sorgular.emirlerinEksiMalzemeleri(db, altlar)).length === 0) return;
  for (const { kolId } of await hataliKolKararlari(db, altlar)) {
    for (const malzemeId of await sorgular.emirlerinEksiMalzemeleri(db, [kolId])) await ilerleyinceEksiyiKapat(db, kisiId, kolId, malzemeId, { veren: uretimEmriId, kararin: true });
  }
}
// 4940: kolun parçası üstüne dönünce (katıldı, iptal oldu) eksinin yerinde artık emrin kendi parçası durur; kapanmazsa lotsuz eksi sonraki emrin
// parçasını içinde kaybeder.
export async function kolDonunceEksiyiKapat(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  const aile = await emrinAilesi(db, uretimEmriId);
  for (const malzemeId of await sorgular.emirlerinEksiMalzemeleri(db, emrinBirimi(aile, uretimEmriId).uyeler)) await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
}
// 5739: karar, parçayı ayıran bölüm saymadan verilmişse eksi üst işin parçasıyla kapanmaz; bölüm sayınca kendi parçasıyla kapanır (5732).
async function kararinSecenegi(db: Db, emirId: number): Promise<KapanisSecenegi> {
  if ((await hataliKolKararlari(db, [emirId])).length === 0) return {};
  const x = (await bolunmeAileleri(db, [emirId], true)).find((y) => y.id === emirId), veren = x?.ayrildigiEmirId ?? x?.ustId ?? null;
  const acik = veren !== null && (ACIK_EMIR_DURUMLARI as readonly string[]).includes((await emirDurumlari(db, [veren])).get(veren) ?? '');
  return acik ? { veren, kararin: true } : { kararin: true };
}
// 5219: biten işin artan parçası, ailenin onu beklediği eksileri kapatır. Biten işin kendi eksisi de denenir: parçayı isteyen son parti odur.
export async function isBitinceAileninEksisiniKapat(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  const aile = await bolunmeAilesi(db, uretimEmriId);
  if (aile.length === 1) return;
  for (const { emirId } of aile) for (const malzemeId of await sorgular.emirlerinEksiMalzemeleri(db, [emirId])) {
    await ilerleyinceEksiyiKapat(db, kisiId, emirId, malzemeId, await kararinSecenegi(db, emirId));
  }
}
async function duranlaKapat(
  db: Db, kisiId: number, aile: Aile, malzemeId: number, yerler: readonly { uretimEmriId: number; konumId: number; statuId: number | null; birim: Birim }[],
  { veren, kararin, uyarilar = [] }: KapanisSecenegi,
): Promise<void> {
  const satirlar = await sorgular.malzemeBakiyeleri(db, malzemeId);
  const sahipler = new Map<number, Birim[]>();
  const isler: { gelen: Gelen; eksi: EmirEksisi }[] = [];
  for (const { uretimEmriId, konumId, statuId, birim } of yerler) {
    const yerinde = { id: null, no: null, malzemeId, statuId, kaynakKonumId: konumId, hedefKonumId: konumId, kaliteDurumu: 'serbest' as const };
    const e = await emrinEksisi(db, { ...yerinde, partiId: null, uretimEmriId }, uretimEmriId, birim, aile);
    const eksi = { ...e, eksiler: e.eksiler.filter((x) => x.konumId === konumId) };
    if (!sahipler.has(uretimEmriId)) {
      const birimler = (await parcayiBirakanEmirler(db, uretimEmriId)).filter((x) => veren === undefined || x === veren).map((x) => emrinBirimi(aile, x));
      sahipler.set(uretimEmriId, birimler.filter((x, i) => birimler.findIndex((y) => y.id === x.id) === i));
    }
    const lotlar: { partiId: number; sahip: number; kaliteDurumu: 'serbest' | 'sartli' | 'red' }[] = [];
    for (const sahip of eksi.eksiler.length === 0 ? [] : sahipler.get(uretimEmriId)!) {
      // Şart ve ret gereksiz yere yayılmasın: önce serbest, en son kırmızı lot kullanılır.
      for (const kaliteDurumu of ['serbest', 'sartli', 'red'] as const) {
        const adaylar = satirlar.filter((b) => b.konumId === konumId && b.statuId === statuId && b.kaliteDurumu === kaliteDurumu && b.partiId !== null);
        if (adaylar.length === 0) continue;
        const birakilan = await lotlarinBirakilani(db, { emirler: sahip.uyeler, konumId, malzemeId, statuId, kalite: kaliteDurumu }, aile);
        for (const b of adaylar) if (birakilan.has(b.partiId!)) lotlar.push({ partiId: b.partiId!, sahip: sahip.id, kaliteDurumu });
      }
    }
    if (lotlar.length > 0) {
      await etiketleriKilitle(db, malzemeId, eksi.kaynaklar);
      isler.push(...lotlar.map((l) => ({ gelen: { ...yerinde, partiId: l.partiId, uretimEmriId: l.sahip, kaliteDurumu: l.kaliteDurumu, uyarilar, ...(kararin === undefined ? {} : { kararin }) }, eksi })));
    }
    if (statuId === null || binde(await sorgular.onayliFazlaGiden(db, { malzemeId, konumId, statuId, emirler: [uretimEmriId] })) <= 0n) continue;
    // 5619: iş parçasını sonradan saydı; üretim lotuna girdiğinden gidişin lotsuz eksisini kendiliğinden kapatmadı.
    for (const partiId of (await lotlarinBirakilani(db, { emirler: [uretimEmriId], konumId, malzemeId, statuId }, aile)).keys()) {
      const gelen = { ...yerinde, partiId, uretimEmriId };
      const gidis = await emrinGidisEksisi(db, gelen, uretimEmriId, birim, aile);
      if (gidis.eksiler.length === 0) continue;
      await etiketleriKilitle(db, malzemeId, gidis.kaynaklar);
      isler.push({ gelen, eksi: gidis });
    }
    // 5219: onayla fazla giden parça yalnız işi bitmiş üstün artanıyla kapanır: iş açıkken parçasını hâlâ isteyebilir (5051). Üst iş
    // parçasını sonraki istasyona almış olabilir: eksinin yerinden sonra öteki istasyonlara da bakılır.
    const birakanlar = sahipler.get(uretimEmriId)!;
    const istemeyen = await istemeyenUstler(db, birakanlar.map((x) => x.id), birim.uyeler);
    for (const sahip of birakanlar.filter((x) => istemeyen.includes(x.id))) {
      const lotluYerler = new Set(satirlar.filter((b) => b.statuId === statuId && b.kaliteDurumu === 'serbest' && b.partiId !== null && binde(b.miktar) > 0n).map((b) => b.konumId));
      for (const y of [...lotluYerler].sort((a, b) => Number(b === konumId) - Number(a === konumId) || a - b)) {
        if (!EKSI_KAPANAN_YERLER.includes((await sorgular.konumBul(db, y))?.tur ?? '')) continue;
        for (const partiId of (await lotlarinBirakilani(db, { emirler: sahip.uyeler, konumId: y, malzemeId, statuId }, aile)).keys()) {
          const gelen = { ...yerinde, kaynakKonumId: y, partiId, uretimEmriId: sahip.id };
          const gidis = await emrinGidisEksisi(db, gelen, uretimEmriId, birim, aile);
          if (gidis.eksiler.length === 0) continue;
          await etiketleriKilitle(db, malzemeId, gidis.kaynaklar);
          isler.push({ gelen, eksi: gidis });
        }
      }
    }
  }
  await eksiYerleriniKilitle(db, malzemeId, isler.flatMap((x) => x.eksi.eksiler.map((e) => ({ konumId: e.konumId, statuId: x.gelen.statuId }))));
  await siraliKilitle(db, ...isler.flatMap((x) => [
    ...eksiKapanisiKilitleri(x.gelen, [x.eksi]), { malzemeId, konumId: x.gelen.kaynakKonumId, partiId: x.gelen.partiId, statuId: x.gelen.statuId, kaliteDurumu: x.gelen.kaliteDurumu },
  ]));
  for (const x of isler) await eksiyiKapat(db, kisiId, x.gelen, 0n, [x.eksi]);
}
