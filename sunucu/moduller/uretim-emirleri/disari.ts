import type { Db } from '#cekirdek/db.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type {
  AsimlarCevabi,
  Emir,
  EmirDurumu,
  KaliteKarari,
  KartEmri,
  KatilimCevabi,
  RefakatKartiCevabi,
  SayimKaydi,
  SureOzetiCevabi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ACIK_EMIR_DURUMLARI, type KuralGecisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { baslamaGunluMu } from './elle-hareket-kurallar.ts';
import {
  SAYIM_DUZELTME_ISLEMI,
  adimlardanGorunum,
  hazirligiKapatanEmir,
  kontrolAdimiMi,
  ustKaydinOzeti,
} from './kurallar.ts';
import { mirasOnculleri, stokZinciri, type StokZinciriAdimi } from './stok-zinciri-kurallar.ts';
import type { BaslatmaKarti } from './baslatma-denetimi.ts';
import { hataliKaydet } from './hatali-parca.ts';
import type { HataliCevabi, HataliKaydi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import * as isEmri from './is-emri-servis.ts';
import * as servis from './servis.ts';
import { emirBeklemeleri } from './karar-bekleyen.ts';
import {
  elleDurdurmaNedeni as elleDurdurma,
  elleOnaylar,
  hazirlikCozucusuKaydet,
} from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { kapanisCozucusuKaydet } from './kapanis.ts';
import type { KapanisCozucusu } from './kapanis.ts';
// 3596: adım ve emir bitince Bildirim Merkezi'ne giden dinleyiciler kendini kaydeder (kapanış açılışı gibi).
import './is-olayi-bildirimi.ts';
export { birlesmeyleSonuclandi, iptalleSonuclandi } from './is-olayi-bildirimi.ts';
import {
  type CalisilanMakine,
  calisilanMakineleriGetir,
  elleSayimVar as elleSayimVarOku,
  emreBagliTakvimSatirlari as emreBagliTakvimSatirlariOku,
  emrinSonAni as emrinSonAniOku,
} from './sorgular.ts';
import { dalBasiDurumuGetir } from './sorgular/tezgah-terminali/sorgular.ts';
import {
  type HedefAdimiSatiri,
  type IstasyonAcikIsi,
  acikDuruslar as acikDuruslarGetir,
  adimGirdileriGetir,
  adimUretimSatiriGetir,
  akisEmriGetir,
  akisFasonGetir,
  akisIsEmirleriGetir,
  akisKullanimlariGetir,
  akisOlaylariGetir,
  akisSayimlariGetir,
  aralikAdetleriGetir,
  birlesmisKollar,
  bitenEmirler as bitenEmirlerGetir,
  bitenIsEmirleriGetir,
  calismayaGecisAnlari as gecisAnlariGetir,
  durusSureleriGetir,
  emirBul,
  emirDurumlariGetir,
  emirleriGetir,
  gunluBaslamalariGetir,
  hazirlikDuruslariGetir,
  gunlukAralikAdetleriGetir,
  hedefAdimlariGetir,
  hurdaNedeniAdetleriGetir,
  ihtiyaciBitenEmirleriGetir,
  gizliAdimlar,
  emirleriUstleriyleKilitle,
  isEmirleriGetir,
  isEmriBul,
  isEmriMakineAdetleriGetir,
  isEmriMakineleriGetir,
  isEmriPlanBilgileriGetir,
  isEmriZamanlariGetir,
  istasyonDurusSureleri as istasyonDuruslariGetir,
  istasyonSayimAnlariGetir,
  istasyonlarinAcikIsleriGetir,
  katildigiEmirler,
  katilimSureleriGetir,
  kisininAcikIsleriGetir,
  kisininAcikIstasyonu,
  kisininGunlukIsEmirleriGetir,
  kisininHurdalariGetir,
  kisininIsEmirleriGetir,
  makineAralariniGetir,
  makineIsAraliklariGetir,
  makineIsDurumlariGetir,
  makineKullanimAraliklariGetir,
  makineSayimAnlariGetir,
  makineSureleriGetir,
  makinelerdekiIslerGetir,
  malzemelerinAcikEmirleriGetir,
  malzemeninSonEmirleriGetir,
  plansizDurusAraliklari as plansizDurusAraliklariGetir,
  satirlarinEmirTakvimleriGetir,
  siparisSatiriEmirleriGetir,
  sonGirisleriGetir,
  standartSureleriGetir,
  tasinanGirdiGetir,
  ustEmirlerBul,
  ustKayitAtalariGetir,
  ustKayitlarinPartileri,
  yeniBitenEmirleriGetir,
  zincirAdimlariGetir,
} from './sorgular.ts';
import type {
  AcikDurusSatiri,
  AkisEmirSatiri,
  AkisFasonSatiri,
  AkisIsEmriSatiri,
  AkisKullanimSatiri,
  AkisOlaySatiri,
  AkisSayimSatiri,
  BitenIsEmriSatiri,
  EmirSatiri,
  EtkilenenEmirSatiri,
  HazirlikDurusuSatiri,
  IsEmriZamanSatiri,
  IstasyonSayimAniSatiri,
  KisiAcikIsSatiri,
  KisiIsEmriSatiri,
  MakineAraSatiri,
  MakineDurusSatiri,
  MakinedekiIsSatiri,
  SayimKirilimi,
} from './sorgular.ts';
import { hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { emirAramaKaynagi } from './arama/kaynak.ts';
export { gorunenEmirler } from './arama/kaynak.ts';

export type {
  Emir,
  Katilim,
  KatilimCevabi,
  MakineDoluAyrintisi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Planlı ve başlamış emirler: bitmemiş, iptal edilmemiş iş.
export async function acikEmirler(db: Db): Promise<Emir[]> {
  const emirler: Emir[] = [];
  // Transaction tek bağlantıdır: sorgular sırayla koşar.
  for (const durum of ACIK_EMIR_DURUMLARI) emirler.push(...(await servis.emirleriListele(db, durum)).emirler);
  return emirler;
}
// 4471 D3: Uyarır'la son adımı biten emrin ilk parça kararı bitmiş emirde verilir; Kalite Merkezi bekleyen listesi bunları da alır.
export const kararBekleyenBitmisEmirler = (db: Db): Promise<Emir[]> => servis.kararBekleyenBitmisEmirler(db);

// Satın alma talebinin bağlanabileceği emirler (3579): açık her emir, istasyonsuz olan da. Sıradaki adımı fason ya da kaynaksız emrin
// istasyonu boştur; talep tam da böyle emirler için açılır, sunucu bağı yalnız duruma göre denetler.
export async function talepEmirSecenekleri(db: Db): Promise<{ id: number; emirNo: string; parcaNo: string; parcaAd: string }[]> {
  const l: { id: number; emirNo: string; parcaNo: string; parcaAd: string }[] = [];
  for (const durum of ACIK_EMIR_DURUMLARI) {
    // 4282: üst kayda talep bağlanmaz; ayrılan malzemesi partilere geçmiştir.
    for (const e of await emirleriGetir(db, durum, false)) if (!e.ustKayit) l.push({ id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd });
  }
  return l;
}

// 4638, 5075: depo işleri ve malzeme ihtiyacı istasyonsuz açık emri de (sıradaki adımı fason ya da kaynaksız) görür; Emir biçimi istasyon ister,
// bu yüzden yalnız kimlik alanları döner. Üst kayıt gelmez. `id` verilirse yalnız o emir (açık değilse boş).
export interface AcikEmirKimligi { id: number; emirNo: string; malzemeNo: number | null; acilma: string; baslama: string | null }
export async function acikEmirKimlikleri(db: Db, id?: number): Promise<AcikEmirKimligi[]> {
  const satirlar: EmirSatiri[] = [];
  if (id !== undefined) {
    const e = await emirBul(db, id);
    if (e !== null && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum)) satirlar.push(e);
  } else for (const durum of ACIK_EMIR_DURUMLARI) satirlar.push(...await emirleriGetir(db, durum, false));
  return satirlar.filter((e) => !e.ustKayit).map(kimligi);
}
const kimligi = (e: EmirSatiri): AcikEmirKimligi => ({ id: e.id, emirNo: e.emirNo, malzemeNo: e.malzemeNo, acilma: e.acilma, baslama: e.baslama });
// 5666: siparişten açılacak emre serbest kalan stok hesabı (Stok). Yetki denetlemez.
export { malzemeyiIsteyenEmirler } from './sorgular.ts';
// 5138: partilere dağıtılmış ana iş ayrı gelir. Malzemesini kendisi çektiği için karşılanmamış kısmı yalnız onda görünür.
export async function acikEmirlerVeUstler(db: Db): Promise<{ emirler: AcikEmirKimligi[]; ustler: AcikEmirKimligi[] }> {
  const satirlar: EmirSatiri[] = [];
  for (const durum of ACIK_EMIR_DURUMLARI) satirlar.push(...await emirleriGetir(db, durum, false));
  return { emirler: satirlar.filter((e) => !e.ustKayit).map(kimligi), ustler: satirlar.filter((e) => e.ustKayit).map(kimligi) };
}

// 4704: kart okutma ekranının emri ve adımları; yetki ve kapsam denetlemez (stok okutma okutanın kapsamıyla sınırlar).
export const kartEmri = (db: Db, id: number): Promise<KartEmri | null> => servis.kartEmri(db, id);

// Arkon tek paket okuması: bir emri, bütün açık emirleri kurmadan, acikEmirler'deki biçimiyle verir; açık değilse null.
export const acikEmir = (db: Db, id: number): Promise<Emir | null> => servis.acikEmir(db, id);

// Komut uçlarının aradığı işlem. Uç katmanı işlemi yalnız kendi ucunda arar: başka modülün ucundan gelen çağrıda
// o ucun işlemi aranmıştır, bu değil. Dışa açık komut bu yüzden işlemi kendisi arar.
export const KOMUT_ISLEMI = 'terminal.uret' satisfies Islem;

function uretenKisi(kullanici: Kullanici): number {
  if (!islemVarMi(kullanici, KOMUT_ISLEMI)) throw yetkiYok();
  return kullanici.id;
}

// Üst modülün kendi transaction'ında çağırdığı komutlar (ADR 0006): çağıranın db'sini alır; işlemi, kişinin veri
// kapsamını ve durum kuralını kendisi denetler, emri kendisi kilitler; ret UygulamaHatasi olarak çıkar. Başlatmadaki
// ve devamdaki yarış reddi kısıt ihlalinden doğar ve transaction'ı iptal eder: reddi kaydedip süren çağıran komutu
// kayıt noktasında koşar.
// an (isteğe bağlı, denetim #25): çevrimdışı kuyruktan gelen kaydın kendi anı; emrin son olayından önce ya da ileride olamaz (DOGRULAMA).
// Verilmezse an sunucu saatidir.
// Aynı transaction'da art arda komut koşan çağıran (Arkon kayıt ekleme) komutlarını bunun içinde çağırır: kişi kapsamı ve ad
// tabloları kapsam boyunca bir kez okunur. Çağıran kapsam içinde kişi, rol, iş merkezi ataması ya da istasyon yazmaz.
export const komutOnbellegiyle = <T>(db: Db, is: () => Promise<T>): Promise<T> => servis.komutOnbellegiyle(db, is);
// Kapsam açıkken anahtarın okuması istek içinde bir kez yapılır; kapsam dışında her çağrı tazedir. Yalnız toplu kaydın değiştirmediği bilgi okunur.
export const komutOnbelleginde = <T>(db: Db, anahtar: string, oku: () => Promise<T>): Promise<T> => servis.onbellekte(db, anahtar, oku);
// isEmriId (isteğe bağlı, paralel adım 639): komutun adımı. Verilmezse emrin tek açık adımı, yoksa sıradaki; iki açık adım varsa
// CAKISMA (adım seçilmeli). Verilen adım bu emrin değilse BULUNAMADI.
export const emirAyar = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.emirAyar(db, uretenKisi(kullanici), id, isEmriId));
// Hazırlık sürerken duruş (5344): iş başlamamış kalır. makineId terminalde seçili makinedir; bilinmiyorsa null.
export const hazirlikDurdur = (db: Db, kullanici: Kullanici, id: number, durusNedeniId: number, makineId: number | null, an?: string, isEmriId?: number): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.hazirlikDurdur(db, uretenKisi(kullanici), id, durusNedeniId, makineId, isEmriId));
export const hazirlikDevam = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.hazirlikDevam(db, uretenKisi(kullanici), id, isEmriId));
export const hazirlikHali = servis.hazirlikHali;
// Makine seçimi isteğe bağlı: verilmezse iş emrinin makinesi kullanılır. Makine doluysa CAKISMA, ayrıntısı `MakineDoluAyrintisi`.
// Sıra dışı başlatma (önceki adım bitmeden, devir adedi gelmeden) reddedilmez, uyarı döner (626 a).
// kart (3337-2 a): terminal yolu okutulan kartı ya da kartsız gerekçeyi verir; gerekçe `uretim-emirleri.kartsiz-baslat` ister
// (4213: kip "Sorarak geç" ise istemez).
// kuralGecisi (4213-2): "Sorarak geç" kipli engelleri operatörün gerekçesiyle aşar; kartsız gerekçenin yerine geçmez. Gerekçesiz geçilebilir
// engel CAKISMA'nın ayrıntısında `kuralGecisi` listesiyle döner.
export const emirBaslat = (
  db: Db, kullanici: Kullanici, id: number, makineIdleri?: readonly number[], an?: string, isEmriId?: number, kart?: BaslatmaKarti, kuralGecisi?: KuralGecisi,
): Promise<{ emir: Emir; uyari: string | null }> =>
  servis.kayitAniyla(db, an, async () => servis.emirBaslat(
    db, uretenKisi(kullanici), id, makineIdleri, isEmriId, await servis.baslatmaKartiniDenetle(db, kullanici, kart), kuralGecisi,
  ));
export const makineDevral = (
  db: Db, kullanici: Kullanici, id: number, kullanimId: number, an?: string, isEmriId?: number, kart?: BaslatmaKarti, kuralGecisi?: KuralGecisi, payla?: boolean,
): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, async () => servis.makineDevral(
    db, uretenKisi(kullanici), id, kullanimId, isEmriId, await servis.baslatmaKartiniDenetle(db, kullanici, kart), kuralGecisi, payla,
  ));
// 4851: SmartES'in başlattığı adımı makineden (verilmezse bütün makinelerinden) ayırır; üretim kaydı, sayım ve duruş yazmaz, adımın durumunu
// değiştirmez. Yetki denetlemez.
export const smartesTezgahiniBirak = servis.smartesTezgahiniBirak;
// D6: terminal işi bitince SmartES'in hâlâ gösterdiği iş tezgâhına döner. Yetki denetlemez.
export const smartesTezgahinaDon = servis.smartesTezgahinaDon;
export { araliktakiTerminalIsi, donebilecekIsler, smartesKullanimlari } from './sorgular.ts';
import { acikKaliteAdimlari, tezgahsizAraliklarGetir } from './sorgular.ts';
// 4213-2: "Sorarak geç" ile aşılan engellerin izi (Adım Durumu, Üretim akışı "Engel aşıldı").
export { kuralGecisleriGetir as kuralGecisleri, type KuralGecisiSatiri } from './sorgular.ts';
// 4248 G6: Üretim akışının "Engel aşıldı" kaynağı (parti ve imleçle).
export { uretimAkisiKuralGecisleri, type KuralGecisiAkisSatiri } from './sorgular.ts';
// Adet verilirse sayım ona eşitlenir: başkasının sayımını düşürmesin diye kişi işe katılmış ya da düzeltme işlemli olmalı (185 a).
// Akışlı ya da bekleyen adım önceki adım bitmeden bitmez (CAKISMA, 649 a); eksi bakiyeyle bitiş uyarı döner (654 a).
// İlk parça kararı bekleyen parça varken adım bitmez (CAKISMA, 2521 b).
export const emirBitir = (
  db: Db, kullanici: Kullanici, id: number, saglamAdet?: number, an?: string, isEmriId?: number,
): Promise<{ emir: Emir; uyari: string | null; parcaBekliyor?: boolean }> =>
  servis.sayimKanaliyla(db, 'terminal', () => servis.kayitAniyla(db, an, () => servis.emirBitir(
    db, uretenKisi(kullanici), id, saglamAdet, null, islemVarMi(kullanici, SAYIM_DUZELTME_ISLEMI), isEmriId,
  )));
