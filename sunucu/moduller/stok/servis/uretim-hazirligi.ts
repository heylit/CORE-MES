// Başlatma eksikleri, taşınan girdi, emre düşen pay, parçanın yolu.
import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kapsamDisiysaReddet } from '#cekirdek/kapsam.ts';
import type {
  IsMalzemeleriCevabi,
  KaliteDurumu,
  UretimHazirligiCevabi,
  UretimHazirligiGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import { istasyonGetir } from '../../istasyonlar/disari.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  adimKararSayaclari,
  adimKokleri,
  adimliEmirAyrintisi,
  aralikAdetleri,
  baslatmaDenetle,
  emirDugumleri,
  emirMalzemeIhtiyaci,
  emirMalzemeleri,
  emirlerinIsEmriIdleri,
  emirlerinMalzemeIhtiyaci,
  emriStoktanOnceKilitle,
  emrinBirlesmisKollari,
  gorunurUyari,
  isEmriOzeti,
  terminalMalzemeYokGecer,
  teslimsizBaslatmaGec,
  uretimEmriOzeti,
  usttenGelenOnculler,
} from '../../uretim-emirleri/disari.ts';
import {
  type BaslatmaEksigi,
  type ElleVerilen,
  type HavuzAkisi,
  ISTEK_GECIS_KAYNAKLARI,
  KARTSIZ_BASLATMA,
  type ReceteGirdisi,
  adetMiktari,
  type GirdiPayi,
  birParca,
  adimKalanIhtiyaci,
  baslatmaEksikUyarisi,
  baslatmaEksikleri,
  baslatmaKartiEngeli,
  binde,
  bindenMetin,
  birikimliMiktar,
  birimTopla,
  gelenBirimi,
  hangiLotla,
  havuzAkisi,
  ihtiyacToplami,
  istasyondanBeklenen,
  istekAcilisDurumu,
  kolEksisiUstten,
  oranliAdet,
  hurdaninGirdisi,
  reddenAlinabilir,
  statuAkisi,
  stoklanirMi,
} from '../kurallar.ts';
import { calisilanLotEngeli } from '../uretim-lotu-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kolunKonumdakiNeti, uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import { sinirAilesi } from './sinir-ailesi.ts';
import { akisAraAlanlari } from '../sorgular/uretim-akisi/sorgular.ts';
import { type AdimRotaYeri, adimRotaYerleri } from './rota-yeri.ts';
import { baskaIstekler, isinAdimlari, istekSirasiAl } from './baska-istek.ts';
import { baslatmaLotlari, lotAdlari } from './baslatma-karti.ts';
import { emirAilesi } from './kol-emri.ts';
import { ortuluParcalar } from './lotsuz-eksi.ts';
import { baskasininLotlari } from './parti-sahibi.ts';
import * as adimOkumasi from './adim-okumasi.ts';
import { aileElleOkumasi } from './elle-payi.ts';
import { belgeNo } from './ortak.ts';
import { hamKullanilir, hamPaylariniOku } from './ham-payi.ts';
import type { ArtanDefteri } from './artan-defteri.ts';
import { kaynakPaylari } from './rezerv-emri.ts';
import { depodakiMiktar, istasyonKodlari, kapsamOku } from './teslim.ts';
import {
  type AdimBilgisi,
  adimBilgileri,
  adimBilgisi,
  adimPlaniKur,
  adimTasinani,
  adimlariHazirla,
  dalliTasima,
  tasinanStatusu,
} from './adim-plani.ts';
import { yuvarlamaDisi } from './miras.ts';

