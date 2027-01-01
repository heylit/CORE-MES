import type { Db } from '#cekirdek/db.ts';
import { terminaldeMuayeneyiReddet } from './muayene-kapsami.ts';
import { hataliKaydiEngeli } from './smartes-kaynagi.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  HataliCevabi, HataliIptalAdayiCevabi, HataliIptalCevabi, HataliKaydi, HataliKaydiOzeti, HataliKarari, HataliSayilmayanSorusu,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { HataliSonrakiYeri, HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import { sayilmayanMetni, type HataliSayilmayan } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { SABIT_HURDA_KODLARI, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { aktifIstasyonlar, makineler, operasyonTipleri } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { baslatmaDenetle } from './baslatma-denetimi.ts';
import { emirBittiBildir, isEmirleriDegistiBildir, kolGeriAlindiBildir, sayilmisAyrildiBildir } from './emir-olaylari.ts';
import {
  adimAciklari, adimaGiren, adimlariKoy, bekleyeniSil, birlesmeyiKararaKaydir, bolmeDurumu, fasonOzeti, fasonaGidenleKoru, gkkHesabi, hataliDurdu, hataliKolAyir, hataliZinciriKilitle, kararBeklerkenDenetle, katilacagiYeriDuzelt, kilitliEmriBol, kolSonuysaKatil, kolYerleriniTasi, parcasizKoluKes, siradakiIstasyonuYaz, ustuOnceKilitle,
} from './is-emri-servis.ts';
import type { EklenenAdim } from './is-emri-servis.ts';
import type { KararOncesiIslem } from './kurallar.ts';
import {
  ADIM_ACIK_DEGIL, ADIM_SECILMELI, HATALI_ONERIDE, ONERI_YOK, oneriIhlali, ayrilanKaliteninMetni, EMIR_YOK, FIRMA_HATALISI_GKK_DISI, firmaHatalisiIhlali, HATALI_ADET, HATALI_ADIMSIZ, HATALI_EMIR_DURDU, HATALI_KALITE_ADIMI, HATALI_KALITE_TIPI_YOK, HATALI_INCELEME_KARARLI, HATALI_KAYIT_YOK, HATALI_KURULDA,
  HATALI_IPTAL_EDILMIS, HATALI_IPTAL_KALITEDEN, HATALI_IPTAL_SURESI_DK, hataliIptalIhlali, hataliPayIletisi, hataliPayi, HATALI_NEDEN_YOK, HATALI_OP_YERI, HATALI_REWORK_ADIMI, HATALI_SAYILMAMIS, HATALI_TESLIM_KARARLI, IS_EMRI_YOK, ISTASYONSUZ_ADIM, TERMINAL_FASON, adetOnculleri, bizdeMuayeneMi, fasonMu, kokOpNolari, kolOpNolari, calismaDurumu, hataliIhlali, hataliSayilmayanDagit, hataliSayilmayanIletisi, hataliSayilmayanPayi,
  gorulenAdetIhlali, KISMI_ADET, KISMI_BEKLENEN, KISMI_REWORK_ADIMI, kismiKararIhlali, kismiKolKaynagi, sayilmayanBol, hataliArsivdeMi, hataliKarariIhlali, hataliKararNotuIhlali, hataliYolu, kabulKarariMi, kararBekleyenAdimlar, kararOncesiIslemIhlali, KURULDAKI_KARARI_GERI_CEK, kaliteIstasyonuSec, kaliteTipiSec, sayimIhlali, siradakiIsEmri, UST_KAYIT_ISLEM,
} from './kurallar.ts';
import { kurulBekleyenler, kurulOnayiniDenetle, kurulReddetti, type HataliKurulBeklemesi } from './hatali-kurul.ts';
import { adimLotlari } from './lot-siniri.ts';
import { lottaSayilmisYetmez } from './lot-siniri-kurallar.ts';
import { ayirmaKaydiMi, hurdaSayimiBildir, saglamSayimiBildir } from './sayim-olayi.ts';
import { emirBitir, emirSayim, hataliYeri, sayiminLotu, sayimKanaliyla, smartesDenetimsiz, smartesKaynaginda } from './servis.ts';
import { oneriOzetleri } from './rework-onerisi/ozet.ts';
import { bekleyenler as onerisiBekleyenler, oneriBul, oneriKilitle, type OneriSatiri } from './rework-onerisi/sorgular.ts';
import { hatalininLotu, kontrolLotlari, lotKaydinaHazirla, lottanAyirmayiDenetle } from './kontrol-lotu.ts';
import * as s from './sorgular.ts';
import { ustKaydiKapat } from './ust-kayit.ts';
import { HATALI_LISTE_SINIRI, hataliAdimAdetleri, hataliKayitSayilari } from './sorgular/kapanis/sorgular.ts';
import type { HataliKaydiSatiri, IsEmriSatiri } from './sorgular.ts';

// 4620 D5c (madde 3 a): yeni akışta hatalı parça -K lotuyla ayrılır. Lot stoktadır; stok bu modülü okur, bu yüzden çözücü bağlanır
// (kablolama). Çözücü aynı işlemde koşar: reddederse hatalı kaydı da geri alınır. Bağlanmamışsa (lotsuz kurulum) -K doğmaz.
export interface KarantinaIstegi {
  uretimEmriId: number; ustEmirId: number | null; isEmriId: number; istasyonId: number; kisiId: number; adet: number;
  refakatPartisiId: number | null; adimKartlari: number[]; hataliKaydiId: number; lotSorulur: boolean;
  // Kararı bekleyen parçanın işi: kol açıldıysa kol.
  hedefEmirId: number;
}
export type KarantinaCozucusu = (db: Db, g: KarantinaIstegi) => Promise<{ lot: { id: number; lotNo: string } | null; saglam: { id: number; lotNo: string } | null; uyari: string | null }>;
let karantinaCozucusu: KarantinaCozucusu | null = null;
export function karantinaCozucusuKaydet(c: KarantinaCozucusu | null): void { karantinaCozucusu = c; }
// 4620 D5d: kalite kararı -K lotunu kapatır (hurda -H, rework -W doğar). Kalite sayımından önce aynı işlemde; reddederse karar da geri alınır.
// Bağlanmamışsa ya da -K yoksa (lotsuz iş) karar bugünkü gibi yazılır.
export interface KarantinaKarariIstegi {
  hataliKaydiId: number; uretimEmriId: number; ustEmirId: number | null; adet: number; zaman: string; karar: HataliKarari; kisiId: number;
  // 4620 D7c: kararın yazıldığı emir (kol yolunda kol); -W orada doğar ve kolun sayımı onun kartıyla yapılır.
  hedefEmirId: number;
  // 4620 D7c2: rework parçasının hatalı adımı yeniden geçtiği adım (kolda kolun aynı OP'si, emir yolunda tekrar adımı); -W bu adımın
  // girdisi kadar payla doğar.
  tekrarIsEmriId: number | null;
  // 4823: parçanın hatalı bulunduğu adım ve istasyonu; kabul, şartlı kabul ve rework oradaki lot reddini stokta kaldırır.
  parcaninAdimi: { isEmriId: number; istasyonId: number | null };
  // Karar sayımının yazıldığı kalite adımı.
  kaliteIsEmriId: number;
  // Kısmi kararda bölünen kaydın geldiği ilk kayıt; bölünmemişse kendisi.
  ilkKayitId: number;
}
type LotOzeti = { id: number; lotNo: string };
// kaynak: -K'nin ayrıldığı lot (hatalı parçanın lotu); hurda kararında hammadde ondan düşer.
export type KarantinaKarariCozucusu = (db: Db, g: KarantinaKarariIstegi) => Promise<{ karantina: LotOzeti | null; lot: LotOzeti | null; kaynak: LotOzeti | null; uyari: string | null; ilerlet?: KararIlerletici | null }>;
// 5349: karardan sonra parça bulunduğu yerden ilerler (stok). yerineKoy karar sayımından hemen sonra, yolla kol katılıp kalkan adımlar silindikten
// sonra çağrılır. Dönen metin kararın uyarısına eklenir. Payı ayrılmamış kayıtta ve lotsuz işte yoktur.
export interface KararIlerletici {
  yerineKoy: (db: Db) => Promise<void>;
  yolla: (db: Db, y: { uretimEmriId: number; isEmriId: number; hedefEmirId: number }) => Promise<string | null>;
  hurdaya: (db: Db) => Promise<string>;
}
export interface HataliKaydiKarari { kayitId: number; karar: HataliKarari | null; rework: { isEmriId: number; uretimEmriId: number; istasyonId: number | null; durum: IsEmriSatiri['durum']; fason: boolean } | null }
export type HataliSonrakiCozucusu = (db: Db, kayitlar: readonly HataliKaydiKarari[]) => Promise<Map<number, HataliSonrakiYeri>>;
let hataliSonrakiCozucusu: HataliSonrakiCozucusu | null = null;
export function hataliSonrakiCozucusuKaydet(c: HataliSonrakiCozucusu | null): void { hataliSonrakiCozucusu = c; }
// 4620 D8: hatalı kaydı başına lot numaraları (stok); bağlanmamışsa özet lot alanını boş verir (uydurmaz).
export interface HataliLotlari { karantina: string | null; dogan: string | null; kaynak: string | null }
export type HataliLotlariCozucusu = (db: Db, idler: readonly number[]) => Promise<Map<number, HataliLotlari>>;
let hataliLotlariCozucusu: HataliLotlariCozucusu | null = null;
export function hataliLotlariCozucusuKaydet(c: HataliLotlariCozucusu | null): void { hataliLotlariCozucusu = c; }
// 4637 D6: hatalı kaydı iptalinde hatalı lotu iptal olur, payı ayrıldığı lota ve yere döner (5349).
// Lotta karar ya da iz varsa reddeder ve bütün iptal geri alınır. Bağlanmamışsa (lotsuz kurulum) atlanır.
export type KarantinaIptalCozucusu = (db: Db, g: { hataliKaydiId: number; kisiId: number; uretimEmriId: number }) => Promise<{ lot: LotOzeti | null }>;
let karantinaIptalCozucusu: KarantinaIptalCozucusu | null = null;
export function karantinaIptalCozucusuKaydet(c: KarantinaIptalCozucusu | null): void { karantinaIptalCozucusu = c; }
// 4877: kısmi kararda hatalı lotu bölünür: eski lot iptal olur, ayrılan ve kalan adet aynı üst lota bağlı yeni lotlarını alır. Payı da bölünür.
// Bağlanmamışsa ya da kaydın lotu yoksa kayıt lotsuz bölünür.
export type KarantinaBolmeCozucusu = (db: Db, g: { hataliKaydiId: number; ayrilanKayitId: number; ayrilan: number; kalan: number; kisiId: number }) => Promise<string | null>;
let karantinaBolmeCozucusu: KarantinaBolmeCozucusu | null = null;
export function karantinaBolmeCozucusuKaydet(c: KarantinaBolmeCozucusu | null): void { karantinaBolmeCozucusu = c; }
// 5349: hatalı parçanın kaliteye giden teslimi stoktadır. Teslimin satırı emirden önce kilitlenir: teslim alma da bu sırayla yürür, karar ile
// alma birbirini beklemez. Geri alma engeli: parça yoldaysa önce teslim iptal edilir, kalite aldıysa kayıt geri alınmaz.
export type HataliTeslimKilidi = (db: Db, kayitId: number) => Promise<void>;
let hataliTeslimKilidi: HataliTeslimKilidi | null = null;
export function hataliTeslimKilidiKaydet(c: HataliTeslimKilidi | null): void { hataliTeslimKilidi = c; }
export type HataliIptalEngeli = (db: Db, kayitId: number) => Promise<string | null>;
let hataliIptalEngeli: HataliIptalEngeli | null = null;
export function hataliIptalEngeliKaydet(c: HataliIptalEngeli | null): void { hataliIptalEngeli = c; }
export type HataliYerleriCozucusu = (db: Db, idler: readonly number[]) => Promise<Map<number, HataliYeri>>;
let hataliYerleriCozucusu: HataliYerleriCozucusu | null = null;
export function hataliYerleriCozucusuKaydet(c: HataliYerleriCozucusu | null): void { hataliYerleriCozucusu = c; }
// Yazılmış ama uygulanmamış kararı (kurul imzası ya da planlama onayı bekleyen) olan kayda ikinci karar yazılmaz.
async function kararBeklemiyor(db: Db, kayitId: number): Promise<void> {
  if ((await kurulBekleyenler(db, [kayitId])).has(kayitId)) throw cakisma(HATALI_KURULDA);
  if ((await onerisiBekleyenler(db, [kayitId])).has(kayitId)) throw cakisma(HATALI_ONERIDE);
}
let karantinaKarariCozucusu: KarantinaKarariCozucusu | null = null;
export function karantinaKarariCozucusuKaydet(c: KarantinaKarariCozucusu | null): void { karantinaKarariCozucusu = c; }

