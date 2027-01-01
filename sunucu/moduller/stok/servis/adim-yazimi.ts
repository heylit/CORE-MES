// Adımı stoğa yazma ve geri alma.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { KALITE_DURUMLARI, type KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import {
  bolunmeAilesi,
  emrinBirlesmisKollari,
  isEmriOzeti,
  operatorUyarisiAcik,
} from '../../uretim-emirleri/disari.ts';
import {
  type KaliteTavani,
  LOT_PARCASI_YERINDE_DEGIL,
  type PlanMirasi,
  type UretimAdimPlani,
  ayrilanEngeli,
  ayrilanSiniri,
  ayrilanUyarisi,
  binde,
  bindenMetin,
  birikimliMiktar,
  eksiOnceGeriCevir,
  enAzGeriPayi,
  enKotuKalite,
  geriCevirmeKaliteleri,
  kalanSarfi,
  kaliteSirasi,
  kaliteTavanlariyla,
  konumdakiPay,
  mirasCekileni,
  mirasGeriPayi,
  mirasGirmeyeni,
  mirastanCekilecek,
  parcaninHammaddesi,
  sayimAzalisPlani,
} from '../kurallar.ts';
import { beklerDonenler, type DonenKalite, donenMiktari, kirmiziDonenler, kusurluAdet, MALZEMENIN_KARARINI_BEKLER, MALZEMESI_REDDEDILMIS, ONCEKI_KARARI_BEKLER, SARTLI_GELDI, sartliDonen, serbestiAyir, urunGirisleri } from '../gecen-karar-kurallar.ts';
import { kullanilabilirMi } from '../alis-sirasi-kurallar.ts';
import type { OndekiKarar } from '../bas-operasyon-kurallar.ts';
import { KARARINI_BEKLER, kendiKararini, SARTLI_KABUL_EDILDI } from '../red-paylari-kurallar.ts';
import { AYRILAN_DONDU } from '../olcum-ayirmasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { altParcayiLotaGecir } from './alt-parca.ts';
import { altParcaSayimi, teslimsizAltParca } from './alt-parca-karari.ts';
import { uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import { paylaraBol } from './kol-emri.ts';
import { lotsuzAcik } from './eksi-kapat.ts';
import { type ElleZinciri, birimi, havuzMahsubu } from './elle-payi.ts';
import { elleMahsubu, havuzdaAsan } from './elle-sayimi.ts';
import { bakiyeDegistir, hareket, siraliKilitle, uretimPartisi } from './ortak.ts';
import { azalanGirisSatirlari, azalisKalitesi } from './azalis-kalitesi.ts';
import { geriCevirmePaylari } from './geri-cevirme-payi.ts';
import { ustPayiniGecir } from './emir-kapanisi.ts';
import { oncekiKararUyarilari, uygunsuzMalzemeUyarilari } from './girdi-uyarisi.ts';
import { kararliHammadde } from './bas-operasyon.ts';
import { bekleyeninSartlisi, bekleyenSartli } from './bekleyen-sarti.ts';
import { sayaninIsleri, type TeslimsizGirdi, teslimsizGirdi } from './isin-payi.ts';
import {
  eksikGirdiReddi,
  eksikGirdiyiGec,
  type EksigiKarsilayan,
  eksiyeDus,
  gorunenMiktar,
  kilitliPayYeter,
  uretimKaynaklariSec,
} from './girdi-secimi.ts';
import {
  type KararKabulleri,
  type MirasDuzeltmesi,
  type MirasKalemi,
  adimSayilanlari,
  duzeltilenOp,
  emirlerinMirasi,
  enAzi,
  kabuldenSonra,
  kalanSayilan,
  kararsiz,
  mirasHali,
  mirasHesabi,
  mirasKabulu,
  elledenGelecek,
  mirastaKabulEdilen,
  otekiPartiler,
  sifirdan,
  tasinanMahsubuOku,
  yuvarlamaDisi,
} from './miras.ts';
import {
  type DalGeriIstegi,
  cikislariGeriAl,
  dalParcalariniGeriAl,
  donenKarariniYaz,
  eksiOnceCikislariGeriAl,
  rezerveDegistir,
  sarfiGeriAl,
  statuTasi,
} from './rezerve.ts';
import { ilkParcaKaydi, sayimDonusumleriniYaz, tutmaHareketiniYaz } from './tutan.ts';
import type { DonusenCikis, DonusumGirisi } from '../tutan-kurallar.ts';
import { uretimGirisiniDus } from './statu-cevirme.ts';
import type { GirdiKaynagi } from './uretim-hazirligi.ts';
import {
  type Azalis,
  type AzalisIstegi,
  type KararBorclari,
  type KararBorcu,
  SAYIM_ACIKLAMASI,
  type SarfPayi,
  type UretimYazimi,
  cikisToplami,
  geriAlmaAdaylari,
  girisKarti,
  kilitliYeter,
  kolunAdimi,
  soylenenPartiler,
} from './yazim-tipleri.ts';

// Plandaki bir kalemin elle verilenden karşılanan (azalışta geri verilmeyecek) kısmı: zincir hesabı (elle-payi.ts), yoksa elle-sayimi.ts.
function planMahsubu(db: Db, y: UretimYazimi, plan: UretimAdimPlani, z: ElleZinciri | null, yon: 'ileri' | 'geri'): (x: { malzemeId: number; statuId: number | null; miktar: bigint; tasinan?: true; miras?: PlanMirasi; enCok?: bigint }) => Promise<bigint> {
  const s = plan.sayim;
  const bu = s === undefined || s.uretimEmriId !== y.uretimEmriId ? null : { uretimEmriId: s.uretimEmriId, opNo: s.opNo, saglam: yon === 'ileri' ? s.onceki + s.adet : s.onceki };
  const havuzdan = elleMahsubu(db, y.uretimEmriId, y.malzemeId, bu, yon);
  // Dallı olmayan rotanın taşınanı, zinciri kurulamıyorsa adımın birikimli miktarından; fason dönüşünde parça gerçek stoktur.
  const dogrusal = async (malzemeId: number, miktar: bigint, onceki: bigint): Promise<bigint> =>
    (y.tasinanStokta === true ? 0n : tasinanMahsubuOku(db, y.uretimEmriId, malzemeId, miktar, onceki));
  return async (x) => {
    if (x.statuId !== null && x.tasinan !== true) return 0n;
    const zincirden = await havuzMahsubu(db, y, z, x.malzemeId, x.statuId, x.miktar, yon, x.enCok);
    if (zincirden !== null) return zincirden;
    // Üst emirden gelen parça bu işin elle verileninden değildir; eksiği mirastaKabulEdilen karşılar.
    if (x.miras !== undefined) return 0n;
    const onceki = s?.dalli === true ? undefined : plan.oncekiTasinanlar?.get(x.malzemeId);
    const mahsup = onceki === undefined ? await havuzdan(x.malzemeId, x.statuId, x.miktar) : await dogrusal(x.malzemeId, x.miktar, onceki);
    return x.enCok !== undefined && mahsup > x.enCok ? x.enCok : mahsup;
  };
}
// 5174: üst işte elle verilenle yapılmış parçayı azalan sayım bırakınca onu öteki sayım kullanır; o sayımın bunun yerine yazdığı açık eksi kapanır.
export async function mirasFazlasiniKapat(db: Db, y: UretimYazimi, plan: UretimAdimPlani, d: MirasDuzeltmesi, kabuller: KararKabulleri = kararsiz): Promise<void> {
  const cevirme = plan.cevirme === null ? [] : [{ ...plan.cevirme, statuId: plan.cevirme.kaynakStatuId }];
  for (const k of [...plan.sarflar.map((s) => ({ ...s, hedefStatuId: null })), ...cevirme]) {
    const { miras } = k;
    if (miras?.tur !== 'zincir' || k.statuId === null) continue;
    const aile = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    const kalan = await kalanSayilan(db, aile, d);
    const hali = kabuldenSonra(await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, miras), kabuller);
    const asan = enAzGeriPayi(mirasCekileni(hali), mirasCekileni(hali), mirastanCekilecek(hali, birikimliMiktar(kalan.saglam + kalan.hurda, 0n, miras.miktar, miras.bolen, miras.oran)));
    await acikEksiyiGeriAl(db, y, { malzemeId: k.malzemeId, havuz: k.statuId, hedef: k.hedefStatuId, aile }, asan);
  }
}
// Öteki partilerin elle verilen payından artan: parçasını bütünüyle stoktan almış, sayılacak parçası da kalmamış partinin payı kullanılmamıştır.
// Kararın eksiği önce ondandır.
async function kardeslerinArtani(
  db: Db, y: UretimYazimi, k: { malzemeId: number; statuId: number; hedefStatuId: number | null; miras: PlanMirasi }, opNo: number, miktari: (adet: bigint) => bigint,
): Promise<bigint> {
  const kardesler = (await otekiPartiler(db, y.uretimEmriId)).map((e) => e.emirId);
  if (kardesler.length === 0) return 0n;
  const hali = await emirlerinMirasi(db, kardesler, k.malzemeId, k.statuId, k.hedefStatuId, k.miras);
  const adet = async (op: number, hurdayla: boolean): Promise<bigint> => [...(await adimSayilanlari(db, kardesler, op)).values()].reduce((t, s) => t + s.saglam + (hurdayla ? s.hurda : 0n), 0n);
  const sayilan = await adet(opNo, true), gelecek = sifirdan(await adet(k.miras.opNo, false) - sayilan);
  const artan = mirasGirmeyeni(hali) - sifirdan(miktari(sayilan) - mirasCekileni(hali)) - miktari(gelecek);
  return artan > 5n ? artan : 0n;
}
export async function kararKabulleri(db: Db, y: UretimYazimi, plan: UretimAdimPlani, borclar: readonly KararBorcu[], d: MirasDuzeltmesi): Promise<KararKabulleri> {
  const birim = await birimi(db, y.uretimEmriId);
  const kendi = await kalanSayilan(db, birim, d);
  const c = plan.cevirme;
  const kalemler = [...plan.sarflar.map((s) => ({ ...s, cevirme: null })), ...(c === null ? [] : [{ ...c, statuId: c.kaynakStatuId, cevirme: c }])];
  const kullanilan = new Map<number, bigint>(), borc = new Map<number, bigint>();
  for (const { malzemeId, statuId, miras, cevirme } of kalemler) {
    if (miras?.tur !== 'zincir' || statuId === null) continue;
    const oteki = new Set(kalemler.filter((k) => k.malzemeId === malzemeId && k.statuId !== statuId).map((k) => k.statuId));
    // Kararların istediği, kalan sayımın üstüne birikimli bulunur: ayrı ayrı yukarı yuvarlanırsa binde bir fazla istenirdi.
    const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, miras.miktar, miras.bolen, miras.oran);
    let eksik = 0n, sayilan = kendi.saglam + kendi.hurda;
    for (const { sayim, saglam, hurda } of borclar) {
      if (sayim.isEmriId === null || birim.includes(sayim.uretimEmriId)) continue;
      const cikislar = [...(await sorgular.geriAlinmamisSarflar(db, sayim.uretimEmriId, malzemeId)).filter((h) => h.isEmriId === sayim.isEmriId),
        ...await sorgular.geriAlinmamisHurdaCikislari(db, sayim.uretimEmriId, sayim.isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI)];
      const cekilen = cikisToplami(cikislar.filter((h) => !oteki.has(h.statuId))) + (cevirme === null ? 0n : await netCevrilen(db, [sayim.uretimEmriId], cevirme));
      // Sayım başka sırada yuvarlanmışsa bir binde oynar; o fark eksik değildir.
      const acik = miktari(sayilan + saglam + hurda) - miktari(sayilan) - cekilen;
      if (acik > 1n) eksik += acik;
      sayilan += saglam + hurda;
    }
    const hedefStatuId = cevirme === null ? null : cevirme.hedefStatuId;
    if (eksik > 0n) eksik = sifirdan(eksik - await kardeslerinArtani(db, y, { malzemeId, statuId, hedefStatuId, miras }, await duzeltilenOp(db, d), miktari));
    const kabul = eksik <= 5n ? 0n : enAzi(eksik, sifirdan(mirasGirmeyeni(await mirasHali(db, y, malzemeId, statuId, hedefStatuId, miras))));
    kullanilan.set(statuId, kabul);
    borc.set(malzemeId, (borc.get(malzemeId) ?? 0n) + eksik - kabul);
  }
  return { kullanilan, borc };
}
// Yazımla verilen ham madde satırlarından sırayla alır; malzemenin satırı verilmemişse null, kaynak stokta aranır.
type SecilenGirdiler = Awaited<ReturnType<typeof uretimKaynaklariSec>>;
function verilenGirdiler(y: UretimYazimi): (malzemeId: number, statuId: number | null, istenen: bigint) => SecilenGirdiler | null {
  const kalanlar = new Map([...(y.girdiSatirlari ?? [])].map(([no, l]) => [no, l.map((x) => ({ ...x }))]));
  return (malzemeId, statuId, istenen) => {
    if (statuId !== null) return null;
    let kalan = istenen;
    return kalanlar.get(malzemeId)?.flatMap((x) => {
      const miktar = x.miktar < kalan ? x.miktar : kalan;
      kalan -= miktar;
      x.miktar -= miktar;
      return miktar <= 0n ? [] : [{ konumId: x.konumId, partiId: x.partiId, partiEmriId: null, donen: false, kaliteDurumu: x.kaliteDurumu, serbest: bindenMetin(miktar), miktar }];
    }) ?? null;
  };
}
const planSayilani = (plan: UretimAdimPlani): { akis: 'saglam'; sayilan: bigint } | null =>
  (plan.sayim === undefined ? null : { akis: 'saglam', sayilan: plan.sayim.onceki + plan.sayim.adet });
