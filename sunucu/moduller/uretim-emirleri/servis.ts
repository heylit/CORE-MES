import { kayitNoktasi, kisitIhlali } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { kararOlayiMi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { ACIK_EMIR_DURUMLARI, type KuralGecisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CIHAZ_DEVRI_KODU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import { tesisSaati } from '#paylasilan/zaman.ts';
import type {
  AcikAdim, AdimCevabi, BekletGovdesi, Bekletme, AdimKanitiGirdisi, AdimPaylariCevabi, AsimlarCevabi, Canli, KatilimCevabi, MakineDoluAyrintisi, DurusDagilimiCevabi, Emir, EmirAdimi, EmirAyrintiCevabi, EmirDurumu, EmirKaydi, GunlukUretimCevabi, IzlemeEmri, KaliteKarari, KartEmri, OzetCevabi, SayimKaydi, SonOlaylarCevabi, SureOzetiCevabi, TalimatOkunduCevabi, TerminalSartnameleriCevabi, UretimKaydi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denemeIsaretliKimlikler, sistemAyariOku } from '../ayarlar/disari.ts';
import { durusNedeniGetir, durusNedenleriniListele, hurdaNedeniGetir, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import {
  aktifIstasyonlar, calisirMakineler, ekipler, kapasiteKaynaklari, ekipUyeleri, isMerkeziIzinliMi, istasyonGetir, istasyonKisiAtamalari, istasyonlar, kisininIzinliIsMerkezleri, makineGetir, makineYetkinlikleri, uretimKaynaklari, yetkinMi,
} from '../istasyonlar/disari.ts';
import { defterIzleri } from '../denetim/disari.ts';
import { kayitIzleri, kisiBayrakliMi, kisileriListele } from '../kisiler/disari.ts';
import {
  ADIM_YOK, DEVAM_MAKINESI_SECILMELI, devamMakinesi, emirDisiMakineler, emirDisiMakineMetni, DEVRAL_DEGISTI, DURUSTA_SAYIM, LOTTA_HURDA, LOTTA_HURDA_UYARISI, DEVRAL_DURUMU, EKIP_DISI, EMIR_YOK, IS_EMRI_YOK, ISTASYONDA_TEK, ISTASYONSUZ_ADIM, ISTASYON_DOLU, KAPSAM_DISI, KATILIM_ACIK, KATILIM_TEK_ACIK, KATILIM_YOK, MAKINEDE_AYNI_IS, MAKINEDE_TEK, MAKINE_DOLU, MAKINE_SECILEMEZ, MAKINE_SECILMELI, TERMINAL_FASON, acmaIstasyonIhlali, fasonMu,
  adimDegisiyorMu, adimIhlali, baskaOperasyonunMaddesi, talimatDurumu, adimNotuIhlali, NOT_ROTASIZ, AYAR_PLANLI_DEGIL, HAZIRLIK_DURMADI, HAZIRLIK_ZATEN_DURDU, ayarIhlali, hazirlikDurdurmaIhlali, baslatmaIhlali, baslatmaIstasyonIhlali, baslatmaYetkinlikIhlali, bitirmeIhlali, kendiligindenMakine, makineYetkinlikIhlali, calisilacakMakineler, calismaDurumu, devamIhlali,
  duraklatmaIhlali, durdurmaIhlali, durusNedeniIhlali, hurdaNedeniIhlali, hurdaToplamIhlali, HURDA_NEDENI_YOK, katilimUyarisi, katilmaIhlali, makineDoluIhlali, elleAralikCakismasi, saglamToplamIhlali,
  adimlardanGorunum, isEmriSureOzeti as sureOzetiHesapla, kayitAniIhlali, kaynakReddi, sahipReddiMetni, tezgahKaynakReddi, sayimIhlali, SMARTES_URETIMI, sayimYetkiIhlali, siradakiIsEmri, toplamAsimiIhlali,
  ilkAyrim, kararAnlari, MAKINE_AYRIM_UFKU_DK, makineAyrildiMetni,
  MAKINEDE_SMARTES_ISI, ADIM_ACIK_DEGIL, ADIM_BASLAMIS, ADIM_SECILMELI, KATILIM_TEK_ACIK_IS_EMIRSIZ, adimEksikleri, adimKalani, adimTuketimi, baslatilabilirAdimlar, beklemeBitisi, beklemeBitmediMetni, eksiyleBitirmeUyarisi, kararBekleyenBitisIhlali, kararBekleyenBitisUyarisi,
  bolunmusAdetAsimiUyarisi, emirEksiUyarisi, adimOnculleri, oncekiBitmediIhlali, sayimAsimiUyarisi, onculdenGelen, siraDisiBaslatmalar, siraDisiBaslatmaUyarisi, uyarilariBirlestir, varsayilanAdim,
  bitisteBekleyenUyarisi, KAPANIS_KILITLI, kapanisSonucu, ISTASYONSUZ_KISI, baslatanIstasyonuGerekirMi, kisininIstasyonu, adimIlerlemeleri, emirIlerlemesi, ILERLEME_ESASI, katilanKollar,
  MAKINE_ZATEN_ADIMDA, PAYI_YOK_MAKINE, hataliMakinesi, payHatalilariBul, payIlerlemesi, payIstasyonu, duranKisiPaylari, payiAlindi, payiVarMi, sayimMakinesi, butunOnculler,
  bekletmeBaslatmaIhlali, bekletmeIhlali, ayrilanKol, bitenUrun, bekletmeKaldirmaIhlali, listeKontrolu, atlamaIhlali,
} from './kurallar.ts';
import { ayrilanBitisUyarisi, ayrilanKaliteninMetni, grupla, HURDA_SONRASI_AZALTMA, ATAMA_DURUSTA, HEDEF_ASIMI_AYARI, bizdeMuayeneMi, hedefAsimiDurdurur, hedefAsimiIhlali, hedefAsimiUyarisi, UST_KAYIT_ISLEM, KARTSIZ_BASLATMA_ISLEMI, KONTROL_ADIMI_KALITEDEN, atamaDisiMetni, emirBeklemedeMetni, kartsizBaslatmaIhlali, kontrolAdimiMi, otomatikKontrolMu, ustKaydinGorunenDurumu, ustKaydinOzeti } from './kurallar.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AdimPayHatalilari, IstasyonDurumu, MakineAyrimi, OnculTuru, ParcaKalmadi, PlanPayi } from './kurallar.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { hurdaTabaniniKoru } from './hurda-tabani.ts';
import { planBitisleri } from './plan-bitisi.ts';
import { adayMakinedeBaslarsaBirincilYap, adaylariOku, adimAciklari, adimaGiren, adimHedefleri, birlesmeAdimiBiterMi, emirdenGiren, onculSaglami, kararBeklerkenDenetle, kolAdimiBaslarMi, kolSonuysaKatil, parcaKalmayanlar, parcasizKoluKes, fasonaGidenleKoru, muayeneBekleyeniOku, muayeneBelgeKapisi, muayeneKarariniYaz, oncekiAdim, ustuOnceKilitle, sonrakineEksik } from './is-emri-servis.ts';
import { hurdaSayimiBildir, kaliteKarariBildir, lotluSayimMi, saglamSayimiBildir, sayimiTutanAyirma, sayimLotuBagli, stokUzlastir, type SayimLotu } from './sayim-olayi.ts';
import { baslatmaDenetimi } from './baslatma-denetimi.ts';
import { talimatOkunduYaz } from './talimat-okuma.ts';
import { isEmriTerminalSartnameleri } from './sartname-okuma.ts';
import { listeParcaRevizyonlari } from './parca-revizyonu.ts';
import { emirMusteriTerminleri } from './termin-onerisi.ts';
import type { BaslatmaKarti } from './baslatma-denetimi.ts';
import { izinKartiDenetle, izinliKart } from './kartsiz-izin.ts';
import { gorunurUyari } from './operator-uyarilari.ts';
import { type AlismaIzi, alismaIzindenGec, elleEngel, elleKanalindaMi, kuralEtkisi, kuralEtkisiyleGec, KuralGecisiDenetimi } from './kural-gecisi.ts';
import type { KuralGecisiEylemi } from './sorgular.ts';
import { adimBittiBildir, adimYenidenAcildiBildir, ayirmayiGeriVer, type AyirmaSonucu, emirBekletmesiDegistiBildir, emirBittiBildir, hazirlikTamamlandiBildir } from './emir-olaylari.ts';
import { ustKaydiAc, ustKaydiKapat } from './ust-kayit.ts';
import { baskaLottanSayildi, sayimPaylari } from './lot-siniri-kurallar.ts';
import { kararBekleyeniLotlaraDagit, lotSiniriniDenetle, sayilanLotlar, yetenLot } from './lot-siniri.ts';
import { adimGecisi } from './adim-gecisi.ts';
import type { SayimTuru } from './lot-siniri-kurallar.ts';
import { hataliKolKararlari } from './sorgular/kapanis/sorgular.ts';
import { kontrolLotlari, lotHatalilari, lotKaydinaHazirla } from './kontrol-lotu.ts';
import * as sorgular from './sorgular.ts';
import { bitisiGeriAlIhlali, smartesKolNumarasi, smartesKoldaSayildi, GERI_AL_AYIRMA, GERI_AL_HURDAYLA_KAPANDI, GERI_AL_TERMINALDEN_DEGIL, geriAlSonrakiBitti, geriAlTelafi, type GeriAlinanKapanis } from './kurallar.ts';
import { muayeneKararindaMi, muayeneKarariyla, terminaldeMuayeneyiReddet } from './muayene-kapsami.ts';
import { smartesEmriEngeli, smartesSenkronKapsami, smartesYazariyla, yerineAcilaniSoyle } from './smartes-kaynagi.ts';
import { isGunuSayaci, surenBeklemeler } from './bekleme-kademe.ts';
import { emirBeklemeleri, emreKatilanHurdaKararlari, kararBeklemesiniDenetle, musteriOnayiBekleyenler } from './karar-bekleyen.ts';
import { katilanHurdaMetni } from './karar-bekleyen-kurallar.ts';
import { vazgecisiHurdayaCek } from './telafi.ts';
import { siraDisiBaslatmaEkle, siraDisiBaslatmalarGetir } from './sorgular/sira-disi/sorgular.ts';
import type { AcikPayDurusu, AdimDurumSatiri, AdimSatiri, EmirSatiri, IsEmriSatiri, KararGrubu, KayitSatiri, PayDurusuYeri } from './sorgular.ts';

interface Adlar {
  istasyon: Map<number, string>;
  kisi: Map<number, string>;
}

// Aynı işlem bağlantısında sorgular sırayla koşar (eşzamanlı çağrı pg tarafından kullanımdan kaldırıldı).
// Ad tabloları sahibi modüllerden gelir; bulunamayan ad uydurulmaz (yabancı anahtar var olduğunu garanti eder).
// Bir istek içinde art arda koşan komutlar (Arkon kayıt ekleme) kişi kapsamını ve ad tablolarını her satırda yeniden okumasın diye
// çağıranın açtığı kapsamda bir kez okunur. Kapsam yalnız aynı db (transaction) içindir ve çağıran içinde kişi, rol, iş merkezi
// ataması ya da istasyon yazmaz; kapsam dışında okumalar her komutta tazedir.
const onbellekler = new WeakMap<Db, Map<string, Promise<unknown>>>();

export async function komutOnbellegiyle<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (onbellekler.has(db)) return is();
  onbellekler.set(db, new Map());
  try {
    return await is();
  } finally {
    onbellekler.delete(db);
  }
}

// Denetim #25: çağıran (Arkon çevrimdışı kuyruğu) kaydın kendi anını verir; kapsam yalnız o komutun çağrısıdır. Verilmezse an sunucu saatidir.
// Terminal ve Arkon kuyruğu: an emrin son olayından eski olamaz. 4275 elle giriş (elle verilir): "son olaydan önce" denetimi yoktur
// (sınırları giriş kuralı koyar, eski an başlamayı öne çeker). kapanis verilirse (iki saatli başlatma) yer o aralıkla denetlenir ve
// kullanım kapalı yazılır; kullanimsiz verilirse (saatsiz ya da tek saatli) yer tutulmaz. makineId sayımın makinesidir (kullanım olmasa da).
export interface ElleKayitKapsami { adim: number; kapanis?: string; kullanimsiz?: boolean; makineId?: number | null }
const kayitAnlari = new WeakMap<Db, string>();
const elleKapsamlari = new WeakMap<Db, ElleKayitKapsami>();

export async function kayitAniyla<T>(db: Db, an: string | undefined, is: () => Promise<T>, elle?: ElleKayitKapsami): Promise<T> {
  if (an === undefined) return is();
  if (kayitAnlari.has(db)) throw new Error('Kayıt anı kapsamı iç içe açılamaz.');
  kayitAnlari.set(db, an);
  if (elle !== undefined) elleKapsamlari.set(db, elle);
  try {
    return await is();
  } finally {
    kayitAnlari.delete(db);
    elleKapsamlari.delete(db);
  }
}

// 3173: SmartES onayından gelen sayım, onay kaydının kimliğini taşır; kapsam yalnız o komutun çağrısıdır. Kimlik sayım defterinde
// tür başına tekildir: aynı onay ikinci kez yazılamaz.
const kayitKaynaklari = new WeakMap<Db, number>();
// 4851 D6: SmartES'in başlattığı işin tezgâhında terminal işi çalışıyor; iş tezgâhı tutmadan başlar.
const tezgahsizBaslayan = new WeakSet<Db>();
// SmartES satırının son okunduğu an (smartesHareketi verir).
const smartesOkumalari = new WeakMap<Db, Date>();

// 3760: iş SmartES'ten üretiliyor mu: "SmartES: üretim aktarımı" anahtarı açık ve komutun makinesinin (makine yoksa istasyonun bütün
// makinelerinin) etkin kaynağı SmartES. SmartES'ten gelen kayıt (kaynak kapsamı) ve yapısal kalite komutu (hatalı parça) denetlenmez.
// Toplu kayıt (komut önbelleği kapsamı) cevabı bir kez okur; kapsam dışında her komutta tazedir.
const denetimsizKomutlar = new WeakSet<Db>();
export async function smartesDenetimsiz<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (denetimsizKomutlar.has(db)) return is();
  denetimsizKomutlar.add(db);
  try {
    return await is();
  } finally {
    denetimsizKomutlar.delete(db);
  }
}
// 4248 K2: SmartES'ten üreten makinede SmartES dışı komut, terminali kapalı ('yok') makinede terminal, elle'si kapalı makinede elle giriş ve
// Terminal + SmartES'te sahibi olmayan kaynak reddedilir. 4248 K2-3: anahtar kapalıyken (SmartES hiçbir şey aktarmaz) SmartES ve sahiplik
// kuralı bağlamaz, yalnız elle ve Elle kapalı seçimi bağlar; istasyonda böyle bir seçim yoksa makineler okunmaz (toplu kayıtta ek sorgu yok).
async function smartesUretiminiDenetle(
  db: Db, istasyonId: number, makineler: readonly number[] | (() => Promise<readonly number[]>), isEmriId: number | null = null, devralindi = false,
): Promise<void> {
  if (denetimsizKomutlar.has(db)) return;
  // 4850: devralınan emirde çalışmayı terminal ya da elle giriş sayıyorsa SmartES, makinenin kaynağı ne olursa olsun yazamaz.
  if (devralindi && isEmriId !== null && kayitKaynaklari.has(db)) {
    const sahip = await sorgular.adimCalismaSahibi(db, isEmriId);
    if (sahip === 'terminal' || sahip === 'elle') throw cakisma(sahipReddiMetni(sahip));
  }
  const aktarimAcik = await onbellekte(db, 'smartes-aktarim-acik', () => sistemAyariOku(db, 'smartes.sayim-aktarimi'));
  const smartesten = kayitKaynaklari.has(db);
  const gelen = smartesten ? 'smartes' : (sayimKanallari.get(db) ?? 'terminal');
  const kaynaklar = await onbellekte(db, `uretim-kaynaklari:${String(istasyonId)}`, () => uretimKaynaklari(db, [istasyonId]));
  if (!aktarimAcik && !kaynaklar.kanalKisitiVarMi(istasyonId, gelen)) return;
  const makineIdleri = typeof makineler === 'function' ? await makineler() : makineler;
  // 4275 (karar 07.12 SM3 "c"): elle girişte Uyarıyla geç seçiliyse SmartES makinesi geçilir (iz yazılır); öteki yollar durur.
  if (aktarimAcik && !smartesten && kaynaklar.smartesUretirMi(istasyonId, makineIdleri)) {
    await elleEngel(db, 'smartes-makinesi', 'smartes-makinesi', SMARTES_URETIMI, cakisma(SMARTES_URETIMI), { makineler: makineIdleri });
  }
  const etkinler = (makineIdleri.length === 0 ? [null] : makineIdleri).map((m) => kaynaklar.etkin(istasyonId, m));
  // Sahip her komutta tazedir: aynı işlemde elle giriş önce başlatır, sonra sayar.
  const sahip = !aktarimAcik || isEmriId === null || !etkinler.some((e) => e.kaynak === 'ikisi') ? null : await sorgular.adimCalismaSahibi(db, isEmriId);
  for (const e of etkinler) {
    const red = kaynakReddi(e, gelen, sahip);
    if (red !== null) throw cakisma(red);
  }
}

// 4850: devralmada durdurulan çalışmaya ilk başarılı artı yazma (devam, sayım, bitiş) sahibini belirler; emir kilidi altında, bir kez yazılır.
async function calismaSahibiOl(db: Db, emir: { smartesDevri: boolean }, adim: IsEmriSatiri | null, kisiId: number): Promise<void> {
  if (!emir.smartesDevri || adim === null) return;
  await sorgular.calismaSahibiYaz(db, { isEmriId: adim.id, kaynak: kayitKaynaklari.has(db) ? 'smartes' : (sayimKanallari.get(db) ?? 'terminal'), kisiId });
}

// 4623 A: tezgâh bağlantısının adet onayı, duruş sorusu ve Doğrudan kipi bu adımın bu makinedeki çalışmasını terminal sayabiliyor mu
// (null) yoksa nedeni. Etkin kaynak adımın istasyonu ve makineden, sahip çalışmayı başlatan kaynaktan (CORE'a önce kaydedilen).
export async function tezgahSayimReddi(db: Db, isEmriId: number, makineId: number): Promise<string | null> {
  const [adim] = await sorgular.isEmirleriBul(db, [isEmriId]);
  if (adim?.istasyonId == null) return null;
  const etkin = (await uretimKaynaklari(db, [adim.istasyonId])).etkin(adim.istasyonId, makineId);
  const sahip = etkin.kaynak === 'ikisi' ? await sorgular.adimCalismaSahibi(db, isEmriId) : null;
  return tezgahKaynakReddi(etkin, sahip);
}

// Çalışan ya da duran adımın makineleri: açık kullanım, yoksa son kapanan kullanım, o da yoksa adımın atanmış makinesi.
async function adimMakineleri(db: Db, emirId: number, adim: IsEmriSatiri | null): Promise<number[]> {
  const acik = adim === null ? [] : (await sorgular.acikMakineleriGetir(db, [adim.id])).map((k) => k.makineId);
  if (acik.length > 0) return acik;
  const son = await sorgular.sonKapananMakineler(db, emirId, adim?.id ?? null);
  if (son.length > 0) return son;
  return adim?.makineId == null ? [] : [adim.makineId];
}

// 4219 D3: SmartES dışı sayımın yolu (Arkon terminali 'terminal'); kapsam yalnız o komutun çağrısıdır. SmartES kaynağı kapsamı varsa o geçerlidir.
const sayimKanallari = new WeakMap<Db, 'terminal' | 'elle'>();
export async function sayimKanaliyla<T>(db: Db, kanal: 'terminal' | 'elle', is: () => Promise<T>): Promise<T> {
  if (sayimKanallari.has(db)) return is();
  sayimKanallari.set(db, kanal);
  try {
    return await is();
  } finally {
    sayimKanallari.delete(db);
  }
}

// 4390 (Risk k2): yalnız Üretim Terminali'nin (Arkon) komutu operatör terminali kaynağıdır; terminal kanalını açan başka yol (tezgâh
// Doğrudan kipi, örnek makine terminali) operatöre uyarı göstermez, ayarlı geçişte de Durdurur sayılır. Kaynak açıkça verilir.
const operatorTerminalleri = new WeakSet<Db>();
export async function operatorTerminaliyle<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (operatorTerminalleri.has(db)) return is();
  operatorTerminalleri.add(db);
  try {
    return await is();
  } finally {
    operatorTerminalleri.delete(db);
  }
}
// Operatörün Üretim Terminali'nden gelen sayımı: terminal kanalı, operatör kaynağı, SmartES ve elle girişi değil.
export const operatorTerminalSayimiMi = (db: Db): boolean =>
  operatorTerminalleri.has(db) && sayimKanallari.get(db) === 'terminal' && !kayitKaynaklari.has(db) && !elleKanalindaMi(db);

// SmartES kaydı yazılıyor: karşısında soru sorulacak kişi yoktur.
export const smartesKaynaginda = (db: Db): boolean => kayitKaynaklari.has(db);
export async function smartesKaynagiyla<T>(db: Db, kaynakKimligi: number, is: () => Promise<T>, sonOkuma?: Date): Promise<T> {
  if (kayitKaynaklari.has(db)) throw new Error('Sayım kaynağı kapsamı iç içe açılamaz.');
  kayitKaynaklari.set(db, kaynakKimligi);
  if (sonOkuma !== undefined) smartesOkumalari.set(db, sonOkuma);
  try {
    return await smartesSenkronKapsami(db, is);
  } finally {
    kayitKaynaklari.delete(db);
    tezgahsizBaslayan.delete(db);
    smartesOkumalari.delete(db);
  }
}

// 4620 D7a (KURGU T2; Risk D7a koşul 1): lotlu emrin sayımı lotu taşır. Operatör reddi yalnız sunucunun belirlediği kanaldan gelir
// (Üretim Terminali operatör kaynağı); gövdede bunu değiştiren alan yoktur.
// eksi: eksi sayımın adımı ve adedi; lot sorulamayan kanalda en eski YETEN lot seçilir.
export async function sayiminLotu(
  db: Db, emirId: number, istasyonId: number, kisiId: number, refakatPartisiId: number | null, adimId: number | null, eksi?: { isEmriId: number | null; tur: SayimTuru; fark: number },
): Promise<SayimLotu> {
  const c = sayimLotuBagli();
  if (c === null) return { refakatPartisiId, uyari: null };
  const emir = await onbellekte(db, `sayim-lotu:${emirId}:${String(adimId)}`, async () => c.emir(db, emirId, await adimaKatilanPartiler(db, emirId, adimId)));
  const isEmriId = eksi !== undefined && eksi.fark < 0 ? eksi.isEmriId : null;
  return c.lot(db, {
    emir, uretimEmriId: emirId, isEmriId: adimId, istasyonId, kisiId, refakatPartisiId, operator: operatorTerminalSayimiMi(db),
    ...(eksi === undefined || isEmriId === null ? {} : { yeten: (adaylar) => yetenLot(db, { uretimEmriId: emirId, isEmriId, tur: eksi.tur, fark: eksi.fark }, adaylar) }),
    ...(eksi === undefined || eksi.isEmriId === null || eksi.fark <= 0 ? {} : { artan: { isEmriId: eksi.isEmriId } }),
  });
}
// Sayılan adımda ya da onun öncüllerinde emre katılmış partiler: parçaları bu adıma ancak o zaman gelir.
async function adimaKatilanPartiler(db: Db, emirId: number, adimId: number | null): Promise<number[]> {
  const partiler = adimId === null ? [] : await sorgular.katilmisPartiler(db, emirId);
  if (partiler.length === 0) return [];
  const hepsi = await sorgular.isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((i) => i.id === adimId);
  if (adim === undefined) return [];
  const once = butunOnculler(hepsi, adim);
  return partiler.filter((p) => p.isEmriId === null || p.isEmriId === adimId || once.has(p.isEmriId)).map((p) => p.id);
}
// Sayılan adet, parçanın geldiği lotlara bölünür: birden çok lotun parçası bir arada durabilir ve tek kartla sayılabilir. Eksi sayımda pay, lotta
// sayılmış olandır; kartın lotu yetmiyorsa en son sayılan lottan geriye doğru düşer.
export interface LotPayi { refakatPartisiId: number | null; adet: number }
export async function lotPaylari(
  db: Db, g: { uretimEmriId: number; isEmriId: number | null; tur: SayimTuru; fark: number }, lot: SayimLotu,
): Promise<{ paylar: LotPayi[]; uyari: string | null }> {
  const { adaylar } = lot;
  if (adaylar === undefined || adaylar.length < 2 || g.isEmriId === null || g.fark === 0) return { paylar: [{ refakatPartisiId: lot.refakatPartisiId, adet: g.fark }], uyari: null };
  const paylar = g.fark > 0 ? sayimPaylari(adaylar.map((a) => ({ ...a, eldeki: a.adet })), g.fark)
    : sayimPaylari(await sayilanLotlar(db, g.uretimEmriId, g.isEmriId, adaylar, g.tur), -g.fark);
  const oteki = paylar.slice(1);
  return {
    paylar: paylar.filter((p) => p.adet > 0).map((p) => ({ refakatPartisiId: p.aday.id, adet: Math.sign(g.fark) * p.adet })),
    uyari: oteki.length === 0 ? null : baskaLottanSayildi(paylar[0]!.aday.lotNo, oteki.map((p) => ({ lotNo: p.aday.lotNo, adet: p.adet })), g.fark > 0),
  };
}
// Seçilen lotun sınırı. Lotu kendiliğinden seçilen ve hiçbir lotu yetmeyen sayım durmaz: SmartES'in senkronu takılmasın, iz seçilen lotu yazar.
async function eksiSayimSiniri(
  db: Db, emirId: number, kart: number | null, lot: { refakatPartisiId: number | null; yetmedi?: true }, eksi: { isEmriId: number | null; tur: SayimTuru; fark: number },
): Promise<void> {
  if (kart === null && (lot.yetmedi === true || kayitKaynaklari.has(db))) return;
  await lotSiniriniDenetle(db, { uretimEmriId: emirId, lotId: lot.refakatPartisiId, ...eksi });
}

// Emir kilitlendikten sonra çağrılır: son an kilit altında okunur, aynı emre eşzamanlı yazı araya giremez.
async function komutAni(db: Db, emirId: number): Promise<string> {
  const simdi = await sorgular.anAl(db);
  const an = kayitAnlari.get(db);
  if (an === undefined) return simdi;
  const sonAn = elleKapsamlari.has(db) ? null : await sorgular.emrinSonAni(db, emirId);
  // 4851: SmartES kaydı geç okunur; emre arada kayıt yazıldıysa (tezgâhın bırakılması gibi) reddedilmez, son ana yaslanır. Gerçek an SmartES
  // hareketinde ve onay satırında kalır.
  const yazilacak = kayitKaynaklari.has(db) && sonAn !== null && Date.parse(sonAn) > Date.parse(an) ? sonAn : an;
  const ihlal = kayitAniIhlali(yazilacak, sonAn, simdi);
  if (ihlal !== null) throw dogrulama(ihlal, 'an');
  return new Date(yazilacak).toISOString();
}

export function onbellekte<T>(db: Db, anahtar: string, oku: () => Promise<T>): Promise<T> {
  const onbellek = onbellekler.get(db);
  if (onbellek === undefined) return oku();
  const varolan = onbellek.get(anahtar);
  if (varolan !== undefined) return varolan as Promise<T>;
  const okuma = oku();
  onbellek.set(anahtar, okuma);
  okuma.catch(() => onbellek.delete(anahtar));
  return okuma;
}

const adlariAl = (db: Db): Promise<Adlar> => onbellekte(db, 'adlar', () => adlariOku(db));

async function adlariOku(db: Db): Promise<Adlar> {
  const ist = await istasyonlar(db, { pasiflerDahil: true });
  const kisiler = await kisileriListele(db);
  return {
    istasyon: new Map(ist.map((i) => [i.id, i.ad])),
    kisi: new Map(kisiler.map((k) => [k.id, k.ad])),
  };
}

function adli(harita: Map<number, string>, id: number, tur: string): { id: number; ad: string } {
  const ad = harita.get(id);
  if (ad === undefined) throw new Error(`${tur} bulunamadı: ${id}`);
  return { id, ad };
}

// Başlamış ve bitmiş emrin sayaçları; planlı ve iptal emirde canlı yoktur (null). Sağlam terminalin iş emrinden, hurda bütün
// iş emirlerinden gelir: önceki adımda çıkan hurda emrin hurdasıdır.
async function canliHaritasi(db: Db, satirlar: readonly EmirSatiri[]): Promise<Map<number, Canli>> {
  const sonuc = new Map<number, Canli>();
  const idler = satirlar.filter((s) => s.durum === 'basladi' || s.durum === 'bitti').map((s) => s.id);
  if (idler.length === 0) return sonuc;
  const sayaclar = new Map((await sorgular.sayaclariGetir(db, idler)).map((s) => [s.emirId, s]));
  const hurdalar = new Map((await sorgular.hurdaToplamlariGetir(db, idler)).map((s) => [s.emirId, s.hurda]));
  const olaylar = new Map((await sorgular.sonOlaylariGetir(db, idler)).map((o) => [o.emirId, o]));
  const calisanlar = new Map((await sorgular.calisanIsEmirleriGetir(db, idler)).map(({ emirId, bizdeMuayene, ...i }) => [emirId, bizdeMuayene ? null : i]));
  const durusAdlari = olaylar.size === 0
    ? new Map<number, string>()
    : new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  for (const s of satirlar) {
    if (s.durum !== 'basladi' && s.durum !== 'bitti') continue;
    const sayac = sayaclar.get(s.id);
    const hurda = hurdalar.get(s.id) ?? 0;
    if (s.durum === 'bitti') {
      // Kapanış değeri emrin kendisindedir; sayım satırı olmayan (defterden önce bitmiş) emirde de tutarlı kalır.
      sonuc.set(s.id, { calisma: null, saglam: s.saglamAdet ?? 0, hurda, durusNedeni: null, durusBaslangic: null, isEmri: null });
      continue;
    }
    const saglam = sayac?.saglam ?? 0;
    const olay = olaylar.get(s.id) ?? null;
    // 5526: emirde yalnız kararı bekleyen muayene açıksa çalışan ya da duran iş yoktur.
    const calisma = calisanlar.get(s.id) === null ? null : calismaDurumu(olay?.olay ?? null);
    sonuc.set(s.id, {
      calisma,
      saglam,
      hurda,
      durusNedeni: calisma === 'durdu' && olay?.durusNedeniId != null
        ? adli(durusAdlari, olay.durusNedeniId, 'Duruş nedeni')
        : null,
      durusBaslangic: calisma === 'calisiyor' || calisma === null ? null : (olay?.zaman ?? null),
      isEmri: calisanlar.get(s.id) ?? null,
    });
  }
  return sonuc;
}