const KALITE_ADIMI = 'Kalite kararı';
export const REWORK_ADIMI = 'Rework (planlama seçecek)';

// Kararı bekleyen kalite adımı terminalden başlatılmaz: karar Kalite Merkezi'nden yazılır ve adımı kendisi kapatır.
baslatmaDenetle(async (db, o) => ((await s.acikKaliteAdimiMi(db, o.isEmriId)) ? { engel: HATALI_KALITE_ADIMI } : null));
// 1045 b: emrin kendisinde (4 a) bütün parça hurda ya da red olduysa sonraki adım başlamaz; emir durur, planlama yeniden başlatır ya da
// kapatır. Durma ayrı bir durum değildir: önceki adım bu kararın sağlamsız kalite adımıdır.
baslatmaDenetle(async (db, o) => ((await hataliDurdu(db, o.uretimEmriId, o.isEmriId)) ? { engel: HATALI_EMIR_DURDU } : null));

// Operatörün adımı: verilen, verilmezse emrin terminaldeki tek çalışan adımı (paralel adımda sorulur, servis.ts komutAdimi ile aynı).
function hataliAdim(hepsi: readonly IsEmriSatiri[], isEmriId: number | undefined): IsEmriSatiri {
  if (isEmriId !== undefined) {
    const adim = hepsi.find((i) => i.id === isEmriId);
    if (adim === undefined) throw bulunamadi(IS_EMRI_YOK);
    return adim;
  }
  const calisan = hepsi.filter((i) => i.durum === 'calisiyor' && !fasonMu(i) && !bizdeMuayeneMi(i));
  if (calisan.length > 1) throw cakisma(ADIM_SECILMELI);
  if (calisan[0] === undefined) throw cakisma(ADIM_ACIK_DEGIL);
  return calisan[0];
}

// 4870: sayılmış parça hatalı çıktı. Düşme terminalin İyi −1'iyle aynı komuttur (stok, lot ve yetki kuralı aynı) ve hatalı kaydıyla aynı
// işlemdedir: hatalı bölümü reddedilirse sayı da değişmez. İlk parça kararı beklenirken sayılan parça karar bekleyendedir: önce o lotun
// bekleyeninden, yetmeyeni sağlamdan düşer. Hatalı kaydının makinesi planlanandır, açık olmayabilir; eksi sayım makinesini sayım kuralı seçer, yalnız
// verilen payın makinesi adımda açıksa o yazılır.
async function sayimdanDus(
  db: Db, kisiId: number, emirId: number, adim: IsEmriSatiri & { istasyonId: number }, g: HataliKaydi, makineId: number | null, duzeltebilir: boolean,
): Promise<string | null> {
  const lot = await sayimKanaliyla(db, 'terminal', () => sayiminLotu(db, emirId, adim.istasyonId, kisiId, g.refakatPartisiId ?? null, adim.id));
  const [sayac] = await s.adimSayaclariGetir(db, [adim.id]);
  const saglam = Math.max(sayac?.saglam ?? 0, 0);
  const ayrilan = Math.max(sayac?.ayrilan ?? 0, 0);
  const bekleyen = Math.max((sayac?.kararBekliyor ?? 0) - ayrilan, 0);
  const elde = await lottakiSayim(db, emirId, adim.id, lot.refakatPartisiId, { saglam, bekleyen });
  // Başka lotun karar bekleyeni düşülmez: kalite onu reddederse ayrılan parça kendi lotunda sağlam kalırdı. Lotu yazılmamış bekleyen en son düşer.
  const lottan = Math.min(elde.bekleyen - elde.lotsuzBekleyen, g.adet);
  const saglamdan = Math.min(elde.saglam, g.adet - lottan);
  const bekleyenden = g.adet - saglamdan;
  if (bekleyenden > elde.bekleyen) {
    if (ayrilan > 0) throw cakisma(ayrilanKaliteninMetni(ayrilan));
    if (!elde.sinirli || g.adet > saglam + bekleyen) throw dogrulama(HATALI_SAYILMAMIS, 'adet');
    throw cakisma(lottaSayilmisYetmez(elde.saglam + elde.bekleyen));
  }
  const acik = g.payNo !== undefined && makineId !== null && (await s.adiminAcikMakineleri(db, adim.id)).some((m) => m.makineId === makineId);
  const uyarilar = lot.uyari === null ? [] : [lot.uyari];
  for (const [adet, kararBekliyor] of [[bekleyenden, true], [saglamdan, false]] as const) {
    if (adet === 0) continue;
    const { uyari } = await sayimKanaliyla(db, 'terminal', () => emirSayim(db, kisiId, emirId, {
      tur: 'saglam', adet: -adet, ...(acik ? { makineId } : {}), ...(lot.refakatPartisiId === null ? {} : { refakatPartisiId: lot.refakatPartisiId }),
    }, { isEmriId: adim.id, kontrolLotuNo: hatalininLotu(g.payNo), kararBekliyor, ilkParca: 'gerekmez', duzeltebilir }));
    if (uyari !== null) uyarilar.push(uyari);
  }
  return [...new Set(uyarilar)].join(' ') || null;
}

// Lottan düşülebilecek sayılmış parça. Lotsuz işte adımın tamamıdır; numarasız kartta yalnız bekleyen karta bağlıdır.
async function lottakiSayim(
  db: Db, emirId: number, isEmriId: number, lotId: number | null, toplam: { saglam: number; bekleyen: number },
): Promise<{ saglam: number; bekleyen: number; lotsuzBekleyen: number; sinirli: boolean }> {
  if (lotId === null) return { ...toplam, lotsuzBekleyen: 0, sinirli: false };
  const { lotlar, numarali } = await adimLotlari(db, emirId, isEmriId, lotId);
  const bekleyen = lotlar.lotun(lotId, 'karar_bekliyor');
  return {
    saglam: numarali ? Math.min(toplam.saglam, lotlar.lotun(lotId, 'saglam')) : toplam.saglam, bekleyen,
    lotsuzBekleyen: Math.min(Math.max(lotlar.ortak('karar_bekliyor'), 0), bekleyen), sinirli: numarali,
  };
}

async function kararAdimlari(
  db: Db, tip: { id: number; varsayilanIstasyonId: number | null }, adim: IsEmriSatiri, nedenAdi: string,
): Promise<{ kalite: EklenenAdim; rework: EklenenAdim }> {
  return {
    kalite: {
      opNo: 0, ad: KALITE_ADIMI, operasyonTipiId: tip.id, istasyonId: kaliteIstasyonuSec(tip, await aktifIstasyonlar(db)),
      tur: 'ek', ekAciklama: `OP ${adim.opNo}: ${nedenAdi}`, bagimlilik: 'bekleyen',
    },
    rework: { opNo: 0, ad: REWORK_ADIMI, operasyonTipiId: adim.operasyonTipiId, istasyonId: null, tur: 'rework', ekAciklama: null, bagimlilik: 'bekleyen' },
  };
}