interface DusulenGirdi { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint; ortulu?: bigint }
const karsilayan = (t: TeslimsizGirdi | null): EksigiKarsilayan => {
  const topla = (sartli: boolean): bigint => (t?.duran ?? []).reduce((n, a) => ((a.kaliteDurumu === 'sartli') === sartli ? n + a.miktar : n), 0n);
  return { duran: topla(false), kardesten: topla(true) };
};
// Alınan satırlar ile varacakları (çevrildiği hâl, ürünün lotu) yazmadan önce tek kimlik sırasıyla kilitlenir. Karar da işin bütün hâllerini bu sırayla
// tutar (halleriKilitle); satırlar tek tek kilitlense, aynı parçayı işleyen iki işten birinin kararı ile ötekinin sayımı birbirini beklerdi.
interface Varis { malzemeId: number; statuId: number | null; partiId: number | null }
async function satirlariBirlikteKilitle(db: Db, konumId: number, hal: { malzemeId: number; statuId: number | null }, alinan: readonly Omit<DusulenGirdi, 'miktar'>[], varislar: readonly Varis[]): Promise<void> {
  await siraliKilitle(db, ...alinan.map((a) => ({ malzemeId: hal.malzemeId, statuId: hal.statuId, konumId: a.konumId, partiId: a.partiId, kaliteDurumu: a.kaliteDurumu })),
    ...varislar.flatMap((v) => KALITE_DURUMLARI.map((kaliteDurumu) => ({ ...v, konumId, kaliteDurumu }))));
}
// Artış: girdiler yalnız istasyondan emre sarf edilir, taşınan malzeme adımın statüsüne istasyonda çevrilir; çıktılı
// ve son adımda çıktı (son adımda emrin ürünü) emir partisiyle istasyona girer. Yetmeyen girdi varsa sayım yazılmaz (kart 3340).
// Döner: konuma giren son hareket (çıktı girişi ya da statü çevirme); yalnız sarf varsa null.
// z: 4235 doğrusal rotada elle verilen taşınanın havuzu (yalnız sayımda; yoksa eski mahsup).
export async function uretimAdiminiYaz(db: Db, y: UretimYazimi, plan: UretimAdimPlani, z: ElleZinciri | null = null): Promise<number | null> {
  let giren: number | null = null;
  let kalite: KaliteDurumu = y.kalite ?? 'serbest';
  const sarfPayi: SarfPayi = new Map();
  const tasinanPayi: SarfPayi = new Map();
  const cevirmePayi: SarfPayi = new Map();
  const pay = (m: SarfPayi, partiId: number | null, miktar: bigint) => { m.set(partiId, (m.get(partiId) ?? 0n) + miktar); };
  // 5563 (gölge): tutulan kalitede düşülen girdinin sarf hareketleri; ürün girişine dönüşüm satırıyla bağlanır.
  const tutulanCikislar: DonusenCikis[] = [], cevrilenler: DonusumGirisi[] = [];
  // 5563: önceki adımın kararını bekleyerek gelen parça kendi tutanını taşır; burada yalnız bu yazımın kendi kararı eklenir.
  const bekletir = async (hareketId: number, g: { kalite: KaliteDurumu; aciklama: string }): Promise<void> => {
    if (y.bekletenKarar !== undefined && kendiKararini(g)) await tutmaHareketiniYaz(db, { ...y.bekletenKarar, olay: 'tut', hareketId, kisiId: y.kisiId });
  };
  const tasinanKalemler = plan.sarflar.filter((s) => s.tasinan === true).map((s) => ({ malzemeId: s.malzemeId, statuId: s.statuId, miktar: s.miktar }));
  if (plan.cevirme?.tasinan === true) tasinanKalemler.push({ malzemeId: plan.cevirme.malzemeId, statuId: plan.cevirme.kaynakStatuId, miktar: plan.cevirme.miktar });
  await ustPayiniGecir(db, kolunAdimi(y), tasinanKalemler);
  const verilen = verilenGirdiler(y);
  const planinMahsubu = planMahsubu(db, y, plan, z, 'ileri');
  const mahsup: typeof planinMahsubu = async (x) => (x.statuId === null && y.girdiSatirlari?.has(x.malzemeId) === true ? 0n : planinMahsubu(x));
  // Teslim alınmadan sayılan önceki adım parçası (5401).
  const teslimsiz = (s: { malzemeId: number; statuId: number | null; miktar: bigint }, eksik: bigint, dusulen: { bekleyen: bigint; red: bigint }): Promise<TeslimsizGirdi | null> => teslimsizGirdi(db, {
    uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, hal: { malzemeId: s.malzemeId, statuId: s.statuId }, eksik, kalem: { adet: plan.sayim?.adet ?? s.miktar, miktar: s.miktar }, dusulen, tekGirdi: tasinanKalemler.length === 1,
  });
  // Eksiden çevrilen bekleyen parçanın önceki adımın kararını beklediği yalnız burada yazar: çıktığı yer serbesttir.
  const cevirmeNotu = (gelen: KaliteDurumu, eksiden = false): string =>
    `${y.aciklama}${y.kalite === 'karar_bekliyor' ? (gelen === 'red' ? KARARINI_BEKLER : '') : y.kalite === 'sartli' && gelen === 'red' ? SARTLI_KABUL_EDILDI : eksiden && gelen === 'karar_bekliyor' ? ONCEKI_KARARI_BEKLER : ''}`;
  // Önceki adımdan bekler ya da kırmızı gelen parçadan çıkan adet: ürüne ayrı girişle yazılır, aynı sayımın sağlamı serbest girer (5401).
  const kusur = { bekleyen: 0n, red: 0n, sartli: 0n, bekleyenSartli: 0n, ...y.ondenGelen };
  // 5487: işlerin kırmızı bıraktığı ham madde yalnız kendi parçasını kırmızı yapar; ötekilerin kalitesini düşürmez. Döner: bırakılandan kalan.
  const kaliteyeIsle = (a: DusulenGirdi, birakilan: bigint): bigint => {
    const kendi = a.kaliteDurumu === 'red' ? enAzi(a.miktar, birakilan) : 0n;
    if (kendi < a.miktar) kalite = enKotuKalite(kalite, a.kaliteDurumu);
    return birakilan - kendi;
  };
  const altParca = altParcaSayimi(db, y.uretimEmriId);
  // Reddedilmediği hâlde kırmızı ham maddeden sayılan adet.
  let kirmizidan = 0n;
  // Kişinin söylemediği sağlam lottan düşülen ham maddeler.
  const soylenen = soylenenPartiler(y.kart), soylenmeden: number[] = [];
  const hamdanAl = (malzemeId: number, alinan: readonly DusulenGirdi[]): void => {
    if (alinan.some((a) => kullanilabilirMi(a.kaliteDurumu) && !soylenen.okutulan.includes(a.partiId ?? 0) && !soylenen.baslatilan.includes(a.partiId ?? 0))) soylenmeden.push(malzemeId);
  };
  const urunMiktari = plan.giris?.miktar ?? plan.cevirme?.miktar ?? null;
  for (const s of plan.sarflar) {
    const istenen = s.miktar - await mahsup(s);
    if (istenen <= 0n) continue;
    const kusurlu = { karar_bekliyor: 0n, red: 0n, sartli: 0n };
    let birakilan = 0n, bekleyenSartlisi: bigint | null = null, isleri: number[] = [];
    const hedefPay = s.tasinan === true || plan.oncekiTasinanlar?.has(s.malzemeId) === true ? tasinanPayi : sarfPayi;
    let dusulen = 0n;
    const sarfEt = async (a: DusulenGirdi): Promise<void> => {
      if (plan.giris !== null && s.tasinan === true && a.kaliteDurumu === 'karar_bekliyor' && bekleyenSartlisi === null) {
        isleri = await sayaninIsleri(db, y.uretimEmriId);
        bekleyenSartlisi = await bekleyenSartli(db, s, isleri);
      }
      const sarfId = await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId: s.malzemeId, miktar: bindenMetin(a.miktar), kisiId: y.kisiId, partiId: a.partiId, partiSecimi: a.partiId === null ? null : 'en_eski',
        kaynakKonumId: a.konumId, kaynakStatuId: s.statuId, kaynakKaliteDurumu: a.kaliteDurumu, onayliEksi: false, cikisNedeni: 'uretime_sarf', uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null,
        aciklama: y.aciklama,
      }));
      await tuketimSoyu(db, y, a.partiId, a.miktar, sarfId);
      if (a.partiId === null && s.statuId !== null) y.lotsuzDusen?.add(s.malzemeId);
      await bakiyeDegistir(db, { malzemeId: s.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: s.statuId, kaliteDurumu: a.kaliteDurumu, fark: -a.miktar });
      await rezerveDegistir(db, { malzemeId: s.malzemeId, statuId: s.statuId, uretimEmriId: y.uretimEmriId, fark: -a.miktar });
      // Girdi ürünün yalnız kendi adedini tutulan yapıyorsa karşılığı o adettir; sayımın tabanını düşürüyorsa bütün giriş onundur (null).
      const kendiAdedi = (plan.giris !== null && s.tasinan === true && a.kaliteDurumu !== 'serbest') || (a.kaliteDurumu === 'red' && birakilan >= a.miktar);
      if (a.kaliteDurumu !== 'serbest') tutulanCikislar.push({ hareketId: sarfId, miktar: a.miktar, kalite: a.kaliteDurumu, urun: !kendiAdedi || urunMiktari === null ? null : kusurluAdet(a.miktar, { giris: urunMiktari, miktar: s.miktar, oran: s.oran }), ...(y.hesaptan != null && s.tasinan === true ? { hesaptan: true as const } : {}) });
      if (plan.giris !== null && s.tasinan === true && a.kaliteDurumu !== undefined && a.kaliteDurumu !== 'serbest') kusurlu[a.kaliteDurumu] += a.miktar;
      else birakilan = kaliteyeIsle(a, birakilan);
      pay(hedefPay, a.partiId, a.miktar);
      dusulen += a.miktar;
      if (s.statuId === null) await altParca.isle(s.malzemeId, a);
    };
    const urun = s.tasinan !== true || plan.giris === null ? null : { malzemeId: plan.giris.malzemeId ?? y.malzemeId, statuId: plan.giris.statuId ?? null };
    const secilen = verilen(s.malzemeId, s.statuId, istenen)
      ?? await uretimKaynaklariSec(db, y, s.malzemeId, s.statuId, istenen, s.tasinan === true, mirasKabulu(db, y, { ...s, hedefStatuId: null }), urun === null ? [] : [urun]);
    const ham = await kararliHammadde(db, y, plan, s, plan.giris?.miktar ?? s.miktar, secilen), alinacak = ham.satirlar;
    birakilan = ham.birakilan;
    if (s.tasinan === true || alinacak.length > 1) {
      const urunu = urun === null ? [] : await sorgular.istasyondakiEmirBakiyeleri(db, y.konumId, urun.malzemeId, y.uretimEmriId);
      await satirlariBirlikteKilitle(db, y.konumId, s, alinacak, urunu.map(({ partiId, statuId }) => ({ malzemeId: urun!.malzemeId, statuId, partiId })));
    }
    for (const a of alinacak) {
      await kilitliYeter(db, { malzemeId: s.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: s.statuId, kaliteDurumu: a.kaliteDurumu }, gorunenMiktar(a));
      await kilitliPayYeter(db, y, s.malzemeId, s.statuId, a);
      await sarfEt(a);
    }
    if (s.statuId === null && s.tasinan !== true) hamdanAl(s.malzemeId, alinacak);
    // Kart 3340: istasyonda yetmeyen hammadde ya da önceki adımın parçası eksiye düşülmez; sayım yazılmaz. Elle girişte Uyarıyla
    // geç'te statüsüz hammadde eksiye düşer (4275 D2c).
    if (dusulen < istenen) {
      const gercek = await yuvarlamaDisi(db, y, { ...s, hedefStatuId: null }, istenen - dusulen, planSayilani(plan));
      const bulunmayan = gercek - await mirastaKabulEdilen(db, y, { ...s, hedefStatuId: null }, gercek, dusulen);
      const eksik = bulunmayan - await elledenGelecek(db, y, s, bulunmayan, dusulen);
      if (eksik > 0n) {
        const t = s.tasinan === true ? await teslimsiz(s, eksik, { bekleyen: kusurlu.karar_bekliyor, red: kusurlu.red }) : null;
        if (!(await eksikGirdiyiGec(db, y, s.malzemeId, s.statuId, eksik, s.statuId === null, 'sayim', karsilayan(t)))) await eksikGirdiReddi(db, y, s.malzemeId, s.statuId, eksik, s.statuId === null);
        for (const a of t?.duran ?? []) await sarfEt(a);
        const alt = t === null ? await teslimsizAltParca(db, { ...s, uretimEmriId: y.uretimEmriId, konumId: y.konumId }, eksik) : null;
        altParca.eksiden(alt ?? []);
        for (const x of t?.eksi ?? alt ?? [{ kalite: 'serbest' as const, miktar: eksik }]) {
          await eksiyeDus(db, y, s.malzemeId, s.statuId, x.miktar, 'uretime_sarf', alt === null ? '' : x.kalite === 'karar_bekliyor' ? MALZEMENIN_KARARINI_BEKLER : x.kalite === 'red' ? MALZEMESI_REDDEDILMIS : '');
          pay(hedefPay, null, x.miktar);
          if (x.kalite === 'serbest') continue;
          // Alt parçanın reddi yalnız kendi ürününü kırmızı yapar; beklemesi ve şartı, istasyondaki bekleyen malzeme gibi sayımın bütününündür.
          if (plan.giris === null || (alt !== null && x.kalite !== 'red')) kalite = enKotuKalite(kalite, x.kalite);
          else kusurlu[x.kalite] += x.miktar;
        }
      }
    }
    if (plan.giris !== null) {
      const kalem = { giris: plan.giris.miktar, miktar: s.miktar, oran: s.oran };
      kusur.bekleyen += kusurluAdet(kusurlu.karar_bekliyor, kalem);
      kusur.red += kusurluAdet(kusurlu.red, kalem);
      kusur.sartli += kusurluAdet(kusurlu.sartli, kalem);
      if (bekleyenSartlisi !== null && bekleyenSartlisi > 0n) kusur.bekleyenSartli += kusurluAdet(bekleyenSartlisi - await bekleyenSartli(db, s, isleri), kalem);
      kirmizidan += kusurluAdet(ham.saglama, kalem);
    }
  }
  const tam = plan.cevirme;
  const c = tam === null ? null : { ...tam, miktar: tam.miktar - await mahsup({ malzemeId: tam.malzemeId, statuId: tam.kaynakStatuId, miktar: tam.miktar, tasinan: true }) };
  if (tam !== null && c !== null && c.miktar > 0n) {
    let cevrilen = 0n;
    const dusulen = { bekleyen: 0n, red: 0n };
    // Kalite döngüde birikir: şartlı satır önce çevrilirse arkasındaki serbest parça da şartlı olur. taban: bekleyen, kırmızı ve önceki operasyonda şartlı
    // kabul edilmiş satırlar sayılmadan; o şart yalnız kendi parçasınındır (5533).
    let taban = kalite;
    const cevir = async (a: DusulenGirdi, girenKalite: KaliteDurumu, ondeki: OndekiKarar | null = null): Promise<void> => {
      const hedefKalite = enKotuKalite(enKotuKalite(girenKalite, a.kaliteDurumu), ondeki ?? 'serbest'), aciklama = cevirmeNotu(ondeki ?? a.kaliteDurumu, ondeki !== null);
      giren = await statuTasi(db, y.kisiId, {
        malzemeId: c.malzemeId, partiId: a.partiId, kaynakKonumId: a.konumId, hedefKonumId: y.konumId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId,
        kaynakKalite: a.kaliteDurumu, hedefKalite, miktar: a.miktar, uretimEmriId: y.uretimEmriId, aciklama,
        ...(a.ortulu === undefined ? {} : { eksiden: false }),
      });
      await bekletir(giren, { kalite: hedefKalite, aciklama });
      cevrilenler.push({ hareketId: giren, miktar: a.miktar, kalite: hedefKalite });
      if (a.partiId === null && c.kaynakStatuId !== null) y.lotsuzDusen?.add(c.malzemeId);
      pay(cevirmePayi, a.partiId, a.miktar);
      cevrilen += a.miktar;
      if (c.kaynakStatuId === null) await altParca.isle(c.malzemeId, a);
      if (a.kaliteDurumu === 'karar_bekliyor') dusulen.bekleyen += a.miktar;
      else if (a.kaliteDurumu === 'red') dusulen.red += a.miktar;
      else if (c.tasinan !== true) taban = enKotuKalite(taban, a.kaliteDurumu);
    };
    const secilen = verilen(c.malzemeId, c.kaynakStatuId, c.miktar) ?? await uretimKaynaklariSec(
      db, y, c.malzemeId, c.kaynakStatuId, c.miktar, c.tasinan === true, mirasKabulu(db, y, { ...c, statuId: c.kaynakStatuId }), c.tasinan === true ? [{ malzemeId: c.malzemeId, statuId: c.hedefStatuId }] : [],
    );
    const sayilan = plan.sayim?.adet ?? tam.miktar, ham = await kararliHammadde(db, y, plan, tam, sayilan, secilen), { satirlar, ayir } = ham;
    let birakilan = ham.birakilan;
    kirmizidan += kusurluAdet(ham.saglama, { giris: sayilan, miktar: tam.miktar });
    await satirlariBirlikteKilitle(db, y.konumId, { malzemeId: c.malzemeId, statuId: c.kaynakStatuId }, satirlar, satirlar.map((a) => ({ malzemeId: c.malzemeId, statuId: c.hedefStatuId, partiId: a.partiId })));
    for (const a of satirlar.sort((x, z) => kaliteSirasi(x.kaliteDurumu, z.kaliteDurumu))) {
      await kilitliYeter(db, { malzemeId: c.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: c.kaynakStatuId, kaliteDurumu: a.kaliteDurumu }, gorunenMiktar(a));
      await kilitliPayYeter(db, y, c.malzemeId, c.kaynakStatuId, a);
      const partiId = a.partiId === null || c.kaynakStatuId !== null || a.kaliteDurumu !== 'serbest' || a.ortulu !== undefined ? a.partiId
        : await altParcayiLotaGecir(db, y.kisiId, { uretimEmriId: y.uretimEmriId, lotId: y.kart?.id ?? null, malzemeId: c.malzemeId, konumId: a.konumId, partiId: a.partiId, miktar: a.miktar });
      for (const { karar, ...p } of ayir(a)) await cevir({ ...p, partiId }, kalite, karar);
      birakilan = kaliteyeIsle(a, birakilan);
    }
    if (c.kaynakStatuId === null && c.tasinan !== true) hamdanAl(c.malzemeId, satirlar);
    // Kart 3340: istasyonda yetmeyen parça eksiden çevrilmez; sayım yazılmaz. Elle girişte Uyarıyla geç'te (4275 D2c) ve terminalde
    // Uyarır'da (4390) hammadde ya da önceki adımın parçası, bütün adaylar (öncülün istasyonu dahil) düşüldükten sonra kalan kadar,
    // istasyonda kendi statüsünde partisiz eksiden çevrilir.
    const gercek = await yuvarlamaDisi(db, y, { ...c, statuId: c.kaynakStatuId }, c.miktar - cevrilen, planSayilani(plan));
    const bulunmayan = gercek - await mirastaKabulEdilen(db, y, { ...c, statuId: c.kaynakStatuId }, gercek, cevrilen);
    const eksik = bulunmayan - await elledenGelecek(db, y, { ...c, statuId: c.kaynakStatuId }, bulunmayan, cevrilen);
    if (eksik > 0n) {
      const t = c.tasinan === true ? await teslimsiz({ ...c, statuId: c.kaynakStatuId }, eksik, dusulen) : null;
      if (!(await eksikGirdiyiGec(db, y, c.malzemeId, c.kaynakStatuId, eksik, c.tasinan !== true, 'sayim', karsilayan(t)))) await eksikGirdiReddi(db, y, c.malzemeId, c.kaynakStatuId, eksik, c.tasinan !== true);
      for (const a of t?.duran ?? []) await cevir(a, taban);
      // Yerinde bulunamayan ham madde, yanındakilerin beklediği ya da reddedildiği kararı taşır; yanındaki şartlının şartını taşımaz. Sayılmadan ilerletilen
      // parça taşımaz: yalnız reddedilen kırmızıdır (5668), sonradan gelen ret sayılınca ona işlenir.
      // Alt parçanınki, alt işte duran parçadan bilinir (5830).
      const alt = t === null ? await teslimsizAltParca(db, { uretimEmriId: y.uretimEmriId, konumId: y.konumId, malzemeId: c.malzemeId, statuId: c.kaynakStatuId }, eksik) : null;
      altParca.eksiden(alt ?? []);
      const eksigin = alt === null && c.tasinan !== true && dusulen.bekleyen + dusulen.red > 0n ? kalite : taban;
      const eksiler: readonly { kalite: KaliteDurumu; miktar: bigint; karar?: OndekiKarar | null; altta?: KaliteDurumu }[] = t?.eksi
        ?? (alt ?? [{ kalite: 'serbest' as const, miktar: eksik }]).flatMap((p) => ayir({ miktar: p.miktar }).map((x) => ({ ...x, altta: p.kalite, kalite: enKotuKalite(enKotuKalite(eksigin, p.kalite), x.karar ?? 'serbest') })));
      for (const x of eksiler) {
        const hedefKalite = enKotuKalite(eksigin, x.kalite);
        const aciklama = x.altta === 'sartli' && y.kalite === 'karar_bekliyor' ? `${y.aciklama}${SARTLI_GELDI}` : x.altta === 'karar_bekliyor' ? `${y.aciklama}${MALZEMENIN_KARARINI_BEKLER}` : x.altta === 'red' && y.kalite === 'serbest' ? `${y.aciklama}${MALZEMESI_REDDEDILMIS}` : t === null && x.karar == null && x.altta !== 'red' ? y.aciklama : cevirmeNotu(x.karar ?? x.kalite, true);
        giren = await statuTasi(db, y.kisiId, {
          malzemeId: c.malzemeId, partiId: null, kaynakKonumId: y.konumId, hedefKonumId: y.konumId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId,
          kaynakKalite: 'serbest', hedefKalite, miktar: x.miktar, aciklama, uretimEmriId: y.uretimEmriId, eksiden: true,
        });
        await bekletir(giren, { kalite: hedefKalite, aciklama });
        cevrilenler.push({ hareketId: giren, miktar: x.miktar, kalite: hedefKalite });
        pay(cevirmePayi, null, x.miktar);
        if (x.kalite !== 'serbest' && t !== null) dusulen[x.kalite === 'red' ? 'red' : 'bekleyen'] += x.miktar;
      }
    }
    if (tam.tasinan === true) for (const h of ['bekleyen', 'red'] as const) kusur[h] = kusurluAdet(dusulen[h], { giris: plan.sayim?.adet ?? tam.miktar, miktar: tam.miktar });
  }
  if (y.hesaptan != null) Object.assign(kusur, y.hesaptan);
  // Ara operasyonda parça girişle değil çevirmeyle ilerler: tutulan yan malzeme çevrilene bağlanır (5563).
  if (plan.giris === null) await sayimDonusumleriniYaz(db, tutulanCikislar, cevrilenler);
  if (plan.giris !== null) {
    const malzemeId = plan.giris.malzemeId ?? y.malzemeId;
    // Parça taşınan malzemenin kartıyla ilerler (4706): çok harcanan yan malzeme (vida, burç) parçayı kendi kartına çekmez.
    const hedef = await girisKarti(db, y, [cevirmePayi, tasinanPayi].find((m) => m.size > 0) ?? sarfPayi);
    if (hedef.not !== null && await operatorUyarisiAcik(db, 'parca-baska-kart')) y.uyarilar?.add(`Parça ${hedef.not.charAt(0).toLocaleUpperCase('tr')}${hedef.not.slice(1)} kartına girdi; yeni kartı ve malzemeyi teslim alın.`);
    const partiId = await uretimPartisi(db, { malzemeId, uretimEmriId: y.uretimEmriId, refakatPartisiId: hedef.id, kisiId: y.kisiId });
    const statuId = plan.giris.statuId ?? null;
    const aciklama = hedef.not === null ? y.aciklama : `${y.aciklama} · ${hedef.not}`, girisler = urunGirisleri(plan.giris.miktar, { sayim: y.kalite ?? 'serbest', taban: kalite, bekleyen: kusur.bekleyen, red: kusur.red + kirmizidan, sartli: kusur.sartli, bekleyenSartli: kusur.bekleyenSartli });
    const yazilanGirisler: DonusumGirisi[] = [];
    for (const g of girisler) {
      const id = await sorgular.hareketYaz(db, hareket({
        tur: 'giris', malzemeId, miktar: bindenMetin(g.miktar), kisiId: y.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: y.konumId, hedefStatuId: statuId,
        hedefKaliteDurumu: g.kalite, girisKaynagi: 'uretim', uretimEmriId: y.uretimEmriId, aciklama: `${aciklama.slice(0, 200 - g.ek.length)}${g.ek}`,
      }));
      giren = g === girisler[0] ? id : giren;
      yazilanGirisler.push({ hareketId: id, miktar: g.miktar, kalite: g.kalite });
      await bekletir(id, { kalite: g.kalite, aciklama: g.ek });
      // Kırmızısını sayım geçmişinden bilen ürünün düşülen satırı serbest ya da eksiyse tutanı oradan gelmez.
      const tutanli = tutulanCikislar.reduce((t, c) => t + (c.kalite === 'red' ? c.urun ?? g.miktar : 0n), 0n);
      const reddeden = g.kalite === 'red' && g.ek !== KARARINI_BEKLER && tutanli < g.miktar ? await y.reddeden?.() ?? null : null;
      if (reddeden !== null) await tutmaHareketiniYaz(db, { ...reddeden, olay: 'tut', hareketId: id, kisiId: y.kisiId });
      await bakiyeDegistir(db, { malzemeId, konumId: y.konumId, partiId, statuId, kaliteDurumu: g.kalite, fark: g.miktar });
    }
    await sayimDonusumleriniYaz(db, tutulanCikislar, yazilanGirisler);
    y.girisler?.push(...girisler);
    // Statüye giren ürün ve ara adımın çıktı kartı (3320 a), statüye çevrilen parça gibi emre ayrılır: sonraki adım onu kendi rezervesinden
    // alır, ara parça başka emre ya da sevke gitmez.
    if (araGiris(plan.giris)) await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: plan.giris.miktar });
  }
  if (y.uyarilar !== undefined) {
    const uyarilar = await oncekiKararUyarilari(db, plan.giris?.miktar ?? plan.sayim?.adet ?? 0n, kusur, kirmizidan);
    const lottan = await uygunsuzMalzemeUyarilari(db, { uretimEmriId: y.uretimEmriId, konumId: y.konumId, malzemeler: soylenmeden, parcaninMalzemesi: parcaninHammaddesi(plan)?.malzemeId ?? null });
    for (const u of [...await altParca.uyarilar(), ...uyarilar, ...lottan]) y.uyarilar.add(u);
  }
  return giren;
}

