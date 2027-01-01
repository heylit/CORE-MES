import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { AcilanKart, KaliteDurumu, RefakatPartisiKartiCevabi, SahipsizUretimLotlariCevabi, UretimLotlariCevabi, UretimLotuBirlesmeCevabi, UretimLotuBolmeCevabi, UretimLotuSoyuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { revizyonKunyeleri } from '../../rota/disari.ts';
import { besleyenIsler, bilesenIkameleri, bolunmeAilesi, butunOnculler, type EmirAdimi, emirAdimlari, emirDurumlari, emirlerinIsEmriIdleri, emrinBirlesmisKollari, emriStoktanOnceKilitle, hataliKolKararlari, isEmriOperasyonKimlikleri, kapananAileler, lotBirlesmesiIcinEmirleriKilitle, lotlarinSaglami, lotlarinSonAdimi, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { EMIR_DURUMLARI, type HataliLotSecimi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { beklemiyorIletisi } from '../artan-kurallar.ts';
import { payAyrimi, payKalemleri, type GirdiPayi, type PayKalemi } from '../hatali-pay-kurallar.ts';
import { binde, bindenMetin, iptalKartIletisi, istekListeEngeli, lotlariSec, planaSayilirMi } from '../kurallar.ts';
import { UYGUNSUZLUK_KAPANDI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { ayrilaniBeklet, ayrilaniBirak } from './ayrilan-birak.ts';
import { altIsleri, besleyeninPartisiMi, uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import type { IstekHam, RefakatPartisiHam } from '../sorgular.ts';
import {
  artikLotlar, BIRLESMIS_LOT, hataliLotAdaylari, parcaninMalzemeleri, type HataliLotAdayi, hataliLotuMu, type KokSayaclari, numaraDegismedi, numaraDegismezNedeni, numaraDegisti, birlesmeEngeli, devirUyarisi, type DevredilecekLot, hedefDevirEngeli, lotDevirEngeli, birlesmeSoyMiktari, birlesmeUstu, type BirlesecekLot, type ReworkKatilimi, hurdaLotuMu, KALITE_KARARI_ADI, kaliteLotu, kaliteLotuEngeli, karantinaLotuMu, lotBolmeSatiri, lotDogmazNedeni, lotDagilimi, lotGonderimi, lotNoEkli, sonrakiEk, uretimLotuTeslimEngeli, type LotAdimi, type LotBakiyesi, type LotIstegi,
} from '../uretim-lotu-kurallar.ts';
import { artaniSahibininIsineVer, sahibininIsineVer } from './musteri-mali.ts';
import { beklenenHaller, haldeAyniNumara, siraliAdimlar } from './beklenen-hal.ts';
import { artanIstekleriniUzlastir } from './artan-istegi.ts';
import { dusumDenetle } from './hareket.ts';
import { kalemAnahtari, yerAdetleri } from '../hatali-pay-kurallar.ts';
import { cikisDenetle, payiTamamla } from './hatali-farki.ts';
import { adimdakiParcaPayi, duranPay, kapanmisUygunsuzlugunuBirak, kaynakSatirlari, payAyir, payBol, payGeriKoy, payReddet, payiLotaTasi, payiYereTasi, donenleriSartliYap, type DonenPay } from './hatali-pay.ts';
import { hatalisizLotOlsun } from './hatali-koruma.ts';
import { acikHataliTeslimleriKapat, hataliyiYenidenYolla } from './kaliteye-teslim.ts';
import { donenPayiAyir, donenPayinLotunuKilitle } from './geri-donen.ts';
import { verilenIsLotu } from './kendi-lotu.ts';
import { katildigiEmir, lotuEmriyle, lotunEmriniKilitle, emirAilesi } from './kol-emri.ts';
import { ayrilanAdet } from './lot-adedi.ts';
import { lotlarinSoyu } from './lot-soyu.ts';
import { adlar, bakiyeDegistir, emirNoDe, emirNoHaritasi, hareket, partiRevizyonu, siraliKilitle, uretimPartisi } from './ortak.ts';
import { kartAdedi, receteDenetimi, receteDisiIzi, refakatPartisiKarti } from './refakat.ts';
import { serbestDenetle } from './teslim.ts';
import { lotReddiniKaldir } from './lot-reddi.ts';
import { birlesmeSahipEngeli, sahibiDevral } from './parti-sahibi.ts';
import { takilanKokenleri } from './takilan-pay.ts';
import { adimBilgisi, adimGirdiPayi, adimStatusu, hurdasiDusenler, kullanilabilirStatu, lotTasimasiniKilitle, rezerveDegistir, rezerveyiAsmasin, degismeyenParca, reworktekiParcaPayi } from './uretim.ts';

// 4620 D1: Stok Merkezi > Üretim lotları listesi. Sayfalama D6'da (birleştirme ve süzgeçle); şimdilik en yeni lotlar sınırla.
export const URETIM_LOTLARI_SINIRI = 500;

export async function uretimLotlari(db: Db): Promise<UretimLotlariCevabi> {
  const satirlar = await sorgular.uretimLotlariListe(db, URETIM_LOTLARI_SINIRI + 1);
  const lotlar = satirlar.slice(0, URETIM_LOTLARI_SINIRI);
  const ad = await adlar(db, lotlar.map((l) => l.malzemeId));
  const nolar = await emirNoHaritasi(db, lotlar.map((l) => l.uretimEmriId));
  const akisAcik = await sistemAyariOku(db, 'stok.uretim-lotu-akisi');
  // 4620 D7e: şimdiki hâl lotun kendi partilerinden; satır başına sorgu yok.
  const idler = lotlar.map((l) => l.id);
  const stok = new Map<number, UretimLotlariCevabi['lotlar'][number]['stok']>();
  for (const { lotId, ...b } of await sorgular.uretimLotlariStogu(db, idler)) {
    const a = stok.get(lotId);
    if (a === undefined) stok.set(lotId, [b]); else a.push(b);
  }
  const yoldaki = new Map((await sorgular.uretimLotlariYoldaki(db, idler)).map((y) => [y.lotId, y]));
  const revIdler = [...new Set(lotlar.flatMap((l) => (l.rotaRevizyonuId === null ? [] : [l.rotaRevizyonuId])))];
  const harf = new Map((revIdler.length === 0 ? [] : (await revizyonKunyeleri(db, revIdler)).revizyonlar).map((r) => [r.id, r.harf]));
  const sonAdimlar = await lotSonAdimlari(db, idler);
  const kalan = await sorgular.lotKalanAdetleri(db, lotlar.filter((l) => l.durum === 'acik').map((l) => l.id));
  return {
    akisAcik,
    lotlar: lotlar.map(({ rotaRevizyonuId, ...l }) => {
      const y = yoldaki.get(l.id);
      return {
        ...l, adet: kalan.has(l.id) ? kalan.get(l.id)! : l.adet, emirNo: emirNoDe(nolar, l.uretimEmriId), malzemeAd: ad.get(l.malzemeId) ?? null, kaliteKarariBekliyor: kaliteLotu(l.lotNo, l.kaliteKarari) === 'kalitede', kaliteLotu: kaliteLotu(l.lotNo, l.kaliteKarari),
        rotaRevizyonu: rotaRevizyonuId === null ? null : harf.get(rotaRevizyonuId) ?? null,
        stok: stok.get(l.id) ?? [],
        yoldaki: y === undefined ? null : { teslimNo: y.teslimNo, hedefKod: y.hedefKod },
        sonAdim: sonAdimlar.get(l.id)?.sonAdim ?? null,
        sonAdimBelirsiz: sonAdimlar.get(l.id)?.belirsiz ?? false,
      };
    }),
    sinirda: satirlar.length > URETIM_LOTLARI_SINIRI,
  };
}

// ---- D2: emir akışı (T7) ve hazırlıkta doğum (madde 11a) ---------------------------------------------------------------------
// Emir ilk hazırlığında akışa girer: ayar açıksa ve emrin eski akışta açık kartı yoksa işaret yazılır. İşaretli emir lotlu kalır, ayar
// kapansa da; işaretsiz emir eski akışta kalır. Döner: emir lot akışında mı.
export async function emirAkisiniBaslat(db: Db, kisiId: number, uretimEmriId: number): Promise<boolean> {
  if (await sorgular.emirLotAkisinda(db, uretimEmriId)) return true;
  if (!(await sistemAyariOku(db, 'stok.uretim-lotu-akisi'))) return false;
  if (await sorgular.emrinEskiKartiVar(db, uretimEmriId)) return false;
  await sorgular.emirAkisiYaz(db, uretimEmriId, kisiId);
  return true;
}
// Lotlu istek: emre bağlı ve malzemesi hammadde ya da yarı mamul (madde 10: HM, YM). baslat: hazırlık açılırken emir akışa girer;
// kapanışta yalnız işaret okunur (ayar arada kapansa da hazırlık başladığı akışla biter).
export async function lotluIstekMi(db: Db, kisiId: number, x: { uretimEmriId: number | null; malzemeId: number }, baslat: boolean): Promise<boolean> {
  if (x.uretimEmriId === null || !(await lotluMalzemeMi(db, x.malzemeId))) return false;
  return baslat ? emirAkisiniBaslat(db, kisiId, x.uretimEmriId) : sorgular.emirLotAkisinda(db, x.uretimEmriId);
}
// Üretim lotunun kendi malzemesi türüne bakılmadan lotludur: mamul alt parça da üst işin lotuyla taşınır (5551).
async function lotluMalzemeMi(db: Db, malzemeId: number, partiId: number | null = null): Promise<boolean> {
  if (partiId !== null && (await sorgular.partininUretimLotu(db, partiId))?.malzemeId === malzemeId) return true;
  const tur = (await malzemeOzeti(db, malzemeId))?.tur;
  return tur === 'hammadde' || tur === 'yarimamul';
}
// Lotlu emirde numarasız kart açılmaz (Risk D1 notu 2). Sarf ve adım çıktısı kartsız gider; henüz işaretlenmemiş emirde de öyle, yoksa
// ilk verilen sarfın kartı emri eski akışta bırakırdı. Hammadde buraya yalnız lot doğamayan veriste düşer (karar bekleyen kalite): durur,
// çünkü lotsuz giden hammaddenin lotunu sayım bulamaz. true: kart açılmadan devam.
export async function numarasizKartAcilmaz(db: Db, t: { uretimEmriId: number; partiId: number | null; malzemeId: number; statuId?: number | null; kalite?: KaliteDurumu }): Promise<boolean> {
  const akista = await sorgular.emirLotAkisinda(db, t.uretimEmriId);
  if (!akista && (!(await sistemAyariOku(db, 'stok.uretim-lotu-akisi')) || await sorgular.emrinEskiKartiVar(db, t.uretimEmriId))) return false;
  if (t.partiId === null || !(await lotluMalzemeMi(db, t.malzemeId, t.partiId))) return true;
  if (akista) throw dogrulama(lotDogmazNedeni(t), 'uretimEmriId');
  return false;
}

// 4673: emre hazırlanmış açık lot var mı ya da süren hazırlık listesi lot doğuracak mı (lotlu emrin listedeki isteği). İş bölünürken üst işin
// lotundan ayrılan lot sayılmaz: parça geri dönünce o da geldiği lota döner.
export async function emrinHazirlananLotuVar(db: Db, uretimEmriId: number): Promise<boolean> {
  const bolunen = new Set((await sorgular.bolunerekGelenLotlar(db, uretimEmriId)).map((l) => l.id));
  if ((await sorgular.emirlerinAcikLotlari(db, [uretimEmriId])).some((l) => !bolunen.has(l.id))) return true;
  if (!(await sorgular.emirLotAkisinda(db, uretimEmriId))) return false;
  for (const i of await sorgular.emrinAcikIstekleri(db, uretimEmriId, false)) {
    if (istekListeEngeli(i) !== null && await lotluMalzemeMi(db, i.malzemeId)) return true;
  }
  return false;
}

// Biten hazırlıkta doğum: her (adım, emir) parçası bir üretim lotu; HM aynı konumda kaynak lottan lotun kendi partisine devredilir (T2,
// Risk A yolu); emrin rezervesi sayıma kadar durur. Lotsuz adımda lot kaynak lotsuz doğar,
// devir yazılmaz (lotsuz kaynak devredilmez; lot bekleyen kart gibi sonra bağlanır). Aynı adım + emirle ikinci doğum yok (T3).
export interface DoganLot { id: number; lotNo: string; uretimEmriId: number; malzemeId: number; miktar: string; lotPartisi: number | null }
export async function hazirliktaDogur(db: Db, kisiId: number, g: { konumId: number; adimlar: LotAdimi[]; istekler: LotIstegi[] }): Promise<DoganLot[]> {
  const dogan: DoganLot[] = [];
  for (const p of lotDagilimi(g.adimlar, g.istekler)) {
    if (await sorgular.adimdanDoganLot(db, p.adimId, p.uretimEmriId) !== null) throw cakisma('Bu hazırlık adımı bu emre zaten lot doğurdu.');
    dogan.push(await lotDogur(db, kisiId, { ...p, konumId: g.konumId }));
  }
  return dogan;
}
// Doğumun kendisi: lot satırı, lotun partisi, aynı konumda devir. adimId hazırlıkta çift doğum anahtarıdır; verişte null.
// Ayrılan burada düşmez: lotun parçası stok toplamında durur, sayım onu düşünce ayrılanı da düşer. Verişte düşseydi işin elindeki malzeme
// öteki işlere boşta görünür, sayım aynı miktarı ikinci kez düşerdi.
async function lotDogur(db: Db, kisiId: number, p: { adimId: number | null; konumId: number; malzemeId: number; partiId: number | null; uretimEmriId: number; miktar: bigint; kalite?: KaliteDurumu }): Promise<DoganLot> {
  const e = await uretimEmriOzeti(db, p.uretimEmriId);
  if (e === null) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  const miktar = bindenMetin(p.miktar);
  // Kaynak kapanmış işin lotuysa (5594) yeni lot onun mal kabul lotunu taşır; rota ve revizyon bu emrindir.
  const eski = p.partiId === null ? null : await sorgular.partininUretimLotu(db, p.partiId);
  // Alt işin ürünü kendi kartıyla gelir (5551): lotun ham maddesi başka malzemedir, mal kabul lotu taşınmaz.
  const eskiKart = eski === null ? null : await sorgular.refakatPartisiBul(db, eski.id);
  const hamLotu = eskiKart !== null && eskiKart.malzemeId === p.malzemeId ? eskiKart : null;
  const tedarikPartisi = hamLotu === null ? p.partiId : hamLotu.partiId;
  await sorgular.emirLotKilidi(db, p.uretimEmriId);
  const bekleyen = p.partiId === null || (p.kalite ?? 'serbest') !== 'serbest' ? null : await malzemeBekleyenLot(db, p.uretimEmriId, p.malzemeId, true);
  // Hazırlık adımının çift doğum anahtarı da lota yazılır; lot başka bir adımın anahtarını taşıyorsa bu adım kendi lotunu doğurur.
  if (bekleyen !== null && (p.adimId === null || await sorgular.lotaToplamaAdimiYaz(db, bekleyen.id, p.adimId))) return bekleyeneBagla(db, kisiId, bekleyen, { ...p, partiId: p.partiId!, miktar: p.miktar }, hamLotu);
  // Serbest malzeme yeni numara alınca bekleyen lota artık malzeme eklenmez: adedi o ana kadar geçendir.
  if ((p.kalite ?? 'serbest') === 'serbest') await bekleyenAdediniYaz(db, p.uretimEmriId, p.malzemeId);
  const lotNo = await numaraAl(db, 'stok.uretim-lotu-no', { varMi: (no) => sorgular.uretimLotuNoVarMi(db, no) });
  const mamulRevizyonu = e.parcaRevizyonKodu ?? (e.malzemeNo === null ? null : await partiRevizyonu(db, e.malzemeNo));
  const id = await sorgular.uretimLotuAc(db, {
    lotNo, uretimEmriId: p.uretimEmriId, malzemeId: p.malzemeId, partiId: tedarikPartisi, kisiId, adet: await kartAdedi(db, p.uretimEmriId, p.malzemeId, miktar),
    rotaRevizyonuId: e.kaynakRotaRevizyonId, mamulRevizyonu, toplamaAdimiId: p.adimId,
  });
  if (id === null) throw cakisma('Bu hazırlık adımı bu emre zaten lot doğurdu.');
  let lotPartisi: number | null = null;
  if (p.partiId !== null) {
    lotPartisi = await sorgular.lotPartisiAc(db, { malzemeId: p.malzemeId, uretimEmriId: p.uretimEmriId, refakatPartisiId: id, kisiId, lotNo, parcaRevizyonu: await partiRevizyonu(db, p.malzemeId) });
    const devir = await lotaDevret(db, kisiId, { malzemeId: p.malzemeId, konumId: p.konumId, kaynakParti: p.partiId, hedefParti: lotPartisi, miktar, uretimEmriId: p.uretimEmriId, lotNo, ...(p.kalite === undefined || p.kalite === 'serbest' ? {} : { kalite: p.kalite }) });
    if (hamLotu === null) await devirSoyu(db, kisiId, { ustParti: p.partiId, altLot: id, miktar, hareketId: devir });
  }
  if (hamLotu !== null) await sorgular.soyYaz(db, { ustId: hamLotu.id, altId: id, tur: 'devir', miktar, kisiId });
  return { id, lotNo, uretimEmriId: p.uretimEmriId, malzemeId: p.malzemeId, miktar, lotPartisi };
}
// ---- 5473: malzemesi gelmeden sayılan işin lotu --------------------------------------------------------------------------------------
// İlk sayımda doğan lot malzemesini bekler; gelen serbest malzeme yeni numara açmaz, kart adedi yazılana kadar bu lota gider. Sayılan parçanın eksisi lotsuz
// durur (stokçu onu bugünkü listede görür), malzeme teslim alınınca eksi kapanır ve parça lota geçer.
interface BekleyenLot { id: number; lotNo: string; eksi: bigint }
async function malzemeBekleyenLot(db: Db, uretimEmriId: number, malzemeId: number, verilir: boolean): Promise<BekleyenLot | null> {
  const lotlar = await sorgular.malzemeBekleyenLotlar(db, uretimEmriId, malzemeId);
  if (lotlar.length === 0) return null;
  const eksi = (await sorgular.emirlerinAcikEksileri(db, { emirler: [uretimEmriId], malzemeId, statuId: null, teslimId: null })).reduce((t, e) => t + binde(e.miktar), 0n);
  for (const l of lotlar) {
    if (!l.bos && eksi === 0n) continue;
    const yolda = await sorgular.uretimLotuYoldakiTeslimi(db, l.id) !== null;
    // Adedi yazılmış lota malzeme eklenmez; sayım da ancak o lot yoldaysa ona aittir.
    if (l.tamam && (verilir || !yolda)) continue;
    // Yoldaki lota ikinci teslim açılmaz (T4). İşlenmemiş parçası duran lot (iptal ya da ret edilen teslim, hazırlık) eksinin yerinde değildir:
    // yeni malzeme eklenseydi teslim ve eksi kapanışı başka yerdeki parçayı da götürürdü.
    if (verilir && (yolda || await sorgular.lotunHamiDuruyor(db, l.id))) continue;
    return { id: l.id, lotNo: l.lotNo, eksi };
  }
  return null;
}
async function bekleyeneBagla(db: Db, kisiId: number, lot: BekleyenLot, p: { konumId: number; malzemeId: number; partiId: number; uretimEmriId: number; miktar: bigint }, hamLotu: RefakatPartisiHam | null): Promise<DoganLot> {
  const miktar = bindenMetin(p.miktar);
  const lotPartisi = await lotPartisiSagla(db, kisiId, { id: lot.id, lotNo: lot.lotNo, uretimEmriId: p.uretimEmriId, malzemeId: p.malzemeId }, p.malzemeId);
  // Kaynak yalnız boşken yazılır; aynı anda gelen ikinci veriş lotun partisinde ve soyunda görünür.
  const tedarikPartisi = hamLotu === null ? p.partiId : hamLotu.partiId;
  if (tedarikPartisi !== null) await sorgular.refakatLotaBagla(db, lot.id, tedarikPartisi, kisiId);
  const devir = await lotaDevret(db, kisiId, { malzemeId: p.malzemeId, konumId: p.konumId, kaynakParti: p.partiId, hedefParti: lotPartisi, miktar, uretimEmriId: p.uretimEmriId, lotNo: lot.lotNo });
  // Kapanmış işin ham maddesi de tüketim bağıyla yazılır: birkaç teslimle gelebilir, 'devir' bağı ise tektir.
  await devirSoyu(db, kisiId, { ustParti: p.partiId, altLot: lot.id, miktar, hareketId: devir });
  if (p.miktar >= lot.eksi) await bekleyenAdediniYaz(db, p.uretimEmriId, p.malzemeId);
  return { id: lot.id, lotNo: lot.lotNo, uretimEmriId: p.uretimEmriId, malzemeId: p.malzemeId, miktar, lotPartisi };
}
async function bekleyenAdediniYaz(db: Db, uretimEmriId: number, malzemeId: number): Promise<void> {
  for (const l of await sorgular.adediYazilmamisLotlar(db, uretimEmriId, malzemeId)) {
    const adet = await kartAdedi(db, uretimEmriId, malzemeId, await sorgular.lotaGecenHam(db, l.partiId));
    if (adet !== null && adet > 0) await sorgular.lotAdediYaz(db, l.id, adet);
  }
}
// Eksi verişsiz de kapanır (sayım azaltılır, malzeme yoldayken sayım düşer); iş bitince eksiye bakılmaz.
export async function eksiKapandiysaAdetYaz(db: Db, uretimEmriId: number, bitti = false): Promise<void> {
  for (const { malzemeId } of await sorgular.adediYazilmamisLotlar(db, uretimEmriId, null)) {
    if (bitti || (await sorgular.emirlerinAcikEksileri(db, { emirler: [uretimEmriId], malzemeId, statuId: null, teslimId: null })).every((e) => binde(e.miktar) <= 0n)) {
      await bekleyenAdediniYaz(db, uretimEmriId, malzemeId);
    }
  }
}
// Lotun doğduğu tek sayım işin ilk kaydıdır: yarım işte eski sayımın parçası lotsuz kalır, lot ona sahip çıkamazdı. Son operasyonda ve bölünmüş
// işte doğmaz (sayım ile veriş emir satırında sıralıdır); istasyonda duran malzeme varsa sayım onu bugünkü gibi düşer.
async function ilkSayimdaDogar(db: Db, g: SayimLotuIstegi, konumId: number): Promise<number | null> {
  const adim = g.artan === undefined ? null : await adimBilgisi(db, g.artan.isEmriId);
  const malzemeId = adim?.tasinan?.malzemeNo ?? null;
  if (adim === null || malzemeId === null || adim.sonAdim !== false) return null;
  if (!(await lotluMalzemeMi(db, malzemeId)) && !(await besleyenIsler(db, [g.uretimEmriId])).some((b) => b.malzemeId === malzemeId)) return null;
  if (!((await adimGirdiPayi(db, g.uretimEmriId, g.artan!.isEmriId, 1)) ?? []).some((x) => x.malzemeId === malzemeId && x.statuId === null)) return null;
  if ((await bolunmeAilesi(db, g.uretimEmriId)).length > 1) return null;
  if ((await sorgular.emirlerinAcikLotlari(db, [g.uretimEmriId])).length > 0) return null;
  // Her sayım, geri alınan ve 0'a indirilen de, malzemeye hareket yazar.
  if (!(await sorgular.isinMalzemesiHareketsiz(db, g.uretimEmriId, malzemeId))) return null;
  // Kararını bekleyen ya da reddedilmiş alt parça da gelmiş malzemedir (5830).
  const altIsler = await altIsleri(db, [g.uretimEmriId], malzemeId);
  if ((await uretimGirdiKaynaklari(db, malzemeId, null, konumId, g.uretimEmriId, false, true)).some((k) => k.konumId === konumId && binde(k.serbest) > 0n && (k.kaliteDurumu === 'serbest' || (k.partiEmriId !== null && altIsler.includes(k.partiEmriId))))) return null;
  return await emirAkisiniBaslat(db, g.kisiId, g.uretimEmriId) ? malzemeId : null;
}
// Malzemesi hiç gelmemiş, sayımı da kalmamış işin boş kartı iş bitince kapanır.
export async function bosLotuKapat(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  await eksiKapandiysaAdetYaz(db, uretimEmriId, true);
  for (const malzemeId of await sorgular.bosLotMalzemeleri(db, uretimEmriId)) {
    const l = await malzemeBekleyenLot(db, uretimEmriId, malzemeId, false);
    if (l !== null && l.eksi === 0n) await sorgular.bosLotuIptalEt(db, l.id, kisiId);
  }
}
export const bekleyenLotAcildi = (no: string): string => `Malzemesi gelmeden sayıldı; malzeme kartı ${no} açıldı, Etiket Merkezi'nden basın.`;
// Kartı okutulmamış sayımın lotu: malzemesini bekleyen lot, işin ilk sayımıysa yeni doğan lot.
async function bekleyenLot(db: Db, g: SayimLotuIstegi, konumId: number): Promise<{ id: number; uyari: string | null } | null> {
  if (g.emir.tasinanMalzeme !== null) {
    const l = await malzemeBekleyenLot(db, g.uretimEmriId, g.emir.tasinanMalzeme, false);
    if (l !== null) return { id: l.id, uyari: null };
  }
  const malzemeId = await ilkSayimdaDogar(db, g, konumId);
  if (malzemeId === null) return null;
  const e = (await uretimEmriOzeti(db, g.uretimEmriId))!;
  const lotNo = await numaraAl(db, 'stok.uretim-lotu-no', { varMi: (no) => sorgular.uretimLotuNoVarMi(db, no) });
  const id = await sorgular.uretimLotuAc(db, {
    lotNo, uretimEmriId: g.uretimEmriId, malzemeId, partiId: null, kisiId: g.kisiId, adet: null, rotaRevizyonuId: e.kaynakRotaRevizyonId,
    mamulRevizyonu: e.parcaRevizyonKodu ?? (e.malzemeNo === null ? null : await partiRevizyonu(db, e.malzemeNo)), toplamaAdimiId: null,
  });
  return { id: id!, uyari: bekleyenLotAcildi(lotNo) };
}
// Başka üretim lotunun parçası (alt işin ürünü) devrolunca iki lot tüketimle bağlanır; geri dönen eksi yazılır.
export async function devirSoyu(db: Db, kisiId: number, g: { ustParti: number; altLot: number; miktar: string; hareketId: number }): Promise<void> {
  const ustId = (await sorgular.partiLotlari(db, [g.ustParti])).get(g.ustParti);
  if (ustId !== undefined && ustId !== g.altLot) await sorgular.tuketimSoyuYaz(db, { ustId, altId: g.altLot, miktar: g.miktar, kisiId, hareketId: g.hareketId });
}
// ---- 4706 D2: verişte doğum -------------------------------------------------------------------------------------------------------
// Emre bağlı hammadde/yarı mamul hangi yoldan verilirse verilsin lot verişle aynı işlemde doğar; hazırlık listesi zorunlu değildir.
export interface Veris { uretimEmriId: number | null; malzemeId: number; partiId: number | null; statuId: number | null; kalite: KaliteDurumu; konumId: number; miktar: bigint; sorulur?: boolean }
// Emir kilidi stok satırından önce alınır: hazırlık kapanışı da lot satırını bakiyeden önce yazar, ters sıra kilitlenirdi. Emir akış
// işaretini burada alır; veriş geri dönerse işaret de geri döner. false: bu verişte lot doğmaz (eski akış ya da lotsuz malzeme).
export async function verisLotDogurur(db: Db, kisiId: number, v: Veris): Promise<boolean> {
  if (v.uretimEmriId === null || v.statuId !== null || !planaSayilirMi(v.kalite)) return false;
  const emir = await uretimEmriOzeti(db, v.uretimEmriId);
  if (emir === null || emir.durum === 'bitti' || emir.durum === 'iptal') return false;
  // Başka işin partisinden lot doğmaz; verilebilen iş lotunun ham maddesi (5594) ile işi besleyen alt işin ürünü (5551) yeni işin lotuna geçer.
  const isliParti = v.partiId !== null && ((await sorgular.partiBul(db, v.partiId))?.uretimEmriId ?? null) !== null;
  const besleyen = isliParti && await besleyeninPartisiMi(db, v.partiId!, v.uretimEmriId);
  if (!besleyen && !(await lotluMalzemeMi(db, v.malzemeId, v.partiId))) return false;
  if (isliParti && !besleyen && await verilenIsLotu(db, v) === null) return false;
  await sorgular.emirLotKilidi(db, v.uretimEmriId);
  return emirAkisiniBaslat(db, kisiId, v.uretimEmriId);
}
// Döner: teslimin gideceği parti (lotsuz bakiyede null) ve gönderene söylenen kart.
export async function veristeDogur(db: Db, kisiId: number, v: Veris): Promise<{ partiId: number | null; kart: AcilanKart }> {
  const uretimEmriId = v.uretimEmriId!;
  const recete = await receteDenetimi(db, uretimEmriId, v.malzemeId);
  if (recete !== null && recete.kip === 'durdur') throw dogrulama(`${recete.metin} Ayar Durdurur: kart açılmaz, teslim yapılmadı.`, 'malzemeId');
  const l = await lotDogur(db, kisiId, { adimId: null, konumId: v.konumId, malzemeId: v.malzemeId, partiId: v.partiId, uretimEmriId, miktar: v.miktar, kalite: v.kalite });
  if (recete !== null) await receteDisiIzi(db, kisiId, { yol: 'teslim', uretimEmriId, malzemeId: v.malzemeId, partiId: v.partiId, refakatPartisiId: l.id, metin: recete.metin });
  return { partiId: l.lotPartisi, kart: { id: l.id, etiket: l.lotNo, uretimLotu: true, ...(recete === null ? {} : { uyari: recete.metin }) } };
}
// Kart okutulmadan lotun kendi hammadde partisi seçilmişse o lotun kartıyla gönderiliyordur; numarasız kartta ve başka partide null.
export async function hammaddeLotuKarti(db: Db, v: { partiId: number | null; malzemeId: number; statuId: number | null }): Promise<number | null> {
  if (v.partiId === null || v.statuId !== null || !(await lotluMalzemeMi(db, v.malzemeId, v.partiId))) return null;
  const lot = await sorgular.partininUretimLotu(db, v.partiId);
  return lot !== null && lot.malzemeId === v.malzemeId ? lot.id : null;
}
// Teslim penceresi dışındaki veriş yolları (kişiye teslim, istasyondan alma) aynı kuralı buradan geçirir: lotun partisi bütün gider ya da
// bölünür, depodaki lot doğar. null: bugünkü numarasız kart yolu. Kilit için stok satırından önce çağrılan `verisHazirla` sonucu verilir.
export type VerisHazirligi = { tur: 'lot'; lot: RefakatPartisiHam; partiId: number } | { tur: 'dogum' } | null;
export async function verisHazirla(db: Db, kisiId: number, v: Veris): Promise<VerisHazirligi> {
  await lotTasimasiniKilitle(db, v);
  await emriStoktanOnceKilitle(db, v.uretimEmriId);
  const lotId = await verilenIsLotu(db, v) === null ? await hammaddeLotuKarti(db, v) : null;
  if (lotId !== null) {
    const partiId = await lotTeslimPartisi(db, lotId, { malzemeId: v.malzemeId, partiId: undefined, uretimEmriId: v.uretimEmriId });
    return { tur: 'lot', lot: (await sorgular.refakatPartisiBul(db, lotId))!, partiId };
  }
  return await verisLotDogurur(db, kisiId, v) ? { tur: 'dogum' } : null;
}
export async function verisPartisi(db: Db, kisiId: number, h: Exclude<VerisHazirligi, null>, v: Veris): Promise<{ partiId: number | null; kart: AcilanKart | null }> {
  if (h.tur === 'dogum') return veristeDogur(db, kisiId, v);
  const gonderim = await lotGonderimiCoz(db, h.partiId, { konumId: v.konumId, statuId: v.statuId, kaliteDurumu: v.kalite, miktar: v.miktar });
  if (gonderim === 'tamami') return { partiId: h.partiId, kart: null };
  const b = await lotuBol(db, kisiId, h.lot, { malzemeId: v.malzemeId, partiId: h.partiId, konumId: v.konumId, statuId: v.statuId, kalite: v.kalite, miktar: v.miktar });
  return { partiId: b.partiId, kart: { id: b.id, etiket: b.lotNo, uretimLotu: true } };
}
// Sepetteki lotun emre ayrılması ("karta dönüştür"): lot sepetin aldığı yerde doğar, satır onun partisiyle gider. null: bugünkü numarasız kart.
export async function sepetteDogur(
  db: Db, kisiId: number, satir: { malzemeId: number; kaynakKonumId: number | null; partiId: number | null; miktar: string }, g: { uretimEmriId: number; receteDisiOnay?: true | undefined },
): Promise<{ id: number; partiId: number } | null> {
  if (satir.kaynakKonumId === null || satir.partiId === null) return null;
  const v: Veris = { uretimEmriId: g.uretimEmriId, malzemeId: satir.malzemeId, partiId: satir.partiId, statuId: null, kalite: 'serbest', konumId: satir.kaynakKonumId, miktar: binde(satir.miktar) };
  await lotTasimasiniKilitle(db, v);
  if (!(await verisLotDogurur(db, kisiId, v))) return null;
  const recete = await receteDenetimi(db, g.uretimEmriId, satir.malzemeId);
  if (recete !== null && recete.kip !== 'durdur' && g.receteDisiOnay !== true) throw cakisma(recete.metin, { receteDisi: true });
  await serbestDenetle(db, v.malzemeId, v.konumId, v.partiId, null, satir.miktar, 'ayrılamaz', { hedefKonumId: null });
  await sahibininIsineVer(db, v.malzemeId, g.uretimEmriId, v.partiId);
  await rezerveyiAsmasin(db, v.malzemeId, null, g.uretimEmriId, v.miktar, { parti: v.partiId });
  const d = await veristeDogur(db, kisiId, v);
  return { id: d.kart.id, partiId: d.partiId! };
}
// Aynı konumda parti değişimi: tek transfer, parti_id kaynak, hedef_parti_id lotun partisi. Eksi onayı yok: hazırlıkta toplanan miktar
// o konumdadır; araya giren düşüm varsa komut 409 ile döner.
// D5: bölmede statü ve kalite korunur (verilmezse hazırlıktaki gibi statüsüz, serbest).
export async function lotaDevret(db: Db, kisiId: number, d: ({ lotNo: string } | { aciklama: string }) & {
  malzemeId: number; konumId: number; hedefKonumId?: number; kaynakParti: number; hedefParti: number; miktar: string; uretimEmriId: number; statuId?: number | null;
  kalite?: KaliteDurumu; hedefKalite?: KaliteDurumu; payBagla?: true; payKendi?: number;
}): Promise<number> {
  const statuId = d.statuId ?? null;
  const hedefKonumId = d.hedefKonumId ?? d.konumId;
  const kalite = d.kalite ?? 'serbest';
  const hedefKalite = d.hedefKalite ?? kalite;
  await siraliKilitle(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.kaynakParti, statuId, kaliteDurumu: kalite },
    { malzemeId: d.malzemeId, konumId: hedefKonumId, partiId: d.hedefParti, statuId, kaliteDurumu: hedefKalite });
  const b = await sorgular.bakiyeKilitle(db, d.malzemeId, d.konumId, d.kaynakParti, statuId, kalite);
  dusumDenetle(b?.miktar ?? '0', d.miktar, false);
  await sahibiDevral(db, kisiId, d.kaynakParti, d.hedefParti, statuId !== null);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: d.miktar, kisiId, partiId: d.kaynakParti, partiSecimi: 'kisi', ...(d.hedefParti === d.kaynakParti ? {} : { hedefPartiId: d.hedefParti }),
    kaynakKonumId: d.konumId, hedefKonumId, uretimEmriId: d.uretimEmriId, aciklama: 'aciklama' in d ? d.aciklama : `Üretim lotu ${d.lotNo}`,
    ...(d.kalite === undefined ? {} : { kaynakStatuId: statuId, hedefStatuId: statuId, kaynakKaliteDurumu: kalite, hedefKaliteDurumu: hedefKalite }),
    ...(d.payBagla === true ? { payBagla: true } : {}), ...(d.payKendi === undefined ? {} : { payKendi: d.payKendi }),
  }));
  const fark = binde(d.miktar);
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.kaynakParti, statuId, kaliteDurumu: kalite, fark: -fark });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: hedefKonumId, partiId: d.hedefParti, statuId, kaliteDurumu: hedefKalite, fark, ilkGiris: b?.ilkGiris ?? null, ...(hedefKonumId === d.konumId ? { konumaGelis: b?.konumaGelis ?? null } : {}) });
  return id;
}