// kararBekliyor: ilk parça kararı beklenirken sayılan parça sağlama katılmaz (131 b); türü çağıran seçer.
// Eksi sayım (düzeltme) işe katılmamış kişide düzeltme işlemi ister (185 a). Adıma girenden fazla sayım reddedilmez, uyarı döner (647 a).
// ilkParca (744 a): adımın ilk parça isteyip istemediği; çağıran rota seçiminden ve iş türünden bilir (verilmezse emir başına, 327 a).
export type { IlkParcaGereksinimi } from './servis.ts';
export const emirSayim = (
  db: Db, kullanici: Kullanici, id: number, govde: SayimKaydi,
  secenek?: { kararBekliyor?: boolean; an?: string; isEmriId?: number; ilkParca?: servis.IlkParcaGereksinimi; payMakineleri?: readonly number[]; kartSistemden?: boolean; kontrolLotuNo?: number | null },
): Promise<{ emir: Emir; uyari: string | null }> => servis.sayimKanaliyla(db, 'terminal', () => servis.kayitAniyla(db, secenek?.an, () => servis.emirSayim(
  db, uretenKisi(kullanici), id, govde,
  { kararBekliyor: secenek?.kararBekliyor, duzeltebilir: islemVarMi(kullanici, SAYIM_DUZELTME_ISLEMI), isEmriId: secenek?.isEmriId, ilkParca: secenek?.ilkParca, payMakineleri: secenek?.payMakineleri, kartSistemden: secenek?.kartSistemden, kontrolLotuNo: secenek?.kontrolLotuNo },
)));
// Hatalı markalanan parçanın hurdası (4959): terminal sayımıyla aynı komut, tek adet. Terminal yetkisi istemez: seri verme yetkisini çağıran
// markalama denetler; iş merkezi kapsamı, adımın hâli ve lot kuralları terminaldekiyle aynıdır, ret seri verilmeden döner.
export const markalamaHurdasi = (
  db: Db, kisiId: number, g: { uretimEmriId: number; isEmriId: number; hurdaNedeniId: number; refakatPartisiId: number | null },
): Promise<{ emir: Emir; uyari: string | null }> => servis.sayimKanaliyla(db, 'terminal', () => servis.emirSayim(
  db, kisiId, g.uretimEmriId, { tur: 'hurda', adet: 1, hurdaNedeniId: g.hurdaNedeniId, ...(g.refakatPartisiId === null ? {} : { refakatPartisiId: g.refakatPartisiId }) },
  { isEmriId: g.isEmriId },
));
export { operasyonGirisi, type OperasyonGirisi } from './servis.ts';
export { hurdaTabaniCozucusuKaydet, type HurdaTabaniCozucusu } from './hurda-tabani.ts';
export {
  type SeriHurdaAdimi,
  type SeriHurdaEmri,
  emriUstuyleKilitle,
  seriHurdaEmri,
} from './seri-hurda.ts';
// 3173 (ADR 0013 eki): onaylanan SmartES sayımı terminal sayımıyla aynı komuttan geçer (ilk parça, aşım, stok bildirimi aynı);
// satır "SmartES" kaynağını ve onay kaydının kimliğini taşır, aynı onay ikinci kez yazılamaz (kısıt). Terminal yetkisi istemez: onay
// yetkisini çağıran (smartes) denetler; kişi onaylayandır. Adım çalışmıyorsa komutun reddi aynen döner.
export const smartesSayimi = (
  db: Db, onaylayanId: number, id: number, govde: SayimKaydi, g: { onayKimligi: number; isEmriId: number; an?: string },
): Promise<{ emir: Emir; uyari: string | null }> => servis.smartesKaynagiyla(db, g.onayKimligi, () => servis.kayitAniyla(db, g.an, () => servis.emirSayim(
  db, onaylayanId, id, govde, { duzeltebilir: true, isEmriId: g.isEmriId },
)));
// 4277: emrin en geç kayıt anı; SmartES doğrudan sayımı bundan önceye yazılamayacağı için anını buna yaslar. Emir yoksa ya da kaydı yoksa null.
export const emrinSonAni = (db: Db, emirId: number): Promise<string | null> => emrinSonAniOku(db, emirId);
// 4676: adıma verilen andan sonra terminalden, elle ya da geçmiş girişle artı adet yazılmış mı (SmartES'in beklemiş sayımıyla çakışabilir).
export const elleSayimVar = (db: Db, isEmriId: number, tur: 'saglam' | 'hurda', an: Date): Promise<boolean> => elleSayimVarOku(db, isEmriId, tur, an);
// 4277 D4: SmartES doğrudan sayımı yazılamayınca akış nedeni türüyle gösterir (ham ileti akışa çıkmaz); tür bu iletilerden tanınır.
export {
  ADIM_ACIK_DEGIL,
  KAPANIS_KILITLI,
  KAYIT_ANI_ILERI,
  MAKINE_ADIMDA_ACIK_DEGIL,
} from './kurallar.ts';
// 4391: üst kayda iş yaratan bağ kuran modül (satın alma talebi, stok elle rezervi) aynı iletiyle 409 verir.
export { UST_KAYIT_ISLEM } from './kurallar.ts';
// 4560: Fasona gönder penceresinin aşım iletisi (stok testleri yolun ayrımını sınar).
export { FASON_GIDIS_ASIMI, FASON_SIRASI_DEGIL } from './kurallar.ts';
// 4668 D1: Üretim akışında fason satırından firma seçiminin iletileri.
export {
  FASON_FIRMA_BEKLENIYOR,
  GIDIS_FIRMASI_DOLU,
  GIDIS_FIRMASI_ISARETSIZ,
  GIDIS_FIRMASI_ISARET_YETKISI,
} from './kurallar.ts';
// 4391: dağıtımda üst kaydın iş emirlerinin partilerdeki eşi (aynı OP numarası); eşi olmayan iş emri haritada yoktur. Yetki denetlemez.
export async function partiAdimEsleri(db: Db, ustEmirId: number, partiIdleri: readonly number[]): Promise<Map<number, Map<number, number>>> {
  const ust = await isEmirleriGetir(db, [ustEmirId]);
  const partiAdimlari = await isEmirleriGetir(db, partiIdleri);
  return new Map(partiIdleri.map((p) => [p, new Map(ust.flatMap((u) => {
    const es = partiAdimlari.find((a) => a.uretimEmriId === p && a.opNo === u.opNo);
    return es === undefined ? [] : [[u.id, es.id] as const];
  }))]));
}
// 4391: partinin üst kayıt ataları (yakından uzağa); satın alma emrin tedarik görünümünde atanın kalemlerini de okur. Atasız emir haritada
// boş dizidir. Yetki denetlemez.
export async function ustKayitAtalari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const sonuc = new Map<number, number[]>(emirIdleri.map((id) => [id, []]));
  for (const r of await ustKayitAtalariGetir(db, [...new Set(emirIdleri)])) sonuc.get(r.emirId)?.push(r.ataId);
  return sonuc;
}
// 4391: üst kayıtların "N parti, X adet" özeti (Üretim Emirleri listesiyle aynı kural); üst kayıt olmayan kimlik haritada yoktur. Yetki denetlemez.
export async function ustKayitPartiOzetleri(db: Db, ustKayitIdleri: readonly number[]): Promise<Map<number, { parti: number; adet: number }>> {
  const partileri = new Map<number, { durum: string; birlesti: boolean; adet: number }[]>(ustKayitIdleri.map((id) => [id, []]));
  for (const p of await ustKayitlarinPartileri(db, [...new Set(ustKayitIdleri)])) partileri.get(p.ustEmirId)?.push(p);
  return new Map([...partileri].map(([id, l]) => [id, ustKaydinOzeti(l)]));
}
// 3760: SmartES iş emri hareketi CORE komutundan geçer (aynı kurallar, aynı defter); an SmartES'teki zamandır. Terminal yetkisi ve başlatma
// kartı istenmez (kart kuralı terminal içindir), SmartES engeli kalkar. Kişi, SmartES kullanıcısının eşlendiği kişidir. Tekillik çağıranın
// hareket izindedir (satır kimliği ve sıra); komut reddedilirse ret aynen döner.
export type SmartesHareketi =
  // 4915: adım bitmişken gelen hazırlık adımı açıp duraklı bırakır, başlatma açıp sürdürür.
  | { tur: 'yeniden-ac'; an: string }
  | { tur: 'ayar' | 'duraklat' | 'bitir'; an: string }
  | { tur: 'baslat' | 'devam'; an: string; makineIdleri?: readonly number[]; sonOkuma?: Date }
  | { tur: 'durdur'; an: string; durusNedeniId: number };
export const smartesHareketi = (
  db: Db, kisiId: number, id: number, isEmriId: number, h: SmartesHareketi, kaynakKimligi: number,
): Promise<{ emir: Emir; olayId?: number; emirBitmisti?: boolean; ayirma?: AyirmaSonucu; acikTelafi?: string | null }> => servis.smartesKaynagiyla(db, kaynakKimligi, () => servis.kayitAniyla(db, h.an, async () => {
  switch (h.tur) {
    case 'yeniden-ac': return servis.bitisiGeriAl(db, kisiId, id, isEmriId);
    case 'ayar': return servis.emirAyar(db, kisiId, id, isEmriId);
    case 'baslat': return servis.smartesBaslat(db, kisiId, id, h.makineIdleri, isEmriId);
    case 'duraklat': return servis.emirDuraklat(db, kisiId, id, isEmriId);
    case 'devam': return servis.emirDevam(db, kisiId, id, h.makineIdleri, isEmriId);
    case 'durdur': return servis.emirDurdur(db, kisiId, id, h.durusNedeniId, isEmriId);
    case 'bitir': return servis.emirBitir(db, kisiId, id, undefined, null, undefined, isEmriId);
  }
}), h.tur === 'baslat' || h.tur === 'devam' ? h.sonOkuma : undefined);
// 3760 karar 8 a: yazılmış duruş olayının nedeni ayrı düzeltme kaydıyla değişir (olay değişmez; raporlar düzeltilmiş nedeni okur).
// Olay yoksa ya da duruş değilse false. Yazan kişi düzeltmeyi yapandır.
export const durusNedeniniDuzelt = (db: Db, yazanKisiId: number, olayId: number, durusNedeniId: number, gerekce: string): Promise<boolean> =>
  servis.durusNedeniniDuzelt(db, yazanKisiId, olayId, durusNedeniId, gerekce);
// 3760: onaylanan SmartES "Rework" satırı hatalı parça kaydı olur (kalite kararı bekler); terminaldeki hatalı kaydıyla aynı komut. Kişi onaylayandır;
// SmartES kaynağıyla yazılır (SmartES engeli kalkar).
export const smartesHataliKaydi = (
  db: Db, onaylayanId: number, id: number, govde: HataliKaydi, onayKimligi: number,
): Promise<HataliCevabi> => servis.smartesKaynagiyla(db, onayKimligi, () => hataliKaydet(db, onaylayanId, id, govde));
// Karar bekleyen sayımı kalite kararıyla kapatır; terminal yetkisi istemez, kalite yetkisini çağıran denetler. Bekleyen yoksa adet 0.
// isEmriId verilirse yalnız o adımın bekleyeni kapanır (744 a).
export const kararliSayimiSonuclandir = (db: Db, kisiId: number, id: number, karar: KaliteKarari, isEmriId?: number | null): Promise<{ emir: Emir; adet: number; uyari?: string }> =>
  servis.kararliSayimiSonuclandir(db, kisiId, id, karar, isEmriId ?? null);
// Adım (iş emri) başına karar bekleyen ve redde kalan adet (744 a); karar satırı olmayan adım gelmez.
export type { AdimKararSayaci } from './servis.ts';
export const adimKararSayaclari = (db: Db, idler: readonly number[]): Promise<Map<number, servis.AdimKararSayaci[]>> => servis.adimKararSayaclari(db, idler);
// 5383: emirlerin adım başına karar bekleyen ve kararla reddedilmiş adedi; karar o emirde yazılabiliyor mu.
export type { BekleyenKararSatiri } from './servis.ts';
export const bekleyenOncesi = (db: Db, isEmriIdleri: readonly number[]): Promise<servis.BekleyenOncesiSatiri[]> => servis.bekleyenOncesi(db, isEmriIdleri);
export const bekleyenKararlar = (db: Db, idler: readonly number[]): Promise<servis.BekleyenKararSatiri[]> => servis.bekleyenKararlar(db, idler);
// 4901: emri kilitler ve karar bekleyen adımlarını verir; kararını buna göre verecek çağıran aynı işlemde kararliSayimiSonuclandir çağırır.
export const kararBekleyenAdimlariKilitle = (db: Db, id: number, isEmriId?: number | null): Promise<servis.AdimKararSayaci[]> =>
  servis.kararBekleyenAdimlariKilitle(db, id, isEmriId ?? null);
// 3894: adım başına sağlam ve karar bekleyen toplamı (terminal sayacı); sayımı olmayan adım 0 ile gelir.
export const adimSaglamlari = (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> => servis.adimSaglamlari(db, isEmriIdleri);
// 5439: biten ya da süren operasyona sonradan gelen hatalı parçanın adımları; önündeki adımlar bitmeden burada yoktur. Yetki denetlemez.
export { gelenParcaAdimlari, type GelenParcaAdimi } from './sorgular.ts';
export const hazirligiDuranAdimlar = servis.hazirligiDuranAdimlar;
// 5347: verilen adımlardan Hazırlık'tan (ayardan) geçmiş olanlar; terminal şeridinin Hazırlık tiki bundandır.
export const ayariYapilanAdimlar = servis.ayariYapilanAdimlar;
export const adimSaglamVeRedleri = (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { saglam: number; red: number }>> => servis.adimSaglamVeRedleri(db, isEmriIdleri);
// 5099: SmartES sayılarıyla karşılaştırılan sağlam ve hatalı; emrin açıldığı an (yoksa null).
export const adimUretilenleri = (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { saglam: number; hatali: number }>> => servis.adimUretilenleri(db, isEmriIdleri);
export const emirAcilmaAni = async (db: Db, id: number): Promise<Date | null> => { const e = await emirBul(db, id); return e === null ? null : new Date(e.acilma); };
// 4655: Üretim emri işleri sayfasının emir ve adım okuması (yer, sayaç, fason hareketi); üst kayıt ve iptal adım gelmez.
export { emirYoluEmirleri, type EmirYoluAdimi, type EmirYoluEmri } from './emir-yolu.ts';
// 4770: Üretim girişi tablosunun emir ve adım okuması ve bir adımın kayıtları; toplu, yetki denetlemez.
export {
  type GirisAdimi,
  type GirisEmri,
  uretimGirisiEmirleri,
  uretimGirisiKayitlari,
} from './uretim-girisi-okumasi.ts';
export {
  type DusulenKayit,
  type TelafiIstegi,
  type ToplamSonucu,
  adimGelenAsimi,
  toplamEmirleriniKilitle,
  toplamlariYaz,
} from './toplam-yaz.ts';
export type { FasonDonusu } from './toplam-fason.ts';
export { firmadaYetmez } from './toplam-kurallar.ts';
export { donusHucresiKilitleri } from './uretim-girisi-okumasi.ts';
export { YENI_ENGEL, yeniEngeller } from './toplam-kurallar.ts';
// 4705: operatörün iş panosunun adım okuması (sayaç, çalışma hâli, öncül, başlatılabilirlik) ve hazırlık maddeleri; toplu, yetki denetlemez.
export {
  type TakipAdimOkumasi,
  type TakipHazirligi,
  takipAdimlari,
  takipHazirliklari,
} from './takip-okumasi.ts';
// Emirlerin iş emirlerinin hazırlık maddeleri, hâlleriyle; sorgu sayısı emir sayısıyla büyümez. Yetki denetlemez, çağıran denetler (4714).
export { emirlerinHazirliklari } from './hazirlik.ts';
// Emir düzeyinde karar bekleyen ve redde kalan adet, katılmış kollarınınki içinde; sayımı olmayan emir sıfırla gelir.
export const kararSayaclari = (db: Db, idler: readonly number[]): Promise<Map<number, { kararBekliyor: number; red: number }>> =>
  servis.kararSayaclari(db, idler);
export const emirDuraklat = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.emirDuraklat(db, uretenKisi(kullanici), id, isEmriId));
export const emirDevam = (
  db: Db, kullanici: Kullanici, id: number, makineIdleri?: readonly number[], an?: string, isEmriId?: number, kuralGecisi?: KuralGecisi,
): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.emirDevam(db, uretenKisi(kullanici), id, makineIdleri, isEmriId, kuralGecisi));
export const emirDurdur = (db: Db, kullanici: Kullanici, id: number, durusNedeniId: number, an?: string, isEmriId?: number, payKisiId?: number | null): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.emirDurdur(db, uretenKisi(kullanici), id, durusNedeniId, isEmriId, payKisiId));

// Aynı işe katılım (kart #1144): kişi kendi çalışmasını açar, duraklatır, bitirir. Başka çalışan varken katılım uyarı döner.
// Katılım adım başınadır (648 a).
export const katil = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<KatilimCevabi> =>
  servis.kayitAniyla(db, an, () => servis.katil(db, uretenKisi(kullanici), id, isEmriId));
export const katilimDuraklat = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<KatilimCevabi> =>
  servis.kayitAniyla(db, an, () => servis.katilimDuraklat(db, uretenKisi(kullanici), id, isEmriId));
export const katilimAyril = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<KatilimCevabi> =>
  servis.kayitAniyla(db, an, () => servis.katilimAyril(db, uretenKisi(kullanici), id, isEmriId));
export const calismaDevral = (db: Db, kullanici: Kullanici, id: number, an?: string, isEmriId?: number): Promise<KatilimCevabi> =>
  servis.kayitAniyla(db, an, () => servis.calismaDevral(db, uretenKisi(kullanici), id, isEmriId));
// 5438: bölünmüş işin payı (Arkon paketi). Adım öteki payla sürerken pay yalnız kendi makinesini ve kişisini açar, kapatır, devralır.
export { payHalleri, type PayMakinesi } from './servis.ts';
export const payBaslat = (db: Db, kullanici: Kullanici, id: number, isEmriId: number, makineId: number, an?: string, kuralGecisi?: KuralGecisi): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.payBaslat(db, uretenKisi(kullanici), id, isEmriId, makineId, kuralGecisi));
export const payBirak = (db: Db, kullanici: Kullanici, id: number, isEmriId: number, makineId: number | null, kapanis: 'duraklat' | 'ayril', an?: string, kisiKalir?: boolean, durus?: { nedenId: number; payKisiId: number | null } | null): Promise<{ emir: Emir }> =>
  servis.kayitAniyla(db, an, () => servis.payBirak(db, uretenKisi(kullanici), id, isEmriId, makineId, kapanis, kisiKalir, durus));
// 5445: duran pay bitirilince ya da başka makinede sürünce eski yerindeki duruşu biter; plan ve Hazırlık payı taşıyınca da.
export const payDurusunuBitir = (db: Db, id: number, isEmriId: number, yer: { makineIdleri: readonly number[]; kisiIdleri: readonly number[] }, an?: string): Promise<void> =>
  servis.kayitAniyla(db, an, () => servis.payDurusunuBitir(db, id, isEmriId, yer));
export const payYerleriDegisirken = (db: Db, isEmriIdleri: readonly number[], degistir: () => Promise<void>): Promise<void> => servis.payYerleriDegisirken(db, isEmriIdleri, degistir);
export const payCalismasiDevral = (db: Db, kullanici: Kullanici, id: number, isEmriId: number, makineId: number): Promise<KatilimCevabi> =>
  servis.payCalismasiDevral(db, uretenKisi(kullanici), id, isEmriId, makineId);
// 647 a: adımın sayım aşımı izi; salt okuma.
export const asimlar = (db: Db, emirId: number, isEmriId: number): Promise<AsimlarCevabi> => servis.asimlar(db, emirId, isEmriId);
export const katilimlar = (db: Db, id: number): Promise<KatilimCevabi> => servis.katilimlar(db, id);

export interface EmirOzeti {
  id: number;
  emirNo: string;
  durum: EmirDurumu;
  istasyonId: number;
}

// Emri kimliğiyle bulur; yoksa null (hata değil). Okuma uçları gibi yalnız oturum ister: işlem aramaz, kilit almaz,
// kapsam denetlemez; karar için komutun reddine bakılır. İş emirli emirde istasyon satırdaki (sıradaki iş emrinin) istasyonudur;
// o boşsa son başlamış iş emrininki; hiçbir iş emri bir istasyona düşmemişse emir burada yok sayılır (null). Yeni kullanıcı
// `uretimEmriOzeti` ve `isEmriOzeti` ile okur.
export async function emirOzeti(db: Db, id: number): Promise<EmirOzeti | null> {
  const satir = await emirBul(db, id);
  if (satir === null) return null;
  const istasyonId = satir.istasyonId ?? (satir.malzemeNo === null ? null : await isEmri.emrinIstasyonu(db, id));
  return istasyonId === null ? null : { id: satir.id, emirNo: satir.emirNo, durum: satir.durum, istasyonId };
}

// Kimlik listesiyle satırdaki durum (emirOzeti'nin durumu) tek sorguda; olmayan kimlik haritada yoktur (Arkon AR2).
export async function emirDurumlari(db: Db, idler: readonly number[]): Promise<Map<number, EmirDurumu>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await emirDurumlariGetir(db, tekil)).map((r) => [r.id, r.durum]));
}

// 4898: verilen emirlerden iptal edilip ihtiyacı başka emirde sürmeyenler (birleşen kaynak ve geri alınan hatalı kolu gittiği emre bakar).
export async function ihtiyaciBitenEmirler(db: Db, idler: readonly number[]): Promise<Set<number>> {
  const tekil = [...new Set(idler)];
  return tekil.length === 0 ? new Set() : new Set((await ihtiyaciBitenEmirleriGetir(db, tekil)).map((r) => r.id));
}