// 1034, 1036 a, 4 a: operatör hatalı nedeni ve adedi verir. Adet çalışan adımdan kola ayrılır (kalite kararı, rework, adımın tekrarı;
// kol sonraki adımda ana partiye katılır). Adımdaki bütün parça hatalıysa emir bölünemez: aynı adımlar ve tekrar hatalı adımın arkasına
// girer, hatalı adım sağlamsız biter. 1188: hatalı giriş adımda üretimdir ve adımın girdisini tüketir (adimTuketimi); sağlam sayılmaz,
// kaydı hatalı parça kaydındadır. 1207 c: Firmada hurda ve Firmadan gelmedi yalnız GKK adımında, dönmeyen adet kadar girer.
// 4657 (Risk k1): hatalı parça kaydı öncülün sağlamını fasona gidenin altına indiremez; ölçüm emir kilidi altında.
// duzeltebilir: kişide sayım düzeltme işlemi var; saglamdan verilmişse eksi sayımın yetki kuralı (185 a) aynen aranır.
// ayrilandan (4877): parça sağlamdan değil, sınır dışı ölçümle ayrılmış karar bekleyenden gelir; kararı kalite verir, kişinin istasyon kapsamı aranmaz.
export interface AyrilandanDusus { makineId: number; dus: () => Promise<string | null> }
export async function hataliKaydet(db: Db, kisiId: number, emirId: number, g: HataliKaydi, duzeltebilir = false, ayrilandan?: AyrilandanDusus): Promise<HataliCevabi> {
  await s.emirleriUstleriyleKilitle(db, [emirId]);
  if ((await s.ustEmirBul(db, emirId, true)) === null) throw bulunamadi(EMIR_YOK);
  return fasonaGidenleKoru(db, emirId, () => hataliKaydetYaz(db, kisiId, emirId, g, duzeltebilir, ayrilandan));
}
async function hataliKaydetYaz(db: Db, kisiId: number, emirId: number, g: HataliKaydi, duzeltebilir: boolean, ayrilandan?: AyrilandanDusus): Promise<HataliCevabi> {
  await ustuOnceKilitle(db, emirId);
  const e = await s.ustEmirBul(db, emirId, true);
  if (e === null) throw bulunamadi(EMIR_YOK);
  await hataliKaydiEngeli(db, emirId, e.smartesYonetiyor);
  if (e.malzemeNo === null) throw cakisma(HATALI_ADIMSIZ);
  // 4282 Risk p2: üst kayıtta hatalı parça (hurda) yazılmaz; partide yazılır.
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const adim = hataliAdim(hepsi, g.isEmriId);
  terminaldeMuayeneyiReddet(db, adim);
  if (fasonMu(adim)) throw cakisma(TERMINAL_FASON);
  if (adim.istasyonId === null) throw cakisma(ISTASYONSUZ_ADIM);
  const kontrolLotuNo = hatalininLotu(g.payNo);
  await lotKaydinaHazirla(db, adim.id, kontrolLotuNo, kisiId);
  await lottanAyirmayiDenetle(db, adim.id, kontrolLotuNo, g.adet, g.saglamdan === true);
  const { makineId } = ayrilandan ?? await hataliYeri(db, kisiId, adim, g.payNo ?? null);
  const calisma = adim.durum === 'calisiyor' ? sayimIhlali(e.durum, calismaDurumu((await s.adimSonOlayi(db, emirId, adim.id))?.olay ?? null)) : null;
  if (calisma !== null) throw cakisma(calisma);
  const neden = (await hurdaNedenleriniListele(db, { yalnizAktif: true })).find((n) => n.kod === g.hurdaNedeniKodu) ?? null;
  if (neden === null) throw dogrulama(HATALI_NEDEN_YOK, 'hurdaNedeniKodu');
  if (SABIT_HURDA_KODLARI.includes(neden.kod)) {
    const firma = firmaHatalisiIhlali(await gkkHesabi(db, hepsi, adim), g.adet);
    if (firma === FIRMA_HATALISI_GKK_DISI) throw dogrulama(firma, 'hurdaNedeniKodu');
    if (firma !== null) throw cakisma(firma);
  }
  await kararBeklerkenDenetle(db, emirId, adim.id, 'say', g.saglamdan === true ? 0 : g.adet);
  const dususUyarisi = ayrilandan !== undefined ? await ayrilandan.dus() : g.saglamdan === true ? await sayimdanDus(db, kisiId, emirId, { ...adim, istasyonId: adim.istasyonId }, g, makineId, duzeltebilir) : null;
  const acik = (await adimAciklari(db, hepsi, [adim])).get(adim.id);
  const sayilmayanAdet = acik === undefined ? 0 : hataliSayilmayanPayi({ giren: acik.giren, tuketim: acik.tuketim, adet: g.adet, sayimdan: g.saglamdan === true });
  const sayilmayanNedeni = sayilmayanAdet > 0 ? g.sayilmayanNedeni?.trim() ?? null : null;
  const durum = await bolmeDurumu(db, e, hepsi, adim.sira);
  const ihlal = hataliIhlali(durum, adim.sira, g.adet, e.kaynakRotaRevizyonId !== null);
  if (ihlal === HATALI_ADET || ihlal === hataliPayIletisi(hataliPayi(durum, adim.sira))) throw dogrulama(ihlal, 'adet');
  if (ihlal !== null) throw cakisma(ihlal);
  const tip = kaliteTipiSec(await operasyonTipleri(db));
  if (tip === null) throw cakisma(HATALI_KALITE_TIPI_YOK);
  const { kalite, rework } = await kararAdimlari(db, tip, adim, neden.ad);
  const sirali = [...hepsi].sort((a, b) => a.sira - b.sira);
  const onceki = sirali.filter((i) => i.sira < adim.sira).at(-1) ?? null;
  const sonraki = sirali.find((i) => i.sira > adim.sira) ?? null;
  // Kol, hatalı adımın ardılında (onu öncül alan ilk adım) katılır; dallı rotada sıradaki adım başka dalın adımı olabilir (B-3).
  // Öncüllü rotada önceki hatalı kayıtların kalite, rework ve tekrar adımları kola kopyalanmaz; öncülü onlar olan adım hatalı adıma bağlanır.
  const kopyalanan = adim.onculler === null ? sirali : kismiKolKaynagi(sirali, await kararAdimIdleri(db, emirId, adim.id));
  const koldaki = kopyalanan.find((i) => i.id === adim.id)!;
  const ardil = kopyalanan.find((i) => i.sira > koldaki.sira && adetOnculleri(kopyalanan, i).some((o) => o.id === adim.id)) ?? null;
  const yol = hataliYolu(durum, adim.sira, g.adet);
  let hedefEmirId = emirId;
  let idler: number[];
  let uyari: string | null = null;
  if (yol === 'kol') {
    if (await reworkMu(db, adim.id)) throw cakisma(HATALI_REWORK_ADIMI);
    const oplar = kolOpNolari(onceki?.opNo ?? 0, adim.opNo, await doluOpNolari(db, e, hepsi));
    if (oplar === null) throw cakisma(HATALI_OP_YERI);
    // Hatalı adım bir kolun son adımıysa kolda katılacak adım yoktur: yeni kol kardeş açılır ve kolun katılacağı yerde üst emre katılır.
    hedefEmirId = await kilitliEmriBol(db, kisiId, e, { adimSira: adim.sira, adet: g.adet, birlesmeOpNo: ardil?.opNo ?? null, ilkKaynak: 'istasyon', kardes: ardil === null && e.birlesmeOpNo !== null, hatali: true, kopyalanan: { adimlar: kopyalanan, adimSira: koldaki.sira } });
    idler = await adimlariKoy(db, kisiId, hedefEmirId, null, [{ ...kalite, opNo: oplar[0]! }, { ...rework, opNo: oplar[1]! }]);
    await siradakiIstasyonuYaz(db, hedefEmirId);
  } else {
    const oplar = kokOpNolari(adim.opNo, sonraki?.opNo ?? null, await doluOpNolari(db, e, hepsi), e.birlesmeOpNo);
    if (oplar === null) throw cakisma(HATALI_OP_YERI);
    // 5161: hatalı adımda beklenen kol, bu parçanın adımları konmadan ileri kayar; sonra sıradaki bitmemiş adım kalite adımı olurdu. Kaymıyorsa
    // karar aşağıdaki bitirmenindir.
    await s.kollariKilitle(db, emirId);
    const kararaKaydir = await birlesmeyiKararaKaydir(db, emirId, adim, kisiId);
    // Kalite adımı bağımsızdır: hatalı adım sağlamsız biter, kalite kararı ona giren adede bağlı değildir.
    idler = await adimlariKoy(db, kisiId, emirId, adim.opNo, [
      { ...kalite, opNo: oplar[0]!, bagimlilik: 'bagimsiz' }, { ...rework, opNo: oplar[1]! },
      { ...rework, opNo: oplar[2]!, ad: adim.ad, ekAciklama: `OP ${adim.opNo} tekrarı`, kopya: adim },
    ]);
    await kararaKaydir(idler[0]!);
    // 3760: hatalı adımın kapanışı kalite kararının yapısal sonucudur; SmartES'ten üretilen makinede de yazılır.
    uyari = (await smartesDenetimsiz(db, () => emirBitir(db, kisiId, emirId, undefined, null, undefined, adim.id))).uyari;
  }
  const [kaliteId, reworkId, tekrarId] = idler;
  if (kaliteId === undefined || reworkId === undefined) throw new Error('Hatalı parça adımları eklenemedi.');
  const kayitId = await s.hataliKaydiEkle(db, {
    uretimEmriId: emirId, isEmriId: adim.id, hedefEmirId, kaliteIsEmriId: kaliteId, reworkIsEmriId: reworkId, tekrarIsEmriId: tekrarId ?? null,
    hurdaNedeniId: neden.id, adet: g.adet, aciklama: g.aciklama, kisiId, makineId, an: await s.anAl(db),
    sayilmayanAdet, sayilmayanNedeni, kontrolLotuNo,
  });
  if (g.saglamdan === true) {
    await sayilmisAyrildiBildir(db, { isEmriId: adim.id, uretimEmriId: emirId, payNo: g.payNo ?? null, adet: g.adet, hataliKaydiId: kayitId, kisiId });
  }
  const karantina = karantinaCozucusu === null ? { lot: null, saglam: null, uyari: null } : await karantinaCozucusu(db, {
    uretimEmriId: emirId, ustEmirId: e.ustEmirId, isEmriId: adim.id, istasyonId: adim.istasyonId, kisiId, adet: g.adet, refakatPartisiId: g.refakatPartisiId ?? null,
    adimKartlari: await s.adimSayimKartlari(db, adim.id), hataliKaydiId: kayitId, lotSorulur: g.lotSorulur === true, hedefEmirId,
  });
  // Soru en sonda: lot sorusu ve bütün retler önce gelir, reddedilecek kayıt için neden yazdırılmaz. Red işlemin tamamını geri alır.
  if (sayilmayanAdet > 0 && acik !== undefined) {
    const sayilmayan = { adet: sayilmayanAdet, ...acik.onceki };
    if (sayilmayanNedeni !== null) {
      await s.kuralGecisiEkle(db, {
        uretimEmriId: emirId, isEmriId: adim.id, kisiId, kural: 'hedef-asimi', kip: 'sor', eylem: 'sayim', gerekce: sayilmayanNedeni,
        ayrinti: `OP ${String(adim.opNo)} hatalı ayırma. ${sayilmayanMetni(sayilmayan)}.`, makineIdleri: [],
      });
    } else if (!smartesKaynaginda(db)) {
      throw cakisma(hataliSayilmayanIletisi(sayilmayan), { neden: 'onceki-operasyonda-sayilmadi', ...sayilmayan } satisfies HataliSayilmayanSorusu);
    }
  }
  const hedef = await s.ustEmirBul(db, hedefEmirId);
  return {
    kayitId, hedefEmir: { id: hedefEmirId, emirNo: hedef?.emirNo ?? e.emirNo }, kolAcildi: yol === 'kol',
    uyari: [dususUyarisi, uyari, karantina.uyari].filter((u) => u !== null).join(' ') || null, karantinaLotu: karantina.lot, saglamLotu: karantina.saglam,
  };
}