// Refakat kartı (D2b, KURGU 4620 madde 8): kart lotun doğarken donan bilgisini basar; rota revizyonunun harfi rotadan okunur
// (silinmiş ya da okunamayan revizyonda null, uydurulmaz). Eski (numarasız) kartta null.
export interface UretimLotuKunyesi { no: string; mamulRevizyonu: string | null; rotaRevizyonu: string | null }
export async function uretimLotuKunyesi(db: Db, refakatPartisiId: number): Promise<UretimLotuKunyesi | null> {
  const k = await sorgular.uretimLotuKunyesi(db, refakatPartisiId);
  if (k === null) return null;
  const harf = k.rotaRevizyonuId === null ? null : (await revizyonKunyeleri(db, [k.rotaRevizyonuId])).revizyonlar[0]?.harf ?? null;
  return { no: k.lotNo, mamulRevizyonu: k.mamulRevizyonu, rotaRevizyonu: harf };
}

// ---- D4: lot bazlı teslim et / teslim al (KURGU 4620 madde 9-12, T1, T4) ------------------------------------------------------------
// Kilit sırası bütün lot yollarında (Risk D4 koşul B, D5 koşul 3): teslim satırı -> emir (emriStoktanOnceKilitle) -> kök lot satırı -> lot satırı -> hazırlanan istek
// satırları -> bakiye. Kök, bölmenin harf sayacını taşır; hiçbir yolda bir lot satırından sonra alınmaz. Kök her zaman çocuğundan önce
// doğar (kimlik artan).
export async function lotKilitle(db: Db, lotId: number): Promise<RefakatPartisiHam | null> {
  const kok = await sorgular.lotunKoku(db, lotId);
  if (kok !== null) await sorgular.refakatPartisiBul(db, kok, true);
  return sorgular.refakatPartisiBul(db, lotId, true);
}
// Kartla teslimde parti lotun o malzemedeki kendi partisidir (kaynak LT değil). Döner: gönderilecek parti.
export async function lotTeslimPartisi(
  db: Db, refakatId: number, g: { malzemeId: number; partiId: number | null | undefined; uretimEmriId: number | null | undefined },
): Promise<number> {
  const r = await lotKilitle(db, refakatId);
  if (r === null) throw dogrulama('Malzeme kartı bulunamadı.', 'refakatPartisiId');
  const lotPartisi = await sorgular.uretimLotuHmPartisi(db, r.id, g.malzemeId);
  const engel = uretimLotuTeslimEngeli({ ...await lotuEmriyle(db, r), lotPartisi, yoldaki: await sorgular.uretimLotuYoldakiTeslimi(db, r.id) },
    { ...g, uretimEmriId: await katildigiEmir(db, g.uretimEmriId ?? null) });
  if (engel) throw engel.cakisma ? cakisma(engel.ileti) : dogrulama(engel.ileti, 'refakatPartisiId');
  return lotPartisi!;
}
// T1: lotun bütünü gider ya da (D5) tek satırın bir kısmı bölünerek gider; gönderilen satır kilitliyken (serbestDenetle sonrası) lotun
// bütün bakiyesiyle karşılaştırılır.
const lotBakiyeleri = async (db: Db, partiId: number): Promise<LotBakiyesi[]> =>
  (await sorgular.lotBakiyeleri(db, partiId)).map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) }));