// Verilen emirlerden son `gun` gün içinde bitenler.
export async function yeniBitenEmirler(db: Db, idler: readonly number[], gun: number): Promise<number[]> {
  const tekil = [...new Set(idler)];
  return tekil.length === 0 ? [] : (await yeniBitenEmirleriGetir(db, tekil, gun)).map((r) => r.id);
}

// 3396 Risk K-A: projeler hazırlık kademesi bu kümedeki emirlerin açık hazırlık görevlerini iptal eder (kablolama.ts bağlar).
export async function hazirligiKapananEmirler(db: Db, idler: readonly number[]): Promise<ReadonlySet<number>> {
  const durum = await emirDurumlari(db, idler);
  return new Set(idler.filter((id) => hazirligiKapatanEmir(durum.get(id))));
}

// Plan süre öğrenmesi (1714): emrin malzemesi ve üst emri tek sorguda; malzemesiz emirde malzemeNo null, kök emirde ustEmirId null.
// Olmayan kimlik haritada yoktur.
export async function emirMalzemeleri(db: Db, idler: readonly number[]): Promise<Map<number, { malzemeNo: number | null; ustEmirId: number | null }>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await ustEmirlerBul(db, tekil)).map((r) => [r.id, { malzemeNo: r.malzemeNo, ustEmirId: r.ustEmirId }]));
}

// 4389: sevkiyat üst kaydı (partilere dağıtılmış, kendisi üretmeyen ana emir) aday yapmaz, serbest bırakmayı partilerine yönlendirir.
// Verilenlerden üst kayıt olanlar ve her birinin açık doğrudan partileri (üstüne katılacak kol sayılmaz); üst kayıt olmayan haritada yoktur.
export const ustKayitPartileri = async (db: Db, idler: readonly number[]): Promise<Map<number, number[]>> =>
  new Map([...await ustKaydinPartileri(db, idler)].map(([id, l]) => [id, l.filter((p) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(p.durum)).map((p) => p.id)]));
// Aynı partiler her durumuyla (taslak ve kapanan dahil).
export async function ustKaydinPartileri(db: Db, idler: readonly number[]): Promise<Map<number, { id: number; durum: string }[]>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  const ustler = (await ustEmirlerBul(db, tekil)).filter((e) => e.ustKayit).map((e) => e.id);
  if (ustler.length === 0) return new Map();
  const sonuc = new Map<number, { id: number; durum: string }[]>(ustler.map((id) => [id, []]));
  for (const p of await ustPartileriGetir(db, ustler)) {
    if (p.birlesmeOpNo === null) sonuc.get(p.ustEmirId)?.push({ id: p.id, durum: p.durum });
  }
  return sonuc;
}

// 4703: stok, bölünmüş emirde üste ve kollara verilen malzemeyi birlikte sayar. Emrin aynı ürünü üreten bölünme ağacı (kökten bütün kollar,
// kendisi dahil); kendisi üretmeyenler (üst kayıt, iptal, üste birleşmiş kol) `uretir: false`. Yetki denetlemez.
export async function bolunmeAgaclari(db: Db, idler: readonly number[]): Promise<Map<number, { id: number; uretir: boolean }[]>> {
  const bilinen = new Map<number, { malzemeNo: number | null; ustEmirId: number | null; ustKayit: boolean; iptal: boolean }>();
  const oku = async (ids: readonly number[]): Promise<void> => {
    const eksik = [...new Set(ids)].filter((id) => !bilinen.has(id));
    if (eksik.length === 0) return;
    for (const e of await ustEmirlerBul(db, eksik)) bilinen.set(e.id, { malzemeNo: e.malzemeNo, ustEmirId: e.ustEmirId, ustKayit: e.ustKayit, iptal: e.durum === 'iptal' });
  };
  const ustu = (id: number): number | null => {
    const e = bilinen.get(id);
    return e === undefined || e.ustEmirId === null || (bilinen.has(e.ustEmirId) && bilinen.get(e.ustEmirId)!.malzemeNo !== e.malzemeNo) ? null : e.ustEmirId;
  };
  await oku(idler);
  for (let ustler = [...idler]; ustler.length > 0;) {
    const okunacak = ustler.flatMap((id) => ustu(id) ?? []).filter((id) => !bilinen.has(id));
    await oku(okunacak);
    ustler = okunacak;
  }
  const kok = (id: number): number => { let k = id; for (let u = ustu(k); u !== null; u = ustu(k)) k = u; return k; };
  const kokler = [...new Set(idler.map(kok))];
  await oku((await ustPartileriGetir(db, kokler)).map((x) => x.id));
  const birlesmis = new Set([...(await emirlerinBirlesmisKollari(db, [...bilinen.keys()])).values()].flat());
  const agaclar = new Map(kokler.map((k) => [k, [] as { id: number; uretir: boolean }[]]));
  for (const [id, e] of bilinen) agaclar.get(kok(id))?.push({ id, uretir: !e.ustKayit && !e.iptal && !birlesmis.has(id) });
  return new Map(idler.map((id) => [id, agaclar.get(kok(id)) ?? []]));
}

// Değişiklik yönetimi konfigürasyonu (3827): parçanın son kök emirleri ve emre sabitlenen revizyonlar; yetki denetlemez, çağıran korur.
export type { KonfigurasyonEmriSatiri } from './sorgular.ts';
export const malzemeninSonEmirleri = (db: Db, malzemeNo: number, sinir: number): ReturnType<typeof malzemeninSonEmirleriGetir> =>
  malzemeninSonEmirleriGetir(db, malzemeNo, sinir);

// Değişiklik yönetimi (1644): malzemelerin taslak, planlı ve başlamış emirleri; yetki denetlemez, çağıran korur.
export type { EtkilenenEmirSatiri as EtkilenenEmir } from './sorgular.ts';
export async function malzemelerinAcikEmirleri(db: Db, malzemeNolari: readonly number[]): Promise<EtkilenenEmirSatiri[]> {
  const tekil = [...new Set(malzemeNolari)];
  return tekil.length === 0 ? [] : malzemelerinAcikEmirleriGetir(db, tekil);
}

// Değişiklik yönetimi (4943): yayın, etkilenen emirleri okumadan önce kilitler; aynı anda başlatılan emir ya başlamış okunur ya da kararı bekler.
export { malzemelerinAcikEmirleriniKilitle } from './sorgular.ts';

// Değişiklik yönetimi (4944): ECO kapanışının üretim kanıtı; yetki denetlemez, çağıran korur.
export type { UretimIziSatiri as UretimIzi } from './sorgular.ts';
export async function malzemelerinUretimIzleri(db: Db, malzemeNolari: readonly number[]): Promise<UretimIziSatiri[]> {
  return malzemeNolari.length === 0 ? [] : malzemelerinUretimIzleriniGetir(db, [...new Set(malzemeNolari)]);
}
export async function bilesenIzleri(db: Db, emirIdleri: readonly number[], malzemeNolari: readonly number[]): Promise<{ emirId: number; iz: UretimIziSatiri }[]> {
  if (emirIdleri.length === 0 || malzemeNolari.length === 0) return [];
  return (await bilesenIzleriniGetir(db, [...new Set(emirIdleri)], [...new Set(malzemeNolari)])).map(({ emirId, ...iz }) => ({ emirId, iz }));
}
import {
  type UretimIziSatiri,
  bilesenIzleriniGetir,
  malzemelerinUretimIzleriniGetir,
} from './sorgular.ts';

// Satır başına bağlı emirler (iptal dahil, kimlik sırasıyla); emirsiz satır haritada yoktur (Sevkiyat, Finans).
export async function siparisSatirlarininEmirleri(db: Db, satirIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const tekil = [...new Set(satirIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await siparisSatiriEmirleriGetir(db, tekil)).map((r) => [r.satirId, r.emirIdleri]));
}

// 4324 D1: satış satırlarının emirleri ve bağlı teslim takvimi satırları (teslim performansı ürün sevkini satıra ve satıra bağlar).
export async function siparisSatirlarininEmirTakvimleri(db: Db, satirIdleri: readonly number[]): Promise<{ emirId: number; satirId: number; takvimId: number | null }[]> {
  const tekil = [...new Set(satirIdleri)];
  return tekil.length === 0 ? [] : satirlarinEmirTakvimleriGetir(db, tekil);
}

// 4370: satır başına kaleme bağlı emirler (iptal, telafi ve rework hariç; üst kayıt 0 adetle), kimlik sırasıyla; emirsiz satır haritada boş
// listedir. Proje geliri ve plan payı bu tek kümeyi okur, açılış uyarısı aynı kümenin toplamını (Risk k2).
// saglam: biten emrin kapanış sağlamı; açık emirde ve kaydı olmayan eski emirde null.
export interface GelirEmri { emirId: number; durum: string; adet: number; saglam: number | null; baslama: string | null; bitis: string | null }
export async function siparisSatirlarininGelirEmirleri(db: Db, satirIdleri: readonly number[]): Promise<Map<number, GelirEmri[]>> {
  const tekil = [...new Set(satirIdleri)];
  const sonuc = new Map<number, GelirEmri[]>(tekil.map((id) => [id, []]));
  if (tekil.length === 0) return sonuc;
  for (const r of await satirlarinGelirEmirleriOku(db, tekil)) sonuc.get(r.satirId)?.push({ emirId: r.emirId, durum: r.durum, adet: Number(r.adet), saglam: r.saglam, baslama: r.baslama, bitis: r.bitis });
  return sonuc;
}
export interface GelirTelafisi { emirId: number; kaynakEmirId: number; durum: string; adet: number; saglam: number | null }
export async function siparisSatirlarininGelirTelafileri(db: Db, satirIdleri: readonly number[]): Promise<Map<number, GelirTelafisi[]>> {
  const sonuc = new Map<number, GelirTelafisi[]>();
  if (satirIdleri.length === 0) return sonuc;
  for (const { satirId, ...t } of await satirlarinGelirTelafileriOku(db, satirIdleri)) sonuc.set(satirId, [...(sonuc.get(satirId) ?? []), { ...t, adet: Number(t.adet) }]);
  return sonuc;
}
// 5548: projeye bağlı ama sipariş kalemine bağlanmamış bitmiş emirler, telafileriyle; ürün kapasite planı bunları projenin kaleminden düşer.
export interface BagsizBitmisEmir { projeId: number; malzemeNo: number; emirId: number; durum: string; adet: number; saglam: number | null; telafiler: GelirTelafisi[] }
export async function projelerinBagsizBitmisEmirleri(db: Db, projeIdleri: readonly number[]): Promise<BagsizBitmisEmir[]> {
  if (projeIdleri.length === 0) return [];
  const bitmis = await projelerinBagsizBitmisleri(db, projeIdleri);
  if (bitmis.length === 0) return [];
  // 5818: müşteriden dönenin yerine açılan emir ve partileri projenin kalemini karşılamaz.
  const yerine = new Set((await iadeYerineIsleri(db, bitmis.map((e) => e.emirId))).map((x) => x.emirId));
  const emirler = bitmis.filter((e) => !yerine.has(e.emirId));
  const telafiler = (await projelerinBagsizTelafileri(db, projeIdleri)).map((t) => ({ ...t, adet: Number(t.adet) }));
  return emirler.map((e) => ({ ...e, adet: Number(e.adet), telafiler: telafiler.filter((t) => t.kaynakEmirId === e.emirId) }));
}
import { iadeYerineIsleri, projelerinBagsizBitmisleri, projelerinBagsizTelafileri } from './sorgular.ts';
import { satirlarinGelirTelafileri as satirlarinGelirTelafileriOku } from './sorgular.ts';
import { satirlarinGelirEmirleri as satirlarinGelirEmirleriOku } from './sorgular.ts';
import { altPartilerGetir as ustPartileriGetir } from './sorgular.ts';

// Plan katkı payı (1379 a): emrin bütün iş emirleri, durumu ve kaynağı ne olursa olsun (bitmiş ve fason dahil), sıra düzeniyle.
// İş emri olmayan emir haritada yoktur.
export async function emirlerinIsEmriIdleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const tekil = [...new Set(emirIdleri)];
  const harita = new Map<number, number[]>();
  if (tekil.length === 0) return harita;
  for (const i of await isEmirleriGetir(db, tekil)) harita.set(i.uretimEmriId, [...(harita.get(i.uretimEmriId) ?? []), i.id]);
  return harita;
}

/* ---------------- anomali okumaları (kart #1145) ---------------- */

export type { SayimKirilimi } from './sorgular.ts';
export interface AralikAdedi {
  saglam: number;
  hurda: number;
}

// İstasyon, kişi, makine ya da iş emri başına [baslangic, bitis) aralığındaki net sayım (düzeltme dahil); makine kırılımı sayımı,
// zamanında iş emrinin o makinedeki açık kullanımından bulur. İş emri kırılımında baslangic '-infinity' verilirse pencere
// başına kadarki bütün sayım gelir (kalan adet = adet - önceki sağlam). İş emirsiz eski emrin sayımı iş emri kırılımında yoktur. Sayımı olmayan kimlik haritada
// yoktur: sıfır uydurulmaz, "giriş yok" ile "sıfır net" ayrı kalır. Zamanlar saat dilimli ISO metni.
// Hatalı ayrılan parça kararı verilince istasyon, kişi ve makinede ayrıldığı yere ve ana yazılır; iş emrinde kararın Kalite adımında kalır.
// `isEmirleri` verilirse yalnız o iş emirlerinin sayımı döner (makinenin ya da kişinin plandaki işlerdeki üretimi).
export async function aralikAdetleri(
  db: Db, kirilim: SayimKirilimi, idler: readonly number[], baslangic: string, bitis: string, isEmirleri: readonly number[] | null = null,
): Promise<Map<number, AralikAdedi>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await aralikAdetleriGetir(db, kirilim, tekil, baslangic, bitis, isEmirleri)).map((r) => [r.id, { saglam: r.saglam, hurda: r.hurda }]));
}

// aralikAdetleri'nin gün kırılımlı hâli, tek sorgu (Arkon Özetim günleri): artan sınırlardan ardışık [sinirlar[g], sinirlar[g + 1])
// aralıkları kurulur, sonuçta aralık başına aralikAdetleri ile aynı harita vardır (sınır sayısından bir eksik). Sınır yoksa ya da tekse dizi boş.
export async function gunlukAralikAdetleri(
  db: Db, kirilim: SayimKirilimi, idler: readonly number[], sinirlar: readonly string[],
): Promise<Map<number, AralikAdedi>[]> {
  const gunler = Array.from({ length: Math.max(sinirlar.length - 1, 0) }, () => new Map<number, AralikAdedi>());
  const tekil = [...new Set(idler)];
  if (tekil.length === 0 || gunler.length === 0) return gunler;
  for (const r of await gunlukAralikAdetleriGetir(db, kirilim, tekil, sinirlar)) gunler[r.gun]?.set(r.id, { saglam: r.saglam, hurda: r.hurda });
  return gunler;
}

// İş emrinin sağlam adedinin makine payları, gün aralığı başına (sınırlar gunlukAralikAdetleri ile aynı): aralık -> iş emri -> makine ->
// adet. Payların toplamı iş emrinin adedini aşmaz; makineye bağlanamayan sayım paylarda yoktur.
export async function isEmriMakineAdetleri(
  db: Db, isEmriIdleri: readonly number[], sinirlar: readonly string[],
): Promise<Map<number, Map<number, number>>[]> {
  const gunler = Array.from({ length: Math.max(sinirlar.length - 1, 0) }, () => new Map<number, Map<number, number>>());
  const tekil = [...new Set(isEmriIdleri)];
  if (tekil.length === 0 || gunler.length === 0) return gunler;
  for (const r of await isEmriMakineAdetleriGetir(db, tekil, sinirlar)) {
    const g = gunler[r.gun];
    if (g !== undefined) g.set(r.isEmriId, (g.get(r.isEmriId) ?? new Map<number, number>()).set(r.makineId, r.saglam));
  }
  return gunler;
}

// İstasyon, kişi, makine ya da iş emri başına son sayım girişinin zamanı (sağlam, hurda ya da düzeltme). Girişin kendisi sorulursa kırılım
// 'istasyon_girisi'dir: 'istasyon'da kalite kararı parçanın ayrıldığı andadır. Hiç girişi olmayan kimlik haritada yoktur.
export async function sonGirisler(db: Db, kirilim: SayimKirilimi, idler: readonly number[]): Promise<Map<number, string>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sonGirisleriGetir(db, kirilim, tekil)).map((r) => [r.id, r.zaman]));
}