// Ara adımın girişi: statüye giren parça ya da ara adımın çıktı kartı. Son adımda giriş emrin ürünüdür (malzemeId null), ayrılmaz.
const araGiris = (g: NonNullable<UretimAdimPlani['giris']>): boolean => (g.statuId ?? null) !== null || g.malzemeId !== null;

// 4620 D7b (KURGU 19; Risk D7b koşul 1-4): sarf edilen parti başka bir üretim lotunun (alt parça, YM) ise o lot sayımın lotuna
// (montaj lotu) tüketimle bağlanır; bağ sarf hareketiyle aynı işlemde yazılır, satır başına tek hareket. Lotun kendi partisi, lotsuz
// parti ve lotsuz sayım bağ yazmaz. Kartsız sayımın lotu D7a'nın seçtiğidir (en eski + iz dahil).
async function tuketimSoyu(db: Db, y: UretimYazimi, partiId: number | null, miktar: bigint, sarfId: number): Promise<void> {
  if (partiId === null || y.kart?.id == null) return;
  const altId = y.kart.id;
  const ustId = (await sorgular.partiLotlari(db, [partiId])).get(partiId);
  if (ustId === undefined || ustId === altId) return;
  if ((await sorgular.refakatPartisiBul(db, altId))?.uretimLotNo == null) return;
  await sorgular.tuketimSoyuYaz(db, { ustId, altId, miktar: bindenMetin(miktar), kisiId: y.kisiId, hareketId: sarfId });
}