export async function lotGonderimiCoz(db: Db, partiId: number, g: { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }): Promise<'tamami' | 'bolme'> {
  const c = lotGonderimi(await lotBakiyeleri(db, partiId), g);
  if (c.tur === 'red') throw dogrulama(c.ileti, 'miktar');
  return c.tur;
}
// Teslim alınan (ya da elle taşınan) lot partisinin satırı kilitlenir (kök önce); partisi lot değilse null.
export async function lotuKilitle(db: Db, partiId: number | null): Promise<{ id: number } | null> {
  const l = partiId === null ? null : await sorgular.partininUretimLotu(db, partiId);
  if (l !== null) await lotKilitle(db, l.id);
  return l;
}

// ---- D5: bölme (KURGU 4620 madde 5, T1-T5; Risk D5 koşul 1-5) -------------------------------------------------------------------
// Giden kısım yeni lottur: kökün harf sayacından ek, yeni kart, yeni parti, aynı konumda eski partiden yeni partiye tek transfer (statü ve
// kalite korunur), soy satırı. Kalan üst lotta ve üst kartta yerinde kalır. Çağıran lotu (lotKilitle) ve bölünen bakiye satırını
// kilitlemiş olmalıdır; bölme çağıranın işlemindedir (teslim açılamazsa bölme de geri döner, yetim çocuk kalmaz). kartMiktari: lot payının kalanını
// sonradan alacaksa kartın yazacağı bütün pay (yazılmış kart adedi değişmez).
type LotOzeti = { id: number; lotNo: string };
export interface BolunenLot { id: number; lotNo: string; partiId: number; miktar: string }
export async function lotuBol(db: Db, kisiId: number, ust: RefakatPartisiHam, s: { malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; miktar: bigint }, uretimEmriId: number = ust.uretimEmriId, kartMiktari: bigint = s.miktar, kartAdedi?: number): Promise<BolunenLot> {
  if (ust.uretimLotNo === null) throw dogrulama('Yalnız numaralı üretim lotu bölünür.', 'refakatPartisiId');
  if (ust.durum === 'iptal') throw dogrulama(iptalKartIletisi(ust), 'refakatPartisiId');
  const kokId = (await sorgular.lotunKoku(db, ust.id)) ?? ust.id;
  const kok = await sorgular.kokSayaclariKilitle(db, kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'refakatPartisiId');
  const ek = sonrakiEk(kok, 'bolme');
  if (!ek.tamam) throw dogrulama(ek.neden, 'miktar');
  await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  const miktar = bindenMetin(s.miktar);
  const id = await sorgular.cocukLotAc(db, { ustId: ust.id, kokId, ek: ek.ek, lotNo, kisiId, adet: kartAdedi ?? await ayrilanAdet(db, ust, { malzemeId: s.malzemeId, statuId: s.statuId, miktar: bindenMetin(kartMiktari) }, uretimEmriId), uretimEmriId });
  const partiId = await sorgular.lotPartisiAc(db, { malzemeId: s.malzemeId, uretimEmriId, refakatPartisiId: id, kisiId, lotNo, parcaRevizyonu: await partiRevizyonu(db, s.malzemeId) });
  await lotaDevret(db, kisiId, { malzemeId: s.malzemeId, konumId: s.konumId, kaynakParti: s.partiId, hedefParti: partiId, miktar, uretimEmriId, lotNo, statuId: s.statuId, kalite: s.kalite });
  await sorgular.soyYaz(db, { ustId: ust.id, altId: id, tur: 'bolme', miktar, kisiId });
  return { id, lotNo, partiId, miktar };
}
// Bölme penceresi (GET, kilitsiz): sıradaki numara ve malzeme başına bölünebilir miktar ya da bölünmeme nedeni.
export async function bolmeOnizleme(db: Db, lotId: number): Promise<UretimLotuBolmeCevabi> {
  const l = await sorgular.refakatPartisiBul(db, lotId);
  if (l === null || l.uretimLotNo === null) throw bulunamadi('Üretim lotu bulunamadı.');
  const kok = await sorgular.kokSayaclariKilitle(db, (await sorgular.lotunKoku(db, l.id)) ?? l.id, false);
  const ek = kok === null ? null : sonrakiEk(kok, 'bolme');
  const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, l.id);
  const engel = l.durum === 'iptal' ? 'Malzeme kartı iptal edilmiş.' : l.birlestigiRefakatPartisiId !== null ? BIRLESMIS_LOT : kaliteLotuEngeli(l.uretimLotNo, l.kaliteKarari)?.ileti ?? (yoldaki !== null ? `Lot yolda (${yoldaki.no}); önce alınsın ya da geri çekilsin.`
    : ek !== null && !ek.tamam ? ek.neden : null);
  const partiler = await sorgular.lotunStokluPartileri(db, l.id);
  const ad = await adlar(db, partiler.map((p) => p.malzemeId));
  const malzemeler = [];
  for (const p of partiler) {
    const bakiyeler = await sorgular.lotBakiyeleri(db, p.partiId);
    const dolu = bakiyeler.filter((b) => binde(b.miktar) > 0n);
    const toplam = dolu.reduce((t, b) => t + binde(b.miktar), 0n);
    const satir = lotBolmeSatiri(dolu.map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) })), 1n);
    malzemeler.push({
      malzemeId: p.malzemeId, malzemeAd: ad.get(p.malzemeId) ?? null, miktar: bindenMetin(toplam), konumKod: dolu.length === 1 ? dolu[0]!.konumKod : null,
      engel: 'ileti' in satir && toplam > 1n ? satir.ileti : null,
    });
  }
  return { lotNo: l.uretimLotNo, sonrakiNo: ek?.tamam === true ? lotNoEkli(kok!.lotNo, ek.ek) : null, engel: engel ?? (partiler.length === 0 ? 'Lotun stoğu yok; bölünecek miktar yok.' : null), malzemeler };
}
// Elle bölme (POST /stok/uretim-lotlari/:id/bol): lot yolda değil, o malzemede tek yerde ve tek durumda; miktar serbest stoktan.
export async function elleBol(db: Db, kisiId: number, lotId: number, g: { miktar: string; malzemeId?: number | undefined }): Promise<{ yeni: BolunenLot; ustKalan: string }> {
  await lotunEmriniKilitle(db, await sorgular.refakatPartisiBul(db, lotId));
  const ust = await lotKilitle(db, lotId);
  if (ust === null || ust.uretimLotNo === null) throw bulunamadi('Üretim lotu bulunamadı.');
  if (ust.birlestigiRefakatPartisiId !== null) throw dogrulama(BIRLESMIS_LOT, 'refakatPartisiId');
  const kaliteEngeli = kaliteLotuEngeli(ust.uretimLotNo, ust.kaliteKarari);
  if (kaliteEngeli !== null) throw dogrulama(kaliteEngeli.ileti, 'refakatPartisiId');
  const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, ust.id);
  if (yoldaki !== null) throw cakisma(`Lot yolda (${yoldaki.no}); önce alınsın ya da geri çekilsin.`);
  const partiler = await sorgular.lotunStokluPartileri(db, ust.id);
  const secilen = g.malzemeId === undefined ? (partiler.length === 1 ? partiler[0] : undefined) : partiler.find((p) => p.malzemeId === g.malzemeId);
  if (secilen === undefined) {
    throw dogrulama(partiler.length === 0 ? 'Lotun stoğu yok; bölünecek miktar yok.' : g.malzemeId === undefined
      ? 'Lotta birden çok malzeme var; bölünecek malzemeyi seçin.' : 'Lotta bu malzemenin stoğu yok.', 'malzemeId');
  }
  const miktar = binde(g.miktar);
  const b = lotBolmeSatiri(await lotBakiyeleri(db, secilen.partiId), miktar);
  if ('ileti' in b) throw dogrulama(b.ileti, 'miktar');
  const kalite = b.satir.kaliteDurumu as KaliteDurumu;
  await siraliKilitle(db, { malzemeId: secilen.malzemeId, konumId: b.satir.konumId, partiId: secilen.partiId, statuId: b.satir.statuId, kaliteDurumu: kalite });
  await serbestDenetle(db, secilen.malzemeId, b.satir.konumId, secilen.partiId, b.satir.statuId, bindenMetin(miktar), 'bölünemez', { hedefKonumId: null }, kalite);
  const yeni = await lotuBol(db, kisiId, ust, { malzemeId: secilen.malzemeId, partiId: secilen.partiId, konumId: b.satir.konumId, statuId: b.satir.statuId, kalite, miktar });
  return { yeni, ustKalan: bindenMetin(b.satir.miktar - miktar) };
}

// ---- D5c, 4694 b: hatalı parçanın lotu (KURGU 4620 madde 5, 4694 D7; Risk D5c koşul 1-4, D7 K1-K4) ---------------------------------------
// Hatalı kaydıyla aynı işlemde: hatalı parçanın lotundan kökün H sayacıyla -H (sonrakiler -H02, -H03) doğar, soy 'karantina'. Stok
// taşımaz: hatalı parçanın girdisi çalışılan lotun stoğundadır ve kalite kararında düşer (D5d); toplam (T1) değişmez. Lotta sağlam parça
// kalıyorsa kalanların numarası da değişir (numaraDegistir). Lot kartı verildiyse denetlenir (aynı emir ya da kolda üst emir, numaralı,
// açık, hatalı lotu değil; değilse 400); birleşmiş kart bugünkü lotuna yürür. Yalnız hatalı parçanın kendi malzemesinin lotu olur (5604): yoksa
// hatalı lotu doğmaz ve neden döner. Kart verilmediyse ya da başka malzemeninse adımın sayımlarındaki tek açık lot alınır;
// birden çoksa lotu sorabilen gönderene (lotSorulur, terminal) adaylar 409 ile döner ve kayıt
// yazılmaz; soramayana (SmartES onayı) hatalı lotu doğmaz ve neden döner (yanlış üst lot kalıcı yanlış soy olurdu). Eski kart ya da kartsız iş: lot yok. Kilit
// sırası: emir (çağıran) -> kök -> lot -> kök sayacı -> bakiye satırları -> emir işlem kilidi (cocukLotAc).
const HATALI_LOT_SEC = 'Bu işte birden çok üretim lotu var; hatalı parçanın lotunu seçin.';
const KARANTINA_KART_SEC = 'Hatalı lotu ayrılmadı: adımda birden çok üretim lotu var; hatalı parçanın lotu bilinmiyor.';
export const KARANTINA_LOTU_YOK = 'Hatalı lotu ayrılmadı: istasyonda hatalı parçanın kendi malzemesinden üretim lotu yok.';
export const parcaLotundan = (no: string): string => `Okutulan kart bu parçanın malzemesinin değil; parça ${no} lotundan ayrıldı.`;
export interface KarantinaIstegi {
  uretimEmriId: number; ustEmirId: number | null; isEmriId: number; istasyonId: number; kisiId: number; adet: number; refakatPartisiId: number | null; adimKartlari: number[];
  // D5d: hatalı lotu doğduğu kayda bağlanır (kalite kararı onu bu bağla bulur). Üretim emirleri her zaman verir.
  hataliKaydiId?: number;
  lotSorulur?: boolean;
  hedefEmirId?: number;
}
type KarantinaAyirmasi = { lot: LotOzeti | null; saglam: LotOzeti | null; uyari: string | null };
export async function karantinaAyir(db: Db, g: KarantinaIstegi): Promise<KarantinaAyirmasi> {
  const r = await karantinaLotuAyir(db, g);
  // Payı hatalı lotuna geçen parça orada bekler; lotsuz işte ve paysız doğan lotta durduğu yerde.
  if (g.hataliKaydiId !== undefined && (r.lot === null || (await duranPay(db, r.lot.id)).length === 0)) await ayrilaniBeklet(db, { kisiId: g.kisiId, uretimEmriId: g.uretimEmriId, kayitId: g.hataliKaydiId });
  return r;
}
const parcadakiPay = async (db: Db, g: KarantinaIstegi): Promise<GirdiPayi[]> =>
  (await adimdakiParcaPayi(db, g.uretimEmriId, g.isEmriId, g.adet) ?? await reworktekiParcaPayi(db, g.uretimEmriId, g.isEmriId, g.adet) ?? []).filter((x) => x.miktar > 0n);
