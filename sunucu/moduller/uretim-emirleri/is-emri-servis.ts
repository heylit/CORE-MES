import { type Db, kayitNoktasi } from '#cekirdek/db.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { bagliTablolariSay, korumaliSil } from '#cekirdek/kullanim-yerleri.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import {
  UygulamaHatasi,
  bulunamadi,
  cakisma,
  dogrulama,
  eskiSurum,
  gecersiz,
  yetkiYok,
} from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { AZAMI_ADIM, type BolmeLotGrubu, type BolmeLotOnerisiCevabi, EMIR_TURLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { FasonGidisFazlasi } from '#paylasilan/sozlesme/fazla.ts';
import type { TalimatAsamasi } from '#paylasilan/sozlesme/talimat-asamasi.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import type {
  DonusKontrolu,
  FasonKontrol,
  FasonTuru,
  FasonYolu,
  KontrolModeli,
} from '#paylasilan/fason-kontrol.ts';
import {
  donusKontroluOku,
  fasonYolu,
  fasonYoluRota,
  rotaKontrollu,
} from '#paylasilan/fason-kontrol.ts';
import type { TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';

const FASON_DONUS_SAATI_MS = 8 * 60 * 60_000;
import type {
  AcilisSecenekleri,
  AdimliEmirAyrintisi,
  AdimliEmirOzeti,
  AdimliOzetCevabi,
  AtanabilirKaynak,
  EkAdim,
  EmirDurumu,
  EmirRevizyonu,
  EmirTuru,
  IsEmri,
  IsEmriKaynagi,
  RefakatKartiCevabi,
  ReworkAdimiGovdesi,
  RotasizAdimDuzenle,
  RotasizAdimEkle,
  SiradakiFasonCevabi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SABIT_HURDA_KODLARI, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import {
  firmaAra,
  firmaOzetleri,
  firmayiFasonIsaretle,
  karneOlayiYaz,
} from '../musteri-tedarikci/disari.ts';
import type { DefterEki } from '../musteri-tedarikci/disari.ts';
import { planBitisleri } from './plan-bitisi.ts';
import { girdiSahibiUyarisi } from './emir-musterisi.ts';
import { fasonSiparisleri } from './fason-siparis.ts';
import {
  aktifIstasyonlar,
  istasyonAdlari,
  istasyonKisiAtamalari,
  istasyonlar,
  makineGetir,
  makineler,
  operasyonTipleri,
} from '../istasyonlar/disari.ts';
import { EMIR_TURU_ADLARI, PARTI_ROTASI_GECERSIZ, REWORK_CESIDI_KAPALI, REWORK_TURU_KAPALI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { dosyaTutamagi, denetimSatiri } from '../dosya/disari.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type {
  EmirDuzenleGovdesi,
  IsEmriDuzenleGovdesi,
  MuayeneBelgeBaglaGovdesi,
  MuayeneBelgeleriCevabi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denemeIsaretliKimlikler, numaraAl, sistemAyariOku } from '../ayarlar/disari.ts';
import {
  acilisParcaRevizyonu,
  emirlerinBaskiRevizyonlari,
  parcaRevizyonuDurumu,
} from './parca-revizyonu.ts';
import { malzemeOzeti, malzemeOzetleri, revizyonBilgileri } from '../malzemeler/disari.ts';
import { projeGetir, projeSecenekleri } from '../projeler/disari.ts';
import { emrinHazirlikGorevleriniAc, isEmriHazirligiEkle } from './hazirlik-gorevi.ts';
import {
  kalemTakviminiKilitle,
  siparisAyrintisi,
  siparisKilitliAyrinti,
  siparisSatiriOzetleri,
  siparisinSatirOzetleri,
} from '../siparisler/disari.ts';
import {
  ADAY_BIRINCIL,
  AKTARIM_HEDEFI_SONRAKI_FIRMA_DEGIL,
  BILESEN_GECERSIZ,
  BIRLESME_ADIMI_YOK,
  BIRLESME_BEKLENIYOR,
  BIRLESME_PLANI_KOLDA,
  BIRLESTIRME_PARCA_KOLU,
  BOLME_ADET,
  BOLME_ADIM_YOK,
  BOLME_BASLAMIS,
  BOLME_BIRLESME_ADIMI,
  BOLME_URETILMIS,
  DAGITIM_ACIK_KOL,
  DUZENLE_BEKLEYENDE,
  type DisZincirAdimi,
  EK_ADIM_KALDIR_SON,
  EK_ADIM_OP,
  EMIR_TESLIM_BAGLI,
  EMIR_YOK,
  FASON_BIRLESTIRME_TASINMAZ,
  FASON_DEGIL,
  FASON_FIRMA_BEKLENIYOR,
  FASON_GIDIS_ASIMI,
  FASON_KARARLA_BITTI,
  FASON_SIRASI_DEGIL,
  FASON_SIRA_ENGELI,
  GIDIS_FIRMASI_DOLU,
  GIDIS_FIRMASI_ISARETSIZ,
  GIDIS_FIRMASI_ISARET_YETKISI,
  GIREN_BILINMIYOR,
  GKK_TIPI,
  HATALI_EMIR_DURDU,
  IKAME_BASKA,
  IKAME_BILESEN_YOK,
  IKAME_CAKISMA,
  IS_EMRI_BAGLI_KAYIT,
  IS_EMRI_MALIYETI_DONDURULMUS,
  IS_EMRI_MUAYENE_KAYITLI,
  IS_EMRI_SIPARISE_BAGLI,
  IS_EMRI_SMARTESE_BAGLI,
  IS_EMRI_STOK_HAREKETLI,
  IS_EMRI_YOK,
  KAYNAKTA_MUAYENE_TIPI,
  KAYNAK_YOK,
  KISMI_FASON_SON_ADIM,
  KISMI_FASON_YETKISI,
  KISMI_FASON_ZATEN,
  type KartDagilimi,
  OTOMATIK_GKK,
  OTOMATIK_GKK_ADI,
  OTOMATIK_MUAYENE,
  OTOMATIK_MUAYENE_ADI,
  PARTI_BOL_KAPALI,
  PROJE_GECERSIZ,
  PROJE_ZORUNLU,
  type ParcaKalmadi,
  ROTASIZ_EMIR_KAPALI,
  SIPARIS_ONAYI_GERI_ALINDI,
  TESLIM_KALEMSIZ,
  TESLIM_TERMINSIZ,
  TUR_PROJESIZ,
  URETIM_YERI_BASLAMIS,
  URETIM_YERI_DIS_KONTROL,
  URETIM_YERI_MUAYENE,
  URETIM_YERI_DIS_KONTROL_ONCULU,
  UST_KAYIT_ISLEM,
  acikEmirIhlali,
  acilanParcaKolu,
  adayListesiIhlali,
  adaySatirlar,
  adimAdetleri,
  adimArdillari,
  adimEksigi,
  adimKalani,
  adimOnculleri,
  adimSonKurulumAni,
  adimTuketimi,
  oncekiParalelAdim,
  oncudeEklenecek,
  kararBeklerkenBolme,
  kararBeklerkenMetni,
  gorunenAdimlar,
  kararBekleyenAdimlar,
  type KararBeklerkenEylem,
  adimliIptalIhlali,
  kararBekleyenIptalIhlali,
  adimliOzetSay,
  aktarimIhlali,
  arsivdeFasonDonusuAcik,
  ayriIlerleyenAdet,
  beklemeBitisi,
  adetOnculleri,
  beklemeKalaniSaat,
  bilesenOlabilirMi,
  birlesmeBeklemeIhlali,
  birlesmeBekleyenler,
  birlesmeKaymasi,
  birlesmePlaniIhlali,
  birlesmePlaniKaldirIhlali,
  birlestirmeIhlali,
  bittiMi,
  bolmeIhlali,
  bolunendeSayilan,
  bolunmeSiralari,
  dagitimIhlali,
  dagitimKatilacakKol,
  dagitimSonrasiAna,
  disDonus,
  disKontrolArdili,
  disKontrolGecenGun,
  disKontrolunFasonu,
  disZincir,
  disZincirIzi,
  donusYoluIhlali,
  dugumGirdisiIhlali,
  ekAdimIhlali,
  ekAdimKaldirIhlali,
  emirDuzenlemeIhlali,
  emirEskiRevizyonIhlali,
  emirKilitleri,
  eskiKontrolAyariUyarilari,
  farkliRotaRezerveliIletisi,
  farkliRotaYururlukteDegilIletisi,
  farkliRotaliBolmeIhlali,
  fasonAcigi,
  fasonBeklemesi,
  fasonDonusIhlali,
  fasonDonusPayiMs,
  fasonGidisAcikMi,
  fasonGidisAni,
  fasonGidisAsimMetni,
  fasonGidisAsimi,
  fasonGidisFazlasi,
  fasonGidisIhlali,
  fasonGkkKabulAsimi,
  fasonKarneOlayi,
  fasonMu,
  fasonSirasindaMi,
  fasonTamamIhlali,
  fasonaGidenAltinaIhlali,
  fazlaAcilisUyarisi,
  fazlaBildirimiOzeti,
  firmaBekleniyorMetni,
  girenAsimi,
  girenSiniri,
  girisliFasonOnculu,
  gkkAdimiMi,
  gkkFasonu,
  gkkTipiSec,
  gorunenDurum,
  grupla,
  guvenliUygula,
  hataliBeklerkenUyarisi,
  hataliDurduMu,
  hataliKolBeklemesi,
  hedefiSifirlayanOp,
  isEmirleriIhlali,
  isEmriDuzenlemeIhlali,
  isEmriFarki,
  bekleyenMalzemeleri,
  malzemeFarkiMetni,
  kolParcasiAradaKalir,
  sonAdimDegisimi,
  statuRevizyonlari,
  verilmisParcaIhlali,
  type IsEmriPlani,
  isEmriKilitleri,
  kalemProjesiFarkiUyarisi,
  kalemTermini,
  kalemTeslimi,
  kapatSiparisli,
  karantinaGkkFasonu,
  kartAdimi,
  kartDagilimi,
  kartSiniri,
  katilanKollar,
  katilaninGetirdigi,
  katilaninYaptigi,
  kayipKarari,
  kaynakDegisimIhlali,
  kaynakSuresi,
  kendiligindenSatir,
  kisininIstasyonu,
  kismiFasonBirlesmesi,
  kolAdimlari,
  kolBaslamaIhlali,
  kolOtekiDalIhlali,
  kolEmirNo,
  kolaAyrilan,
  KATILACAK_BEKLENIYOR,
  kolBekleyenFason,
  kolunGetirdigi,
  kontrolAdimiMi,
  kontrolAdimiUyarilari,
  kontrolIstasyonuSec,
  malzemeIhtiyaci,
  motorFasonBeklemesi,
  bizdeMuayeneMi,
  dagitimMuayeneKararli,
  muayeneTanimiKorundu,
  muayeneAdimiMi,
  muayeneAltinaIhlali,
  muayeneBeklerkenMetni,
  onundekiAcikMuayene,
  muayeneBeklemesi,
  muayeneDonusIhlali,
  muayeneOnayIhlali,
  muayeneTipiSec,
  oncelikDegisimIhlali,
  onculGirdisiIhlali,
  onculdenGelen,
  onculsuzDisKontroller,
  oneDusenYeniAdimlar,
  otomatikGkkMi,
  otomatikGkkYerleri,
  otomatikKontrolMu, terminaleGiderMi,
  otomatikMuayeneMi,
  otomatikMuayeneYerleri,
  parcaKalmadiHali,
  parcaKollariYaptigi,
  parcaRevizyonuMetni,
  parcasizAdaylar,
  partiIhlali,
  partiTuruIhlali,
  planaAlIhlali,
  projeZorunluMu,
  netHazirlikMs,
  raftakiBekleyenler,
  raftakiHatali,
  refakatIhlali,
  refakatQrMetni,
  reworkAdimiIhlali,
  reworkTermini,
  rotasizAdimDegisimIhlali,
  rotasizAdimEkleIhlali,
  katmanliRotayiEmreCevir,
  rotayiEmreCevir,
  siparisSatiriIhlali,
  siradakiFasonAdimi,
  siradakiFasonEngeli,
  siradakiIsEmri,
  disAdimMi,
  planlananGidis,
  sondakiDisAdimlar,
  talimatKontrolu,
  teslimBaglaIhlali,
  teslimIhlali,
  turDegisimIhlali,
  uretimYeriIhlali,
  ustKaydinGorunenDurumu,
  ustKaydinOzeti,
  vazgecilenMamul,
  yeniAdimOndeIletisi,
} from './kurallar.ts';
import { stokZinciri } from './stok-zinciri-kurallar.ts';
import {
  emirAcildiBildir,
  emirBirlestiBildir,
  emirBittiBildir,
  emirBolunduBildir,
  emirDagitildiBildir,
  emirIptalBildir,
  fasonFirmasiSecildiBildir,
  fasonHareketiBildir,
  fasonTamamlandiBildir,
  isEmirleriDegistiBildir,
  isEmriKopyalandiBildir,
  kolAdimlariDegistiBildir,
} from './emir-olaylari.ts';
import { kurulBekleyenler } from './hatali-kurul.ts';
import type { BolmeLotSecimi, FasonHareketiOlayi } from './emir-olaylari.ts';
import { stokUzlastir } from './sayim-olayi.ts';
import type {
  AdimOnculu,
  BolmeDurumu,
  FasonDurumu,
  GirenSiniri,
  IsEmriKaynakTuru,
  KolDurumu,
  OnculTuru,
  BekleyenParca,
  RaftakiHatali,
  UretimYeri,
} from './kurallar.ts';
import { adimBirlestir, ezilenDegerler, kaynakKorunduSatiri, tezgahDegistiSatiri, yerleriUydur, type AdimHali, type EzilenDegerler } from './adim-birlestir-kurallar.ts';
import { acikFasonSiparisleri, ustDonusBaglariniDenetle } from './birlestirme-baglari.ts';
import { kararlar as muayeneKararlari, randevular as muayeneRandevulari } from './kaynakta-muayene/sorgular.ts';
import { ustKaydiKapat } from './ust-kayit.ts';
import { emirBeklemeleri, kararBeklemesiniDenetle } from './karar-bekleyen.ts';
import { acilanEmriHaberVer } from './emir-acildi-bildirimi.ts';
import { firmaMuayeneHesabi } from './kaynakta-muayene/hesap.ts';
import { donusunReti, RET_AYRILMAZ } from './kaynakta-muayene/kurallar.ts';
import { hataliBolmeDurumu, kontrolLotlari } from './kontrol-lotu.ts';
import * as s from './sorgular.ts';
import { smartesEmriEngeli, smartesYazariyla } from './smartes-kaynagi.ts';
import { smartesKapanisEngeli } from './smartes-kapanis.ts';
import { kararBekleyenler } from './iptal-karar-engeli.ts';
import { talepleriKapat, talepleriOnceKilitle } from './talep-kapatma.ts';
import type { KapatilacakTalep } from './talep-kapatma.ts';
import {
  TAKVIM_DAGITIMI_TUTMADI,
  TAKVIM_SATIRI_BAGLI,
  TAKVIM_SATIRI_YABANCI,
  dagitilmamisTakvim,
  rotaBekliyorIhlali,
  takvimBagiIhlali,
  takvimVarsayilani,
} from './siparis-acilisi-kurallar.ts';
import {
  adimKokleri,
  ayniIsAdimlari,
  ayrilanHataliKollar,
  type AyrilanKol,
  hataliIzAdimlari,
  hataliKolKararlari,
} from './sorgular/kapanis/sorgular.ts';
import { dilimUstEmirleri } from './sorgular/ust-emir/sorgular.ts';
import { etkinGirisler as gecmisGirisleri } from './sorgular/gecmis-giris/sorgular.ts';
import { elleEngelKipleri, kuralEtkisiyleGec } from './kural-gecisi.ts';
import { oncekiAdimGec, oncekiAdimKipi } from './onceki-adim-gecisi.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { elleEngelOnayiMetni } from './elle-hareket-kurallar.ts';
import { smartesSahibiAdimlar } from './smartes-sahibi.ts';
import type { AdimDugumu, AdimUretimBilgisi } from './disari.ts';
import type {
  AltPartiSatiri,
  FasonHareketiSatiri,
  IsEmriSatiri,
  IsEmriYazisi,
  UstEmirSatiri,
} from './sorgular.ts';

const URUN_DEGIL = 'Üretim emri yalnız kullanımdaki mamul ya da yarı mamul kartına açılır.';
const ADET_GECERSIZ = 'Adet 1 ile 1.000.000 arasında tam sayı olmalı.';
const ONCELIK_GECERSIZ = 'Öncelik 1 (acil) ile 4 (düşük) arasında olmalı.';
const ACIKLAMA_UZUN = 'Açıklama en çok 300 karakter olur.';
const EMIR_TURU_GECERSIZ = 'Emir türü listede yok.';
const TIP_YOK = 'Operasyon tipi bulunamadı.';
const FASON_FIRMA_YOK = 'Fason firma bulunamadı, pasif ya da fason işaretli değil.';
const KONTROL_LISTESI = `Kontrol listesi en çok ${AZAMI_ADIM} maddedir; madde adı boş olamaz, en çok 120 karakterdir.`;
const URETILEBILIR_TURLER: readonly string[] = ['mamul', 'yarimamul'];
const COK_KATMANLI_DEGISMEZ = 'Çok katmanlı emir bölünmez ve birleştirilmez.';
const ROTA_ADIM_ADIM_UYGULANMAZ = 'Çok katmanlı emre rota ancak hiç başlamamışken ve bütün parçalarıyla birlikte uygulanır.';

// 1476: patlamış rotadan açılmış emirde parti ve rota komutları düğüm düzenini bozar; bu komutlar reddedilir.
async function cokKatmanliDegil(db: Db, emirId: number, ileti: string): Promise<void> {
  if ((await s.emrinPatlatmasi(db, emirId)) !== null) throw cakisma(ileti);
}

/* ---------------- girdiler (UE1; rota baglanti.ts UretimEmriGirdisi ile birebir, ek alanlar isteğe bağlı) ---------------- */

export interface IsEmriGirdisi {
  sira: number;
  opNo: number;
  ad: string;
  operasyonTipiId: number;
  // Fason adımda kaynak finansın firmasıdır, süre yerine termin günü gelir; iş emri operatörle başlamaz (UE3).
  kaynak: { tur: IsEmriKaynakTuru; id: number } | null;
  // 2874: fason adım, firması henüz seçilmedi (rotada firmasız fason, 2682 a); kaynak ve istasyon boştur.
  fasonFirmasiz?: boolean;
  // Kaynağı atanmamış adımın istasyonu (rota adımı istasyona bağlıysa); kaynak varsa istasyon ondan çözülür.
  istasyonId?: number | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  terminGun: number | null;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  talimatSurumu: number | null;
  // Aşaması olmayan madde (düz talimat, rotasız emir) üretimdir. Kontrol (3249-2 a) talimat adımının kontrol noktasıdır; yoksa onay.
  kontrolListesi: { ad: string; aciklama: string | null; asama?: TalimatAsamasi; kontrol?: { tur: string } | null; zorunlu?: boolean }[];
  adaylar?: { kaynak: AtanabilirKaynak; ayarSuresiDk: string | null; birimSureDk: string | null }[];
  bilesenler?: { malzemeNo: number; miktar: string; fireYuzde?: string }[];
  firePayiYuzde?: string;
  makineKullanimi?: 'tek' | 'paralel';
  enKucukParca?: number | null;
  // 3814 a: tezgâhın bir çevrimde işlediği parça; verilmezse 1.
  cevrimdeParca?: number;
  // 4366: rota adımının adım sonrası beklemesi (dk); verilmezse yok.
  beklemeDk?: number | null;
  yenidenAyar?: boolean;
  // 3708: rota adımının kontrol türü ve muayene süresi (saat); verilmezse GKK.
  kontrolTuru?: FasonKontrol;
  muayeneSuresiSaat?: number | null;
  // 4298: rotadaki dış kontrol adımı (kaynaksız, süresiz; termin günü kontrolün beklemesidir).
  kontrolDisi?: boolean;
  // 4360: rotadaki fason türü; yalnız fasonda yazılır.
  fasonTuru?: FasonTuru | null;
  // 4477: rotadaki dönüş kontrolü (boş = GKK) ve kontrol beklemesi (gün); yalnız fasonda yazılır.
  donusKontrolu?: DonusKontrolu | null;
  kontrolBeklemeGun?: number | null;
  // 5526: rotadaki kaynağında muayene tanımı (yeri ve yapanı seçilmişse).
  muayene?: TamMuayeneTanimi | null;
  // 1248 a: rota adımının dalı (boş: ana hat) ve öncülleri, aynı emirdeki kaynak op numarasıyla. null ya da yok: eski kural (bir önceki
  // sıra, adımın bağımlılığıyla); boş dizi: dal başı, hiçbir adımı beklemez. Öncül her zaman daha küçük sıralıdır.
  dal?: string | null;
  onculler?: { opNo: number; tur: OnculTuru; devirAdedi: number | null }[] | null;
  // 1257 a: bir mamul için bu dal adımında işlenen adet (boş: 1); yalnız dallı adımda tutulur.
  adetCarpani?: number | null;
  // 1476: çok katmanlı emirde adımın düğümü (rota cokKatmanaCevir); tek katmanlı emirde yok.
  dugum?: { ad: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string } | null;
  // Rota adımının gizli operasyon kimliği (3250-2): iş emrine yazılır; rota emre yeniden uygulanınca adım bununla eşlenir. Yoksa
  // tetikleyici adımdan çözer.
  operasyonId?: number | null;
}

export interface UretimEmriGirdisi {
  malzemeNo: number;
  adet: number;
  teslim: string | null;
  kaynakRotaRevizyonId: number;
  isEmirleri: IsEmriGirdisi[];
  // 4531 D3: SmartES'ten gelen emrin SmartES numarası; yalnız smartesEmriAc verir (kaynak 'smartes', emir salt okunur).
  smartesNo?: string | null;
  oncelik?: number;
  baslangic?: string | null;
  aciklama?: string | null;
  // Taslak emir planlanmamış öneridir; "Plana al" planlı yapar. Verilmezse emir planlı açılır (ilk sistemdeki gibi).
  taslak?: boolean;
  // Verilmezse seri (kart #699).
  emirTuru?: EmirTuru;
  // Yalnız aktif proje; proje kodu numaraya girer (kart #802). Verilmezse projesiz, numarada proje alanı düşer.
  projeId?: number | null;
  // Projenin siparişindeki onaylı satır (176 a); verilirse proje zorunludur.
  siparisSatiriId?: number | null;
  // 5818: müşteriden dönenin yerine açılan emrin kalemi; siparisSatiriId verilmez, emir kaleme kendiliğinden de bağlanmaz.
  iadeSiparisSatiriId?: number | null;
  // 3244 b: satırın üretim çeşidi partisi; verilirse emrin türü partinin türüdür.
  siparisPartiId?: number | null;
  // Girdiler serbest stoktan emre ayrılsın mı (formda varsayılan açık); verilmezse ayrılmaz.
  stoktanRezerve?: boolean;
  // 1476: emir bu patlamış rotadan açıldı (çok katmanlı); her iş emri düğümünü taşır.
  patlatmaId?: number | null;
  // 3755: emre sabitlenecek parça (çizim) revizyonu; verilmezse kartın yayındaki çizimi, çizimi olmayan kartta boş.
  parcaCizimRevizyonId?: number | null;
  // 3438 a: kart ailesinin yürürlükteki revizyonu değilse ve emir sipariş kalemine bağlı değilse zorunlu neden.
  eskiRevizyonGerekcesi?: string | null;
  // 4322 a: yalnız telafi açılışı verir (telafi.ts); kaynak kök emir, proje kaynağınkidir.
  telafiKaynakEmirId?: number | null;
  // Var olan emrin partisi ayrı emir olarak ayrılırken: parçası zaten işte olan türü taşır, yeni malzeme istemez.
  bolunenTuru?: boolean;
  // 4309 D2: kesilen alt parça emri; beslediği emir ve onun patlamış rotasındaki düğüm birlikte verilir. Verilirse emir siparişe kendiliğinden bağlanmaz.
  besledigiEmirId?: number | null;
  besledigiDugum?: string | null;
}

// Dışa açık komut işlemi kendisi arar: üst modülün ucunda aranan işlem bu komutun işlemi değildir.
export function islemDenetle(kullanici: Kullanici, islemler: readonly Islem[]): number {
  if (!islemler.some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
  return kullanici.id;
}

/* ---------------- kaynak çözümü (K3: makine ya da kişi, istasyon başlığı altında) ---------------- */

interface CozulmusKaynak { makineId: number | null; kisiId: number | null; fasonFirmaId: number | null; istasyonId: number | null }

async function kaynakCoz(db: Db, k: { tur: IsEmriKaynakTuru; id: number } | null): Promise<CozulmusKaynak> {
  if (k === null) return { makineId: null, kisiId: null, fasonFirmaId: null, istasyonId: null };
  if (k.tur === 'makine') {
    const m = await makineGetir(db, k.id);
    if (m === null || !m.aktif) throw dogrulama(KAYNAK_YOK, 'kaynak');
    return { makineId: m.id, kisiId: null, fasonFirmaId: null, istasyonId: m.istasyonId };
  }
  if (k.tur === 'kisi') {
    if (!(await kisiAdlari(db, [k.id])).has(k.id)) throw dogrulama(KAYNAK_YOK, 'kaynak');
    return { makineId: null, kisiId: k.id, fasonFirmaId: null, istasyonId: kisininIstasyonu(await istasyonKisiAtamalari(db, { kisiId: k.id }), k.id) };
  }
  const f = (await firmaOzetleri(db, [k.id])).get(k.id);
  if (f === undefined || !f.aktif || !f.fason) throw dogrulama(FASON_FIRMA_YOK, 'kaynak');
  return { makineId: null, kisiId: null, fasonFirmaId: f.id, istasyonId: null };
}

const kaynakTuru = (i: Pick<IsEmriSatiri, 'makineId' | 'kisiId' | 'fasonFirmaId' | 'fasonFirmasiz'>): IsEmriKaynakTuru | null => {
  if (fasonMu(i)) return 'fason';
  if (i.makineId !== null) return 'makine';
  return i.kisiId !== null ? 'kisi' : null;
};

// firmaKorunur: iş firmadadır; firmanın kartı sonradan değişse de adım ondan ayrılmaz.
async function yaziyaCevir(db: Db, g: IsEmriGirdisi, sira: number, tipler: Set<number>, firmaKorunur = false): Promise<IsEmriYazisi> {
  if (!tipler.has(g.operasyonTipiId)) throw dogrulama(TIP_YOK, 'operasyonTipiId');
  if (g.kontrolListesi.length > AZAMI_ADIM || g.kontrolListesi.some((m) => m.ad.trim() === '' || m.ad.length > 120)) {
    throw dogrulama(KONTROL_LISTESI, 'kontrolListesi');
  }
  const k: CozulmusKaynak = firmaKorunur && g.kaynak?.tur === 'fason' ? { makineId: null, kisiId: null, fasonFirmaId: g.kaynak.id, istasyonId: null } : await kaynakCoz(db, g.kaynak);
  return {
    sira, opNo: g.opNo, operasyonTipiId: g.operasyonTipiId, ad: g.ad, ...k, fasonFirmasiz: g.fasonFirmasiz === true,
    // 3607: kişi kaynağında rotadaki istasyon önce gelir (kaynagiYaz ile aynı kural); makinede makinenin istasyonu.
    istasyonId: g.fasonFirmasiz === true ? null : g.kaynak?.tur === 'kisi' ? (g.istasyonId ?? k.istasyonId ?? null) : (k.istasyonId ?? g.istasyonId ?? null), ayarSuresiDk: g.ayarSuresiDk, birimSureDk: g.birimSureDk,
    terminGun: g.terminGun, bagimlilik: g.bagimlilik, devirAdedi: g.devirAdedi, firePayiYuzde: g.firePayiYuzde ?? '0',
    makineKullanimi: g.makineKullanimi ?? 'tek', enKucukParca: g.enKucukParca ?? null, cevrimdeParca: g.cevrimdeParca ?? 1, beklemeDk: g.beklemeDk ?? null, yenidenAyar: g.yenidenAyar ?? true,
    kontrolTuru: g.kontrolTuru ?? 'gkk', muayeneSuresiSaat: g.muayeneSuresiSaat ?? null, kontrolDisi: g.kontrolDisi === true,
    fasonTuru: g.kaynak?.tur === 'fason' || g.fasonFirmasiz === true ? g.fasonTuru ?? null : null,
    donusKontrolu: g.kaynak?.tur === 'fason' || g.fasonFirmasiz === true ? g.donusKontrolu ?? null : null,
    kontrolBeklemeGun: (g.kaynak?.tur === 'fason' || g.fasonFirmasiz === true) && g.donusKontrolu !== 'adet_hasar' ? g.kontrolBeklemeGun ?? null : null,
    muayene: g.muayene ?? null, talimatSurumu: g.talimatSurumu, dugum: g.dugum ?? null, operasyonId: g.operasyonId ?? null,
  };
}

const LISTE_ISARETLI = 'Kontrol listesi işaretlenmiş iş emri değiştirilemez.';

// Tetikleyici işaretli listenin silinmesini reddeder (soru 76); kullanıcı genel hata yerine nedenini görür.
async function listeIsaretsiz(db: Db, isEmriId: number): Promise<void> {
  if (await s.isaretliListeVar(db, isEmriId)) throw cakisma(LISTE_ISARETLI);
}
// Başka modülün kaydı iş emrine yabancı anahtarla bağlanır (satın alma siparişi satırı, 143 a): silme reddini anahtar verir,
// kullanıcı genel kısıt iletisi yerine bağı görür. Adı bilinmeyen bağ için tür yedeği.
const BAGLI_IS_EMRI = {
  satin_alma_siparis_satiri_is_emri: IS_EMRI_SIPARISE_BAGLI, stok_hareketi_is_emri_id_fkey: IS_EMRI_STOK_HAREKETLI,
  proje_maliyet_defteri_is_emri: IS_EMRI_MALIYETI_DONDURULMUS, uretim_emri_smartes_salt_okunur: IS_EMRI_SMARTESE_BAGLI,
  uretim_emirleri_muayene_onayi_is_emri: IS_EMRI_MUAYENE_KAYITLI, uretim_emirleri_muayene_randevusu_is_emri: IS_EMRI_MUAYENE_KAYITLI,
};
// 5837: açık kontrol lotları adımla birlikte sessizce kaybolurdu; adımı kaldıran kişi önce lotları birleştirir. Kapanışta parçası kalmayan adımın
// lotunun anlamı kalmaz, aranmaz.
async function lotluAdimKalkmasin(db: Db, adimlar: readonly { id: number; opNo: number }[]): Promise<void> {
  const lotlu = new Set((await s.acikKontrolLotlari(db, adimlar.map((i) => i.id))).map((l) => l.isEmriId));
  if (lotlu.size > 0) throw cakisma(`${adimlar.filter((i) => lotlu.has(i.id)).map((i) => `OP ${String(i.opNo)}`).join(', ')} kontrol lotlarına bölünmüş, kaldırılamaz. Önce emrin kalite sayfasından tek lot yapın.`);
}
export const bekleyeniSil = async (db: Db, id: number): Promise<void> => {
  await listeIsaretsiz(db, id);
  await silinenBaginiDevret(db, id);
  // Adı bilinen bağ kendi iletisini verir; ötekiler yerleriyle ve sayılarıyla iletiye eklenir (4632 a). Ret bütün transaction'ı geri alır.
  // Ret yakalanıp aynı transaction'da sürdürülmez: adım satırı önceden silindiği için kaybolurdu.
  await s.bekleyenIsEmrininAdiminiSil(db, id);
  const sil = async (): Promise<boolean> => { await kisitKorumali(BAGLI_IS_EMRI, () => s.bekleyenIsEmriniSil(db, id)); return true; };
  await korumaliSil(db, { tablo: 'uretim_emirleri_is_emri', id, ileti: IS_EMRI_BAGLI_KAYIT, sil });
};
// Silmeyi durdurmaz ama adımla birlikte kaydı (hazırlık onayı, elle yazılan durum, son durum notu) ya da adım bağı (yoldaki teslim) kaybolur.
export const ADIMLA_KAYBOLANLAR = ['uretim_emirleri_hazirlik_onayi', 'uretim_emirleri_adim_statusu', 'uretim_emirleri_adim_son_durum', 'stok_teslim'];
// 1064, 5326: kapatılan emirde yapılmayacak adım. Üstünde kayıt olan (işaret, muafiyet, hazırlık onayı, hatalı kaydı, stok hareketi, teslim) ve fason adım sayımsız
// biter: kaydı, dış işlem belgesi ve satın alma bağı yerinde kalır. Kaydı olmayan silinir. Bağ silmeden önce okunur, ret sonradan yakalanamaz.
export async function yapilmayacakAdimlariKapat(db: Db, bekleyenler: readonly IsEmriSatiri[]): Promise<void> {
  const siparisler = await acikFasonSiparisleri(db, bekleyenler.filter(fasonMu).map((i) => i.id));
  const siparisli = bekleyenler.find((i) => siparisler.has(i.id));
  if (siparisli !== undefined) throw cakisma(kapatSiparisli(siparisli.opNo, siparisler.get(siparisli.id)!));
  const an = await s.anAl(db);
  for (const i of bekleyenler) {
    // Adım satırı tek başına kayıt değildir (işaretsiz liste adımla kalkar); işareti ayrıca okunur.
    const kayitli = fasonMu(i) || await s.isaretliListeVar(db, i.id)
      || (await bagliTablolariSay(db, { tablo: 'uretim_emirleri_is_emri', sutun: 'id', deger: i.id, haric: ['emir_adimi'], ayrica: ADIMLA_KAYBOLANLAR })).length > 0;
    if (kayitli) await s.bosAdimiBitir(db, i.id, an); else await bekleyeniSil(db, i.id);
  }
}
const bekleyeniGuncelle = async (db: Db, id: number, y: IsEmriYazisi): Promise<void> => { await listeIsaretsiz(db, id); await s.bekleyenIsEmriniGuncelle(db, id, y); };

/* ---------------- öncül bağları (1248 a) ---------------- */

// Girdideki öncüller op numarasıyladır; iş emri kimliğine çevrilip yazılır. Listesi null olan girdi eski kuralda kalır (dal satırı silinir).
async function onculleriKopyala(db: Db, girdiler: readonly IsEmriGirdisi[], kimlik: ReadonlyMap<number, number>): Promise<void> {
  for (const g of girdiler) {
    const id = kimlik.get(g.opNo);
    if (id === undefined) continue;
    if (g.onculler == null) { await s.onculleriSil(db, id); continue; }
    const onculler = g.onculler.flatMap((o) => {
      const oncul = kimlik.get(o.opNo);
      return oncul === undefined ? [] : [{ id: oncul, tur: o.tur, devirAdedi: o.tur === 'akisli' ? o.devirAdedi : null }];
    });
    await s.onculleriYaz(db, id, g.dal ?? null, onculler, g.adetCarpani ?? null);
  }
}

// Listeli emirde araya giren adım öncesindeki adımın yerini ardıllarında alır, kendisi onu bekler (bağımsızsa dal başıdır); başa girerse
// dal başları onu bekler. Hiç listeli adımı olmayan emirde sıra kuralı bunu zaten yapar, yazılmaz.
async function araAdimiBagla(
  db: Db, kendi: readonly IsEmriSatiri[], onceki: IsEmriSatiri | null, yeni: { id: number; bagimlilik: IsEmriYazisi['bagimlilik']; devirAdedi: number | null },
): Promise<void> {
  if (!kendi.some((i) => i.onculler !== null)) return;
  const tur: OnculTuru | null = yeni.bagimlilik === 'bagimsiz' ? null : yeni.bagimlilik;
  // Araya giren adım öncesindeki adımın dalında ve çarpanındadır (aynı parçayı işler).
  await s.onculleriYaz(db, yeni.id, onceki?.dal ?? null,
    onceki === null || tur === null ? [] : [{ id: onceki.id, tur, devirAdedi: tur === 'akisli' ? yeni.devirAdedi : null }], onceki?.yaziliCarpan ?? null);
  for (const i of kendi) {
    if (i.onculler === null) continue;
    if (onceki === null) {
      if (i.onculler.length === 0) await s.onculleriYaz(db, i.id, i.dal, [{ id: yeni.id, tur: 'bekleyen', devirAdedi: null }], i.yaziliCarpan);
    } else if (i.onculler.some((o) => o.id === onceki.id)) {
      await s.onculleriYaz(db, i.id, i.dal, i.onculler.map((o) => (o.id === onceki.id ? { ...o, id: yeni.id } : o)), i.yaziliCarpan);
    }
  }
}

// Silinen adımı bekleyen listeli adımlar onun öncüllerini (kendi bağ türleriyle) devralır; zincir kopmaz.
async function silinenBaginiDevret(db: Db, id: number): Promise<void> {
  const silinen = await s.isEmriBul(db, id);
  if (silinen === null) return;
  const hepsi = await s.isEmirleriGetir(db, [silinen.uretimEmriId]);
  const ardillar = hepsi.filter((i) => i.onculler?.some((o) => o.id === id));
  if (ardillar.length === 0) return;
  const devir = adimOnculleri(hepsi, silinen).map((o) => o.adim.id);
  for (const a of ardillar) {
    const bag = a.onculler?.find((o) => o.id === id);
    const kalan = (a.onculler ?? []).filter((o) => o.id !== id);
    const yeni: AdimOnculu[] = bag === undefined ? kalan : [...kalan, ...devir.filter((d) => !kalan.some((o) => o.id === d)).map((d) => ({ ...bag, id: d }))];
    await s.onculleriYaz(db, a.id, a.dal, yeni, a.yaziliCarpan);
  }
}

async function eklerYaz(db: Db, emirId: number, isEmriId: number, g: IsEmriGirdisi): Promise<void> {
  for (const a of g.adaylar ?? []) {
    const k = await kaynakCoz(db, a.kaynak);
    await s.adayEkle(db, isEmriId, { makineId: k.makineId, kisiId: k.kisiId, ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk });
  }
  for (const b of g.bilesenler ?? []) await s.bilesenEkle(db, isEmriId, { malzemeNo: b.malzemeNo, miktar: b.miktar, fireYuzde: b.fireYuzde ?? '0' });
  for (const [i, m] of g.kontrolListesi.entries()) {
    await s.adimEkle(db, emirId, i + 1, m.ad.trim(), m.aciklama?.trim() || null, isEmriId, m.asama ?? 'uretim', talimatKontrolu(m.kontrol), m.zorunlu === true);
  }
}

const ihlalOzeti = (isEmirleri: readonly IsEmriGirdisi[]) => isEmirleri.map((i) => ({
  sira: i.sira, opNo: i.opNo, kaynakTuru: i.kaynak?.tur ?? null, fasonFirmasiz: i.fasonFirmasiz === true, ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk,
  terminGun: i.terminGun, bagimlilik: i.bagimlilik, devirAdedi: i.devirAdedi, kontrolDisi: i.kontrolDisi === true, istasyonId: i.istasyonId ?? null,
  oncullerOpNo: i.onculler?.map((x) => x.opNo) ?? null,
}));
export function girdiDenetle(isEmirleri: readonly IsEmriGirdisi[]): void {
  const ihlal = isEmirleriIhlali(ihlalOzeti(isEmirleri));
  const oncul = onculGirdisiIhlali(isEmirleri);
  if (ihlal !== null || oncul !== null) throw dogrulama(ihlal ?? oncul ?? '', 'isEmirleri');
}

const tipKimlikleri = async (db: Db): Promise<Set<number>> => new Set((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => t.id));

/* ---------------- açma ve rota uygulama (rota çağırır) ---------------- */

export async function uretimEmriAc(db: Db, kullanici: Kullanici, g: UretimEmriGirdisi): Promise<{ uretimEmriId: number; isEmriIdleri: number[]; uyarilar: string[] }> {
  const acanId = islemDenetle(kullanici, ['uretim-emirleri.emir-ac', 'rota.emre-kopyala']);
  const baslik = await basligiDenetle(db, g);
  girdiDenetle(g.isEmirleri);
  const dugumIhlali = dugumGirdisiIhlali(g.patlatmaId ?? null, g.isEmirleri);
  if (dugumIhlali !== null) throw dogrulama(dugumIhlali, 'isEmirleri');
  const tipler = await tipKimlikleri(db);
  const sirali = [...g.isEmirleri].sort((a, b) => a.sira - b.sira);
  const yazilar: IsEmriYazisi[] = [];
  // SmartES'in açtığı emrin adımları orada sayılır; muayenesi eski düzende kalır (5526).
  for (const [i, ie] of sirali.entries()) yazilar.push(await yaziyaCevir(db, g.smartesNo == null ? ie : { ...ie, muayene: null }, i + 1, tipler));
  const { id, parcaUyarisi } = await basligiYaz(db, acanId, g, baslik, g.kaynakRotaRevizyonId, yazilar[0]?.istasyonId ?? null);
  const isEmriIdleri: number[] = [];
  for (const [i, ie] of sirali.entries()) {
    const yazi = yazilar[i];
    if (yazi === undefined) continue;
    const isEmriId = await s.isEmriEkle(db, id, yazi);
    await eklerYaz(db, id, isEmriId, ie);
    isEmriIdleri.push(isEmriId);
  }
  await onculleriKopyala(db, sirali, new Map(sirali.map((ie, i) => [ie.opNo, isEmriIdleri[i]!])));
  await otomatikGkkKoy(db, acanId, id);
  // 3396 a: projeye uygulanmış şablonun hazırlık kalemleri emirle birlikte görev olur.
  if (baslik.proje !== null) await emrinHazirlikGorevleriniAc(db, acanId, id, baslik.proje.id, null);
  await emirAcildiBildir(db, { uretimEmriId: id, kisiId: acanId, stoktanRezerve: g.stoktanRezerve === true });
  await acilanEmriHaberVer(db, id, acanId);
  // 4298 madde 7: yeni emir 'rota'dır; eski kontrol seçimi kalan fasonlar açılışta uyarılır (emir açılır).
  const kontrolUyarilari = (await s.kontrolModeliGetir(db, id)) === 'rota' ? eskiKontrolAyariUyarilari(await s.isEmirleriGetir(db, [id])) : [];
  return {
    uretimEmriId: id, isEmriIdleri,
    uyarilar: [...baslik.uyarilar, ...(parcaUyarisi === null ? [] : [parcaUyarisi]), ...kontrolUyarilari, ...await girdiSahibiUyarisi(db, id, isEmriIdleri)],
  };
}

type EmirBasligi = Omit<UretimEmriGirdisi, 'kaynakRotaRevizyonId' | 'isEmirleri'>;
interface DenetlenmisBaslik {
  urun: { kod: string; ad: string | null };
  oncelik: number;
  baslangic: string | null;
  aciklama: string | null;
  emirTuru: EmirTuru;
  eskiRevizyonGerekcesi: string | null;
  proje: { id: number; kod: string; firmaKodu: string | null } | null;
  siparisSatiriId: number | null;
  iadeSiparisSatiriId: number | null;
  teslim: string | null;
  teslimBagli: boolean;
  siparisPartiId: number | null;
  // 4370 madde 4: kalemi aşan açılışın uyarısı; 4612 a: kalemin projesinden başka proje. Açılış durmaz.
  uyarilar: string[];
}

async function basligiDenetle(db: Db, g: EmirBasligi): Promise<DenetlenmisBaslik> {
  const urun = await malzemeOzeti(db, g.malzemeNo);
  if (urun === null || urun.onayDurumu !== 'aktif' || !URETILEBILIR_TURLER.includes(urun.tur)) throw dogrulama(URUN_DEGIL, 'malzemeNo');
  if (!Number.isInteger(g.adet) || g.adet < 1 || g.adet > 1_000_000) throw dogrulama(ADET_GECERSIZ, 'adet');
  const oncelik = g.oncelik ?? 3;
  if (!Number.isInteger(oncelik) || oncelik < 1 || oncelik > 4) throw dogrulama(ONCELIK_GECERSIZ, 'oncelik');
  const baslangic = g.baslangic ?? null;
  const aciklama = g.aciklama?.trim() || null;
  if (aciklama !== null && aciklama.length > 300) throw dogrulama(ACIKLAMA_UZUN, 'aciklama');
  // Rota çağrısı sözleşme şemasından geçmez: tür burada denetlenir.
  let emirTuru = g.emirTuru ?? 'seri';
  if (!EMIR_TURLERI.includes(emirTuru)) throw dogrulama(EMIR_TURU_GECERSIZ, 'emirTuru');
  const projeId = g.projeId ?? null;
  const proje = projeId === null ? null : await projeGetir(db, projeId);
  if (emirTuru === 'telafi' && (g.telafiKaynakEmirId ?? null) === null) throw dogrulama(EMIR_TURU_GECERSIZ, 'emirTuru');
  // 4322 a (Risk x6): telafinin projesi kaynağınkidir; projesiz kaynağın telafisi projesiz açılır.
  if (projeId === null && projeZorunluMu(emirTuru) && emirTuru !== 'telafi') throw dogrulama(PROJE_ZORUNLU, 'projeId');
  if (projeId !== null && proje?.durum !== 'aktif') throw dogrulama(PROJE_GECERSIZ, 'projeId');
  let siparisSatiriId = g.siparisSatiriId ?? null;
  // 2217 (2103-3 a): projenin siparişleri emir eklenene dek kilitli okunur (kimlik sırasıyla); eşzamanlı sipariş iptali bekler, sonra bu
  // emri görüp 409 alır. Kilit olmasaydı iptal henüz yazılmamış emri görmez, emir de iptalden önceki onaylı durumu okurdu.
  const siparisler = [];
  for (const id of [...(proje?.siparisIdleri ?? [])].sort((a, b) => a - b)) siparisler.push(await siparisKilitliAyrinti(db, id));
  const besleme = besledigiDenetle(g);
  const iadeSiparisSatiriId = g.iadeSiparisSatiriId ?? null;
  // Yerine emrinin telafisi ve ayrılan partisi de siparişin üretimi değildir.
  const yerine = iadeSiparisSatiriId !== null || (g.telafiKaynakEmirId != null && (await s.iadeYerineIsleri(db, [g.telafiKaynakEmirId])).length > 0);
  if (iadeSiparisSatiriId !== null) {
    const ihlal = siparisSatiriIhlali((await siparisSatiriOzetleri(db, [iadeSiparisSatiriId])).get(iadeSiparisSatiriId) ?? null, proje?.siparisIdleri, g.malzemeNo);
    if (ihlal !== null) throw cakisma(ihlal);
  }
  if (siparisSatiriId === null && siparisler.length > 0 && besleme === null && !yerine) {
    const secim = kendiligindenSatir(siparisler, g.malzemeNo);
    if ('ihlal' in secim) throw dogrulama(secim.ihlal, 'siparisSatiriId');
    siparisSatiriId = secim.satirId;
  } else if (siparisSatiriId !== null) {
    const satir = (await siparisSatiriOzetleri(db, [siparisSatiriId])).get(siparisSatiriId) ?? null;
    // SIP-19 (3254 a): onayı geri alınmış siparişin kalemine yeniden onaylanana dek emir açılmaz.
    if (satir !== null && siparisler.some((x) => x.id === satir.siparisId && x.durum === 'taslak')) throw cakisma(SIPARIS_ONAYI_GERI_ALINDI);
    const ihlal = siparisSatiriIhlali(satir, proje?.siparisIdleri, g.malzemeNo);
    if (ihlal !== null) throw cakisma(ihlal);
  }
  // SIP-19: kalemsiz emir, projenin siparişlerinden biri onayı geri alınmışken açılmaz (hangi siparişin işi olduğu bilinmez).
  if (siparisSatiriId === null && siparisler.some((x) => x.durum === 'taslak')) throw cakisma(SIPARIS_ONAYI_GERI_ALINDI);
  // 3244 b: kalemin termini ve partileri; teslim termine bağlanır, parti kalemin olmalı ve emrin türünü verir.
  const satir = siparisSatiriId === null ? null : (await siparisSatiriOzetleri(db, [siparisSatiriId])).get(siparisSatiriId) ?? null;
  const siparisPartiId = g.siparisPartiId ?? null;
  if (siparisPartiId !== null) {
    const ihlal = partiIhlali(satir?.partiler ?? null, siparisPartiId, g.emirTuru);
    if (ihlal !== null) throw dogrulama(ihlal, 'siparisPartiId');
    emirTuru = satir?.partiler.find((p) => p.id === siparisPartiId)?.emirTuru ?? emirTuru;
  }
  if (emirTuru === 'rework' && g.bolunenTuru !== true) throw dogrulama(siparisPartiId === null ? REWORK_TURU_KAPALI : REWORK_CESIDI_KAPALI, 'emirTuru');
  const fazlaUyarisi = satir === null ? null
    : fazlaAcilisUyarisi(Number(satir.miktar), Number((await s.satirlarinGelirAdetleri(db, [satir.id]))[0]?.adet ?? 0), g.adet, emirTuru);
  const uyarilar = [fazlaUyarisi, kalemProjesiFarkiUyarisi(satir?.projeId ?? null, projeId)].filter((u): u is string => u !== null);
  const teslim = kalemTeslimi(g.teslim, satir);
  const tarihIhlali = teslimIhlali(baslangic, teslim.teslim);
  if (tarihIhlali !== null) throw dogrulama(tarihIhlali, 'teslim');
  const rev = await emirRevizyonu(db, g.malzemeNo);
  const revIhlali = emirEskiRevizyonIhlali(rev === null ? null : { ...rev, kod: urun.kod }, g.eskiRevizyonGerekcesi ?? null, siparisSatiriId !== null || yerine);
  if (revIhlali !== null) throw dogrulama(revIhlali, 'eskiRevizyonGerekcesi');
  const eskiRevizyonGerekcesi = rev === null || rev.yururlukte ? null : (g.eskiRevizyonGerekcesi?.trim() || null);
  return {
    urun, oncelik, baslangic, aciklama, emirTuru, eskiRevizyonGerekcesi, proje: proje === null ? null : { id: proje.id, kod: proje.kod, firmaKodu: proje.firmaKodu }, siparisSatiriId, iadeSiparisSatiriId,
    teslim: teslim.teslim, teslimBagli: teslim.bagli, siparisPartiId, uyarilar,
  };
}

// 4309 D2: bağ yarım yazılmaz (göç kısıtı uretim_emri_besleme_tutarli düğümsüz emri zaten reddeder; burada alanıyla 400).
function besledigiDenetle(g: EmirBasligi): { emirId: number; dugum: string } | null {
  const emirId = g.besledigiEmirId ?? null;
  const dugum = g.besledigiDugum ?? null;
  if (emirId === null && dugum === null) return null;
  if (emirId === null || dugum === null || !/^0(\.[1-9][0-9]*)+$/.test(dugum)) throw dogrulama('Beslenen emir ve düğüm birlikte verilmeli.', 'besledigiDugum');
  return { emirId, dugum };
}

// 3438 a: kartın revizyonu ve ailenin yürürlükteki kartı; revizyon ailesinde değilse null.
async function emirRevizyonu(db: Db, malzemeNo: number): Promise<EmirRevizyonu | null> {
  const r = (await revizyonBilgileri(db, [malzemeNo])).get(malzemeNo);
  return r === undefined ? null : {
    etiket: r.etiket, yururlukte: r.yururlukteki.no === malzemeNo, yururluktekiNo: r.yururlukteki.no, yururluktekiKodu: r.yururlukteki.stokKodu, yururluktekiEtiketi: r.yururlukteki.etiket,
  };
}

// 4298 madde 6: yeni emir 'rota' modelinde açılır. Geçiş öncesi açılmış (eski) emri kuran testler bu yolu çağırır; uygulama kodu çağırmaz.
let acilisKontrolModeli: KontrolModeli = 'karantina';
export function testAcilisKontrolModeli(m: KontrolModeli): void { acilisKontrolModeli = m; }

async function basligiYaz(
  db: Db, acanId: number, g: EmirBasligi, b: DenetlenmisBaslik, kaynakRotaRevizyonId: number | null, istasyonId: number | null,
  ek: { acilisKaynagi: 'siparis_onayi' | null; rotaBekliyor: boolean } | null = null,
): Promise<{ id: number; parcaUyarisi: string | null }> {
  const parcaNo = b.urun.kod.slice(0, 60);
  // Numara ve sayaç "Numara kuralları" ayarındadır; sayaç bu işlemin içinde ilerler, emir eklenmezse geri alınır.
  const emirNo = await numaraAl(db, 'uretim-emirleri.emir-no', {
    // 3399 a: firma kodu projenindir; projesiz ya da kodsuz projede numaraAl varsayılan kodu koyar.
    alanlar: { FIRMA: b.proje?.firmaKodu ?? null, PROJE: b.proje?.kod ?? null, PARCA: parcaNo },
    varMi: (no) => s.emirNoVarMi(db, no),
  });
  const parca = await acilisParcaRevizyonu(db, g.malzemeNo, g.parcaCizimRevizyonId, kaynakRotaRevizyonId);
  const id = await s.ustEmirEkle(db, {
    parcaNo, parcaAd: (b.urun.ad ?? b.urun.kod).slice(0, 120), adet: g.adet, istasyonId,
    malzemeNo: g.malzemeNo, kaynakRotaRevizyonId, oncelik: b.oncelik, baslangic: b.baslangic, teslim: b.teslim, aciklama: b.aciklama,
    durum: g.taslak === true ? 'taslak' : 'planli', kontrolModeli: acilisKontrolModeli, emirTuru: b.emirTuru, emirNo, projeId: b.proje?.id ?? null,
    siparisSatiriId: b.siparisSatiriId, iadeSiparisSatiriId: b.iadeSiparisSatiriId, patlatmaId: g.patlatmaId ?? null, teslimBagli: b.teslimBagli, siparisPartiId: b.siparisPartiId,
    acilisKaynagi: g.smartesNo == null ? (ek?.acilisKaynagi ?? null) : 'smartes', smartesNo: g.smartesNo ?? null, rotaBekliyor: ek?.rotaBekliyor ?? false, eskiRevizyonGerekcesi: b.eskiRevizyonGerekcesi,
    parcaRevizyonu: parca.yazi, telafiKaynakEmirId: g.telafiKaynakEmirId ?? null, besledigiEmirId: g.besledigiEmirId ?? null, besledigiDugum: g.besledigiDugum ?? null,
  }, acanId);
  return { id, parcaUyarisi: parca.uyari };
}

// E-1, 224: aktif projeler ve her birinin siparişinde emre bağlanabilecek satırlar; açma yetkisi uretimEmriAc'takiyle aynıdır.
export async function acilisSecenekleri(db: Db, kullanici: Kullanici, malzemeNo: number, emirTuru: EmirTuru = 'seri'): Promise<AcilisSecenekleri> {
  islemDenetle(kullanici, ['uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'rota.emre-kopyala']);
  const projeler = await projeSecenekleri(db);
  const siparisler = new Map<number, Awaited<ReturnType<typeof siparisAyrintisi>>>();
  for (const id of new Set(projeler.flatMap((p) => p.siparisIdleri))) siparisler.set(id, await siparisAyrintisi(db, id));
  const projeninSiparisleri = (p: { siparisIdleri: readonly number[] }) => p.siparisIdleri.flatMap((id) => { const x = siparisler.get(id); return x === undefined ? [] : [x]; });
  const satirIdleri = projeler.flatMap((p) => projeninSiparisleri(p).flatMap((sp) => adaySatirlar(sp, malzemeNo).map((x) => x.id)));
  const acikAdet = new Map((satirIdleri.length === 0 ? [] : await s.satirlarinAcikAdetleri(db, satirIdleri)).map((x) => [x.satirId, x.adet]));
  return {
    projeZorunlu: projeZorunluMu(emirTuru),
    rotasizAcik: await sistemAyariOku(db, 'uretim-emirleri.rotasiz-emir'),
    revizyon: await emirRevizyonu(db, malzemeNo),
    projeler: projeler.map((p) => ({
      id: p.id, kod: p.kod, ad: p.ad, firmaAd: projeninSiparisleri(p)[0]?.firmaAd ?? null,
      satirlar: projeninSiparisleri(p).flatMap((siparis) => adaySatirlar(siparis, malzemeNo).map((x) => ({
        id: x.id, siparisNo: siparis.no, musteriSiparisNo: siparis.musteriSiparisNo, satirNo: x.sira, adet: x.miktar, termin: x.termin ?? siparis.termin, acikEmirAdedi: acikAdet.get(x.id) ?? '0', partiler: x.partiler,
      }))),
    })),
  };
}

// UE-RA-0 (B13): malzemeli emir rota seçmeden, adımsız açılır; adımları sonradan Reçete ve Rota'da eklenir. "Rotasız üretim emri"
// ayarı kapalıysa açılmaz.
export async function rotasizEmirAc(db: Db, kullanici: Kullanici, g: EmirBasligi): Promise<{ uretimEmriId: number; uyarilar?: string[] }> {
  const acanId = islemDenetle(kullanici, ['uretim-emirleri.rotasiz-ac']);
  if (!(await sistemAyariOku(db, 'uretim-emirleri.rotasiz-emir'))) throw cakisma(ROTASIZ_EMIR_KAPALI);
  const b = await basligiDenetle(db, g);
  const uretimEmriId = (await basligiYaz(db, acanId, g, b, null, null)).id;
  await acilanEmriHaberVer(db, uretimEmriId, acanId);
  return b.uyarilar.length === 0 ? { uretimEmriId } : { uretimEmriId, uyarilar: b.uyarilar };
}

// UE-SA-04 (3272-2 a): sipariş onayında yürürlükte rotası olmayan kalemin emri adımsız, "rota bekliyor" ve taslak açılır. Rotasız emir
// ayarına bağlı değildir: emir planlanmaz ve başlatılmaz, rota yürürlüğe girince dolar (224'ün amacı korunur).
export async function rotaBekleyenEmirAc(db: Db, kullanici: Kullanici, g: EmirBasligi): Promise<{ uretimEmriId: number }> {
  const acanId = islemDenetle(kullanici, ['uretim-emirleri.emir-ac', 'rota.emre-kopyala']);
  const b = await basligiDenetle(db, g);
  const uretimEmriId = (await basligiYaz(db, acanId, { ...g, taslak: true }, b, null, null, { acilisKaynagi: g.iadeSiparisSatiriId == null ? 'siparis_onayi' : null, rotaBekliyor: true })).id;
  await acilanEmriHaberVer(db, uretimEmriId, acanId);
  return { uretimEmriId };
}

// 4298 (Risk n2): istasyonunda parça olan bekleyen adım dış kontrole (kaynaksız) çevrilmez; parça sahipsiz kalırdı. Stok bağlar;
// bağlı değilse hiçbir adım parçalı sayılmaz (yalnız testte ve stoksuz kurulumda).
export type IstasyondaParcaOkuyucusu = (db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number; istasyonId: number | null }[]) => Promise<Set<number>>;
let istasyondaParca: IstasyondaParcaOkuyucusu | null = null;
export function istasyondaParcaOkuyucusuKaydet(o: IstasyondaParcaOkuyucusu | null): IstasyondaParcaOkuyucusu | null {
  const onceki = istasyondaParca;
  istasyondaParca = o;
  return onceki;
}

export async function bagliMuayeneler(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  const sonRandevu = new Map((await muayeneRandevulari(db, isEmriIdleri)).map((r) => [r.isEmriId, r.hal]));
  const kararli = (await muayeneKararlari(db, isEmriIdleri)).filter((k) => k.geriNeden === null).map((k) => k.isEmriId);
  return new Set([...kararli, ...[...sonRandevu].filter(([, hal]) => hal === 'acik').map(([id]) => id)]);
}

// 5546: başka işten artan parça verilmiş adımlar (parça o adımın çıktısıdır) ve parçanın numaralı lotla gelip gelmediği. Rota uygulandıktan sonra stok, karşılığı kalmayan onay isteğini kapatır.
// Bağlı değilse parça verilmemiş sayılır (yalnız testte ve stoksuz kurulumda).
export type VerilmisParcaOkuyucusu = (db: Db, uretimEmriId: number, adimlar: readonly { isEmriId: number; opNo: number }[]) => Promise<ReadonlyMap<number, boolean>>;
let verilmisParca: VerilmisParcaOkuyucusu | null = null;
export function verilmisParcaOkuyucusuKaydet(o: VerilmisParcaOkuyucusu | null): void { verilmisParca = o; }
export const verilmisParcaliIsler = async (db: Db, uretimEmriId: number, adimlar: readonly { id: number; opNo: number }[]): Promise<ReadonlyMap<number, boolean>> =>
  await verilmisParca?.(db, uretimEmriId, adimlar.map((i) => ({ isEmriId: i.id, opNo: i.opNo }))) ?? new Map<number, boolean>();
export type RotaUygulandiDinleyicisi = (db: Db, uretimEmriId: number) => Promise<void>;
let rotaUygulandi: RotaUygulandiDinleyicisi | null = null;
export function rotaUygulandiDinleyicisiKaydet(d: RotaUygulandiDinleyicisi | null): void { rotaUygulandi = d; }

// Bekleyen adımların rotadan gelen malzemesini korunan adımların emirdeki malzemesine göre düzeltir (bekleyenMalzemeleri); listeyi yerinde
// değiştirir, "değişenler" satırlarını döner. İkame edilmiş malzeme rotadaki asıl kartıyla sayılır.
async function korunanMalzemesiniDus(
  db: Db, uretimEmriId: number, rota: IsEmriGirdisi[], mevcut: readonly IsEmriSatiri[], plan: IsEmriPlani, korunan: ReadonlySet<number>,
): Promise<string[]> {
  const asil = new Map((await s.bilesenIkameleri(db, [uretimEmriId])).map((k) => [k.alternatifMalzemeNo, k.anaMalzemeNo]));
  const emirde = grupla(
    (await s.bilesenleriGetir(db, mevcut.map((i) => i.id))).map((b) => ({ ...b, malzemeNo: asil.get(b.malzemeNo) ?? b.malzemeNo })), (b) => b.isEmriId);
  const idler = new Map(mevcut.map((i) => [i.opNo, i.id]));
  const adim = (opNo: number) => ({ opNo, emirde: emirde.get(idler.get(opNo) ?? 0) ?? [], rotada: rota.find((r) => r.opNo === opNo)?.bilesenler ?? [] });
  const { malzemeler, farklar } = bekleyenMalzemeleri(
    [...korunan].map(adim), rota.filter((r) => !korunan.has(r.opNo)).map((r) => adim(r.opNo)), plan.sil.flatMap((op) => adim(op).emirde));
  if (farklar.length === 0) return [];
  for (const op of new Set(farklar.map((f) => f.opNo))) {
    const n = rota.findIndex((x) => x.opNo === op);
    rota[n] = { ...rota[n]!, bilesenler: malzemeler.get(op)!.map((m) => ({ malzemeNo: m.malzemeNo, miktar: m.miktar, ...(m.fireYuzde === undefined ? {} : { fireYuzde: m.fireYuzde }) })) };
  }
  const adlar = await malzemeOzetleri(db, farklar.map((f) => f.malzemeNo));
  return farklar.map((f) => malzemeFarkiMetni(f, adlar.get(f.malzemeNo)?.kod ?? `#${String(f.malzemeNo)}`));
}

const kaynakGecerli = async (db: Db, k: IsEmriGirdisi['kaynak']): Promise<boolean> => {
  try { await kaynakCoz(db, k); return true; } catch (h) { if (h instanceof UygulamaHatasi) return false; throw h; }
};
// Bekleyen adımların rotadan gelen hâli emirdekiyle birleşir (adimBirlestir). Listeyi yerinde değiştirir. Adımın geldiği revizyon okunamıyorsa
// ya da operasyonu o revizyonda yoksa rotanınki yazılır.
async function emirdekiyleBirlestir(
  db: Db, rota: IsEmriGirdisi[], bekleyen: readonly IsEmriSatiri[], ihlal: (l: readonly IsEmriGirdisi[]) => string | null,
  eskiAdim: (i: IsEmriSatiri) => Promise<IsEmriGirdisi | undefined>,
): Promise<{ satirlar: string[]; siparisli: Set<number>; ezilen: { emir: AdimHali; son: IsEmriGirdisi; deger: EzilenDegerler }[] }> {
  const fasonlar = bekleyen.filter(fasonMu);
  const siparisler = fasonlar.length === 0 ? new Map<number, string[]>() : await acikFasonSiparisleri(db, fasonlar.map((i) => i.id));
  const hareketler = grupla(fasonlar.length === 0 ? [] : await s.fasonHareketleriGetir(db, fasonlar.map((i) => i.id)), (h) => h.isEmriId);
  const adaylar = grupla(await s.adaylariGetir(db, bekleyen.map((i) => i.id)), (a) => a.isEmriId);
  const siparisli = new Set<number>();
  const girdiler = new Map<number, Parameters<typeof adimBirlestir<IsEmriGirdisi>>[0]>();
  for (const i of bekleyen) {
    const yeni = rota.find((r) => r.opNo === i.opNo), eski = await eskiAdim(i);
    if (yeni === undefined || eski === undefined) continue;
    if (siparisler.has(i.id) || gonderimiKaldi(hareketler.get(i.id) ?? [])) siparisli.add(i.opNo);
    const kaynak = mevcutKaynak(i);
    const ayniKaynak = kaynak === null || (kaynak.tur === yeni.kaynak?.tur && kaynak.id === yeni.kaynak.id);
    girdiler.set(i.opNo, {
      eski, yeni, siparisli: siparisli.has(i.opNo), yerRotadan: ayniKaynak || siparisli.has(i.opNo) || await kaynakGecerli(db, kaynak) ? null : 'gecersiz',
      emir: {
        opNo: i.opNo, ad: i.ad, operasyonTipiId: i.operasyonTipiId, kaynak, fasonFirmasiz: i.fasonFirmasiz, istasyonId: i.istasyonId, kontrolDisi: i.kontrolDisi,
        ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk, terminGun: i.terminGun, fasonTuru: i.fasonTuru, donusKontrolu: i.donusKontrolu,
        kontrolBeklemeGun: i.kontrolBeklemeGun, kontrolTuru: i.kontrolTuru, muayeneSuresiSaat: i.muayeneSuresiSaat === null ? null : Number(i.muayeneSuresiSaat),
        adaylar: (adaylar.get(i.id) ?? []).map((a) => ({ kaynak: a.makineId !== null ? { tur: 'makine', id: a.makineId } : { tur: 'kisi', id: a.kisiId! }, ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk })),
      },
    });
  }
  const birlesik = new Map([...girdiler].map(([op, g]) => [op, adimBirlestir(g)]));
  const uydurulmus = yerleriUydur(rota.map((r) => birlesik.get(r.opNo) ?? { adim: r, satirlar: [], kaynakKorundu: false, yerKorundu: false }), (b) => b.yerKorundu,
    (b) => adimBirlestir({ ...girdiler.get(b.adim.opNo)!, yerRotadan: 'kural' }), (l) => ihlal(l.map((b) => b.adim)));
  const satirlar: string[] = [];
  for (const [n, b] of uydurulmus.entries()) {
    const rotadakiler = new Set((rota[n]!.adaylar ?? []).map((a) => `${a.kaynak.tur}:${String(a.kaynak.id)}`));
    const kalan: NonNullable<IsEmriGirdisi['adaylar']> = [];
    for (const a of b.adim.adaylar ?? []) {
      if (rotadakiler.has(`${a.kaynak.tur}:${String(a.kaynak.id)}`) || await kaynakGecerli(db, a.kaynak)) kalan.push(a);
      else satirlar.push(`OP ${String(b.adim.opNo)}: artık kullanılamayan aday çıkarıldı`);
    }
    rota[n] = { ...b.adim, ...(b.adim.adaylar === undefined ? {} : { adaylar: kalan }) };
    satirlar.push(...b.satirlar);
  }
  const korunan = uydurulmus.filter((b) => b.kaynakKorundu).length;
  const tezgahi = (k: IsEmriGirdisi['kaynak']) => (k === null || k.tur === 'fason' ? null : `${k.tur}:${String(k.id)}`);
  const degisen = uydurulmus.filter((b) => { const eski = tezgahi(girdiler.get(b.adim.opNo)?.emir.kaynak ?? null); return eski !== null && eski !== tezgahi(b.adim.kaynak); }).map((b) => b.adim.opNo);
  const ezilen = uydurulmus.flatMap((b) => {
    const g = girdiler.get(b.adim.opNo), deger = g === undefined ? null : ezilenDegerler({ eski: g.eski, emir: g.emir, son: b.adim });
    return g === undefined || deger === null ? [] : [{ emir: g.emir, son: b.adim, deger }];
  });
  return { satirlar: [...satirlar, ...(degisen.length > 0 ? [tezgahDegistiSatiri(degisen)] : []), ...(korunan > 0 ? [kaynakKorunduSatiri(korunan)] : [])], siparisli, ezilen };
}

// Emirde rotadan ayrı duran (elle değiştirilmiş, eklenmiş ya da çıkarılmış) adım var mı; rota, adımların geldiği revizyonundur.
export async function elleDegisenAdimlar(db: Db, adimlar: readonly IsEmriSatiri[], rota: readonly IsEmriGirdisi[]): Promise<boolean> {
  const l = adimlar.filter((i) => !otomatikKontrolMu(i));
  if (l.length !== rota.length || l.some((i) => !rota.some((r) => r.opNo === i.opNo))) return true;
  const { satirlar } = await emirdekiyleBirlestir(db, [...rota], l, () => null, (i) => Promise.resolve(rota.find((r) => r.opNo === i.opNo)));
  return satirlar.length > 0;
}

// Adımın değerlerinin geldiği revizyondaki hâli; revizyon ya da operasyon bilinmiyorsa undefined.
function eskiAdimBulucu(
  baglar: ReadonlyMap<number, { operasyonId: number | null; degerRevizyonId: number | null }>, revizyonu: (isEmriId: number) => number | null,
  eskiRota: ((revizyonId: number) => Promise<IsEmriGirdisi[]>) | undefined,
): (i: IsEmriSatiri) => Promise<IsEmriGirdisi | undefined> {
  const okunan = new Map<number, IsEmriGirdisi[]>();
  return async (i) => {
    const bag = baglar.get(i.id), revizyon = bag?.degerRevizyonId ?? revizyonu(i.id);
    if (eskiRota === undefined || revizyon === null || bag?.operasyonId == null) return undefined;
    if (!okunan.has(revizyon)) okunan.set(revizyon, await eskiRota(revizyon));
    return okunan.get(revizyon)!.find((x) => x.operasyonId === bag.operasyonId);
  };
}

// 5693: emirde elle verilmiş hangi tezgâh, süre ve termin yeni rotayla değişecek; yazmaz. rota: emrin numaralarına çevrilmiş adımlar.
export async function elleEzilenler(
  db: Db, adimlar: readonly IsEmriSatiri[], rota: readonly IsEmriGirdisi[], revizyonu: (isEmriId: number) => number | null, eskiRota: (revizyonId: number) => Promise<IsEmriGirdisi[]>,
): Promise<{ opNo: number; metin: string }[]> {
  const baglar = new Map((await s.isEmriOperasyonlari(db, adimlar.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  const { ezilen } = await emirdekiyleBirlestir(db, [...rota], adimlar.filter((i) => rota.some((r) => r.opNo === i.opNo)), (l) => isEmirleriIhlali(ihlalOzeti(l)), eskiAdimBulucu(baglar, revizyonu, eskiRota));
  if (ezilen.length === 0) return [];
  const kimlik = (k: AdimHali['kaynak']) => ({ makineId: k?.tur === 'makine' ? k.id : null, kisiId: k?.tur === 'kisi' ? k.id : null });
  const ad = await adlariAl(db, [], [], [], ezilen.flatMap((x) => [kimlik(x.emir.kaynak), kimlik(x.son.kaynak)]));
  const yeri = (h: AdimHali): string => {
    const k = kaynakAdi(ad, kimlik(h.kaynak));
    if (k !== null) return k.kod ?? k.ad ?? '';
    return h.kaynak?.tur === 'fason' || h.fasonFirmasiz === true ? 'fason' : h.istasyonId == null ? 'seçilmemiş' : ad.istasyon.get(h.istasyonId)?.ad ?? 'seçilmemiş';
  };
  return ezilen.map(({ emir, son, deger: d }) => ({
    opNo: son.opNo,
    metin: [...(d.yer ? [`yer ${yeri(emir)} → ${yeri(son)}`] : []), ...([['hazırlık', d.hazirlik], ['süre', d.sure], ['termin', d.termin]] as const).flatMap(([a, x]) => (x === null ? [] : [`${a} ${x[0]} → ${x[1]}`]))].join(', '),
  }));
}

// Yeni patlatmanın düğümü -> emirdeki düğüm ve emirdeki düğümün geldiği rota revizyonu (5693).
export interface DugumEsleri { esler: ReadonlyMap<string, string>; eskiRevizyonlar: ReadonlyMap<string, number> }
export const sayiYaz = (x: number): string => String(Math.round(x * 10_000) / 10_000).replace('.', ',');
export function dugumluAdimlar(
  adimlar: readonly IsEmriSatiri[], dugumler: ReadonlyMap<number, { dugum: string; kaynakOpNo: number }>, baglar: ReadonlyMap<number, { operasyonId: number | null }>,
): { opNo: number; operasyonId: number | null; dugum: string; kaynakOpNo: number }[] {
  return adimlar.map((i) => {
    const d = i.tur === 'rota' ? dugumler.get(i.id) : undefined;
    return { opNo: i.opNo, operasyonId: baglar.get(i.id)?.operasyonId ?? null, dugum: d?.dugum ?? '', kaynakOpNo: d?.kaynakOpNo ?? 0 };
  });
}

// UE-02 "emirlere uygula": rotanın yeni hâli güvenli kipte uygulanır. Başlamış ya da bitmiş iş emri korunur.
// surum: çağıranın kararını verdiği emrin sürümü; satır kilidi alındıktan sonra denetlenir, arada değişen emir yenilenmez.
// eskiRota: bir revizyonun adımları; emirde değiştirilmiş alan onunla ayırt edilir. Verilmezse bekleyen adımın bütün alanları rotadan yazılır.
// dugumler (5693): adımları olan, hiç başlamamış çok katmanlı emrin yeni patlatmaya geçişi; koşulları katmanliEmriYenile denetler.
export async function isEmirleriniYenile(
  db: Db, kullanici: Kullanici, uretimEmriId: number,
  girdi: { kaynakRotaRevizyonId: number; isEmirleri: IsEmriGirdisi[]; surum?: number; eskiRota?: (revizyonId: number) => Promise<IsEmriGirdisi[]>; patlatmaId?: number | undefined; dugumler?: DugumEsleri },
): Promise<{ degisenler: string[] }> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.emir-ac', 'rota.emre-kopyala']);
  const e = await kilitliUstEmir(db, uretimEmriId);
  surumDenetle(e, girdi.surum);
  if (girdi.dugumler === undefined) await cokKatmanliDegil(db, uretimEmriId, ROTA_ADIM_ADIM_UYGULANMAZ);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  girdiDenetle(girdi.isEmirleri);
  const tipler = await tipKimlikleri(db);
  const hepsi = await s.isEmirleriGetir(db, [uretimEmriId]);
  if (girdi.patlatmaId !== undefined) {
    // Adımı olmayan taslak dolar ya da hiç başlamamış çok katmanlı emir yenilenir. Bağ adımlardan önce yazılır, adımın denetimi onu okur.
    const ihlal = dugumGirdisiIhlali(girdi.patlatmaId, girdi.isEmirleri);
    if (ihlal !== null) throw dogrulama(ihlal, 'isEmirleri');
    if (girdi.dugumler === undefined ? hepsi.length > 0 || e.durum !== 'taslak' : !(await hicBaslamamis(db, uretimEmriId))) throw cakisma(ROTA_ADIM_ADIM_UYGULANMAZ);
    await s.emirPatlatmasiYaz(db, uretimEmriId, girdi.kaynakRotaRevizyonId, girdi.patlatmaId);
  }
  // 3250 b: açık emir numarasını korur; rota adımları operasyon kimliğiyle emrin numarasına çevrilir (yeni adım emrin en büyüğü + 10).
  const baglar = new Map((await s.isEmriOperasyonlari(db, hepsi.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  const dugumu = new Map(girdi.dugumler === undefined ? [] : (await s.dugumleriGetir(db, [uretimEmriId])).map((d) => [d.isEmriId, d]));
  // Boş emre patlamış rotanın adımları kendi numarasıyla girer (cokKatmanaCevir), çevrilmez.
  const g = girdi.dugumler !== undefined
    ? { ...girdi, isEmirleri: katmanliRotayiEmreCevir(dugumluAdimlar(hepsi, dugumu, baglar), girdi.isEmirleri, girdi.dugumler.esler) }
    : girdi.patlatmaId !== undefined ? { ...girdi } : { ...girdi, isEmirleri: rotayiEmreCevir(
    hepsi.filter((i) => i.tur === 'rota').map((i) => ({ opNo: i.opNo, operasyonId: baglar.get(i.id)?.operasyonId ?? null })), girdi.isEmirleri) };
  const bekleyenGkk = hepsi.filter((i) => otomatikKontrolMu(i) && i.durum === 'bekliyor');
  const mevcut = hepsi.filter((i) => !bekleyenGkk.includes(i));
  const bolunmus = e.ustEmirId !== null || dogrudanAltPartiler(await s.altPartilerGetir(db, [uretimEmriId]), uretimEmriId).length > 0;
  if (girdi.dugumler !== undefined && (bolunmus || mevcut.some((i) => i.tur !== 'rota'))) throw cakisma(ROTA_ADIM_ADIM_UYGULANMAZ);
  // Kola konmuş rework, tamir ya da ek adım rotada yoktur; güvenli kip onu "rotada yok" diye silerdi. Böyle kol olduğu gibi kalır.
  if (mevcut.some((i) => i.tur !== 'rota')) return { degisenler: ['Ek adımlı parti değiştirilmedi'] };
  // Kol rotanın yalnız bir dilimini taşır: bütün rota ona uygulanırsa bölünmeden önceki ve birleşmeden sonraki adımlar ikinci kez yapılırdı.
  // Açık kolu olan üstte adım silinip eklenirse kolun birleşme adımı kaybolabilir. İkisi de kol katılana dek olduğu gibi kalır.
  if (bolunmus) return { degisenler: ['Bölünmüş parti değiştirilmedi'] };
  const plan = guvenliUygula(mevcut, g.isEmirleri);
  // Korunan adım yerinde (sırasıyla) kalır, yalnız güncellenmez; başlamış adım gibi sayılmaz (önüne yeni adım girebilir).
  const disaDonen = mevcut.filter((i) => !i.kontrolDisi && plan.guncelle.includes(i.opNo) && g.isEmirleri.some((r) => r.opNo === i.opNo && r.kontrolDisi === true));
  const parcali = disaDonen.length === 0 || istasyondaParca === null ? new Set<number>()
    : await istasyondaParca(db, disaDonen.map((i) => ({ isEmriId: i.id, uretimEmriId, istasyonId: i.istasyonId })));
  const parcaliOp = disaDonen.filter((i) => parcali.has(i.id)).map((i) => i.opNo);
  // 5526: randevusu açık ya da kararı olan muayene yeni tanımı almaz; randevu ve karar verildiği tanımla kalır.
  const guncellenecek = mevcut.filter((i) => plan.guncelle.includes(i.opNo));
  const baglanan = await bagliMuayeneler(db, guncellenecek.map((i) => i.id));
  const muayeneliOp = guncellenecek.filter((i) => baglanan.has(i.id)).map((i) => i.opNo);
  // Risk n4: korunan (başlamış ya da parçalı) adım rotadakinden farklı kalınca dış kontrolün öncülü fason olmayabilir: o dış kontrol
  // yazılmaz (güncellenecekse eski hâli kalır, eklenecekse eklenmez); r1 açılıştaki gibi emirde de tutar.
  const sonHal = (rota: readonly IsEmriGirdisi[]) => plan.sira.map((op, n) => {
    const m = mevcut.find((i) => i.opNo === op);
    const r = rota.find((i) => i.opNo === op);
    const eskiKalir = m !== undefined && (plan.koru.includes(op) || parcaliOp.includes(op) || muayeneliOp.includes(op));
    return eskiKalir || r === undefined
      ? { sira: n + 1, opNo: op, kaynakTuru: m !== undefined && fasonMu(m) && !m.fasonFirmasiz ? 'fason' as const : null, fasonFirmasiz: m?.fasonFirmasiz ?? false,
        bagimlilik: m?.bagimlilik ?? 'bekleyen', kontrolDisi: m?.kontrolDisi ?? false, oncullerOpNo: r?.onculler?.map((o) => o.opNo) ?? null }
      : { sira: n + 1, opNo: op, kaynakTuru: r.kaynak?.tur ?? null, fasonFirmasiz: r.fasonFirmasiz === true, bagimlilik: r.bagimlilik,
        kontrolDisi: r.kontrolDisi === true, oncullerOpNo: r.onculler?.map((o) => o.opNo) ?? null };
  });
  // Rotanın kendi bozduğu dış kontrol yukarıdaki gibi ele alınır; ölçülen, emirde korunan yerin bozduğudur.
  const rotaninBozdugu = new Set(onculsuzDisKontroller(sonHal(g.isEmirleri)));
  const ihlal = (l: readonly IsEmriGirdisi[]): string | null => {
    const op = onculsuzDisKontroller(sonHal(l)).filter((x) => !rotaninBozdugu.has(x));
    return op.length > 0 ? op.join() : isEmirleriIhlali(ihlalOzeti(l));
  };
  const { satirlar: korunanSatirlari, siparisli } = await emirdekiyleBirlestir(db, g.isEmirleri, mevcut.filter((i) => plan.guncelle.includes(i.opNo) && !parcaliOp.includes(i.opNo) && !muayeneliOp.includes(i.opNo)), ihlal,
    eskiAdimBulucu(baglar, (id) => (girdi.dugumler === undefined ? e.kaynakRotaRevizyonId : girdi.dugumler.eskiRevizyonlar.get(dugumu.get(id)?.dugum ?? '') ?? null), girdi.eskiRota));
  const onculsuz = onculsuzDisKontroller(sonHal(g.isEmirleri)).filter((op) => plan.guncelle.includes(op) || plan.ekle.includes(op));
  const korunan = [...parcaliOp, ...muayeneliOp, ...onculsuz.filter((op) => plan.guncelle.includes(op))];
  const onde = oneDusenYeniAdimlar(plan, g.isEmirleri);
  if (onde.length > 0) throw cakisma(yeniAdimOndeIletisi(onde));
  await lotluAdimKalkmasin(db, mevcut.filter((i) => plan.sil.includes(i.opNo)));
  await s.kollariKilitle(db, uretimEmriId);
  const korunanIds = mevcut.filter((i) => plan.koru.includes(i.opNo)).map((i) => i.id);
  const parcalar = await s.girilmisParcalar(db, mevcut.map((i) => i.id));
  const girilen = new Map(parcalar.map((x) => [x.isEmriId, x.adet]));
  const koldan = new Map(parcalar.map((x) => [x.isEmriId, x.koldan]));
  const verilmis = await verilmisParcaliIsler(db, uretimEmriId, mevcut);
  // Otomatik kontrol adımı güncellemede silinip yeniden konur; sıra onsuz karşılaştırılır.
  const ardindakiler = (l: readonly IsEmriSatiri[], id: number): IsEmriSatiri[] => {
    const gorunen = gorunenAdimlar(l, new Set(l.filter((i) => otomatikKontrolMu(i) && i.durum === 'bekliyor').map((i) => i.id)));
    return gorunen.filter((i) => adimOnculleri(gorunen, i).some((x) => x.adim.id === id));
  };
  const sonAdimMi = async (): Promise<Map<number, boolean>> => new Map((await s.adimUretimSatirlariGetir(db, [...new Set([...korunanIds, ...verilmis.keys()])])).map((x) => [x.isEmriId, x.sonAdim]));
  const sondu = await sonAdimMi();
  const malzemeFarklari = await korunanMalzemesiniDus(db, uretimEmriId, g.isEmirleri, mevcut, plan, new Set([...plan.koru, ...korunan]));
  for (const i of bekleyenGkk) await bekleyeniSil(db, i.id);
  const rotada = new Map(g.isEmirleri.map((i) => [i.opNo, i]));
  const kimlik = new Map(mevcut.map((i) => [i.opNo, i.id]));
  const eskiHali = new Map(mevcut.map((i) => [i.opNo, i]));
  const degisenler: string[] = [];
  let degisti = false;
  for (const op of plan.sil) {
    const id = kimlik.get(op);
    if (id !== undefined) await bekleyeniSil(db, id);
    degisenler.push(`OP ${op} çıkarıldı`);
    degisti = true;
  }
  for (const [i, op] of plan.sira.entries()) {
    const ie = rotada.get(op);
    const id = kimlik.get(op);
    if (plan.koru.includes(op) || korunan.includes(op)) {
      if (id !== undefined) await s.isEmriSirasiYaz(db, id, i + 1);
      const eski = eskiHali.get(op);
      if (muayeneliOp.includes(op) && ie !== undefined && eski !== undefined && isEmriFarki(eski, await yaziyaCevir(db, ie, i + 1, tipler)) !== null) {
        degisenler.push(muayeneTanimiKorundu(op));
      }
    } else if (plan.guncelle.includes(op) && ie !== undefined && id !== undefined) {
      const yazi = await yaziyaCevir(db, ie, i + 1, tipler, siparisli.has(op));
      await bekleyeniGuncelle(db, id, yazi);
      await eklerYaz(db, uretimEmriId, id, ie);
      if (girdi.dugumler !== undefined && ie.dugum != null) {
        await s.isEmriDugumuYaz(db, id, ie.dugum);
        const once = Number(dugumu.get(id)?.birimCarpani), simdi = Number(ie.dugum.birimCarpani);
        if (once !== simdi) degisenler.push(`OP ${op}: bir ürün için adet ${sayiYaz(once)} → ${sayiYaz(simdi)}`);
      }
      const eski = eskiHali.get(op);
      const fark = eski === undefined ? null : isEmriFarki(eski, yazi);
      if (fark !== null) { degisenler.push(fark); degisti = true; }
    } else if (plan.ekle.includes(op) && ie !== undefined && !onculsuz.includes(op)) {
      const yeni = await s.isEmriEkle(db, uretimEmriId, await yaziyaCevir(db, ie, i + 1, tipler));
      await eklerYaz(db, uretimEmriId, yeni, ie);
      await isEmriHazirligiEkle(db, kisiId, uretimEmriId, yeni, op);
      degisenler.push(`OP ${op} eklendi`);
      degisti = true;
    }
  }
  if (plan.koru.some((op) => !rotada.has(op))) degisenler.push('Başlamış ya da bitmiş iş emirleri korundu');
  for (const op of parcaliOp) degisenler.push(`OP ${String(op)}: parça istasyonda, dış kontrole çevrilmedi`);
  for (const op of onculsuz) degisenler.push(`OP ${String(op)}: öncülü fason değil, dış kontrol ${plan.ekle.includes(op) ? 'eklenmedi' : 'olarak yazılmadı'}`);
  await onculleriKopyala(db, g.isEmirleri, new Map((await s.isEmirleriGetir(db, [uretimEmriId])).map((i) => [i.opNo, i.id])));
  degisenler.push(...korunanSatirlari, ...malzemeFarklari);
  // Çok katmanlı emirde adım revizyonunu patlatmadan alır; hiç başlamamış emirde korunan statü yoktur.
  if (e.kaynakRotaRevizyonId !== null && girdi.dugumler === undefined) {
    const kalan = mevcut.filter((i) => !plan.sil.includes(i.opNo));
    const yazilan = statuRevizyonlari(kalan.map((i) => ({
      id: i.id, baslamis: i.durum !== 'bekliyor', rotadaVar: rotada.has(i.opNo), girilen: girilen.get(i.id) ?? 0, verilmis: verilmis.has(i.id), statuRevizyonId: baglar.get(i.id)?.statuRevizyonId ?? null,
    })), e.kaynakRotaRevizyonId);
    // Güncellenmeyen adımın değerleri geldiği revizyonundur; sonraki güncelleme onu emirde değiştirilmiş sanmasın.
    await s.degerRevizyonuKoru(db, kalan.filter((i) => plan.koru.includes(i.opNo) || korunan.includes(i.opNo)).map((i) => i.id), e.kaynakRotaRevizyonId);
    for (const r of new Set(yazilan.map((x) => x.revizyonId))) await s.statuRevizyonuYaz(db, yazilan.filter((x) => x.revizyonId === r).map((x) => x.id), r);
  }
  await s.emirKaynakRevizyonuYaz(db, uretimEmriId, g.kaynakRotaRevizyonId);
  await kolYerleriniTasi(db, uretimEmriId, hepsi);
  await otomatikGkkKoy(db, kisiId, uretimEmriId);
  const son = await sonAdimMi();
  const sonAdimIhlali = sonAdimDegisimi(mevcut.filter((i) => sondu.has(i.id)).map((i) => ({
    opNo: i.opNo, girilen: girilen.get(i.id) ?? 0, sondu: sondu.get(i.id) === true, son: son.get(i.id) === true,
  })), plan.sil);
  if (sonAdimIhlali !== null) throw cakisma(sonAdimIhlali);
  const verilmisIhlali = verilmisParcaIhlali(mevcut.filter((i) => verilmis.has(i.id)).map((i) => ({ opNo: i.opNo, cikar: plan.sil.includes(i.opNo), son: son.get(i.id) === true, lotla: verilmis.get(i.id) === true })));
  if (verilmisIhlali !== null) throw cakisma(verilmisIhlali);
  const kolParcali = mevcut.filter((i) => (koldan.get(i.id) ?? 0) > 0 && ardindakiler(hepsi, i.id).some((x) => x.durum !== 'tamam'));
  if (kolParcali.length > 0) {
    const yeni = await s.isEmirleriGetir(db, [uretimEmriId]);
    const arada = kolParcasiAradaKalir(kolParcali.map((i) => ({
      opNo: i.opNo, koldan: koldan.get(i.id) ?? 0, once: ardindakiler(hepsi, i.id).map((x) => x.opNo),
      sonra: yeni.some((x) => x.id === i.id) ? ardindakiler(yeni, i.id).map((x) => x.opNo) : null,
    })));
    if (arada !== null) throw cakisma(arada);
  }
  await siradakiIstasyonuYaz(db, uretimEmriId);
  await rotaUygulandi?.(db, uretimEmriId);
  if (degisti || girdi.dugumler !== undefined) await isEmirleriDegistiBildir(db, { uretimEmriId, kisiId });
  return { degisenler };
}

/* ---------------- okuma (UE19 liste ve ayrıntı) ---------------- */

interface Adlar {
  istasyon: Map<number, { id: number; kod: string | null; ad: string }>;
  tip: Map<number, { id: number; ad: string; kod: string }>;
  makine: Map<number, { kod: string; ad: string }>;
  kisi: Map<number, string>;
  firma: Map<number, { kod: string | null; ad: string }>;
  malzeme: Map<number, { id: number; kod: string | null; ad: string }>;
}

async function adlariAl(
  db: Db, isEmirleri: readonly IsEmriSatiri[], adaylar: readonly s.AdaySatiri[], malzemeNolari: readonly number[],
  ek: readonly { makineId: number | null; kisiId: number | null }[] = [],
): Promise<Adlar> {
  const makineIdleri = new Set([...isEmirleri.map((i) => i.makineId), ...adaylar.map((a) => a.makineId), ...ek.map((a) => a.makineId)].filter((x): x is number => x !== null));
  const makine = new Map((makineIdleri.size === 0 ? [] : await makineler(db, { pasiflerDahil: true })).flatMap((m) => (makineIdleri.has(m.id) ? [[m.id, { kod: m.kod, ad: m.ad }] as const] : [])));
  const kisiIdleri = [...isEmirleri.map((i) => i.kisiId), ...adaylar.map((a) => a.kisiId), ...ek.map((a) => a.kisiId)].filter((x): x is number => x !== null);
  const firmaIdleri = isEmirleri.map((i) => i.fasonFirmaId).filter((x): x is number => x !== null);
  return {
    istasyon: new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, { id: i.id, kod: i.kod, ad: i.ad }])),
    tip: new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, { id: t.id, ad: t.ad, kod: t.kod }])),
    makine,
    kisi: await kisiAdlari(db, kisiIdleri),
    firma: new Map([...(await firmaOzetleri(db, firmaIdleri))].map(([id, f]) => [id, { kod: f.kod, ad: f.ad }])),
    malzeme: new Map([...(await malzemeOzetleri(db, [...malzemeNolari]))].map(([no, m]) => [no, { id: no, kod: m.kod, ad: m.ad ?? m.kod }])),
  };
}

// 4669: plandaki bölünmüş işin payları salt okunur; bölünmemiş ya da plansız işte alan yok.
function planPaylari(ad: Adlar, paylar: readonly (PlanYeri & { adet: number })[] | undefined): Pick<IsEmri, 'planPaylari'> {
  const l = (paylar ?? []).flatMap((p) => { const k = kaynakAdi(ad, p); return k === null ? [] : [{ kaynak: k, adet: p.adet, baslangic: p.baslangic, bitis: p.bitis }]; });
  return l.length >= 2 ? { planPaylari: l } : {};
}

// 5657: canlı plana yazılmayan dış işin planlanan gidişi ve (emrin sonundaysa) dönüşü.
interface DisPlan { gidis: string | null; donus: string | null }
async function disIsPlanlari(db: Db, uretimEmriId: number, adimlar: readonly IsEmriSatiri[], planlanan: Awaited<ReturnType<PlanlananKaynakCozucusu>> | null): Promise<Map<number, DisPlan>> {
  const dis = planlanan === null ? [] : adimlar.filter((i) => disAdimMi(i) && i.durum !== 'iptal');
  if (dis.length === 0) return new Map();
  // Dönüş yalnız emrin sonundaki açık dış işte vardır; ötekinde plan hesabı kurulmaz.
  const sonda = new Set(sondakiDisAdimlar(adimlar.map((i) => ({ ...i, gidis: null, siparisGelisi: null, tahminGun: null }))).map((i) => i.id));
  const donusler = new Map((sonda.size === 0 ? [] : (await planBitisleri(db, [uretimEmriId])).get(uretimEmriId)?.donusler ?? []).map((d) => [d.isEmriId, d.donus]));
  return new Map(dis.map((i) => [i.id, { gidis: planlananGidis(adimlar, i, (id) => planlanan!.get(id)?.bitis ?? null), donus: donusler.get(i.id) ?? null }]));
}

// 4659, 5657: iş emrinin canlı plandaki yeri. Başlayan ve biten adımda da durur; iptal edilenin plan satırı kalsa da işi yoktur, yazılmaz.
function planAlanlari(ad: Adlar, planlanan: Awaited<ReturnType<PlanlananKaynakCozucusu>> | null, i: IsEmriSatiri, emirIptal: boolean, disPlan: DisPlan | undefined): Pick<IsEmri, 'planlanan' | 'planBaslangic' | 'planBitis' | 'planPaylari'> {
  if (planlanan === null) return {};
  const y = emirIptal || i.durum === 'iptal' ? undefined : planlanan.get(i.id);
  if (y === undefined) return { planlanan: null, planBaslangic: disPlan?.gidis ?? null, planBitis: disPlan?.donus ?? null };
  return { planlanan: kaynakAdi(ad, y), planBaslangic: y.baslangic, planBitis: y.bitis, ...planPaylari(ad, y.paylar) };
}

// Ad bulunamazsa kimlik gösterilir; ad uydurulmaz (yabancı anahtar kaydın var olduğunu garanti eder).
function kaynakAdi(ad: Adlar, k: { makineId: number | null; kisiId: number | null; fasonFirmaId?: number | null }): IsEmriKaynagi | null {
  if (k.fasonFirmaId != null) {
    const f = ad.firma.get(k.fasonFirmaId);
    return { tur: 'fason', id: k.fasonFirmaId, kod: f?.kod ?? null, ad: f?.ad ?? `#${k.fasonFirmaId}` };
  }
  if (k.makineId !== null) {
    const m = ad.makine.get(k.makineId);
    return { tur: 'makine', id: k.makineId, kod: m?.kod ?? null, ad: m?.ad ?? `#${k.makineId}` };
  }
  if (k.kisiId !== null) return { tur: 'kisi', id: k.kisiId, kod: null, ad: ad.kisi.get(k.kisiId) ?? `#${k.kisiId}` };
  return null;
}

const istasyonAdi = (ad: Adlar, id: number | null) => (id === null ? null : ad.istasyon.get(id) ?? { id, kod: null, ad: `#${id}` });

export function fasonOzeti(hareketler: readonly FasonHareketiSatiri[]) {
  let gonderilen = 0;
  let donenSaglam = 0;
  let donenHurda = 0;
  for (const h of hareketler) {
    if (h.yon === 'gidis') gonderilen += h.adet;
    else { donenSaglam += h.adet; donenHurda += h.hurdaAdet ?? 0; }
  }
  return { gonderilen, donenSaglam, donenHurda };
}

// 4514 b: fason adımının sayım satırı yoktur; stok sınırında ardılına giren dönen sağlamdır (fason bitmeden de).
// Gidişi sıfıra düzeltilen adımın hareket satırları durur ama firmada parçası yoktur; satırın varlığı gönderim sayılmaz (5464).
export function gonderimiKaldi(hareketler: readonly FasonHareketiSatiri[]): boolean {
  const o = fasonOzeti(hareketler);
  return o.gonderilen !== 0 || o.donenSaglam !== 0 || o.donenHurda !== 0;
}
export const fasonDonenSaglami = async (db: Db, isEmriId: number): Promise<number> => fasonOzeti(await s.fasonHareketleriGetir(db, [isEmriId])).donenSaglam;
// Bitmemiş fasonun kapanışta yazacağı sağlam (fasonTamamla): kalitenin kabul ettiği; karar yoksa dönen, dönüşü kalite kararına giren işte 0.
export const acikFasonSaglami = (model: KontrolModeli | null, hepsi: readonly IsEmriSatiri[], f: IsEmriSatiri, hareketler: readonly FasonHareketiSatiri[]): number =>
  f.gkkKabulAdet ?? (karantinaGkkFasonu(model, hepsi, f) ? 0 : fasonOzeti(hareketler).donenSaglam);

// 5020: firmaya yazılmış gidişler (net) ve firmada kalan adet: gidenden dönen ve hurda düşülür. hareket: işin gidiş ve dönüş kaydı sayısı.
export async function fasonFirmadaki(db: Db, isEmriId: number): Promise<{
  adet: number; giden: number; saglam: number; hurda: number; hareket: number; gidisler: { id: number; net: number; islem: string; zaman: string }[];
}> {
  const hareketler = await s.fasonHareketleriGetir(db, [isEmriId]);
  const o = fasonOzeti(hareketler);
  return {
    adet: Math.max(0, o.gonderilen - o.donenSaglam - o.donenHurda), giden: o.gonderilen, saglam: o.donenSaglam, hurda: o.donenHurda, hareket: hareketler.length,
    gidisler: await s.acikFasonGidisleri(db, isEmriId),
  };
}

// 3755: emre sabitlenen parça revizyonu; seçilmemiş emirde null.
export const parcaRevizyonuOf = (e: Pick<UstEmirSatiri, 'parcaRevizyonKodu' | 'parcaCizimBelgeId' | 'parcaCizimRevizyonId'>): { kod: string | null; belgeId: number; revizyonId: number } | null =>
  (e.parcaCizimRevizyonId === null || e.parcaCizimBelgeId === null ? null : { kod: e.parcaRevizyonKodu, belgeId: e.parcaCizimBelgeId, revizyonId: e.parcaCizimRevizyonId });

// 4282: üst kaydın görünen durumu partilerinden gelir (partiBasladi); kendi adımları çalışmaz.
// 4384: partiOzeti yalnız üst kayıtta dolu (ustKaydinOzeti); öbür emirde null.
function ozet(
  e: UstEmirSatiri, kendi: readonly IsEmriSatiri[], ad: Adlar, altEmirIdleri: number[], partiBasladi = false, partiOzeti: { parti: number; adet: number } | null = null,
): AdimliEmirOzeti {
  const sira = siradakiIsEmri(kendi);
  return {
    id: e.id, emirNo: e.emirNo, urun: { id: e.malzemeNo, kod: e.parcaNo, ad: e.parcaAd }, adet: e.adet, oncelik: e.oncelik,
    baslangic: e.baslangic, teslim: e.teslim, durum: ustKaydinGorunenDurumu(gorunenDurum(e.durum, kendi.some((i) => i.durum !== 'bekliyor')), partiBasladi), arsiv: e.arsiv,
    parti: { ustEmirId: e.ustEmirId, bolunmeSira: e.bolunmeSira, altEmirIdleri, birlestigiEmirId: e.birlestigiEmirId, birlesmeOpNo: e.birlesmeOpNo },
    kaynakRotaRevizyonId: e.kaynakRotaRevizyonId, parcaRevizyonu: parcaRevizyonuOf(e), emirTuru: e.emirTuru, projeId: e.projeId, siparisSatiriId: e.siparisSatiriId,
    teslimBagli: e.teslimBagli, siparisPartiId: e.siparisPartiId, siparisTakvimId: e.siparisTakvimId, rotaBekliyor: e.rotaBekliyor,
    smartesKaynakli: e.smartesYonetiyor,
    ustKayit: e.ustKayit, partiOzeti: e.ustKayit ? partiOzeti : null, adimSayisi: kendi.length, tamamAdim: kendi.filter((i) => i.durum === 'tamam').length,
    siradaki: sira === null ? null : {
      id: sira.id, opNo: sira.opNo, ad: sira.ad, durum: sira.durum, kaynak: kaynakAdi(ad, sira), istasyon: istasyonAdi(ad, sira.istasyonId),
    },
    aciklama: e.aciklama, acilma: e.acilma, surum: e.surum,
  };
}

export async function adimliListe(
  db: Db, arsiv: boolean, projeId: number | null = null, hepsi = true, malzemeNo: number | null = null,
): Promise<{ emirler: AdimliEmirOzeti[] }> {
  // Deneme işaretli emir listede görünmez (3395 madde 2).
  const gizli = new Set(await denemeIsaretliKimlikler(db, 'uretim_emri'));
  return { emirler: await ozetle(db, (await s.ustEmirler(db, arsiv, projeId, hepsi, malzemeNo)).filter((e) => !gizli.has(e.id))) };
}

// Gecikmenin günü tesis saatine göredir.
export async function adimliOzet(db: Db, simdi = Date.now()): Promise<AdimliOzetCevabi> {
  return adimliOzetSay(await s.adimliOzetGruplari(db, tesisGunu(simdi), await denemeIsaretliKimlikler(db, 'uretim_emri')));
}

// Biten (bitmiş ya da iptal) emirler, en yeni önce, sayfalı (kart #1323).
export async function adimliBitenler(db: Db, suzgec: s.BitenSuzgeci, sayfa: { sayfa: number; sayfaBoyu?: number | undefined }): Promise<SayfaliListe<AdimliEmirOzeti>> {
  const sz = { ...suzgec, gizli: await denemeIsaretliKimlikler(db, 'uretim_emri') };
  return sayfaliListe(sayfa, {
    say: () => s.bitenUstEmirSay(db, sz),
    satirlar: async (d) => ozetle(db, await s.bitenUstEmirler(db, sz, d)),
  });
}

async function ozetle(db: Db, emirler: UstEmirSatiri[]): Promise<AdimliEmirOzeti[]> {
  const isEmirleri = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId);
  const ad = await adlariAl(db, isEmirleri, [], []);
  const emreGore = new Map<number, IsEmriSatiri[]>();
  for (const i of isEmirleri) emreGore.set(i.uretimEmriId, [...(emreGore.get(i.uretimEmriId) ?? []), i]);
  const altlar = new Map<number, number[]>();
  for (const e of emirler) if (e.ustEmirId !== null && e.durum !== 'iptal') altlar.set(e.ustEmirId, [...(altlar.get(e.ustEmirId) ?? []), e.id]);
  const ustKayitlar = emirler.filter((e) => e.ustKayit).map((e) => e.id);
  const partisiBaslamis = await s.partisiBaslamisUstKayitlar(db, ustKayitlar);
  const partileri = new Map<number, { durum: string; birlesti: boolean; adet: number }[]>();
  for (const p of await s.ustKayitlarinPartileri(db, ustKayitlar)) partileri.set(p.ustEmirId, [...(partileri.get(p.ustEmirId) ?? []), p]);
  return emirler.map((e) => ozet(e, emreGore.get(e.id) ?? [], ad, altlar.get(e.id) ?? [], partisiBaslamis.has(e.id), ustKaydinOzeti(partileri.get(e.id) ?? [])));
}

// Reçete ve Rota'nın emir dilimi (kart #1185): arşivdeki eski emir hariç bütün iş emirli emirler, iş emirlerinin durum ve sağlam adediyle.
// Okuma yetkisini çağıran denetler (Reçete ve Rota durum ucu); ad ve kaynak çözülmez.
export interface EmirDilimiSatiri {
  id: number;
  emirNo: string;
  malzemeNo: number;
  adet: number;
  baslangic: string | null;
  teslim: string | null;
  oncelik: number;
  aciklama: string | null;
  kaynakRotaRevizyonId: number | null;
  // 3755: emre sabitlenen parça (çizim) revizyonunun kodu, gösterim kuralıyla ("R00" -> "00") ve revizyonu; seçilmemiş emirde ikisi de null.
  parcaRevizyonKodu: string | null;
  parcaCizimRevizyonId: number | null;
  // 4282: partilere dağıtılmış ana emir (üst kayıt); ekran adet yerine partilerini, durum olarak partilerinkini gösterir.
  ustKayit: boolean;
  durum: EmirDurumu;
  emirTuru: EmirTuru;
  acilma: string;
  bitis: string | null;
  ustEmirId: number | null;
  bolunmeSira: number | null;
  birlestigiEmirId: number | null;
  birlesmeOpNo: number | null;
  // 4498 D2: 4309 alt emrinin beslediği emir ve düğüm (plan motoru tüketen adıma bağlar); bağsız emirde null.
  besledigiEmirId: number | null;
  besledigiDugum: string | null;
  surum: number;
  // 3050 a: emir bekletilmişse nedeninin adı (işaret, durum değil); plan bekleyen emri yerinde tutar.
  bekletme: string | null;
  // saglamAdet: biten iş emrinin kapanış değeri. canliAdet: çalışan iş emrinin kendi sayacındaki net sağlam adet (sayım yoksa 0); çalışmayanda null.
  // Sayaç emrin değil adımındır: iki adım birlikte çalışabilir (paralel adım, çok katmanlı emirde alt düğüm ile kök).
  // ad'dan bilesenler'e kadar alanlar rotasız emrin adımlarını Reçete ve Rota'da göstermek içindir (B13); süreler numeric metindir.
  isEmirleri: {
    id: number; sira: number; opNo: number; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; saglamAdet: number | null; canliAdet: number | null;
    // Çalışan iş emrinin sağlam dışındaki sayımı (hepsi sıfırsa alan yok): bunlar da önceki adımın parçasını tüketir.
    canliDiger?: { hurda: number; kararBekliyor: number; red: number };
    ad: string; operasyonTipiId: number; kaynak: { tur: IsEmriKaynakTuru; id: number } | null; istasyonId: number | null;
    ayarSuresiDk: string | null; birimSureDk: string | null; terminGun: number | null; bilesenler: { malzemeId: number; miktar: string; fireYuzde: string }[];
    // 697: ek adım (rework, tamir, ek) rotada yer tutmaz; Reçete ve Rota durum anahtarını rotadaki yerle kurar.
    tur: 'rota' | 'rework' | 'tamir' | 'ek';
    // 1476-D: çok katmanlı emirde adımın düğümü (kök "0"; rotadaki op numarası, kök başına adet) ve emir içindeki öncülleri (op no);
    // plan motoru alt düğümü tüketen üst adıma bağlar. Tek katmanlı emirde düğüm null; dal satırı olmayan adımda öncüller null.
    dugum: { ad: string; malzemeNo: number; kaynakOpNo: number; birimCarpani: string } | null;
    onculler: { opNo: number }[] | null;
    // 4362: dış kontrol adımı (kaynaksız kalite adımı); plan motoru onu fason gibi gün beklemesi kurar. Bekleme başladıysa (adım başladı ya
    // da öncülleri bitti) geçen gün; başlamadıysa null. Dış kontrol olmayan adımda alan yok.
    kontrolDisi?: true;
    disKontrolGecenGun?: number | null;
    // 5186: öncülleri bitmiş, gönderilmiş, dönmemiş fason adımın gidişi; plan motoru yeni çıkış beklemez, süreyi bundan sayar. Öteki adımda alan yok.
    fasonGidis?: string;
    // 5701: çalışan fason adımda firmaya gitmiş adet (net); gitmemişse alan yok. İş bölünürken ana işte kalır.
    fasonGiden?: number;
    // 4366 a: bitmiş adımın adımdan sonraki beklemesinden kalan (saat); kalmadıysa ya da adım bitmediyse alan yok. Motor ardılı bu kadar bekletir.
    beklemeKalanSaat?: number;
    // 4366 a: adımdan sonraki bekleme (dk, numeric metni; boş = yok); plan emirde değişmişse rotanınkinin yerine kullanır.
    beklemeDk: string | null;
  }[];
}

// Seçim verilirse kapalı emirlerden yalnız son `kapaliGun` günde kapananlar ve `dahil` kimlikleri gelir (2216-1 a: planlama kaynağı).
// Gelen emrin üst emri ve birleştiği emir de gelir: ekran emir ağacını ve birleşmeyi bunlarla kurar.
// 'acik' (5176): yalnız bitmemiş ve iptal edilmemiş emirler, bağlısı eklenmeden.
export interface EmirDilimiSecimi { kapaliGun: number; dahil: readonly number[] }
async function dilimEmirleri(db: Db, secim: EmirDilimiSecimi | 'acik' | undefined): Promise<UstEmirSatiri[]> {
  if (secim === undefined || secim === 'acik') return s.ustEmirler(db, false, null, secim === undefined);
  const emirler = await dilimUstEmirleri(db, secim.kapaliGun, secim.dahil);
  const olan = new Set(emirler.map((e) => e.id));
  for (let eksik = baglilar(emirler, olan); eksik.length > 0; eksik = baglilar(emirler, olan)) {
    for (const e of await s.ustEmirlerBul(db, eksik)) {
      olan.add(e.id);
      if (!e.arsiv && e.malzemeNo !== null) emirler.push(e);
    }
    for (const id of eksik) olan.add(id);
  }
  return emirler.sort((a, b) => b.id - a.id);
}
const canliDiger = (x: s.AdimSayaci | undefined): Pick<EmirDilimiSatiri['isEmirleri'][number], 'canliDiger'> =>
  (x === undefined || x.hurda + x.kararBekliyor + x.red === 0 ? {} : { canliDiger: { hurda: x.hurda, kararBekliyor: x.kararBekliyor, red: x.red } });
const baglilar = (emirler: readonly UstEmirSatiri[], olan: ReadonlySet<number>): number[] =>
  [...new Set(emirler.flatMap((e) => [e.ustEmirId, e.birlestigiEmirId]).filter((id): id is number => id !== null && !olan.has(id)))];

// 5222: tamamı firmaya gitmiş, bitmemiş fason adımların gidiş anı (isEmriId -> an). Firmada iş yoksa sorgu yapılmaz.
async function tamGidisler(db: Db, adimAdedi: ReadonlyMap<number, ReadonlyMap<number, number>> | readonly UstEmirSatiri[], isEmirleri: readonly IsEmriSatiri[]): Promise<Map<number, string>> {
  const giden = isEmirleri.filter((i) => fasonMu(i) && i.durum !== 'tamam' && i.baslama !== null);
  if (giden.length === 0) return new Map();
  const emirIdleri = new Set(giden.map((i) => i.uretimEmriId));
  const butun = isEmirleri.filter((i) => emirIdleri.has(i.uretimEmriId));
  const hedefler = Array.isArray(adimAdedi) ? await emirlerinAdimAdetleri(db, new Map((adimAdedi as readonly UstEmirSatiri[]).filter((e) => emirIdleri.has(e.id)).map((e) => [e.id, e.adet])), butun) : adimAdedi as ReadonlyMap<number, ReadonlyMap<number, number>>;
  const hareketler = grupla(await s.fasonHareketleriGetir(db, giden.map((i) => i.id)), (h) => h.isEmriId);
  return new Map(giden.flatMap((i) => {
    const an = fasonGidisAni(butun.filter((x) => x.uretimEmriId === i.uretimEmriId), i, hareketler.get(i.id) ?? [], hedefler.get(i.uretimEmriId)?.get(i.sira) ?? 0);
    return an === null ? [] : [[i.id, an] as const];
  }));
}

async function gidenAdetler(db: Db, isEmirleri: readonly IsEmriSatiri[]): Promise<Map<number, number>> {
  const idler = isEmirleri.filter((i) => fasonMu(i) && i.durum === 'calisiyor').map((i) => i.id);
  if (idler.length === 0) return new Map();
  return new Map([...grupla(await s.fasonHareketleriGetir(db, idler), (h) => h.isEmriId)].map(([id, h]) => [id, fasonOzeti(h).gonderilen]));
}

// Ardındaki bütün işler bitmiş ya da başlamış fasonsa parça beklemeyi geçmiştir; kalan bekleme sayılmaz (5798).
const parcasiYolda = (emrin: readonly IsEmriSatiri[], adim: IsEmriSatiri): boolean => {
  const ardillar = emrin.filter((x) => adetOnculleri(emrin, x).some((o) => o.id === adim.id));
  return ardillar.length > 0 && ardillar.every((x) => x.durum === 'tamam' || (fasonMu(x) && x.baslama !== null));
};

export async function emirDilimi(db: Db, secim?: EmirDilimiSecimi | 'acik'): Promise<EmirDilimiSatiri[]> {
  const emirler = await dilimEmirleri(db, secim);
  const isEmirleri = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId);
  const emreGore = grupla(isEmirleri, (i) => i.uretimEmriId);
  const calisanlar = isEmirleri.filter((i) => i.durum === 'calisiyor').map((i) => i.id);
  const sayaclar = new Map((await s.adimSayaclariGetir(db, calisanlar)).map((x) => [x.isEmriId, x]));
  const bilesenler = grupla(await s.bilesenleriGetir(db, isEmirleri.map((i) => i.id)), (b) => b.isEmriId);
  const dugumler = new Map((await s.dugumleriGetir(db, emirler.map((e) => e.id))).map((d) => [d.isEmriId, d]));
  const opNolari = new Map(isEmirleri.map((i) => [i.id, i.opNo]));
  const simdi = Date.now();
  const partisiBaslamis = await s.partisiBaslamisUstKayitlar(db, emirler.filter((e) => e.ustKayit).map((e) => e.id));
  const fasonGidisleri = await tamGidisler(db, emirler, isEmirleri);
  const fasonGidenleri = await gidenAdetler(db, isEmirleri);
  const bekletmeler = new Map((await emirBeklemeleri(db, emirler.map((e) => e.id))).map((b) => [b.uretimEmriId, b.ad]));
  const dugumOf = (id: number): EmirDilimiSatiri['isEmirleri'][number]['dugum'] => {
    const d = dugumler.get(id);
    return d === undefined ? null : { ad: d.dugum, malzemeNo: d.malzemeNo, kaynakOpNo: d.kaynakOpNo, birimCarpani: d.birimCarpani };
  };
  return emirler.flatMap((e) => (e.malzemeNo === null ? [] : [{
    id: e.id, emirNo: e.emirNo, malzemeNo: e.malzemeNo, adet: e.adet, baslangic: e.baslangic, teslim: e.teslim, oncelik: e.oncelik, aciklama: e.aciklama,
    kaynakRotaRevizyonId: e.kaynakRotaRevizyonId, parcaRevizyonKodu: parcaRevizyonuMetni(e.parcaRevizyonKodu), parcaCizimRevizyonId: e.parcaCizimRevizyonId,
    emirTuru: e.emirTuru, acilma: e.acilma, bitis: e.bitis, ustEmirId: e.ustEmirId, ustKayit: e.ustKayit,
    durum: ustKaydinGorunenDurumu(gorunenDurum(e.durum, (emreGore.get(e.id) ?? []).some((i) => i.durum !== 'bekliyor')), partisiBaslamis.has(e.id)),
    bolunmeSira: e.bolunmeSira, birlestigiEmirId: e.birlestigiEmirId, birlesmeOpNo: e.birlesmeOpNo, surum: e.surum,
    besledigiEmirId: e.besledigiEmirId, besledigiDugum: e.besledigiDugum,
    bekletme: bekletmeler.get(e.id) ?? null,
    isEmirleri: (emreGore.get(e.id) ?? []).map((i) => ({
      id: i.id, sira: i.sira, opNo: i.opNo, durum: i.durum, saglamAdet: i.saglamAdet, canliAdet: i.durum === 'calisiyor' ? sayaclar.get(i.id)?.saglam ?? 0 : null,
      ...canliDiger(i.durum === 'calisiyor' ? sayaclar.get(i.id) : undefined),
      ad: i.ad, operasyonTipiId: i.operasyonTipiId, kaynak: mevcutKaynak(i), istasyonId: i.istasyonId, ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk,
      terminGun: i.terminGun, bilesenler: (bilesenler.get(i.id) ?? []).map((b) => ({ malzemeId: b.malzemeNo, miktar: b.miktar, fireYuzde: b.fireYuzde })),
      tur: i.tur,
      dugum: dugumOf(i.id),
      onculler: i.onculler === null ? null : i.onculler.flatMap((o) => { const op = opNolari.get(o.id); return op === undefined ? [] : [{ opNo: op }]; }),
      ...(i.kontrolDisi ? { kontrolDisi: true as const, disKontrolGecenGun: disKontrolGecenGun(emreGore.get(e.id) ?? [], i, simdi) } : {}),
      ...((g) => (g === null ? {} : { fasonGidis: g }))(fasonGidisleri.get(i.id) ?? null),
      ...((n) => (n > 0 ? { fasonGiden: n } : {}))(fasonGidenleri.get(i.id) ?? 0),
      ...((k) => (k === null || parcasiYolda(emreGore.get(e.id) ?? [], i) ? {} : { beklemeKalanSaat: k }))(beklemeKalaniSaat(i, simdi)), beklemeDk: i.beklemeDk,
    })),
  }]));
}

const sayimOf = (x: { saglam: number; hurda: number; red: number; hatali: number; kalitede: number } | undefined): IsEmri['sayim'] =>
  (x === undefined ? null : { saglam: x.saglam, hurda: x.hurda, red: x.red, hatali: x.hatali, kalitede: x.kalitede });

const fasonFazlalari = (gidis: FasonGidisFazlasi | undefined, bildirimler: readonly s.FasonFazlaKaydi[]): Pick<NonNullable<IsEmri['fason']>, 'gidisFazlasi' | 'donusFazlasi'> => ({
  ...(gidis === undefined ? {} : { gidisFazlasi: gidis }), ...(bildirimler.length === 0 ? {} : { donusFazlasi: fazlaBildirimiOzeti(bildirimler) }),
});
// Bütün adımlarıyla emir: stok, rota ve plan hesabı karar bekleyen parçanın adımlarını da bilir. Ekrana giden okuma adimliGorunum'dur.
export const adimliAyrinti = (db: Db, id: number): Promise<AdimliEmirAyrintisi> => ayrintiOku(db, id, new Set(), false);
export const adimliGorunum = async (db: Db, id: number): Promise<AdimliEmirAyrintisi> => ayrintiOku(db, id, await s.gizliAdimlar(db, [id]), true);
async function bagliSiparis(db: Db, e: { siparisSatiriId: number | null; iadeSiparisSatiriId: number | null }): Promise<AdimliEmirAyrintisi['bagliSiparis']> {
  const satirId = e.siparisSatiriId ?? e.iadeSiparisSatiriId;
  const satir = satirId === null ? undefined : (await siparisSatiriOzetleri(db, [satirId])).get(satirId);
  if (satir === undefined) return null;
  return { no: satir.siparisNo, durum: satir.siparisDurumu, ...(e.iadeSiparisSatiriId === null ? {} : { iadeKalemi: satir.sira }) };
}
async function ayrintiOku(db: Db, id: number, gizli: ReadonlySet<number>, ekran: boolean): Promise<AdimliEmirAyrintisi> {
  const e = await s.ustEmirBul(db, id);
  if (e === null || (e.malzemeNo === null && !e.arsiv)) throw bulunamadi(EMIR_YOK);
  const kendi = await s.isEmirleriGetir(db, [id]);
  const idler = kendi.map((i) => i.id);
  const adaylar = await s.adaylariGetir(db, idler);
  const bilesenler = await s.bilesenleriGetir(db, idler);
  const hareketler = await s.fasonHareketleriGetir(db, idler);
  const yerDegisimleri = await s.uretimYeriDegisimleriGetir(db, idler);
  const tumDugumler = await s.dugumleriGetir(db, [id]);
  const dugumler = new Map(tumDugumler.filter((d) => d.dugum !== '0').map((d) => [d.isEmriId, d]));
  const dugumOf = new Map(tumDugumler.map((d) => [d.isEmriId, d.dugum]));
  const kararlar = new Map((await s.adimKararSayaclariGetir(db, [id])).flatMap((k) => (k.isEmriId === null ? [] : [[k.isEmriId, k.kararBekliyor]])));
  const sayimlar = new Map((await s.adimSayaclariGetir(db, idler)).map((x) => [x.isEmriId, x]));
  // 4659: canlı plandaki yerleşimin kaynağı (salt okunur). Çözücü yoksa ya da okunamazsa alan yazılmaz (null "plansız" demektir, uydurulmaz).
  const planlanan = await planlananKaynaklar(db, idler);
  const disPlanlari = ekran && e.durum !== 'iptal' ? await disIsPlanlari(db, id, kendi, planlanan) : new Map<number, DisPlan>();
  const ad = await adlariAl(db, kendi, adaylar, [...bilesenler.map((b) => b.malzemeNo), ...[...dugumler.values()].map((d) => d.malzemeNo)], planlanan === null ? [] : [...planlanan.values()].flatMap((k) => [k, ...(k.paylar ?? [])]));
  const kisi = await kisiAdlari(db, [...hareketler.map((h) => h.kisiId), ...yerDegisimleri.map((d) => d.kisiId)]);
  const eski = e.arsiv ? await s.arsivSatiri(db, id) : null;
  const girisler = await adimGirisHaritasi(db, e, kendi);
  const fasonIdleri = kendi.filter((i) => fasonMu(i)).map((i) => i.id);
  const gidisFazlalari = await fasonGidisFazlalari(db, fasonIdleri);
  const fazlaBildirimleri = fasonIdleri.length === 0 ? [] : await s.fasonFazlaKayitlari(db, fasonIdleri);
  const gecmis = await gecmisRozetleri(db, id);
  const smartesAdimlari = await smartesSahibiAdimlar(db, kendi.filter((i) => i.durum === 'bekliyor' && !fasonMu(i)));
  // 4607 a: SmartES emrinde SmartES satırına bağlı olmayan adımlar CORE'da sayılır; CORE emrinde hepsi CORE'dur.
  const bagsiz = e.smartesYonetiyor ? await s.bagsizAdimlar(db, id) : null;
  const simdi = Date.now();
  const beklemeBitisiOf = (i: IsEmriSatiri): string | null => {
    const b = i.durum === 'bekliyor' ? beklemeBitisi(kendi, i) : null;
    return b === null || b.an <= simdi ? null : new Date(b.an).toISOString();
  };
  // 5773: elle eklenen adım önündeki adımın düğümünü taşır ama parçanın rotasında yeri yoktur; rota numarası yazılmaz.
  const dalOf = (isEmriId: number): IsEmri['dal'] => {
    const d = dugumler.get(isEmriId);
    if (d === undefined) return null;
    // Dal adı rota modülünün kuralıyla aynıdır: "0.1.2" -> "K1.2".
    return { ad: `K${d.dugum.slice(2)}`, malzeme: ad.malzeme.get(d.malzemeNo) ?? { id: d.malzemeNo, kod: null, ad: `#${d.malzemeNo}` },
      kaynakOpNo: kendi.find((i) => i.id === isEmriId)?.tur === 'ek' ? null : d.kaynakOpNo };
  };
  // Başka düğümün son adımı bu adımın öncülüyse o alt parça bu adıma girer; o adım bitmemişse alt parça eksiktir.
  const durumOf = new Map(kendi.map((i) => [i.id, i.durum]));
  const eksikAltParcalar = (i: IsEmriSatiri): NonNullable<IsEmri['eksikAltParcalar']> => {
    if (i.durum === 'tamam') return [];
    return (i.onculler ?? []).flatMap((o) => {
      const alt = dugumler.get(o.id);
      if (alt === undefined || !alt.dugumSonu || alt.dugum === dugumOf.get(i.id) || durumOf.get(o.id) === 'tamam') return [];
      const d = dalOf(o.id);
      return d ? [{ ad: d.ad, malzeme: d.malzeme }] : [];
    });
  };
  const gorunen = gorunenAdimlar(kendi, gizli);
  const isEmirleri: IsEmri[] = gorunen.map((i) => {
    const kendiHareketleri = hareketler.filter((h) => h.isEmriId === i.id);
    const sonYer = yerDegisimleri.filter((d) => d.isEmriId === i.id).at(-1);
    return {
      id: i.id, opNo: i.opNo, sira: i.sira, tip: ad.tip.get(i.operasyonTipiId) ?? { id: i.operasyonTipiId, ad: `#${i.operasyonTipiId}`, kod: '' }, ad: i.ad,
      tur: i.tur, ekAciklama: i.ekAciklama, fasonFirmasiz: i.fasonFirmasiz, kontrolDisi: i.kontrolDisi, fasonTuru: i.fasonTuru,
      donusKontrolu: i.donusKontrolu, kontrolBeklemeGun: i.kontrolBeklemeGun, muayene: i.muayene, gkkKabulAdet: i.gkkKabulAdet, karantinaGkk: karantinaGkkFasonu(e.kontrolModeli, kendi, i),
      kaynak: kaynakAdi(ad, i), istasyon: istasyonAdi(ad, i.istasyonId), ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk,
      terminGun: i.terminGun, beklemeDk: i.beklemeDk, beklemeBitisi: beklemeBitisiOf(i),
      bagimlilik: i.bagimlilik, devirAdedi: i.devirAdedi, talimatSurumu: i.talimatSurumu, durum: i.durum,
      baslama: i.baslama, bitis: i.bitis, saglamAdet: i.saglamAdet, eksik: girisler.get(i.id)?.eksik ?? null, girenAsimi: girenAsimi(girisler.get(i.id)?.sinir ?? GIREN_BILINMIYOR),
      bilesenler: bilesenler.filter((b) => b.isEmriId === i.id).map((b) => ({
        malzeme: ad.malzeme.get(b.malzemeNo) ?? { id: b.malzemeNo, kod: null, ad: `#${b.malzemeNo}` }, miktar: b.miktar, fireYuzde: b.fireYuzde,
      })),
      adaylar: adaylar.filter((a) => a.isEmriId === i.id).flatMap((a) => {
        const k = kaynakAdi(ad, a);
        return k === null ? [] : [{ kaynak: k, ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk }];
      }),
      ...planAlanlari(ad, planlanan, i, e.durum === 'iptal', disPlanlari.get(i.id)),
      fason: !fasonMu(i) ? null : {
        ...fasonOzeti(kendiHareketleri),
        hareketler: kendiHareketleri.map((h) => ({
          id: h.id, kaynak: h.kaynak, yon: h.yon, adet: h.adet, hurdaAdet: h.hurdaAdet, kisi: { id: h.kisiId, ad: kisi.get(h.kisiId) ?? `#${h.kisiId}` }, zaman: h.zaman,
          tersHareketId: h.tersHareketId, gerekce: h.gerekce,
        })),
        ...fasonFazlalari(gidisFazlalari.get(i.id), fazlaBildirimleri.filter((b) => b.isEmriId === i.id)),
      },
      uretimYeriDegisimi: sonYer === undefined ? null : {
        yer: sonYer.yeniFasonFirmaId === null ? 'ic' : 'fason', kisi: { id: sonYer.kisiId, ad: kisi.get(sonYer.kisiId) ?? `#${sonYer.kisiId}` }, zaman: sonYer.zaman,
      },
      kararBekliyor: kararlar.get(i.id) ?? 0,
      sayim: sayimOf(sayimlar.get(i.id)),
      dal: dalOf(i.id),
      kismiKatilimOpNo: kismiFasonBirlesmesi(kendi, i)?.opNo ?? null,
      eksikAltParcalar: eksikAltParcalar(i),
      smartesSahibi: smartesAdimlari.has(i.id),
      smartesBagli: bagsiz !== null && !bagsiz.has(i.id),
      gecmisGiris: gecmis.get(i.id) ?? null,
    };
  });
  const altEmirIdleri = (await s.altPartilerGetir(db, [id])).filter((a) => a.ustEmirId === id && a.durum !== 'iptal').map((a) => a.id);
  const kilitEmri = { durum: e.durum, arsiv: e.arsiv, smartesKaynakli: e.smartesYonetiyor, teslimBagli: e.teslimBagli };
  const durdu = await hataliDurdu(db, id);
  return {
    ...ozet(e, gorunen, ad, altEmirIdleri, e.ustKayit && (await s.partisiBaslamisUstKayitlar(db, [e.id])).has(e.id), e.ustKayit ? ustKaydinOzeti(await s.ustKaydinPartileri(db, e.id)) : null),
    isEmirleri,
    hataliDurdu: durdu,
    birlesmeBekleyen: durdu ? birlesmeBekleyenler(gorunen) : [],
    parcaRevizyonuDurumu: await parcaRevizyonuDurumu(db, e),
    kontrolUyarilari: await kontrolUyarilariOku(db, gorunen, e.kontrolModeli),
    besleme: e.besledigiDugum === null ? null : {
      emir: e.besledigiEmirId === null ? null : await s.ustEmirBul(db, e.besledigiEmirId).then((b) => (b === null ? null : { id: b.id, emirNo: b.emirNo })),
      dugum: e.besledigiDugum,
    },
    altParcaEmirleri: await s.besleyenEmirler(db, id),
    dagitilmamisTakvim: (await dagitilmamisTakvimler(db, [id])).get(id) ?? null,
    ...(ekran ? { bagliSiparis: await bagliSiparis(db, e) } : {}),
    kilitler: { ...emirKilitleri(kilitEmri), isEmirleri: gorunen.map((i) => ({ opNo: i.opNo, ...isEmriKilitleri(kilitEmri, i) })) },
    eski: eski === null ? null : {
      durum: eski.eskiDurum, istasyon: istasyonAdi(ad, eski.istasyonId), baslama: eski.baslama, bitis: eski.bitis, saglamAdet: eski.saglamAdet,
    },
  };
}

// 4371 madde 1: kök emrin kalem takvimi (2+ satır) dağıtılmadıysa ilk teslim satırı. Parti, üst kayıt ve arşivdeki emir takvimi taşımaz.
// Emir ayrıntısı ve plan kaynağı (Kokpit plan sırası) aynı okumayı kullanır; işaretsiz emir haritada yoktur.
export async function dagitilmamisTakvimler(db: Db, idler: readonly number[]): Promise<Map<number, NonNullable<AdimliEmirAyrintisi['dagitilmamisTakvim']>>> {
  const sonuc = new Map<number, NonNullable<AdimliEmirAyrintisi['dagitilmamisTakvim']>>();
  const emirler = (await s.ustEmirlerBul(db, [...new Set(idler)])).filter((e) => e.siparisSatiriId !== null && e.ustEmirId === null && !e.arsiv);
  if (emirler.length === 0) return sonuc;
  const kokler = new Set(emirler.map((e) => e.id));
  const partili = new Set((await s.altPartilerGetir(db, [...kokler])).flatMap((a) => (a.durum !== 'iptal' && a.ustEmirId !== null && kokler.has(a.ustEmirId) ? [a.ustEmirId] : [])));
  const satirlar = await siparisSatiriOzetleri(db, emirler.map((e) => e.siparisSatiriId!));
  for (const e of emirler) {
    const d = dagitilmamisTakvim({ durum: e.durum, emirTuru: e.emirTuru, siparisTakvimId: e.siparisTakvimId, altVar: partili.has(e.id) || e.ustKayit },
      satirlar.get(e.siparisSatiriId!)?.teslimTakvimi ?? []);
    if (d !== null) sonuc.set(e.id, d);
  }
  return sonuc;
}

// 3455-1: emir ayrıntısının "Geçmiş giriş" rozeti; iş emri başına etkin (geri alınmamış) giriş.
async function gecmisRozetleri(db: Db, emirId: number): Promise<Map<number, NonNullable<IsEmri['gecmisGiris']>>> {
  const girisler = await gecmisGirisleri(db, [emirId]);
  const adlar = await kisiAdlari(db, girisler.flatMap((x) => (x.operatorId === null ? [x.girenId] : [x.girenId, x.operatorId])));
  const ad = (k: number) => ({ id: k, ad: adlar.get(k) ?? `#${String(k)}` });
  const nedenler = girisler.some((x) => x.hurdaNedeniId !== null)
    ? new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  return new Map(girisler.map((x) => [x.isEmriId, {
    giren: ad(x.girenId), zaman: x.zaman, stokYazildi: x.stokYazildi, operator: x.operatorId === null ? null : ad(x.operatorId), baslama: x.baslama, bitis: x.bitis,
    hurda: x.hurdaAdet,
    hurdaNedeni: x.hurdaNedeniId === null ? null : { id: x.hurdaNedeniId, ad: nedenler.get(x.hurdaNedeniId) ?? `#${String(x.hurdaNedeniId)}` },
  }]));
}

/* ---------------- emir komutları (ekran ve plan) ---------------- */

// Emri değiştiren komutların ortak kilidi: SmartES kaynaklı emir yalnız senkronla değişir (4531 D3a, 409 nedeniyle). Adımı verilen komut
// (fason gidişi, dönüşü, kararı, firması) SmartES'te olmayan adımda geçer: fasonun SmartES satırı yoktur, işi CORE'dadır (4607 a, 4679).
async function kilitliUstEmir(db: Db, id: number, isEmriId: number | null = null): Promise<UstEmirSatiri> {
  const e = await s.ustEmirBul(db, id, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  await smartesEmriEngeli(db, id, e.smartesYonetiyor, isEmriId);
  return e;
}

function surumDenetle(e: UstEmirSatiri, surum: number | undefined): void {
  if (surum !== undefined && e.surum !== surum) throw eskiSurum();
}

// Planlı ya da taslak emrin satırdaki istasyonu sıradaki iş emrinin istasyonudur (terminal oradan görür).
export async function siradakiIstasyonuYaz(db: Db, emirId: number): Promise<void> {
  await s.emirIstasyonuYaz(db, emirId, siradakiIsEmri(await s.isEmirleriGetir(db, [emirId]))?.istasyonId ?? null);
}

export async function planaAl(db: Db, kullanici: Kullanici, id: number, surum?: number): Promise<void> {
  islemDenetle(kullanici, ['uretim-emirleri.plana-al', 'plan.canliya-al']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, surum);
  const ihlal = planaAlIhlali(e.durum, e.arsiv) ?? rotaBekliyorIhlali(e.rotaBekliyor);
  if (ihlal !== null) throw cakisma(ihlal);
  await s.planaAlYaz(db, id, e.surum);
}

export async function adimliIptal(db: Db, kullanici: Kullanici, id: number, surum?: number, talepler: readonly KapatilacakTalep[] = []): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.iptal', 'plan.canliya-al']);
  await talepleriOnceKilitle(db, talepler);
  await iptaldeUstuKilitle(db, id);
  const e = await s.ustEmirBul(db, id, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  surumDenetle(e, surum);
  const engel = await smartesKapanisEngeli(db, e, true);
  if (engel !== null) throw cakisma(engel);
  const baslamis = (await s.isEmirleriGetir(db, [id])).some((i) => i.durum !== 'bekliyor');
  const acikKol = (await s.altPartilerGetir(db, [id])).some((k) => k.ustEmirId === id && acikEmirIhlali(k.durum, false) === null);
  const ihlal = adimliIptalIhlali(e.durum, e.arsiv, baslamis, acikKol) ?? kararBekleyenIptalIhlali((await kararBekleyenler(db, [id])).get(id));
  if (ihlal !== null) throw cakisma(ihlal);
  await talepleriKapat(db, kullanici, { emirNo: e.emirNo, kapananEmirler: [id], talepler });
  const yaz = async (): Promise<void> => {
    await s.ustIptalYaz(db, id, e.surum);
    await emirIptalBildir(db, { uretimEmriId: id, kisiId });
  };
  if (e.acilisKaynagi === 'smartes') {
    // 4677: açılış tabanı adımı başlatmadan sayım yazar; sayımı olan emir iptalde de arşive düşer (kapanışı açılır, sayılanlar kalır).
    await smartesYazariyla(db, async () => {
      await yaz();
      if (await s.uretimIziVarMi(db, id)) await s.kapanisAc(db, id);
    });
  } else {
    await yaz();
  }
  await iptalKolunAdediniDus(db, e);
  await ustKaydiKapat(db, id);
}

// P6: plan stüdyosunun canlıya alması emrin önceliğini ve tarihlerini yazar (sahibi modülün komutu).
export async function planBilgisiYaz(
  db: Db, kullanici: Kullanici, id: number, g: { oncelik?: number; baslangic?: string | null; teslim?: string | null },
): Promise<void> {
  islemDenetle(kullanici, ['uretim-emirleri.duzenle', 'plan.canliya-al']);
  const e = await kilitliUstEmir(db, id);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const oncelik = g.oncelik ?? e.oncelik;
  if (!Number.isInteger(oncelik) || oncelik < 1 || oncelik > 4) throw dogrulama(ONCELIK_GECERSIZ, 'oncelik');
  const baslangic = g.baslangic === undefined ? e.baslangic : g.baslangic;
  const teslim = g.teslim === undefined ? e.teslim : g.teslim;
  const ihlal = teslimIhlali(baslangic, teslim);
  if (ihlal !== null) throw dogrulama(ihlal, 'teslim');
  await s.planBilgisiYaz(db, id, { oncelik, baslangic, teslim });
}

// UE-TB (3244 b): başlamamış emrin teslimi kalemin güncel terminine yeniden bağlanır; sürüm denetimli, kişi ve zaman denetim kaydında.
export async function teslimBagla(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<void> {
  islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, surum);
  const baslamis = (await s.isEmirleriGetir(db, [id])).some((i) => i.durum !== 'bekliyor');
  const ihlal = teslimBaglaIhlali(e, baslamis);
  if (ihlal !== null) throw cakisma(ihlal);
  const satir = e.siparisSatiriId === null ? null : (await siparisSatiriOzetleri(db, [e.siparisSatiriId])).get(e.siparisSatiriId) ?? null;
  if (satir === null) throw cakisma(TESLIM_KALEMSIZ);
  // 4323 a: takvim satırına bağlı parti satırın terminine bağlanır.
  const takvimId = await s.emrinTakvimSatiri(db, id);
  const termin = kalemTermini(satir, takvimId);
  if (termin === null) throw cakisma(TESLIM_TERMINSIZ);
  const tarih = teslimIhlali(e.baslangic, termin);
  if (tarih !== null) throw dogrulama(tarih, 'teslim');
  if ((await s.teslimBagla(db, id, e.surum, termin)) === null) throw eskiSurum();
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId: kullanici.id });
}

// 3244 b, 3254 a: sipariş onaylandı olayı (geri alınmış onayın yenilenmesi dahil). Satırına bağlı, başlamamış emrin teslimi satırın güncel
// terminine kayar; başlamış emir ve elle değişmiş (bağsız) teslim olduğu gibi kalır. Değişen emir planı bayat işaretler (yeniden dizilir).
// 4323 a: takvim satırına bağlı parti emri satırın terminine kayar (kalemin terminine değil); kalemin üst kaydı kalemin terminine.
export async function siparisTerminiYansit(db: Db, olay: { siparisId: number; kullanici: Kullanici }): Promise<void> {
  for (const satir of await siparisinSatirOzetleri(db, olay.siparisId)) {
    const kayan = satir.termin === null ? [] : await s.bagliTeslimleriKaydir(db, satir.id, satir.termin);
    for (const t of satir.teslimTakvimi) kayan.push(...await s.takvimTeslimleriniKaydir(db, t.id, t.termin));
    for (const { id } of kayan) await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId: olay.kullanici.id });
  }
}

// 3437-3b-3b (3437 a): satın almanın alternatifle verdiği sipariş emrin bileşenini (bütün iş emirlerinde) alternatif karta geçirir; miktar ve
// fire aynıdır. Emir kilitlenir, sürüm artar, iş emirleri değişti olayı planı bayat işaretler. İkame kaydı kalıcıdır: bileşen yeniden yazılsa da
// ana kart alternatifle girer (bilesenEkle). Aynı ikame ikinci kez gelirse değişmez. Yetki denetlemez; çağıran (satın alma siparişi) korur.
// 4103: alternatif kartla kabul edildiyse kartın kimliği ve adıyla özeti (kopya) kayda girer; boş metin ve 400'den uzunu kısaltılır.
// 4280 D4: elle seçimde onay (varsa) ve onaydan düşülen miktar da yazılır.
export async function bilesenIkamesiYap(db: Db, kisiId: number, g: {
  uretimEmriId: number; anaNo: number; alternatifNo: number; kaynak: string; kart?: s.IkameKarti | null | undefined; onayId?: number | null; miktar?: string | null;
}): Promise<void> {
  const e = await kilitliUstEmir(db, g.uretimEmriId);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const var_ = (await s.bilesenIkameleri(db, [g.uretimEmriId])).find((x) => x.anaMalzemeNo === g.anaNo);
  if (var_ !== undefined) {
    if (var_.alternatifMalzemeNo === g.alternatifNo) return;
    throw cakisma(IKAME_BASKA);
  }
  const aday = await s.ikameAdayBilesenleri(db, g.uretimEmriId, g.anaNo, g.alternatifNo);
  if (aday.ana === 0) throw cakisma(IKAME_BILESEN_YOK);
  if (aday.cakisan > 0) throw cakisma(IKAME_CAKISMA);
  const metin = g.kart?.metin.trim().slice(0, 400) ?? '';
  await s.bilesenIkamesiYaz(db, { ...g, kaynak: g.kaynak.slice(0, 200), kisiId, kart: metin === '' ? null : { setId: g.kart?.setId ?? null, metin } });
  await s.emirSurumuArttir(db, g.uretimEmriId);
  await isEmirleriDegistiBildir(db, { uretimEmriId: g.uretimEmriId, kisiId });
}
// İkame geri alınır (sipariş iptali): bileşen ana karta döner. İkame yoksa false; kapanmış emirde dokunulmaz (false).
// 4280 D4 (Risk r2): kaynakOnEki verilirse yalnız o kaynaktan gelen ikame silinir (sipariş iptali emirde elle seçileni silmez).
export async function bilesenIkamesiGeriAl(db: Db, kisiId: number, g: { uretimEmriId: number; alternatifNo: number; kaynakOnEki?: string }): Promise<boolean> {
  const e = await kilitliUstEmir(db, g.uretimEmriId);
  if (acikEmirIhlali(e.durum, e.arsiv) !== null) return false;
  if (g.kaynakOnEki !== undefined) {
    const k = (await s.bilesenIkameleri(db, [g.uretimEmriId])).find((x) => x.alternatifMalzemeNo === g.alternatifNo);
    if (k === undefined || !k.kaynak.startsWith(g.kaynakOnEki)) return false;
  }
  if ((await s.bilesenIkamesiKaldir(db, g.uretimEmriId, g.alternatifNo)) === null) return false;
  await s.emirSurumuArttir(db, g.uretimEmriId);
  await isEmirleriDegistiBildir(db, { uretimEmriId: g.uretimEmriId, kisiId });
  return true;
}
export const bilesenIkameleri = (db: Db, uretimEmriIdleri: readonly number[]) => s.bilesenIkameleri(db, uretimEmriIdleri);
// İkameden önce emir kilitlenir: kullanım (sarf, ayırma) ve ihtiyaç kilitten sonra okunur, üretim adımı sarfıyla yarışılmaz. Emir yoksa 404.
export async function ikameIcinEmriKilitle(db: Db, uretimEmriId: number): Promise<void> {
  await kilitliUstEmir(db, uretimEmriId);
}

// 163 a: planlama yetkisiyle başlamamış emrin önceliği doğrudan değişir; eski ve yeni değer kişi ve zamanla kayda girer.
// Plan stüdyosu (281 a) sürümsüz çağırır: deneme canlıya alınırken emrin güncel hâline yazılır; başlamış emir yine reddedilir.
export async function oncelikDegistir(db: Db, kullanici: Kullanici, id: number, oncelik: number, surum: number | null): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  if (surum !== null) surumDenetle(e, surum);
  const ihlal = oncelikDegisimIhlali(e.durum, e.arsiv);
  if (ihlal !== null) throw cakisma(ihlal);
  if (e.oncelik === oncelik) return;
  if ((await s.oncelikYaz(db, id, e.surum, oncelik)) === null) throw eskiSurum();
  await s.oncelikDegisimiEkle(db, id, e.oncelik, oncelik, kisiId, await s.anAl(db));
}

// UE-TUR (3099): alt emrin türü sonradan değişir; eski ve yeni değer kim ve ne zamanla kayda girer. Adım, adet ve plan değişmez.
export async function emirTuruDegistir(db: Db, kullanici: Kullanici, id: number, emirTuru: EmirTuru, surum: number): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, surum);
  const ihlal = turDegisimIhlali(e, emirTuru);
  if (ihlal !== null) throw cakisma(ihlal);
  if (e.emirTuru === emirTuru) return;
  if ((await s.emirTuruYaz(db, id, e.surum, emirTuru)) === null) throw eskiSurum();
  await s.turDegisimiEkle(db, id, e.emirTuru, emirTuru, kisiId, await s.anAl(db));
}

// 1713 (1682 b, 1736): kaynak bir adaysa süre de o adayınkine geçer (kurallar.kaynakSuresi). Elle atama (UE-10) da plan da aynı yoldan yazar.
async function kaynagiYaz(db: Db, e: UstEmirSatiri, isEmri: IsEmriSatiri, kaynak: AtanabilirKaynak | null): Promise<void> {
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const ihlal = kaynakDegisimIhlali({ durum: isEmri.durum, kaynakTuru: kaynakTuru(isEmri) });
  if (ihlal !== null) throw cakisma(ihlal);
  // 3607: kişi kaynağında rotadaki istasyon korunur; kişinin atamasından türetme yalnız adımın istasyonu yoksa yapılır. Boş istasyonlu emir
  // açık emir listesine (Hazırlık, Atölye, terminal) girmez.
  // 4639: null kaynak "makine seçilmedi"dir: istasyon kalır, iş istasyonun bütün terminallerinde sıradaki iştir; makine adayları düşer
  // (adaysız ana makine yoksa aday anlamsızdır). İstasyonu boşaltmak iş emrini açık emir listelerinden düşürürdü.
  const cozulen = kaynak === null ? { makineId: null, kisiId: null, fasonFirmaId: null, istasyonId: isEmri.istasyonId } : await kaynakCoz(db, kaynak);
  const k = kaynak?.tur === 'kisi' ? { ...cozulen, istasyonId: isEmri.istasyonId ?? cozulen.istasyonId } : cozulen;
  const takas = kaynakSuresi(isEmri, k, await s.adaylariGetir(db, [isEmri.id]));
  if ((await s.isEmriKaynagiYaz(db, isEmri.id, k, null, takas?.sure ?? null)) === null) throw cakisma(ihlal ?? 'Yalnız bekleyen iş emrinin kaynağı değişir.');
  if (takas !== null) {
    await s.adaySil(db, isEmri.id, takas.cikanAday);
    if (takas.girenAday !== null) await s.adayEkle(db, isEmri.id, takas.girenAday);
  }
  if (kaynak === null) for (const a of await s.adaylariGetir(db, [isEmri.id])) if (a.makineId !== null) await s.adaySil(db, isEmri.id, a);
  await siradakiIstasyonuYaz(db, e.id);
}

// UE-10: tezgahsız (ya da yanlış kaynaklı) bekleyen iş emrine makine ya da kişi atanır; iş emri sıradakiyse emir o istasyonun
// terminaline düşer.
export async function adimKaynagi(db: Db, kullanici: Kullanici, id: number, opNo: number, kaynak: AtanabilirKaynak | null, surum: number): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, surum);
  const isEmri = (await s.isEmirleriGetir(db, [id])).find((i) => i.opNo === opNo);
  if (isEmri === undefined) throw bulunamadi(IS_EMRI_YOK);
  await kaynagiYaz(db, e, isEmri, kaynak);
  // 4639: terminal listesi (işin makinesi, adaylar) ve SmartES gönderimi yeni kaynağı görsün.
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

// 4549: aday kaynaklar bütün liste olarak yazılır; kalan adayın süresi korunur, yeni aday iş emrinin bugünkü süresiyle girer.
// Terminal ve SmartES gönderimi iş emri değişti olayıyla yenilenir.
export async function adimAdaylari(db: Db, kullanici: Kullanici, id: number, opNo: number, adaylar: readonly AtanabilirKaynak[], surum: number): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, surum);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const isEmri = (await s.isEmirleriGetir(db, [id])).find((i) => i.opNo === opNo);
  if (isEmri === undefined) throw bulunamadi(IS_EMRI_YOK);
  const ihlal = adayListesiIhlali({ durum: isEmri.durum, kaynakTuru: kaynakTuru(isEmri), birincil: isEmri, adaylar });
  if (ihlal !== null) throw ihlal === ADAY_BIRINCIL ? dogrulama(ihlal, 'adaylar') : cakisma(ihlal);
  for (const a of adaylar) await kaynakCoz(db, a);
  // Pasif kişi aday olmaz (makinede kaynakCoz aktifliği zaten denetler).
  if (adaylar.some((a) => a.tur === 'kisi')) {
    const etkin = new Set((await kisiSecenekleri(db)).map((k) => k.id));
    if (adaylar.some((a) => a.tur === 'kisi' && !etkin.has(a.id))) throw dogrulama(KAYNAK_YOK, 'adaylar');
  }
  const anahtar = (k: { makineId: number | null; kisiId: number | null }) => (k.makineId !== null ? `makine:${String(k.makineId)}` : `kisi:${String(k.kisiId)}`);
  const yeni = new Map(adaylar.map((a) => [`${a.tur}:${String(a.id)}`, a]));
  const mevcut = await s.adaylariGetir(db, [isEmri.id]);
  for (const m of mevcut) if (!yeni.has(anahtar(m))) await s.adaySil(db, isEmri.id, m);
  const kalan = new Set(mevcut.map(anahtar));
  for (const [k, a] of yeni) {
    // Yeni adayın süresi iş emrininkidir: aday birincil olunca (takas) iş emrinin süresi boşalmaz.
    if (!kalan.has(k)) {
      await s.adayEkle(db, isEmri.id, {
        makineId: a.tur === 'makine' ? a.id : null, kisiId: a.tur === 'kisi' ? a.id : null, ayarSuresiDk: isEmri.ayarSuresiDk, birimSureDk: isEmri.birimSureDk,
      });
    }
  }
  await s.emirSurumuArttir(db, id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

// 4549 D4: başlamamış iş emrinin adı, türü ve süreleri (rotalı emirde de; rota satırı değişmez). Çalışan iş emrinde yalnız kaynak değişir.
export async function isEmriDuzenle(db: Db, kullanici: Kullanici, id: number, g: IsEmriDuzenleGovdesi): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const i = (await s.isEmirleriGetir(db, [id])).find((x) => x.opNo === g.opNo);
  if (i === undefined) throw bulunamadi(IS_EMRI_YOK);
  const tipler = await operasyonTipleri(db, { pasiflerDahil: true });
  // Yeni tür aktif olmalı; adımın bugünkü (pasifleşmiş olabilir) türünü yeniden yazmak serbesttir (Risk D4a notu 1).
  if (g.operasyonTipiId !== undefined && g.operasyonTipiId !== i.operasyonTipiId && !tipler.some((t) => t.id === g.operasyonTipiId && t.aktif)) throw dogrulama(KAYNAK_YOK, 'operasyonTipiId');
  const kontrolTipleri = tipler.filter((t) => t.grup === 'KAL' && (t.kod === GKK_TIPI || t.kod === KAYNAKTA_MUAYENE_TIPI)).map((t) => t.id);
  const ihlal = isEmriDuzenlemeIhlali(i, g.operasyonTipiId, kontrolTipleri);
  if (ihlal !== null) throw cakisma(ihlal);
  const yazildi = await s.bekleyenIsEmriIceriginiYaz(db, i.id, {
    ad: g.ad ?? i.ad, operasyonTipiId: g.operasyonTipiId ?? i.operasyonTipiId,
    ayarSuresiDk: g.ayarSuresiDk !== undefined ? g.ayarSuresiDk : i.ayarSuresiDk, birimSureDk: g.birimSureDk !== undefined ? g.birimSureDk : i.birimSureDk,
  });
  if (yazildi === null) throw cakisma(DUZENLE_BEKLEYENDE);
  await s.emirSurumuArttir(db, id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

// 4549 D4, 4710: üretim emrinin başlangıç, teslim, açıklama ve önceliği. Siparişe bağlı teslim buradan değişmez (bağ termin önerisi yolundadır).
// Öncelik oncelikDegistir ile aynı kural ve deftere uyar; reddedilirse öteki alanlar da yazılmaz.
export async function emirDuzenle(db: Db, kullanici: Kullanici, id: number, g: EmirDuzenleGovdesi): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const ihlal = emirDuzenlemeIhlali(e, g);
  if (ihlal === EMIR_TESLIM_BAGLI) throw cakisma(ihlal);
  if (ihlal !== null) throw dogrulama(ihlal, 'baslangic');
  const oncelikIhlali = g.oncelik === undefined ? null : oncelikDegisimIhlali(e.durum, e.arsiv);
  if (oncelikIhlali !== null) throw cakisma(oncelikIhlali);
  const oncelik = g.oncelik ?? e.oncelik;
  const yazildi = await s.emirAlanlariYaz(db, id, g.surum, {
    baslangic: g.baslangic === undefined ? e.baslangic : g.baslangic, teslim: g.teslim === undefined ? e.teslim : g.teslim,
    aciklama: g.aciklama === undefined ? e.aciklama : g.aciklama || null, oncelik,
  });
  if (yazildi === null) throw eskiSurum();
  if (oncelik !== e.oncelik) await s.oncelikDegisimiEkle(db, id, e.oncelik, oncelik, kisiId, await s.anAl(db));
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

export const adaylariOku = (db: Db, isEmriIdleri: readonly number[]): Promise<s.AdaySatiri[]> => s.adaylariGetir(db, isEmriIdleri);

// 4549 D3: bekleyen iş emri birincil makinesinde değil de aynı istasyondaki bir aday makinede başlatılırsa o makine birincil olur (süre takası
// kaynagiYaz'daki gibi, eski birincil adaya geçer). Başlatma emir kilidi altındadır; ikinci aday ADIM_BASLAMIS alır. Değişim iş emri değişiklik
// defterine (eski ve yeni makine, süre) tetikle yazılır. Başka istasyondaki aday plan seçeneğidir: burada birincil olmaz.
export async function adayMakinedeBaslarsaBirincilYap(db: Db, kisiId: number, isEmri: IsEmriSatiri, makineler: readonly number[]): Promise<boolean> {
  const yeni = makineler[0];
  if (yeni === undefined || isEmri.durum !== 'bekliyor' || isEmri.makineId === null || fasonMu(isEmri) || makineler.includes(isEmri.makineId)) return false;
  const adaylar = await s.adaylariGetir(db, [isEmri.id]);
  if (!adaylar.some((a) => a.makineId === yeni)) return false;
  const m = await makineGetir(db, yeni);
  if (m === null || m.istasyonId === null || m.istasyonId !== isEmri.istasyonId) return false;
  const k = { makineId: yeni, kisiId: null, istasyonId: isEmri.istasyonId };
  const takas = kaynakSuresi(isEmri, k, adaylar);
  if (takas === null || (await s.isEmriKaynagiYaz(db, isEmri.id, k, null, takas.sure)) === null) return false;
  await s.adaySil(db, isEmri.id, takas.cikanAday);
  if (takas.girenAday !== null) await s.adayEkle(db, isEmri.id, takas.girenAday);
  // Plan yerleşimi ve SmartES gönderimi yeni birincili görsün (Risk D3 c).
  await isEmirleriDegistiBildir(db, { uretimEmriId: isEmri.uretimEmriId, kisiId });
  return true;
}

// UE5, P3: planın yerleşimi iş emrine makine ya da kişi yazar. Planı canlıya alan da yazar (kullanıcı kararı, kart #262).
export async function isEmriKaynagiYaz(db: Db, kullanici: Kullanici, isEmriId: number, kaynak: AtanabilirKaynak): Promise<void> {
  islemDenetle(kullanici, ['uretim-emirleri.duzenle', 'plan.yaz', 'plan.canliya-al']);
  const ilk = await s.isEmriBul(db, isEmriId);
  if (ilk === null) throw bulunamadi(IS_EMRI_YOK);
  // Kilit sırası emir, sonra iş emri: terminal komutlarıyla aynı.
  const e = await kilitliUstEmir(db, ilk.uretimEmriId);
  const isEmri = await s.isEmriBul(db, isEmriId, true);
  if (isEmri === null) throw bulunamadi(IS_EMRI_YOK);
  await kaynagiYaz(db, e, isEmri, kaynak);
}

/* ---------------- üretim yeri (UE-URY: açılmış emirde adım içeride ya da fasonda; rota değişmez) ---------------- */

// Fasona alınan adımın iç kaynağı ve süreleri değişim kaydında kalır; adım içeri alınınca son fasona alınıştan önceki hali geri yazılır.
// Kayıt yoksa (adım rotadan fason geldiyse) operasyon tipinin varsayılan istasyonu ve süreleri yazılır; kaynak planda atanır.
// Rota modülünün fason seçicisiyle aynı sınır; yalnız aktif fason firmalar.
const FASON_FIRMA_SINIRI = 200;
// 4668 D1: ara verilirse eşleşen işaretsiz etkin tedarikçiler (tedarikçi ya da ikisi) de, fason: false ile listenin sonunda gelir.
export async function fasonFirmalari(db: Db, ara?: string): Promise<{ id: number; kod: string | null; ad: string; fason: boolean }[]> {
  const fason = (await firmaAra(db, { metin: '', sinir: FASON_FIRMA_SINIRI, fason: true })).map((f) => ({ id: f.id, kod: f.kod, ad: f.ad, fason: true }));
  if (ara === undefined || ara.trim() === '') return fason;
  const isaretsiz = await firmaAra(db, { metin: ara, sinir: FASON_FIRMA_SINIRI, tur: 'tedarikci', fason: false });
  return [...fason, ...isaretsiz.map((f) => ({ id: f.id, kod: f.kod, ad: f.ad, fason: false }))];
}

async function icHali(db: Db, isEmri: IsEmriSatiri): Promise<s.UretimYeriYazisi> {
  const sonFasonaAlis = (await s.uretimYeriDegisimleriGetir(db, [isEmri.id])).filter((d) => d.yeniFasonFirmaId !== null && d.eskiFasonFirmaId === null && !d.eskiFasonFirmasiz).at(-1);
  if (sonFasonaAlis !== undefined) {
    return {
      makineId: sonFasonaAlis.eskiMakineId, kisiId: sonFasonaAlis.eskiKisiId, fasonFirmaId: null, istasyonId: sonFasonaAlis.eskiIstasyonId,
      ayarSuresiDk: sonFasonaAlis.eskiAyarSuresiDk, birimSureDk: sonFasonaAlis.eskiBirimSureDk, terminGun: null,
    };
  }
  const tip = (await operasyonTipleri(db, { pasiflerDahil: true })).find((x) => x.id === isEmri.operasyonTipiId);
  return {
    makineId: null, kisiId: null, fasonFirmaId: null, istasyonId: tip?.varsayilanIstasyonId ?? null,
    ayarSuresiDk: tip?.varsayilanAyarDk ?? null, birimSureDk: tip?.varsayilanBirimDk ?? null, terminGun: null,
  };
}

export async function uretimYeriDegistir(
  db: Db, kullanici: Kullanici, id: number, g: { opNo: number; yer: UretimYeri; firmaId: number | null; terminGun: number | null; surum: number; fasonIsaretle?: boolean },
  ek: DefterEki = () => undefined,
): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const isEmri = (await s.isEmirleriGetir(db, [id])).find((i) => i.opNo === g.opNo);
  if (isEmri === undefined) throw bulunamadi(IS_EMRI_YOK);
  if (isEmri.kontrolDisi) throw cakisma(URETIM_YERI_DIS_KONTROL);
  if (isEmri.muayene !== null) throw cakisma(URETIM_YERI_MUAYENE);
  if (g.yer !== 'fason' && disKontrolArdili(await s.isEmirleriGetir(db, [id]), isEmri) !== undefined) throw cakisma(URETIM_YERI_DIS_KONTROL_ONCULU);
  const hareketler = await s.fasonHareketleriGetir(db, [isEmri.id]);
  const fasonHareketiVar = gonderimiKaldi(hareketler);
  if (g.yer === 'fason' && g.firmaId !== null && hareketler.length > 0 && isEmri.fasonFirmasiz) {
    const eksik = uretimYeriIhlali({ durum: 'bekliyor', fasonHareketiVar: false }, g);
    if (eksik !== null) throw dogrulama(eksik, 'firmaId');
    if (g.fasonIsaretle === true) await firmayiFasonaHazirla(db, kullanici, g.firmaId, true, ek);
    await kaynakCoz(db, { tur: 'fason', id: g.firmaId });
    if (!(await gidenFasonunFirmasiniYaz(db, kisiId, isEmri, g.firmaId, g.terminGun ?? isEmri.terminGun))) throw cakisma(URETIM_YERI_BASLAMIS);
    if ((await s.surumArtir(db, id, e.surum)) === null) throw eskiSurum();
    await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
    return;
  }
  const ihlal = uretimYeriIhlali({ durum: isEmri.durum, fasonHareketiVar }, g);
  if (ihlal !== null) throw (isEmri.durum !== 'bekliyor' || fasonHareketiVar ? cakisma(ihlal) : dogrulama(ihlal, g.yer === 'fason' ? 'firmaId' : 'yer'));
  const eski: s.UretimYeriYazisi = {
    makineId: isEmri.makineId, kisiId: isEmri.kisiId, fasonFirmaId: isEmri.fasonFirmaId, istasyonId: isEmri.istasyonId,
    ayarSuresiDk: isEmri.ayarSuresiDk, birimSureDk: isEmri.birimSureDk, terminGun: isEmri.terminGun,
  };
  let yeni: s.UretimYeriYazisi;
  if (g.yer === 'fason') {
    if (g.firmaId !== null && g.fasonIsaretle === true) await firmayiFasonaHazirla(db, kullanici, g.firmaId, true, ek);
    const k = await kaynakCoz(db, { tur: 'fason', id: g.firmaId ?? 0 });
    yeni = { ...k, ayarSuresiDk: null, birimSureDk: null, terminGun: g.terminGun };
    if (eski.fasonFirmaId === yeni.fasonFirmaId && eski.terminGun === yeni.terminGun) return;
  } else {
    if (!fasonMu(isEmri)) return;
    yeni = await icHali(db, isEmri);
  }
  if ((await s.uretimYeriYaz(db, isEmri.id, yeni)) === null) throw cakisma(URETIM_YERI_BASLAMIS);
  await s.uretimYeriDegisimiEkle(db, isEmri.id, eski, { fasonFirmaId: yeni.fasonFirmaId, terminGun: yeni.terminGun }, kisiId, await s.anAl(db), isEmri.fasonFirmasiz);
  if ((await s.surumArtir(db, id, e.surum)) === null) throw eskiSurum();
  if (g.yer === 'fason') await otomatikGkkKoy(db, kisiId, id);
  await siradakiIstasyonuYaz(db, id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

// Firması seçilmeden gidişi yazılmış fason adımın firması sonradan seçilir (5382). Başlamış adımın üretim yeri değişmez; bu dar yol yalnız boş
// firmayı doldurur. Ölçü gidiş satırının varlığıdır: gideni sıfıra inmiş adımın firması da buradan yazılır. Firma, defter satırı, karne ve
// parçanın firmaya geçişi tek işlemdedir. Gidişi olmayan adımda false döner, çağıranın olağan yolu yazar. Yetkiyi çağıran denetler.
async function gidenFasonunFirmasiniYaz(db: Db, kisiId: number, isEmri: IsEmriSatiri, firmaId: number, terminGun = isEmri.terminGun): Promise<boolean> {
  if (!isEmri.fasonFirmasiz || !(await s.fasonHareketleriGetir(db, [isEmri.id])).some((h) => h.yon === 'gidis')) return false;
  if ((await s.gidenFasonaFirmaYaz(db, isEmri.id, firmaId, terminGun)) === null) throw cakisma(GIDIS_FIRMASI_DOLU);
  const eski: s.UretimYeriYazisi = {
    makineId: null, kisiId: null, fasonFirmaId: null, istasyonId: null, ayarSuresiDk: null, birimSureDk: null, terminGun: isEmri.terminGun,
  };
  await s.uretimYeriDegisimiEkle(db, isEmri.id, eski, { fasonFirmaId: firmaId, terminGun }, kisiId, await s.anAl(db), true);
  await fasonFirmasiSecildiBildir(db, { uretimEmriId: isEmri.uretimEmriId, isEmriId: isEmri.id, firmaId, kisiId });
  await fasonKarnesiniYaz(db, { ...isEmri, fasonFirmaId: firmaId, terminGun });
  return true;
}

// 2874-1 a: firması seçilmemiş fason adımın firması, o adım için verilen fason siparişinin tedarikçisidir; sipariş verilirken aynı
// işlemde yazılır ve üretim yeri değişimi olarak kayda girer. Firması zaten olan, başlamış, gönderilmiş ya da kapalı emrin adımına dokunulmaz
// (false döner). Tedarikçi fason işaretli değilse sipariş durur: firma uydurulmaz, işaretsiz firmaya fason gönderilmez.
// Yetki denetlemez: çağıran satın almanın sipariş yazması ya da stoğun siparişe bağlamasıdır.
// donusBaglaniyor: firmasız gidip dönen iş, sipariş gelmeden bitmiş olabilir; dönüşü siparişe bağlanınca firması yine de yazılır (5382).
export async function fasonFirmasiniSiparistenYaz(db: Db, kisiId: number, isEmriId: number, firmaId: number, donusBaglaniyor = false): Promise<boolean> {
  const ilk = await s.isEmriBul(db, isEmriId);
  if (ilk === null || !ilk.fasonFirmasiz) return false;
  const e = await kilitliUstEmir(db, ilk.uretimEmriId, isEmriId);
  const isEmri = await s.isEmriBul(db, isEmriId, true);
  if (isEmri === null || !isEmri.fasonFirmasiz || (donusBaglaniyor ? e.durum === 'iptal' : acikEmirIhlali(e.durum, e.arsiv) !== null)) return false;
  if ((donusBaglaniyor || isEmri.durum !== 'bekliyor') && !(await s.fasonHareketleriGetir(db, [isEmri.id])).some((h) => h.yon === 'gidis')) return false;
  const k = await kaynakCoz(db, { tur: 'fason', id: firmaId });
  if (await gidenFasonunFirmasiniYaz(db, kisiId, isEmri, firmaId)) {
    await s.emirSurumunuArtir(db, e.id);
    await isEmirleriDegistiBildir(db, { uretimEmriId: e.id, kisiId });
    return true;
  }
  const eski: s.UretimYeriYazisi = {
    makineId: null, kisiId: null, fasonFirmaId: null, istasyonId: null, ayarSuresiDk: null, birimSureDk: null, terminGun: isEmri.terminGun,
  };
  if ((await s.uretimYeriYaz(db, isEmri.id, { ...k, ayarSuresiDk: null, birimSureDk: null, terminGun: isEmri.terminGun })) === null) return false;
  await s.uretimYeriDegisimiEkle(db, isEmri.id, eski, { fasonFirmaId: k.fasonFirmaId, terminGun: isEmri.terminGun }, kisiId, await s.anAl(db), true);
  await s.emirSurumunuArtir(db, e.id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: e.id, kisiId });
  return true;
}

/* ---------------- fason (UE3; kullanıcı kararı c: her gidiş ve dönüş ayrı satır) ---------------- */

// 4757: kolun ilk adımının önceki adımı, kolun ayrıldığı üst emirdedir; parça onun yerinden gider ve oraya döner.
async function ustekiOncekiAdim(db: Db, isEmriId: number): Promise<number | null> {
  for (const k of await adimKokleri(db, [isEmriId])) {
    const adimlar = await s.isEmirleriGetir(db, [k.kokEmirId]);
    const onceki = oncekiAdim(adimlar, adimlar.find((i) => i.id === k.kokIsEmriId)!);
    if (onceki !== undefined) return onceki.id;
  }
  return null;
}
// 5067: kabul edilen hatalı parça, kalite kararı adımının değil hatalı adımın yerinde durur; adım kolda, hatalı adım üst emirde olabilir.
async function parcaninDurduguAdim(db: Db, isEmriId: number | null): Promise<number | null> {
  let id = isEmriId;
  for (let hatali = id; hatali !== null; hatali = await s.kararAdimininHatalisi(db, hatali)) id = hatali;
  return id;
}
async function fasonDurumuOku(db: Db, e: UstEmirSatiri, hepsi: readonly IsEmriSatiri[], isEmri: IsEmriSatiri): Promise<FasonDurumu> {
  const ozetler = fasonOzeti(await s.fasonHareketleriGetir(db, [isEmri.id]));
  const gkk = hepsi.filter((i) => i.sira > isEmri.sira).sort((a, b) => a.sira - b.sira)[0];
  return {
    durum: isEmri.durum, fason: fasonMu(isEmri), firmaBekleniyor: isEmri.fasonFirmasiz, siradaki: await fasonSirasinda(db, e.kontrolModeli, hepsi, isEmri),
    onculBitti: fasonSirasindaMi(hepsi, isEmri), ...ozetler,
    gonderilebilir: (await adimaGiren(db, e.id, hepsi, isEmri)) ?? await emirdenGiren(db, e, hepsi, isEmri),
    firmadaHatali: gkk === undefined ? 0 : (await gkkHesabi(db, hepsi, gkk))?.firmadaHatali ?? 0,
  };
}
// 5027: fason adımına daha parça dönebilir mi: adımı bitirmeye engel (firmada kalan, gönderilecek ya da öncülü süren) var. Kilitsiz okur.
export async function fasonDonusuBeklenir(db: Db, isEmriId: number): Promise<boolean> {
  const bu = await s.isEmriBul(db, isEmriId);
  const e = bu === null || bu.durum === 'tamam' ? null : await s.ustEmirBul(db, bu.uretimEmriId);
  if (e === null) return false;
  const hepsi = await s.isEmirleriGetir(db, [e.id]);
  const isEmri = hepsi.find((i) => i.id === isEmriId);
  return isEmri !== undefined && fasonTamamIhlali(await fasonDurumuOku(db, e, hepsi, isEmri)) !== null;
}
// 2721 2/3 b: arşive alınan emrin fasondaki parçası açık kalır; yalnız dönüşü yazılır (gidiş ve tamamlama açık emirde).
export async function fasonBaglami(db: Db, emirId: number, isEmriId: number, donus = false) {
  const e = await kilitliUstEmir(db, emirId, isEmriId);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null && !(donus && arsivdeFasonDonusuAcik(e.durum, e.arsiv, (await s.kapanisBul(db, emirId)) !== null))) throw cakisma(acik);
  if (e.durum === 'taslak') throw cakisma('Taslak emir önce plana alınır.');
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const isEmri = hepsi.find((i) => i.id === isEmriId);
  if (isEmri === undefined) throw bulunamadi(IS_EMRI_YOK);
  const onceki = oncekiAdim(hepsi, isEmri);
  const durum = await fasonDurumuOku(db, e, hepsi, isEmri);
  const sonraki = hepsi.filter((i) => i.sira > isEmri.sira && i.tur === 'rota').sort((a, b) => a.sira - b.sira)[0];
  return { e, isEmri, hepsi, durum, oncekiIsEmriId: await parcaninDurduguAdim(db, onceki?.id ?? await ustekiOncekiAdim(db, isEmriId)), sonraki, yol: await emrinFasonYolu(db, e.kontrolModeli, hepsi, isEmri, sonraki) };
}

// 5695: gidiş şimdi yazılsa parçanın aranacağı önceki adım ve hâli; fasonGidisiKaydet'in bildirdiğiyle aynı, kilitsiz.
export async function fasonGidisKaynagi(db: Db, isEmriId: number): Promise<{ oncekiIsEmriId: number | null; statuOpNo: number | undefined } | null> {
  const bu = await s.isEmriBul(db, isEmriId);
  const e = bu === null ? null : await s.ustEmirBul(db, bu.uretimEmriId);
  if (e === null) return null;
  const hepsi = await s.isEmirleriGetir(db, [e.id]);
  const isEmri = hepsi.find((i) => i.id === isEmriId);
  if (isEmri === undefined) return null;
  return {
    oncekiIsEmriId: await parcaninDurduguAdim(db, oncekiAdim(hepsi, isEmri)?.id ?? await ustekiOncekiAdim(db, isEmriId)),
    statuOpNo: rotaKontrollu(e.kontrolModeli) ? disKontrolunFasonu(hepsi, isEmri)?.opNo : undefined,
  };
}

// 3708 tablosu 'eski' emirde rotadaki kontrol türünden; 4298 'rota' emirde kontrol türü okunmaz, dönüşün kalitesi fasonun dış kontrol ardılından.
export async function emrinFasonYolu(
  db: Db, model: KontrolModeli, hepsi: readonly IsEmriSatiri[], isEmri: IsEmriSatiri, sonraki: IsEmriSatiri | undefined,
): Promise<FasonYolu> {
  if (model === 'eski') return fasonYolu(isEmri.kontrolTuru, sonraki !== undefined && fasonMu(sonraki));
  const dis = disKontrolArdili(hepsi, isEmri);
  // 4477: 'karantina' emirde dış kontrol ardılı yoksa dönüşün yolu fason adımının dönüşte kontrol seçiminden (boş = GKK).
  if (dis === undefined) return fasonYoluRota(model === 'karantina' && donusKontroluOku(isEmri.donusKontrolu) === 'gkk' ? 'gkk' : null);
  if (gkkAdimiMi(dis, await gkkTipiId(db))) return fasonYoluRota('gkk');
  return fasonYoluRota((await muayeneAdimiOku(db, dis)) ? 'kaynakta' : null);
}

// 4298 (D4 d): 'rota' emirde önceki fasonun girişi başladıysa sonraki fason kısmi gönderilebilir (adet giriş sağlamıyla sınırlı, adimaGiren);
// öteki durumda bugünkü sıra kuralı.
// 4657: gidiş öncül sürerken de açıktır (fasonGidisAcikMi); adet sınırı adimaGiren.
async function fasonSirasinda(db: Db, model: KontrolModeli, hepsi: readonly IsEmriSatiri[], isEmri: IsEmriSatiri, okuma = tekilGirenOkumasi(db)): Promise<boolean> {
  if (fasonGidisAcikMi(hepsi, isEmri)) return true;
  const bekleyen = hepsi.filter((a) => a.durum === 'bekliyor' && a.sira < isEmri.sira).map((a) => a.id);
  const saglamlar = await okuma.saglamlar(bekleyen);
  const sayilmis = new Set(bekleyen.filter((id) => (saglamlar.get(id) ?? 0) > 0));
  if (sayilmis.size > 0 && fasonGidisAcikMi(hepsi, isEmri, sayilmis)) return true;
  if (!rotaKontrollu(model) || isEmri.durum === 'tamam') return false;
  const gkk = await okuma.gkkTipi();
  const f = girisliFasonOnculu(hepsi, isEmri, (a) => gkkAdimiMi(a, gkk));
  return f !== undefined && f.durum !== 'bekliyor';
}

// Eski emirde sırası bir küçük olan adım (bağımsız adımda da); öncül listeli adımda en yakın öncülü.
export const oncekiAdim = (hepsi: readonly IsEmriSatiri[], isEmri: IsEmriSatiri): IsEmriSatiri | undefined =>
  isEmri.onculler !== null ? adimOnculleri(hepsi, isEmri).at(-1)?.adim : hepsi.filter((i) => i.sira < isEmri.sira).sort((a, b) => b.sira - a.sira)[0];

// Öncülü olmayan adıma (ilk adım, dal başı) emir adedi girer; dal adımında çarpanla (1257 a: bir mamul için o daldan kaç parça).
export const dalBasiAdedi = (adet: number, isEmri: { adetCarpani: number | null }): number => adet * (isEmri.adetCarpani ?? 1);
// 4694: öncülsüz adıma emirden giren: emir adedi, bu adımı kendisi yapıp katılmış kol düşülerek (adedi emre dönmüştür, işi burada değildir).
// Mamul sayan kolun yapmadığı adım (bölünmeden önceki, öteki dalın) onun için de emirde yapılır (5164); kolun adedi emrin adedinden düşmüştü.
export async function emirdenGiren(
  db: Db, emir: { id: number; adet: number }, hepsi: readonly IsEmriSatiri[], isEmri: IsEmriSatiri, okuma = tekilGirenOkumasi(db),
): Promise<number> {
  return dalBasiAdedi(emir.adet + kolIcinYapilan(await okuma.altPartiler(emir.id), hepsi, isEmri.sira) - katilaninYaptigi(katilanKollar(emir.id, hepsi, await okuma.birlesenKollar(emir.id), await okuma.parcaKollari(emir.id)), isEmri.sira), isEmri);
}

// Emrin adedinden adımınkine: dalda adım mamulü değil parçayı sayar. Adedi zaten parça olan kolda aynıdır.
export async function adimdakiAdet(db: Db, isEmriId: number, emirAdedi: number): Promise<number> {
  const [adim] = await s.isEmirleriBul(db, [isEmriId]);
  return adim === undefined ? emirAdedi : dalBasiAdedi(emirAdedi, adim);
}

// İşin adedinden düşmüş, işe katılmamış hatalı parça: kolları ve kendi kollarıyla birlikte adetleri. Parça sayan kol adetten düşmemiştir.
export interface IsinHatalilari { kollar: ReadonlySet<number>; adet: number }
const HATALISIZ: IsinHatalilari = { kollar: new Set(), adet: 0 };
export async function isinHatalilari(db: Db, emirId: number): Promise<IsinHatalilari> {
  const partiler = dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId).filter((p) => !p.parcaKolu);
  const kollar = new Set((await hataliKolKararlari(db, partiler.map((p) => p.id))).map((k) => k.kolId));
  return { kollar, adet: partiler.reduce((t, p) => t + (kollar.has(p.id) ? p.adet : 0), 0) };
}

// 5198: emrin bu adımda kullanacağı adet: kendi adedi ve ileride ondan ayrılmış partilerinki (adım onlar için de burada yapılır). Adım hatalı
// parçanın ayrıldığı işinkiyse kol o adımı kendi adedi kadar kullanır; parça saymayan eski kolun adedi mamuldür.
// hatalilar: verilirse hatalı ayrılan parçalar kendi kollarında değil, her adımda işin adedinde sayılır.
export async function adimdakiPay(db: Db, isEmriId: number, emirId: number, hatalilar = HATALISIZ): Promise<number> {
  const [adim] = await s.isEmirleriBul(db, [isEmriId]);
  const emir = await s.ustEmirBul(db, emirId);
  if (adim === undefined || emir === null) return emir?.adet ?? 0;
  if (adim.uretimEmriId !== emirId) return emir.parcaCarpani === null ? dalBasiAdedi(emir.adet, adim) : emir.adet;
  const partiler = dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId).filter((p) => !hatalilar.kollar.has(p.id));
  return dalBasiAdedi(emir.adet + hatalilar.adet + kolIcinYapilan(partiler, await s.isEmirleriGetir(db, [emirId]), adim.sira), adim);
}

// 5164: emrin parça sayan kolları bu adımda: işledikleri emrin adımından düşer (adımın birimiyle); islemeyen, adımı emirde yapılan kollardır.
export async function adimdakiParcaKollari(db: Db, isEmriId: number): Promise<{ islenen: number; islemeyen: number[] }> {
  const [adim] = await s.isEmirleriBul(db, [isEmriId]);
  if (adim === undefined) return { islenen: 0, islemeyen: [] };
  const kollar = (await s.parcaKollariGetir(db, [adim.uretimEmriId])).filter((k) => k.kaynak);
  // İşe katılmış parti kendi yaptığı adımlarda kendi hedefinde sayılır; işin adedinde de kalırsa iki kez sayılırdı (5211).
  const katilanlar = katilanKollar(adim.uretimEmriId, await s.isEmirleriGetir(db, [adim.uretimEmriId]), await s.birlesenKollarGetir(db, adim.uretimEmriId), kollar);
  return {
    islenen: Math.round(dalBasiAdedi(katilaninYaptigi(katilanlar, adim.sira), adim)),
    islemeyen: kollar.filter((k) => !k.siralar.includes(adim.sira)).map((k) => k.id),
  };
}

// adimaGiren'in okumaları. Tekil: her çağrı kendi sorgusunu atar (yazan komut güncel hâli görür). Toplu: verilen emirlerin hepsi ilk
// istekte bir kez okunur; yalnız arada yazmayan okuma (liste, emir ayrıntısı) kullanır, sorgu sayısı emir ve adım sayısıyla büyümez.
interface GirenOkumasi {
  gkkTipi: () => Promise<number | null>;
  kontrolModeli: (emirId: number) => Promise<KontrolModeli | null>;
  altPartiler: (emirId: number) => Promise<DogrudanAltParti[]>;
  birlesenKollar: (emirId: number) => Promise<readonly s.BirlesenKolSatiri[]>;
  fasonHareketleri: (isEmriId: number) => Promise<readonly s.FasonHareketiSatiri[]>;
  saglamlar: (isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, number>>;
  kardeseAyrilan: (isEmriId: number) => Promise<number>;
  parcaKollari: (emirId: number) => Promise<readonly s.ParcaKoluSatiri[]>;
  ayrilanKollar: (emirId: number) => Promise<readonly AyrilanKol[]>;
}
const saglamlariOku = async (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> =>
  new Map((await s.adimSayaclariGetir(db, isEmriIdleri)).map((x) => [x.isEmriId, x.saglam]));
const kardeseAyrilanlariOku = async (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> =>
  new Map((await s.kardeseAyrilanHatalilar(db, isEmriIdleri)).map((x) => [x.isEmriId, x.adet]));
const tekilGirenOkumasi = (db: Db): GirenOkumasi => ({
  gkkTipi: () => gkkTipiId(db),
  kontrolModeli: (emirId) => s.kontrolModeliGetir(db, emirId),
  altPartiler: async (emirId) => dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId),
  birlesenKollar: (emirId) => s.birlesenKollarGetir(db, emirId),
  fasonHareketleri: (isEmriId) => s.fasonHareketleriGetir(db, [isEmriId]),
  saglamlar: (idler) => saglamlariOku(db, idler),
  kardeseAyrilan: async (isEmriId) => (await kardeseAyrilanlariOku(db, [isEmriId])).get(isEmriId) ?? 0,
  parcaKollari: (emirId) => s.parcaKollariGetir(db, [emirId]),
  ayrilanKollar: (emirId) => ayrilanHataliKollar(db, [emirId]),
});
export function topluGirenOkumasi(db: Db, adimlar: readonly IsEmriSatiri[]): GirenOkumasi {
  const emirIdleri = [...new Set(adimlar.map((i) => i.uretimEmriId))];
  const bir = <T>(oku: () => Promise<T>): (() => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= oku()); };
  const gkkTipi = bir(() => gkkTipiId(db));
  const modeller = bir(async () => new Map((await s.kontrolModelleriGetir(db, emirIdleri)).map((x) => [x.id, x.model])));
  const agac = bir(() => s.altPartilerGetir(db, emirIdleri));
  const kollar = bir(async () => grupla(await s.emirlereBirlesenKollar(db, emirIdleri), (k) => k.hedefId));
  const hareketler = bir(async () => grupla(await s.fasonHareketleriGetir(db, adimlar.map((i) => i.id)), (h) => h.isEmriId));
  const saglamlar = bir(() => saglamlariOku(db, adimlar.filter((i) => i.durum !== 'tamam').map((i) => i.id)));
  const kardesler = bir(() => kardeseAyrilanlariOku(db, adimlar.map((i) => i.id)));
  const parcaKollari = bir(async () => grupla(await s.parcaKollariGetir(db, emirIdleri), (k) => k.emirId));
  const ayrilanKollar = bir(async () => grupla(await ayrilanHataliKollar(db, emirIdleri), (k) => k.emirId));
  return {
    gkkTipi,
    ayrilanKollar: async (emirId) => (await ayrilanKollar()).get(emirId) ?? [],
    parcaKollari: async (emirId) => (await parcaKollari()).get(emirId) ?? [],
    kontrolModeli: async (emirId) => (await modeller()).get(emirId) ?? null,
    altPartiler: async (emirId) => dogrudanAltPartiler(await agac(), emirId),
    birlesenKollar: async (emirId) => (await kollar()).get(emirId) ?? [],
    fasonHareketleri: async (isEmriId) => (await hareketler()).get(isEmriId) ?? [],
    saglamlar,
    kardeseAyrilan: async (isEmriId) => (await kardesler()).get(isEmriId) ?? 0,
  };
}

// Öncülün sonraki adıma verdiği sağlam: bitmişse kapanış adedi, değilse o ana kadarki sayım. Bitmemiş fasonun sayımı yoktur ve 0 verir; hatalı
// parçanın kolunu bekleyerek yarım kalmışsa dönen parça girer (5381), yoksa atölyedeki sağlam parça bekleyen parça yüzünden işlenemezdi.
export async function onculSaglami(
  db: Db, emirId: number, hepsi: readonly IsEmriSatiri[], onculler: readonly IsEmriSatiri[], okuma = tekilGirenOkumasi(db),
): Promise<(o: IsEmriSatiri) => number> {
  const acik = onculler.filter((o) => o.durum !== 'tamam');
  const sayac = new Map(await okuma.saglamlar(acik.map((o) => o.id)));
  for (const f of acik) {
    if (f.durum !== 'calisiyor' || !fasonMu(f) || !kolBekleyenFason(hepsi, f, await okuma.ayrilanKollar(emirId))) continue;
    sayac.set(f.id, acikFasonSaglami(await okuma.kontrolModeli(emirId), hepsi, f, await okuma.fasonHareketleri(f.id)));
  }
  return (o) => (o.durum === 'tamam' ? (o.saglamAdet ?? 0) : (sayac.get(o.id) ?? 0));
}

// Adıma giren adet: önceki adımın sağlamı, bu adımda katılan kolların sağlamı, aynı sırada bölünenler düşülür. İlk adımda null.
// Önceki adım bitmemişse (paralel adım, 639) o ana kadarki sağlamı girer. GKK adımına fasona gönderilen girer (1207 c).
// 1248 a: öncül listeli adımda birden çok öncülün en az geleni girer; dal başında null. 1257 a: öncülün sağlamı çarpanla bu adımın birimine çevrilir.
// 4514 b: deger verilirse öncülün katkısı (çarpandan önce) ondan okunur; stok sınırı öncülün stoğa yansıyanını verir. Fason ve GKK kolları değişmez.
export async function adimaGiren(
  db: Db, emirId: number, hepsi: readonly IsEmriSatiri[], isEmri: IsEmriSatiri, deger?: (o: IsEmriSatiri) => number, okuma = tekilGirenOkumasi(db),
): Promise<number | null> {
  const onculler = isEmri.onculler === null ? [oncekiAdim(hepsi, isEmri)].filter((o) => o !== undefined) : adimOnculleri(hepsi, isEmri).map((o) => o.adim);
  const onceki = onculler.at(-1);
  if (onceki === undefined) return null;
  const gkk = onculler.length === 1 && (await gkkFasonuBul(db, hepsi, isEmri, okuma.gkkTipi)) !== null;
  // 4298 (D4 d): 'rota' emirde sonraki fasona giren, önceki fasonun TMI girişinin sağlamıdır (fire düşülmüş; fason bitmeden de).
  const gkkTipiDegeri = fasonMu(isEmri) ? await okuma.gkkTipi() : null;
  const model = onculler.length === 1 ? await okuma.kontrolModeli(emirId) : null;
  const parcaKollari = await okuma.parcaKollari(emirId);
  const verdigi = (o: IsEmriSatiri, saglam: number): number => onculdenGelen(saglam + kolunGetirdigi(parcaKollari, isEmri, o), o, isEmri);
  const akis = await adimKolAkislari(emirId, isEmri, okuma, parcaKollari), kol = { getirilen: adediToplami(akis.getirilen), ayrilan: adediToplami(akis.ayrilan) };
  // 4477: 'karantina' emirde GKK'ya dönen fasonun ardılına (fason ya da iç adım, fason bitmeden de) yalnız serbest ve şartlı karar girer.
  if (model === 'karantina' && karantinaGkkFasonu(model, hepsi, onceki)) {
    return verdigi(onceki, onceki.gkkKabulAdet ?? 0) + kol.getirilen - kol.ayrilan;
  }
  const girisli = fasonMu(isEmri) && onculler.length === 1 && rotaKontrollu(model)
    ? girisliFasonOnculu(hepsi, isEmri, (a) => gkkAdimiMi(a, gkkTipiDegeri)) : undefined;
  if (girisli !== undefined) {
    return (girisli.gkkKabulAdet ?? fasonOzeti(await okuma.fasonHareketleri(girisli.id)).donenSaglam) + verdigi(onceki, 0) + kol.getirilen - kol.ayrilan;
  }
  if (gkk) return fasonOzeti(await okuma.fasonHareketleri(onceki.id)).gonderilen + kol.getirilen - kol.ayrilan;
  const saglami = deger ?? await onculSaglami(db, emirId, hepsi, onculler, okuma);
  const oncekiSaglam = Math.min(...onculler.map((o) => verdigi(o, saglami(o))));
  return oncekiSaglam + kol.getirilen - kol.ayrilan;
}

// 4657 (Risk k1, k5): fasona giden, öncülün sağlamından gelir; sağlamı düşüren her yol (terminal ve SmartES eksi sayımı, elle düzeltme,
// hatalı parça) bu bekçiyle sarılır. Fason adımı başına gönderilenin adıma girenden fazlası ölçülür; yazmadan sonra artmışsa (önceden
// aşan eski veri ya da 4560 onaylı aşım artmadıkça engel değildir) işlem bütün olarak geri alınır. Kilit çağıranın emir kilididir.
async function fasonaGidenAsimlari(db: Db, emirId: number): Promise<Map<number, { opNo: number; gonderilen: number; asim: number }>> {
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const fasonlar = hepsi.filter((i) => fasonMu(i));
  const sonuc = new Map<number, { opNo: number; gonderilen: number; asim: number }>();
  if (fasonlar.length === 0) return sonuc;
  const hareketler = await s.fasonHareketleriGetir(db, fasonlar.map((i) => i.id));
  for (const f of fasonlar) {
    const { gonderilen } = fasonOzeti(hareketler.filter((h) => h.isEmriId === f.id));
    if (gonderilen <= 0) continue;
    const giren = await adimaGiren(db, emirId, hepsi, f);
    if (giren !== null) sonuc.set(f.id, { opNo: f.opNo, gonderilen, asim: Math.max(0, gonderilen - giren) });
  }
  return sonuc;
}
// 5526: bizdeki muayenede karara bağlanan adet için aynı ölçü.
async function muayeneAsimlari(db: Db, emirId: number): Promise<Map<number, { opNo: number; kararli: number; asim: number }>> {
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const muayeneler = hepsi.filter(bizdeMuayeneMi);
  const aciklar = muayeneler.length === 0 ? new Map<number, AdimAcigi>() : await adimAciklari(db, hepsi, muayeneler);
  // Ret edilen parça kendi koluna ayrılınca adımın tüketiminden de girişinden de düşer; kişiye söylenen sayı onu da kapsar.
  const kararlar = muayeneler.length === 0 ? [] : (await muayeneKararlari(db, muayeneler.map((m) => m.id))).filter((k) => k.geriNeden === null);
  return new Map(muayeneler.flatMap((m) => {
    const a = aciklar.get(m.id);
    const kararli = kararlar.filter((k) => k.isEmriId === m.id).reduce((t, k) => t + k.saglam + k.red, 0);
    return a === undefined ? [] : [[m.id, { opNo: m.opNo, kararli: Math.max(kararli, a.tuketim), asim: Math.max(0, a.tuketim - a.giren) }] as const];
  }));
}
export async function fasonaGidenleKoru<T>(db: Db, emirId: number, yaz: () => Promise<T>): Promise<T> {
  const once = await fasonaGidenAsimlari(db, emirId);
  const muayeneOnce = await muayeneAsimlari(db, emirId);
  const sonuc = await yaz();
  const ihlal = fasonaGidenAltinaIhlali(once, await fasonaGidenAsimlari(db, emirId)) ?? muayeneAltinaIhlali(muayeneOnce, await muayeneAsimlari(db, emirId));
  if (ihlal !== null) throw cakisma(ihlal);
  return sonuc;
}

// Adım başına eksik (paralel adım 639, acikAdimSemasi.eksik ile aynı anlam): adıma giren eksi adımın tükettiği (adimTuketimi).
// Önceki adımı olmayan ya da bağımsız adımda null.
interface AdimGirisi { eksik: number | null; sinir: GirenSiniri }
async function adimGirisHaritasi(db: Db, emir: { id: number; adet: number }, hepsi: readonly IsEmriSatiri[], yalniz: readonly IsEmriSatiri[] = hepsi): Promise<Map<number, AdimGirisi>> {
  const sonuc = new Map<number, AdimGirisi>();
  if (yalniz.length === 0) return sonuc;
  const sayac = new Map((await s.adimSayaclariGetir(db, yalniz.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  const okuma = topluGirenOkumasi(db, hepsi);
  for (const i of yalniz) {
    if (i.bagimlilik === 'bagimsiz') { sonuc.set(i.id, { eksik: null, sinir: GIREN_BILINMIYOR }); continue; }
    const sayim = sayac.get(i.id);
    const giren = await adimaGiren(db, emir.id, hepsi, i, undefined, okuma);
    const ilk = giren === null ? await ilkAdimaGirenOku(db, emir, i) : null;
    sonuc.set(i.id, {
      eksik: adimEksigi(giren, adimTuketimi(sayim)),
      sinir: girenSiniri({ giren: giren ?? ilk?.giren ?? null, ilkAdim: giren === null, kesin: giren === null ? ilk?.kesin === true : onculleriBitti(hepsi, i) }, sayim),
    });
  }
  return sonuc;
}
const onculleriBitti = (hepsi: readonly IsEmriSatiri[], i: IsEmriSatiri): boolean =>
  (i.onculler === null ? [oncekiAdim(hepsi, i)] : adimOnculleri(hepsi, i).map((o) => o.adim)).every((o) => o === undefined || o.durum === 'tamam');

// 4988: adıma giren, adımın tükettiği ve parçayı en az veren öncül. Öncülü olmayan ya da bağımsız adımda null. Okunan adımlar birden çok emrin
// olabilir; sorgu sayısı adım sayısıyla artmaz.
export interface OncekiAdim { opNo: number; gelmedi: boolean }
export interface AdimAcigi { giren: number; tuketim: number; onceki: OncekiAdim }
export async function adimAciklari(db: Db, hepsi: readonly IsEmriSatiri[], yalniz: readonly IsEmriSatiri[]): Promise<Map<number, AdimAcigi>> {
  const sonuc = new Map<number, AdimAcigi>();
  const emirde = grupla(hepsi, (i) => i.uretimEmriId);
  const oncullu = yalniz.filter((i) => i.bagimlilik !== 'bagimsiz').map((i) => {
    const kendi = emirde.get(i.uretimEmriId) ?? [];
    return { i, kendi, onculler: i.onculler === null ? [oncekiAdim(kendi, i)].filter((o) => o !== undefined) : adimOnculleri(kendi, i).map((o) => o.adim) };
  }).filter((x) => x.onculler.length > 0);
  if (oncullu.length === 0) return sonuc;
  const okuma = topluGirenOkumasi(db, hepsi);
  const sayac = new Map((await s.adimSayaclariGetir(db, oncullu.flatMap((x) => [x.i.id, ...x.onculler.map((o) => o.id)]))).map((x) => [x.isEmriId, x]));
  const gkk = await okuma.gkkTipi();
  for (const { i, kendi, onculler } of oncullu) {
    const giren = await adimaGiren(db, i.uretimEmriId, kendi, i, undefined, okuma);
    if (giren === null) continue;
    const saglami = await onculSaglami(db, i.uretimEmriId, kendi, onculler, okuma);
    const verdigi = (o: IsEmriSatiri): number => onculdenGelen(saglami(o), o, i);
    const o = onculler.reduce((a, b) => (verdigi(b) <= verdigi(a) ? b : a));
    const gelmedi = fasonMu(o) || o.tur === 'ek' || gkkAdimiMi(o, gkk) || (sayac.get(o.id)?.kararBekliyor ?? 0) > 0;
    sonuc.set(i.id, { giren, tuketim: adimTuketimi(sayac.get(i.id)), onceki: { opNo: o.opNo, gelmedi } });
  }
  return sonuc;
}

// 5479: bu adımda sayılmamış ama sonraki adımın aldığı parça. Hesap adıma girenle aynıdır (adimaGiren): kola ayrılan bu adımdan çıkmıştır,
// kararla dönen yerine sayılır, çarpan çevrilir. Birleşen adımda yalnız bu öncüle bakılır. Bir parça bütün ardıllardan geçtiği için en büyüğü,
// adımdan ayrılmış partiler ayrı parça aldığı için toplamı alınır. Partinin planı değil saydığı ölçülür; fasona gönderilen alınmıştır.
// İlk parça ya da ölçüm kararı bekleyen parça bu adımda sayılmıştır, eksik değildir. saglam: bitişte yazılacak adet (verilmezse sayılan).
// zincir: bitmemiş sonraki adımın kendisi de eksikse daha sonraki adımın aldığı parça bu adımdan da geçmiştir; adımlar sırayla bittiği için
// sayılmamış iki adımın ilki, ikincisi sayılmadan bitirilir.
export interface SonrakineEksik { adet: number; opNo: number; sonrakinde: number; burada: number }
export async function sonrakineEksik(db: Db, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, saglam?: number, zincir = false): Promise<SonrakineEksik | null> {
  if (fasonMu(adim)) return null;
  const ardillar = hepsi.filter((i) => i.durum !== 'iptal' && i.id !== adim.id
    && (i.onculler === null ? oncekiParalelAdim(hepsi, i)?.id === adim.id : adimOnculleri(hepsi, i).some((o) => o.adim.id === adim.id)));
  if (ardillar.length === 0) return null;
  const [sayac] = await s.adimSayaclariGetir(db, [adim.id]);
  const burada = saglam ?? sayac?.saglam ?? 0;
  const okuma = topluGirenOkumasi(db, hepsi);
  const parcaKollari = await okuma.parcaKollari(adim.uretimEmriId);
  const sayilanlar = zincir ? new Set((await s.adimSayaclariGetir(db, hepsi.map((h) => h.id))).filter((x) => adimTuketimi(x) > 0).map((x) => x.isEmriId)) : null;
  let sonuc: SonrakineEksik | null = null;
  for (const i of ardillar) {
    const ilerisi = i.durum !== 'tamam' && hepsi.some((h) => h.sira > i.sira && h.durum !== 'iptal' && (fasonMu(h) || sayilanlar?.has(h.id) === true));
    const kendiEksigi = zincir && ilerisi ? await sonrakineEksik(db, hepsi, i, undefined, true) : null;
    const giren = await adimaGiren(db, adim.uretimEmriId, hepsi, i, (o) => (o.id === adim.id ? burada : Number.MAX_SAFE_INTEGER), okuma);
    if (giren === null) continue;
    const kendisi = await adimdaAlinan(db, i), partiler = await partilerinAldigi(db, adim.uretimEmriId, i), sonrakinde = kendisi + partiler.alinan;
    const adet = oncudeEklenecek(kendisi + (kendiEksigi?.adet ?? 0) + partiler.fark - giren, burada + kolunGetirdigi(parcaKollari, i, adim), adim, i) - (sayac?.kararBekliyor ?? 0);
    if (adet > (sonuc?.adet ?? 0)) sonuc = { adet, ...(kendiEksigi === null ? { opNo: i.opNo, sonrakinde } : { opNo: kendiEksigi.opNo, sonrakinde: kendiEksigi.sonrakinde }), burada };
  }
  return sonuc;
}
const adimdaAlinan = async (db: Db, i: IsEmriSatiri): Promise<number> => (fasonMu(i)
  ? fasonOzeti(await s.fasonHareketleriGetir(db, [i.id])).gonderilen : adimTuketimi((await s.adimSayaclariGetir(db, [i.id]))[0]));
// Adımdan ayrılmış partilerin gerçekte aldığı (alinan, partinin partileri dahil). Adıma giren partinin plan adedini düşer; fark, planla
// gerçekte alınanın arasıdır.
// Hatalı parçanın kolu gerçekten ayrılmış parçadır, planı ile aldığı aynıdır.
async function partilerinAldigi(db: Db, emirId: number, i: IsEmriSatiri): Promise<{ alinan: number; fark: number }> {
  const agac = await s.altPartilerGetir(db, [emirId]);
  const hatali = new Set((await ayrilanHataliKollar(db, [emirId])).map((k) => k.kolId));
  const partiler = grupla(dogrudanAltPartiler(agac, emirId).filter((p) => p.bolunmeSira === i.sira && !hatali.has(p.id)), (p) => p.id);
  let alinan = 0, fark = 0;
  for (const [id, satirlar] of partiler) {
    const adimlari = (await s.isEmirleriGetir(db, [id])).filter((a) => a.durum !== 'iptal');
    const ilk = adimlari.find((a) => a.opNo === i.opNo) ?? [...adimlari].sort((a, b) => a.sira - b.sira)[0];
    if (ilk === undefined) continue;
    const altlari = await partilerinAldigi(db, id, ilk);
    alinan += altlari.alinan;
    fark += altlari.fark;
    // Katılmış partinin kendi adedi katıldığı işin hesabındadır; burada yalnız partileri kalır.
    if (agac.find((a) => a.id === id)?.durum === 'iptal') continue;
    const kol = await adimKolAkislari(id, ilk, tekilGirenOkumasi(db), await s.parcaKollariGetir(db, [id]));
    const kendisi = await adimdaAlinan(db, ilk);
    alinan += kendisi;
    fark += kendisi + adediToplami(kol.ayrilan) - adediToplami(kol.getirilen) - dalBasiAdedi(satirlar.reduce((t, p) => t + p.adet, 0), i);
  }
  return { alinan, fark };
}

// 4695 D5: öncülü olmayan adıma giren, emre teslim alınan hammaddedir; onu stok bilir (kablolama bağlar, bağlı değilse bilinmez).
export type IlkGirenCozucusu = (db: Db, g: { uretimEmriId: number; bilesenler: readonly { malzemeId: number; miktar: string }[] }) => Promise<{ giren: number; ilkAlim: string } | null>;
let ilkGirenCozucusu: IlkGirenCozucusu | null = null;
export function ilkGirenCozucusuKaydet(c: IlkGirenCozucusu | null): void { ilkGirenCozucusu = c; }
async function ilkAdimaGirenOku(db: Db, emir: { id: number; adet: number }, i: IsEmriSatiri): Promise<{ giren: number; kesin: boolean } | null> {
  if (ilkGirenCozucusu === null || fasonMu(i)) return null;
  const bilesenler = (await s.bilesenleriGetir(db, [i.id])).map((b) => ({ malzemeId: b.malzemeNo, miktar: b.miktar }));
  const g = bilesenler.length === 0 ? null : await ilkGirenCozucusu(db, { uretimEmriId: emir.id, bilesenler });
  // Teslim alınmadan sayılmış adımda hammadde kayıt dışı girmiştir; teslim kaydı girenin tamamı değildir.
  if (g === null || await s.andanOnceSayimVarMi(db, i.id, g.ilkAlim)) return null;
  return { giren: g.giren, kesin: g.giren >= dalBasiAdedi(emir.adet, i) };
}

// Terminalin sayımdan önce okuduğu sınır; saymayı engellemez.
export async function adimGirenSiniri(db: Db, emirId: number, isEmriId: number): Promise<GirenSiniri> {
  const e = await s.ustEmirBul(db, emirId);
  const hepsi = e === null ? [] : await s.isEmirleriGetir(db, [emirId]);
  const i = hepsi.find((x) => x.id === isEmriId);
  if (e === null || i === undefined) throw bulunamadi(IS_EMRI_YOK);
  return (await adimGirisHaritasi(db, e, hepsi, [i])).get(i.id)?.sinir ?? GIREN_BILINMIYOR;
}

// Okutulan emrin sıradaki fason iş emri (kart #97): kilitlemeden okunur; gidişin kendisi `fasonGidis` ile aynı kurallarla denetlenir.
// Dallı emirde öncülleri bitmiş ilk fason adımıdır (1346). Kapalı, arşivdeki ya da taslak emirde ve sırada fason olmayan emirde null.
export async function siradakiFason(db: Db, emirId: number): Promise<SiradakiFasonCevabi['fason']> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  if (acikEmirIhlali(e.durum, e.arsiv) !== null || e.durum === 'taslak') return null;
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  // 4657: gidişi açık fason yoksa bitmemiş ilk fason adımı gelir; engel neden açılmadığını yazar (Okut > Sevk).
  const sira = siradakiFasonAdimi(hepsi) ?? [...hepsi].sort((a, b) => a.sira - b.sira).find((a) => fasonMu(a) && a.durum !== 'tamam') ?? null;
  if (sira === null) return null;
  const ozet = fasonOzeti(await s.fasonHareketleriGetir(db, [sira.id]));
  const firma = sira.fasonFirmaId === null ? undefined : (await firmaOzetleri(db, [sira.fasonFirmaId])).get(sira.fasonFirmaId);
  const acik = await fasonSirasinda(db, e.kontrolModeli, hepsi, sira);
  const gonderilebilir = (await adimaGiren(db, emirId, hepsi, sira)) ?? await emirdenGiren(db, e, hepsi, sira);
  const onculOplari = (sira.onculler == null ? [oncekiAdim(hepsi, sira)] : adimOnculleri(hepsi, sira).map((o) => o.adim)).flatMap((o) => (o === undefined ? [] : [o.opNo]));
  return {
    uretimEmriId: e.id, emirNo: e.emirNo, isEmriId: sira.id, opNo: sira.opNo, ad: sira.ad, firma: firma?.ad ?? null, ...(sira.fasonFirmasiz ? { firmaBekleniyor: true } : {}),
    gonderilen: ozet.gonderilen, donenSaglam: ozet.donenSaglam, donenHurda: ozet.donenHurda, gonderilebilir,
    engel: siradakiFasonEngeli({
      opNo: sira.opNo, firmaBekleniyor: sira.fasonFirmasiz, acik, gonderilen: ozet.gonderilen, gonderilebilir, onculOplari,
      siparis: sira.fasonFirmasiz ? (await fasonSiparisleri(db, [sira.id])).get(sira.id) : null,
    }),
  };
}

// 4560 (karar 17.12 madde 3): engelOnayi taşıyan elle gidiş (Üretim akışı fason satırı) gönderilebilir adedi Uyarıyla geç'te aşabilir.
// Alanı taşımayan gidiş (Fasona gönder penceresi), sevkiyat ve doğrudan sevk bu yolu almaz; aşımda bugünkü gibi durur.
// 4668 D1: firma verilirse (Üretim akışı fason satırı) firması seçilmemiş adımın firması gidişten önce aynı işlemde yazılır; gidiş reddedilirse
// uç işlemi geri döner, firma da yazılmamış olur.
export async function fasonGidis(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, adet: number, engelOnayi?: boolean,
  firma?: { firmaId: number; fasonIsaretle: boolean; ek: DefterEki },
): Promise<{ hareketId: number; tasinamayan: number | null; uyari?: string }> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.fason']);
  if (firma !== undefined) await gidisFirmasiniYaz(db, kullanici, emirId, isEmriId, firma);
  return fasonGidisiKaydet(db, kisiId, emirId, isEmriId, adet, null, undefined, engelOnayi === undefined ? undefined : { engelOnayi }, { depoTeslimAlir: islemVarMi(kullanici, 'stok.transfer') });
}

// Firma yazımı üretim yeri değişimidir (uretim-emirleri.duzenle); işaretsiz tedarikçinin işaretlenmesi müşteri-tedarikçi yazısıdır. İki yetki de
// yazıdan önce denetlenir. Adımın firması doluysa aynı firma geçer, farklısı reddedilir (eşzamanlı iki seçimde ikincisi kilitten sonra burada durur).
export async function gidisFirmasiniYaz(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: { firmaId: number; fasonIsaretle: boolean; ek: DefterEki },
): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.duzenle']);
  const e = await kilitliUstEmir(db, emirId, isEmriId);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const isEmri = await s.isEmriBul(db, isEmriId, true);
  if (isEmri === null || isEmri.uretimEmriId !== emirId) throw bulunamadi(IS_EMRI_YOK);
  if (!fasonMu(isEmri)) throw cakisma(FASON_DEGIL);
  if (!isEmri.fasonFirmasiz) {
    if (isEmri.fasonFirmaId === g.firmaId) return;
    throw cakisma(GIDIS_FIRMASI_DOLU);
  }
  await firmayiFasonaHazirla(db, kullanici, g.firmaId, g.fasonIsaretle, g.ek);
  const k = await kaynakCoz(db, { tur: 'fason', id: g.firmaId });
  if (!(await gidenFasonunFirmasiniYaz(db, kisiId, isEmri, g.firmaId))) {
    const eski: s.UretimYeriYazisi = {
      makineId: null, kisiId: null, fasonFirmaId: null, istasyonId: null, ayarSuresiDk: null, birimSureDk: null, terminGun: isEmri.terminGun,
    };
    if ((await s.uretimYeriYaz(db, isEmri.id, { ...k, ayarSuresiDk: null, birimSureDk: null, terminGun: isEmri.terminGun })) === null) throw cakisma(URETIM_YERI_BASLAMIS);
    await s.uretimYeriDegisimiEkle(db, isEmri.id, eski, { fasonFirmaId: k.fasonFirmaId, terminGun: isEmri.terminGun }, kisiId, await s.anAl(db), true);
  }
  await s.emirSurumunuArtir(db, emirId);
  await isEmirleriDegistiBildir(db, { uretimEmriId: emirId, kisiId });
}

// Seçilen firma etkin olmalı; fason işaretli değilse açık onayla ve müşteri-tedarikçi yetkisiyle işaretlenir (yazıdan önce denetlenir).
async function firmayiFasonaHazirla(db: Db, kullanici: Kullanici, firmaId: number, isaretle: boolean, ek: DefterEki): Promise<void> {
  const f = (await firmaOzetleri(db, [firmaId])).get(firmaId);
  if (f === undefined || !f.aktif) throw dogrulama(FASON_FIRMA_YOK, 'firmaId');
  if (f.fason) return;
  if (!isaretle) throw cakisma(GIDIS_FIRMASI_ISARETSIZ);
  if (!islemVarMi(kullanici, 'musteri-tedarikci.yaz')) throw yetkiYok(GIDIS_FIRMASI_ISARET_YETKISI);
  await firmayiFasonIsaretle(db, kullanici.id, firmaId, ek);
}

// 4669 (karar a 21.12): adımın bir kısmı fasona. Tek işlemde bu adımdan kol ayrılır (bugünkü bölme kuralı, kol sonraki adımda ana emre
// katılır) ve kolun bu adımı firmaya alınır; biri reddedilirse hiçbiri kalmaz. Yetki: bölme ve fason birlikte ya da plan canlıya alma.
// Kilit sırası: üst emir, kol, kolun iş emri, üretim yeri, firma işareti (4668 gidiş firmasıyla aynı).
export async function kismiFason(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number,
  g: { adet: number; firmaId: number; terminGun?: number | null | undefined; fasonIsaretle?: boolean | undefined; surum: number },
  ek: DefterEki = () => undefined,
): Promise<{ altEmirId: number }> {
  const plan = islemVarMi(kullanici, 'plan.canliya-al');
  if (!plan && !(islemVarMi(kullanici, 'uretim-emirleri.bol-birlestir') && islemVarMi(kullanici, 'uretim-emirleri.fason'))) throw yetkiYok(KISMI_FASON_YETKISI);
  const kisiId = kullanici.id;
  await cokKatmanliDegil(db, emirId, COK_KATMANLI_DEGISMEZ);
  const e = await kilitliUstEmir(db, emirId);
  surumDenetle(e, g.surum);
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  const kendi = await s.isEmirleriGetir(db, [emirId]);
  const adim = kendi.find((i) => i.id === isEmriId);
  if (adim === undefined) throw bulunamadi(IS_EMRI_YOK);
  if (fasonMu(adim)) throw cakisma(KISMI_FASON_ZATEN);
  if (adim.kontrolDisi) throw cakisma(URETIM_YERI_DIS_KONTROL);
  if (adim.muayene !== null) throw cakisma(URETIM_YERI_MUAYENE);
  const sonraki = kismiFasonBirlesmesi(kendi, adim);
  if (sonraki === undefined) throw cakisma(KISMI_FASON_SON_ADIM);
  const altEmirId = await kilitliEmriBol(db, kisiId, e, { adimSira: adim.sira, adet: g.adet, birlesmeOpNo: sonraki.opNo });
  const kolAdimi = (await s.isEmirleriGetir(db, [altEmirId])).find((i) => i.opNo === adim.opNo);
  if (kolAdimi === undefined) throw bulunamadi(IS_EMRI_YOK);
  await firmayiFasonaHazirla(db, kullanici, g.firmaId, g.fasonIsaretle === true, ek);
  const k = await kaynakCoz(db, { tur: 'fason', id: g.firmaId });
  const eski: s.UretimYeriYazisi = {
    makineId: kolAdimi.makineId, kisiId: kolAdimi.kisiId, fasonFirmaId: null, istasyonId: kolAdimi.istasyonId,
    ayarSuresiDk: kolAdimi.ayarSuresiDk, birimSureDk: kolAdimi.birimSureDk, terminGun: kolAdimi.terminGun,
  };
  const terminGun = g.terminGun === undefined ? kolAdimi.terminGun : g.terminGun;
  if ((await s.uretimYeriYaz(db, kolAdimi.id, { ...k, ayarSuresiDk: null, birimSureDk: null, terminGun })) === null) throw cakisma(URETIM_YERI_BASLAMIS);
  await s.uretimYeriDegisimiEkle(db, kolAdimi.id, eski, { fasonFirmaId: k.fasonFirmaId, terminGun }, kisiId, await s.anAl(db), kolAdimi.fasonFirmasiz);
  await s.emirSurumunuArtir(db, altEmirId);
  await siradakiIstasyonuYaz(db, altEmirId);
  await isEmirleriDegistiBildir(db, { uretimEmriId: altEmirId, kisiId });
  return { altEmirId };
}

// Sevkiyat Tüm işler (960): depo çıkışı fason gidişini bu yoldan yazar; yetki çağıranın ucunda, kurallar elle gidişle aynı.
// Olay sevk kalemini taşır: sevkiyat yeni kalem açmaz, var olan kaleme hareketi yazar.
export const fasonGidisYaz = (db: Db, kisiId: number, g: { uretimEmriId: number; isEmriId: number; adet: number; sevkKalemiId: number; depoTeslimAlir: boolean }): Promise<{ hareketId: number; tasinamayan: number | null; uyari?: string }> =>
  fasonGidisiKaydet(db, kisiId, g.uretimEmriId, g.isEmriId, g.adet, g.sevkKalemiId, undefined, undefined, { depoTeslimAlir: g.depoTeslimAlir });

// 4298 (D4 f): doğrudan sevkin hedefi: 'rota' emirde bu fasonun TMI girişini alan sonraki fason (arada GKK yok), firması seçili; yoksa null.
// Okuma yoludur, kilitlemez; gidişin kendisi bugünkü kurallarla denetlenir.
export async function dogrudanSevkHedefi(db: Db, emirId: number, isEmriId: number): Promise<{ isEmriId: number; firmaId: number } | null> {
  const model = await s.kontrolModeliGetir(db, emirId);
  if (!rotaKontrollu(model)) return null;
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const gkk = await gkkTipiId(db);
  // 4477: GKK'ya dönen fasonun parçası karar bekler; doğrudan sonraki firmaya gitmez.
  const fason = hepsi.find((a) => a.id === isEmriId);
  if (fason !== undefined && karantinaGkkFasonu(model, hepsi, fason)) return null;
  const h = hepsi.find((a) => girisliFasonOnculu(hepsi, a, (x) => gkkAdimiMi(x, gkk))?.id === isEmriId);
  return h === undefined || h.fasonFirmaId === null ? null : { isEmriId: h.id, firmaId: h.fasonFirmaId };
}

// 4298 (D4 f): doğrudan sevkin çıkış yarısı: stok, aynı işlemde yazdığı girişin konumundan sonraki firmaya gönderir. Yetkiyi çağıran (mal kabul)
// denetler; kurallar elle gidişle aynıdır.
export const fasonGidisiDogrudan = (db: Db, kisiId: number, g: { uretimEmriId: number; isEmriId: number; adet: number; kaynakKonumId: number }) =>
  fasonGidisiKaydet(db, kisiId, g.uretimEmriId, g.isEmriId, g.adet, null, { kaynakKonumId: g.kaynakKonumId });

// Bölmede ana işte kalan, dönmemiş parça: gidenler ve başladıkları ürünün henüz gitmemiş parçaları. Hiç gitmemişse ve fason olmayan adımda 0. GKK'daki kayıp okunmaz: GKK sayılmışsa iş zaten bölünmez.
async function gideninKalani(db: Db, isEmri: IsEmriSatiri): Promise<number> {
  if (!fasonMu(isEmri)) return 0;
  const o = fasonOzeti(await s.fasonHareketleriGetir(db, [isEmri.id]));
  const carpan = isEmri.adetCarpani ?? 1;
  return o.gonderilen <= 0 ? 0 : Math.max(Math.ceil(o.gonderilen / carpan - 1e-9) * carpan - o.donenSaglam - o.donenHurda, 0);
}

export async function fasonGidisiKaydet(
  db: Db, kisiId: number, emirId: number, isEmriId: number, adet: number, sevkKalemiId: number | null, dogrudanSevk?: FasonHareketiOlayi['dogrudanSevk'],
  elle?: { engelOnayi: boolean }, ek: { an?: string; geriyeDonuk?: boolean; firmasiz?: boolean; depoTeslimAlir?: boolean } = {},
): Promise<{ hareketId: number; tasinamayan: number | null; uyari?: string }> {
  await s.ustleriPaylas(db, emirId);
  const { e, isEmri, hepsi, durum: okunan, oncekiIsEmriId } = await fasonBaglami(db, emirId, isEmriId);
  await kararBeklerkenDenetle(db, emirId, isEmriId, 'gonder', adet);
  // Firmayı kişi açıkça boş geçti (yalnız üretim girişi tablosu); öteki yollar firmayı bekler.
  const durum = ek.firmasiz === true ? { ...okunan, firmaBekleniyor: false } : okunan;
  const kipler = elle === undefined ? null : await elleEngelKipleri(db);
  // 4668 D2: Üretim akışında (elle yol) önceki adım başlamadan gidiş de elle engeldir; ayar Uyarıyla geç'se sıra geçilmiş sayılır ve gidiş
  // gönderilebilir sınırıyla yeniden denetlenir (önceki adımın sağlamı 0'dır: giden parça 4560 aşımı olarak da onay ister).
  const sira = fasonGidisIhlali(durum, adet) === FASON_SIRASI_DEGIL && kipler?.get('fason-sira') === 'uyar';
  const ihlal = fasonGidisIhlali(sira ? { ...durum, siradaki: true } : durum, adet);
  // 4560: gönderilebilir aşımı elle engeldir; ayar Durdur'sa ya da yol elle değilse bugünkü ret sürer. Onaysız istek tek 409 ile
  // engelleri döner (elle girişle aynı biçim), hiçbir şey yazılmaz.
  const asim = ihlal === FASON_GIDIS_ASIMI && kipler?.get('fason-gidis-asimi') === 'uyar' ? fasonGidisAsimi(durum, adet) : 0;
  const asimMetni = asim > 0 ? fasonGidisAsimMetni(durum, adet) : '';
  // 4668 D3: firma bekleyen adımda ileti nedeni söyler (siparişin kayıtsız tedarikçisi); Üretim akışı satırdan seçtirir.
  if (ihlal === FASON_FIRMA_BEKLENIYOR) throw cakisma(firmaBekleniyorMetni((await fasonSiparisleri(db, [isEmriId])).get(isEmriId), elle === undefined ? 'diger' : 'satir'));
  if (ihlal !== null && asim === 0) throw cakisma(ihlal);
  const engeller = [
    ...(sira ? [{ kod: 'fason-sira' as const, metin: FASON_SIRA_ENGELI }] : []),
    ...(asim > 0 ? [{ kod: 'fason-gidis-asimi' as const, metin: asimMetni }] : []),
  ];
  if (engeller.length > 0 && elle?.engelOnayi !== true) throw cakisma(elleEngelOnayiMetni(engeller.length), { elleEngelleri: engeller });
  // 1208: GKK'sız açılmış emir ilk gidişte otomatik GKK'sını alır (adım bitmemiş, arkası başlamamış).
  await otomatikGkkKoy(db, kisiId, emirId, isEmri.fasonFirmasiz ? isEmriId : null);
  if (isEmri.durum === 'bekliyor') {
    // 4943: ilk gidiş adımı başlatır. Başlamış fason adımın sonraki gidişi ve dönüşü serbesttir.
    await kararBeklemesiniDenetle(db, emirId, ek.an ?? null);
    await kolAdimiBaslarMi(db, e, isEmri, kisiId);
  }
  const an = ek.an ?? await s.anAl(db);
  // İlk gidiş fason iş emrini başlatır.
  if (isEmri.durum === 'bekliyor') {
    await s.isEmriBaslat(db, isEmriId, an);
    await s.emirSurumunuArtir(db, emirId);
  }
  const hareketId = await s.fasonHareketiEkle(db, { isEmriId, yon: 'gidis', adet, hurdaAdet: null, kisiId, an });
  const statuFasonu = rotaKontrollu(e.kontrolModeli) ? disKontrolunFasonu(hepsi, isEmri) : undefined;
  const olay: FasonHareketiOlayi = {
    hareketId, oncekiIsEmriId, kisiId, sevkKalemiId, ...(dogrudanSevk === undefined ? {} : { dogrudanSevk }), ...(statuFasonu === undefined ? {} : { statuOpNo: statuFasonu.opNo }),
    ...(asim > 0 ? { asimEksi: asim } : {}), ...(ek.geriyeDonuk === true ? { geriyeDonuk: true } : {}),
    ...(ek.depoTeslimAlir === undefined ? {} : { depoTeslimAlir: ek.depoTeslimAlir }),
  };
  await fasonHareketiBildir(db, olay);
  // 5057: dalların parçası bilinmiyorsa birleştirmenin gidişi stoksuz kalır. Yazılsaydı ne dönebilir ne ekrandan geri alınabilirdi; bu
  // yüzden 4000'deki gibi uyarıyla geçilmez.
  if ((isEmri.onculler?.length ?? 0) > 1 && (olay.tasinamayan ?? 0) > 0) throw cakisma(FASON_BIRLESTIRME_TASINMAZ);
  for (const g of engeller) {
    await s.kuralGecisiEkle(db, { uretimEmriId: emirId, isEmriId, kisiId, kural: g.kod, kip: 'elle', eylem: 'sayim', gerekce: null, ayrinti: g.metin.slice(0, 1000), makineIdleri: [] });
  }
  return { hareketId, tasinamayan: olay.tasinamayan ?? null, ...(olay.uyari === undefined ? {} : { uyari: olay.uyari }) };
}

// 3708: kaynağında muayene (sonraki adım fason) ve kontrolsüz geçişte fason adımı, parçanın firmadan doğrudan sonraki firmaya gittiğini bildiren
// aktarım kaydıyla kapanır: ilk firmanın bildirdiği sağlam ve hurda adet, hedef firma. Stok hareketi yoktur; ikinci fasonun gönderilebilir adedi
// bu kaydın sağlam adedidir (adım dönüş gibi kapanır, çıkan sağlam adet sonraki adıma girer). Yetkiyi çağıran modül (bugünkü fason dönüşü yazan) denetler.
export async function fasonAktarimiKaydet(
  db: Db, kisiId: number, emirId: number, isEmriId: number, g: { saglamAdet: number; hurdaAdet: number; hedefFirmaId: number },
): Promise<{ aktarimId: number }> {
  const { isEmri, durum, sonraki, yol } = await fasonBaglami(db, emirId, isEmriId, true);
  const ihlal = aktarimIhlali(durum, yol, g.saglamAdet, g.hurdaAdet, g.hedefFirmaId);
  if (ihlal !== null) throw cakisma(ihlal);
  if (sonraki?.fasonFirmaId != null && sonraki.fasonFirmaId !== g.hedefFirmaId) throw cakisma(AKTARIM_HEDEFI_SONRAKI_FIRMA_DEGIL);
  const aktarimId = await s.fasonAktarimiEkle(db, isEmriId, g.hedefFirmaId, g.saglamAdet, g.hurdaAdet, kisiId);
  await fasonKarnesiniYaz(db, isEmri);
  return { aktarimId };
}

// 3708: mal kabul, dönüşün hangi yoldan gireceğini (GKK karantinası, yalnız adet ve hasar ya da aktarım) rotadaki seçimden okur.
export async function fasonYoluOku(db: Db, emirId: number, isEmriId: number): Promise<FasonYolu & { sonrakiFirmaId: number | null }> {
  // Okuma yoludur (mal kabul fason kutusu): emri kilitlemez.
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const isEmri = hepsi.find((i) => i.id === isEmriId);
  if (isEmri === undefined) throw bulunamadi(IS_EMRI_YOK);
  const sonraki = hepsi.filter((i) => i.sira > isEmri.sira && i.tur === 'rota').sort((a, b) => a.sira - b.sira)[0];
  const model = (await s.kontrolModeliGetir(db, emirId)) ?? 'eski';
  return { ...(await emrinFasonYolu(db, model, hepsi, isEmri, sonraki)), sonrakiFirmaId: sonraki?.fasonFirmaId ?? null };
}

// 3708: kaynağında muayene adımı bitince karar fason adımını kapatır. Sonraki adım da fasonsa aktarım kaydı yazılır: sağlam, muayenenin sağlam
// adedi; hurda, fasona gönderilenden hesabı kapanmayan ve sağlam sayılmayan adet (red). Sonraki adım fason değilse dönüş mal kabulden girer
// (yalnız adet ve hasar), burada yazılacak kayıt yoktur. Sonraki firma seçilmediyse kayıt yazılmaz; aktarım elle girilir.
export async function muayeneKarariniYaz(db: Db, kisiId: number, emirId: number, muayeneAdimi: IsEmriSatiri, saglamAdet: number, redAdet?: number): Promise<void> {
  if (!otomatikMuayeneMi(muayeneAdimi)) return;
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const fason = hepsi.filter((i) => i.sira < muayeneAdimi.sira && fasonMu(i)).sort((a, b) => b.sira - a.sira)[0];
  if (fason === undefined || fason.kontrolTuru !== 'kaynakta') return;
  const { durum, sonraki, yol } = await fasonBaglami(db, emirId, fason.id, true);
  if (yol.kapanis !== 'aktarim' || sonraki?.fasonFirmaId == null) return;
  const kalan = durum.gonderilen - durum.donenSaglam - durum.donenHurda - (durum.firmadaHatali ?? 0);
  const saglam = Math.min(saglamAdet, kalan);
  // Hurda, muayenenin kendi saydığı red ve hurdadır; henüz sayılmamış (dönmemiş ya da muayeneye gelmemiş) parça hurda yazılmaz.
  // 3809: Kalite Merkezi'nin onayı redi kendisi verir (istasyonsuz adımda sayım satırı yoktur).
  const sayac = redAdet === undefined ? (await s.adimSayaclariGetir(db, [muayeneAdimi.id]))[0] : { hurda: 0, red: redAdet };
  const hurda = Math.min((sayac?.hurda ?? 0) + (sayac?.red ?? 0), kalan - saglam);
  if (saglam + hurda <= 0) return;
  await fasonAktarimiKaydet(db, kisiId, emirId, fason.id, { saglamAdet: saglam, hurdaAdet: hurda, hedefFirmaId: sonraki.fasonFirmaId });
}

// 3708: kaynağında muayene adımının belgeleri dosya modülünün bağındadır (kayıt "muayene:<iş emri>", belge türü = zorunlu belgenin adı). Zorunlu adlar
// adımın operasyon tipinin ayarından gelir; eksik belgeyle adım onaylanmaz (bitirilmez).
export const belgeTutamagi = dosyaTutamagi('uretim-emirleri');
export const BELGE_SINIRI = { turler: ['jpeg', 'png', 'webp', 'pdf'] as const, azamiBayt: 20 * 1024 * 1024 };
const belgeKaydi = (isEmriId: number): string => `muayene:${String(isEmriId)}`;
const MUAYENE_ADIMI_DEGIL = 'Belge yalnız kaynağında muayene adımına bağlanır.';
const MUAYENE_BITTI_BELGE_KALMAZ = 'Muayene bitti; onaylı muayenenin belgesi kaldırılamaz.';

async function muayeneBelgeleriOku(db: Db, emirId: number, isEmriId: number): Promise<MuayeneBelgeleriCevabi> {
  const adim = (await s.isEmirleriGetir(db, [emirId])).find((i) => i.id === isEmriId);
  if (adim === undefined) throw bulunamadi(IS_EMRI_YOK);
  if (!(await muayeneAdimiOku(db, adim))) throw cakisma(MUAYENE_ADIMI_DEGIL);
  const tip = (await operasyonTipleri(db, { pasiflerDahil: true })).find((t) => t.id === adim.operasyonTipiId);
  const zorunlu = tip?.zorunluBelgeler ?? [];
  const belgeler = await belgeTutamagi.bagliDosyalar(db, belgeKaydi(isEmriId));
  const yuklenen = belgeler.flatMap((b) => (b.belgeTuru === null ? [] : [b.belgeTuru]));
  return { zorunlu, eksik: zorunlu.filter((z) => !yuklenen.includes(z)), belgeler };
}

// Bitirme kapısı: muayene adımı olmayan ya da zorunlu belgesi tanımsız adımda bir şey yapmaz.
// 4271: alışma kipinde belge eksik onay geçer, iz kalır; belge sonradan bağlanır.
export async function muayeneBelgeKapisi(db: Db, adim: IsEmriSatiri, iz: { kisiId: number; eylem: 'onay' | 'bitir' }): Promise<void> {
  if (!(await muayeneAdimiOku(db, adim))) return;
  const { zorunlu, eksik } = await muayeneBelgeleriOku(db, adim.uretimEmriId, adim.id);
  const ihlal = muayeneOnayIhlali(zorunlu, zorunlu.filter((z) => !eksik.includes(z)));
  if (ihlal === null) return;
  const metin = `${ihlal} Eksik: ${eksik.join(', ')}.`;
  await kuralEtkisiyleGec(db, 'muayene-belgesi', metin, cakisma(metin), { uretimEmriId: adim.uretimEmriId, isEmriId: adim.id, kisiId: iz.kisiId, eylem: iz.eylem });
}

export const muayeneBelgeleri = (db: Db, emirId: number, isEmriId: number): Promise<MuayeneBelgeleriCevabi> => muayeneBelgeleriOku(db, emirId, isEmriId);

export async function muayeneBelgeBagla(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: MuayeneBelgeBaglaGovdesi, denetimEki: (s: readonly DenetimSecimi[]) => void,
): Promise<MuayeneBelgeleriCevabi> {
  const { zorunlu } = await muayeneBelgeleriOku(db, emirId, isEmriId);
  if (zorunlu.length > 0 && !zorunlu.includes(g.belgeTuru)) throw dogrulama(`Belge türü zorunlu belgelerden biri olmalı: ${zorunlu.join(', ')}.`, 'belgeTuru');
  const d = await belgeTutamagi.dosyaBagla(db, kullanici, { ozet: g.ozet, kayit: belgeKaydi(isEmriId), ad: g.dosyaAdi, belgeTuru: g.belgeTuru }, BELGE_SINIRI);
  denetimEki([denetimSatiri('bagla', d)]);
  return muayeneBelgeleriOku(db, emirId, isEmriId);
}

export async function muayeneBelgeKaldir(
  db: Db, emirId: number, isEmriId: number, ozet: string, denetimEki: (s: readonly DenetimSecimi[]) => void,
): Promise<MuayeneBelgeleriCevabi> {
  await muayeneBelgeleriOku(db, emirId, isEmriId);
  // Biten muayenenin belgesi onayın kanıtıdır: kaldırılırsa kapı geriye dönük boşalır.
  const adim = (await s.isEmirleriGetir(db, [emirId])).find((i) => i.id === isEmriId);
  if (adim?.durum === 'tamam') throw cakisma(MUAYENE_BITTI_BELGE_KALMAZ);
  const kalkan = await belgeTutamagi.bagKaldir(db, belgeKaydi(isEmriId), ozet);
  if (kalkan.length === 0) throw bulunamadi('Belge bulunamadı.');
  denetimEki(kalkan.map((d) => denetimSatiri('kaldir', d)));
  return muayeneBelgeleriOku(db, emirId, isEmriId);
}

export async function muayeneBelgeDosyasi(db: Db, emirId: number, isEmriId: number, ozet: string) {
  await muayeneBelgeleriOku(db, emirId, isEmriId);
  const akis = await belgeTutamagi.dosyaAkisi(db, belgeKaydi(isEmriId), ozet);
  if (akis === null) throw bulunamadi('Belge bulunamadı.');
  return akis;
}

// 4827: işin firmadaki açık adedi (gönderilen eksi hesabı kapanan); stok, girilen dönüşü bununla karşılaştırır. Adımın durumu dönüşe
// kapalıysa null: reddi ve metnini `fasonDonusuKaydet` verir.
export async function fasonDonusAcigi(db: Db, emirId: number, isEmriId: number): Promise<number | null> {
  const { durum } = await fasonBaglami(db, emirId, isEmriId, true);
  return fasonDonusIhlali(durum, 0, 0) === null ? fasonAcigi(durum) : null;
}

// Fason dönüşü mal kabulden girer (kullanıcı kararı 15.10, B): stok, mal kabul yetkisiyle dönüş kaydını bu yoldan yazar; adet sınırı
// burada denetlenir, hurda stok dinleyicisiyle firmadan düşer.
// 5526: tanımlı muayenede saglamAdet dönenin tamamıdır, içindeki ret ayrı yazılır (verilmezse kabul edilenden artanı); kabul edilmeyen parça
// sağlam dönemez. ret: dönüşe yazılan ret adedi; ret ayrılmayan işte null.
export async function fasonDonusuKaydet(
  db: Db, kisiId: number, emirId: number, isEmriId: number, saglamAdet: number, hurdaAdet: number, an?: string, retAdet?: number,
): Promise<{ hareketId: number; ret: number | null }> {
  const { isEmri, durum, oncekiIsEmriId, yol } = await fasonBaglami(db, emirId, isEmriId, true);
  // 3708: sonraki adımı fason olan kaynağında muayene ve kontrolsüz seçimde parça TMI'ye dönmez; adım aktarımla kapanır.
  const yolIhlali = donusYoluIhlali(yol);
  if (yolIhlali !== null) throw cakisma(yolIhlali);
  // 4298: rotadaki dış muayene adımı da aynı kapıdır (eski kontrol türünden bağımsız; adım tek öncülü bu fason olandır).
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const dis = disKontrolArdili(hepsi, isEmri);
  const disMuayene = dis !== undefined && (await muayeneAdimiOku(db, dis)) ? dis : undefined;
  let ret: number | null = null;
  if (disMuayene !== undefined && disMuayene.muayene !== null) {
    const d = donusunReti(await firmaMuayeneHesabi(db, disMuayene, isEmri.id), saglamAdet, retAdet);
    if ('ihlal' in d) throw cakisma(d.ihlal);
    ret = d.ret;
  } else if (retAdet !== undefined && retAdet > 0) throw cakisma(RET_AYRILMAZ);
  else if (isEmri.kontrolTuru === 'kaynakta' || disMuayene !== undefined) {
    const muayene = disMuayene ?? hepsi.filter((i) => i.sira > isEmri.sira && otomatikMuayeneMi(i)).sort((a, b) => a.sira - b.sira)[0];
    const kapi = muayeneDonusIhlali(muayene === undefined ? null : { durum: muayene.durum, saglamAdet: muayene.saglamAdet }, durum.donenSaglam, saglamAdet);
    if (kapi !== null) throw cakisma(kapi);
  }
  const ihlal = fasonDonusIhlali(durum, saglamAdet, hurdaAdet);
  if (ihlal !== null) throw cakisma(ihlal);
  const hareketId = await s.fasonHareketiEkle(db, { isEmriId, yon: 'donus', adet: saglamAdet, hurdaAdet, kisiId, an: an ?? await s.anAl(db), retAdet: ret });
  await fasonHareketiBildir(db, { hareketId, oncekiIsEmriId, kisiId, sevkKalemiId: null, ...(ret === null ? {} : { donecekSaglam: saglamAdet - ret }) });
  await fasonKarnesiniYaz(db, isEmri);
  return { hareketId, ret };
}

// Kart 1474: fason dönüşü tedarikçi karnesine aynı işlemde olay olarak gider (iş emri başına tek; her dönüşte yenilenir).
export async function fasonKarnesiniYaz(db: Db, isEmri: { id: number; fasonFirmaId: number | null; terminGun: number | null }): Promise<void> {
  const olay = fasonKarneOlayi(isEmri, await s.fasonHareketleriGetir(db, [isEmri.id]), (z) => tesisGunu(Date.parse(z)));
  if (olay === null) return;
  await karneOlayiYaz(db, { kaynak: 'uretim-emirleri', anahtar: `is-emri:${isEmri.id}`, firmaId: olay.firmaId, zaman: olay.zaman, tur: 'teslim',
    termin: olay.termin, teslimGunu: tesisGunu(Date.parse(olay.zaman)), tam: olay.tam });
}

// Gönderilenin hepsi dönünce fason iş emri tamamlanır; sağlam adedi dönen sağlamdır. Son iş emriyse emir biter.
export async function fasonTamamla(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.fason']);
  await ustuOnceKilitle(db, emirId);
  const { e, isEmri, durum } = await fasonBaglami(db, emirId, isEmriId);
  const ihlal = fasonTamamIhlali(durum);
  if (ihlal !== null) throw cakisma(ihlal);
  // 4477: GKK'ya dönen fasonun sağlamı kararın kabulüdür; GKK'sız dönüşte red parça geldiyse kabul onu düşer (4825). Karar
  // bekleyen varsa Kalite Merkezi tamamlamayı reddeder (aynı işlem geri alınır).
  const karantina = karantinaGkkFasonu(e.kontrolModeli, await s.isEmirleriGetir(db, [emirId]), isEmri);
  await birlesmeAdimiBiterMi(db, emirId, isEmri, kisiId);
  await fasonAdiminiBitir(db, kisiId, e, isEmri, isEmri.gkkKabulAdet ?? (karantina ? 0 : durum.donenSaglam));
}

// 4477: fason adımı GKK'ya mı dönüyor ('karantina' emir, dış kontrol ardılı yok, dönüşte kontrol GKK). Okuma yoludur.
export async function karantinaGkkAdimiMi(db: Db, isEmriId: number): Promise<boolean> {
  const is = await s.isEmriBul(db, isEmriId);
  if (is === null) return false;
  const hepsi = await s.isEmirleriGetir(db, [is.uretimEmriId]);
  return karantinaGkkFasonu(await s.kontrolModeliGetir(db, is.uretimEmriId), hepsi, hepsi.find((i) => i.id === isEmriId) ?? is);
}

// Fason adımı biter: sıradaki adıma geçilir, kolsa üstüne katılır, son adımsa emir biter; ardından fason tamamlandı olayı.
async function fasonAdiminiBitir(db: Db, kisiId: number, e: UstEmirSatiri, isEmri: IsEmriSatiri, saglam: number): Promise<void> {
  const emirId = e.id;
  const an = await s.anAl(db);
  await s.isEmriBitir(db, isEmri.id, saglam, an);
  // 4514 b: ardılın gireni fasonun dönen sağlamından kapanış sağlamına geçer; sınırlı ardıl uzlaşır (uyarısı ardılın sayımında görünür).
  await stokUzlastir(db, { uretimEmriId: emirId, kisiId, istasyonId: null }, isEmri.sira);
  await parcasizKoluKes(db, emirId, isEmri.id);
  if (siradakiIsEmri(await s.isEmirleriGetir(db, [emirId])) !== null) await siradakiIstasyonuYaz(db, emirId);
  else if (!(await kolSonuysaKatil(db, e, kisiId))) {
    await s.fasonlaBitir(db, emirId, saglam, an);
    await emirBittiBildir(db, { uretimEmriId: emirId, saglamAdet: saglam, kisiId });
    await ustKaydiKapat(db, emirId);
  }
  await fasonTamamlandiBildir(db, { isEmriId: isEmri.id, uretimEmriId: emirId, kisiId });
}

// 4477: 'karantina' emirde fason GKK kararı (Kalite Merkezi, stok yazdıktan sonra aynı işlemde): kabul toplamı fason satırına mutlak yazılır
// (stok defterinden; yeniden hesap). Bütün gönderilen döndüyse ve karar bekleyen kalmadıysa fason adımı kabulle biter (bir kez). Bitmiş adımda
// kabulü düşüren yazım reddedilir. GKK'ya dönmeyen fasonda false (çağıran eski yolu yürütür).
export async function karantinaGkkKarariniIsle(
  db: Db, kisiId: number, fasonIsEmriId: number, g: { saglamToplam: number; bekleyen: number },
): Promise<{ islendi: boolean; kapandi: boolean; acikKaldi: string | null }> {
  const ilk = await s.isEmriBul(db, fasonIsEmriId);
  if (ilk === null) throw bulunamadi(IS_EMRI_YOK);
  await ustuOnceKilitle(db, ilk.uretimEmriId);
  const e = await s.ustEmirBul(db, ilk.uretimEmriId, true);
  if (e === null) throw bulunamadi(EMIR_YOK);
  await s.isEmriKilitle(db, fasonIsEmriId, e.id);
  const hepsi = await s.isEmirleriGetir(db, [e.id]);
  const fason = hepsi.find((i) => i.id === fasonIsEmriId);
  if (fason === undefined || !karantinaGkkFasonu(e.kontrolModeli, hepsi, fason)) return { islendi: false, kapandi: false, acikKaldi: null };
  const ozet = fasonOzeti(await s.fasonHareketleriGetir(db, [fasonIsEmriId]));
  if (g.saglamToplam > ozet.donenSaglam) throw cakisma(fasonGkkKabulAsimi(g.saglamToplam, ozet.donenSaglam));
  if (fason.durum === 'tamam') {
    if (g.saglamToplam < (fason.gkkKabulAdet ?? 0)) throw cakisma(FASON_KARARLA_BITTI);
    if (g.saglamToplam !== fason.gkkKabulAdet) await s.gkkKabulAdediYaz(db, fasonIsEmriId, g.saglamToplam);
    return { islendi: true, kapandi: false, acikKaldi: null };
  }
  await s.gkkKabulAdediYaz(db, fasonIsEmriId, g.saglamToplam);
  const { durum } = await fasonBaglami(db, e.id, fasonIsEmriId, true);
  if (g.bekleyen > 0 || fasonTamamIhlali(durum) !== null) return { islendi: true, kapandi: false, acikKaldi: null };
  // 5389: katılacak parça beklenirken karar yine yazılır, yalnız adım açık kalır.
  if ((await birlesmeyiKaydir(db, e.id, fason, kisiId)) !== null) return { islendi: true, kapandi: false, acikKaldi: KATILACAK_BEKLENIYOR };
  await fasonAdiminiBitir(db, kisiId, e, { ...fason, gkkKabulAdet: g.saglamToplam }, g.saglamToplam);
  return { islendi: true, kapandi: true, acikKaldi: null };
}

/* ---------------- parti bölme ve birleştirme (kart #262, kullanıcı kararları A ve PB-K1..K6) ---------------- */

interface DogrudanAltParti { id: number; bolunmeSira: number; adet: number; birlesmeOpNo: number | null; parcaKolu: boolean; opNolari: readonly number[] }

// Emrin doğrudan alt partileri, adetleri kendi alt partileriyle birlikte: bölündükleri sıradan önceki adımları bu emir onlar için de
// yapmıştır. İptal (birleşmiş ya da iptal edilmiş) partinin kendi adedi sayılmaz (birleşenin adedi hedefindedir), partileri sayılır.
// Katılacak kolun partilere dağıtılmış adedi bu emre gelmez: kol iki satırdır, birleşme adımıyla yalnız gelecek adedi (kendisi ve ona
// katılacak kolları), birleşmesiz kalanı. Bitmiş kol katılmamıştır, artık beklenmez.
export function dogrudanAltPartiler(agac: readonly AltPartiSatiri[], emirId: number): DogrudanAltParti[] {
  const dogrudan = (id: number): AltPartiSatiri[] => agac.filter((a) => a.ustEmirId === id);
  const alttaki = new Set<number>();
  const ekle = (id: number): void => { for (const a of dogrudan(id)) if (!alttaki.has(a.id)) { alttaki.add(a.id); ekle(a.id); } };
  ekle(emirId);
  // Partinin içinden ayrılan parça kolu partinin adedinden düşmemiştir; ayrıca toplansa parça iki kez sayılırdı.
  const cocuklar = (id: number): AltPartiSatiri[] => dogrudan(id).filter((a) => a.parcaEmirId === null || !alttaki.has(a.parcaEmirId));
  const kendi = (a: AltPartiSatiri): number => (a.durum === 'iptal' ? 0 : a.adet);
  const katilacak = (a: AltPartiSatiri): boolean => a.birlesmeOpNo !== null && a.durum !== 'iptal' && a.durum !== 'bitti';
  const toplam = (a: AltPartiSatiri): number => kendi(a) + cocuklar(a.id).reduce((t, c) => t + toplam(c), 0);
  const gelecek = (a: AltPartiSatiri): number => kendi(a) + cocuklar(a.id).filter(katilacak).reduce((t, c) => t + gelecek(c), 0);
  return dogrudan(emirId).flatMap((a) => {
    const satir = (adet: number, birlesmeOpNo: number | null): DogrudanAltParti => ({ id: a.id, bolunmeSira: a.bolunmeSira, adet, birlesmeOpNo, parcaKolu: a.parcaKolu, opNolari: a.opNolari });
    const gelmeyen = toplam(a) - (katilacak(a) ? gelecek(a) : 0);
    return [...(katilacak(a) ? [satir(gelecek(a), a.birlesmeOpNo)] : []), ...(gelmeyen > 0 || (a.durum !== 'iptal' && !katilacak(a)) ? [satir(gelmeyen, null)] : [])];
  });
}

// Kolun planlı birleşme adımı, üst emrin sırasıyla (malzeme ve plan adedi sırayla sayar).
const birlesmeSiralari = (partiler: readonly DogrudanAltParti[], ustIsEmirleri: readonly IsEmriSatiri[]) => partiler.map((p) => ({
  ...p, birlesmeSira: p.birlesmeOpNo === null ? null : ustIsEmirleri.find((i) => i.opNo === p.birlesmeOpNo)?.sira ?? null,
}));

// Emrin adedinden mamul düşmüş partiler ve üstteki adımlardan kendilerinin yaptıkları (dallı rotada öteki dalın adımı kolda değildir).
const mamulKollari = (partiler: readonly DogrudanAltParti[], ustIsEmirleri: readonly IsEmriSatiri[]) => birlesmeSiralari(partiler, ustIsEmirleri).filter((p) => !p.parcaKolu)
  .map((p) => ({ ...p, kolda: new Set(kolAdimlari(ustIsEmirleri, p.bolunmeSira, p.birlesmeSira, p.opNolari).map((i) => i.sira)) }));

// Bu adımı kendisi yapmayan (ileriki adımdan ya da öteki daldan ayrılmış) ve henüz katılmayacak partilerin adedi: adım onlar için de emirde yapılır.
const kolIcinYapilan = (partiler: readonly DogrudanAltParti[], ustIsEmirleri: readonly IsEmriSatiri[], sira: number): number => mamulKollari(partiler, ustIsEmirleri)
  .reduce((t, p) => t + (!p.kolda.has(sira) && (p.birlesmeSira === null || sira < p.birlesmeSira) ? p.adet : 0), 0);

// UE-PB7: bu adımda emre katılmış kolların getirdiği sağlam. Hiç adım bitirmemiş kol parçalarını olduğu gibi getirir. Bu emirden bu
// sırada bölünmüş kolun adedi önceki adımın sağlamından çıkmıştı; kol nerede katılmış olursa olsun düşer (4694: katılınca geri gelmez).
async function birlesenGelen(db: Db, emirId: number, adim: { sira: number; opNo: number; adetCarpani: number | null }, okuma = tekilGirenOkumasi(db)): Promise<number> {
  const { getirilen, ayrilan } = await birlesenAkisi(emirId, adim, okuma);
  return adediToplami(getirilen) - adediToplami(ayrilan);
}
// kol null: ayrılanın kolu burada aranmaz (hatalı parçanın kardeşi, parça sayan kol).
interface KolAdedi { kol: number | null; adet: number }
const adediToplami = (l: readonly KolAdedi[]): number => l.reduce((t, k) => t + k.adet, 0);
// Kolun adedi üründür, akış adımın adediyle yazılır.
async function birlesenAkisi(emirId: number, adim: { sira: number; opNo: number; adetCarpani: number | null }, okuma: GirenOkumasi): Promise<{ getirilen: KolAdedi[]; ayrilan: KolAdedi[] }> {
  const kollar = (await okuma.birlesenKollar(emirId)).filter((k) => !k.parcaKolu);
  return {
    getirilen: kollar.flatMap((k) => (k.birlesmeOpNo === adim.opNo ? [{ kol: k.id, adet: k.cikis ?? dalBasiAdedi(k.adet, adim) }] : [])),
    ayrilan: kollar.flatMap((k) => (k.ustEmirId === emirId && k.bolunmeSira === adim.sira ? [{ kol: k.id, adet: dalBasiAdedi(k.adet, adim) }] : [])),
  };
}
// Adımda katılan kolların getirdiği ve adıma girmeden emirden ayrılan, kol kol ve adımın adediyle. Parça kolunun getirdiği (kolunGetirdigi) ayrıdır.
export async function adimKolAkislari(
  emirId: number, isEmri: { id: number; sira: number; opNo: number; adetCarpani: number | null }, okuma: GirenOkumasi, parcaKollari: readonly s.ParcaKoluSatiri[],
): Promise<{ getirilen: KolAdedi[]; ayrilan: KolAdedi[] }> {
  const { getirilen, ayrilan } = await birlesenAkisi(emirId, isEmri, okuma);
  const bolunen = (await okuma.altPartiler(emirId)).flatMap((p) => (!p.parcaKolu && p.bolunmeSira === isEmri.sira ? [{ kol: p.id, adet: dalBasiAdedi(p.adet, isEmri) }] : []));
  return { getirilen, ayrilan: [...ayrilan, ...bolunen, { kol: null, adet: await okuma.kardeseAyrilan(isEmri.id) + kolaAyrilan(parcaKollari, isEmri) }] };
}

// Kopyanın kaynağı: 'atama' makine, kişi ve istasyonuyla kalır; 'istasyon' makinesi seçilmemiş iştir, istasyonun bütün terminallerinde
// sıradadır (4639); 'bos' istasyonsuzdur, plan ya da planlama atayana kadar terminale gitmez.
type KopyaKaynagi = 'atama' | 'istasyon' | 'bos';
const isEmriYazisi = (i: IsEmriSatiri, kaynak: KopyaKaynagi, sira = i.sira): IsEmriYazisi => ({
  sira, opNo: i.opNo, operasyonTipiId: i.operasyonTipiId, ad: i.ad,
  makineId: kaynak === 'atama' ? i.makineId : null, kisiId: kaynak === 'atama' ? i.kisiId : null, fasonFirmaId: i.fasonFirmaId, fasonFirmasiz: i.fasonFirmasiz, istasyonId: kaynak === 'bos' ? null : i.istasyonId,
  ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk, terminGun: i.terminGun, bagimlilik: i.bagimlilik, devirAdedi: i.devirAdedi,
  firePayiYuzde: i.firePayiYuzde, makineKullanimi: i.makineKullanimi, enKucukParca: i.enKucukParca, cevrimdeParca: i.cevrimdeParca, beklemeDk: i.beklemeDk, yenidenAyar: i.yenidenAyar, talimatSurumu: i.talimatSurumu,
  kontrolTuru: i.kontrolTuru, muayeneSuresiSaat: i.muayeneSuresiSaat, kontrolDisi: i.kontrolDisi, fasonTuru: i.fasonTuru,
  donusKontrolu: i.donusKontrolu, kontrolBeklemeGun: i.kontrolBeklemeGun, muayene: i.muayene,
  tur: i.tur, ekAciklama: i.ekAciklama,
});

// Üst emrin iş emirleri (aday, bileşen ve kontrol listesiyle) kola kopyalanır. İlk kopyalananın makinesi ya da kişisi boş başlar
// (ilk sistemde ikinci parça atamasızdır); fason firması kalır. 4282, 5192: bölünen adımda sayım yoksa orada ana emrin işi kalmaz; partiler
// o adımın atamasını alır ('atama'), yoksa hiçbir parti plan atamadan başlayamazdı. 4722: hatalı parçanın kolu aynı işi aynı istasyonda
// yeniden yapar ('istasyon'); makinesi boş işin makine adayı anlamsızdır, kopyalanmaz (4639 ile aynı).
async function adimlariKopyala(db: Db, kisiId: number, kolId: number, kaynak: readonly IsEmriSatiri[], ilkSira: number, ilkKaynak: KopyaKaynagi = 'bos', koldakiOnculler: ReadonlyMap<number, number> = new Map()): Promise<void> {
  const idler = kaynak.map((i) => i.id);
  // 5085: hatalı parçanın tekrar adımından ayrılan kolda o adım asıl işin kendisidir: malzemesini ve rota kimliğini hatalı adımdan alır. Yoksa
  // kolun parçası adımın hâline geçmez, malzemesi kola ayrılmaz. Kopya rework adımından başlıyorsa parça oraya hammadde olarak girer; tekrar
  // adımı malzemeyi de taşırsa iki kez çekilir.
  const asillar = new Map((await s.tekrarlarinAsillari(db, idler.slice(0, 1))).map((a) => [a.isEmriId, a.asilId]));
  const asilId = (id: number): number => asillar.get(id) ?? id;
  const baglar = new Map((await s.isEmriOperasyonlari(db, idler.map(asilId))).map((x) => [x.isEmriId, x]));
  const [adaylar, bilesenler, liste] = [await s.adaylariGetir(db, idler), await s.bilesenleriGetir(db, idler.map(asilId)), await s.kontrolListesiGetir(db, idler)];
  const kopyalar: { kaynak: IsEmriSatiri; yeniId: number }[] = [];
  // 4304: çok katmanlı emirde kopya adım düğümünü taşır; tek katmanlıda harita boştur.
  const dugumler = new Map((await s.dugumleriGetir(db, [...new Set(kaynak.map((i) => i.uretimEmriId))])).map((d) => [d.isEmriId, d]));
  for (const [n, i] of kaynak.entries()) {
    const d = dugumler.get(i.id);
    const dugum = d === undefined ? null : { ad: d.dugum, malzemeNo: d.malzemeNo, kaynakOpNo: d.kaynakOpNo, birimCarpani: d.birimCarpani };
    const kopyaKaynagi = n === 0 ? ilkKaynak : 'atama';
    const yeni = await s.isEmriEkle(db, kolId, { ...isEmriYazisi(i, kopyaKaynagi, ilkSira + n), dugum, operasyonId: baglar.get(asilId(i.id))?.operasyonId ?? null, statuRevizyonId: baglar.get(asilId(i.id))?.statuRevizyonId ?? null, degerRevizyonId: baglar.get(asilId(i.id))?.degerRevizyonId ?? null });
    for (const a of adaylar.filter((x) => x.isEmriId === i.id && (kopyaKaynagi !== 'istasyon' || x.makineId === null))) await s.adayEkle(db, yeni, a);
    for (const b of bilesenler.filter((x) => x.isEmriId === asilId(i.id))) await s.bilesenEkle(db, yeni, b);
    for (const m of liste.filter((x) => x.isEmriId === i.id)) await s.adimEkle(db, kolId, m.sira, m.ad, m.aciklama, yeni, m.asama, m.kontrol, m.zorunlu);
    kopyalar.push({ kaynak: i, yeniId: yeni });
  }
  // Kola gelmeyen öncül düşer: kolun o adımı dal başı olur, üstü bekleme kuralı kolBaslamaIhlali'ndedir. koldakiOnculler: kolda zaten
  // yapılan öncülün koldaki karşılığı (sonradan eklenen kopya kolun kendi adımını bekler).
  const yeniKimlik = new Map([...koldakiOnculler, ...kopyalar.map((k) => [k.kaynak.id, k.yeniId] as const)]);
  for (const k of kopyalar) {
    if (k.kaynak.onculler === null) continue;
    await s.onculleriYaz(db, k.yeniId, k.kaynak.dal, k.kaynak.onculler.flatMap((o) => {
      const id = yeniKimlik.get(o.id);
      return id === undefined ? [] : [{ ...o, id }];
    }), k.kaynak.yaziliCarpan);
  }
  await kopyalandiBildir(db, kisiId, kolId, kopyalar);
}

const kopyalandiBildir = (db: Db, kisiId: number, emirId: number, kopyalar: readonly { kaynak: IsEmriSatiri; yeniId: number }[]): Promise<void> =>
  kopyalar.length === 0 ? Promise.resolve() : isEmriKopyalandiBildir(db, {
    uretimEmriId: emirId, kisiId,
    isEmirleri: kopyalar.map((k) => ({ kaynakIsEmriId: k.kaynak.id, yeniIsEmriId: k.yeniId, kaynakOpNo: k.kaynak.opNo, rotaAdimi: k.kaynak.tur === 'rota' })),
  });

export const acikAltPartiVar = async (db: Db, id: number): Promise<boolean> => (await s.altPartilerGetir(db, [id])).some((a) => a.ustEmirId === id && a.durum !== 'iptal');

export const kolDurumu = (e: UstEmirSatiri, isEmirleri: readonly IsEmriSatiri[], altPartili: boolean): KolDurumu => ({
  ustEmirId: e.ustEmirId, birlesmeOpNo: e.birlesmeOpNo, durum: e.durum, arsiv: e.arsiv, acikAltPartiVar: altPartili, isEmirleri,
});

// UE-PB4: ek adım kolun içine girer; arkasındaki adımların sırası birer kayar (sıra kısıtı işlem sonunda denetlenir).
async function ekAdimKoy(db: Db, kol: UstEmirSatiri, ek: EkAdim, tipler: Set<number>): Promise<void> {
  const kendi = await s.isEmirleriGetir(db, [kol.id]);
  const ihlal = ekAdimIhlali(kolDurumu(kol, kendi, false), ek);
  if (ihlal === EK_ADIM_OP) throw dogrulama(ihlal, 'opNo');
  if (ihlal !== null) throw cakisma(ihlal);
  const girdi: IsEmriGirdisi = {
    sira: 1, opNo: ek.opNo, ad: ek.ad, operasyonTipiId: ek.operasyonTipiId, kaynak: ek.kaynak, ayarSuresiDk: ek.ayarSuresiDk, birimSureDk: ek.birimSureDk,
    terminGun: ek.terminGun, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], dugum: await ekIsinDugumu(db, kol.id, ek.oncekiOpNo, kendi),
  };
  girdiDenetle([girdi]);
  await adimiYerineKoy(db, kol.id, kendi, ek.oncekiOpNo, async (sira) => ({ ...(await yaziyaCevir(db, girdi, sira, tipler)), tur: ek.tur, ekAciklama: ek.aciklama }));
}

// Emrin adım sırası değişen her yerde, bütün sıralar yazıldıktan sonra bir kez çağrılır (bolunmeSiralari). once: değişiklikten önceki adımlar.
// Kollar adımlara dokunulmadan önce kilitlenir (s.kollariKilitle): sayım da emri adımından önce kilitler.
export async function kolYerleriniTasi(db: Db, emirId: number, once: readonly { id: number; sira: number }[]): Promise<void> {
  const siralar = bolunmeSiralari(once, new Map((await s.isEmirleriGetir(db, [emirId])).map((i) => [i.id, i.sira])));
  if (siralar.length > 0) await s.bolunmeSiralariniYaz(db, emirId, siralar);
}

// Adım oncekiOpNo'dan sonra girer (null: başa); arkasındaki adımların sırası birer kayar (sıra kısıtı işlem sonunda denetlenir).
async function adimiYerineKoy(
  db: Db, emirId: number, kendi: readonly IsEmriSatiri[], oncekiOpNo: number | null, yazi: (sira: number) => Promise<IsEmriYazisi>,
): Promise<number> {
  const sirali = [...kendi].sort((a, b) => a.sira - b.sira);
  const yer = oncekiOpNo === null ? 0 : sirali.findIndex((i) => i.opNo === oncekiOpNo) + 1;
  await s.kollariKilitle(db, emirId);
  for (const [n, i] of sirali.entries()) {
    const sira = n < yer ? n + 1 : n + 2;
    if (i.sira !== sira) await s.isEmriSirasiYaz(db, i.id, sira);
  }
  const y = await yazi(yer + 1);
  const id = await s.isEmriEkle(db, emirId, y);
  await araAdimiBagla(db, kendi, sirali[yer - 1] ?? null, { id, bagimlilik: y.bagimlilik, devirAdedi: y.devirAdedi });
  await kolYerleriniTasi(db, emirId, kendi);
  return id;
}

// UE-PB2, UE-PB8, Soru 121 a: bölünen adımın üretilmemiş adedi, sonrakiler başlamamışsa önceki adımlar bitmeden de bölünür; planlı birleşmeli kol birleşme
// adımına kadar olan iş emirlerini taşır, ek adımlar kola konur. Üstün adedi düşer.
// 3296-2 a: partinin türünün rotası (rota modülünden, kablolama.ts çözücüsüyle). Verilmezse bölme bugünkü gibi rotaya bakmaz.
export interface BolmeRotasi {
  turunRotasi: (db: Db, malzemeNo: number, emirTuru: EmirTuru, secilenRotaId?: number | null) => Promise<{ rotaId: number; ad: string; revizyonId: number | null; elle: boolean } | null>;
  revizyonunRotasi: (db: Db, revizyonId: number) => Promise<number | null>;
  emreKopyala: (db: Db, kullanici: Kullanici, revizyonId: number, g: {
    adet: number; teslim: string | null; baslangic?: string | null; oncelik: number; taslak: boolean; projeId: number | null; siparisSatiriId: number | null; iadeSiparisSatiriId?: number | null;
    siparisPartiId: number | null; emirTuru: EmirTuru; aciklama?: string | null; telafiKaynakEmirId?: number | null; bolunenTuru?: boolean;
  }) => Promise<{ uretimEmriId: number }>;
  rezervesiVar?: (db: Db, emirId: number) => Promise<boolean>;
}

type LotYazimi = readonly Omit<BolmeLotSecimi, 'emirId'>[];
type LotOnerisiAl = (gruplar: BolmeLotGrubu[]) => void;
const lotAlanlari = (lotlar: readonly BolmeLotSecimi[], oneriAl: LotOnerisiAl | undefined): { lotlar?: readonly BolmeLotSecimi[]; oneriAl?: LotOnerisiAl } => ({
  ...(lotlar.length === 0 ? {} : { lotlar }), ...(oneriAl === undefined ? {} : { oneriAl }),
});
export async function partiyiBol(
  db: Db, kullanici: Kullanici, id: number,
  g: {
    adimSira: number; adet: number; surum: number; birlesmeOpNo?: number | null | undefined; emirTuru?: EmirTuru | undefined; ekAdimlar?: EkAdim[] | undefined;
    rotaId?: number | undefined; lotlar?: LotYazimi | undefined;
  },
  rota?: BolmeRotasi, oneriAl?: LotOnerisiAl,
): Promise<{ altEmirId: number; ayriEmir?: boolean }> {
  const acanId = islemDenetle(kullanici, ['uretim-emirleri.bol-birlestir', 'plan.canliya-al']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  // 4282: dağıtılmış emrin işi partilerdedir; yeniden bölme ve kol partiden yapılır.
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  if ((g.birlesmeOpNo ?? null) === null) throw gecersiz(PARTI_BOL_KAPALI);
  await cokKatmanliDegil(db, id, COK_KATMANLI_DEGISMEZ);
  // 3099 (224): projesiz emirden proje isteyen türde parti açılmaz; türsüz bölme üstün türünü alır, denetim gerekmez.
  const turIhlali = partiTuruIhlali(e.emirTuru, g.emirTuru);
  if (turIhlali !== null) throw cakisma(turIhlali);
  if (g.emirTuru !== undefined && e.projeId === null && projeZorunluMu(g.emirTuru)) throw cakisma(TUR_PROJESIZ);
  // 3578: elle rota verildiyse tür aynı olsa da karşılaştırılır; geçersiz rota sessizce türün rotasına düşmez.
  const turFarkli = g.emirTuru !== undefined && g.emirTuru !== e.emirTuru;
  if (g.rotaId !== undefined && rota === undefined) throw gecersiz(PARTI_ROTASI_GECERSIZ);
  if (rota !== undefined && (turFarkli || g.rotaId !== undefined) && e.malzemeNo !== null && e.kaynakRotaRevizyonId !== null) {
    const hedef = await rota.turunRotasi(db, e.malzemeNo, g.emirTuru ?? e.emirTuru, g.rotaId ?? null);
    if (g.rotaId !== undefined && (hedef === null || !hedef.elle || hedef.rotaId !== g.rotaId)) throw gecersiz(PARTI_ROTASI_GECERSIZ);
    if (hedef !== null && hedef.rotaId !== await rota.revizyonunRotasi(db, e.kaynakRotaRevizyonId)) {
      // Kol ana emrin rotasında kalır; farklı rotalı tür ancak dağıtımda ayrı emir olur (partilere-dagit).
      const kendi = await s.isEmirleriGetir(db, [e.id]);
      throw cakisma(farkliRotaliBolmeIhlali({
        turAdi: EMIR_TURU_ADLARI[g.emirTuru ?? e.emirTuru], adimBasladi: kendi.some((i) => i.durum !== 'bekliyor'), kolVeyaEk: true,
      })!);
    }
  }
  await kararBeklerkenBolunmez(db, id, await s.isEmirleriGetir(db, [id]), g.adimSira);
  const altEmirId = await kilitliEmriBol(db, acanId, e, { ...g, oneriAl });
  const kol = await s.ustEmirBul(db, altEmirId);
  if (kol === null) throw bulunamadi(EMIR_YOK);
  const tipler = await tipKimlikleri(db);
  for (const ek of g.ekAdimlar ?? []) await ekAdimKoy(db, kol, ek, tipler);
  await siradakiIstasyonuYaz(db, altEmirId);
  return { altEmirId };
}

// 4282: partilere bölmede bütün (üretilmemiş) adet tek işlemde 2-20 partiye dağıtılır; biri reddedilirse hiçbiri açılmaz. Bölünen adım
// bitmemiş ilk adımdır (ekranın bölmesiyle aynı). Rotası farklı parti bugünkü gibi ayrı emir olur (3296-2 a, 3578). Ana emirde yalnız
// bölünen adımda sayılmış adet kalır; sayılmış adet yoksa ana emir partilerin üst kaydı olur. Bütün partiler ayrı emirse ana emrin
// bağlı partisi kalmaz, iptal edilir.
// 4323 D3b: parti teslimi ve takvim satırı bağı. Takvim bağı siparişi paylaşımlı kilitler (Risk n1); bağ ve teslim dağıtımla aynı işlemdedir.
export async function partilereDagit(
  db: Db, kullanici: Kullanici, id: number,
  g: {
    surum: number;
    partiler: readonly { adet: number; emirTuru?: EmirTuru | undefined; rotaId?: number | undefined; teslim?: string | null | undefined; takvimId?: number | undefined; lotlar?: LotYazimi | undefined }[];
  },
  rota?: BolmeRotasi, oneriAl?: LotOnerisiAl,
): Promise<{ altEmirIdleri: number[]; ayriEmirIdleri: number[]; anaIptal: boolean }> {
  const acanId = islemDenetle(kullanici, ['uretim-emirleri.bol-birlestir', 'plan.canliya-al']);
  const baglar = await dagitimBaglari(db, id, g.partiler);
  const { partiEmirleri, ...sonuc } = await dagit(db, kullanici, acanId, id, g, rota, oneriAl);
  for (const [i, emirId] of partiEmirleri.entries()) {
    const b = baglar[i]!;
    if (b.takvimId !== null && b.termin !== null && (await s.takvimBagla(db, emirId, b.takvimId, b.termin)) === null) throw bulunamadi(EMIR_YOK);
    // Satırın termininden başka elle girilen teslim bağı koparır (teslim-bagla ucuyla yeniden bağlanır).
    if (b.teslim !== null && b.teslim !== b.termin && (await s.teslimElleYaz(db, emirId, b.teslim)) === null) throw bulunamadi(EMIR_YOK);
  }
  return sonuc;
}

// 5500: bölme penceresi hangi partinin hangi lottan alacağını bölmeden önce gösterir. Pay; reçete, fire ve lotların o anki durumuyla stokta
// hesaplandığı için ikinci bir hesap yazılmaz: bölme denenir ve geri alınır. Reddedilen bölmenin nedeni pencerenin düğmesindedir, öneri boş döner.
export async function bolmeLotOnerisi(
  db: Db, kullanici: Kullanici, id: number, g: { dagit: Parameters<typeof partilereDagit>[3] } | { bol: Parameters<typeof partiyiBol>[3] }, rota?: BolmeRotasi,
): Promise<BolmeLotOnerisiCevabi> {
  let gruplar: BolmeLotGrubu[] = [], yeniler: number[] = [];
  const al: LotOnerisiAl = (x) => { gruplar = x; };
  await kayitNoktasi(db, async () => {
    if ('dagit' in g) yeniler = (await partilereDagit(db, kullanici, id, g.dagit, rota, al)).altEmirIdleri;
    else yeniler = [(await partiyiBol(db, kullanici, id, g.bol, rota, al)).altEmirId];
    throw cakisma('Lot önerisi okundu; bölme geri alındı.');
  });
  // Partilerden biri ayrı emir olacaksa sıra tutmaz; malzemesi ayrılmış iş zaten öyle bölünmez.
  if ('dagit' in g && yeniler.length !== g.dagit.partiler.length) return { gruplar: [] };
  return { gruplar: gruplar.map((x) => ({ ...x, partiler: x.partiler.map(({ emirId, pay, oneri }) => ({ sira: yeniler.indexOf(emirId), pay, oneri })) })) };
}

async function dagitimBaglari(
  db: Db, id: number, partiler: readonly { adet: number; teslim?: string | null | undefined; takvimId?: number | undefined }[],
): Promise<{ takvimId: number | null; termin: string | null; teslim: string | null }[]> {
  // Kilit sırası sipariş -> emir (Risk k1): sipariş onayı ve geri alma siparişi kilitleyip bağlı emrin teslimini yazar; Bölme önce emri
  // kilitlerse ikisi birbirini bekler. Emir kilitsiz okunur, sipariş paylaşımlı kilitlenir, sonra emir kilitlenir ve kalemi yeniden denetlenir.
  const takvimli = partiler.flatMap((p) => (p.takvimId === undefined ? [] : [p.takvimId]));
  let satirlar = new Map<number, { adet: string; termin: string }>();
  let kalem: number | null = null;
  if (takvimli.length > 0) {
    const okunan = await s.ustEmirBul(db, id);
    if (okunan === null) throw bulunamadi(EMIR_YOK);
    kalem = okunan.siparisSatiriId;
    if (kalem === null) throw dogrulama(TAKVIM_SATIRI_YABANCI, 'partiler');
    satirlar = new Map((await kalemTakviminiKilitle(db, kalem)).map((t) => [t.id, t]));
  }
  const e = await kilitliUstEmir(db, id);
  if (takvimli.length > 0) {
    if (e.siparisSatiriId !== kalem) throw eskiSurum();
    const ihlal = takvimBagiIhlali(partiler, satirlar, await s.emreBagliTakvimSatirlari(db, takvimli));
    if (ihlal !== null) throw ihlal === TAKVIM_SATIRI_BAGLI ? cakisma(ihlal) : dogrulama(ihlal, 'partiler');
  }
  return partiler.map((p, i) => {
    const termin = p.takvimId === undefined ? null : satirlar.get(p.takvimId)?.termin ?? null;
    const teslim = p.teslim ?? termin;
    const tarih = teslim === null ? null : teslimIhlali(e.baslangic, teslim);
    if (tarih !== null) throw dogrulama(`Parti ${String(i + 1)}: ${tarih}`, `partiler.${String(i)}.teslim`);
    return { takvimId: p.takvimId ?? null, termin, teslim };
  });
}

// 4323 D3b: Bölme penceresinin varsayılan partileri (siparişten gelen emirde kalemin teslim takvimi). Partilenmiş üst kayıtta ve kalemsiz
// emirde boş.
export async function takvimPartileri(db: Db, id: number): Promise<{ partiler: { takvimId: number; adet: number; termin: string }[] }> {
  const e = await s.ustEmirBul(db, id);
  if (e === null) throw bulunamadi(EMIR_YOK);
  if (e.ustKayit || e.siparisSatiriId === null) return { partiler: [] };
  const takvim = (await siparisSatiriOzetleri(db, [e.siparisSatiriId])).get(e.siparisSatiriId)?.teslimTakvimi ?? [];
  return { partiler: takvimVarsayilani(takvim, await s.emreBagliTakvimSatirlari(db, takvim.map((t) => t.id))) };
}

// 4323 a: sipariş onayında takvimli kalemin emri, açılışla aynı işlemde takvim satırları kadar partiye dağıtılır; her parti satırın adedi ve
// terminiyle açılır, satıra ve onun terminine bağlanır. Dağıtım açılışın parçasıdır: yetkisi emir açmanındır (çağıran denetler), bölme
// yetkisi aranmaz. Kural bugünkü dağıtımındır (dagit); reddi çağıran kayıt noktasıyla uyarıya çevirir, yarım dağıtım kalmaz.
export async function takvimPartilerineDagit(
  db: Db, kullanici: Kullanici, id: number, partiler: readonly { takvimId: number; adet: number; termin: string }[], rota?: BolmeRotasi,
): Promise<number[]> {
  const e = await kilitliUstEmir(db, id);
  const sonuc = await dagit(db, kullanici, kullanici.id, id, { surum: e.surum, partiler: partiler.map((p) => ({ adet: p.adet })) }, rota, undefined, true);
  if (sonuc.ayriEmirIdleri.length > 0 || sonuc.altEmirIdleri.length !== partiler.length) throw cakisma(TAKVIM_DAGITIMI_TUTMADI);
  for (const [i, altId] of sonuc.altEmirIdleri.entries()) {
    const p = partiler[i]!;
    const ihlal = teslimIhlali(e.baslangic, p.termin);
    if (ihlal !== null) throw dogrulama(ihlal, 'teslim');
    if ((await s.takvimBagla(db, altId, p.takvimId, p.termin)) === null) throw bulunamadi(EMIR_YOK);
  }
  return sonuc.altEmirIdleri;
}

export async function hicBaslamamis(db: Db, id: number): Promise<boolean> {
  const adimlar = await s.isEmirleriGetir(db, [id]);
  return adimlar.every((a) => a.durum === 'bekliyor') && (await s.girilmisParcalar(db, adimlar.map((a) => a.id))).every((x) => x.adet === 0);
}

async function dagit(
  db: Db, kullanici: Kullanici, acanId: number, id: number,
  g: { surum: number; partiler: readonly { adet: number; emirTuru?: EmirTuru | undefined; rotaId?: number | undefined; lotlar?: LotYazimi | undefined }[] },
  rota?: BolmeRotasi, oneriAl?: LotOnerisiAl, acilista = false,
): Promise<{ altEmirIdleri: number[]; ayriEmirIdleri: number[]; anaIptal: boolean; partiEmirleri: number[] }> {
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  // 5666: siparişten açılan ve hiç başlamamış çok katmanlı emir teslim takvimine bölünür (her parti bütün düğümleri kendi adediyle taşır);
  // elle bölme kapalıdır (1476).
  if (!acilista || !(await hicBaslamamis(db, id))) await cokKatmanliDegil(db, id, COK_KATMANLI_DEGISMEZ);
  if ((await acikKolBirlesmeleri(db, id)).length > 0) throw cakisma(DAGITIM_ACIK_KOL);
  if (e.birlesmeOpNo !== null && acikEmirIhlali(e.durum, e.arsiv) === null) throw cakisma(dagitimKatilacakKol(e.birlesmeOpNo));
  const kendi = await s.isEmirleriGetir(db, [id]);
  const sirali = [...kendi].sort((a, b) => a.sira - b.sira);
  const adim = sirali.find((a) => a.durum !== 'tamam') ?? sirali.at(-1);
  if (adim === undefined) throw cakisma('Emrin adımı yok; önce adım ekleyin.');
  await kararBeklerkenBolunmez(db, id, kendi, adim.sira);
  // 5526: verilen karar ana işte kalır, partilerin muayenesine paylaştırılamaz.
  const muayeneler = sirali.filter((a) => bizdeMuayeneMi(a) && a.durum === 'calisiyor');
  const kararli = (await muayeneKararlari(db, muayeneler.map((a) => a.id))).find((k) => k.geriNeden === null);
  if (kararli !== undefined) throw cakisma(dagitimMuayeneKararli(muayeneler.find((a) => a.id === kararli.isEmriId)!.opNo));
  const durum = await bolmeDurumu(db, e, kendi, adim.sira);
  const fasonda = await gideninKalani(db, adim);
  const adetler = g.partiler.map((p) => p.adet);
  const ihlal = dagitimIhlali(durum, adim.sira, adetler);
  // Sayı ve toplam hataları girdinindir (doğrulama); açık olmayan emir ve başlamış adım durumundandır (409).
  if (ihlal !== null) throw ihlal === acikEmirIhlali(e.durum, e.arsiv) || ihlal === BOLME_BASLAMIS || ihlal === BOLME_ADIM_YOK ? cakisma(ihlal) : dogrulama(ihlal, 'partiler');
  // Partilerin türü ve rotası önce çözülür: ayrı emir olacak parti, yazmadan önce bütün koşullarıyla denetlenir.
  const kararlar: { adet: number; emirTuru: EmirTuru; ayri: { ad: string; revizyonId: number | null } | null }[] = [];
  for (const p of g.partiler) {
    const turIhlali = partiTuruIhlali(e.emirTuru, p.emirTuru);
    if (turIhlali !== null) throw cakisma(turIhlali);
    if (p.emirTuru !== undefined && e.projeId === null && projeZorunluMu(p.emirTuru)) throw cakisma(TUR_PROJESIZ);
    if (p.rotaId !== undefined && rota === undefined) throw gecersiz(PARTI_ROTASI_GECERSIZ);
    const tur = p.emirTuru ?? e.emirTuru;
    let ayri: { ad: string; revizyonId: number | null } | null = null;
    if (rota !== undefined && (tur !== e.emirTuru || p.rotaId !== undefined) && e.kaynakRotaRevizyonId !== null && e.malzemeNo !== null) {
      const hedef = await rota.turunRotasi(db, e.malzemeNo, tur, p.rotaId ?? null);
      if (p.rotaId !== undefined && (hedef === null || !hedef.elle || hedef.rotaId !== p.rotaId)) throw gecersiz(PARTI_ROTASI_GECERSIZ);
      if (hedef !== null && hedef.rotaId !== await rota.revizyonunRotasi(db, e.kaynakRotaRevizyonId)) ayri = hedef;
    }
    if (ayri !== null) {
      const farkli = farkliRotaliBolmeIhlali({ turAdi: EMIR_TURU_ADLARI[tur], adimBasladi: kendi.some((i) => i.durum !== 'bekliyor'), kolVeyaEk: false });
      if (farkli !== null) throw cakisma(farkli);
      if (ayri.revizyonId === null) throw cakisma(farkliRotaYururlukteDegilIletisi(EMIR_TURU_ADLARI[tur], ayri.ad));
      if (rota?.rezervesiVar !== undefined && await rota.rezervesiVar(db, e.id)) throw cakisma(farkliRotaRezerveliIletisi(EMIR_TURU_ADLARI[tur]));
    }
    kararlar.push({ adet: p.adet, emirTuru: tur, ayri });
  }
  const ana = dagitimSonrasiAna(durum, adim.sira, adetler.reduce((t, a) => t + a, 0));
  const altEmirIdleri: number[] = [];
  const ayriEmirIdleri: number[] = [];
  const partiEmirleri: number[] = [];
  const altPartiler: { emirId: number; adet: number }[] = [];
  for (const k of kararlar) {
    if (k.ayri !== null && rota !== undefined) {
      const { uretimEmriId } = await rota.emreKopyala(db, kullanici, k.ayri.revizyonId!, {
        adet: k.adet, teslim: e.teslim, baslangic: e.baslangic, oncelik: e.oncelik, taslak: e.durum === 'taslak', projeId: e.projeId,
        siparisSatiriId: e.siparisSatiriId, iadeSiparisSatiriId: e.iadeSiparisSatiriId, siparisPartiId: null, emirTuru: k.emirTuru, aciklama: e.aciklama,
        // 4322 (Risk n4): rotası seçilen telafi partisi de aynı kaynağın telafisidir (telafi türü kaynaksız yazılmaz).
        telafiKaynakEmirId: k.emirTuru === 'telafi' ? e.telafiKaynakEmirId : null, bolunenTuru: true,
      });
      ayriEmirIdleri.push(uretimEmriId);
      partiEmirleri.push(uretimEmriId);
      continue;
    }
    const altEmirId = await altPartiyiAc(db, acanId, e, kendi, {
        adimSira: adim.sira, adet: k.adet, emirTuru: k.emirTuru === e.emirTuru ? undefined : k.emirTuru, ilkKaynak: bolunendeSayilan(durum, adim.sira) === 0 ? 'atama' : 'bos',
        parca: acilanParcaKolu(e, kendi, { adimSira: adim.sira, birlesmeOpNo: null, hatali: false }),
    });
    await siradakiIstasyonuYaz(db, altEmirId);
    altEmirIdleri.push(altEmirId);
    partiEmirleri.push(altEmirId);
    altPartiler.push({ emirId: altEmirId, adet: k.adet });
  }
  if ((await s.dagitimYaz(db, e.id, ana.adet, ana.ustKayit, e.surum)) === null) throw eskiSurum();
  const anaIptal = ana.ustKayit && altEmirIdleri.length === 0;
  // Ayrılan malzeme alt partilere aynı işlemde geçer (Risk p6). Rotası farklı ayrı emir
  // rezerveli emirden açılmaz (yukarıda reddedilir), payı yoktur.
  if (altPartiler.length > 0) {
    await emirDagitildiBildir(db, {
      uretimEmriId: e.id, ustKayit: ana.ustKayit, kisiId: acanId, ...(fasonda > 0 ? { fasonda: { isEmriId: adim.id, adet: fasonda } } : {}),
      partiler: altPartiler, ...lotAlanlari(g.partiler.flatMap((p, i) => (p.lotlar ?? []).map((l) => ({ ...l, emirId: partiEmirleri[i]! }))), oneriAl),
    });
  }
  if (anaIptal) {
    if ((await s.ustIptalYaz(db, e.id, e.surum + 1)) === null) throw eskiSurum();
    // İptal edilen emrin hazırlık görevleri kapanır, plan bayat işaretlenir (iptal ucuyla aynı olay).
    await emirIptalBildir(db, { uretimEmriId: e.id, kisiId: acanId });
  }
  return { altEmirIdleri, ayriEmirIdleri, anaIptal, partiEmirleri };
}

// Bölünecek adımın elde kalanı için emrin durumu (eldekiAdet): aynı sıradan bölünenler, katılan kollar ve adımda sayılan.
export async function bolmeDurumu(db: Db, e: UstEmirSatiri, kendi: readonly IsEmriSatiri[], adimSira: number): Promise<BolmeDurumu> {
  const partiler = dogrudanAltPartiler(await s.altPartilerGetir(db, [e.id]), e.id);
  const ayniSiradanBolunen = partiler
    .filter((p) => !p.parcaKolu && p.bolunmeSira === adimSira).reduce((t, p) => t + p.adet, 0);
  const bolunenAdim = kendi.find((i) => i.sira === adimSira);
  const kardese = bolunenAdim === undefined ? 0 : (await kardeseAyrilanlariOku(db, [bolunenAdim.id])).get(bolunenAdim.id) ?? 0;
  const gelen = bolunenAdim === undefined ? 0 : await birlesenGelen(db, e.id, bolunenAdim);
  // Çalışan adımda sayılan adet üstte kalır; sayım da emri kilitler, arada sayı değişmez.
  const islenen = bolunenAdim === undefined || bolunenAdim.durum === 'bekliyor' ? undefined : (await s.islenenAdetleriGetir(db, [bolunenAdim.id])).get(bolunenAdim.id);
  const parcaKollari = await s.parcaKollariGetir(db, [e.id]);
  const katilanlar = katilanKollar(e.id, kendi, await s.birlesenKollarGetir(db, e.id), parcaKollari);
  const lotlar = bolunenAdim === undefined ? undefined : (await kontrolLotlari(db, [bolunenAdim.id])).get(bolunenAdim.id);
  const firmayaGiden = bolunenAdim === undefined || !fasonMu(bolunenAdim) ? 0 : fasonOzeti(await s.fasonHareketleriGetir(db, [bolunenAdim.id])).gonderilen;
  return {
    durum: e.durum, arsiv: e.arsiv, adet: e.adet, isEmirleri: kendi, ayniSiradanBolunen: ayniSiradanBolunen + kardese, birlesenGelen: gelen,
    katilanYapti: katilaninYaptigi(katilanlar, adimSira), katilanGetirdi: katilaninGetirdigi(katilanlar, parcaKollari, adimSira), bolunenIslenen: islenen?.adet ?? 0, firmayaGiden, parcaKollari,
    ...(lotlar === undefined ? {} : { lotlardanAyrilabilir: lotlar.ayrilabilir }),
    bolunenKayip: islenen?.kayip ?? 0, kolIcin: kolIcinYapilan(partiler, kendi, adimSira), kolParcasi: e.parcaEmirId !== null,
  };
}

// Bölme (kilitli emir üzerinde, yetkisi çağıranda): planlamanın bölmesi ve terminalin hatalı parçası (1033 a) aynı kuralla böler.
// kardes (4735): katılacağı adımı kolda bulunmayan yeni kol, bölündüğü kolun kardeşi olur (aynı üst emir, aynı bölünme ve birleşme yeri).
export async function kilitliEmriBol(
  db: Db, acanId: number, e: UstEmirSatiri,
  g: { adimSira: number; adet: number; birlesmeOpNo?: number | null | undefined; emirTuru?: EmirTuru | undefined; ilkKaynak?: KopyaKaynagi; kardes?: boolean; hatali?: boolean; kopyalanan?: { adimlar: readonly IsEmriSatiri[]; adimSira: number }; lotlar?: LotYazimi | undefined; oneriAl?: LotOnerisiAl | undefined },
): Promise<number> {
  const id = e.id;
  const kendi = await s.isEmirleriGetir(db, [id]);
  const birlesmeOpNo = g.birlesmeOpNo ?? null;
  // Hatalı ayrılanın sınırı sayımdır (hataliIhlali); gidiş yalnız planlamanın bölmesini sınırlar.
  const okunan = await bolmeDurumu(db, e, kendi, g.adimSira), durum = g.hatali === true ? hataliBolmeDurumu(okunan) : okunan;
  const parca = acilanParcaKolu(e, kendi, { adimSira: g.adimSira, birlesmeOpNo, hatali: g.hatali === true, kolIcin: durum.kolIcin });
  // Parça sayan hatalı kolun (5069) sınırını çağıran denetler (hataliIhlali); bölme kuralı mamul adedi ister.
  const ihlal = parca?.emirId === id && g.hatali === true ? null
    : bolmeIhlali(durum, g.adimSira, g.adet, birlesmeOpNo, g.hatali === true && kendi.some((i) => i.sira === g.adimSira && bizdeMuayeneMi(i)));
  if (ihlal === BOLME_ADET || ihlal === BOLME_URETILMIS) throw dogrulama(ihlal, 'adet');
  if (ihlal === BOLME_BIRLESME_ADIMI) throw dogrulama(ihlal, 'birlesmeOpNo');
  if (ihlal !== null) throw cakisma(ihlal);
  // Planlama mamul adedi girer; dal içindeki kolu parça sayar.
  const kolAdedi = g.adet * (parca?.emirId === id && g.hatali !== true ? parca.carpan : 1);
  const altEmirId = await altPartiyiAc(db, acanId, e, g.kopyalanan?.adimlar ?? kendi, { ...g, adimSira: g.kopyalanan?.adimSira ?? g.adimSira, bolunmeSira: g.adimSira, adet: kolAdedi, birlesmeOpNo, parca });
  if ((await s.adetYaz(db, id, parca?.emirId === id ? e.adet : e.adet - g.adet, e.surum)) === null) throw eskiSurum();
  await emirBolunduBildir(db, { uretimEmriId: id, kolEmirId: altEmirId, adet: kolAdedi, kisiId: acanId, ...(g.hatali === true ? { hatali: true } : {}), ...(g.kardes === true ? { ayrildigiIsEmriId: kendi.find((i) => i.sira === g.adimSira)!.id } : {}), ...lotAlanlari((g.lotlar ?? []).map((l) => ({ ...l, emirId: altEmirId })), g.oneriAl) });
  return altEmirId;
}

// 4877: kararı bekleyen hatalı partinin bir kısmı kendi koluna ayrılır. Hatalı adım bitmiş ya da kaynak kolun kendisi olabildiği için
// bolmeIhlali'nin yerine çağıranın denetimi geçer (kismiKararIhlali); kaynak: kolun alacağı adımların okunduğu liste (kismiKolKaynagi).
// adimSira kaynak listenin, bolunmeSira emrin sırasıdır: listede eski hatalı kayıtların adımları yoktur (5085).
export async function hataliKolAyir(
  db: Db, kisiId: number, e: UstEmirSatiri, kaynak: readonly IsEmriSatiri[], g: { adimSira: number; bolunmeSira: number; adet: number; birlesmeOpNo: number | null; kardes: boolean; hataliIsEmriId: number },
): Promise<number> {
  const parca = acilanParcaKolu(e, kaynak, { adimSira: g.adimSira, birlesmeOpNo: g.birlesmeOpNo, hatali: true });
  const kolEmirId = await altPartiyiAc(db, kisiId, e, kaynak, { ...g, ilkKaynak: 'istasyon', parca });
  if ((await s.adetYaz(db, e.id, parca?.emirId === e.id ? e.adet : e.adet - g.adet, e.surum)) === null) throw eskiSurum();
  await emirBolunduBildir(db, { uretimEmriId: e.id, kolEmirId, adet: g.adet, kisiId, hatali: true, ...(g.kardes ? { ayrildigiIsEmriId: g.hataliIsEmriId } : {}) });
  return kolEmirId;
}

// Alt partiyi (ya da kolu) açar ve adımlarını kopyalar; ana emrin adedine dokunmaz (çağıran yazar).
async function altPartiyiAc(
  db: Db, acanId: number, e: UstEmirSatiri, kendi: readonly IsEmriSatiri[],
  g: { adimSira: number; adet: number; birlesmeOpNo?: number | null | undefined; emirTuru?: EmirTuru | undefined; ilkKaynak?: KopyaKaynagi; kardes?: boolean; bolunmeSira?: number; parca: ReturnType<typeof acilanParcaKolu> },
): Promise<number> {
  const id = e.id;
  const birlesmeOpNo = g.birlesmeOpNo ?? null;
  const yer = g.kardes === true && e.ustEmirId !== null && e.bolunmeSira !== null
    ? { ustEmirId: e.ustEmirId, bolunmeSira: e.bolunmeSira, birlesmeOpNo: e.birlesmeOpNo } : { ustEmirId: id, bolunmeSira: g.bolunmeSira ?? g.adimSira, birlesmeOpNo };
  const ustNo = yer.ustEmirId === id ? e.emirNo : (await s.ustEmirBul(db, yer.ustEmirId))?.emirNo ?? e.emirNo;
  if (e.malzemeNo === null || e.kaynakRotaRevizyonId === null) throw bulunamadi(EMIR_YOK);
  const altEmirId = await s.ustEmirEkle(db, {
    parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: g.adet, istasyonId: null, malzemeNo: e.malzemeNo, kaynakRotaRevizyonId: e.kaynakRotaRevizyonId,
    oncelik: e.oncelik, baslangic: e.baslangic, teslim: e.teslim, aciklama: e.aciklama, durum: e.durum === 'taslak' ? 'taslak' : 'planli',
    kontrolModeli: e.kontrolModeli, ...yer, emirTuru: g.emirTuru ?? e.emirTuru, emirNo: kolEmirNo(ustNo, (await s.kolSayisi(db, yer.ustEmirId)) + 1), projeId: e.projeId,
    siparisSatiriId: e.siparisSatiriId,
    // 4304: çok katmanlı emrin kolu (hatalı parça) üstün patlatmasıyla açılır: adımları düğümlerini taşır, alt düğüm adımı alt parçanın
    // donmuş rotasıyla çözülür. Kol böylece bölünmez, birleştirilmez (cokKatmanliDegil); hatalı parça katılımı bundan etkilenmez.
    patlatmaId: await s.emrinPatlatmasi(db, id),
    parca: g.parca,
    // 4322 (Risk n1): telafinin kolu telafidir ve aynı kaynağı taşır (telafi türü kaynaksız yazılmaz).
    telafiKaynakEmirId: (g.emirTuru ?? e.emirTuru) === 'telafi' ? e.telafiKaynakEmirId : null,
    // 3755: parti üst emrin parça revizyonuyla üretilir.
    parcaRevizyonu: e.parcaCizimRevizyonId === null || e.parcaCizimBelgeId === null ? null
      : { kod: e.parcaRevizyonKodu, belgeId: e.parcaCizimBelgeId, revizyonId: e.parcaCizimRevizyonId },
  }, acanId);
  const birlesmeSira = birlesmeOpNo === null ? null : kendi.find((i) => i.opNo === birlesmeOpNo)?.sira ?? null;
  await adimlariKopyala(db, acanId, altEmirId, kolAdimlari(kendi, g.adimSira, birlesmeSira), g.adimSira, g.ilkKaynak);
  return altEmirId;
}

// Hatalı parça (1034): kalite ve rework adımları kolun başına ya da emirde hatalı adımın arkasına, verilen sırayla girer. Yer ve op
// numarası çağıranın kuralındadır (hataliIhlali, araOpNolari); tip ve kaynak burada olağan yazıyla çözülür.
export interface EklenenAdim {
  opNo: number; ad: string; operasyonTipiId: number; istasyonId: number | null; tur: 'rework' | 'ek'; ekAciklama: string | null;
  bagimlilik: 'bekleyen' | 'bagimsiz'; kopya?: IsEmriSatiri;
  // 3708: kaynağında muayene adımının sabit süresi (dakika); öteki adımda yok.
  ayarSuresiDk?: string;
  // 4297: çok katmanlı emirde arkasına girdiği adımın düğümü; null düğümsüz demektir (otomatik kontrolün uçuş koşulu). Verilmezse 4303 kuralı.
  dugum?: IsEmriGirdisi['dugum'];
}

// 4303: çok katmanlı emre sonradan giren adım (hatalı parçanın kalite, rework ve tekrar adımı) arkasına girdiği adımın düğümünü alır; başa
// giren emrin ilk adımınınkini. Düğümsüz ara adım düğüm zincirini koparır (plan kök adımı alt düğüm bitmeden başlatır, stok mamulle çözer).
async function eklenenDugumu(db: Db, emirId: number, oncekiOpNo: number | null, kendi: readonly IsEmriSatiri[]): Promise<IsEmriGirdisi['dugum']> {
  if ((await s.emrinPatlatmasi(db, emirId)) === null) return null;
  const opNo = oncekiOpNo ?? [...kendi].sort((a, b) => a.sira - b.sira)[0]?.opNo;
  const d = (await s.dugumleriGetir(db, [emirId])).find((x) => x.opNo === opNo);
  return d === undefined ? null : { ad: d.dugum, malzemeNo: d.malzemeNo, kaynakOpNo: d.kaynakOpNo, birimCarpani: d.birimCarpani };
}

// 5773: elle eklenen iş de önündeki işin parçasındadır. Alt parçanın son işi başlamışsa (fasona gidiş de başlatır) çıkardığı parça bitmiş
// alt parça olarak stoktadır; arkasına giren iş düğüm alırsa o parçayı ara statüde arar ve bulamaz, bu yüzden düğümsüz kalır (4297 gibi).
async function ekIsinDugumu(db: Db, emirId: number, oncekiOpNo: number | null, kendi: readonly IsEmriSatiri[]): Promise<IsEmriGirdisi['dugum']> {
  const dugumler = await s.dugumleriGetir(db, [emirId]);
  // Başa giren iş bütün dalların öncülü olur; dallar ayrı parçalarınsa hiçbirinin değildir.
  if (oncekiOpNo === null && new Set(dugumler.filter((d) => (kendi.find((i) => i.id === d.isEmriId)?.onculler ?? []).length === 0).map((d) => d.dugum)).size > 1) return null;
  const onceki = kendi.find((i) => i.opNo === oncekiOpNo);
  if (onceki !== undefined && onceki.durum !== 'bekliyor' && dugumler.some((d) => d.isEmriId === onceki.id && d.dugumSonu)) return null;
  return eklenenDugumu(db, emirId, oncekiOpNo, kendi);
}

// 5773: alt parçanın son işi olan ek iş, önündeki iş başladıktan sonra çıkarılmaz: önündekinin çıkardığı parça ara statüdedir, bitmiş alt parçaya
// ancak bu işin sayımıyla geçer.
async function altParcaninSonIsiMi(db: Db, emirId: number, i: IsEmriSatiri, kendi: readonly IsEmriSatiri[]): Promise<boolean> {
  const dugumler = await s.dugumleriGetir(db, [emirId]);
  const bu = dugumler.find((d) => d.isEmriId === i.id);
  if (bu?.dugumSonu !== true) return false;
  return kendi.some((o) => o.durum !== 'bekliyor' && (i.onculler ?? []).some((x) => x.id === o.id) && dugumler.some((d) => d.isEmriId === o.id && d.dugum === bu.dugum));
}

export async function adimlariKoy(db: Db, kisiId: number, emirId: number, oncekiOpNo: number | null, adimlar: readonly EklenenAdim[]): Promise<number[]> {
  const tipler = await tipKimlikleri(db);
  const idler: number[] = [];
  const kopyalar: { kaynak: IsEmriSatiri; yeniId: number }[] = [];
  let onceki = oncekiOpNo;
  const kalitim = adimlar.every((a) => a.dugum !== undefined) ? null : await eklenenDugumu(db, emirId, oncekiOpNo, await s.isEmirleriGetir(db, [emirId]));
  for (const a of adimlar) {
    const kendi = await s.isEmirleriGetir(db, [emirId]);
    const dugum = a.dugum === undefined ? kalitim : a.dugum;
    const yeniId = await adimiYerineKoy(db, emirId, kendi, onceki, async (sira) => {
      if (a.kopya !== undefined) return { ...isEmriYazisi(a.kopya, 'istasyon', sira), opNo: a.opNo, tur: a.tur, ekAciklama: a.ekAciklama, dugum };
      const girdi: IsEmriGirdisi = {
        sira, opNo: a.opNo, ad: a.ad, operasyonTipiId: a.operasyonTipiId, kaynak: null, istasyonId: a.istasyonId, ayarSuresiDk: a.ayarSuresiDk ?? null, birimSureDk: null,
        terminGun: null, bagimlilik: a.bagimlilik, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], dugum,
      };
      return { ...(await yaziyaCevir(db, girdi, sira, tipler)), tur: a.tur, ekAciklama: a.ekAciklama };
    });
    idler.push(yeniId);
    await isEmriHazirligiEkle(db, kisiId, emirId, yeniId, a.opNo);
    if (a.kopya !== undefined) kopyalar.push({ kaynak: a.kopya, yeniId });
    onceki = a.opNo;
  }
  await kopyalandiBildir(db, kisiId, emirId, kopyalar);
  return idler;
}

/* ---------------- GKK (1205: fason dönüşü GKK adımıyla karara bağlanır; 1207 c, 1208) ---------------- */

// Tanıma pasif tip de girer: tip sonradan pasif yapılsa da emirdeki GKK adımı GKK kalır.
const gkkTipiId = async (db: Db): Promise<number | null> =>
  (await operasyonTipleri(db, { pasiflerDahil: true })).find((t) => t.kod === GKK_TIPI && t.grup === 'KAL')?.id ?? null;
// 4298: rotadaki dış kontrol adımının muayene olduğu tipinden okunur (otomatik muayene ek açıklamasından).
export const kymTipiId = async (db: Db): Promise<number | null> =>
  (await operasyonTipleri(db, { pasiflerDahil: true })).find((t) => t.kod === KAYNAKTA_MUAYENE_TIPI && t.grup === 'KAL')?.id ?? null;
// Tip yalnız dış kontrol adımında okunur: otomatik muayene ek açıklamasından bilinir.
export const muayeneAdimiOku = async (db: Db, adim: IsEmriSatiri): Promise<boolean> =>
  otomatikMuayeneMi(adim) || (adim.kontrolDisi && muayeneAdimiMi(adim, await kymTipiId(db)));

// 3809: otomatik GKK ve muayene adımı Kalite Merkezi'nin kararıyla ilerler (terminalden başlamaz); istasyonu tipin varsayılanıdır, yoksa
// istasyonsuz girer. Tip yoksa adım girmez; emir ayrıntısı ve rota bunu uyarı olarak gösterir (kontrolAdimiUyarilari).
// 3809: fason adımı GKK ya da kaynağında muayene seçmiş ama tip eksik olduğundan kontrol adımı konamamışsa emirde uyarı çıkar.
async function kontrolUyarilariOku(db: Db, adimlar: readonly IsEmriSatiri[], model: KontrolModeli): Promise<string[]> {
  if (model === 'rota') return eskiKontrolAyariUyarilari(adimlar);
  // 4477: 'karantina' emirde eski kontrol türü okunmaz; dönüşte kontrol boşsa GKK'dır, uyarılacak eksik yoktur.
  if (model === 'karantina') return [];
  if (!adimlar.some((a) => a.tur === 'rota' && fasonMu(a) && (a.kontrolTuru === 'gkk' || a.kontrolTuru === 'kaynakta'))) return [];
  const tipler = await operasyonTipleri(db);
  return kontrolAdimiUyarilari(adimlar, { gkk: gkkTipiSec(tipler) !== null, kaynakta: muayeneTipiSec(tipler) !== null });
}

// 4298: 'rota' emirde kontrol adımı rotadan gelir; dört çağrı yeri (açılış, üretim yeri fason x2, ilk gidiş) hiçbir adım koymaz.
export async function otomatikGkkKoy(db: Db, kisiId: number, emirId: number, firmasizGiden: number | null = null): Promise<void> {
  if (rotaKontrollu(await s.kontrolModeliGetir(db, emirId))) return;
  const tipler = await operasyonTipleri(db);
  const gkk = gkkTipiSec(tipler);
  const muayene = muayeneTipiSec(tipler);
  if (gkk === null && muayene === null) return;
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const istasyonlar = await aktifIstasyonlar(db);
  // 4297: çok katmanlı emirde kontrol adımı fasonun düğümünü alır; düğümsüz satır düğüm zincirini koparır (plan kök adımı alt düğümün
  // sonundan önce başlatır, stok adımı mamulle çözer). Fason gitmeye başlamışsa adım düğümsüz kalır: düğüm, fasonu düğüm sonu olmaktan
  // çıkarır ve sonraki dönüşün stok anahtarını değiştirir (önce dönen parça eski anahtarda kalır). Göçle aynı koşul; doldurma işlevi sonra alır.
  const dugumler = new Map((await s.dugumleriGetir(db, [emirId])).map((d) => [d.opNo, d]));
  const gitmis = new Set((await s.fasonHareketleriGetir(db, hepsi.filter((a) => dugumler.has(a.opNo)).map((a) => a.id))).map((h) => h.isEmriId));
  // 3708: GKK seçili fason adımın arkasına fiziksel GKK, kaynağında muayene seçilinin arkasına muayene adımı girer; kontrolsüzde adım girmez.
  // Tip yoksa adım konmaz, eksik kontrol rotada uyarı olarak kalır.
  const kurulacak = [
    ...(gkk === null ? [] : otomatikGkkYerleri(hepsi, gkk.id, firmasizGiden).map((y) => ({ y, tip: gkk, ad: OTOMATIK_GKK_ADI, aciklama: OTOMATIK_GKK }))),
    ...(muayene === null ? [] : otomatikMuayeneYerleri(hepsi, muayene.id, firmasizGiden).map((y) => ({ y, tip: muayene, ad: OTOMATIK_MUAYENE_ADI, aciklama: OTOMATIK_MUAYENE }))),
  ];
  for (const k of kurulacak) {
    const istasyonId = kontrolIstasyonuSec(k.tip, istasyonlar);
    const fason = hepsi.find((a) => a.opNo === k.y.oncekiOpNo);
    // Muayene süresi saat olarak rotadan gelir; planın girdisi dakikadır (fason adımın bitişinde başlar, kalite kişisinin işi).
    const sureDk = k.aciklama === OTOMATIK_MUAYENE && fason?.muayeneSuresiSaat != null ? String(Number(fason.muayeneSuresiSaat) * 60) : null;
    const d = fason === undefined || fason.durum !== 'bekliyor' || gitmis.has(fason.id) ? undefined : dugumler.get(k.y.oncekiOpNo);
    const dugum = d === undefined ? null : { ad: d.dugum, malzemeNo: d.malzemeNo, kaynakOpNo: d.kaynakOpNo, birimCarpani: d.birimCarpani };
    await adimlariKoy(db, kisiId, emirId, k.y.oncekiOpNo, [
      { opNo: k.y.opNo, ad: k.ad, operasyonTipiId: k.tip.id, istasyonId, tur: 'ek', ekAciklama: k.aciklama, bagimlilik: 'bekleyen', dugum, ...(sureDk === null ? {} : { ayarSuresiDk: sureDk }) },
    ]);
  }
}

// Tip yalnız önceki adım fasonsa okunur: sayım ve stok yolunda her adımda sorgu açılmaz.
export async function gkkFasonuBul(db: Db, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, gkkTipi = () => gkkTipiId(db)): Promise<IsEmriSatiri | null> {
  const onceki = oncekiAdim(hepsi, adim);
  if (onceki == null || !fasonMu(onceki)) return null;
  return gkkFasonu(hepsi, adim, await gkkTipi());
}

// 1868: adimUretimBilgisi'nin toplu biçimi (stok Teslim al istasyondaki her adımı okur): aynı alanlar, iş emri sayısından bağımsız
// sorgu sayısı. GKK tipi yalnız önceki adımı fason olan adım varsa bir kez okunur. Olmayan iş emri haritada yoktur.
export async function adimUretimBilgileri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdimUretimBilgisi>> {
  if (isEmriIdleri.length === 0) return new Map();
  const satirlar = await s.adimUretimSatirlariGetir(db, isEmriIdleri);
  if (satirlar.length === 0) return new Map();
  const emirIdleri = [...new Set(satirlar.map((a) => a.uretimEmriId))];
  const hepsi = await s.isEmirleriGetir(db, emirIdleri);
  const girdiler = await s.adimGirdileriTopluGetir(db, satirlar.map((a) => a.girdiIsEmriId));
  const tasinanlar = await emirlerinTasinanGirdisi(db, emirIdleri);
  const zincirler = await s.zincirAdimlariGetir(db, emirIdleri);
  let gkkTipi: number | null | undefined;
  const sonuc = new Map<number, AdimUretimBilgisi>();
  for (const { isEmriId, girdiIsEmriId, ...a } of satirlar) {
    const emrin = hepsi.filter((i) => i.uretimEmriId === a.uretimEmriId);
    const adim = emrin.find((i) => i.id === isEmriId);
    let fason: IsEmriSatiri | null = null;
    const onceki = adim === undefined ? null : oncekiAdim(emrin, adim);
    if (adim !== undefined && onceki != null && fasonMu(onceki)) {
      if (gkkTipi === undefined) gkkTipi = await gkkTipiId(db);
      fason = gkkFasonu(emrin, adim, gkkTipi);
    }
    const emirAdimlari = stokZinciri(zincirler.filter((z) => z.kokEmirId === a.uretimEmriId), isEmriId);
    sonuc.set(isEmriId, {
      ...a, onculOpNolari: emirAdimlari.find((x) => x.opNo === a.opNo)?.onculOpNolari ?? null, girdiler: girdiler.filter((g) => g.isEmriId === girdiIsEmriId).map((g) => ({ malzemeNo: g.malzemeNo, miktar: g.miktar })),
      tasinan: tasinanlar.get(a.uretimEmriId) ?? null, gkkFasonIsEmriId: fason?.id ?? null,
      emirAdimlari,
    });
  }
  return sonuc;
}
// Emrin taşıdığı girdi (kökün ilk girdisi) ve bir adet için miktarı; girdisi olmayan emir haritada yoktur.
export async function emirlerinTasinanGirdisi(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { malzemeNo: number; miktar: string }>> {
  if (emirIdleri.length === 0) return new Map();
  return new Map((await s.tasinanGirdileriGetir(db, emirIdleri)).map((t) => [t.uretimEmriId, { malzemeNo: t.malzemeNo, miktar: t.miktar }]));
}
// emirDugumleri'nin toplu biçimi: emir başına op numarasıyla düğüm haritası; düğümsüz emirde harita boştur. zincirle (5019): bölünen işte
// parçanın üst emirde geçtiği adımların düğümü de gelir; stok alt parçayı onlardan tanır.
export async function emirlerinDugumleri(db: Db, emirIdleri: readonly number[], zincirle = false): Promise<Map<number, Map<number, AdimDugumu>>> {
  const sonuc = new Map<number, Map<number, AdimDugumu>>(emirIdleri.map((id) => [id, new Map()]));
  if (emirIdleri.length === 0) return sonuc;
  for (const d of zincirle ? await s.zincirDugumleriGetir(db, [...new Set(emirIdleri)]) : (await s.dugumleriGetir(db, [...new Set(emirIdleri)])).map((x) => ({ ...x, emirId: x.uretimEmriId }))) {
    sonuc.get(d.emirId)?.set(d.opNo, { dugum: d.dugum, malzemeNo: d.malzemeNo, kaynakOpNo: d.kaynakOpNo, birimCarpani: d.birimCarpani, dugumSonu: d.dugumSonu });
  }
  return sonuc;
}

// 1868: stok sepeti emrin ürününü ve adımlarının sırasını, op numarasını ve istasyonunu okur (adimliAyrinti ile aynı alanlar, aynı
// istasyon adı kuralı); emir başına ayrıntı yerine tek okuma. Olmayan ya da ürünü olmayan emir haritada yoktur. ugramaz: parça bu adıma
// gitmez (parcaninUgramadigiAdimlar).
export interface EmirAdimIstasyonu { id: number; sira: number; opNo: number; ad: string; istasyon: { id: number; kod: string | null; ad: string } | null; ugramaz: boolean; onculler: number[] | null }
// birlesme: planlı birleşmeli kol birleşme adımını taşımaz, parçası oradan üst emirde sürer. Kol olmayan, birleşmesi planlanmamış, katılmış ya da
// üstü kapalı emirde ve birleşme adımı bitmişse ya da parça ona uğramıyorsa null.
export interface EmirAdimIstasyonlari { urunId: number; adimlar: EmirAdimIstasyonu[]; birlesme: EmirAdimIstasyonu | null }
export async function emirlerinAdimIstasyonlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirAdimIstasyonlari>> {
  const tekil = [...new Set(emirIdleri)];
  if (tekil.length === 0) return new Map();
  const emirler = (await s.ustEmirlerBul(db, tekil)).filter((e) => e.malzemeNo !== null);
  if (emirler.length === 0) return new Map();
  const kolMu = (e: UstEmirSatiri) => e.ustEmirId !== null && e.birlesmeOpNo !== null && e.birlestigiEmirId === null;
  const ustler = new Map((await s.ustEmirlerBul(db, [...new Set(emirler.flatMap((e) => (kolMu(e) ? [e.ustEmirId!] : [])))])).map((u) => [u.id, u]));
  const okunan = [...new Set([...emirler.map((e) => e.id), ...ustler.keys()])];
  const adimlar = await s.isEmirleriGetir(db, okunan);
  const istasyon = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, { id: i.id, kod: i.kod, ad: i.ad }]));
  const ugramaz = await s.parcaninUgramadigiAdimlar(db, okunan);
  const opNolar = new Map(adimlar.map((i) => [i.id, i.opNo]));
  const cevir = (i: IsEmriSatiri): EmirAdimIstasyonu => ({
    id: i.id, sira: i.sira, opNo: i.opNo, ad: i.ad, istasyon: i.istasyonId === null ? null : istasyon.get(i.istasyonId) ?? { id: i.istasyonId, kod: null, ad: `#${i.istasyonId}` },
    ugramaz: ugramaz.has(i.id), onculler: i.onculler?.flatMap((o) => opNolar.get(o.id) ?? []) ?? null,
  });
  return new Map(emirler.map((e) => {
    const ust = kolMu(e) ? ustler.get(e.ustEmirId!) : undefined;
    const birlesme = ust === undefined || acikEmirIhlali(ust.durum, ust.arsiv) !== null ? undefined
      : adimlar.find((i) => i.uretimEmriId === ust.id && i.opNo === e.birlesmeOpNo && (i.durum === 'bekliyor' || i.durum === 'calisiyor') && !ugramaz.has(i.id));
    return [e.id, { urunId: e.malzemeNo!, adimlar: adimlar.filter((i) => i.uretimEmriId === e.id).map(cevir), birlesme: birlesme === undefined ? null : cevir(birlesme) }];
  }));
}

export interface GkkHesabi { fasonIsEmriId: number; gonderilen: number; donen: number; firmadaHatali: number }
// GKK adımının hesabı: fasona gönderilen, dönen ve GKK'da Firmada hurda ya da Firmadan gelmedi sayılan. GKK adımı değilse null.
export async function gkkHesabi(db: Db, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri): Promise<GkkHesabi | null> {
  const fason = await gkkFasonuBul(db, hepsi, adim);
  if (fason === null) return null;
  const o = fasonOzeti(await s.fasonHareketleriGetir(db, [fason.id]));
  return { fasonIsEmriId: fason.id, gonderilen: o.gonderilen, donen: o.donenSaglam + o.donenHurda, firmadaHatali: (await firmadaHatalilar(db, [adim.id])).get(adim.id) ?? 0 };
}
// GKK adımı başına Firmada hurda ya da Firmadan gelmedi sayılan; kaydı olmayan adım haritada yoktur.
export async function firmadaHatalilar(db: Db, gkkIsEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  if (gkkIsEmriIdleri.length === 0) return new Map();
  const nedenler = (await hurdaNedenleriniListele(db, { yalnizAktif: false })).filter((n) => SABIT_HURDA_KODLARI.includes(n.kod)).map((n) => n.id);
  return new Map((await s.adimlarinHataliAdetleri(db, gkkIsEmriIdleri, nedenler)).map((x) => [x.isEmriId, x.adet]));
}

// Kalite "rework" dedikten sonra planlama ikinci adımı doldurur (1034): ad, tip, kaynak ve süre ya da termin (7 a). Adım bekliyor olmalı.
export async function reworkAdimiYaz(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: ReworkAdimiGovdesi): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz', 'plan.canliya-al']);
  const e = await kilitliUstEmir(db, emirId);
  surumDenetle(e, g.surum);
  const acik = acikEmirIhlali(e.durum, e.arsiv);
  if (acik !== null) throw cakisma(acik);
  const adim = (await s.isEmirleriGetir(db, [emirId])).find((i) => i.id === isEmriId) ?? null;
  const kayit = await s.reworkAdimiKaydi(db, isEmriId);
  if (adim === null || kayit === null) throw bulunamadi(IS_EMRI_YOK);
  const ihlal = reworkAdimiIhlali(kayit, adim);
  if (ihlal !== null) throw cakisma(ihlal);
  const r = reworkTermini(g);
  const girdi: IsEmriGirdisi = {
    sira: adim.sira, opNo: adim.opNo, ad: r.ad, operasyonTipiId: r.operasyonTipiId, kaynak: r.kaynak, ayarSuresiDk: r.ayarSuresiDk, birimSureDk: r.birimSureDk,
    terminGun: r.terminGun, bagimlilik: adim.bagimlilik, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], fasonTuru: adim.fasonTuru,
    donusKontrolu: adim.donusKontrolu, kontrolBeklemeGun: adim.kontrolBeklemeGun,
  };
  girdiDenetle([girdi]);
  // Rework aynı adımı yeniden işler: bağlama (çevrimde parça) ve adım sonrası bekleme adımınki kalır (3814 a, 4366).
  await bekleyeniGuncelle(db, adim.id, {
    ...(await yaziyaCevir(db, girdi, adim.sira, await tipKimlikleri(db))), tur: 'rework', cevrimdeParca: adim.cevrimdeParca, beklemeDk: adim.beklemeDk,
  });
  await s.isEmriEkAciklamasiYaz(db, adim.id, r.aciklama ?? null);
  if ((await s.surumArtir(db, emirId, e.surum)) === null) throw eskiSurum();
  await siradakiIstasyonuYaz(db, emirId);
  await isEmirleriDegistiBildir(db, { uretimEmriId: emirId, kisiId });
}

export async function ekAdimEkle(db: Db, kullanici: Kullanici, id: number, g: EkAdim & { surum: number }): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz', 'plan.canliya-al']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const ortak = ekAdimIhlali(kolDurumu(e, await s.isEmirleriGetir(db, [id]), await acikAltPartiVar(db, id)), g);
  if (ortak === EK_ADIM_OP) throw dogrulama(ortak, 'opNo');
  if (ortak !== null) throw cakisma(ortak);
  await ekAdimKoy(db, e, g, await tipKimlikleri(db));
  if ((await s.surumArtir(db, id, e.surum)) === null) throw eskiSurum();
  await siradakiIstasyonuYaz(db, id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

export async function ekAdimKaldir(db: Db, kullanici: Kullanici, id: number, g: { opNo: number; surum: number }): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz', 'plan.canliya-al']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const kendi = await s.isEmirleriGetir(db, [id]);
  const ihlal = ekAdimKaldirIhlali(kolDurumu(e, kendi, await acikAltPartiVar(db, id)), g.opNo);
  if (ihlal === IS_EMRI_YOK) throw bulunamadi(ihlal);
  if (ihlal !== null) throw cakisma(ihlal);
  const kalan = [...kendi].sort((a, b) => a.sira - b.sira).filter((i) => i.opNo !== g.opNo);
  const silinen = kendi.find((i) => i.opNo === g.opNo);
  if (silinen !== undefined && await altParcaninSonIsiMi(db, id, silinen, kendi)) throw cakisma(EK_ADIM_KALDIR_SON);
  await s.kollariKilitle(db, id);
  if (silinen !== undefined) {
    await lotluAdimKalkmasin(db, [silinen]);
    await bekleyeniSil(db, silinen.id);
  }
  for (const [n, i] of kalan.entries()) if (i.sira !== n + 1) await s.isEmriSirasiYaz(db, i.id, n + 1);
  await kolYerleriniTasi(db, id, kendi);
  if ((await s.surumArtir(db, id, e.surum)) === null) throw eskiSurum();
  await siradakiIstasyonuYaz(db, id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: id, kisiId });
}

/* ---------------- rotasız emrin adımları (B13; Reçete ve Rota ekler, düzenler, siler) ---------------- */

const BILESEN_YINELENDI = 'Aynı malzeme bir adımda iki kez bileşen olamaz.';

const rotasizDurumu = (e: UstEmirSatiri, isEmirleri: readonly IsEmriSatiri[]) => ({
  durum: e.durum, arsiv: e.arsiv, kaynakRotaRevizyonId: e.kaynakRotaRevizyonId, isEmirleri,
});

function rotasizIhlali(ihlal: string | null): void {
  if (ihlal === null) return;
  if (ihlal === EK_ADIM_OP) throw dogrulama(ihlal, 'opNo');
  if (ihlal === IS_EMRI_YOK) throw bulunamadi(ihlal);
  throw cakisma(ihlal);
}

type RotasizBilesen = NonNullable<RotasizAdimEkle['bilesenler']>[number];

async function bilesenleriDenetle(db: Db, bilesenler: readonly RotasizBilesen[]): Promise<void> {
  if (new Set(bilesenler.map((b) => b.malzemeId)).size !== bilesenler.length) throw dogrulama(BILESEN_YINELENDI, 'bilesenler');
  const ozetler = await malzemeOzetleri(db, bilesenler.map((b) => b.malzemeId));
  if (bilesenler.some((b) => !bilesenOlabilirMi(ozetler.get(b.malzemeId)))) throw dogrulama(BILESEN_GECERSIZ, 'bilesenler');
}

async function bilesenleriYaz(db: Db, isEmriId: number, bilesenler: readonly RotasizBilesen[]): Promise<void> {
  for (const b of bilesenler) await s.bilesenEkle(db, isEmriId, { malzemeNo: b.malzemeId, miktar: String(b.miktar), fireYuzde: String(b.fireYuzde) });
}

type RotasizAdim = Pick<RotasizAdimEkle, 'opNo' | 'ad' | 'operasyonTipiId' | 'kaynak' | 'ayarSuresiDk' | 'birimSureDk' | 'terminGun'>;

function mevcutKaynak(i: IsEmriSatiri): { tur: IsEmriKaynakTuru; id: number } | null {
  if (i.fasonFirmaId !== null) return { tur: 'fason', id: i.fasonFirmaId };
  if (i.makineId !== null) return { tur: 'makine', id: i.makineId };
  return i.kisiId === null ? null : { tur: 'kisi', id: i.kisiId };
}

const rotasizGirdi = (a: RotasizAdim): IsEmriGirdisi => ({
  sira: 1, opNo: a.opNo, ad: a.ad, operasyonTipiId: a.operasyonTipiId, kaynak: a.kaynak, ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk,
  terminGun: a.terminGun, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
});

// Rotadan gelmeyen adım 'ek' türündedir: açıklaması operatöre gösterilir (rota adımı açıklama taşımaz, tablo kısıtı).
async function rotasizAdimYazisi(db: Db, a: RotasizAdim, sira: number, aciklama: string | null): Promise<IsEmriYazisi> {
  return { ...(await yaziyaCevir(db, rotasizGirdi(a), sira, await tipKimlikleri(db))), tur: 'ek', ekAciklama: aciklama };
}

async function rotasizBitir(db: Db, e: UstEmirSatiri, kisiId: number): Promise<void> {
  if ((await s.surumArtir(db, e.id, e.surum)) === null) throw eskiSurum();
  await siradakiIstasyonuYaz(db, e.id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: e.id, kisiId });
}

// UE-RA-1: adım rotasız emrin başlamamış bölgesine girer; yer ve op numarası kola konan ek adımınkiyle aynı kuralla denetlenir.
export async function rotasizAdimEkle(db: Db, kullanici: Kullanici, id: number, g: RotasizAdimEkle): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const kendi = await s.isEmirleriGetir(db, [id]);
  rotasizIhlali(rotasizAdimEkleIhlali(rotasizDurumu(e, kendi), g));
  girdiDenetle([rotasizGirdi(g)]);
  await bilesenleriDenetle(db, g.bilesenler ?? []);
  const isEmriId = await adimiYerineKoy(db, id, kendi, g.oncekiOpNo, (sira) => rotasizAdimYazisi(db, g, sira, g.aciklama));
  await bilesenleriYaz(db, isEmriId, g.bilesenler ?? []);
  await isEmriHazirligiEkle(db, kisiId, id, isEmriId, g.opNo);
  await rotasizBitir(db, e, kisiId);
}

// UE-RA-2: yalnız bekleyen adım düzenlenir; verilmeyen alan kalır, bilesenler verilirse listenin tamamının yerine geçer.
export async function rotasizAdimDuzenle(db: Db, kullanici: Kullanici, id: number, g: RotasizAdimDuzenle): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const kendi = await s.isEmirleriGetir(db, [id]);
  rotasizIhlali(rotasizAdimDegisimIhlali(rotasizDurumu(e, kendi), g.opNo));
  const i = kendi.find((x) => x.opNo === g.opNo);
  if (i === undefined) throw bulunamadi(IS_EMRI_YOK);
  const yeni: RotasizAdim = {
    opNo: i.opNo, ad: g.ad ?? i.ad, operasyonTipiId: g.operasyonTipiId ?? i.operasyonTipiId,
    kaynak: g.kaynak !== undefined ? g.kaynak : mevcutKaynak(i),
    ayarSuresiDk: g.ayarSuresiDk !== undefined ? g.ayarSuresiDk : i.ayarSuresiDk,
    birimSureDk: g.birimSureDk !== undefined ? g.birimSureDk : i.birimSureDk,
    terminGun: g.terminGun !== undefined ? g.terminGun : i.terminGun,
  };
  girdiDenetle([rotasizGirdi(yeni)]);
  if (g.bilesenler !== undefined) await bilesenleriDenetle(db, g.bilesenler);
  const eskiBilesenler = await s.bilesenleriGetir(db, [i.id]);
  const aciklama = g.aciklama !== undefined ? g.aciklama || null : i.ekAciklama;
  // Güncelleme adayları, bileşenleri ve kontrol listesini siler; verilmeyenler yeniden yazılır (rotasız adımda aday ve liste yoktur).
  // Rotasız adım düzenlemesi çevrimde parçayı ve beklemeyi taşımaz: kayıtlı değer kalır (3814 a, 4366).
  // Fason türü rotasız düzenleme gövdesinde yoktur: adım fasonda kaldıkça kayıtlı tür kalır.
  const yazi = await rotasizAdimYazisi(db, yeni, i.sira, aciklama);
  await bekleyeniGuncelle(db, i.id, {
    ...yazi, fasonTuru: yeni.kaynak?.tur === 'fason' ? i.fasonTuru : null, cevrimdeParca: i.cevrimdeParca, beklemeDk: i.beklemeDk,
    donusKontrolu: yeni.kaynak?.tur === 'fason' ? i.donusKontrolu : null, kontrolBeklemeGun: yeni.kaynak?.tur === 'fason' ? i.kontrolBeklemeGun : null,
  });
  if (i.tur === 'ek') await s.isEmriEkAciklamasiYaz(db, i.id, aciklama);
  if (g.bilesenler !== undefined) await bilesenleriYaz(db, i.id, g.bilesenler);
  else for (const b of eskiBilesenler) await s.bilesenEkle(db, i.id, b);
  await rotasizBitir(db, e, kisiId);
}

// UE-RA-3: yalnız bekleyen adım silinir; rotasız emir son adımı da silinip adımsız kalabilir.
export async function rotasizAdimSil(db: Db, kullanici: Kullanici, id: number, g: { opNo: number; surum: number }): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz']);
  const e = await kilitliUstEmir(db, id);
  surumDenetle(e, g.surum);
  const kendi = await s.isEmirleriGetir(db, [id]);
  rotasizIhlali(rotasizAdimDegisimIhlali(rotasizDurumu(e, kendi), g.opNo));
  const silinen = kendi.find((i) => i.opNo === g.opNo);
  await s.kollariKilitle(db, id);
  if (silinen !== undefined) {
    await lotluAdimKalkmasin(db, [silinen]);
    await bekleyeniSil(db, silinen.id);
  }
  const kalan = [...kendi].sort((a, b) => a.sira - b.sira).filter((i) => i.opNo !== g.opNo);
  for (const [n, i] of kalan.entries()) if (i.sira !== n + 1) await s.isEmriSirasiYaz(db, i.id, n + 1);
  await kolYerleriniTasi(db, id, kendi);
  await rotasizBitir(db, e, kisiId);
}

// UE-PB8: plan konunca kol birleşme adımı ve sonrasını bırakır (o adımlar üstte yapılır); plan kalkınca üstün o adımdan sonraki
// adımlarını yeniden taşır. Kilit sırası üst, sonra kol (üst her zaman önce açılmıştır, kimliği küçüktür).
export async function birlesmePlani(db: Db, kullanici: Kullanici, id: number, g: { birlesmeOpNo: number | null; surum: number }): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.bol-birlestir', 'plan.canliya-al']);
  await cokKatmanliDegil(db, id, COK_KATMANLI_DEGISMEZ);
  const ilk = await s.ustEmirBul(db, id);
  if (ilk === null || ilk.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  const ust = ilk.ustEmirId === null ? null : await kilitliUstEmir(db, ilk.ustEmirId);
  const kol = await kilitliUstEmir(db, id);
  surumDenetle(kol, g.surum);
  const kendi = await s.isEmirleriGetir(db, [id]);
  const durum = kolDurumu(kol, kendi, await acikAltPartiVar(db, id));
  const ustIsEmirleri = ust === null ? [] : await s.isEmirleriGetir(db, [ust.id]);
  const adimlariBildir = async (adimlar: readonly IsEmriSatiri[], geri: boolean): Promise<void> => {
    if (ust !== null && adimlar.length > 0) await kolAdimlariDegistiBildir(db, { uretimEmriId: ust.id, kolEmirId: id, opNolari: adimlar.map((i) => i.opNo), geri, kisiId });
  };
  let kopyalanan: IsEmriSatiri[] = [];
  if (g.birlesmeOpNo === null) {
    const kesim = ustIsEmirleri.find((i) => i.opNo === kol.birlesmeOpNo)?.sira;
    const ihlal = birlesmePlaniKaldirIhlali(durum, kesim !== undefined);
    if (ihlal !== null) throw cakisma(ihlal);
    if (ust !== null && kol.parcaEmirId === ust.id) {
      const mamul = ayriIlerleyenAdet(kol, ust.adet);
      if (typeof mamul === 'string') throw cakisma(mamul);
      if ((await s.adetYaz(db, ust.id, ust.adet - mamul, ust.surum)) === null) throw eskiSurum();
      await s.parcaKolunuMamuleCevir(db, id, mamul);
    }
    const sonSira = Math.max(0, ...kendi.map((i) => i.sira));
    if (kesim !== undefined) {
      // Listeli rotada yalnız katılma adımı ile onu (doğrudan ya da dolaylı) bekleyenler kola geçer; paralel dalın adımı ana işindir.
      const ardil = new Set(ustIsEmirleri.filter((i) => i.opNo === kol.birlesmeOpNo).map((i) => i.id));
      for (const i of [...ustIsEmirleri].sort((a, b) => a.sira - b.sira)) if (i.onculler?.some((o) => ardil.has(o.id))) ardil.add(i.id);
      kopyalanan = ustIsEmirleri.filter((i) => i.sira >= kesim && (i.onculler === null || ardil.has(i.id)));
      // Kopyanın ana işteki öncülü kolda aynı OP'nin adımıdır; hiçbiri kolda yoksa kopya kolun son adımını bekler.
      const sonAdim = [...kendi].sort((a, b) => a.sira - b.sira).at(-1);
      // Kolun kendi araya giren adımları kopyadan önce yapılır; numaraları üst emrin başka bir adımıyla aynı olabilir, karşılık yalnız rota adımında aranır.
      const zincirSonu = (k: IsEmriSatiri): number => kendi.filter((i) => i.sira > k.sira && i.tur !== 'rota' && !kendi.some((r) => r.tur === 'rota' && r.sira > k.sira && r.sira < i.sira)).sort((x, y) => x.sira - y.sira).at(-1)?.id ?? k.id;
      const koldaki = new Map(ustIsEmirleri.flatMap((u) => { const k = u.tur !== 'rota' ? undefined : kendi.find((i) => i.tur === 'rota' && i.opNo === u.opNo); return k === undefined ? [] : [[u.id, zincirSonu(k)] as const]; }));
      const ilk = kopyalanan[0];
      if (ilk?.onculler?.length && sonAdim !== undefined && !ilk.onculler.some((o) => koldaki.has(o.id))) koldaki.set(ilk.onculler[0]!.id, sonAdim.id);
      await adimlariKopyala(db, kisiId, id, kopyalanan, sonSira + 1, 'bos', koldaki);
    }
  } else {
    if (ust === null) throw cakisma(BIRLESME_PLANI_KOLDA);
    const ihlal = birlesmePlaniIhlali({ ...durum, bolunmeSira: kol.bolunmeSira }, { durum: ust.durum, arsiv: ust.arsiv, ustKayit: ust.ustKayit, isEmirleri: ustIsEmirleri }, g.birlesmeOpNo);
    if (ihlal === BIRLESME_ADIMI_YOK) throw dogrulama(ihlal, 'birlesmeOpNo');
    if (ihlal !== null) throw cakisma(ihlal);
    const sirali = [...kendi].sort((a, b) => a.sira - b.sira);
    const kesim = sirali.findIndex((i) => i.opNo === g.birlesmeOpNo);
    await lotluAdimKalkmasin(db, sirali.slice(kesim));
    await adimlariBildir(sirali.slice(kesim), true);
    for (const i of sirali.slice(kesim)) await bekleyeniSil(db, i.id);
  }
  if ((await s.birlesmePlaniYaz(db, id, g.birlesmeOpNo, kol.surum)) === null) throw eskiSurum();
  await adimlariBildir(kopyalanan, false);
  await siradakiIstasyonuYaz(db, id);
}

// UE-PB2, UE-PB6a: iş emri başlamadan önce (terminal ve fason gidiş). Kol, üstün bölünme adımından önceki adımı bitmeden başlamaz;
// bekleyen birleşme adımı, ona katılacak açık kol varken başlamaz.
// 4697: hatalı parçanın kolu ayar Durdur değilse adımı tutmaz; geçiş izi burada yazılır, dönen uyarı operatöre gider.
export async function kolAdimiBaslarMi(
  db: Db, e: Pick<UstEmirSatiri, 'id' | 'ustEmirId' | 'bolunmeSira'>, isEmri: Pick<IsEmriSatiri, 'id' | 'opNo' | 'bagimlilik'>, kisiId: number,
): Promise<string | null> {
  const engel = await kolBaslamaEngeli(db, e, isEmri);
  if (engel === null) return null;
  if (engel.gecilebilir === null) throw cakisma(engel.ihlal);
  const { gecti, uyari } = await oncekiAdimGec(db, 'onceki-hatali', hataliBeklerkenUyarisi(engel.gecilebilir), { uretimEmriId: e.id, isEmriId: isEmri.id, kisiId });
  if (!gecti) throw cakisma(engel.ihlal);
  return uyari;
}

// 5458: kalite kararı bekleyen parça karardan önce işlenmez; ayarla geçilmez, çünkü sonradan verilen hurda ya da kabul parçayı stoktan ikinci
// kez düşer. 'say' ve 'gonder' eklenecek adedi ister. Başlamış işi toplamak (duraklat, durdur, eksi sayım, fason dönüşü) buradan geçmez.
export async function kararBeklerkenIhlali(db: Db, emirId: number, isEmriId: number, eylem: KararBeklerkenEylem, adet = 0): Promise<string | null> {
  const muayene = await muayeneBeklerkenIhlali(db, emirId, isEmriId, eylem, adet);
  if (muayene !== null) return muayene;
  const kayitlar = await s.adimiKapaliHatalilar(db, emirId);
  if (kayitlar.length === 0) return null;
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((i) => i.id === isEmriId);
  const b = kararBekleyenAdimlar(emirId, hepsi, kayitlar).get(isEmriId);
  if (adim === undefined || b === undefined) return null;
  // Parçası kalmamış adım sürdürülüp 0 adetle bitirilebilir.
  if (b.tur === 'cikti') return eylem === 'baslat' ? null : kararBeklerkenMetni(b, adim.opNo, eylem);
  if (b.tur === 'parca') return kararBeklerkenMetni(b, adim.opNo, eylem);
  const giren = Math.max(0, (await adimaGiren(db, emirId, hepsi, adim)) ?? 0);
  const islenen = eylem === 'baslat' ? 0
    : eylem === 'gonder' ? fasonOzeti(await s.fasonHareketleriGetir(db, [isEmriId])).gonderilen
    : adimTuketimi((await s.adimSayaclariGetir(db, [isEmriId]))[0]);
  return giren > 0 && islenen + adet <= giren ? null : kararBeklerkenMetni(b, adim.opNo, eylem, giren);
}
// 5526: önündeki bizdeki muayene bitmemişse adıma yalnız kararla geçen parça girer; ayarla geçilmez.
async function muayeneBeklerkenIhlali(db: Db, emirId: number, isEmriId: number, eylem: KararBeklerkenEylem, adet: number): Promise<string | null> {
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((i) => i.id === isEmriId);
  const muayene = adim === undefined ? null : onundekiAcikMuayene(hepsi, adim);
  if (adim === undefined || muayene === null) return null;
  const giren = Math.max(0, (await adimaGiren(db, emirId, hepsi, adim)) ?? 0);
  const islenen = eylem === 'baslat' ? 0
    : eylem === 'gonder' ? fasonOzeti(await s.fasonHareketleriGetir(db, [isEmriId])).gonderilen
    : adimTuketimi((await s.adimSayaclariGetir(db, [isEmriId]))[0]);
  return giren > 0 && islenen + adet <= giren ? null : muayeneBeklerkenMetni(muayene.opNo, adim.opNo, eylem, giren);
}
// Muayenede karar bekleyen adet: adıma giren eksi karara bağlanan. Önceki adımı olmayan muayenede emrin adedi girer.
export async function muayeneBekleyeniOku(db: Db, e: { id: number; adet: number }, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri): Promise<number> {
  const acik = (await adimAciklari(db, hepsi, [adim])).get(adim.id);
  if (acik !== undefined) return Math.max(0, acik.giren - acik.tuketim);
  return Math.max(0, await emirdenGiren(db, e, hepsi, adim) - adimTuketimi((await s.adimSayaclariGetir(db, [adim.id]))[0]));
}
export async function kararBeklerkenDenetle(db: Db, emirId: number, isEmriId: number | null, eylem: KararBeklerkenEylem, adet = 0): Promise<void> {
  const ihlal = isEmriId === null ? null : await kararBeklerkenIhlali(db, emirId, isEmriId, eylem, adet);
  if (ihlal !== null) throw cakisma(ihlal);
}
// Kararı bekleyen parçanın işi bölünürse karar bölünen parçaya uygulanmaz: yeni iş karardan sonra sahipsiz kalır.
async function kararBeklerkenBolunmez(db: Db, emirId: number, hepsi: readonly IsEmriSatiri[], adimSira: number): Promise<void> {
  const kayitlar = (await s.adimiKapaliHatalilar(db, emirId)).filter((k) => k.karar === null);
  if (kayitlar.length === 0) return;
  const adim = hepsi.find((i) => i.sira === adimSira);
  const bekleyen = kararBekleyenAdimlar(emirId, hepsi, kayitlar);
  const kendi = kayitlar.find((k) => k.uretimEmriId !== emirId || k.kaliteIsEmriId === adim?.id);
  const adet = kendi?.adet ?? (adim === undefined ? undefined : bekleyen.get(adim.id)?.adet);
  if (adet !== undefined) throw cakisma(kararBeklerkenBolme(adet));
}

// Partinin partisi: beklenen dal üst zincirin herhangi bir emrinde olabilir.
async function otekiDalIhlali(
  db: Db, e: Pick<UstEmirSatiri, 'id' | 'bolunmeSira'>, ust: UstEmirSatiri | null, ustIsEmirleri: readonly IsEmriSatiri[] | null, opNo: number,
): Promise<string | null> {
  if (ust === null || ustIsEmirleri === null) return null;
  const ihlal = kolOtekiDalIhlali(e.bolunmeSira, ustIsEmirleri, (await s.isEmirleriGetir(db, [e.id])).filter((i) => i.tur === 'rota').map((i) => i.opNo), opNo);
  if (ihlal !== null || ust.ustEmirId === null) return ihlal;
  const ustu = await s.ustEmirBul(db, ust.ustEmirId);
  return ustu === null || ustu.durum === 'iptal' ? null : otekiDalIhlali(db, ust, ustu, await s.isEmirleriGetir(db, [ustu.id]), opNo);
}
async function kolBaslamaEngeli(
  db: Db, e: Pick<UstEmirSatiri, 'id' | 'ustEmirId' | 'bolunmeSira'>, isEmri: Pick<IsEmriSatiri, 'id' | 'opNo' | 'bagimlilik'>,
): Promise<ReturnType<typeof hataliKolBeklemesi>> {
  const karar = await kararBeklerkenIhlali(db, e.id, isEmri.id, 'baslat');
  if (karar !== null) return { ihlal: karar, gecilebilir: null };
  const ust = e.ustEmirId === null ? null : await s.ustEmirBul(db, e.ustEmirId);
  const ustIsEmirleri = ust === null || ust.durum === 'iptal' ? null : await s.isEmirleriGetir(db, [ust.id]);
  const kolunki = ustIsEmirleri === null ? [] : await s.isEmirleriGetir(db, [e.id]);
  const ihlal = kolBaslamaIhlali(e.bolunmeSira, ustIsEmirleri, kolunki) ?? (kolunki.some((i) => i.id === isEmri.id && i.tur !== 'rota') ? null : await otekiDalIhlali(db, e, ust, ustIsEmirleri, isEmri.opNo));
  if (ihlal !== null) return { ihlal, gecilebilir: null };
  const kollar = await birlesecekKollar(db, e.id);
  if (kollar.length === 0) return null;
  // 5015: emirde işlenecek parça kalmadıysa (kalanı hurda ya da red) adım yalnız kolun getireceği parçayla yapılır; ayar ve akışlı bağ bunu
  // geçmez, yoksa adım 0 parçayla biter.
  if (isEmri.bagimlilik !== 'bagimsiz' && kollar.some((k) => k.birlesmeOpNo === isEmri.opNo)) {
    const kendi = await s.isEmirleriGetir(db, [e.id]);
    const adim = kendi.find((i) => i.id === isEmri.id);
    const giren = adim === undefined || !onculleriBitti(kendi, adim) ? null : await adimaGiren(db, e.id, kendi, adim);
    if (giren !== null && giren <= 0) return { ihlal: await hataliDurdu(db, e.id, isEmri.id) ? HATALI_EMIR_DURDU : BIRLESME_BEKLENIYOR, gecilebilir: null };
  }
  const kararlar = await hataliKolKararlari(db, kollar.map((k) => k.id));
  const kurulda = await kurulBekleyenler(db, kararlar.filter((k) => k.karar === null).map((k) => k.kayitId));
  const hatali = new Map(kararlar.map((k) => [k.kolId, k.karar === 'rework' ? 'rework' as const : kurulda.get(k.kayitId)?.durdur === true ? 'kurul' as const : 'karar' as const]));
  return hataliKolBeklemesi(isEmri, kollar.map((k) => ({ birlesmeOpNo: k.birlesmeOpNo, adet: k.adet, hatali: hatali.get(k.id) ?? null })));
}

// UE-PB6, 6a, 6b: birleşme adımı, ona katılacak açık kol varken bitmez. 4694-1 a: bekleyen kolların hepsi hatalı parçaysa ve birleşme ileri
// kayabiliyorsa biter; arkada bitmemiş adım yoksa kol son adımı da kendisi yapar (5439). Planlamanın kurduğu birleşme her zaman bekler.
async function birlesmeBitisi(
  db: Db, emirId: number, isEmri: IsEmriSatiri,
): Promise<{ ihlal: string | null; kayma: { kolIdleri: number[]; hedef: IsEmriSatiri | null; kopya: IsEmriSatiri[]; adimlar: IsEmriSatiri[] } | null }> {
  const bekleyen = dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId).filter((p) => p.birlesmeOpNo === isEmri.opNo).map((p) => p.id);
  const ihlal = birlesmeBeklemeIhlali(isEmri, bekleyen.map(() => isEmri.opNo), 'bitir');
  if (ihlal === null) return { ihlal: null, kayma: null };
  const hatali = new Set((await hataliKolKararlari(db, bekleyen)).map((k) => k.kolId));
  if (!bekleyen.every((id) => hatali.has(id)) || (await s.emrinPatlatmasi(db, emirId)) !== null) return { ihlal, kayma: null };
  const adimlar = await s.isEmirleriGetir(db, [emirId]);
  const k = birlesmeKaymasi(adimlar, isEmri, new Set((await s.isEmirleriGetir(db, bekleyen)).map((i) => i.opNo)), await emrinKararAdimlari(db, emirId));
  if (k === null) return { ihlal, kayma: null };
  return { ihlal: null, kayma: { kolIdleri: bekleyen, ...k, adimlar } };
}
// Kilit sırası üst, sonra kollar (küçük kimlikten büyüğe): kalite kararı ve kolun bitişi de önce üstü kilitler (ustuOnceKilitle), kolun
// birleşme adımını kilitten sonra okur. Çağıran üstü kilitlemiştir.
export async function birlesmeAdimiBiterMi(db: Db, emirId: number, isEmri: IsEmriSatiri, kisiId: number): Promise<void> {
  const ihlal = await birlesmeyiKaydir(db, emirId, isEmri, kisiId);
  if (ihlal !== null) throw cakisma(ihlal);
}
// Döner: kol beklendiği için adımın bitmeme nedeni; bekleyen kol yoksa ya da birleşmesi kaydıysa null.
export async function birlesmeyiKaydir(db: Db, emirId: number, isEmri: IsEmriSatiri, kisiId: number): Promise<string | null> {
  const e = await s.ustEmirBul(db, emirId);
  if (e !== null) await katilacagiYeriDuzelt(db, e, kisiId);
  await kararAdimindakiKollariTasi(db, emirId, kisiId);
  const { ihlal, kayma } = await birlesmeBitisi(db, emirId, isEmri);
  if (kayma === null) return ihlal;
  await birlesmeyiYaz(db, emirId, isEmri.opNo, kayma, kisiId);
  return null;
}
// Hatalı adımın arkasına kalite adımı girmeden önce sorulur. Hatalı adım emrin son adımıysa emir kalite adımıyla sürer: bekleyen kol son adımı
// kendisi yapar, birleşmesi yeni kalite adımına geçer (5096). Dönen işlev kalite adımı konunca çağrılır.
export async function birlesmeyiKararaKaydir(db: Db, emirId: number, isEmri: IsEmriSatiri, kisiId: number): Promise<(kaliteIsEmriId: number) => Promise<void>> {
  const e = await s.ustEmirBul(db, emirId);
  if (e !== null) await katilacagiYeriDuzelt(db, e, kisiId);
  await kararAdimindakiKollariTasi(db, emirId, kisiId);
  const { kayma } = await birlesmeBitisi(db, emirId, isEmri);
  if (kayma !== null && kayma.hedef !== null) await birlesmeyiYaz(db, emirId, isEmri.opNo, kayma, kisiId);
  return async (kaliteIsEmriId) => {
    if (kayma === null || kayma.hedef !== null) return;
    const adimlar = await s.isEmirleriGetir(db, [emirId]);
    await birlesmeyiYaz(db, emirId, isEmri.opNo, { ...kayma, adimlar, hedef: adimlar.find((i) => i.id === kaliteIsEmriId) ?? null }, kisiId);
  };
}
async function birlesmeyiYaz(
  db: Db, emirId: number, eskiOpNo: number, kayma: { kolIdleri: readonly number[]; hedef: IsEmriSatiri | null; kopya: IsEmriSatiri[]; adimlar: readonly IsEmriSatiri[] }, kisiId: number,
): Promise<void> {
  const opNo = new Map(kayma.adimlar.map((i) => [i.id, i.opNo]));
  for (const kolId of kayma.kolIdleri) {
    const kol = await s.ustEmirBul(db, kolId, true);
    if (kol === null) throw bulunamadi(EMIR_YOK);
    const kendi = [...await s.isEmirleriGetir(db, [kolId])].sort((a, b) => a.sira - b.sira);
    // Kopyanın üstteki öncülü kolda aynı OP'nin adımıdır (rework tekrarı); kolda yoksa kolun son adımı.
    const oncul = new Map([...opNo].flatMap(([id, op]) => { const a = kendi.find((i) => i.opNo === op) ?? kendi.at(-1); return a === undefined ? [] : [[id, a.id] as const]; }));
    // Son adımı kolda da bulunan parça (rework tekrarı) onu zaten yapacaktır; ikinci kopya açılmaz.
    const kopya = kayma.kopya.filter((i) => !kendi.some((k) => k.opNo === i.opNo));
    await adimlariKopyala(db, kisiId, kolId, kopya, (kendi.at(-1)?.sira ?? 0) + 1, 'atama', oncul);
    if ((await s.birlesmePlaniYaz(db, kolId, kayma.hedef?.opNo ?? null, kol.surum)) === null) throw eskiSurum();
    // 5058: parça bu adımları kendi kolunda yapacak; malzemeleri de kola geçer ("Ayrı ilerler"deki gibi, 5022).
    await kolAdimlariDegistiBildir(db, { uretimEmriId: emirId, kolEmirId: kolId, opNolari: kopya.map((i) => i.opNo), geri: false, kisiId });
    if (kayma.hedef === null) await siradakiIstasyonuYaz(db, kolId);
    await denetimYaz(db, {
      kisiId, yontem: 'POST', yol: '/uretim-emirleri/birlesme-kaydi', parametre: {}, modul: 'uretim-emirleri',
      govde: { uretimEmriId: emirId, isEmriId: kayma.adimlar.find((i) => i.opNo === eskiOpNo)?.id ?? null, kolEmirId: kolId, eskiBirlesmeOpNo: eskiOpNo, yeniBirlesmeOpNo: kayma.hedef?.opNo ?? null, neden: 'hatalı parça gelmeden adım bitti' },
    });
  }
  await isEmirleriDegistiBildir(db, { uretimEmriId: emirId, kisiId });
}
// Emrin kendisindeki hatalı parçanın adımları, yerine geçtikleri hatalı adımla.
const emrinKararAdimlari = async (db: Db, emirId: number): Promise<Map<number, number>> =>
  new Map((await s.hataliKayitlariGetir(db, { acik: false, emirId })).filter((h) => h.uretimEmriId === emirId && h.hedefEmirId === emirId)
    .flatMap((h) => [h.kaliteIsEmriId, h.reworkIsEmriId, h.tekrarIsEmriId].flatMap((id) => (id === null ? [] : [[id, h.isEmriId] as const]))));
// 5161: birleşmesi emrin kalite adımına kaymış açık kol (veride kalmış olabilir) o adımı beklemez, parçası kaybolur. Arkada bitmemiş adım varsa
// birleşme oraya alınır; aradaki bitmiş adımları kol kendisi yapar. Emrin adımı da kolun adımı da bitmeden önce bakılır. Üst emir kilitlidir.
async function kararAdimindakiKollariTasi(db: Db, emirId: number, kisiId: number): Promise<void> {
  const kollar = await birlesecekKollar(db, emirId);
  if (kollar.length === 0) return;
  const adimlar = [...await s.isEmirleriGetir(db, [emirId])].sort((a, b) => a.sira - b.sira);
  const duran = kollar.flatMap((k) => { const adim = adimlar.find((i) => i.opNo === k.birlesmeOpNo); return adim === undefined || adim.tur === 'rota' ? [] : [{ kolId: k.id, adim }]; });
  if (duran.length === 0) return;
  const karar = await emrinKararAdimlari(db, emirId);
  const rota = adimlar.filter((i) => !karar.has(i.id));
  for (const { kolId, adim } of duran) {
    const hedef = karar.has(adim.id) ? rota.find((i) => i.sira > adim.sira && i.durum !== 'tamam') : undefined;
    if (hedef === undefined) continue;
    const kolda = new Set((await s.isEmirleriGetir(db, [kolId])).map((i) => i.opNo));
    const kopya = rota.filter((i) => i.sira > adim.sira && i.sira < hedef.sira && !kolda.has(i.opNo));
    await birlesmeyiYaz(db, emirId, adim.opNo, { kolIdleri: [kolId], hedef, kopya, adimlar }, kisiId);
  }
}

// Kolun kendi adımı biterken ya da kararı verilirken: üstü kilitlidir (ustuOnceKilitle).
export async function katilacagiYeriDuzelt(db: Db, kol: Pick<UstEmirSatiri, 'ustEmirId' | 'birlesmeOpNo'>, kisiId: number): Promise<void> {
  if (kol.ustEmirId !== null && kol.birlesmeOpNo !== null) await kararAdimindakiKollariTasi(db, kol.ustEmirId, kisiId);
}

// B8: terminal kaydı (Arkon) yazılmadan önce aynı parti kuralları sorulur; ret operatöre hemen döner, TMI komutu kuralı yine kendisi denetler.
export async function partiKomutuReddi(db: Db, isEmriId: number, komut: 'baslat' | 'bitir'): Promise<string | null> {
  const isEmri = await s.isEmriBul(db, isEmriId);
  const e = isEmri === null ? null : await s.ustEmirBul(db, isEmri.uretimEmriId);
  if (isEmri === null || e === null) return null;
  if (komut === 'baslat') {
    const engel = isEmri.durum === 'bekliyor' ? await kolBaslamaEngeli(db, e, isEmri) : null;
    return engel === null || (engel.gecilebilir !== null && (await oncekiAdimKipi(db, 'onceki-hatali')) !== 'durdur') ? null : engel.ihlal;
  }
  return isEmri.durum === 'tamam' ? null : (await birlesmeBitisi(db, e.id, isEmri)).ihlal;
}

const birlesecekKollar = async (db: Db, emirId: number) => dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId)
  .flatMap((p) => (p.birlesmeOpNo === null ? [] : [{ id: p.id, adet: p.adet, birlesmeOpNo: p.birlesmeOpNo }]));
// 5015: emre parça getiren kolların birleşme adımları: sağlamla katılmış kol ve katılacak açık kol. Sağlamsız katılan (hurda, red), kendisi
// duran ve sağlamsız kapatılmış kol parça getirmez.
const besleyenOplar = async (db: Db, emirId: number): Promise<number[]> => (await durmaOkumasi(db, [emirId])).besleyen(emirId);
export async function hataliDurdu(db: Db, emirId: number, adimId?: number): Promise<boolean> {
  const g = await (await durmaOkumasi(db, [emirId])).girdi(emirId);
  return g !== null && hataliDurduMu(g.adimlar, g.kayitlar, g.besleyen, adimId, g.gecilen);
}
// Parçası kalmayan emirler: hiç kalmadıysa 'hepsi', yalnız bir dalda kalmadıysa 'dal'; parçası olan emir haritada yoktur. Okuma sayısı emir
// sayısıyla büyümez, hatalı kaydı olmayan emir için ek okuma yapılmaz.
export async function parcaKalmayanlar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, ParcaKalmadi>> {
  const okuma = await durmaOkumasi(db, emirIdleri);
  const sonuc = new Map<number, ParcaKalmadi>();
  for (const id of emirIdleri) {
    const g = await okuma.girdi(id);
    const hal = g === null ? null : parcaKalmadiHali(g.adimlar, g.kayitlar, g.besleyen, g.gecilen);
    if (hal !== null) sonuc.set(id, hal);
  }
  return sonuc;
}
// Durma hesabının girdisi. Emirler ve bütün kolları bir kez okunur (kolun kendisi de durabilir); parçası hiçbir kararla kaybolmamış emirde
// girdi null'dır. Okuma çağrı başınadır: yazan komut her soruşunda güncel hâli görür.
interface DurmaGirdisi { adimlar: IsEmriSatiri[]; kayitlar: s.HataliKararSatiri[]; besleyen: number[]; gecilen: number[] }
async function durmaOkumasi(db: Db, emirIdleri: readonly number[]): Promise<{ girdi: (id: number) => Promise<DurmaGirdisi | null>; besleyen: (id: number) => Promise<number[]> }> {
  const kayitlar = new Map<number, s.HataliKararSatiri[]>();
  const kaybeden = (id: number): boolean => (kayitlar.get(id) ?? []).some((k) => kayipKarari(k.karar));
  const kayitOku = async (idler: readonly number[]): Promise<void> => {
    const istenen = new Set(idler);
    for (const k of await s.hataliKararlariGetir(db, idler)) {
      for (const id of new Set([k.uretimEmriId, k.hedefEmirId])) if (istenen.has(id)) kayitlar.set(id, [...(kayitlar.get(id) ?? []), k]);
    }
  };
  await kayitOku(emirIdleri);
  const bir = <T>(oku: () => Promise<T>): (() => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= oku()); };
  const agac = bir(async () => {
    const kollar = await s.altPartilerGetir(db, emirIdleri.filter((id) => emirIdleri.length === 1 || kaybeden(id)));
    await kayitOku(kollar.map((k) => k.id).filter((id) => !kayitlar.has(id)));
    return kollar;
  });
  const okunanlar = bir(async () => {
    const kollar = await agac();
    const idler = [...new Set([...emirIdleri, ...kollar.map((k) => k.id)])].filter((id) => emirIdleri.length === 1 || kaybeden(id));
    const adimlar = grupla(await s.isEmirleriGetir(db, idler), (i) => i.uretimEmriId);
    const katilan = grupla(await s.emirlereBirlesenKollar(db, idler), (k) => k.hedefId);
    const adaylar = new Map(idler.map((id) => {
      const hepsi = adimlar.get(id) ?? [];
      const l = kayitlar.get(id) ?? [];
      // İşin kendi içindeki rework: bütün parça orada hurda olduysa tekrar adımının işleyecek parçası yoktur.
      const rework = l.filter((k) => k.hedefEmirId === id && k.uretimEmriId === id && k.karar === 'rework').flatMap((k) => hepsi.find((i) => i.id === k.reworkIsEmriId) ?? []);
      return [id, { gecilen: parcasizAdaylar(hepsi, l), rework }] as const;
    }));
    const sayilacak = [...adaylar.values()].flatMap((a) => [...a.gecilen, ...a.rework.map((i) => i.id)]);
    const islenen = sayilacak.length === 0 ? new Map<number, { adet: number; kayip: number }>() : await s.islenenAdetleriGetir(db, sayilacak);
    return { kollar, adimlar, katilan, adaylar, islenen, giren: topluGirenOkumasi(db, [...adimlar.values()].flat()) };
  });
  const besleyen = async (id: number): Promise<number[]> => {
    const o = await okunanlar();
    const oplar = (o.katilan.get(id) ?? []).flatMap((k) => (k.birlesmeOpNo !== null && (k.cikis ?? k.adet) > 0 ? [k.birlesmeOpNo] : []));
    for (const k of o.kollar) {
      if (k.ustEmirId !== id || k.birlesmeOpNo === null || k.durum === 'iptal' || k.durum === 'bitti') continue;
      const g = await girdi(k.id);
      if (g === null || !hataliDurduMu(g.adimlar, g.kayitlar, g.besleyen, undefined, g.gecilen)) oplar.push(k.birlesmeOpNo);
    }
    return oplar;
  };
  const girdi = async (id: number): Promise<DurmaGirdisi | null> => {
    if (!kaybeden(id)) return null;
    const o = await okunanlar();
    const l = kayitlar.get(id) ?? [];
    const adimlar = o.adimlar.get(id) ?? [];
    const aday = o.adaylar.get(id) ?? { gecilen: [], rework: [] };
    const biten: number[] = [];
    for (const i of aday.rework) if (await parcasiKalmadi(db, id, adimlar, i, { kayip: o.islenen.get(i.id)?.kayip ?? 0, giren: o.giren })) biten.push(i.id);
    if (aday.gecilen.length === 0 && biten.length === 0 && !l.some((k) => k.hedefEmirId === id && (k.karar === 'hurda' || k.karar === 'red'))) return null;
    return { adimlar, kayitlar: l, besleyen: await besleyen(id), gecilen: [...biten, ...aday.gecilen.filter((x) => (o.islenen.get(x)?.adet ?? 0) === 0)] };
  };
  return { girdi, besleyen };
}
// Bitmiş adıma giren parçaların hepsi orada hurda oldu mu. Sayılmamış ya da kararı bekleyen parça varsa hayır: o parça hâlâ bulunabilir.
async function parcasiKalmadi(db: Db, emirId: number, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, okunan?: { kayip: number; giren: GirenOkumasi }): Promise<boolean> {
  if (adim.durum !== 'tamam' || (adim.saglamAdet ?? 0) > 0) return false;
  if (fasonMu(adim)) return true;
  const kayip = okunan?.kayip ?? (await s.islenenAdetleriGetir(db, [adim.id])).get(adim.id)?.kayip ?? 0;
  return kayip > 0 && kayip >= (await adimaGiren(db, emirId, hepsi, adim, undefined, okunan?.giren) ?? kayip);
}
// 5166: hatalı parçanın kolunda işlenecek parça kalmadıysa bekleyen adımları kalkar; kol, hurda kararındaki gibi parçasız kapanır, üst iş onu
// beklemez ve boş tekrar adımı için malzeme istenmez. Kola katılacak başka kol varsa adımlar onun parçası için kalır. Adım verilmezse biten son
// adıma bakılır (5602: kalite kararından ve kolun içine sağlamsız katılan partiden sonra). Kendi parçası olan iş kapanmaz, durur (4 a).
export async function parcasizKoluKes(db: Db, emirId: number, adimId?: number): Promise<boolean> {
  if ((await hataliKolKararlari(db, [emirId])).length === 0) return false;
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const adim = adimId === undefined ? hepsi.filter((i) => i.durum === 'tamam').sort((x, y) => y.sira - x.sira)[0] : hepsi.find((i) => i.id === adimId);
  const kalan = hepsi.filter((i) => i.durum !== 'tamam');
  if (adim === undefined || kalan.length === 0 || kalan.some((i) => i.durum !== 'bekliyor') || !(await parcasiKalmadi(db, emirId, hepsi, adim))) return false;
  if ((await birlesecekKollar(db, emirId)).length > 0 || (await besleyenOplar(db, emirId)).some((op) => kalan.some((i) => i.opNo === op))) return false;
  if (adimId === undefined) {
    // Kalite kararı fason siparişi yüzünden reddedilmez: siparişli adımı olan kol, sipariş kapatılana kadar bugünkü gibi açık kalır.
    if ((await acikFasonSiparisleri(db, kalan.filter(fasonMu).map((i) => i.id))).size > 0) return false;
    await yapilmayacakAdimlariKapat(db, kalan);
    return true;
  }
  // İkinci hatalının tekrar adımı kaydının bağlı olduğu adımdır, silinemez: işleyecek parçası olmadığı için sayımsız biter.
  const kayitli = new Set((await s.tekrarlarinAsillari(db, kalan.map((i) => i.id))).map((a) => a.isEmriId));
  const an = kayitli.size === 0 ? '' : await s.anAl(db);
  for (const i of kalan) { if (kayitli.has(i.id)) await s.bosAdimiBitir(db, i.id, an); else await bekleyeniSil(db, i.id); }
  return true;
}
// Kolun içine sağlamsız katılan parti kolun beklediği son parçaysa kol da kapanır; üst zinciri komut kilitlemiştir (ustuOnceKilitle).
async function parcasizUstuKapat(db: Db, emirId: number, kisiId: number): Promise<void> {
  if (!(await parcasizKoluKes(db, emirId))) return;
  const e = await s.ustEmirBul(db, emirId);
  if (e === null || (await kolSonuysaKatil(db, e, kisiId))) return;
  const saglamAdet = [...await s.isEmirleriGetir(db, [emirId])].sort((x, y) => y.sira - x.sira)[0]?.saglamAdet ?? 0;
  await s.fasonlaBitir(db, emirId, saglamAdet, await s.anAl(db));
  await emirBittiBildir(db, { uretimEmriId: emirId, saglamAdet, kisiId });
  await ustKaydiKapat(db, emirId);
}
const acikKolBirlesmeleri = async (db: Db, emirId: number): Promise<number[]> => (await birlesecekKollar(db, emirId)).map((p) => p.birlesmeOpNo);

// Kolun katılması üstü de yazar: komut kolu kilitlemeden önce üstü kilitler (bölme, birleştirme ve plan da üst, sonra kol sırasıyla
// kilitler; ters sıra karşılıklı beklemeye yol açardı).
// 4282: son partinin bitişi üst kaydı da yazar (ustKaydiKapat); aynı sırayla üst kayıt partiden önce kilitlenir.
// 5439: üste katılmayacak hatalı kol da ana emri sonuçlandırır. Zincir en üstten kilitlenmezse aynı anda biten iki son kol ötekini açık görür
// ve emrin tamamlandığı hiç bildirilmez.
export const hataliZinciriKilitle = async (db: Db, emirId: number): Promise<void> => {
  for (const id of await s.bekleyenUstler(db, emirId)) await s.ustEmirBul(db, id, true);
};
export async function ustuOnceKilitle(db: Db, emirId: number): Promise<void> {
  await hataliZinciriKilitle(db, emirId);
  const e = await s.ustEmirBul(db, emirId);
  if (e === null || e.ustEmirId === null) return;
  if (e.birlesmeOpNo !== null || (await s.ustEmirBul(db, e.ustEmirId))?.ustKayit === true) await s.ustEmirBul(db, e.ustEmirId, true);
}

// 4976: iptal (arşive alma dahil) kolun ayrılanını birleşme planı olmasa da üstüne taşır, üst emri orada kilitler. Üst burada kilitlenmezse
// ayrılan satırını tutup üstü beklerken, üstü tutup ayrılanı bekleyen sayımla karşılıklı beklerdi.
export async function iptaldeUstuKilitle(db: Db, emirId: number): Promise<void> {
  await hataliZinciriKilitle(db, emirId);
  const e = await s.ustEmirBul(db, emirId);
  if (e !== null && e.ustEmirId !== null) await s.ustEmirBul(db, e.ustEmirId, true);
  if (e !== null && e.parcaEmirId !== null && e.parcaEmirId !== e.ustEmirId) await s.ustEmirBul(db, e.parcaEmirId, true);
}

// Birleşmeden iptal edilen kolun adedinden vazgeçilir. Parça sayan kol ayrılırken işin adedi düşmemişti; o parçayla bitecek mamul iptalde düşer.
export async function iptalKolunAdediniDus(db: Db, kol: Pick<UstEmirSatiri, 'id' | 'adet' | 'ustEmirId' | 'bolunmeSira' | 'parcaEmirId' | 'parcaCarpani'>): Promise<void> {
  if (kol.parcaEmirId === null) return;
  const is = await s.ustEmirBul(db, kol.parcaEmirId, true);
  if (is === null || acikEmirIhlali(is.durum, is.arsiv) !== null) return;
  const mamul = kol.adet / (kol.parcaCarpani ?? 1);
  const once = kol.ustEmirId === is.id ? await s.vazgecilenKollar(db, is.id) : [];
  const adimlar = await s.isEmirleriGetir(db, [is.id]);
  const dusen = kol.ustEmirId === is.id && kol.bolunmeSira !== null
    ? vazgecilenMamul(adimlar, [...once, { sira: kol.bolunmeSira, mamul }]) - vazgecilenMamul(adimlar, once) : mamul;
  // Tam mamul etmeyen ya da işin son mamulünü götüren parça, hurda gibi yalnız sonraki adımların hedefinden düşer.
  if (!Number.isInteger(mamul) || is.adet - dusen < 1) return;
  await s.parcaKolunuMamuleCevir(db, kol.id, mamul);
  if (dusen > 0 && (await s.adetYaz(db, is.id, is.adet - dusen, is.surum)) === null) throw eskiSurum();
}

// 4726: ürünün depo çıkışı emrin bitişiyle sıralanır (stok çağırır).
export async function sevkIcinEmriKilitle(db: Db, emirId: number): Promise<void> {
  await ustuOnceKilitle(db, emirId);
  await s.ustEmirBul(db, emirId, true);
}

// UE-PB6c: planlı birleşmeli kolun son iş emri bitince kol üstüne katılır; adedi (sağlam ve hurdasıyla, PB-K5) üste geçer, hurda
// kolun iş emirlerinde kalır. Kol değilse ya da planı yoksa false: emir olağan yoldan biter.
export async function kolSonuysaKatil(db: Db, e: Pick<UstEmirSatiri, 'id' | 'ustEmirId' | 'birlesmeOpNo' | 'adet' | 'parcaEmirId'>, kisiId: number): Promise<boolean> {
  if (e.ustEmirId === null || e.birlesmeOpNo === null) return false;
  // 5096: katılacağı yerde yalnız hatalı parça adımları kaldıysa kol rotayı kendisi bitirmiştir; son adımda ayrılan kol gibi kendi adediyle biter.
  if (await s.katildigiYerdeIsYok(db, e.id)) {
    await s.birlesmePlaniKaldir(db, e.id);
    return false;
  }
  // Adedi parça olan kol (5069) üstün mamul adedinden düşmemişti; geri de eklenmez.
  await s.adetEkle(db, e.ustEmirId, e.parcaEmirId === null ? e.adet : 0);
  await s.kolKatildi(db, e.id, e.ustEmirId);
  await emirBirlestiBildir(db, { uretimEmriId: e.id, hedefEmirId: e.ustEmirId, kisiId });
  await parcasizUstuKapat(db, e.ustEmirId, kisiId);
  return true;
}

// Kaynak parti kapanır (iptal), adedi hedefe eklenir; katıldığı adım kaynakta kalır. Kilit sırası küçük kimlikten büyüğe: iki
// birleştirme karşılıklı beklemez.
export async function partileriBirlestir(
  db: Db, kullanici: Kullanici, hedefId: number, g: { kaynakEmirId: number; surum: number; kaynakSurum: number },
): Promise<void> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.bol-birlestir', 'plan.canliya-al']);
  const ilk = await kilitliUstEmir(db, Math.min(hedefId, g.kaynakEmirId));
  for (const e of [hedefId, g.kaynakEmirId]) await cokKatmanliDegil(db, e, COK_KATMANLI_DEGISMEZ);
  const ikinci = hedefId === g.kaynakEmirId ? ilk : await kilitliUstEmir(db, Math.max(hedefId, g.kaynakEmirId));
  const [hedef, kaynak] = ilk.id === hedefId ? [ilk, ikinci] : [ikinci, ilk];
  surumDenetle(hedef, g.surum);
  surumDenetle(kaynak, g.kaynakSurum);
  const isEmirleri = await s.isEmirleriGetir(db, [hedef.id, kaynak.id]);
  const taraf = (e: UstEmirSatiri, altPartili: boolean) => ({
    id: e.id, durum: e.durum, arsiv: e.arsiv, ustEmirId: e.ustEmirId, bolunmeSira: e.bolunmeSira, birlesmeOpNo: e.birlesmeOpNo, acikAltPartiVar: altPartili,
    isEmirleri: isEmirleri.filter((i) => i.uretimEmriId === e.id),
  });
  const ihlal = birlestirmeIhlali(taraf(kaynak, await acikAltPartiVar(db, kaynak.id)), taraf(hedef, false));
  if (ihlal !== null) throw cakisma(ihlal);
  const adim = siradakiIsEmri(isEmirleri.filter((i) => i.uretimEmriId === kaynak.id));
  if (adim === null) throw cakisma(ihlal ?? 'İki parti aynı adımda beklemeli ve o adımdan sonrası başlamamış olmalı.');
  // Karar kaynakta kalır, parçası hedefte üretilirdi.
  await kararBeklemesiniDenetle(db, kaynak.id, null);
  const usteDondu = hedef.id === kaynak.ustEmirId;
  // 5069: parça sayan kol yalnız aynı emrin parçasını sayan kola birleşir; mamul adedine eklenirse 3 parça 3 mamul olurdu.
  // Üstünden ayrılmış parça kolu üstüne döner; mamul adedi ondan düşmemişti, eklenmez.
  const parcaDonusu = usteDondu && kaynak.parcaEmirId === hedef.id;
  if (!parcaDonusu && (kaynak.parcaEmirId !== hedef.parcaEmirId || kaynak.parcaCarpani !== hedef.parcaCarpani)) throw cakisma(BIRLESTIRME_PARCA_KOLU);
  const gelen = parcaDonusu ? 0 : kaynak.adet;
  const isYapti = isEmirleri.some((i) => i.uretimEmriId === kaynak.id && i.durum === 'tamam');
  if (usteDondu) await ustDonusBaglariniDenetle(db, kaynak.id);
  // 4282 madde 10: üst kayda geri birleşen parti onu yeniden üretken yapar (adedi artar, bayrak kalkar; terminalde görünür).
  const hedefYazisi = hedef.ustKayit
    ? s.dagitimYaz(db, hedef.id, hedef.adet + gelen, false, hedef.surum) : s.adetYaz(db, hedef.id, hedef.adet + gelen, hedef.surum);
  if ((await hedefYazisi) === null) throw eskiSurum();
  if ((await s.birlesenPartiyiKapat(db, kaynak.id, hedef.id, kaynak.surum, adim.opNo, parcaDonusu && isYapti)) === null) throw eskiSurum();
  await emirBirlestiBildir(db, { uretimEmriId: kaynak.id, hedefEmirId: hedef.id, kisiId, istekleriKapat: usteDondu });
  await ustKaydiKapat(db, kaynak.id);
}

/* ---------------- başka modüller için okumalar (plan UE4, stok UE12-UE14) ---------------- */

export interface PlanIsEmri {
  id: number;
  uretimEmriId: number;
  emirNo: string;
  malzemeNo: number;
  adet: number;
  teslim: string | null;
  // 1 en acil, 4 en az acil.
  oncelik: number;
  // Emrin açıldığı an (ISO); plan FIFO kuralı sıralar.
  acilma: string;
  baslangic: string | null;
  kaynakRotaRevizyonId: number;
  // Bölünmüş alt partide üst emrin kimliği; plan alt partiyi ayrı emir olarak yerleştirir. Planın kendi denediği emirde yoktur.
  ustEmirId?: number | null;
  // Alt partinin üstten ayrıldığı adımın sırası; kolun ilk adımı bu sıradadır ve üstün önceki adımını bekler.
  bolunmeSira?: number | null;
  // Planlı birleşmeli kolda üste katılacağı adımın op numarası: kol o adımı taşımaz, üstteki adım kolu bekler (bekleyen) ya da gelen
  // kadar başlar (akışlı).
  birlesmeOpNo?: number | null;
  // Rotadan gelen adım 'rota'dır; kola konan rework, tamir ya da ek adım türünü taşır.
  tur?: 'rota' | 'rework' | 'tamir' | 'ek';
  // Emrin türü (seri, FAI, numune...): plan etiket olarak gösterir.
  emirTuru?: EmirTuru;
  // Emrin bağlı olduğu sipariş satırı (176): plan önceliği siparişin gecikme bedelinden okur (196 a). Planın kendi denediği emirde yoktur.
  siparisSatiriId?: number | null;
  // Bu iş emrinin işleyeceği adet: emir adedi, bu adımı kollar için de yapacaksa onların adediyle (ileri adımdan bölme ve planlı birleşme).
  adimAdedi?: number;
  // 4730: adimAdedi 0 iken hedefi sıfırlayan, sağlamsız bitmiş adımın OP numarası; başka nedenle 0 ise null. Hedefi olan adımda yoktur.
  hedefiSifirlayanOp?: number | null;
  sira: number;
  opNo: number;
  ad: string;
  // Terminalin kalite istasyonunda alt görünümü adımın operasyon tipi seçer (2011 a).
  operasyonTipiId?: number;
  // Rotadaki gizli operasyon kimliği (3250-2); OP numarası yeniden dizilse de aynı operasyonu gösterir. Kimliksiz adımda null.
  operasyonId?: number | null;
  // Operasyon kodu ve adı (3377, 3385): emrin rota revizyonundan türetilir (TRN10, "Torna 1. operasyon"). Rotasız adımda, revizyonda
  // bulunmayan adımda ya da çözücü kayıtlı değilken null.
  operasyon?: { kod: string; ad: string } | null;
  kaynak: AtanabilirKaynak | null;
  // İş emrine yazılmış istasyon (sabit kimlik: istasyon iş emrinindir); Arkon paketi makine ya da kişiden türetmeden okur. Planın kendi
  // denediği emirde yoktur.
  istasyonId?: number | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  // 4366 a: tezgâhın bir çevrimde işlediği parça (3814 a); plan süreyi çevrim başına sayar (plan/kurallar.ts sureAdedi). Planın kendi denediği
  // emirde yoktur (1 sayılır).
  cevrimdeParca?: number;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  // 1248 a: adımın beklediği iş emirleri, ortak adimOnculleri ile çözülmüş (eski emirde de dolu; bağımsız adımda ve dal başında boş).
  // Plandan düşen otomatik GKK adımı zincirde atlanır, yerine onun öncülleri gelir. Yok ya da null yalnız planın kendi denediği emirdedir.
  onculler?: { isEmriId: number; tur: OnculTuru; devirAdedi: number | null }[] | null;
  dal?: string | null;
  durum: 'taslak' | 'planli' | 'basladi' | 'bitti' | 'iptal';
  // İş emrinin (adımın) kendi durumu: emir başlamışken bekleyen adımı plan taşır ve sıralar. Planın kendi denediği emirde yoktur.
  adimDurumu?: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  // Ek adımda (rework, tamir, ek) operatöre gösterilen açıklama; rota adımında null.
  ekAciklama?: string | null;
  // Hemen önündeki bitmemiş fason adımların kalan süre toplamı (gün; termin, yoksa varsayılan; gönderilmişte ilk gidişten geçen gün düşülür):
  // fason plana iş olarak girmez, bu adım dönüşü bekler.
  fasonBekleGun?: number;
  // 4194 a: fasonBekleGun'ün kaynağında muayene payı (gün). Motor rotadaki fasonun süresini kendisi uygular, bu payı ayrıca bekletir.
  muayeneBekleGun?: number;
  // 4366 a: motora giden bekleme (gün): fasonBekleGun'den rota adımlarının adım sonrası beklemesi çıkmış hâli (motor onu kendisi kurar).
  motorBekleGun?: number;
  // 5782: beklemenin hangi plan öncülünün ardında olduğu (iş emri ve ondan sonraki gün); montaj adımında öncüller ayrı parçalarındır.
  // isEmriId null: önündeki iş bitmiştir, gün şimdiden sayılır. gecilen: arada kalan, plana girmeyen adımların (fason, muayene) OP numaraları.
  fasonOnculleri?: { isEmriId: number | null; gun: number; muayeneGun: number; gecilen: number[] }[];
  // Çalışan adımın gerçekleşeni (denetim #23): adımın başladığı an, işlenen net adet (sağlam, hurda, karar bekleyen, red; düzeltme
  // dahil) ve son sayım anı. Plan çalışan adımın kalan süresini bunlardan bulur. Çalışmayan adımda yoktur.
  adimBaslama?: string | null;
  islenenAdet?: number;
  sonSayimAni?: string | null;
  // 3649: adımın son kurulum anı (adimSonKurulumAni): durdurulup dönülmüşse dönüş anı, değilse başlama. Hazırlık bu andan sonra sayım yoksa yeniden kalandır.
  sonKurulumAni?: string | null;
  // Terminalin çalıştırdığı makine (açık kullanım; 393 d): planlanan makine çalışanlar arasındaysa o, değilse ilk açılan. Makinesiz
  // çalışmada ve çalışmayan adımda yoktur.
  fiiliMakineId?: number;
}

// Termini girilmemiş fason adımların süre tahmini (takvim günü, sorgularla aynı sırada; veri yoksa null). Plan satın almanın geçmiş teslim
// tahminini verir; bu modül satın almayı ithal etmez (satın alma bu modülü okur).
export type FasonTahmini = (sorgular: readonly { malzemeNo: number; operasyonTipiId: number | null; firmaId: number; adet: number }[]) => Promise<(number | null)[]>;

// 3257 a: bitmemiş fason adımların açık siparişindeki teslim tarihi (iş emri kimliğinden 'GGGG-AA-GG'; tarihsiz ya da siparişsiz adım haritada
// yok). Plan satın almadan verir; tarih termin gününün ve tahminin önüne geçer (fasonBeklemesi).
export type FasonSiparisTermini = (isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, string>>;

// 4659: iş emrinin canlı plandaki kaynağı plan modülündedir; plan bu modülü okuduğu için çözücü kablolama'da kaydedilir. Yerleşimi olmayan
// iş emri haritada yoktur.
// 4669: bölünmüş işte paylar (iki ya da daha çok) da gelir.
// 5657: yerin saatleri de gelir; bölünmüş işte payların ilk başlangıcı ve son bitişi.
interface PlanYeri { makineId: number | null; kisiId: number | null; baslangic: string; bitis: string }
export type PlanlananKaynakCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, PlanYeri & { paylar?: readonly (PlanYeri & { adet: number })[] }>>;
let planlananKaynakCozucusu: PlanlananKaynakCozucusu | null = null;
export function planlananKaynakCozucusuKaydet(c: PlanlananKaynakCozucusu | null): PlanlananKaynakCozucusu | null {
  const onceki = planlananKaynakCozucusu;
  planlananKaynakCozucusu = c;
  return onceki;
}
const planlananKaynaklar = async (db: Db, idler: readonly number[]) =>
  (planlananKaynakCozucusu === null || idler.length === 0 ? null : planlananKaynakCozucusu(db, idler));

// Operasyon kodu rotanın kuralıdır; rota bu modülü okuduğu için çözücü kablolama.ts'te kaydedilir (kapanış kalıbı). Sonuç girdiyle aynı sırada.
export type OperasyonKoduCozucusu = (
  db: Db, adimlar: readonly { revizyonId: number; operasyonId: number | null; opNo: number }[],
) => Promise<({ kod: string; ad: string } | null)[]>;
let operasyonKoduCozucusu: OperasyonKoduCozucusu | null = null;
// Önceki çözücüyü döner: test kendi çözücüsünü koyup sonra geri yükler.
export function operasyonKoduCozucusuKaydet(c: OperasyonKoduCozucusu | null): OperasyonKoduCozucusu | null {
  const onceki = operasyonKoduCozucusu;
  operasyonKoduCozucusu = c;
  return onceki;
}

// Taslak emir plana alınmadan plan çizelgesinde denenebilir; varsayılan yalnız planlı ve başlamış emirlerdir. Bizdeki kaynağında muayene (5526)
// istasyonunda planlanır ama terminalden ve SmartES'ten yürümez: onu yalnız plan ve adet hesabı ister.
export const planlanacakIsEmirleri = (
  db: Db, secenek: { taslakDahil?: boolean; fasonTahmini?: FasonTahmini; fasonSiparisTermini?: FasonSiparisTermini; fasonGun?: number; muayeneDahil?: boolean } = {},
): Promise<PlanIsEmri[]> =>
  acikAdimlar(db, secenek.taslakDahil ?? false, (r): r is number => r !== null, secenek.fasonTahmini, secenek.fasonSiparisTermini, secenek.fasonGun, secenek.muayeneDahil);

// Rotasız emrin (B13) açık adımları, plan satırıyla aynı biçimde (kart #1257): plan bunları yerleştirmez, Arkon Hazırlık'a iş paketi olarak alır.
export type RotasizIsEmri = Omit<PlanIsEmri, 'kaynakRotaRevizyonId'> & { kaynakRotaRevizyonId: null };
export const rotasizIsEmirleri = (db: Db): Promise<RotasizIsEmri[]> => acikAdimlar(db, false, (r): r is null => r === null);

// Emirlerin her adımının işleyeceği adet (emir -> sıra -> adet; adimAdetleri).
export async function emirlerinAdimAdetleri(
  db: Db, adetler: ReadonlyMap<number, number>, butun: readonly IsEmriSatiri[],
): Promise<Map<number, Map<number, number>>> {
  const emirIdleri = [...adetler.keys()];
  const agac = await s.altPartilerGetir(db, emirIdleri);
  const kollar = new Map(emirIdleri.map((id) => [id, dogrudanAltPartiler(agac, id)]));
  // Kol, ayrılacağı adımdan önceki ve katıldığı adımdan sonraki adımlarda üstle birlikte işlenir.
  // 4694-1 a: kalitede ya da rework'teki hatalı parça gelecek sayılmaz; sonraki adımların hedefi eldeki sağlamdır, parça katılınca artar.
  const hataliKollar = new Set((await hataliKolKararlari(db, [...new Set(agac.map((a) => a.id))])).map((k) => k.kolId));
  const taban = (emirId: number, adet: number) => {
    const mamulSayan = mamulKollari(kollar.get(emirId) ?? [], butun.filter((i) => i.uretimEmriId === emirId));
    // Aradaki sıradaki öteki dalın adımını kol yapmaz (5164), emir onun için de yapar.
    return (sira: number) => adet + mamulSayan.filter((p) => !p.kolda.has(sira) && (p.birlesmeSira === null || sira < p.birlesmeSira || !hataliKollar.has(p.id))).reduce((t, p) => t + p.adet, 0);
  };
  const kararBekleyen = new Map((await s.adimKararSayaclariGetir(db, emirIdleri)).flatMap((k) => (k.isEmriId === null ? [] : [[k.isEmriId, k.kararBekliyor] as const])));
  const katilmislar = grupla(await s.emirlereBirlesenKollar(db, emirIdleri), (k) => k.hedefId);
  const parcaKollari = grupla(await s.parcaKollariGetir(db, emirIdleri), (k) => k.emirId);
  return new Map([...adetler].map(([id, adet]) => [id, adimAdetleri(
    butun.filter((x) => x.uretimEmriId === id).map((x) => ({ ...x, kararBekleyen: kararBekleyen.get(x.id) ?? 0 })), taban(id, adet),
    katilanKollar(id, butun.filter((x) => x.uretimEmriId === id), katilmislar.get(id) ?? [], parcaKollari.get(id) ?? []))]));
}

// Adımın işleyeceği adet (isEmriId -> adet), terminalin hedefiyle aynı hesap (acikAdimlar'ın adimAdedi alanı).
export async function adimAdetleriniOku(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> {
  const idler = [...new Set(emirIdleri)];
  if (idler.length === 0) return new Map();
  const adetler = new Map((await s.ustEmirlerBul(db, idler)).map((e) => [e.id, e.adet]));
  const butun = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, [...adetler.keys()]), (i) => i.uretimEmriId);
  const hedefler = await emirlerinAdimAdetleri(db, adetler, butun);
  return new Map(butun.flatMap((i) => {
    const adet = hedefler.get(i.uretimEmriId)?.get(i.sira) ?? adetler.get(i.uretimEmriId);
    return adet === undefined ? [] : [[i.id, adet] as const];
  }));
}

// 4732: bitmiş adım plan listesinde yoktur; işleyeceği adet aynı kuralla buradan okunur (isEmriId -> adet). Adımın bütünü hatalıysa parça
// kola ayrılmaz ve emrin adedi düşmez: o adet burada düşer, adımın hedefi kola ayrılandaki gibi sağlam çıkabilecek adettir.
export const bitmisAdimHedefleri = (db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> => adimHedefleri(db, emirIdleri, (i) => i.durum === 'tamam');
export async function adimHedefleri(db: Db, emirIdleri: readonly number[], uyar: (i: IsEmriSatiri) => boolean): Promise<Map<number, number>> {
  const idler = [...new Set(emirIdleri)];
  if (idler.length === 0) return new Map();
  const adetler = new Map((await s.ustEmirlerBul(db, idler)).map((e) => [e.id, e.adet]));
  const butun = await s.isEmirleriGetir(db, [...adetler.keys()]);
  const hedefler = await emirlerinAdimAdetleri(db, adetler, butun);
  const emirdeKalan = new Map((await s.emirdeKalanHataliAdetleri(db, [...adetler.keys()])).map((x) => [x.isEmriId, x.adet]));
  return new Map(butun.flatMap((i) => {
    const h = uyar(i) ? hedefler.get(i.uretimEmriId)?.get(i.sira) : undefined;
    return h === undefined ? [] : [[i.id, Math.max(0, h - (emirdeKalan.get(i.id) ?? 0))] as const];
  }));
}

// 4772: bitmemiş adımların kalanı ve rafta duran hatalısı (isEmriId -> kalan); iş malzemeleri ihtiyacı buradan okur. emirler: hatalı parçanın
// geçtiği emirler (adımın emri ve kolları), elle çıkış onlardan birine yazılmış olabilir. Dal çarpanı yazılmamış alt düğümde çarpan düğümün
// kök başına adedidir (ilerleme hesabıyla aynı).
// sayilan: adımın tükettiği adet, sayımın ayrı ayrı yuvarladığı iki akışta (hurda ve ötekiler); kalanın miktarı bunların devamıdır.
export interface AcikAdimKalani extends RaftakiHatali { bekleyenler: BekleyenParca[]; kalan: number; sayilan: { saglam: number; hurda: number }; emirler: readonly number[]; islenen: IslenenParca | null; oncekiler: readonly AyniYerdekiOnceki[] }
// 4852: adımın istasyonunda bu işle işlenmiş parça (kollar ve tekrarlar dahil). Hâl değiştirmeyen adımda parça stokta girdisiyle aynı satırda
// durur; hangisinin ileri gittiği stoktan okunur: adimlar aynı işi yapan adımlar, sonrakiler parçayı oradan alabilecek sonraki adımlar.
export interface IslenenParca { adet: number; adimlar: number[]; emirler: number[]; sonrakiler: number[] }
// Aynı istasyondaki önceki adım ve ondan geçip bu adımda daha işlenmemiş adet; dalların birleştiği adımda dal başına.
export interface AyniYerdekiOnceki { isEmriId: number; bekleyen: number }
export async function acikAdimKalanlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, AcikAdimKalani>> {
  const idler = [...new Set(emirIdleri)];
  if (idler.length === 0) return new Map();
  const adetler = new Map((await s.ustEmirlerBul(db, idler)).map((e) => [e.id, e.adet]));
  const carpanlar = new Map((await s.dugumleriGetir(db, idler)).map((d) => [d.isEmriId, Number(d.birimCarpani)]));
  const butun = (await s.isEmirleriGetir(db, idler)).map((i) => ({ ...i, adetCarpani: i.adetCarpani ?? carpanlar.get(i.id) ?? null }));
  const hedefler = await emirlerinAdimAdetleri(db, adetler, butun);
  const acik = butun.filter((i) => i.durum !== 'tamam' && i.durum !== 'iptal');
  const sayaclar = new Map((await s.adimSayaclariGetir(db, acik.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  const izler = grupla(await hataliIzAdimlari(db, [...sayaclar.values()].flatMap((x) => (x.hatali > 0 ? [x.isEmriId] : []))), (x) => x.kokIsEmriId);
  const islenenler = await islenenParcalar(db, acik.flatMap((i) => (i.istasyonId === null ? [] : [i.id])));
  const girenler = topluGirenOkumasi(db, butun);
  const oncekiler = new Map<number, AyniYerdekiOnceki[]>();
  for (const i of acik) {
    const emrin = butun.filter((x) => x.uretimEmriId === i.uretimEmriId);
    // Listesiz emirde parça sıradaki önceki adımdan gelir; adimOnculleri beklenen bağımsız adımları da döndürür.
    for (const onceki of i.istasyonId === null ? [] : adimOnculleri(emrin, i).slice(i.onculler === null ? -1 : 0)) {
      if (onceki.adim.istasyonId !== i.istasyonId) continue;
      const giren = await adimaGiren(db, i.uretimEmriId, emrin, i.onculler === null ? i : { ...i, onculler: i.onculler.filter((o) => o.id === onceki.adim.id) }, undefined, girenler);
      if (giren !== null) oncekiler.set(i.id, [...(oncekiler.get(i.id) ?? []), { isEmriId: onceki.adim.id, bekleyen: adimKalani(giren, sayaclar.get(i.id)) }]);
    }
  }
  return new Map(acik.flatMap((i) => {
    const hedef = hedefler.get(i.uretimEmriId)?.get(i.sira);
    const iz = izler.get(i.id) ?? [];
    return hedef === undefined ? [] : [[i.id, {
      kalan: adimKalani(hedef, sayaclar.get(i.id)), sayilan: { saglam: adimTuketimi(sayaclar.get(i.id)) - (sayaclar.get(i.id)?.hurda ?? 0), hurda: sayaclar.get(i.id)?.hurda ?? 0 }, ...raftakiHatali(iz), bekleyenler: raftakiBekleyenler(iz),
      emirler: [...new Set([i.uretimEmriId, ...iz.flatMap((x) => [x.emirId, ...x.kayitlar.map((k) => k.hedefEmirId)])])],
      islenen: islenenler.get(i.id) ?? null, oncekiler: oncekiler.get(i.id) ?? [],
    }] as const];
  }));
}
async function islenenParcalar(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, IslenenParca>> {
  const aileler = [...grupla(await ayniIsAdimlari(db, isEmriIdleri), (x) => x.isEmriId)]
    .map(([id, aile]) => ({ id, aile, adet: aile.reduce((t, x) => t + x.islenen, 0) })).filter((x) => x.adet > 0);
  if (aileler.length === 0) return new Map();
  const hepsi = grupla(await s.isEmirleriGetir(db, [...new Set(aileler.flatMap((x) => x.aile.map((a) => a.emirId)))]), (i) => i.uretimEmriId);
  const ardillar = new Map(aileler.map((x) => [x.id, [...new Set(x.aile.flatMap((a) => adimArdillari(hepsi.get(a.emirId) ?? [], a.adimId)))]]));
  // Sonraki adımın kolu, tekrarı ve hurda kararı da parçayı buradan alabilir.
  const sonrakiAileler = grupla(await ayniIsAdimlari(db, [...ardillar.values()].flat()), (x) => x.isEmriId);
  return new Map(aileler.map(({ id, aile, adet }) => {
    const adimlar = aile.map((a) => a.adimId), kendi = new Set(adimlar);
    const sonraki = ardillar.get(id)!.flatMap((x) => sonrakiAileler.get(x) ?? []).filter((a) => !kendi.has(a.adimId));
    return [id, { adet, adimlar, emirler: [...new Set([...aile, ...sonraki].map((a) => a.emirId))], sonrakiler: [...new Set(sonraki.flatMap((a) => [a.adimId, ...a.kaliteAdimlari]))] }];
  }));
}

async function fasonTahminleri(
  butun: readonly IsEmriSatiri[], emirler: ReadonlyMap<number, { malzemeNo: number | null; adet: number }>, adimAdedi: ReadonlyMap<number, ReadonlyMap<number, number>>, fasonTahmini: FasonTahmini,
): Promise<Map<string, number | null>> {
  const sorulacak = butun.filter((x) => x.fasonFirmaId !== null && x.terminGun === null && x.durum !== 'tamam' && emirler.get(x.uretimEmriId)?.malzemeNo != null);
  const cevap = sorulacak.length === 0 ? [] : await fasonTahmini(sorulacak.map((x) => ({
    malzemeNo: emirler.get(x.uretimEmriId)!.malzemeNo!, operasyonTipiId: x.operasyonTipiId, firmaId: x.fasonFirmaId!,
    adet: adimAdedi.get(x.uretimEmriId)?.get(x.sira) ?? emirler.get(x.uretimEmriId)!.adet,
  })));
  return new Map(sorulacak.map((x, n) => [`${x.uretimEmriId}|${x.sira}`, cevap[n] ?? null]));
}

// 3257 a: siparişteki teslim günü, malzeme gelişiyle aynı biçimde o günün sabahı 08:00 (tesis saati) dönüş sayılır.
async function fasonSiparisGelisleri(butun: readonly IsEmriSatiri[], fasonSiparisTermini: FasonSiparisTermini): Promise<Map<number, number>> {
  const acik = butun.filter((x) => x.durum !== 'tamam').map((x) => x.id);
  if (acik.length === 0) return new Map();
  const adimlar = new Map(butun.map((x) => [x.id, x]));
  // 3708: kaynağında muayene ve kontrolsüz seçimde sonraki adım fasonsa parça TMI'ye dönmez; dönüş payı eklenmez.
  const sonrakiFason = (x: { uretimEmriId: number; sira: number }): boolean => {
    const sonraki = butun.filter((y) => y.uretimEmriId === x.uretimEmriId && y.sira > x.sira && y.tur === 'rota').sort((a, b) => a.sira - b.sira)[0];
    return sonraki !== undefined && fasonMu(sonraki);
  };
  return new Map([...await fasonSiparisTermini(acik)].map(([id, gun]) => {
    const adim = adimlar.get(id);
    return [id, tesisGunBasi(gun) + (adim === undefined ? FASON_DONUS_SAATI_MS : fasonDonusPayiMs(adim.kontrolTuru, sonrakiFason(adim), FASON_DONUS_SAATI_MS))];
  }));
}

// 5217: emrin sonundaki fason ve dış kontrol adımları; canlı plan emrin bitişini bunların dönüşüyle bilir. İç işi kalmamış emir de gelir.
export interface EmirSonu extends Pick<s.DisIsliEmir, 'emirNo' | 'malzemeNo' | 'adet' | 'teslim' | 'oncelik' | 'kaynakRotaRevizyonId' | 'siparisSatiriId'> {
  uretimEmriId: number; isEmriId: number; opNo: number;
  // Zincirin beklediği, plana giren açık işler.
  oncullerIdleri: number[];
  // Emrin bitmiş adımları.
  bitenIdleri: number[];
  // Zincirin en az bir adımının parçası firmada.
  zincirdeGiden: boolean;
  // Zincirin dış adımları, son adım başta.
  zincirIdleri: number[];
  izi: string;
  adimlar: readonly (DisZincirAdimi & { opNo: number })[];
}
export async function emirSonlari(
  db: Db, secenek: { taslakDahil?: boolean; fasonTahmini?: FasonTahmini; fasonSiparisTermini?: FasonSiparisTermini } = {},
): Promise<EmirSonu[]> {
  const emirler = new Map((await s.disIsliEmirler(db, secenek.taslakDahil ?? false)).map((e) => [e.id, e]));
  if (emirler.size === 0) return [];
  const hepsi = grupla(await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, [...emirler.keys()]), (i) => i.uretimEmriId), (i) => i.uretimEmriId);
  const bos = { gidis: null, siparisGelisi: null, tahminGun: null };
  const sonlu = new Set([...hepsi].flatMap(([id, l]) => (sondakiDisAdimlar(l.map((x) => ({ ...x, ...bos }))).length > 0 ? [id] : [])));
  if (sonlu.size === 0) return [];
  const butun = [...hepsi].flatMap(([id, l]) => (sonlu.has(id) ? l : [])), kalan = [...sonlu].map((id) => emirler.get(id)!);
  const adimAdedi = await emirlerinAdimAdetleri(db, new Map(kalan.map((e) => [e.id, e.adet])), butun);
  const tahminler = secenek.fasonTahmini ? await fasonTahminleri(butun, emirler, adimAdedi, secenek.fasonTahmini) : new Map<string, number | null>();
  const gelisler = secenek.fasonSiparisTermini ? await fasonSiparisGelisleri(butun, secenek.fasonSiparisTermini) : new Map<number, number>();
  const gidisler = await tamGidisler(db, adimAdedi, butun);
  return kalan.flatMap((e) => {
    const adimlar = hepsi.get(e.id)!.map((x) => {
      const gidis = gidisler.get(x.id);
      return { ...x, gidis: gidis === undefined ? null : Date.parse(gidis), siparisGelisi: gelisler.get(x.id) ?? null, tahminGun: tahminler.get(`${e.id}|${x.sira}`) ?? null };
    });
    // Bütün parçası hurda olan emrin dışarıda bekleyeni yoktur.
    return sondakiDisAdimlar(adimlar).filter((son) => (adimAdedi.get(e.id)?.get(son.sira) ?? e.adet) > 0).map((son): EmirSonu => ({
      uretimEmriId: e.id, emirNo: e.emirNo, malzemeNo: e.malzemeNo, adet: e.adet, teslim: e.teslim, oncelik: e.oncelik, kaynakRotaRevizyonId: e.kaynakRotaRevizyonId,
      siparisSatiriId: e.siparisSatiriId, isEmriId: son.id, opNo: son.opNo, oncullerIdleri: disZincir(adimlar, son).onculler.map((x) => x.id), bitenIdleri: adimlar.filter(bittiMi).map((x) => x.id), zincirIdleri: disZincir(adimlar, son).zincir.map((x) => x.id),
      zincirdeGiden: disZincir(adimlar, son).zincir.some((x) => x.gidis !== null), izi: disZincirIzi(adimlar, son), adimlar,
    }));
  });
}
// Kayıtsız dönüş: gün sayısından (disDonus). bitisi: plana giren işin plandaki bitişi (ms).
export const emirSonuDonusu = (x: Pick<EmirSonu, 'adimlar' | 'isEmriId'>, bitisi: (isEmriId: number) => number | null, simdi: number, varsayilanGun?: number) =>
  disDonus(x.adimlar, x.adimlar.find((y) => y.id === x.isEmriId)!, bitisi, simdi, varsayilanGun);

async function acikAdimlar<R extends number | null>(
  db: Db, taslakDahil: boolean, revizyonUyar: (r: number | null) => r is R, fasonTahmini?: FasonTahmini, fasonSiparisTermini?: FasonSiparisTermini, fasonGun?: number, muayeneDahil = false,
): Promise<(Omit<PlanIsEmri, 'kaynakRotaRevizyonId'> & { kaynakRotaRevizyonId: R })[]> {
  // 1208: otomatik GKK plana girmez (fason adımı gibi): kaynaksız ve süresizdir, girse ardılını bekletirdi; fasonun beklemesi ardıla geçer.
  // 4194 a: otomatik muayene de girmez (istasyonu olsa da kapasite aranmaz); süresi fasonun beklemesiyle ardıla geçer (fasonBeklemesi).
  // 4298: rotadan gelen dış kontrol adımı da girmez (kaynaksız, süresiz); günü fasonun beklemesine eklenir.
  const satirlar = (await s.planlanacakIsEmirleriGetir(db, taslakDahil)).filter((i) => terminaleGiderMi(i) || (muayeneDahil && bizdeMuayeneMi(i)));
  const emirIdleri = [...new Set(satirlar.map((i) => i.emir.id))];
  const butun = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirIdleri), (i) => i.uretimEmriId);
  const adetler = new Map(satirlar.map((i) => [i.emir.id, i.emir.adet]));
  const adimAdedi = await emirlerinAdimAdetleri(db, adetler, butun);
  // Termini olmayan bitmemiş fason adımlar tek çağrıda sorulur; anahtar emir ve sıra.
  const tahminler = fasonTahmini ? await fasonTahminleri(butun, new Map(satirlar.map((i) => [i.emir.id, i.emir])), adimAdedi, fasonTahmini) : new Map<string, number | null>();
  const siparisGelisleri = fasonSiparisTermini ? await fasonSiparisGelisleri(butun, fasonSiparisTermini) : new Map<number, number>();
  const simdi = Date.now();
  const calisanlar = satirlar.filter((i) => i.durum === 'calisiyor').map((i) => i.id);
  const islenen = await s.islenenAdetleriGetir(db, calisanlar);
  const kurulumOlaylari = await s.kurulumOlaylariGetir(db, calisanlar);
  const fiili = new Map<number, number[]>();
  for (const k of await s.acikMakineleriGetir(db, calisanlar)) fiili.set(k.isEmriId, [...(fiili.get(k.isEmriId) ?? []), k.makineId]);
  const fiiliMakine = (i: { id: number; makineId: number | null }): number | undefined => {
    const m = fiili.get(i.id);
    return m === undefined ? undefined : i.makineId !== null && m.includes(i.makineId) ? i.makineId : m[0];
  };
  const plandaki = new Set(satirlar.map((i) => i.id));
  const kimlikler = new Map(satirlar.length === 0 ? [] : (await s.isEmriOperasyonlari(db, satirlar.map((i) => i.id))).map((r) => [r.isEmriId, r.operasyonId]));
  const rotali = satirlar.filter((i) => i.emir.kaynakRotaRevizyonId !== null);
  const kodlar = new Map<number, { kod: string; ad: string } | null>();
  if (operasyonKoduCozucusu && rotali.length > 0) {
    const cevap = await operasyonKoduCozucusu(db, rotali.map((i) => ({ revizyonId: i.emir.kaynakRotaRevizyonId!, operasyonId: kimlikler.get(i.id) ?? null, opNo: i.opNo })));
    rotali.forEach((i, n) => kodlar.set(i.id, cevap[n] ?? null));
  }
  // Bekleme bir öncülün yolunda aranır: adım yalnız o öncülü bekliyormuş gibi okunur.
  const fasonOnculleri = (emrin: IsEmriSatiri[], i: IsEmriSatiri): NonNullable<PlanIsEmri['fasonOnculleri']> => adimOnculleri(emrin, i).flatMap((o) => {
    const l = i.onculler == null ? [{ id: o.adim.id, tur: o.tur, devirAdedi: o.devirAdedi }] : i.onculler.filter((x) => x.id === o.adim.id);
    const tekli = { ...i, onculler: l }, dal = emrin.map((x) => (x.id === i.id ? tekli : x));
    const tahmin = (x: { sira: number }) => tahminler.get(`${i.uretimEmriId}|${x.sira}`) ?? null, gelis = (x: { id?: number }) => (x.id === undefined ? null : siparisGelisleri.get(x.id) ?? null);
    const sure = (bitenKalani: boolean) => motorFasonBeklemesi(dal, i.sira, tahmin, simdi, gelis, fasonGun, bitenKalani);
    const gun = sure(false);
    if (gun <= 0) return [];
    const muayeneGun = muayeneBeklemesi(dal, i.sira, simdi, fasonGun, tahmin, gelis);
    const onundeki: (number | null)[] = plandakiOnculler(dal, tekli, plandaki).map((x) => x.isEmriId);
    const gecilen = planaGirmeyenler(dal, tekli, plandaki);
    return onundeki.length === 0 ? [{ isEmriId: null as number | null, gun: sure(true), muayeneGun, gecilen }] : onundeki.map((isEmriId) => ({ isEmriId, gun, muayeneGun, gecilen }));
  });
  return satirlar.flatMap((i) => {
    const e = i.emir;
    const revizyon = e.kaynakRotaRevizyonId;
    if (e.malzemeNo === null || !revizyonUyar(revizyon)) return [];
    const emrin = butun.filter((x) => x.uretimEmriId === e.id);
    // Öncül listesi olmayan bağımsız adım sırasındaki öncekini beklemez; listesi olan (alt parçanın ilk işi) listesindekini bekler (5789).
    const motorBekleGun = i.bagimlilik === 'bagimsiz' && i.onculler == null ? 0 : motorFasonBeklemesi(emrin, i.sira, (x) => tahminler.get(`${e.id}|${x.sira}`) ?? null, simdi, (x) => (x.id === undefined ? null : siparisGelisleri.get(x.id) ?? null), fasonGun);
    const fasonlu = motorBekleGun > 0 ? fasonOnculleri(emrin, i) : [];
    const makine = fiiliMakine(i);
    const kaynak: AtanabilirKaynak | null = i.makineId !== null ? { tur: 'makine', id: i.makineId } : i.kisiId !== null ? { tur: 'kisi', id: i.kisiId } : null;
    return [{
      id: i.id, uretimEmriId: e.id, emirNo: e.emirNo, malzemeNo: e.malzemeNo, adet: e.adet, teslim: e.teslim, oncelik: e.oncelik, acilma: e.acilma, baslangic: e.baslangic,
      kaynakRotaRevizyonId: revizyon, ustEmirId: e.ustEmirId, bolunmeSira: e.bolunmeSira, birlesmeOpNo: e.birlesmeOpNo, tur: i.tur, emirTuru: e.emirTuru,
      siparisSatiriId: e.siparisSatiriId, adimAdedi: adimAdedi.get(e.id)?.get(i.sira) ?? e.adet,
      ...(adimAdedi.get(e.id)?.get(i.sira) === 0 ? { hedefiSifirlayanOp: hedefiSifirlayanOp(butun.filter((x) => x.uretimEmriId === e.id), i) } : {}),
      sira: i.sira, opNo: i.opNo, ad: i.ad, operasyonTipiId: i.operasyonTipiId, operasyonId: kimlikler.get(i.id) ?? null, operasyon: kodlar.get(i.id) ?? null, kaynak, istasyonId: i.istasyonId, ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk, cevrimdeParca: i.cevrimdeParca, bagimlilik: i.bagimlilik,
      devirAdedi: i.devirAdedi, onculler: plandakiOnculler(butun.filter((x) => x.uretimEmriId === e.id), i, plandaki), dal: i.dal,
      durum: e.durum === 'taslak' ? 'taslak' : e.baslamis ? 'basladi' : 'planli', adimDurumu: i.durum, ekAciklama: i.ekAciklama,
      fasonBekleGun: fasonBeklemesi(butun.filter((x) => x.uretimEmriId === e.id), i.sira, (x) => tahminler.get(`${e.id}|${x.sira}`) ?? null, simdi,
        (x) => (x.id === undefined ? null : siparisGelisleri.get(x.id) ?? null), fasonGun),
      muayeneBekleGun: muayeneBeklemesi(emrin, i.sira, simdi, fasonGun, (x) => tahminler.get(`${e.id}|${x.sira}`) ?? null, (x) => (x.id === undefined ? null : siparisGelisleri.get(x.id) ?? null)),
      motorBekleGun,
      ...(fasonlu.length === 0 ? {} : { fasonOnculleri: fasonlu }),
      ...(i.durum === 'calisiyor' ? { adimBaslama: i.baslama, islenenAdet: islenen.get(i.id)?.adet ?? 0, sonSayimAni: islenen.get(i.id)?.sonAn ?? null, sonKurulumAni: adimSonKurulumAni(i.baslama, kurulumOlaylari.get(i.id) ?? []) } : {}),
      ...(makine === undefined ? {} : { fiiliMakineId: makine }),
    }];
  });
}

// 1248 a: plan satırının öncülleri. Bitmiş öncül düşer; plana girmeyen bitmemiş öncül (fason, otomatik GKK) yerine onun öncülleri gelir,
// bağ türü planın gördüğü adımın kendi bağıdır. Fasonun beklemesi fasonBekleGun'dedir.
function plandakiOnculler(emrin: readonly IsEmriSatiri[], adim: IsEmriSatiri, plandaki: ReadonlySet<number>): NonNullable<PlanIsEmri['onculler']> {
  const sonuc: NonNullable<PlanIsEmri['onculler']> = [];
  const coz = (a: IsEmriSatiri, bag: { tur: OnculTuru; devirAdedi: number | null } | null, gorulen: Set<number>): void => {
    for (const o of adimOnculleri(emrin, a)) {
      if (gorulen.has(o.adim.id) || o.adim.durum === 'tamam') continue;
      gorulen.add(o.adim.id);
      const tur = bag ?? { tur: o.tur, devirAdedi: o.devirAdedi };
      if (plandaki.has(o.adim.id)) { if (!sonuc.some((x) => x.isEmriId === o.adim.id)) sonuc.push({ isEmriId: o.adim.id, ...tur }); } else coz(o.adim, tur, gorulen);
    }
  };
  coz(adim, null, new Set());
  return sonuc;
}
// plandakiOnculler'in atladığı bitmemiş adımların OP numaraları.
function planaGirmeyenler(emrin: readonly IsEmriSatiri[], adim: IsEmriSatiri, plandaki: ReadonlySet<number>): number[] {
  const sonuc = new Map<number, number>();
  const coz = (a: IsEmriSatiri): void => {
    for (const { adim: x } of adimOnculleri(emrin, a)) {
      if (x.durum === 'tamam' || plandaki.has(x.id) || sonuc.has(x.id)) continue;
      sonuc.set(x.id, x.opNo);
      coz(x);
    }
  };
  coz(adim);
  return [...sonuc.values()];
}

// İş emrine kopyalanan kontrol listesi (emir açılırken rotanın talimatından); Arkon paketi rotanın bugünkü talimatı yerine bunu gösterir.
// Listesi olmayan iş emri haritada yoktur.
export type KontrolMaddesi = { sira: number; ad: string; aciklama: string | null; asama: TalimatAsamasi };
export async function isEmriKontrolListesi(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, KontrolMaddesi[]>> {
  const tekil = [...new Set(isEmriIdleri)];
  const harita = new Map<number, KontrolMaddesi[]>();
  if (tekil.length === 0) return harita;
  for (const r of await s.kontrolListesiGetir(db, tekil)) {
    harita.set(r.isEmriId, [...(harita.get(r.isEmriId) ?? []), { sira: r.sira, ad: r.ad, aciklama: r.aciklama, asama: r.asama }]);
  }
  return harita;
}

export async function emirNolari(db: Db, idler: readonly number[]): Promise<Map<number, string>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await s.emirNolariGetir(db, tekil)).map((r) => [r.id, r.emirNo]));
}

export async function emirParcalari(db: Db, idler: readonly number[]): Promise<Map<number, { emirNo: string; parcaNo: string; parcaAd: string }>> {
  const tekil = [...new Set(idler)];
  return tekil.length === 0 ? new Map() : new Map((await s.emirParcalariGetir(db, tekil)).map(({ id, ...r }) => [id, r]));
}

export interface IsEmriOzeti {
  id: number;
  uretimEmriId: number;
  emirNo: string;
  opNo: number;
  ad: string;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  // Fason iş emrinde ve kaynak atanmamışken null.
  istasyonId: number | null;
  kaynak: { tur: IsEmriKaynakTuru; id: number } | null;
  // Fason adım; firması seçilmemişse kaynak null'dır.
  fason: boolean;
}

export async function isEmriOzeti(db: Db, id: number): Promise<IsEmriOzeti | null> {
  return (await isEmriOzetleri(db, [id])).get(id) ?? null;
}

// isEmriOzeti'nin toplu sürümü: kimlik sayısından bağımsız iki sorgu (iş emirleri, emir numaraları). Boş dizide sorgu atılmaz;
// yinelenen kimlik tek kayıt, olmayan (silinmiş) kimlik haritada yok.
export async function isEmriOzetleri(db: Db, idler: readonly number[]): Promise<Map<number, IsEmriOzeti>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  const satirlar = await s.isEmirleriBul(db, tekil);
  const nolar = await emirNolari(db, satirlar.map((i) => i.uretimEmriId));
  return new Map(satirlar.map((i) => {
    const tur = kaynakTuru(i);
    const kaynakId = i.fasonFirmaId ?? i.makineId ?? i.kisiId;
    return [i.id, {
      id: i.id, uretimEmriId: i.uretimEmriId, emirNo: nolar.get(i.uretimEmriId) ?? '', opNo: i.opNo, ad: i.ad, durum: i.durum, istasyonId: i.istasyonId,
      kaynak: tur === null || kaynakId === null ? null : { tur, id: kaynakId }, fason: fasonMu(i),
    }];
  }));
}

// 3346: SmartES gönderim rozeti için emirlerin adımları ve emrin durumu; iki sorgu, yetki denetlemez. Fason adım SmartES'e gitmez.
export interface EmirAdimi {
  isEmriId: number;
  uretimEmriId: number;
  opNo: number;
  ad: string;
  durum: IsEmriSatiri['durum'];
  istasyonId: number | null;
  fason: boolean;
  // 3705: adımın kendi operasyon tipi (zorunlu alan); rotasız ve plan dışı adımda da dolu.
  operasyonTipiId: number;
  emirDurumu: UstEmirSatiri['durum'];
  // Plan ve dış sistem adımı yürütmez: kontrol adımı ya da arşiv, üst kayıt ve ürünsüz emir (planlanacakIsEmirleri kümesi dışında).
  planDisi: boolean;
  rotasiz: boolean;
  // 1248 a: öncül listeli adımda öncüllerin iş emri kimlikleri (boş: dal başı); listesiz (eski) adımda null, önceki sıra öncüldür.
  onculIsEmriIdleri: number[] | null;
}
export async function emirAdimlari(db: Db, emirIdleri: readonly number[]): Promise<EmirAdimi[]> {
  const tekil = [...new Set(emirIdleri)];
  if (tekil.length === 0) return [];
  const emirler = new Map((await s.ustEmirlerBul(db, tekil)).map((e) => [e.id, e]));
  if (emirler.size === 0) return [];
  return (await s.isEmirleriGetir(db, [...emirler.keys()])).map((i) => ({ i, e: emirler.get(i.uretimEmriId)! })).map(({ i, e }) => ({
    isEmriId: i.id, uretimEmriId: i.uretimEmriId, opNo: i.opNo, ad: i.ad, durum: i.durum, istasyonId: i.istasyonId,
    fason: i.fasonFirmaId !== null || i.fasonFirmasiz, operasyonTipiId: i.operasyonTipiId, emirDurumu: e.durum,
    planDisi: kontrolAdimiMi(i) || e.arsiv || e.ustKayit || e.malzemeNo === null, rotasiz: e.kaynakRotaRevizyonId === null,
    onculIsEmriIdleri: i.onculler === null ? null : i.onculler.map((o) => o.id),
  }));
}

export interface MalzemeIhtiyaci {
  malzemeNo: number;
  opNo: number;
  // Brüt ihtiyaç, dört haneye yuvarlanmış ondalık metin. Stoktan düşülmüş (net) ihtiyaç stok ve plan tarafındadır.
  brut: string;
}

// Emrin kendi iş emri kopyasından brüt malzeme ihtiyacı (EK "Malzeme ihtiyacı"); emir yoksa ya da arşivdeki eski emirse null.
// hatalilar: adimdakiPay'deki gibi.
export async function emirMalzemeIhtiyaci(db: Db, emirId: number, hatalilar = HATALISIZ): Promise<MalzemeIhtiyaci[] | null> {
  return (await emirlerinMalzemeIhtiyaci(db, [emirId], undefined, false, hatalilar)).get(emirId) ?? null;
}
// Toplu okuma: emir sayısından bağımsız dört sorgu (stok özeti her açık emri sayar; yük testi 2026-10-18). Ürün kartı olmayan ya da
// bulunmayan emirde null. 4474: adetler verilirse emrin adedi yerine o adetle hesaplanır (adet değişiminin ön izlemesi; kayıt yazılmaz).
export async function emirlerinMalzemeIhtiyaci(db: Db, emirIdleri: readonly number[], adetler?: ReadonlyMap<number, number>, firesiz = false, hatalilar = HATALISIZ): Promise<Map<number, MalzemeIhtiyaci[] | null>> {
  const sonuc = new Map<number, MalzemeIhtiyaci[] | null>(emirIdleri.map((id) => [id, null]));
  const emirler = (await s.ustEmirlerBul(db, [...sonuc.keys()])).filter((e) => e.malzemeNo !== null);
  if (emirler.length === 0) return sonuc;
  const ids = emirler.map((e) => e.id);
  const isEmirleri = await s.isEmirleriGetir(db, ids);
  const bilesenler = await s.bilesenleriGetir(db, isEmirleri.map((i) => i.id));
  const carpanlar = new Map((await s.dugumleriGetir(db, ids)).map((d) => [d.isEmriId, Number(d.birimCarpani)]));
  const agac = await s.altPartilerGetir(db, ids);
  const parcaKollari = grupla(await s.parcaKollariGetir(db, ids), (k) => k.emirId);
  // 5085: tekrar adımından ayrılan kol hatalı adımın işini kendisi yineler; malzemesi üstte bir daha sayılmaz.
  const asillar = new Map((await s.tekrarlarinAsillari(db, isEmirleri.map((i) => i.id))).map((a) => [a.isEmriId, a.asilId]));
  for (const e of emirler) {
    const kendi = isEmirleri.filter((i) => i.uretimEmriId === e.id);
    const isinSirasi = (sira: number): number => { const asil = asillar.get(kendi.find((i) => i.sira === sira)?.id ?? 0); return kendi.find((i) => i.id === asil)?.sira ?? sira; };
    const kendiIdleri = new Set(kendi.map((i) => i.id));
    sonuc.set(e.id, malzemeIhtiyaci(
      ((adetler?.get(e.id) ?? e.adet) + hatalilar.adet) / (e.parcaCarpani ?? 1),
      kendi.map((i) => ({ id: i.id, sira: i.sira, opNo: i.opNo, tur: i.tur, dal: i.dal, firePayiYuzde: firesiz ? 0 : Number(i.firePayiYuzde), onculler: i.onculler, birimCarpani: carpanlar.get(i.id) ?? null })),
      bilesenler.filter((b) => kendiIdleri.has(b.isEmriId)).map((b) => ({ isEmriId: b.isEmriId, malzemeNo: b.malzemeNo, miktar: Number(b.miktar), fireYuzde: firesiz ? 0 : Number(b.fireYuzde) })),
      birlesmeSiralari(dogrudanAltPartiler(agac, e.id).filter((p) => !p.parcaKolu && !hatalilar.kollar.has(p.id)), kendi).map((p) => ({ ...p, bolunmeSira: isinSirasi(p.bolunmeSira) })),
      // Katılmış kolun malzemesi emrin ihtiyacına dönmüştür; açık kolunki kolun kendi ihtiyacıdır.
      parcaKollariYaptigi((parcaKollari.get(e.id) ?? []).filter((k) => k.acik).map((k) => ({ ...k, sira: k.sira === null ? null : isinSirasi(k.sira), siralar: k.siralar.map(isinSirasi) }))),
    ).map((m) => ({ malzemeNo: m.malzemeNo, opNo: m.opNo, brut: m.brut.toFixed(4) })));
  }
  return sonuc;
}
// 5029: sayımın düşeceği ihtiyaç. Fire payı satın alma ve ayırma içindir; sayım yalnız çıkan parçayı ve gerçekten çıkan hurdayı düşer.
export const emirlerinFiresizIhtiyaci = (db: Db, emirIdleri: readonly number[]): Promise<Map<number, MalzemeIhtiyaci[] | null>> =>
  emirlerinMalzemeIhtiyaci(db, emirIdleri, undefined, true);

// Refakat kartlarının sayılanı ve sınırı (Soru 132, 136 a). Kartla verilen malzemeyi stok bilir ve çağırırken verir; bu modül stoku
// okumaz (ADR 0006). sayilan, kartla adımda tüketilen parça (hurda dahil); iş emirsiz emirde ya da adımı bulunmayan emirde harita boştur.
export interface KartSayimi { sayilan: number; sinir: number | null; dagilim: KartDagilimi | null }
export type { KartDagilimi };
export async function refakatKartiSayimlari(
  db: Db, uretimEmriId: number, istasyonId: number | null, kartlar: readonly { id: number; malzemeNo: number | null; verilen: string | null; adet?: number | null; kolda?: number; katildigiOpNo?: number | null }[],
): Promise<Map<number, KartSayimi>> {
  const sonuc = new Map<number, KartSayimi>();
  if (kartlar.length === 0) return sonuc;
  const adimlar = await s.isEmirleriGetir(db, [uretimEmriId]);
  const adim = kartAdimi(adimlar, istasyonId);
  if (adim === null) return sonuc;
  const girdiler = (await s.bilesenleriGetir(db, [adim.id])).map((b) => ({ isEmriId: b.isEmriId, malzemeNo: b.malzemeNo, miktar: Number(b.miktar) }));
  const sayimlar = await s.kartSayimlariGetir(db, uretimEmriId, kartlar.map((k) => k.id));
  const sayim = (kartId: number, isEmriId: number) => sayimlar.find((x) => x.kartId === kartId && x.isEmriId === isEmriId);
  for (const k of kartlar) {
    const sayilan = sayim(k.id, adim.id)?.toplam ?? 0;
    // 4753: katılmış kolun lotu, katıldığı adımdan öncekileri kolda geçmiştir.
    if (k.katildigiOpNo != null && adim.opNo < k.katildigiOpNo) {
      const adet = k.adet ?? null;
      sonuc.set(k.id, { sayilan, sinir: 0, dagilim: adet === null ? null : { adet, saglam: adet, hurda: 0, kolda: 0, islemde: 0 } });
      continue;
    }
    if (k.adet !== undefined && k.adet !== null) {
      sonuc.set(k.id, { sayilan, ...kartDagilimi(k.adet, adimlar, adim.id, (i) => sayim(k.id, i), k.kolda ?? 0) });
      continue;
    }
    sonuc.set(k.id, {
      sayilan, dagilim: null,
      sinir: kartSiniri(adimlar, adim.id, girdiler, { malzemeNo: k.malzemeNo, verilen: k.verilen === null ? null : Number(k.verilen) }, (i) => sayim(k.id, i)?.saglam ?? 0),
    });
  }
  return sonuc;
}

// 5442: emre sabitlenen parça çizimi (talebin çizim önerisi yayındakiyle karşılaştırır).
export async function emrinParcaRevizyonu(db: Db, id: number): Promise<{ kod: string | null; belgeId: number; revizyonId: number } | null> {
  const e = await s.ustEmirBul(db, id);
  return e === null ? null : parcaRevizyonuOf(e);
}
export interface UretimEmriOzeti {
  id: number;
  emirNo: string;
  // Arşivdeki eski (adımsız) emirde null.
  malzemeNo: number | null;
  adet: number;
  durum: EmirDurumu;
  arsiv: boolean;
  oncelik: number;
  baslangic: string | null;
  teslim: string | null;
  // Yalnız bitmiş emirde dolu (son iş emrinin sağlamı); stok tamamlaması çıktıyı bununla girer.
  saglamAdet: number | null;
  // Bölünmüş partide (kol) üst emir; stok kolun refakat kartını üst emrin kartından açar (kart #126).
  ustEmirId: number | null;
  // Kolun üst emirden ayrıldığı adımın sırası; kol değilse null.
  bolunmeSira: number | null;
  // 4309 D2: kesilen alt parça emrinin beslediği emir; stok üretimden girişi önce ona ayırır. Bağsız emirde null.
  besledigiEmirId: number | null;
  // Bitmemiş ilk iş emri; iş emirsiz ya da bitmiş emirde null.
  siradakiIsEmriId: number | null;
  // Emrin açıldığı rota revizyonu; rotasız emirde null. Statü revizyona aittir.
  kaynakRotaRevizyonId: number | null;
  // Bağlı sipariş satırı; satırsız emirde null (Proje maliyet geliri satırdan okur, 226 a).
  siparisSatiriId: number | null;
  // 3755: emre sabitlenmiş teknik resim revizyon kodu; sabitlenmemişse null (Markalama tanımı revizyona göre seçer, 3788).
  parcaRevizyonKodu: string | null;
  // 4298: 'rota' emirde fason dönüşü her zaman TMI girişidir; stok gidişin kaynağını buna göre seçer.
  kontrolModeli: KontrolModeli;
  // 4391: partilere dağıtılmış ana emir (4282); iş yaratan bağ (talep, elle rezerv) üst kayda kurulmaz.
  ustKayit: boolean;
}

// 335: üretimden giriş fişine giren hurda (stok ve Logo okur). Emrin bütün adımlarındaki net hurda adedi, düzeltmeler düşülmüş; yalnız
// mamul ve yarı mamul kartlı emir döner, birim kartta yoksa null. Net hurda 0 olan emir de döner: düzeltmeyle sıfırlanan satır güncellensin.
// Yetki denetlemez, çağıran korur.
export interface EmirHurdasi { uretimEmriId: number; malzemeId: number; stokKodu: string; tur: 'mamul' | 'yarimamul'; birim: string | null; hurdaAdet: number }
export async function emirHurdalari(db: Db, emirIdleri: readonly number[]): Promise<EmirHurdasi[]> {
  if (emirIdleri.length === 0) return [];
  const satirlar = await s.kartliEmirHurdalari(db, emirIdleri);
  const kartlar = await malzemeOzetleri(db, satirlar.map((r) => r.malzemeNo));
  return satirlar.flatMap((r) => {
    const k = kartlar.get(r.malzemeNo);
    if (!k || (k.tur !== 'mamul' && k.tur !== 'yarimamul')) return [];
    return [{ uretimEmriId: r.uretimEmriId, malzemeId: r.malzemeNo, stokKodu: k.kod, tur: k.tur, birim: k.birim, hurdaAdet: r.hurda }];
  });
}

export async function uretimEmriOzeti(db: Db, id: number): Promise<UretimEmriOzeti | null> {
  const e = await s.ustEmirBul(db, id);
  return e === null ? null : emrinOzeti(e, await s.isEmirleriGetir(db, [id]));
}
// Toplu biçimi: emir sayısından bağımsız iki okuma. Bulunamayan emir haritada yoktur.
export async function uretimEmriOzetleri(db: Db, idler: readonly number[]): Promise<Map<number, UretimEmriOzeti>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  const emirler = await s.ustEmirlerBul(db, tekil);
  const adimlar = grupla(await s.isEmirleriGetir(db, tekil), (i) => i.uretimEmriId);
  return new Map(emirler.map((e) => [e.id, emrinOzeti(e, adimlar.get(e.id) ?? [])]));
}
function emrinOzeti(e: s.UstEmirSatiri, kendi: readonly IsEmriSatiri[]): UretimEmriOzeti {
  return {
    id: e.id, emirNo: e.emirNo, malzemeNo: e.malzemeNo, adet: e.adet, durum: gorunenDurum(e.durum, kendi.some((i) => i.durum !== 'bekliyor')),
    arsiv: e.arsiv, oncelik: e.oncelik, baslangic: e.baslangic, teslim: e.teslim, saglamAdet: e.saglamAdet, siradakiIsEmriId: siradakiIsEmri(kendi)?.id ?? null,
    kaynakRotaRevizyonId: e.kaynakRotaRevizyonId, siparisSatiriId: e.siparisSatiriId, ustEmirId: e.ustEmirId, bolunmeSira: e.bolunmeSira, besledigiEmirId: e.besledigiEmirId,
    parcaRevizyonKodu: e.parcaRevizyonKodu, kontrolModeli: e.kontrolModeli, ustKayit: e.ustKayit,
  };
}

export interface FasonHareketiOzeti {
  id: number;
  isEmriId: number;
  uretimEmriId: number;
  // Firması seçilmeden giden parçada null.
  firmaId: number | null;
  yon: 'gidis' | 'donus';
  // Gidişte gönderilen, dönüşte sağlam dönen adet.
  adet: number;
  hurdaAdet: number | null;
  zaman: string;
}

// 4697 D2: `oncullu`, sunucunun teslimsiz başlatmayı geçirebileceği (öncülü olan) adımlardır; terminal etiket penceresini buna göre açar.
// 3703: terminal mal kabul adımı fason dönüşü mü ara stok mu bilsin diye, adım düzeyinde: adımın öncülü (otomatik GKK atlanarak) bitmemiş bir fason
// adımsa o adım fason dönüşüdür; aynı emirde başka yerde açık fason adım olması yetmez. Dönen küme fason dönüşü adımların iş emri kimlikleridir. Okuma; yetki denetlemez.
export async function adimOnculBilgileri(db: Db, isler: readonly { id: number; uretimEmriId: number }[]): Promise<{ fasonDonusu: Set<number>; oncullu: Set<number> }> {
  const oncullu = new Set<number>();
  if (isler.length === 0) return { fasonDonusu: new Set(), oncullu };
  const hepsi = await s.isEmirleriGetir(db, [...new Set(isler.map((x) => x.uretimEmriId))]);
  const sonuc = new Set<number>();
  for (const { id } of isler) {
    const adim = hepsi.find((x) => x.id === id);
    if (adim === undefined) continue;
    const emrin = hepsi.filter((x) => x.uretimEmriId === adim.uretimEmriId);
    const gorulen = new Set<number>();
    const fasonOncul = (a: typeof adim): boolean => adimOnculleri(emrin, a).some((o) => {
      if (gorulen.has(o.adim.id)) return false;
      gorulen.add(o.adim.id);
      // 4298: rotadaki dış kontrol adımı (GKK ya da muayene) da atlanır: parça fasondan onun ardındaki adıma döner.
      return otomatikGkkMi(o.adim) || o.adim.kontrolDisi ? fasonOncul(o.adim) : fasonMu(o.adim) && o.adim.durum !== 'tamam';
    });
    if (adimOnculleri(emrin, adim).length > 0) oncullu.add(id);
    if (fasonOncul(adim)) sonuc.add(id);
  }
  return { fasonDonusu: sonuc, oncullu };
}

export type FasonIsEmri = s.FasonIsEmri;
export const fasonIsEmirleri = (db: Db): Promise<FasonIsEmri[]> => s.fasonIsEmirleri(db);

// Sevkiyat Tüm işler (960) fason gidiş adayı: sırası gelmiş mi ve gidebilecek adet (adıma giren, ilk adımda emir adedi; gönderilen düşülmez).
// Gidiş kaydıyla aynı hesap (fasonBaglami); kilit almaz, okuma anının değeridir.
// donen ve hurda firmadan çıkan adettir (sonraki firmaya aktarım dahil).
export interface FasonGonderimi { siradaki: boolean; gonderilebilir: number; gonderilen: number; donen: number; hurda: number }
export async function fasonGonderimleri(db: Db, isler: readonly { isEmriId: number; uretimEmriId: number; adet: number }[]): Promise<Map<number, FasonGonderimi>> {
  const sonuc = new Map<number, FasonGonderimi>();
  if (isler.length === 0) return sonuc;
  const hepsi = await s.isEmirleriGetir(db, [...new Set(isler.map((x) => x.uretimEmriId))]);
  const adimlar = grupla(hepsi, (i) => i.uretimEmriId);
  const okuma = topluGirenOkumasi(db, hepsi);
  for (const x of isler) {
    const emrin = adimlar.get(x.uretimEmriId) ?? [];
    const isEmri = emrin.find((i) => i.id === x.isEmriId);
    if (isEmri === undefined) continue;
    const { gonderilen, donenSaglam: donen, donenHurda: hurda } = fasonOzeti(await okuma.fasonHareketleri(x.isEmriId));
    sonuc.set(x.isEmriId, {
      siradaki: await fasonSirasinda(db, (await okuma.kontrolModeli(x.uretimEmriId)) ?? 'eski', emrin, isEmri, okuma), gonderilen, donen, hurda,
      gonderilebilir: (await adimaGiren(db, x.uretimEmriId, emrin, isEmri, undefined, okuma)) ?? await emirdenGiren(db, { id: x.uretimEmriId, adet: x.adet }, emrin, isEmri, okuma),
    });
  }
  return sonuc;
}
// 4827: fasona gönderilebilenden fazla giden adımlar; aşmayan adım haritada yoktur. Hesap gidişin denetimiyle aynıdır. Onay, aşımı bilerek
// yazan geçiştir; önceki adımın sağlamı sonradan düşürüldüyse onay yoktur. Partilere dağıtılmış emrin adedi partilerindedir, ölçülmez.
export async function fasonGidisFazlalari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, FasonGidisFazlasi>> {
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return new Map();
  const giden = new Set((await s.fasonHareketleriGetir(db, idler)).map((h) => h.isEmriId));
  const isler = giden.size === 0 ? [] : (await s.isEmirleriBul(db, [...giden])).filter((i) => fasonMu(i));
  const emirler = new Map((isler.length === 0 ? [] : await s.ustEmirlerBul(db, [...new Set(isler.map((i) => i.uretimEmriId))])).map((e) => [e.id, e]));
  const gonderim = await fasonGonderimleri(db, isler.flatMap((i) => {
    const e = emirler.get(i.uretimEmriId);
    return e === undefined || e.ustKayit ? [] : [{ isEmriId: i.id, uretimEmriId: e.id, adet: e.adet }];
  }));
  const asan = [...gonderim].flatMap(([id, g]) => { const fazla = fasonGidisFazlasi(g); return fazla === 0 ? [] : [{ id, g, fazla }]; });
  const onaylar = await s.fasonGidisOnaylari(db, asan.map((x) => x.id));
  const kisiler = await kisiAdlari(db, [...new Set([...onaylar.values()].map((o) => o.kisiId))]);
  return new Map(asan.map(({ id, g, fazla }) => {
    const o = onaylar.get(id);
    return [id, { gonderilebilir: g.gonderilebilir, giden: g.gonderilen, fazla, onay: o === undefined ? null : { kisiAd: kisiler.get(o.kisiId) ?? null, zaman: o.zaman } }];
  }));
}
// 4394 D3: Üretim akışındaki fason satırının sayaçları (gidişle aynı hesap, fasonGonderimleri) ve dönen sağlam. Kilit almaz.
export async function fasonSayaclari(
  db: Db, isler: readonly { isEmriId: number; uretimEmriId: number; adet: number }[],
): Promise<Map<number, { gonderilebilir: number; gonderilen: number; donen: number }>> {
  const gonderim = await fasonGonderimleri(db, isler);
  const hareketler = grupla(await s.fasonHareketleriGetir(db, isler.map((x) => x.isEmriId)), (h) => h.isEmriId);
  return new Map([...gonderim].map(([id, g]) => [id, {
    gonderilebilir: g.gonderilebilir, gonderilen: g.gonderilen, donen: fasonOzeti(hareketler.get(id) ?? []).donenSaglam,
  }]));
}
// Fason iş emri belgesi (FİE, 960): depo çıkışında basılır, kabul penceresi aynı belgeyle açılır. Şartname kütüphanesi ve emre
// dondurulmuş resim revizyonu henüz yok; ikisi de null gelir, sıfır ya da güncel revizyon yazılmaz. Fason olmayan adımda null.
export interface FasonIsEmriBelgesi {
  emir: { id: number; emirNo: string; urun: { kod: string; ad: string }; adet: number; teslim: string | null };
  adim: { isEmriId: number; opNo: number; ad: string; terminGun: number | null };
  firma: { id: number; kod: string | null; ad: string | null };
  gonderilen: number; gonderilebilir: number;
  sartnameId: null; resimRevizyonId: null;
  qr: string;
}
export async function fasonIsEmriBelgesi(db: Db, isEmriId: number): Promise<FasonIsEmriBelgesi | null> {
  const isEmri = await s.isEmriBul(db, isEmriId);
  if (isEmri?.fasonFirmasiz === true) throw cakisma(FASON_FIRMA_BEKLENIYOR);
  if (isEmri === null || isEmri.fasonFirmaId === null) return null;
  const e = await s.ustEmirBul(db, isEmri.uretimEmriId);
  if (e === null) return null;
  const ihlal = refakatIhlali(e.durum);
  if (ihlal !== null) throw cakisma(ihlal);
  const hepsi = await s.isEmirleriGetir(db, [e.id]);
  const firma = (await firmaOzetleri(db, [isEmri.fasonFirmaId])).get(isEmri.fasonFirmaId);
  return {
    emir: { id: e.id, emirNo: e.emirNo, urun: { kod: e.parcaNo, ad: e.parcaAd }, adet: e.adet, teslim: e.teslim },
    adim: { isEmriId, opNo: isEmri.opNo, ad: isEmri.ad, terminGun: isEmri.terminGun },
    firma: { id: isEmri.fasonFirmaId, kod: firma?.kod ?? null, ad: firma?.ad ?? null },
    gonderilen: fasonOzeti(await s.fasonHareketleriGetir(db, [isEmriId])).gonderilen,
    gonderilebilir: (await adimaGiren(db, e.id, hepsi, isEmri)) ?? await emirdenGiren(db, e, hepsi, isEmri),
    sartnameId: null, resimRevizyonId: null,
    qr: refakatQrMetni(e.id),
  };
}
export const fasonGecmisi = (db: Db, secim: { firmaId?: number; malzemeNo?: number; sonGun?: number } = {}): Promise<s.FasonGecmisSatiri[]> =>
  s.fasonGecmisiGetir(db, { firmaId: secim.firmaId ?? null, malzemeNo: secim.malzemeNo ?? null, sonGun: secim.sonGun ?? null });

// 4037: verilen gidiş hareketlerinden parçası firmaya ulaşmış sayılanlar: adımına gidişten sonra dönüş (ya da aktarım) yazıldı ya da adım
// tamamlandı. Sevkiyat, araç beklemeden kapanmış gönderimin işi yola çıkarken uyarır. Okuma; yetki denetlemez.
export async function donmusFasonGidisleri(db: Db, gidisIdleri: readonly number[]): Promise<Set<number>> {
  const sonuc = new Set<number>();
  if (gidisIdleri.length === 0) return sonuc;
  const gidisler: FasonHareketiSatiri[] = [];
  for (const id of new Set(gidisIdleri)) {
    const h = await s.fasonHareketiBul(db, id);
    if (h?.yon === 'gidis') gidisler.push(h);
  }
  const isEmriIdleri = [...new Set(gidisler.map((h) => h.isEmriId))];
  const hareketler = await s.fasonHareketleriGetir(db, isEmriIdleri);
  const biten = new Set((await s.isEmirleriBul(db, isEmriIdleri)).filter((i) => i.durum === 'tamam').map((i) => i.id));
  for (const h of gidisler) {
    if (biten.has(h.isEmriId) || hareketler.some((x) => x.isEmriId === h.isEmriId && x.yon === 'donus' && (x.kaynak === 'hareket' ? x.id > h.id : x.zaman >= h.zaman))) sonuc.add(h.id);
  }
  return sonuc;
}
// Stok (K-080) fason transferini bu satırın kimliğine bağlar.
// 4410: gidişin adedi nettir (düzeltmeler düşülmüş): sonraki depo çıkışı, teslim ve çıkış geri alma yalnız kalan adedi taşır. Ters satırın
// kendi özeti yoktur (null): yeni kalem ve stok gidişi doğurmasın.
export async function fasonHareketiOzeti(db: Db, id: number): Promise<FasonHareketiOzeti | null> {
  const h = await s.fasonHareketiBul(db, id);
  if (h === null || h.tersHareketId !== null) return null;
  const i = await s.isEmriBul(db, h.isEmriId);
  if (i === null || !fasonMu(i)) return null;
  const adet = h.yon === 'gidis' ? ((await s.gidisNetAdedi(db, h.id)) ?? h.adet) : h.adet;
  return { id: h.id, isEmriId: h.isEmriId, uretimEmriId: i.uretimEmriId, firmaId: i.fasonFirmaId, yon: h.yon, adet, hurdaAdet: h.hurdaAdet, zaman: h.zaman };
}

// Stokun eski emir özeti (EmirOzeti.istasyonId sayıdır) iş emirli emirde de dolu kalsın: satırdaki istasyon yoksa son başlamış,
// o da yoksa istasyonu olan ilk iş emrininki. Hiçbiri yoksa null (emir henüz hiçbir istasyona düşmemiştir).
export async function emrinIstasyonu(db: Db, emirId: number): Promise<number | null> {
  const kendi = await s.isEmirleriGetir(db, [emirId]);
  const baslamis = kendi.filter((i) => i.baslama !== null && i.istasyonId !== null).sort((a, b) => b.sira - a.sira)[0];
  return baslamis?.istasyonId ?? kendi.find((i) => i.istasyonId !== null)?.istasyonId ?? null;
}

// Refakat kartları listesi (3716): basım kuralını uygulamaz; iptal emir de okunur. Emir okunamazsa (yok, arşivde ürünsüz) null döner, liste düşmez.
export interface RefakatEmirOzeti { urun: { kod: string; ad: string }; adet: number; teslim: string | null; adimSayisi: number; iptal: boolean }
export async function refakatEmirOzeti(db: Db, id: number): Promise<RefakatEmirOzeti | null> {
  try {
    const e = await adimliGorunum(db, id);
    return { urun: { kod: e.urun.kod, ad: e.urun.ad }, adet: e.adet, teslim: e.teslim, adimSayisi: e.isEmirleri.length, iptal: e.durum === 'iptal' };
  } catch (h) {
    if (h instanceof UygulamaHatasi) return null;
    throw h;
  }
}

// Refakat kartının verisi ayrıntıyla aynı kaynaktan gelir; alt partide üst emrin numarası da yazılır.
export async function refakatKarti(db: Db, id: number): Promise<RefakatKartiCevabi> {
  const e = await adimliGorunum(db, id);
  const ihlal = refakatIhlali(e.durum);
  if (ihlal !== null) throw cakisma(ihlal);
  const ustId = e.parti?.ustEmirId ?? null;
  const ustEmirNo = ustId === null ? null : (await s.emirNolariGetir(db, [ustId]))[0]?.emirNo ?? null;
  const rev = (await emirlerinBaskiRevizyonlari(db, [id])).get(id) ?? null;
  return {
    emirId: e.id, qr: refakatQrMetni(e.id), emirNo: e.emirNo, urun: { kod: e.urun.kod, ad: e.urun.ad }, revizyon: rev, adet: e.adet, teslim: e.teslim,
    parti: { ustEmirNo, bolunmeSira: e.parti?.bolunmeSira ?? null },
    adimlar: e.isEmirleri.map((i) => ({
      opNo: i.opNo, ad: i.ad, yer: i.istasyon?.ad ?? (i.kaynak?.tur === 'fason' ? i.kaynak.ad : null), fason: i.kaynak?.tur === 'fason',
    })),
  };
}

// 4391: emrin kendi refakat kartı ucu üst kayıtta (4282) basılmaz: adedi 0'dır, parça partilerle yürür. Stokun refakat partisi kartı
// (dağıtımdan önce verilen malzeme üst kayıtta kalabilir) bu denetimden geçmez, refakatKarti'ni doğrudan çağırır.
export async function emirRefakatKarti(db: Db, id: number): Promise<RefakatKartiCevabi> {
  if ((await s.ustEmirBul(db, id))?.ustKayit === true) throw cakisma(UST_KAYIT_ISLEM);
  return refakatKarti(db, id);
}

// Proje maliyeti (197 a) için okuma: çağıranın db'si, yetki çağıran uçta. İstasyon adı istasyonlar modülünden.
export interface ProjeIsEmri {
  isEmriId: number; uretimEmriId: number; emirNo: string; opNo: number; istasyonId: number | null; istasyonAd: string | null;
  kaynakTur: 'makine' | 'kisi' | 'fason' | null; adet: number; saglam: number | null; birimSureDk: string | null; ayarSureDk: string | null;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; emirDurumu: s.ProjeIsEmriSatiri['emirDurumu']; bitis: string | null; siparisSatiriId: number | null;
  // 4322 D3: proje maliyeti telafi emrini ayrı gösterir ve gelire saymaz.
  emirTuru: EmirTuru;
}
export async function projeninIsEmirleri(db: Db, projeId: number): Promise<ProjeIsEmri[]> {
  const satirlar = await s.projeninIsEmirleriGetir(db, projeId);
  const adlar = await istasyonAdlari(db, [...new Set(satirlar.flatMap((x) => (x.istasyonId === null ? [] : [x.istasyonId])))]);
  return satirlar.map(({ makineId, kisiId, fasonFirmaId, fasonFirmasiz, ...x }) => ({
    ...x, istasyonAd: x.istasyonId === null ? null : adlar.get(x.istasyonId) ?? null,
    kaynakTur: makineId !== null ? 'makine' : kisiId !== null ? 'kisi' : fasonMu({ fasonFirmaId, fasonFirmasiz }) ? 'fason' : null,
  }));
}

export interface IsEmriSuresi { islemeSn: number; ayarSn: number | null; katilim: { kisiId: number; saniye: number }[] }
export async function isEmriSureleri(db: Db, idler: readonly number[]): Promise<Map<number, IsEmriSuresi>> {
  if (idler.length === 0) return new Map();
  const sureler = await s.isEmriSureleriGetir(db, idler);
  const duruslar = await s.hazirlikDuruslariGetir(db, idler);
  return new Map(sureler.map(({ isEmriId, ayarBasi, ayarSonu, ...x }) => [isEmriId, {
    ...x, ayarSn: ayarBasi === null ? null : Math.round(netHazirlikMs(Date.parse(ayarBasi), Date.parse(ayarSonu), duruslar.filter((d) => d.isEmriId === isEmriId)) / 1000),
  }]));
}


// Takvim (891, D-P varsayımı): emrin planlı başlangıcı (emir-plan) ve teslimi (emir-bitis) aralıktaysa ayrı kayıt olur. Planlı başlangıç
// emir başlayınca, teslim emir bitince biter. Yetki denetlemez; çağıran sayfa.uretim-emirleri'ni denetler.
const TAKVIM_EMIR_DURUMU: Readonly<Record<EmirDurumu, string>> = { taslak: 'Taslak', planli: 'Planlı', basladi: 'Başladı', bitti: 'Bitti', iptal: 'İptal' };
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  const sonuc: TakvimKaydi[] = [];
  for (const e of await s.takvimEmirSatirlari(db, baslangic, bitis)) {
    const durum = gorunenDurum(e.durum, e.baslamis);
    const ortak = { kimlik: String(e.id), no: e.emirNo, ilgili: e.parcaAd || null, durum: TAKVIM_EMIR_DURUMU[durum] };
    if (e.baslangic !== null && e.baslangic >= baslangic && e.baslangic <= bitis) {
      sonuc.push({ ...ortak, kaynak: 'emir-plan', tarih: e.baslangic, baslik: `Emir ${e.emirNo} başlangıcı`, bitti: durum !== 'planli' });
    }
    if (e.teslim !== null && e.teslim >= baslangic && e.teslim <= bitis) {
      sonuc.push({ ...ortak, kaynak: 'emir-bitis', tarih: e.teslim, baslik: `Emir ${e.emirNo} teslimi`, bitti: durum === 'bitti' });
    }
  }
  return sonuc;
}

// 4658 D2 (Risk): fasonFirmasiniSiparistenYaz'ın tersi. Siparişi düzenlemeye açılan fason adımın firması (siparişin tedarikçisi) boşalır,
// adım "firma bekleniyor" olur: gidiş, depo çıkışı ve doğrudan sevk firmasız adımda durur (FASON_FIRMA_BEKLENIYOR); yeni sipariş firmayı
// yeniden yazar. Başlamış, gönderilmiş, başka firmalı ya da kapalı emrin adımına dokunulmaz (false). Yetki denetlemez: çağıran satın almadır.
export async function fasonFirmasiniSiparisIptalindeBosalt(db: Db, kisiId: number, isEmriId: number, firmaId: number): Promise<boolean> {
  const ilk = await s.isEmriBul(db, isEmriId);
  if (ilk === null || ilk.fasonFirmaId !== firmaId) return false;
  const e = await kilitliUstEmir(db, ilk.uretimEmriId, isEmriId);
  const isEmri = await s.isEmriBul(db, isEmriId, true);
  if (isEmri === null || isEmri.fasonFirmaId !== firmaId || isEmri.durum !== 'bekliyor' || acikEmirIhlali(e.durum, e.arsiv) !== null) return false;
  if ((await s.fasonFirmasiniBosalt(db, isEmri.id, firmaId)) === null) return false;
  const eski: s.UretimYeriYazisi = {
    makineId: null, kisiId: null, fasonFirmaId: firmaId, istasyonId: null, ayarSuresiDk: null, birimSureDk: null, terminGun: isEmri.terminGun,
  };
  // Kayıtta yeni termin yalnız firmalı yerde durur (tablo kısıtı); adımın termini firmasız adımda kalır.
  await s.uretimYeriDegisimiEkle(db, isEmri.id, eski, { fasonFirmaId: null, terminGun: null }, kisiId, await s.anAl(db));
  await s.emirSurumunuArtir(db, e.id);
  await isEmirleriDegistiBildir(db, { uretimEmriId: e.id, kisiId });
  return true;
}