// Kişi başına [baslangic, bitis) içinde işlerde çalışılan süre (saniye, katılım aralıklarından). Aynı anda iki işte
// çalışılan süre iki kez sayılır. Açık çalışma şimdiye kadar sayılır; penceresinde çalışması olmayan kişi haritada yoktur.
export async function katilimSureleri(
  db: Db, kisiIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, number>> {
  const tekil = [...new Set(kisiIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await katilimSureleriGetir(db, tekil, baslangic, bitis)).map((r) => [r.id, r.saniye]));
}

// Makine başına [baslangic, bitis) içinde iş tuttuğu süre (saniye, makine kullanım satırlarından; makinede aynı anda tek
// iş). Açık kullanım şimdiye kadar sayılır; penceresinde kullanımı olmayan makine haritada yoktur.
export async function makineSureleri(
  db: Db, makineIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, number>> {
  const tekil = [...new Set(makineIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await makineSureleriGetir(db, tekil, baslangic, bitis)).map((r) => [r.id, r.saniye]));
}

// makineSureleri'nin aralıklı hâli (OEE çalışmayı vardiya takvimiyle keser): makine başına kullanımların pencereyle kesişen parçaları,
// başlama sırasıyla; aynı makinede aynı anda tek iş olduğundan parçalar örtüşmez. Penceresinde kullanımı olmayan makine haritada yoktur.
export async function makineKullanimAraliklari(
  db: Db, makineIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, { baslangic: string; bitis: string }[]>> {
  const tekil = [...new Set(makineIdleri)];
  const sonuc = new Map<number, { baslangic: string; bitis: string }[]>();
  if (tekil.length === 0) return sonuc;
  for (const { id, ...a } of await makineKullanimAraliklariGetir(db, tekil, baslangic, bitis)) {
    const liste = sonuc.get(id);
    if (liste) liste.push(a);
    else sonuc.set(id, [a]);
  }
  return sonuc;
}

// Rota terminal ölçümü (4493): iş emri başına kullanımlarda geçen farklı makineler; kullanımı olmayan iş emri haritada yoktur (hata atmaz,
// ölçüm bitirmeyle aynı işlemdedir). Kalite kontrol adımı ölçülmez; tek kural buradan. Yetki denetlemez.
export async function isEmriKullanilanMakineler(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const sonuc = new Map<number, number[]>();
  for (const { isEmriId, makineId } of await isEmriMakineleriGetir(db, [...new Set(isEmriIdleri)])) sonuc.set(isEmriId, [...(sonuc.get(isEmriId) ?? []), makineId]);
  return sonuc;
}
export const isEmriKontrolAdimiMi = (i: { tur?: string; ekAciklama?: string | null; kontrolDisi?: boolean }): boolean =>
  kontrolAdimiMi({ tur: i.tur ?? 'rota', ekAciklama: i.ekAciklama ?? null, kontrolDisi: i.kontrolDisi === true });

// Makine başına kullanımlar iş bilgisiyle, başlama sırasıyla (3811 tezgâh denemesi, salt okuma): bitiş açık kullanımda null, OP
// adımsız kullanımda null, ilk parça onayı adımın ilk sağlam sayımıdır (yoksa null). Çevrimde parça iş emri adımınındır (3814 a); OP adımsız
// kullanımda null. Penceresinde kullanımı olmayan makine haritada yoktur.
export interface MakineIsAraligi {
  baslangic: string; bitis: string | null; isEmriId: number | null; isEmriNo: string; op: number | null; operasyonId: number | null; parcaNo: string; ilkParcaOnayi: string | null;
  cevrimdeParca: number | null;
}
export async function makineIsAraliklari(
  db: Db, makineIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, MakineIsAraligi[]>> {
  const tekil = [...new Set(makineIdleri)];
  const sonuc = new Map<number, MakineIsAraligi[]>();
  if (tekil.length === 0) return sonuc;
  for (const { id, ...a } of await makineIsAraliklariGetir(db, tekil, baslangic, bitis)) {
    const liste = sonuc.get(id);
    if (liste) liste.push(a);
    else sonuc.set(id, [a]);
  }
  return sonuc;
}

export interface MakineSayimAni {
  zaman: string;
  saglam: number;
  hurda: number;
  // Kalite kararıyla reddedilen adet.
  red: number;
  // Kalite kararı bekleyen adet: sağlam, hurda ya da ret değildir.
  kararBekleyen: number;
  standartSaniye: number;
  suresizSaglam: number;
}

// Makine başına sayımlar an an (OEE vardiya içini ve dışını ayırır): aralikAdetleri ve kirilimStandartSureleri'nin makine kırılımıyla
// aynı yere düşer, toplamları onlarınkine eşittir. Sayımı olmayan makine haritada yoktur.
export async function makineSayimAnlari(
  db: Db, makineIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, MakineSayimAni[]>> {
  const tekil = [...new Set(makineIdleri)];
  const sonuc = new Map<number, MakineSayimAni[]>();
  if (tekil.length === 0) return sonuc;
  for (const { id, ...a } of await makineSayimAnlariGetir(db, tekil, baslangic, bitis)) {
    const liste = sonuc.get(id);
    if (liste) liste.push(a);
    else sonuc.set(id, [a]);
  }
  return sonuc;
}

export type IstasyonSayimAni = Omit<IstasyonSayimAniSatiri, 'istasyonId'>;

// İstasyon başına sayımlar an an, neden ve parça adıyla (Raporlar). Sayımı olmayan istasyon haritada yoktur.
export async function istasyonSayimAnlari(
  db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, IstasyonSayimAni[]>> {
  const tekil = [...new Set(istasyonIdleri)];
  const sonuc = new Map<number, IstasyonSayimAni[]>();
  if (tekil.length === 0) return sonuc;
  for (const { istasyonId, ...a } of await istasyonSayimAnlariGetir(db, tekil, baslangic, bitis)) {
    const liste = sonuc.get(istasyonId);
    if (liste) liste.push(a);
    else sonuc.set(istasyonId, [a]);
  }
  return sonuc;
}

/* ---------------- kişinin özeti (kart #1295, Operatör Özetim; Arkon okur, yetkiyi o denetler) ---------------- */
// Zamanlar saat dilimli ISO metni, pencere [baslangic, bitis). Veri yoksa satır ya da anahtar yoktur; sıfır uydurulmaz.

export interface KisiIsEmri extends Omit<KisiIsEmriSatiri, 'malzemeNo' | 'parcaNo' | 'parcaAd'> {
  urun: { malzemeNo: number | null; parcaNo: string; parcaAd: string };
}

// Kişinin pencerede sayımı ya da katılımı olan işleri, en son çalışılan önce. saglam ve hurda kişinin net sayımıdır (girişi
// yoksa null), saniye katılım süresidir (katılımı yoksa null); iş emirsiz eski emirde isEmriId null, durum emrinkinden eşlenir.
export async function kisininIsEmirleri(db: Db, kisiId: number, baslangic: string, bitis: string): Promise<KisiIsEmri[]> {
  return (await kisininIsEmirleriGetir(db, kisiId, baslangic, bitis)).map(({ malzemeNo, parcaNo, parcaAd, ...r }) => ({
    ...r, urun: { malzemeNo, parcaNo, parcaAd },
  }));
}

// kisininIsEmirleri'nin gün kırılımlı hâli, tek sorgu: aralık başına kisininIsEmirleri ile aynı satırlar aynı sırayla (sınırlar gunlukAralikAdetleri gibi).
export async function kisininGunlukIsEmirleri(db: Db, kisiId: number, sinirlar: readonly string[]): Promise<KisiIsEmri[][]> {
  const gunler = Array.from({ length: Math.max(sinirlar.length - 1, 0) }, (): KisiIsEmri[] => []);
  if (gunler.length === 0) return gunler;
  for (const { gun, malzemeNo, parcaNo, parcaAd, ...r } of await kisininGunlukIsEmirleriGetir(db, kisiId, sinirlar)) {
    gunler[gun]?.push({ ...r, urun: { malzemeNo, parcaNo, parcaAd } });
  }
  return gunler;
}

// Pencerede [baslangic, bitis) biten iş emirleri (Arkon beklenen adedi, borç 90): istasyonlar verilirse yalnız onlardaki. saglamAdet
// iş emrinin kapanış sağlamıdır; yazılmamışsa null. Yetkiyi çağıran denetler.
export type { BitenIsEmriSatiri as BitenIsEmri } from './sorgular.ts';
export function bitenIsEmirleri(
  db: Db, baslangic: string, bitis: string, istasyonIdleri: readonly number[] | null = null,
): Promise<BitenIsEmriSatiri[]> {
  return bitenIsEmirleriGetir(db, baslangic, bitis, istasyonIdleri);
}

// Kişinin net hurdası neden başına (düzeltme dahil), çoktan aza; net sıfır olan neden gelmez. Pasif neden de adıyla gelir.
export async function kisininHurdaNedenleri(
  db: Db, kisiId: number, baslangic: string, bitis: string,
): Promise<{ hurdaNedeniId: number; kod: string | null; ad: string; adet: number }[]> {
  const satirlar = await kisininHurdalariGetir(db, kisiId, baslangic, bitis);
  if (satirlar.length === 0) return [];
  const nedenler = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n]));
  return satirlar.map((s) => {
    const n = nedenler.get(s.hurdaNedeniId);
    return { hurdaNedeniId: s.hurdaNedeniId, kod: n?.kod ?? null, ad: n?.ad ?? `#${s.hurdaNedeniId}`, adet: s.adet };
  });
}

export interface StandartSure {
  standartSaniye: number;
  suresizSaglam: number;
}

// Kişi başına standart süre: net sağlam x iş emrinin birim süresi (saniye). Birim süresi olmayan iş emrindeki sağlam ayrıca
// döner (verimden düşer). Verim = standartSaniye / katilimSureleri; hesap okuyan taraftadır. Sağlam sayımı olmayan kişi yoktur.
export function standartSureler(
  db: Db, kisiIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, StandartSure>> {
  return kirilimStandartSureleri(db, 'kisi', kisiIdleri, baslangic, bitis);
}

// Aynı standart süre istasyon, makine ya da iş emri kırılımıyla (kart #1306, anomali performansı). Sayım `aralikAdetleri` ile
// aynı yere düşer; makinede payda `makineSureleri`dir. Sağlam sayımı olmayan kimlik haritada yoktur.
export async function kirilimStandartSureleri(
  db: Db, kirilim: SayimKirilimi, idler: readonly number[], baslangic: string, bitis: string,
): Promise<Map<number, StandartSure>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await standartSureleriGetir(db, kirilim, tekil, baslangic, bitis))
    .map((r) => [r.id, { standartSaniye: r.standartSaniye, suresizSaglam: r.suresizSaglam }]));
}

export interface IsEmriPlanBilgisi {
  uretimEmriId: number;
  opNo: number;
  // Emrin adedi.
  adet: number;
  // Proje maliyeti (6c) iş emrinin ayar süresini de fiyatlar.
  ayarSureDk: string | null;
  birimSureDk: string | null;
  kaynak: { tur: 'makine' | 'kisi' | 'fason'; id: number } | null;
  istasyonId: number | null;
}

// Üretim anomalisi (Arkon, kart 764) ve plan sapması (plan, kart 782): iş emrinin ayar başı, başlama, bitiş, bağımlılığı, emrin teslim
// tarihi ve çalıştığı makineler; bitmiş iş emri dahil. Bilinmeyen değer null, kullanımı yoksa makineler boş. Olmayan kimlik haritada yoktur.
export type { IsEmriZamanSatiri as IsEmriZamani } from './sorgular.ts';
export async function isEmriZamanlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, IsEmriZamanSatiri>> {
  const tekil = [...new Set(isEmriIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await isEmriZamanlariGetir(db, tekil)).map((r) => [r.isEmriId, r]));
}

// Geçmiş günün beklenen adedi için iş emrinin plan bilgisi; bitmiş iş emri dahil. Olmayan kimlik haritada yoktur.
export async function isEmriPlanBilgileri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, IsEmriPlanBilgisi>> {
  const tekil = [...new Set(isEmriIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await isEmriPlanBilgileriGetir(db, tekil)).map((r) => {
    const kaynak = r.fasonFirmaId !== null ? { tur: 'fason' as const, id: r.fasonFirmaId }
      : r.makineId !== null ? { tur: 'makine' as const, id: r.makineId }
        : r.kisiId !== null ? { tur: 'kisi' as const, id: r.kisiId } : null;
    return [r.id, { uretimEmriId: r.uretimEmriId, opNo: r.opNo, adet: r.adet, ayarSureDk: r.ayarSureDk, birimSureDk: r.birimSureDk, kaynak, istasyonId: r.istasyonId }];
  }));
}

// 4640: günlük hedefin adım bilgisi (Arkon Günlük hedef); bitmiş ve iptal adım dahil. Olmayan kimlik haritada yoktur; boş girdi sorgu atmaz.
export type { HedefAdimiSatiri as HedefAdimi };
export type { HedefAdimiSatiri } from './sorgular.ts';
export async function hedefAdimlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, HedefAdimiSatiri>> {
  const tekil = [...new Set(isEmriIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await hedefAdimlariGetir(db, tekil)).map((r) => [r.id, r]));
}

// 4712: haftalık raporun üretim hedefini arkon verir (yön kablolamadan); deneme emirlerini raporun kuralı ayıklar.
export {
  type HaftalikHedefCozucusu,
  denemeEmirleri,
  haftalikHedefCozucusuKaydet as haftalikHedefCozucusu,
} from './haftalik-rapor/hedef.ts';

/* ---------------- iş emirli üretim emri (kart #262; ADR 0006: plan > rota > uretim-emirleri) ---------------- */

export type {
  FasonHareketiOzeti,
  FasonSiparisTermini,
  FasonTahmini,
  IsEmriGirdisi,
  IsEmriOzeti,
  MalzemeIhtiyaci,
  PlanIsEmri,
  UretimEmriGirdisi,
  UretimEmriOzeti,
} from './is-emri-servis.ts';

// 1248 a, 1245 a: adımın öncülleri tek ortak saf işlevden; plan önizlemesi kendi denediği adımlarla (id yerine op numarası olabilir) çağırır.
// Gerçek emirde PlanIsEmri.onculler bu işlevle çözülmüş gelir. Rota açılış girdisinde IsEmriGirdisi.dal ve .onculler (op numarasıyla) verir.
export { DAL_AZAMI, ONCUL_TURLERI, adimOnculleri, butunOnculler } from './kurallar.ts';
export type { AdimOnculu, OnculTuru, OnculluAdim } from './kurallar.ts';

// Rota (UE1): emir, yürürlükteki rotanın kopyasıyla açılır; "emirlere uygula" güvenli kipte yeniler. Liste ve ayrıntı rota ekranı içindir.
// "Emirlere uygula" çağıranı okuduğu emrin sürümünü verir (surum): kilit altında denetlenir, arada değişen emir ESKI_SURUM ile reddedilir.
export const uretimEmriAc = isEmri.uretimEmriAc;
export const isEmirleriniYenile = isEmri.isEmirleriniYenile;
// 4531 D3: SmartES grubunun salt okunur emri (rota açar, girdiyi kurar); SmartES satırının adımı; SmartES kaynaklı emirler (geri
// gönderilmez, plan canlıya almaz).
// 4850: SmartES emrinin CORE'a devralınması (yönetim, çalışmanın sahibi, izi). Yetki denetlemez, çağıran (smartes) denetler.
export { type DevralmaKaydi, devralmaOku, yonetimiDevral } from './smartes-devralma.ts';
export {
  type DevralinanSmartesAdimi,
  coreYonetimindeAc,
  devralinanSmartesAdimlari,
  kisininYonettikleri,
} from './sorgular.ts';
export {
  type AdimYonetimi,
  adimYonetimi,
  adimYonetimleri,
  devralinanSayimlari,
  yonetimIzi,
} from './sorgular.ts';
// 4850: bağı koparıp baştan alma; ara parçayı stok, engelleri satın alma ve sevkiyat verir (kablolama.ts).
export {
  type KopmaAraParcaIstegi,
  type KopmaAraParcasi,
  type KopmaDurumu,
  emriBirak,
  kopmaCozuculeriKaydet as kopmaCozuculeri,
  kopmaDurumu,
  kopmayiYaz,
} from './smartes-kopma.ts';
export { kopmaIzleri, kopmaZinciri, yerineAcilanEmir } from './sorgular.ts';
export { devreyeStogunuKilitle } from './devreye-alma.ts';
export {
  smartesAdimlari,
  smartesEmriAc,
  smartesKaynakliEmirler,
  smartesYonetilenEmirler,
} from './smartes-emri.ts';
export { acikSmartesEmriVarMi } from './sorgular.ts';
// 4677: SmartES'te kapanan emrin CORE kapanışı. Kapanış iptal ve arşiv komutlarının kendisidir; kapıyı smartes'in çözücüsü verir (kablolama.ts).
export {
  type AcikSmartesAdimi,
  acikSmartesAdimlari,
  smartesEmriKapandiMi,
  uretimIziVarMi,
} from './sorgular.ts';
export {
  type SmartesKapanisDurumu,
  smartesKapanisCozucusuKaydet as smartesKapanisCozucusu,
} from './smartes-kapanis.ts';
export { ARSIV_YETKISI, arsiveAl as emirArsiveAl } from './arsiv.ts';
// 4531 D3c2: SmartES emrinin açılış öncesi ilerlemesi (taban) ve açılış devri çözücüsü (stok bağlar).
export {
  type AcilisDevriCozucusu,
  type FasonOnuDurumu,
  type FasonOnuIstegi,
  acilisDevriCozucusuKaydet as smartesAcilisDevriCozucusu,
  fasonOnuYazicisiKaydet as smartesFasonOnuYazicisi,
  smartesTabaniYaz,
} from './smartes-tabani.ts';
export type { SmartesTabani } from './smartes-tabani-kurallar.ts';
// 4760: SmartES'te ilerlemiş emrin devreye alınması; stok hesabı çözücüsünü ve yazıcısını stok bağlar.
export {
  type DevreyeEmriKaydi,
  type DevreyeSatirSecimi,
  type DevreyeStokGeriAlicisi,
  type DevreyeStokGeriAlmaCozucusu,
  type DevreyeStokGeriAlmaHesabi,
  type DevreyeStokHesabi,
  type DevreyeStokIstegi,
  type DevreyeStokYazimi,
  devreyeEmirleri,
  devreyeEmriKilitle,
  devreyeFarkGeriAl,
  devreyeFarkGeriAlmaHesabi,
  devreyeFarkYaz,
  devreyeStogu,
  devreyeStoguYaz,
  devreyeStogunuGeriAl,
  devreyeStokCozucusuKaydet as devreyeStokCozucusu,
  devreyeStokGeriAlicisiKaydet as devreyeStokGeriAlicisi,
  devreyeStokGeriAlmaCozucusuKaydet as devreyeStokGeriAlmaCozucusu,
  devreyeStokGeriAlmaHesabi,
  devreyeStokKilidiKaydet as devreyeStokKilidi,
  devreyeStokYazicisiKaydet as devreyeStokYazicisi,
} from './devreye-alma.ts';
// 4898: emirle birlikte kapanan satın alma talebi.
export {
  kapatilabilirTalepCozucusuKaydet as kapatilabilirTalepCozucusu,
  talepKapaticisiKaydet as talepKapaticisi,
  talepKilitleyicisiKaydet as talepKilitleyicisi,
} from './talep-kapatma.ts';
// 4695 D5: öncülsüz adıma giren hammaddeyi stok bilir.
export const ilkGirenCozucusu = (c: isEmri.IlkGirenCozucusu | null): void => { isEmri.ilkGirenCozucusuKaydet(c); };
// 4298 (Risk n2): stok, istasyonunda parçası olan adımları söyler; o adım dış kontrole çevrilmez.
export const istasyondaParcaOkuyucusu = (o: isEmri.IstasyondaParcaOkuyucusu | null): void => { isEmri.istasyondaParcaOkuyucusuKaydet(o); };
// 5546: rota uygulanırken başka işten verilmiş parça hâlini korur, karşılığı kalmayan onay isteği kapanır.
export const verilmisParcaOkuyucusu = (o: isEmri.VerilmisParcaOkuyucusu | null): void => { isEmri.verilmisParcaOkuyucusuKaydet(o); };
export const rotaUygulandiDinleyicisi = (d: isEmri.RotaUygulandiDinleyicisi | null): void => { isEmri.rotaUygulandiDinleyicisiKaydet(d); };
export const adimliEmirListesi = isEmri.adimliListe;
export const adimliEmirAyrintisi = isEmri.adimliAyrinti;
// Ekrana dökülen hâli: kalite kararı bekleyen rework ve tekrar adımı yoktur (5453).
export const adimliEmirGorunumu = isEmri.adimliGorunum;
// 4371 madde 1: dağıtılmamış teslim takviminin ilk satırı, emir kimliğiyle (Kokpit plan sırası işareti). Yetki denetlemez.
export const dagitilmamisTakvimler = isEmri.dagitilmamisTakvimler;
// Reçete ve Rota'nın emir ilerlemesi (kart #1185): iş emirlerinin durumu ve sağlam adedi; arşivdeki eski (adımsız) emir yoktur.
export const emirDilimi = isEmri.emirDilimi;
// 4943: değişiklik emri kararı bekleyen emir de beklemededir; çözücüsünü kablolama kurar.
export {
  type DegisiklikKarariCozucusu,
  type MusteriOnayiCozucusu,
  degisiklikKarariCozucusuKaydet,
  musteriOnayiCozucusuKaydet,
} from './karar-bekleyen.ts';
export {
  type DegisiklikKarari,
  durduranKararIletisiMi,
  kesinKararIletisiMi,
} from './karar-bekleyen-kurallar.ts';
// 3050 a: verilen emirlerden bekletilmiş olanların kimlikleri (plan bekleyen emrin adımını yerinde tutar).
export const bekleyenEmirler = async (db: Db, emirIdleri: readonly number[]): Promise<Set<number>> =>
  new Set((await emirBeklemeleri(db, emirIdleri)).map((b) => b.uretimEmriId));
export type { EmirDilimiSatiri } from './is-emri-servis.ts';

// Plan (UE4, UE5, P6): planlanacak iş emirleri; kaynak, plan bilgisi, plana alma ve iptal komutları.
export const planlanacakIsEmirleri = isEmri.planlanacakIsEmirleri;
// 5217: emrin sonundaki fason ve dış kontrol adımları ve gün sayısından dönüşleri; canlı plan emrin bitişini bununla bilir.
export const emirSonlari = isEmri.emirSonlari;
export const emirSonuDonusu = isEmri.emirSonuDonusu;
export type { EmirSonu } from './is-emri-servis.ts';
export const bitmisAdimHedefleri = isEmri.bitmisAdimHedefleri;
export const adimAdetleriniOku = isEmri.adimAdetleriniOku;
// 5682: emirlerin her adımının işleyeceği adet (isEmriId -> adet), bitmiş ve bitmemiş adımda aynı kural.
export const adimHedefleri = (db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> => isEmri.adimHedefleri(db, emirIdleri, () => true);
// 5682: bitmiş ve iptal emirlerin kimlikleri, en yeni önce ve sayfalı (bitenler listesiyle aynı süzgeç). Yetki denetlemez.
export async function bitenEmirKimlikleri(db: Db, g: { ara: string | null; sayfa: number; sayfaBoyu: number }): Promise<SayfaliListe<number>> {
  const l = await servis.bitenEmirler(db, { durum: null, ara: g.ara }, true, { sayfa: g.sayfa, sayfaBoyu: g.sayfaBoyu, yon: 'artan' });
  return { ...l, satirlar: l.satirlar.map((e) => e.id) };
}
export const acikAdimKalanlari = isEmri.acikAdimKalanlari;
export type { AcikAdimKalani } from './is-emri-servis.ts';
// Önceki çözücüyü döner (test geri yükler).
export const operasyonKoduCozucusu = isEmri.operasyonKoduCozucusuKaydet;
export const planlananKaynakCozucusu = isEmri.planlananKaynakCozucusuKaydet;
export type { PlanlananKaynakCozucusu } from './is-emri-servis.ts';
export type { OperasyonKoduCozucusu } from './is-emri-servis.ts';
// 4549 D3: iş emirlerinin aday makineleri tek okuma (terminal paketi aday makinede de görünür). Boş dizide sorgu atılmaz.
export async function isEmriAdayMakineleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const sonuc = new Map<number, number[]>();
  if (isEmriIdleri.length === 0) return sonuc;
  for (const a of await isEmri.adaylariOku(db, isEmriIdleri)) if (a.makineId !== null) sonuc.set(a.isEmriId, [...(sonuc.get(a.isEmriId) ?? []), a.makineId]);
  return sonuc;
}
// 4693: terminal işin gerçekten çalıştığı makineyi yazar (açık, yoksa son kapanan çalışma). Boş dizide sorgu atılmaz.
export const adimlarinCalisilanMakineleri = (db: Db, isEmriIdleri: readonly number[]): Promise<CalisilanMakine[]> =>
  (isEmriIdleri.length === 0 ? Promise.resolve([]) : calisilanMakineleriGetir(db, isEmriIdleri));
export type { CalisilanMakine };
// Arkon Hazırlık (kart #1257): rotasız emrin açık adımları, plan satırı biçiminde; plana girmez.
export const rotasizIsEmirleri = isEmri.rotasizIsEmirleri;
// Arkon iş emri paketi (kart #199 adım 1, istek 11): iş emrine kopyalanmış kontrol listesi.
export const isEmriKontrolListesi = isEmri.isEmriKontrolListesi;
// Proje maliyeti (197 a): projenin iş emirleri (iptal hariç) ve gerçekleşen işleme, ayar ve katılım süreleri.
export const projeninIsEmirleri = isEmri.projeninIsEmirleri;
// Emrin projesi (664): kimlik başına proje kimliği, tek sorgu; projesiz emir haritada yoktur.
export { emirlerinProjeleri } from './emir-projeleri/sorgular.ts';
// 5338: Üretim > Canlı'nın saha okuması. Yetki ve kapsam denetlemez, çağıran denetler.
export { islerinKatilimlari, islerinSonKullanimlari, makinelerinSonKullanimi, sonGecerliSayimlar } from './saha/sorgular.ts';
export type { IsKatilimi, IsKullanimi, SonKullanim, SonSayim } from './saha/sorgular.ts';
export { emirSiparisBaglari, planAcikEmirleri } from './sorgular.ts';
export { emirIsaretleri } from './servis.ts';
export const isEmriSureleri = isEmri.isEmriSureleri;
export type { IsEmriSuresi, ProjeIsEmri } from './is-emri-servis.ts';
export type { RotasizIsEmri } from './is-emri-servis.ts';
export const isEmriKaynagiYaz = isEmri.isEmriKaynagiYaz;
export const emirPlanBilgisiYaz = isEmri.planBilgisiYaz;
// 3244 b, 3254 a: sipariş yeniden onaylanınca bağlı ve başlamamış emirlerin teslimi yeni termine kayar (kablolama.ts bağlar).
export const emirTeslimleriniSiparisTermineKaydir = isEmri.siparisTerminiYansit;
// 4702: talepte bağlı emrin yanında bilgi olarak görünen müşteri termini (yalnız tarih).
export { emirMusteriTerminleri } from './termin-onerisi.ts';
// 5459: müşterinin malzemesi yalnız kendi müşterisinin işinde kullanılır; işin müşterileri.
export { girdiMusteriMaliUyarisi, sahibininIsiMi } from './kurallar.ts';
export { emirlerinMusterileri, emirlerinMusteriSiparisNolari, musteriDegisimiKorumasiKaydet } from './emir-musterisi.ts';
// SIP-19 (3254 a): emre bağlı sipariş kalemleri (siparişler onayı geri alınmış siparişte bunları kilitler).
// 4323 a: açık emre bağlı teslim takvimi satırları (sipariş düzenlemesi adedini değiştirmez).
export const emreBagliTakvimSatirlari = emreBagliTakvimSatirlariOku;
export async function emreBagliSiparisSatirlari(db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  return new Set((await siparisSatirlarininEmirleri(db, satirIdleri)).keys());
}
// Plan stüdyosundaki öncelik denemesi canlıya alınınca (281 a); yetki burada da aranır.
export const emirOnceligiYaz = (db: Db, kullanici: Kullanici, id: number, oncelik: number): Promise<void> => isEmri.oncelikDegistir(db, kullanici, id, oncelik, null);
export const emirPlanaAl = isEmri.planaAl;
export const emirIptalEt = isEmri.adimliIptal;

// Stok (UE12-UE14, K-080).
export const emirNolari = isEmri.emirNolari;
export const emirParcalari = isEmri.emirParcalari;
export const isEmriOzeti = isEmri.isEmriOzeti;
// 5479: çalışan adım şimdi bitirilse sonraki adımın aldığından eksik kalacak parça. Yetki denetlemez.
export async function bitisEksigi(db: Db, emirId: number, isEmriId: number): Promise<isEmri.SonrakineEksik | null> {
  const hepsi = await isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((i) => i.id === isEmriId);
  return adim?.durum === 'calisiyor' ? isEmri.sonrakineEksik(db, hepsi, adim, undefined, true) : null;
}
// Emri bütün üstleriyle kimlik sırasıyla kilitler: sayıp bitiren komut önce paylaşımlı, sonra tam kilit isteyip kardeşiyle kilitlenmesin.
export const emriUstleriyleKilitle = (db: Db, emirId: number): Promise<void> => emirleriUstleriyleKilitle(db, [emirId]);
export const adimdakiAdet = isEmri.adimdakiAdet;
export const adimGirenSiniri = isEmri.adimGirenSiniri;
export const adimdakiPay = isEmri.adimdakiPay;
export const isinHatalilari = isEmri.isinHatalilari;
export type { IsinHatalilari } from './is-emri-servis.ts';
export const adimdakiParcaKollari = isEmri.adimdakiParcaKollari;
// Toplu sürüm (2431): satın alma kalem bağları gibi listeler iş emri başına sorgu atmasın.
export const isEmriOzetleri = isEmri.isEmriOzetleri;
// 3346: SmartES gönderim rozeti; emirlerin adımları ve emrin durumu, yetki denetlemez.
export const emirAdimlari = isEmri.emirAdimlari;
export type { EmirAdimi, EmirAdimIstasyonu } from './is-emri-servis.ts';
// Plan, elle sırası olan ama artık planlanmayan iş emrinin silindiğini ya da fasona alındığını buradan anlar.
export { isEmriVarliklari } from './sorgular.ts';
// 5453: kalite kararı beklediği için görünmeyen rework ve tekrar adımları; emirAdimlari'nı ekrana döken çağıran bunları çıkarır.
export { gizliAdimlar } from './sorgular.ts';
// 1476-E: çok katmanlı emirde iş emrinin düğümü, düğüm malzemesi, rotadaki op numarası (kaynak_op_no) ve emrin patlatması; yetki denetlemez.
export { isEmriDugumleri } from './sorgular.ts';
export type { IsEmriDugumu } from './sorgular.ts';
// 1558 a: emrin açıldığı patlamış rota; Reçete ve Rota alt düğümün donmuş revizyonunu bununla bulur. Tek katmanlı emirde null; yetki denetlemez.
export { emrinPatlatmasi } from './sorgular.ts';
// 5528: plan, emrin alt düğümünü donmuş revizyonuyla dizer; toplu okuma. Tek katmanlı emir haritada yoktur; yetki denetlemez.
export async function emirlerinPatlatmalari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> {
  if (emirIdleri.length === 0) return new Map();
  return new Map((await emirlerinPatlatmalariOku(db, emirIdleri)).map((x) => [x.emirId, x.patlatmaId]));
}
// CNC kurulum (266 a): açık iş emirleri; yetki denetlemez, çağıran korur.
export { acikIsEmirleri, acikIsEmri } from './sorgular.ts';
export type { AcikIsEmri } from './sorgular.ts';
// Hazırlık durdurucuları (120-122 a, denetim #14): maddenin sahibi durumunu verir, bağı kablolama.ts kurar (sahipler bu modülü okur).
export const cncHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('cnc', c); };
export const cizimHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('cizim', c); };
// Paket yayını (2227): iş emri başına; başlatma kancası sormaz, reddi Arkon verir (2189-1 a).
export const yayinHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('yayin', c); };
// 3494-3 a: iş emrine özel madde emrin hazırlık listesindedir ("Hazırlık talimatı" sütunu); Üretim Hazırlık bu uçlarla yazar.
export {
  type ElleMaddeSatiri,
  elleMaddeBul,
  elleMaddeEkle,
  elleMaddeOlayiEkle,
  elleMaddeler,
} from './elle-madde.ts';
// 2893-4 a: aparat ve ölçü aleti listesi rota'nın iş emri kopyasındadır; çözücüleri rota verir.
export const aparatHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('aparat', c); };
export const olcuAletiHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('olcu-aleti', c); };
// 2893 D2: Adım Durumu'nun açık tedarik okuması (satın alma verir).
export { tedarikCozucusuKaydet as adimTedarikCozucusu } from './adim-durumu.ts';
// 4711: üretim lotlarının malzeme kartı basıldı mı (Etiket Merkezi verir); hazırlık listesi gösterir.
export { malzemeKartiCozucusuKaydet as emirMalzemeKartiCozucusu } from './adim-durumu.ts';
// 5363: iş terminalde mi (Arkon verir); Hazırlık listesi ve Adım Durumu okur.
export { terminalHalleriCozucusuKaydet as terminalHalleriCozucusu } from './adim-durumu.ts';
// 4668 D1: fason adımının verilmiş siparişi ve tedarikçisi (satın alma) -> Üretim akışı fason satırı önerisi.
export { fasonSiparisCozucusuKaydet as fasonSiparisCozucusu } from './fason-siparis.ts';
// 3249-2 a: Adım Durumu'nun "Şablona da ekle" hedefi (rota); bağı kablolama.ts kurar.
export { sablonOzetleyiciKaydet, sablonaEkleyiciKaydet } from './adim-durumu.ts';
export type { EmirTedarikSatiri, TedarikCozucusu } from './adim-durumu.ts';
// 4293-2: emirlerin güncel son durum notu (Kokpit'in emir notları). Yetki denetlemez; çağıran ADIM_DURUMU_OKUMA_ISLEMLERI ile süzer.
export { emirlerinSonDurumu } from './adim-durumu.ts';
// Uyaran maddeler (2146-1 a): eksikken iş başlar; makine durumu bu modülde çözülür (hazirlik.ts).
export const rotaHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('rota', c); };
export const malzemeHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('malzeme', c); };
export const takimHazirlikCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('takim-omru', c); };
// 3968 a: talimat okuma defteri Reçete ve Rota'dadır; okuyucu ve yazıcı kablolama.ts'te bağlanır. talimatOkumalari takip tablosunun
// ipucudur (kim, ne zaman); talimatsız iş emri haritada yoktur. Yetki denetlemez.
export {
  talimatOkumaOkuyucusuKaydet,
  talimatOkumaYazicisiKaydet,
  talimatOkumalari,
} from './talimat-okuma.ts';
export type {
  TalimatKunyesi,
  TalimatOkumaIstegi,
  TalimatOkumaOkuyucusu,
  TalimatOkumaYazicisi,
  TalimatOkumasi,
} from './talimat-okuma.ts';
// 3983: emre sabitlenen şartnameyi terminal gösterir; okuyucu Reçete ve Rota'dan kablolama.ts'te bağlanır.
export { sartnameOkuyucusuKaydet } from './sartname-okuma.ts';
export type { SartnameOkuyucusu } from './sartname-okuma.ts';
export type { SabitSartname } from './kurallar.ts';
// 3199 (D): plan işin içine özel takım değişimi koyduysa; çözücüsü plan.
export const takimHazirlaCozucusu = (c: HazirlikCozucusu | null): void => { hazirlikCozucusuKaydet('takim-hazirla', c); };
export type { HazirlikCozucusu };
// Onaylı kapanış (1072 a, 1074 a): dış maddenin sahibi durumunu verir, bağı kablolama.ts kurar. Kayıtsız ya da null dönen madde 'bilinmiyor'dur
// ve durdurmaz; yalnız 'eksik' durdurur, müdür gerekçeyle muaf tutabilir (1076 a).
export const olcumKapanisCozucusu = (c: KapanisCozucusu | null): void => { kapanisCozucusuKaydet('olcum', c); };
export const izlenebilirlikKapanisCozucusu = (c: KapanisCozucusu | null): void => { kapanisCozucusuKaydet('izlenebilirlik', c); };
export const fasonKapanisCozucusu = (c: KapanisCozucusu | null): void => { kapanisCozucusuKaydet('fason', c); };
export const stokKapanisCozucusu = (c: KapanisCozucusu | null): void => { kapanisCozucusuKaydet('stok', c); };
export const sevkiyatKapanisCozucusu = (c: KapanisCozucusu | null): void => { kapanisCozucusuKaydet('sevkiyat', c); };
export const ncrKapanisCozucusu = (c: KapanisCozucusu | null): void => { kapanisCozucusuKaydet('ncr', c); };
export type { KapanisCozucusu };
// Kapanış sonucu (1082 a): reçete-rota ve etiket kendi emir okumalarına buradan alır; yetki denetlemez, çağıran korur.
export { bekleyenHatalilar, kapanisSonuclari } from './kapanis.ts';
export type { BekleyenHatali } from './kurallar.ts';
// 5007: sayılmış parçanın sayımının düşürüleceği yer ve sıra; yalnız okur, yetki denetlemez.
export { sayimDusmeYolu, type SayimDusmeYolu } from './sayim-yolu.ts';
// Gerçekleşen süreler (plan ve rota karşılaştırması için): brüt ve net birim süre, hazırlık, 1'er giriş dizisi.
export const isEmriSureOzeti = (db: Db, isEmriId: number): Promise<SureOzetiCevabi> => servis.isEmriSureOzeti(db, isEmriId);
export const partiKomutuReddi = isEmri.partiKomutuReddi;
export const uretimEmriOzeti = isEmri.uretimEmriOzeti;
export const emrinParcaRevizyonu = isEmri.emrinParcaRevizyonu;
export const uretimEmriOzetleri = isEmri.uretimEmriOzetleri;
export const emirHurdalari = isEmri.emirHurdalari;
export type { EmirHurdasi } from './is-emri-servis.ts';
export const fasonHareketiOzeti = isEmri.fasonHareketiOzeti;
export const donmusFasonGidisleri = isEmri.donmusFasonGidisleri;
export const fasonDonusuKaydet = isEmri.fasonDonusuKaydet;
export const fasonFirmadaki = isEmri.fasonFirmadaki;
export const fasonGidisKaynagi = isEmri.fasonGidisKaynagi;
export const fasonDonusuBeklenir = isEmri.fasonDonusuBeklenir;
// 4827: dönüşte firmadaki açık adedi aşan girişin bildirimi. Sahibi fason sayacıyla aynı yerdir; stok, dönüşü yazdığı işlemde yazar.
export const fasonDonusAcigi = isEmri.fasonDonusAcigi;
export {
  fasonFazlaBildirimiEkle as fasonFazlaBildir,
  fasonFazlaBildirimleri,
  fasonFazlaKabulleriEkle as fasonFazlalariKabulEt,
  fasonFazlaKayitlari,
} from './sorgular.ts';
export type { FasonFazlaKaydi } from './sorgular.ts';
// 3708: kaynağında muayene ve kontrolsüz geçişte fason adımını sonraki firmaya aktarım kaydıyla kapatır (stok hareketi yok).
export const fasonAktarimiKaydet = isEmri.fasonAktarimiKaydet;
export const fasonYoluOku = isEmri.fasonYoluOku;
// 4298: geçiş öncesi (eski kontrol modelli) emri kuran testler içindir; uygulama kodu çağırmaz.
export const testAcilisKontrolModeli = isEmri.testAcilisKontrolModeli;
export type { FasonYolu } from '#paylasilan/fason-kontrol.ts';
// Sevkiyat Tüm işler (960): depo çıkışı fason gidişini emre yazar (aynı transaction); yetki denetlemez, çağıran korur.
export const fasonGidisYaz = isEmri.fasonGidisYaz;
// 4298 (D4 f): doğrudan sevk (mal kabul girişi + sonraki firmaya gidiş, tek işlem); yetki denetlemez, çağıran korur.
export const dogrudanSevkHedefi = isEmri.dogrudanSevkHedefi;
export const fasonGidisiDogrudan = isEmri.fasonGidisiDogrudan;
// 4477: fason adımı karantinaya (GKK) mı dönüyor; Kalite Merkezi tamamlama reddinde okur.
export const karantinaGkkAdimiMi = isEmri.karantinaGkkAdimiMi;
// 3809: otomatik kontrol adımları Kalite Merkezi'nin kararıyla yürür. Fason GKK kararı (stok yazdıktan sonra) GKK adımına sağlam ekler, bekleyen
// kalmayınca adımı kapatır; kaynağında muayene onayı belge kapısından geçer ve 3708 kuralıyla adımı kapatır. Listeler Kalite Merkezi'nin
// Giriş kontrolü ekranı içindir. Çağıranın transaction'ında yürür; fasonGkkKarariniIsle yetki denetlemez (çağıran korur).
export {
  type FasonGkkBaglami,
  type KaynaktaMuayeneGorevi,
  fasonEmirleriniKilitle,
  fasonEmriniKilitle,
  fasonGkkAnahtari,
  fasonGkkBaglamlari,
  fasonGkkKarariniIsle,
  fasonKarariAcikMi,
  fasonSaglaminiYaz,
  kaynaktaMuayeneGorevleri,
  kaynaktaMuayeneOnayla,
} from './kontrol-adimi.ts';
// 5526: rotada tanımlı, kararı bitmemiş kaynağında muayeneler (Kalite Merkezi giriş kontrolü listesi); kişinin iş merkezi kısıtı uygulanır.
export { acikMuayeneListesi } from './kaynakta-muayene/servis.ts';
// 5526: firmada ret edilen parçanın stok ve uygunsuzluk yolu (kablolama) ile uygunsuzluğu kapanınca muayeneye dönüşü.
export { firmadaRetCozucusuKaydet, type FirmadaRetIslemi } from './kaynakta-muayene/ret-cozucusu.ts';
// 5526: işin bölünmesi, dağıtılması, birleşmesi ve iptali açık randevuyu taşır ya da kapatır (kablolama).
export { birlesmeyleRandevu, bolunmeyleRandevu, dagitimlaRandevu, iptalleRandevu } from './kaynakta-muayene/olaylar.ts';
export { firmadakiMuayeneler, muayeneninFasonAdimi, muayeneRetiSerbest } from './kaynakta-muayene/firmada.ts';
// Satın alma dış operasyonlar (#542 U3); yetki denetlemez, çağıran korur.
export const fasonIsEmirleri = isEmri.fasonIsEmirleri;
// 3703, 4697: adımın öncülü var mı ve bitmemiş fason adımı mı (Arkon terminalinin mal kabul adımı türü ve etiket penceresi); yetki denetlemez.
export const adimOnculBilgileri = isEmri.adimOnculBilgileri;
// 2874-1 a: fason siparişi verilince tedarikçi firmasız fason adıma yazılır; yetki denetlemez, çağıran (satın alma sipariş yazması) korur.
export const fasonFirmasiniSiparistenYaz = isEmri.fasonFirmasiniSiparistenYaz;
export type { FasonIsEmri } from './is-emri-servis.ts';
// Sevkiyat Tüm işler (960): fason adımının sırası ve gidebilecek adedi; yetki denetlemez, çağıran korur.
export const fasonGonderimleri = isEmri.fasonGonderimleri;
// 4827: gönderilebilenden fazla giden fason adımlar; satın alma siparişinde gösterir.
export const fasonGidisFazlalari = isEmri.fasonGidisFazlalari;
export { fazlaBildirimiOzeti } from './kurallar.ts';
export type { FasonGonderimi } from './is-emri-servis.ts';
// 4708: siparişin fason sekmesi ve stokun dönüş belgesi eşliği; yetki denetlemez, çağıran korur.
export { fasondaAdet, siradakiIsEmri } from './kurallar.ts';
export { fasonParcaHalleri } from './fason-parca-hali.ts';
export { donenParcaHali, donmemisParcaHali } from './kurallar.ts';
export {
  type SonKayit,
  adimaGelenSonUretim,
  emirlerinSonUretimi,
  sonFasonGidisleri,
} from './son-uretim.ts';
export {
  type FasonHareketiSatiri,
  acikFasonAdimlari,
  fasonDonusIslemleri,
  fasonHareketleriGetir,
} from './sorgular.ts';
export const fasonOzeti = isEmri.fasonOzeti;
// Fason iş emri belgesi (FİE): stok depo çıkışında basar; yetki denetlemez, çağıran korur. Fason olmayan adımda null, iptal emirde CAKISMA.
export const fasonIsEmriBelgesi = isEmri.fasonIsEmriBelgesi;
export type { FasonIsEmriBelgesi } from './is-emri-servis.ts';
// Satın almanın fason süresi tahmini (CA-2) geçmişi buradan okur; yetki denetlemez, çağıran korur. Süre = sonDonus - ilkGidis.
export const fasonGecmisi = isEmri.fasonGecmisi;
export type { FasonGecmisSatiri } from './sorgular.ts';