// 5804: kolun istasyonunda yalnız üst işin lotu duruyorsa (kol bölünmeden kalan lottan saydı) ve orada bu parça yoksa, sayılmamış parça kolun önceki
// istasyondaki kendi lotundadır; üst işin lotundan alınsaydı üst işin payı eksilir, kolun lotunda sahipsiz parça kalırdı.
async function kolunKendiLotu(db: Db, g: { emirler: number[]; lotId: number; kendisi: boolean; konumId: number | null; parcada: readonly GirdiPayi[] }): Promise<number | null> {
  if (g.kendisi || g.konumId === null || g.parcada.length === 0) return null;
  const yeter = async (lot: number, konumId: number | null): Promise<boolean> => {
    const satirlar = await kaynakSatirlari(db, lot, konumId);
    return g.parcada.every((k) => satirlar.some((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.miktar >= k.miktar));
  };
  if (await yeter(g.lotId, g.konumId)) return null;
  for (const lot of await sorgular.emirlerinDoluLotlari(db, g.emirler)) if (await yeter(lot, null)) return lot;
  return null;
}
async function karantinaLotuAyir(db: Db, g: KarantinaIstegi): Promise<KarantinaAyirmasi> {
  const yok = { lot: null, saglam: null, uyari: null };
  // Aday: işin ve ona katılmış partilerin lotu; payı bekleyen partide bütün üst işlerin lotu da.
  const kendi = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const emirler = [...new Set([...kendi, ...(g.ustEmirId === null ? [] : [g.ustEmirId, ...(await emirAilesi(db, [g.uretimEmriId])).ustleri(g.uretimEmriId)])])];
  const emirdenMi = (r: RefakatPartisiHam): boolean => emirler.includes(r.uretimEmriId);
  let lotId: number | null = null, yonlendi: string | null = null, baskaYerde = false;
  const parcada = await parcadakiPay(db, g);
  const uygun = parcaninMalzemeleri(parcada.map((x) => x.malzemeId), (await adimBilgisi(db, g.isEmriId))?.tasinan?.malzemeNo ?? null, await bilesenIkameleri(db, emirler));
  if (g.refakatPartisiId !== null) {
    const r = await sorgular.etkinRefakatPartisiBul(db, g.refakatPartisiId);
    if (r === null) throw dogrulama('Malzeme kartı bulunamadı.', 'refakatPartisiId');
    if (r.uretimLotNo === null) return yok;
    if (!emirdenMi(r)) throw dogrulama('Bu üretim lotu başka bir emrin; işin lot kartını okutun.', 'refakatPartisiId');
    if (r.durum === 'iptal') throw dogrulama(iptalKartIletisi(r), 'refakatPartisiId');
    const kalite = kaliteLotu(r.uretimLotNo, r.kaliteKarari);
    if (kalite === 'kalitede') throw dogrulama('Bu lot zaten kalite kararı bekliyor; hatalı parça çalışılan lotun kartıyla girilir.', 'refakatPartisiId');
    if (kalite === 'kapandi' || kalite === 'hurda') throw dogrulama(kaliteLotuEngeli(r.uretimLotNo, r.kaliteKarari)!.ileti, 'refakatPartisiId');
    // Yan malzemenin ya da öteki dalın kartı: parçanın lotu aşağıda bulunur.
    if (uygun.size === 0 || uygun.has(r.malzemeId)) lotId = r.id;
  }
  if (lotId === null) {
    // Aday: adımın sayımlarındaki kartlar (numarası değişmişse bugünkü lotu) ve adımın istasyonunda stoğu olan emir lotları (terminal
    // kartı sayıma yazmayabilir). Salt okunur: hatalı kaydı konum açmaz, pasif istasyonu reddetmez; konumsuz istasyonda stoklu lot yoktur.
    const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
    const konumdakiler = konumId === null ? [] : await sorgular.konumdakiEmirLotlari(db, emirler, konumId);
    const bul = async (kartlar: readonly (readonly [number, boolean])[]): Promise<Map<number, HataliLotAdayi>> => {
      const bulunan = new Map<number, HataliLotAdayi>();
      for (const [id, sayildi] of kartlar) {
        const r = await sorgular.etkinRefakatPartisiBul(db, id);
        if (r === null || r.uretimLotNo === null || r.durum !== 'acik' || !emirdenMi(r) || karantinaLotuMu(r.uretimLotNo) || hurdaLotuMu(r.uretimLotNo)) continue;
        bulunan.set(r.id, { lotNo: r.uretimLotNo, kendi: kendi.includes(r.uretimEmriId), sayildi, malzemeId: r.malzemeId });
      }
      return bulunan;
    };
    const bulunan = await bul([...konumdakiler.map((k) => [k, false] as const), ...g.adimKartlari.map((k) => [k, true] as const)]);
    const artikta = bulunan.size < 2 || konumId === null ? new Set<number>()
      : artikLotlar(await sorgular.konumdakiLotMiktarlari(db, [...bulunan].filter(([, l]) => !l.sayildi).map(([id]) => id), konumId), parcada, g.adet);
    let lotlar = bulunan, adaylar = hataliLotAdaylari(bulunan, uygun, artikta);
    // 5748: parça önceki istasyondan taşınmadan ayrılmıştır: aday, işin nerede olursa olsun stoğu olan lotlarıdır.
    if (adaylar.size === 0 && konumId !== null && g.refakatPartisiId === null) {
      lotlar = await bul((await sorgular.konumdakiEmirLotlari(db, emirler, null)).map((k) => [k, false] as const));
      adaylar = hataliLotAdaylari(lotlar, uygun);
      baskaYerde = true;
    }
    if (adaylar.size === 0) return bulunan.size === 0 && g.refakatPartisiId === null ? yok : { ...yok, uyari: KARANTINA_LOTU_YOK };
    if (adaylar.size > 1) {
      if (g.lotSorulur !== true && g.refakatPartisiId === null) return { ...yok, uyari: KARANTINA_KART_SEC };
      const kalan = await sorgular.lotKalanAdetleri(db, [...adaylar.keys()]);
      throw cakisma(HATALI_LOT_SEC, {
        neden: 'lot-secilmeli', lotlar: [...adaylar].sort(([a], [b]) => a - b).map(([id, lotNo]) => ({ id, lotNo, kalan: kalan.get(id) ?? null })),
      } satisfies HataliLotSecimi);
    }
    lotId = [...adaylar.keys()][0]!;
    lotId = await kolunKendiLotu(db, { emirler: kendi, lotId, kendisi: lotlar.get(lotId)!.kendi, konumId, parcada }) ?? lotId;
    if (g.refakatPartisiId !== null) yonlendi = parcaLotundan(adaylar.get(lotId) ?? (await sorgular.etkinRefakatPartisiBul(db, lotId))!.uretimLotNo!);
  }
  const ust = await lotKilitle(db, lotId);
  if (ust === null || ust.uretimLotNo === null) throw dogrulama('Malzeme kartı bulunamadı.', 'refakatPartisiId');
  if (ust.durum === 'iptal') throw dogrulama(iptalKartIletisi(ust), 'refakatPartisiId');
  if (ust.birlestigiRefakatPartisiId !== null) throw cakisma(BIRLESMIS_LOT);
  const kokId = (await sorgular.lotunKoku(db, ust.id)) ?? ust.id;
  const kok = await sorgular.kokSayaclariKilitle(db, kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'refakatPartisiId');
  const ek = sonrakiEk(kok, 'karantina');
  if (!ek.tamam) throw dogrulama(ek.neden, 'adet');
  const kalan = (await sorgular.lotKalanAdetleri(db, [ust.id])).get(ust.id) ?? null;
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
  const id = await sorgular.cocukLotAc(db, { ustId: ust.id, kokId, ek: ek.ek, lotNo, kisiId: g.kisiId, adet: g.adet, uretimEmriId: ust.uretimEmriId });
  await sorgular.soyYaz(db, { ustId: ust.id, altId: id, tur: 'karantina', miktar: String(g.adet), kisiId: g.kisiId });
  if (g.hataliKaydiId !== undefined) await sorgular.karantinaBagla(db, id, g.hataliKaydiId);
  const lot = { id, lotNo };
  // Pay, sağlamlar yeni numarayı almadan önce ayrılır: numara değişimi lotun bütün artı satırlarını taşır.
  const payUyarisi = await payAyir(db, { ...g, hataliKaydiId: g.hataliKaydiId ?? null }, { id: ust.id, lotNo: ust.uretimLotNo }, { ...lot, uretimEmriId: ust.uretimEmriId });
  const uyarilar = (...u: (string | null)[]): string | null => { const dolu = [yonlendi, payUyarisi, ...u].filter((x) => x !== null); return dolu.length === 0 ? null : dolu.join(' '); };
  // Bütün parça hatalıysa sağlam lotu doğmaz; lot kapanmaz, girdisi kararı bekler.
  // Parçalar firmadaysa pay alınamaz: kâğıtları da oradadır, numara değişmez.
  const paysiz = baskaYerde && !stokSatirlari(await lotStogu(db, id)).some((b) => b.miktar > 0n);
  const plan = paysiz || (kalan !== null && kalan <= g.adet) ? null : await numaraPlani(db, ust, ek.sayaclar);
  if (plan !== null && 'ek' in plan) await sorgular.kokSayaclariYaz(db, kokId, plan.sayaclar);
  if (plan === null) return { lot, saglam: null, uyari: uyarilar() };
  if ('ek' in plan) {
    const saglam = await numaraDegistir(db, g.kisiId, { ust, ustNo: ust.uretimLotNo, kokId, ek: plan.ek, lotNo: lotNoEkli(kok.lotNo, plan.ek), stok: plan.stok });
    return { lot, saglam, uyari: uyarilar(numaraDegisti(ust.uretimLotNo, saglam.lotNo)) };
  }
  if (plan.neden === null) return { lot, saglam: null, uyari: uyarilar() };
  await denetimYaz(db, {
    kisiId: g.kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/numara', parametre: {}, modul: 'stok',
    govde: { lot: ust.uretimLotNo, hataliLot: lotNo, hataliKaydiId: g.hataliKaydiId ?? null, neden: plan.neden },
  });
  return { lot, saglam: null, uyari: uyarilar(numaraDegismedi(ust.uretimLotNo, plan.neden)) };
}

// Numara değişir mi (0001 -> 0001-A): lotun bütün bakiye satırları sıralı kilitlenir ve kilit altında okunur. Stoğu olmayan lotta
// taşınacak parça yoktur (malzemesi bekleniyor ya da hepsi çıkmış): numara sessizce kalır. Harf bittiyse hatalı kaydı durmaz, neden yazılır.
type LotStogu = { malzemeId: number; partiId: number; satirlar: LotBakiyesi[] }[];
async function lotStogu(db: Db, lotId: number): Promise<LotStogu> {
  const stok: LotStogu = [];
  for (const p of await sorgular.lotPartileri(db, lotId)) stok.push({ ...p, satirlar: await lotBakiyeleri(db, p.partiId) });
  return stok;
}
const stokSatirlari = (stok: LotStogu) => stok.flatMap((p) => p.satirlar.map((b) => ({ malzemeId: p.malzemeId, partiId: p.partiId, konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu as KaliteDurumu, miktar: b.miktar })));
async function numaraPlani(db: Db, ust: RefakatPartisiHam, sayaclar: KokSayaclari): Promise<{ ek: string; sayaclar: KokSayaclari; stok: LotStogu } | { neden: string | null }> {
  await siraliKilitle(db, ...stokSatirlari(await lotStogu(db, ust.id)).map(({ miktar: _miktar, ...anahtar }) => anahtar));
  const stok = await lotStogu(db, ust.id);
  const satirlar = stokSatirlari(stok);
  if (!satirlar.some((b) => b.miktar > 0n)) return { neden: null };
  let ayrilan = false;
  for (const b of satirlar) if (binde(await sorgular.yoldaAyrilan(db, b.malzemeId, b.konumId, b.partiId, b.statuId, b.kaliteDurumu)) > 0n) ayrilan = true;
  const toplamaId = (await sorgular.birlesmeLotlari(db, [ust.id]))[0]?.toplamaId ?? null;
  const hazirlik = toplamaId === null ? null : (await sorgular.toplamaHedefi(db, toplamaId))?.konumId ?? null;
  const neden = numaraDegismezNedeni({
    rework: kaliteLotu(ust.uretimLotNo, ust.kaliteKarari) === 'rework', yoldaki: (await sorgular.uretimLotuYoldakiTeslimi(db, ust.id))?.no ?? null, ayrilan,
    hazirlikta: hazirlik !== null && satirlar.some((b) => b.miktar > 0n && b.konumId === hazirlik), eksi: satirlar.some((b) => b.miktar < 0n),
  });
  if (neden !== null) return { neden };
  const ek = sonrakiEk(sayaclar, 'birlesme');
  return ek.tamam ? { ek: ek.ek, sayaclar: ek.sayaclar, stok } : { neden: 'lotun harf eki bitti' };
}
// Kalanlar yeni numarayla sürer: tek üstlü 'birlesme' soyu, yeni kart, malzeme başına yeni parti, bütün artı satırlar aynı yer, statü ve
// kalitede taşınır (Risk D7 K1); eski lot kapanır, kartı okutulunca yenisi açılır. Emre ayrılan parti taşımaz (malzeme, statü, emir), değişmez.
// Kart adedi hatalıyı düşmeden yazılır; bugünkü adet soy zincirinden okunur (lotKalanAdetleri).
async function numaraDegistir(db: Db, kisiId: number, g: { ust: RefakatPartisiHam; ustNo: string; kokId: number; ek: string; lotNo: string; stok: LotStogu }): Promise<LotOzeti> {
  const id = await sorgular.cocukLotAc(db, { ustId: g.ust.id, kokId: g.kokId, ek: g.ek, lotNo: g.lotNo, kisiId, adet: await sorgular.numaraDevirAdedi(db, g.ust.id), uretimEmriId: g.ust.uretimEmriId });
  await stoguLotaTasi(db, kisiId, g.stok, { id, lotNo: g.lotNo, uretimEmriId: g.ust.uretimEmriId, malzemeId: g.ust.malzemeId });
  for (const p of g.stok) {
    const yeniParti = await sorgular.uretimLotuHmPartisi(db, id, p.malzemeId);
    if (yeniParti !== null) await sorgular.sepetLotuTasi(db, { eskiParti: p.partiId, yeniParti, eskiKart: g.ust.id, yeniKart: id });
  }
  await sorgular.soyYaz(db, { ustId: g.ust.id, altId: id, tur: 'birlesme', miktar: bindenMetin(birlesmeSoyMiktari({ malzemeId: g.ust.malzemeId, stok: g.stok })), kisiId });
  if (await sorgular.refakatBirlestir(db, g.ust.id, id) === null) throw cakisma(`${g.ustNo}: lot az önce değişti; yeniden deneyin.`);
  return { id, lotNo: g.lotNo };
}
// Lotun o malzemedeki partisi: kart malzemesinin partisi lotun numarasını taşır (parti numarası tektir), işlenmiş malzemeninki sayımda
// olduğu gibi kendi LT numarasını alır.
interface LotHedefi { id: number; lotNo: string; uretimEmriId: number; malzemeId: number }
export async function lotPartisiSagla(db: Db, kisiId: number, lot: LotHedefi, malzemeId: number): Promise<number> {
  if (malzemeId !== lot.malzemeId) return uretimPartisi(db, { malzemeId, uretimEmriId: lot.uretimEmriId, refakatPartisiId: lot.id, kisiId });
  return await sorgular.uretimLotuHmPartisi(db, lot.id, malzemeId)
    ?? sorgular.lotPartisiAc(db, { malzemeId, uretimEmriId: lot.uretimEmriId, refakatPartisiId: lot.id, kisiId, lotNo: lot.lotNo, parcaRevizyonu: await partiRevizyonu(db, malzemeId) });
}
async function stoguLotaTasi(db: Db, kisiId: number, stok: LotStogu, hedef: LotHedefi): Promise<void> {
  for (const p of stok) {
    const dolu = p.satirlar.filter((b) => b.miktar > 0n);
    if (dolu.length === 0) continue;
    const hedefParti = await lotPartisiSagla(db, kisiId, hedef, p.malzemeId);
    for (const b of dolu) {
      await lotaDevret(db, kisiId, { malzemeId: p.malzemeId, konumId: b.konumId, kaynakParti: p.partiId, hedefParti, miktar: bindenMetin(b.miktar), uretimEmriId: hedef.uretimEmriId, lotNo: hedef.lotNo, statuId: b.statuId, kalite: b.kaliteDurumu as KaliteDurumu });
    }
  }
}
// Sayım geri alınınca dönen girdi hareketin partisine, yani numarası değişmiş (kapalı) lota girer; kapalı lotun stoğu işte ve teslimde
// görünmez. Aynı işlemde bugünkü lota taşınır. Başka emre devredilmiş lotun stoğu yerinde kalır. Çağıran emri kilitlemiştir.
export async function kapananLotStogunuTasi(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  for (const id of await sorgular.stokluKapananLotlar(db, uretimEmriId)) {
    const e = await sorgular.etkinRefakatPartisiBul(db, id);
    if (e === null || e.uretimLotNo === null || e.durum !== 'acik' || e.uretimEmriId !== uretimEmriId || e.birlestigiRefakatPartisiId !== null) continue;
    await stoguLotaTasi(db, kisiId, await lotStogu(db, id), { id: e.id, lotNo: e.uretimLotNo, uretimEmriId, malzemeId: e.malzemeId });
  }
}

// ---- 4637 D6: hatalı kaydı iptalinde -K (Risk D6 koşul 2) ------------------------------------------------------------------------
// Ayrılan pay kaynağına döner, sonra -K kapanır; doğarken kaynağın adedinden düşmediği için kaynağa adet yazılmaz, soy kalır, kökün K sayacı
// geri alınmaz (numara yeniden verilmez). Kararlı ya da izli -K reddedilir: bütün iptal geri alınır.
export const KARANTINA_IPTAL_EDILEMEZ = (lotNo: string): string => `${lotNo} lotunda kalite kararı ya da hareket var; hatalı kaydı kaliteden düzeltilir.`;
export const KARANTINA_BOLUNEMEZ = (lotNo: string): string => `${lotNo} lotunda karar ya da hareket var; bütün adede tek karar verilir.`;
const KARAR_VERILDI = 'Kalite kararı verildi';
const KARAR_BOLDU = 'Kalite kararı parçayı böldü';
export async function karantinaIptal(db: Db, g: { hataliKaydiId: number; kisiId: number }): Promise<{ lot: { id: number; lotNo: string } | null; uyari: string | null }> {
  const kId = await sorgular.karantinaLotuBul(db, g.hataliKaydiId);
  if (kId === null) return { lot: null, uyari: null };
  const k = await lotKilitle(db, kId);
  if (k === null || k.uretimLotNo === null || !karantinaLotuMu(k.uretimLotNo)) return { lot: null, uyari: null };
  if (k.kaliteKarari === null && k.durum === 'acik') await cikisDenetle(db, hataliLot(k, k.uretimLotNo));
  if (k.kaliteKarari !== null || k.durum !== 'acik' || (await sorgular.karantinaIzVar(db, k.id))) throw cakisma(KARANTINA_IPTAL_EDILEMEZ(k.uretimLotNo));
  const ust = await ustLotuKilitle(db, k.id);
  await donenleriKilitle(db, k.id, ust);
  await payiTamamla(db, g.kisiId, hataliLot(k, k.uretimLotNo), ust, null);
  const { uyari } = await kaynagaDon(db, g.kisiId, k, { kararli: false });
  if ((await sorgular.refakatPartisiIptal(db, k.id, k.surum, g.kisiId)) === null) throw cakisma(KARANTINA_IPTAL_EDILEMEZ(k.uretimLotNo));
  return { lot: { id: k.id, lotNo: k.uretimLotNo }, uyari };
}

// ---- 4877: hatalı partinin bir kısmına karar: -K bölünür --------------------------------------------------------------------------------
// Eski lot iptal olur; ayrılan ve kalan adet aynı üst lottan yeni numara alır. -K'nin payı bulunduğu yerde ikisine bölünür, üst lotun numarası,
// kalanı ve stoğu değişmez. Kaydın lotu yoksa (lotsuz iş, elle iptal edilmiş lot) kayıt lotsuz bölünür. Kilit sırası: kök -> -K -> üst lot -> kök sayacı.
export async function karantinaBol(db: Db, g: { hataliKaydiId: number; ayrilanKayitId: number; ayrilan: number; kalan: number; kisiId: number }): Promise<string | null> {
  const kId = await sorgular.karantinaLotuBul(db, g.hataliKaydiId);
  if (kId === null) return null;
  const k = await lotKilitle(db, kId);
  if (k === null || k.uretimLotNo === null || !karantinaLotuMu(k.uretimLotNo) || k.durum !== 'acik') return null;
  if (k.kaliteKarari === null) await cikisDenetle(db, hataliLot(k, k.uretimLotNo));
  if (k.kaliteKarari !== null || k.adet !== g.ayrilan + g.kalan || (await sorgular.karantinaIzVar(db, k.id))) throw cakisma(KARANTINA_BOLUNEMEZ(k.uretimLotNo));
  // Üst lot, bugünkü numarası değil ayrıldığı lottur: yeni lotlar kalan hesabında eskisinin yerini tutar.
  const ustId = (await sorgular.lotUstleri(db, [k.id]))[0]?.ust ?? null;
  const kokId = await sorgular.lotunKoku(db, k.id);
  if (ustId === null || kokId === null) throw cakisma(KARANTINA_BOLUNEMEZ(k.uretimLotNo));
  await sorgular.refakatPartisiBul(db, ustId, true);
  const yoldaki = await acikHataliTeslimleriKapat(db, g.kisiId, g.hataliKaydiId, KARAR_BOLDU);
  const duzeltmeler = await payiTamamla(db, g.kisiId, hataliLot(k, k.uretimLotNo), await ustLotuKilitle(db, k.id), null);
  await sorgular.karantinaBaginiCoz(db, k.id);
  const yeni: { id: number; lotNo: string; uretimEmriId: number; adet: number; kayitId: number }[] = [];
  for (const [kayitId, adet] of [[g.ayrilanKayitId, g.ayrilan], [g.hataliKaydiId, g.kalan]] as const) {
    const kok = await sorgular.kokSayaclariKilitle(db, kokId);
    if (kok === null) throw cakisma(KARANTINA_BOLUNEMEZ(k.uretimLotNo));
    const ek = sonrakiEk(kok, 'karantina');
    if (!ek.tamam) throw dogrulama(ek.neden, 'adet');
    await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
    const lotNo = lotNoEkli(kok.lotNo, ek.ek);
    const id = await sorgular.cocukLotAc(db, { ustId, kokId, ek: ek.ek, lotNo, kisiId: g.kisiId, adet, uretimEmriId: k.uretimEmriId });
    await sorgular.soyYaz(db, { ustId, altId: id, tur: 'karantina', miktar: String(adet), kisiId: g.kisiId });
    await sorgular.karantinaBagla(db, id, kayitId);
    await sorgular.bolunenLotuYaz(db, id, k.id);
    yeni.push({ id, lotNo, uretimEmriId: k.uretimEmriId, adet, kayitId });
  }
  await payBol(db, g.kisiId, k.id, g.hataliKaydiId, yeni[0]!, yeni[1]!);
  await hataliyiYenidenYolla(db, yoldaki, g.ayrilanKayitId, yeni[0]!);
  await hataliyiYenidenYolla(db, yoldaki, g.hataliKaydiId, yeni[1]!);
  if ((await sorgular.refakatPartisiIptal(db, k.id, k.surum, g.kisiId)) === null) throw cakisma(KARANTINA_BOLUNEMEZ(k.uretimLotNo));
  return duzeltmeler.join(' ') || null;
}

// ---- D5d: -K lotunda kalite kararı (KURGU 4620 madde 5, T5; Risk D5d koşul 4-5) ------------------------------------------------------
// Kalite Merkezi kararıyla aynı işlemde, kalite sayımından önce. -K hatalı kaydı bağıyla bulunur; D5c'de bağsız doğmuş -K aynı anda doğan
// tek adayla eşlenir. Karar -K'ye bir kez yazılır; hurda -H<n>, rework -W<n> doğurur (kökün H/W sayacı, soy -K -> alt). Kabul, şartlı kabul
// ve red alt lot doğurmaz. Ayrılan pay önce kaynağına döner, kalite sayımı onu hiç ayrılmamış gibi düşer: düşüm yolu tektir. Redde döner bir yer
// yoktur, pay -K'de "red" kalitesinde kalır.
// Kilit sırası: emir (çağıran) -> kök -> -K (lotKilitle) -> kök sayacı -> emir işlem kilidi (cocukLotAc).
export const karantinaAdetFarki = (lotNo: string, lotAdedi: number | null, kayitAdedi: number): string =>
  `${lotNo} adedi (${String(lotAdedi)}) hatalı kaydının adediyle (${String(kayitAdedi)}) aynı değil; karar lotsuz yazıldı, ${lotNo} Üretim lotları'nda açık kalır.`;
export const KARANTINA_BAGSIZ = 'Hatalı lotu bulunamadı (hatalı kaydına bağlı değil); karar lotsuz yazıldı, lot Üretim lotları\'nda açık kalır.';
export interface KarantinaKarariIstegi {
  hataliKaydiId: number; uretimEmriId: number; ustEmirId: number | null; adet: number; zaman: string; karar: sorgular.KaliteKarariLotu; kisiId: number;
  // D7c: kararın yazıldığı emir (kol yolunda kol); -W orada doğar. Verilmezse -K'nin emri.
  hedefEmirId?: number;
  // D7c2: rework parçasının hatalı adımı yeniden geçtiği adım; -W o adımın girdisi kadar payla doğar (reworkPayiTasi).
  tekrarIsEmriId?: number | null;
  // 4823: parçanın hatalı bulunduğu adım ve istasyonu; kabul, şartlı kabul ve rework oradaki lot reddini kaldırır.
  parcaninAdimi?: { isEmriId: number; istasyonId: number | null };
  // Karar sayımının yazıldığı kalite adımı.
  kaliteIsEmriId?: number;
  // Kısmi kararda bölünen kaydın geldiği ilk kayıt: hatalı lotuna geçmemiş parça onun adıyla bekler.
  ilkKayitId?: number;
}
// Payı ayrılmış parçanın karar anındaki yeri: karar sayımı parçayı istasyonunda yazar, sonra parça yerler'e döner. once, sayımdan önceki lot.
// kirmizi: ayrılandan kırmızı kalan var, nedeni uyarıdadır; sayım parçayı sağlamdan aldıysa o yine ilerler.
export interface KararParcasi { kaynakId: number; istasyonKonumId: number; yerler: { konumId: number; adet: number }[]; donen: DonenPay[]; once: ReadonlyMap<string, bigint>; kirmizi?: boolean }
type KarantinaKarariSonucu = { karantina: LotOzeti | null; lot: LotOzeti | null; kaynak: LotOzeti | null; uyari: string | null; parca: KararParcasi | null };
// Lotun bir yerdeki (yer verilmezse bütün) satırları, yoldakiyle.
export async function lottaDuran(db: Db, lotId: number, konumId: number | null) {
  const satirlar = [];
  for (const p of await sorgular.lotPartileri(db, lotId)) {
    for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
      if (konumId === null || b.konumId === konumId) satirlar.push({ ...p, konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu as KaliteDurumu, miktar: binde(b.miktar) });
    }
  }
  return satirlar;
}
// Parçanın durduğu yer ana parçadan okunur.
const anaOnce = (duran: readonly PayKalemi[], donen: readonly DonenPay[]): PayKalemi[] => {
  const ana = (k: PayKalemi): boolean => k.malzemeId === donen[0]?.malzemeId && k.statuId === donen[0]?.statuId;
  return [...duran.filter(ana), ...duran.filter((k) => !ana(k))];
};
const LOT_REDDINI_KALDIRAN: Partial<Record<sorgular.KaliteKarariLotu, 'serbest' | 'sartli'>> = { kabul: 'serbest', sartli_kabul: 'sartli', rework: 'serbest' };
export async function karantinaKarari(db: Db, g: KarantinaKarariIstegi): Promise<KarantinaKarariSonucu> {
  const hedef = LOT_REDDINI_KALDIRAN[g.karar];
  let sonuc: { uyari: string | null; kalkti: boolean } | undefined, donen: readonly DonenPay[] = [];
  const redKalkar = async (): Promise<boolean> => {
    sonuc ??= hedef === undefined || g.parcaninAdimi === undefined ? { uyari: null, kalkti: false }
      : await lotReddiniKaldir(db, { uretimEmriId: g.uretimEmriId, ...g.parcaninAdimi, kisiId: g.kisiId, hataliKaydiId: g.hataliKaydiId, hedef, adet: g.adet, donen });
    return sonuc.kalkti;
  };
  const r = await karantinaLotuKarari(db, g, (d) => { donen = d; }, redKalkar);
  if (g.karar !== 'red' && g.parcaninAdimi !== undefined) await ayrilaniBirak(db, { kisiId: g.kisiId, uretimEmriId: g.uretimEmriId, isEmriId: g.parcaninAdimi.isEmriId, adet: g.adet, kayitId: g.ilkKayitId ?? g.hataliKaydiId });
  await redKalkar();
  const uyari = sonuc?.uyari ?? null;
  // Lot reddi kalkınca kaynak lotun satırları değişir; sayımın farkı bundan sonraki hâle göre ölçülür.
  const kirmizi = uyari !== null && donen.some((d) => d.kalite === 'red');
  const parca = r.parca === null || g.karar === 'rework' ? r.parca : { ...r.parca, once: await istasyondakiler(db, r.parca), kirmizi };
  return { ...r, parca, ...(uyari !== null ? { uyari: [r.uyari, uyari].filter((u) => u !== null).join(' ') } : {}) };
}
async function istasyondakiler(db: Db, p: { kaynakId: number; istasyonKonumId: number }): Promise<Map<string, bigint>> {
  const once = new Map<string, bigint>();
  const lot = await sorgular.etkinRefakatPartisiBul(db, p.kaynakId);
  for (const b of lot === null ? [] : await lottaDuran(db, lot.id, p.istasyonKonumId)) once.set(kalemAnahtari(b), (once.get(kalemAnahtari(b)) ?? 0n) + b.miktar);
  return once;
}
// dondu: ayrılan pay lotuna döndü. redKalkar: lot kilitlerinden sonra, rework payı -W'ye taşınmadan önce koşar; parça yeni lota kararın kalitesiyle geçer.
async function karantinaLotuKarari(db: Db, g: KarantinaKarariIstegi, dondu: (donen: readonly DonenPay[]) => void, redKalkar: () => Promise<boolean>): Promise<KarantinaKarariSonucu> {
  const yok = { karantina: null, lot: null, kaynak: null, uyari: null, parca: null };
  let kId = await sorgular.karantinaLotuBul(db, g.hataliKaydiId);
  if (kId === null) {
    const emirler = g.ustEmirId === null ? [g.uretimEmriId] : [g.uretimEmriId, g.ustEmirId];
    const ayni = await sorgular.bagsizKarantinaLotlari(db, emirler, g.adet, g.zaman);
    if (ayni.length === 1) kId = ayni[0]!;
    else return (await sorgular.bagsizKarantinaLotlari(db, emirler, g.adet, null)).length === 0 ? yok : { ...yok, uyari: KARANTINA_BAGSIZ };
  }
  await acikHataliTeslimleriKapat(db, g.kisiId, g.hataliKaydiId, KARAR_VERILDI);
  const k = await lotKilitle(db, kId);
  if (k === null || k.uretimLotNo === null || !karantinaLotuMu(k.uretimLotNo)) return yok;
  if (k.kaliteKarari !== null) throw cakisma(`${k.uretimLotNo} lotunun kalite kararı verilmiş (${KALITE_KARARI_ADI[k.kaliteKarari] ?? k.kaliteKarari}).`);
  if (k.durum === 'iptal') return { ...yok, uyari: `${k.uretimLotNo} iptal edilmiş; karar lotsuz yazıldı.` };
  // D7c (Risk D7c soru 3, engel varsayılanı Uyarıyla geç): pay döndüğü için adet farkı çift sayım doğurmaz; karar lotsuz yazılır, -K açık
  // kalır ve geçiş kalıcı iz bırakır. Aynı hatalı kaydına ikinci kararı üretim emirleri reddeder.
  const kaynak = await karantinaKaynagi(db, k.id);
  // D7c2 (Risk D7c2 kod): rework payı üst lottan taşınır; üst lot kök sayacından ve emir işlem kilidinden önce kilitlenir (D5 ve D6 ile
  // aynı sıra; aynı lotta eşzamanlı bölme ile karşılıklı beklemez).
  if (g.karar === 'rework' && kaynak !== null) await sorgular.refakatPartisiBul(db, kaynak.id, true);
  const ust = await ustLotuKilitle(db, k.id);
  if (g.karar !== 'red') await donenleriKilitle(db, k.id, ust);
  const duzeltmeler = await payiTamamla(db, g.kisiId, hataliLot(k, k.uretimLotNo), ust, g.karar);
  const uyariyla = (uyari: string | null): string | null => (duzeltmeler.length === 0 ? uyari : [...duzeltmeler, ...(uyari === null ? [] : [uyari])].join(' '));
  const duran = await duranPay(db, k.id);
  let donen: DonenPay[] = [], katildi = false;
  if (g.karar === 'hurda' && ust !== null) await takilaniHurdayaAyir(db, g, k);
  if (g.karar === 'red') await payReddet(db, g.kisiId, { id: k.id, lotNo: k.uretimLotNo, uretimEmriId: k.uretimEmriId });
  else {
    const don = await kaynagaDon(db, g.kisiId, k, { kararli: true, sartliKabul: g.karar === 'sartli_kabul', istasyonId: g.parcaninAdimi?.istasyonId ?? null });
    ({ donen, katildi } = don);
    // Yeniden işleme adımının sağlam sayımı stoğa hareket yazmaz: kararın şartını parçaya burada yazar (5714).
    if (g.karar === 'sartli_kabul' && g.parcaninAdimi !== undefined && (await adimBilgisi(db, g.parcaninAdimi.isEmriId))?.zincirDisi === true) {
      donen = await donenleriSartliYap(db, g.kisiId, { id: k.id, lotNo: kaynak?.lotNo ?? k.uretimLotNo, uretimEmriId: k.uretimEmriId, malzemeId: k.malzemeId }, donen, don.serbestKalan);
    }
    dondu(donen);
    if (don.uyari !== null) duzeltmeler.push(don.uyari);
  }
  if (k.adet !== g.adet) {
    await denetimYaz(db, {
      kisiId: g.kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/kalite-karari', parametre: {}, modul: 'stok',
      govde: { hataliKaydiId: g.hataliKaydiId, lot: k.uretimLotNo, lotAdedi: k.adet, kayitAdedi: g.adet, karar: g.karar, neden: 'adet farkı, karar lotsuz' },
    });
    return { ...yok, kaynak, uyari: uyariyla(karantinaAdetFarki(k.uretimLotNo, k.adet, g.adet)) };
  }
  if (await sorgular.karantinaLotuBul(db, g.hataliKaydiId) === null) await sorgular.karantinaBagla(db, k.id, g.hataliKaydiId);
  if (!(await sorgular.kaliteKarariYaz(db, k.id, g.karar))) throw cakisma(`${k.uretimLotNo} lotunun kalite kararı verilmiş.`);
  const karantina = { id: k.id, lotNo: k.uretimLotNo };
  const istasyonKonumId = donen[0]?.konumId;
  // 5804: pay, teslim alınmadan işlenen parçada önceki istasyondan ayrılır; oradan hiç gitmediyse parça götürülmemiştir, sayılınca istasyondadır. Geri
  // konsaydı sonraki operasyon onu bulamaz, eksiden sayardı.
  const adimIstasyonu = g.parcaninAdimi?.istasyonId ?? null, adimYeri = adimIstasyonu === null ? null : await sorgular.istasyonKonumu(db, adimIstasyonu);
  const kokenler = g.karar === 'rework' || adimYeri === null ? [] : await sorgular.hataliPayiKokeni(db, k.id);
  const goturulen = duran.filter((t) => t.konumId === adimYeri || !kokenler.some((x) => x.malzemeId === t.malzemeId && x.statuId === t.statuId && x.konumId === t.konumId));
  const parca = istasyonKonumId === undefined || kaynak === null ? null : { kaynakId: kaynak.id, istasyonKonumId, yerler: yerAdetleri(anaOnce(goturulen, donen), g.adet, istasyonKonumId), donen: donen.filter((d) => d.takilan === undefined), once: new Map<string, bigint>() };
  // 4694 b: hurdada -H kendisi hurda lotudur, ikinci lot doğmaz.
  // Uygunsuzluğa katılan parça sonraki istasyona gitmez; nedeni uyarıdadır.
  if (g.karar !== 'hurda' && g.karar !== 'rework') return { ...yok, karantina, kaynak, parca: katildi ? null : parca, uyari: uyariyla(null) };
  if (g.karar === 'hurda' && hataliLotuMu(k.uretimLotNo)) return { ...yok, karantina, kaynak, parca, uyari: uyariyla(null) };
  const kokId = (await sorgular.lotunKoku(db, k.id)) ?? k.id;
  const kok = await sorgular.kokSayaclariKilitle(db, kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'refakatPartisiId');
  const ek = sonrakiEk(kok, g.karar);
  if (!ek.tamam) throw dogrulama(ek.neden, 'adet');
  await sorgular.kokSayaclariYaz(db, kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  const uretimEmriId = g.karar === 'rework' ? g.hedefEmirId ?? k.uretimEmriId : k.uretimEmriId;
  const id = await sorgular.cocukLotAc(db, { ustId: k.id, kokId, ek: ek.ek, lotNo, kisiId: g.kisiId, adet: g.adet, uretimEmriId });
  await sorgular.soyYaz(db, { ustId: k.id, altId: id, tur: g.karar, miktar: String(g.adet), kisiId: g.kisiId });
  const kalkti = await redKalkar();
  const uyari = g.karar !== 'rework' || kaynak === null || g.tekrarIsEmriId == null ? null
    : await reworkPayiTasi(db, g, { kId: k.id, ustId: kaynak.id, ustNo: kaynak.lotNo, wId: id, wNo: lotNo, wEmirId: uretimEmriId, tekrarIsEmriId: g.tekrarIsEmriId, donen: donen.map((d) => ({ ...d, kalite: katildi ? 'red' : d.kalite === 'red' && kalkti ? 'serbest' : d.kalite })), haliyle: katildi || kalkti || donen.every((d) => d.kalite !== 'red') });
  // Rework parçası, istasyonu seçilip gönderilene kadar kararın verildiği yerdedir.
  if (g.karar === 'rework' && parca !== null && parca.yerler.length > 0) await payiYereTasi(db, g.kisiId, { lotNo, uretimEmriId }, await duranPay(db, id), parca.yerler, g.adet);
  return { karantina, lot: { id, lotNo }, kaynak, uyari: uyariyla(uyari), parca };
}
// D7c2 (Risk D7c2 madde 8 koşul 1-4): rework parçası fiziksel olarak -W kartıyla rework istasyonuna gider; payı karar anında üst lottan
// -W'nin yeni partisine aynı yer, statü ve kalitede taşınır. Pay, tekrar adımındaki parçadır (adimdakiParcaPayi, sayımla aynı
// plan). Üst lotta olmayan malzeme (lot dışı girdi) taşınmaz, sayım onu bugünkü gibi istasyondan alır. Bir kalem yetmezse hiçbiri taşınmaz:
// -W stoksuz doğar, uyarı ve kalıcı iz kalır (Uyarıyla geç). Ayrılana dokunmaz: kolun payı bölmede kola geçmiştir (4641 D2, Risk D2 koşul 3).
// Kilit sırası: emir (çağıran) -> kök -> -K (lotKilitle) -> üst lot (karantinaKarari) -> kök sayacı -> emir işlem kilidi (cocukLotAc) -> bakiye.
export const reworkPayiYok = (wNo: string, ustNo: string): string => `${wNo} stoksuz doğdu: ${ustNo} lotunda hatalı parçanın payı yok; parçayı elle taşıyın.`;
async function reworkPayiTasi(db: Db, g: KarantinaKarariIstegi, l: { kId: number; ustId: number; ustNo: string; wId: number; wNo: string; wEmirId: number; tekrarIsEmriId: number; donen: readonly DonenPay[]; haliyle: boolean }): Promise<string | null> {
  const ust = await sorgular.refakatPartisiBul(db, l.ustId, true);
  const pay = ust === null ? null : await adimdakiParcaPayi(db, l.wEmirId, l.tekrarIsEmriId, g.adet);
  if (ust === null || pay === null) return null;
  // Ayrılan pay az önce parçanın durduğu yere döndü: -W oradan alır. Kaynağın en büyük satırı başka istasyonda, başka parçalara ait olabilir.
  // donen kalitesi bugünküdür: aynı yerde lotun reddi duran parçası da olabilir. O kalitede yetmezse ya da reddi
  // kalkmadıysa (haliyle değil) yeriyle bulunur: lotun sağlamı varken yeniden işlenecek parça kırmızı gitmez.
  const yerindekiler = (await kaynakSatirlari(db, ust.id, null)).filter((b) => {
    const kendi = l.donen.filter((d) => d.malzemeId === b.malzemeId && d.statuId === b.statuId);
    return kendi.length === 0 || kendi.some((d) => d.konumId === b.konumId && d.partiId === b.partiId);
  });
  const donenHali = (b: (typeof yerindekiler)[number]): boolean => l.haliyle && l.donen.some((d) => d.malzemeId === b.malzemeId && d.statuId === b.statuId && d.konumId === b.konumId && d.partiId === b.partiId && d.kalite === b.kaliteDurumu && b.miktar >= d.miktar);
  const satirlar = yerindekiler.filter((b) => donenHali(b) || !yerindekiler.some((x) => x.malzemeId === b.malzemeId && x.statuId === b.statuId && donenHali(x)));
  // Biten malzeme yeni numaraya taşınmaz; lotun malzemesi olduğu ayrıldığı numaradan bilinir.
  const lotlar = new Set([ust.id, ...(await sorgular.lotUstleri(db, [l.kId])).map((u) => u.ust)]);
  const malzemeler = new Set<number>();
  for (const id of lotlar) for (const p of await sorgular.lotPartileri(db, id)) malzemeler.add(p.malzemeId);
  // Takılan malzeme de az önce döndüğü satırdan -W'ye geçer; tutulmamış olanı sayım istasyondan alır.
  const { kendi, takilan } = payAyrimi(pay, satirlar, malzemeler), alinan = [...kendi];
  for (const k of takilan) {
    const d = l.donen.find((x) => x.takilan !== undefined && x.malzemeId === k.malzemeId && x.statuId === k.statuId && x.miktar >= k.miktar);
    const b = d === undefined ? undefined : (await sorgular.lotBakiyeleri(db, d.partiId)).find((x) => x.konumId === d.konumId && x.statuId === d.statuId && x.kaliteDurumu === d.kalite);
    if (d === undefined || b === undefined || binde(b.miktar) < k.miktar) continue;
    satirlar.push({ malzemeId: d.malzemeId, partiId: d.partiId, konumId: d.konumId, statuId: d.statuId, kaliteDurumu: d.kalite, miktar: binde(b.miktar) });
    malzemeler.add(d.malzemeId);
    alinan.push(k);
  }
  const secim = payKalemleri(alinan, satirlar, malzemeler);
  if ('eksik' in secim) {
    await denetimYaz(db, {
      kisiId: g.kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/rework-payi', parametre: {}, modul: 'stok',
      govde: { hataliKaydiId: g.hataliKaydiId, lot: l.wNo, ustLot: l.ustNo, malzemeId: secim.eksik, neden: 'üst lotta pay yok, -W stoksuz' },
    });
    return reworkPayiYok(l.wNo, l.ustNo);
  }
  await payiLotaTasi(db, g.kisiId, { id: l.wId, lotNo: l.wNo, uretimEmriId: l.wEmirId }, secim.kalemler);
  return null;
}
// Hatalı lotunun ayrıldığı lot: karantina soyunun üstü (tek); numarası sonradan değiştiyse bugünkü lotu (hatalı parçanın girdisi ondadır).
export async function karantinaKaynagi(db: Db, kId: number): Promise<LotOzeti | null> {
  const ust = (await sorgular.lotUstleri(db, [kId]))[0];
  const r = ust === undefined ? null : await sorgular.etkinRefakatPartisiBul(db, ust.ust);
  return r === null || r.uretimLotNo === null ? null : { id: r.id, lotNo: r.uretimLotNo };
}

const hataliLot = (k: { id: number; uretimEmriId: number; adet: number | null }, lotNo: string) => ({ id: k.id, lotNo, uretimEmriId: k.uretimEmriId, adet: k.adet ?? 1 });
// Payın döneceği lot: ayrıldığı lotun bugünkü numarası, kilitli.
async function ustLotuKilitle(db: Db, kId: number): Promise<LotHedefi | null> {
  const ust = (await sorgular.lotUstleri(db, [kId]))[0];
  const kaynak = ust === undefined ? null : await sorgular.etkinRefakatPartisiBul(db, ust.ust);
  if (kaynak === null || kaynak.uretimLotNo === null) return null;
  await sorgular.refakatPartisiBul(db, kaynak.id, true);
  return { id: kaynak.id, lotNo: kaynak.uretimLotNo, uretimEmriId: kaynak.uretimEmriId, malzemeId: kaynak.malzemeId };
}
// Sayımın 0 yazdığı parça kaliteye götürülüyorsa eldedir: ayrılan pay yerine gelir. Yeniden ayırmak parçayı üst lottan ikinci kez alır.
export async function sayilanPayiGetir(db: Db, kisiId: number, k: { id: number; uretimLotNo: string; uretimEmriId: number; adet: number | null }): Promise<string | null> {
  const lot = hataliLot(k, k.uretimLotNo);
  await cikisDenetle(db, lot);
  const duzeltmeler = await payiTamamla(db, kisiId, lot, await ustLotuKilitle(db, k.id), null);
  return duzeltmeler.join(' ') || null;
}
// Dönen payın lotları ve partileri: üst lot çağıranda kilitlidir, takılan malzemeninki kimlik sırasıyla kilitlenir.
async function donenleriKilitle(db: Db, kId: number, ust: LotHedefi | null): Promise<void> {
  const oteki = ust === null ? [] : await takilanKokenleri(db, kId, ust.id);
  const lotlar = [...new Set(oteki.flatMap((o) => (o.lot === null ? [] : [o.lot.id])))].sort((a, b) => a - b);
  for (const id of lotlar) await sorgular.refakatPartisiBul(db, id, true);
  await donenPayinLotunuKilitle(db, [kId, ...(ust === null ? [] : [ust.id]), ...lotlar], oteki.flatMap((o) => (o.lot === null ? [o.partiId] : [])));
}
// Düz işte hurdanın sayımı yalnız işlenen parçayı düşer; aynı adımda takılan ve birlikte tutulan malzeme karar bekleyen lottan hurda çıkar.
async function takilaniHurdayaAyir(db: Db, g: KarantinaKarariIstegi, k: RefakatPartisiHam): Promise<void> {
  if (g.parcaninAdimi === undefined || g.kaliteIsEmriId === undefined) return;
  const dusenler = await hurdasiDusenler(db, g.uretimEmriId, g.parcaninAdimi.isEmriId), duran = await duranPay(db, k.id);
  // Takılan parçayla aynı malzemedense hâlinden ayrılır.
  const dusen = (t: PayKalemi): boolean => dusenler.some((d) => d.malzemeId === t.malzemeId && (d.statuId === t.statuId || !duran.some((x) => x.malzemeId === d.malzemeId && x.statuId === d.statuId)));
  const takilan = duran.filter((t) => !dusen(t));
  if (takilan.length === duran.length) return;
  await siraliKilitle(db, ...takilan.map((t) => ({ malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kalite })));
  const uretimEmriId = g.hedefEmirId ?? g.uretimEmriId;
  for (const t of takilan) {
    await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: t.malzemeId, miktar: bindenMetin(t.miktar), kisiId: g.kisiId, partiId: t.partiId, partiSecimi: 'kisi', kaynakKonumId: t.konumId, kaynakStatuId: t.statuId, kaynakKaliteDurumu: t.kalite,
      onayliEksi: false, cikisNedeni: 'fire', uretimEmriId, isEmriId: g.kaliteIsEmriId, aciklama: `${sorgular.HURDA_ACIKLAMASI} · ${k.uretimLotNo ?? ''}`,
    }));
    await bakiyeDegistir(db, { malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kalite, fark: -t.miktar });
    await rezerveDegistir(db, { malzemeId: t.malzemeId, statuId: t.statuId, uretimEmriId, fark: -t.miktar });
  }
}
const satirMiktarlari = async (db: Db, kalemler: readonly DonenPay[]): Promise<bigint[]> => {
  const sonuc: bigint[] = [];
  for (const d of kalemler) sonuc.push(binde((await sorgular.lotBakiyeleri(db, d.partiId)).find((b) => b.konumId === d.konumId && b.statuId === d.statuId && b.kaliteDurumu === d.kalite)?.miktar ?? '0'));
  return sonuc;
};
// Ayrılan pay kaynak lotun bugünkü numarasına döner; payı ayrılmamış lotta hareket yazılmaz. istasyonId: kararın düşümünü yazacağı istasyon.
// Dönen parça lotun açık uygunsuzluğuna katılabilir; uyari onu söyler, serbestKalan her kalemden katılmayan miktardır.
async function kaynagaDon(db: Db, kisiId: number, k: RefakatPartisiHam, { kararli, sartliKabul = false, istasyonId = null }: { kararli: boolean; sartliKabul?: boolean; istasyonId?: number | null }): Promise<{ donen: DonenPay[]; uyari: string | null; katildi: boolean; serbestKalan: bigint[] }> {
  const kaynak = await ustLotuKilitle(db, k.id);
  if (kaynak === null) return { donen: [], uyari: null, katildi: false, serbestKalan: [] };
  const geri = await payGeriKoy(db, kisiId, k.id, kaynak, istasyonId === null ? null : await sorgular.istasyonKonumu(db, istasyonId));
  const birakilan = await kapanmisUygunsuzlugunuBirak(db, kisiId, geri.donen, { uretimEmriId: kaynak.uretimEmriId, hedef: sartliKabul ? 'sartli' : 'serbest', aciklama: `Kalite kararı · ${kaynak.lotNo}${UYGUNSUZLUK_KAPANDI}` });
  // Ana parça önce: yerini ve ilerlemesini okuyanlar ilk kaleme bakar.
  const kendi = birakilan.filter((d) => d.takilan === undefined), takilan = birakilan.filter((d) => d.takilan !== undefined), uyarilar = [...geri.uyarilar];
  const ek = { ayrildi: k.kayitZamani, kararli, sartliKabul };
  const donen = [...kendi, ...takilan], once = await satirMiktarlari(db, donen);
  const { uyari, katildi } = await donenPayiAyir(db, kisiId, { lotNo: kaynak.lotNo, uretimEmriId: kaynak.uretimEmriId, ...ek }, kendi);
  const sonra = await satirMiktarlari(db, donen);
  // Takılan malzeme kendi lotunun uygunsuzluğuna katılır; ana parçanın ilerlemesini durdurmaz.
  for (const d of takilan) {
    const lot = d.takilan!.lot ?? { lotNo: (await sorgular.partiBul(db, d.partiId))?.lotNo ?? '', uretimEmriId: kaynak.uretimEmriId };
    const not = await donenPayiAyir(db, kisiId, { lotNo: lot.lotNo, uretimEmriId: lot.uretimEmriId, ...ek }, [d]);
    if (not.uyari !== null) uyarilar.push(not.uyari);
  }
  return { donen, uyari: [uyari, ...uyarilar].filter((u) => u !== null).join(' ') || null, katildi, serbestKalan: donen.map((d, i) => d.miktar - (once[i]! - sonra[i]!)) };
}