// 1034, 1038 a: kalite kararı Kalite Merkezi'nin formundan gelir (uç orada, işlemi burada da aranır). Karar kalite adımını kapatır:
// rework parçayı sağlam geçirir, rework adımı planlamayı bekler; hurda ve red parçayı ayırır, rework ve tekrar adımları kalkar.
// Kol böylece adımsız kalırsa üstüne katılır (planlı birleşme) ya da sağlamsız biter. Red stok olayı vermez: parça kalite kaydında kalır.
// 1211: kabul ve şartlı kabul parçayı sağlam geçirir ve rework ile tekrar adımlarını kaldırır: kol ana partiye katılır, emirde parça
// sıradaki adıma girer. Şartlı kabulde sağlam stokta şartlı yazılır.
export interface HataliKararYazimi { karar: HataliKarari; not: string | null; ncrKimlik: string | null; adet?: number | undefined; beklenenAdet?: number | undefined }
export interface HataliKararSonucu { kayit: HataliKaydiOzeti; uyari: string | null; kalan: { kayitId: number; adet: number } | null }
export async function hataliKarariVer(db: Db, kullanici: Kullanici, kayitId: number, g: HataliKararYazimi): Promise<HataliKararSonucu> {
  const { kilitli, kalan, uyari } = await hataliKarariKilitle(db, kullanici, kayitId, g);
  const sonuc = await kararUygula(db, kullanici.id, kilitli, g);
  return { ...sonuc, uyari: [uyari, sonuc.uyari].filter((u) => u !== null).join(' · ') || null, kalan };
}

// 4877: kurul imzasına giden karar yazılmaz, yalnız bugünkü bütün retlerden geçer; kısmi adet hemen ayrılır. Dönen kayıt kurula bağlanır.
export async function hataliKarariKurulaHazirla(db: Db, kullanici: Kullanici, kayitId: number, g: HataliKararYazimi): Promise<Omit<HataliKararSonucu, 'uyari'>> {
  const { kilitli, kalan } = await hataliKarariKilitle(db, kullanici, kayitId, g);
  if ((await kararIstasyonu(db, kilitli)).istasyonId == null) throw cakisma(ISTASYONSUZ_ADIM);
  return { kayit: (await ozetle(db, [kilitli.kayit]))[0]!, kalan };
}

// Kararın sayımı payı üst işlerden alır (5198); onlar da bölmedeki gibi yukarıdan aşağı, kolun üstünden önce kilitlenir. Kolun doğrudan üstü
// paylaşımlı değil, yazmak için kilitlenir: üstün sayımı geri alınırken gelen karar birbirinin yazdığını görmezse parça iki işte de sayılmaz.
// Hatalı kolun zinciri paylaşımdan önce, yazmak için kilitlenir: paylaşımlı kilidi sonradan yükselten iki karar birbirini beklerdi.
async function ustleriOncePaylas(db: Db, hedefEmirId: number): Promise<void> {
  await hataliZinciriKilitle(db, hedefEmirId);
  const ustu = (await s.ustEmirBul(db, hedefEmirId))?.ustEmirId ?? null;
  if (ustu !== null) await s.ustleriPaylas(db, ustu);
}

// 4877: her imza, ret ve geri çekme kararla aynı sırayla kilitler: üst işler, üst emir, hedef emir, hatalı kayıt; kurul satırı ondan sonra.
export async function hataliKaydiKilitle(db: Db, kayitId: number): Promise<void> {
  const ilk = await s.hataliKaydiBul(db, kayitId);
  if (ilk === null) throw bulunamadi(HATALI_KAYIT_YOK);
  await hataliTeslimKilidi?.(db, kayitId);
  await ustleriOncePaylas(db, ilk.hedefEmirId);
  await ustuKilitle(db, ilk.hedefEmirId);
  await s.ustEmirBul(db, ilk.hedefEmirId, true);
  await s.hataliKaydiBul(db, kayitId, true);
}

// 5349: kaliteye teslimin bilmesi gereken. hedefIstasyonId kalite adımının istasyonudur; pasifse, kalite istasyonu değilse ya da adım istasyonsuz
// doğduysa bugünkü tek kalite istasyonu, birden çoksa null (kişi seçer). Kayıt ve emirleri çağıranın işleminde kilitli kalır.
export interface HataliTeslimBilgisi { uretimEmriId: number; hedefEmirId: number; isEmriId: number; adet: number; karar: 'red' | null; istasyonId: number | null; hedefIstasyonId: number | null; kaliteIstasyonlari: { id: number; ad: string }[] }
export async function hataliTeslimeKilitle(db: Db, kayitId: number): Promise<HataliTeslimBilgisi> {
  await hataliKaydiKilitle(db, kayitId);
  const kayit = (await s.hataliKaydiBul(db, kayitId))!;
  if (kayit.iptalZamani !== null) throw bulunamadi(HATALI_KAYIT_YOK);
  // Reddedilen parça hattına dönmez; istasyonda kalmışsa o da kaliteye, oradan karantinaya gider.
  if (kayit.karar !== null && kayit.karar !== 'red') throw cakisma(HATALI_TESLIM_KARARLI);
  const kaliteIstasyonlari = (await aktifIstasyonlar(db)).filter((i) => i.tip === 'kalite').map((i) => ({ id: i.id, ad: i.ad }));
  const adiminki = (await s.isEmriBul(db, kayit.kaliteIsEmriId))?.istasyonId ?? null;
  const tek = kaliteIstasyonlari.length === 1 ? kaliteIstasyonlari[0]!.id : null;
  return {
    uretimEmriId: kayit.uretimEmriId, hedefEmirId: kayit.hedefEmirId, isEmriId: kayit.isEmriId, adet: kayit.adet, karar: kayit.karar, istasyonId: (await s.isEmriBul(db, kayit.isEmriId))?.istasyonId ?? null,
    hedefIstasyonId: kaliteIstasyonlari.find((i) => i.id === adiminki)?.id ?? tek, kaliteIstasyonlari,
  };
}

// Rework parçasının gideceği adım, anahtarı rework adımı. Rework adımı parça gönderilmeden kapandıysa sıradaki açık adımdır (tekrar): parça yolsuz kalmaz.
async function reworkHedefleri(db: Db, idler: readonly number[]): Promise<Map<number, NonNullable<HataliKaydiKarari['rework']>>> {
  const adimlar = idler.length === 0 ? [] : await s.isEmirleriBul(db, idler);
  const bitenler = adimlar.filter((i) => i.durum === 'tamam');
  const emirlerin = bitenler.length === 0 ? [] : await s.isEmirleriGetir(db, [...new Set(bitenler.map((i) => i.uretimEmriId))]);
  const hedef = (i: IsEmriSatiri): IsEmriSatiri => (i.durum !== 'tamam' ? i
    : emirlerin.filter((x) => x.uretimEmriId === i.uretimEmriId && x.sira > i.sira && x.durum !== 'tamam' && x.durum !== 'iptal').sort((x, y) => x.sira - y.sira)[0] ?? i);
  return new Map(adimlar.map((i) => {
    const h = hedef(i);
    return [i.id, { isEmriId: h.id, uretimEmriId: h.uretimEmriId, istasyonId: h.istasyonId, durum: h.durum, fason: h.fasonFirmaId !== null || h.fasonFirmasiz }];
  }));
}
// Rework parçasını planlamanın seçtiği istasyona göndermenin bilmesi gereken; kayıt ve emirleri kilitli kalır.
export async function reworkGonderimineKilitle(db: Db, kayitId: number): Promise<HataliKaydiKarari> {
  await hataliKaydiKilitle(db, kayitId);
  const kayit = (await s.hataliKaydiBul(db, kayitId))!;
  if (kayit.iptalZamani !== null) throw bulunamadi(HATALI_KAYIT_YOK);
  const id = kayit.reworkIsEmriId;
  return { kayitId, karar: kayit.karar, rework: id === null ? null : (await reworkHedefleri(db, [id])).get(id) ?? null };
}

// 4877: onay imzası yazılmadan önce, hataliKaydiKilitle'den sonra sorulur: artık uygulanamayacak karara imza toplanmaz. Ret, son imzadaki rettir.
export async function kurulKarariniDenetle(db: Db, kayitId: number, karar: HataliKarari): Promise<void> {
  const ilk = await s.hataliKaydiBul(db, kayitId);
  if (ilk === null) throw bulunamadi(HATALI_KAYIT_YOK);
  if ((await kararIstasyonu(db, await kilitliHatali(db, ilk.hedefEmirId, kayitId, karar))).istasyonId == null) throw cakisma(ISTASYONSUZ_ADIM);
}

// 4877: imzaları tamamlanan karar, yazan adına ve uygulandığı anın tarihiyle yazılır. Yetki karar yazılırken arandı;
// burada kaydın kurulunun bu kararla onaylandığı kilitten sonra sorulur.
export async function onaylananKarariUygula(db: Db, yazanKisiId: number, kayitId: number, g: Omit<HataliKararYazimi, 'adet' | 'beklenenAdet'>): Promise<HataliKararSonucu> {
  const kilitli = await kararIcinKilitle(db, yazanKisiId, kayitId, g.karar);
  await kurulOnayiniDenetle(db, kayitId, g.karar);
  return { ...(await kararUygula(db, yazanKisiId, kilitli, g)), kalan: null };
}

// 5453: planlamanın onayladığı rework, öneren adına yazılır. Bekleyen ve görülen sürümdeki öneri burada kilitlenip sorulur; bu kapıdan yalnız
// rework geçer.
export async function onerilenReworkuUygula(db: Db, oneriId: number, surum: number): Promise<{ oneri: OneriSatiri; sonuc: Omit<HataliKararSonucu, 'kalan'> }> {
  const ilk = await oneriBul(db, oneriId);
  if (ilk === null) throw bulunamadi(ONERI_YOK);
  const kapali = oneriIhlali(ilk, surum);
  if (kapali !== null) throw cakisma(kapali);
  const kilitli = await kararIcinKilitle(db, ilk.onerenKisiId, ilk.hataliKaydiId, 'rework');
  const oneri = (await oneriKilitle(db, oneriId))!;
  const ihlal = oneriIhlali(oneri, surum);
  if (ihlal !== null) throw cakisma(ihlal);
  return { oneri, sonuc: await kararUygula(db, oneri.onerenKisiId, kilitli, { karar: 'rework', not: oneri.not, ncrKimlik: oneri.ncrKimlik }) };
}

interface KilitliHatali { kayit: HataliKaydiSatiri; hedef: s.UstEmirSatiri; kalite: IsEmriSatiri; arsivde: boolean }
async function kararIcinKilitle(db: Db, kisiId: number, kayitId: number, karar: HataliKarari): Promise<KilitliHatali> {
  const ilk = await s.hataliKaydiBul(db, kayitId);
  if (ilk === null) throw bulunamadi(HATALI_KAYIT_YOK);
  await hataliTeslimKilidi?.(db, kayitId);
  await ustleriOncePaylas(db, ilk.hedefEmirId);
  // Kısmi kararda kardeş kol da açılabilir: kol numarası üst emrin kilidi altında verilir.
  await ustuKilitle(db, ilk.hedefEmirId);
  const kilitsiz = await s.ustEmirBul(db, ilk.hedefEmirId);
  if (kilitsiz !== null) await katilacagiYeriDuzelt(db, kilitsiz, kisiId);
  return kilitliHatali(db, ilk.hedefEmirId, kayitId, karar);
}