// ---- Üretime hazırlık (kart #1289) ------------------------------------------------------------------------------------------------
// Adımın girdileri istasyonda serbest (statüsüz, yoldaki teslime ayrılmamış) miktarla karşılaştırılır; bir adetlik yoksa eksiktir.
async function baslatmaGirdiEksikleri(db: Db, uretimEmriId: number, isEmriId: number, istasyonId: number, adet: number): Promise<BaslatmaEksigi[]> {
  const bilgi = await adimBilgisi(db, isEmriId);
  if (bilgi === null || bilgi.girdiler.length === 0) return [];
  // Hizmet stoklanmaz: istasyona gelmesi beklenmez.
  const kartlar = await malzemeOzetleri(db, [...new Set(bilgi.girdiler.map((g) => g.malzemeNo))]);
  const girdiler = bilgi.girdiler.filter((g) => stoklanirMi(kartlar.get(g.malzemeNo)?.tur ?? ''));
  const konumId = await sorgular.istasyonKonumu(db, istasyonId);
  // 4337: üste birleşmiş kolun partisi üstün sarfına girer (4335 D2); uyarı da onu sayar, yoksa "eksik" görünür.
  const kollar = await emrinBirlesmisKollari(db, uretimEmriId);
  const istasyonda = new Map<number, bigint>();
  for (const m of new Set(girdiler.map((g) => g.malzemeNo))) {
    const satirlar = konumId === null ? [] : (await uretimGirdiKaynaklari(db, m, null, konumId, uretimEmriId, false, false, kollar)).filter((k) => k.konumId === konumId);
    istasyonda.set(m, await emreDusenToplam(db, m, null, uretimEmriId, kollar, satirlar));
  }
  // Çok katmanlı emirde alt düğümün girdisi alt parça başınadır: emrin bütün adedi kök başına adetle çarpılır (1476-C). Dal çarpanı
  // malzemeyi çarpmaz (1333 a): tek katmanlı emirde ve kökte emir adedi.
  const carpan = Number((await emirDugumleri(db, uretimEmriId)).get(bilgi.opNo)?.birimCarpani ?? 1);
  // B-2501-3: istek emrin kalan ihtiyacıdır (kopyanın fire payı eklenir, emre verilmiş sarf düşülür); kopyası okunamayan emirde adet x miktar.
  const ihtiyac = await emirMalzemeIhtiyaci(db, uretimEmriId);
  const verilen = new Map<number, bigint>();
  for (const m of new Set(girdiler.map((g) => g.malzemeNo))) verilen.set(m, binde(await sorgular.emrinNetSarfi(db, uretimEmriId, m)));
  const kalanlar = ihtiyac === null ? undefined : adimKalanIhtiyaci(ihtiyac, bilgi.opNo, verilen);
  const elle = await elleVerilenleriOku(db, [uretimEmriId]);
  const verilenler = new Map(girdiler.flatMap((g) => { const v = elle.girdi(uretimEmriId, g.malzemeNo); return v === undefined ? [] : [[g.malzemeNo, v] as const]; }));
  // 5167: sayımın durmayacağı kadar küçük eksik (işlerin ayrı ayrı yuvarlanması) başlatmada da eksik değildir.
  const gercek: BaslatmaEksigi[] = [];
  for (const e of baslatmaEksikleri(girdiler, istasyonda, BigInt(Math.round(adet * carpan * 1000)), kalanlar, verilenler)) {
    // Yuvarlama iş başına en çok bir binde kaydırır: bir tam birimi bulan eksik gerçektir, ailenin sayımları okunmaz.
    if (e.istenecek >= 1000n) { gercek.push(e); continue; }
    const birim = girdiler.filter((g) => g.malzemeNo === e.malzemeId).map((g) => gelenBirimi(g.miktar, undefined, undefined)).reduce(birimTopla);
    if (await yuvarlamaDisi(db, { uretimEmriId, isEmriId }, { malzemeId: e.malzemeId, statuId: null, hedefStatuId: null, birim }, e.istenecek, null) > 0n) gercek.push(e);
  }
  return gercek;
}
// 4675: emre elle verilen malzemenin okuması; başlatma denetimi, iş malzemeleri, hazırlık maddesi ve uyarı aynı okumayı kullanır. Emir
// sayısından bağımsız sorgu; elle verilen yoksa tek sorgu. Yalnız okur: sayımın kendi hesabı (elleZinciri) kilitlidir ve ondan ayrıdır.
export interface ElleOkumasi {
  girdi: (uretimEmriId: number, malzemeId: number) => ElleVerilen | undefined;
  // Önceki adımın parçası: elle verilen o adımda çevrilmediği için buraya en çok ihtiyaç eksi elle verilen kadar gelir.
  tasinan: (uretimEmriId: number, malzemeId: number, statuId: number | null) => ElleVerilen | undefined;
}
export async function elleVerilenleriOku(db: Db, uretimEmriIdler: readonly number[]): Promise<ElleOkumasi> {
  const akislar = new Map<string, HavuzAkisi[]>();
  const satirlar = uretimEmriIdler.length === 0 ? [] : await sorgular.emirlerinElleAkisi(db, uretimEmriIdler);
  for (const { uretimEmriId, malzemeId, miktar, ...a } of satirlar) {
    const anahtar = `${uretimEmriId}:${malzemeId}`;
    akislar.set(anahtar, [...(akislar.get(anahtar) ?? []), { ...a, miktar: binde(miktar) }]);
  }
  // 5010: bölünmüş işte elle verilen üst emirde durabilir; o emirler sayımın hesabından okunur.
  const aile = uretimEmriIdler.length === 0 ? new Map() as Awaited<ReturnType<typeof aileElleOkumasi>> : await aileElleOkumasi(db, uretimEmriIdler);
  if (akislar.size === 0 && aile.size === 0) return { girdi: () => undefined, tasinan: () => undefined };
  const emirler = [...new Set(satirlar.map((x) => x.uretimEmriId))];
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirler);
  const isEmriIdleri = [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat();
  const bilgiler = await adimBilgileri(db, isEmriIdleri);
  const adetler = await aralikAdetleri(db, 'is_emri', isEmriIdleri, '-infinity', 'infinity');
  const kararlar = new Map([...(await adimKararSayaclari(db, emirler)).values()].flat().map((x) => [x.isEmriId, x]));
  const sayilan = new Map<string, bigint>();
  for (const [id, b] of bilgiler) {
    const a = adetler.get(id);
    const saglam = BigInt((a?.saglam ?? 0) + (kararlar.get(id)?.kararBekliyor ?? 0) + (kararlar.get(id)?.red ?? 0)) * 1000n;
    const ekle = (malzemeNo: number, miktar: bigint): void => { const anahtar = `${b.uretimEmriId}:${malzemeNo}`; sayilan.set(anahtar, (sayilan.get(anahtar) ?? 0n) + miktar); };
    for (const g of b.girdiler) ekle(g.malzemeNo, adetMiktari(saglam, g.miktar, g.bolen));
    const h = hurdaninGirdisi(b);
    if (h !== null) ekle(h.malzemeNo, adetMiktari(BigInt(a?.hurda ?? 0) * 1000n, h.miktar, h.bolen));
  }
  const oku = (uretimEmriId: number, malzemeId: number): (ElleVerilen & { akis: HavuzAkisi[] }) | undefined => {
    const akis = akislar.get(`${uretimEmriId}:${malzemeId}`);
    if (akis === undefined) return undefined;
    const ihtiyac = ihtiyacToplami((ihtiyaclar.get(uretimEmriId) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut }))).get(malzemeId) ?? null;
    const { elle, cekilen } = havuzAkisi(akis, null);
    return { akis, elle, ihtiyac, cekilen };
  };
  return {
    girdi: (e, m) => { if (aile.has(e)) return aile.get(e)!.get(m)?.get(null); const v = oku(e, m); return v && { elle: v.elle, ihtiyac: v.ihtiyac, cekilen: v.cekilen, sayilan: sayilan.get(`${e}:${m}`) ?? 0n }; },
    tasinan: (e, m, statuId) => { const bolunmus = aile.get(e)?.get(m)?.get(statuId); if (bolunmus !== undefined) return bolunmus; const v = oku(e, m); return v && { elle: v.elle, ihtiyac: v.ihtiyac, ...(statuId === null ? { cekilen: v.cekilen } : statuAkisi(v.akis, statuId)) }; },
  };
}

// Terminal başlatmadan önce sorar: her eksik girdi için istasyona malzeme isteği bir kez açılır (aynı adım ve malzeme ikinci istek açmaz,
// kapanmış istek yeniden açılmaz). İsteği depo karşılar, istasyon teslim alınca başlatılır.
export async function uretimHazirligi(db: Db, k: Kullanici, g: UretimHazirligiGovdesi): Promise<UretimHazirligiCevabi> {
  const istasyonId = Number(g.istasyonId);
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist || !ist.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', 'istasyonId');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  await istekSirasiAl(db, Number(g.uretimEmriId));
  await emriStoktanOnceKilitle(db, Number(g.uretimEmriId));
  const emir = await uretimEmriOzeti(db, Number(g.uretimEmriId));
  if (!emir) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  // Kapanan emre istek açılmaz (5245); başlatmayı emrin durumu reddeder.
  if (emir.durum === 'bitti' || emir.durum === 'iptal' || emir.siradakiIsEmriId === null) return { hazir: true, eksikler: [] };
  // Sıradaki adım bu istasyonun değilse (önceki adım bitmedi) o adımın girdisi burada aranmaz, buraya istek açılmaz;
  // başlatmayı sıra kuralı reddeder ve operatör tek ileti görür (622).
  if ((await isEmriOzeti(db, emir.siradakiIsEmriId))?.istasyonId !== istasyonId) return { hazir: true, eksikler: [] };
  const sonuc = await eksikIstekleriAc(db, k.id, emir, emir.siradakiIsEmriId, istasyonId, 'Üretime başlarken istasyonda yok');
  const eksikler = [...sonuc, ...await tasinanEksikleri(db, emir, emir.siradakiIsEmriId, istasyonId)];
  return { hazir: eksikler.length === 0, eksikler };
}
// Önceki adımın parçası (745, 2 b) bu adıma statüsüyle gelir ve sayımda yalnız bu istasyondan düşülür. Hazırlık ve Teslim al onu öteki
// girdiler gibi gösterir; depodan istenmez, bulunduğu istasyondan teslimle alınır. İlk adımda, taşınan stoklanmıyorsa ya da adımın
// kendi girdisiyle aynı kartsa yoktur (o kart girdi satırında zaten görünür).
// ustten (5019): parça üst emirden gelir; stokta bulunmasa da adım başlar ve sayılır.
export interface TasinanGirdi { malzemeId: number; statuId: number | null; birAdet: bigint; pay: GirdiPayi; ustten?: true }
// Dallı emirde (1348 a) birleştirme adımına her dalın parçası ayrı gelir; dal başına önceki parça gelmez.
export async function tasinanGirdileri(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number,
): Promise<TasinanGirdi[]> {
  const stoklanir = async (m: number) => stoklanirMi(await adimOkumasi.kartTuru(db, m));
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli !== null) {
    const l: TasinanGirdi[] = [];
    for (const p of dalli.gelenler) {
      if (bilgi.girdiler.some((g) => g.malzemeNo === p.malzemeId) || !(await stoklanir(p.malzemeId))) continue;
      l.push({ malzemeId: p.malzemeId, statuId: p.statuId, birAdet: adetMiktari(oranliAdet(1000n, p.oran), p.miktar, p.bolen), pay: { miktar: p.miktar, bolen: p.bolen, oran: p.oran }, ...(p.miras === undefined ? {} : { ustten: true as const }) });
    }
    return l;
  }
  const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  if (oncekiOpNo === null || tasinan === null || bilgi.girdiler.some((g) => g.malzemeNo === tasinan.malzemeNo)) return [];
  if (!(await stoklanir(tasinan.malzemeNo))) return [];
  const statuId = tasinanStatusu === null || (await cikti(oncekiOpNo)) !== null ? null : await tasinanStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId });
  if (statuId === 'acilmamis') return [];
  return [{ malzemeId: tasinan.malzemeNo, statuId, birAdet: adetMiktari(1000n, tasinan.miktar, tasinan.bolen), pay: { miktar: tasinan.miktar, bolen: tasinan.bolen } }];
}
// 4755: hatalı parçanın kalite ve rework adımı stoktan parça düşmez ve hâlini değiştirmez; parça hatalı adımın girdisi olarak durur ve oradan
// tekrar adımına gider. Bu adımda parça aranırsa hatalı adımın hiç oluşmamış çıktısı aranır ve başka işin aynı hâldeki parçası önerilir.
export const beklenenTasinanlar = async (db: Db, malzemeNo: number, bilgi: AdimBilgisi | null, uretimEmriId: number): Promise<TasinanGirdi[]> =>
  (bilgi === null || bilgi.zincirDisi ? [] : tasinanGirdileri(db, malzemeNo, bilgi, uretimEmriId));