// ---- D5c2: sayım üretim lotunda mı (KURGU T8; Risk D5c2 koşul 2) -------------------------------------------------------------------
// Salt okunur: kart verildiyse numaralı lot mu; kartsızda emir (ya da kolun üst emri) lot akışında mı.
export async function lotluSayimMi(db: Db, g: { uretimEmriId: number; ustEmirId: number | null; refakatPartisiId: number | null }): Promise<boolean> {
  if (g.refakatPartisiId !== null) return (await sorgular.refakatPartisiBul(db, g.refakatPartisiId))?.uretimLotNo != null;
  if (await sorgular.emirLotAkisinda(db, g.uretimEmriId)) return true;
  return g.ustEmirId !== null && sorgular.emirLotAkisinda(db, g.ustEmirId);
}

// ---- D7a: sayımın lotu (KURGU T2; Risk D7a koşul 1-3) ------------------------------------------------------------------------------
// Lotlu emirde sayım lota yazılır: kart verildiyse o (denetimi sayimKarti'nda), verilmediyse adımın istasyonunda stoğu olan emir lotları
// (kolda üst emrin lotları da) aday olur. Tek aday kendiliğinden seçilir. Birden çok adayda operatör terminali (kanalı sunucu belirler)
// kartı okutmalıdır: yanlış lota yazılan sayım soyu kalıcı bozar (Durdur). SmartES, elle ve tezgâh kanalı kart okutamaz: sayım kaybolmasın
// diye en eski aday seçilir, iz yazılır ve uyarı döner. Seçilen lot sayım satırına ve stok yansımasına aynı kimlikle gider.
// Lotun son biten adımı (D7e Operasyon sütunu, D7d MRP): lotun kendi sağlam sayımı artıda kalan en ileri adım; kendi sayımı yoksa üst
// lotundan (bölme, -K/-H/-W, devir) gelir. Birleşmiş lotun üstleri farklı adımdaysa adım belirsizdir (Risk D7a koşul 4): null ve işaret.
export interface LotSonAdimi { sonAdim: { opNo: number; ad: string } | null; belirsiz: boolean }
export async function lotSonAdimlari(db: Db, lotIdler: readonly number[]): Promise<Map<number, LotSonAdimi>> {
  const { ustler, idler, emirler } = await lotlarinSoyu(db, lotIdler);
  const kendi = new Map((idler.length === 0 ? [] : await lotlarinSonAdimi(db, emirler, idler)).map((a) => [a.refakatPartisiId, a]));
  type Ara = { isEmriId: number; opNo: number; ad: string } | null | 'belirsiz';
  const anahtar = (x: Ara): number | null | 'belirsiz' => (x === null || x === 'belirsiz' ? x : x.isEmriId);
  const hesap = new Map<number, Ara>();
  const bul = (id: number, yol: ReadonlySet<number>): Ara => {
    const k = kendi.get(id);
    if (k !== undefined) return k;
    if (hesap.has(id)) return hesap.get(id)!;
    const ust = (ustler.get(id) ?? []).filter((u) => !yol.has(u));
    const altYol = new Set([...yol, id]);
    const sonuc = ust.map((u) => bul(u, altYol));
    const [ilk] = sonuc;
    const r: Ara = ilk === undefined ? null : sonuc.every((x) => anahtar(x) === anahtar(ilk)) ? ilk : 'belirsiz';
    hesap.set(id, r);
    return r;
  };
  return new Map(lotIdler.map((id) => {
    const a = bul(id, new Set());
    return [id, a === 'belirsiz' ? { sonAdim: null, belirsiz: true } : { sonAdim: a === null ? null : { opNo: a.opNo, ad: a.ad }, belirsiz: false }];
  }));
}