async function kilitliHatali(db: Db, hedefEmirId: number, kayitId: number, karar: HataliKarari): Promise<KilitliHatali> {
  const hedef = await s.ustEmirBul(db, hedefEmirId, true);
  const kayit = await s.hataliKaydiBul(db, kayitId, true);
  if (kayit === null) throw bulunamadi(HATALI_KAYIT_YOK);
  const kalite = await s.isEmriBul(db, kayit.kaliteIsEmriId);
  const kok = kayit.uretimEmriId === hedef?.id ? hedef : await s.ustEmirBul(db, kayit.uretimEmriId);
  const arsivde = hedef !== null && kok !== null && hataliArsivdeMi(hedef, kok, (await s.kapanisBul(db, kok.id)) !== null);
  const ihlal = hataliKarariIhlali(kayit, kalite, hedef, arsivde ? karar : null);
  if (ihlal !== null || kalite === null || hedef === null) throw cakisma(ihlal ?? HATALI_KAYIT_YOK);
  if (!arsivde) await kararOncesiniDenetle(db, kayit, karar);
  return { kayit, hedef, kalite, arsivde };
}

// 5458: karar gelmeden işlenmiş parça varken yalnız Rework geçer (kurallar.ts kararOncesiIslemIhlali). Hedef emrin kilidi altında okunur: sayım ve
// başlatma da onu kilitler. Arşivde sayım düzeltilemediğinden sorulmaz.
async function kararOncesiniDenetle(db: Db, kayit: HataliKaydiSatiri, karar: HataliKarari): Promise<void> {
  if (karar === 'rework') return;
  const hepsi = await s.isEmirleriGetir(db, [kayit.hedefEmirId]);
  const bekleme = kararBekleyenAdimlar(kayit.hedefEmirId, hepsi, [kayit]);
  const adimlar = hepsi.filter((i) => bekleme.has(i.id)).sort((a, b) => a.sira - b.sira);
  const idler = adimlar.map((i) => i.id);
  const sayac = new Map((await s.adimSayaclariGetir(db, idler)).map((x) => [x.isEmriId, x]));
  const hareketler = await s.fasonHareketleriGetir(db, idler);
  const islemler: KararOncesiIslem[] = [];
  for (const i of adimlar) {
    const x = sayac.get(i.id);
    const { tur } = bekleme.get(i.id)!;
    islemler.push({
      opNo: i.opNo, tur, sayilan: (x?.saglam ?? 0) + (x?.kararBekliyor ?? 0) + (x?.hurda ?? 0) + (x?.red ?? 0), red: x?.red ?? 0, hatali: x?.hatali ?? 0,
      fasonda: fasonOzeti(hareketler.filter((h) => h.isEmriId === i.id)).gonderilen,
      giren: tur === 'parca' ? 0 : (await adimaGiren(db, kayit.hedefEmirId, hepsi, i)) ?? 0,
    });
  }
  const ihlal = kararOncesiIslemIhlali(karar, islemler);
  if (ihlal === null) return;
  throw cakisma((await kurulBekleyenler(db, [kayit.id])).has(kayit.id) ? `${ihlal} ${KURULDAKI_KARARI_GERI_CEK}` : ihlal);
}

async function hataliKarariKilitle(
  db: Db, kullanici: Kullanici, kayitId: number, g: HataliKararYazimi,
): Promise<{ kilitli: KilitliHatali; kalan: HataliKararSonucu['kalan']; uyari: string | null }> {
  if (!islemVarMi(kullanici, 'kalite-merkezi.onayla')) throw yetkiYok();
  if (g.adet !== undefined && g.beklenenAdet === undefined) throw dogrulama(KISMI_BEKLENEN, 'beklenenAdet');
  const kilitli = await kararIcinKilitle(db, kullanici.id, kayitId, g.karar);
  const { kayit, hedef } = kilitli;
  await kararBeklemiyor(db, kayit.id);
  const gorulen = gorulenAdetIhlali(kayit, g.beklenenAdet ?? null);
  if (gorulen !== null) throw cakisma(gorulen);
  let sonuc: { kilitli: KilitliHatali; kalan: HataliKararSonucu['kalan']; uyari: string | null } = { kilitli, kalan: null, uyari: null };
  if (g.adet !== undefined && g.adet !== kayit.adet) {
    const { ayrilanId, uyari } = await kismiAyir(db, kullanici.id, kayit, hedef, g.adet);
    sonuc = { kilitli: await kararIcinKilitle(db, kullanici.id, ayrilanId, g.karar), kalan: { kayitId: kayit.id, adet: kayit.adet - g.adet }, uyari };
  }
  const notIhlali = hataliKararNotuIhlali(g.karar, g.not);
  if (notIhlali !== null) throw dogrulama(notIhlali, 'not');
  return sonuc;
}

async function kararIstasyonu(db: Db, { kayit, kalite }: KilitliHatali): Promise<{ parcaIstasyonu: number | null; istasyonId: number | null }> {
  const parcaIstasyonu = (await s.isEmriBul(db, kayit.isEmriId))?.istasyonId ?? null;
  return { parcaIstasyonu, istasyonId: kalite.istasyonId ?? parcaIstasyonu };
}

async function ilkKayit(db: Db, kayit: HataliKaydiSatiri): Promise<number> {
  let k = kayit;
  while (k.bolunenKayitId !== null) k = (await s.hataliKaydiBul(db, k.bolunenKayitId))!;
  return k.id;
}

async function kararUygula(
  db: Db, kisiId: number, kilitli: KilitliHatali, g: Pick<HataliKararYazimi, 'karar' | 'not' | 'ncrKimlik'>,
): Promise<Omit<HataliKararSonucu, 'kalan'>> {
  const { kayit, hedef, kalite, arsivde } = kilitli;
  const saglamGecer = g.karar === 'rework' || kabulKarariMi(g.karar);
  const { parcaIstasyonu, istasyonId } = await kararIstasyonu(db, kilitli);
  if (istasyonId == null) throw cakisma(ISTASYONSUZ_ADIM);
  const an = await s.anAl(db);
  // 4219 D3: karar Kalite Merkezi'nde kişinin girdiğidir: sayım 'elle' kaynaklıdır.
  const sayim = { emirId: hedef.id, kisiId, istasyonId, adet: kayit.adet, duzeltme: false, an, refakatPartisiId: null, isEmriId: kalite.id, kaynak: 'elle' as const };
  const lot = karantinaKarariCozucusu === null ? null : await karantinaKarariCozucusu(db, {
    hataliKaydiId: kayit.id, uretimEmriId: kayit.uretimEmriId, ustEmirId: (await s.ustEmirBul(db, kayit.uretimEmriId))?.ustEmirId ?? null,
    adet: kayit.adet, zaman: kayit.zaman, karar: g.karar, kisiId, hedefEmirId: hedef.id,
    tekrarIsEmriId: g.karar !== 'rework' ? null : await tekrarAdimi(db, kayit, hedef.id),
    parcaninAdimi: { isEmriId: kayit.isEmriId, istasyonId: parcaIstasyonu }, kaliteIsEmriId: kalite.id, ilkKayitId: await ilkKayit(db, kayit),
  });
  await s.isEmriBaslat(db, kalite.id, an);
  let uyari: string | null = null;
  // Hurda ve kabulde parça hatalı adımdan bu kararla çıkar: stok onu işlendiği yerden ve kendi lotundan yazar. Reworkte tekrar adımı yazar.
  // 4620 D7c (Risk D7c kod koşul 2): kolda bu üst emrin lotudur ve kartı yalnız bu iç yolda geçer (terminal ve elle yolunda kolda üst
  // kart reddedilir).
  const parcadan = {
    istasyonId: parcaIstasyonu ?? istasyonId, refakatPartisiId: lot?.kaynak?.id ?? null,
    parcaninAdimi: { uretimEmriId: kayit.uretimEmriId, isEmriId: kayit.isEmriId, ...(await emirdeSonAdim(db, kayit, hedef) ? { sonAdim: true } : {}) },
    ...(lot?.kaynak == null ? {} : { kaliteKarariLotu: true as const }),
  };
  if (saglamGecer) {
    await s.sayimEkle(db, { ...sayim, tur: 'saglam', hurdaNedeniId: null });
    uyari = await saglamSayimiBildir(db, {
      uretimEmriId: hedef.id, isEmriId: kalite.id, istasyonId, kisiId, fark: kayit.adet, refakatPartisiId: null,
      kaliteDurumu: g.karar === 'sartli_kabul' ? 'sartli' : 'serbest', ...(g.karar === 'rework' ? {} : parcadan),
    });
    if (g.karar !== 'rework') await lot?.ilerlet?.yerineKoy(db);
  } else if (g.karar === 'hurda') {
    await s.sayimEkle(db, { ...sayim, tur: 'hurda', hurdaNedeniId: kayit.hurdaNedeniId });
    uyari = await hurdaSayimiBildir(db, { uretimEmriId: hedef.id, isEmriId: kalite.id, kisiId, hurdaNedeniId: kayit.hurdaNedeniId, fark: kayit.adet, ...parcadan });
  } else {
    await s.sayimEkle(db, { ...sayim, tur: 'red', hurdaNedeniId: null });
  }
  await s.isEmriBitir(db, kalite.id, saglamGecer ? kayit.adet : 0, an);
  await s.hataliKarariYaz(db, kayit.id, { karar: g.karar, kisiId, an, not: g.not, ncrKimlik: g.ncrKimlik });
  // 2731 b: arşivde iş durmuştur; parça ayrılır ya da sağlam sayılır, kol katılmaz ve emir bitmez.
  if (!arsivde && g.karar !== 'rework') {
    uyari = [uyari, await ayrilaniKapat(db, kayit, hedef.id, kisiId, an, !saglamGecer)].filter((u) => u !== null).join(' ') || null;
  } else if (!arsivde) await siradakiIstasyonuYaz(db, hedef.id);
  const ilerleme = lot?.ilerlet == null || arsivde ? null
    : kabulKarariMi(g.karar) ? await lot.ilerlet.yolla(db, { uretimEmriId: kayit.uretimEmriId, isEmriId: kayit.isEmriId, hedefEmirId: hedef.id })
    : g.karar === 'hurda' ? await lot.ilerlet.hurdaya(db) : null;
  const [ozet] = await ozetle(db, [(await s.hataliKaydiBul(db, kayit.id))!]);
  const lotUyarisi = lot === null ? null : lot.uyari ?? (lot.lot !== null && g.karar === 'rework' ? `lot ${lot.lot.lotNo} kartı basılsın` : null);
  return { kayit: ozet!, uyari: [uyari, lotUyarisi, ilerleme].filter((u) => u !== null && u !== '').join(' · ') || null };
}