// 3050 a: beklemedeki emirlerin işareti (neden, not, kim, ne zaman); beklemeyen emir haritada yoktur.
async function bekletmeHaritasi(db: Db, satirlar: readonly EmirSatiri[]): Promise<Map<number, Bekletme>> {
  const idler = satirlar.filter((s) => s.durum === 'planli' || s.durum === 'basladi').map((s) => s.id);
  // Emir kilitliyken okunur: elle bekletme ve değişiklik emri yayını da emri kilitler, aynı istekte değişmez. Başlatma denetimi hep taze okur.
  const aktif = await onbellekte(db, `beklemeler:${idler.join()}`, () => emirBeklemeleri(db, idler));
  if (aktif.length === 0) return new Map();
  const adlar = await adlariAl(db);
  const suren = await surenBeklemeler(db, aktif.filter((b) => b.karar === null).map((b) => b.uretimEmriId));
  // Karar bekleyenin günü uyarıdaki sayıdır; uyarısı olmayan (üst kayıt, kararı verilmiş) emirde boştur.
  const ustKayitlar = new Set(satirlar.filter((s) => s.ustKayit).map((s) => s.id));
  const kararli = aktif.filter((b) => b.karar?.kararBekler === true && !ustKayitlar.has(b.uretimEmriId));
  const kararSayaci = kararli.length === 0 ? null : await isGunuSayaci(db, kararli.map((b) => b.zaman));
  const isGunu = new Map([...[...suren].map(([id, x]) => [id, x.isGunu] as const), ...kararli.map((b) => [b.uretimEmriId, kararSayaci!.gecen(b.zaman)] as const)]);
  return new Map(aktif.map((b) => [b.uretimEmriId, {
    neden: b.neden, ...(b.neden === 'degisiklik' ? { ad: b.ad } : {}), not: b.not, kisi: adli(adlar.kisi, b.kisiId, 'Kişi'), zaman: b.zaman, isGunu: isGunu.get(b.uretimEmriId) ?? null,
  }]));
}

interface ParalelAlanlar { acikAdimlar: AcikAdim[]; baslatilabilirAdimlar: number[] }
const PARALELSIZ: ParalelAlanlar = { acikAdimlar: [], baslatilabilirAdimlar: [] };

const oncekiSaglam = (_a: AdimDurumSatiri, o: AdimDurumSatiri): number => (o.durum === 'tamam' ? (o.saglamAdet ?? 0) : o.saglam);
// Paralel adım okuması (639): açık (çalışan) adımlar ve şimdi başlatılabilecek adımlar, bütün liste için tek sorguda. Bölünmüş ya da
// kol emirde eksik kol hesabı istediği için listede gösterilmez (null); ayrıntı ekranı adimaGiren ile okur.
async function paralelAlanlari(db: Db, satirlar: readonly EmirSatiri[]): Promise<Map<number, ParalelAlanlar>> {
  const sonuc = new Map<number, ParalelAlanlar>();
  const idler = satirlar.filter((s) => s.malzemeNo !== null && (s.durum === 'planli' || s.durum === 'basladi')).map((s) => s.id);
  if (idler.length === 0) return sonuc;
  const emirAdimlari = new Map<number, AdimDurumSatiri[]>();
  for (const a of await sorgular.adimDurumlariGetir(db, idler)) emirAdimlari.set(a.emirId, [...(emirAdimlari.get(a.emirId) ?? []), a]);
  const adlar = await adlariAl(db);
  const simdi = Date.parse(await sorgular.anAl(db));
  for (const id of idler) {
    const hepsi = emirAdimlari.get(id) ?? [];
    const eksikler = adimEksikleri(hepsi);
    const partili = hepsi.some((a) => a.partili);
    sonuc.set(id, {
      acikAdimlar: hepsi.filter((a) => a.durum === 'calisiyor' && !a.bizdeMuayene).map((a) => ({
        isEmriId: a.id, opNo: a.opNo, ad: a.ad, istasyon: a.istasyonId === null ? null : adli(adlar.istasyon, a.istasyonId, 'İstasyon'),
        durum: a.durum, calisma: calismaDurumu(a.sonOlay), makineId: a.makineId, eksik: partili ? null : (eksikler.get(a.id) ?? null),
        hataliAdet: a.hatali,
      })),
      baslatilabilirAdimlar: baslatilabilirAdimlar(hepsi, oncekiSaglam, simdi),
    });
  }
  return sonuc;
}

// İstasyonsuz satır yalnız iş emirli emirde olur (sıradaki iş emri atanmamış ya da fason): listeler onu süzer; komut cevabı
// işin yapıldığı istasyonu `yedekIstasyonId` ile verir.
// Salt okunur izleme: istasyonu olmayan emir (adımları atanmamış ya da bitmiş) istasyonsuz döner.
// 4081: canlı plan bu modülün değil (ADR 0006): plan, verilen iş emirlerinin güncel canlı yerleşimini kablolama.ts çözücüsüyle verir.
// Kayıtsızken (araç, test) listenin planlanan alanları null kalır.
export type PlanZamaniCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<{ isEmriId: number; baslangic: string; bitis: string }[]>;
let planZamani: PlanZamaniCozucusu | null = null;
export function planZamaniCozucusuKaydet(cozucu: PlanZamaniCozucusu | null): void { planZamani = cozucu; }
// 4711, 4924: iş emrinin canlı plandaki başlangıcı ve bitişi; yerleşimi olmayan iş emri haritada yoktur.
const planZamanlari = async (db: Db, isEmriIdleri: readonly number[]): ReturnType<PlanZamaniCozucusu> =>
  (planZamani === null || isEmriIdleri.length === 0 ? [] : planZamani(db, isEmriIdleri));