// Stok ve plan (EK "Malzeme ihtiyacı", "Stok ve tamamlama"): emrin brüt malzeme ihtiyacı; net ihtiyaç ve eksikler stoğu okuyan tarafta.
export const emirMalzemeIhtiyaci = isEmri.emirMalzemeIhtiyaci;
// 3437-3b-3b: satın almanın alternatifle verdiği sipariş emrin bileşenini alternatif karta geçirir (ve iptalde geri alır). Yetki denetlemez;
// çağıran (satın alma sipariş işlemi) korur. Kayıt kalıcıdır: bileşen yeniden yazılsa da ikame korunur.
export const bilesenIkamesiYap = isEmri.bilesenIkamesiYap;
export const bilesenIkamesiGeriAl = isEmri.bilesenIkamesiGeriAl;
export const bilesenIkameleri = isEmri.bilesenIkameleri;
export const sevkIcinEmriKilitle = isEmri.sevkIcinEmriKilitle;
export const ikameIcinEmriKilitle = isEmri.ikameIcinEmriKilitle;
export type { BilesenIkamesi, IkameKarti } from './sorgular.ts';
// 4280 D4 (madde 11, Risk e3): satın alma siparişinden doğan ikame set kartında koşulu emrin bağlamıyla yeniden denetler; geçmezse
// ya da onay bulunmazsa ikame yapılmaz ve nedeni döner. Yetki denetlemez; emir çağırandan önce kilitlenir (ikameIcinEmriKilitle).
export { kosulluIkameYap, type KosulluIkameSonucu } from './alternatif-secimi/servis.ts';
// Emirde elle alternatif seçimi ana ve alternatif kartın emirdeki kullanımını (net sarf + ayrılan) stoktan sorar (kablolama bağlar).
export {
  type EmirAlternatifSiparisleri,
  type IkameKullanimCozucusu,
  type PpapDurumuCozucusu,
  alternatifCozuculeriBagli,
  emirAlternatifSiparisleriKaydet as emirAlternatifSiparisleriCozucusu,
  ikameKullanimCozucusuKaydet as ikameKullanimCozucusu,
  ppapDurumuCozucusuKaydet as ppapDurumuCozucusu,
} from './alternatif-secimi/servis.ts';
export const emirlerinMalzemeIhtiyaci = isEmri.emirlerinMalzemeIhtiyaci;
export const emirlerinFiresizIhtiyaci = isEmri.emirlerinFiresizIhtiyaci;
// 4722: hatalı parça kolunda malzemesi parçanın kendisi olan adım; depo o adıma yeniden malzeme vermez.
export {
  birakilanHataliKollari,
  type UsttenAlanKol,
  adimKokleri,
  adimdaAyrilanHatalilar,
  emirdeKalanHataliAdetleri,
  araAdimKokleri,
  bolunmeAileleri,
  bolunmeAilesi,
  bekleyenHataliKollari,
  hataliKararlariGetir,
  hataliKolKararlari,
  hataliKolKokleri,
  hataliKolTekrarlari,
  hurdaKararlari,
  reddedilenHatalilar,
  istekiAdimlar,
  kapananAileler,
  kollarVeAltlari,
  kollarinDallari,
  parcaninUgramadigiAdimlar,
  parcayiBirakanEmirler,
  parcayiUsttenAlanKollar,
  type AdetOlayi,
  adetOlaylari,
  planlamaKollari,
  planlamaKoluVar,
  planlamaKollarininUstleri,
  planlamaUstleri,
} from './sorgular/kapanis/sorgular.ts';