// 4698: emrin parçası stokta hangi birimle durur. Ara adımın statüsündeki parça taşınan malzemenin biriminde (kg, metre) durur; bir parça
// `birAdet` kadardır. Adımın çıktı kartı ve emrin ürünü bir parça için birdir. Çok adım tek okumada çözülür, bitmiş adım da sayılır.
// opNo: parçanın son bitirdiği adım (4746, Adetlerin yeri).
export interface ParcaBirimi { malzemeId: number; statuId: number | null; birAdet: number; opNo: number | null }
// Bölünen işin partisi ve kolu yalnız kalan adımları taşır; önceki adımın parçası üst emirde bitmiştir, bir parçanın miktarı orada yazar.
// En yakın üst önce gelir; başka ürünün üst emri (montaj) sayılmaz.
async function ayniUrunUstleri(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const emirler = new Map<number, { malzemeNo: number | null; ustEmirId: number | null }>();
  for (let okunacak = [...new Set(uretimEmriIdleri)]; okunacak.length > 0;) {
    for (const [id, e] of await emirMalzemeleri(db, okunacak)) emirler.set(id, e);
    okunacak = [...new Set(okunacak.flatMap((id) => emirler.get(id)?.ustEmirId ?? []))].filter((id) => !emirler.has(id));
  }
  return new Map(uretimEmriIdleri.map((id) => {
    const ustler: number[] = [];
    for (let e = emirler.get(id); e !== undefined && e.ustEmirId !== null; e = emirler.get(e.ustEmirId)) {
      if (emirler.get(e.ustEmirId)?.malzemeNo !== e.malzemeNo) break;
      ustler.push(e.ustEmirId);
    }
    return [id, ustler];
  }));
}
export async function emirlerinParcaBirimleri(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, ParcaBirimi[]>> {
  const ustler = await ayniUrunUstleri(db, uretimEmriIdleri);
  const hepsi = [...new Set([...uretimEmriIdleri, ...[...ustler.values()].flat()])];
  const isEmirleri = await emirlerinIsEmriIdleri(db, hepsi);
  await adimlariHazirla(db, [...isEmirleri.values()].flat());
  const kendi = new Map<number, ParcaBirimi[]>();
  for (const id of hepsi) kendi.set(id, await emrinParcaBirimleri(db, id, isEmirleri.get(id) ?? []));
  return new Map(uretimEmriIdleri.map((id) => {
    const l = [...kendi.get(id)!];
    for (const b of (ustler.get(id) ?? []).flatMap((ust) => kendi.get(ust)!)) if (parcaBirimi(b, l) === undefined) l.push(b);
    return [id, l];
  }));
}
export function parcaBirimi(x: { malzemeId: number; statuId: number | null }, birimler: readonly ParcaBirimi[]): number | undefined {
  return birimler.find((y) => y.malzemeId === x.malzemeId && y.statuId === x.statuId)?.birAdet;
}
// Satırın ölçüsü: ara adım parçasında bir adedinin stoktaki miktarı, parça olmayan malzemede (kg, metre) stok birimi. İkisi de yoksa sayı adettir.
export interface SatirOlcusu { birAdet?: number; birim?: string }
interface OlculenSatir { malzemeId: number; statuId: number | null; uretimEmriId: number | null }
export async function satirlariOlc<T extends OlculenSatir>(db: Db, satirlar: readonly T[], okunan?: ReadonlyMap<number, ParcaBirimi[]>): Promise<(T & SatirOlcusu)[]> {
  if (satirlar.length === 0) return [];
  const emirler = [...new Set(satirlar.flatMap((x) => (x.statuId === null || x.uretimEmriId === null ? [] : [x.uretimEmriId])))];
  const birimler = okunan ?? (emirler.length === 0 ? new Map<number, ParcaBirimi[]>() : await emirlerinParcaBirimleri(db, emirler));
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeId));
  return satirlar.map((x) => {
    const birAdet = parcaBirimi(x, (x.uretimEmriId === null ? undefined : birimler.get(x.uretimEmriId)) ?? []);
    if (birAdet !== undefined) return birAdet === 1 ? x : { ...x, birAdet };
    const birim = kartlar.get(x.malzemeId)?.birim?.trim();
    return !birim || birim.toLocaleLowerCase('tr') === 'adet' ? x : { ...x, birim };
  });
}
async function emrinParcaBirimleri(db: Db, uretimEmriId: number, isEmriIdleri: readonly number[]): Promise<ParcaBirimi[]> {
  const malzemeNo = (await adimOkumasi.emirOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null) return [];
  const l = new Map<string, ParcaBirimi>();
  const ekle = (malzemeId: number, statuId: number | null, birAdet: number, opNo: number | null) => { if (birAdet > 0) l.set(`${malzemeId}:${statuId ?? ''}`, { malzemeId, statuId, birAdet, opNo }); };
  ekle(malzemeNo, null, 1, null);
  for (const id of isEmriIdleri) {
    const bilgi = await adimBilgisi(db, id);
    if (bilgi === null) continue;
    if (bilgi.sonAdim) { ekle(malzemeNo, null, 1, bilgi.opNo); continue; }
    const { tasinan: duzTasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
    const c = await cikti(bilgi.opNo);
    if (c !== null) { ekle(c, null, 1, bilgi.opNo); continue; }
    const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
    const tasinan = dalli === null ? duzTasinan : dalli.tasinan;
    const statuId = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId });
    if (tasinan !== null && typeof statuId === 'number') ekle(tasinan.malzemeNo, statuId, Number(tasinan.miktar) / Math.max(1, tasinan.bolen ?? 1), bilgi.opNo);
  }
  return [...l.values()];
}
export async function adimTasinanGirdileri(db: Db, uretimEmriId: number, malzemeNo: number, opNo: number): Promise<TasinanGirdi[]> {
  const isEmriId = (await adimliEmirAyrintisi(db, uretimEmriId)).isEmirleri.find((x) => x.opNo === opNo)?.id;
  const bilgi = isEmriId === undefined ? null : await adimBilgisi(db, isEmriId);
  return beklenenTasinanlar(db, malzemeNo, bilgi, uretimEmriId);
}
export async function istasyondakiSerbest(
  db: Db, malzemeId: number, statuId: number | null, konumId: number | null, uretimEmriId: number, kollar: readonly number[] = [],
): Promise<bigint> {
  if (konumId === null) return 0n;
  return (await uretimGirdiKaynaklari(db, malzemeId, statuId, konumId, uretimEmriId, false, false, kollar)).filter((x) => x.konumId === konumId).reduce((t, x) => t + binde(x.serbest), 0n);
}
// İstasyonda bir adetlik önceki adım parçası yoksa ve parça başka yerdeyse eksiktir; istek açılmaz (depo karşılamaz), yer gösterilir.
// Önceki adım henüz parça çıkarmadıysa gösterilecek yer yoktur; sıra kuralı başlatmayı zaten bekletir.
async function tasinanEksikleri(
  db: Db, emir: { id: number; malzemeNo: number | null }, isEmriId: number, istasyonId: number,
): Promise<UretimHazirligiCevabi['eksikler']> {
  if (emir.malzemeNo === null) return [];
  const bilgi = await adimBilgisi(db, isEmriId);
  const l: UretimHazirligiCevabi['eksikler'] = [];
  for (const t of await beklenenTasinanlar(db, emir.malzemeNo, bilgi, emir.id)) {
    if (t.ustten === true) continue;
    const e = await tasinanEksigi(db, emir.id, isEmriId, t, istasyonId);
    if (e !== null) l.push(e);
  }
  return l;
}
async function tasinanEksigi(db: Db, emirId: number, isEmriId: number, t: TasinanGirdi, istasyonId: number): Promise<UretimHazirligiCevabi['eksikler'][number] | null> {
  const konumId = await sorgular.istasyonKonumu(db, istasyonId);
  const kollar = await adimParcasininEmirleri(db, emirId, isEmriId);
  const gorunen = konumId === null ? 0n : await emreDusenToplam(db, t.malzemeId, t.statuId, emirId, kollar,
    await konumAdaylari(db, EK_KONUM_YOK, konumId, t.malzemeId, t.statuId, emirId, false, kollar));
  const istasyonda = konumId === null ? 0n : gorunen + (await ortuluParcalar(db, [t.malzemeId]))({ malzemeId: t.malzemeId, konumId, statuId: t.statuId }, [emirId, ...kollar], gorunen);
  // Son parça yuvarlama payı kadar az durabilir (0,0175 yerine 0,017).
  const enAz = BigInt(Math.max(1, Math.floor(birParca(t.pay) * 1000 + 1e-6)));
  const gereken = istasyondanBeklenen(enAz, (await elleVerilenleriOku(db, [emirId])).tasinan(emirId, t.malzemeId, t.statuId));
  if (istasyonda + await akisAraAlanindaki(db, t.malzemeId, t.statuId, emirId, isEmriId, konumId) >= gereken) return null;
  const yerler = await girdiYerleri(db, t.malzemeId, konumId, emirId, t.statuId, kollar);
  if (yerler.length === 0) return null;
  const kart = await malzemeOzeti(db, t.malzemeId);
  return { malzemeId: t.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, gereken: bindenMetin(t.birAdet), istasyonda: bindenMetin(istasyonda), yerler, istek: null };
}
// Her eksik girdi için istasyona malzeme isteği bir kez açılır (aynı adım ve malzeme ikinci istek açmaz, kapanmış istek yeniden açılmaz).
async function eksikIstekleriAc(
  db: Db, kisiId: number, emir: { id: number; emirNo: string; adet: number }, isEmriId: number, istasyonId: number, neden: string,
): Promise<UretimHazirligiCevabi['eksikler']> {
  const opNo = (await adimBilgisi(db, isEmriId))?.opNo ?? 0;
  const eksikler = await baslatmaGirdiEksikleri(db, emir.id, isEmriId, istasyonId, emir.adet);
  const kartlar = await malzemeOzetleri(db, eksikler.map((e) => e.malzemeId));
  const istasyonKonumu = await sorgular.istasyonKonumu(db, istasyonId);
  // 4213 B10: Çalışma kurallarında otomatik istek kapalıysa eksik yalnız döner, istek açılmaz (açık istek varsa gösterilir).
  const otomatik = eksikler.length > 0 && (await sistemAyariOku(db, 'uretim-emirleri.terminal-otomatik-malzeme-istegi')) !== false;
  const sonuc: UretimHazirligiCevabi['eksikler'] = [];
  const baskalari = eksikler.length === 0 ? () => [] : await baskaIstekler(db, [{ id: emir.id, adimlar: () => isinAdimlari(db, emir.id) }]);
  const kollar = eksikler.length === 0 ? [] : await emrinBirlesmisKollari(db, emir.id);
  // İstekli ya da isteksiz, istasyona yolda gelen eksikten düşer: iş malzemelerindeki hesapla aynıdır.
  const yoldakiler = eksikler.length === 0 ? [] : (await sorgular.yoldakiGirdiler(db, [istasyonId])).filter((t) => t.statuId === null && [emir.id, ...kollar].includes(t.uretimEmriId));
  for (const e of eksikler) {
    const yerler = await girdiYerleri(db, e.malzemeId, istasyonKonumu, emir.id, null, kollar);
    const kok = uretimIstekKoku(emir.id, opNo, e.malzemeId);
    const onceki = await sorgular.istekleriKoktan(db, kok);
    let istek = onceki.find((x) => ISTEK_GECIS_KAYNAKLARI.teslim.includes(x.durum)) ?? null;
    // Önceki istek kapandı (teslim, iptal) ama girdi hâlâ eksik: adım bitene kadar yeni istek açılır.
    const digerleri = istek === null ? baskalari(emir.id, opNo, e.malzemeId) : [];
    const yolda = yoldakiler.filter((t) => t.malzemeId === e.malzemeId).reduce((t, x) => t + binde(x.miktar), 0n);
    const acilacak = digerleri.reduce((t, x) => t - x.kalan, e.istenecek - yolda);
    if (acilacak <= 0n && digerleri[0] !== undefined) istek = await sorgular.istekBul(db, digerleri[0].id);
    if (istek === null && otomatik && acilacak > 0n) {
      const kaynakKimligi = `${kok}${onceki.length + 1}`;
      const miktar = bindenMetin(acilacak);
      const yerMetni = yerler.length === 0 ? 'stokta yok' : yerler.slice(0, 3).map((y) => `${y.konum} (${y.miktar})`).join(', ');
      const id = await sorgular.istekAc(db, {
        no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi, malzemeId: e.malzemeId, miktar, istasyonId, uretimEmriId: emir.id,
        aciklama: `${neden} · emir ${emir.emirNo} · OP ${opNo} · bulunduğu yer: ${yerMetni}`.slice(0, 500), kisiId,
        durum: istekAcilisDurumu(await depodakiMiktar(db, e.malzemeId), miktar),
      });
      istek = (id === null ? (await sorgular.istekleriKaynaktan(db, [kaynakKimligi]))[0] : await sorgular.istekBul(db, id)) ?? null;
    }
    const kart = kartlar.get(e.malzemeId);
    sonuc.push({
      malzemeId: e.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, gereken: bindenMetin(e.gereken), istasyonda: bindenMetin(e.istasyonda), yerler,
      istek: istek === null ? null : { id: istek.id, no: istek.no, durum: istek.durum },
    });
  }
  return sonuc;
}
export const uretimIstekKoku = (emirId: number, opNo: number, malzemeId: number): string => `uretim:${emirId}:${opNo}:${malzemeId}:`;
// Girdinin istasyon dışında bulunduğu yerler (depo, üretim çıkışı, öteki istasyonlar), en eskisi önce.
// Aynı konumdaki partiler tek yer olarak toplanır (kart #1418): kişi yeri seçer, partiyi sistem en eskiden alır.
async function girdiYerleri(
  db: Db, malzemeId: number, istasyonKonumu: number | null, uretimEmriId: number, statuId: number | null = null, kollar: readonly number[] = [],
): Promise<IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]['yerler']> {
  const kaynaklar = await uretimGirdiKaynaklari(db, malzemeId, statuId, istasyonKonumu ?? 0, uretimEmriId, true, false, kollar);
  const emirler = [uretimEmriId, ...kollar];
  const yerler = statuId === null ? (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler, kaynaklar }]))[0]! : kaynaklar.map((x) => ({ ...x, buEmrin: emrinMi(x, emirler) }));
  const toplam = yerToplamlari(yerler, istasyonKonumu);
  return (await yerleriAdlandir(db, [toplam]))[0]!;
}
type YerToplami = { konumId: number; buEmrin: boolean; m: bigint }[];
// Bu emrin parçası: partisi emre ya da üste birleşmiş koluna bağlı (4337) ya da fason dönüşüyle kabule girmiş (3942).
export const emrinMi = (x: { partiEmriId: number | null; donen: boolean }, emirler: readonly number[]): boolean => (x.partiEmriId !== null && emirler.includes(x.partiEmriId)) || x.donen;
// 4716: partisi emre bağlı olmayan statülü parça (satın alma lotunda ilerleyen iş) rezerviyle bir emrindir: başka emrin payı bu emre ne
// gösterilir ne verilir, kendi payı "bu emrin"dir. 4866: istasyondaki hammadde de bölünür (ham-payi.ts).
export type GirdiKaynagi = Awaited<ReturnType<typeof sorgular.uretimGirdiKaynaklari>>[number];
export const payaBolunur = (statuId: number | null, x: GirdiKaynagi): boolean => statuId !== null && x.partiEmriId === null && (x.kaliteDurumu === 'serbest' || x.kaliteDurumu === 'sartli') && binde(x.serbest) > 0n;
export const hamBolunur = (statuId: number | null, x: GirdiKaynagi): boolean => statuId === null && x.partiEmriId === null && hamKullanilir(x.kaliteDurumu) && binde(x.serbest) > 0n;
export const redBolunur = (statuId: number | null, x: GirdiKaynagi): boolean =>
  statuId !== null && x.partiEmriId === null && (x.kaliteDurumu === 'red' || x.kaliteDurumu === 'karar_bekliyor') && binde(x.serbest) > 0n;