export const planBaslangiclari = async (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, string>> =>
  new Map((await planZamanlari(db, isEmriIdleri)).map((p) => [p.isEmriId, p.baslangic]));
interface ListeEki { planBaslangic: string | null; planBitis: string | null; planEksikAdim?: number; planDonusuBilinmiyor?: boolean; termin: string | null; musteriTermini: string | null; kapanis: string | null; hataliAdet: number | null }

// 4081: listenin planlanan zamanı (emrin adımlarının canlı plandaki ilk başlangıcı, emrin plan bitişi), termini, kapanış anı ve hatalı adedi.
// Hatalı adet iş emirli emirde adımların hatalı kayıt adetlerinin toplamıdır; kaydı liste sınırına ulaşan emirde toplam bilinmez (null).
async function listeEkleri(db: Db, satirlar: readonly EmirSatiri[], adimlar: ReadonlyMap<number, readonly sorgular.IsEmriSatiri[]>): Promise<Map<number, ListeEki>> {
  const idler = satirlar.map((s) => s.id);
  const sonuc = new Map<number, ListeEki>();
  if (idler.length === 0) return sonuc;
  const isEmriEmri = new Map([...adimlar].flatMap(([emirId, l]) => l.map((i) => [i.id, emirId] as const)));
  const iptaller = new Set(satirlar.filter((s) => s.durum === 'iptal').map((s) => s.id));
  const plan = new Map<number, string>();
  for (const p of await planZamanlari(db, [...isEmriEmri.keys()])) {
    const emirId = isEmriEmri.get(p.isEmriId);
    if (emirId === undefined || iptaller.has(emirId)) continue;
    const o = plan.get(emirId);
    if (o === undefined || Date.parse(p.baslangic) < Date.parse(o)) plan.set(emirId, p.baslangic);
  }
  const bitisler = await planBitisleri(db, idler);
  const adimli = satirlar.filter((s) => s.malzemeNo !== null).map((s) => s.id);
  const adimliKume = new Set(adimli);
  const hataliSayisi = new Map((adimli.length === 0 ? [] : await sorgular.hataliKayitSayilari(db, adimli)).map((x) => [x.emirId, x.sayi]));
  const hatali = new Map<number, number>();
  for (const x of adimli.length === 0 ? [] : await sorgular.hataliAdimAdetleri(db, adimli)) hatali.set(x.emirId, (hatali.get(x.emirId) ?? 0) + x.adet);
  const musteri = await emirMusteriTerminleri(db, idler);
  for (const t of await sorgular.listeTarihleri(db, idler)) {
    const b = bitisler.get(t.id);
    const adimliMi = adimliKume.has(t.id);
    sonuc.set(t.id, {
      planBaslangic: plan.get(t.id) ?? null, planBitis: b?.bitis ?? null, ...(b === undefined ? {} : { planEksikAdim: b.eksikAdim, planDonusuBilinmiyor: b.donusBilinmiyor }),
      termin: t.termin, musteriTermini: musteri.get(t.id) ?? null, kapanis: t.kapanis,
      hataliAdet: !adimliMi || (hataliSayisi.get(t.id) ?? 0) >= sorgular.HATALI_LISTE_SINIRI ? null : hatali.get(t.id) ?? 0,
    });
  }
  return sonuc;
}

// Listelerde emrin yanına yazılan, durumdan anlaşılmayan iki hâl: rotasını bekleyen ve sıradaki adımına sağlam parça kalmayan emir. İkisi de
// olmayan ve işi bitmiş (biten, iptal) emir haritada yoktur; hesap emir sayısından bağımsız sayıda okumayla yapılır.
export interface EmirIsareti { rotaBekliyor?: true; parcaKalmadi?: ParcaKalmadi }
export async function emirIsaretleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirIsareti>> {
  const emirler = await sorgular.surebilecekEmirler(db, emirIdleri);
  const kalmayan = await parcaKalmayanlar(db, emirler.map((e) => e.id));
  return new Map(emirler.flatMap((e) => {
    const p = kalmayan.get(e.id);
    return e.rotaBekliyor || p !== undefined ? [[e.id, { ...(e.rotaBekliyor ? { rotaBekliyor: true } : {}), ...(p === undefined ? {} : { parcaKalmadi: p }) }] as const] : [];
  }));
}

// 5047: açan satırdadır, son düzenleyen defterden okunur. Operatörün emri başlatması, bitirmesi (emir sonraki istasyona geçer) ve adet yazması ile SmartES eşitlemesi
// deftere düşer ama düzenleme sayılmaz: yalnız bu sütunlar değişmişse son düzenleyen değişmez.
const URETIM_SUTUNLARI = ['durum', 'istasyon_id', 'calisma', 'saglam_adet', 'baslama', 'bitis', 'smartes_sayimi', 'smartes_sayim_siniri', 'smartes_esitleme_ani'];
async function emirIzleri(db: Db, satirlar: readonly EmirSatiri[]): Promise<KayitIzi[]> {
  const defter = await defterIzleri(db, 'uretim_emri', satirlar.map((s) => ({ id: s.id })), URETIM_SUTUNLARI);
  return kayitIzleri(db, satirlar.map((s, i) => ({
    acanId: s.acanId, acilis: s.acilma, duzenleyenId: defter[i]?.duzenleyenId ?? null, duzenleme: defter[i]?.duzenleme ?? null,
  })));
}

async function izlemeyeCevir(db: Db, satirlar: readonly EmirSatiri[]): Promise<IzlemeEmri[]> {
  const adlar = await adlariAl(db);
  const canli = await canliHaritasi(db, satirlar);
  const paralel = await paralelAlanlari(db, satirlar);
  const adimlar = new Map<number, sorgular.IsEmriSatiri[]>();
  for (const i of await gorunenIsEmirleri(db, await sorgular.isEmirleriGetir(db, satirlar.map((s) => s.id)), (x) => x.uretimEmriId)) adimlar.set(i.uretimEmriId, [...(adimlar.get(i.uretimEmriId) ?? []), i]);
  const kapanislar = new Map((await sorgular.kapanisDurumlari(db, satirlar.map((s) => s.id))).map((k) => [k.uretimEmriId, kapanisSonucu(k.durum, k.saglamAdet)]));
  const bekleyenler = new Map((await sorgular.bekleyenHatalilar(db, satirlar.filter((s) => s.durum === 'bitti').map((s) => s.id))).map(({ emirId, ...b }) => [emirId, b]));
  const birlesmeler = new Map((await sorgular.birlesmeHedefleri(db, satirlar.map((s) => s.id))).map((b) => [b.id, { id: b.hedefId, emirNo: b.hedefNo, hurda: b.hurda, ayrilan: ayrilanKol(b) }]));
  const bekletmeler = await bekletmeHaritasi(db, satirlar);
  const parcaRevizyonlari = await listeParcaRevizyonlari(db, satirlar.filter((s) => s.malzemeNo !== null).map((s) => s.id));
  const ekler = await listeEkleri(db, satirlar, adimlar);
  const ilerlemeler = await emirlerinIlerlemesi(db, satirlar.filter((s) => s.durum !== 'bitti' && adimlar.has(s.id)));
  const isaretler = await emirIsaretleri(db, satirlar.map((s) => s.id));
  const izler = await emirIzleri(db, satirlar);
  return satirlar.map((s, i) => {
    const { istasyonId, acanId, ...kalan } = s;
    return {
      ...kalan,
      ...(ekler.get(s.id) ?? {}),
      ...(parcaRevizyonlari.get(s.id) ?? {}),
      ...adimlardanGorunum(s, adimlar.get(s.id) ?? []),
      kapanisSonucu: kapanislar.get(s.id) ?? null,
      ...(bekleyenler.has(s.id) ? { bekleyenHatali: bekleyenler.get(s.id)! } : {}),
      birlestigiEmir: birlesmeler.get(s.id) ?? null,
      istasyon: istasyonId === null ? null : adli(adlar.istasyon, istasyonId, 'İstasyon'),
      acan: adli(adlar.kisi, acanId, 'Kişi'),
      canli: canli.get(s.id) ?? null,
      bitenUrun: bitenUrun(s, canli.get(s.id)?.saglam ?? null, ilerlemeler.get(s.id) ?? null),
      ...(paralel.get(s.id) ?? PARALELSIZ),
      bekletme: bekletmeler.get(s.id) ?? null,
      parcaKalmadi: isaretler.get(s.id)?.parcaKalmadi ?? null,
      iz: izler[i],
    };
  });
}

async function emirlereCevir(db: Db, satirlar: readonly EmirSatiri[], yedekIstasyonId: number | null = null): Promise<Emir[]> {
  const adlar = await adlariAl(db);
  const canli = await canliHaritasi(db, satirlar);
  const paralel = await paralelAlanlari(db, satirlar);
  const bekletmeler = await bekletmeHaritasi(db, satirlar);
  return satirlar.map((s) => {
    const { istasyonId, acanId, ...kalan } = s;
    const istasyon = istasyonId ?? yedekIstasyonId;
    if (istasyon === null) throw bulunamadi(EMIR_YOK);
    return {
      ...kalan,
      istasyon: adli(adlar.istasyon, istasyon, 'İstasyon'),
      acan: adli(adlar.kisi, acanId, 'Kişi'),
      canli: canli.get(s.id) ?? null,
      ...(paralel.get(s.id) ?? PARALELSIZ),
      bekletme: bekletmeler.get(s.id) ?? null,
    };
  });
}

async function kayitlariCevir(db: Db, satirlar: readonly KayitSatiri[]): Promise<UretimKaydi[]> {
  const adlar = await adlariAl(db);
  const durus = satirlar.some((k) => k.durusNedeniId !== null)
    ? new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  const hurda = satirlar.some((k) => k.hurdaNedeniId !== null)
    ? new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  return satirlar.map(({ kisiId, istasyonId, durusNedeniId, hurdaNedeniId, kararVerenId, ...kalan }) => ({
    ...kalan,
    kisi: adli(adlar.kisi, kisiId, 'Kişi'),
    ...(kararOlayiMi(kalan.olay)
      ? { kararVeren: kararVerenId === null ? null : adli(adlar.kisi, kararVerenId, 'Kişi') }
      : {}),
    istasyon: adli(adlar.istasyon, istasyonId, 'İstasyon'),
    durusNedeni: durusNedeniId === null ? null : adli(durus, durusNedeniId, 'Duruş nedeni'),
    hurdaNedeni: hurdaNedeniId === null ? null : adli(hurda, hurdaNedeniId, 'Hurda nedeni'),
  }));
}

// Terminal komutu istasyonlu emirde çalışır; iş emirli emirde sıradaki iş emri atanmamışsa ya da fasonsa istasyon yoktur.
function istasyonu(emir: EmirSatiri): number {
  if (emir.istasyonId === null) throw cakisma(ISTASYONSUZ_ADIM);
  return emir.istasyonId;
}

async function istasyonDurumu(db: Db, id: number): Promise<IstasyonDurumu> {
  if ((await istasyonGetir(db, id)) === null) return 'yok';
  return (await aktifIstasyonlar(db)).some((i) => i.id === id) ? 'aktif' : 'pasif';
}

// Kısıtı olmayan (ya da kısıttan muaf) kişi her iş merkezinde çalışır; kısıtlı kişi yalnız listedekilerde.
// 4248 E1: elle girişte girenin de kapsamı aranır (komut operatörün kapsamını arar).
// 4271 (karar 07.12 madde 2): alışma kipinde girişte (başlat, devam, ayar, katıl, devral) kapsam dışı geçilir ve iz yazar; sonraki komut
// (emri verilen) yalnız aynı kişinin bu emirde girişte bıraktığı izle geçer. Emri verilmeyen (elle giriş) bugünkü gibi durur.
export async function kapsaminda(
  db: Db, kisiId: number, istasyonId: number, alisma?: { giris: AlismaIzi } | { emirId: number },
): Promise<void> {
  const istasyon = await onbellekte(db, `istasyon:${istasyonId}`, () => istasyonGetir(db, istasyonId));
  if (istasyon === null) return;
  const izinli = await onbellekte(db, `izinli:${kisiId}`, () => kisininIzinliIsMerkezleri(db, kisiId));
  if (isMerkeziIzinliMi(izinli, istasyon.isMerkeziId)) return;
  if (alisma === undefined) throw yetkiYok(KAPSAM_DISI);
  if ('giris' in alisma) await kuralEtkisiyleGec(db, 'kapsam-disi', KAPSAM_DISI, yetkiYok(KAPSAM_DISI), alisma.giris);
  else await alismaIzindenGec(db, 'kapsam-disi', yetkiYok(KAPSAM_DISI), kisiId, alisma.emirId);
}

async function adimlariCevir(db: Db, emirId: number, isEmriId: number | null = null): Promise<EmirAdimi[]> {
  const satirlar: AdimSatiri[] = await sorgular.adimlariGetir(db, emirId, isEmriId);
  if (satirlar.length === 0) return [];
  const adlar = await adlariAl(db);
  const maddelerinki = satirlar[0]?.isEmriId ?? null;
  const anahtar = maddelerinki === null ? null : await sorgular.notAnahtari(db, maddelerinki);
  const notlar = anahtar === null ? [] : await sorgular.adimNotlari(db, emirId, anahtar, satirlar.map((a) => a.sira));
  // Terminal adımın resim ve videosunu rotanın talimat ucundan bu künyeyle okur; emir açılırken sabitlenen sürümdür.
  const kunye = anahtar === null || anahtar.talimatSurumu === null ? null : { urunId: anahtar.malzemeNo, opNo: anahtar.opNo, surum: anahtar.talimatSurumu };
  const not = (sira: number, buEmir: boolean) => {
    const n = notlar.find((x) => x.sira === sira && x.buEmir === buEmir);
    return n === undefined ? null : { metin: n.metin, yazan: adli(adlar.kisi, n.kisiId, 'Kişi'), zaman: n.zaman, emirId: n.emirId };
  };
  return satirlar.map(({ tamamlayanId, isEmriId: _ie, kanitOlcum, kanitSecim, kanitFoto, kontrol, ...kalan }) => ({
    ...kalan,
    kontrol: listeKontrolu(kontrol),
    tamamlayan: tamamlayanId === null ? null : adli(adlar.kisi, tamamlayanId, 'Kişi'),
    kanit: kanitOlcum === null && kanitSecim === null && kanitFoto === null ? null : { olcum: kanitOlcum, secim: kanitSecim, foto: kanitFoto },
    gecenNot: not(kalan.sira, false),
    buNot: not(kalan.sira, true),
    talimat: kunye,
  }));
}

async function emirdenCevap(db: Db, id: number, yedekIstasyonId: number | null = null): Promise<{ emir: Emir }> {
  const satir = await sorgular.emirBul(db, id);
  if (satir === null) throw bulunamadi(EMIR_YOK);
  const [emir] = await emirlereCevir(db, [satir], yedekIstasyonId);
  if (emir === undefined) throw bulunamadi(EMIR_YOK);
  return { emir };
}

// 4282 Risk p2: partilere dağıtılmış ana emir üretmez; üretim yazan her terminal ve SmartES komutu (başlat, devam, devral, sayım, hurda,
// bitir) emri burada kilitler ve tek yerde reddedilir. Üretim yazmayan komut (bekletmeyi kaldırma, eski sayımın kalite kararı, adım notu)
// `uretim` false ile gelir.
async function kilitliEmir(db: Db, id: number, uretim = true, isEmriId: number | null = null): Promise<EmirSatiri & { smartesDevri: boolean }> {
  const kilitli = await sorgular.emirKilitle(db, id);
  if (kilitli === null) throw bulunamadi(EMIR_YOK);
  const { smartesYonetiyor, ...satir } = kilitli;
  if (uretim && satir.durum === 'iptal') await yerineAcilaniSoyle(db, id);
  if (uretim && satir.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  if (uretim) await smartesEmriEngeli(db, id, smartesYonetiyor, isEmriId);
  return satir;
}

/* ---------------- paralel adım (kart 639) ---------------- */

// 3784: başka istasyonun makinesine verilen adımda kişinin kapsamı, yetkinliği, ekibi ve makine seçimi o makinenin istasyonundadır; kayıtlar
// (olay, sayım, katılım, kullanım) adımın kayıtlı istasyonunda kalır: stok konumu, hazırlık ve kurulum planın istasyonunu okur (Risk D3).
type KomutSatiri = IsEmriSatiri & { sahaIstasyonId?: number };
interface KomutAdimi { hepsi: IsEmriSatiri[]; adim: KomutSatiri | null }

async function sahaIstasyonunda(db: Db, adim: IsEmriSatiri | null): Promise<KomutSatiri | null> {
  if (adim === null) return null;
  const a = await adiminAtamasi(db, adim.id);
  return a?.tur === 'makine' && a.istasyonId !== null && a.istasyonId !== adim.istasyonId ? { ...adim, sahaIstasyonId: a.istasyonId } : adim;
}

// Komutun adımı. Verilen adım bu emrin olmalıdır. Verilmezse emrin terminaldeki tek açık adımı, açık adım yoksa sıradaki adım kullanılır;
// iki açık adım varsa adım sorulur. Böylece iş emirsiz eski emir ve tek adımlı akış bugünkü gibi kalır.
async function komutAdimi(db: Db, emir: EmirSatiri, isEmriId: number | undefined): Promise<KomutAdimi> {
  if (emir.malzemeNo === null) {
    if (isEmriId !== undefined) throw bulunamadi(IS_EMRI_YOK);
    return { hepsi: [], adim: null };
  }
  const hepsi = await sorgular.isEmirleriGetir(db, [emir.id]);
  if (isEmriId !== undefined) {
    const adim = hepsi.find((i) => i.id === isEmriId);
    if (adim === undefined) throw bulunamadi(IS_EMRI_YOK);
    terminaldeMuayeneyiReddet(db, adim);
    return { hepsi, adim: await sahaIstasyonunda(db, adim) };
  }
  const adim = varsayilanAdim(hepsi);
  if (adim === ADIM_SECILMELI) throw cakisma(ADIM_SECILMELI);
  // Adımı söylenmemiş komut, çalışan tek adım muayeneyse emrin üstüne yazılmaz.
  terminaldeMuayeneyiReddet(db, adim?.durum === 'calisiyor' ? adim : hepsi.find((i) => i.durum === 'calisiyor' && bizdeMuayeneMi(i)) ?? null);
  return { hepsi, adim: await sahaIstasyonunda(db, adim) };
}

// Adımı verilen komutta kapsam ve kayıt adımın istasyonundadır; verilmeyende emrin istasyonunda (bugünkü kural).
const yetkiIstasyonu = (adim: KomutSatiri | null, istasyonId: number): number => adim?.sahaIstasyonId ?? istasyonId;

// 4027 a: bölünmüş adımda komutun makineleri (verilmezse kişinin adımdaki açık makineleri) bir payın makinesiyse kapsam, yetkinlik ve makine
// seçimi o makinenin istasyonundadır (kurallar.payIstasyonu); değilse adımın sahası (yetkiIstasyonu). Kayıtlar adımın istasyonunda kalır (3784).
async function komutYetkiIstasyonu(
  db: Db, adim: KomutSatiri | null, istasyonId: number, kisiId: number, makineler?: readonly number[],
): Promise<number> {
  const saha = yetkiIstasyonu(adim, istasyonId);
  if (adim === null) return saha;
  const paylar = await adiminPaylari(db, adim.id);
  if (paylar.length === 0) return saha;
  const secilen = makineler !== undefined && makineler.length > 0
    ? makineler : [...new Set((await sorgular.adiminAcikMakineleri(db, adim.id)).filter((k) => k.kisiId === kisiId).map((k) => k.makineId))];
  const istasyonu = new Map<number, number | null>();
  for (const m of secilen) istasyonu.set(m, (await onbellekte(db, `makine:${m}`, () => makineGetir(db, m)))?.istasyonId ?? null);
  return payIstasyonu(paylar, secilen, istasyonu) ?? saha;
}

function komutIstasyonu(emir: EmirSatiri, adim: KomutSatiri | null, isEmriId: number | undefined): number {
  if (isEmriId === undefined || adim === null) return istasyonu(emir);
  if (fasonMu(adim)) throw cakisma(TERMINAL_FASON);
  if (adim.istasyonId === null) throw cakisma(ISTASYONSUZ_ADIM);
  return adim.istasyonId;
}

// Adımın çalışma hâli kendi olaylarından türer (646 a); iş emirsiz eski emirde emrin olaylarından.
async function adimCalismasi(db: Db, emirId: number, adim: IsEmriSatiri | null) {
  const olay = adim === null ? ((await sorgular.sonOlaylariGetir(db, [emirId]))[0] ?? null) : await sorgular.adimSonOlayi(db, emirId, adim.id);
  return calismaDurumu(olay?.olay ?? null);
}

// 1890 a: istasyonu boş kişi adımı başlatanın o günkü istasyonunu alır; sonraki komutlar (sayım, duruş, bitiş) adımın istasyonunu okur.
// Adımsız komutta emrin istasyonu da boştur (sıradaki adımdan türer), o yüzden emre de yazılır.
async function baslatanIstasyonunuVer(
  db: Db, kisiId: number, emir: EmirSatiri, isEmri: KomutSatiri | null, isEmriId: number | undefined,
): Promise<{ emir: EmirSatiri; isEmri: KomutSatiri | null }> {
  if (isEmri === null || !baslatanIstasyonuGerekirMi(isEmri)) return { emir, isEmri };
  const istasyonId = kisininIstasyonu(await istasyonKisiAtamalari(db, { kisiId }), kisiId);
  if (istasyonId === null) throw cakisma(ISTASYONSUZ_KISI);
  await sorgular.kisiAdimiIstasyonunuYaz(db, isEmri.id, istasyonId);
  if (isEmriId !== undefined || emir.istasyonId !== null) return { emir, isEmri: { ...isEmri, istasyonId } };
  await sorgular.emirIstasyonuYaz(db, emir.id, istasyonId);
  return { emir: { ...emir, istasyonId }, isEmri: { ...isEmri, istasyonId } };
}

// Kilit, kapsam ve (kilit altında okunan) çalışma durumu: sayım ve duruş komutlarının ortak girişi. Adımı verilen komut çalışan adımda olur.
// payKapsami (4027 a): yalnız kişinin kendi payına dokunan komut (sayım, devam, katılım, makine ekleme) payın istasyonunda denetlenir; adımın
// bütün kullanım ve katılımlarını kapatan komut (duraklat, durdur, devral, bitir) adımın sahasında kalır (Risk B1).
async function komutBaglami(
  db: Db, kisiId: number, id: number, isEmriId?: number, secilenMakineler?: readonly number[], smartesMuaf = false, payKapsami = false,
  giris?: KuralGecisiEylemi, gecis?: KuralGecisiDenetimi,
) {
  const emir = await kilitliEmir(db, id, true, isEmriId ?? null);
  const { hepsi, adim } = await komutAdimi(db, emir, isEmriId);
  const istasyonId = komutIstasyonu(emir, adim, isEmriId);
  const yetkiIstasyonId = payKapsami ? await komutYetkiIstasyonu(db, adim, istasyonId, kisiId, secilenMakineler) : yetkiIstasyonu(adim, istasyonId);
  await kapsaminda(db, kisiId, yetkiIstasyonId, giris === undefined ? { emirId: id } : { giris: { uretimEmriId: id, isEmriId: adim?.id ?? null, kisiId, eylem: giris, ...(gecis === undefined ? {} : { gecis }) } });
  if (isEmriId !== undefined && adim?.durum !== 'calisiyor') throw cakisma(ADIM_ACIK_DEGIL);
  // Varsayılan adım çalışmıyorsa (emir adımlar arasında) komut emir kuralıyla reddedilir; kayıt adımsız eski yoldan gider.
  const calisan = adim?.durum === 'calisiyor' ? adim : null;
  // 3760: devam seçilen makinede sürer; seçim yoksa adımın makinelerinde.
  if (!smartesMuaf) await smartesUretiminiDenetle(db, istasyonId, secilenMakineler?.length ? secilenMakineler : () => adimMakineleri(db, id, calisan ?? adim), (calisan ?? adim)?.id ?? null, emir.smartesDevri);
  return { emir, hepsi, adim: calisan, istasyonId, yetkiIstasyonId, calisma: await adimCalismasi(db, id, calisan) };
}

async function sayimYetkisiniDenetle(db: Db, kisiId: number, id: number, duzeltebilir: boolean, isEmriId: number | null = null): Promise<void> {
  if (duzeltebilir) return;
  const ihlal = sayimYetkiIhlali(await sorgular.adimaKatildiMi(db, id, kisiId, isEmriId), false);
  if (ihlal !== null) throw yetkiYok(ihlal);
}

// Adım verilirse o adımın, verilmezse terminal iş emrinin (iş emirsiz emirde emrin) sayaçları.
async function sayaclar(db: Db, id: number, isEmriId: number | null = null): Promise<{ saglam: number; hurda: number; kararBekliyor: number; ayrilan: number }> {
  const [sayac] = isEmriId === null ? await sorgular.sayaclariGetir(db, [id]) : await sorgular.adimSayaclariGetir(db, [isEmriId]);
  return { saglam: sayac?.saglam ?? 0, hurda: sayac?.hurda ?? 0, kararBekliyor: sayac?.kararBekliyor ?? 0, ayrilan: sayac !== undefined && 'ayrilan' in sayac ? sayac.ayrilan : 0 };
}

// 1248 a: öncül listeli adımda her öncülün şu ana kadarki sağlamı (bitmişse kapanışı); başlatma uyarısı öncül başına denetler.
async function onculSaglamlari(db: Db, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri): Promise<(o: IsEmriSatiri) => number> {
  return onculSaglami(db, adim.uretimEmriId, hepsi, adimOnculleri(hepsi, adim).map((o) => o.adim));
}

// Adıma giren: ilk adımda null; bağımsız adımda emir adedi (önceki adıma bağlı değildir); öteki adımda önceki adımın sağlamı (adimaGiren).
// Öncül listeli dal başı bağımsız adım gibidir: emir adedi girer, dal adımında çarpanla (emirdenGiren).
async function adimGirisi(db: Db, emir: EmirSatiri, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri): Promise<number | null> {
  if (adim.bagimlilik === 'bagimsiz' || (adim.onculler !== null && adimOnculleri(hepsi, adim).length === 0)) {
    return hepsi.some((i) => i.sira < adim.sira) ? emirdenGiren(db, emir, hepsi, adim) : null;
  }
  return adimaGiren(db, emir.id, hepsi, adim);
}

// Operasyona giren parça (seri verme denetimi): önceki adım varsa onun sağlamı, yoksa emirden giren. onayBekleyen: önceki adımda ilk parça
// kararı bekleyen, henüz sağlam sayılmayan adet. hedef: emrin bu operasyondan beklediği adet. Emirde o operasyon yoksa null.
export interface OperasyonGirisi { isEmriId: number; giren: number; ilkAdim: boolean; onayBekleyen: number; hedef: number }
export async function operasyonGirisi(db: Db, emirId: number, isEmriId: number): Promise<OperasyonGirisi | null> {
  const emir = await sorgular.emirBul(db, emirId);
  if (emir === null) return null;
  const hepsi = await sorgular.isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((i) => i.id === isEmriId && i.durum !== 'iptal');
  if (adim === undefined) return null;
  const hedef = await emirdenGiren(db, emir, hepsi, adim);
  const oncekinden = adim.bagimlilik === 'bagimsiz' ? null : await adimaGiren(db, emirId, hepsi, adim);
  const onceki = oncekinden === null ? undefined : oncekiAdim(hepsi, adim);
  return {
    isEmriId: adim.id, giren: oncekinden ?? hedef, ilkAdim: oncekinden === null,
    onayBekleyen: onceki === undefined ? 0 : (await sayaclar(db, emirId, onceki.id)).kararBekliyor, hedef,
  };
}

// Denetim #31, 647 a: adımın sağlamı ve karar bekleyeni adıma girenle sınırlıdır. Aşım reddedilmez, uyarı döner; iz sayım defterindedir
// (asimlarGetir). İş emirsiz eski emirde sınır yoktur.
async function adimGirdisiUyarisi(db: Db, emir: EmirSatiri, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri | null, fark: number, hurdayla = false): Promise<string | null> {
  if (fark <= 0 || adim === null) return null;
  const sayac = await sayaclar(db, emir.id, adim.id);
  const mevcut = sayac.saglam + sayac.kararBekliyor + (hurdayla ? sayac.hurda : 0);
  const giren = await adimGirisi(db, emir, hepsi, adim);
  if (giren === null && await sorgular.bolunmusMu(db, emir.id)) {
    return gorunurUyari(db, 'girenden-fazla', bolunmusAdetAsimiUyarisi(await emirdenGiren(db, emir, hepsi, adim), mevcut, fark, adim.opNo));
  }
  return gorunurUyari(db, 'girenden-fazla', sayimAsimiUyarisi(giren, mevcut, fark, adim.opNo));
}

// 4672 madde 1 a: hedef aşımı her sayım yolunda (SmartES ve Üretim akışı elle girişi kendi kurallarıyla hariç). Öncüllü adımın girdi
// aşımı adimGirdisiUyarisi'ndadır; burada yalnız Durdurur reddi ve öncülsüz adımın uyarısı eklenir. 4695: ret sınırı terminalin
// gösterdiği hedeftir (adımın adedi); önceki adım geç sayılıyorsa haklı sayım reddedilmez, girdi aşımı uyarısı döner.
async function hedefAsiminiDenetle(db: Db, emir: EmirSatiri, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri | null, fark: number): Promise<string | null> {
  if (fark <= 0 || adim === null || kayitKaynaklari.has(db) || elleKanalindaMi(db)) return null;
  const sayac = await sayaclar(db, emir.id, adim.id);
  const mevcut = sayac.saglam + sayac.kararBekliyor;
  const hedef = await emirdenGiren(db, emir, hepsi, adim);
  if (hedefAsimiDurdurur(await sistemAyariOku(db, HEDEF_ASIMI_AYARI), hedef, mevcut, fark)) throw cakisma(hedefAsimiIhlali(hedef, mevcut + fark, adim.opNo));
  return (await adimGirisi(db, emir, hepsi, adim)) === null ? hedefAsimiUyarisi(hedef, mevcut, fark, adim.opNo) : null;
}

// 654 a: adım, sonraki adımın aldığından az sağlamla biterse uyarır (hesap sonrakineEksik). Sonraki adım bağımsızsa bu adıma bağlı değildir.
async function eksiyleBitisUyarisi(db: Db, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, kapanis: number): Promise<string | null> {
  const eksik = await sonrakineEksik(db, hepsi, adim, kapanis);
  if (eksik === null) return null;
  const sayilan = Math.min(eksik.adet, Math.max(0, adimTuketimi((await sorgular.adimSayaclariGetir(db, hepsi.filter((i) => i.opNo === eksik.opNo).map((i) => i.id)))[0]) - kapanis));
  return gorunurUyari(db, 'eksi-bakiye', eksiyleBitirmeUyarisi(kapanis, { opNo: eksik.opNo, sayilan: kapanis + sayilan, ayrilan: eksik.adet - sayilan }, adim.opNo));
}

// Emir eksi bakiyeyle biterse uyarır (tasarım 639 §5): her adımın girdisi ve sayılanı adimAciklari ile.
async function emirEksiBitisUyarisi(db: Db, emir: EmirSatiri): Promise<string | null> {
  if (emir.malzemeNo === null) return null;
  const hepsi = await sorgular.isEmirleriGetir(db, [emir.id]);
  const aciklar = await adimAciklari(db, hepsi, hepsi);
  return gorunurUyari(db, 'eksi-bakiye', emirEksiUyarisi(hepsi.flatMap((i) => {
    const a = aciklar.get(i.id);
    return a === undefined ? [] : [{ opNo: i.opNo, eksik: a.giren - a.tuketim, onceki: a.onceki }];
  })));
}

// 4282: üst kayıt açık emir değildir (işi partilerdedir); Arkon paketi, takımhane, stok panosu, kalite, atölye, markalama, toplantı ve plan
// bu listeden okur.
export async function emirleriListele(db: Db, durum: EmirDurumu | undefined): Promise<{ emirler: Emir[] }> {
  return { emirler: await emirlereCevir(db, (await sorgular.emirleriGetir(db, durum ?? null, true)).filter((e) => !e.ustKayit)) };
}

// 4471 D3: karar bekleyen parçası olan bitmiş ya da arşivlenmiş emirler (Kalite Merkezi ilk parça bekleyenleri).
export async function kararBekleyenBitmisEmirler(db: Db): Promise<Emir[]> {
  const satirlar = (await sorgular.kararBekleyenBitmisEmirleriGetir(db)).filter((e) => !e.ustKayit), sonuc: EmirSatiri[] = [];
  for (const e of satirlar) sonuc.push(e.istasyonId === null ? { ...e, istasyonId: await sorgular.sonSayanIstasyon(db, e.id) } : e);
  return emirlereCevir(db, sonuc);
}

// Salt okunur liste: istasyonsuz emirler yalnız istenirse gelir; Atölye, Stok ve Arkon'un açık emir okuması istasyonlu kalır.
export async function izlemeListesi(
  db: Db, durum: EmirDurumu | undefined, istasyonsuzDahil: boolean, hepsi = false,
): Promise<{ emirler: IzlemeEmri[] }> {
  // Adımlar arasında satır 'planli' iken görünen durum 'basladi'dir: açık durumlarla süzme görünen durumla yapılır.
  const acikSuzgec = durum === 'planli' || durum === 'basladi';
  const satirlar = await sorgular.emirleriGetir(db, acikSuzgec ? null : durum ?? null, !istasyonsuzDahil, hepsi);
  // 4282: üst kaydın açık adımları çalışmaz; haritada ve atölye listesinde partileri görünür.
  const emirler = await izlemeyeCevir(db, await gizlileriAyikla(db, satirlar.filter((e) => !e.ustKayit || !(ACIK_EMIR_DURUMLARI as readonly EmirDurumu[]).includes(e.durum))));
  return { emirler: acikSuzgec ? emirler.filter((e) => e.durum === durum) : emirler };
}

// Kimliği verilen emirler listedeki biçimiyle, durumu ne olursa olsun; üst kaydın durumu partilerinden gelir (emirAyrintisi ile aynı).
export async function emirSatirlari(db: Db, idler: readonly number[]): Promise<IzlemeEmri[]> {
  if (idler.length === 0) return [];
  const satirlar = await sorgular.emirleriKimlikleGetir(db, idler);
  const ustler = satirlar.filter((e) => e.ustKayit).map((e) => e.id);
  const baslamis = ustler.length === 0 ? new Set<number>() : await sorgular.partisiBaslamisUstKayitlar(db, ustler);
  return (await izlemeyeCevir(db, satirlar)).map((e) => (ustler.includes(e.id) ? { ...e, durum: ustKaydinGorunenDurumu(e.durum, baslamis.has(e.id)) } : e));
}

// Son `gun` günde kapanan emirler, izleme biçiminde (Fabrika Haritası; karar 1613 a).
export async function yeniKapananlar(db: Db, gun: number, istasyonsuzDahil: boolean): Promise<{ emirler: IzlemeEmri[] }> {
  return { emirler: await izlemeyeCevir(db, await gizlileriAyikla(db, await sorgular.yeniKapananEmirleriGetir(db, gun, !istasyonsuzDahil))) };
}

// Deneme işaretli emir listelerde görünmez (3395 madde 2); ayrıntı ve temizlik ekranı açar, işaret kalkınca listeye döner.
export async function gizlileriAyikla<T extends { id: number }>(db: Db, satirlar: T[]): Promise<T[]> {
  const gizli = new Set(await denemeIsaretliKimlikler(db, 'uretim_emri'));
  return gizli.size === 0 ? satirlar : satirlar.filter((s) => !gizli.has(s.id));
}

// Biten (bitmiş ya da iptal) emirler, en yeni önce, sayfalı (kart #1323).
export async function bitenEmirler(
  db: Db, suzgec: sorgular.BitenSuzgeci, istasyonsuzDahil: boolean, sayfa: { sayfa: number; sayfaBoyu?: number | undefined } & Parameters<typeof sorgular.bitenEmirleriGetir>[3],
): Promise<SayfaliListe<IzlemeEmri>> {
  const s = { ...suzgec, gizli: await denemeIsaretliKimlikler(db, 'uretim_emri') };
  return sayfaliListe(sayfa, {
    say: () => sorgular.bitenEmirSay(db, s, !istasyonsuzDahil),
    satirlar: async (d) => izlemeyeCevir(db, await sorgular.bitenEmirleriGetir(db, s, !istasyonsuzDahil, sayfa, d)),
  });
}

// Tek açık emir, listedeki biçimiyle (acikEmirler'in tek kayıtlık karşılığı); açık değilse, terminale düşmemişse ya da yoksa null.
export async function acikEmir(db: Db, id: number): Promise<Emir | null> {
  const satir = await sorgular.emirBul(db, id);
  if (satir === null || satir.istasyonId === null || satir.ustKayit || !(ACIK_EMIR_DURUMLARI as readonly EmirDurumu[]).includes(satir.durum)) return null;
  return (await emirlereCevir(db, [satir]))[0] ?? null;
}

// Terminal açık operasyonunu verir, adımlar onundur; verilmezse emrin sıradaki operasyonunun adımları döner.
export async function emirAyrintisi(db: Db, id: number, isEmriId: number | null = null): Promise<EmirAyrintiCevabi> {
  const satir = await sorgular.emirBul(db, id);
  if (satir === null) throw bulunamadi(EMIR_YOK);
  if (isEmriId !== null && !(await sorgular.isEmirleriGetir(db, [id])).some((i) => i.id === isEmriId)) throw bulunamadi(IS_EMRI_YOK);
  const [cevrilen] = await izlemeyeCevir(db, [satir]);
  if (cevrilen === undefined) throw bulunamadi(EMIR_YOK);
  // 4282: üst kaydın kendi adımları çalışmaz; görünen durumu partilerinden gelir (emir dilimiyle aynı kural).
  const emir = satir.ustKayit
    ? { ...cevrilen, durum: ustKaydinGorunenDurumu(cevrilen.durum, (await sorgular.partisiBaslamisUstKayitlar(db, [id])).has(id)) }
    : cevrilen;
  const kayitlar = await kayitlariCevir(db, await sorgular.kayitlariGetir(db, id));
  const kollar = (await sorgular.altPartilerGetir(db, [id])).map((k) => k.id);
  const kolHurdasi = kollar.length === 0 ? null : (await sorgular.hurdaToplamlariGetir(db, kollar)).reduce((t, x) => t + x.hurda, 0);
  const adlar = await adlariAl(db);
  const bekletmeler = (await sorgular.bekletmeOlaylari(db, id)).map(({ kisiId, ...b }) => ({ ...b, kisi: adli(adlar.kisi, kisiId, 'Kişi') }));
  const partiOzeti = satir.ustKayit ? ustKaydinOzeti(await sorgular.ustKaydinPartileri(db, id)) : null;
  const adetDegisimleri = (await sorgular.adetDegisimleri(db, id)).map(({ kisiId, ...a }) => ({ ...a, kisi: adli(adlar.kisi, kisiId, 'Kişi') }));
  return { emir, kayitlar, adimlar: await adimlariCevir(db, id, isEmriId), kolHurdasi, ilerleme: await emrinIlerlemesi(db, satir.id, satir.adet), bekletmeler, partiOzeti, adetDegisimleri, katilanHurda: await emreKatilanHurdaKararlari(db, id),
    musteriOnayiBekleyen: emir.durum === 'bitti' || emir.durum === 'iptal' ? [] : await musteriOnayiBekleyenler(db, satir.malzemeNo),
  };
}

/* ---------------- bekletme (3050 a) ---------------- */

// Bekletme emrin durumunu, sayılarını ve planını değiştirmez; yalnız işaret ve defter satırı yazar. Emir kilitlenir: eşzamanlı iki
// bekletme ya da bekletme ile başlatma sırayla girer.
export async function emirBeklet(db: Db, kisiId: number, id: number, g: BekletGovdesi): Promise<EmirAyrintiCevabi> {
  const emir = await kilitliEmir(db, id);
  const ihlal = bekletmeIhlali(emir.durum, (await sorgular.aktifBekletmeler(db, [id])).length > 0);
  if (ihlal !== null) throw cakisma(ihlal);
  const not = g.not === undefined || g.not === '' ? null : g.not;
  await sorgular.bekletmeOlayiEkle(db, { uretimEmriId: id, olay: 'beklet', neden: g.neden, not, kisiId, an: await sorgular.anAl(db) });
  await emirBekletmesiDegistiBildir(db, { uretimEmriId: id });
  return emirAyrintisi(db, id);
}

export async function emirBekletmeKaldir(db: Db, kisiId: number, id: number): Promise<EmirAyrintiCevabi> {
  await kilitliEmir(db, id, false);
  const ihlal = bekletmeKaldirmaIhlali((await sorgular.aktifBekletmeler(db, [id])).length > 0);
  if (ihlal !== null) throw cakisma(ihlal);
  await sorgular.bekletmeOlayiEkle(db, { uretimEmriId: id, olay: 'devam', neden: null, not: null, kisiId, an: await sorgular.anAl(db) });
  await emirBekletmesiDegistiBildir(db, { uretimEmriId: id });
  return emirAyrintisi(db, id);
}

// Emir kilitlendikten sonra çağrılır. Beklemedeki emirde adım başlamaz ve duraklamış adım sürmez; çalışan adım sürer, duraklatılır, biter.
// 4471 D2 (karar 14.12 "a Risk cizgisiyle"): "Emir beklemede" Başlatırken satırı. Kalite nedenli bekletme (Risk U1), elle giriş ve SmartES
// hareketi her etkide bugünkü gibi durur. Durdurur bugünkü ret. Gerekçeyle geç yalnız gerekçe penceresi olan girişte (başlat, devam,
// devral; `gecis`) geçer; Uyarır'da iz 'gec' kipiyle yazılır: gecis varsa onun sonunda, yoksa (ayar) çağıran yazar. Bekletme kalkmaz.
async function bekletmeyiDenetle(db: Db, id: number, gecis?: KuralGecisiDenetimi): Promise<string | null> {
  await kararBeklemesiniDenetle(db, id, kayitAnlari.get(db) ?? null);
  const [aktif] = await sorgular.aktifBekletmeler(db, [id]);
  const ihlal = bekletmeBaslatmaIhlali(aktif?.zaman ?? null, kayitAnlari.get(db) ?? null);
  if (ihlal === null || aktif === undefined) return null;
  if (aktif.neden === 'kalite' || elleKanalindaMi(db) || kayitKaynaklari.has(db)) throw cakisma(ihlal);
  const kip = await kuralEtkisi(db, 'emir-beklemede');
  if (kip === 'durdur' || (kip === 'sor' && gecis === undefined)) throw cakisma(ihlal);
  // Çevrimdışı kuyruktan gelen komutta iz sunucu anında yazılır; işin yapıldığı an ayrıntıda kalır.
  const an = kayitAnlari.get(db);
  const metin = emirBeklemedeMetni(aktif.neden, aktif.not) + (an === undefined ? '' : `; kayıt anı ${an}`);
  if (gecis !== undefined) await gecis.engel(db, 'emir-beklemede', metin, [], { etki: kip, hata: cakisma(ihlal) });
  return metin;
}

// 1944: rota ve adım yüzdesi. Çalışan adımın sağlamı canlı sayaçtan; çok katmanlı emirde alt düğüm adımı düğümün dal adını ve birim
// çarpanını taşır (adımın kendi çarpanı yoksa).
export async function emrinIlerlemesi(db: Db, emirId: number, adet: number) {
  return (await emirlerinIlerlemesi(db, [{ id: emirId, adet }])).get(emirId) ?? null;
}
// Adımı olmayan emir haritada yoktur. Sorgu sayısı emir sayısıyla büyümez.
export async function emirlerinIlerlemesi(db: Db, emirler: readonly { id: number; adet: number }[]) {
  const girdiler = await ilerlemeGirdileri(db, emirler.map((e) => e.id));
  const sonradan = await sorgular.hataliKollarinSaglami(db, [...girdiler.keys()]);
  const sonuc = new Map<number, ReturnType<typeof emirIlerlemesi>>();
  for (const { id, adet } of emirler) {
    const g = girdiler.get(id);
    if (g !== undefined) sonuc.set(id, emirIlerlemesi(adet, g.adimlar, ILERLEME_ESASI, g.kollar, new Map(sonradan.flatMap((x) => (x.emirId === id ? [[x.opNo, x.adet] as const] : [])))));
  }
  return sonuc;
}
async function ilerlemeGirdileri(db: Db, idler: readonly number[]) {
  const hepsi = await gorunenIsEmirleri(db, await sorgular.isEmirleriGetir(db, idler), (i) => i.uretimEmriId);
  const adimlar = grupla(hepsi, (i) => i.uretimEmriId);
  // 4619: bekleyen adımın da yazılmış sağlamı sayılır (SmartES tabanı ve geçmiş giriş adımı başlatmadan yazar); sayımsız adım 0 kalır.
  const sayilan = (d: string): boolean => d === 'calisiyor' || d === 'iptal' || d === 'bekliyor';
  const sayac = new Map((await sorgular.adimSayaclariGetir(db, hepsi.filter((i) => sayilan(i.durum)).map((i) => i.id))).map((x) => [x.isEmriId, x.saglam]));
  const dugum = new Map((await sorgular.dugumleriGetir(db, idler)).filter((d) => d.dugum !== '0').map((d) => [d.isEmriId, d]));
  const kollar = grupla(await sorgular.emirlereBirlesenKollar(db, idler), (k) => k.hedefId);
  const parcaKollari = grupla(await sorgular.parcaKollariGetir(db, idler), (k) => k.emirId);
  return new Map([...adimlar].map(([id, isEmirleri]) => [id, {
    isEmirleri,
    adimlar: isEmirleri.map((i) => {
      const d = dugum.get(i.id);
      return {
        id: i.id, sira: i.sira, opNo: i.opNo, ad: i.ad, dal: d === undefined ? null : `K${d.dugum.slice(2)}`, rotaOpNo: i.tur === 'ek' ? null : d?.kaynakOpNo ?? null, durum: i.durum, saglamAdet: i.saglamAdet,
        canliSaglam: sayilan(i.durum) ? sayac.get(i.id) ?? 0 : null, ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk,
        onculler: i.onculler, adetCarpani: i.adetCarpani ?? (d ? Number(d.birimCarpani) : null),
      };
    }),
    kollar: katilanKollar(id, isEmirleri, kollar.get(id) ?? [], parcaKollari.get(id) ?? []),
  }]));
}

// 4704: kart okutma ekranının emri ve adımları. Hedef ve biten ilerlemeden, hatalı adım sayacından gelir (listelerle aynı tanım); fiyat,
// müşteri ve sipariş taşımaz. İş emirsiz eski emirde ve üst kayıtta (parça partilerle yürür) null. Yetki ve kapsam denetlemez, çağıran denetler.
export async function kartEmri(db: Db, emirId: number): Promise<KartEmri | null> {
  const e = await sorgular.emirBul(db, emirId);
  if (e === null || e.ustKayit || e.malzemeNo === null) return null;
  const g = (await ilerlemeGirdileri(db, [e.id])).get(e.id);
  if (g === undefined) return null;
  const sayilar = new Map(adimIlerlemeleri(e.adet, g.adimlar, g.kollar).map((x) => [x.a.id, x]));
  const fason = new Set(g.isEmirleri.filter(fasonMu).map((i) => i.id));
  const satirlar = await sorgular.adimDurumlariGetir(db, [e.id]);
  const acik = e.durum === 'planli' || e.durum === 'basladi';
  const baslar = new Set(acik ? baslatilabilirAdimlar(satirlar, oncekiSaglam, Date.parse(await sorgular.anAl(db))) : []);
  const calismalar = new Map<number, KartEmri['adimlar'][number]['calisma']>();
  for (const i of g.isEmirleri) {
    if (i.durum !== 'calisiyor' || bizdeMuayeneMi(i)) continue;
    const son = await sorgular.adimSonOlayi(db, e.id, i.id);
    const a = satirlar.find((x) => x.id === i.id);
    calismalar.set(i.id, { durum: calismaDurumu(a?.sonOlay ?? null), an: son?.zaman ?? i.baslama });
  }
  // 521 2 b: sayımla girilen hurda, terminaldeki gibi kalanı azaltmaz.
  const sayaclar = new Map((await sorgular.adimSayaclariGetir(db, satirlar.map((a) => a.id))).map((x) => [x.isEmriId, { ...x, hurda: 0 }]));
  const adlar = await adlariAl(db);
  const rev = (await listeParcaRevizyonlari(db, [e.id])).get(e.id)?.parcaRevizyonu ?? null;
  return {
    uretimEmriId: e.id, parcaNo: e.parcaNo, parcaAd: e.parcaAd, revizyon: rev, adet: e.adet, durum: e.durum,
    adimlar: satirlar.filter((a) => a.durum !== 'iptal').flatMap((a) => {
      const s = sayilar.get(a.id);
      return s === undefined ? [] : [{
        isEmriId: a.id, opNo: a.opNo, ad: a.ad, istasyon: a.istasyonId === null ? null : adli(adlar.istasyon, a.istasyonId, 'İstasyon'),
        fason: fason.has(a.id), durum: a.durum, hedef: s.hedef, biten: s.yapilan, hatali: a.hatali,
        kalan: a.durum === 'tamam' ? 0 : adimKalani(s.hedef, sayaclar.get(a.id)), baslatilabilir: baslar.has(a.id),
        calisma: calismalar.get(a.id) ?? null,
      }];
    }),
  };
}

// Denetimsiz yazıcı: yalnız test kurulumları çağırır (iş emirsiz emir).
export async function emirAc(db: Db, kisiId: number, govde: Omit<EmirKaydi, 'projeId'> & { projeId?: number }): Promise<{ emir: Emir }> {
  const ihlal = acmaIstasyonIhlali(await istasyonDurumu(db, govde.istasyonId));
  if (ihlal !== null) throw dogrulama(ihlal, 'istasyonId');
  const id = await sorgular.emirEkle(db, govde, kisiId);
  // Adımlar emirle aynı işlemde, dizideki sırayla 1..n bitişik yazılır.
  for (const [i, adim] of (govde.adimlar ?? []).entries()) await sorgular.adimEkle(db, id, i + 1, adim.ad, adim.aciklama);
  return emirdenCevap(db, id);
}

// Seçilen makine emrin istasyonunda olmalı ve çalışır durumda (aktif, arızada ya da bakımda değil) olmalı. İş emrine
// atanmış makine planın kararıdır, yeniden denetlenmez.
async function secimiDenetle(db: Db, istasyonId: number, secilen: readonly number[] | undefined): Promise<void> {
  if (secilen === undefined) return;
  const calisir = new Set(await calisirMakineler(db, istasyonId));
  if (secilen.some((m) => !calisir.has(m))) throw dogrulama(MAKINE_SECILEMEZ, 'makineIdleri');
}

// Canlı plan bu modülün değil: plan, verilen makinelerde ufuk içinde başlayan canlı yerleşimleri (bölünmüş işte parçaları) kablolama.ts
// çözücüsüyle verir. Kayıtsızken (araç, test) ayrım denetlenmez.
export type PlanAyrimiCozucusu = (db: Db, makineIdleri: readonly number[], ufukDk: number) => Promise<{ makineId: number; isEmriId: number; baslangic: string }[]>;
let planAyrimi: PlanAyrimiCozucusu | null = null;
export function planAyrimiCozucusuKaydet(cozucu: PlanAyrimiCozucusu | null): void { planAyrimi = cozucu; }
// 1979 (2003 c): adımların canlı plandaki payları (bölünmüş işin parçaları; kaynak makine ya da kişi). Bölünmemiş adım haritada yoktur.
export type PlanPaylariCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, PlanPayi[]>>;
let planPaylari: PlanPaylariCozucusu | null = null;
export function planPaylariCozucusuKaydet(cozucu: PlanPaylariCozucusu | null): void { planPaylari = cozucu; }
const adimlarinPaylari = async (db: Db, isEmriIdleri: readonly number[]): Promise<ReadonlyMap<number, PlanPayi[]>> =>
  (planPaylari === null || isEmriIdleri.length === 0 ? new Map<number, PlanPayi[]>() : planPaylari(db, isEmriIdleri));
const adiminPaylari = async (db: Db, isEmriId: number | null): Promise<PlanPayi[]> =>
  (isEmriId === null ? [] : (await adimlarinPaylari(db, [isEmriId])).get(isEmriId) ?? []);

// 3784 (karar B): Üretim Hazırlık'ın saha ataması planı ezer ve bağlayıcıdır. Atama Arkon'undur; kablolama.ts çözücüsüyle okunur, kayıtsızken
// (araç, test) atama yoktur. Makine ataması adımın varsayılan makinesidir ve başka makinede başlatma ile devam reddedilir; kişi ataması
// adımı yalnız o kişiye başlatır ve sürdürür. Katılım ve sayım atamaya bakmaz.
// { tur: 'plan' }: atama "Plana dön" ile kalktı; iş planın yerindedir, seçimsiz devam son durduğu makinede değil planın makinesinde sürer.
// Makine atamasında istasyonId makinenin istasyonudur (başka istasyon olabilir); kişide null.
// 4623 B (Risk k4): SmartES, adımın hangi makinelerde çalıştığını bildirip CORE'a henüz yazılmamış satırları verir (kablolama.ts; makine
// eşlenmemişse null). uretim-emirleri smartes'i ithal etmez.
export type SmartesAcikIsCozucusu = (db: Db, isEmriId: number, an: string) => Promise<readonly (number | null)[]>;
let smartesAcikIs: SmartesAcikIsCozucusu | null = null;
export function smartesAcikIsCozucusuKaydet(cozucu: SmartesAcikIsCozucusu | null): void { smartesAcikIs = cozucu; }
export const SMARTES_CALISIYOR = 'Bu iş SmartES\'te bu makinede çalışıyor görünüyor ama CORE\'a henüz yazılmadı (örneğin SmartES kişisi eşlenmedi). '
  + 'Buradan başlatırsanız SmartES\'in başlatması "iki yerde başlatıldı" olarak kalır.';

export type SahaAtamasiCozucusu = (db: Db, isEmriId: number) => Promise<{ tur: 'makine' | 'kisi'; id: number; hedef: string; istasyonId: number | null } | { tur: 'plan' } | null>;
let sahaAtamasi: SahaAtamasiCozucusu | null = null;
export function sahaAtamasiCozucusuKaydet(cozucu: SahaAtamasiCozucusu | null): void { sahaAtamasi = cozucu; }
const adiminSahaOlayi = async (db: Db, isEmriId: number | null) => (sahaAtamasi === null || isEmriId === null ? null : sahaAtamasi(db, isEmriId));
const adiminAtamasi = async (db: Db, isEmriId: number | null) => {
  const o = await adiminSahaOlayi(db, isEmriId);
  return o === null || o.tur === 'plan' ? null : o;
};
type Atama = Awaited<ReturnType<typeof adiminAtamasi>>;
const atananMakine = (atama: Atama, isEmri: { makineId: number | null } | null): number | null =>
  (atama?.tur === 'makine' ? atama.id : isEmri?.makineId ?? null);
async function atamayiDenetle(db: Db, gecis: KuralGecisiDenetimi, atama: Atama, kisiId: number, makineler: readonly number[] | undefined): Promise<void> {
  if (atama === null) return;
  if (atama.tur === 'kisi' ? atama.id !== kisiId : (makineler ?? []).some((m) => m !== atama.id)) {
    await gecis.engel(db, 'atama-disi', atamaDisiMetni(atama.hedef), makineler ?? []);
  }
}

// 4693 D2: yalnız Üretim Terminali. Makineye verilmiş işin yeri Hazırlık'ındır (atama-disi sorar). Sürdürmede son çalıştığı makine yeniden
// sorulmaz: gerekçesi başlatırken yazılmıştır.
async function emirMakinesiniDenetle(
  db: Db, gecis: KuralGecisiDenetimi, isEmri: { id: number; makineId: number | null } | null, atama: Atama, secilen: readonly number[] | undefined, calistigi: readonly number[] = [],
): Promise<void> {
  if (!operatorTerminalleri.has(db) || kayitKaynaklari.has(db) || isEmri === null || isEmri.makineId === null || atama?.tur === 'makine' || !secilen?.length) return;
  const emirdeki = [...new Set([
    isEmri.makineId, ...(await adaylariOku(db, [isEmri.id])).flatMap((a) => (a.makineId === null ? [] : [a.makineId])),
    ...(await adiminPaylari(db, isEmri.id)).flatMap((p) => [p.makineId, p.plan?.makineId ?? null].filter((m) => m !== null)),
  ])];
  const disi = emirDisiMakineler(secilen, isEmri.makineId, [...emirdeki, ...calistigi]);
  if (disi.length === 0) return;
  const kodlar = async (idler: readonly number[]) => {
    const sonuc: string[] = [];
    for (const id of idler) sonuc.push((await makineGetir(db, id))?.kod ?? `#${id}`);
    return sonuc;
  };
  await gecis.engel(db, 'emir-makinesi-disi', emirDisiMakineMetni(await kodlar(disi), await kodlar(emirdeki)), disi);
}

// Saha ataması çalışan adımı duraklatır (3784, plan 3414-6 a elle taşımayla aynı): yapılan adet eski yerde kalır, kalan yeni yerde sürer.
// Duruştaki adım verilmez (önce duruş kapanır); duraklamış ve başlamamış adım olduğu gibi kalır. Aynı işlemde atamayla birlikte yürür.
export async function atamaIcinDuraklat(db: Db, kisiId: number, isEmriId: number): Promise<'duraklatildi' | 'bekliyor' | 'durakli'> {
  const once = (await sorgular.isEmirleriBul(db, [isEmriId]))[0];
  if (once === undefined) throw bulunamadi(IS_EMRI_YOK);
  // Emir her durumda önce kilitlenir, durum kilit altında yeniden okunur: emri tutan bir başlatma bitmeden gelen atama "bekliyor" görüp
  // başka makineye yazmasın (Risk D1; emirBaslat emri kilitleyip atamayı sonra okur).
  const emir = await kilitliEmir(db, once.uretimEmriId, true, isEmriId);
  const ie = (await sorgular.isEmirleriBul(db, [isEmriId]))[0] ?? once;
  if (ie.durum !== 'calisiyor') return 'bekliyor';
  const calisma = await adimCalismasi(db, emir.id, ie);
  if (calisma === 'durdu') throw cakisma(ATAMA_DURUSTA);
  if (calisma !== 'calisiyor') return 'durakli';
  await emirDuraklat(db, kisiId, emir.id, isEmriId);
  return 'duraklatildi';
}

// 3784: bölünmüş adımda Hazırlık'ın başka makineye verdiği payın plandaki makinesi seçilemez (pay artık atanandadır).
async function payAtamasiniDenetle(db: Db, gecis: KuralGecisiDenetimi, isEmriId: number | null, secilen: readonly number[] | undefined): Promise<void> {
  if (isEmriId === null || secilen === undefined || secilen.length === 0) return;
  const p = (await adiminPaylari(db, isEmriId)).find((x) => x.plan?.makineId != null && x.plan.makineId !== x.makineId && secilen.includes(x.plan.makineId));
  if (p?.plan) await gecis.engel(db, 'atama-disi', atamaDisiMetni(p.plan.hedef), [p.plan.makineId!]);
}

// 3784: bölünmüş adımda Hazırlık bir payı başka yere verince o payın makinesindeki açık kullanım kapanır, iş öteki paylarda sürer; adımda
// başka açık kullanım kalmazsa adım duraklar (atamaIcinDuraklat gibi). Duruştaki adım verilmez. Emir önce kilitlenir (Risk D1 sırası).
export async function payIcinMakineyiBirak(db: Db, kisiId: number, isEmriId: number, makineId: number): Promise<'birakildi' | 'duraklatildi' | 'yok'> {
  const once = (await sorgular.isEmirleriBul(db, [isEmriId]))[0];
  if (once === undefined) throw bulunamadi(IS_EMRI_YOK);
  const emir = await kilitliEmir(db, once.uretimEmriId, true, isEmriId);
  const ie = (await sorgular.isEmirleriBul(db, [isEmriId]))[0] ?? once;
  if (ie.durum !== 'calisiyor') return 'yok';
  const calisma = await adimCalismasi(db, emir.id, ie);
  if (calisma === 'durdu') throw cakisma(ATAMA_DURUSTA);
  const acik = (await sorgular.acikKullanimlar(db, 0, [makineId], true)).filter((k) => k.emirId === emir.id && k.isEmriId === ie.id);
  if (acik.length === 0) {
    await sorgular.payDuruslariniKapat(db, isEmriId, { makineIdleri: [makineId], kisiIdleri: [] }, await sorgular.anAl(db));
    return 'yok';
  }
  if ((await sorgular.emrinAcikKullanimSayisi(db, emir.id, ie.id)) <= acik.length) {
    await emirDuraklat(db, kisiId, emir.id, isEmriId);
    return 'duraklatildi';
  }
  const an = await komutAni(db, emir.id);
  const calistiran = (await sorgular.adiminAcikMakineleri(db, isEmriId)).find((k) => k.makineId === makineId)?.kisiId ?? null;
  for (const k of acik) await sorgular.kullanimKapat(db, k.id, kisiId, an);
  if (calistiran !== null) await paydanCik(db, emir.id, isEmriId, calistiran, 'duraklat', an);
  return 'birakildi';
}

// 393 d: yalnız seçilen ve iş emrinin makinesi olmayan makineler denetlenir; seçimsiz başlatma planın makinesindedir.
async function ayrimAdaylari(db: Db, baska: readonly number[]): Promise<MakineAyrimi[]> {
  if (planAyrimi === null || baska.length === 0) return [];
  const satirlar = await planAyrimi(db, baska, MAKINE_AYRIM_UFKU_DK);
  if (satirlar.length === 0) return [];
  const bilgi = new Map((await sorgular.isEmriAyrimBilgileri(db, [...new Set(satirlar.map((x) => x.isEmriId))])).map((i) => [i.id, i]));
  // 4194 a: otomatik GKK ve muayene plana girmez; eski plandan kalmış yerleşimi makine ayırmaz (Kalite Merkezi'nin kararıyla ilerler).
  return satirlar.flatMap((x) => {
    const b = bilgi.get(x.isEmriId);
    if (b === undefined || otomatikKontrolMu(b)) return [];
    const { tur: _t, ekAciklama: _a, ...i } = b;
    return [{ ...i, makineId: x.makineId, baslangic: x.baslangic }];
  });
}

async function ayrimiDenetle(db: Db, gecis: KuralGecisiDenetimi, emirId: number, secilen: readonly number[] | undefined, atanan: number | null): Promise<void> {
  const baska = (secilen ?? []).filter((m) => m !== atanan);
  const a = ilkAyrim(await ayrimAdaylari(db, baska), emirId, baska, atanan);
  if (a === null) return;
  const kod = async (id: number) => (await makineGetir(db, id))?.kod ?? `#${id}`;
  const metin = makineAyrildiMetni(await kod(a.makineId), a, tesisSaati(new Date(a.baslangic)), atanan === null ? null : await kod(atanan));
  await gecis.engel(db, 'makine-ayrimi', metin, [a.makineId]);
}

// Seçici reddin kuralından okur: makine başına ilk ayrım. Atanan, verilen iş emrinin, verilmezse başlatmada sıradaki, devamda çalışan iş
// emrinin makinesidir (emirBaslat ve emirDevam'ın ayrimiDenetle'ye verdiği). Bakılacak makineler atanana göre seçilir: iş, atandığı
// makinenin istasyonundadır. Salt okuma: kilit almaz, yetki denetlemez.
export async function makineAyrimlari(db: Db, emirId: number, makineleriSec: (atanan: number | null) => Promise<readonly number[]>, isEmriId: number | null = null): Promise<{
  atanan: number | null; ayrimlar: { makineId: number; emirNo: string; opNo: number; baslangic: string }[];
}> {
  const emir = await sorgular.emirBul(db, emirId);
  if (emir === null) throw bulunamadi(EMIR_YOK);
  const isEmirleri = emir.malzemeNo === null ? [] : await sorgular.isEmirleriGetir(db, [emirId]);
  const isEmri = isEmriId !== null ? isEmirleri.find((i) => i.id === isEmriId) ?? null
    : emir.durum === 'planli' ? siradakiIsEmri(isEmirleri) : isEmirleri.find((i) => i.durum === 'calisiyor') ?? null;
  const atanan = atananMakine(await adiminAtamasi(db, isEmri?.id ?? null), isEmri);
  const baska = [...new Set(await makineleriSec(atanan))].filter((m) => m !== atanan);
  const adaylar = await ayrimAdaylari(db, baska);
  const ayrimlar = baska.flatMap((m) => {
    const a = ilkAyrim(adaylar, emirId, [m], atanan);
    return a === null ? [] : [{ makineId: a.makineId, emirNo: a.emirNo, opNo: a.opNo, baslangic: a.baslangic }];
  }).sort((x, y) => Date.parse(x.baslangic) - Date.parse(y.baslangic));
  return { atanan, ayrimlar };
}

// Kilidin yeri: seçilen ya da atanmış makineler; makinesiz işte istasyonun makinesiz yeri (eski istasyon kilidi). Aynı işe
// birden çok kişinin girmesi kilit değil katılımdır. 1891: kapasite kaynağı insan olan istasyon yetkin kişilerin havuzudur; orada makinesiz
// iş yer tutmaz, aynı anda birden çok el işi açık olabilir (1891 A b, teyit-2 a). Kişiye sınır yoktur.
interface Yer {
  istasyonId: number;
  makineler: readonly number[];
}

const havuzYeriMi = async (db: Db, yer: Yer): Promise<boolean> =>
  yer.makineler.length === 0 && (await kapasiteKaynaklari(db, [yer.istasyonId])).get(yer.istasyonId) === 'insan';

// Yer doluysa 409; ayrıntı kimin hangi işi başlattığını ve devralmanın kapatacağı kullanımı söyler. Aynı emrin öteki adımı da yeri doldurur.
async function yeriDenetle(db: Db, emirId: number, yer: Yer, isEmriId: number | null = null): Promise<void> {
  const elle = elleKapsamlari.get(db);
  if (elle?.kullanimsiz === true || (await havuzYeriMi(db, yer))) return;
  const an = kayitAnlari.get(db);
  if (elle?.kapanis !== undefined && an !== undefined) {
    // 4401 D2: Kaydı düzelt eski kullanımı tutuyorsa başlatma da kullanım açmaz (süre iki yerde sayılmaz).
    if (!(await elleAraliginiDenetle(db, yer, an, elle.kapanis)) || elleHaricleri.has(db)) elle.kullanimsiz = true;
    return;
  }
  // 4851: emrin son anına yaslanan geç kayıt, satırın son okumasından sonraya düşebilir; işin o an tezgâhta olduğu bilinmez. Tezgâhı tutmaz;
  // SmartES hâlâ o işi gösteriyorsa smartesTezgahinaDon geri verir.
  const sonOkuma = smartesOkumalari.get(db);
  if (sonOkuma !== undefined && yer.makineler.length > 0 && Date.parse(await komutAni(db, emirId)) > sonOkuma.getTime()) {
    tezgahsizBaslayan.add(db);
    return;
  }
  const [acik] = await sorgular.acikKullanimlar(db, yer.istasyonId, yer.makineler);
  const ihlal = makineDoluIhlali(acik?.emirId ?? null, emirId, yer.makineler.length > 0, acik?.isEmriId ?? null, isEmriId);
  if (ihlal === null || acik === undefined) return;
  const smartesten = kayitKaynaklari.has(db);
  const smartesIsi = ihlal !== MAKINEDE_AYNI_IS ? await smartesCalismasi(db, acik.isEmriId) : null;
  if (smartesten && ihlal !== MAKINEDE_AYNI_IS && acik.makineId !== null && smartesIsi === null) {
    tezgahsizBaslayan.add(db);
    return;
  }
  const makine = acik.makineId === null ? null : await makineGetir(db, acik.makineId);
  const ayrinti: MakineDoluAyrintisi = {
    kullanimId: acik.id,
    makine: acik.makineId === null ? null : { id: acik.makineId, ad: makine?.ad ?? `#${acik.makineId}` },
    emir: { id: acik.emirId, emirNo: acik.emirNo },
    isEmriId: acik.isEmriId,
    kisi: adli((await adlariAl(db)).kisi, acik.kisiId, 'Kişi'),
    baslama: acik.baslama,
    ...(smartesIsi === null || smartesten ? {} : { smartes: { opNo: smartesIsi.opNo } }),
  };
  throw cakisma(smartesIsi === null || smartesten ? ihlal : MAKINEDE_SMARTES_ISI, ayrinti);
}

// 4851: yeri tutan çalışmayı SmartES başlattıysa adımı. Emrin nereden geldiğine bakılmaz: CORE'da açılıp SmartES'in başlattığı iş de
// SmartES'te sürer ve duruş yazılırsa SmartES'in sonraki adedi reddedilirdi.
async function smartesCalismasi(db: Db, isEmriId: number | null): Promise<IsEmriSatiri | null> {
  if (isEmriId === null || (await sorgular.adimCalismaSahibi(db, isEmriId)) !== 'smartes') return null;
  return (await sorgular.isEmirleriBul(db, [isEmriId]))[0] ?? null;
}

// 4851: SmartES'in başlattığı adım makineden ayrılır: açık kullanımı, adımda başka kullanım kalmazsa katılımları kapanır. Üretim kaydı, sayım
// ve duruş yazılmaz, adımın durumu değişmez; SmartES saymayı sürdürür. Kapanan kullanım sayısını döner. hala: karar emir
// kilitlenince yeniden sorulur (kararla kilit arasında iş SmartES'te devam etmiş olabilir); false ise dokunulmaz.
export async function smartesTezgahiniBirak(
  db: Db, kisiId: number, g: { emirId: number; isEmriId: number; makineId?: number; an: string }, hala?: () => Promise<boolean>,
): Promise<number> {
  await kilitliEmir(db, g.emirId, false);
  if (hala !== undefined && !(await hala())) return 0;
  const acik = (await sorgular.adiminAcikKullanimlari(db, g.isEmriId)).filter((k) => g.makineId === undefined || k.makineId === g.makineId);
  for (const k of acik) await sorgular.kullanimKapat(db, k.id, kisiId, g.an);
  if (acik.length > 0 && (await sorgular.emrinAcikKullanimSayisi(db, g.emirId, g.isEmriId)) === 0) {
    await sorgular.emrinKatilimlariniKapat(db, g.emirId, g.an, g.isEmriId);
  }
  return acik.length;
}

// 4851 D6: terminal işi bittiğinde SmartES'in hâlâ gösterdiği iş tezgâhına döner; süresi tezgâhın son boşaldığı andan sayılır. `hala` emir
// kilidinin altında yeniden sorulur ve açılış anını verir. Üretim kaydı yazmaz.
export async function smartesTezgahinaDon(
  db: Db, g: { emirId: number; isEmriId: number; istasyonId: number; makineId: number; kisiId: number }, hala: () => Promise<Date | null>,
): Promise<boolean> {
  await kilitliEmir(db, g.emirId, false);
  const an = await hala();
  if (an === null) return false;
  await smartesYazariyla(db, async () => {
    await yeriTut(db, g.emirId, g.isEmriId, { istasyonId: g.istasyonId, makineler: [g.makineId] }, g.kisiId, an.toISOString());
    // İş başka tezgâhta sürüyorsa katılımı zaten açıktır.
    if (!(await sorgular.adimdaAcikKatilimVar(db, g.isEmriId, g.kisiId))) await sorgular.katilimAc(db, g.emirId, g.isEmriId, g.kisiId, g.istasyonId, an.toISOString());
  });
  return true;
}

// 4401 D2: Kaydı düzelt'te eski girişin (hâlâ etkin sayımı olan) kullanımları; yeni girişin aralık denetimi bunları yok sayar ve yeni
// giriş, yeri ne olursa olsun, kullanım yazmaz: süre eski kullanımda sayılıdır, iki makinede sayılmaz (Risk D2 k1).
const elleHaricleri = new WeakMap<Db, ReadonlySet<number>>();
export async function elleHaricKullanimlarla<T>(db: Db, idler: readonly number[], is: () => Promise<T>): Promise<T> {
  if (idler.length === 0) return is();
  elleHaricleri.set(db, new Set(idler));
  try {
    return await is();
  } finally {
    elleHaricleri.delete(db);
  }
}

// 4274: elle girişin aralığı yerin kayıtlı başka çalışmasıyla kesişemez (açık kullanım şimdiye kadar sürer sayılır).
// İki elle giriş aynı anda aynı aralığı yazamasın: kapalı kullanımı benzersiz dizin korumaz, yer işlem sonuna dek kilitlenir.
// 4275: çalışan adıma iki saatli elle giriş: aralık yerin kayıtlı çalışmasıyla denetlenir, kullanım o aralıkla kapalı yazılır.
export async function elleKullanimYaz(
  db: Db, emirId: number, isEmriId: number, istasyonId: number, makineler: readonly number[], kisiId: number, bas: string, bit: string,
): Promise<void> {
  const yer = { istasyonId, makineler };
  if (await havuzYeriMi(db, yer)) return;
  if (!(await elleAraliginiDenetle(db, yer, bas, bit))) return;
  if (elleHaricleri.has(db)) return;
  for (const m of makineler) await sorgular.kullanimAc(db, emirId, isEmriId, istasyonId, m, kisiId, bas, false, bit);
  if (makineler.length === 0) await sorgular.kullanimAc(db, emirId, isEmriId, istasyonId, null, kisiId, bas, false, bit);
}

// 4275 (Risk e2): kesişmede Uyarıyla geç seçiliyse giriş sürer ama kullanım yazılmaz (false): makine süresi ve OEE iki kez sayılmaz.
async function elleAraliginiDenetle(db: Db, yer: Yer, bas: string, bit: string): Promise<boolean> {
  await sorgular.yeriKilitle(db, yer.istasyonId, yer.makineler);
  const hepsi = await sorgular.araliktakiKullanimlar(db, yer.istasyonId, yer.makineler, bas, bit);
  const haric = elleHaricleri.get(db);
  const kesisen = hepsi.find((k) => haric?.has(k.id) !== true);
  // 4401 D2: düzeltilen girişin kendi kullanımı engel değildir; süre o kullanımda sayılıdır, yenisi yazılmaz (iki kez sayılmaz).
  if (kesisen === undefined) return hepsi.length === 0;
  const makine = kesisen.makineId === null ? null : await makineGetir(db, kesisen.makineId);
  const metin = elleAralikCakismasi(makine?.ad ?? null, kesisen.emirNo, kesisen.baslama);
  const kod = yer.makineler.length > 0 ? 'makine-dolu' : 'istasyon-dolu';
  await elleEngel(db, kod, kod, metin, cakisma(metin), { makineler: yer.makineler });
  return false;
}

async function yeriTut(db: Db, emirId: number, isEmriId: number | null, yer: Yer, kisiId: number, an: string): Promise<void> {
  const elle = elleKapsamlari.get(db);
  if (elle?.kullanimsiz === true) return;
  // Başladığı anda bırakılmış kullanım: adetleri bu tezgâhtandır, süresi yoktur; tezgâh boşalınca smartesTezgahinaDon yeniden açar.
  const kapanis = tezgahsizBaslayan.has(db) ? an : elle?.kapanis ?? null;
  try {
    for (const m of yer.makineler) await sorgular.kullanimAc(db, emirId, isEmriId, yer.istasyonId, m, kisiId, an, false, kapanis);
    if (yer.makineler.length === 0) await sorgular.kullanimAc(db, emirId, isEmriId, yer.istasyonId, null, kisiId, an, await havuzYeriMi(db, yer), kapanis);
    // Başladığı anda bırakılan kullanım açılmış sayılmaz.
    if (isEmriId !== null && kapanis === null) await acilanYerinDurusunuBitir(db, isEmriId, yer.makineler, kisiId, an);
  } catch (hata) {
    // Yarışı kaybeden: öteki iş denetimden sonra, ama bizden önce yere yazıldı.
    const kisit = kisitIhlali(hata)?.iz.kisit;
    if (kisit === MAKINEDE_TEK) throw cakisma(MAKINE_DOLU);
    if (kisit === ISTASYONDA_TEK) throw cakisma(ISTASYON_DOLU);
    throw hata;
  }
}

// 2055 a: seçimsiz ve atamasız başlatmanın makinesi; boş liste makinesiz (insanlı ya da makinesi çalışmayan istasyon) demektir.
// 4271 (Risk 2): alışma kipinde makine seçilmeden başlatılan iş makinesiz yazılır; istasyonda SmartES makinesi varsa geçilmez (çift sayım).
async function baslatmaMakinesi(db: Db, istasyonId: number, iz: AlismaIzi | null): Promise<number[]> {
  const insanli = (await kapasiteKaynaklari(db, [istasyonId])).get(istasyonId) === 'insan';
  const makineler = insanli ? [] : await calisirMakineler(db, istasyonId);
  const sonuc = kendiligindenMakine(insanli, makineler);
  if (sonuc !== 'secilmeli') return sonuc;
  const hata = dogrulama(MAKINE_SECILMELI, 'makineIdleri');
  const smartesli = (await uretimKaynaklari(db, [istasyonId])).smartesUretirMi(istasyonId, makineler);
  await kuralEtkisiyleGec(db, 'makine-secilmeli', MAKINE_SECILMELI, hata, smartesli ? null : iz);
  return [];
}

// UE20 (86 b) ve 2047 a: işe giren her yol (başlat, devam, ayar, katıl, çalışma ve makine devral) istasyonda bugün geçerli yetkinlik ister;
// yönetici muaftır. Muaflık döner: başlatma makine yetkinliğinde (2046 a) de kullanır.
// 4271 (karar 07.12 madde 2): alışma kipinde yetkinliksiz kişi girer, iz yazılır.
async function istasyonYetkinliginiDenetle(db: Db, kisiId: number, istasyonId: number, iz: AlismaIzi | null): Promise<boolean> {
  const muaf = await kisiBayrakliMi(db, kisiId);
  const ihlal = baslatmaYetkinlikIhlali(muaf || (await yetkinMi(db, kisiId, istasyonId)), muaf);
  if (ihlal !== null) await kuralEtkisiyleGec(db, 'yetkinlik-yok', ihlal, yetkiYok(ihlal), iz);
  return muaf;
}

// 3337-2 a: kartsız gerekçe `uretim-emirleri.kartsiz-baslat` ister; kart ile gerekçe birlikte gelmez. Kartın kendisini stok denetler.
// 4213 karar 4: kural Durdurur değilse gerekçe için yetki aranmaz.
export async function baslatmaKartiniDenetle(db: Db, kullanici: Kullanici, kart: BaslatmaKarti | undefined): Promise<BaslatmaKarti | undefined> {
  if (kart === undefined) return undefined;
  // 3771 a: izinle başlatmada yetki izni verende aranmıştır; izin başlatma komutunda (izinliKart) denetlenir ve kullanılır.
  if (kart.izinId != null) { izinKartiDenetle(kart); return kart; }
  const yetkili = islemVarMi(kullanici, KARTSIZ_BASLATMA_ISLEMI) || (kart.gerekce !== null && (await kuralEtkisi(db, 'kartsiz-baslatma')) !== 'durdur');
  const ihlal = kartsizBaslatmaIhlali(kart, yetkili);
  if (ihlal === null) return kart;
  if (ihlal.tur === 'yetki') throw yetkiYok(ihlal.ileti);
  throw dogrulama(ihlal.ileti, 'gerekce');
}

// İş emirli emirde başlatma sıradaki iş emrini başlatır; fason iş emri operatörle başlamaz (UE3).
// Uyarı (karar 110 b): stok girdi istasyonda yokken başlatmayı durdurmaz, eksiği iz olarak açar ve metnini döner; yoksa null.
// Paralel adım (639): adım verilirse o adım başlar; emir başlamışken de bekleyen adım başlatılır. Sıra dışı başlatma reddedilmez,
// uyarı döner (626 a); iz, adımın başlatma kaydıdır.
export async function emirBaslat(
  db: Db, kisiId: number, id: number, makineIdleri?: readonly number[], isEmriId?: number, kart?: BaslatmaKarti,
  kuralGecisi?: KuralGecisi, gecisEylemi: KuralGecisiEylemi = 'baslat',
): Promise<{ emir: Emir; uyari: string | null }> {
  const gecis = new KuralGecisiDenetimi(kuralGecisi, gecisEylemi);
  const kilitli = await kilitliEmir(db, id, true, isEmriId ?? null);
  const bekletmeUyarisi = await bekletmeyiDenetle(db, id, gecis);
  const hepsi = kilitli.malzemeNo === null ? [] : await sorgular.isEmirleriGetir(db, [id]);
  const verilen = isEmriId === undefined ? null : (hepsi.find((i) => i.id === isEmriId) ?? null);
  if (isEmriId !== undefined && verilen === null) throw bulunamadi(IS_EMRI_YOK);
  const secilen = await sahaIstasyonunda(db, isEmriId === undefined ? (kilitli.malzemeNo === null ? null : siradakiIsEmri(hepsi)) : verilen);
  if (secilen !== null && kontrolAdimiMi(secilen)) throw cakisma(KONTROL_ADIMI_KALITEDEN);
  terminaldeMuayeneyiReddet(db, secilen);
  const { emir, isEmri } = await baslatanIstasyonunuVer(db, kisiId, kilitli, secilen, isEmriId);
  const istasyonId = komutIstasyonu(emir, isEmri, isEmriId);
  const yetkiIstasyonId = await komutYetkiIstasyonu(db, isEmri, istasyonId, kisiId, makineIdleri);
  const alismaIzi: AlismaIzi = { uretimEmriId: id, isEmriId: isEmri?.id ?? null, kisiId, eylem: gecisEylemi, gecis };
  await kapsaminda(db, kisiId, yetkiIstasyonId, { giris: alismaIzi });
  const muaf = await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, alismaIzi);
  const paralel = isEmriId !== undefined && emir.durum === 'basladi';
  const durumIhlali = paralel ? null : baslatmaIhlali(emir.durum);
  if (durumIhlali !== null) throw cakisma(durumIhlali);
  if (isEmriId !== undefined && isEmri?.durum !== 'bekliyor') throw cakisma(ADIM_BASLAMIS);
  if (emir.malzemeNo !== null && isEmri === null) throw cakisma(ISTASYONSUZ_ADIM);
  if (isEmri !== null && fasonMu(isEmri)) throw cakisma(TERMINAL_FASON);
  let hataliUyarisi: string | null = null;
  if (isEmri !== null) {
    const ust = await sorgular.ustEmirBul(db, id);
    if (ust !== null) hataliUyarisi = await kolAdimiBaslarMi(db, ust, isEmri, kisiId);
  }
  const istasyonIhlali = baslatmaIstasyonIhlali(await istasyonDurumu(db, yetkiIstasyonId));
  if (istasyonIhlali !== null) throw cakisma(istasyonIhlali);
  // 4366 a: öncülün adımdan sonraki beklemesi sürüyorsa kural geçişi (Durdurur ya da gerekçesiz Gerekçeyle geç hiçbir yazımdan önce döner;
  // Uyarır'ın izi başlatmayla aynı işlemde). Elle üretim girişi ve SmartES hareketi olmuş başlatmayı yazar: sorulmaz (ret kaydı kaybettirir).
  let beklemeUyarisi: string | null = null;
  if (isEmri !== null && isEmri.durum === 'bekliyor' && !elleKanalindaMi(db) && !kayitKaynaklari.has(db)) {
    const b = beklemeBitisi(hepsi, isEmri);
    if (b !== null && b.an > Date.parse(await komutAni(db, id))) {
      beklemeUyarisi = beklemeBitmediMetni(b.oncul, isEmri, b.an);
      await gecis.engel(db, 'bekleme-bitmedi', beklemeUyarisi, []);
      gecis.gerekceyiDenetle();
    }
  }
  const izinli = await izinliKart(db, { kisiId, uretimEmriId: id, isEmriId: isEmri?.id ?? null, an: await komutAni(db, id) }, kart);
  const denetim = isEmri === null ? { engel: null, kartsiz: null, uyarilar: [] } : await baslatmaDenetimi(db, { uretimEmriId: id, isEmriId: isEmri.id, istasyonId, kisiId, ...(izinli === undefined ? {} : { kart: izinli, an: await komutAni(db, id) }) }, gecis);
  if (denetim.engel !== null) throw cakisma(denetim.engel);
  if (denetim.kartsiz !== null) await kuralEtkisiyleGec(db, 'kartsiz-baslatma', denetim.kartsiz, cakisma(denetim.kartsiz), alismaIzi);
  const atama = await adiminAtamasi(db, isEmri?.id ?? null);
  const atanan = atananMakine(atama, isEmri);
  const secim = (makineIdleri !== undefined && makineIdleri.length > 0) || atanan !== null ? makineIdleri : await baslatmaMakinesi(db, istasyonId, alismaIzi);
  // 4549 D3: aday makinede başlatma o makineyi birincil yapar; makineye bağlı denetimler (yetkinlik, SmartES, ayrım) seçilen makineyle koşar.
  const adayBasladi = isEmri !== null && atama === null && secim !== undefined && await adayMakinedeBaslarsaBirincilYap(db, kisiId, isEmri, secim);
  await atamayiDenetle(db, gecis, atama, kisiId, secim);
  await payAtamasiniDenetle(db, gecis, isEmri?.id ?? null, secim);
  if (!adayBasladi) await emirMakinesiniDenetle(db, gecis, isEmri, atama, secim);
  await secimiDenetle(db, yetkiIstasyonId, secim);
  await ayrimiDenetle(db, gecis, id, secim, atanan);
  const yer: Yer = { istasyonId, makineler: calisilacakMakineler(secim, atanan) };
  await smartesUretiminiDenetle(db, istasyonId, yer.makineler, isEmri?.id ?? null);
  // 4623 B (Risk k4): Uyarır kurulumdur (veri bozmaz; sahip CORE'a önce kaydeden). Elle giriş ve SmartES'in kendi yazımı sorulmaz.
  if (isEmri !== null && smartesAcikIs !== null && !elleKanalindaMi(db) && !kayitKaynaklari.has(db)) {
    const makineler = await smartesAcikIs(db, isEmri.id, await komutAni(db, id));
    if (makineler.some((m) => m === null || yer.makineler.length === 0 || yer.makineler.includes(m))) await gecis.engel(db, 'smartes-calisiyor', SMARTES_CALISIYOR, yer.makineler);
  }
  const makineIhlali = yer.makineler.length === 0 ? null : makineYetkinlikIhlali(kisiId, yer.makineler, await makineYetkinlikleri(db), muaf);
  if (makineIhlali !== null) await kuralEtkisiyleGec(db, 'makine-yetkinligi-yok', makineIhlali, yetkiYok(makineIhlali), { ...alismaIzi, makineIdleri: yer.makineler });
  await yeriDenetle(db, id, yer, isEmri?.id ?? null);
  await gecis.sonlandir(db, { uretimEmriId: id, isEmriId: isEmri?.id ?? null, kisiId });
  const oncekiSaglam = isEmri === null ? null : isEmri.onculler === null
    ? ((await adimaGiren(db, id, hepsi, isEmri)) ?? 0) : await onculSaglamlari(db, hepsi, isEmri);
  const siraUyarisi = isEmri === null || oncekiSaglam === null ? null : await gorunurUyari(db, 'sira-disi-baslatma', siraDisiBaslatmaUyarisi(hepsi, isEmri, oncekiSaglam));
  // 2768 (2756 b): adımın ilk başlatması sıra dışıysa öncül başına iz kalır; duraklamadan dönüş yeniden yazmaz.
  const siraDisi = isEmri === null || oncekiSaglam === null || isEmri.durum !== 'bekliyor' ? [] : siraDisiBaslatmalar(hepsi, isEmri, oncekiSaglam);
  // İz öncülün kendi sayımını tutar; sıralı rotada oncekiSaglam adıma girendir (birleşen, bölünen, GKK gönderilen dahil).
  const onculSayilan = isEmri === null || siraDisi.length === 0 ? null : await onculSaglamlari(db, hepsi, isEmri);
  const an = await komutAni(db, id);
  // Planlı emir adımı verilerek başlarsa emir o adımın istasyonunda başlar; başlamış emrin istasyonu öncü adımda kalır.
  // İstasyon başlamadan önce yazılır: sıradaki adım fasondaysa emrin istasyonu boştur, başlamış emir istasyonsuz olamaz (1345).
  if (isEmriId !== undefined && !paralel && emir.istasyonId !== istasyonId) await sorgular.emirIstasyonunuYaz(db, id, istasyonId);
  // 4274: adım önce başlar; emrin başlaması adımların en erkeni olduğundan geçmiş tarihli elle giriş emrin başlamasını öne çeker.
  if (isEmri !== null) await sorgular.isEmriBaslat(db, isEmri.id, an);
  await sorgular.baslamayiYaz(db, id, an);
  const ilkBaslatma = !(await sorgular.baslatmaKaydiVarMi(db, id));
  await sorgular.kayitEkle(db, id, kisiId, istasyonId, 'baslat', null, an, isEmri?.id ?? null, kayitKaynaklari.has(db) ? 'smartes' : (sayimKanallari.get(db) ?? 'terminal'));
  if (isEmri !== null) for (const x of siraDisi) {
    await siraDisiBaslatmaEkle(db, {
      uretimEmriId: id, isEmriId: isEmri.id, onculIsEmriId: x.onceki.id, onculTuru: x.tur, devirAdedi: x.devirAdedi,
      hazirAdet: x.gelen, onculSayilan: onculSayilan === null ? x.sayilan : onculSayilan(x.onceki), kisiId, istasyonId, an,
    });
  }
  await yeriTut(db, id, isEmri?.id ?? null, yer, kisiId, an);
  if (!tezgahsizBaslayan.has(db)) await sorgular.katilimAc(db, id, isEmri?.id ?? null, kisiId, istasyonId, an);
  // Hazırlık denetiminden geçen ilk terminal başlatması; adımsız eski emir ve sonraki adımlar olay vermez.
  if (isEmri !== null && ilkBaslatma) await hazirlikTamamlandiBildir(db, { uretimEmriId: id, kisiId });
  return { ...(await emirdenCevap(db, id)), uyari: uyarilariBirlestir(...denetim.uyarilar, siraUyarisi, beklemeUyarisi, bekletmeUyarisi, hataliUyarisi, katilanHurdaMetni(await emreKatilanHurdaKararlari(db, id))) };
}

// Ayar başlamamış işte yazılır, istasyonu kilitlemez ve çalışma hâlini değiştirmez; sonraki başlatma ayarı kapatır.
// Başlatmanın iş emri denetimleri aynen geçerlidir (sıradaki iş emri yoksa ya da fasonsa ayar yoktur). Adım verilirse o bekleyen
// adımın ayarıdır; emir başlamışken de yazılır (paralel adım, 639).
export async function emirAyar(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<{ emir: Emir; olayId: number }> {
  const kilitli = await kilitliEmir(db, id, true, isEmriId ?? null);
  // 3050 a: hazırlık başlatmanın ilk adımıdır; beklemedeki emirde başlamaz (4471 D2: satırın etkisiyle; ayarda gerekçe penceresi yok).
  const bekletme = await bekletmeyiDenetle(db, id);
  const hepsi = kilitli.malzemeNo === null ? [] : await sorgular.isEmirleriGetir(db, [id]);
  const verilen = isEmriId === undefined ? null : (hepsi.find((i) => i.id === isEmriId) ?? null);
  if (isEmriId !== undefined && verilen === null) throw bulunamadi(IS_EMRI_YOK);
  const secilen = await sahaIstasyonunda(db, isEmriId === undefined ? (kilitli.malzemeNo === null ? null : siradakiIsEmri(hepsi)) : verilen);
  terminaldeMuayeneyiReddet(db, secilen);
  const { emir, isEmri } = await baslatanIstasyonunuVer(db, kisiId, kilitli, secilen, isEmriId);
  const istasyonId = komutIstasyonu(emir, isEmri, isEmriId);
  const alismaIzi: AlismaIzi = { uretimEmriId: id, isEmriId: isEmri?.id ?? null, kisiId, eylem: 'ayar' };
  await kapsaminda(db, kisiId, yetkiIstasyonu(isEmri, istasyonId), { giris: alismaIzi });
  await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonu(isEmri, istasyonId), alismaIzi);
  if (emir.malzemeNo !== null && isEmri === null) throw cakisma(ISTASYONSUZ_ADIM);
  if (isEmri !== null && fasonMu(isEmri)) throw cakisma(TERMINAL_FASON);
  if (isEmriId !== undefined && isEmri?.durum !== 'bekliyor') throw cakisma(ADIM_BASLAMIS);
  await kararBeklerkenDenetle(db, id, isEmri?.id ?? null, 'baslat');
  await smartesUretiminiDenetle(db, istasyonId, isEmri?.makineId == null ? [] : [isEmri.makineId], isEmri?.id ?? null);
  const durum = isEmriId !== undefined && emir.durum === 'basladi' ? 'planli' : emir.durum;
  const ihlal = ayarIhlali(durum, await sorgular.ayarVarMi(db, id, isEmri?.id ?? null));
  if (ihlal !== null) throw cakisma(ihlal);
  if (bekletme !== null) {
    await sorgular.kuralGecisiEkle(db, {
      uretimEmriId: id, isEmriId: isEmri?.id ?? null, kisiId, kural: 'emir-beklemede', kip: 'gec', eylem: 'ayar', gerekce: null, ayrinti: bekletme, makineIdleri: [],
    });
  }
  const olayId = await sorgular.olayEkle(db, id, kisiId, istasyonId, 'ayar', null, await komutAni(db, id), isEmri?.id ?? null);
  return { ...(await emirdenCevap(db, id)), olayId };
}

// Hazırlık duruşu komutlarının ortak girişi: ayardaki gibi başlamamış iş, adım verilirse emir başlamışken de.
async function hazirlikBaglami(db: Db, kisiId: number, id: number, isEmriId: number | undefined) {
  const kilitli = await kilitliEmir(db, id, true, isEmriId ?? null);
  const { adim } = await komutAdimi(db, kilitli, isEmriId);
  const istasyonId = komutIstasyonu(kilitli, adim, isEmriId);
  await kapsaminda(db, kisiId, yetkiIstasyonu(adim, istasyonId), { emirId: id });
  await smartesUretiminiDenetle(db, istasyonId, adim?.makineId == null ? [] : [adim.makineId], adim?.id ?? null);
  const durum: EmirDurumu = adim === null ? kilitli.durum : adim.durum === 'bekliyor' ? 'planli' : 'basladi';
  return { adim, istasyonId, yetkiIstasyonId: yetkiIstasyonu(adim, istasyonId), durum: kilitli.durum === 'planli' || kilitli.durum === 'basladi' ? durum : kilitli.durum };
}

// Hazırlık sürerken duruş (5344): işin çalışma hâli değişmez, iş başlamamış kalır. Makine terminalde seçili olandır; başka istasyonun
// makinesi yazılmaz, seçim yoksa istasyonun tek makinesi alınır, o da yoksa boş kalır.
export async function hazirlikDurdur(
  db: Db, kisiId: number, id: number, durusNedeniId: number, makineId: number | null, isEmriId?: number,
): Promise<{ emir: Emir; hazirlikDurusuId: number }> {
  const { adim, istasyonId, yetkiIstasyonId, durum } = await hazirlikBaglami(db, kisiId, id, isEmriId);
  const ihlal = hazirlikDurdurmaIhlali(durum, await sorgular.ayarVarMi(db, id, adim?.id ?? null), (await sorgular.acikHazirlikDurusu(db, id, adim?.id ?? null)) !== null);
  if (ihlal !== null) throw cakisma(ihlal);
  const nedenIhlali = durusNedeniIhlali(await durusNedeniGetir(db, durusNedeniId));
  if (nedenIhlali !== null) throw dogrulama(nedenIhlali, 'durusNedeniId');
  const makineler = await calisirMakineler(db, yetkiIstasyonId);
  const makine = makineId === null ? (makineler.length === 1 ? makineler[0]! : null) : makineler.includes(makineId) ? makineId : null;
  const acilan = await sorgular.hazirlikDurusuAc(db, { emirId: id, isEmriId: adim?.id ?? null, istasyonId, makineId: makine, durusNedeniId, kisiId, an: await komutAni(db, id) });
  if (acilan === null) throw cakisma(HAZIRLIK_ZATEN_DURDU);
  return { ...(await emirdenCevap(db, id)), hazirlikDurusuId: acilan.id };
}

// Beklemedeki emirde hazırlığa dönülmez (ayardaki gibi); ikinci ayar olayı yazılmaz, hazırlık ilk ayardan ölçülür.
export async function hazirlikDevam(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<{ emir: Emir }> {
  const { adim, durum } = await hazirlikBaglami(db, kisiId, id, isEmriId);
  if (durum !== 'planli') throw cakisma(AYAR_PLANLI_DEGIL);
  await bekletmeyiDenetle(db, id);
  await kararBeklerkenDenetle(db, id, adim?.id ?? null, 'baslat');
  if ((await sorgular.hazirlikDurusuKapat(db, id, adim?.id ?? null, await komutAni(db, id))) === null) throw cakisma(HAZIRLIK_DURMADI);
  return emirdenCevap(db, id);
}

export async function hazirlikHali(db: Db, id: number, isEmriId: number | null): Promise<'yok' | 'suruyor' | 'durdu'> {
  if ((await sorgular.acikHazirlikDurusu(db, id, isEmriId)) !== null) return 'durdu';
  return (await sorgular.ayarVarMi(db, id, isEmriId)) ? 'suruyor' : 'yok';
}

// İş emri başka emrin ise bulunamadı sayılır (yol emir kimliğini de taşır).
export async function isEmriSureOzeti(db: Db, isEmriId: number, emirId?: number): Promise<SureOzetiCevabi> {
  const isEmri = await sorgular.isEmriBul(db, isEmriId);
  if (isEmri === null || (emirId !== undefined && isEmri.uretimEmriId !== emirId)) throw bulunamadi(IS_EMRI_YOK);
  const olaylar = await sorgular.isEmriOlaylari(db, isEmriId);
  const sayimlar = await sorgular.isEmriSayimlari(db, isEmriId);
  const ozet = sureOzetiHesapla({
    baslama: isEmri.baslama, bitis: isEmri.bitis, simdi: await sorgular.anAl(db),
    ayarlar: olaylar.filter((o) => o.olay === 'ayar').map((o) => o.zaman),
    olaylar: olaylar.flatMap((o) => (o.olay === 'ayar' ? [] : [{ olay: o.olay, zaman: o.zaman }])),
    hazirlikDuruslari: await sorgular.hazirlikDuruslariGetir(db, [isEmriId]),
    sayimlar, tezgahsiz: (await sorgular.tezgahsizAraliklarGetir(db, [isEmriId])).map(({ bas, bitis }) => ({ bas, bitis })),
  });
  return { isEmriId, baslama: isEmri.baslama, bitis: isEmri.bitis, ...ozet };
}

// Bitirme çalışma durumundan bağımsızdır (çalışırken, duraklıyken, durmuşken). Adet verilmezse emrin sağlam adedi
// sayaç toplamıdır; verilirse sayaçla farkı düzeltme satırı olarak yazılır, toplam verilen adede eşitlenir.
// İş emirli emirde çalışan iş emri biter; iş emri kalırsa emir sıradakinin istasyonunda yeniden planlı olur, son iş emri
// biterse emir biter (ilk sistemdeki gibi). Defter satırları iş emri bitmeden yazılır: kapsamları çalışan iş emridir.
// duzeltebilir verilirse (dışarıdan gelen komut) verilen adet sayımı ezdiği için emirSayim'deki eksi sayım denetimine tabidir.
// Paralel adım (639): akışlı ya da bekleyen adım önceki adım bitmeden bitmez (649 a). Başka adım çalışıyorsa emir başlamış kalır ve
// istasyonu öncü adıma geçer. Emrin sağlamı en büyük sıralı adımın sağlamıdır. Eksi bakiyeyle bitiş uyarır (654 a).
// Biten adımın ardında karara bağlanacak parçası kalmayan muayene de biter (5526).
export async function emirBitir(
  db: Db, kisiId: number, id: number, saglamAdet: number | undefined, refakatPartisiId: number | null = null, duzeltebilir?: boolean,
  isEmriId?: number,
): Promise<{ emir: Emir; uyari: string | null; parcaBekliyor?: boolean }> {
  const sonuc = await emirBitirYaz(db, kisiId, id, saglamAdet, refakatPartisiId, duzeltebilir, isEmriId);
  const muayene = await kararliMuayeneleriBitir(db, kisiId, id);
  return muayene === null ? sonuc : { ...sonuc, ...muayene, uyari: uyarilariBirlestir(sonuc.uyari, muayene.uyari) };
}

// 5526: önceki operasyonu bitmiş ve gelen parçasının hepsi karara bağlanmış muayene kendiliğinden biter: son karar gelen parçadan önce
// verilmişse ya da kalan parça kaybolduysa onu bitirecek ikinci bir karar yoktur. Bitiş kapısı tutmazsa (kolun katılması beklenir) açık kalır.
export async function kararliMuayeneleriBitir(db: Db, kisiId: number, id: number): Promise<{ emir: Emir; uyari: string | null; parcaBekliyor?: boolean } | null> {
  const denenen = new Set<number>();
  const bitenler: Awaited<ReturnType<typeof emirBitir>>[] = [];
  for (;;) {
    const hepsi = await sorgular.isEmirleriGetir(db, [id]);
    const m = hepsi.filter((i) => bizdeMuayeneMi(i) && i.durum === 'calisiyor' && !denenen.has(i.id)).sort((a, b) => a.sira - b.sira)[0];
    if (m === undefined) {
      const son = bitenler.at(-1);
      return son === undefined ? null : { ...son, uyari: uyarilariBirlestir(...bitenler.map((b) => b.uyari)) };
    }
    denenen.add(m.id);
    const e = await sorgular.ustEmirBul(db, id);
    if (e === null || e.durum !== 'basladi' || oncekiBitmediIhlali(hepsi, m) !== null || await muayeneBekleyeniOku(db, e, hepsi, m) > 0) continue;
    const r = await kayitNoktasi(db, () => muayeneKarariyla(db, m.id, () => smartesDenetimsiz(db, () => emirBitir(db, kisiId, id, undefined, null, undefined, m.id))));
    if (r.tamam) bitenler.push(r.deger);
  }
}

async function emirBitirYaz(
  db: Db, kisiId: number, id: number, saglamAdet: number | undefined, refakatPartisiId: number | null, duzeltebilir: boolean | undefined,
  isEmriId: number | undefined,
): Promise<{ emir: Emir; uyari: string | null; parcaBekliyor?: boolean }> {
  await ustuOnceKilitle(db, id);
  const emir = await kilitliEmir(db, id, true, isEmriId ?? null);
  const { hepsi, adim } = await komutAdimi(db, emir, isEmriId);
  if (adim != null && kontrolAdimiMi(adim)) throw cakisma(KONTROL_ADIMI_KALITEDEN);
  const istasyonId = komutIstasyonu(emir, adim, isEmriId);
  // Kendiliğinden biten muayeneyi önceki operasyonu bitiren kişi kapatır; onun kapsamı muayenenin istasyonunda aranmaz.
  if (!muayeneKararindaMi(db, adim?.id ?? null)) await kapsaminda(db, kisiId, yetkiIstasyonu(adim, istasyonId), { emirId: id });
  const ihlal = bitirmeIhlali(emir.durum);
  if (ihlal !== null) throw cakisma(ihlal);
  if (isEmriId !== undefined && adim?.durum !== 'calisiyor') throw cakisma(ADIM_ACIK_DEGIL);
  const calisan = adim?.durum === 'calisiyor' ? adim : null;
  const adimId = calisan?.id ?? null;
  await smartesUretiminiDenetle(db, istasyonId, () => adimMakineleri(db, id, calisan), calisan?.id ?? null, emir.smartesDevri);
  if (saglamAdet !== undefined && duzeltebilir !== undefined) await sayimYetkisiniDenetle(db, kisiId, id, duzeltebilir, adimId);
  if (calisan !== null) {
    const sira = oncekiBitmediIhlali(hepsi, calisan);
    if (sira !== null) throw cakisma(sira);
    await birlesmeAdimiBiterMi(db, id, calisan, kisiId);
    await muayeneBelgeKapisi(db, calisan, { kisiId, eylem: 'bitir' });
  }
  const sayac = await sayaclar(db, id, adimId);
  // 2521 b: ilk parça kararı bekleyen parça varken adım (adımsız emirde emir) bitmez; karar Kalite Merkezi'ndedir.
  // Sınır dışı ölçümle ayrılan parça bitişi durdurmaz; kararı Kalite Merkezi'nde sürer.
  const ilkParcaBekleyen = sayac.kararBekliyor - sayac.ayrilan;
  const kararIhlali = kararBekleyenBitisIhlali(ilkParcaBekleyen, calisan?.opNo ?? null);
  // 4275 (karar 07.12 SM3 "c"): elle girişte Uyarıyla geç seçiliyse adım biter, bekleyen parça kararı Kalite'de sürer.
  // 4471 D3: terminalde "İlk parça kararı beklerken bitirme" satırı (Durdurur / Uyarır); Uyarır'da iz yazılır, bekleyen Kalite'de kalır.
  let kararUyarisi: string | null = null;
  if (kararIhlali !== null) {
    if (elleKanalindaMi(db)) await elleEngel(db, 'ilk-parca', 'ilk-parca', kararIhlali, cakisma(kararIhlali));
    else if (kayitKaynaklari.has(db) || (await kuralEtkisi(db, 'ilk-parca-bitirme')) !== 'gec') throw cakisma(kararIhlali);
    else {
      await sorgular.kuralGecisiEkle(db, {
        uretimEmriId: id, isEmriId: adimId, kisiId, kural: 'ilk-parca-bitirme', kip: 'gec', eylem: 'bitir', gerekce: null, ayrinti: kararIhlali, makineIdleri: [],
      });
      kararUyarisi = kararBekleyenBitisUyarisi(ilkParcaBekleyen, calisan?.opNo ?? null);
    }
  }
  const mevcut = sayac.saglam;
  const fark = (saglamAdet ?? mevcut) - mevcut;
  if (fark > 0) await kararBeklerkenDenetle(db, id, adimId, 'say', fark);
  const uyarilar = [kararUyarisi, sayac.ayrilan > 0 ? ayrilanBitisUyarisi(sayac.ayrilan, calisan?.opNo ?? null) : null, await adimGirdisiUyarisi(db, emir, hepsi, calisan, fark), calisan === null ? null : await eksiyleBitisUyarisi(db, hepsi, calisan, mevcut + fark)];
  const an = await komutAni(db, id);
  const makineId = fark === 0 ? null : await sayimMakinesiSec(db, adimId, kisiId, null);
  const eksi = { isEmriId: adimId, tur: 'saglam' as const, fark };
  const lot: SayimLotu = fark === 0 ? { refakatPartisiId, uyari: null } : await sayiminLotu(db, id, istasyonId, kisiId, refakatPartisiId, adimId, eksi);
  const { paylar, uyari: payUyarisi } = await lotPaylari(db, { uretimEmriId: id, ...eksi }, lot);
  // Bitiren kişi adedi elle verir: hiçbir lot yetmiyorsa lotlar tek tek düzeltilir.
  for (const p of paylar) await eksiSayimSiniri(db, id, refakatPartisiId, { refakatPartisiId: p.refakatPartisiId }, { ...eksi, fark: p.adet });
  uyarilar.push(lot.uyari, payUyarisi);
  if (fark !== 0) await sayimYaz(db, emir, { kisiId, istasyonId, duzeltme: true, an, isEmriId: adimId, makineId }, paylar, { tur: 'saglam' }, lot.sistemden === true);
  // Sınır dışı ölçümü açık adımda eklenen adet sağlama değil ayrılana yazılır; kapanış yazılmış sağlamdır.
  const kapanis = fark > 0 ? (await sayaclar(db, id, adimId)).saglam : mevcut + fark;
  await sorgular.kayitEkle(db, id, kisiId, istasyonId, 'bitir', kapanis, an, adimId);
  await calismaSahibiOl(db, emir, calisan, kisiId);
  await sorgular.emrinKullanimlariniKapat(db, id, kisiId, an, adimId);
  await sorgular.emrinKatilimlariniKapat(db, id, an, adimId);
  let emirKapanis = kapanis;
  if (calisan !== null) {
    await sorgular.isEmriBitir(db, calisan.id, kapanis, an);
    await muayeneKarariniYaz(db, kisiId, id, calisan, kapanis);
    // 4514 b: bitişte adım ve sonrakiler stokla uzlaşır (ayar değişiminden sonra sayımsız biten adımın kalanı).
    uyarilar.push(...await stokUzlastir(db, { uretimEmriId: id, kisiId, istasyonId }, calisan.sira - 1));
    await adimBittiBildir(db, { isEmriId: calisan.id, uretimEmriId: id, kisiId });
    await parcasizKoluKes(db, id, calisan.id);
    const guncel = await sorgular.isEmirleriGetir(db, [id]);
    // Terminalde çalışan başka adım: emir başlamış kalır, istasyonu en küçük sıralı çalışan adıma geçer.
    const suren = guncel.filter((i) => i.durum === 'calisiyor' && !fasonMu(i) && i.istasyonId !== null).sort((a, b) => a.sira - b.sira)[0];
    if (suren?.istasyonId != null) {
      if (suren.istasyonId !== emir.istasyonId) await sorgular.emirIstasyonunuYaz(db, id, suren.istasyonId);
      return { ...(await emirdenCevap(db, id, istasyonId)), uyari: uyarilariBirlestir(...uyarilar) };
    }
    const sonraki = siradakiIsEmri(guncel);
    if (sonraki !== null) {
      await sorgular.sonrakiIsEmrineGec(db, id, sonraki.istasyonId);
      // Sıradaki iş emri atanmamış ya da fasonsa emir terminal listelerinden çıkar; cevap, bitirildiği istasyondaki hâlidir.
      return { ...(await emirdenCevap(db, id, istasyonId)), uyari: uyarilariBirlestir(...uyarilar) };
    }
    // Planlı birleşmeli kolun son iş emri: kol üstüne katılır, emir bitmez (UE-PB6c).
    const ust = await sorgular.ustEmirBul(db, id);
    if (ust !== null && (await kolSonuysaKatil(db, ust, kisiId))) return { ...(await emirdenCevap(db, id, istasyonId)), uyari: uyarilariBirlestir(...uyarilar) };
    // Son biten adım en büyük sıralı adım değilse (bağımsız adım sonra bitti) emrin sağlamı en büyük sıralı adımındır.
    const son = [...guncel].sort((a, b) => b.sira - a.sira)[0];
    if (son !== undefined && son.id !== calisan.id) emirKapanis = son.saglamAdet ?? 0;
  }
  await sorgular.bitisiYaz(db, id, emirKapanis, an);
  await emirBittiBildir(db, { uretimEmriId: id, saglamAdet: emirKapanis, kisiId });
  await ustKaydiKapat(db, id);
  const bekleyen = (await sorgular.bekleyenHatalilar(db, [id]))[0];
  return {
    ...(await emirdenCevap(db, id)), ...(bekleyen === undefined ? {} : { parcaBekliyor: true }),
    uyari: uyarilariBirlestir(bekleyen === undefined ? null : bitisteBekleyenUyarisi(bekleyen), ...uyarilar, await emirEksiBitisUyarisi(db, emir)),
  };
}

// 4695: eksik adetle bitirilmiş adım yeniden açılır. Sayım, stok hareketi ve bitirme kaydı değişmez; iş duraklamış döner, makine ve kişi
// denetimi ardından gelen devamdadır (emirDevam). Çalışırken bitirilmiş adıma bitiş anıyla duraklatma yazılır: bitiş ile devam arası
// çalışma ya da duruş süresi sayılmaz.
// Son adımıyla bitmiş emir de açılır: kapanış kaydı onaysızsa durur, sevkiyat kalemi ve stok hareketleri silinmez.
// 4915: SmartES biten adımda yeni satır açınca da buradan açılır. Eksik adet ve telafi şartı kişinin kararı içindir: SmartES zaten
// üretiyordur, açılmayan adımın adedi yalnız kaybolur; açık telafi emri çağırana döner.
export async function bitisiGeriAl(
  db: Db, kisiId: number, id: number, isEmriId: number,
): Promise<{ emir: Emir; uyari: string | null; emirBitmisti: boolean; ayirma: AyirmaSonucu; acikTelafi: string | null }> {
  await ustuOnceKilitle(db, id);
  const emir = await kilitliEmir(db, id, true, isEmriId);
  const { hepsi, adim } = await komutAdimi(db, emir, isEmriId);
  if (adim === null) throw bulunamadi(IS_EMRI_YOK);
  if (kontrolAdimiMi(adim)) throw cakisma(KONTROL_ADIMI_KALITEDEN);
  const istasyonId = komutIstasyonu(emir, adim, isEmriId);
  await kapsaminda(db, kisiId, yetkiIstasyonu(adim, istasyonId), { emirId: id });
  const ust = await sorgular.ustEmirBul(db, id);
  const sayac = await sayaclar(db, id, adim.id);
  const hedef = await emirdenGiren(db, emir, hepsi, adim);
  const smartesten = kayitKaynaklari.has(db);
  // Hurdayla kapanan hatalı kolun sonraki adımları kalkmıştır (5166); açılsa parça tekrar adımını görmeden sağlam sayılırdı.
  if ((emir.durum === 'bitti' || emir.durum === 'iptal') && adim.durum === 'tamam' && (adim.saglamAdet ?? 0) === 0 && (await hataliKolKararlari(db, [id])).length > 0) throw cakisma(GERI_AL_HURDAYLA_KAPANDI);
  // Muayene kararını geri almak bitmiş muayeneyi eksik adet aranmadan açar.
  const ihlal = bitisiGeriAlIhlali({ durum: emir.durum, arsiv: ust?.arsiv ?? false }, adim,
    smartesten || muayeneKararindaMi(db, adim.id) ? null : { hedef, sayilan: sayac.saglam + sayac.kararBekliyor },
    emir.durum === 'bitti' ? await geriAlinanKapanis(db, id, emir.bitis, hepsi, adim) : null);
  if (ihlal !== null) throw cakisma(ihlal);
  if (smartesten && sayac.saglam + sayac.kararBekliyor >= hedef) {
    const kollar = await sorgular.operasyonuBekleyenKollar(db, id, adim.opNo);
    if (kollar.length > 0) throw cakisma(smartesKolNumarasi(kollar));
    const sayan = await sorgular.operasyonuSayanKollar(db, id, adim.opNo);
    if (sayan.length > 0) throw cakisma(smartesKoldaSayildi(sayan));
  }
  const kayit = await sorgular.sonBitirmeKaydi(db, adim.id);
  if (kayit === null || adim.bitis === null || adim.baslama === null) throw cakisma(GERI_AL_TERMINALDEN_DEGIL);
  const telafi = await sorgular.acikTelafi(db, id);
  if (telafi !== null && !smartesten) throw cakisma(geriAlTelafi(telafi));
  const an = await komutAni(db, id);
  await sorgular.bitisGeriAlmaEkle(db, { isEmriId: adim.id, bitirKaydiId: kayit.id, kisiId, an, eskiBitis: adim.bitis, eskiSaglamAdet: adim.saglamAdet ?? 0 });
  // İzden sonra: çalışmanın sahibi (terminal, SmartES) ancak bitirme kaydı geri alınmış sayılınca okunur.
  await smartesUretiminiDenetle(db, istasyonId, () => adimMakineleri(db, id, adim), adim.id);
  // Muayenenin çalışma süresi yoktur; duruş yazılırsa kararı bekleyen iş duruşta görünürdü.
  if (!muayeneKararindaMi(db, adim.id) && (await adimCalismasi(db, id, adim)) !== 'durakli') {
    await sorgular.olayEkle(db, id, kisiId, istasyonId, 'duraklat', null, kayit.zaman, adim.id);
  }
  await sorgular.isEmriniYenidenAc(db, adim.id);
  if (emir.durum !== 'basladi') {
    await sorgular.yenidenBaslat(db, id, istasyonId, adim.baslama);
    if (emir.durum === 'bitti') await ustKaydiAc(db, id);
  }
  else {
    // Başka adım çalışıyor: emrin istasyonu bitirmedeki kuralla en küçük sıralı çalışan adımındır.
    const onde = hepsi.filter((i) => i.durum === 'calisiyor' && !fasonMu(i) && i.istasyonId !== null).every((i) => i.sira > adim.sira);
    if (onde && emir.istasyonId !== istasyonId) await sorgular.emirIstasyonunuYaz(db, id, istasyonId);
  }
  await adimYenidenAcildiBildir(db, { isEmriId: adim.id, uretimEmriId: id, kisiId });
  const ayirma = emir.durum === 'bitti' ? await ayirmayiGeriVer(db, { uretimEmriId: id, kisiId }) : 'yok';
  const biten = hepsi.filter((i) => i.sira > adim.sira && i.durum === 'tamam').sort((a, b) => a.sira - b.sira)[0];
  return { ...(await emirdenCevap(db, id, istasyonId)), uyari: uyarilariBirlestir(
    biten === undefined ? null : geriAlSonrakiBitti(biten.opNo), emir.durum === 'bitti' ? GERI_AL_AYIRMA[ayirma] : null),
  emirBitmisti: emir.durum === 'bitti', ayirma, acikTelafi: telafi };
}

// Kapanış kaydı kilitlenir ve sürümü artar: açık onay ekranı eski sürümle yazamaz. Emir son adımının bitiş anıyla bitmediyse planlamadan
// kapatılmıştır.
async function kapanisHali(db: Db, id: number, bitis: string | null, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, kilit: boolean) {
  const k = await sorgular.kapanisBul(db, await sorgular.hataliKolunEmri(db, id), kilit) ?? await sorgular.kapanisBul(db, id, kilit);
  const onayVar = k !== null && (k.durum === 'tamam' || k.kaliteKisiId !== null || k.mudurKisiId !== null);
  const kontrol = hepsi.find((i) => i.sira > adim.sira && i.durum === 'tamam' && kontrolAdimiMi(i));
  return { k, hal: { onayVar, elleKapandi: !hepsi.some((i) => i.bitis === bitis), bitenKontrolOpNo: kontrol?.opNo ?? null } satisfies GeriAlinanKapanis };
}
async function geriAlinanKapanis(db: Db, id: number, bitis: string | null, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri): Promise<GeriAlinanKapanis> {
  const { k, hal } = await kapanisHali(db, id, bitis, hepsi, adim, true);
  if (k !== null && !hal.onayVar) await sorgular.kapanisSurumuArtir(db, k.uretimEmriId, k.surum);
  return hal;
}
// 5623: eksik bitmiş operasyon "Devam et" ile açılamıyorsa nedeni; kilit almaz, yazmaz. Adedine bakmaz.
export async function geriAlmaEngeli(db: Db, id: number, isEmriId: number): Promise<string | null> {
  const emir = await sorgular.emirBul(db, id), hepsi = await sorgular.isEmirleriGetir(db, [id]), adim = hepsi.find((i) => i.id === isEmriId);
  if (emir === null || adim === undefined) return null;
  if (kontrolAdimiMi(adim)) return KONTROL_ADIMI_KALITEDEN;
  if (emir.durum === 'bitti' && (adim.saglamAdet ?? 0) === 0 && (await hataliKolKararlari(db, [id])).length > 0) return GERI_AL_HURDAYLA_KAPANDI;
  const ihlal = bitisiGeriAlIhlali({ durum: emir.durum, arsiv: false }, adim, null, emir.durum === 'bitti' ? (await kapanisHali(db, id, emir.bitis, hepsi, adim, false)).hal : null);
  return ihlal ?? ((await sorgular.sonBitirmeKaydi(db, isEmriId)) === null ? GERI_AL_TERMINALDEN_DEGIL : null);
}

// Sayım satırı yazılır, sonra aynı işlemde dinleyicilere bildirilir (kart #1289; stok girişi). Dinleyicilerin uyarısı döner. Birden çok lota
// bölünen sayımda her pay kendi satırıdır. Dış kaynağın hareketi tek satır taşır: bütün adet ilk lota yazılır, ötekilerin payı kaynaksız
// satırlarla karttan karta geçer; hareket yeniden gelince ikinci kez bölünmez. kartSistemden: ilk lotu sayan okutmadı; ötekileri zaten sistem bulur.
type YazilanSayim = { tur: 'saglam'; kararBekliyor?: boolean } | { tur: 'hurda'; hurdaNedeniId: number };
async function sayimYaz(
  db: Db, emir: { id: number }, y: { kisiId: number; istasyonId: number; duzeltme: boolean; an: string; isEmriId: number | null; makineId: number | null },
  paylar: readonly LotPayi[], sayim: YazilanSayim, kartSistemden: boolean,
): Promise<string | null> {
  const kaynakKimligi = kayitKaynaklari.get(db) ?? null;
  const toplam = paylar.reduce((t, p) => t + p.adet, 0);
  // İlk parça kararı da bekleniyorsa sayım onundur; onaydan sonra Kalite Merkezi sınır dışı aralığa düşeni yeniden ayırır.
  const ayirmaId = sayim.tur === 'hurda' || sayim.kararBekliyor === true || toplam < 0 ? null : await sayimiTutanAyirma(db, { isEmriId: y.isEmriId, makineId: y.makineId, an: y.an });
  const bekler = sayim.tur === 'saglam' && (sayim.kararBekliyor === true || ayirmaId !== null);
  const satir = (p: LotPayi, duzeltme: boolean, kaynak: number | null) => sorgular.sayimEkle(db, {
    ...y, emirId: emir.id, tur: sayim.tur === 'hurda' ? 'hurda' : bekler ? 'karar_bekliyor' : 'saglam', adet: p.adet, hurdaNedeniId: sayim.tur === 'hurda' ? sayim.hurdaNedeniId : null, duzeltme,
    refakatPartisiId: p.refakatPartisiId, kaynakKimligi: kaynak, kaynak: sayimKanallari.get(db) ?? null, ...(ayirmaId === null ? {} : { ayirmaId }),
  });
  const uyarilar: (string | null)[] = [];
  for (const [i, p] of paylar.entries()) {
    const nakil = kaynakKimligi !== null && paylar.length > 1;
    const { isEmriId } = await satir(nakil && i === 0 ? { ...p, adet: toplam } : p, y.duzeltme || (nakil && i > 0), i === 0 ? kaynakKimligi : null);
    if (nakil && i === 0) await satir({ ...p, adet: p.adet - toplam }, true, null);
    if (sayim.tur === 'hurda' && toplam < 0 && i === paylar.length - 1) await vazgecisiHurdayaCek(db, y.kisiId, emir.id);
    const olay = { uretimEmriId: emir.id, isEmriId, istasyonId: y.istasyonId, kisiId: y.kisiId, fark: p.adet, refakatPartisiId: p.refakatPartisiId, ...(kartSistemden || i > 0 ? { kartSistemden: true as const } : {}) };
    uyarilar.push(sayim.tur === 'hurda' ? await hurdaSayimiBildir(db, { ...olay, hurdaNedeniId: sayim.hurdaNedeniId })
      : await saglamSayimiBildir(db, { ...olay, kaliteDurumu: bekler ? 'karar_bekliyor' : 'serbest', ...(ayirmaId === null ? {} : { ayirmaId }) }));
  }
  return uyarilariBirlestir(...uyarilar);
}

// 4019: hatalı girişin yeri. Kapsam sayımınkiyle aynıdır (komutYetkiIstasyonu); sayım kabul edilen yerde hatalı da kabul edilir. Makine
// kurallar.hataliMakinesi ile seçilir.
export async function hataliYeri(db: Db, kisiId: number, adim: IsEmriSatiri, payNo: number | null): Promise<{ makineId: number | null }> {
  if (adim.istasyonId === null) throw cakisma(ISTASYONSUZ_ADIM);
  const paylar = await adiminPaylari(db, adim.id);
  // 4027 a: verilen payın makinesi kapsamı belirler (sayımda kişinin o paydaki açık makinesi gibi); pay yoksa sayımın kuralı.
  const payMakinesi = payNo === null ? null : paylar.find((p) => p.no === payNo)?.makineId ?? null;
  await kapsaminda(db, kisiId, await komutYetkiIstasyonu(db, await sahaIstasyonunda(db, adim), adim.istasyonId, kisiId, payMakinesi === null ? undefined : [payMakinesi]), { emirId: adim.uretimEmriId });
  const makineId = hataliMakinesi({
    paylar, payNo, atanan: atananMakine(await adiminAtamasi(db, adim.id), adim), acik: await sorgular.adiminAcikMakineleri(db, adim.id), kisiId,
  });
  return { makineId };
}

// 2009 b: sayımın makinesi adımın açık kullanımlarından seçilir (kurallar.sayimMakinesi); adımsız eski emirde makine istenemez.
async function sayimMakinesiSec(db: Db, adimId: number | null, kisiId: number, istenen: number | null, payMakinesi: number | null = null): Promise<number | null> {
  const elle = elleKapsamlari.get(db);
  if (elle?.makineId !== undefined) return elle.makineId;
  if (payMakinesi !== null) return payMakinesi;
  const acik = adimId === null ? [] : await sorgular.adiminAcikMakineleri(db, adimId);
  const kisiPayli = istenen === null && acik.length > 0 && payiVarMi(await adiminPaylari(db, adimId), { kisiId });
  const secim = sayimMakinesi(acik, kisiId, istenen, kisiPayli);
  // 4851: SmartES'in adedi, adım makineden ayrılmışsa da o makinenindir.
  if ('ihlal' in secim && kayitKaynaklari.has(db) && adimId !== null && istenen !== null && await sorgular.makinedenAyrilmisMi(db, adimId, istenen)) return istenen;
  if ('ihlal' in secim) throw cakisma(secim.ihlal);
  return secim.makineId;
}

// 5438: bölünmüş işin payından gelen sayım, o payın bu adımda çalıştığı makinenindir; pay arada durmuşsa da. Adaylardan önce açık olan,
// sonra daha önce çalışmış olan seçilir; hiçbiri çalışmamışsa null (sayimMakinesi'nin kuralı kalır, makine uydurulmaz).
async function payinCalistigiMakine(db: Db, isEmriId: number | undefined, adaylar: readonly number[] | undefined): Promise<number | null> {
  if (isEmriId === undefined || adaylar === undefined || adaylar.length === 0) return null;
  const acik = new Set((await sorgular.adiminAcikMakineleri(db, isEmriId)).map((k) => k.makineId));
  const acikta = adaylar.find((m) => acik.has(m));
  if (acikta !== undefined) return acikta;
  for (const m of adaylar) if (await sorgular.makinedenAyrilmisMi(db, isEmriId, m)) return m;
  return null;
}

export type IlkParcaGereksinimi = 'gerekli' | 'gerekmez';

// kararBekliyor: ilk parça kararı beklenirken sağlam sayım karar bekleyen sayılır (131 b); türü çağıran modül seçer, terminal
// gövdesi seçemez. Eksi düzeltme karar bekleyen toplamı sıfırın altına indiremez.
// duzeltebilir verilirse (dışarıdan gelen komut) eksi sayım başkasının sayımını düşürebileceği için kişinin çalışan adıma başlamış
// ya da katılmış olmasını, değilse düzeltme işlemini ister (185 a). Artı sayım Arkon'un kendi cihaz ve ekibinden gelir.
// ilkParca (744 a): adımın ilk parça isteyip istemediğini çağıran bilir (rota seçimi, iş türü). "gerekli" adımın ilk parçası o
// adımın sağlamıyla, "gerekmez" adım kilitsiz sayılır; verilmezse eski davranış: emrin ilk sağlamı.
// payMakineleri (5438): sayım bölünmüş işin payındansa payın aday makineleri (payinCalistigiMakine).
// kartSistemden (5511): gövdedeki kartı sayan okutmadı, terminal istasyonda kendisi buldu.
// kontrolLotuNo (5682): sayım kontrol lotuna bölünmüş operasyonun hangi lotunundur.
type SayimSecenegi = { kontrolLotuNo?: number | null; kararBekliyor?: boolean; duzeltebilir?: boolean; isEmriId?: number; ilkParca?: IlkParcaGereksinimi; payMakineleri?: readonly number[]; kartSistemden?: boolean };
// 4657 (kart madde 5, Risk k1-k2): eksi sağlam (terminal, SmartES, elle) öncülün sağlamını fasona gidenin altına indiremez. Ölçüm emir
// kilidi altında, gidişle aynı kilit.
export async function emirSayim(db: Db, kisiId: number, id: number, govde: SayimKaydi, secenek: SayimSecenegi = {}): Promise<{ emir: Emir; uyari: string | null }> {
  if (govde.adet > 0) await sorgular.ustleriPaylas(db, id);
  if (govde.tur === 'hurda' && govde.adet < 0) {
    await sorgular.emirleriUstleriyleKilitle(db, [id]);
    return hurdaTabaniniKoru(db, id, () => emirSayimYaz(db, kisiId, id, govde, secenek));
  }
  if (govde.tur !== 'saglam' || govde.adet >= 0) return emirSayimYaz(db, kisiId, id, govde, secenek);
  await sorgular.emirleriUstleriyleKilitle(db, [id]);
  return fasonaGidenleKoru(db, id, () => emirSayimYaz(db, kisiId, id, govde, secenek));
}
async function emirSayimYaz(db: Db, kisiId: number, id: number, govde: SayimKaydi, secenek: SayimSecenegi): Promise<{ emir: Emir; uyari: string | null }> {
  // 3760: SmartES makinesinde CORE'da kalan tek düzeltme yolu: sayım düzeltme yetkisi olanın eksi sayımı kilide takılmaz.
  const duzeltme = secenek.duzeltebilir === true && govde.adet < 0;
  const payMakinesi = await payinCalistigiMakine(db, secenek.isEmriId, secenek.payMakineleri);
  const { emir, hepsi, adim, istasyonId, calisma } = await komutBaglami(db, kisiId, id, secenek.isEmriId, payMakinesi === null ? undefined : [payMakinesi], duzeltme, true);
  const adimId = adim?.id ?? null;
  if (adimId !== null) await lotKaydinaHazirla(db, adimId, secenek.kontrolLotuNo ?? null, kisiId);
  if (govde.adet > 0) await kararBeklerkenDenetle(db, id, adimId, 'say', govde.adet);
  // 327 a: ilk parçası onaylanmamış emirde (744 a: adımda) sağlam sayım, hangi yoldan gelirse gelsin, karar bekler.
  // Onaysız adımda sağlam sıfırdır: eksi düzeltme de karar bekleyeni düşer.
  const kararBekliyor = govde.tur === 'saglam'
    && (secenek.kararBekliyor === true
      || (secenek.ilkParca !== 'gerekmez' && (await sorgular.ilkParcaOnaysiz(db, id, secenek.ilkParca === 'gerekli' ? adimId : null))));
  const ihlal = sayimIhlali(emir.durum, calisma);
  // 4271: alışma kipinde duruşta sayım yazılır, iz kalır; duruş aralığı değişmez (süre ve verim sayım anından hesaplanmaz, Risk q).
  if (ihlal === DURUSTA_SAYIM) await kuralEtkisiyleGec(db, 'durusta-sayim', ihlal, cakisma(ihlal), { uretimEmriId: id, isEmriId: adimId, kisiId, eylem: 'sayim' });
  else if (ihlal !== null) throw cakisma(ihlal);
  if (secenek.duzeltebilir !== undefined && govde.adet < 0) await sayimYetkisiniDenetle(db, kisiId, id, secenek.duzeltebilir, adimId);
  const eksi = { isEmriId: adimId, tur: govde.tur === 'hurda' ? 'hurda' as const : kararBekliyor ? 'karar_bekliyor' as const : 'saglam' as const, fark: govde.adet };
  const lot = await sayiminLotu(db, id, istasyonId, kisiId, govde.refakatPartisiId ?? null, adimId, eksi);
  const refakatPartisiId = lot.refakatPartisiId;
  const { paylar, uyari: payUyarisi } = await lotPaylari(db, { uretimEmriId: id, ...eksi }, lot);
  let hurdaNedeniId: number | null = null;
  let asimUyarisi: string | null = null;
  if (govde.tur === 'hurda' && govde.adet < 0) {
    const eksi = hurdaToplamIhlali((await sayaclar(db, id, adimId)).hurda, govde.adet);
    if (eksi !== null) throw cakisma(eksi);
    // Düzeltme pasif nedene de yazılır: geri alınan hurda o nedenle girilmişti.
    hurdaNedeniId = govde.hurdaNedeniId ?? (await sorgular.sonHurdaNedeni(db, id, adimId));
    if (hurdaNedeniId === null || (await hurdaNedeniGetir(db, hurdaNedeniId)) === null) throw dogrulama(HURDA_NEDENI_YOK, 'hurdaNedeniId');
  } else if (govde.tur === 'hurda') {
    const nedenIhlali = hurdaNedeniIhlali(govde.hurdaNedeniId === undefined ? null : await hurdaNedeniGetir(db, govde.hurdaNedeniId));
    if (nedenIhlali !== null || govde.hurdaNedeniId === undefined) throw dogrulama(nedenIhlali ?? HURDA_NEDENI_YOK, 'hurdaNedeniId');
    hurdaNedeniId = govde.hurdaNedeniId;
    const asim = toplamAsimiIhlali((await sayaclar(db, id, adimId)).hurda, govde.adet);
    if (asim !== null) throw cakisma(asim);
    // 5097: rework ve tekrar adımında parça hazırdır; fazla hurda, bekleyen öteki parçaların malzemesini düşer. Sağlamdaki gibi (647 a) reddedilmez, uyarır.
    // 5153: rota adımında sayılmış parça sonradan hurdaya çıkmış olabilir; sağlam sayı azaltılmazsa toplam gelenden çok kalır.
    asimUyarisi = await adimGirdisiUyarisi(db, emir, hepsi, adim, govde.adet, true);
    if (asimUyarisi !== null && adim?.tur === 'rota') asimUyarisi = `${asimUyarisi} ${HURDA_SONRASI_AZALTMA}`;
    // 4620 D5c2 (KURGU T8): üretim lotunda hurda -K ve kalite kararıyla ayrılır. Uyarır'da sayım yazılır ve iz kalır, Durdurur'da ikisi de
    // yazılmaz (sayımdan önce atılır). SmartES ve elle kanal bu satırı okumaz (kendi kanal kuralları).
    if (govde.adet > 0 && !kayitKaynaklari.has(db) && !elleKanalindaMi(db) && await lotluSayimMi(db, { uretimEmriId: id, ustEmirId: (await sorgular.ustEmirBul(db, id))?.ustEmirId ?? null, refakatPartisiId })) {
      await kuralEtkisiyleGec(db, 'lotta-hurda', LOTTA_HURDA, cakisma(LOTTA_HURDA), { uretimEmriId: id, isEmriId: adimId, kisiId, eylem: 'sayim' });
      asimUyarisi = uyarilariBirlestir(asimUyarisi, LOTTA_HURDA_UYARISI);
    }
  } else {
    const sayac = await sayaclar(db, id, adimId);
    const mevcut = kararBekliyor ? sayac.kararBekliyor - sayac.ayrilan : sayac.saglam;
    if (sayac.ayrilan > 0 && mevcut + govde.adet < 0) throw cakisma(ayrilanKaliteninMetni(sayac.ayrilan));
    const ihlalEksi = saglamToplamIhlali(mevcut, govde.adet) ?? toplamAsimiIhlali(mevcut, govde.adet);
    if (ihlalEksi !== null) throw cakisma(ihlalEksi);
    const hedefUyarisi = await hedefAsiminiDenetle(db, emir, hepsi, adim, govde.adet);
    asimUyarisi = (await adimGirdisiUyarisi(db, emir, hepsi, adim, govde.adet)) ?? hedefUyarisi;
  }
  for (const p of paylar) await eksiSayimSiniri(db, id, govde.refakatPartisiId ?? null, { ...lot, refakatPartisiId: p.refakatPartisiId }, { ...eksi, fark: p.adet });
  const makineId = await sayimMakinesiSec(db, adimId, kisiId, govde.makineId ?? null, govde.makineId == null ? payMakinesi : null);
  if (govde.tur !== 'saglam' && hurdaNedeniId === null) throw dogrulama(HURDA_NEDENI_YOK, 'hurdaNedeniId');
  const uyari = await sayimYaz(
    db, emir, { kisiId, istasyonId, duzeltme: govde.adet < 0, an: await komutAni(db, id), isEmriId: adimId, makineId }, paylar,
    govde.tur === 'saglam' || hurdaNedeniId === null ? { tur: 'saglam', kararBekliyor } : { tur: 'hurda', hurdaNedeniId },
    lot.sistemden === true || secenek.kartSistemden === true,
  );
  if (govde.adet > 0) await calismaSahibiOl(db, emir, adim, kisiId);
  return { ...(await emirdenCevap(db, id)), uyari: uyarilariBirlestir(lot.uyari, payUyarisi, asimUyarisi, uyari) };
}

// Emrin karar bekleyen sayımı kalite kararıyla kapanır: onayda sağlama, retde redde geçer; her iş emrinde iki düzeltme satırı yazılır
// (-n karar bekliyor, +n sağlam ya da red), parçanın üretildiği her an için ayrı (645 a). Ret sonrası sayılan yeniden karar bekler ve bir sonraki kararla kapanır (136 a).
// Emir bitmiş ya da durmuş olabilir; kapsam ve kalite yetkisini çağıran denetler (Arkon numune kararı).
// isEmriId verilirse yalnız o adımın bekleyeni kapanır (744 a: ilk parça kararı adım başınadır).
export async function kararliSayimiSonuclandir(
  db: Db, kisiId: number, id: number, karar: KaliteKarari, isEmriId: number | null = null,
): Promise<{ emir: Emir; adet: number; uyari?: string }> {
  const kilitli = await sorgular.emirKilitle(db, id);
  if (kilitli === null) throw bulunamadi(EMIR_YOK);
  // 4531: ilk parça kararı yeni parça saymaz, sayılmış parçayı sağlam ya da ret diye sınıflar; SmartES'ten gelen emirde de kalite
  // kararını CORE verir (senkron SmartES'ten ilk parça kararı okumaz), kapı yalnız bu iş için açılır.
  return kilitli.smartesYonetiyor ? smartesYazariyla(db, () => kararliSonuclandir(db, kisiId, id, karar, isEmriId)) : kararliSonuclandir(db, kisiId, id, karar, isEmriId);
}
async function kararliSonuclandir(db: Db, kisiId: number, id: number, karar: KaliteKarari, isEmriId: number | null): Promise<{ emir: Emir; adet: number; uyari?: string }> {
  // 1080 a: iki onayla tamamlanan emrin sayımı değişmez; önce müdür geri açar.
  if (await sorgular.kapanmisMi(db, id)) throw cakisma(KAPANIS_KILITLI);
  const an = await sorgular.anAl(db);
  await kararBekleyeniLotlaraDagit(db, id, isEmriId, an, kisiId);
  const gruplar = new Map<string, { grup: KararGrubu; satirlar: { zaman: string; adet: number }[] }>();
  for (const { zaman, adet, ...grup } of await sorgular.kararBekleyenSatirlari(db, id, isEmriId)) {
    const anahtar = `${String(grup.isEmriId)}/${grup.istasyonId}/${grup.kisiId}/${String(grup.refakatPartisiId)}/${String(grup.makineId)}`;
    const g = gruplar.get(anahtar) ?? { grup, satirlar: [] };
    g.satirlar.push({ zaman, adet });
    gruplar.set(anahtar, g);
  }
  let toplam = 0;
  const uyarilar: string[] = [];
  for (const isEmriId of new Set([...gruplar.values()].map((x) => x.grup.isEmriId))) {
    // Satırlardan önce: stok, hangi parçanın bu kararı beklediğini karar verilmemiş hâliyle görür. Birkaç adım birlikte kapanırken de sırayla.
    const gecis = isEmriId === null ? null : await adimGecisi(db, id);
    // Refakat partileriyle toplanır: stok kararı partinin kendi bakiyesine uygular.
    const partiAdetleri = new Map<number | null, number>();
    for (const { grup: g, satirlar } of [...gruplar.values()].filter((x) => x.grup.isEmriId === isEmriId)) {
      for (const a of kararAnlari(satirlar)) {
        await sorgular.kararSatirlariEkle(db, id, g, karar === 'onay' ? 'saglam' : 'red', a.zaman, a.adet, an, kisiId);
        partiAdetleri.set(g.refakatPartisiId, (partiAdetleri.get(g.refakatPartisiId) ?? 0) + a.adet);
      }
    }
    const partiler = [...partiAdetleri].filter(([, adet]) => adet !== 0).map(([refakatPartisiId, adet]) => ({ refakatPartisiId, adet }));
    const adet = partiler.reduce((t, p) => t + p.adet, 0);
    if (adet === 0) continue;
    if (karar === 'onay') await sorgular.bitmisSaglamaEkle(db, id, isEmriId, adet);
    const uyari = await kaliteKarariBildir(db, { uretimEmriId: id, isEmriId, kisiId, karar, partiler, gecis });
    if (uyari !== null) uyarilar.push(uyari);
    toplam += adet;
  }
  return { ...(await emirdenCevap(db, id, await sorgular.sonSayanIstasyon(db, id))), adet: toplam, ...(uyarilar.length === 0 ? {} : { uyari: uyarilar.join(' ') }) };
}

export async function kararSayaclari(db: Db, idler: readonly number[]): Promise<Map<number, { kararBekliyor: number; red: number }>> {
  const sonuc = new Map(idler.map((id) => [id, { kararBekliyor: 0, red: 0 }]));
  if (idler.length === 0) return sonuc;
  for (const { emirId, ...s } of await sorgular.kararSayaclariGetir(db, idler)) sonuc.set(emirId, s);
  return sonuc;
}

// 3894: adımın terminalde sayılan sağlamı (karar bekleyen dahil, düzeltmeler düşülmüş); sayımı olmayan adım 0 ile gelir.
export async function adimSaglamlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  const sonuc = new Map<number, number>(isEmriIdleri.map((id) => [id, 0]));
  if (isEmriIdleri.length === 0) return sonuc;
  for (const x of await sorgular.adimSayaclariGetir(db, isEmriIdleri)) sonuc.set(x.isEmriId, x.saglam + x.kararBekliyor);
  return sonuc;
}

// Hazırlığı şu an durmuş adımlar: nedeni, duruşun başı ve yazıldığı makine (bilinmiyorsa null). Listede olup burada bulunmayan adımın hazırlığı durmuş değildir.
export interface HazirligiDuranAdim { nedenKodu: string; neden: string; planli: boolean; makineId: number | null; baslangic: string }
export async function hazirligiDuranAdimlar(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, HazirligiDuranAdim>> {
  const duran = isEmriIdleri.length === 0 ? [] : await sorgular.acikHazirlikDuruslariGetir(db, isEmriIdleri);
  if (duran.length === 0) return new Map();
  const nedenler = new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n]));
  return new Map(duran.flatMap((d) => {
    const n = nedenler.get(d.durusNedeniId);
    return n === undefined ? [] : [[d.isEmriId, { nedenKodu: n.kod, neden: n.ad, planli: n.kategori === 'planli', makineId: d.makineId, baslangic: d.baslangic }]];
  }));
}