export const sayimLotuSec = (nolar: readonly string[]): string =>
  `İstasyonda bu emrin aynı malzemeden birden çok üretim lotu var (${nolar.join(', ')}); sayımı malzeme kartını okutarak yapın.`;
export const sayimLotuKendiliginden = (no: string): string => `Sayımın lotu bilinmiyordu; en eski lot ${no} seçildi, iz yazıldı.`;
export const anaIsKartiOkutuldu = (ana: string, parti: string): string => `Okutulan ${ana} kartı ana işin; sayım partinin ${parti} lotuna yazıldı. Partinin kartını basıp okutun.`;
export const sayimLotuYeten = (no: string): string => `Sayımın lotu bilinmiyordu; sayılmış parçası yeten en eski lot ${no} seçildi, iz yazıldı.`;
// Emir düzeyi (akışta mı; kolda üst emir akıştaysa kol da) ayrı okunur: Arkon toplu kaydında çağıran (uretim-emirleri komut önbelleği)
// istek içinde bir kez okur. Aday yalnız emrin kendi lotlarıdır: üst emrin kartı kolun sayımında geçmez (refakatSayimEngeli "Bu kart üst
// partinin"); kolun kendi lotu yoksa sayım bugünkü gibi kartsız yazılır. Aday lotlar her sayımda tazedir (stok sayımla değişir).
// tasinanMalzeme: rotada ilerleyen malzeme; parça onun lotuyla ilerler (4706).
// katilan: sayılan adımda emre katılmış partiler. Adet katılır, lot katılmaz: her lotun kartı ayrı okutulur, ürünü kendi lotuna girer.
export interface SayimEmri { lotlu: boolean; emirler: number[]; tasinanMalzeme: number | null; katilan: number[] }
export async function sayimEmri(db: Db, uretimEmriId: number, katilan: readonly number[] = []): Promise<SayimEmri> {
  const ust = (await uretimEmriOzeti(db, uretimEmriId))?.ustEmirId ?? null;
  const lotlu = await lotluSayimMi(db, { uretimEmriId, ustEmirId: ust, refakatPartisiId: null });
  const isEmriId = lotlu ? (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId)?.[0] : undefined;
  return {
    lotlu, emirler: [uretimEmriId, ...katilan], tasinanMalzeme: isEmriId === undefined ? null : (await adimBilgisi(db, isEmriId))?.tasinan?.malzemeNo ?? null, katilan: [...katilan],
  };
}
// 4694 b (Risk D7 K3): eski numaranın kartıyla gelen sayım (SmartES, elde kalan kart) lotun bugünkü numarasına yazılır; başka emre geçmiş
// lotta ve numarasız eski kartta kart olduğu gibi kalır.
export async function bugunkuLot(db: Db, uretimEmriId: number, refakatPartisiId: number, katilan: readonly number[] = []): Promise<number> {
  const r = await sorgular.refakatPartisiBul(db, refakatPartisiId);
  if (r === null || r.uretimLotNo === null || r.birlestigiRefakatPartisiId === null) return refakatPartisiId;
  const e = await sorgular.etkinRefakatPartisiBul(db, r.id);
  return e !== null && (e.uretimEmriId === uretimEmriId || katilan.includes(e.uretimEmriId)) && e.durum === 'acik' ? e.id : refakatPartisiId;
}
export interface SayimLotuAdayi { id: number; lotNo: string; adet: number }
// sistemden: lotu sayan söylemedi, burada bulundu.
export interface SayimLotu { refakatPartisiId: number | null; uyari: string | null; sistemden?: true; yetmedi?: true; adaylar?: SayimLotuAdayi[] }
export interface SayimLotuIstegi { emir: SayimEmri; isEmriId?: number | null; istasyonId: number; uretimEmriId: number; kisiId: number; refakatPartisiId: number | null; operator: boolean; yeten?: ((adaylar: readonly number[]) => Promise<number | null>) | undefined; artan?: { isEmriId: number } | undefined }
// artan: artı sayımın adımı. İş adı yazılmadan gelmiş alt parçayı işleyecekse ve parçanın lotu yoksa lot sayımla doğar (5551).
// yeten: eksi sayımda lot sorulamıyorsa adaylardan en eski yeteni (sayımı çağıran bilir). Hiçbiri yetmezse en eski lot seçilir, sayım durmaz.
export async function sayimLotu(db: Db, g: SayimLotuIstegi): Promise<SayimLotu> {
  const secim = await sayimLotuSecimi(db, g);
  if (g.emir.katilan.length === 0 || secim.refakatPartisiId === null || g.isEmriId == null) return secim;
  const adaylar = await islenebilirLotlar(db, { ...g, isEmriId: g.isEmriId, secilen: secim.refakatPartisiId });
  return adaylar.length < 2 ? secim : { ...secim, adaylar };
}
// Katılan partili emirde lotların istasyondaki parçası, sayılan adımın adediyle; seçilen başta, sonra emrin kendi lotu.
async function islenebilirLotlar(db: Db, g: SayimLotuIstegi & { isEmriId: number; secilen: number }): Promise<SayimLotuAdayi[]> {
  const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
  const BIN = 1000;
  const girdiler: { malzemeId: number; statuId: number | null; miktar: bigint }[] = [...await adimGirdiPayi(db, g.uretimEmriId, g.isEmriId, BIN) ?? []];
  const gecen = await degismeyenParca(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId }, BigInt(BIN) * 1000n);
  if (gecen !== null) girdiler.push(gecen);
  const tasinan = girdiler.filter((x) => x.miktar > 0n && (g.emir.tasinanMalzeme === null || x.malzemeId === g.emir.tasinanMalzeme));
  if (konumId === null || tasinan.length === 0) return [];
  const lotlar = (await konumdakiLotlar(db, g.emir.emirler, konumId)).filter((l) => g.emir.tasinanMalzeme === null || l.malzemeId === g.emir.tasinanMalzeme);
  const secilen = await sorgular.refakatPartisiBul(db, g.secilen);
  if (secilen === null || secilen.uretimLotNo === null || !g.emir.emirler.includes(secilen.uretimEmriId)) return [];
  const sonuc: SayimLotuAdayi[] = [];
  for (const l of [{ id: secilen.id, lotNo: secilen.uretimLotNo }, ...lotlar.filter((x) => x.id !== secilen.id)]) {
    const duran = (await lottaDuran(db, l.id, konumId)).filter((b) => b.miktar > 0n && (b.kaliteDurumu === 'serbest' || b.kaliteDurumu === 'sartli'));
    // Yarım birim pay: parça başı miktar yuvarlanmışsa tek parça eksik görünmesin.
    const adetler = tasinan.map((x) => Number((2n * duran.filter((b) => b.malzemeId === x.malzemeId && b.statuId === x.statuId).reduce((t, b) => t + b.miktar, 0n) + 1n) * BigInt(BIN) / (2n * x.miktar)));
    sonuc.push({ id: l.id, lotNo: l.lotNo, adet: Math.min(...adetler) });
  }
  return sonuc;
}
// Lottan ayrılmış ve sayılan adımı bütünüyle geçmiş parça (kararla sonraki adıma giden) o adımın sayımına aday değildir. Ayrı gelmiş malzemenin
// lotu elenmez, hepsi geçmişse hiçbiri elenmez: sayımın lotunu yine sayan söyler.
async function islenecekLotlar<L extends { id: number }>(db: Db, g: { uretimEmriId: number; isEmriId: number; konumId: number }, lotlar: L[]): Promise<L[]> {
  const [adim, emir] = [await adimBilgisi(db, g.isEmriId), await uretimEmriOzeti(db, g.uretimEmriId)];
  const cikti = adimStatusu === null || adim === null || emir === null || emir.malzemeNo === null ? null : await adimStatusu(db, { malzemeNo: emir.malzemeNo, opNo: adim.opNo, uretimEmriId: g.uretimEmriId });
  if (cikti === null) return lotlar;
  const kokler = new Map<number, number>(), gecen = new Set<number>();
  for (const l of lotlar) {
    const duran = (await lottaDuran(db, l.id, g.konumId)).filter((b) => b.miktar > 0n);
    kokler.set(l.id, (await sorgular.lotunKoku(db, l.id)) ?? l.id);
    if (duran.length > 0 && duran.every((b) => b.statuId === cikti)) gecen.add(l.id);
  }
  return lotlar.filter((l) => !gecen.has(l.id) || !lotlar.some((x) => !gecen.has(x.id) && kokler.get(x.id) === kokler.get(l.id)));
}
// Konumdaki açık, çalışılan lotlar; emirlerin veriliş sırasıyla, emrin içinde eskiden yeniye.
async function konumdakiLotlar(db: Db, emirler: readonly number[], konumId: number): Promise<{ id: number; malzemeId: number; lotNo: string; uretimEmriId: number }[]> {
  const lotlar: { id: number; malzemeId: number; lotNo: string; uretimEmriId: number }[] = [];
  for (const id of await sorgular.konumdakiEmirLotlari(db, [...emirler], konumId)) {
    const r = await sorgular.refakatPartisiBul(db, id);
    if (r !== null && r.uretimLotNo !== null && r.durum === 'acik' && r.birlestigiRefakatPartisiId === null && !karantinaLotuMu(r.uretimLotNo) && !hurdaLotuMu(r.uretimLotNo)) {
      lotlar.push({ id: r.id, malzemeId: r.malzemeId, lotNo: r.uretimLotNo, uretimEmriId: r.uretimEmriId });
    }
  }
  return lotlar.sort((a, b) => emirler.indexOf(a.uretimEmriId) - emirler.indexOf(b.uretimEmriId) || a.id - b.id);
}
// Parti sayılırken elde kalan ana iş kartı okutulmuştur; partinin tek lotu varsa sayım onundur, yoksa kart bugünkü gibi reddedilir. Hatalı
// parçanın kolu parti değildir: parçası karardan sonra kendi kartıyla gelir, üst işin kartı onu göstermez.
async function ustIsinKarti(db: Db, uretimEmriId: number, kartId: number): Promise<SayimLotu | null> {
  const kart = await sorgular.etkinRefakatPartisiBul(db, kartId);
  if (kart === null || kart.uretimLotNo === null || kart.uretimEmriId === uretimEmriId || !(await emirAilesi(db, [uretimEmriId])).ustleri(uretimEmriId).includes(kart.uretimEmriId)) return null;
  if ((await hataliKolKararlari(db, [uretimEmriId])).length > 0) return null;
  const kendi = await sorgular.islerinAcikLotlari(db, [uretimEmriId]);
  const lot = kendi.length === 1 ? await sorgular.refakatPartisiBul(db, kendi[0]!) : null;
  return lot === null ? null : { refakatPartisiId: lot.id, uyari: anaIsKartiOkutuldu(kart.uretimLotNo, lot.uretimLotNo!) };
}
async function altParcaninLotu(db: Db, g: SayimLotuIstegi, konumId: number, malzemeId: number): Promise<DoganLot | null> {
  if (g.artan === undefined || (await adimBilgisi(db, g.artan.isEmriId))?.sonAdim !== false) return null;
  if (!((await adimGirdiPayi(db, g.uretimEmriId, g.artan.isEmriId, 1)) ?? []).some((x) => x.malzemeId === malzemeId && x.statuId === null)) return null;
  const oku = async (): Promise<bigint> => (await uretimGirdiKaynaklari(db, malzemeId, null, konumId, g.uretimEmriId))
    .reduce((t, k) => (k.konumId === konumId && k.partiEmriId !== null && k.partiEmriId !== g.uretimEmriId && binde(k.serbest) > 0n ? t + binde(k.serbest) : t), 0n);
  if (await oku() === 0n) return null;
  await sorgular.emirLotKilidi(db, g.uretimEmriId);
  const miktar = await oku();
  return miktar === 0n ? null : lotDogur(db, g.kisiId, { adimId: null, konumId, malzemeId, partiId: null, uretimEmriId: g.uretimEmriId, miktar });
}
export const altParcaLotuAcildi = (no: string): string => `Alt parça için malzeme kartı ${no} açıldı; Etiket Merkezi'nden basın.`;
async function sayimLotuSecimi(db: Db, g: SayimLotuIstegi): Promise<SayimLotu> {
  const emir = g.emir;
  const kartId = g.refakatPartisiId === null ? null : await bugunkuLot(db, g.uretimEmriId, g.refakatPartisiId, emir.katilan);
  const ayni = { refakatPartisiId: kartId, uyari: null };
  if (!emir.lotlu) {
    // İş akışa ilk sayımla da girer; aynı işlemde yazılan sonraki sayım akışı burada taze görür.
    const yeri = kartId !== null || g.artan === undefined ? null : await sorgular.istasyonKonumu(db, g.istasyonId);
    if (yeri === null || !(await sistemAyariOku(db, 'stok.uretim-lotu-akisi'))) return ayni;
    const taze = await sorgular.emirLotAkisinda(db, g.uretimEmriId) ? await sayimEmri(db, g.uretimEmriId, emir.katilan) : emir;
    const bekleyen = await bekleyenLot(db, { ...g, emir: taze }, yeri);
    return bekleyen === null ? ayni : { refakatPartisiId: bekleyen.id, uyari: bekleyen.uyari, sistemden: true };
  }
  const ustun = kartId === null ? null : await ustIsinKarti(db, g.uretimEmriId, kartId);
  if (ustun !== null) return ustun;
  // Okutulan kart yan malzemenin lotuysa sayım yine taşınan malzemenin lotuna yazılır: sayım, sarf ve parça aynı lotta kalır.
  if (kartId !== null) {
    const okutulan = await sorgular.refakatPartisiBul(db, kartId);
    if (emir.tasinanMalzeme === null || okutulan === null || okutulan.uretimLotNo === null || okutulan.durum !== 'acik' || okutulan.birlestigiRefakatPartisiId !== null
      || !emir.emirler.includes(okutulan.uretimEmriId) || okutulan.malzemeId === emir.tasinanMalzeme) return ayni;
  }
  const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
  if (konumId === null) return ayni;
  const hepsi = await konumdakiLotlar(db, emir.emirler, konumId);
  const tasinanlar = hepsi.filter((a) => a.malzemeId === emir.tasinanMalzeme);
  if (tasinanlar.length === 0 && kartId === null && emir.tasinanMalzeme !== null) {
    const dogan = await altParcaninLotu(db, g, konumId, emir.tasinanMalzeme);
    if (dogan !== null) return { refakatPartisiId: dogan.id, uyari: altParcaLotuAcildi(dogan.lotNo), sistemden: true };
  }
  if (tasinanlar.length === 0 && kartId === null) {
    const bekleyen = await bekleyenLot(db, g, konumId);
    if (bekleyen !== null) return { refakatPartisiId: bekleyen.id, uyari: bekleyen.uyari, sistemden: true };
  }
  if (hepsi.length === 0 || (kartId !== null && tasinanlar.length === 0)) return ayni;
  // 4706: yan malzemenin birden çok lotu sayımı durdurmaz; başlatmada seçilen lot önce düşer (baslatmaPartileri).
  const duranlar = tasinanlar.length > 0 ? tasinanlar : hepsi;
  const secilecek = lotlariSec(duranlar, null).belirsiz.length === 0 || g.artan === undefined ? duranlar : await islenecekLotlar(db, { ...g, isEmriId: g.artan.isEmriId, konumId }, duranlar);
  const { belirsiz } = lotlariSec(secilecek, null);
  if (belirsiz.length === 0) return { refakatPartisiId: secilecek[0]!.id, uyari: null, sistemden: true };
  const adaylar = hepsi.filter((a) => belirsiz.some((b) => b.id === a.id));
  if (g.operator) throw dogrulama(sayimLotuSec(adaylar.map((a) => a.lotNo)), 'refakatPartisiId');
  const yeten = g.yeten === undefined ? null : await g.yeten(adaylar.map((a) => a.id));
  const ilk = adaylar.find((a) => a.id === yeten) ?? adaylar[0]!;
  await denetimYaz(db, {
    kisiId: g.kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/sayim-lotu', parametre: {}, modul: 'stok',
    govde: { uretimEmriId: g.uretimEmriId, istasyonId: g.istasyonId, secilen: ilk.lotNo, adaylar: adaylar.map((a) => a.lotNo), neden: yeten === null ? 'kartsız sayım, en eski lot' : 'kartsız eksi sayım, en eski yeten lot' },
  });
  return { refakatPartisiId: ilk.id, uyari: yeten === null ? sayimLotuKendiliginden(ilk.lotNo) : sayimLotuYeten(ilk.lotNo), sistemden: true, ...(g.yeten !== undefined && yeten === null ? { yetmedi: true as const } : {}) };
}