type Cevirme = { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null };
export async function netCevrilen(db: Db, emirler: readonly number[], c: Cevirme): Promise<bigint> {
  let net = 0n;
  for (const uretimEmriId of emirler) {
    for (const x of await sorgular.emrinNetCevirmeleri(db, { uretimEmriId, malzemeId: c.malzemeId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId })) net += binde(x.miktar);
  }
  return net;
}
// 5152: üst emirden gelen parçanın stokta bulunmayan kadarı sağlam sayımda düşülmemiştir (mirastaKabulEdilen). Geri alınan hurdanın parçası
// onundur: girdisi tamamlanır, ürün girişine dokunulmaz. donen: geri alınan hurdanın kart başına istediği.
export async function saglamiTamamla(db: Db, y: UretimYazimi, plan: UretimAdimPlani, d: MirasDuzeltmesi, donen: ReadonlyMap<number, bigint>): Promise<void> {
  const eksigi = async (k: MirasKalemi, emirler: readonly number[], cekilen: bigint): Promise<bigint> => {
    const { gereken, fazla } = await mirasHesabi(db, y, k, emirler, d);
    const gelen = donen.get(k.malzemeId) ?? 0n;
    return mirasGeriPayi(gelen < fazla ? gelen : fazla, gereken, cekilen);
  };
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const s of plan.sarflar) {
    if (s.miras === undefined) continue;
    const cekilen = cikisToplami((await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId));
    const miktar = await eksigi({ ...s, hedefStatuId: null }, [y.uretimEmriId], cekilen);
    if (miktar > 0n) sarflar.push({ ...s, miktar });
  }
  const c = plan.cevirme;
  const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
  const cevrilecek = c?.miras === undefined ? 0n
    : await eksigi({ ...c, statuId: c.kaynakStatuId }, emirler, await netCevrilen(db, emirler, c));
  if (sarflar.length > 0 || cevrilecek > 0n) await uretimAdiminiYaz(db, y, { sarflar, cevirme: cevrilecek > 0n ? { ...c!, miktar: cevrilecek } : null, giris: null });
}