// Verilen adımlardan Hazırlık'tan geçmiş olanlar; listede olup burada bulunmayan adımın ayar kaydı yoktur.
export async function ayariYapilanAdimlar(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  return new Set(isEmriIdleri.length === 0 ? [] : (await sorgular.ayarliAdimlariGetir(db, isEmriIdleri)).map((x) => x.isEmriId));
}

// adimSaglamlari ile aynı sağlam; red: ilk parça kararıyla sağlamdan düşen adet (SmartES onu saymış olabilir, kararı bilmez).
export async function adimSaglamVeRedleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { saglam: number; red: number }>> {
  return new Map((await sorgular.adimSayaclariGetir(db, isEmriIdleri)).map((x) => [x.isEmriId, { saglam: x.saglam + x.kararBekliyor, red: x.red }]));
}

// 5099: adımın dış sayaçla karşılaştırılan toplamı; hatali: hurda, ayrılan hatalı parça ve ilk parça reddi. Sayımı olmayan adım haritada yok.
export async function adimUretilenleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { saglam: number; hatali: number }>> {
  return new Map((await sorgular.adimSayaclariGetir(db, isEmriIdleri)).map((x) => [x.isEmriId, { saglam: x.saglam + x.kararBekliyor, hatali: x.hurda + x.hatali + x.red }]));
}