// Hazırlanan istek (D2 'hazirlandi'), listenin o emre o malzemede doğurduğu lotların hiçbiri hazırlık konumunda kalmayınca 'teslim' olur
// (Risk D4 koşul A: olaydan değil bakiyeden). Lot hazırlık konumundan çıkan her yolda (teslim alma, elle taşıma) çağrılır. İstek satırları
// lot kilidinin hemen arkasında, bakiyeden önce kilitlenir (Test D4a, Risk D4 notu 1): aynı isteğin iki lotu aynı anda çıkarsa ikinci
// işlem birincinin bitmesini bekler ve kalan lotu güncel bakiyeden görür; yoksa ikisi de ötekinin lotunu hazırlıkta sayar, istek asılı kalır.
export interface HazirlikIstekleri { toplamaId: number; konumId: number; uretimEmriId: number; malzemeId: number; istekler: IstekHam[] }
export async function hazirlikIstekleriniKilitle(db: Db, partiId: number | null, kaynakKonumId: number): Promise<HazirlikIstekleri | null> {
  const l = partiId === null ? null : await sorgular.partininUretimLotu(db, partiId);
  if (l === null || l.toplamaId === null) return null;
  const hedef = await sorgular.toplamaHedefi(db, l.toplamaId);
  if (hedef === null || hedef.konumId !== kaynakKonumId) return null;
  const istekler = (await sorgular.toplamaIstekleri(db, l.toplamaId, true))
    .filter((i) => i.durum === 'hazirlandi' && i.uretimEmriId === l.uretimEmriId && i.malzemeId === l.malzemeId);
  return istekler.length === 0 ? null : { toplamaId: l.toplamaId, konumId: kaynakKonumId, uretimEmriId: l.uretimEmriId, malzemeId: l.malzemeId, istekler };
}
export async function hazirlikIstekleriniKapat(db: Db, kisiId: number, h: HazirlikIstekleri | null): Promise<void> {
  if (h === null || await sorgular.hazirliktaLotKaldiMi(db, h)) return;
  for (const i of h.istekler) {
    const gecti = await sorgular.istekGecir(db, i.id, i.surum, { kaynaklar: ['hazirlandi'], durum: 'teslim', karsilanan: i.karsilanan, kapatanKisiId: kisiId });
    if (!gecti) throw cakisma(`${i.no} değişti; yeniden deneyin.`);
  }
}

// ---- D6: elle birleştirme (KURGU 4620 madde 2 a, 6, T4, T9; Risk D6 plan koşul 1-4) -------------------------------------------------
// Yeni lot en küçük kimlikli lotun (-W varsa ana emrin en küçük lotunun) kökünden yeni harf alır; her malzemede yeni parti, her eski lot partisinden aynı yer, statü ve
// kalitede tek transfer; eski lotlar "birleşti" (kart okutulunca birleştiği lot açılır), soyda lot başına bir 'birlesme' satırı.
// Kilit sırası (T4, Risk K2; D7c2b): lotların emirleri artan (paylaşımlı) -> bütün kökler artan -> bütün lotlar artan -> seçilen kökün sayacı
// -> bakiye satırları -> emir işlem kilidi.
interface BirlesmeDurumu { lotlar: BirlesecekLot[]; adetler: Map<number, number | null>; partiler: Map<number, { partiId: number; malzemeId: number }[]>; rework: ReworkKatilimi | undefined }
async function birlesmeDurumu(db: Db, idler: readonly number[]): Promise<BirlesmeDurumu> {
  const ham = await sorgular.birlesmeLotlari(db, idler);
  if (ham.length !== new Set(idler).size) throw bulunamadi('Üretim lotu bulunamadı.');
  const lotlar: BirlesecekLot[] = [];
  const partiler = new Map<number, { partiId: number; malzemeId: number }[]>();
  const hedefler = new Map<number, number | null>();
  for (const h of ham) {
    const ps = await sorgular.lotPartileri(db, h.id);
    partiler.set(h.id, ps);
    const stok = [];
    for (const p of ps) stok.push({ malzemeId: p.malzemeId, satirlar: (await sorgular.lotBakiyeleri(db, p.partiId)).map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) })) });
    if (h.toplamaId !== null && !hedefler.has(h.toplamaId)) hedefler.set(h.toplamaId, (await sorgular.toplamaHedefi(db, h.toplamaId))?.konumId ?? null);
    const hedef = h.toplamaId === null ? null : hedefler.get(h.toplamaId) ?? null;
    const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, h.id);
    lotlar.push({
      ...h, yoldaki: yoldaki?.no ?? null, stok,
      hazirlikta: hedef !== null && stok.some((s) => s.satirlar.some((b) => b.miktar > 0n && b.konumId === hedef)),
    });
  }
  return { lotlar, adetler: await sorgular.lotKalanAdetleri(db, ham.map((h) => h.id)), partiler, rework: await reworkKatilimi(db, lotlar) };
}
// D7c2b: seçimde -W varsa ana emre katılmış kollar ve lotların son adımları (elleBirlestir'de kök ve lot kilitlerinden sonra okunur).
// -W'nin son adımı yalnız kendi sağlam sayımıdır: üstünden (-K, ana lot) devralınmaz; hatalı parça o adımı yeniden yapmadan ana lotla
// aynı yerde sayılmaz (devralınsa ana lot ilerledikçe -W de ilerlemiş görünürdü).
async function reworkKatilimi(db: Db, lotlar: readonly BirlesecekLot[]): Promise<ReworkKatilimi | undefined> {
  const rework = lotlar.filter((l) => kaliteLotu(l.lotNo, l.kaliteKarari) === 'rework');
  if (rework.length === 0) return undefined;
  const ana = birlesmeUstu(lotlar);
  const katilan = await emrinBirlesmisKollari(db, ana.uretimEmriId);
  const digerleri = await lotSonAdimlari(db, lotlar.filter((l) => !rework.includes(l)).map((l) => l.id));
  const emirler = [...new Set([ana.uretimEmriId, ...katilan, ...rework.map((l) => l.uretimEmriId)])];
  const kendi = new Map((await lotlarinSonAdimi(db, emirler, rework.map((l) => l.id))).map((a) => [a.refakatPartisiId, a.opNo]));
  return {
    katilanEmirler: new Set(katilan),
    sonAdimlar: new Map([
      ...[...digerleri].map(([id, a]) => [id, { opNo: a.sonAdim?.opNo ?? null, belirsiz: a.belirsiz }] as const),
      ...rework.map((l) => [l.id, { opNo: kendi.get(l.id) ?? null, belirsiz: false }] as const),
    ]),
  };
}
const lotToplami = (l: BirlesecekLot, malzemeId: number): bigint =>
  l.stok.filter((s) => s.malzemeId === malzemeId).flatMap((s) => s.satirlar).reduce((t, b) => t + (b.miktar > 0n ? b.miktar : 0n), 0n);
async function birlesikAdet(db: Db, d: BirlesmeDurumu): Promise<number | null> {
  const adetler = d.lotlar.map((l) => d.adetler.get(l.id) ?? null);
  if (adetler.every((a) => a !== null)) return adetler.reduce((t, a) => t + a!, 0);
  const l = birlesmeUstu(d.lotlar);
  const toplam = d.lotlar.reduce((t, x) => t + lotToplami(x, l.malzemeId), 0n);
  return kartAdedi(db, l.uretimEmriId, l.malzemeId, toplam > 0n ? bindenMetin(toplam) : null);
}
const yerKodu = async (db: Db, l: BirlesecekLot): Promise<string | null> => {
  const b = l.stok.flatMap((s) => s.satirlar).find((x) => x.miktar > 0n);
  return b === undefined ? null : (await sorgular.konumBul(db, b.konumId))?.kod ?? null;
};
const sahipEngeli = (db: Db, d: BirlesmeDurumu): Promise<string | null> => birlesmeSahipEngeli(db, d.lotlar.map((l) => ({
  lotNo: l.lotNo, hamPartileri: (d.partiler.get(l.id) ?? []).filter((p) => l.stok.some((s) => s.malzemeId === p.malzemeId && s.satirlar.some((b) => b.miktar > 0n && b.statuId === null))).map((p) => p.partiId),
})));
// Birleştirme penceresi (GET, kilitsiz): seçilen lotlar, doğacak numara, toplam ve engel.
export async function birlesmeOnizleme(db: Db, idler: readonly number[]): Promise<UretimLotuBirlesmeCevabi> {
  if (new Set(idler).size !== idler.length) throw dogrulama('Aynı lot iki kez seçildi.', 'idler');
  const d = await birlesmeDurumu(db, idler);
  const engel = birlesmeEngeli(d.lotlar, d.rework);
  const sahipten = engel === null ? await sahipEngeli(db, d) : null;
  const ilk = birlesmeUstu(d.lotlar);
  const kok = await sorgular.kokSayaclariKilitle(db, ilk.kokId, false);
  const ek = kok === null ? null : sonrakiEk(kok, 'birlesme');
  const lotlar = [];
  for (const l of d.lotlar) lotlar.push({ id: l.id, lotNo: l.lotNo, adet: d.adetler.get(l.id) ?? null, miktar: bindenMetin(lotToplami(l, ilk.malzemeId)), konumKod: await yerKodu(db, l) });
  return {
    lotlar, sonrakiNo: ek?.tamam === true ? lotNoEkli(kok!.lotNo, ek.ek) : null,
    miktar: bindenMetin(d.lotlar.reduce((t, l) => t + lotToplami(l, ilk.malzemeId), 0n)), adet: await birlesikAdet(db, d),
    engel: engel?.ileti ?? sahipten ?? (ek !== null && !ek.tamam ? ek.neden : null),
    birim: (await malzemeOzeti(db, ilk.malzemeId))?.birim ?? null,
  };
}
export async function elleBirlestir(db: Db, kisiId: number, idler: readonly number[]): Promise<{ yeni: { id: number; lotNo: string; adet: number | null }; birlesenler: string[] }> {
  if (new Set(idler).size !== idler.length) throw dogrulama('Aynı lot iki kez seçildi.', 'idler');
  // 4620 D7c2b (Risk koşul 1): önce lotların emirleri (paylaşımlı); sayım emri FOR UPDATE kilitleyip lotu kilitler, aynı sıra.
  await lotBirlesmesiIcinEmirleriKilitle(db, [...new Set((await sorgular.birlesmeLotlari(db, idler)).map((l) => l.uretimEmriId))]);
  const kokSet = new Set<number>();
  for (const id of idler) kokSet.add((await sorgular.lotunKoku(db, id)) ?? id);
  const kokler = [...kokSet].sort((a, b) => a - b);
  for (const k of kokler) await sorgular.refakatPartisiBul(db, k, true);
  for (const id of [...idler].sort((a, b) => a - b)) await sorgular.refakatPartisiBul(db, id, true);
  const d = await birlesmeDurumu(db, idler);
  const engel = birlesmeEngeli(d.lotlar, d.rework);
  if (engel !== null) throw engel.cakisma ? cakisma(engel.ileti) : dogrulama(engel.ileti, 'idler');
  const sahipten = await sahipEngeli(db, d);
  if (sahipten !== null) throw cakisma(sahipten);
  const ust = birlesmeUstu(d.lotlar);
  const kok = await sorgular.kokSayaclariKilitle(db, ust.kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'idler');
  const ek = sonrakiEk(kok, 'birlesme');
  if (!ek.tamam) throw dogrulama(ek.neden, 'idler');
  await sorgular.kokSayaclariYaz(db, ust.kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  // Bakiye satırları tek seferde sıralı kilitlenir (eski partiler; yeni partiler henüz yok).
  const kaynaklar = d.lotlar.flatMap((l) => (d.partiler.get(l.id) ?? []).flatMap((p) => {
    const s = l.stok.find((x) => x.malzemeId === p.malzemeId)?.satirlar.find((b) => b.miktar > 0n);
    return s === undefined ? [] : [{ lot: l, malzemeId: p.malzemeId, partiId: p.partiId, konumId: s.konumId, statuId: s.statuId, kalite: s.kaliteDurumu as KaliteDurumu, miktar: s.miktar }];
  }));
  await siraliKilitle(db, ...kaynaklar.map((k) => ({ malzemeId: k.malzemeId, konumId: k.konumId, partiId: k.partiId, statuId: k.statuId, kaliteDurumu: k.kalite })));
  for (const k of kaynaklar) await serbestDenetle(db, k.malzemeId, k.konumId, k.partiId, k.statuId, bindenMetin(k.miktar), 'birleştirilemez', 'serbest', k.kalite);
  const adet = await birlesikAdet(db, d);
  const id = await sorgular.cocukLotAc(db, { ustId: ust.id, kokId: ust.kokId, ek: ek.ek, lotNo, kisiId, adet, uretimEmriId: ust.uretimEmriId });
  const yeniPartiler = new Map<number, number>();
  for (const malzemeId of [...new Set(kaynaklar.map((k) => k.malzemeId))].sort((a, b) => a - b)) {
    yeniPartiler.set(malzemeId, await lotPartisiSagla(db, kisiId, { id, lotNo, uretimEmriId: ust.uretimEmriId, malzemeId: ust.malzemeId }, malzemeId));
  }
  for (const k of kaynaklar) {
    await lotaDevret(db, kisiId, { malzemeId: k.malzemeId, konumId: k.konumId, kaynakParti: k.partiId, hedefParti: yeniPartiler.get(k.malzemeId)!, miktar: bindenMetin(k.miktar), uretimEmriId: ust.uretimEmriId, lotNo, statuId: k.statuId, kalite: k.kalite });
  }
  for (const l of d.lotlar) {
    await sorgular.soyYaz(db, { ustId: l.id, altId: id, tur: 'birlesme', miktar: bindenMetin(birlesmeSoyMiktari(l)), kisiId });
    if (await sorgular.refakatBirlestir(db, l.id, id) === null) throw cakisma(`${l.lotNo}: lot az önce değişti; yeniden deneyin.`);
  }
  return { yeni: { id, lotNo, adet }, birlesenler: d.lotlar.map((l) => l.lotNo) };
}
// Lotun soyu (Stok Merkezi > Üretim lotları alt kısmı).
export async function uretimLotuSoyu(db: Db, lotId: number): Promise<UretimLotuSoyuCevabi> {
  const l = await sorgular.refakatPartisiBul(db, lotId);
  if (l === null || l.uretimLotNo === null) throw bulunamadi('Üretim lotu bulunamadı.');
  const satirlar = await sorgular.lotSoyu(db, lotId);
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.flatMap((s) => (s.kisiId === null ? [] : [s.kisiId])))]);
  const birlestigi = l.birlestigiRefakatPartisiId === null ? null : await sorgular.refakatPartisiBul(db, l.birlestigiRefakatPartisiId);
  return {
    lotNo: l.uretimLotNo, birlestigi: birlestigi === null ? null : { id: birlestigi.id, lotNo: birlestigi.uretimLotNo },
    satirlar: satirlar.map((s) => ({ yon: s.yon, lotId: s.lotId, lotNo: s.lotNo, tur: s.tur, miktar: s.miktar, kisiAd: s.kisiId === null ? null : kisiler.get(s.kisiId) ?? null, zaman: s.zaman })),
  };
}