// Rework adımı ya da onun tekrarı.
async function reworkMu(db: Db, isEmriId: number): Promise<boolean> {
  return (await s.reworkAdimiKaydi(db, (await s.tekrarlarinAsillari(db, [isEmriId]))[0]?.asilId ?? isEmriId)) !== null;
}
// Açılacak kolun adımlarıyla karışabilecek numaralar: bölünen emrin ve onun üstünün adımları.
async function doluOpNolari(db: Db, e: s.UstEmirSatiri, adimlar: readonly IsEmriSatiri[]): Promise<number[]> {
  return [...adimlar, ...(e.ustEmirId === null ? [] : await s.isEmirleriGetir(db, [e.ustEmirId]))].map((i) => i.opNo);
}

async function ustuKilitle(db: Db, emirId: number): Promise<void> {
  const e = await s.ustEmirBul(db, emirId);
  if (e !== null && e.ustEmirId !== null) await s.ustEmirBul(db, e.ustEmirId, true);
}

// 4877: kaydın bir kısmı, operatör baştan ayrı girmiş gibi kendi kaydını, kolunu ve lotunu alır; kalan eski kayıtta kararını bekler. Kol hatalı
// adımın kopyasıyla açılır, kalite ve rework adımları sonra başına girer: stok payı parçanın durduğu adımdan geçer. Kilitler çağırandadır.
async function kismiAyir(db: Db, kisiId: number, kayit: HataliKaydiSatiri, hedef: s.UstEmirSatiri, adet: number): Promise<{ ayrilanId: number; uyari: string | null }> {
  await hataliKaydiEngeli(db, kayit.uretimEmriId, (await s.ustEmirBul(db, kayit.uretimEmriId))?.smartesYonetiyor ?? false);
  const kolda = hedef.id !== kayit.uretimEmriId;
  const adimlar = await s.isEmirleriGetir(db, [hedef.id]);
  const ihlal = kismiKararIhlali(kayit, hedef, adimlar, adet, kolda);
  if (ihlal === KISMI_ADET) throw dogrulama(ihlal, 'adet');
  if (ihlal !== null) throw cakisma(ihlal);
  const hatali = await s.isEmriBul(db, kayit.isEmriId);
  if (hatali === null) throw cakisma(IS_EMRI_YOK);
  const tip = kaliteTipiSec(await operasyonTipleri(db));
  if (tip === null) throw cakisma(HATALI_KALITE_TIPI_YOK);
  let kaynak: IsEmriSatiri[];
  let yer: { adimSira: number; bolunmeSira: number; birlesmeOpNo: number | null; kardes: boolean };
  let oplar: number[] | null;
  if (kolda) {
    // Kolun kendisi bölünür: yeni kol onun kardeşidir (aynı üst, aynı bölünme ve katılma yeri) ve aynı adımları taşır.
    const eski = [kayit.kaliteIsEmriId, kayit.reworkIsEmriId].map((id) => adimlar.find((i) => i.id === id)?.opNo);
    oplar = eski.every((o) => o !== undefined) ? eski : null;
    const adimSira = hedef.bolunmeSira ?? 1;
    kaynak = kismiKolKaynagi(adimlar, new Map([[kayit.kaliteIsEmriId, null], [kayit.reworkIsEmriId ?? 0, null]]), adimSira);
    yer = { adimSira, bolunmeSira: adimSira, birlesmeOpNo: null, kardes: true };
  } else {
    kaynak = kismiKolKaynagi(adimlar, await kararAdimIdleri(db, hedef.id, kayit.isEmriId));
    if (await reworkMu(db, kayit.isEmriId)) throw cakisma(KISMI_REWORK_ADIMI);
    const adim = kaynak.find((i) => i.id === kayit.isEmriId)!;
    const ardil = kaynak.find((i) => i.sira > adim.sira && adetOnculleri(kaynak, i).some((o) => o.id === adim.id)) ?? null;
    oplar = kolOpNolari(kaynak.find((i) => i.sira === adim.sira - 1)?.opNo ?? 0, adim.opNo, await doluOpNolari(db, hedef, adimlar));
    yer = { adimSira: adim.sira, bolunmeSira: adimlar.find((i) => i.id === adim.id)!.sira, birlesmeOpNo: ardil?.opNo ?? null, kardes: ardil === null && hedef.birlesmeOpNo !== null };
  }
  if (oplar === null) throw cakisma(HATALI_OP_YERI);
  const kolId = await hataliKolAyir(db, kisiId, hedef, kaynak, { ...yer, adet, hataliIsEmriId: kayit.isEmriId });
  const neden = (await hurdaNedenleriniListele(db, { yalnizAktif: false })).find((n) => n.id === kayit.hurdaNedeniId);
  const { kalite, rework } = await kararAdimlari(db, tip, hatali, neden?.ad ?? `#${kayit.hurdaNedeniId}`);
  const [kaliteId, reworkId] = await adimlariKoy(db, kisiId, kolId, null, [{ ...kalite, opNo: oplar[0]! }, { ...rework, opNo: oplar[1]! }]);
  if (kaliteId === undefined || reworkId === undefined) throw new Error('Hatalı parça adımları eklenemedi.');
  await siradakiIstasyonuYaz(db, kolId);
  const ayrilanId = await s.hataliKaydiEkle(db, {
    uretimEmriId: kayit.uretimEmriId, isEmriId: kayit.isEmriId, hedefEmirId: kolId, kaliteIsEmriId: kaliteId, reworkIsEmriId: reworkId, tekrarIsEmriId: null,
    hurdaNedeniId: kayit.hurdaNedeniId, adet, aciklama: kayit.aciklama, kisiId: kayit.kisiId, makineId: kayit.makineId, an: kayit.zaman,
    ...sayilmayanBol(kayit, kayit.adet - adet), bolunenKayitId: kayit.id, kontrolLotuNo: kayit.kontrolLotuNo,
  });
  if (!(await s.hataliKaydiAzalt(db, kayit.id, { eski: kayit.adet, ayrilan: adet }))) throw eskiSurum();
  const uyari = karantinaBolmeCozucusu === null ? null : await karantinaBolmeCozucusu(db, { hataliKaydiId: kayit.id, ayrilanKayitId: ayrilanId, ayrilan: adet, kalan: kayit.adet - adet, kisiId });
  return { ayrilanId, uyari };
}

// Emrin kendisine girmiş hatalı kayıtların kalite, rework ve tekrar adımları, her biri kaydının hatalı adımıyla; istenen adımın kendisi (o da bir
// tekrar olabilir) hariç.
async function kararAdimIdleri(db: Db, emirId: number, haric: number): Promise<Map<number, number>> {
  const kayitlar = (await s.hataliKayitlariGetir(db, { acik: false, emirId })).filter((k) => k.hedefEmirId === emirId && k.uretimEmriId === emirId);
  return new Map(kayitlar.flatMap((k) => [k.kaliteIsEmriId, k.reworkIsEmriId, k.tekrarIsEmriId].flatMap((id) => (id === null || id === haric ? [] : [[id, k.isEmriId] as const]))));
}

// Rework parçasının hatalı adımı yeniden geçtiği adım: emir yolunda tekrar adımı, kolda kolun hatalı adımla aynı OP'deki adımı.
async function tekrarAdimi(db: Db, kayit: HataliKaydiSatiri, hedefId: number): Promise<number | null> {
  if (hedefId === kayit.uretimEmriId) return kayit.tekrarIsEmriId;
  const opNo = (await s.isEmriBul(db, kayit.isEmriId))?.opNo;
  return (await s.isEmirleriGetir(db, [hedefId])).find((i) => i.opNo === opNo)?.id ?? null;
}

// 4694-1 a: kabul edilen parça hatalı adımı geçmiş sayılır; kolda ondan sonraki rota adımları (birleşme ileri kaydıysa) yapılacak iştir.
// Rota dışındakiler (kalite, rework, ek) hatalı parça için eklenmiştir, kabul edilen parçaya kalmaz.
function kolunKalanAdimlari(adimlar: readonly IsEmriSatiri[], hataliOpNo: number): IsEmriSatiri[] {
  const tekrarSirasi = adimlar.find((i) => i.opNo === hataliOpNo)?.sira;
  return tekrarSirasi === undefined ? [] : adimlar.filter((i) => i.tur === 'rota' && i.sira > tekrarSirasi);
}

// Hatalı adımdan sonra yalnız hatalı kayıtların kalite, rework ve tekrar adımları varsa parça rotanın sonundadır; emrin kendisinde de, üste
// katılacağı adım olmayan kolunda da. Üste birleşecek kolun sonu değildir; parça üstte sürer. Üstte yalnız hatalı parça adımı kaldıysa sürmez (5091).
// Üst işin kalanı bitip birleşme kalktıysa rotanın kalanı kolun kendisindedir: ayrıldığı kolda adım kalmaması parçayı bitmiş ürün yapmaz.
async function emirdeSonAdim(db: Db, kayit: HataliKaydiSatiri, hedef: { id: number; birlesmeOpNo: number | null }): Promise<boolean> {
  if (hedef.birlesmeOpNo !== null && !(await s.katildigiYerdeIsYok(db, hedef.id))) return false;
  const adimlar = await s.isEmirleriGetir(db, [kayit.uretimEmriId]);
  const hatali = adimlar.find((i) => i.id === kayit.isEmriId);
  if (hatali === undefined) return false;
  if (hedef.id !== kayit.uretimEmriId && kolunKalanAdimlari(await s.isEmirleriGetir(db, [hedef.id]), kayit.opNo).length > 0) return false;
  const kararAdimlari = await kararAdimIdleri(db, kayit.uretimEmriId, hatali.id);
  return adimlar.every((i) => i.sira <= hatali.sira || kararAdimlari.has(i.id));
}