// Stok, emrin refakat kartlarına (Arkon kart listesi) sayılanı ve sınırı buradan alır; kartla verilen miktarı kendisi verir. Yetki denetlemez.
export const refakatKartiSayimlari = isEmri.refakatKartiSayimlari;
export type { KartSayimi, KartDagilimi } from './is-emri-servis.ts';

// Malzeme · Teslim (kart #1208): kişinin açık işinin istasyonu, "nereden" kendiliğinden dolsun diye. Yetki denetlemez.
export const acikIstasyon = (db: Db, kisiId: number): Promise<number | null> => kisininAcikIstasyonu(db, kisiId);
export type { KisiAcikIsSatiri as KisiAcikIs } from './sorgular.ts';
export const kisininAcikIsleri = (db: Db, kisiId: number): Promise<KisiAcikIsSatiri[]> => kisininAcikIsleriGetir(db, kisiId);

// Sağlam ve hurda sayım olayı (kart #1289): sayım yazan her komut (terminal, Arkon) farkı sayımla aynı işlemde dinleyicilere verir.
// Stok kendi dinleyicisini kaydeder; stok bu modülü okuduğu için çağrı bu yönde kurulur (modül döngüsü olmaz).
export {
  hurdaSayimDinle,
  kaliteKarariDinle,
  saglamSayimDinle,
  stokYansimasiDinle,
} from './sayim-olayi.ts';
export { hataliLotlariCozucusuKaydet, type HataliLotlariCozucusu } from './hatali-parca.ts';
// 5349: hatalı parçanın kaliteye teslimi stoktadır; kayıt bilgisini buradan alır, kilidini, geri alma engelini ve yerini buraya bağlar.
export { type HataliKaydiKarari, hataliSonrakiCozucusuKaydet, type KararIlerletici, reworkGonderimineKilitle } from './hatali-parca.ts';
export { type HataliTeslimBilgisi, hataliIptalEngeliKaydet, hataliTeslimKilidiKaydet, hataliTeslimeKilitle, hataliYerleriCozucusuKaydet } from './hatali-parca.ts';
export { fasonGkkReddiCozucusuKaydet, type FasonGkkReddiCozucusu } from './telafi.ts';
export {
  type KarantinaCozucusu,
  type KarantinaIstegi,
  type KarantinaKarariCozucusu,
  type KarantinaKarariIstegi,
  karantinaBolmeCozucusuKaydet,
  karantinaCozucusuKaydet,
  karantinaIptalCozucusuKaydet,
  karantinaKarariCozucusuKaydet,
} from './hatali-parca.ts';
export type { LotSoyuBagi } from './lot-siniri-kurallar.ts';
export {
  type LotluSayimCozucusu,
  type SayimEmriCozucusu,
  type SayimLotuCozucusu,
  lotSoyuCozucusuKaydet,
  lotluSayimCozucusuKaydet,
  sayimEmriCozucusuKaydet,
  sayimLotuCozucusuKaydet,
} from './sayim-olayi.ts';
// 4514 b: adımların stoğa yansıyanı (dolu olanlar; boş = sayılan). Stok, öncülün ve kardeş dalın sayılanı yerine bunu okur.
export { type KararAni, kararAnlari, stogaYansiyanlariGetir as stogaYansiyanlari } from './sorgular.ts';
// 5401: işin parçalarının geçtiği adımlar ve beklediği kararlar, sayım satırlarından. Stok yerini ve kalitesini bilir, hangi kararı beklediğini bilmez.
export { adimGecisi, hesapKokleri, karariBeklenenler, kartNumaralariCozucusuKaydet, type KartNumaralariCozucusu } from './adim-gecisi.ts';
export { sonAdimaSartliGelen } from './sartli-gelen.ts';
export { AdimGecisi, type DonenParca, type KalanKarar, type SayilanParca, type StoktaDuran, type YerHali } from './adim-gecisi-kurallar.ts';
// 4877 D3c: sınır dışı ölçümde parçanın sağlamdan kalite kararına ayrılması ve ayrılanın kararı; ölçümün sahibi Kalite Merkezi çağırır, stok
// yarısını aynı işlemde kendisi yürütür. Yetkiyi çağıranın ucu denetler.
export {
  ayrilaniHataliKaydet, ayrilaniSonuclandir, olcumAyirmasiIcinKilitle, olcumAyirmasiOkumasi, sayimlariAyir, type OlcumAyirmasiOkumasi,
} from './olcum-ayirmasi.ts';
export { acikAyrilanlar, ayrilanliAdimlar, ayrilanSatirlari, kararBekleyenSatirlari as ilkParcaBekleyenSayimlari, sayilanMakineler, type AyrilabilirSayim, type AyrilanSatiri } from './sorgular.ts';
export { ayirmaKaydiCozucusuKaydet, type AyirmaKaydiCozucusu, olcumAyirmasiCozucusuKaydet, type OlcumAyirmasiCozucusu } from './sayim-olayi.ts';
// Başlatma denetimi (kart #1289, karar 110 b): stok, adımın girdisi istasyonda yoksa eksiği istek olarak açar ve uyarı döner; denetçisini
// kendisi kaydeder.
export { baslatmaDenetle } from './baslatma-denetimi.ts';
export { ornekGirdiGetiriciKaydet } from './ornek-veri.ts';
export type { BaslatmaDenetimi, BaslatmaKarti, BaslatmaOlayi } from './baslatma-denetimi.ts';
export type {
  HurdaSayimDinleyicisi,
  HurdaSayimOlayi,
  KaliteKarariDinleyicisi,
  KaliteKarariOlayi,
  ParcaninAdimi,
  SaglamSayimDinleyicisi,
  SaglamSayimOlayi,
} from './sayim-olayi.ts';

// Emir bitti ve fason hareketi olayları (kart #1310): sevkiyat bekleme listesine ve sevkiyat işine, stok fason konumlarına yazar.
// Dinleyiciler kendini kaydeder; çağrı sayım olayıyla aynı yönde kurulur (modül döngüsü olmaz).
export {
  emirAcildiDinle,
  emirBekletmesiDegistiDinle,
  emirBirlestiDinle,
  emirBittiDinle,
  emirBolunduDinle,
  emirDagitildiDinle,
  emirIptalDinle,
  fasonHareketiDinle,
  hazirlikTamamlandiDinle,
  isEmirleriDegistiDinle,
  isEmriKopyalandiDinle,
  kolAdimlariDegistiDinle,
  kolGeriAlindiDinle,
} from './emir-olaylari.ts';
// Adım bitti (2497): terminalde çalışan iş emri bitince aynı işlemde; dinleyicinin reddi bitirmeyi geri alır.
import type { AyirmaSonucu } from './emir-olaylari.ts';
export type { AyirmaSonucu, BolmeLotSecimi } from './emir-olaylari.ts';
export {
  adimBittiDinle,
  adimYenidenAcildiDinle,
  ayirmayiGeriVerenKaydet,
  fasonTamamlandiDinle,
  sayilmisAyrildiDinle,
} from './emir-olaylari.ts';
// 4410: fason gidişinin ters kaydı; stok, sevkiyat ve plan aynı işlemde yansıtır, reddi düzeltmeyi geri alır.
export { fasonGidisiDuzeltildiDinle } from './emir-olaylari.ts';
// Firması seçilmeden gidişi yazılmış fasonun firması seçildi; stok aynı işlemde yansıtır, reddi firma seçimini geri alır.
export { fasonFirmasiSecildiDinle } from './emir-olaylari.ts';
export type { FasonFirmasiSecildiOlayi } from './emir-olaylari.ts';
export type {
  FasonGidisiDuzeltildiDinleyicisi,
  FasonGidisiDuzeltildiOlayi,
} from './emir-olaylari.ts';
export type {
  AdimBittiDinleyicisi,
  AdimBittiOlayi,
  FasonTamamlandiDinleyicisi,
  FasonTamamlandiOlayi,
} from './emir-olaylari.ts';
export type {
  EmirBittiDinleyicisi,
  EmirBittiOlayi,
  EmirIptalDinleyicisi,
  EmirIptalOlayi,
  FasonHareketiDinleyicisi,
  FasonHareketiOlayi,
  HazirlikTamamlandiDinleyicisi,
  HazirlikTamamlandiOlayi,
  IsEmriKopyalandiDinleyicisi,
  IsEmriKopyalandiOlayi,
} from './emir-olaylari.ts';

// Akış Süresi (kart #1338): emrin iş emirleri, terminal olayları, sayımları ve fason hareketleri zaman sırasıyla; yalnız okuma,
// yetki denetlemez (çağıran korur). Emir yoksa null. Fasonda gidişin hurdası yoktur (null).
export interface EmirAkisKaydi {
  emir: AkisEmirSatiri;
  isEmirleri: AkisIsEmriSatiri[];
  olaylar: AkisOlaySatiri[];
  kullanimlar: AkisKullanimSatiri[];
  sayimlar: AkisSayimSatiri[];
  fason: AkisFasonSatiri[];
  // 4851: SmartES'in başlattığı adımın tezgâhta olmadığı aralıklar (süre özeti bunları düşer).
  tezgahsiz: { isEmriId: number; bas: string; bitis: string | null }[];
  // Başlamadan önceki hazırlık duruşları (5344): açık olanda bitis null; hazırlık süresinden düşülür.
  hazirlikDuruslari: HazirlikDurusuSatiri[];
  // Emrin başlamasını yalnız günüyle yazılmış bir giriş verdi (elle ya da Geçmiş giriş): saati bilinmez.
  baslamaGunlu: boolean;
}
// İş emri süre özetinin saf hesabı: Akış Süresi refakat kartının adımdaki penceresini ve sayımlarını aynı kuralla ölçer (kart #708).
export { isEmriSureOzeti as sureOzetiHesapla, netHazirlikMs } from './kurallar.ts';
export type { SureGirdisi, SureOzeti } from './kurallar.ts';
export async function emirAkisKaydi(db: Db, emirId: number): Promise<EmirAkisKaydi | null> {
  const satir = await akisEmriGetir(db, emirId);
  if (satir === null) return null;
  // Sırayla: işlem içindeki tek bağlantıda sorgular eşzamanlı koşamaz.
  const gizli = await gizliAdimlar(db, [emirId]);
  const isEmirleri = (await akisIsEmirleriGetir(db, emirId)).filter((i) => !gizli.has(i.id));
  const { durum, baslama } = adimlardanGorunum({ ...satir, saglamAdet: null }, isEmirleri.map((i) => ({ ...i, saglamAdet: null })));
  return {
    emir: { ...satir, durum, baslama }, isEmirleri, olaylar: await akisOlaylariGetir(db, emirId),
    kullanimlar: await akisKullanimlariGetir(db, isEmirleri.map((i) => i.id)),
    sayimlar: await akisSayimlariGetir(db, emirId), fason: await akisFasonGetir(db, emirId),
    tezgahsiz: await tezgahsizAraliklarGetir(db, isEmirleri.map((i) => i.id)),
    hazirlikDuruslari: await hazirlikDuruslariGetir(db, isEmirleri.map((i) => i.id)),
    baslamaGunlu: baslamaGunluMu(baslama, await gunluBaslamalariGetir(db, emirId)),
  };
}