// 5345: azaltmanın kalite tavanı bir kez okunur; aynı azaltmanın ikinci geri çevirmesi (elle verilenin boşa çıkardığı) kalanını kullanır.
async function kaliteTavani(
  db: Db, y: UretimYazimi, c: Cevirme, duran: readonly GirdiKaynagi[], kollar: readonly number[], okunan: readonly KaliteTavani[] | null,
): Promise<((kalite: KaliteDurumu, istenen: bigint) => bigint) | undefined> {
  if (y.azalma === undefined) return undefined;
  if (y.azalma.tavan === undefined) {
    const { azalis } = y.azalma;
    const pay = duran.reduce((t, k) => t + sifirdan(binde(k.serbest)), 0n);
    const tavanlar = okunan ?? (await azalisKalitesi(db, y, { malzemeId: c.malzemeId, statuId: c.hedefStatuId }, { emirler: [y.uretimEmriId, ...kollar], duran, pay, cevrilen: [], istenen: azalis.istenen, azalis }))?.tavanlar ?? [];
    y.azalma.tavan = kaliteTavanlariyla(tavanlar);
  }
  return y.azalma.tavan;
}
// Adımın hâlindeki parçayı geldiği hâle çevirir; istasyonda duran kadar. azalis verilirse yola çıkmış parça denetlenir (4883). Döner: çevrilen.
async function cevirmeyiGeriAl(db: Db, y: UretimYazimi, c: Cevirme & { miktar: bigint }, azalis: AzalisIstegi | null): Promise<bigint> {
  const q = y.kalite ?? 'serbest';
  const kollar = await emrinBirlesmisKollari(db, y.uretimEmriId);
  const duran = async (): Promise<GirdiKaynagi[]> => (await uretimGirdiKaynaklari(db, c.malzemeId, c.hedefStatuId, y.konumId, y.uretimEmriId, false, true, kollar)).filter((k) => k.konumId === y.konumId);
  // 4883: gönderim ile geri alma aynı satırları kilitler; miktar kilitten sonra okunur. Kaynak statünün partisiz satırı (emrinAcikEksiPayi) da
  // aynı sırada kilitlenir: sonra tek başına kilitlense satırları kimlik sırasıyla alan başka işlemle kilitlenme olurdu.
  await sorgular.bakiyeleriKilitle(db, [
    ...(await duran()).flatMap((k) => [c.hedefStatuId, c.kaynakStatuId].map((statuId) => ({ malzemeId: c.malzemeId, konumId: y.konumId, partiId: k.partiId, statuId, kaliteDurumu: k.kaliteDurumu }))),
    { malzemeId: c.malzemeId, konumId: y.konumId, partiId: null, statuId: c.kaynakStatuId, kaliteDurumu: 'serbest' },
  ]);
  const satirlar = await duran();
  const kendi = azalis === null ? null : await ayrilanParcaDenetimi(db, y, { ...c, miktar: azalis.istenen }, azalis, satirlar, kollar);
  const tavan = await kaliteTavani(db, y, c, satirlar, kollar, kendi?.tavanlar ?? null);
  const eksiPayi = await emrinAcikEksiPayi(db, y, c);
  const istasyonda = geriAlmaAdaylari(kendi === null ? satirlar : [...satirlar].sort((a, b) => Number(kendi.partiler.has(b.partiId)) - Number(kendi.partiler.has(a.partiId))), y.kart).sort((a, b) => Number(b.kaliteDurumu === q) - Number(a.kaliteDurumu === q));
  let eksiKalan = eksiPayi;
  const sinirlar = kendi === null ? [] : await geriCevirmePaylari(db, { malzemeId: c.malzemeId, konumId: y.konumId, statuId: c.hedefStatuId }, y.uretimEmriId, istasyonda);
  // Okutulan kartın lotundaki kendi parçası, sayımın kalitesindeki başka lottan öndedir.
  const kartinki = (k: GirdiKaynagi): number => Number((y.kart?.once ?? y.kart?.partiler ?? []).includes(k.partiId ?? 0));
  const paylar = { sira: [...istasyonda].sort((a, b) => kartinki(b) - kartinki(a)), sinirlar };
  const donenler = eksiOnceGeriCevir(istasyonda, kendi !== null && kendi.pay < c.miktar ? kendi.pay : c.miktar, eksiPayi, paylar, tavan);
  if (y.kart?.yalniz === true && donenler.reduce((t, a) => t + a.miktar, 0n) < c.miktar) throw cakisma(LOT_PARCASI_YERINDE_DEGIL);
  for (const a of donenler) y.azaltmaDonusu?.alindi(a.kaliteDurumu, a.miktar);
  const kusurlu = donenler.some((a) => a.kaliteDurumu === 'karar_bekliyor' || a.kaliteDurumu === 'red');
  const donenHali = kusurlu ? y.donenHali?.({ malzemeId: c.malzemeId, statuId: c.kaynakStatuId }) ?? null : null, fazla = kusurlu ? y.azaltmaDonusu?.fazla() ?? null : null;
  const cevrilecek = donenler.reduce((t, a) => t + a.miktar, 0n), bekleyenler = donenHali === null ? null : beklerDonenler(cevrilecek, donenHali), kirmizilar = donenHali === null ? null : kirmiziDonenler(cevrilecek, donenHali);
  for (const a of donenler) {
    const eksiden = a.partiId === null ? enAzi(a.miktar, eksiKalan) : 0n;
    eksiKalan -= eksiden;
    // 1214 O-1: parça ileri çevrilmeden önceki kalitesine döner; lotsuz eksiden çevrilen serbest eksiyi kapatır.
    const cevirmeler = await sorgular.emrinStatuCevirmeleri(db, {
      uretimEmriId: y.uretimEmriId, malzemeId: c.malzemeId, konumId: y.konumId, partiId: a.partiId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId, hedefKalite: a.kaliteDurumu,
    });
    const yazilan = geriCevirmeKaliteleri(cevirmeler.map((h) => ({ ...h, miktar: binde(h.miktar) })), a.miktar, a.kaliteDurumu);
    // 5401: teslim alınmadan ya da ara adımı atlanarak sayılmış parça yerinde de bekler ya da kırmızı görünür. Dönen onu ikinci kez göstermez, açık
    // eksiyi serbest kapatır.
    const h = a.kaliteDurumu === 'red' ? 'red' : a.kaliteDurumu === 'karar_bekliyor' ? 'bekleyen' : null;
    const kapatan = h === null || fazla === null ? 0n : enAzi(eksiden, fazla[h]);
    if (h !== null && fazla !== null) fazla[h] -= kapatan;
    // Adımda bekleyen parça bu adımın kararını da öncekininkini de bekliyor olabilir; önceki adıma hangisinin bekler döneceğini hesap söyler.
    const ayrilan = y.olcumleAyrilan === true && h === 'bekleyen';
    const kalan = serbestiAyir(yazilan, kapatan), kaliteler: DonenKalite[] = [{ kalite: 'serbest', miktar: kapatan }, ...(ayrilan ? [{ kalite: 'serbest' as const, miktar: a.miktar - kapatan }] : h === 'bekleyen' && bekleyenler !== null ? bekleyenler(kalan) : h === 'red' && kirmizilar !== null ? kirmizilar(kalan) : kalan)];
    for (const k of kaliteler.filter((x) => x.miktar > 0n)) {
      const yazilanKalite = k.onaylanan === true ? 'karar_bekliyor' : k.kalite, onceki = { malzemeId: c.malzemeId, statuId: c.kaynakStatuId };
      // 5622: kararını bu adımda bekleyen şartlı parça, önceki adımın kararı verildiği için serbest değil şartlı döner.
      const isleri = yazilanKalite !== k.kalite && k.kalite === 'serbest' ? [y.uretimEmriId, ...kollar] : null, bekleyen = isleri === null ? 0n : await bekleyenSartli(db, onceki, isleri);
      const hareketId = await statuTasi(db, y.kisiId, {
        malzemeId: c.malzemeId, partiId: a.partiId, kaynakKonumId: y.konumId, hedefKonumId: y.konumId, kaynakStatuId: c.hedefStatuId, hedefStatuId: c.kaynakStatuId,
        kaynakKalite: a.kaliteDurumu, hedefKalite: yazilanKalite, miktar: k.miktar, aciklama: ayrilan ? `${y.aciklama.slice(0, 200 - AYRILAN_DONDU.length)}${AYRILAN_DONDU}` : y.aciklama, uretimEmriId: y.uretimEmriId,
      });
      if (a.kaliteDurumu !== 'serbest') await tutmaHareketiniYaz(db, { ...(y.bekletenKarar ?? ilkParcaKaydi(y.uretimEmriId, y.isEmriId ?? null)), olay: 'vazgec', hareketId, kisiId: y.kisiId });
      if (yazilanKalite === k.kalite) continue;
      const sartli = isleri === null ? 0n : enAzi(k.miktar, sifirdan(await bekleyenSartli(db, onceki, isleri) - bekleyen));
      for (const [hedef, miktar] of [['sartli', sartli], [k.kalite, k.miktar - sartli]] as const) {
        if (miktar > 0n) await donenKarariniYaz(db, y, { ...onceki, partiId: a.partiId, konumId: y.konumId, kaynak: yazilanKalite, hedef, miktar });
      }
    }
    // 4492: eksiyi kapatan pay serbeste stok getirmez; ileri çevirmede de serbest ayrılan eksiden artmamıştı. Statülüde rezerveDegistir
    // eksiyi zaten kırpar.
    if (eksiden > 0n && c.kaynakStatuId === null) await rezerveDegistir(db, { malzemeId: c.malzemeId, statuId: null, uretimEmriId: y.uretimEmriId, fark: -eksiden });
  }
  return donenler.reduce((t, a) => t + a.miktar, 0n);
}
// İşe katılmamış kolların kararlarının (hurda, bekleyen rework) adımda istediği ve gerçek stoktan çektiği. Karar bekleyenin payı da istenir:
// kararı gelince elle verilenden düşer, dönen parçayı almaz.
async function kararlarinPayi(db: Db, y: UretimYazimi, { bekleyen, borclar }: KararBorclari, s: { malzemeId: number; statuId: number; miktar: bigint }, adet: bigint): Promise<{ cikan: bigint; cekilen: bigint }> {
  const birim = await birimi(db, y.uretimEmriId);
  let cikan = kalanSarfi(s.miktar, { onceki: bekleyen, adet }), cekilen = 0n;
  for (const { sayim, saglam, hurda } of borclar) {
    if (sayim.isEmriId === null || birim.includes(sayim.uretimEmriId)) continue;
    cikan += kalanSarfi(s.miktar, { onceki: saglam + hurda, adet });
    const cikislar = [...(await sorgular.geriAlinmamisSarflar(db, sayim.uretimEmriId, s.malzemeId)).filter((h) => h.isEmriId === sayim.isEmriId),
      ...await sorgular.geriAlinmamisHurdaCikislari(db, sayim.uretimEmriId, sayim.isEmriId, s.malzemeId, sorgular.HURDA_ACIKLAMASI)];
    cekilen += cikisToplami(cikislar.filter((h) => h.statuId === s.statuId));
  }
  return { cikan, cekilen };
}
// Azalış artışın tersidir: önce ürün girişi geri alınır (teslim edilen kilitlidir), sonra statü geri çevrilir (istasyonda kalan kadar),
// en son sarflar en yenisinden geri alınır.
// 4235: havuz hesabı olan taşınanda yalnız mahsup edilmemiş pay geri verilir (havuzGeriPayi); mahsup edilen pay için hareket yazılmamıştır.
// 5533: hesap önceki adıma karar beklemeyen parça döndüğünü söylüyor, ama öyle çıkmış sağlam o kadar yok: eksiği şartlı çıkmış parçadır. Ürünün adediyle döner.
async function sartliDonmekZorunda(db: Db, y: UretimYazimi, sarflar: UretimAdimPlani['sarflar'], giris: bigint): Promise<bigint> {
  let enCok = 0n;
  for (const s of sarflar) {
    const hal = s.tasinan === true ? y.donenHali?.({ malzemeId: s.malzemeId, statuId: s.statuId }) ?? null : null;
    if (hal === null || hal.gec.serbest) continue;
    const cikislar = (await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId && h.isEmriId === y.isEmriId);
    const cikan = (kalite: KaliteDurumu): bigint => cikisToplami(cikislar.filter((h) => h.kaliteDurumu === kalite));
    const eksik = donenMiktari(s.miktar, hal).serbest - cikan('serbest'), donen = enAzi(eksik > 0n ? eksik : 0n, cikan('sartli'));
    const adet = kusurluAdet(donen, { giris, miktar: s.miktar, oran: s.oran });
    if (adet > enCok) enCok = adet;
  }
  return enCok;
}
// Döner: girdilerin kart başına geri gelen miktarı.
export async function uretimAdiminiGeriAl(db: Db, yazim: UretimYazimi, plan: UretimAdimPlani, z: ElleZinciri | null = null, azalis: Azalis | null = null, kararlar: KararBorclari = { adet: 0n, bekleyen: 0n, borclar: [] }, kabuller: KararKabulleri = kararsiz): Promise<Map<number, bigint>> {
  const gelenler = new Map<number, bigint>();
  const y: UretimYazimi = { ...yazim, ...(yazim.azaltmaDonusu === undefined ? {} : { donenHali: yazim.azaltmaDonusu.hali }), ...(azalis === null || plan.cevirme === null ? {} : { azalma: { azalis: { ...azalis, istenen: plan.cevirme.miktar } } }) };
  if (plan.giris !== null) {
    const malzemeId = plan.giris.malzemeId ?? y.malzemeId;
    const statuId = plan.giris.statuId ?? null;
    const { satirlar, kalite } = await azalanGirisSatirlari(db, y, { malzemeId, statuId }, [y.uretimEmriId], azalis === null ? null : { ...azalis, istenen: plan.giris.miktar });
    const p = sayimAzalisPlani(plan.giris.miktar, statuId, geriAlmaAdaylari(satirlar, y.kart), [], y.kalite, kalite?.tavanlar);
    if (p === null) {
      if (kalite?.engel != null) throw dogrulama(ayrilanEngeli(plan.sayim?.opNo ?? null, kalite.engel), 'saglamAdet');
      if (y.kart?.yalniz === true) throw cakisma(LOT_PARCASI_YERINDE_DEGIL);
      const edilen = binde(await sorgular.konumdanTeslimEdilen(db, y.konumId, y.uretimEmriId));
      throw dogrulama(`${edilen > 0n ? `${bindenMetin(edilen)} adet teslim edildi` : 'Sayılan parçanın bir bölümü bu istasyondan ayrıldı'}; sayı bunun altına düşürülemez.`, 'saglamAdet');
    }
    for (const x of p.geriAlinacaklar) y.azaltmaDonusu?.alindi(x.kaliteDurumu, x.miktar);
    // Önceki adımda bekleyecek parça dönmüyorsa dönen sağlamdır; karar bekleyen ürünün şartlı gelmişi üründe kalır.
    const sartliSonda = p.geriAlinacaklar.some((x) => x.kaliteDurumu === 'karar_bekliyor')
      && plan.sarflar.every((s) => s.tasinan !== true || (y.donenHali?.({ malzemeId: s.malzemeId, statuId: s.statuId })?.bekleyen ?? 0) === 0);
    let sartliDonmeli = p.geriAlinacaklar.some((x) => x.kaliteDurumu === 'karar_bekliyor') ? await sartliDonmekZorunda(db, y, plan.sarflar, plan.giris.miktar) : 0n;
    for (const x of p.geriAlinacaklar) {
      const sartlisi = x.kaliteDurumu === 'karar_bekliyor' ? enAzi(sartliDonmeli, x.miktar) : 0n, g = { malzemeId, konumId: y.konumId, uretimEmriId: y.uretimEmriId, ...x, aciklama: y.aciklama };
      sartliDonmeli -= sartlisi;
      if (sartlisi > 0n) await uretimGirisiniDus(db, y.kisiId, { ...g, miktar: sartlisi, sartliGelen: 'önce' });
      if (x.miktar > sartlisi) await uretimGirisiniDus(db, y.kisiId, { ...g, miktar: x.miktar - sartlisi, ...(sartliSonda ? { sartliGelen: 'sonda' as const } : {}) });
    }
    if (araGiris(plan.giris)) await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: -plan.giris.miktar });
  }
  if (plan.giris !== null) {
    const urunId = plan.giris.malzemeId ?? y.malzemeId, giris = plan.giris.miktar;
    y.sartliDonen = async (malzemeId, cikislar, miktar) => {
      const s = plan.sarflar.find((x) => x.tasinan === true && x.malzemeId === malzemeId && cikislar.every((h) => h.statuId === x.statuId));
      if (s === undefined) return null;
      const urun = await sorgular.sayimGirisKaliteleri(db, urunId, [y.uretimEmriId]);
      const toplam = (kalite?: KaliteDurumu): bigint => cikislar.reduce((t, h) => (kalite === undefined || h.kaliteDurumu === kalite ? t + binde(h.miktar) : t), 0n);
      const bekleyen = toplam('karar_bekliyor'), dusulen = bekleyen > 0n ? (await bekleyeninSartlisi(db, s, [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)])).dusulen : 0n;
      return sartliDonen(miktar, {
        cekilen: toplam(), sartli: toplam('sartli'), bekleyen, urun: binde(urun.toplam), sartliUrun: binde(urun.sartli), bekleyenSartli: dusulen,
      }, { giris, miktar: s.miktar, oran: s.oran });
    };
  }
  const tam = plan.cevirme;
  const mahsup = planMahsubu(db, y, plan, z, 'geri');
  // 5152: üst emirden gelen parçanın stokta bulunmadığı için düşülmemiş kadarı geri de gelmez.
  const parca = y.parcaninAdimi;
  const d: MirasDuzeltmesi = {
    opNo: plan.sayim?.opNo ?? 0, isEmriId: parca === undefined ? y.isEmriId ?? null : parca.uretimEmriId === y.uretimEmriId ? parca.isEmriId : null, saglam: plan.sayim?.onceki ?? 0n, azalan: plan.sayim?.adet ?? 0n,
  };
  // Kararların payı araya girince kalan sayımın yuvarlaması bir binde oynar: artan kırıntı da döner.
  const geriPayi = (istenen: bigint, cekilen: bigint, { gereken, fazla }: { gereken: bigint; fazla: bigint }): bigint => {
    const geri = mirasGeriPayi(istenen, cekilen, gereken, fazla);
    return kabuller.kullanilan.size > 0 && cekilen - gereken === geri + 1n ? geri + 1n : geri;
  };
  const cevirmeTabani = async (t: NonNullable<UretimAdimPlani['cevirme']>): Promise<bigint> => {
    if (t.miras !== undefined) return 0n;
    const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    return enAzGeriPayi(t.miktar, await netCevrilen(db, emirler, t), kalanSarfi(t.miktar, { onceki: (await kalanSayilan(db, emirler, d)).saglam, adet: d.azalan }));
  };
  const c = tam === null ? null : { ...tam, miktar: tam.miktar - await mahsup({ malzemeId: tam.malzemeId, statuId: tam.kaynakStatuId, miktar: tam.miktar, tasinan: true, enCok: tam.miktar - await cevirmeTabani(tam) }) };
  if (c?.miras !== undefined && c.miktar > 0n) {
    const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    const hesap = await mirasHesabi(db, y, { ...c, statuId: c.kaynakStatuId }, emirler, d, kabuller);
    c.miktar = geriPayi(c.miktar, await netCevrilen(db, emirler, c), hesap);
  }
  const kalanIstegi = async (miktar: bigint): Promise<bigint> => {
    const { saglam, hurda } = await kalanSayilan(db, [y.uretimEmriId], d);
    return kalanSarfi(miktar, { onceki: saglam + hurda, adet: d.azalan });
  };
  let donen = 0n;
  if (c !== null && c.miktar > 0n) {
    donen = await cevirmeyiGeriAl(db, y, c, y.azalma?.azalis ?? null);
    if (z?.malzemeId === c.malzemeId) donen += await otekiSayiminEksisiniGeriAl(db, y, zincirinYeri(z, c.kaynakStatuId, await kalanIstegi(tam!.miktar)), c.miktar - donen);
    if (donen > 0n) gelenler.set(c.malzemeId, donen);
  }
  if (c !== null && c.miras === undefined && z === null && y.isEmriId != null) {
    const yer = { malzemeId: c.malzemeId, havuz: c.kaynakStatuId, hedef: c.hedefStatuId, aile: await birimi(db, y.uretimEmriId), gereken: await kalanIstegi(tam!.miktar) };
    gelenler.set(c.malzemeId, donen + await bosaCikaniGeriAl(db, y, yer, y.isEmriId, tam!.miktar - donen));
  }
  const istekler: DalGeriIstegi[] = [];
  for (const s of plan.sarflar) {
    const enAz = s.miras !== undefined || plan.sayim === undefined ? 0n
      : enAzGeriPayi(s.miktar, cikisToplami((await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId && h.isEmriId === y.isEmriId)), kalanSarfi(s.miktar, plan.sayim));
    const geri = s.miktar - await mahsup({ ...s, enCok: s.miktar - enAz });
    if (plan.sayim?.dalli === true) {
      const gereken = kalanSarfi(s.miktar, plan.sayim);
      if (s.miras === undefined || geri <= 0n) { istekler.push({ malzemeId: s.malzemeId, statuId: s.statuId, miktar: geri, gereken }); continue; }
      const cekilen = cikisToplami((await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId));
      const hesap = await mirasHesabi(db, y, { ...s, hedefStatuId: null }, [y.uretimEmriId], d, kabuller);
      istekler.push({
        malzemeId: s.malzemeId, statuId: s.statuId, miktar: geri, gereken: gereken > hesap.gereken ? gereken : hesap.gereken, enCok: geriPayi(geri, cekilen, hesap),
      });
      continue;
    }
    if (geri <= 0n) continue;
    const alinan = await sarfiGeriAl(db, y, s, geri);
    if (s.tasinan === true && z?.malzemeId === s.malzemeId) await otekiSayiminEksisiniGeriAl(db, y, zincirinYeri(z, s.statuId, await kalanIstegi(s.miktar)), geri - alinan);
  }
  for (const [malzemeId, geri] of await dalParcalariniGeriAl(db, y, istekler, (m) => sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, m), 'uretime_sarf')) gelenler.set(malzemeId, (gelenler.get(malzemeId) ?? 0n) + geri);
  // Elle verilen dallı işte: geri alınan boşa çıkardıysa, gerçek stoktan çekilenin havuzu aşanı döner. Hatalının kararı da aynı havuzdandır.
  const sayim = plan.sayim;
  if (sayim?.dalli === true && y.isEmriId != null && parca === undefined) for (const s of plan.sarflar) {
    if (s.tasinan !== true || s.miras !== undefined || s.statuId === null) continue;
    const asan = await havuzdaAsan(db, y.uretimEmriId, y.malzemeId, { uretimEmriId: y.uretimEmriId, opNo: sayim.opNo, saglam: sayim.onceki }, s.malzemeId, s.statuId, await kararlarinPayi(db, y, kararlar, { ...s, statuId: s.statuId }, sayim.adet));
    const kalan = s.miktar - (gelenler.get(s.malzemeId) ?? 0n);
    if (asan === null || asan <= 5n || kalan <= 0n) continue;
    const yer: GeriYeri = { malzemeId: s.malzemeId, havuz: s.statuId, hedef: 'tuketim', aile: await birimi(db, y.uretimEmriId), gereken: 0n, asan: () => Promise.resolve(asan) };
    gelenler.set(s.malzemeId, (gelenler.get(s.malzemeId) ?? 0n) + await bosaCikaniGeriAl(db, y, yer, y.isEmriId, kalan));
  }
  await mirasFazlasiniKapat(db, y, plan, d, kabuller);
  return gelenler;
}