// Hurda, red, kabul ve şartlı kabul: kolda kalite adımından sonraki bekleyen adımlar, emirde rework ve tekrar adımları kalkar. durur:
// parça ayrıldı (hurda, red), emir sağlamsız kalabilir; kabulde parça sağlam geçtiği için emir durmaz.
async function ayrilaniKapat(db: Db, kayit: HataliKaydiSatiri, hedefId: number, kisiId: number, an: string, durur: boolean): Promise<string | null> {
  const kolda = hedefId !== kayit.uretimEmriId;
  await s.kollariKilitle(db, hedefId);
  const hepsi = await s.isEmirleriGetir(db, [hedefId]);
  const adimlar = kolda ? hepsi : [];
  const kalanlar = new Set(durur ? [] : kolunKalanAdimlari(adimlar, kayit.opNo).map((i) => i.id));
  const kalkan = kolda
    ? adimlar.filter((i) => i.durum === 'bekliyor' && !kalanlar.has(i.id)).map((i) => i.id)
    : [kayit.reworkIsEmriId, kayit.tekrarIsEmriId].filter((id): id is number => id !== null);
  for (const id of kalkan) await bekleyeniSil(db, id);
  if (!kolda && durur) await parcasizKoluKes(db, hedefId);
  const kalan = await s.isEmirleriGetir(db, [hedefId]);
  for (const [n, i] of [...kalan].sort((a, b) => a.sira - b.sira).entries()) if (i.sira !== n + 1) await s.isEmriSirasiYaz(db, i.id, n + 1);
  await kolYerleriniTasi(db, hedefId, hepsi);
  if (siradakiIsEmri(kalan) !== null) {
    await siradakiIstasyonuYaz(db, hedefId);
    return !kolda && durur && await hataliDurdu(db, hedefId) ? HATALI_EMIR_DURDU : null;
  }
  const e = await s.ustEmirBul(db, hedefId);
  if (e === null) throw bulunamadi(EMIR_YOK);
  // Üst emrin parçası bu kolda son kez aranıyordu: kol sağlamsız katılınca üst emir durabilir.
  if (await kolSonuysaKatil(db, e, kisiId)) return durur && e.ustEmirId !== null && await hataliDurdu(db, e.ustEmirId) ? HATALI_EMIR_DURDU : null;
  const son = [...kalan].sort((a, b) => b.sira - a.sira)[0];
  await s.fasonlaBitir(db, hedefId, son?.saglamAdet ?? 0, an);
  await emirBittiBildir(db, { uretimEmriId: hedefId, saglamAdet: son?.saglamAdet ?? 0, kisiId });
  await ustKaydiKapat(db, hedefId);
  return kolda || !durur ? null : HATALI_EMIR_DURDU;
}

// Silinmiş ya da okunamayan makinede kimlik kalır; kayıt makinesizmiş gibi görünmez.
const makineOzeti = (id: number | null, makine: ReadonlyMap<number, { kod: string; ad: string }>): HataliKaydiOzeti['makine'] => {
  if (id === null) return null;
  const m = makine.get(id);
  return { id, kod: m?.kod ?? `#${id}`, ad: m?.ad ?? `#${id}` };
};

// 4988: kayıtların hâlâ açık olan sayılmayan adedi (kayıt kimliğiyle). Sorgu sayısı kayıtla artmaz.
async function acikSayilmayanlar(db: Db, satirlar: readonly Pick<HataliKaydiSatiri, 'uretimEmriId' | 'isEmriId' | 'sayilmayanAdet'>[]): Promise<Map<number, HataliSayilmayan>> {
  const sonuc = new Map<number, HataliSayilmayan>();
  const olabilir = satirlar.filter((r) => r.sayilmayanAdet !== 0);
  if (olabilir.length === 0) return sonuc;
  const isEmriIdleri = new Set(olabilir.map((r) => r.isEmriId));
  const hepsi = await s.isEmirleriGetir(db, [...new Set(olabilir.map((r) => r.uretimEmriId))]);
  const aciklar = await adimAciklari(db, hepsi, hepsi.filter((i) => isEmriIdleri.has(i.id)));
  const asanlar = [...aciklar].filter(([, a]) => a.tuketim > a.giren);
  const paylar = await s.hataliPaylari(db, asanlar.map(([id]) => id));
  for (const [id, a] of asanlar) {
    for (const [kayit, adet] of hataliSayilmayanDagit(a.tuketim - a.giren, paylar.filter((p) => p.isEmriId === id))) sonuc.set(kayit, { adet, ...a.onceki });
  }
  return sonuc;
}
// 5346: hatalı kayıtların stokta duran girdisi hangi adımın kaç adetlik girdisidir. Önceki adımda sayılmamış parçanın malzemesi o adımdan
// geçmemiştir; girdisi önceki adımınkidir. İptal edilen kayıt dönmez. hedefEmirId: kararın yazıldığı iş (ayrılan kol).
export interface HataliGirdisi { id: number; uretimEmriId: number; hedefEmirId: number; isEmriId: number; adet: number; karar: string | null; girdiler: { isEmriId: number; adet: number }[] }
export async function hataliGirdileri(db: Db, idler: readonly number[]): Promise<HataliGirdisi[]> {
  const kayitlar = await s.hataliGirdiKayitlari(db, idler);
  const acik = await acikSayilmayanlar(db, kayitlar);
  const sayilmayanlar = kayitlar.filter((k) => acik.has(k.id));
  const adimlar = sayilmayanlar.length === 0 ? [] : await s.isEmirleriGetir(db, [...new Set(sayilmayanlar.map((k) => k.uretimEmriId))]);
  return kayitlar.map(({ id, uretimEmriId, hedefEmirId, isEmriId, girdiIsEmriId, adet, karar }) => {
    const a = acik.get(id);
    const onceki = a === undefined ? undefined : adimlar.find((i) => i.uretimEmriId === uretimEmriId && i.opNo === a.opNo);
    const sayilmayan = onceki === undefined ? 0 : Math.min(a!.adet, adet);
    const girdiler = [{ isEmriId: girdiIsEmriId, adet: adet - sayilmayan }, { isEmriId: onceki?.id ?? girdiIsEmriId, adet: sayilmayan }].filter((g) => g.adet > 0);
    return { id, uretimEmriId, hedefEmirId: hedefEmirId ?? uretimEmriId, isEmriId, adet, karar, girdiler };
  });
}
const sayilmayanOzeti = (r: HataliKaydiSatiri, acik: HataliSayilmayan | undefined): HataliKaydiOzeti['sayilmayan'] => (acik === undefined ? null
  : { ...acik, neden: r.sayilmayanNedeni, nedenYok: r.sayilmayanNedeni !== null ? null : r.sayilmayanAdet === null ? 'eski' : 'smartes' });

const kurulOzeti = (k: HataliKurulBeklemesi | undefined): HataliKaydiOzeti['kurul'] => (k === undefined ? null : { karar: k.karar, ciddiyet: k.ciddiyet });
async function ozetle(db: Db, satirlar: readonly HataliKaydiSatiri[]): Promise<HataliKaydiOzeti[]> {
  const sayilmayan = await acikSayilmayanlar(db, satirlar);
  const nedenler = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n]));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.flatMap((r) => (r.kararKisiId === null ? [r.kisiId] : [r.kisiId, r.kararKisiId])))]);
  const makineIdleri = new Set(satirlar.flatMap((r) => (r.makineId === null ? [] : [r.makineId])));
  const makine = new Map(makineIdleri.size === 0 ? [] : (await makineler(db, { pasiflerDahil: true })).filter((m) => makineIdleri.has(m.id)).map((m) => [m.id, m]));
  const kurulda = await kurulBekleyenler(db, satirlar.filter((r) => r.karar === null && r.iptalZamani === null).map((r) => r.id));
  const oneriler = await oneriOzetleri(db, satirlar.filter((r) => r.karar === null && r.iptalZamani === null).map((r) => r.id));
  const lotlar = hataliLotlariCozucusu === null ? new Map<number, HataliLotlari>() : await hataliLotlariCozucusu(db, satirlar.map((r) => r.id));
  const yerler = hataliYerleriCozucusu === null ? new Map<number, HataliYeri>() : await hataliYerleriCozucusu(db, satirlar.map((r) => r.id));
  const kontrolLotulari = await kontrolLotlari(db, satirlar.flatMap((r) => (r.kontrolLotuNo === null ? [] : [r.isEmriId])));
  const kontrolLotu = (r: HataliKaydiSatiri) => { const l = r.kontrolLotuNo === null ? undefined : kontrolLotulari.get(r.isEmriId)?.lotlar.find((x) => x.no === r.kontrolLotuNo); return l === undefined ? null : { sira: l.sira, toplam: l.toplam }; };
  const kararli = satirlar.filter((r) => r.karar !== null);
  const reworkler = await reworkHedefleri(db, kararli.flatMap((r) => (r.karar === 'rework' && r.reworkIsEmriId !== null ? [r.reworkIsEmriId] : [])));
  const sonrakiler = hataliSonrakiCozucusu === null || kararli.length === 0 ? new Map<number, HataliSonrakiYeri>()
    : await hataliSonrakiCozucusu(db, kararli.map((r) => ({ kayitId: r.id, karar: r.karar, rework: r.reworkIsEmriId === null ? null : reworkler.get(r.reworkIsEmriId) ?? null })));
  return satirlar.map((r) => {
    const neden = nedenler.get(r.hurdaNedeniId);
    return {
      id: r.id, uretimEmri: { id: r.uretimEmriId, emirNo: r.emirNo, parcaNo: r.parcaNo, parcaAd: r.parcaAd },
      isEmri: { id: r.isEmriId, opNo: r.opNo, ad: r.isEmriAd }, hedefEmir: { id: r.hedefEmirId, emirNo: r.hedefEmirNo },
      kaliteIsEmriId: r.kaliteIsEmriId, reworkIsEmriId: r.reworkIsEmriId,
      hurdaNedeni: { id: r.hurdaNedeniId, kod: neden?.kod ?? `#${r.hurdaNedeniId}`, ad: neden?.ad ?? `#${r.hurdaNedeniId}` },
      adet: r.adet, aciklama: r.aciklama, kisi: { id: r.kisiId, ad: kisiler.get(r.kisiId) ?? null }, makine: makineOzeti(r.makineId, makine), zaman: r.zaman, karar: r.karar,
      kararKisi: r.kararKisiId === null ? null : { id: r.kararKisiId, ad: kisiler.get(r.kararKisiId) ?? null },
      kararZamani: r.kararZamani, kararNotu: r.kararNotu, ncrKimlik: r.ncrKimlik,
      arsivde: hataliArsivdeMi({ durum: r.hedefDurum, arsiv: r.hedefArsiv }, { durum: r.kokDurum, arsiv: r.kokArsiv }, r.kokKapanisVar),
      lot: lotlar.get(r.id) ?? { karantina: null, dogan: null, kaynak: null }, kontrolLotu: kontrolLotu(r), sayilmayan: sayilmayanOzeti(r, sayilmayan.get(r.id)), bolunenKayitId: r.bolunenKayitId, ilkAdet: r.ilkAdet,
      kurul: kurulOzeti(kurulda.get(r.id)), oneri: oneriler.get(r.id) ?? null, yer: yerler.get(r.id) ?? null, sonraki: sonrakiler.get(r.id) ?? null,
    };
  });
}

export async function hataliKayitlari(db: Db, secim: { acik: boolean; emirId: number | null; kararli?: boolean }): Promise<HataliKaydiOzeti[]> {
  return ozetle(db, await s.hataliKayitlariGetir(db, secim));
}