// Terminal üretim girişinin stok yansıması (sayım olayıyla aynı işlemde stok okur): adımın yeri, girdileri (bir adet için reçete miktarı)
// ve emrin taşıdığı malzeme (statü kuralı: ilk adımın ilk girdisi). İş emri yoksa null. Yetki denetlemez.
export interface AdimUretimBilgisi {
  uretimEmriId: number;
  opNo: number;
  // Emirde bu adımdan önceki adımlar, sırayla; ilk adımda boş. Dış kontrol adımları yoktur: parça fasonun hâlinde sürer (4368).
  oncekiOpNolari: number[];
  // 5470: oncekiOpNolari ile aynı sırada, o operasyonda malzeme yazılı mı.
  oncekiMalzemeli: boolean[];
  // 1348 a: dallı emirde adımın öncülleri (op no, sırayla; boş: dal başı); 1248 öncesi emirde null (sıra kuralı geçerli).
  onculOpNolari: number[] | null;
  // Emrin bütün adımları sırayla; stok her dalın taşıdığı malzemeyi bundan çözer (dal: Reçete ve Rota statü kuralındaki dal geçişi).
  // adetCarpani: 1257 a dal çarpanı (boş: 1); birleştirmede gelen parça adedi adimAdetleri'ndeki oranla.
  // Bölünmüş dallı işte zincir üst emirde yapılmış adımlarla başlar (miras; 5019).
  emirAdimlari: StokZinciriAdimi[];
  sonAdim: boolean;
  // 4641 D3: hatalı parçanın kalite ya da rework adımı; sağlam sayımı stok yazmaz (parçanın hâli değişmez), hurdası yazar.
  zincirDisi: boolean;
  // Sayımı hatalı adımın yerine geçen adımda (kabul kararının kalite adımı, emirdeki tekrar adımı) hatalı adımın op numarası.
  yerineOpNo: number | null;
  girdiler: { malzemeNo: number; miktar: string }[];
  tasinan: { malzemeNo: number; miktar: string } | null;
  // 1205: adım fason adımının arkasındaki GKK ise o fason iş emri (girdisi karantinadaki fason dönüşü), değilse null.
  gkkFasonIsEmriId: number | null;
}
export async function adimUretimBilgisi(db: Db, isEmriId: number): Promise<AdimUretimBilgisi | null> {
  const a = await adimUretimSatiriGetir(db, isEmriId);
  if (a === null) return null;
  const hepsi = await isEmirleriGetir(db, [a.uretimEmriId]);
  const adim = hepsi.find((i) => i.id === isEmriId);
  const fason = adim === undefined ? null : await isEmri.gkkFasonuBul(db, hepsi, adim);
  const { girdiIsEmriId, ...b } = a;
  const emirAdimlari = stokZinciri(await zincirAdimlariGetir(db, [a.uretimEmriId]), isEmriId);
  return {
    ...b, onculOpNolari: emirAdimlari.find((x) => x.opNo === a.opNo)?.onculOpNolari ?? null, girdiler: await adimGirdileriGetir(db, girdiIsEmriId), tasinan: await tasinanGirdiGetir(db, a.uretimEmriId), gkkFasonIsEmriId: fason?.id ?? null,
    emirAdimlari,
  };
}

// 1476-C: çok katmanlı emirde adımın düğümü; stok statüyü ve çıktıyı emrin ürününün değil düğümün malzemesi ve rotadaki op numarasıyla
// çözer. Anahtar emir içindeki op numarasıdır; tek katmanlı emirde harita boştur. Yetki denetlemez.
// dugumSonu: alt düğümün son adımı; çıktısı düğümün malzemesidir ve tüketen üst adıma gider (1482 a).
export interface AdimDugumu { dugum: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string; dugumSonu: boolean }
export async function emirDugumleri(db: Db, uretimEmriId: number, zincirle = false): Promise<Map<number, AdimDugumu>> {
  return (await isEmri.emirlerinDugumleri(db, [uretimEmriId], zincirle)).get(uretimEmriId) ?? new Map<number, AdimDugumu>();
}
// 5199: stok, hatalı parçanın çektiğini malzemeyi isteyen adıma yazar. Yetki denetlemez.
export { hataliAdimlarinAsilOpNosu } from './sorgular.ts';
// 4335: stok, emrin sarfında ve fason dönüşünü almasında üste birleşmiş kolların partisini de emrinki sayar (kolun parçası birleşmede
// üstte sürer). Yetki denetlemez.
export {
  adimdaKatilmisKollar,
  ayrildigiKardesKol,
  birlesmeBaglari,
  birlesmeHedefleri,
  birlesmisKolKimlikleri as emrinBirlesmisKollari,
} from './sorgular.ts';
// Toplu biçimi: kolu olmayan emir haritada yoktur.
export async function emirlerinBirlesmisKollari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const m = new Map<number, number[]>();
  for (const { emirId, kolId } of await birlesmisKollar(db, emirIdleri)) m.set(emirId, [...(m.get(emirId) ?? []), kolId]);
  return m;
}
// 4753: katılmış kolun parçası ve lotu katıldığı emrindir. Birleşmemiş emir haritada yoktur.
export const emirlerinKatildigi = async (db: Db, emirIdleri: readonly number[]): Promise<Map<number, { emirId: number; opNo: number | null }>> =>
  new Map((await katildigiEmirler(db, emirIdleri)).map(({ id, ...k }) => [id, k]));
export {
  type EmirSoyu,
  besleyenIsler,
  emirSoylari,
  emirleriBeklemedenPaylas,
  emirleriPaylas as lotBirlesmesiIcinEmirleriKilitle,
  emirleriStoktanOnceKilitle,
  emriStoktanOnceKilitle,
  ustleriPaylas,
  ustleriyleStoktanOnceKilitle,
} from './sorgular/ust-emir/sorgular.ts';
// Stok lot izi: düşümü başka emirde kalan (bölünen, birleşen) parçanın emirleri. Yetki denetlemez.
export { emirlerinHammaddeleri, parcaninEmirleri, parcaninEmirleriAyri } from './sorgular.ts';
// 5019: bölünen işin adımına parçasını üst emirden veren öncül adımlar. Bölünmemiş ya da doğrusal rotalı işte boştur.
export async function usttenGelenOnculler(db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number }[]): Promise<{ isEmriId: number; oncul: { isEmriId: number; uretimEmriId: number } }[]> {
  if (adimlar.length === 0) return [];
  const satirlar = await zincirAdimlariGetir(db, adimlar.map((a) => a.uretimEmriId));
  return adimlar.flatMap((a) => mirasOnculleri(satirlar.filter((z) => z.kokEmirId === a.uretimEmriId), a.isEmriId).map((oncul) => ({ isEmriId: a.isEmriId, oncul })));
}
// 1868: adimUretimBilgisi ve emirDugumleri'nin toplu biçimi (stok Teslim al, istasyondaki her adım için tek okuma).
export const { adimUretimBilgileri, emirlerinDugumleri, emirlerinAdimIstasyonlari, emirlerinTasinanGirdisi } = isEmri;

// Plan, rotadan önizlediği emirde de aynı fason varsayılanını kullanır.
export { FASON_VARSAYILAN_GUN } from './kurallar.ts';
// 1527: emri açılmamış rotanın adım adetleri (planın deneme emri, satış teklifi); plan dal çarpanını kendisi uygulamaz.
export { rotadanAdimAdetleri } from './kurallar.ts';
// 2311 S5: plan işi başlatılabilirliği terminalin yetkinlik kurallarıyla (UE20, 2046 a) ölçer; iki yer ayrı hüküm vermesin.
export { baslatmaYetkinlikIhlali, makineYetkinlikIhlali } from './kurallar.ts';

// Kalite Merkezi emir numarasıyla gelen kaydı emre bağlar: numaradan kimlik; bulunamayan numara haritada yok.
export { emirIdleri } from './sorgular.ts';
// 3755: emre sabitlenen parça (çizim) revizyonu. Okuma: emir başına kod (gösterim kuralıyla) ya da null; tek kural ve karşılaştırma
// ("R00" ile "00" aynıdır) buradan. Rota revizyonunun yürürlük anı kablolamada rotadan bağlanır. Yetki denetlemez.
export {
  acikEmirlerinCizimleri,
  emirlerinBaskiRevizyonlari,
  emirlerinParcaRevizyonlari,
  rotaKunyeCozucusuKaydet,
  rotaYururlukCozucusuKaydet,
} from './parca-revizyonu.ts';
export type { EmrinParcaRevizyonu } from './parca-revizyonu.ts';
export { ayniParcaRevizyonuMu, parcaRevizyonuMetni } from './kurallar.ts';
// Etiket Merkezi refakat kartını basar: uçtaki kartla aynı veri. Yetki denetlemez, çağıran kendi ucunda denetler; iptal emirde CAKISMA.
export const refakatKarti = (db: Db, emirId: number): Promise<RefakatKartiCevabi> => isEmri.refakatKarti(db, emirId);
// Refakat kartları listesi (3716): basım denetimi olmadan emir özeti; iptal emir `iptal: true` ile gelir, okunamayan emir null.
export const refakatEmirOzeti = (db: Db, emirId: number): Promise<isEmri.RefakatEmirOzeti | null> => isEmri.refakatEmirOzeti(db, emirId);

// Ana sayfanın makine kartları: işi süren ya da işi o makinede duran makineler; işi olmayan makine haritada yoktur. Yetki denetlemez, çağıran korur.
import type { MakineIsDurumu } from './sorgular.ts';
export type { MakineIsDurumu };
export const makineIsDurumlari = async (db: Db, makineIdleri: readonly number[]): Promise<Map<number, MakineIsDurumu>> =>
  new Map(makineIdleri.length === 0 ? [] : (await makineIsDurumlariGetir(db, [...new Set(makineIdleri)])).map((r) => [r.makineId, r.durum]));

// İstasyon kapatılırken gösterilen açık işler (4967); yetki denetlemez, çağıran korur.
export type { IstasyonAcikIsi } from './sorgular.ts';
export const istasyonlarinAcikIsleri = (db: Db, istasyonIdleri: readonly number[]): Promise<IstasyonAcikIsi[]> =>
  (istasyonIdleri.length === 0 ? Promise.resolve([]) : istasyonlarinAcikIsleriGetir(db, istasyonIdleri));

// Neden listesinin kullanım sütunu (4967): duruşta kayıt sayısı, hurdada net parça. Kullanılmamış neden listede yoktur.
export async function nedenKullanimlari(db: Db, gun: number): Promise<{ durus: { nedenId: number; adet: number }[]; hurda: { nedenId: number; adet: number }[] }> {
  return {
    durus: (await durusSureleriGetir(db, gun)).map(({ nedenId, adet }) => ({ nedenId, adet })),
    hurda: await hurdaNedeniAdetleriGetir(db, gun),
  };
}

// Saat (pano): pencerede biten emirler (istasyon son bitirme kaydından), istasyon başına duruş saniyesi (duraklatma hariç) ve emrin
// çalışmaya son geçiş anı. Pencere [baslangic, bitis) ISO zamanıdır; veri yoksa istasyon ya da emir haritada yoktur.
export async function bitenEmirler(db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string) {
  return istasyonIdleri.length === 0 ? [] : bitenEmirlerGetir(db, istasyonIdleri, baslangic, bitis);
}
export async function istasyonDurusSureleri(db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string): Promise<Map<number, number>> {
  if (istasyonIdleri.length === 0) return new Map();
  return new Map((await istasyonDuruslariGetir(db, istasyonIdleri, baslangic, bitis)).map((r) => [r.istasyonId, r.saniye]));
}
// OEE (4924): makine başına duruşlar, başlama sırasıyla; yetki denetlemez, çağıran korur.
export async function makineDuruslari(db: Db, makineIdleri: readonly number[], baslangic: string, bitis: string): Promise<Map<number, MakineDurusSatiri[]>> {
  const sonuc = new Map<number, MakineDurusSatiri[]>();
  if (makineIdleri.length === 0) return sonuc;
  for (const d of await makineAralariniGetir(db, 'durdur', makineIdleri, baslangic, bitis)) sonuc.set(d.id, [...(sonuc.get(d.id) ?? []), d]);
  return sonuc;
}
// 5338: makinenin duraklatmaları, duruşlarla aynı kuralla; duruş süresine girmez.
export const makineDuraklatmalari = (db: Db, makineId: number, baslangic: string, bitis: string): Promise<MakineAraSatiri[]> =>
  makineAralariniGetir(db, 'duraklat', [makineId], baslangic, bitis);
// Üretim panosu (4714): istasyonların plansız duruş aralıkları, pencereye kırpılmış. Yetki denetlemez, çağıran korur.
export const plansizDurusAraliklari = async (db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string): Promise<{ istasyonId: number; baslangic: string; bitis: string }[]> =>
  (istasyonIdleri.length === 0 ? [] : plansizDurusAraliklariGetir(db, istasyonIdleri, baslangic, bitis));
// Toplantı girdisi (3863): istasyonlarda şu an süren duruşlar; yetki denetlemez, çağıran korur.
export type { AcikDurusSatiri as AcikDurus } from './sorgular.ts';
export async function acikDuruslar(db: Db, istasyonIdleri: readonly number[]): Promise<AcikDurusSatiri[]> {
  return istasyonIdleri.length === 0 ? [] : acikDuruslarGetir(db, istasyonIdleri);
}
export async function calismayaGecisAnlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, string>> {
  if (emirIdleri.length === 0) return new Map();
  return new Map((await gecisAnlariGetir(db, emirIdleri)).map((r) => [r.emirId, r.an]));
}

// 393 d: plan, makinelerin canlı ayrımlarını verir (kablolama.ts).
export const planAyrimiCozucusu = (cozucu: servis.PlanAyrimiCozucusu | null): void => servis.planAyrimiCozucusuKaydet(cozucu);
// 4081: plan, iş emirlerinin güncel canlı yerleşimini verir (kablolama.ts); izleme listesinin planlanan başlangıç ve bitişi.
export const planZamaniCozucusu = (cozucu: servis.PlanZamaniCozucusu | null): void => servis.planZamaniCozucusuKaydet(cozucu);
// 5657: emrin planlanan bitişi (plan modülünün hesabı); bağı kablolama.ts kurar.
export { planBitisiCozucusuKaydet as planBitisiCozucusu } from './plan-bitisi.ts';
// 1979 (2003 c): plan, adımın canlı paylarını verir (kablolama.ts); payı olan kişi katılır, payı olan makine çalışan adıma eklenir.
export const planPaylariCozucusu = (cozucu: servis.PlanPaylariCozucusu | null): void => servis.planPaylariCozucusuKaydet(cozucu);
// 4623 B: SmartES, CORE'a yazılmamış açık işinin makinelerini verir (kablolama.ts); terminal başlatması Uyarır ('smartes-calisiyor').
export const smartesAcikIsCozucusu = (cozucu: servis.SmartesAcikIsCozucusu | null): void => servis.smartesAcikIsCozucusuKaydet(cozucu);
export { SMARTES_CALISIYOR } from './servis.ts';
// 3784: Arkon'un saha ataması (kablolama.ts kaydeder); başlatma, devam ve makine seçicisi atanan yeri kullanır.
export const sahaAtamasiCozucusu = (cozucu: servis.SahaAtamasiCozucusu | null): void => servis.sahaAtamasiCozucusuKaydet(cozucu);
// 4248 E1: Arkon, elle giriş sağlamının ilk parça isteğini verir (kablolama.ts); kayıtsızsa emir başına eski kural (327 a).
export { elleIlkParcaCozucusuKaydet as elleIlkParcaCozucusu } from './elle-hareket.ts';
// 4924 D3: stok, emrin mal kabulle girmiş hammaddelerini verir (kablolama.ts); kayıtsızsa elle girişte hammadde sorusu yoktur.
export { hammaddeGirisiCozucusuKaydet as hammaddeGirisiCozucusu } from './hammadde-once.ts';
// 3784: saha ataması çalışan adımı aynı işlemde duraklatır; duruştaki adım CAKISMA. Kapsam ve kilit komutunkiyle aynıdır.
export const atamaIcinDuraklat = (db: Db, kullanici: Kullanici, isEmriId: number) => servis.atamaIcinDuraklat(db, uretenKisi(kullanici), isEmriId);
export const payIcinMakineyiBirak = (db: Db, kullanici: Kullanici, isEmriId: number, makineId: number) => servis.payIcinMakineyiBirak(db, uretenKisi(kullanici), isEmriId, makineId);
export type { PlanPayi } from './kurallar.ts';
// 3749: plan, çalışan bölünmüş adımın pay ilerlemesini (payın sahibi ve saydığı) buradan okur (kablolama.ts).
export const payinKolaAyrilani = (db: Db, isEmriId: number, payNo: number): Promise<number> => servis.payinKolaAyrilani(db, isEmriId, payNo);
export const payHatalilari = servis.payHatalilari;
export type { AdimPayHatalilari } from './kurallar.ts';
export const payIlerlemeleri = (db: Db, isEmriIdleri: readonly number[]) => servis.payIlerlemeleri(db, isEmriIdleri);
// Arkon makine seçicisi: seçilen makinelerin başka emre ayrımları, başlatma ve devamın 409 kuralıyla aynı yoldan.
export const makineAyrimlari = (db: Db, emirId: number, makineleriSec: (atanan: number | null) => Promise<readonly number[]>, isEmriId: number | null = null) => servis.makineAyrimlari(db, emirId, makineleriSec, isEmriId);