// 4883: sağlam sayı, adımdan geçip istasyondan ayrılmış parçanın altına indirilemez (son adımın "teslim edildi" kuralı ara adımda da). Stoğa hiç
// yansımamış sayım engel olmaz. Döner: emrin bu istasyonda duran payı (geri çevirme onu aşmaz) ve payı olan partiler (önce onlardan).
async function ayrilanParcaDenetimi(
  db: Db, y: UretimYazimi, c: { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null; miktar: bigint }, azalis: Azalis,
  duran: readonly GirdiKaynagi[], kollar: readonly number[],
): Promise<{ pay: bigint; partiler: Set<number | null>; tavanlar: KaliteTavani[] }> {
  const paylar = await sorgular.statudekiEmirPaylari(db, { malzemeId: c.malzemeId, konumId: y.konumId, statuId: c.hedefStatuId });
  const emirler = [y.uretimEmriId, ...kollar];
  const yer = {
    emirler, paylar: [...await paylaraBol(db, paylar.map((p) => ({ uretimEmriId: p.uretimEmriId, net: p.miktar })))].map(([uretimEmriId, miktar]) => ({ uretimEmriId, miktar })),
    duran: duran.reduce((t, k) => t + (binde(k.serbest) > 0n ? binde(k.serbest) : 0n), 0n),
  };
  const cevrilen = (await sorgular.emrinNetCevirmeleri(db, { uretimEmriId: y.uretimEmriId, malzemeId: c.malzemeId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId }))
    .map((x) => ({ burada: x.konumId === y.konumId, miktar: binde(x.miktar) }));
  const pay = konumdakiPay(yer);
  const kalite = await azalisKalitesi(db, y, { malzemeId: c.malzemeId, statuId: c.hedefStatuId }, { emirler, duran, pay, paylar: yer.paylar, cevrilen, istenen: c.miktar, azalis });
  const s = ayrilanSiniri({ ...yer, cevrilen, istenen: c.miktar, azalis }) ?? kalite?.engel ?? null;
  if (s !== null) {
    const opNo = y.isEmriId == null ? null : (await isEmriOzeti(db, y.isEmriId))?.opNo ?? null;
    if (!azalis.durdurmaz) throw dogrulama(ayrilanEngeli(opNo, s), 'saglamAdet');
    y.uyarilar?.add(ayrilanUyarisi(opNo, s));
  }
  return {
    pay: kalite === null ? pay : enAzi(pay, kalite.alinabilen), tavanlar: kalite?.tavanlar ?? [],
    partiler: new Set(paylar.filter((p) => emirler.includes(p.uretimEmriId)).flatMap((p) => p.partiler)),
  };
}