// 5109: başka işin red ya da karar bekleyen parçası bu emrin adayı değildir; sayım onu harcasa reddi stokta kaybolurdu. Kol geldiği emrin adıyla
// duranı alır (ret ana emirde yazılı, parça hatalı kolda olabilir); kolunun ya da kardeşinin adıyla durandan yalnız onun beklemediğini alır.
async function redPayiniOku(
  db: Db, istenen: readonly { malzemeId: number; statuId: number | null; emirler: readonly number[]; kaynaklar: readonly GirdiKaynagi[] }[],
): Promise<(malzemeId: number, statuId: number | null, emirler: readonly number[], x: GirdiKaynagi) => bigint> {
  const [satirlar, eksililer] = [new Map<string, sorgular.RedSatiriNeti[]>(), new Set<number>()];
  const anahtar = (malzemeId: number, statuId: number | null, x: { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu }): string => [malzemeId, statuId, x.konumId, x.partiId, x.kaliteDurumu].join(':');
  for (const { malzemeId, statuId, kaynaklar } of istenen) {
    const yerler = kaynaklar.filter((x) => redBolunur(statuId, x) && !satirlar.has(anahtar(malzemeId, statuId, x)));
    if (statuId === null || yerler.length === 0) continue;
    for (const y of yerler) satirlar.set(anahtar(malzemeId, statuId, y), []);
    for (const n of await sorgular.redSatiriNetleri(db, malzemeId, statuId, yerler)) {
      satirlar.get(anahtar(malzemeId, statuId, n))!.push(n);
      if (n.uretimEmriId !== null && binde(n.red) < 0n) eksililer.add(n.uretimEmriId);
    }
  }
  if (satirlar.size === 0) return (_m, _s, _e, x) => binde(x.serbest);
  const { uyeler, ustleri } = await emirAilesi(db, [...new Set([...eksililer, ...istenen.flatMap((i) => i.emirler)])]);
  const koku = (emir: number): number => ustleri(emir).at(-1) ?? emir;
  // Üyenin ayrılanı bütün istasyonlardadır; başka satırda ya da yolda duran sağlamı onu karşılar.
  const malzemeler = uyeler.length < 2 ? [] : [...new Set(istenen.map((i) => i.malzemeId))];
  const [rezervler, saglamlar] = malzemeler.length === 0 ? [[], []] : [await sorgular.rezerveler(db, malzemeler), await sorgular.emirlerinSatirNetleri(db, malzemeler, uyeler)];
  const bekledigi = (malzemeId: number, statuId: number | null, x: GirdiKaynagi, emir: number): bigint => {
    const onun = (y: { malzemeId: number; statuId: number | null; uretimEmriId: number }): boolean => y.malzemeId === malzemeId && y.statuId === statuId && y.uretimEmriId === emir;
    const baskaYerde = saglamlar.reduce((t, n) => (onun(n) && (n.konumId !== x.konumId || n.partiId !== x.partiId) ? t + binde(n.net) : t), 0n);
    return rezervler.reduce((t, k) => (onun(k) ? t + binde(k.miktar) : t), 0n) - (baskaYerde > 0n ? baskaYerde : 0n);
  };
  return (malzemeId, statuId, emirler, x) => {
    const netler = satirlar.get(anahtar(malzemeId, statuId, x))!;
    const emirli = netler.flatMap((n) => (n.uretimEmriId === null ? [] : [{ uretimEmriId: n.uretimEmriId, red: binde(n.red), acik: binde(n.acik) }]));
    const redler = kolEksisiUstten(new Map(emirli.map((n) => [n.uretimEmriId, n.red])), ustleri);
    const [okunan, duran] = [binde(x.serbest), binde(netler[0]!.redBakiye)];
    const red = duran < okunan ? duran : okunan;
    if (red <= 0n) return 0n;
    const kokler = new Set(emirler.map(koku));
    return reddenAlinabilir({ red, acik: binde(netler[0]!.acikBakiye), netler: emirli.map((n) => ({ ...n, red: redler.get(n.uretimEmriId)! })) },
      [...emirler, ...emirler.flatMap((e) => ustleri(e))], new Map(uyeler.filter((e) => kokler.has(koku(e))).map((e) => [e, bekledigi(malzemeId, statuId, x, e)])));
  };
}
// emirler'in ilki emrin kendisidir. sira (4980): 0 emrin kendi payı, 1 parçasını kullanabildiği üst emrinki, 2 ayrılmamış kalan.
type DusenKaynak = GirdiKaynagi & { buEmrin: boolean; sira: 0 | 1 | 2; kendi?: true };
export async function emreDusenKaynaklar(
  db: Db, istenen: readonly { malzemeId: number; statuId: number | null; emirler: readonly number[]; kaynaklar: readonly GirdiKaynagi[] }[], g: { tekIs?: boolean; defter?: ArtanDefteri } = {},
): Promise<DusenKaynak[][]> {
  const pay = await kaynakPaylari(db, istenen.flatMap(({ malzemeId, statuId, kaynaklar }) => kaynaklar.filter((x) => payaBolunur(statuId, x)).map((x) => ({ ...x, malzemeId, statuId }))), g.defter);
  const ham = await hamPaylariniOku(db, istenen.filter((i) => i.kaynaklar.some((x) => hamBolunur(i.statuId, x))), g);
  const red = await redPayiniOku(db, istenen);
  const baskasinin = await baskasininLotlari(db, istenen.map((i) => ({ uretimEmriId: i.emirler[0], partiIdler: i.kaynaklar.flatMap((x) => (hamBolunur(i.statuId, x) ? x.partiId ?? [] : [])) })));
  return istenen.map(({ malzemeId, statuId, emirler, kaynaklar }) => kaynaklar.flatMap((x): DusenKaynak[] => {
    const kalan = { buEmrin: emrinMi(x, emirler), sira: emrinMi(x, emirler) ? 0 : 2, ...(x.partiEmriId !== null && x.partiEmriId === emirler[0] ? { kendi: true as const } : {}) } as const;
    const bol = (l: readonly { m: bigint; buEmrin: boolean; sira: DusenKaynak['sira']; kendi?: true }[]): DusenKaynak[] => l.flatMap(({ m, ...g }) => (m > 0n ? [{ ...x, serbest: bindenMetin(m), ...g }] : []));
    const bolme = hamBolunur(statuId, x) ? ham({ ...x, malzemeId }, emirler) : null, kapali = hamBolunur(statuId, x) && baskasinin(x.partiId, emirler[0]);
    if (bolme !== null) return bol([{ m: bolme.kendi, buEmrin: true, sira: 0, kendi: true }, { m: kapali ? 0n : bolme.ortak, ...kalan }]);
    if (kapali) return [];
    if (redBolunur(statuId, x)) return bol([{ m: red(malzemeId, statuId, emirler, x), ...kalan }]);
    if (!payaBolunur(statuId, x)) return [{ ...x, ...kalan }];
    const paylar = pay({ ...x, malzemeId, statuId });
    const topla = (sec: (emir: number | null) => boolean): bigint => paylar.filter((p) => sec(p.uretimEmriId)).reduce((t, p) => t + p.miktar, 0n);
    return bol([
      { m: topla((e) => e === emirler[0]), buEmrin: true, sira: 0, kendi: true }, { m: topla((e) => e !== null && e !== emirler[0] && emirler.includes(e)), buEmrin: true, sira: 1 }, { m: topla((e) => e === null), ...kalan },
    ]);
  }));
}
// Hammadde satırlarının emre düşen kısmı, istek sırasıyla (hazırlık uyarısı ve akışın "Nereden" yerleri; miktar satır satır küçülür).
export const emreDusenHammadde = async (db: Db, istenen: readonly { malzemeId: number; emirler: readonly number[]; kaynaklar: readonly GirdiKaynagi[] }[]): Promise<GirdiKaynagi[][]> =>
  emreDusenKaynaklar(db, istenen.map((x) => ({ ...x, statuId: null })));