// ayrilan: bekleyenin sınır dışı ölçümle ayrılmış bölümü; ilk parça ve periyodik karar onu kapatmaz.
export interface AdimKararSayaci { isEmriId: number | null; opNo: number | null; kararBekliyor: number; ayrilan: number; red: number }
export async function adimKararSayaclari(db: Db, idler: readonly number[]): Promise<Map<number, AdimKararSayaci[]>> {
  const sonuc = new Map<number, AdimKararSayaci[]>(idler.map((id) => [id, []]));
  if (idler.length === 0) return sonuc;
  for (const { emirId, ...s } of await sorgular.adimKararSayaclariGetir(db, idler)) sonuc.get(emirId)?.push(s);
  return sonuc;
}

export type { BekleyenOncesiSatiri } from './sorgular.ts';
// Karar bekleyeni olmayan adım satır vermez.
export const bekleyenOncesi = (db: Db, isEmriIdleri: readonly number[]): Promise<sorgular.BekleyenOncesiSatiri[]> =>
  isEmriIdleri.length === 0 ? Promise.resolve([]) : sorgular.bekleyenOncesiGetir(db, isEmriIdleri);

export type { BekleyenKararSatiri } from './sorgular.ts';
export const bekleyenKararlar = (db: Db, idler: readonly number[]): Promise<sorgular.BekleyenKararSatiri[]> =>
  idler.length === 0 ? Promise.resolve([]) : sorgular.bekleyenKararlariGetir(db, idler);