// Hatalı parça (1034, 1038 a): Kalite Merkezi açık kayıtları listeler ve kararı formundan yazar. Karar kalite adımını kapatır, rework
// adımı planlamayı bekler; hurda ve red parçayı ayırır (kol katılır ya da sağlamsız biter). İşlem (kalite-merkezi.onayla) burada da
// aranır; çağıranın transaction'ında yazar. Kayıt yoksa BULUNAMADI, karar verilmişse ya da kalite adımı kalkmışsa CAKISMA.
export type { HataliKarari, HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
export { kabulEdilenKaliteAdimlari } from './sorgular/kapanis/sorgular.ts';
export { hataliGirdileri, type HataliGirdisi } from './hatali-parca.ts';
export {
  hataliAdimToplamlari,
  hataliIncelemeKaydi,
  hataliIncelemeyeKilitle,
  hataliKararOzetleri,
  hataliKarariVer,
  hataliKaydi,
  hataliKayitlari,
  hataliKayitlariOku, istasyonunBekleyenHatalilari,
} from './hatali-parca.ts';
export { etiketHatalilari, type EtiketHatalisi } from './hatali-etiket-listesi.ts';
// 4877: kurul imzası. Kurul kalite merkezinindir; bekleyen kayıtlar kablolamayla sorulur, imzası tamamlanmamış karar uygulanmaz.
// 5453: kalite rework'ü önerir; karar, planlama onaylayınca bu modülde uygulanır. Uygunsuzluk kaydı ve şartname çözücüleri kablolamadadır.
export { sevkEdilenCozucusuKaydet, type SevkEdilenCozucusu } from './bekleyen-isler/servis.ts';
export { hataliKaydininOnerileri } from './rework-onerisi/ozet.ts';
export { imzadakiOneriyiKapat, reworkOnayaDusur, reworkOner, reworkSartnamesiCozucusuKaydet, reworkUygulandiCozucusuKaydet } from './rework-onerisi/servis.ts';
export type { OneriSatiri as ReworkOnerisiSatiri } from './rework-onerisi/sorgular.ts';
export { hataliKarariKurulaHazirla, hataliKaydiKilitle, kurulKarariniDenetle, onaylananKarariUygula } from './hatali-parca.ts';
export { hataliKurulCozucusuKaydet, kurulBekleyenler, kurulReddiCozucusuKaydet, onayliKurulCozucusuKaydet, type HataliKurulBeklemesi } from './hatali-kurul.ts';
export { emrinTelafileri } from './telafi.ts';

// Takvim (891): planlı başlangıcı ya da teslimi aralıktaki emirler; yetkiyi çağıran denetler (sayfa.uretim-emirleri).
export const takvimKayitlari = isEmri.takvimKayitlari;

// Markalı kimlik pilotu (ADR 0025 kural 8, 1580): çağıran modül kimliği bu dönüştürücülerle markalar; imzalar sonraki adımda markalı olur.
export type { IsEmriKimligi, UretimEmriKimligi } from '#paylasilan/sozlesme/kimlikler.ts';
export { isEmriKimligi, uretimEmriKimligi } from '#paylasilan/sozlesme/kimlikler.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
// 4359: silinemeyen kartı kullanan üretim emirleri (sayı, en yeni 3 emir no); bağı kablolama/malzemeler.ts kurar.
export { malzemeKartiKullanimi } from './kart-kullanimi.ts';

// Dış işlem emri (DIE, 2428-2 a): belge bu modülündür. Satın alma (Fason talebi, Dış operasyonlar) ve stok (partinin gidişi, mal kabulde
// dönüş, tamamlamada partiye giriş) bu fonksiyonları kendi transaction'ında çağırır; yetki denetlemezler, çağıranın ucu korur.
export {
  dieAc,
  dieDonusuYaz,
  dieGidisYaz,
  dieIptal,
  dieListesi,
  dieOku,
  dieTamamla,
} from './dis-islem-emri.ts';
export type { DieAcGirdisi } from './dis-islem-emri.ts';

// 2769: sıra dışı başlamış adımların öncül durumu (arkon eksik iş AR-EK-8).
export type { GeridekiOncul } from './servis.ts';
export const geridekiOnculler = (db: Db, isEmriIdleri: readonly number[]): Promise<servis.GeridekiOncul[]> => servis.geridekiOnculler(db, isEmriIdleri);

// Arkon kayıt kapısı (2893-2 b): iş emri başına açık elle onaylı maddeler, madde -> onaylanan sürüm (bilinmiyorsa null). Sürümün
// geçerliliğine kapı kendisi bakar (çizim revizyonu Arkon'dadır). Yetki çağıranın işidir.
export async function elleOnayliMaddeler(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, Map<string, string | null>>> {
  const onay = await elleOnaylar(db, isEmriIdleri);
  return new Map([...onay].map(([i, m]) => [i, new Map([...m].map(([madde, x]) => [madde, x.onaylananSurum]))]));
}

// 5363: kararı bekleyen kalite adımları (emir kimlikleriyle, toplu); terminalden başlamaz, Üretim tablosu göndermeyi önermez.
export const kararBekleyenKaliteAdimlari = (db: Db, emirIdleri: readonly number[]): Promise<Set<number>> => acikKaliteAdimlari(db, emirIdleri);

// 3322 (Risk K1): Arkon kayıt kapısı da ilk başlatmada elle "hazır değil" durduran maddeyi (CNC, çizim) sorar; neden metni koyanı ve
// kaldırılacağı yeri söyler. Yetki çağıranın işidir.
export const elleDurdurmaNedeni = (db: Db, isEmriId: number): Promise<string | null> => elleDurdurma(db, isEmriId);

// SmartES canlı makine panosu (3176): makinede şu an açık kullanımın emri ve adımı; açık işi olmayan makine haritada yoktur.
// Yetki denetlemez, çağıran korur.
export type { MakinedekiIsSatiri as MakinedekiIs } from './sorgular.ts';
export async function makinelerdekiIsler(db: Db, makineIdleri: readonly number[]): Promise<Map<number, MakinedekiIsSatiri>> {
  const tekil = [...new Set(makineIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await makinelerdekiIslerGetir(db, tekil)).map((r) => [r.makineId, r]));
}

// Terminalin 3B montaj sahnesi (3209 a): iş emrinin rota adımı ve emir açılırken sabitlenen talimat sürümü (adımların talimat künyesiyle aynı
// kaynak). Sürüm sabitlenmemişse ya da emir malzemesizse null. Yetki denetlemez; çağıran (arkon) işin görünürlüğünü denetler.
import {
  isEmriMaddeleri as isEmriMaddeleriOku,
  isEmriOperasyonlari as isEmriOperasyonlariOku,
  emirlerinPatlatmalari as emirlerinPatlatmalariOku,
  notAnahtari as talimatKunyesiOku,
} from './sorgular.ts';
export async function isEmriTalimatKunyesi(db: Db, isEmriId: number): Promise<{ malzemeNo: number; opNo: number; operasyonId: number | null; surum: number } | null> {
  const a = await talimatKunyesiOku(db, isEmriId);
  return a === null || a.talimatSurumu === null ? null : { malzemeNo: a.malzemeNo, opNo: a.opNo, operasyonId: a.operasyonId, surum: a.talimatSurumu };
}

// 4633: iş emrinin kaldırılmamış maddeleri (terminal medyasının eşlemesi için). Yetki denetlemez.
export function isEmriMaddeleri(db: Db, isEmriId: number): Promise<{ id: number; sira: number; ad: string }[]> {
  return isEmriMaddeleriOku(db, isEmriId);
}

// Ürün düzeyi veri (talimat, gerçekleşen süre) emirden operasyon kimliğiyle okunur; OP numarası rotada yeniden dizilse de iş emri aynı
// operasyonu gösterir (3250-2). Kimliği olmayan iş emri haritada null'dır. Yetki denetlemez.
export async function isEmriOperasyonKimlikleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number | null>> {
  const tekil = [...new Set(isEmriIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await isEmriOperasyonlariOku(db, tekil)).map((r) => [r.isEmriId, r.operasyonId]));
}

// Statü çözümü için adımın rota bağı: operasyon kimliği, sayılmış parçasının revizyonu (boş: emrin revizyonu) ve emirdeki sırası.
export async function isEmriRotaBaglari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { operasyonId: number | null; statuRevizyonId: number | null; sira: number }>> {
  const tekil = [...new Set(isEmriIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await isEmriOperasyonlariOku(db, tekil)).map(({ isEmriId, ...bag }) => [isEmriId, bag]));
}

// 3272: sipariş onayında proje ve emir. Olay dinleyicileri ve çözücü kaydı kablolama.ts'tedir; rota bekleyen emirleri rota modülü okur.
export {
  baskaSiparisinEmirleri,
  dokunulmamisEmirIdleri,
  rotaBekleyenEmirler,
  siparisAcilisiCozuculeriKaydet,
  siparisIptalEdildiIptal,
  siparisKapandiIptal,
  siparisOnayiGeriAlindiCoz,
  siparisOnaylandiAc,
  bekleyenEmirAltParcalari,
  bekleyenEmriTakvimeDagit,
} from './siparis-acilisi.ts';
export { altParcaEkleDurumu, altParcaEklemeyeHazirla } from './alt-parca-ekle.ts';
export { parcalarinSerbestStogu } from './siparis-acilisi.ts';
export { katmanliEmir, katmanliEmriYenile, katmanliEzilenler, katmanliYenilemeEngeli, type KatmanliEmir } from './katmanli-yenile.ts';
export type { SiparisAcilisiCozuculeri, SiparisAcilisiRotasi } from './siparis-acilisi.ts';
export type { RotaBekleyenEmir } from './sorgular.ts';
// 4895: onaylı siparişin adedi değişince emirlerin hesabı ve yazımı; yetki sipariş onayınındır, yalnız kablolama çağırır.
export { iadeYerineEmriAc, iadeYerineEmriAcabilir, iadeYerineEngeli, iadeYerineKalemleri, iadeYerineKilidi, iadeYerineUretimleri } from './iade-yerine.ts';
export { siparisAdediHesapla, siparisEmirleriniKilitle } from './siparis-adedi.ts';
export type { SiparisAdediGirdisi, SiparisAdediHesabi } from './siparis-adedi.ts';

// 3390-2: Ortak Dosyalar'ın fotoğraf grubu Adım Durumu ucuyla aynı işlem listesiyle süzülür (Test T3, Risk notu).
export { ADIM_DURUMU_OKUMA_ISLEMLERI } from './kurallar.ts';
// 3390-2: Ortak Dosyalar hazır listesi. Emrin hazırlık listesi maddelerinde çekilmiş kanıt fotoğrafları (son "tamamla" olayının özeti);
// indirme `/adimli-emirler/:id/liste-fotografi/:adimId/:ozet` ucundandır. Yetki denetlemez; çağıran ADIM_DURUMU_OKUMA ile süzer.
import { listeSatirlari as listeSatirlariOku } from './sorgular.ts';
export async function emirListeFotograflari(db: Db, emirId: number): Promise<{ adimId: number; ad: string; ozet: string; zaman: string | null }[]> {
  const isEmirleri = (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? [];
  if (isEmirleri.length === 0) return [];
  return (await listeSatirlariOku(db, isEmirleri)).flatMap((x) => (x.kanitFoto === null ? [] : [{ adimId: x.id, ad: x.ad, ozet: x.kanitFoto, zaman: x.olayZamani }]));
}
// 3390-2: emrin iş emirlerinin sabitlenmiş talimat künyeleri (iş emri sırasıyla); sürümü sabitlenmemiş iş emri atlanır. Yetki denetlemez.
export async function emrinTalimatKunyeleri(db: Db, emirId: number): Promise<{ isEmriId: number; malzemeNo: number; opNo: number; surum: number }[]> {
  const sonuc: { isEmriId: number; malzemeNo: number; opNo: number; surum: number }[] = [];
  for (const isEmriId of (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? []) {
    const k = await isEmriTalimatKunyesi(db, isEmriId);
    if (k !== null) sonuc.push({ isEmriId, ...k });
  }
  return sonuc;
}
// 3390-2: biten ve iptal emirler, en yeni önce, sayfalı (Bitenler ekranının listesi). Yetki denetlemez.
export const adimliBitenEmirler = isEmri.adimliBitenler;
// 3416-1 a: bekletilen emirlerin kademeli uyarı kayıtları, kaynak başına (kablolama bağlar). Yetki denetlemez.
export { bekletmeKademeOkuyucusu } from './bekleme-kademe.ts';

// 3458 (dilim 2): Görevleri dağıt ekranı projeye bağlı açık emirlerin hazırlık hedeflerini buradan alır (kablolama.ts bağlar).
export { projeninHazirlikHedefleri } from './hazirlik-gorevi.ts';

// Genel arama (Ctrl K, 1233): çekirdek bu listeyi ad kuralıyla bulur; yetkiyi çekirdek denetler, operatörü kaynak daraltır.
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [emirAramaKaynagi];

// 4218: reddedilen üretim komutlarının izi; sunucunun kablolaması çekirdeğe verir.
export { retKancasi } from './ret-kaydi.ts';
// 4218 dilim 1: üretim akışı listesinin bu modüldeki satırları (akış modülü adlandırır, birleştirir, sayfalar).
export {
  akisBekletmeOlaylari,
  akisSureOlaylari,
  sayimlarinKartlari,
  uretimAkisiAsamaKayitlari,
  uretimAkisiEkHareketleri,
  uretimAkisiEmirleri,
  uretimAkisiKatilimlari,
} from './sorgular/uretim-akisi/sorgular.ts';
export { type AkisKaynakSatiri, uretimAkisiKayitlari } from './uretim-akisi.ts';
export { hazirlikDuruslariGetir } from './sorgular/hazirlik-durusu/sorgular.ts';
export { KAPANIS_OKUMA_ISLEMLERI } from './kurallar.ts';
export type {
  AkisSureOlayi,
  AkisKaynakTuru,
  AsamaKaynakSatiri,
  AsamaKaynakTuru,
  EkHareketSatiri,
  EkHareketTuru,
  KatilimAkisSatiri,
} from './sorgular/uretim-akisi/sorgular.ts';
// 4219 D4: SmartES makinesinde terminal ya da elle gelen komutun reddi (akış listesinde "sahip SmartES").
export { SMARTES_URETIMI, hedefAsimiReddiMi } from './kurallar.ts';
// 4623 A: tezgâh bağlantısının yazabilmesi kaynağa ve çalışmanın sahibine göre (null açık; değilse nedeni).
export { tezgahSayimReddi } from './servis.ts';
export {
  ADIM_BASLAMIS,
  TERMINAL_KAYNAK,
  TEZGAH_SAHIP_BILINMIYOR,
  TEZGAH_SMARTES_BASLATTI,
  sahipReddiMetni,
} from './kurallar.ts';
// 4623 B7: adımdaki çalışmayı başlatan kanal (Terminal + SmartES'te sahip); kayıt yoksa null.
// 4851 D7: emirUretimIzleri, reddedilen SmartES hareketinin ne zaman yeniden denenmeye değer olduğunu söyler.
export {
  acikEmirUstleri,
  adimCalismaSahibi,
  adimCalismaSahipleri,
  elleSaglamToplamlari,
  emirUretimIzleri,
} from './sorgular/emir/sorgular.ts';

// Örnek makine terminali (4289): sayaç farkının düşeceği parçalar, adımın makinede başladığı andan bu yana makine başına.
export type { AdimMakineSayimi } from './sorgular/tezgah-terminali/sorgular.ts';
export {
  adimMakineSayimlariGetir as adimMakineSayimlari,
} from './sorgular/tezgah-terminali/sorgular.ts';
// 4289 D3: makinede adımın kullanımları dar pencereyle (ilk kullanım başı, açık kullanımın kişisi) ve makinenin son kullanımı.
export {
  type MakineAdimKullanimi,
  makineAdimKullanimiGetir as makineAdimKullanimi,
  makineSonKullanimiGetir as makineSonKullanimi,
} from './sorgular/tezgah-terminali/sorgular.ts';
// 4289 D3 (Risk 2. tur): öncülü olmayan adımda (ilk adım, dal başı, bağımsız adım) aşım uyarısı yoktur; kalan = emir adedi × çarpan −
// sağlam ve karar bekleyen. Öncülü olan adımda null (aşım uyarısı sınırı tutar).
export async function dalBasiKalani(db: Db, isEmriId: number): Promise<number | null> {
  const d = await dalBasiDurumuGetir(db, isEmriId);
  if (d === null || d.onculVar) return null;
  const adim = await isEmriBul(db, isEmriId);
  if (adim === null) return null;
  return (await isEmri.emirdenGiren(db, { id: adim.uretimEmriId, adet: d.adet }, await isEmirleriGetir(db, [adim.uretimEmriId]), adim)) - d.sayilan;
}

// 4275 D2c (kart "a"): stok, elle girişte istasyonda yetmeyen statüsüz girdiyi eksiye düşmeden önce sorar; bağlam dışında false.
export { elleEngelleriyle, elleKanalindaMi } from './kural-gecisi.ts';
// 4390: sayımda istasyonda yetmeyen girdinin geçişi (elle satırı ya da Üretim Terminali satırı); stok sorar.
export { malzemeYokGec, malzemeYokkenYazilir, type MalzemeYokIzi } from './malzeme-yok.ts';
export { teslimsizBaslatmaGec } from './onceki-adim-gecisi.ts';
export { gorunurUyari, operatorUyarisiAcik } from './operator-uyarilari.ts';
// 4390 (Risk k2): Üretim Terminali (Arkon) komutunun operatör kaynağı; sayım kanalı terminal sayımını stok testinde de kurar.
export { operatorTerminaliyle, sayimKanaliyla } from './servis.ts';
// 4474: adet değişimi; stok olayı dinler, üst modüller koşul ve uyarıları tek çözücüyle verir (kablolama).
export { emirAdediDegistiDinle } from './emir-olaylari.ts';
export { ustDonusCozuculeriKaydet, type UstDonusCozuculeri } from './birlestirme-baglari.ts';
export {
  type AdetCozuculeri,
  adetCozuculeriKaydet,
  yayinIcinUstEmriKilitle,
} from './adet-degisimi.ts';
// 4471: Arkon yayın kapısı gönderirken eksik bilgi satırlarının etkisini ve iş emrinin şablondaki "gerekli mi" değerini buradan okur.
export { gondermeSablonlari } from './hazirlik-sablonu.ts';
export { gondermeEtkileri } from './terminal-kurallari.ts';

// 4472: iş emri başına operatöre giden talimat maddesi sayısı (tek okuma); arkon paketin tmi.talimat alanına yazar.
export { isEmriTalimatSayilari } from './sorgular.ts';

// 4498 D1: açık emirlerin ürün çıktısı (MRP ve plan ihtiyacında üretimden gelecek arz); yetki denetlemez.
export { type AcikEmirArzi, acikEmirCiktilari } from './acik-cikti.ts';

// 4612 a: projeye bağlı emir var mı (silinen teklifin projesinin arşiv kararı); yetki denetlemez.
export { projeyeBagliEmirVarMi } from './sorgular.ts';

// 4620 D7a: üretim lotlarının son biten adımı (sağlam sayımı artıda kalan, rota sırası en büyük adım); stok lot listesi okur.
export { type LotSonAdimiHam, lotlarinSaglami, lotlarinSonAdimi, adimdakiLotSayimlari } from './sorgular.ts';

// 4658 D2 (Risk): siparişi düzenlemeye açılan fason adımın firması boşalır ("firma bekleniyor"); yetki denetlemez, çağıran (satın alma) korur.
export const fasonFirmasiniSiparisIptalindeBosalt = isEmri.fasonFirmasiniSiparisIptalindeBosalt;
// 5202: gece stok karşılaştırmasının ham aile kaydı.
export {
  type AcikHatali,
  acikHatalilar,
  type AileAdimi,
  type AileEmri,
  type AileHatalisi,
  type AileKarari,
  aileKararlari,
  aileKayitlariGetir as aileKayitlari,
  aileSayimKayitlari,
  type AileSayimKayitlari,
  butunKokler,
  karsilastirilacakKokler,
  malzemeliAdimlar,
} from './sorgular/aile/sorgular.ts';
// 5623: "Bakılacak işler" listesinin eksik bitmiş öteki dalı.
export { eksikKalanDallar } from './eksik-dal.ts';
export type { EksikDal } from './kurallar.ts';
// 5682: kalite operasyonunun kontrol lotları. Lotun sayımı ve kararı terminalin defterindedir, kablolama çözücüyle bağlar. Yetki denetlemez; çağıran korur.
export {
  adimKaydiVarMi, type AdiminLotlari, kontrolLotlari, kontrolLotlariniAc, kontrolLotlariniBirlestir, kontrolLotlariniSabitle, kontrolLotuAnahtari, kontrolLotuDurumuCozucusuKaydet, type KontrolLotuDurumuCozucusu, kontrolLotluAdimlar, kontrolLotuKapisi, lotlaraBolunduMu,
} from './kontrol-lotu.ts';
export { type KontrolLotuHali, type KontrolLotuKaydi, KONTROL_LOTU_ILETILERI, kontrolLotuNumarasiMi, lottaSayilmamis, lotunEksikParcasi } from './kontrol-lotu-kurallar.ts';