// 4980: kol kendi adıyla aldığı lotu üst emrinkinden önce bitirir, yoksa ikisi birbirinin lotunu harcar. Hâlâ üstün adıyla duran payı üstünkiyle
// aynı sıradadır (4719: önce eski lot). Şartlı payı ayrıldığı partiden bilinir (5549): üstünün serbest parçasından önce gider.
export async function alisSirasiyla(db: Db, malzemeId: number, statuId: number | null, emir: number, dusen: readonly DusenKaynak[]): Promise<DusenKaynak[]> {
  const sirala = (l: readonly DusenKaynak[]): DusenKaynak[] => [...l].sort((a, b) => a.sira - b.sira);
  if (!dusen.some((x) => x.sira === 1)) return sirala(dusen);
  const kendiAdiyla = new Set<string>();
  for (const konumId of new Set(dusen.filter((x) => x.sira === 0).map((x) => x.konumId))) {
    for (const n of await sorgular.emrinKonumdakiNeti(db, [emir], [], konumId, malzemeId, statuId)) kendiAdiyla.add(`${String(konumId)}:${String(n.partiId)}`);
  }
  return sirala(dusen.map((x) => (x.sira === 0 && x.partiEmriId === null && x.kaliteDurumu !== 'sartli' && !kendiAdiyla.has(`${String(x.konumId)}:${String(x.partiId)}`) ? { ...x, sira: 1 } : x)));
}
// Verilen satırlardan emrin alabileceği: parti başına kendi payı ve hiçbir emre ayrılmamış kalan ayrı ayrı (4758: fason taşıması).
export interface AlinabilirPay { partiId: number | null; sira: number; miktar: bigint }
export async function emrinAlabilecekleri(
  db: Db, malzemeId: number, statuId: number | null, emirler: readonly number[], kaynaklar: readonly GirdiKaynagi[],
): Promise<AlinabilirPay[]> {
  const dusen = (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler, kaynaklar }]))[0]!;
  return (await alisSirasiyla(db, malzemeId, statuId, emirler[0]!, dusen)).map((x) => ({ partiId: x.partiId, sira: x.sira, miktar: binde(x.serbest) }));
}
// Uyarı ve eksik okumaları: sayımın düşebileceği kadarı (4719), başka emrin payı sayılmaz.
export async function emreDusenToplam(
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number, kollar: readonly number[], kaynaklar: readonly GirdiKaynagi[],
): Promise<bigint> {
  const [dusen] = await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler: [uretimEmriId, ...kollar], kaynaklar }]);
  return dusen!.reduce((t, x) => t + (binde(x.serbest) > 0n ? binde(x.serbest) : 0n), 0n);
}
export function yerToplamlari(kaynaklar: readonly { konumId: number; buEmrin: boolean; serbest: string }[], istasyonKonumu: number | null): YerToplami {
  const toplam = new Map<string, { konumId: number; buEmrin: boolean; m: bigint }>();
  for (const x of kaynaklar) {
    if (x.konumId === istasyonKonumu || binde(x.serbest) <= 0n) continue;
    const a = `${x.konumId}:${x.buEmrin}`;
    toplam.set(a, { konumId: x.konumId, buEmrin: x.buEmrin, m: (toplam.get(a)?.m ?? 0n) + binde(x.serbest) });
  }
  return [...toplam.values()];
}
// Bütün yer listeleri tek konum ve istasyon okumasıyla adlandırılır (1868).
export async function yerleriAdlandir(db: Db, listeler: readonly YerToplami[]): Promise<IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]['yerler'][]> {
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(listeler.flatMap((l) => l.map((x) => x.konumId)))])).map((u) => [u.konumId, u]));
  const istKodlari = await istasyonKodlari(db, [...uclar.values()].map((u) => u.istasyonId));
  const yerKodu = (konumId: number): string => { const u = uclar.get(konumId); return (u?.istasyonId == null ? undefined : istKodlari.get(u.istasyonId)) ?? u?.kod ?? `#${konumId}`; };
  return listeler.map((l) => l.map(({ konumId, buEmrin, m }) => ({
    konum: yerKodu(konumId), miktar: bindenMetin(m), konumId, istasyonId: uclar.get(konumId)?.istasyonId ?? null, tur: uclar.get(konumId)?.tur ?? null, buEmrin,
  })));
}