// 4901: kararın okuyacağı bekleyen adımlar, emir kilitlendikten sonra: aynı emirde ikinci karar ya da ölçüm araya girmez.
export async function kararBekleyenAdimlariKilitle(db: Db, id: number, isEmriId: number | null = null): Promise<AdimKararSayaci[]> {
  if (!(await sorgular.hesabiKilitle(db, id))) throw bulunamadi(EMIR_YOK);
  if (await sorgular.kapanmisMi(db, id)) throw cakisma(KAPANIS_KILITLI);
  return ((await adimKararSayaclari(db, [id])).get(id) ?? []).filter((a) => a.kararBekliyor > a.ayrilan && (isEmriId === null || a.isEmriId === isEmriId));
}

export async function emirDuraklat(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<{ emir: Emir }> {
  const { emir, adim, istasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId);
  const ihlal = duraklatmaIhlali(emir.durum, calisma);
  if (ihlal !== null) throw cakisma(ihlal);
  const an = await komutAni(db, id);
  await sorgular.olayEkle(db, id, kisiId, istasyonId, 'duraklat', null, an, adim?.id ?? null);
  await sorgular.emrinKullanimlariniKapat(db, id, kisiId, an, adim?.id ?? null);
  await sorgular.emrinKatilimlariniKapat(db, id, an, adim?.id ?? null);
  return emirdenCevap(db, id);
}

// Duraklamış ya da durmuş iş, seçilen makinelerde; seçilmezse son durduğu makinelerde, onlar da yoksa iş emrinin makinesinde sürer.
export async function emirDevam(
  db: Db, kisiId: number, id: number, makineIdleri?: readonly number[], isEmriId?: number, kuralGecisi?: KuralGecisi, gecisEylemi: KuralGecisiEylemi = 'devam',
): Promise<{ emir: Emir }> {
  const gecis = new KuralGecisiDenetimi(kuralGecisi, gecisEylemi);
  const { emir, adim: isEmri, istasyonId, yetkiIstasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId, makineIdleri, false, true, gecisEylemi, gecis);
  const ihlal = devamIhlali(emir.durum, calisma);
  if (ihlal !== null) throw cakisma(ihlal);
  await kararBeklerkenDenetle(db, id, isEmri?.id ?? null, 'baslat');
  await bekletmeyiDenetle(db, id, gecis);
  // Bu adımda daha önce çalışmış kişi kendi işine döner (katılımdaki dönüş gibi); işe ilk kez giren yetkinlik ister.
  if ((await sorgular.sonKatilim(db, id, kisiId, isEmri?.id ?? null)) === null) {
    await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, { uretimEmriId: id, isEmriId: isEmri?.id ?? null, kisiId, eylem: gecisEylemi, gecis });
  }
  // 3784 R1: atanmış adım seçimsiz devamda son durduğu makinede değil atanan makinede sürer.
  const olay = await adiminSahaOlayi(db, isEmri?.id ?? null);
  const atama = olay === null || olay.tur === 'plan' ? null : olay;
  const atanan = atananMakine(atama, isEmri);
  await atamayiDenetle(db, gecis, atama, kisiId, makineIdleri);
  await payAtamasiniDenetle(db, gecis, isEmri?.id ?? null, makineIdleri);
  if (makineIdleri !== undefined && operatorTerminalleri.has(db)) await emirMakinesiniDenetle(db, gecis, isEmri, atama, makineIdleri, await sorgular.sonKapananMakineler(db, id, isEmri?.id ?? null));
  await secimiDenetle(db, yetkiIstasyonId, makineIdleri);
  await ayrimiDenetle(db, gecis, id, makineIdleri, atanan);
  // Atanmış ya da "Plana dön" ile plana dönmüş adımda seçimsiz devam son durduğu makinede değil atananda ya da planınkinde sürer (Risk D2).
  const kapanan = makineIdleri === undefined && atama?.tur !== 'makine' && olay?.tur !== 'plan' ? await sorgular.sonKapananMakineler(db, id, isEmri?.id ?? null) : [];
  // Yalnız Üretim Terminali: SmartES bir işi birden çok makinede sürdürebilir (4549 D5).
  const son = operatorTerminalleri.has(db) ? devamMakinesi(kapanan, atanan) : kapanan;
  if (son === 'secilmeli') throw dogrulama(DEVAM_MAKINESI_SECILMELI, 'makineIdleri');
  const yer: Yer = { istasyonId, makineler: son.length > 0 ? son : calisilacakMakineler(makineIdleri, atanan) };
  await smartesUretiminiDenetle(db, istasyonId, yer.makineler, isEmri?.id ?? null);
  await yeriDenetle(db, id, yer, isEmri?.id ?? null);
  await gecis.sonlandir(db, { uretimEmriId: id, isEmriId: isEmri?.id ?? null, kisiId });
  const an = await komutAni(db, id);
  await sorgular.olayEkle(db, id, kisiId, istasyonId, 'devam', null, an, isEmri?.id ?? null);
  await calismaSahibiOl(db, emir, isEmri, kisiId);
  await yeriTut(db, id, isEmri?.id ?? null, yer, kisiId, an);
  // Devam ettiren işe döner; öteki katılımcılar kendileri katılır.
  if (!tezgahsizBaslayan.has(db)) await sorgular.katilimAc(db, id, isEmri?.id ?? null, kisiId, istasyonId, an);
  return emirdenCevap(db, id);
}