// Karar verilmiş kayıtların hafif listesi; ayrıntı hataliKaydi'ndan okunur.
export type HataliKararOzeti = Omit<s.HataliKararListeSatiri, 'hurdaNedeniId' | 'kararKisiId'> & { neden: string; kararKisiAd: string | null; lotNo: string | null };
export async function hataliKararOzetleri(db: Db, sinir: number): Promise<HataliKararOzeti[]> {
  const satirlar = await s.hataliKararSatirlari(db, sinir);
  if (satirlar.length === 0) return [];
  const nedenler = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.flatMap((r) => (r.kararKisiId === null ? [] : [r.kararKisiId])))]);
  const lotlar = hataliLotlariCozucusu === null ? new Map<number, HataliLotlari>() : await hataliLotlariCozucusu(db, satirlar.map((r) => r.id));
  return satirlar.map(({ hurdaNedeniId, kararKisiId, ...r }) => ({
    ...r, neden: nedenler.get(hurdaNedeniId) ?? `#${String(hurdaNedeniId)}`, kararKisiAd: kararKisiId === null ? null : kisiler.get(kararKisiId) ?? null, lotNo: lotlar.get(r.id)?.karantina ?? null,
  }));
}

export const istasyonunBekleyenHatalilari = async (db: Db, istasyonId: number): Promise<HataliKaydiOzeti[]> => ozetle(db, await s.istasyonunBekleyenHatalilari(db, istasyonId));

export const hataliKayitlariOku = async (db: Db, idler: readonly number[]): Promise<HataliKaydiOzeti[]> => (idler.length === 0 ? [] : ozetle(db, await s.hataliKayitlariniBul(db, idler)));
export async function hataliKaydi(db: Db, id: number): Promise<HataliKaydiOzeti | null> {
  const satir = await s.hataliKaydiBul(db, id);
  return satir === null ? null : (await ozetle(db, [satir]))[0] ?? null;
}

// 4694: kalitenin inceleme formunun okuduğu: kayıt özeti, parçanın malzeme kartı (ölçüler için) ve benzer hatalar. İptal edilen kayıt yoktur.
export interface HataliIncelemeKaydi { kayit: HataliKaydiOzeti; malzemeNo: number | null; benzer: { parcaOperasyon: s.BenzerHata; makineNeden: s.BenzerHata | null } }
export async function hataliIncelemeKaydi(db: Db, id: number): Promise<HataliIncelemeKaydi> {
  const satir = await s.hataliKaydiBul(db, id);
  if (satir === null || satir.iptalZamani !== null) throw bulunamadi(HATALI_KAYIT_YOK);
  const benzer = await s.hataliBenzerleriGetir(db, id);
  return {
    kayit: (await ozetle(db, [satir]))[0]!, malzemeNo: (await s.ustEmirBul(db, satir.uretimEmriId))?.malzemeNo ?? null,
    benzer: { parcaOperasyon: benzer.parcaOperasyon, makineNeden: satir.makineId === null ? null : benzer.makineNeden },
  };
}

// 4694: inceleme yalnız kararsız kayda yazılır; satır işlem bitene kadar paylaşımlı kilitlidir (karar araya giremez).
export async function hataliIncelemeyeKilitle(db: Db, id: number): Promise<void> {
  const durum = await s.hataliKaydiDurumuKilitle(db, id);
  if (durum === null || durum.iptal) throw bulunamadi(HATALI_KAYIT_YOK);
  if (durum.kararli) throw cakisma(HATALI_INCELEME_KARARLI);
  await kararBeklemiyor(db, id);
}

// Emir başına adımların hatalı adet toplamı (emirId -> isEmriId -> adet), hataliKayitlari'nın emir listesiyle aynı sonuç: kaydı liste
// sınırına (HATALI_LISTE_SINIRI) ulaşan emirde liste eksik kalırdı, toplam bilinmez sayılır ve emir haritada yoktur. Toplu okumadır.
export async function hataliAdimToplamlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, Map<number, number>>> {
  const idler = [...new Set(emirIdleri)];
  const sonuc = new Map<number, Map<number, number>>();
  if (idler.length === 0) return sonuc;
  const sayilar = new Map((await hataliKayitSayilari(db, idler)).map((x) => [x.emirId, x.sayi]));
  for (const id of idler) if ((sayilar.get(id) ?? 0) < HATALI_LISTE_SINIRI) sonuc.set(id, new Map());
  for (const x of await hataliAdimAdetleri(db, idler)) sonuc.get(x.emirId)?.set(x.isEmriId, x.adet);
  return sonuc;
}

// 4637 D6 (Hatalı −1, 20.12 a; Risk plan TAMAM 7 koşul): operatör kendi son hatalı kaydını kalite karar vermeden iptal eder. Yalnız kol
// yolu: kolun adedi üst emre döner, kol iptal olur (adımları bekler hâlde kalır), kayıt iptal işaretlenir, -K lotu iptal olur; hepsi tek
// işlemde. Genel emir iptal olayı kullanılmaz (stok emri kapanmış sayıp serbest bırakırdı); yalnız plan bayat işareti için iş emirleri
// değişti olayı. Kilit sırası hataliKaydet ve hataliKarariVer ile aynı: üst emir -> kol -> kayıt.
async function iptalDurumu(db: Db, kisiId: number, kayit: HataliKaydiSatiri, an: string, karariyla = false) {
  const ust = await s.ustEmirBul(db, kayit.uretimEmriId);
  const kol = kayit.hedefEmirId === kayit.uretimEmriId ? null : await s.ustEmirBul(db, kayit.hedefEmirId);
  const hataliAdim = await s.isEmriBul(db, kayit.isEmriId);
  const engel = hataliIptalIhlali({
    kayit, karariyla, kisiId, sonKayitId: await s.sonHataliKaydi(db, kayit.isEmriId, kisiId), an,
    ust: ust === null ? null : { durum: ust.durum, arsiv: ust.arsiv, ustEmirId: ust.ustEmirId }, hataliAdimDurumu: hataliAdim?.durum ?? null,
    kol: kol === null ? null : { durum: kol.durum, arsiv: kol.arsiv, ustEmirId: kol.ustEmirId },
    kolAdimlari: kol === null ? [] : await s.isEmirleriGetir(db, [kol.id]), koldaIz: kol === null ? false : await s.koldaIzVar(db, kol.id),
  }) ?? (kol !== null && kol.adet !== kayit.adet ? HATALI_IPTAL_KALITEDEN : null);
  const kurulEngeli = async () => ((await kurulBekleyenler(db, [kayit.id])).has(kayit.id) ? HATALI_KURULDA : (await onerisiBekleyenler(db, [kayit.id])).has(kayit.id) ? HATALI_ONERIDE : (await kurulReddetti(db, kayit.id)) ? HATALI_IPTAL_KALITEDEN : await hataliIptalEngeli?.(db, kayit.id) ?? null);
  // Ayrılan parçanın hatalı kaydı iptal edilse parça sayımdan düşmüş kalır, yeniden sayılınca kararsız sağlama geçebilirdi.
  return { ust, kol, engel: engel ?? ((await ayirmaKaydiMi(db, kayit.id)) ? HATALI_IPTAL_KALITEDEN : await kurulEngeli()) };
}

export async function hataliIptalAdayi(db: Db, kisiId: number, emirId: number, isEmriId: number): Promise<HataliIptalAdayiCevabi> {
  const id = await s.sonHataliKaydi(db, isEmriId, kisiId);
  const kayit = id === null ? null : await s.hataliKaydiBul(db, id);
  if (kayit === null || kayit.uretimEmriId !== emirId) return { kayit: null, engel: null, bitis: null };
  const { engel } = await iptalDurumu(db, kisiId, kayit, await s.anAl(db));
  const neden = (await hurdaNedenleriniListele(db, { yalnizAktif: false })).find((n) => n.id === kayit.hurdaNedeniId);
  return {
    kayit: { id: kayit.id, adet: kayit.adet, hurdaNedeni: { kod: neden?.kod ?? `#${kayit.hurdaNedeniId}`, ad: neden?.ad ?? `#${kayit.hurdaNedeniId}` }, zaman: kayit.zaman },
    engel, bitis: engel === null ? new Date(Date.parse(kayit.zaman) + HATALI_IPTAL_SURESI_DK * 60_000).toISOString() : null,
  };
}

// karariyla (5526): muayene kararının geri alınması kaydı da kaldırır; kararı yazan kişi, süre ve sıra aranmaz.
export async function hataliKaydiIptal(
  db: Db, kisiId: number, emirId: number, kayitId: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void = () => undefined, karariyla = false,
): Promise<HataliIptalCevabi> {
  const ilk = await s.hataliKaydiBul(db, kayitId);
  if (ilk === null || ilk.uretimEmriId !== emirId) throw bulunamadi(HATALI_KAYIT_YOK);
  await ustuOnceKilitle(db, emirId);
  if ((await s.ustEmirBul(db, emirId, true)) === null) throw bulunamadi(EMIR_YOK);
  if (ilk.hedefEmirId !== emirId) await s.ustEmirBul(db, ilk.hedefEmirId, true);
  const kayit = await s.hataliKaydiBul(db, kayitId, true);
  if (kayit === null) throw bulunamadi(HATALI_KAYIT_YOK);
  const an = await s.anAl(db);
  // Kilitler alındı; durum kilit altında yeniden okunur (Risk D6 koşul 4).
  const { ust, kol, engel } = await iptalDurumu(db, kisiId, kayit, an, karariyla);
  if (engel !== null || ust === null || kol === null) throw cakisma(engel ?? HATALI_IPTAL_KALITEDEN);
  if ((await s.adetYaz(db, ust.id, kol.parcaEmirId === ust.id ? ust.adet : ust.adet + kol.adet, ust.surum)) === null) throw eskiSurum();
  if ((await s.hataliKoluIptalYaz(db, kol.id, kol.surum)) === null) throw eskiSurum();
  await kolGeriAlindiBildir(db, { uretimEmriId: kol.id, hedefEmirId: ust.id, kisiId });
  if (!(await s.hataliKaydiIptalYaz(db, kayit.id, kisiId, an))) throw cakisma(HATALI_IPTAL_EDILMIS);
  const lot = karantinaIptalCozucusu === null ? null : (await karantinaIptalCozucusu(db, { hataliKaydiId: kayit.id, kisiId, uretimEmriId: ust.id })).lot;
  await isEmirleriDegistiBildir(db, { uretimEmriId: ust.id, kisiId });
  denetimEki([{ islem: 'hatali-iptal', hataliKaydiId: kayit.id, kolEmirId: kol.id, adet: kayit.adet, karantinaLotu: lot?.lotNo ?? null }]);
  return { kayitId: kayit.id, karantinaLotu: lot };
}