// Karar 110 b: adımın girdisi istasyonda bir adetlik yokken iş yine başlar. Eksik, başlatmayla aynı işlemde istasyona açılan malzeme
// isteğiyle iz bırakır (Hazırlık'ta depo karşılar ya da iptal eder); stok burada yazılmaz. Kart 3340: girdi istasyona gelmeden
// sayım yazılmaz, stok eksiye inmez; 4390: terminalin "Malzeme istasyonda yok" satırı Uyarır iken sayım istasyonda eksiye düşer.
baslatmaDenetle(async (db, o) => {
  const emir = await uretimEmriOzeti(db, o.uretimEmriId);
  if (!emir) return null;
  const eksikler = await eksikIstekleriAc(db, o.kisiId, emir, o.isEmriId, o.istasyonId, 'Malzeme eksikken üretim başladı');
  if (eksikler.length === 0) return null;
  const adlar = eksikler.map((e) => `${e.kod ?? e.ad ?? `#${e.malzemeId}`}${e.istek === null ? '' : ` (istek ${e.istek.no})`}`);
  const kapali = (await sistemAyariOku(db, 'uretim-emirleri.terminal-otomatik-malzeme-istegi')) === false;
  const uyari = await gorunurUyari(db, 'baslatma-malzeme-eksik', baslatmaEksikUyarisi(adlar, kapali && eksikler.some((e) => e.istek === null), await terminalMalzemeYokGecer(db)));
  return uyari === null ? null : { uyari };
});

// 4706: ilk başlatma hangi lotla başlandığının izini bırakır; malzeme başına bir satır. Okutulan (ya da seçilen) kart 'okutuldu',
// istasyondaki tek lotu sistem bulduysa 'sistem'. Aynı malzemeden birden çok lot varken seçim kişinindir. Kart seçilince öteki
// malzemenin belirsizliği başlatmayı durdurmaz: komut tek kart taşır, o malzemenin lotu yazılmaz.
// Yakın emir: bu emrin üstü (bölünmüş kol) ve kartın emrinin üstü bu emirse (montaja giren alt parça).
baslatmaDenetle(async (db, o) => {
  if (o.kart === undefined) return null;
  const { refakatPartisiId, gerekce } = o.kart;
  const iz = { uretimEmriId: o.uretimEmriId, isEmriId: o.isEmriId, kisiId: o.kisiId, istasyonId: o.istasyonId, an: o.an ?? null };
  if (gerekce !== null) {
    await sorgular.refakatBaslatmaYaz(db, { ...iz, refakatPartisiId: null, gerekce, kaynak: null });
    return null;
  }
  const kart = refakatPartisiId === null ? null : await sorgular.etkinRefakatPartisiBul(db, refakatPartisiId);
  const ustler = await emirMalzemeleri(db, kart === null ? [o.uretimEmriId] : [o.uretimEmriId, kart.uretimEmriId]);
  const yakinEmirler = [ustler.get(o.uretimEmriId)?.ustEmirId ?? null].filter((x): x is number => x !== null);
  if (kart !== null && ustler.get(kart.uretimEmriId)?.ustEmirId === o.uretimEmriId) yakinEmirler.push(kart.uretimEmriId);
  const engel = baslatmaKartiEngeli({ refakatPartisiId, gerekce, kart, uretimEmriId: o.uretimEmriId, yakinEmirler });
  if (engel !== null) return { engel };
  const lotEngeli = kart === null ? null : calisilanLotEngeli(kart.uretimLotNo, kart.kaliteKarari);
  if (lotEngeli !== null) return { engel: lotEngeli };
  if (kart === null && ((await emirMalzemeIhtiyaci(db, o.uretimEmriId)) ?? []).length === 0) return null;
  const tasinan = (await adimBilgisi(db, o.isEmriId))?.tasinan?.malzemeNo ?? null;
  const { tekler, belirsiz } = await baslatmaLotlari(db, o.uretimEmriId, o.istasyonId, tasinan);
  if (kart === null && belirsiz.length > 0) return { engel: hangiLotla(await lotAdlari(db, belirsiz)) };
  if (kart !== null) await sorgular.refakatBaslatmaYaz(db, { ...iz, refakatPartisiId: kart.id, gerekce: null, kaynak: o.kart.sistemden === true ? 'sistem' : 'okutuldu' });
  const sistemden = tekler.filter((t) => t.malzemeId !== kart?.malzemeId);
  for (const t of sistemden) await sorgular.refakatBaslatmaYaz(db, { ...iz, refakatPartisiId: t.id, gerekce: null, kaynak: 'sistem' });
  if (kart !== null || (tasinan === null ? tekler.length > 0 : tekler.some((t) => t.malzemeId === tasinan))) return null;
  // 4697: öncülü olan adımda parçanın teslim alınmamış olması kendi ayarındadır; kartsız başlatma kuralı ilk adımın hammaddesine bakar.
  const teslimsiz = await teslimsizBaslatmaGec(db, { uretimEmriId: o.uretimEmriId, isEmriId: o.isEmriId, kisiId: o.kisiId });
  if (teslimsiz !== null) return teslimsiz.gecti ? (teslimsiz.uyari === null ? null : { uyari: teslimsiz.uyari }) : { engel: KARTSIZ_BASLATMA };
  // Yalnız yan malzemenin lotu görünüyorsa da işin malzemesi istasyonda değildir: kural bakar, iz kalır.
  return { kartsiz: KARTSIZ_BASLATMA };
});
// Önceki adımın parçası için istasyondan sonra bakılan yerler: önce rota yerleri (4248 R: adımın giriş yeri, öncüllerin çıkış yeri;
// yalnız istasyon ve ara alan), sonra emrin akıştan bırakıldığı ara alanlar (STK-UA6), en son çıkış yeri seçilmemiş öncülün istasyonu
// (4338). İstasyonun kendisi tekrar sayılmaz. Öncülün istasyonunda yalnız emrin oraya bıraktığı kadarı alınır (Risk r1).
interface TasinanEkKonumlari { konumlar: readonly number[]; yalnizEmrinBiraktigi: ReadonlySet<number>; ustEmirler: readonly number[] }
export const EK_KONUM_YOK: TasinanEkKonumlari = { konumlar: [], yalnizEmrinBiraktigi: new Set(), ustEmirler: [] };
export async function tasinanEkKonumlari(db: Db, uretimEmriId: number, isEmriId: number | null, istasyonKonumId: number | null): Promise<TasinanEkKonumlari> {
  const rotalar = isEmriId === null ? [] : await parcaninRotasi(db, { isEmriId, uretimEmriId });
  const ustEmirler = [...new Set(rotalar.flatMap((r) => r.ustEmirler))];
  const araAlanlar: number[] = [];
  for (const id of [uretimEmriId, ...ustEmirler]) araAlanlar.push(...await akisAraAlanlari(db, id));
  const secili = [...new Set([...rotalar.flatMap((r) => r.tuketimKonumlari), ...araAlanlar])].filter((k) => k !== istasyonKonumId);
  const oncekiIstasyon = [...new Set(rotalar.flatMap((r) => r.oncekiIstasyonKonumlari))].filter((k) => k !== istasyonKonumId && !secili.includes(k));
  return { konumlar: [...secili, ...oncekiIstasyon], yalnizEmrinBiraktigi: new Set(oncekiIstasyon), ustEmirler };
}
// 4743: hâl değiştirmeyen önceki adım (emre sonradan eklenen kontrol ya da ek işlem, hâl açmayan rota adımı) stokta hareket yazmaz; parça
// ondan önceki adımın bıraktığı yerdedir. Adımın rota yerine, en yakından başlayarak o adımlarınki eklenir. Zincirin başı alınmaz: onun
// yerlerinde duran, önceki adımın parçası değil hammaddedir.
async function parcaninRotasi(db: Db, adim: { isEmriId: number; uretimEmriId: number }): Promise<AdimRotaYeri[]> {
  const rotalar: AdimRotaYeri[] = [];
  const kuyruk = [adim];
  const gorulen = new Set([adim.isEmriId]);
  for (const a of kuyruk) {
    const rota = (await adimRotaYerleri(db, [a])).get(a.isEmriId);
    if (rota === undefined) continue;
    rotalar.push(rota);
    for (const p of rota.oncekiAdimlar) {
      if (!p.istasyonunda || gorulen.has(p.isEmriId)) continue;
      gorulen.add(p.isEmriId);
      if (await degismeyenParca(db, p, 1000n) !== null) kuyruk.push(p);
    }
  }
  return rotalar;
}
// Adımın hâlini değiştirmeden geçirdiği parça (önceki adımın bıraktığı); hâl değiştiren ya da parça giren adımda null. Zincir başında parça
// hammaddenin kendisidir: yalnız zincirBasi istenirse döner (4852).
export async function degismeyenParca(
  db: Db, a: { isEmriId: number; uretimEmriId: number }, adet: bigint, zincirBasi = false, okunan?: AdimBilgisi,
): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint } | null> {
  const malzemeNo = (await adimOkumasi.emirOzeti(db, a.uretimEmriId))?.malzemeNo ?? null;
  const bilgi = okunan ?? await adimBilgisi(db, a.isEmriId);
  if (malzemeNo === null || bilgi === null) return null;
  const statuId = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId: a.uretimEmriId });
  if (statuId === 'acilmamis') return null;
  const plan = await adimPlaniKur(db, a.uretimEmriId, malzemeNo, statuId, bilgi, adet);
  if (plan === null || plan.cevirme !== null || plan.giris !== null) return null;
  const girdi = (g: ReceteGirdisi | null) => (zincirBasi && g !== null ? { malzemeId: g.malzemeNo, statuId: null, miktar: adetMiktari(adet, g.miktar, g.bolen) } : null);
  const dalli = await dalliTasima(db, malzemeNo, bilgi, a.uretimEmriId);
  if (dalli !== null) {
    if (dalli.kaynak.tur === 'ilk') return girdi(dalli.tasinan);
    const p = dalli.kaynak.tur === 'oncul' ? dalli.gelenler[0] : undefined;
    return p === undefined ? null : { malzemeId: p.malzemeId, statuId, miktar: birikimliMiktar(adet, 0n, p.miktar, p.bolen, p.oran) };
  }
  const { oncekiOpNo, tasinan } = await adimTasinani(db, malzemeNo, bilgi, a.uretimEmriId);
  if (oncekiOpNo === null) return girdi(tasinan);
  return tasinan === null ? null : { malzemeId: tasinan.malzemeNo, statuId, miktar: adetMiktari(adet, tasinan.miktar, tasinan.bolen) };
}
// Emrin kendisi dışında parçası emrinki sayılan emirler: üste birleşmiş kolları ve (kolda) parçayı bırakan üst emirler, onların kollarıyla.
export async function parcaninEmirleri(db: Db, uretimEmriId: number, ustEmirler: readonly number[]): Promise<number[]> {
  const l = [...await emrinBirlesmisKollari(db, uretimEmriId)];
  for (const id of new Set(ustEmirler)) if (id !== uretimEmriId) l.push(id, ...await emrinBirlesmisKollari(db, id));
  return [...new Set(l)];
}
export async function adimParcasininEmirleri(db: Db, uretimEmriId: number, isEmriId: number | null): Promise<number[]> {
  if (isEmriId === null) return parcaninEmirleri(db, uretimEmriId, []);
  const kokler = await adimKokleri(db, [isEmriId]);
  return parcaninEmirleri(db, uretimEmriId, [...kokler.map((k) => k.kokEmirId), ...(await usttenGelenOnculler(db, [{ isEmriId, uretimEmriId }])).map((u) => u.oncul.uretimEmriId)]);
}
// Konumdaki adaylar; öncülün istasyonunda serbest miktar emrin oraya net girişiyle sınırlanır (Risk r1).
export async function konumAdaylari(
  db: Db, ek: TasinanEkKonumlari, konumId: number, malzemeId: number, statuId: number | null, uretimEmriId: number, tumKalite: boolean,
  kollar: readonly number[],
): Promise<Awaited<ReturnType<typeof sorgular.uretimGirdiKaynaklari>>> {
  if (!ek.yalnizEmrinBiraktigi.has(konumId)) {
    return (await uretimGirdiKaynaklari(db, malzemeId, statuId, konumId, uretimEmriId, false, tumKalite, kollar)).filter((k) => k.konumId === konumId);
  }
  const satirlar = (await uretimGirdiKaynaklari(db, malzemeId, statuId, konumId, uretimEmriId, false, tumKalite, kollar)).filter((k) => k.konumId === konumId);
  if (satirlar.length === 0) return [];
  // Risk n1 (4335): üste birleşmiş kolun öncül istasyona bıraktığı parça da emrinkidir. 4728: kardeş kolun aldığı ikinci kez alınamaz.
  const emirler = [uretimEmriId, ...kollar], ustler = (await emirAilesi(db, [uretimEmriId])).ustleri(uretimEmriId).filter((e) => !emirler.includes(e));
  const emrinki = await kolunKonumdakiNeti(db, { malzemeId, statuId, konumId, emirler, aile: await sinirAilesi(db, uretimEmriId, emirler), ustler });
  return satirlar.flatMap((k) => {
    const anahtar = `${String(k.partiId)}|${k.kaliteDurumu}`;
    const kalan = emrinki.get(anahtar) ?? 0n;
    const al = binde(k.serbest) < kalan ? binde(k.serbest) : kalan;
    if (al <= 0n) return [];
    emrinki.set(anahtar, kalan - al);
    return [{ ...k, serbest: bindenMetin(al) }];
  });
}
// STK-UA6: parçanın rota yerlerindeki ve akıştan bırakıldığı ara alanlardaki serbest miktarı (başlatma hazırlığı ve teslim uyarısı
// istasyona ek sayar).
export async function akisAraAlanindaki(
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number, isEmriId: number | null, istasyonKonumId: number | null,
): Promise<bigint> {
  let t = 0n;
  const ek = await tasinanEkKonumlari(db, uretimEmriId, isEmriId, istasyonKonumId);
  const kollar = await parcaninEmirleri(db, uretimEmriId, ek.ustEmirler);
  for (const konumId of ek.konumlar) {
    const satirlar = await konumAdaylari(db, ek, konumId, malzemeId, statuId, uretimEmriId, false, kollar);
    t += ek.yalnizEmrinBiraktigi.has(konumId) ? satirlar.reduce((n, x) => n + (binde(x.serbest) > 0n ? binde(x.serbest) : 0n), 0n)
      : await emreDusenToplam(db, malzemeId, statuId, uretimEmriId, kollar, satirlar);
  }
  return t;
}