// 4850: devralınan emirde durdurulan çalışma SmartES'te sürüyorsa SmartES yeniden "başlat" gönderir; adım başlamış olduğu için devam sayılır.
export async function smartesBaslat(db: Db, kisiId: number, id: number, makineIdleri: readonly number[] | undefined, isEmriId: number): Promise<{ emir: Emir }> {
  const emir = await kilitliEmir(db, id, true, isEmriId);
  const y = emir.smartesDevri ? await sorgular.adimYonetimi(db, isEmriId) : null;
  return y?.durakladi === true && (y.sahip === 'acik' || y.sahip === 'smartes') ? emirDevam(db, kisiId, id, makineIdleri, isEmriId) : emirBaslat(db, kisiId, id, makineIdleri, isEmriId);
}

export async function emirDurdur(db: Db, kisiId: number, id: number, durusNedeniId: number, isEmriId?: number, payKisiId: number | null = null): Promise<{ emir: Emir; olayId: number }> {
  const { emir, adim, istasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId);
  const ihlal = durdurmaIhlali(emir.durum, calisma);
  if (ihlal !== null) throw cakisma(ihlal);
  const neden = await durusNedeniGetir(db, durusNedeniId);
  // 3760: SmartES'ten gelen duruşun eşlenmemiş adı pasif sabit nedenle yazılır (terminal listesinde görünmesin diye pasif).
  const nedenIhlali = neden !== null && !neden.aktif && kayitKaynaklari.has(db) ? null : durusNedeniIhlali(neden);
  if (nedenIhlali !== null) throw dogrulama(nedenIhlali, 'durusNedeniId');
  const an = await komutAni(db, id);
  const olayId = await sorgular.olayEkle(db, id, kisiId, istasyonId, 'durdur', durusNedeniId, an, adim?.id ?? null);
  const paylar = await adiminPaylari(db, adim?.id ?? null);
  if (adim !== null && paylar.length > 0) {
    const kullanimlar: PayDurusuYeri[] = await sorgular.adiminAcikKullanimlari(db, adim.id), acik = kullanimlar.filter((k) => k.makineId !== null);
    const calisanlar = (await sorgular.katilimlarGetir(db, id)).filter((k) => k.isEmriId === adim.id && k.cikis === null && !acik.some((a) => a.kisiId === k.kisiId)).map((k) => k.kisiId);
    const makinesiz = duranKisiPaylari(paylar, calisanlar, kullanimlar.flatMap((k) => (k.makineId === null ? [k.kisiId] : [])), payKisiId, kisiId).map((k) => ({ makineId: null, kisiId: k }));
    await payDuruslariniAc(db, { emirId: id, isEmriId: adim.id, istasyonId, durusNedeniId, an, olayId }, [...acik, ...makinesiz]);
  }
  await sorgular.emrinKullanimlariniKapat(db, id, kisiId, an, adim?.id ?? null);
  await sorgular.emrinKatilimlariniKapat(db, id, an, adim?.id ?? null);
  return { ...(await emirdenCevap(db, id)), olayId };
}

// 5445: bölünmüş adımda duruş duran her makinenindir ve kendi istasyonunda görünür; makinesiz payın duruşu payın
// plandaki kişisiyle, adımın istasyonunda tutulur (payKisiId: payı ekipten başkası çalıştırıyor olabilir).
async function payDuruslariniAc(
  db: Db, d: { emirId: number; isEmriId: number; istasyonId: number; durusNedeniId: number; an: string; olayId: number | null }, yerler: readonly PayDurusuYeri[],
): Promise<void> {
  for (const { makineId, kisiId } of yerler) {
    const istasyonId = makineId === null ? null : (await onbellekte(db, `makine:${makineId}`, () => makineGetir(db, makineId)))?.istasyonId ?? null;
    await sorgular.payDurusuAc(db, { ...d, istasyonId: istasyonId ?? d.istasyonId, makineId, kisiId });
  }
}

// 5445: yeniden açılan makinenin (makinesizde kişinin) duruşu biter. Plan bölmeyi kaldırdıysa iş artık bütündür: nerede sürerse sürsün hepsi biter.
async function acilanYerinDurusunuBitir(db: Db, isEmriId: number, makineler: readonly number[], kisiId: number, an: string): Promise<void> {
  const acik = await sorgular.acikPayDuruslari(db, [isEmriId]);
  if (acik.length === 0) return;
  const bitenler = (await adiminPaylari(db, isEmriId)).length === 0 ? acik : acik.filter((d) => (d.makineId === null ? makineler.length === 0 && d.kisiId === kisiId : makineler.includes(d.makineId)));
  await payDuruslariniBitir(db, bitenler, an);
}
async function payDuruslariniBitir(db: Db, duruslar: readonly AcikPayDurusu[], an: string): Promise<void> {
  for (const d of duruslar) await sorgular.payDuruslariniKapat(db, d.isEmriId, d.makineId === null ? { makineIdleri: [], kisiIdleri: [d.kisiId] } : { makineIdleri: [d.makineId], kisiIdleri: [] }, an);
}

// 5445: duran pay makinesini açmadan sonlanır (bitirilir) ya da başka makinede sürer.
export async function payDurusunuBitir(db: Db, id: number, isEmriId: number, yer: { makineIdleri: readonly number[]; kisiIdleri: readonly number[] }): Promise<void> {
  if ((await sorgular.acikPayDuruslari(db, [isEmriId])).length > 0) await sorgular.payDuruslariniKapat(db, isEmriId, yer, await komutAni(db, id));
}

// 5445: plan payı makineden (ya da kişiden) alınca oradaki duruş biter: başka yere geçen iş eski yeri durdurmuyordur. Bölme bütünüyle
// kalkarsa adımı durduran duruş sürer: iş hâlâ duruyordur, sürünce biter.
export async function payYerleriDegisirken(db: Db, isEmriIdleri: readonly number[], degistir: () => Promise<void>): Promise<void> {
  const acik = await sorgular.acikPayDuruslari(db, isEmriIdleri);
  if (acik.length === 0) return degistir();
  const adimlar = [...new Set(acik.map((d) => d.isEmriId))];
  const once = await adimlarinPaylari(db, adimlar);
  await degistir();
  const sonra = await adimlarinPaylari(db, adimlar), an = await sorgular.anAl(db);
  await payDuruslariniBitir(db, acik.filter((d) => {
    const yeni = sonra.get(d.isEmriId) ?? [];
    return !(yeni.length === 0 && d.olayId !== null) && payiAlindi(d, once.get(d.isEmriId) ?? [], yeni);
  }), an);
}

// 3760 karar 8 a: neden pasif olabilir (eşlemenin hedefi); bulunamayan neden reddedilir.
export async function durusNedeniniDuzelt(db: Db, yazanKisiId: number, olayId: number, durusNedeniId: number, gerekce: string): Promise<boolean> {
  if ((await durusNedeniGetir(db, durusNedeniId)) === null) throw dogrulama('Duruş nedeni bulunamadı.', 'durusNedeniId');
  return sorgular.olayDuzeltmesiEkle(db, olayId, { durusNedeniId, kisiId: null, gerekce, yazanKisiId });
}

// Yerdeki (makine ya da makinesiz istasyon yeri) işi durdurup bu işi orada başlatır ya da devam ettirir, tek işlemde.
// Kapatılan kullanımın kimliği dolu cevabında gösterilenle aynı olmalı: arada orada başka iş açıldıysa kişi neyi durdurduğunu
// bilmeden devralmaz. Öteki işin (adımın) başka açık kullanımı kalmazsa iş "Başka cihaza devredildi" nedeniyle durur; kalırsa orada sürer.
// Paralel adım (639): yer aynı emrin öteki adımındaysa da devralınır; duran o adımdır.
export async function makineDevral(
  db: Db, kisiId: number, id: number, kullanimId: number, isEmriId?: number, kart?: BaslatmaKarti, kuralGecisi?: KuralGecisi, payla = false,
): Promise<{ emir: Emir }> {
  const emir = await kilitliEmir(db, id, true, isEmriId ?? null);
  // 4273: Gerekçeyle geç'li kapsam ve yetkinlik öteki işi durdurmadan önce karara bağlanır (gerekçe yoksa tek 409 pencere). İz yazılmaz:
  // aşağıdaki başlatma ya da devam aynı engelleri 'devral' eylemiyle yeniden sorar ve izi o yazar (çift iz olmasın).
  const gecis = new KuralGecisiDenetimi(kuralGecisi, 'devral');
  // Devralma bu işi başlatır ya da devam ettirir: beklemedeki emirde öteki işi durdurmadan önce karara bağlanır (4471 D2: satırın etkisi).
  await bekletmeyiDenetle(db, id, gecis);
  const { adim } = await komutAdimi(db, emir, isEmriId);
  await kararBeklerkenDenetle(db, id, adim?.id ?? null, 'baslat');
  const istasyonId = komutIstasyonu(emir, adim, isEmriId);
  const acik = await sorgular.kullanimBul(db, kullanimId);
  // 4027 a: bölünmüş adımda yer payın makinesiyse kapsam ve yetkinlik o makinenin istasyonundadır (başlatmadaki gibi).
  const yetkiIstasyonId = await komutYetkiIstasyonu(db, adim, istasyonId, kisiId, acik?.makineId == null ? [] : [acik.makineId]);
  const alismaIzi: AlismaIzi = { uretimEmriId: id, isEmriId: adim?.id ?? null, kisiId, eylem: 'devral', gecis, onDenetim: true };
  await kapsaminda(db, kisiId, yetkiIstasyonId, { giris: alismaIzi });
  // Yetkinlik öteki işi durdurmadan önce aranır: yetkisiz devralma kimsenin işini kesmesin. Bu adımda çalışmış kişi devamdaki gibi muaftır.
  if ((await sorgular.sonKatilim(db, id, kisiId, adim?.id ?? null)) === null) await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, alismaIzi);
  gecis.gerekceyiDenetle();
  const baslatilacak = isEmriId === undefined ? emir.durum === 'planli' : adim?.durum === 'bekliyor';
  // 5438: bölünmüş işin öteki payı çalışıyorsa pay, adım sürerken kendi makinesini devralır.
  let sureneKatilir = false;
  if (!baslatilacak) {
    const calisan = adim?.durum === 'calisiyor' ? adim : null;
    const calisma = emir.durum === 'basladi' && (isEmriId === undefined || calisan !== null) ? await adimCalismasi(db, id, calisan) : null;
    sureneKatilir = calisma === 'calisiyor' && payla && calisan !== null;
    if (calisma === null || (calisma === 'calisiyor' && !sureneKatilir)) throw cakisma(DEVRAL_DURUMU);
  }
  if (acik === null || (acik.istasyonId !== istasyonId && acik.istasyonId !== yetkiIstasyonId)) throw cakisma(DEVRAL_DEGISTI);
  const adimId = adim?.id ?? null;
  if (acik.emirId === id && (acik.isEmriId === null || adimId === null || acik.isEmriId === adimId)) throw cakisma(MAKINEDE_AYNI_IS);
  const smartesIsi = await smartesCalismasi(db, acik.isEmriId);
  const oteki = acik.emirId === id ? emir : await kilitliEmir(db, acik.emirId, smartesIsi === null);
  const an = await komutAni(db, id);
  if (smartesIsi !== null) {
    await smartesTezgahiniBirak(db, kisiId, { emirId: oteki.id, isEmriId: smartesIsi.id, an, ...(acik.makineId === null ? {} : { makineId: acik.makineId }) });
  } else await sorgular.kullanimKapat(db, acik.id, kisiId, an);
  const otekiAcik = smartesIsi === null ? await sorgular.emrinAcikKullanimSayisi(db, oteki.id, acik.isEmriId) : null;
  // Bölünmüş işin öteki payı başka makinede sürüyorsa yalnız bu makineyi çalıştıranın çalışması kapanır.
  if (otekiAcik !== null && otekiAcik > 0 && acik.isEmriId !== null) await paydanCik(db, oteki.id, acik.isEmriId, acik.kisiId, 'duraklat', an);
  if (otekiAcik === 0) {
    const otekiCalisma = acik.isEmriId === null
      ? calismaDurumu(((await sorgular.sonOlaylariGetir(db, [oteki.id]))[0] ?? null)?.olay ?? null)
      : calismaDurumu((await sorgular.adimSonOlayi(db, oteki.id, acik.isEmriId))?.olay ?? null);
    if (oteki.durum === 'basladi' && otekiCalisma === 'calisiyor') {
      // 4649 a: devredilen iş nedenli durur ("Başka cihaza devredildi"); neden yoksa ya da pasifse eski nedensiz duraklatma (Risk 3).
      const devir = (await durusNedenleriniListele(db, { yalnizAktif: true })).find((n) => n.kod === CIHAZ_DEVRI_KODU) ?? null;
      await sorgular.olayEkle(db, oteki.id, kisiId, oteki.istasyonId ?? istasyonId, devir === null ? 'duraklat' : 'durdur', devir?.id ?? null, an, acik.isEmriId);
      await sorgular.emrinKatilimlariniKapat(db, oteki.id, an, acik.isEmriId);
    }
  }
  const makineler = acik.makineId === null ? [] : [acik.makineId];
  if (sureneKatilir && isEmriId !== undefined && acik.makineId !== null) return payBaslat(db, kisiId, id, isEmriId, acik.makineId, kuralGecisi, 'devral');
  return baslatilacak
    ? emirBaslat(db, kisiId, id, makineler, isEmriId, kart, kuralGecisi, 'devral')
    : emirDevam(db, kisiId, id, makineler, isEmriId, kuralGecisi, 'devral');
}

// 5438: bölünmüş adımın payları, adımın açık makineleri ve onları çalıştıranlar. Salt okuma: kilit almaz, yetki denetlemez.
export interface PayMakinesi { makineId: number; kisiId: number; kisi: string }
export async function payHalleri(db: Db, isEmriId: number): Promise<{ paylar: PlanPayi[]; acik: PayMakinesi[] }> {
  const acik = await sorgular.adiminAcikMakineleri(db, isEmriId);
  const adlar = acik.length === 0 ? new Map<number, string>() : (await adlariAl(db)).kisi;
  return { paylar: await adiminPaylari(db, isEmriId), acik: acik.map((k) => ({ ...k, kisi: adlar.get(k.kisiId) ?? `#${k.kisiId}` })) };
}

// 5438: adım öteki payla sürerken pay kendi makinesinde başlar. Adımın olayı ve durumu değişmez; makinede kullanım, kişide katılım açılır.
// Denetimler başlatma ve devamınkidir (kapsam, yetkinlik, atama, ayrım, SmartES, makine dolu).
export async function payBaslat(
  db: Db, kisiId: number, id: number, isEmriId: number, makineId: number, kuralGecisi?: KuralGecisi, gecisEylemi: KuralGecisiEylemi = 'devam',
): Promise<{ emir: Emir }> {
  const gecis = new KuralGecisiDenetimi(kuralGecisi, gecisEylemi);
  const secim = [makineId];
  const { emir, adim, istasyonId, yetkiIstasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId, secim, false, true, gecisEylemi, gecis);
  const ihlal = katilmaIhlali(emir.durum, calisma, false);
  if (ihlal !== null) throw cakisma(ihlal);
  await kararBeklerkenDenetle(db, id, isEmriId, 'baslat');
  await bekletmeyiDenetle(db, id, gecis);
  const son = await sorgular.sonKatilim(db, id, kisiId, isEmriId);
  if (son === null) {
    const iz: AlismaIzi = { uretimEmriId: id, isEmriId, kisiId, eylem: gecisEylemi, gecis };
    const muaf = await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, iz);
    const makineIhlali = makineYetkinlikIhlali(kisiId, secim, await makineYetkinlikleri(db), muaf);
    if (makineIhlali !== null) await kuralEtkisiyleGec(db, 'makine-yetkinligi-yok', makineIhlali, yetkiYok(makineIhlali), { ...iz, makineIdleri: secim });
  }
  const atama = await adiminAtamasi(db, isEmriId);
  await atamayiDenetle(db, gecis, atama, kisiId, secim);
  await payAtamasiniDenetle(db, gecis, isEmriId, secim);
  await emirMakinesiniDenetle(db, gecis, adim, atama, secim);
  await secimiDenetle(db, yetkiIstasyonId, secim);
  await ayrimiDenetle(db, gecis, id, secim, atananMakine(atama, adim));
  const yer: Yer = { istasyonId, makineler: secim };
  await yeriDenetle(db, id, yer, isEmriId);
  await gecis.sonlandir(db, { uretimEmriId: id, isEmriId, kisiId });
  const an = await komutAni(db, id);
  await calismaSahibiOl(db, emir, adim, kisiId);
  await yeriTut(db, id, isEmriId, yer, kisiId, an);
  if (son === null || son.cikis !== null) await sorgular.katilimAc(db, id, isEmriId, kisiId, istasyonId, an);
  return emirdenCevap(db, id);
}

// Kişinin adımda açık kullanımı (makinesiz olan dahil) kalmadıysa çalışması da kapanır; öteki payı da çalıştıran kişi çalışmaya devam eder.
async function paydanCik(db: Db, id: number, isEmriId: number, kisiId: number, kapanis: 'duraklat' | 'ayril', an: string): Promise<void> {
  if ((await sorgular.adiminAcikKullanimlari(db, isEmriId)).some((k) => k.kisiId === kisiId)) return;
  const son = await sorgular.sonKatilim(db, id, kisiId, isEmriId);
  if (son !== null && son.cikis === null) await sorgular.katilimKapat(db, son.id, kapanis, an);
}

// 5438: adım öteki payla sürerken pay durur ya da biter: yalnız payın makinesi (kişiye verilen payda yalnız kişinin çalışması) kapanır.
export async function payBirak(
  db: Db, kisiId: number, id: number, isEmriId: number, makineId: number | null, kapanis: 'duraklat' | 'ayril', kisiKalir = false, durus: { nedenId: number; payKisiId: number | null } | null = null,
): Promise<{ emir: Emir }> {
  const { istasyonId } = await komutBaglami(db, kisiId, id, isEmriId, makineId === null ? undefined : [makineId], false, true);
  const an = await komutAni(db, id);
  const acik = (await sorgular.adiminAcikKullanimlari(db, isEmriId)).filter((k) => k.makineId === makineId && (makineId !== null || k.kisiId === kisiId));
  for (const k of acik) await sorgular.kullanimKapat(db, k.id, kisiId, an);
  if (durus !== null) {
    await payDuruslariniAc(db, { emirId: id, isEmriId, istasyonId, durusNedeniId: durus.nedenId, an, olayId: null }, [{ makineId, kisiId: makineId === null ? durus.payKisiId ?? kisiId : kisiId }]);
  }
  if (!kisiKalir) await paydanCik(db, id, isEmriId, kisiId, kapanis, an);
  return emirdenCevap(db, id);
}

// 5438: başkasının çalıştırdığı pay devralınır: yalnız payın makinesi ve onu çalıştıranın çalışması geçer, öteki paylar değişmez. Denetim
// calismaDevral'ınkidir.
export async function payCalismasiDevral(db: Db, kisiId: number, id: number, isEmriId: number, makineId: number): Promise<KatilimCevabi> {
  const { emir, istasyonId, yetkiIstasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId, [makineId], false, true, 'devral');
  const ihlal = katilmaIhlali(emir.durum, calisma, false);
  if (ihlal !== null) throw cakisma(ihlal);
  await kararBeklerkenDenetle(db, id, isEmriId, 'baslat');
  const eski = (await sorgular.adiminAcikMakineleri(db, isEmriId)).find((k) => k.makineId === makineId);
  if (eski === undefined || eski.kisiId === kisiId) throw cakisma(DEVRALINACAK_CALISMA_YOK);
  const son = await sorgular.sonKatilim(db, id, kisiId, isEmriId);
  if (son === null || (son.cikis !== null && son.kapanis !== 'duraklat')) {
    if (!(await istasyonEkibinde(db, yetkiIstasyonId, kisiId))) throw yetkiYok(EKIP_DISI);
    await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, { uretimEmriId: id, isEmriId, kisiId, eylem: 'devral' });
  }
  const an = await komutAni(db, id);
  for (const k of (await sorgular.acikKullanimlar(db, 0, [makineId], true)).filter((x) => x.emirId === id && x.isEmriId === isEmriId)) await sorgular.kullanimKapat(db, k.id, kisiId, an);
  await paydanCik(db, id, isEmriId, eski.kisiId, 'duraklat', an);
  await yeriTut(db, id, isEmriId, { istasyonId, makineler: [makineId] }, kisiId, an);
  if (son === null || son.cikis !== null) await sorgular.katilimAc(db, id, isEmriId, kisiId, istasyonId, an);
  return katilimlariCevir(db, id);
}