// ---- D8: lot kartının yeniden basımı ve Kalite Merkezi lot numarası (KURGU 8, 164; Risk D8 koşul 2-3) ---------------------------------
// Kart aynı lotun kartıdır (aynı numara ve QR); yeni lot ya da kayıt açılmaz, iz uç denetim kaydındadır. Birleşmiş lotun kartı basılmaz
// (okutulunca birleştiği lot açılır), iptal lotunki de. Stoksuz açık lot (örn. payı olmayan -W) basılır: kart parçayla birlikte yürür.
export async function lotKartiYenidenBas(db: Db, id: number): Promise<RefakatPartisiKartiCevabi> {
  const l = await sorgular.refakatPartisiBul(db, id);
  if (l === null || l.uretimLotNo === null) throw bulunamadi('Üretim lotu bulunamadı.');
  if (l.durum === 'iptal') throw cakisma(`${l.uretimLotNo} iptal edilmiş; kartı basılmaz.`);
  if (l.birlestigiRefakatPartisiId !== null) {
    const b = await sorgular.refakatPartisiBul(db, l.birlestigiRefakatPartisiId);
    throw cakisma(`${l.uretimLotNo} lotu ${b?.uretimLotNo ?? 'başka lota'} birleşti; onun kartını basın.`);
  }
  return refakatPartisiKarti(db, id);
}
export async function hataliKayitLotlari(db: Db, kayitIdler: readonly number[]): Promise<Map<number, { karantina: string | null; dogan: string | null; kaynak: string | null }>> {
  return new Map((await sorgular.hataliKayitLotlari(db, kayitIdler)).map((r) => [r.kayitId, { karantina: r.karantina, dogan: r.dogan, kaynak: r.kaynak }]));
}
// 4694: hatalı ayrılınca kalan sağlamların bugünkü lotu ve adedi (kalitenin inceleme formu).
export async function hataliSaglamLotu(db: Db, kayitId: number): Promise<{ lotNo: string; adet: number | null } | null> {
  const lot = await sorgular.hataliSaglamLotu(db, kayitId);
  return lot === null ? null : { lotNo: lot.lotNo, adet: (await sorgular.lotKalanAdetleri(db, [lot.id])).get(lot.id) ?? null };
}


// ---- D7d3: sahipsiz lotu yeni emre bağlama (KURGU 4620 madde 9 a; Risk D7d3 plan koşul 1-4, rezerve koşul 1-4) -------------------------
// Emri biten ya da iptal olan lot, aynı ürün, rota ve mamul revizyonundaki açık emre devredilir: kökün harf sayacından yeni ek, hedef
// emirde yeni kart ve partiler, aynı yerde tek transfer, soy 'devir', eski lot "birleşti" (eski kart yeni lota yönlenir). Eski parti ve
// eski emrin kaydı yeniden yazılmaz. Hedef emrin önceki adımlarına sayım yazılmaz; ayrımı sayımla aynı biçimde kayar: lotun statülü stoğu
// hedefe ayrılır, hedefin statüsüz ayrımı lot adedinin bitirdiği adımlardaki payı kadar (en çok mevcut kadar) düşer.
// Kilit sırası (D6, D7c2b ile aynı): iki emir artan (paylaşımlı) -> kök -> lot -> kök sayacı -> bakiye satırları -> rezerve (malzeme artan)
// -> emir işlem kilidi.
const ACIK_DURUMLAR: readonly string[] = EMIR_DURUMLARI.filter((d) => d !== 'bitti' && d !== 'iptal');
// Lotların toplu okunabilen bilgisi: sahipsiz lot listesi satın almanın ön talebinde ve emrin sayfasında da okunur (5151), lot başına sorgu azalır.
async function devirOnbilgisi(db: Db, lotIdler: readonly number[]) {
  const hamlar = new Map((await sorgular.birlesmeLotlari(db, lotIdler)).map((h) => [h.id, h]));
  const emirler = [...hamlar.values()].map((h) => h.uretimEmriId);
  return {
    hamlar, ozetler: await uretimEmriOzetleri(db, emirler), durumlar: await emirDurumlari(db, emirler), adetler: await sorgular.lotKalanAdetleri(db, [...hamlar.keys()]),
  };
}
async function devirLotu(db: Db, lotId: number, onbilgi?: Awaited<ReturnType<typeof devirOnbilgisi>>): Promise<{ ham: BirlesecekLot; lot: DevredilecekLot; adet: number | null; partiler: { partiId: number; malzemeId: number }[] } | null> {
  const { hamlar, ozetler, durumlar, adetler } = onbilgi ?? await devirOnbilgisi(db, [lotId]);
  const h = hamlar.get(lotId);
  if (h === undefined) return null;
  const partiler = await sorgular.lotPartileri(db, h.id);
  const stok = [];
  let rezerveli = false;
  for (const p of partiler) {
    const satirlar = (await sorgular.lotBakiyeleri(db, p.partiId)).map((b) => ({ konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.miktar) }));
    for (const b of satirlar.filter((x) => x.miktar > 0n)) {
      if (binde(await sorgular.yoldaAyrilan(db, p.malzemeId, b.konumId, p.partiId, b.statuId, b.kaliteDurumu as KaliteDurumu)) > 0n) rezerveli = true;
    }
    stok.push({ malzemeId: p.malzemeId, satirlar });
  }
  const yoldaki = (await sorgular.uretimLotuYoldakiTeslimi(db, h.id))?.no ?? null;
  const durum = durumlar.get(h.uretimEmriId);
  const ham: BirlesecekLot = { ...h, yoldaki, stok, hazirlikta: false };
  return {
    ham, adet: adetler.get(h.id) ?? null, partiler,
    lot: {
      lotNo: h.lotNo, durum: h.durum, birlesti: h.birlesti, kaliteKarari: h.kaliteKarari, yoldaki, rezerveli, stok,
      emirAcik: durum === undefined ? null : ACIK_DURUMLAR.includes(durum), urunMalzemeNo: ozetler.get(h.uretimEmriId)?.malzemeNo ?? null,
      rotaRevizyonuId: h.rotaRevizyonuId, mamulRevizyonu: h.mamulRevizyonu,
    },
  };
}
// Lotun son adımı kendi emrinde yoksa lot üst işten o hâliyle gelmiştir; emrin bütün adımları önündedir.
function sonrasiVar(emrinAdimlari: readonly EmirAdimi[], opNo: number | null): boolean {
  const adimlar = siraliAdimlar(emrinAdimlari), son = adimlar.find((a) => a.opNo === opNo);
  return son === undefined || adimlar.some((a) => butunOnculler(adimlar, a).has(son.id));
}
const devirAdimi = async (db: Db, lotId: number, sonAdimlar?: Awaited<ReturnType<typeof lotSonAdimlari>>) => {
  const a = (sonAdimlar ?? await lotSonAdimlari(db, [lotId])).get(lotId);
  return { opNo: a?.sonAdim?.opNo ?? null, belirsiz: a?.belirsiz ?? false };
};

// Sahipsiz lotlar (GET /stok/uretim-lotlari/sahipsiz; D7d2 MRP de okur): emri açık olmayan, stoklu numaralı lotlar ve lota ait bağlama
// engeli (null: bağlanabilir). Emri açık lot sahipsiz değildir, listede yoktur (bağlanan lot hedef emirde açık olduğundan bir daha görünmez).
export const SAHIPSIZ_LOT_SINIRI = 500;
export async function sahipsizUretimLotlari(db: Db, urunMalzemeNo?: number | null): Promise<SahipsizUretimLotlariCevabi> {
  return { lotlar: (await sahipsizLotHalleri(db, urunMalzemeNo)).map(({ haller: _haller, ...l }) => l) };
}
// Aynı liste, parçanın hâlleriyle: Malzeme İhtiyacı lotu alabilecek işi hâlden bulur.
export async function sahipsizLotHalleri(db: Db, urunMalzemeNo?: number | null): Promise<(SahipsizUretimLotlariCevabi['lotlar'][number] & { haller: number[] })[]> {
  const lotlar: (SahipsizUretimLotlariCevabi['lotlar'][number] & { haller: number[] })[] = [];
  const adaylar = (await sorgular.sahipsizAdayLotlar(db, SAHIPSIZ_LOT_SINIRI)).map((x) => x.id);
  if (adaylar.length === 0) return lotlar;
  const onbilgi = await devirOnbilgisi(db, adaylar);
  const sonAdimlar = await lotSonAdimlari(db, adaylar);
  const emirler = new Map<number, EmirAdimi[]>();
  for (const a of await emirAdimlari(db, [...onbilgi.hamlar.values()].map((h) => h.uretimEmriId))) emirler.set(a.uretimEmriId, [...emirler.get(a.uretimEmriId) ?? [], a]);
  for (const id of adaylar) {
    const d = await devirLotu(db, id, onbilgi);
    if (d === null || d.lot.emirAcik !== false) continue;
    if (urunMalzemeNo != null && d.lot.urunMalzemeNo !== urunMalzemeNo) continue;
    const adim = await devirAdimi(db, id, sonAdimlar);
    const engel = lotDevirEngeli(d.lot, adim, sonrasiVar(emirler.get(d.ham.uretimEmriId) ?? [], adim.opNo));
    const dolu = d.lot.stok.flatMap((s) => s.satirlar.filter((b) => b.miktar > 0n).map((b) => ({ ...b, malzemeId: s.malzemeId })));
    const kart = dolu.filter((b) => b.malzemeId === d.ham.malzemeId);
    const kaliteler = new Set(dolu.map((b) => b.kaliteDurumu));
    lotlar.push({
      id, lotNo: d.ham.lotNo, uretimEmriId: d.ham.uretimEmriId, urunMalzemeNo: d.lot.urunMalzemeNo, rotaRevizyonuId: d.ham.rotaRevizyonuId,
      mamulRevizyonu: d.ham.mamulRevizyonu, sonOpNo: adim.opNo, belirsiz: adim.belirsiz, adet: d.adet,
      malzemeId: d.ham.malzemeId, miktar: bindenMetin((kart.length > 0 ? kart : dolu).reduce((t, b) => t + b.miktar, 0n)),
      statulu: dolu.length > 0 && dolu.every((b) => b.statuId !== null),
      kalite: kaliteler.size === 1 ? [...kaliteler][0] as KaliteDurumu : null, engel: engel?.ileti ?? null,
      haller: [...new Set(dolu.flatMap((b) => (b.statuId === null ? [] : [b.statuId])))],
    });
  }
  return lotlar;
}

export interface EmreBaglamaSonucu { yeni: { id: number; lotNo: string }; sonOpNo: number | null; uyari: string }
// artanVerebilir: çağıranın bitmiş işten artan parçayı başka işe verme yetkisi (4985).
export async function lotuEmreBagla(db: Db, kisiId: number, lotId: number, hedefId: number, artanVerebilir: boolean): Promise<EmreBaglamaSonucu> {
  const on = (await sorgular.birlesmeLotlari(db, [lotId]))[0];
  if (on === undefined) throw bulunamadi('Üretim lotu bulunamadı.');
  const hedef = await uretimEmriOzeti(db, hedefId);
  if (hedef === null) throw bulunamadi('Üretim emri bulunamadı.');
  await lotBirlesmesiIcinEmirleriKilitle(db, [...new Set([on.uretimEmriId, hedefId])].sort((a, b) => a - b));
  await lotKilitle(db, lotId);
  const kok = await sorgular.kokSayaclariKilitle(db, on.kokId);
  if (kok === null) throw dogrulama('Lotun kökü bulunamadı.', 'uretimEmriId');
  // Bakiye satırları önce bulunur, sıralı kilitlenir; engel ve taşınan miktar kilitten sonra yeniden okunur (Risk koşul 1).
  const ilk = await devirLotu(db, lotId);
  if (ilk === null) throw bulunamadi('Üretim lotu bulunamadı.');
  await siraliKilitle(db, ...ilk.partiler.flatMap((p) => (ilk.lot.stok.find((s) => s.malzemeId === p.malzemeId)?.satirlar ?? []).filter((b) => b.miktar > 0n)
    .map((b) => ({ malzemeId: p.malzemeId, konumId: b.konumId, partiId: p.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu as KaliteDurumu }))));
  const d = (await devirLotu(db, lotId))!;
  const adim = await devirAdimi(db, lotId);
  const hedefDurum = (await emirDurumlari(db, [hedefId])).get(hedefId);
  const hedefRev = hedef.parcaRevizyonKodu ?? (hedef.malzemeNo === null ? null : await partiRevizyonu(db, hedef.malzemeNo));
  const haller = [...new Set(d.lot.stok.flatMap((s) => s.satirlar.filter((b) => b.miktar > 0n && b.statuId !== null).map((b) => b.statuId!)))];
  const beklenen = haller.length === 0 ? null : await beklenenHaller(db, [d.ham.uretimEmriId, hedefId]);
  const engel = lotDevirEngeli(d.lot, adim, sonrasiVar(await emirAdimlari(db, [d.ham.uretimEmriId]), adim.opNo))
    ?? hedefDevirEngeli(d.lot, { acik: hedefDurum !== undefined && ACIK_DURUMLAR.includes(hedefDurum), urunMalzemeNo: hedef.malzemeNo, rotaRevizyonuId: hedef.kaynakRotaRevizyonId, mamulRevizyonu: hedefRev }, beklenen === null ? null : {
      beklemiyor: haller.every((x) => beklenen.get(hedefId)!.has(x)) ? null : beklemiyorIletisi(hedef.emirNo),
      ayniNumara: haller.every((x) => haldeAyniNumara(beklenen, d.ham.uretimEmriId, hedefId, x)),
    });
  if (engel !== null) throw engel.cakisma ? cakisma(engel.ileti) : dogrulama(engel.ileti, 'uretimEmriId');
  if (!artanVerebilir && (await kapananAileler(db, [d.ham.uretimEmriId])).length > 0) throw yetkiYok(`${d.ham.lotNo}: lot bitmiş işten arttı; Planlama onayı gerekir.`);
  const mal = await artaniSahibininIsineVer(db, d.ham.uretimEmriId, hedefId);
  const ek = sonrakiEk(kok, 'bolme');
  if (!ek.tamam) throw dogrulama(ek.neden, 'uretimEmriId');
  const kaynaklar = d.partiler.flatMap((p) => {
    const b = d.lot.stok.find((s) => s.malzemeId === p.malzemeId)?.satirlar.find((x) => x.miktar > 0n);
    return b === undefined ? [] : [{ malzemeId: p.malzemeId, partiId: p.partiId, konumId: b.konumId, statuId: b.statuId, kalite: b.kaliteDurumu as KaliteDurumu, miktar: b.miktar }];
  });
  for (const k of kaynaklar) await hatalisizLotOlsun(db, { ...k, kaliteDurumu: k.kalite }, k.miktar);
  // Rezerve (Risk rezerve koşul 1-4): malzemeler artan, bakiyeden sonra. Lotun statülü stoğu başka açık emre ayrılmışsa durur (çift sayım);
  // kapalı eski emrin ayrımına dokunulmaz (açık emir ayrımı sayılmaz).
  const statululer = kaynaklar.filter((k) => k.statuId !== null);
  const pay = await statusuzPay(db, lotId, hedefId, adim.opNo, d.adet);
  const rezerveMalzemeleri = [...new Set([...statululer.map((k) => k.malzemeId), ...pay.keys()])].sort((a, b) => a - b);
  for (const m of rezerveMalzemeleri) await sorgular.rezerveKilidi(db, m);
  const kayitlar: { malzemeId: number; statuId: number | null; uretimEmriId: number; tur: 'ayir' | 'kaldir'; miktar: bigint }[] = [];
  for (const k of statululer) {
    if (await kullanilabilirStatu(db, k.malzemeId, k.statuId, null, k.miktar) < k.miktar) {
      throw cakisma(`${d.ham.lotNo}: lotun statüdeki stoğu başka emre ayrılmış; önce o ayrım kaldırılsın.`);
    }
  }
  await sorgular.kokSayaclariYaz(db, on.kokId, ek.sayaclar);
  const lotNo = lotNoEkli(kok.lotNo, ek.ek);
  const id = await sorgular.cocukLotAc(db, { ustId: d.ham.id, kokId: on.kokId, ek: ek.ek, lotNo, kisiId, adet: d.adet, uretimEmriId: hedefId });
  for (const k of kaynaklar) {
    const yeniParti = await sorgular.lotPartisiAc(db, { malzemeId: k.malzemeId, uretimEmriId: hedefId, refakatPartisiId: id, kisiId, lotNo, parcaRevizyonu: await partiRevizyonu(db, k.malzemeId) });
    await lotaDevret(db, kisiId, { malzemeId: k.malzemeId, konumId: k.konumId, kaynakParti: k.partiId, hedefParti: yeniParti, miktar: bindenMetin(k.miktar), uretimEmriId: hedefId, lotNo, statuId: k.statuId, kalite: k.kalite, payBagla: true });
  }
  for (const k of statululer) {
    await rezerveDegistir(db, { malzemeId: k.malzemeId, statuId: k.statuId, uretimEmriId: hedefId, fark: k.miktar });
    kayitlar.push({ malzemeId: k.malzemeId, statuId: k.statuId, uretimEmriId: hedefId, tur: 'ayir', miktar: k.miktar });
  }
  const eksikPay: { malzemeId: number; miktar: bigint }[] = [];
  for (const [malzemeId, miktar] of [...pay].sort(([a], [b]) => a - b)) {
    const dusen = binde(await sorgular.rezerveAzalt(db, { malzemeId, statuId: null, uretimEmriId: hedefId, miktar: bindenMetin(miktar) }));
    if (dusen > 0n) kayitlar.push({ malzemeId, statuId: null, uretimEmriId: hedefId, tur: 'kaldir', miktar: dusen });
    if (dusen < miktar) eksikPay.push({ malzemeId, miktar: miktar - dusen });
  }
  for (const k of kayitlar) await sorgular.rezerveKaydiYaz(db, { ...k, miktar: bindenMetin(k.miktar), neden: `Devir: ${d.ham.lotNo} -> ${lotNo}`, kisiId });
  await sorgular.soyYaz(db, { ustId: d.ham.id, altId: id, tur: 'devir', miktar: bindenMetin(birlesmeSoyMiktari(d.ham)), kisiId });
  if (await sorgular.refakatBirlestir(db, d.ham.id, id) === null) throw cakisma(`${d.ham.lotNo}: lot az önce değişti; yeniden deneyin.`);
  if (!(await sorgular.emirLotAkisinda(db, hedefId))) await sorgular.emirAkisiYaz(db, hedefId, kisiId);
  await artanIstekleriniUzlastir(db, [...new Set(kaynaklar.map((k) => k.malzemeId))], hedefId);
  const ad = await adlar(db, eksikPay.map((e) => e.malzemeId));
  const emirLotAdedi = (await sorgular.emrinLotAdedi(db, hedefId)) - (d.adet ?? 0);
  return {
    yeni: { id, lotNo }, sonOpNo: adim.opNo,
    uyari: [mal, devirUyarisi({ lotAdedi: d.adet, emirAdedi: hedef.adet, emirLotAdedi, eksikPay: eksikPay.map((e) => ({ ad: ad.get(e.malzemeId) ?? `#${String(e.malzemeId)}`, miktar: e.miktar })) })].filter((x) => x !== null).join(' '),
  };
}
// Hedef emrin, lotun bitirdiği adımlarda lot adedi için statüsüz düşeceği girdi; sayımla aynı plandan (adimGirdiPayi). Son adım ve bütün öncülleri
// tam adetle; yan yana dalların son adıma bağlı olmayanı lotun (ve geldiği lotların) orada sayılmış adediyle, operasyonun kimliğiyle eşlenerek.
async function statusuzPay(db: Db, lotId: number, hedefId: number, sonOpNo: number | null, adet: number | null): Promise<Map<number, bigint>> {
  const pay = new Map<number, bigint>();
  if (sonOpNo === null || adet === null || adet <= 0) return pay;
  const adimlar = siraliAdimlar(await emirAdimlari(db, [hedefId])), son = adimlar.find((a) => a.opNo === sonOpNo);
  if (son === undefined) return pay;
  const onculler = butunOnculler(adimlar, son);
  const { idler, emirler } = await lotlarinSoyu(db, [lotId]);
  const sayilan = await lotlarinSaglami(db, emirler, idler);
  const operasyonlar = await isEmriOperasyonKimlikleri(db, [...adimlar.map((a) => a.id), ...sayilan.map((x) => x.isEmriId)]);
  const operasyon = (id: number) => operasyonlar.get(id) ?? null;
  for (const a of adimlar) {
    const gecen = a === son || onculler.has(a.id) ? adet
      : Math.min(adet, sayilan.reduce((t, x) => t + (operasyon(a.id) !== null && operasyon(x.isEmriId) === operasyon(a.id) ? x.saglam : 0), 0));
    if (gecen === 0) continue;
    for (const k of (await adimGirdiPayi(db, hedefId, a.id, gecen)) ?? []) {
      if (k.statuId === null && k.miktar > 0n) pay.set(k.malzemeId, (pay.get(k.malzemeId) ?? 0n) + k.miktar);
    }
  }
  return pay;
}