// 4492: emrin bu istasyonda kaynak statüden adım statüsüne onaylı eksiyle çevirdiği ve kaynak statüde hâlâ açık eksi olan pay. Kaynak
// statünün partisiz satırı okumadan önce kilitlenir (Risk U3): aynı yerde iki eşzamanlı düzeltme (başka emirden de) aynı eksiyi iki kez kapatmaz.
async function emrinAcikEksiPayi(db: Db, y: UretimYazimi, c: { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null }): Promise<bigint> {
  const acik = await lotsuzAcik(db, c.malzemeId, { konumId: y.konumId, statuId: c.kaynakStatuId, kaliteDurumu: 'serbest' }, await bolunmeAilesi(db, y.uretimEmriId));
  if (acik <= 0n) return 0n;
  const net = binde(await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: y.uretimEmriId, malzemeId: c.malzemeId, konumId: y.konumId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId }));
  return net < acik ? net : acik;
}
// 5106: elle verilenden karşılanan sayım stoktan bir şey çekmemiştir. Fazlası sağlam yazılıp hurdası geri alınan (ya da tersi) işte geri alınanın
// kendi hareketi yoktur; stoğa dönecek pay, fazlanın yazdığı açık eksidedir. Ürünü adımdan ayrılmış çevirme yerinde kalır.
// gereken: kalan sayımın istediği; gerçek stoktan çekilenin yalnız onu aşanı döner.
// asan: zinciri kurulamayan adımda bu aşım bütün emirlerin ortak havuzundan okunur; elle verileni öteki parti kullanmış olabilir.
export interface GeriYeri extends EksiYeri { gereken: bigint; asan?: () => Promise<bigint | null> }
interface EksiYeri { malzemeId: number; havuz: number | null; hedef: number | 'tuketim' | null | undefined; aile: readonly number[] }
export const zincirinYeri = (z: ElleZinciri | null, havuz: number | null | undefined, gereken: bigint): GeriYeri | null =>
  (z === null || havuz === undefined ? null : { malzemeId: z.malzemeId, havuz, hedef: z.adimlar.find((a) => a.opNo === z.opNo)?.hedef, aile: z.birim, gereken });