// ARK-5 b: makineli istasyonda aynı iş başkasının açık çalışmasıyla sürerken kişi işi devralır. İş durmaz, adım ve sayaçlar aynen
// kalır; ötekilerin çalışması duraklatılmış olarak kapanır (sonra kendi çalışmasına dönebilir), makine kullanımı ve çalışma kişiye geçer.
// Denetim katılımla aynıdır (kapsam ve istasyon ekibi); bu işte duraklattığı çalışması olan kişi ekip denetimine girmez (katılımdaki dönüş gibi).
const DEVRALINACAK_CALISMA_YOK = 'Bu işte devralınacak başka bir çalışma yok.';
export async function calismaDevral(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<KatilimCevabi> {
  const { emir, adim, istasyonId, yetkiIstasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId, undefined, false, false, 'devral');
  const acik = (await sorgular.katilimlarGetir(db, id)).filter((k) => k.cikis === null && (adim === null || k.isEmriId === adim.id));
  const ihlal = katilmaIhlali(emir.durum, calisma, acik.some((k) => k.kisiId === kisiId));
  if (ihlal !== null) throw cakisma(ihlal);
  await kararBeklerkenDenetle(db, id, adim?.id ?? null, 'baslat');
  const otekiler = acik.filter((k) => k.kisiId !== kisiId);
  if (otekiler.length === 0) throw cakisma(DEVRALINACAK_CALISMA_YOK);
  const donus = (await sorgular.sonKatilim(db, id, kisiId, adim?.id ?? null))?.kapanis === 'duraklat';
  if (!donus && !(await istasyonEkibinde(db, yetkiIstasyonId, kisiId))) throw yetkiYok(EKIP_DISI);
  if (!donus) await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, { uretimEmriId: id, isEmriId: adim?.id ?? null, kisiId, eylem: 'devral' });
  const an = await komutAni(db, id);
  for (const k of otekiler) await sorgular.katilimKapat(db, k.id, 'duraklat', an);
  const adimId = adim?.id ?? null;
  if ((await sorgular.emrinAcikKullanimSayisi(db, id, adimId)) > 0) {
    await sorgular.emrinKullanimlariniKapat(db, id, kisiId, an, adimId);
    await yeriTut(db, id, adimId, { istasyonId, makineler: await sorgular.sonKapananMakineler(db, id, adimId) }, kisiId, an);
  }
  await sorgular.katilimAc(db, id, adimId, kisiId, istasyonId, an);
  return katilimlariCevir(db, id);
}

// Bölünmüş işte kişinin payı açık makinesinden bulunur; başlatmadan önce ve bitirdikten sonra açık makinesi yoktur. O anlarda adımın sahası
// ya da paylardan birinin makinesinin istasyonu kişiye izinliyse o istasyon geçerlidir.
async function talimatIstasyonu(db: Db, adim: KomutSatiri, kisiId: number, emrinIstasyonu: () => number): Promise<number> {
  // Kişiye atanan, başlamamış adımın istasyonu boştur; başlatmadaki gibi kişinin kendi istasyonu geçerlidir (1890 a).
  const kendi = baslatanIstasyonuGerekirMi(adim) ? kisininIstasyonu(await istasyonKisiAtamalari(db, { kisiId }), kisiId) : null;
  const istasyonId = adim.istasyonId ?? adim.sahaIstasyonId ?? kendi ?? emrinIstasyonu();
  const secilen = await komutYetkiIstasyonu(db, adim, istasyonId, kisiId);
  const paylar = await adiminPaylari(db, adim.id);
  if (paylar.length === 0 || (await sorgular.adiminAcikMakineleri(db, adim.id)).some((k) => k.kisiId === kisiId)) return secilen;
  const izinli = await kisininIzinliIsMerkezleri(db, kisiId);
  const adaylar = [secilen];
  for (const p of paylar) {
    const istasyon = p.makineId === null ? null : (await makineGetir(db, p.makineId))?.istasyonId ?? null;
    if (istasyon !== null && !adaylar.includes(istasyon)) adaylar.push(istasyon);
  }
  for (const aday of adaylar) {
    const istasyon = await istasyonGetir(db, aday);
    if (istasyon !== null && isMerkeziIzinliMi(izinli, istasyon.isMerkeziId)) return aday;
  }
  return secilen;
}

// Talimat maddesi işaretinin ve atlama kaydının ortak girişi. İş emri verilirse kapsam ve izin o operasyondan okunur (makinesi başka
// istasyondaysa ya da iş bölünmüşse sayımla aynı istasyon); verilmezse emrin sıradaki operasyonundan.
async function talimatBaglami(
  db: Db, kisiId: number, emirId: number, isEmriId: number | undefined,
): Promise<{ hepsi: IsEmriSatiri[]; isEmriId: number | null; istasyonId: number; durum: EmirDurumu }> {
  const emir = await kilitliEmir(db, emirId, true, isEmriId ?? null);
  const { hepsi, adim } = isEmriId === undefined ? { hepsi: [], adim: null } : await komutAdimi(db, emir, isEmriId);
  const istasyonId = adim === null ? istasyonu(emir) : await talimatIstasyonu(db, adim, kisiId, () => istasyonu(emir));
  await kapsaminda(db, kisiId, istasyonId, { emirId: emir.id });
  return { hepsi, isEmriId: adim?.id ?? null, istasyonId, durum: adim === null ? emir.durum : talimatDurumu(emir.durum, adim.durum) };
}

// İş emri verilen istekte madde başka operasyonunsa ret nedeni; değilse null.
function yabanciMadde(hepsi: readonly IsEmriSatiri[], isEmriId: number | null, maddeler: readonly { isEmriId: number | null }[]): string | null {
  if (isEmriId === null) return null;
  const yabanci = maddeler.find((m) => m.isEmriId !== null && m.isEmriId !== isEmriId);
  const op = yabanci === undefined ? undefined : hepsi.find((i) => i.id === yabanci.isEmriId);
  return op === undefined ? null : baskaOperasyonunMaddesi(op);
}

// Sıra zorunlu değildir, işaret geri alınabilir, adımlar bitirmeyi engellemez. Aynı duruma yeniden ayarlama olay yazmaz.
// Kanıt yalnız tamamlamayla yazılır; zaten tamam olan adıma gelen kanıt yazılmaz (yeniden ölçmek için önce geri alınır).
export async function adimTamamla(
  db: Db, kisiId: number, emirId: number, adimId: number, tamam: boolean, kanit?: AdimKanitiGirdisi, isEmriId?: number,
): Promise<AdimCevabi> {
  const b = await talimatBaglami(db, kisiId, emirId, isEmriId);
  if (!(await sorgular.adimEmirdeVarMi(db, emirId, adimId, b.isEmriId))) {
    const madde = await sorgular.maddeninIsEmri(db, emirId, adimId);
    const yabanci = madde === null ? null : yabanciMadde(b.hepsi, b.isEmriId, [madde]);
    throw yabanci === null ? bulunamadi(ADIM_YOK) : cakisma(yabanci);
  }
  const suAn = (await sorgular.adimlariGetir(db, emirId, b.isEmriId)).find((a) => a.id === adimId);
  const asama = suAn?.asama ?? 'uretim';
  const ayarVar = b.durum === 'planli' && asama === 'hazirlik' ? await sorgular.ayarVarMi(db, emirId, suAn?.isEmriId ?? null) : false;
  const ihlal = adimIhlali(b.durum, asama, ayarVar);
  if (ihlal !== null) throw cakisma(ihlal);
  if (suAn !== undefined && adimDegisiyorMu(suAn.tamam, tamam)) {
    const olayId = await sorgular.adimOlayiEkle(db, adimId, kisiId, tamam ? 'tamamla' : 'geri-al', await sorgular.anAl(db));
    if (tamam && kanit !== undefined) {
      await sorgular.adimKanitiEkle(db, olayId, { olcum: kanit.olcum ?? null, secim: kanit.secim ?? null, foto: kanit.foto ?? null });
    }
  }
  // Sıradaki operasyon istasyonsuzsa (fason) emrin istasyonu boştur; cevap işaretin istasyonuyla döner, yoksa işaret geri alınırdı.
  return { emir: (await emirdenCevap(db, emirId, b.istasyonId)).emir, adimlar: await adimlariCevir(db, emirId, b.isEmriId) };
}

// 3338-4 a: zorunlu talimat eksikken "Yine de başlat / bitir" kaydı. Başlatma ya da bitirme ayrı komuttur; bu yalnız defter satırıdır.
export async function talimatAtlamaYaz(
  db: Db, kisiId: number, emirId: number, eylem: 'baslat' | 'bitir', adimIdler: readonly number[], isEmriId?: number,
): Promise<{ kayitId: number }> {
  const b = await talimatBaglami(db, kisiId, emirId, isEmriId);
  const istenen = [...new Set(adimIdler)];
  const adimlar = await sorgular.atlananAdimlar(db, emirId, istenen);
  if (adimlar.length !== istenen.length) throw bulunamadi(ADIM_YOK);
  const ihlal = yabanciMadde(b.hepsi, b.isEmriId, adimlar) ?? atlamaIhlali(adimlar);
  if (ihlal !== null) throw cakisma(ihlal);
  const kayitId = await sorgular.talimatAtlamaEkle(db, adimlar[0]!.isEmriId!, kisiId, eylem, adimlar.map((a) => a.ad));
  return { kayitId };
}

// 3968 a: terminalde "Okudum, anladım". İş emri emrin iş emirlerinden olmalı; kişi iş emrinin istasyonunun kapsamında olmalı.
export async function talimatOkunduKomutu(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number): Promise<TalimatOkunduCevabi> {
  const ie = (await sorgular.isEmirleriGetir(db, [emirId])).find((x) => x.id === isEmriId);
  if (ie === undefined) throw bulunamadi(IS_EMRI_YOK);
  // Okuma iş emri başına sayılır: istasyonsuz iş emrinde kapsam emrin istasyonundan denetlenir, o da yoksa komşu komutlar gibi reddedilir.
  await kapsaminda(db, kullanici.id, ie.istasyonId ?? istasyonu(await kilitliEmir(db, emirId, true, isEmriId)), { emirId });
  return talimatOkunduYaz(db, kullanici, isEmriId);
}

// 3983: terminalin şartname kartı; talimat onayıyla aynı kapsam (iş emri bu emirde, istasyonu kişinin iş merkezinde).
export async function terminalSartnameleri(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number): Promise<TerminalSartnameleriCevabi> {
  const ie = (await sorgular.isEmirleriGetir(db, [emirId])).find((x) => x.id === isEmriId);
  if (ie === undefined) throw bulunamadi(IS_EMRI_YOK);
  // Okuma yolu kilitlemez: istasyonsuz iş emrinde kapsam emrin istasyonundan denetlenir, o da yoksa okuma komutlar gibi reddedilir.
  const istasyonId = ie.istasyonId ?? (await sorgular.emirBul(db, emirId))?.istasyonId ?? null;
  if (istasyonId === null) throw cakisma(ISTASYONSUZ_ADIM);
  await kapsaminda(db, kullanici.id, istasyonId, { emirId });
  return { isEmriId, sartnameler: await isEmriTerminalSartnameleri(db, isEmriId) };
}

// 2098-9 a: "sonraki sefere not". Not ürün + OP + adım sırasına yazılır; aynı adımda sonraki emirde "geçen sefer" olarak okunur.
export async function adimNotuYaz(db: Db, kisiId: number, emirId: number, adimId: number, metin: string): Promise<AdimCevabi> {
  const emir = await kilitliEmir(db, emirId, false);
  await kapsaminda(db, kisiId, istasyonu(emir), { emirId: emir.id });
  const adim = (await sorgular.adimlariGetir(db, emirId)).find((a) => a.id === adimId);
  if (adim === undefined) throw bulunamadi(ADIM_YOK);
  const anahtar = adim.isEmriId === null ? null : await sorgular.notAnahtari(db, adim.isEmriId);
  const ihlal = adimNotuIhlali(emir.durum, anahtar !== null);
  if (ihlal !== null || anahtar === null) throw cakisma(ihlal ?? NOT_ROTASIZ);
  await sorgular.adimNotuEkle(db, { ...anahtar, emirId, sira: adim.sira, kisiId, metin, an: await sorgular.anAl(db) });
  return { emir: (await emirdenCevap(db, emirId)).emir, adimlar: await adimlariCevir(db, emirId) };
}

export async function anaSayfaOzeti(db: Db, kisiId: number, listeyiOkur: boolean): Promise<OzetCevabi> {
  const s = await sorgular.ozetGetir(db, kisiId, await denemeIsaretliKimlikler(db, 'uretim_emri'));
  return {
    planlanacak: listeyiOkur ? s.planlanacak : null, acik: listeyiOkur ? s.acik : null, kuyrugum: s.kuyrugum, bugunSaglam: s.bugunSaglam,
    asamalar: listeyiOkur ? {
      planlanacak: s.planlanacak, planda: s.planda, uretimde: s.uretimde, duraklatilmis: s.duraklatilmis, kaliteBekleyen: null, buHaftaBiten: s.buHaftaBiten,
    } : null,
  };
}

export async function gunlukUretim(db: Db, gun: number): Promise<GunlukUretimCevabi> {
  return { gunler: await sorgular.gunlukUretimGetir(db, gun, await denemeIsaretliKimlikler(db, 'uretim_emri')) };
}

// Silinmiş neden olmaz (yabancı anahtar); pasif nedenler de ad için okunur.
export async function durusDagilimi(db: Db, gun: number): Promise<DurusDagilimiCevabi> {
  const satirlar = await sorgular.durusSureleriGetir(db, gun);
  const adlar = new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  return {
    nedenler: satirlar
      .map((r) => ({ neden: { id: r.nedenId, ad: adlar.get(r.nedenId) ?? `#${r.nedenId}` }, adet: r.adet, dakika: Number(r.dakika) }))
      .sort((a, b) => b.dakika - a.dakika),
  };
}

/* ---------------- aynı işe çok kişi katılımı (kart #1144) ---------------- */

async function katilimlariCevir(db: Db, emirId: number, uyari: string | null = null): Promise<KatilimCevabi> {
  const satirlar = await sorgular.katilimlarGetir(db, emirId);
  const adlar = (await adlariAl(db)).kisi;
  return { katilimlar: satirlar.map(({ kisiId, ...k }) => ({ ...k, kisi: adli(adlar, kisiId, 'Kişi') })), uyari };
}

export async function katilimlar(db: Db, emirId: number): Promise<KatilimCevabi> {
  if ((await sorgular.emirBul(db, emirId)) === null) throw bulunamadi(EMIR_YOK);
  return katilimlariCevir(db, emirId);
}

// İstasyonun (aktif) ekiplerinin bugünkü üyeleri katılır; işi başlatan ekip denetimine girmez (başlatma kuralı değişmedi).
async function istasyonEkibinde(db: Db, istasyonId: number, kisiId: number): Promise<boolean> {
  for (const ekip of (await ekipler(db)).filter((e) => e.istasyonId === istasyonId)) {
    if ((await ekipUyeleri(db, ekip.id)).some((u) => u.kisiId === kisiId)) return true;
  }
  return false;
}

// Kişi çalışan işe katılır ya da duraklattığı çalışmasına döner. Başka çalışan varsa uyarı döner, reddedilmez.
// Katılım adım başınadır (648 a): kişi aynı emrin iki adımında aynı anda olabilir, aynı adımda bir kez.
export async function katil(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<KatilimCevabi> {
  const { emir, adim, istasyonId, yetkiIstasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId, undefined, false, true, 'katil');
  const son = await sorgular.sonKatilim(db, id, kisiId, adim?.id ?? null);
  // Kendi duraklattığı çalışmasına dönen kişi zaten bu işteydi (işi başlatan ekip denetimine girmez): ekip yalnız yeni katılımda aranır.
  const donus = son !== null && son.kapanis === 'duraklat';
  // 1979 (2003 c): planda bu adımda payı olan kişi ekip dışından da katılır.
  if (!donus && !(await istasyonEkibinde(db, yetkiIstasyonId, kisiId)) && !payiVarMi(await adiminPaylari(db, adim?.id ?? null), { kisiId })) throw yetkiYok(EKIP_DISI);
  if (!donus) await istasyonYetkinliginiDenetle(db, kisiId, yetkiIstasyonId, { uretimEmriId: id, isEmriId: adim?.id ?? null, kisiId, eylem: 'katil' });
  const ihlal = katilmaIhlali(emir.durum, calisma, son !== null && son.cikis === null);
  if (ihlal !== null) throw cakisma(ihlal);
  await kararBeklerkenDenetle(db, id, adim?.id ?? null, 'baslat');
  try {
    const an = await komutAni(db, id);
    await sorgular.katilimAc(db, id, adim?.id ?? null, kisiId, istasyonId, an);
    if (adim !== null) await sorgular.payDuruslariniKapat(db, adim.id, { makineIdleri: [], kisiIdleri: [kisiId] }, an);
  } catch (hata) {
    const kisit = kisitIhlali(hata)?.iz.kisit;
    if (kisit === KATILIM_TEK_ACIK || kisit === KATILIM_TEK_ACIK_IS_EMIRSIZ) throw cakisma(KATILIM_ACIK);
    throw hata;
  }
  const adlar = (await adlariAl(db)).kisi;
  const digerleri = (await sorgular.katilimlarGetir(db, id))
    .filter((k) => k.cikis === null && k.kisiId !== kisiId && (adim === null || k.isEmriId === adim.id)).map((k) => adlar.get(k.kisiId) ?? `#${k.kisiId}`);
  return katilimlariCevir(db, id, katilimUyarisi([...new Set(digerleri)]));
}

// Kişi yalnız kendi açık çalışmasını duraklatır; işin kendisi ve öteki katılımcılar sürer.
export async function katilimDuraklat(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<KatilimCevabi> {
  const { adim } = await komutBaglami(db, kisiId, id, isEmriId, undefined, false, true);
  const son = await sorgular.sonKatilim(db, id, kisiId, adim?.id ?? null);
  if (son === null || son.cikis !== null) throw cakisma(KATILIM_YOK);
  await sorgular.katilimKapat(db, son.id, 'duraklat', await komutAni(db, id));
  return katilimlariCevir(db, id);
}

// Kişi işten ayrılır: açık çalışması kapanır, duraklattığı çalışması ayrılmış sayılır. İş öteki katılımcılarla sürer.
export async function katilimAyril(db: Db, kisiId: number, id: number, isEmriId?: number): Promise<KatilimCevabi> {
  const { adim } = await komutBaglami(db, kisiId, id, isEmriId, undefined, false, true);
  const son = await sorgular.sonKatilim(db, id, kisiId, adim?.id ?? null);
  if (son === null || son.kapanis === 'ayril' || son.kapanis === 'emir') throw cakisma(KATILIM_YOK);
  if (son.cikis === null) await sorgular.katilimKapat(db, son.id, 'ayril', await komutAni(db, id));
  else await sorgular.katilimAyrildi(db, son.id);
  return katilimlariCevir(db, id);
}

// 647 a: adımın sayım aşımı izi (kim, kaç, hangi adım, o anki önceki adım sağlamı). İş emri başka emrin ise bulunamadı sayılır.
export async function asimlar(db: Db, emirId: number, isEmriId: number): Promise<AsimlarCevabi> {
  const isEmri = await sorgular.isEmriBul(db, isEmriId);
  if (isEmri === null || isEmri.uretimEmriId !== emirId) throw bulunamadi(IS_EMRI_YOK);
  const adlar = (await adlariAl(db)).kisi;
  return { asimlar: (await sorgular.asimlarGetir(db, emirId, isEmriId)).map(({ kisiId, ...a }) => ({ ...a, kisi: adli(adlar, kisiId, 'Kişi') })) };
}

// Makine adı istasyonlar modülünden; pasif makine de adıyla gelir. Akış kısa olduğu için ayrı makine sayısı azdır.
export async function sonOlaylar(db: Db, sonra: string | null, sayi: number): Promise<SonOlaylarCevabi> {
  const satirlar = await sorgular.sonOlaylarGetir(db, sonra, sayi);
  if (satirlar.length === 0) return { olaylar: [] };
  const adlar = await adlariAl(db);
  const makineIdleri = [...new Set(satirlar.flatMap((r) => (r.makineId === null ? [] : [r.makineId])))];
  const makineler = new Map<number, string>();
  for (const id of makineIdleri) {
    const m = await makineGetir(db, id);
    if (m !== null) makineler.set(m.id, m.ad);
  }
  const nedenler = satirlar.some((r) => r.durusNedeniId !== null)
    ? new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  return {
    olaylar: satirlar.map((r) => ({
      id: r.id,
      olay: r.olay,
      emir: { id: r.emirId, emirNo: r.emirNo, parcaNo: r.parcaNo },
      isEmri: r.isEmriId === null || r.opNo === null || r.isEmriAd === null ? null : { id: r.isEmriId, opNo: r.opNo, ad: r.isEmriAd },
      makine: r.makineId === null ? null : adli(makineler, r.makineId, 'Makine'),
      istasyon: adli(adlar.istasyon, r.istasyonId, 'İstasyon'),
      kisi: adli(adlar.kisi, r.kisiId, 'Kişi'),
      adet: r.adet,
      durusNedeni: r.durusNedeniId === null ? null : adli(nedenler, r.durusNedeniId, 'Duruş nedeni'),
      ...(kararOlayiMi(r.olay)
        ? { kararVeren: r.kararVerenId === null ? null : adli(adlar.kisi, r.kararVerenId, 'Kişi') }
        : {}),
      zaman: r.zaman,
    })),
  };
}

/* ---------------- plandaki paylar terminalde (1979, 2003 c) ---------------- */

// Adımın payları ve ilerlemesi: kişi payında kişinin, makine payında makinenin bu adımda saydığı (2009 b; göç öncesi makinesiz sayım
// makine payına yazılmaz). Bölünmemiş adımda boş.
export async function adimPaylari(db: Db, emirId: number, isEmriId: number): Promise<AdimPaylariCevabi> {
  const emir = await sorgular.emirBul(db, emirId);
  if (emir === null) throw bulunamadi(EMIR_YOK);
  if (!(await sorgular.isEmirleriGetir(db, [emirId])).some((i) => i.id === isEmriId)) throw bulunamadi(IS_EMRI_YOK);
  const paylar = await adiminPaylari(db, isEmriId);
  if (paylar.length === 0) return { paylar: [] };
  const saglam = new Map((await sorgular.kisiSaglamlariGetir(db, [isEmriId])).map((x) => [x.kisiId, x.saglam]));
  const makineSaglami = new Map((await sorgular.makineSaglamlariGetir(db, [isEmriId])).map((x) => [x.makineId, x.saglam]));
  const adlar = await adlariAl(db);
  const cevap: AdimPaylariCevabi['paylar'] = [];
  for (const p of payIlerlemesi(paylar, saglam, makineSaglami)) {
    const makine = p.makineId === null ? null : { id: p.makineId, ad: (await makineGetir(db, p.makineId))?.ad ?? `#${String(p.makineId)}` };
    cevap.push({ no: p.no, adet: p.adet, sayilan: p.sayilan, fazla: p.fazla, makine, kisi: p.kisiId === null ? null : adli(adlar.kisi, p.kisiId, 'Kişi') });
  }
  return { paylar: cevap };
}

// 5339: adımların pay başına hatalısı (payHatalilariBul). Planda payı kalmamış adımda hepsi sahipsizdir; adım sayısı sorgu sayısını artırmaz.
export async function payHatalilari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdimPayHatalilari>> {
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return new Map();
  const adimPaylar = await adimlarinPaylari(db, idler), lotlar = await kontrolLotlari(db, idler);
  const kayitlar = grupla(await sorgular.adimHatalilari(db, idler), (x) => x.isEmriId);
  const hedefler = await adimHedefleri(db, [...kayitlar.values()].map((l) => l[0]!.emirId), (i) => kayitlar.has(i.id));
  return new Map(idler.map((id) => [id, lotHatalilari(lotlar.get(id)) ?? payHatalilariBul(adimPaylar.get(id) ?? [], kayitlar.get(id) ?? [], hedefler.get(id) ?? 0)]));
}

// 4823: bölünmüş adımın payından ayrılmış ve plandaki payın hâlâ taşıdığı hatalı adet.
export const payinKolaAyrilani = async (db: Db, isEmriId: number, payNo: number): Promise<number> =>
  (await payHatalilari(db, [isEmriId])).get(isEmriId)?.paylar.find((p) => p.no === payNo)?.payda ?? 0;

// 3749: plan, çalışan bölünmüş adımın pay ilerlemesini buradan okur (kablolama.ts); sayı terminalin pay penceresindekiyle aynıdır (adimPaylari).
// Bölünmemiş adım ve sahibi belirsiz pay (makinesi de kişisi de yok) gelmez. Yetki denetlemez; çağıran korur.
export async function payIlerlemeleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { makineId: number | null; kisiId: number | null; sayilan: number }[]>> {
  const sonuc = new Map<number, { makineId: number | null; kisiId: number | null; sayilan: number }[]>();
  const tekil = [...new Set(isEmriIdleri)];
  const adimPaylar = await adimlarinPaylari(db, tekil);
  const bolunmus = tekil.filter((id) => (adimPaylar.get(id)?.length ?? 0) > 0);
  if (bolunmus.length === 0) return sonuc;
  const kisiSaglamlari = grupla(await sorgular.kisiSaglamlariGetir(db, bolunmus), (x) => x.isEmriId);
  const makineSaglamlari = grupla(await sorgular.makineSaglamlariGetir(db, bolunmus), (x) => x.isEmriId);
  for (const isEmriId of bolunmus) {
    const paylar = adimPaylar.get(isEmriId)!;
    const saglam = new Map((kisiSaglamlari.get(isEmriId) ?? []).map((x) => [x.kisiId, x.saglam]));
    const makineSaglami = new Map((makineSaglamlari.get(isEmriId) ?? []).map((x) => [x.makineId, x.saglam]));
    // 3784: atanmış pay, sayımı atanandan alır; plan kendi payını tanısın diye planın kaynağıyla döner.
    sonuc.set(isEmriId, payIlerlemesi(paylar, saglam, makineSaglami).flatMap((p) => (p.sayilan === null ? []
      : [{ makineId: p.plan ? p.plan.makineId : p.makineId, kisiId: p.plan ? p.plan.kisiId : p.kisiId, sayilan: p.sayilan }])));
  }
  return sonuc;
}

// Çalışan adıma planda payı olan makine eklenir: iş durmaz, makinenin kullanımı açılır. Makine doluysa başlatmadaki gibi reddedilir (devral).
// 4027 a: eklenen makine komutun makinesidir: kapsam, seçim ve SmartES denetimi o makinede (payın makinesi başka istasyondaysa orada).
export async function makineEkle(db: Db, kisiId: number, id: number, isEmriId: number, makineId: number): Promise<{ emir: Emir }> {
  const { emir, adim, istasyonId, yetkiIstasyonId, calisma } = await komutBaglami(db, kisiId, id, isEmriId, [makineId], false, true);
  const ihlal = katilmaIhlali(emir.durum, calisma, false);
  if (ihlal !== null) throw cakisma(ihlal);
  await kararBeklerkenDenetle(db, id, isEmriId, 'baslat');
  if (!payiVarMi(await adiminPaylari(db, adim!.id), { makineId })) throw cakisma(PAYI_YOK_MAKINE);
  if ((await sorgular.acikKullanimlar(db, istasyonId, [makineId])).some((k) => k.emirId === id && k.isEmriId === adim!.id)) throw cakisma(MAKINE_ZATEN_ADIMDA);
  await secimiDenetle(db, yetkiIstasyonId, [makineId]);
  const yer: Yer = { istasyonId, makineler: [makineId] };
  await yeriDenetle(db, id, yer, adim!.id);
  await yeriTut(db, id, adim!.id, yer, kisiId, await komutAni(db, id));
  return emirdenCevap(db, id);
}

// 2769 (AR-EK-8): sıra dışı başlamış adımların öncülü bugün nerede. gelen: öncülün sayılan sağlamından bu adıma düşen (çarpanlı), girdi: bu
// adımın sağlamı + hurdası. Kaydı olmayan adım listede yoktur; adımı ya da öncülü silinmiş kayıt atlanır.
export interface GeridekiOncul {
  uretimEmriId: number; isEmriId: number; onculIsEmriId: number; onculOpNo: number; tur: OnculTuru; devirAdedi: number | null;
  onculBitti: boolean; gelen: number; girdi: number; kayit: string;
}
export async function geridekiOnculler(db: Db, isEmriIdleri: readonly number[]): Promise<GeridekiOncul[]> {
  const kayitlar = await siraDisiBaslatmalarGetir(db, isEmriIdleri);
  if (kayitlar.length === 0) return [];
  const hepsi = await sorgular.isEmirleriGetir(db, [...new Set(kayitlar.map((k) => k.uretimEmriId))]);
  const adimById = new Map(hepsi.map((i) => [i.id, i]));
  const sayac = new Map((await sorgular.adimSayaclariGetir(db, [...new Set(kayitlar.flatMap((k) => [k.isEmriId, k.onculIsEmriId]))])).map((x) => [x.isEmriId, x]));
  return kayitlar.flatMap((k) => {
    const adim = adimById.get(k.isEmriId);
    const oncul = adimById.get(k.onculIsEmriId);
    if (adim === undefined || oncul === undefined) return [];
    const sayilan = oncul.durum === 'tamam' ? (oncul.saglamAdet ?? 0) : (sayac.get(oncul.id)?.saglam ?? 0);
    const s = sayac.get(adim.id);
    return [{
      uretimEmriId: k.uretimEmriId, isEmriId: k.isEmriId, onculIsEmriId: k.onculIsEmriId, onculOpNo: oncul.opNo, tur: k.onculTuru, devirAdedi: k.devirAdedi,
      onculBitti: oncul.durum === 'tamam', gelen: onculdenGelen(sayilan, oncul, adim), girdi: (s?.saglam ?? 0) + (s?.hurda ?? 0), kayit: k.zaman,
    }];
  });
}