// Döner: geri gelen parça.
export async function otekiSayiminEksisiniGeriAl(db: Db, y: UretimYazimi, yer: GeriYeri | null, miktar: bigint): Promise<bigint> {
  if (yer === null) return 0n;
  const kalan = await acikEksiyiGeriAl(db, y, yer, miktar);
  const cekilenden = await fazlaCekileniGeriAl(db, y, yer, kalan);
  if (kalan >= miktar || typeof yer.hedef !== 'number') return cekilenden;
  // Eksiye çevrilen geri gelince satır artıya geçtiyse o kadarı duran parçadır; eksiyi kapatan kadarı parça getirmez.
  const { bakiye } = await sorgular.lotsuzSatirNetleri(db, { malzemeId: yer.malzemeId, konumId: y.konumId, statuId: yer.havuz, kaliteDurumu: 'serbest', aile: yer.aile });
  const duran = binde(bakiye) - cekilenden, eksiden = miktar - kalan;
  return cekilenden + (duran <= 0n ? 0n : duran < eksiden ? duran : eksiden);
}
// Döner: açık eksisi olmayan kalan.
async function acikEksiyiGeriAl(db: Db, y: UretimYazimi, yer: EksiYeri, miktar: bigint): Promise<bigint> {
  if (miktar <= 0n) return 0n;
  const { malzemeId, havuz, hedef } = yer;
  let kalan = miktar;
  for (const e of (await sorgular.emirlerinAcikEksileri(db, { emirler: [y.uretimEmriId], malzemeId, statuId: havuz, teslimId: null })).reverse()) {
    if (e.cikis === null) continue;
    if (kalan <= 0n) return 0n;
    const al = binde(e.miktar) < kalan ? binde(e.miktar) : kalan;
    const { hareketId, neden, isEmriId, aciklama } = e.cikis;
    await cikislariGeriAl(db, { ...y, isEmriId, aciklama: aciklama ?? y.aciklama }, malzemeId, [{ id: hareketId, miktar: e.miktar, konumId: e.konumId, partiId: null, statuId: havuz, kaliteDurumu: 'serbest', onayliEksi: true }], al, neden);
    kalan -= al;
  }
  if (kalan > 0n && typeof hedef === 'number' && hedef !== havuz) kalan -= await eksiCevirmesiniGeriAl(db, y, { ...yer, hedef }, kalan);
  return kalan;
}
async function eksiCevirmesiniGeriAl(db: Db, y: UretimYazimi, { malzemeId, havuz, hedef, aile }: EksiYeri & { hedef: number }, kalan: bigint): Promise<bigint> {
  const { konumId } = y;
  await siraliKilitle(db, ...[havuz, hedef].map((statuId) => ({ malzemeId, konumId, partiId: null, statuId, kaliteDurumu: 'serbest' as const })));
  const n = await sorgular.lotsuzSatirNetleri(db, { malzemeId, konumId, statuId: hedef, kaliteDurumu: 'serbest', aile });
  const eksi = await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: y.uretimEmriId, malzemeId, konumId, kaynakStatuId: havuz, hedefStatuId: hedef });
  const al = [kalan, binde(eksi), binde(n.bakiye), binde(n.kendi)].reduce((a, b) => (b < a ? b : a));
  if (al <= 0n) return 0n;
  await statuTasi(db, y.kisiId, { malzemeId, partiId: null, kaynakKonumId: konumId, hedefKonumId: konumId, kaynakStatuId: hedef, hedefStatuId: havuz, miktar: al, aciklama: y.aciklama, uretimEmriId: y.uretimEmriId });
  // Serbest ayrılan, eksiden çevrilirken artmamıştı (4492).
  if (havuz === null) await rezerveDegistir(db, { malzemeId, statuId: null, uretimEmriId: y.uretimEmriId, fark: -al });
  return al;
}
// 5174: geri alınan sayımın elle verileni boşa çıkınca onu öteki sayım kullanır; o sayımın bunun yerine gerçek stoktan çektiği geri verilir.
async function fazlaCekileniGeriAl(db: Db, y: UretimYazimi, yer: GeriYeri, istenen: bigint): Promise<bigint> {
  if (istenen <= 0n) return 0n;
  const { malzemeId, havuz, hedef } = yer;
  const asan = y.isEmriId == null ? istenen : await istegiAsan(db, y.uretimEmriId, y.isEmriId, yer);
  const kalan = asan < istenen ? asan : istenen;
  if (kalan <= 0n) return 0n;
  if (typeof hedef === 'number' && hedef !== havuz) {
    const c = { malzemeId, kaynakStatuId: havuz, hedefStatuId: hedef };
    const net = await netCevrilen(db, [y.uretimEmriId], c);
    if (net > 0n) return cevirmeyiGeriAl(db, y, { ...c, miktar: net < kalan ? net : kalan }, null);
  }
  const sarflar = (await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, malzemeId)).filter((h) => h.statuId === havuz && h.isEmriId === y.isEmriId);
  // Bölünen çıkışın yeniden yazılan kalanı kendi türünün açıklamasını taşır; sonraki geri alma çıkışı o açıklamayla bulur.
  const yeri = y.aciklama.slice(y.aciklama.indexOf(' · emir '));
  await eksiOnceCikislariGeriAl(db, { ...y, aciklama: `${SAYIM_ACIKLAMASI}${yeri}` }, malzemeId, sarflar, kalan, 'uretime_sarf');
  const donen = cikisToplami(sarflar);
  if (donen >= kalan || y.isEmriId == null) return donen < kalan ? donen : kalan;
  const hurdalar = (await sorgular.geriAlinmamisHurdaCikislari(db, y.uretimEmriId, y.isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI)).filter((h) => h.statuId === havuz);
  await eksiOnceCikislariGeriAl(db, { ...y, aciklama: `${sorgular.HURDA_ACIKLAMASI}${yeri}` }, malzemeId, hurdalar, kalan - donen, 'fire');
  const hepsi = donen + cikisToplami(hurdalar);
  return hepsi < kalan ? hepsi : kalan;
}
// Adımın stoktan çektiğinin, sayılanın istediğinden elle verilen düşülünce kalanı aşan kısmı.
async function istegiAsan(db: Db, uretimEmriId: number, isEmriId: number, { malzemeId, havuz, hedef, gereken, asan }: GeriYeri): Promise<bigint> {
  const ortak = asan === undefined ? null : await asan();
  if (ortak !== null) return ortak;
  const hurda = cikisToplami(await sorgular.geriAlinmamisHurdaCikislari(db, uretimEmriId, isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI));
  const saglam = typeof hedef === 'number' ? await netCevrilen(db, [uretimEmriId], { malzemeId, kaynakStatuId: havuz, hedefStatuId: hedef })
    : cikisToplami((await sorgular.geriAlinmamisSarflar(db, uretimEmriId, malzemeId)).filter((h) => h.statuId === havuz && h.isEmriId === isEmriId));
  return hurda + saglam - (gereken - await tasinanMahsubuOku(db, uretimEmriId, malzemeId, gereken, 0n));
}
// Elle payı zinciri kurulamayan adımda (tasinanMahsubu) geri alınan sayım elle verileni boşa çıkarmışsa, kalan sayımın isteğini aşan çekiş döner.
export async function bosaCikaniGeriAl(db: Db, y: UretimYazimi, yer: GeriYeri, isEmriId: number, bosaCikan: bigint): Promise<bigint> {
  if (bosaCikan <= 0n) return 0n;
  const fazla = await istegiAsan(db, y.uretimEmriId, isEmriId, yer);
  return otekiSayiminEksisiniGeriAl(db, y, yer, fazla < bosaCikan ? fazla : bosaCikan);
}
