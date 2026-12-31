import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { ozetliKilitAl } from '#cekirdek/kilit.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type {
  AlarmlarCevabi, CanliMakineAyrintisiCevabi, MakineBulgulariCevabi, CanliMakinelerCevabi, DurumCevabi, DuruslarCevabi, EslemeCevabi, EslemelerCevabi,
  AlarmlarSorgusu, AmbarHareketleriSorgusu, DuruslarSorgusu, FireHareketleriSorgusu, IsEmriDurumlariSorgusu, KaliteOlcumleriSorgusu,
  GidenCevabi, SmartesEmirDurumlariCevabi, SmartesGidenIzlemeCevabi, IsEmriDurumlariCevabi, SmartesBaglantiDurumu, GelenAdEsleGovdesi, GelenAdKaldirGovdesi, GelenAdlarCevabi, GelenAdOnerileriOnaylaGovdesi, GelenAdAktarimCevabi, GelenAdAktarSonucu, GidenEmirleriCevabi,
  OnerileriOnaylaCevabi, OnerileriOnaylaGovdesi, SmartesHazirlikCevabi, SmartesKontrolCevabi, AmbarHareketleriCevabi, FireHareketleriCevabi, GelenlerCevabi,
  HamKayitCevabi, KaliteOlcumleriCevabi, HesaplarCevabi, AdetKarariCevabi, AdetOnaylariCevabi, GecisCevabi, GecisDegistirCevabi, GecisDegistirGovdesi,
} from '#paylasilan/sozlesme/smartes.ts';
import { SMARTES_GIDEN_EMIR_SAYFA_BOYU, type EksikEmirAlCevabi, type EksikEmirlerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { IkinciMenuSayaclari } from '#paylasilan/sayfa-tanimi.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { tarihMetni } from '#paylasilan/etiket-kodu.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { ayarSonlari, sistemAyariOku } from '../ayarlar/disari.ts';
import { durusNedenleriEkle, durusNedenleriniListele, hataNedenleriEkle, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { KAYNAK_SUREN_IS, ikisiGecisiMi, uretimKaynagiKilitle, isMerkezleri, istasyonlar, kaynakSecimiIhlali, makineler, operasyonTipleri, uretimKaynagiDegistir, uretimKaynakSecimleri, uretimKaynaklari } from '../istasyonlar/disari.ts';
import { projeGetir, projeKodAdlari, projeKoduIleBul, projeSecenekleri } from '../projeler/disari.ts';
import { malzemeOzetleri, smartesIcinKart, smartesKodlari, smartesKodu, smartesKodundanKart, smartesKoduBosaYaz, smartesKoduYaz } from '../malzemeler/disari.ts';
import {
  type EmirAdimi, emirAdimlari, emirNolari, gizliAdimlar, gunlukAralikAdetleri, isEmriDugumleri, isEmriOzeti, isEmriOzetleri, isEmriZamanlari, makinelerdekiIsler, planlanacakIsEmirleri, rotasizIsEmirleri, durusNedeniniDuzelt, smartesHareketi, smartesHataliKaydi,
  araliktakiTerminalIsi, emirlerinProjeleri, elleSayimVar, emrinSonAni, sahipReddiMetni, adimCalismaSahibi, emirUretimIzleri, toplamEmirleriniKilitle, ADIM_BASLAMIS, ADIM_ACIK_DEGIL, KAPANIS_KILITLI, KAYIT_ANI_ILERI, MAKINE_ADIMDA_ACIK_DEGIL, smartesAdimlari, smartesKaynakliEmirler, smartesTabaniYaz,
} from '../uretim-emirleri/disari.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { type AdimYonetimi, adimYonetimi, coreYonetimindeAc, devralinanSayimlari, devralinanSmartesAdimlari, kisininYonettikleri } from '../uretim-emirleri/disari.ts';
import { kisiAdlari, kisiSecenekleri, kullaniciYukle } from '../kisiler/disari.ts';
import type { IstemciHatasi, IstemciSonucu, SmartesIstemcisi } from './istemci.ts';
import {
  ACIK_IS_AKISI, ACIK_IS_ESKI_MS, yeniBaslayanOnce, acikIsBeklemeli, acikIsMi, acikIsPenceresi, adimRozeti, type AdimRozeti, type BagHali, emirRozeti, alarmOku, alarmParametreleri, alarmSatiri, ambarOku, MAKINE_LISTESI_METODU, smartesMakineleri, BELIRSIZ_ILETISI, durusOku,
  eksikIstegeBagliMetotlar, eksikMetotlar, CEVAP_ALAN_ADIMI_ADI, KAPANIS_ADIMI_ADI, CEVAP_DENETIMLERI, cevapAlanlari, cevapAlanAdimi, type CevapOkumasi,
  kapanisDenetimi, ozettekiAdet, belgeKapanisNotu, KALITE_AMBAR_KAYNAKLARI, geriCekilmeMs, PARAMETRE_ADIMI_ADI, parametreAdimi, KALITE_AMBAR_METOTLARI, KALITE_AMBAR_AYARI, kaliteAmbarParametreleri, kaliteOku,
  KONTROL_PENCERESI_MS, SMARTES_AKISLARI, smartesAkisDurumu, GONDERIM_TUR_SINIRI, gonderimEylemi, gonderimOzeti, IS_EMRI_METODU, isEmriDurumuOku,
  isEmriParametreleri, kapanisParametreleri, kesinRetMi, kirp, listedekiKodlar, OKUMA_METOTLARI, okumaParametreleri, okumaPenceresi, OPERASYON_LISTE_METODU, pencereAtlanmaliMi,
  adimParcalari, korunanKod, korunanStok, type AdimParcasi, operasyonKoduKur, operasyonListesiKodlari, operasyonOnekleri, redOku, skalerBasariliMi, smartesIsEmriNo, smartesOperasyonKodu, rotaSmartesKodlari, sonucBilinmiyorMu, turIciNumaralar, TANIM_TUR_AYARLARI, TANIM_LISTE_METOTLARI, TANIM_LISTE_PARAMETRELERI, PROJE_AYARI, PROJE_BEKLEME_IMI, isEmriMetodu, IS_EMRI_PROJE_METODU, type AdDenetimi, type ServisTanimi,
  TANIM_METOTLARI, TANIM_NIYET_SINIRI, TANIM_TUR_SINIRI, TANIM_TURLERI, tanimEylemi, tanimKoduUygunMu, tanimParametreleri, yasakMetotMu, alarmTekrarTonu,
  birikimliSayac, cizelgeParcalari, nedensizDuruslar, sayimKarsilastir, terminAsimi, bugunDilimleri, ILERLEME_ARALIGI_MS, ILERLEME_METODU, ilerlemeOku,
  ilerlemeParametreleri, uretilenParametreleri, MAKINE_AYARI, MAKINE_BILGI_METODU, MAKINE_LISTESI_YENILEME_MS, MAKINE_OKUMA_ARALIGI_MS, MAKINE_TUR_TAVANI_MS,
  makineBilgiParametreleri, makineBilgisiOku, turSirasi, adAnahtari, adDurumu, kodOnerileri, LISTE_METOTLARI, LISTE_TURLERI, listeKayitlari, listeOkunmaliMi,
  listeParametreleri, nedenOnerisi, gelenKalemleri, hamAlanlari, cevrimOku, cevrimSaniyesi, HESAP_METOTLARI, HESAP_TURLERI, hesapOkunmaliMi,
  hesapParametreleri, OEE_PENCERESI_GUN, oeeOku, oeeYuzdeleri, tanimliAnahtari, tanimliSaniyeler, zorlaOkunabilirMi, adetOnayFarklari, ONAY_ILETILERI, SAYIM_AKTARIMI_AYARI,
  SAYIM_YAZIMI_AYARI, sayimYazimiKipi, eksiFarkBekler, dogrudanKayitAni, yaslanmisAn, DOGRUDAN_SINIRI, beklemisSayimMi, CAKISAN_GORUNUR_MS, SAYIM_ISLENIS_METNI, type SayimIslenisi, type SayimYazimiKipi,
  sayimYazilamamaTuru, type SayimYazilamamaTuru, yazilamayanOzetleri, type YazilamayanOzeti,
  onayaGirerMi, sayimSiniri, karisikIstasyonlar, koddanTekKayit, kullaniciCoz, smartesYedekKisiNotu, yazimKisisi, ESLENMEMIS_KISI_AYARI, parametreAdlariniUydur, aktarimPlani, HAREKET_ILETILERI, ADIM_YENIDEN_ACILDI_TURU, bitisiOnce, eskiSatirMi, yenidenAcilmaMetni, yeniHareketler, hurdaOnayTuru, hamMakineOrnegi, hamOrnekEkle,
  type HamMakineOrnegi,
  acikSureler, SURE_PARAMETRELERI, eskiGonderimOku, NUMARA_METODU, numaraEslesmesi, numaraParametreleri, smartesIsEmriSatiriOku, ESKI_BICIM_IMI, eskiBicimOzetMi, kodParametreleri, SURE_AYARI, gonderimAdDenetimi, mevcutSureleriOku, ozetteSureVarMi, servisSirasinaDiz, SIFIR_SURELER, BOS_SURELER,
} from './kurallar.ts';
import { BULUNAMADI_ONEKI } from './kurallar.ts';
import type { AlimOrtami, AlimSatiri, AynaSatiri } from './kurallar.ts';
import { type AlimKarari, ALIM_EKSIKLERI, AYRI_IS_GEREKCE_EN_AZ, EKSIK_KUMELERI, aramadaVar, eksikKumesi, eksikSuzgeci, grupProjeKodu, alimKarari, aynaStokAdi, elleBagDenetimi, onektenTip } from './kurallar.ts';
import { ILERLEME_PENCERESI_GUN, AYNA_AYARI, AYNA_BOS_TAM_OKUMA, AYNA_BOS_SAYFA_SINIRI, AYNA_TUR_SAYFA_SINIRI, aynaDurumu, aynaParametreleri, aynaSatiriOku, aynaSiradakiIs, PROJE_LISTESI_METODU, PROJE_LISTESI_PARAMETRELERI, projeListesiOku, satirProjeIdsi, STOK_LISTESI_ADIMI_ADI, STOK_LISTESI_METODU, STOK_LISTESI_PARAMETRELERI, STOK_LISTESI_YEDEK_PARAMETRELERI, stokListesiAdimi, stokListesiDenemeAdi, stokListesiEksigi, stokListesiOku, type StokListesiDenemesi, type SmartesProjeleri, type SmartesStoklari } from './kurallar.ts';
import type { AktarimSatiri, EskiGonderim, NumaraDurumu, SmartesIsEmriSatiri, SmartesSureleri } from './kurallar.ts';
import type {
  AkisAyari, AktifMakine, EslemeTuru, GidecekIsEmri, OperasyonTipiKodu, KaliteAmbarKaynagi, KodOnerisi, ListeTuru, MakineDurumu, OkumaKaynagi, TanimKaydi, TanimTuru,
  CizelgeParcasi, CozulenKullanici, HesapTuru, IsEmriDurumuKaydi, RedKaydi,
} from './kurallar.ts';
import { smartesTarihi } from './soap.ts';
import type { Parametreler, TabloCevabi, TabloSatiri, WsdlParametresi, WsdlTanimi } from './soap.ts';
import * as s from './sorgular.ts';
import { isDeepStrictEqual } from 'node:util';
import { acikIstekler, farkYaz, istekKapat, istekYaz } from './elle-gonderim/sorgular.ts';
import { bagOncesiMi, bagOzeti, IKINCI_KAYIT, numaraBaskasindaIletisi } from './elle-esleme/kurallar.ts';
import { bagiSil, bagHalleri, bagZamani, kapananSayimlariAc, kopukBaglar, numarasiBaskasinda } from './elle-esleme/sorgular.ts';
import { kayitPenceresi, SURUYOR } from './kapatma/kurallar.ts';
import { acikKapatmalar, kapatilanlar } from './kapatma/sorgular.ts';
import { GONDERIM_KIPI_AYARI, elleMi, gonderimFarklari, kendiligindenKapanirMi } from './elle-gonderim/kurallar.ts';
import { esitlemedenOnceMi, hareketKapanmasi, kapanmaNedeni } from './devralma-kurallar.ts';
import { devreyeDurumlari } from './devreye-alma-farklari.ts';
import { tabanYaz } from './sorgular/satir-guncelleme/sorgular.ts';
import { adimAynasiniPaylas, hareketiKapat, kapaliSayimEkle, sayimiKapat } from './sorgular/devralma/sorgular.ts';
import { alimEksikMetni } from '#paylasilan/smartes-alim-eksikleri.ts';
import { eksiHurdayiTelafidenDus, kapananiTelafidenDus, sayimiTelafiyleYaz } from './telafi-dus.ts';
import { kapanacakEmirler, kapananEmirleriKapat } from './emir-kapanisi.ts';
import { tezgahaDonusTuru, tezgahBirakmaTuru, tezgahlariBirak, type KapsamSorusu } from './tezgah-kilidi.ts';
import { tanimKaynagi } from './tanim-kaynagi.ts';
import type { TanimKaynagi } from './tanim-kaynagi.ts';
// 4549 D5
import { makineKoduAlani } from './kurallar.ts';
import { GECMIS_SAYIM_EMIR_SINIRI, GECMIS_SAYIM_TUR_SINIRI, gecmisSayimParametreleri, gecmisSayimPenceresi, gecmisSayimSirasi } from './kurallar.ts';
import type { BekletmeHali } from './bekletme/kurallar.ts';
import { bekletmeHalleri } from './bekletme/servis.ts';
import { bekletmeIzleri } from './bekletme/sorgular.ts';
import { istenenKapanisVarMi, istenmemisEskiAciklar } from './eski-acik/sorgular.ts';
import { adimSaglamlari, bekleyenEmirler, durduranKararIletisiMi, emirlerinIsEmriIdleri, kesinKararIletisiMi, isEmriAdayMakineleri, smartesEmriKapandiMi } from '../uretim-emirleri/disari.ts';

// İş "bekliyor" dönerken sağlık ayrıntısında görünen nedenler: sabit metin, değer taşımaz.
export const BEKLEME_NEDENLERI = {
  kapali: 'SmartES bağlantısı Sistem Ayarları\'nda kapalı; istek atılmıyor.',
  'ortam-degiskeni-yok': 'SmartES bağlantısı açık ama TMIV2_SMARTES_ADRESI tanımlı değil; istek atılmıyor.',
  'akis-kapali': 'Bu akışın Sistem Ayarları anahtarı kapalı; istek atılmıyor.',
} as const;

// İstek atılmış ama sonucu yerelde yazılamamış kayıt: yazı ve yazıldıktan sonra süreç belleğinde yapılacak iş.
export interface BekleyenYazi {
  yaz: (db: Db) => Promise<void>;
  sonra?: () => void;
}

type YazanAkis = 'gonderim' | 'tanim';

export interface TurOrtami {
  // null: adres değişkeni yok. Anahtar kapalıysa da hiçbir istek atılmaz, hiçbir şey yazılmaz.
  istemci: SmartesIstemcisi | null;
  saat: () => Date;
  // Süreç belleği: kaynak başına ardışık okuma hatası ve son atlanan pencerenin sonu (KD-044). Yeniden başlayan süreç tam
  // pencereyle başlar ve hata sürerse yine küçültür; kalıcı tutulması gerekmez.
  okumalar: Map<string, OkumaBellegi>;
  // Süreç belleği: yazan akış başına, isteği atılmış ama sonucu yazılamamış kayıtlar (`sonucYaz`). Yeniden başlayan süreçte
  // boştur; o durumda kayıt yerelde sonuçsuz kalır ve sonraki tur önceki gibi davranır (işaret ve iş emri yeniden gider, tanım belirsiz olur).
  bekleyenler: Map<YazanAkis, BekleyenYazi[]>;
  // Tanım gönderimi (isteğe bağlı: verilmezse hiçbir tanım gitmez). Kaynak testte değiştirilir; niyetler bu süreçte niyeti yazılmış kayıtlardır.
  tanimKaynagi?: TanimKaynagi;
  niyetler?: Set<string>;
}

export interface OkumaBellegi { ardisikHata: number; atlananSon: Date | null }

export const yeniOkumaBellegi = (): Map<string, OkumaBellegi> => new Map();
export const yeniBekleyenBellegi = (): Map<YazanAkis, BekleyenYazi[]> => new Map();

export type Engel = { tur: 'kapali' } | { tur: 'ortam-degiskeni-yok' } | { tur: 'akis-kapali' };

// Ana anahtar kapalıysa ya da adres yoksa hiçbir akış istek atmaz; akışın kendi anahtarı varsa o da açık olmalıdır (varsayılan kapalı).
export async function engel(db: Db, istemci: SmartesIstemcisi | null, akisAyari?: AkisAyari): Promise<Engel | null> {
  if (!(await sistemAyariOku(db, 'smartes.baglanti'))) return { tur: 'kapali' };
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  if (akisAyari !== undefined && !(await sistemAyariOku(db, akisAyari))) return { tur: 'akis-kapali' };
  return null;
}

export const hataMetni = (h: IstemciHatasi): string => kirp(h.tur === 'fault' ? `SmartES hatası: ${h.ileti}` : h.ileti);

/* ---------------- transaction düzeni ---------------- */

/* ---------------- okuma parametre adları (WSDL) ---------------- */

// Okuma çağrılarının parametre adları servisin WSDL'iyle karşılaştırılır (ASMX adı birebir bağlar; tutmayan tarih parametresi 0001-01-01 kalır ve
// SmartES "SqlDateTime overflow" döner). WSDL süreç belleğinde bir saat tutulur; okunamazsa kodun adları olduğu gibi gider.
const WSDL_GECERLILIK_MS = 3_600_000;
const WSDL_HATA_BEKLEME_MS = 300_000;
const wsdlOnbellegi = new WeakMap<SmartesIstemcisi, { zaman: number; tanim: WsdlTanimi | null }>();
async function wsdlTanimi(istemci: SmartesIstemcisi, simdi: Date): Promise<WsdlTanimi | null> {
  const onceki = wsdlOnbellegi.get(istemci);
  const sure = onceki?.tanim == null ? WSDL_HATA_BEKLEME_MS : WSDL_GECERLILIK_MS;
  let kayit = onceki;
  if (kayit === undefined || simdi.getTime() - kayit.zaman >= sure) {
    const r = await istemci.wsdl();
    kayit = { zaman: simdi.getTime(), tanim: r.tur === 'basarili' ? r.deger : null };
    wsdlOnbellegi.set(istemci, kayit);
  }
  return kayit.tanim;
}
async function servisParametreleri(istemci: SmartesIstemcisi, metot: string, simdi: Date): Promise<WsdlParametresi[] | null> {
  return (await wsdlTanimi(istemci, simdi))?.parametreler.get(metot) ?? null;
}
// 4651: gönderim denetimi için tanımın neden eksik olduğu da döner (okunamadı, metot yok, şema yok).
export async function servisTanimi(istemci: SmartesIstemcisi, metot: string, simdi: Date): Promise<ServisTanimi> {
  const t = await wsdlTanimi(istemci, simdi);
  if (t === null) return 'okunamadi';
  const p = t.parametreler.get(metot);
  if (p !== undefined) return p;
  return t.metotlar.includes(metot) ? 'sema-yok' : 'metot-yok';
}

const TARIH_TASMASI = /SqlDateTime|1753/i;

// Okuma çağrısı: adlar servise uydurulur; tarih taşması hatasında iletiye gönderilen ve beklenen adlar eklenir (kullanıcı ayarda hangi ad tutmadı görür).
export async function okumaCagrisi(istemci: SmartesIstemcisi, metot: string, p: Parametreler, simdi: Date, oku: SmartesIstemcisi['liste'] = istemci.liste): Promise<IstemciSonucu<TabloCevabi>> {
  const servis = await servisParametreleri(istemci, metot, simdi);
  const u = servis === null ? null : parametreAdlariniUydur(p, servis);
  const r = await oku(metot, u?.parametreler ?? p);
  if (r.tur !== 'fault' || !TARIH_TASMASI.test(r.ileti)) return r;
  const gonderilen = (u?.parametreler ?? p).map(([ad]) => ad).join(', ');
  const parcalar = [`${metot} gönderilen: ${gonderilen}`];
  if (u !== null && u.eslesmeyen.length > 0) parcalar.push(`serviste karşılığı yok: ${u.eslesmeyen.join(', ')}`);
  if (u !== null && u.eksik.length > 0) parcalar.push(`serviste olup gönderilmeyen: ${u.eksik.join(', ')}`);
  return { ...r, ileti: `${r.ileti} (${parcalar.join('; ')})` };
}

// SmartES isteği hiçbir transaction açıkken beklenmez: tur okur ya da niyet yazar (kısa transaction), isteği atar, sonucu ayrı kısa
// transaction'da yazar. Geri alınan bir tur SmartES'teki yazıyı geri alamaz; sonuç yazılamazsa uzak taraf ile yerel kayıt ayrışmasın
// ve istek yinelenmesin diye sonuç süreç belleğinde bekler, akışın sonraki turunda hiçbir istekten önce yazılır.

function kuyruk(o: TurOrtami, akis: YazanAkis): BekleyenYazi[] {
  let k = o.bekleyenler.get(akis);
  if (k === undefined) {
    k = [];
    o.bekleyenler.set(akis, k);
  }
  return k;
}

function kuyruktanDus(k: BekleyenYazi[], y: BekleyenYazi): void {
  const i = k.indexOf(y);
  if (i >= 0) k.splice(i, 1);
  y.sonra?.();
}

// Yazan turun ilk transaction'ı: önce bekleyen sonuçlar, sonra turun okuması. Bekleyenler yalnız commit'ten sonra kuyruktan düşer.
export async function turBasi<T>(vt: Veritabani, o: TurOrtami, akis: YazanAkis, is: (db: Db) => Promise<T>): Promise<T> {
  const k = kuyruk(o, akis);
  const yazilacaklar = [...k];
  const r = await vt.tx(async (db) => {
    for (const y of yazilacaklar) await y.yaz(db);
    return is(db);
  });
  for (const y of yazilacaklar) kuyruktanDus(k, y);
  return r;
}

// İsteğin sonucu: transaction düşerse hata turu durdurur, sonuç kuyrukta kalır.
export async function sonucYaz(vt: Veritabani, o: TurOrtami, akis: YazanAkis, y: BekleyenYazi): Promise<void> {
  const k = kuyruk(o, akis);
  k.push(y);
  await vt.tx(y.yaz);
  kuyruktanDus(k, y);
}

/* ---------------- okuma (SME-11, SME-12) ---------------- */

export type OkumaSonucu = Engel
  | { tur: 'okundu'; okunan: number; kimliksiz: number }
  | { tur: 'hata'; ileti: string }
  | { tur: 'atlandi'; ileti: string };

// Bir tur: kaynağın kaldığı yerden tek pencere okunur, her satır SmartES kimliğiyle yazılır, pencere ilerler.
// Okuma hatasında pencere ilerlemez, hiçbir satır yazılmaz ve sonraki pencere küçülür; asgari pencerede süren bozuk cevap
// pencereyi atlatır (KD-044, kurallar.ts `okumaPenceresi`, `pencereAtlanmaliMi`).
export async function okumaTuru(vt: Veritabani, kaynak: OkumaKaynagi, o: TurOrtami): Promise<OkumaSonucu> {
  const bas = await vt.tx(async (db) => (await engel(db, o.istemci)) ?? { tur: 'hazir' as const, sonBitis: (await s.okuma(db, kaynak))?.sonBitis ?? null });
  if (bas.tur !== 'hazir') return bas;
  if (o.istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const istemci = o.istemci;
  const turBasi = o.saat();
  // 4677: kapanış adayları okumadan önce seçilir; ayna kapanışı görüp son sayım henüz okunmamışken emir kapanmasın.
  const kapanisAdaylari = kaynak === 'is-emri-durumu' ? await vt.tx((db) => kapanacakEmirler(db)) : [];
  return pencereliOkuma(vt, o, istemci, bas.sonBitis, {
    anahtar: kaynak,
    oku: async (p) => {
      if (kaynak === 'alarm') return alarmlariOku(istemci, p, o.saat());
      const r = await okumaCagrisi(istemci, OKUMA_METOTLARI[kaynak], okumaParametreleri(kaynak, p), o.saat());
      return r.tur === 'basarili' && kaynak === 'is-emri-durumu' ? { ...r, deger: yeniBaslayanOnce(r.deger) } : r;
    },
    basarili: (db, sonBitis, zaman, okunan, kimliksiz) => s.okumaBasarili(db, kaynak, sonBitis, zaman, okunan, kimliksiz),
    hatali: (db, zaman, ileti) => s.okumaHatali(db, kaynak, zaman, ileti),
    atlandi: (db, sonBitis, zaman, ileti) => s.okumaAtlandi(db, kaynak, sonBitis, zaman, ileti),
    yaz: (db, satir, zaman) => satirYaz(db, kaynak, satir, zaman),
    aktarilan: kaynak === 'is-emri-durumu' ? { sutun: 'smartes_id', kimlik: (x) => isEmriDurumuOku(x)?.smartesId ?? null } : null,
  }).then(async (r) => {
    // 4277: sayım hareketlerden önce yazılır; yazılmamış sayımı olan satırın "bitir" hareketi bekler (Risk k3).
    if (kaynak === 'is-emri-durumu' && r.tur === 'okundu') {
      await gecmisSayimOku(vt, o, istemci);
      await vt.tx((db) => sayimlariYaz(db, o.saat()));
      const baslayan = new Set<number>();
      await tezgahBirakmaTuru(vt, o.saat());
      await vt.tx((db) => hareketleriYaz(db, o.saat(), { baslayan }));
      await tezgahaDonusTuru(vt, o.saat(), smartestenMi);
      // 4676: kişi beklerken biriken iş ilk yazımda sayımından sonra başlar (sayım "adım çalışmıyor" diye geri döner); adımı bu turda
      // başlayan satırların sayımı ve firesi aynı turda, "bitir"den önce yeniden denenir.
      if (baslayan.size > 0) {
        await vt.tx(async (db) => sayimlariYaz(db, o.saat(), { yeniden: true, kaynaklar: await s.dogrudanKaynaklari(db, [...baslayan]) }));
        await vt.tx((db) => hareketleriYaz(db, o.saat()));
      }
      // Eksik (yazılamayan satırlı) ya da geride kalmış okumadan sonra kapanış yapılmaz.
      if (kapanisAdaylari.length > 0 && r.kimliksiz === 0) {
        const okunan = await vt.tx(async (db) => (await s.okuma(db, kaynak))?.sonBitis ?? null);
        if (okunan !== null && okunan.getTime() >= turBasi.getTime()) await kapananEmirleriKapat(vt, kapanisAdaylari, o.saat());
      }
    }
    return r;
  });
}

export type AcikIsSonucu = Engel | { tur: 'okundu'; okunan: number; acik: number } | { tur: 'hata'; ileti: string } | { tur: 'bekliyor' };

// 4623 B: SmartES'teki açık iş kayıtları dakikada bir okunur; bitmemiş her satırın durumu yazılır ve hareketi var olan yoldan çıkar
// (hareketleriAl, hareketleriYaz). Adet onaya alınmaz (beş dakikalık okumada kalır); ana okumanın penceresi ilerlemez. Durum satırının
// upsert'i satırı kilitler: beş dakikalık okuma aynı satırı aynı anda işlerse sırayla geçer, hareket iki kez yazılmaz (Risk k1).
// Yalnız okuma metodu çağrılır; SmartES'e yazılmaz.
export async function acikIsTuru(vt: Veritabani, o: TurOrtami): Promise<AcikIsSonucu> {
  const bas = await vt.tx(async (db) => (await engel(db, o.istemci)) ?? { tur: 'hazir' as const, iz: await s.akisIzi(db, ACIK_IS_AKISI) });
  if (bas.tur !== 'hazir') return bas;
  if (o.istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const bellek = o.okumalar.get(ACIK_IS_AKISI) ?? { ardisikHata: 0, atlananSon: null };
  if (acikIsBeklemeli(bellek.ardisikHata, bas.iz?.sonDeneme ?? null, o.saat())) return { tur: 'bekliyor' };
  const r = await okumaCagrisi(o.istemci, OKUMA_METOTLARI['is-emri-durumu'], okumaParametreleri('is-emri-durumu', acikIsPenceresi(o.saat())), o.saat());
  const zaman = o.saat();
  if (r.tur !== 'basarili') {
    const ileti = hataMetni(r);
    await vt.tx((db) => s.akisHatali(db, ACIK_IS_AKISI, zaman, ileti));
    o.okumalar.set(ACIK_IS_AKISI, { ardisikHata: bellek.ardisikHata + 1, atlananSon: null });
    return { tur: 'hata', ileti };
  }
  const acik = await vt.tx(async (db) => {
    await s.aktarimSirasiAl(db);
    let n = 0;
    for (const satir of yeniBaslayanOnce(r.deger)) {
      const k = isEmriDurumuOku(satir);
      if (k === null || !acikIsMi(k)) continue;
      const yazildi = await satirYazKorumali(db, async () => {
        await s.isEmriDurumuYaz(db, k, zaman);
        await hareketleriAl(db, k, zaman, { acik: true });
        return true;
      });
      if (yazildi) n++;
    }
    await s.akisBasarili(db, ACIK_IS_AKISI, null, zaman, r.deger.length, null);
    return n;
  });
  o.okumalar.set(ACIK_IS_AKISI, { ardisikHata: 0, atlananSon: null });
  await tezgahBirakmaTuru(vt, o.saat());
  await vt.tx((db) => hareketleriYaz(db, o.saat()));
  await tezgahaDonusTuru(vt, o.saat(), smartestenMi);
  return { tur: 'okundu', okunan: r.deger.length, acik };
}

// 4619: SmartES'ten alınan emrin senkron açılışından bugüne üretim sayıları emir başına bir kez okunur (ilk olağan okuma yalnız son 24
// saati ister; emir günler sonra alınırsa aradaki kayıtlar hiç gelmezdi). Aynı metot, 24 saatlik pencereler, yalnız o iş emri no'su; satırlar
// olağan okumanın yolundan yazılır (kayıt SmartES kimliğiyle, adet kayıt başına farkla tekil: aynı aralık iki kez okunsa da toplam değişmez).
// Pencerenin satırları ve imleç aynı işlemdedir; düşen pencere imleci ilerletmez, hata satırda kalır, sonraki tur yeniden dener.
// Yalnız okuma metodu çağrılır; SmartES'e yazılmaz.
export async function gecmisSayimOku(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi): Promise<{ okunan: number; hata: number }> {
  const hazir = await vt.tx(async (db) => {
    const acilis = (await s.aynaOkumaDurumu(db)).acilisAni;
    if (acilis === null) return null;
    const gruplar = await s.gecmisSayimAdaylari(db);
    const adimlar = new Map((await isEmriOzetleri(db, gruplar.flatMap((g) => g.adimlar))).entries());
    const emirler = new Map((await emirAdimlari(db, [...new Set([...adimlar.values()].map((a) => a.uretimEmriId))])).map((a) => [a.uretimEmriId, a.emirDurumu]));
    // Emri kapanmış (bitti, iptal) grup okunmaz: kapalı emre yazılmaz; eksik emir ekranında "tamamlanmadı" olarak görünür.
    const acik = gruplar.filter((g) => g.adimlar.some((id) => {
      const d = emirler.get(adimlar.get(id)?.uretimEmriId ?? -1);
      return d === 'planli' || d === 'basladi';
    }));
    return { acilis, sira: gecmisSayimSirasi(acik, acilis) };
  });
  const sonuc = { okunan: 0, hata: 0 };
  if (hazir === null) return sonuc;
  let kalan = GECMIS_SAYIM_TUR_SINIRI;
  for (const g of hazir.sira) {
    let bas = g.bas;
    for (let i = 0; i < GECMIS_SAYIM_EMIR_SINIRI && kalan > 0; i++) {
      kalan -= 1;
      const p = gecmisSayimPenceresi(bas, o.saat());
      const r = await okumaCagrisi(istemci, OKUMA_METOTLARI['is-emri-durumu'], gecmisSayimParametreleri(g.no, p), o.saat());
      const zaman = o.saat();
      if (r.tur !== 'basarili') {
        sonuc.hata += 1;
        await vt.tx((db) => s.gecmisSayimHatasi(db, g.no, kirp(`Geçmiş sayım okunamadı (${smartesTarihi(p.bas)} - ${smartesTarihi(p.son)}): ${hataMetni(r)}`)));
        break;
      }
      sonuc.okunan += await vt.tx(async (db) => {
        await s.aktarimSirasiAl(db);
        let n = 0;
        for (const satir of r.deger) {
          // Süzgeç sunucuda çalışmasa da başka iş emrinin kaydı bu emre yazılmaz.
          if (isEmriDurumuOku(satir)?.isEmriNo !== g.no) continue;
          if (await satirYazKorumali(db, () => satirYaz(db, 'is-emri-durumu', satir, zaman, { gecmis: true }))) n++;
        }
        await s.gecmisSayimIlerle(db, g.no, p.son, p.bitti ? zaman : null);
        return n;
      });
      if (p.bitti) break;
      bas = p.son;
    }
    if (kalan <= 0) break;
  }
  return sonuc;
}

// AlarmsList makine başına çağrılır (MachineID zorunlu): makineler her pencerede yeniden okunur, satırlara makine alanları eklenir.
// Bir makinenin okuması düşerse pencerenin tamamı hatadır: pencere ilerlemez, öteki makinelerin satırları da yazılmaz, sonraki tur yeniden okur.
async function alarmlariOku(istemci: SmartesIstemcisi, p: { bas: Date; son: Date }, simdi: Date): Promise<IstemciSonucu<TabloSatiri[]>> {
  const makineler = await istemci.liste(MAKINE_LISTESI_METODU, []);
  if (makineler.tur !== 'basarili') return makineler;
  const satirlar: TabloSatiri[] = [];
  for (const m of smartesMakineleri(makineler.deger)) {
    const r = await okumaCagrisi(istemci, OKUMA_METOTLARI.alarm, alarmParametreleri(m.id, p), simdi);
    if (r.tur !== 'basarili') return r;
    for (const satir of r.deger) satirlar.push(alarmSatiri(satir, m));
  }
  return { tur: 'basarili', deger: satirlar };
}

interface OkumaIslemleri {
  // Bellekteki hata sayacının anahtarı; kaynaklar arasında tekildir.
  anahtar: string;
  oku: (p: { bas: Date; son: Date }) => Promise<IstemciSonucu<TabloSatiri[]>>;
  basarili: (db: Db, sonBitis: Date, zaman: Date, okunan: number, kimliksiz: number) => Promise<void>;
  hatali: (db: Db, zaman: Date, ileti: string) => Promise<void>;
  atlandi: (db: Db, sonBitis: Date, zaman: Date, ileti: string) => Promise<void>;
  // Satırı yazar; kimliği olmadığı için yazılamayan satırda false.
  yaz: (db: Db, satir: TabloSatiri, zaman: Date) => Promise<boolean>;
  // Satırları sayım ya da hareket kuyruğuna giren kaynak: ilk satırdan önce aktarım sırası alınır. `sutun` kuyruktaki, `kimlik` satırdaki kaydı verir.
  aktarilan: { sutun: s.SayimKaynagiSutunu; kimlik: (satir: TabloSatiri) => number | null } | null;
}

type PencereSonucu = Exclude<OkumaSonucu, Engel>;

// Okuma SmartES'e yazmaz: sonuç transaction'ı düşerse pencere ilerlemez, satırlar yazılmaz ve sonraki tur aynı pencereyi yeniden okur.
async function pencereliOkuma(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi, sonBitis: Date | null, k: OkumaIslemleri): Promise<PencereSonucu> {
  const bellek = o.okumalar.get(k.anahtar) ?? { ardisikHata: 0, atlananSon: null };
  const okumaBasi = o.saat();
  const pencere = okumaPenceresi(sonBitis, okumaBasi, bellek.ardisikHata, bellek.atlananSon);
  const r = await k.oku(pencere);
  const zaman = o.saat();
  if (r.tur !== 'basarili') {
    const ileti = hataMetni(r);
    if (pencereAtlanmaliMi(r.tur === 'bozuk', bellek.ardisikHata + 1)) {
      const metin = kirp(`Okunamayan pencere atlandı (${smartesTarihi(pencere.bas)} - ${smartesTarihi(pencere.son)}): ${ileti}`);
      await vt.tx((db) => k.atlandi(db, pencere.son, zaman, metin));
      o.okumalar.set(k.anahtar, { ardisikHata: 0, atlananSon: pencere.son });
      return { tur: 'atlandi', ileti: metin };
    }
    await vt.tx((db) => k.hatali(db, zaman, ileti));
    o.okumalar.set(k.anahtar, { ardisikHata: bellek.ardisikHata + 1, atlananSon: bellek.atlananSon });
    return { tur: 'hata', ileti };
  }
  // Yazılamayan satır (kimliksiz ya da veri biçimi reddi) sayılır; tur düşmez, öteki satırlar ve pencere ilerler.
  const kimliksiz = await vt.tx(async (db) => {
    if (k.aktarilan !== null) await s.aktarimSirasiAl(db);
    // 5099: kişinin istediği okuma bu okuma sürerken satırın yeni adedini yazmışsa eldeki adet eskidir; yazılsa aradaki fark eksi sayım olurdu.
    const kimlik = k.aktarilan?.kimlik ?? (() => null);
    const taze = k.aktarilan === null ? new Set<number>() : await s.sonraSayilanlar(db, k.aktarilan.sutun, r.deger.flatMap((x) => kimlik(x) ?? []), okumaBasi);
    let n = 0;
    for (const satir of r.deger) {
      if (taze.size > 0 && taze.has(kimlik(satir) ?? 0)) continue;
      if (!(await satirYazKorumali(db, () => k.yaz(db, satir, zaman)))) n++;
    }
    await k.basarili(db, pencere.son, zaman, r.deger.length, n);
    return n;
  });
  o.okumalar.set(k.anahtar, { ardisikHata: 0, atlananSon: bellek.atlananSon });
  return { tur: 'okundu', okunan: r.deger.length, kimliksiz };
}

// Kısıt ihlali ve veri biçimi hatası (SQLSTATE 22) yalnız o satırı geri alır. Başka hata (süre, kilitlenme, bağlantı)
// fırlar: sonuç transaction'ı bütünüyle geri alınır, pencere yeniden okunur, satır kaybolmaz.
const veriBicimiHatasi = (h: unknown): boolean => {
  const kod = h instanceof Error ? (h as Error & { code?: unknown }).code : undefined;
  return typeof kod === 'string' && kod.startsWith('22');
};

async function satirYazKorumali(db: Db, yaz: () => Promise<boolean>): Promise<boolean> {
  try {
    const r = await kayitNoktasi(db, yaz);
    return r.tamam && r.deger;
  } catch (hata) {
    if (veriBicimiHatasi(hata)) return false;
    throw hata;
  }
}

async function satirYaz(db: Db, kaynak: OkumaKaynagi, satir: Readonly<Record<string, string>>, zaman: Date, secenek: { gecmis?: boolean } = {}): Promise<boolean> {
  if (kaynak === 'is-emri-durumu') {
    const k = isEmriDurumuOku(satir);
    if (k) {
      await s.isEmriDurumuYaz(db, k, zaman);
      await adetOnayinaAl(db, k, zaman, await sayimGecerliligi(db, k), await sayimKipi(db));
      await hareketleriAl(db, k, zaman, secenek);
    }
    return k !== null;
  }
  if (kaynak === 'durus') {
    const k = durusOku(satir);
    if (k) await s.durusYaz(db, k, zaman);
    return k !== null;
  }
  const k = alarmOku(satir);
  if (k) await s.alarmYaz(db, k, zaman);
  return k !== null;
}

// 5099: kişinin istediği okumanın satırları olağan okumanın yolundan yazılır. Okuma sürerken olağan okumanın yazdığı satır daha yenidir ve ezilmez:
// eski adet geri yazılsaydı aradaki fark eksi sayım olurdu.
export async function istenenSayimlariAl(db: Db, k: { durum: readonly TabloSatiri[]; red: readonly TabloSatiri[]; okumaBasi: Date; zaman: Date }): Promise<{ smartesIdleri: number[]; redIdleri: number[] }> {
  await s.aktarimSirasiAl(db);
  const yeni = await s.sonraOkunanlar(db, k.durum.flatMap((x) => isEmriDurumuOku(x)?.smartesId ?? []), k.red.flatMap((x) => redOku(x)?.smartesId ?? []), k.okumaBasi);
  const kip = await sayimKipi(db);
  const sonuc = { smartesIdleri: [] as number[], redIdleri: [] as number[] };
  for (const satir of k.durum) {
    const id = isEmriDurumuOku(satir)?.smartesId;
    if (id === undefined) continue;
    if (yeni.durum.has(id) || await satirYazKorumali(db, () => satirYaz(db, 'is-emri-durumu', satir, k.zaman, { gecmis: true }))) sonuc.smartesIdleri.push(id);
  }
  for (const satir of k.red) {
    const r = redOku(satir);
    if (r === null) continue;
    if (yeni.red.has(r.smartesId) || await satirYazKorumali(db, async () => { await s.redYaz(db, r, k.zaman); await hurdaOnayinaAl(db, r, k.zaman, kip); return true; })) sonuc.redIdleri.push(r.smartesId);
  }
  return sonuc;
}

/* ---------------- kalite, hurda, ambar okuması (SME-20) ---------------- */

export type KaliteAmbarSonucu = OkumaSonucu;

// Yalnız okur ve saklar: kayıt SmartES kimliğiyle tekildir, SmartES'te hiçbir işaret konmaz, hiçbir kayıt silinmez ya da değiştirilmez
// (Reject/Warehouse/QualityControl ...SetIsErp metotları çağrılmaz). Okunan veri stok ya da kalite modülüne işlenmez.
export async function kaliteAmbarTuru(vt: Veritabani, kaynak: KaliteAmbarKaynagi, o: TurOrtami): Promise<KaliteAmbarSonucu> {
  const bas = await vt.tx(async (db) =>
    (await engel(db, o.istemci, KALITE_AMBAR_AYARI)) ?? { tur: 'hazir' as const, sonBitis: (await s.akisIzi(db, kaynak))?.sonBitis ?? null });
  if (bas.tur !== 'hazir') return bas;
  if (o.istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const istemci = o.istemci;
  const metot = KALITE_AMBAR_METOTLARI[kaynak];
  if (yasakMetotMu(metot)) throw new Error('Bu akış işaretleme ya da silme metodu çağıramaz.');
  const yaz = async (db: Db, satir: TabloSatiri, zaman: Date): Promise<boolean> => {
    if (kaynak === 'red') {
      const k = redOku(satir);
      if (k) {
        await s.redYaz(db, k, zaman);
        await hurdaOnayinaAl(db, k, zaman, await sayimKipi(db));
      }
      return k !== null;
    }
    if (kaynak === 'ambar') {
      const k = ambarOku(satir);
      if (k) await s.ambarYaz(db, k, zaman);
      return k !== null;
    }
    const k = kaliteOku(satir);
    if (k) await s.kaliteYaz(db, k, zaman);
    return k !== null;
  };
  return pencereliOkuma(vt, o, istemci, bas.sonBitis, {
    anahtar: kaynak,
    oku: (p) => istemci.liste(metot, kaliteAmbarParametreleri(kaynak, p)),
    basarili: (db, sonBitis, zaman, okunan, kimliksiz) => s.akisBasarili(db, kaynak, sonBitis, zaman, okunan, kimliksiz),
    hatali: (db, zaman, ileti) => s.akisHatali(db, kaynak, zaman, ileti),
    atlandi: (db, sonBitis, zaman, ileti) => s.akisAtlandi(db, kaynak, sonBitis, zaman, ileti),
    yaz,
    aktarilan: kaynak === 'red' ? { sutun: 'red_id', kimlik: (x) => redOku(x)?.smartesId ?? null } : null,
  }).then(async (r) => {
    // 4277: doğrudan kipte okunan fire aynı turda yazılır.
    if (kaynak === 'red' && r.tur === 'okundu') await vt.tx((db) => sayimlariYaz(db, o.saat()));
    return r;
  });
}

/* ---------------- iş emri gönderimi (SME-14, SME-15) ---------------- */

// cevrilen: 4529 D2 numara düzeltmesi (yalnız olduğu turda).
export type GonderimSonucu = Engel | { tur: 'islendi'; gonderilen: number; kapanan: number; hatali: number; cevrilen?: number; devam?: true } | { tur: 'atlandi'; ileti: string };

async function eslemeHaritasi(db: Db, tur: EslemeTuru): Promise<Map<number, string>> {
  return new Map((await s.eslemeler(db, tur)).map((e) => [e.tmiId, e.smartesKod]));
}

// SmartES istasyon kodu: önce istasyonun kendi eşlemesi, yoksa iş merkezinin eşlemesi (SmartES'te Torna ve Freze tek istasyondur).
// İkisi de yoksa istasyon SmartES'e bağlı sayılmaz. Merkez eşlemesi yoksa istasyon listesi okunmaz.
type IstasyonKoduCozucu = (istasyonId: number | null) => string | undefined;

async function istasyonKoduCozucu(db: Db): Promise<IstasyonKoduCozucu> {
  const c = await istasyonEslemesiCozucu(db);
  return (istasyonId) => c(istasyonId)?.kod;
}

// 3658: aynı çözüm, eşlemenin hangi kayıttan geldiğini de söyler (istasyonun kendisi mi, iş merkezi mi).
async function istasyonEslemesiCozucu(db: Db): Promise<(istasyonId: number | null) => { kod: string; kaynak: 'istasyon' | 'is-merkezi' } | undefined> {
  const istasyonKodlari = await eslemeHaritasi(db, 'istasyon');
  const merkezKodlari = await eslemeHaritasi(db, 'is-merkezi');
  const merkezeBagli = merkezKodlari.size === 0
    ? new Map<number, number>()
    : new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  return (istasyonId) => {
    if (istasyonId === null) return undefined;
    const kendi = istasyonKodlari.get(istasyonId);
    if (kendi !== undefined) return { kod: kendi, kaynak: 'istasyon' };
    const merkezId = merkezeBagli.get(istasyonId);
    const merkez = merkezId === undefined ? undefined : merkezKodlari.get(merkezId);
    return merkez === undefined ? undefined : { kod: merkez, kaynak: 'is-merkezi' };
  };
}

// Gönderim listesi: planlı ve başlamış iş emirlerinden SmartES karşılığı olan istasyondakiler. Karşılığı olmayan istasyon
// SmartES'e bağlı sayılmaz; iş emri sessizce atlanır. Makine karşılığı yoksa makine boş gider (operatör seçer, brief tuzak 13).
const tipKodu = (id: number | undefined, tipler: ReadonlyMap<number, string>, onekler: ReadonlyMap<number, string>): OperasyonTipiKodu | null => {
  const kod = id === undefined ? undefined : tipler.get(id);
  return id === undefined || kod === undefined ? null : { kod, smartesOnek: onekler.get(id) ?? null };
};

// 5766: adımın işlediği parça (çok katmanlı emirde alt parça); emrin kendi ürününün adımı haritada yoktur.
export async function altParcaAdimlari(db: Db, adimlar: readonly EmirAdimi[]): Promise<Map<number, AdimParcasi>> {
  return adimParcalari(adimlar, await isEmriDugumleri(db, adimlar.map((a) => a.isEmriId)));
}
export const parcaliAdimlar = (adimlar: readonly EmirAdimi[], parcalar: ReadonlyMap<number, AdimParcasi>): (EmirAdimi & { dugum?: string })[] =>
  adimlar.map((a) => { const p = parcalar.get(a.isEmriId); return p === undefined ? a : { ...a, dugum: p.dugum }; });

// Operasyon kodu SmartES'in operasyon listesi okununca kurulur (geçici tip kuralı); bu aşamada yalnız tip bilgisi taşınır.
// 4529: değişim süresi iş emri kopyasında yoktur, emrin rota revizyonundaki adımdandır; rota aynı kattadır (ADR 0006), bağla gelir.
// Bağ kurulmamışsa değişim bilinmez (null): üretim süresi birim süredir.
export type RotaSureCozucusu = (db: Db, istekler: readonly { revizyonId: number; makineId: number | null }[]) => Promise<ReadonlyMap<number, { degisimSuresiDk: number | null }>[]>;
let rotaSureCozucusu: RotaSureCozucusu | null = null;
export const rotaSureCozucusuKaydet = (c: RotaSureCozucusu | null): void => { rotaSureCozucusu = c; };

// degisimSuresiDk yalnız süre gönderimi açıkken okunur (emrin rota revizyonundaki adımdan); kapalıyken null.
// projeId yalnız proje gönderimi açıkken ve emrin projesi varken dolu (projeKodu ile birlikte).
export type GidecekAday = Omit<GidecekIsEmri, 'operasyonKodu'> & { operasyonTipi: OperasyonTipiKodu | null; numara: number; degisimSuresiDk: number | null; projeId: number | null; baslangicPlanli: boolean;
  // 5766: alt parçanın adımında parçanın stok kodları (kart, SmartES); emrin kendi ürününde null.
  parcaKodlari: readonly string[] | null;
  // Seçilen makine başta, adaylar sırayla; SmartES karşılığı olmayanın kodu null.
  makineler: readonly { id: number; secilen: boolean; smartesKod: string | null }[];
  // Emri beklemede ve adım başlamamış: listede kalır (çıksa kapanış bildirimi giderdi), gönderilmez.
  beklemede: boolean };

// `emirler` verilirse yalnız o emirlerin adımları.
export async function gidecekIsEmirleri(db: Db, bugun: string, sureAcik = false, projeAcik = false, emirler?: ReadonlySet<number>): Promise<GidecekAday[]> {
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((x) => [x.id, x.kod]));
  const tipOnekleri = await eslemeHaritasi(db, 'operasyon-tipi');
  const istasyonKodu = await istasyonKoduCozucu(db);
  const makineKodlari = await eslemeHaritasi(db, 'makine');
  // Rotasız emrin adımı yeni gönderim kapsamında değildir; yalnız giden kutusunda kaydı olan (kapanmamış) adım listede kalır: durmuş adım
  // "Yeniden gönder" ile gider, SmartES'in kabul ettiği adım bitene kadar listede durur (çıksa kapanış bildirimiyle pasif olurdu) (3705). Bekletme için kapatılan da durur: çıksa bekletme kalkınca açılmazdı.
  const rotasizlar = await rotasizIsEmirleri(db);
  const bekletmeninKapattigi = await bekletmeIzleri(db, rotasizlar.map((i) => i.id));
  const takilan = new Set((await s.gidenSatirlari(db, rotasizlar.map((i) => i.id))).filter((g) => g.durum !== 'kapandi' || bekletmeninKapattigi.get(g.isEmriId)?.kapatti != null).map((g) => g.isEmriId));
  const isler = [...(await planlanacakIsEmirleri(db)), ...rotasizlar.filter((i) => takilan.has(i.id))].filter((i) => emirler === undefined || emirler.has(i.uretimEmriId));
  const adimlar = await emirAdimlari(db, isler.map((i) => i.uretimEmriId));
  const parcalar = await altParcaAdimlari(db, adimlar);
  const islenen = [...isler.map((i) => i.malzemeNo), ...[...parcalar.values()].map((p) => p.malzemeNo)];
  const malzemeler = await malzemeOzetleri(db, islenen);
  // 4531: kartta SmartES kodu varsa stok o koddur (SmartES'teki eski stok); yoksa CORE stok kodu.
  const stokKodlari = await smartesKodlari(db, islenen);
  const revizyonlar = sureAcik ? [...new Set(isler.map((i) => i.kaynakRotaRevizyonId).filter((r): r is number => r != null))] : [];
  const cozucu = rotaSureCozucusu;
  const okunan = cozucu === null || revizyonlar.length === 0 ? [] : await cozucu(db, revizyonlar.map((revizyonId) => ({ revizyonId, makineId: null })));
  const rotaSureleri = new Map(okunan.map((m, k) => [revizyonlar[k], m]));
  const numaralar = turIciNumaralar(parcaliAdimlar(adimlar, parcalar));
  // 4531 D3: SmartES'ten gelen emrin adımı SmartES'e geri gitmez (iş SmartES'te zaten var).
  const smartesten = await smartesKaynakliEmirler(db, [...new Set(isler.map((i) => i.uretimEmriId))]);
  // 4549 D5: aday makineler de gider (iş emri o makinelerde de görünür); ana makine başta.
  const adaylar = await isEmriAdayMakineleri(db, isler.map((i) => i.id));

  // 4584: proje gönderimi açıkken emrin projesi (kodu CORE'daki gibi gider).
  const emirProjeleri = projeAcik ? await emirlerinProjeleri(db, isler.map((i) => i.uretimEmriId)) : new Map<number, number>();
  const projeKodlari = await projeKodAdlari(db, [...new Set(emirProjeleri.values())]);
  const bekletilen = await bekleyenEmirler(db, [...new Set(isler.map((i) => i.uretimEmriId))]);
  const sonuc: GidecekAday[] = [];
  for (const i of isler) {
    if (i.durum !== 'planli' && i.durum !== 'basladi') continue;
    if (smartesten.has(i.uretimEmriId)) continue;
    // İş emrinin istasyonu planlanacak listede yok; özetten okunur (BASKA-MODUL-ISTEKLERI madde 2).
    const ozet = await isEmriOzeti(db, i.id);
    const kod = istasyonKodu(ozet?.istasyonId ?? null);
    const parca = parcalar.get(i.id);
    const malzemeNo = parca?.malzemeNo ?? i.malzemeNo;
    const malzeme = malzemeler.get(malzemeNo);
    if (kod === undefined || malzeme === undefined) continue;
    const secilen = i.kaynak?.tur === 'makine' ? i.kaynak.id : null;
    const isMakineleri = [...(secilen === null ? [] : [{ id: secilen, secilen: true }]), ...(adaylar.get(i.id) ?? []).filter((m) => m !== secilen).map((id) => ({ id, secilen: false }))];
    sonuc.push({
      isEmriId: i.id, emirNo: i.emirNo, opNo: i.opNo, ad: i.ad, durum: i.durum, adet: i.adimAdedi ?? i.adet, oncelik: i.oncelik,
      teslim: i.teslim, baslangic: i.baslangic ?? bugun, baslangicPlanli: i.baslangic != null, beklemede: ozet?.durum === 'bekliyor' && bekletilen.has(i.uretimEmriId), ayarSuresiDk: i.ayarSuresiDk, birimSureDk: i.birimSureDk, istasyonKodu: kod,
      makineKodu: makineKoduAlani(i.kaynak?.tur === 'makine' ? (makineKodlari.get(i.kaynak.id) ?? null) : null, (adaylar.get(i.id) ?? []).map((m) => makineKodlari.get(m))), stokNo: stokKodlari.get(malzemeNo) ?? malzeme.kod, stokAdi: malzeme.ad,
      parcaKodlari: parca === undefined ? null : stokKodlariAl(malzemeNo, malzeme.kod, stokKodlari),
      makineler: isMakineleri.map((m) => ({ ...m, smartesKod: makineKodlari.get(m.id) ?? null })),
      // Alan yoksa (planın kendi denediği emir) ya da tip silinmişse adım tipsizdir.
      operasyonTipi: tipKodu(i.operasyonTipiId, tipler, tipOnekleri), numara: numaralar.get(i.id) ?? i.opNo,
      degisimSuresiDk: (i.kaynakRotaRevizyonId == null ? undefined : rotaSureleri.get(i.kaynakRotaRevizyonId))?.get(i.opNo)?.degisimSuresiDk ?? null,
      ...projeAlani(emirProjeleri.get(i.uretimEmriId), projeKodlari),
    });
  }
  return sonuc;
}

export const farkGunu = (iso: string): string => tarihMetni(smartesTarihi(new Date(iso)));

const stokKodlariAl = (malzemeNo: number, kod: string, smartes: ReadonlyMap<number, string>): string[] => [kod, smartes.get(malzemeNo)].filter((k) => k !== undefined);
export function gidenStok(ozet: string | null): { no: string; ad: string | null } | null {
  const alanlar = ozetAlanlari(ozet);
  const no = alanlar.get('StockNo');
  return no === undefined || no === '' ? null : { no, ad: alanlar.get('StockDescription') || null };
}

// İş emrinin bugün SmartES'e gidecek değeri (operasyon listesi okunmadan) ve özeti. Süreler açıkken CORE'dan; kapalıyken özete girmez, yeni iş
// emrinde boş (4664), var olanda gönderimden hemen önce SmartES'ten okunur.
// Elle kipinde SmartES'e gitmiş iş emri SmartES'teki numarasıyla güncellenir: adımın CORE numarası değişince (adım araya girdi, iş bölündü)
// yeni numara ikinci bir iş emri açar, eskisi açık kalırdı. Elle eşlenen kayıtta yalnız adet CORE'dan gider, özet de yalnız odur.
export function gonderimDegeri(a: GidecekAday, g: s.GidenSatiri | null, bugun: string, sureAcik: boolean, elle: boolean) {
  const bagli = g !== null && g.smartesId !== null;
  const no = g !== null && (bagli || (elle && g.ozet != null)) ? g.smartesIsEmriNo : smartesIsEmriNo(a.emirNo, a.opNo);
  const kur = (x: GidecekIsEmri, sureler_: SmartesSureleri): Parametreler =>
    isEmriParametreleri(x, 'yok', bugun, sureler_).map(([ad, d]) => (ad === 'WorkOrdersNo' ? [ad, no] as const : [ad, d] as const));
  const { operasyonTipi, numara, degisimSuresiDk, projeId: _p, baslangicPlanli: _b, beklemede: _h, parcaKodlari, makineler: _m, ...bugunku } = a;
  const sureler = sureAcik ? acikSureler(a.ayarSuresiDk, a.birimSureDk, degisimSuresiDk) : BOS_SURELER;
  // 4528 b: gönderilmiş iş emri gönderdiği kodla kalır; liste yeniden aranmaz (SmartES o kodu kabul etmişti).
  const korunan = korunanKod(ozetAlanlari(g?.ozet ?? null).get('OperationCode'), operasyonTipi);
  const stok = korunanStok(gidenStok(g?.ozet ?? null), parcaKodlari, korunan);
  const cekirdek = stok === null ? bugunku : { ...bugunku, stokNo: stok.no, stokAdi: stok.ad };
  // Tip yoksa kod yoktur: özet boş kodla kurulur, tip sonradan konunca özet değişir ve adım hemen yeniden denenir.
  const kod = korunan ?? (operasyonTipi === null ? null : smartesOperasyonKodu(numara, operasyonTipi));
  const i: GidecekIsEmri = { ...cekirdek, operasyonKodu: kod ?? '' };
  const p = kur(i, sureler);
  return { no, kur, cekirdek, sureler, korunan, kod, i, p, ozet: bagli ? bagOzeti(a.adet) : gonderimOzeti(p, sureAcik) };
}

function projeAlani(projeId: number | undefined, kodlar: ReadonlyMap<number, { kod: string }>): { projeId: number | null; projeKodu?: string } {
  const kod = projeId === undefined ? undefined : kodlar.get(projeId)?.kod;
  return projeId === undefined || kod === undefined ? { projeId: null } : { projeId, projeKodu: kod };
}

// 4584: proje tanımı açılmadan projeli iş emri gitmez (SmartES bilmediği proje koduyla ne yapar, BİLMİYORUM); neden adımda görünür.
// 4651: proje henüz açılmadıysa (izi yok ya da niyet) bekleme hata değildir (aciliyor); reddedilen ya da belirsiz proje bugünkü gibi hatadır.
function projeBeklemesi(iz: { durum: string } | undefined, kod: string): { ileti: string; aciliyor: boolean } | null {
  if (iz?.durum === 'gonderildi' || iz?.durum === 'zaten-var') return null;
  if (iz?.durum === 'belirsiz') return { ileti: `SmartES'te ${kod} projesinin açılışı belirsiz; SmartES'te kontrol edin (Hazırlık kontrolü > Proje kodu ve proje tanımı)`, aciliyor: false };
  if (iz?.durum === 'hata') return { ileti: `SmartES ${kod} projesini açmadı; proje tanımı yeniden denenecek`, aciliyor: false };
  return { ileti: `${PROJE_BEKLEME_IMI}SmartES'te ${kod} projesinin açılması bekleniyor`, aciliyor: true };
}

// Bir tur: değişmiş ya da hiç gönderilmemiş iş emirleri gönderilir, listeden çıkanlar kapatılır. Turda en çok GONDERIM_TUR_SINIRI
// istek; ağ hatası turu durdurur.
export async function gonderimTuru(vt: Veritabani, o: TurOrtami): Promise<GonderimSonucu> {
  const bas = await turBasi(vt, o, 'gonderim', async (db) => {
    const e = await engel(db, o.istemci);
    if (e !== null) return e;
    const bugun = smartesTarihi(o.saat()).slice(0, 10);
    const sureAcik = (await sistemAyariOku(db, SURE_AYARI)) === true;
    const projeAcik = (await sistemAyariOku(db, PROJE_AYARI)) === true;
    // İstekler adım listesinden önce okunur: tur sürerken plana alınıp gönderilen adımın isteği listede bulunamayıp düşmesin, sonraki tura kalsın.
    const istekler = await acikIstekler(db);
    const liste = await gidecekIsEmirleri(db, bugun, sureAcik, projeAcik);
    const gidenler = new Map((await s.gidenSatirlari(db, liste.map((i) => i.isEmriId))).map((g) => [g.isEmriId, g]));
    const projeIzleri = new Map(projeAcik ? (await s.tanimIzleri(db, 'proje')).map((i) => [i.tmiId, i]) : []);
    const elle = elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
    // İstek beklerken biten, iptal edilen, taslağa dönen, fasona çevrilen ya da eşlemesi kalkan adımın isteği nedeniyle kapanır; açık kalsa
    // adım başına tek açık istek kuralı sonraki göndermeyi kilitlerdi.
    const listede = new Set(liste.map((i) => i.isEmriId));
    const dusenler = [...istekler].filter((id) => !listede.has(id));
    await istekKapat(db, dusenler, { durum: 'dustu', ileti: 'Adım artık gönderilecek durumda değil' }, o.saat());
    for (const id of dusenler) istekler.delete(id);
    // Bağı koparılan, pasife alınan ya da silinen adım otomatik kipte de kendiliğinden yeniden gitmez; numarası başka açık adımda olan iş beklemededir.
    const kopuk = new Set([...await kopukBaglar(db, liste.map((i) => i.isEmriId)), ...await kapatilanlar(db, liste.map((i) => i.isEmriId))].map(([id]) => id));
    const cakisan = await numarasiBaskasinda(db, liste.map((i) => ({ isEmriId: i.isEmriId, no: smartesIsEmriNo(i.emirNo, i.opNo) })));
    const izler = await bekletmeIzleri(db, liste.map((i) => i.isEmriId));
    return { tur: 'hazir' as const, bugun, sureAcik, liste, gidenler, projeIzleri, elle, istekler, kopuk, cakisan, izler };
  });
  if (bas.tur !== 'hazir') return bas;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const { bugun, sureAcik, liste, gidenler, elle, istekler, kopuk, cakisan, izler } = bas;
  const gidecekler = liste.filter((a) => !a.beklemede);
  const gonderilebilir = (id: number): boolean => istekler.has(id) || (!elle && !kopuk.has(id));
  let { projeIzleri } = bas;
  // 4651: SmartES'te açılmamış (izi yok ya da niyette) projesi olan emir varsa proje tanımı 15 dakikalık turu beklemez: bu turda açılır, iş emri hemen ardından gider.
  if (gidecekler.some((a) => gonderilebilir(a.isEmriId) && a.projeId !== null && a.projeKodu != null && projeBeklemesi(projeIzleri.get(a.projeId), a.projeKodu)?.aciliyor === true)) {
    await tanimTuru(vt, o, 'proje');
    projeIzleri = new Map((await vt.tx((db) => s.tanimIzleri(db, 'proje'))).map((i) => [i.tmiId, i]));
  }
  // 4529: kodun adlarından biri serviste yoksa tur iş emri göndermez; neden günlüğe "atlandı" olarak düşer. Proje metodu (4584) tur başına
  // gerekince bir kez denetlenir; farkı yalnız projeli iş emrini bekletir.
  const denetimler = new Map<string, AdDenetimi>();
  const denetle = async (metot: string): Promise<AdDenetimi> => {
    const onceki = denetimler.get(metot);
    if (onceki !== undefined) return onceki;
    const d = gonderimAdDenetimi(kodParametreleri().get(metot) ?? [], await servisTanimi(istemci, metot, o.saat()), metot);
    denetimler.set(metot, d);
    return d;
  };
  const denetim = await denetle(IS_EMRI_METODU);
  if (denetim.tur === 'fark') return { tur: 'atlandi', ileti: denetim.ileti };
  const sira = denetim.sira;
  // 4529 D2: istenen numara düzeltmeleri gönderimden önce (aynı iş, aynı tur).
  const cevrilen = await numaraDuzeltmeleri(vt, o, istemci, sira, sureAcik);
  let gonderilen = 0;
  let kapanan = 0;
  let hatali = 0;
  let kalan = GONDERIM_TUR_SINIRI;

  // Süre gönderimi kapalıyken var olan iş emrinin süresi SmartES'teki değerdir; liste tur başına en çok bir kez okunur.
  let mevcut: Map<string, SmartesSureleri | string> | IstemciHatasi | null = null;
  // Liste iş emrini planlanan başlangıcıyla süzer ve bugünde biter: ileri tarihli ya da pencereden eski iş orada çıkmaz, süresi numarasıyla okunur.
  const isinSureleri = async (no: string): Promise<SmartesSureleri | string> => {
    if (mevcut === null) {
      const r = await okumaCagrisi(istemci, ILERLEME_METODU, ilerlemeParametreleri(o.saat()), o.saat());
      mevcut = r.tur === 'basarili' ? mevcutSureleriOku(r.deger, r.deger.semaSutunlari) : r;
    }
    if ('tur' in mevcut) return `SmartES'teki süre okunamadı: ${hataMetni(mevcut)}`;
    const m = mevcut.get(no);
    if (m !== undefined) return m;
    const { bas: ilk, son } = kayitPenceresi(o.saat());
    const r = await okumaCagrisi(istemci, ILERLEME_METODU, uretilenParametreleri({ ad: 'WorkOrderNo', deger: no }, ilk, son, false), o.saat());
    // SmartES cevap vermiyorsa bu turda bir daha sorulmaz: her iş yinelenen zaman aşımını beklerse tur dakikalarca sürer, öteki işler gidemez.
    if (r.tur === 'ag' || r.tur === 'zaman-asimi') mevcut = r;
    if (r.tur !== 'basarili') return `SmartES'teki süre okunamadı: ${hataMetni(r)}`;
    return mevcutSureleriOku(r.deger, r.deger.semaSutunlari).get(no) ?? `${BULUNAMADI_ONEKI}${no} (${ILERLEME_METODU}). SmartES'te silindiyse bağı koparın.`;
  };

  // SmartES "tamam" deyip işi pasif bırakabilir: bekletmenin kapattığı iş, yeni değeriyle yazıldıktan sonra yeniden okunur.
  const acilmadiNedeni = async (isEmriId: number, no: string): Promise<string | null> => {
    if (izler.get(isEmriId)?.kapatti == null) return null;
    const { bas: ilk, son } = kayitPenceresi(o.saat());
    const r = await okumaCagrisi(istemci, ILERLEME_METODU, uretilenParametreleri({ ad: 'WorkOrderNo', deger: no }, ilk, son, false), o.saat());
    if (r.tur !== 'basarili') return `sonucu doğrulanamadı. SmartES okunamadı: ${hataMetni(r)}`;
    return r.deger.map((x) => aynaSatiriOku(x, new Map())).some((x) => x?.no === no && !x.pasif) ? null : 'SmartES cevap verdi ama iş pasif kaldı';
  };

  // Çağıran metodun ad denetimini geçmiş olmalıdır (sıra o metodun servis sırası).
  const gonder = async (isEmriId: number, no: string, p: Parametreler, basari: { tur: 'gonderildi'; ozet: string } | { tur: 'kapandi' }, ardisik: number): Promise<boolean> => {
    kalan--;
    const metot = isEmriMetodu(p);
    const d = denetimler.get(metot);
    const r = await istemci.skaler(metot, servisSirasinaDiz(p, d?.tur === 'tamam' ? d.sira : sira), { yinele: true });
    const zaman = o.saat();
    const kabul = r.tur === 'basarili' && skalerBasariliMi(r.deger);
    const acilmadi = kabul && basari.tur === 'gonderildi' ? await acilmadiNedeni(isEmriId, no) : null;
    if (kabul && acilmadi === null) {
      await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => {
        await s.gidenDenemesiYaz(db, { isEmriId, smartesIsEmriNo: no, zaman, sonuc: basari, vardi: gidenler.has(isEmriId) || basari.tur === 'kapandi' });
        if (basari.tur === 'gonderildi' && !gidenler.has(isEmriId)) await kapananSayimlariAc(db, isEmriId);
        await istekKapat(db, [isEmriId], { durum: 'tamam' }, zaman);
      } });
      istekler.delete(isEmriId);
      if (basari.tur === 'gonderildi') gonderilen++;
      else kapanan++;
      return true;
    }
    const hata = acilmadi !== null ? kirp(acilmadi) : r.tur === 'basarili' ? kirp(`SmartES reddetti: ${r.deger.hata ?? ''}`) : hataMetni(r);
    const kesin = acilmadi === null && kesinRetMi(r.tur === 'basarili' ? 'ret' : r.tur, ardisik + 1, r.tur === 'http' ? r.durum : undefined);
    const sonraki = kesin ? null : new Date(zaman.getTime() + geriCekilmeMs(ardisik + 1));
    const denenen = gonderimOzeti(p, sureAcik);
    await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => {
      await s.gidenDenemesiYaz(db, { isEmriId, smartesIsEmriNo: no, zaman, sonuc: { tur: 'hata', hata, sonraki, denenen }, vardi: gidenler.has(isEmriId) || basari.tur === 'kapandi' });
      // Kesin ret isteği bitirir (yinelemek aynı cevabı getirir); bağlantı hatasında istek açık kalır, tur yeniden dener.
      if (kesin) await istekKapat(db, [isEmriId], { durum: 'hata', ileti: hata }, zaman);
    } });
    hatali++;
    return r.tur !== 'ag' && r.tur !== 'zaman-asimi';
  };

  // OperationList tur başına en çok bir kez okunur; yalnız tipli bir adım gönderilecekse.
  let operasyonListesi: { kodlar: Set<string> | null } | IstemciHatasi | null = null;
  const listeyiOku = async (): Promise<{ kodlar: Set<string> | null } | IstemciHatasi> => {
    if (operasyonListesi !== null) return operasyonListesi;
    const r = await istemci.liste(OPERASYON_LISTE_METODU, listeParametreleri('operasyon'));
    operasyonListesi = r.tur === 'basarili' ? { kodlar: operasyonListesiKodlari(r.deger) } : r;
    return operasyonListesi;
  };

  for (const a of gidecekler) {
    if (kalan <= 0) break;
    const g = gidenler.get(a.isEmriId) ?? null;
    // 16.12'de numarasız gitmiş iş emri (SMRT…): numara düzeltmesi eşleyene dek güncellenmez. Bu turda çevrilen, özeti değiştiği için
    // listede eski özetle durur; sonraki turda yeni özetle değerlendirilir.
    if (eskiBicimOzetMi(g?.ozet ?? null)) continue;
    const deger = gonderimDegeri(a, g, bugun, sureAcik, elle);
    const { no } = deger;
    // Bekleme nedeni: kayıt hata olarak yazılır, geri çekilmeyle yeniden denenir; öteki adımlar gönderilmeye devam eder.
    const bekle = async (ileti: string, denenen: string): Promise<void> => {
      const zaman = o.saat();
      const sonuc = { tur: 'hata' as const, hata: kirp(ileti), sonraki: new Date(zaman.getTime() + geriCekilmeMs((g?.ardisikHata ?? 0) + 1)), denenen, cagrisiz: true as const };
      await sonucYaz(vt, o, 'gonderim', { yaz: (db) => s.gidenDenemesiYaz(db, { isEmriId: a.isEmriId, smartesIsEmriNo: no, zaman, sonuc, vardi: g !== null }) });
      hatali++;
    };
    const { operasyonTipi, numara, projeId } = a;
    const { cekirdek, sureler, korunan, kur } = deger;
    let { kod, i, p, ozet } = deger;
    if (!gonderilebilir(a.isEmriId)) {
      if (g?.ozet == null || g.durum === 'kapandi') continue;
      const farklar = gonderimFarklari(g.ozet, ozet, a.baslangicPlanli, farkGunu);
      if (!isDeepStrictEqual(farklar, g.fark ?? [])) await vt.tx((db) => farkYaz(db, a.isEmriId, farklar));
      continue;
    }
    // Elle eşlenen kaydın adedini bağ güncellemesi gönderir (elle-esleme/guncelleme.ts); isteği orada kapanır.
    if (g !== null && g.smartesId !== null) continue;
    const eylem = gonderimEylemi(g, ozet, o.saat());
    if (eylem === 'atla' && istekler.has(a.isEmriId)) {
      await vt.tx((db) => istekKapat(db, [a.isEmriId], { durum: 'tamam' }, o.saat()));
      istekler.delete(a.isEmriId);
    }
    if (eylem !== 'gonder') continue;
    const sahip = g?.ozet == null ? cakisan.get(a.isEmriId) : undefined;
    if (sahip !== undefined) {
      // Giden satırı yazılmaz: aynı numaralı ikinci satır, eşlenmiş adımın sayımını belirsiz yapardı.
      await vt.tx((db) => istekKapat(db, [a.isEmriId], { durum: 'hata', ileti: numaraBaskasindaIletisi(no) }, o.saat()));
      istekler.delete(a.isEmriId);
      continue;
    }
    if (operasyonTipi === null || kod === null) {
      await bekle('Adımın operasyon tipi yok', ozet);
      continue;
    }
    if (korunan === null) {
      const liste_ = await listeyiOku();
      if ('tur' in liste_) {
        await bekle(`SmartES operasyon listesi okunamadı: ${hataMetni(liste_)}`, ozet);
        return { tur: 'islendi', gonderilen, kapanan, hatali };
      }
      if (liste_.kodlar === null) {
        await bekle('SmartES operasyon listesinde kod alanı okunamadı', ozet);
        continue;
      }
      // Geçici tip (tip kodu listede aynen var) listeden yeniden hesaplanır; özet de buna göre kurulur.
      // Bozuk birleşik kod (numaralı tip kodu, önek yok) gönderilmez ve özette de görünmez: kod boş kalır.
      const kurulan = operasyonKoduKur(numara, operasyonTipi, liste_.kodlar);
      kod = smartesOperasyonKodu(numara, operasyonTipi, liste_.kodlar);
      i = { ...cekirdek, operasyonKodu: kurulan.nedenKodu === 'onek-yok' ? '' : (kod ?? '') };
      p = kur(i, sureler);
      ozet = gonderimOzeti(p, sureAcik);
      if (kurulan.kod === null || kod === null) {
        await bekle(kurulan.neden ?? `SmartES'te ${kod ?? ''} operasyonu yok`, ozet);
        continue;
      }
    }
    if (gonderimEylemi(g, ozet, o.saat()) !== 'gonder') continue;
    if (projeId !== null && i.projeKodu != null) {
      const beklet = projeBeklemesi(projeIzleri.get(projeId), i.projeKodu);
      if (beklet !== null) {
        if (beklet.aciliyor) {
          const zaman = o.saat();
          await sonucYaz(vt, o, 'gonderim', { yaz: (db) => s.projeBeklemesiYaz(db, { isEmriId: a.isEmriId, smartesIsEmriNo: no, zaman, ileti: beklet.ileti, denenen: ozet }) });
        } else {
          await bekle(beklet.ileti, ozet);
        }
        continue;
      }
      const pd = await denetle(IS_EMRI_PROJE_METODU);
      if (pd.tur === 'fark') {
        await bekle(pd.ileti, ozet);
        continue;
      }
    }
    // SmartES'te kabul edilmiş iş emri (önceki özet var): süre kapalıyken SmartES'teki süre aynen geri gider.
    if (!sureAcik && g?.ozet != null) {
      const m = await isinSureleri(no);
      if (typeof m === 'string') {
        await bekle(m, ozet);
        continue;
      }
      p = kur(i, m);
    }
    if (!(await gonder(i.isEmriId, no, p, { tur: 'gonderildi', ozet }, g?.ardisikHata ?? 0))) return { tur: 'islendi', gonderilen, kapanan, hatali };
  }

  let kapanisKaldi = false;
  let cevapYok = false;
  if (kalan > 0) {
    const sinir = kalan;
    const { sonuc: kapanislar, yeniSahipli, dolu } = await vt.tx(async (db) => {
      const sonuc: { g: s.GidenSatiri; kapanis: 'bitti' | 'pasif' }[] = [];
      const silinen: number[] = [];
      // Elle kipinde açık kalacak satırlar sınırı doldurmasın diye aday kümesi sınırsız okunur, sınır süzmeden sonra uygulanır.
      let adaylar = await s.kapanacaklar(db, liste.map((i) => i.isEmriId), o.saat(), elle ? null : sinir, ESKI_BICIM_IMI);
      if (elle) {
        const emirIdleri = [...(await isEmriOzetleri(db, adaylar.map((g) => g.isEmriId))).values()].map((x) => x.uretimEmriId);
        const adimlar = new Map((await emirAdimlari(db, emirIdleri)).map((a) => [a.isEmriId, a]));
        adaylar = adaylar.filter((g) => kendiligindenKapanirMi(adimlar.get(g.isEmriId))).slice(0, sinir);
      }
      for (const g of adaylar) {
        const durum = (await isEmriOzeti(db, g.isEmriId))?.durum;
        if (durum === undefined) silinen.push(g.isEmriId);
        if (g.ozet !== null) sonuc.push({ g, kapanis: durum === 'tamam' ? 'bitti' : 'pasif' });
      }
      return { sonuc, yeniSahipli: await s.numarasiYenidenKullanilan(db, silinen), dolu: adaylar.length >= sinir };
    });
    kapanisKaldi = dolu;
    // Kapatılamayan iş nedenini yazar ve artan beklemeyle denenir: yoksa her tur yeniden okunur, sınırı doldurup ötekilerin kapanmasını durdururdu.
    const kapatilamadi = async (g: s.GidenSatiri, neden: string): Promise<void> => {
      const zaman = o.saat();
      const hata = { tur: 'hata' as const, hata: kirp(neden), sonraki: new Date(zaman.getTime() + geriCekilmeMs(g.ardisikHata + 1)), denenen: g.ozet ?? '', cagrisiz: true as const };
      await sonucYaz(vt, o, 'gonderim', { yaz: (db) => s.gidenDenemesiYaz(db, { isEmriId: g.isEmriId, smartesIsEmriNo: g.smartesIsEmriNo, zaman, sonuc: hata, vardi: true }) });
      hatali++;
    };
    for (const { g, kapanis } of kapanislar) {
      // Silinip aynı OP ile yeniden eklenen adımın işi SmartES'te yenisinindir: eskisinin kapanışı onu kapatırdı,
      // kalan izi de sayımı iki adıma bağlardı.
      if (yeniSahipli.has(g.isEmriId)) {
        await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => { await bagiSil(db, g.isEmriId); } });
        continue;
      }
      const ozet = g.ozet ?? '';
      let sureler: SmartesSureleri | null = null;
      if (!ozetteSureVarMi(ozet)) {
        const m = await isinSureleri(g.smartesIsEmriNo);
        if (typeof m === 'string') { await kapatilamadi(g, m); continue; }
        sureler = m;
      }
      const p = kapanisParametreleri(ozet, kapanis, sureler);
      if (p === null) { await kapatilamadi(g, 'SmartES\'e gönderilen değerler okunamadı; SmartES\'te elle kapatın'); continue; }
      // Proje koduyla gitmiş iş emri aynı metotla kapanır; metodun adları tutmazsa bu tur kapatılmaz.
      const ad = await denetle(isEmriMetodu(p));
      if (ad.tur === 'fark') {
        await kapatilamadi(g, ad.ileti);
        continue;
      }
      if (!(await gonder(g.isEmriId, g.smartesIsEmriNo, p, { tur: 'kapandi' }, g.ardisikHata))) { cevapYok = true; break; }
    }
  }
  // Tur sınırı dolduysa kalan istekler 5 dakikalık yedek turu beklemez.
  // Kişinin seçtiği eski işler de beklemez; kapanan ya da nedeni yazılan iş sıradan çıktığı için turlar biter. SmartES cevap vermiyorsa yedek tur beklenir.
  const devam = (elle && kalan <= 0 && gidecekler.some((a) => istekler.has(a.isEmriId))) || (!cevapYok && (kalan <= 0 || kapanisKaldi) && await vt.tx((db) => istenenKapanisVarMi(db, o.saat())));
  return { tur: 'islendi', gonderilen, kapanan, hatali, ...(cevrilen > 0 ? { cevrilen } : {}), ...(devam ? { devam } : {}) };
}

/* ---------------- 4529 D2: bir kerelik numara düzeltmesi ---------------- */

// Çevirme isteği gönderim işinde yürür (aynı iş: gönderimle yarışmaz) ve SmartES isteği transaction dışındadır. Kuyruk süreç belleğindedir:
// sunucu yeniden başlarsa istek yinelenir; çevirme kendini yineleyebilir (SmartES'te çevrilmiş kayıt yeniden çevrilmez).
const numaraKuyrugu = new Map<number, string>();
const numaraSonuclari = new Map<number, string>();

export interface NumaraOnizlemesi {
  hazir: boolean;
  ileti: string | null;
  adimlar: { isEmriId: number; hedefNo: string; smartesNo: string | null; durum: NumaraDurumu; neden: string | null; sirada: boolean; sonDeneme: string | null }[];
}

async function smartesIsEmirleri(istemci: SmartesIstemcisi, simdi: Date): Promise<SmartesIsEmriSatiri[] | string> {
  const stoklar = await smartesStoklari(istemci, simdi);
  if (typeof stoklar === 'string') return `SmartES iş emirleri okunamadı: ${stoklar}`;
  const r = await okumaCagrisi(istemci, ILERLEME_METODU, ilerlemeParametreleri(simdi), simdi);
  if (r.tur !== 'basarili') return `SmartES iş emirleri okunamadı: ${hataMetni(r)}`;
  const bos = stokListesiEksigi(stoklar, r.deger);
  if (bos !== null) return `SmartES iş emirleri okunamadı: ${bos}`;
  return r.deger.map((x) => smartesIsEmriSatiriOku(x, stoklar)).filter((x) => x !== null);
}

// 4584: stok kodu STOCK_ID ile çözülür; liste turda bir kez okunur (yalnız okuma). Okunamazsa tur durur: kodsuz satır yazılırsa
// bütün aynayı stok-yok'a düşürürdü.
// 4599: boş StockNo ile liste boş gelirse parametresiz bir kez daha okunur; ikisi de boşsa boş harita döner, satırlar STOCK_ID taşıyorsa
// tur stokListesiEksigi ile durur.
export async function smartesStoklari(istemci: SmartesIstemcisi, simdi: Date): Promise<SmartesStoklari | string> {
  const r = await okumaCagrisi(istemci, STOK_LISTESI_METODU, STOK_LISTESI_PARAMETRELERI, simdi);
  if (r.tur !== 'basarili') return `${STOK_LISTESI_METODU}: ${hataMetni(r)}`;
  let satirlar = r.deger;
  if (satirlar.length === 0) {
    const y = await okumaCagrisi(istemci, STOK_LISTESI_METODU, STOK_LISTESI_YEDEK_PARAMETRELERI, simdi);
    if (y.tur === 'basarili') satirlar = y.deger;
  }
  return stokListesiOku(satirlar) ?? kirp(`${STOK_LISTESI_METODU} cevabında ID ve STOCK_NO bulunamadı; alan adı doğrulanana kadar ayna yazılmaz.`);
}

// 4584 md4: proje kodu PROJECT_ID ile çözülür; liste yalnız projeli satır görülünce, turda en çok bir kez okunur. Okunamazsa null:
// satırın projesi bilinmiyor sayılır (aynadaki önceki değer kalır), ayna durmaz.
export async function smartesProjeleri(istemci: SmartesIstemcisi, simdi: Date): Promise<SmartesProjeleri | null> {
  const r = await okumaCagrisi(istemci, PROJE_LISTESI_METODU, PROJE_LISTESI_PARAMETRELERI, simdi);
  return r.tur === 'basarili' ? projeListesiOku(r.deger) : null;
}

const eskiGonderimler = async (db: Db): Promise<EskiGonderim[]> =>
  (await s.eskiBicimGidenler(db, ESKI_BICIM_IMI)).flatMap((g) => {
    const e = g.ozet === null ? null : eskiGonderimOku(g.isEmriId, g.ozet);
    return e === null ? [] : [e];
  });

// Önizleme: SmartES'e yalnız okuma gider; hiçbir şey yazılmaz.
export async function numaraOnizlemesi(db: Db, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<NumaraOnizlemesi> {
  const eskiler = await eskiGonderimler(db);
  const bos = (ileti: string): NumaraOnizlemesi => ({
    hazir: false, ileti, adimlar: eskiler.map((e) => ({ isEmriId: e.isEmriId, hedefNo: e.hedefNo, smartesNo: null, durum: 'eslesmedi', neden: null, sirada: numaraKuyrugu.has(e.isEmriId), sonDeneme: numaraSonuclari.get(e.isEmriId) ?? null })),
  });
  if (eskiler.length === 0) return { hazir: true, ileti: null, adimlar: [] };
  const e = await engel(db, istemci);
  if (e !== null || istemci === null) return bos('SmartES bağlantısı kapalı');
  const satirlar = await smartesIsEmirleri(istemci, simdi);
  if (typeof satirlar === 'string') return bos(satirlar);
  const servis = await servisParametreleri(istemci, NUMARA_METODU, simdi);
  // Ad kümesi denetimi: örnek değerler boş olabilir, hazır olmayı yalnız adlar belirler.
  const ornek = numaraParametreleri(servis, { no: 'ORN' }, { isEmriId: 1, hedefNo: 'ORN', takipNo: null, stok: null, istasyon: null, operasyon: null });
  return {
    hazir: ornek.tur === 'tamam', ileti: ornek.tur === 'fark' ? ornek.ileti : null,
    adimlar: eskiler.map((x) => {
      const m = numaraEslesmesi(x, satirlar);
      return { isEmriId: x.isEmriId, hedefNo: x.hedefNo, smartesNo: m.satir?.no ?? null, durum: m.durum, neden: m.neden, sirada: numaraKuyrugu.has(x.isEmriId), sonDeneme: numaraSonuclari.get(x.isEmriId) ?? null };
    }),
  };
}

// Çevirme isteği (uç, transaction içinde): yalnız eski özetli adımlar sıraya girer; çevirme bir sonraki gönderim turunda.
export async function numaraDuzeltmeIstegi(db: Db, istek: readonly { isEmriId: number; smartesNo: string }[]):
  Promise<{ sirada: number; atlanan: number; adimlar: (EskiGonderim & { smartesNo: string })[] }> {
  const eskiler = new Map((await eskiGonderimler(db)).map((e) => [e.isEmriId, e]));
  const tekil = new Map(istek.map((x) => [x.isEmriId, x.smartesNo]));
  const secilen = [...tekil].flatMap(([id, smartesNo]) => { const e = eskiler.get(id); return e === undefined ? [] : [{ ...e, smartesNo }]; });
  for (const e of secilen) numaraKuyrugu.set(e.isEmriId, e.smartesNo);
  return { sirada: secilen.length, atlanan: tekil.size - secilen.length, adimlar: secilen };
}

// Gönderim turunun başında: sıradaki her adım için SmartES numarası çevrilir; süre kapalıyken yanlış süreler 0 yazılır (CreateUpdate);
// sonra CORE özeti yeni biçime yazılır. Adım başına ayrı yazı: biri düşerse ötekiler sürer; yeniden çalıştırma çevrilmişi atlar.
async function numaraDuzeltmeleri(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi, sira: readonly string[], sureAcik: boolean): Promise<number> {
  if (numaraKuyrugu.size === 0) return 0;
  const simdi = o.saat();
  const eskiler = await vt.tx((db) => eskiGonderimler(db));
  const satirlar = await smartesIsEmirleri(istemci, simdi);
  const servis = await servisParametreleri(istemci, NUMARA_METODU, simdi);
  let cevrilen = 0;
  for (const e of eskiler) {
    if (!numaraKuyrugu.has(e.isEmriId)) continue;
    const bitir = (ileti: string | null): void => {
      numaraKuyrugu.delete(e.isEmriId);
      if (ileti === null) numaraSonuclari.delete(e.isEmriId);
      else numaraSonuclari.set(e.isEmriId, kirp(ileti));
    };
    if (typeof satirlar === 'string') { bitir(satirlar); continue; }
    const m = numaraEslesmesi(e, satirlar);
    if (m.durum === 'eslesmedi' || m.durum === 'coklu' || m.satir === null) { bitir(m.neden ?? 'Eşleşme yok'); continue; }
    const istenen = numaraKuyrugu.get(e.isEmriId);
    if (m.durum === 'cevrilecek' && m.satir.no !== istenen) { bitir(`SmartES kaydı önizlemeden sonra değişti (${istenen ?? ''} yerine ${m.satir.no}); yeniden önizleyin`); continue; }
    if (m.durum === 'cevrilecek') {
      const np = numaraParametreleri(servis, m.satir, e);
      if (np.tur === 'fark') { bitir(np.ileti); continue; }
      const r = await istemci.skaler(NUMARA_METODU, np.p, { yinele: false });
      if (r.tur !== 'basarili' || !skalerBasariliMi(r.deger)) { bitir(r.tur === 'basarili' ? `SmartES reddetti: ${r.deger.hata ?? ''}` : hataMetni(r)); continue; }
    }
    const ozet = (await vt.tx((db) => s.gidenSatirlari(db, [e.isEmriId])))[0]?.ozet ?? null;
    let yeniOzet: string | null = null;
    if (ozet !== null && !sureAcik) {
      // Süre kapalı: 16.12'de dakika x adet giden yanlış süreler 0 yazılır, iş emrinin öteki alanları son gönderildiği gibi.
      const eski = kapanisParametreleri(ozet, null, SIFIR_SURELER);
      if (eski === null) { bitir('Özet okunamadı'); continue; }
      const p: Parametreler = eski.map(([a, d]) => [a, (SURE_PARAMETRELERI as readonly string[]).includes(a) ? 0 : d] as const);
      const r = await istemci.skaler(IS_EMRI_METODU, servisSirasinaDiz(p, sira), { yinele: false });
      if (r.tur !== 'basarili' || !skalerBasariliMi(r.deger)) { bitir(`Numara çevrildi, süre yazılamadı: ${r.tur === 'basarili' ? r.deger.hata ?? '' : hataMetni(r)}`); continue; }
      yeniOzet = gonderimOzeti(p, false);
    } else if (ozet !== null) {
      // Süre açık: özet yeni adlarla yazılır, süreler eski kalır; bir sonraki tur özet farkıyla CORE süreleriyle gönderir.
      const p = kapanisParametreleri(ozet, null);
      yeniOzet = p === null ? null : gonderimOzeti(p, true);
    }
    if (yeniOzet === null) { bitir('Özet okunamadı'); continue; }
    const yazilacak = yeniOzet;
    await sonucYaz(vt, o, 'gonderim', { yaz: (db) => s.gidenDenemesiYaz(db, { isEmriId: e.isEmriId, smartesIsEmriNo: e.hedefNo, zaman: o.saat(), sonuc: { tur: 'gonderildi', ozet: yazilacak } }) });
    bitir(null);
    cevrilen++;
  }
  return cevrilen;
}

/* ---------------- 3346: üretim emrinde SmartES gönderim rozeti ---------------- */

// 4619: SmartES'ten alınan adımda geçmiş sayım okumasının durumu; bitmişse aynadaki üretilen ile CORE'a yazılan sağlam farkı. Fark uydurulup
// yazılmaz (açılıştan önce başlamış süren kaydın payı ayrılamaz): yalnız görünür. Tabanı yazılmamış adımda okuma yoktur.
export function gecmisSayimNedeni(g: s.GecmisSayimDurumu | undefined, sayilan: number, emirDurumu: string): string | null {
  if (g === undefined || !g.tabanli) return null;
  if (g.bitti === null) {
    if (emirDurumu !== 'planli' && emirDurumu !== 'basladi') return 'Geçmiş sayım tamamlanmadı: emir okuma bitmeden kapandı';
    return g.hata ?? 'Geçmiş sayım okunuyor';
  }
  const fark = g.uretilen === null ? 0 : g.uretilen - sayilan;
  return fark > 0 ? `Sayım farkı: ${String(fark)} adet (SmartES ${String(g.uretilen)}, CORE ${String(sayilan)})` : null;
}

// Yalnız CORE'daki izi okur; SmartES'e istek atmaz. Emir sırası istekteki gibi, olmayan emir cevapta yok.
// Kontrol adımı ve rotasız emrin yeni adımı gönderim listesine girmez; elle kipinde "Gönderilmedi" yazsa kimse gideremezdi.
async function bagRozetleri(db: Db, isEmriIdleri: readonly number[], kapatilan: ReadonlyMap<number, 'pasif' | 'silindi'>): Promise<(isEmriId: number) => BagHali> {
  const haller = await bagHalleri(db, isEmriIdleri);
  const kopuk = await kopukBaglar(db, isEmriIdleri);
  const kapatma = new Map((await acikKapatmalar(db, isEmriIdleri)).map((k) => [k.isEmriId, SURUYOR[k.islem]]));
  return (id) => ({ sorun: haller.get(id)?.ikinci === true ? IKINCI_KAYIT : null, acik: haller.get(id)?.acik === true, kopanNo: kopuk.get(id)?.smartesNo ?? null, kapatma: kapatma.get(id) ?? null, pasif: kapatilan.get(id) === 'pasif' });
}
const elleGitmez = (a: { planDisi: boolean; rotasiz: boolean }, g: s.GidenSatiri | null | undefined, b: BekletmeHali): boolean =>
  a.planDisi || (a.rotasiz && (g == null || (g.durum === 'kapandi' && b.iz?.kapatti == null)));

// 5453: kalite kararı bekleyen rework ve tekrar adımı gösterilmez; SmartES'te izi olan adım, kapanışı izlensin diye görünür kalır.
async function gorunenAdimlar(db: Db, adimlar: readonly EmirAdimi[]): Promise<EmirAdimi[]> {
  const gizli = await gizliAdimlar(db, [...new Set(adimlar.map((a) => a.uretimEmriId))]);
  const izli = new Set((await s.gidenSatirlari(db, [...gizli])).map((g) => g.isEmriId));
  return adimlar.filter((a) => !gizli.has(a.isEmriId) || izli.has(a.isEmriId));
}

export async function emirDurumlari(db: Db, emirIdleri: readonly number[], istemci: SmartesIstemcisi | null): Promise<SmartesEmirDurumlariCevabi> {
  const adimlar = await gorunenAdimlar(db, await emirAdimlari(db, emirIdleri));
  // 4619: SmartES'ten alınan emir gönderimde atlanır; giden kaydı aranmaz. Adım aynadaki bağla (SmartES iş emri no ipucunda) SmartES'ten
  // sayılır, bağsız adım CORE'da sayılır; emrin toplamı "SmartES'ten". Liste, başlık ve adım satırı bu tek cevabı okur.
  const smartesten = await smartesKaynakliEmirler(db, [...new Set(emirIdleri)]);
  const alinanAdimlar = adimlar.filter((a) => smartesten.has(a.uretimEmriId)).map((a) => a.isEmriId);
  const alinan = smartesten.size === 0 ? new Map<number, string>() : await s.alinanAdimNolari(db, alinanAdimlar);
  const gecmis = new Map((await s.gecmisSayimDurumlari(db, alinanAdimlar)).map((g) => [g.adim, g]));
  const sayilan = gecmis.size === 0 ? new Map<number, number>() : await adimSaglamlari(db, [...gecmis.keys()]);
  const istasyonKodu = await istasyonKoduCozucu(db);
  const baglantiAcik = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik';
  const gidenler = new Map((await s.gidenSatirlari(db, adimlar.filter((a) => !smartesten.has(a.uretimEmriId)).map((a) => a.isEmriId))).map((g) => [g.isEmriId, g]));
  const elle = elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
  const istekler = await acikIstekler(db, adimlar.map((a) => a.isEmriId));
  const kapatilan = await kapatilanlar(db, adimlar.map((a) => a.isEmriId));
  const bag = await bagRozetleri(db, adimlar.filter((a) => !smartesten.has(a.uretimEmriId)).map((a) => a.isEmriId), kapatilan);
  const bekletme = await bekletmeHalleri(db, adimlar.filter((a) => !smartesten.has(a.uretimEmriId)));
  const eskiAcik = await istenmemisEskiAciklar(db, adimlar.map((a) => a.isEmriId));
  const devreye = await devreyeDurumlari(db, [...smartesten]);
  const devralinan = await devralinanSayimlari(db, [...smartesten]);
  const yazilamayanlar = yazilamayanOzetleri(await s.yazilamayanSayimlar(db, adimlar.map((a) => a.isEmriId)));
  const emreGore = new Map<number, (AdimRozeti & { isEmriId: number; opNo: number; ad: string; beklemede?: true; yazilamayan: YazilamayanOzeti | null })[]>();
  const alinanEmre = new Map<number, SmartesEmirDurumlariCevabi['emirler'][number]['adimlar']>();
  const emirDurumu = new Map<number, string>();
  for (const a of adimlar) {
    emirDurumu.set(a.uretimEmriId, a.emirDurumu);
    const yazilamayan = yazilamayanlar.get(a.isEmriId) ?? null;
    if (smartesten.has(a.uretimEmriId)) {
      const no = alinan.get(a.isEmriId);
      const r = no === undefined
        ? { durum: null, gonderilmez: 'core-adimi' as const, smartesNo: null, neden: null }
        : { durum: 'smartesten' as const, gonderilmez: null, smartesNo: no, neden: gecmisSayimNedeni(gecmis.get(a.isEmriId), sayilan.get(a.isEmriId) ?? 0, a.emirDurumu) };
      alinanEmre.set(a.uretimEmriId, [...(alinanEmre.get(a.uretimEmriId) ?? []), { isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, ...r, yazilamayan }]);
      continue;
    }
    const gidecek = (a.emirDurumu === 'planli' || a.emirDurumu === 'basladi') && a.durum !== 'tamam' && !a.fason && !(elle && elleGitmez(a, gidenler.get(a.isEmriId), bekletme(a)));
    const r = adimRozeti({ eslemeli: istasyonKodu(a.istasyonId) !== undefined, gidecek, baglantiAcik, giden: gidenler.get(a.isEmriId) ?? null, elle: elle || kapatilan.has(a.isEmriId) ? { istek: istekler.has(a.isEmriId) } : null, bag: bag(a.isEmriId), bekletme: bekletme(a), eskiAcik: eskiAcik.has(a.isEmriId) });
    emreGore.set(a.uretimEmriId, [...(emreGore.get(a.uretimEmriId) ?? []), { isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, ...r, ...(gidecek && bekletme(a).beklemede ? { beklemede: true as const } : {}), yazilamayan }]);
  }
  const acik = new Set(['taslak', 'planli', 'basladi']);
  return {
    emirler: [...new Set(emirIdleri)].flatMap((id): SmartesEmirDurumlariCevabi['emirler'] => {
      const alinanlar = alinanEmre.get(id);
      if (alinanlar !== undefined) {
        const bagli = alinanlar.filter((a) => a.durum === 'smartesten').length;
        const neden = alinanlar.find((a) => a.neden !== null);
        const sayim = devralinan.get(id);
        return [{ emirId: id, toplam: { durum: sayim === undefined ? 'smartesten' as const : sayim === 'al' ? 'core-yonetir-al' as const : 'core-yonetir' as const, gonderilmez: null, gonderilen: 0, toplam: bagli, opNo: neden?.opNo ?? null, neden: neden?.neden ?? null }, devreye: devreye.get(id) ?? null, adimlar: alinanlar }];
      }
      const liste = emreGore.get(id);
      if (liste === undefined) return [];
      // Bitmiş ve iptal emrin rozeti yalnız kapanış bildirimi takıldıysa vardır (durdu ya da yeniden denenecek): SmartES'te iş emri
      // açık kalır (3346 Risk N1). Gerisi rozetsiz; adımlar ayrıntıda izi gösterir.
      const takilan = liste.filter((a) => a.durum === 'durdu' || a.durum === 'yeniden-denenecek' || a.durum === 'guncelleme-bekliyor' || a.durum === 'acik-kaldi' || a.durum === 'sirada');
      const toplam = acik.has(emirDurumu.get(id) ?? '') ? emirRozeti(liste)
        : takilan.length > 0 ? emirRozeti(takilan) : { ...emirRozeti([]), gonderilmez: 'adim-disi' as const };
      return [{ emirId: id, toplam, devreye: null, adimlar: liste }];
    }),
  };
}

/* ---------------- 3658: iş emri gönderimi, emir başına gruplu ---------------- */

export const ozetAlanlari = (ozet: string | null): Map<string, string> => {
  const sonuc = new Map<string, string>();
  if (ozet === null) return sonuc;
  try {
    const dizi: unknown = JSON.parse(ozet);
    if (Array.isArray(dizi)) for (const o of dizi) if (Array.isArray(o) && typeof o[0] === 'string') sonuc.set(o[0], o[1] === null || o[1] === undefined ? '' : String(o[1]));
  } catch { /* okunamayan özet alansız gösterilir */ }
  return sonuc;
};

// Yalnız CORE'daki izi okur. Gönderilen alanlar giden kutusundaki özetten (reddedilen denemede denenen özetten) gelir; istasyon eşlemesi
// ve kod kaynağı bugünkü eşlemeden. Sorunlu (durdu, yeniden denenecek) emirler her sayfada önce, sonra en son denenen.
export async function gidenEmirleri(db: Db, q: { sayfa: number; sayfaBoyu?: number | undefined }, istemci: SmartesIstemcisi | null): Promise<GidenEmirleriCevabi> {
  const boy = Math.min(q.sayfaBoyu ?? SMARTES_GIDEN_EMIR_SAYFA_BOYU, 100);
  const hafif = await s.gidenHafifSatirlari(db);
  const ozetler = await isEmriOzetleri(db, hafif.map((g) => g.isEmriId));
  const gruplar = new Map<number, { sorunlu: boolean; son: number }>();
  for (const g of hafif) {
    const emirId = ozetler.get(g.isEmriId)?.uretimEmriId;
    if (emirId === undefined) continue;
    const e = gruplar.get(emirId) ?? { sorunlu: false, son: 0 };
    e.sorunlu ||= g.durum === 'hata';
    e.son = Math.max(e.son, g.sonDeneme.getTime());
    gruplar.set(emirId, e);
  }
  const sirali = [...gruplar.entries()].sort((a, b) => Number(b[1].sorunlu) - Number(a[1].sorunlu) || b[1].son - a[1].son || b[0] - a[0]);
  const sayfa = Math.max(1, q.sayfa);
  const secilen = sirali.slice((sayfa - 1) * boy, sayfa * boy);
  const butun = await emirAdimlari(db, secilen.map(([id]) => id));
  const adimlar = await gorunenAdimlar(db, butun);
  const adimOzetleri = await isEmriOzetleri(db, adimlar.map((a) => a.isEmriId));
  const gidenler = new Map((await s.gidenAyrintilari(db, adimlar.map((a) => a.isEmriId))).map((g) => [g.isEmriId, g]));
  const numaralar = turIciNumaralar(parcaliAdimlar(butun, await altParcaAdimlari(db, butun)));
  const cozucu = await istasyonEslemesiCozucu(db);
  const istasyonKodlari = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.kod]));
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((x) => [x.id, x.kod]));
  const tipOnekleri = await eslemeHaritasi(db, 'operasyon-tipi');
  // Gidecek kod bugünkü kuralla, son okunan SmartES operasyon listesine göre kurulur; liste hiç okunmadıysa (null) listede aranmaz.
  const listeSatirlari = await s.listeSatirlari(db, 'operasyon');
  const listedekiler = listeSatirlari.length === 0 ? null : new Set(listeSatirlari.flatMap((k) => (k.var && k.kod !== null ? [k.kod.toLowerCase()] : [])));
  const baglantiAcik = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik';
  const elle = elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
  const istekler = await acikIstekler(db, adimlar.map((a) => a.isEmriId));
  const kapatilan = await kapatilanlar(db, adimlar.map((a) => a.isEmriId));
  const bag = await bagRozetleri(db, adimlar.map((a) => a.isEmriId), kapatilan);
  const bekletme = await bekletmeHalleri(db, adimlar);
  const eskiAcik = await istenmemisEskiAciklar(db, adimlar.map((a) => a.isEmriId));
  const emirler = secilen.map(([emirId, grup]) => {
    const liste = adimlar.filter((a) => a.uretimEmriId === emirId).sort((a, b) => a.opNo - b.opNo).map((a) => {
      const g = gidenler.get(a.isEmriId) ?? null;
      const eslesme = cozucu(a.istasyonId);
      const gidecek = (a.emirDurumu === 'planli' || a.emirDurumu === 'basladi') && a.durum !== 'tamam' && !a.fason && !(elle && elleGitmez(a, g, bekletme(a)));
      const r = adimRozeti({ eslemeli: eslesme !== undefined, gidecek, baglantiAcik, giden: g, elle: elle || kapatilan.has(a.isEmriId) ? { istek: istekler.has(a.isEmriId) } : null, bag: bag(a.isEmriId), bekletme: bekletme(a), eskiAcik: eskiAcik.has(a.isEmriId) });
      const alanlar = ozetAlanlari(g === null ? null : (g.durum === 'hata' ? (g.denenenOzet ?? g.ozet) : (g.ozet ?? g.denenenOzet)));
      // Tip adımın kendi operasyon_tipi_id'sinden gelir (rotasız ve plan dışı adım dahil).
      const tip = tipKodu(a.operasyonTipiId, tipler, tipOnekleri);
      const numara = numaralar.get(a.isEmriId) ?? a.opNo;
      const korunan = korunanKod(ozetAlanlari(g?.ozet ?? null).get('OperationCode'), tip);
      const gk = korunan !== null ? { kod: korunan, nedenKodu: null, neden: null } : operasyonKoduKur(numara, tip, listedekiler);
      const takildi = r.durum === 'durdu' || r.durum === 'yeniden-denenecek' || r.durum === 'guncelleme-bekliyor';
      // Gönderim listesinde olmayan (bitmiş, taslak, fason) adım yeniden gönderilse de gitmez: kod hesabı yerine bu neden yazılır.
      const listeDisi = takildi && !gidecek;
      // Önbellekteki liste eski olabilir: kod listede yok diye kurulmamış sayılmaz, yalnız not düşülür; gönderim turu listeyi taze okur.
      const gidecekKod = gk.nedenKodu === 'smartes-kodu-yok' ? smartesOperasyonKodu(numara, tip, listedekiler) : gk.kod;
      const sayi = (ad: string): number | null => { const d = alanlar.get(ad); return d === undefined || d === '' || Number.isNaN(Number(d)) ? null : Number(d); };
      const bos = (ad: string): string | null => { const d = alanlar.get(ad); return d === undefined || d === '' ? null : d; };
      return {
        isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, durum: r.durum, gonderilmez: r.gonderilmez, kapandi: g?.durum === 'kapandi',
        smartesIsEmriNo: g?.smartesIsEmriNo ?? null,
        coreIstasyonKodu: a.istasyonId === null ? null : (istasyonKodlari.get(a.istasyonId) ?? null),
        smartesIstasyonKodu: bos('WorkstationCode') ?? eslesme?.kod ?? null,
        istasyonEslemesi: eslesme?.kaynak ?? null,
        operasyonTipi: tip?.kod ?? null, operasyonOneki: tip?.smartesOnek ?? null,
        operasyonKodu: bos('OperationCode'), kodKaynagi: tip === null ? null : (tip.smartesOnek === null ? 'tip-kodu' as const : 'onek' as const),
        gidecekKod: listeDisi ? null : gidecekKod,
        gidecekNedenKodu: listeDisi ? 'liste-disi' as const : gk.nedenKodu,
        gidecekNeden: listeDisi ? 'Adım gönderim listesinde değil (bitmiş, taslak ya da fason); yeniden gönderilse de gitmez'
          : gk.nedenKodu === 'smartes-kodu-yok' ? `Son okunan SmartES listesinde ${gidecekKod ?? ''} yok` : gk.neden,
        eskiKural: takildi && !listeDisi && gidecekKod !== null && bos('OperationCode') !== gidecekKod,
        makineKodu: bos('MachineCode'), adet: sayi('Quantity'),
        denemeSayisi: g?.denemeSayisi ?? null, sonDeneme: g === null ? null : g.sonDeneme.toISOString(), sonrakiDeneme: g?.sonrakiDeneme?.toISOString() ?? null,
        neden: r.neden,
        alanlar: [...alanlar].map(([ad, deger]) => ({ ad, deger })),
      };
    });
    return {
      emirId, emirNo: adimOzetleri.get(liste[0]?.isEmriId ?? 0)?.emirNo ?? String(emirId), sorunlu: grup.sorunlu,
      gonderilen: liste.filter((a) => a.durum === 'gonderildi').length, adimSayisi: liste.length, adimlar: liste,
    };
  });
  return { toplam: sirali.length, sayfa, sayfaBoyu: boy, sorunlu: emirler.filter((e) => e.sorunlu).length, emirler };
}

/* ---------------- tanım gönderimi (SME-21) ---------------- */

export type TanimSonucuTur =
  | Engel
  | { tur: 'islendi'; niyet: number; gonderilen: number; zatenVar: number; belirsiz: number; hatali: number; turHatasi: string | null };

interface TanimAdayi {
  kayit: TanimKaydi;
  eylem: 'niyet-yaz' | 'gonder' | 'belirsiz-yap';
}

const tanimAnahtari = (k: Pick<TanimKaydi, 'tur' | 'tmiId'>): string => `${k.tur}:${k.tmiId}`;

// Gönderilecek TMI kayıtları. İstasyonda SmartES kod eşlemesi olan kayıt gitmez (karşılığı vardır); stok kartının eşleme türü yoktur,
// SmartES'te var olup olmadığı gönderimden hemen önce SmartES listesinden anlaşılır. Gönderilmiş, var olan ve belirsiz kayıt atlanır.
async function tanimAdaylari(db: Db, tur: TanimTuru, o: TurOrtami, kaynak: TanimKaynagi, niyetler: ReadonlySet<string>): Promise<TanimAdayi[]> {
  const izler = new Map((await s.tanimIzleri(db, tur)).map((i) => [i.tmiId, i]));
  const simdi = o.saat();
  const adaylar: TanimAdayi[] = [];
  const degerlendir = (k: TanimKaydi): void => {
    if (!tanimKoduUygunMu(k.kod)) return;
    const eylem = tanimEylemi(izler.get(k.tmiId) ?? null, niyetler.has(tanimAnahtari(k)), simdi);
    if (eylem !== 'atla') adaylar.push({ kayit: k, eylem });
  };
  if (tur === 'proje') {
    for (const k of await kaynak.projeler(db)) degerlendir(k);
    return adaylar;
  }
  if (tur === 'istasyon') {
    // Kendi eşlemesi ya da iş merkezinin eşlemesi olan istasyon SmartES'te ayrı istasyon olarak açılmaz.
    const istasyonKodu = await istasyonKoduCozucu(db);
    for (const k of await kaynak.istasyonlar(db)) if (istasyonKodu(k.tmiId) === undefined) degerlendir(k);
    return adaylar;
  }
  // Sayfa üst sınırı: sonSayfa bildirmeyen bir kaynak turu sonsuza kadar tutmasın.
  for (let sayfa = 1; sayfa <= 1000; sayfa++) {
    const r = await kaynak.stoklar(db, sayfa);
    for (const k of r.kayitlar) degerlendir(k);
    if (r.sonSayfa || adaylar.length >= TANIM_NIYET_SINIRI + TANIM_TUR_SINIRI) break;
  }
  return adaylar;
}

// 4531: SmartES'te açılan (ya da aynı kodla zaten olan) stokun kodu kartın SmartES kodu olur; iş emri bundan sonra o kodla gider.
// Kodu dolu ya da kodu başka kartta olan kart değişmez (tur düşmez).
async function stokKoduYaz(db: Db, k: TanimKaydi): Promise<void> {
  if (k.tur === 'stok') await smartesKoduBosaYaz(db, k.tmiId, k.kod);
}

// Bir tur: yeni kayıt için önce niyet yazılır (istek yok); niyeti önceki turda bu süreçte yazılmış kayıt, SmartES listesinde yoksa gönderilir.
// Niyeti başka süreçten kalmış ya da sonucu bilinmeyen kayıt 'belirsiz' olur ve kendiliğinden yinelenmez. Liste okunamazsa hiçbir şey gitmez.
// Hiçbir silme, işaretleme ya da güncelleme metodu çağrılmaz; yalnız SmartES'te kodu olmayan kayda tanım gider.
// yalniz: gönderim turu (4651) yalnız proje tanımını açtırır; tanım anahtarı açık olsa da istasyon ve stok bu çağrıda gitmez.
export async function tanimTuru(vt: Veritabani, o: TurOrtami, yalniz?: TanimTuru): Promise<TanimSonucuTur> {
  // Tur başına anahtar: istasyon ve stok TANIM_AYARI, proje PROJE_AYARI (4584). İkisi de kapalıysa tur akış kapalı döner.
  const e = await turBasi(vt, o, 'tanim', async (db): Promise<Engel | Set<TanimTuru>> => {
    const temel = await engel(db, o.istemci);
    if (temel !== null) return temel;
    const acik = new Set<TanimTuru>();
    for (const tur of TANIM_TURLERI) if ((yalniz === undefined || yalniz === tur) && await sistemAyariOku(db, TANIM_TUR_AYARLARI[tur])) acik.add(tur);
    return acik.size === 0 ? { tur: 'akis-kapali' } : acik;
  });
  if (!(e instanceof Set)) return e;
  const acikTurler = e;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const kaynak = o.tanimKaynagi ?? tanimKaynagi;
  const niyetler = o.niyetler ?? new Set<string>();
  const sonuc = { niyet: 0, gonderilen: 0, zatenVar: 0, belirsiz: 0, hatali: 0 };
  let turHatasi: string | null = null;
  let kalan = TANIM_TUR_SINIRI;
  let niyetKalan = TANIM_NIYET_SINIRI;
  let durdur = false;

  for (const tur of TANIM_TURLERI) {
    if (durdur) break;
    if (!acikTurler.has(tur)) continue;
    const metot = TANIM_METOTLARI[tur];
    if (yasakMetotMu(metot) || yasakMetotMu(TANIM_LISTE_METOTLARI[tur])) throw new Error('Bu akış işaretleme ya da silme metodu çağıramaz.');
    // Niyet ve belirsiz yazıları istek atmaz; süreç belleği ve sayaçlar commit'ten sonra güncellenir.
    const hazirlik = await vt.tx(async (db) => {
      const adaylar = await tanimAdaylari(db, tur, o, kaynak, niyetler);
      const gonderilecekler: TanimKaydi[] = [];
      const eklenen: string[] = [];
      const cikan: string[] = [];
      for (const a of adaylar) {
        if (a.eylem === 'belirsiz-yap') {
          await s.tanimSonucuYaz(db, tur, a.kayit.tmiId, o.saat(), { tur: 'belirsiz', hata: BELIRSIZ_ILETISI }, false);
          cikan.push(tanimAnahtari(a.kayit));
        } else if (a.eylem === 'niyet-yaz') {
          if (eklenen.length >= niyetKalan) continue;
          if (await s.tanimNiyetiYaz(db, a.kayit, o.saat())) {
            eklenen.push(tanimAnahtari(a.kayit));
            // Proje: iş emri projesini bekler; niyet bu transaction'la kalıcı olur ve bu süreçte tazedir, istek aynı turda gider (çift
            // gönderim kalkanı aynı: süreç düşerse niyet sonraki süreçte belirsiz olur).
            if (tur === 'proje') gonderilecekler.push(a.kayit);
          }
        } else {
          gonderilecekler.push(a.kayit);
        }
      }
      return { gonderilecekler, eklenen, cikan };
    });
    for (const a of hazirlik.cikan) niyetler.delete(a);
    for (const a of hazirlik.eklenen) niyetler.add(a);
    sonuc.belirsiz += hazirlik.cikan.length;
    sonuc.niyet += hazirlik.eklenen.length;
    niyetKalan -= hazirlik.eklenen.length;
    const { gonderilecekler } = hazirlik;
    if (gonderilecekler.length === 0) continue;

    // SmartES'te kodu olan kaydın adı ezilmesin: gönderimden önce liste (yalnız okuma) bir kez okunur.
    const liste = await istemci.liste(TANIM_LISTE_METOTLARI[tur], TANIM_LISTE_PARAMETRELERI[tur]);
    const kodlar = liste.tur === 'basarili' ? listedekiKodlar(tur, liste.deger) : null;
    if (liste.tur !== 'basarili' || kodlar === null) {
      turHatasi = liste.tur !== 'basarili'
        ? hataMetni(liste)
        : kirp(`${TANIM_LISTE_METOTLARI[tur]} cevabında kod alanı bulunamadı; alan adı doğrulanana kadar tanım gönderilmez.`);
      continue;
    }
    for (const k of gonderilecekler) {
      const zaman = o.saat();
      const niyettenCik = (): void => { niyetler.delete(tanimAnahtari(k)); };
      if (kodlar.has(k.kod.toLowerCase())) {
        await vt.tx(async (db) => { await s.tanimSonucuYaz(db, tur, k.tmiId, zaman, { tur: 'zaten-var' }, false); await stokKoduYaz(db, k); });
        niyettenCik();
        sonuc.zatenVar++;
        continue;
      }
      if (kalan <= 0) break;
      kalan--;
      const r = await istemci.skaler(TANIM_METOTLARI[tur], tanimParametreleri(k), { yinele: false });
      const sonra = o.saat();
      if (r.tur === 'basarili' && skalerBasariliMi(r.deger)) {
        await sonucYaz(vt, o, 'tanim', {
          yaz: async (db) => { await s.tanimSonucuYaz(db, tur, k.tmiId, sonra, { tur: 'gonderildi' }, true); await stokKoduYaz(db, k); },
          sonra: niyettenCik,
        });
        sonuc.gonderilen++;
        continue;
      }
      if (r.tur !== 'basarili' && sonucBilinmiyorMu(r.tur, r.tur === 'http' ? r.durum : undefined)) {
        const hata = kirp(`${BELIRSIZ_ILETISI} (${hataMetni(r)})`);
        await sonucYaz(vt, o, 'tanim', { yaz: (db) => s.tanimSonucuYaz(db, tur, k.tmiId, sonra, { tur: 'belirsiz', hata }, true), sonra: niyettenCik });
        sonuc.belirsiz++;
        turHatasi = hataMetni(r);
        durdur = true;
        break;
      }
      const hata = r.tur === 'basarili' ? kirp(`SmartES reddetti: ${r.deger.hata ?? ''}`) : hataMetni(r);
      await sonucYaz(vt, o, 'tanim', {
        yaz: async (db) => {
          const ardisik = (await s.tanimIzleri(db, tur)).find((i) => i.tmiId === k.tmiId)?.ardisikHata ?? 0;
          await s.tanimSonucuYaz(db, tur, k.tmiId, sonra, { tur: 'hata', hata, sonraki: new Date(sonra.getTime() + geriCekilmeMs(ardisik + 1)) }, true);
        },
        sonra: niyettenCik,
      });
      sonuc.hatali++;
    }
  }
  const zaman = o.saat();
  const sonHata = turHatasi;
  if (sonHata === null) await vt.tx((db) => s.akisBasarili(db, 'tanim', null, zaman, null, null));
  else await vt.tx((db) => s.akisHatali(db, 'tanim', zaman, sonHata));
  return { tur: 'islendi', ...sonuc, turHatasi };
}

/* ---------------- ekran ---------------- */

export function baglantiDurumu(acik: boolean, istemci: SmartesIstemcisi | null): SmartesBaglantiDurumu {
  if (!acik) return 'kapali';
  return istemci === null ? 'ortam-degiskeni-yok' : 'acik';
}

export async function durum(db: Db, istemci: SmartesIstemcisi | null): Promise<DurumCevabi> {
  return {
    baglanti: baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci),
    okumalar: await s.okumalar(db),
    sayilar: await s.sayilar(db),
  };
}


// 4556: "SmartES'te eksik" sekmesi. Senkron turuyla aynı hazırlık ve karar, yalnız okuyarak (kuru koşu: aynaya bir şey yazmaz). Satırın
// eksiği kuralın bugünkü sonucudur (tur beklenmeden düzeltme görünür); açılamadı ve taban iletileri aynadan eklenir.
const EKSIK_GRUP_SINIRI = 5000;
export async function eksikEmirler(
  db: Db, q: { sayfa: number; sayfaBoyu?: number | undefined; ara?: string | undefined; eksik?: string | undefined }, kullanici: Kullanici,
): Promise<EksikEmirlerCevabi> {
  const boy = Math.min(q.sayfaBoyu ?? SMARTES_GIDEN_EMIR_SAYFA_BOYU, 100);
  const sayfa = Math.max(1, q.sayfa);
  const suzgec = eksikSuzgeci(q.eksik ?? '');
  if (suzgec === null) throw gecersiz('Bilinmeyen eksik süzgeci.');
  if (!(await sistemAyariOku(db, AYNA_AYARI))) return { durum: 'kapali', toplam: 0, yokSayilan: 0, kumeler: [], sayfa, sayfaBoyu: boy, gruplar: [] };
  const { gruplar, ortam, kartlar, coreAcik, tipKodlari } = await alimHazirla(db, await s.alimSatirlari(db, EKSIK_GRUP_SINIRI, null, true), kullanici);
  const son = await s.sonEksikKararlari(db, [...gruplar.keys()]);
  const yokSay = (grup: string) => (son.get(grup)?.tur === 'yok-say' ? son.get(grup)! : null);
  const bekleyen = [...gruplar].flatMap(([grup, satirlar]) => {
    if (satirlar.some((x) => x.durum === 'alindi' || x.durum === 'core')) return [];
    const karar = alimKarari(satirlar, ortam);
    return karar.tur === 'kapali' ? [] : [{ grup, satirlar, karar, alinanEmir: null as { id: number } | null }];
  });
  const hepsi = [...bekleyen, ...(await gecmisSayimEksikGruplari(db, EKSIK_GRUP_SINIRI))];
  // 4597: ayrıntı (istasyon, makine, aynadaki açılamadı/taban eksiği) bütün gruplar için okunur: arama ve küme sayfadan bağımsızdır.
  const ayrinti = await s.eksikSatirAyrintilari(db, hepsi.flatMap((g) => g.satirlar.map((x) => x.smartesId)));
  const sirali = (e: readonly string[]) => [...new Set(e)].sort((x, y) => eksikSirasi(x) - eksikSirasi(y));
  const satirEksigi = (karar: (typeof hepsi)[number]['karar'], id: number) => {
    const kural = karar.tur === 'bekle' ? (karar.eksikler.get(id) ?? []) : [];
    const aynada = (ayrinti.get(id)?.eksikler ?? []).filter((e) => e.startsWith('acilamadi') || e.startsWith('taban'));
    return sirali([...kural, ...aynada]);
  };
  const ozet = hepsi.map((g) => {
    const eksikler = sirali(g.satirlar.flatMap((x) => satirEksigi(g.karar, x.smartesId)));
    const yok = g.alinanEmir === null ? yokSay(g.grup) : null;
    return { ...g, eksikler, yok, kume: eksikKumesi(eksikler, yok !== null) };
  });
  const ara = q.ara ?? '';
  const bulunan = ara === '' ? ozet : ozet.filter((g) => {
    const ilk = g.satirlar.find((x) => x.stok !== null && x.stok.trim() !== '');
    const kart = ilk === undefined ? null : (kartlar.get(ilk.stok!) ?? null);
    const gorunen = g.satirlar.filter((x) => !x.silindi && !x.pasif);
    return aramadaVar(ara, [
      g.grup, ...g.satirlar.map((x) => x.takipNo), ilk?.stok, ilk === undefined ? null : aynaStokAdi(ilk.ham, ilk.stok),
      ...gorunen.flatMap((x) => [x.operasyon, ayrinti.get(x.smartesId)?.istasyon, ayrinti.get(x.smartesId)?.makine]),
      kart?.stokKodu, kart?.ad, ...g.satirlar.map((x) => x.proje),
    ]);
  });
  const kumeler = [{ deger: '', sayi: bulunan.filter((g) => g.yok === null).length }, ...EKSIK_KUMELERI.map((k) => ({ deger: k, sayi: bulunan.filter((g) => g.kume === k).length }))];
  const kararlar = bulunan.filter((g) => suzgec(g.eksikler, g.yok !== null));
  const secilen = kararlar.slice((sayfa - 1) * boy, sayfa * boy);
  const kisiler = await kisiAdlari(db, secilen.flatMap((x) => { const y = yokSay(x.grup); return y === null ? [] : [y.kisiId]; }));
  const projeler = new Map<string, Awaited<ReturnType<typeof grupCoreProjesi>>>();
  for (const g of secilen) projeler.set(g.grup, await grupCoreProjesi(db, g.satirlar));
  return {
    durum: 'acik', toplam: kararlar.length, yokSayilan: bulunan.filter((g) => g.yok !== null).length, kumeler, sayfa, sayfaBoyu: boy,
    gruplar: secilen.map(({ grup, satirlar, karar, eksikler, yok, alinanEmir }) => {
      const ilk = satirlar.find((x) => x.stok !== null && x.stok.trim() !== '');
      const kart = ilk === undefined ? null : (kartlar.get(ilk.stok!) ?? null);
      const malzemeId = karar.tur === 'bekle' ? (karar.malzemeId ?? null) : karar.malzemeId;
      const rota = malzemeId === null ? null : ortam.rota(malzemeId);
      const baglar = new Map((karar.adimlar ?? []).map((x) => [x.smartesId, x.opNo]));
      const adetler = satirlar.map((x) => x.adet ?? 0);
      // 4583: tabloya SmartES'ten okunan bilgiler; grup değeri satırlardan (en erken, en geç, en çok), yoksa null.
      const gorunen = satirlar.filter((x) => !x.silindi && !x.pasif);
      const ay = gorunen.flatMap((x) => { const a = ayrinti.get(x.smartesId); return a === undefined ? [] : [a]; });
      const ilerlemeler = gorunen.flatMap((x) => { const i = ilerlemeOku(x.ham); return i === null ? [] : [i]; });
      const tekil = (d: (string | null)[]) => [...new Set(d.flatMap((x) => (x === null || x.trim() === '' ? [] : [x])))];
      const enAz = (d: (Date | null)[]) => d.filter((t): t is Date => t !== null).sort((x, y) => x.getTime() - y.getTime())[0]?.toISOString() ?? null;
      const enCok = (d: (Date | null)[]) => d.filter((t): t is Date => t !== null).sort((x, y) => y.getTime() - x.getTime())[0]?.toISOString() ?? null;
      const enBuyuk = (d: (number | null)[]) => { const n = d.filter((x): x is number => x !== null); return n.length === 0 ? null : Math.max(...n); };
      const bilgi = {
        istasyonlar: tekil(ay.map((a) => a.istasyon)), makineler: tekil(ay.map((a) => a.makine)), uretilen: enBuyuk(ay.map((a) => a.uretilen)),
        ilerleme: enBuyuk(ilerlemeler.map((i) => i.tamamlananYuzde)), tahminiBitis: enCok(ilerlemeler.map((i) => i.tahminiBitis)),
        isEmriTarihi: enAz(ay.map((a) => a.isEmriTarihi)), ilkGorulme: enAz(ay.map((a) => a.ilkOkuma)), sonGuncelleme: enCok(ay.map((a) => a.smartesGuncelleme)),
      };
      const pj = projeler.get(grup);
      return {
        ...bilgi,
        smartesProje: pj?.smartes ?? null, coreProje: pj?.core ?? null, projeBilgisi: pj?.bilgi ?? null,
        yokSayildi: ((y) => (y === null ? null : { gerekce: y.gerekce ?? '', kisi: kisiler.get(y.kisiId) ?? null, zaman: y.zaman.toISOString() }))(yok),
        alinanEmir,
        grup, takipNo: satirlar.find((x) => x.takipNo !== null && x.takipNo.trim() !== '')?.takipNo?.trim() ?? null, stok: ilk?.stok ?? null, stokAdi: ilk === undefined ? null : aynaStokAdi(ilk.ham, ilk.stok),
        kart: kart === null || kart === undefined ? null : { id: kart.malzemeId, kod: kart.stokKodu, ad: kart.ad },
        acikEmirler: malzemeId === null ? [] : (coreAcik.get(malzemeId) ?? []),
        adet: adetler.length === 0 ? null : Math.max(...adetler),
        termin: satirlar.map((x) => x.termin).filter((t): t is Date => t !== null).sort((x, y) => x.getTime() - y.getTime())[0]?.toISOString() ?? null,
        eksikler,
        rota: rota === null ? null : ((kodlar) => rota.map((x) => ({ opNo: x.opNo, ad: x.ad ?? '', sira: x.sira, sayimsiz: x.sayimsiz === true, smartesKodu: kodlar.get(x.opNo) ?? null })))(
          rotaSmartesKodlari(rota, (id) => tipKodlari.get(id) ?? null)),
        satirlar: satirlar.filter((x) => !x.silindi && !x.pasif).map((x) => {
          const a = ayrinti.get(x.smartesId);
          return {
            smartesId: x.smartesId, no: x.no, operasyon: x.operasyon, istasyon: a?.istasyon ?? null, makine: a?.makine ?? null, adet: a?.adet ?? null, uretilen: a?.uretilen ?? null,
            bitti: x.bitti, opNo: baglar.get(x.smartesId) ?? null, eksikler: satirEksigi(karar, x.smartesId),
          };
        }),
      };
    }),
  };
}
// 4619 (karar a): CORE'a alınmış grubun geçmiş sayım okuması hata aldıysa ya da bittiği halde SmartES ile CORE arasında fark kaldıysa grup
// "SmartES'te eksik" sekmesinde görünür. Fark yazılmaz (açılıştan önce başlamış süren kaydın payı ayrılamaz); kişi emirde elle geçmiş girişle
// kapatır, CORE toplamı SmartES'e ulaşınca grup listeden kendiliğinden düşer. Emri kapanmış grup gösterilmez (kapalı emre giriş yok).
async function gecmisSayimEksikGruplari(db: Db, sinir: number): Promise<{ grup: string; satirlar: (AlimSatiri & { grup: string })[]; karar: Exclude<AlimKarari, { tur: 'kapali' }>; alinanEmir: { id: number } }[]> {
  const satirlar = await s.gecmisSayimEksikSatirlari(db, sinir);
  if (satirlar.length === 0) return [];
  const adimIdleri = [...new Set(satirlar.map((x) => x.adimId))];
  const gecmis = new Map((await s.gecmisSayimDurumlari(db, adimIdleri)).map((g) => [g.adim, g]));
  const sayilan = await adimSaglamlari(db, adimIdleri);
  const ozetler = new Map((await isEmriOzetleri(db, adimIdleri)).entries());
  const adimlar = new Map((await emirAdimlari(db, [...new Set([...ozetler.values()].map((o) => o.uretimEmriId))])).map((a) => [a.isEmriId, a]));
  const gruplar = new Map<string, typeof satirlar>();
  for (const x of satirlar) gruplar.set(x.grup, [...(gruplar.get(x.grup) ?? []), x]);
  return [...gruplar].flatMap(([grup, gs]) => {
    const emir = adimlar.get(gs[0]!.adimId);
    if (emir === undefined || (emir.emirDurumu !== 'planli' && emir.emirDurumu !== 'basladi')) return [];
    const eksikler = new Map(gs.map((x) => {
      const a = adimlar.get(x.adimId);
      const neden = a === undefined ? null : gecmisSayimNedeni(gecmis.get(x.adimId), sayilan.get(x.adimId) ?? 0, a.emirDurumu);
      return [x.smartesId, neden === null ? [] : [`gecmis-sayim: ${neden}` as const]];
    }));
    if ([...eksikler.values()].every((e) => e.length === 0)) return [];
    const karar: Exclude<AlimKarari, { tur: 'kapali' }> = { tur: 'bekle', eksikler, adimlar: gs.flatMap((x) => { const a = adimlar.get(x.adimId); return a === undefined ? [] : [{ smartesId: x.smartesId, opNo: a.opNo }]; }), malzemeId: null };
    return [{ grup, satirlar: gs, karar, alinanEmir: { id: emir.uretimEmriId } }];
  });
}

const eksikSirasi = (e: string): number => {
  const i = (ALIM_EKSIKLERI as readonly string[]).indexOf(e.split(':')[0]!);
  return i === -1 ? ALIM_EKSIKLERI.length : i;
};

// 4556: "Karta bağla": grubun SmartES stok kodu seçilen karta yazılır (4530 kartın SmartES kodu). Kartın başka bir kodu varsa üstüne
// yazılmaz (o kodla gelen grup kartsız kalırdı): kişi önce kartta değiştirir. Yazma malzemeler modülünün kuralıyla (aynı kod iki kartta olmaz).
export async function eksikGrubuKartaBagla(db: Db, kisiId: number, grup: string, malzemeId: number): Promise<{ smartesKodu: string }> {
  const satirlar = await s.alimSatirlari(db, 1, grup);
  const stoklar = [...new Set(satirlar.flatMap((x) => (x.stok === null || x.stok.trim() === '' ? [] : [x.stok.trim()])))];
  if (satirlar.length === 0) throw bulunamadi('SmartES grubu bulunamadı.');
  if (stoklar.length !== 1) throw cakisma(stoklar.length === 0 ? 'SmartES satırında stok kodu yok; SmartES\'te düzeltilir.' : 'Grubun satırlarında farklı stok kodları var.');
  const kod = stoklar[0]!;
  const mevcut = await smartesKodu(db, malzemeId);
  if (mevcut !== null && mevcut.trim().toUpperCase() !== kod.toUpperCase()) throw cakisma(`Kartın SmartES kodu zaten ${mevcut}; önce kartta değiştirin.`);
  const r = await smartesKoduYaz(db, kisiId, { no: malzemeId }, kod, null);
  return { smartesKodu: r.smartesKodu ?? kod };
}

// 4556: "CORE'a al": tek grup turla aynı yoldan (grubuAl: kilit, karar, açma ve taban aynı kayıt noktasında); emri açan düğmeye basandır.
// Elle bağ yalnız bu istekte geçerlidir; doğrulaması (Risk tur 1) hiçbir şey yazmadan 422 verir, tip farkı uyarıyla geçer.
export async function eksikEmriAl(
  db: Db, kullanici: Kullanici, grup: string, elle: readonly { smartesId: number; opNo: number }[], malzemeId: number | null = null,
  projeId?: number | null, ayriIs: { gerekce: string } | null = null,
): Promise<EksikEmirAlCevabi & { denetim: { smartesId: number; opNo: number }[]; ayriIs: { engelleyenler: string[]; gerekce: string } | null }> {
  // 4598: "Bu ayrı bir iş; yine de aç" gerekçesiz geçmez (hiçbir şey yazılmadan 422).
  const ayriGerekce = ayriIs === null ? null : ayriIs.gerekce.trim();
  if (ayriGerekce !== null && ayriGerekce.length < AYRI_IS_GEREKCE_EN_AZ) throw gecersiz(`"Bu ayrı bir iş" için gerekçe en az ${String(AYRI_IS_GEREKCE_EN_AZ)} karakter olmalı.`);
  if (!(await sistemAyariOku(db, AYNA_AYARI))) throw cakisma('SmartES iş emri senkronu kapalı.');
  const acilis = (await s.aynaOkumaDurumu(db)).acilisAni;
  if (acilis === null) throw cakisma('SmartES aynasının ilk tam okuması bitmedi; emir henüz alınamaz.');
  await alimGrubuKilitle(db, grup);
  if ((await s.sonEksikKararlari(db, [grup])).get(grup)?.tur === 'yok-say') throw cakisma('Grup yok sayıldı; önce "Geri al".');
  const satirlar = await s.alimSatirlari(db, 1, grup);
  if (satirlar.length === 0) throw bulunamadi('SmartES grubu bulunamadı.');
  const { gruplar, ortam } = await alimHazirla(db, satirlar, kullanici);
  const g = gruplar.get(grup) ?? [];
  const alinmis = g.find((x) => x.durum === 'alindi');
  if (alinmis !== undefined) {
    const bag = (await smartesAdimlari(db, [alinmis.smartesId])).get(alinmis.smartesId);
    const no = bag === undefined ? null : (await isEmriOzeti(db, bag.isEmriId))?.emirNo ?? null;
    throw cakisma(`Zaten alındı${no === null ? '' : `: ${no}`}.`);
  }
  // 4584: elle seçilen kart yalnız bu alımda geçer; rotası ve açık CORE emri o kart için okunur, kartın SmartES kodu değişmez.
  if (malzemeId !== null) {
    if (!(await elleKartVer(db, ortam, malzemeId))) throw gecersiz('Seçilen kart kullanımda değil (taslak, onayda ya da aktif olmalı).');
  }
  // 4584 md4: elle seçilen proje yalnız aktifse; null projesiz açar, verilmezse SmartES projesi eşlenir.
  if (projeId !== undefined) {
    if (projeId !== null && (await projeGetir(db, projeId))?.durum !== 'aktif') throw gecersiz('Seçilen proje aktif değil.');
    Object.assign(ortam, { elleProjeId: projeId });
  }
  let uyarilar: string[] = [];
  if (elle.length > 0) {
    const elleOrtam: AlimOrtami = { ...ortam, elle: new Map(elle.map((e) => [e.smartesId, e.opNo])) };
    const karar = alimKarari(g, elleOrtam);
    const malzemeId = karar.tur === 'ac' ? karar.malzemeId : karar.tur === 'bekle' ? (karar.malzemeId ?? null) : null;
    const baglar = karar.tur === 'ac' ? karar.adimlar : karar.tur === 'bekle' ? (karar.adimlar ?? []) : [];
    const d = elleBagDenetimi(g, elle, malzemeId === null ? null : ortam.rota(malzemeId), baglar, ortam.tip);
    if ('hata' in d) throw gecersiz(d.hata);
    uyarilar = d.uyarilar;
    Object.assign(ortam, { elle: elleOrtam.elle });
  }
  // 4598 (karar a): yalnız core-acik-emir eksiği bu istekte geçer; öteki eksikler (kart, tip, rota adımı) yine durdurur. Engelleyen
  // emirler kararla aynı kartta okunur; engel yoksa işaret kullanılmaz ve iz yazılmaz.
  let ayri: { engelleyenler: string[]; gerekce: string } | null = null;
  if (ayriGerekce !== null) {
    const once = alimKarari(g, ortam);
    const kart = once.tur === 'ac' ? once.malzemeId : once.tur === 'bekle' ? (once.malzemeId ?? null) : null;
    const engelleyenler = kart === null ? [] : [...ortam.coreAcikEmri(kart)];
    if (engelleyenler.length > 0) {
      ayri = { engelleyenler, gerekce: ayriGerekce };
      Object.assign(ortam, { ayriIs: true, aciklama: `Aynı parçanın açık emrine rağmen açıldı (${engelleyenler.join(', ')}): ${ayriGerekce}` });
    }
  }
  const r = await grubuAl(db, grup, ortam, kullanici, acilis.toISOString());
  if (r.tur === 'kapali') throw cakisma('Grupta açılacak SmartES satırı yok (bitmiş, silinmiş ya da pasif).');
  if (r.tur === 'acilamadi') throw gecersiz(`Emir açılamadı: ${r.ileti}`);
  if (r.tur === 'bekle') return { tur: 'bekle', eksikler: [...new Set([...r.eksikler.values()].flat())].sort((x, y) => eksikSirasi(x) - eksikSirasi(y)), denetim: [], ayriIs: null };
  return { tur: 'acildi', emir: { id: r.uretimEmriId, no: (await emirNolari(db, [r.uretimEmriId])).get(r.uretimEmriId) ?? String(r.uretimEmriId) }, uyarilar, denetim: [...elle], ayriIs: ayri };
}

// 4584 md4: CORE'a al penceresinde seçilebilecek projeler: aktif olanlar (emir yalnız aktif projeyle açılır).
export async function eksikProjeSecenekleri(db: Db): Promise<{ projeler: { id: number; kod: string; ad: string }[] }> {
  return { projeler: (await projeSecenekleri(db, { yalnizAktif: true })).map((p) => ({ id: p.id, kod: p.kod, ad: p.ad })) };
}

// Verilen adımlardan emri açık ve bitmemiş olanlar, "emir OP no" biçiminde.
async function acikAdimlar(db: Db, isEmriIdleri: Iterable<number>): Promise<string[]> {
  const ozetler = await isEmriOzetleri(db, [...isEmriIdleri]);
  const acik = (await emirAdimlari(db, [...new Set([...ozetler.values()].map((x) => x.uretimEmriId))])).filter((a) => ozetler.has(a.isEmriId) && ['taslak', 'planli', 'basladi'].includes(a.emirDurumu));
  return acik.map((a) => `${ozetler.get(a.isEmriId)!.emirNo} OP ${String(a.opNo)}`);
}

// 4584: "Yok say" ve geri alma; CORE'a al ve turla aynı grup kilidi altında, son karar kilit içinde okunur (Risk tur 1).
export async function eksikGrubuKarari(db: Db, kisiId: number, grup: string, tur: 'yok-say' | 'geri-al', gerekce: string | null): Promise<void> {
  if (!(await sistemAyariOku(db, AYNA_AYARI))) throw cakisma('SmartES iş emri senkronu kapalı.');
  await alimGrubuKilitle(db, grup);
  const satirlar = await s.alimSatirlari(db, 1, grup);
  if (satirlar.length === 0) throw bulunamadi('SmartES grubu bulunamadı.');
  const son = (await s.sonEksikKararlari(db, [grup])).get(grup)?.tur ?? 'geri-al';
  // Bağı koparılan işin CORE emri açıkken grup geri alınırsa aynı iş ikinci emir olarak açılırdı.
  if (tur === 'geri-al') {
    const acik = await acikAdimlar(db, (await kopukBaglar(db, null, grup)).keys());
    if (acik.length > 0) throw cakisma(`Bu işin CORE emri açık (${acik.join(', ')}); geri almak yerine emirdeki SmartES rozetinden yeniden eşleyin.`);
  }
  if (son === tur) throw cakisma(tur === 'yok-say' ? 'Grup zaten yok sayıldı.' : 'Grup yok sayılmamış.');
  if (tur === 'yok-say' && satirlar.some((x) => x.durum === 'alindi' || x.durum === 'core')) throw cakisma('Grup CORE\'da; yok sayılamaz.');
  await s.eksikKarariYaz(db, { grup, tur, gerekce: tur === 'yok-say' ? gerekce : null, kisiId });
}

export async function menuSayaclari(db: Db): Promise<IkinciMenuSayaclari> {
  const n = await s.sayilar(db);
  return {
    'is-emri-durumlari': n.isEmriDurumu, duruslar: n.durus, alarmlar: n.alarm, giden: n.gidenHatali, eslemeler: await s.degisenAdSayisi(db),
    'onay-bekliyor': await s.menuOnaySayisi(db, await sayimKipi(db)),
  };
}

interface TmiKaydi {
  id: number;
  kod: string;
  ad: string;
  aktif: boolean;
}

// Eşlenecek TMI kayıtları sahibi modülden okunur (ADR 0006); kopyası tutulmaz.
async function tmiKayitlari(db: Db, tur: EslemeTuru): Promise<TmiKaydi[]> {
  switch (tur) {
    case 'istasyon': return istasyonlar(db, { pasiflerDahil: true });
    case 'is-merkezi': return isMerkezleri(db, { pasiflerDahil: true });
    case 'makine': return makineler(db, { pasiflerDahil: true });
    case 'operasyon-tipi': return operasyonTipleri(db, { pasiflerDahil: true });
    case 'durus-nedeni': return durusNedenleriniListele(db, { yalnizAktif: false });
    // Kişinin kodu sicil no'sudur, yoksa kimliği; liste yalnız etkin kişileri verir.
    case 'kullanici': return (await kisiSecenekleri(db)).map((k) => ({ id: k.id, kod: k.sicilNo ?? String(k.id), ad: k.ad, aktif: true }));
  }
}

// Eşleme türünün SmartES'teki listesi; duruş nedeninin kod listesi yoktur (ad listesiyle eşlenir, `gelenAdlar`).
const ESLEME_LISTESI: Readonly<Record<EslemeTuru, ListeTuru | null>> = { istasyon: 'istasyon', 'is-merkezi': 'istasyon', makine: 'makine', 'operasyon-tipi': 'operasyon', 'durus-nedeni': null, kullanici: 'kullanici' };
const SMARTES_KOD_EN_UZUN = 50;

// Seçilebilir SmartES kodları: son listede olan, pasif olmayan, eşleme koduna sığan. Liste hiç okunamadıysa null.
async function smartesKodListesi(db: Db, tur: EslemeTuru): Promise<{ kod: string; ad: string | null }[] | null> {
  const liste = ESLEME_LISTESI[tur];
  if (liste === null || ((await s.listeOkumasi(db, liste))?.sonBasarili ?? null) === null) return null;
  const sonuc: { kod: string; ad: string | null }[] = [];
  for (const k of await s.listeSatirlari(db, liste)) {
    if (k.var && k.pasif !== true && k.kod !== null && k.kod.length <= SMARTES_KOD_EN_UZUN) sonuc.push({ kod: k.kod, ad: k.ad });
  }
  // Operasyon tipinin SmartES karşılığı kod değil önektir (TRN10, TRN20 -> TRN).
  if (tur === 'operasyon-tipi') return operasyonOnekleri(sonuc.map((x) => x.kod)).map((kod) => ({ kod, ad: null }));
  return sonuc;
}

interface EslemeGorunumu {
  kayitlar: TmiKaydi[];
  eslemeler: Map<number, s.EslemeSatiri>;
  liste: { kod: string; ad: string | null }[] | null;
  oneriler: Map<number, KodOnerisi>;
}

// Öneri yalnız eşlenmemiş aktif kayda çıkar. İstasyon ve iş merkezi dışında kod tek kayda verilir; istasyonda birden çok CORE istasyonu aynı
// SmartES iş istasyonuna bağlanabilir (atölyenin tek istasyonu), bu yüzden verilmiş kod da önerilir.
async function eslemeGorunumu(db: Db, tur: EslemeTuru): Promise<EslemeGorunumu> {
  const kayitlar = await tmiKayitlari(db, tur);
  const eslemeler = new Map((await s.eslemeler(db, tur)).map((e) => [e.tmiId, e]));
  const liste = await smartesKodListesi(db, tur);
  const kullanilan = new Set([...eslemeler.values()].map((e) => e.smartesKod));
  const oneriler = liste === null
    ? new Map<number, KodOnerisi>()
    : kodOnerileri(kayitlar.filter((k) => k.aktif && !eslemeler.has(k.id)), liste.filter((x) => tur === 'istasyon' || tur === 'is-merkezi' || !kullanilan.has(x.kod)));
  return { kayitlar, eslemeler, liste, oneriler };
}

const miras = (merkezId: number | undefined, kodlar: ReadonlyMap<number, string>, adlar: ReadonlyMap<number, string>): { merkezKodu: string; smartesKod: string } | null => {
  const smartesKod = merkezId === undefined ? undefined : kodlar.get(merkezId);
  const merkezKodu = merkezId === undefined ? undefined : adlar.get(merkezId);
  return smartesKod === undefined || merkezKodu === undefined ? null : { merkezKodu, smartesKod };
};

// Önek değişince kodu değişecek iş emirleri: planlı ya da başlamış, istasyonu SmartES'e bağlı (kendi ya da iş merkezi eşlemesiyle).
async function tipBasinaAcikIsEmri(db: Db): Promise<Map<number, number>> {
  const isler = (await planlanacakIsEmirleri(db)).filter((i) => (i.durum === 'planli' || i.durum === 'basladi') && i.operasyonTipiId !== undefined);
  const ozetler = await isEmriOzetleri(db, isler.map((i) => i.id));
  const istasyonKodu = await istasyonKoduCozucu(db);
  const sayi = new Map<number, number>();
  for (const i of isler) {
    if (i.operasyonTipiId === undefined || istasyonKodu(ozetler.get(i.id)?.istasyonId ?? null) === undefined) continue;
    sayi.set(i.operasyonTipiId, (sayi.get(i.operasyonTipiId) ?? 0) + 1);
  }
  return sayi;
}

export async function eslemeleriGetir(db: Db, tur: EslemeTuru): Promise<EslemelerCevabi> {
  const g = await eslemeGorunumu(db, tur);
  const acik = tur === 'operasyon-tipi' ? await tipBasinaAcikIsEmri(db) : null;
  const istasyonKayitlari = tur === 'istasyon' || tur === 'is-merkezi' ? await istasyonlar(db, { pasiflerDahil: true }) : [];
  const istasyonKodlari = tur === 'is-merkezi' ? await eslemeHaritasi(db, 'istasyon') : new Map<number, string>();
  const merkezKodlari = tur === 'istasyon' ? await eslemeHaritasi(db, 'is-merkezi') : new Map<number, string>();
  const merkezAdlari = tur === 'istasyon' ? new Map((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => [m.id, m.kod])) : new Map<number, string>();
  const istasyonMerkezi = new Map(istasyonKayitlari.map((i) => [i.id, i.isMerkeziId]));
  return {
    tur,
    satirlar: g.kayitlar.map((k) => ({
      tmiId: k.id, tmiKod: k.kod, tmiAd: k.ad, aktif: k.aktif, smartesKod: g.eslemeler.get(k.id)?.smartesKod ?? null,
      surum: g.eslemeler.get(k.id)?.surum ?? null, oneri: g.oneriler.get(k.id) ?? null, acikIsEmri: acik === null ? null : (acik.get(k.id) ?? 0),
      altIstasyonlar: tur === 'is-merkezi'
        ? istasyonKayitlari.filter((i) => i.isMerkeziId === k.id).map((i) => ({ kod: i.kod, ad: i.ad, kendiKodu: istasyonKodlari.get(i.id) ?? null }))
        : null,
      miras: tur === 'istasyon' && !g.eslemeler.has(k.id) ? miras(istasyonMerkezi.get(k.id), merkezKodlari, merkezAdlari) : null,
    })),
    smartesListesi: g.liste,
  };
}

const KOD_TEKIL = { smartes_esleme_kod_tekil: { ileti: 'Bu SmartES kodu bu türde başka bir kayda verilmiş.', alan: 'smartesKod' } };

export async function eslemeAta(
  db: Db, kisiId: number, g: { tur: EslemeTuru; tmiId: number; smartesKod: string; surum: number | null },
): Promise<EslemeCevabi> {
  if (!(await tmiKayitlari(db, g.tur)).some((k) => k.id === g.tmiId)) throw bulunamadi('Eşlenecek CORE kaydı bulunamadı.');
  const surum = await kisitKorumali(KOD_TEKIL, () => {
    if (g.surum === null) {
      return eslemeEkleVeyaCakis(db, g.tur, g.tmiId, g.smartesKod, kisiId);
    }
    const beklenen = g.surum;
    return surumluGuncelle({
      guncelle: () => s.eslemeGuncelle(db, g.tur, g.tmiId, g.smartesKod, kisiId, beklenen),
      varMi: async () => (await s.eslemeKilitle(db, g.tur, g.tmiId)) !== null,
      bulunamadiIletisi: 'Eşleme bulunamadı; sayfayı yenileyin.',
    });
  });
  // Kişi eşlemesi bekleyen sayımlar ve hareketler bu eşlemeyle hemen yazılır (SmartES'teki zamanlarla). Önce yazılmışlar eski kişide kalır.
  if (g.tur === 'kullanici') {
    await sayimlariYaz(db, new Date());
    await hareketleriYaz(db, new Date());
  }
  return { tmiId: g.tmiId, smartesKod: g.smartesKod, surum };
}

// Yeni eşleme sürümsüz gelir; o arada başkası eklemişse üstüne yazılmaz (409).
async function eslemeEkleVeyaCakis(db: Db, tur: EslemeTuru, tmiId: number, kod: string, kisiId: number): Promise<number> {
  const surum = await s.eslemeEkle(db, tur, tmiId, kod, kisiId);
  if (surum > 0) return surum;
  return surumluGuncelle<number>({ guncelle: async () => null, varMi: async () => true });
}

export async function eslemeKaldir(db: Db, g: { tur: EslemeTuru; tmiId: number; surum: number }): Promise<EslemeCevabi> {
  await surumluGuncelle({
    guncelle: async () => ((await s.eslemeSil(db, g.tur, g.tmiId, g.surum)) ? true : null),
    varMi: async () => (await s.eslemeKilitle(db, g.tur, g.tmiId)) !== null,
    bulunamadiIletisi: 'Eşleme bulunamadı; sayfayı yenileyin.',
  });
  return { tmiId: g.tmiId, smartesKod: null, surum: null };
}

// Öneri onayı: sunucu öneriyi aynı transaction'da yeniden hesaplar ve yalnız hâlâ geçerli olanı yazar. Arada eşlenmiş, kodu başka
// kayda verilmiş ya da önerisi değişmiş satır yazılmaz, sayılır; istek o yüzden düşmez.
export async function onerileriOnayla(db: Db, kisiId: number, g: OnerileriOnaylaGovdesi): Promise<OnerileriOnaylaCevabi> {
  // 3760: kişi eşlemesi tek tek seçilir; yanlış eşleme geçmiş hareketleri o kişiye yazar.
  if (g.tur === 'kullanici') throw cakisma(HAREKET_ILETILERI.topluKisiEslemesi);
  const gorunum = await eslemeGorunumu(db, g.tur);
  let yazilan = 0;
  let atlanan = 0;
  await kisitKorumali(KOD_TEKIL, async () => {
    for (const satir of g.satirlar) {
      const oneri = gorunum.oneriler.get(satir.tmiId);
      if (oneri === undefined || oneri.kod !== satir.smartesKod || (await s.eslemeEkle(db, g.tur, satir.tmiId, oneri.kod, kisiId)) === 0) atlanan++;
      else yazilan++;
    }
  });
  return { yazilan, atlanan };
}

/* ---------------- SmartES listeleri (SME-30) ---------------- */

export type ListeOkumaSonucu = Engel | { tur: 'islendi'; okunan: ListeTuru[]; hatali: ListeTuru[] };

// Tanım listeleri okunur ve saklanır; SmartES'e hiçbir şey yazılmaz. `zorla` (ekrandaki "Şimdi oku") günlük aralığı beklemez.
// İstek hiçbir transaction açıkken beklenmez: her listenin sonucu kendi kısa yazısıdır (`listeYaz` tek deyim).
export async function listeTuru(
  vt: Pick<Veritabani, 'tx'>, o: Pick<TurOrtami, 'istemci' | 'saat'>, secenek: { turler?: readonly ListeTuru[]; zorla?: boolean } = {},
): Promise<ListeOkumaSonucu> {
  const bas = await vt.tx(async (db) => {
    const e = await engel(db, o.istemci);
    if (e !== null) return e;
    const okunacak: ListeTuru[] = [];
    for (const t of secenek.turler ?? LISTE_TURLERI) {
      const iz = await s.listeOkumasi(db, t);
      if (secenek.zorla === true ? zorlaOkunabilirMi(iz, o.saat()) : listeOkunmaliMi(iz, o.saat())) okunacak.push(t);
    }
    return { tur: 'hazir' as const, okunacak };
  });
  if (bas.tur !== 'hazir') return bas;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const okunan: ListeTuru[] = [];
  const hatali: ListeTuru[] = [];
  for (const t of bas.okunacak) {
    const metot = LISTE_METOTLARI[t];
    if (yasakMetotMu(metot)) throw new Error('Bu akış işaretleme ya da silme metodu çağıramaz.');
    const r = await istemci.liste(metot, listeParametreleri(t));
    const zaman = o.saat();
    if (r.tur !== 'basarili') {
      await vt.tx((db) => s.listeHatali(db, t, zaman, hataMetni(r)));
      hatali.push(t);
      // Servise ulaşılamıyorsa öbür listeler de beklemesin.
      if (r.tur === 'ag' || r.tur === 'zaman-asimi') break;
      continue;
    }
    const { kayitlar } = listeKayitlari(t, r.deger);
    // Satır var ama hiçbirinde kod ya da ad yok: alan adı yanlış varsayılmıştır; eski liste yerinde kalır.
    if (r.deger.length > 0 && kayitlar.length === 0) {
      await vt.tx((db) => s.listeHatali(db, t, zaman, kirp(`${metot} cevabında kod ya da ad alanı bulunamadı; alan adı doğrulanana kadar liste güncellenmez.`)));
      hatali.push(t);
      continue;
    }
    await vt.tx((db) => s.listeYaz(db, t, kayitlar, zaman));
    okunan.push(t);
  }
  return { tur: 'islendi', okunan, hatali };
}

/* ---------------- fire ve duruş adı eşlemesi (SME-31) ---------------- */

type AdTuru = s.AdTuru;
interface NedenOzeti { id: number; kod: string; ad: string; aktif: boolean }

// Nedenler sahibi modülden okunur (ADR 0006): fire adı hurda nedenine, duruş adı duruş nedenine bağlanır.
async function nedenler(db: Db, tur: AdTuru): Promise<NedenOzeti[]> {
  const l = tur === 'fire' ? await hurdaNedenleriniListele(db, { yalnizAktif: false }) : await durusNedenleriniListele(db, { yalnizAktif: false });
  return l.map((n) => ({ id: n.id, kod: n.kod, ad: n.ad, aktif: n.aktif }));
}

// Okunan kayıtların üretim ve duruş kaydına işlenmesi ayrı karttır (3173) ve bağlı değildir: eşleme saklanır, kayıt işlenmez.
const ISLEME_BAGLI = false;

const adKarsilastirma = (ad: string): string => ad.trim().toLocaleLowerCase('tr');
const ozet = (n: NedenOzeti): { id: number; kod: string; ad: string } => ({ id: n.id, kod: n.kod, ad: n.ad });

export async function gelenAdlar(db: Db, tur: AdTuru): Promise<GelenAdlarCevabi> {
  const liste = await s.listeSatirlari(db, tur);
  const okuma = await s.listeOkumasi(db, tur);
  const eslemeler = new Map((await s.adEslemeleri(db, tur)).map((e) => [e.anahtar, e]));
  const tumNedenler = await nedenler(db, tur);
  const nedenHaritasi = new Map(tumNedenler.map((n) => [n.id, n]));
  const aktifNedenler = tumNedenler.filter((n) => n.aktif);
  // Hareket satırı adla gelir: listedeki ada (önce hâlâ listede olana) bağlanır; listede olmayan ad kendi satırını açar.
  const addanAnahtar = new Map<string, string>();
  for (const l of [...liste].sort((a, b) => Number(b.var) - Number(a.var))) {
    if (l.ad !== null && !addanAnahtar.has(adKarsilastirma(l.ad))) addanAnahtar.set(adKarsilastirma(l.ad), l.anahtar);
  }
  const bekleyenler = new Map<string, { ad: string; sayi: number; ilk: string | null }>();
  for (const o of await s.okunanAdlar(db, tur)) {
    const anahtar = addanAnahtar.get(adKarsilastirma(o.ad)) ?? adAnahtari(o.ad.trim());
    const onceki = bekleyenler.get(anahtar);
    bekleyenler.set(anahtar, onceki === undefined ? { ad: o.ad.trim(), sayi: o.sayi, ilk: o.ilk }
      : { ad: onceki.ad, sayi: onceki.sayi + o.sayi, ilk: [onceki.ilk, o.ilk].filter((z) => z !== null).sort()[0] ?? null });
  }

  type Satir = GelenAdlarCevabi['satirlar'][number];
  const satir = (k: { anahtar: string; ad: string; smartesId: number | null; grup: string | null; operatorKaynakli: boolean | null; var: boolean; ilkGorulme: Date | null }): Satir => {
    const e = eslemeler.get(k.anahtar);
    const bekleyen = e === undefined ? bekleyenler.get(k.anahtar) : undefined;
    const neden = e === undefined ? undefined : nedenHaritasi.get(e.nedenId);
    const oneri = e === undefined && k.var ? nedenOnerisi(k.ad, aktifNedenler) : null;
    return {
      anahtar: k.anahtar, smartesId: k.smartesId === null ? null : String(k.smartesId), ad: k.ad, grup: k.grup, operatorKaynakli: k.operatorKaynakli, rework: null,
      durum: adDurumu({ var: k.var, eslendi: e !== undefined, ilkGorulme: k.ilkGorulme, ilkBasarili: okuma?.ilkBasarili ?? null }),
      neden: e === undefined ? null : neden === undefined ? { id: e.nedenId, kod: String(e.nedenId), ad: 'Neden bulunamadı' } : ozet(neden),
      sonuc: e?.sonuc ?? null, bekleyen: bekleyen?.sayi ?? 0, oneri: oneri === null ? null : ozet(oneri), ilkBekleyen: bekleyen?.ilk ?? null, surum: e?.surum ?? null,
    };
  };

  const satirlar: Satir[] = [];
  const gorulen = new Set<string>();
  for (const l of liste) {
    gorulen.add(l.anahtar);
    if (l.ad === null) continue;
    // Eşlenmemiş ad listeden çıkmış ya da pasifse ve bekleyen kaydı yoksa gösterilecek bir şey yoktur.
    if (!eslemeler.has(l.anahtar) && (!l.var || l.pasif === true) && !bekleyenler.has(l.anahtar)) continue;
    satirlar.push(satir({ ...l, ad: l.ad }));
  }
  // SmartES listesinde olmayan adla gelmiş kayıtlar ve yalnız adla tutulan eşlemeler: listeden bağımsızdır, "yok" olmaz.
  const listeDisi = new Map<string, string>();
  for (const [anahtar, b] of bekleyenler) if (!gorulen.has(anahtar)) listeDisi.set(anahtar, b.ad);
  for (const e of eslemeler.values()) if (!gorulen.has(e.anahtar) && !listeDisi.has(e.anahtar)) listeDisi.set(e.anahtar, e.ad);
  for (const [anahtar, ad] of listeDisi) satirlar.push(satir({ anahtar, ad, smartesId: null, grup: null, operatorKaynakli: null, var: true, ilkGorulme: null }));
  satirlar.sort((a, b) => a.ad.localeCompare(b.ad, 'tr') || a.anahtar.localeCompare(b.anahtar));

  const secilebilir = new Map(aktifNedenler.map((n) => [n.id, n]));
  for (const x of satirlar) if (x.neden !== null && !secilebilir.has(x.neden.id)) secilebilir.set(x.neden.id, { ...x.neden, aktif: false });
  return {
    tur, sonOkuma: okuma?.sonBasarili?.toISOString() ?? null, sonHata: okuma?.sonSonuc === 'hata' ? okuma.sonHata : null, islemeBagli: ISLEME_BAGLI,
    satirlar, nedenler: [...secilebilir.values()].map(ozet),
  };
}

export async function gelenAdEsle(db: Db, kisiId: number, g: GelenAdEsleGovdesi): Promise<GelenAdlarCevabi> {
  const hedef = (await gelenAdlar(db, g.tur)).satirlar.find((x) => x.anahtar === g.anahtar);
  if (hedef === undefined) throw bulunamadi('SmartES adı bulunamadı; sayfayı yenileyin.');
  const neden = (await nedenler(db, g.tur)).find((n) => n.id === g.nedenId);
  // Pasif neden yeni eşlemeye seçilemez; eşleme zaten o nedendeyse kalabilir.
  if (neden === undefined || (!neden.aktif && hedef.neden?.id !== neden.id)) throw bulunamadi('Seçilen neden bulunamadı ya da pasif.');
  if (g.tur === 'fire' && g.sonuc === null) throw dogrulama('Bu adla gelen firenin ne olacağı seçilmeli.', 'sonuc');
  const yazi: s.AdEslemeYazisi = { tur: g.tur, anahtar: g.anahtar, ad: hedef.ad, nedenId: g.nedenId, sonuc: g.tur === 'fire' ? g.sonuc : null, kisiId };
  if (g.surum === null) {
    // Yeni eşleme sürümsüz gelir; o arada başkası eklemişse üstüne yazılmaz (409).
    if ((await s.adEslemeEkle(db, yazi)) === 0) await surumluGuncelle<number>({ guncelle: async () => null, varMi: async () => true });
  } else {
    const beklenen = g.surum;
    await surumluGuncelle({
      guncelle: () => s.adEslemeGuncelle(db, yazi, beklenen),
      varMi: async () => (await s.adEslemeKilitle(db, g.tur, g.anahtar)) !== null,
      bulunamadiIletisi: 'Eşleme bulunamadı; sayfayı yenileyin.',
    });
  }
  // 3760 karar 8 a: bu adla "Eşlenmemiş (SmartES)" nedeniyle yazılmış duruşlar eşlenen nedene düzeltilir: CORE'da olaya düzeltme kaydı
  // (olay değişmez, raporlar düzeltilmiş nedeni okur), izde neden. Aynı transaction'da; eşleme yazılmazsa düzeltme de yazılmaz.
  if (g.tur === 'durus') {
    for (const olayId of await s.eslenmemisDuruslariDuzelt(db, hedef.ad, g.nedenId)) {
      await durusNedeniniDuzelt(db, kisiId, olayId, g.nedenId, `SmartES duruş adı eşlendi: ${hedef.ad}`.slice(0, 500));
    }
  }
  if (g.tur === 'fire') await fireEslemesiyleYaz(db);
  return gelenAdlar(db, g.tur);
}

// 4277: fire eşlemesi bekleyen doğrudan fire bu eşlemeyle hemen yazılır (tür eşlemeden); bekleme süresine bakılmaz.
async function fireEslemesiyleYaz(db: Db): Promise<void> {
  await sayimlariYaz(db, new Date(), { yeniden: true });
}

export async function gelenAdKaldir(db: Db, g: GelenAdKaldirGovdesi): Promise<GelenAdlarCevabi> {
  await surumluGuncelle({
    guncelle: async () => ((await s.adEslemeSil(db, g.tur, g.anahtar, g.surum)) ? true : null),
    varMi: async () => (await s.adEslemeKilitle(db, g.tur, g.anahtar)) !== null,
    bulunamadiIletisi: 'Eşleme bulunamadı; sayfayı yenileyin.',
  });
  return gelenAdlar(db, g.tur);
}

// Öneri onayı: yalnız hâlâ eşlenmemiş ve önerisi aynı kalan ad yazılır; fire "Hatalı" ile yazılır, sonradan değiştirilir.
export async function gelenAdOnerileriniOnayla(db: Db, kisiId: number, g: GelenAdOnerileriOnaylaGovdesi): Promise<OnerileriOnaylaCevabi> {
  const satirlar = new Map((await gelenAdlar(db, g.tur)).satirlar.map((x) => [x.anahtar, x]));
  let yazilan = 0;
  let atlanan = 0;
  for (const istek of g.satirlar) {
    const x = satirlar.get(istek.anahtar);
    const gecerli = x !== undefined && x.neden === null && x.oneri?.id === istek.nedenId;
    const yazi: s.AdEslemeYazisi | null = gecerli
      ? { tur: g.tur, anahtar: x.anahtar, ad: x.ad, nedenId: istek.nedenId, sonuc: g.tur === 'fire' ? 'hatali' : null, kisiId } : null;
    if (yazi !== null && (await s.adEslemeEkle(db, yazi)) > 0) yazilan++;
    else atlanan++;
  }
  if (g.tur === 'fire' && yazilan > 0) await fireEslemesiyleYaz(db);
  return { yazilan, atlanan };
}

/* ---------------- SmartES duruş ve fire listesini CORE'a aktarma (3655 B) ---------------- */

async function aktarimHesapla(db: Db, tur: AdTuru): Promise<{ listeVar: boolean; satirlar: AktarimSatiri[] }> {
  if (((await s.listeOkumasi(db, tur))?.sonBasarili ?? null) === null) return { listeVar: false, satirlar: [] };
  // Listeden çıkmış satır aktarılmaz; pasif olan CORE'a pasif eklenir.
  const liste = (await s.listeSatirlari(db, tur)).filter((l) => l.var && l.ad !== null)
    .map((l) => ({ anahtar: l.anahtar, smartesId: l.smartesId, ad: l.ad ?? '', grup: l.grup, pasif: l.pasif }))
    // Aynı adlı satırlardan hangisinin eklenip hangisinin eşleneceği veritabanının harf sıralamasına bağlı kalmasın: kimliğe göre.
    .sort((a, b) => (a.smartesId ?? Number.MAX_SAFE_INTEGER) - (b.smartesId ?? Number.MAX_SAFE_INTEGER) || a.anahtar.localeCompare(b.anahtar));
  const eslemeler = new Map((await s.adEslemeleri(db, tur)).map((e) => [e.anahtar, { ad: e.ad, nedenId: e.nedenId }]));
  const core = (await nedenler(db, tur)).map((n) => ({ id: n.id, kod: n.kod, ad: n.ad }));
  return { listeVar: true, satirlar: aktarimPlani(liste, eslemeler, core) };
}

const say = (satirlar: readonly AktarimSatiri[], eylem: AktarimSatiri['eylem']): number => satirlar.filter((x) => x.eylem === eylem).length;

export async function gelenAdAktarimOnizleme(db: Db, tur: AdTuru): Promise<GelenAdAktarimCevabi> {
  const { listeVar, satirlar } = await aktarimHesapla(db, tur);
  return {
    tur, listeVar, eklenecek: say(satirlar, 'ekle'), eslenecek: say(satirlar, 'esle'), zatenEslenmis: say(satirlar, 'eslenmis'),
    adFarkli: say(satirlar, 'ad-farkli'), atlanan: say(satirlar, 'atla'), satirlar,
  };
}

// Tek transaction (çağıranın): biri düşerse hiçbiri yazılmaz. Var olan CORE nedenleri ve eşlemeler değiştirilmez; yeni neden Duruş Nedenleri'nin
// dışa açık işleviyle eklenir (o modül tablonun sahibidir). Fire eşlemesi "Hatalı" ile yazılır (öneri onayıyla aynı varsayım), sonradan değiştirilir.
export async function gelenAdAktar(
  db: Db, kisiId: number, tur: AdTuru, denetimEki: (satirlar: readonly { [k: string]: string | number | boolean | null }[]) => void,
): Promise<GelenAdAktarSonucu> {
  const { listeVar, satirlar } = await aktarimHesapla(db, tur);
  if (!listeVar) throw dogrulama('SmartES listesi henüz okunmadı; önce "Şimdi oku" ile listeyi okuyun.', 'tur');
  const eklenecek = satirlar.filter((x) => x.eylem === 'ekle' && x.kod !== null);
  const idler = new Map<string, number>();
  if (eklenecek.length > 0) {
    const kodlar = eklenecek.map((x) => x.kod ?? '');
    const dondu = tur === 'durus'
      ? await durusNedenleriEkle(db, kisiId, eklenecek.map((x, i) => ({ kod: kodlar[i] ?? '', ad: x.ad, kategori: x.kategori ?? 'plansiz', aktif: x.aktif })))
      : await hataNedenleriEkle(db, kisiId, eklenecek.map((x, i) => ({ kod: kodlar[i] ?? '', ad: x.ad, aktif: x.aktif })));
    kodlar.forEach((k, i) => { const id = dondu[i]; if (id !== undefined) idler.set(k, id); });
    for (let i = 0; i < eklenecek.length; i += 100) {
      denetimEki(eklenecek.slice(i, i + 100).map((x) => ({ islem: 'neden-ekle', tur, kod: x.kod, ad: x.ad, kategori: x.kategori, aktif: x.aktif })));
    }
  }
  let eslenen = 0;
  for (const x of satirlar) {
    if (x.eylem !== 'ekle' && x.eylem !== 'esle') continue;
    const nedenId = x.coreNedenId ?? (x.kod === null ? undefined : idler.get(x.kod));
    if (nedenId === undefined) throw new Error('Aktarılan nedenin kimliği bulunamadı.');
    const yazi: s.AdEslemeYazisi = { tur, anahtar: x.anahtar, ad: x.ad, nedenId, sonuc: tur === 'fire' ? 'hatali' : null, kisiId };
    if ((await s.adEslemeEkle(db, yazi)) > 0) eslenen++;
  }
  if (tur === 'fire' && eslenen > 0) await fireEslemesiyleYaz(db);
  return { eklenen: eklenecek.length, eslenen, atlanan: say(satirlar, 'atla') };
}

type Sayfa = { sayfa: number; sayfaBoyu?: number | undefined };
type Satir<C extends { satirlar: unknown[] }> = C['satirlar'][number];

export const isEmriDurumlari = async (db: Db, q: Sayfa & IsEmriDurumlariSorgusu): Promise<IsEmriDurumlariCevabi> => ({
  ...await sayfaliListe(q, { say: () => s.isEmriDurumuSay(db), satirlar: (d) => s.isEmriDurumuSatirlari<Satir<IsEmriDurumlariCevabi>>(db, q, d) }),
  baglanamayan: await s.baglanamayanSay(db),
  sayimIslenisi: SAYIM_ISLENIS_METNI[await sayimIslenisi(db)],
});
export const duruslar = (db: Db, q: Sayfa & DuruslarSorgusu): Promise<DuruslarCevabi> =>
  sayfaliListe(q, { say: () => s.durusSay(db), satirlar: (d) => s.durusSatirlari<Satir<DuruslarCevabi>>(db, q, d) });
export const alarmlar = (db: Db, q: Sayfa & AlarmlarSorgusu): Promise<AlarmlarCevabi> =>
  sayfaliListe(q, { say: () => s.alarmSay(db), satirlar: (d) => s.alarmSatirlari<Satir<AlarmlarCevabi>>(db, q, d) });
// 3313: bağlantı izleme ekranının SmartES giden bölümü; yalnız okur.
const IZLEME_SINIRI = 500;
export async function gidenIzleme(db: Db, islemler: readonly Islem[] = []): Promise<SmartesGidenIzlemeCevabi> {
  const satirlar = await s.gidenHataSatirlari<Omit<SmartesGidenIzlemeCevabi['belgeler'][number], 'kayit'>>(db, IZLEME_SINIRI + 1);
  const gorunen = satirlar.slice(0, IZLEME_SINIRI);
  const emirler = await isEmriOzetleri(db, gorunen.map((g) => g.isEmriId));
  // 4947: emrin yeri yalnız Üretim Emirleri'ni görebilene; numara herkese (SmartES numarası zaten satırda).
  const gorur = islemler.includes('sayfa.uretim-emirleri');
  return {
    belgeler: gorunen.map((g) => {
      const e = emirler.get(g.isEmriId);
      return { ...g, kayit: e === undefined ? null : { no: e.emirNo, tarih: null, firma: null, yol: gorur ? `/uretim-emirleri/${String(e.uretimEmriId)}` : null } };
    }),
    kesildi: satirlar.length > IZLEME_SINIRI,
  };
}

// Duran ya da yeniden denenecek iş emrini yeniden gönderme (4651): yalnız sıraya koyar, SmartES'e istek atmaz; gönderim işi ilk turda gönderir.
export async function duranlariYenidenGonder(db: Db, kisiId: number, isEmirleri: readonly number[]): Promise<{ sirada: number; durmayan: number; listeDisi: number }> {
  const tekil = [...new Set(isEmirleri)];
  // Hiç kabul edilmemiş (özet yok) durmuş adım gönderim listesinde değilse (bitmiş, taslak, fason) yeniden gönderilse de gitmez. Tek adımlı
  // istek 409 ile reddedilir (ekran düğmeyi göstermez); toplu istekte (Bağlantı izleme) o adımlar atlanır ve ayrı sayılır, geçerliler sıraya girer.
  // Kapanış bildirimi bekleyen (özetli) kayıt etkilenmez.
  const ozetler = await isEmriOzetleri(db, tekil);
  const adimlar = new Map((await emirAdimlari(db, [...new Set([...ozetler.values()].map((o) => o.uretimEmriId))])).map((a) => [a.isEmriId, a]));
  const listeDisi = new Map<number, number>();
  for (const g of await s.gidenSatirlari(db, tekil)) {
    const a = adimlar.get(g.isEmriId);
    if (a === undefined || g.durum !== 'hata' || g.ozet !== null) continue;
    if (!((a.emirDurumu === 'planli' || a.emirDurumu === 'basladi') && a.durum !== 'tamam' && !a.fason)) listeDisi.set(g.isEmriId, a.opNo);
  }
  if (tekil.length === 1 && listeDisi.size === 1) {
    throw cakisma(`OP ${[...listeDisi.values()][0]} gönderim listesinde değil (bitmiş, taslak ya da fason); yeniden gönderilse de SmartES'e gitmez.`);
  }
  let sirada = 0;
  const siradakiler: number[] = [];
  for (const id of tekil) if (!listeDisi.has(id) && (await s.gidenYenidenGonder(db, id))) siradakiler.push(id);
  sirada = siradakiler.length;
  // Elle kipinde adım yalnız isteğiyle gider; bitmiş adımın kapanış bildirimi istek beklemez.
  await istekYaz(db, siradakiler.filter((id) => { const a = adimlar.get(id); return a !== undefined && (a.emirDurumu === 'planli' || a.emirDurumu === 'basladi') && a.durum !== 'tamam' && !a.fason; }), kisiId);
  return { sirada, durmayan: tekil.length - sirada - listeDisi.size, listeDisi: listeDisi.size };
}
export const giden = (db: Db, q: Sayfa): Promise<GidenCevabi> =>
  sayfaliListe(q, { say: () => s.gidenSay(db), satirlar: (d) => s.gidenListeSatirlari<Satir<GidenCevabi>>(db, d) });
export const fireHareketleri = (db: Db, q: Sayfa & FireHareketleriSorgusu): Promise<FireHareketleriCevabi> =>
  sayfaliListe(q, { say: () => s.redSay(db), satirlar: (d) => s.redSatirlari<Satir<FireHareketleriCevabi>>(db, q, d) });
export const ambarHareketleri = (db: Db, q: Sayfa & AmbarHareketleriSorgusu): Promise<AmbarHareketleriCevabi> =>
  sayfaliListe(q, { say: () => s.ambarSay(db), satirlar: (d) => s.ambarSatirlari<Satir<AmbarHareketleriCevabi>>(db, q, d) });
export const kaliteOlcumleri = (db: Db, q: Sayfa & KaliteOlcumleriSorgusu): Promise<KaliteOlcumleriCevabi> =>
  sayfaliListe(q, { say: () => s.kaliteSay(db), satirlar: (d) => s.kaliteSatirlari<Satir<KaliteOlcumleriCevabi>>(db, q, d) });

export async function hamKayit(db: Db, tur: s.HamTuru, smartesId: number): Promise<HamKayitCevabi> {
  const ham = await s.hamKayit(db, tur, smartesId);
  if (ham === null) throw bulunamadi('Kayıt bulunamadı; sayfayı yenileyin.');
  return { alanlar: hamAlanlari(ham) };
}

export async function gelenler(db: Db, istemci: SmartesIstemcisi | null): Promise<GelenlerCevabi> {
  const baglantiAcik = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik';
  const n = await s.sayilar(db);
  const ka = await s.kaliteAmbarSayilari(db);
  const hesap = await s.hesapSayilari(db);
  const liste = new Map((await s.listeSayilari(db)).map((l) => [l.tur, l.n]));
  const l = (tur: ListeTuru): number => liste.get(tur) ?? 0;
  return {
    kalemler: gelenKalemleri({
      baglantiAcik,
      kaliteAmbarAcik: await sistemAyariOku(db, KALITE_AMBAR_AYARI),
      islenis: await sayimIslenisi(db),
      izler: new Map((await s.gelenIzleri(db)).map((i) => [i.kaynak, i.sonOkuma])),
      sayilar: new Map([
        ['uretim', n.isEmriDurumu], ['durus', n.durus], ['alarm', n.alarm], ['fire', ka.red], ['ambar', ka.ambar], ['kalite', ka.kalite],
        ['adlar', l('fire') + l('durus')], ['tanimlar', l('istasyon') + l('makine') + l('operasyon')], ['oee', hesap.oee], ['cevrim', hesap.cevrim],
      ]),
    }),
  };
}

/* ---------------- Canlı makine panosu (SME-34) ---------------- */

// Süreç belleği: makine listesi saatte bir yenilenir; kesilen tur `sonraki` makineden sürer. Yeniden başlayan süreçte boştur.
export interface MakineBellegi { makineler: AktifMakine[] | null; listeZamani: number; sonraki: number | null }

// Makine okumalarının ham alanları (4128) yalnız bellekte tutulur: tanı içindir, tabloya yazılmaz; sunucu yeniden başlayınca boşalır.
const hamOrnekDeposu = new Map<string, HamMakineOrnegi[]>();
export const smartesHamOrnekleri = (makineKodu: string): HamMakineOrnegi[] => hamOrnekDeposu.get(makineKodu.trim().toLowerCase()) ?? [];
export const yeniMakineBellegi = (): MakineBellegi => ({ makineler: null, listeZamani: 0, sonraki: null });

export type MakineOkumaSonucu = Engel | { tur: 'islendi'; okunan: number; makineSayisi: number; kesildi: boolean; hata: string | null };

// Makineler sırayla, makine başına tek istekle okunur (AllMachineInformationList makine kimliği ister). Tur süre tavanını aşarsa ya da
// SmartES'e ulaşılamazsa kesilir; okunamayan makinenin eski kaydı yerinde kalır ve ekranda "veri eski" görünür.
export async function makineTuru(
  vt: Pick<Veritabani, 'tx'>, o: Pick<TurOrtami, 'istemci' | 'saat'>, bellek: MakineBellegi, sayac: () => number = Date.now,
): Promise<MakineOkumaSonucu> {
  const e = await vt.tx((db) => engel(db, o.istemci, MAKINE_AYARI));
  if (e !== null) return e;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  for (const metot of [MAKINE_LISTESI_METODU, MAKINE_BILGI_METODU]) if (yasakMetotMu(metot)) throw new Error('Bu akış işaretleme ya da silme metodu çağıramaz.');
  const t0 = sayac();
  const bitir = async (t: { hata: string | null; okunan: number; makineSayisi: number; kesildi: boolean }): Promise<MakineOkumaSonucu> => {
    await vt.tx((db) => s.makineTuruYaz(db, o.saat(), { hata: t.hata, okunan: t.okunan, makineSayisi: t.makineSayisi, turSuresiMs: Math.max(0, Math.round(sayac() - t0)) }));
    return { tur: 'islendi', ...t };
  };
  if (bellek.makineler === null || o.saat().getTime() - bellek.listeZamani >= MAKINE_LISTESI_YENILEME_MS) {
    const r = await istemci.anlik(MAKINE_LISTESI_METODU, []);
    if (r.tur !== 'basarili') return bitir({ hata: hataMetni(r), okunan: 0, makineSayisi: bellek.makineler?.length ?? 0, kesildi: true });
    bellek.makineler = smartesMakineleri(r.deger);
    bellek.listeZamani = o.saat().getTime();
  }
  const sira = turSirasi(bellek.makineler, bellek.sonraki);
  let okunan = 0;
  let hata: string | null = null;
  let kesildi = false;
  for (const [i, m] of sira.entries()) {
    if (sayac() - t0 > MAKINE_TUR_TAVANI_MS) {
      bellek.sonraki = m.id;
      kesildi = true;
      break;
    }
    const r = await istemci.anlik(MAKINE_BILGI_METODU, makineBilgiParametreleri(m.id));
    if (r.tur !== 'basarili') {
      hata = hataMetni(r);
      if (r.tur === 'ag' || r.tur === 'zaman-asimi') {
        // Cevap vermeyen makine sonraki turun başına konmaz: ötekilerin okunmasını engellemesin.
        bellek.sonraki = sira[i + 1]?.id ?? null;
        kesildi = true;
        break;
      }
      continue;
    }
    const satir = r.deger[0];
    const okuma = satir === undefined ? null : makineBilgisiOku(satir, m);
    if (okuma === null || satir === undefined) {
      hata = kirp(`${MAKINE_BILGI_METODU} cevabında makine kodu bulunamadı; alan adı doğrulanana kadar o makine yazılmaz.`);
      continue;
    }
    const zaman = o.saat();
    const anahtar = okuma.makineKodu.trim().toLowerCase();
    hamOrnekDeposu.set(anahtar, hamOrnekEkle(hamOrnekDeposu.get(anahtar) ?? [], hamMakineOrnegi(satir, zaman)));
    // Son okuma üstüne yazılır; geçmiş (3192) aynı transaction'da örnek olarak eklenir, silinmez (3200 c).
    await vt.tx(async (db) => { await s.makineYaz(db, okuma, zaman); await s.ornekYaz(db, okuma, zaman); });
    okunan += 1;
  }
  if (!kesildi) bellek.sonraki = null;
  return bitir({ hata, okunan, makineSayisi: sira.length, kesildi });
}

export type IlerlemeOkumaSonucu = Engel | { tur: 'islendi'; okunan: number; hata: string | null } | { tur: 'erken' };

// İş emirlerinin SmartES'teki ilerlemesi (tamamlanma yüzdesi, tahmini bitiş) beş dakikada bir, tek istekle okunur.
export async function ilerlemeTuru(vt: Pick<Veritabani, 'tx'>, o: Pick<TurOrtami, 'istemci' | 'saat'>): Promise<IlerlemeOkumaSonucu> {
  const bas = await vt.tx(async (db) => {
    const e = await engel(db, o.istemci, MAKINE_AYARI);
    if (e !== null) return e;
    const iz = await s.ilerlemeOkumasi(db);
    return iz !== null && o.saat().getTime() - iz.sonDeneme.getTime() < ILERLEME_ARALIGI_MS ? { tur: 'erken' as const } : { tur: 'hazir' as const };
  });
  if (bas.tur !== 'hazir') return bas;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  if (yasakMetotMu(ILERLEME_METODU)) throw new Error('Bu akış işaretleme ya da silme metodu çağıramaz.');
  const r = await istemci.liste(ILERLEME_METODU, ilerlemeParametreleri(o.saat()));
  const zaman = o.saat();
  if (r.tur !== 'basarili') {
    await vt.tx((db) => s.ilerlemeHatali(db, zaman, hataMetni(r)));
    return { tur: 'islendi', okunan: 0, hata: hataMetni(r) };
  }
  const kayitlar = [...new Map(r.deger.flatMap((satir) => ilerlemeOku(satir) ?? []).map((k) => [k.isEmriNo, k])).values()];
  if (r.deger.length > 0 && kayitlar.length === 0) {
    const hata = kirp(`${ILERLEME_METODU} cevabında beklenen alanlar bulunamadı; alan adı doğrulanana kadar kayıt yazılmaz.`);
    await vt.tx((db) => s.ilerlemeHatali(db, zaman, hata));
    return { tur: 'islendi', okunan: 0, hata };
  }
  await vt.tx((db) => s.ilerlemeYaz(db, kayitlar, zaman));
  return { tur: 'islendi', okunan: kayitlar.length, hata: null };
}

const MAKINE_SATIR_SINIRI = 500;

// Makine SmartES koduyla eşlenmişse CORE'daki istasyonu ve o makinede açık iş yanına yazılır; eşlenmemiş makinede ikisi de boştur.
export async function canliMakineler(db: Db, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<CanliMakinelerCevabi> {
  const baglanti = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci);
  const okumaAcik = await sistemAyariOku(db, MAKINE_AYARI);
  const iz = await s.makineOkumaIzi(db);
  const bos = { baglanti, okumaAcik, destekleniyor: true, aralikSaniye: MAKINE_OKUMA_ARALIGI_MS / 1000, sonOkuma: iz?.sonBasarili ?? null };
  if (baglanti !== 'acik' || !okumaAcik) return { ...bos, makineler: [] };
  const satirlar = await s.makineDurumlari(db, MAKINE_SATIR_SINIRI);
  const kodlar = new Map((await s.eslemeler(db, 'makine')).map((e) => [e.smartesKod, e.tmiId]));
  const coreMakineleri = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m]));
  const coreIstasyonlari = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const isler = await makinelerdekiIsler(db, [...kodlar.values()]);
  const ilerleme = new Map((await s.ilerlemeler(db, [...isler.values()].map((i) => smartesIsEmriNo(i.emirNo, i.opNo)))).map((i) => [i.isEmriNo, i]));
  const gunBasi = new Date(tesisGunBasi(tesisGunu(simdi)));
  const degisimler = new Map<string, { onceki: MakineDurumu | null; liste: { zaman: string; yeni: MakineDurumu }[] }>();
  for (const d of await s.gunDegisimleri(db, gunBasi, null)) {
    const k = degisimler.get(d.makineKodu) ?? { onceki: null, liste: [] };
    if (d.onceki) k.onceki = d.yeni;
    else k.liste.push({ zaman: d.zaman, yeni: d.yeni });
    degisimler.set(d.makineKodu, k);
  }
  const gunBasiMetni = gunBasi.toISOString();
  const tanimlar = new Map((await s.makineTanimlari(db)).map((t) => [t.kod.toLowerCase(), t]));
  return {
    ...bos,
    // Hiç okunamadıysa ve son hata metodun olmadığını söylüyorsa pano "SmartES bu bilgiyi vermiyor" der.
    destekleniyor: !(satirlar.length === 0 && iz !== null && iz.sonBasarili === null && iz.sonHata !== null && iz.sonHata.startsWith('SmartES hatası')),
    makineler: satirlar.map((m) => {
      const coreId = kodlar.get(m.makineKodu);
      const core = coreId === undefined ? undefined : coreMakineleri.get(coreId);
      const istasyon = core?.istasyonId == null ? undefined : coreIstasyonlari.get(core.istasyonId);
      const is = coreId === undefined ? undefined : isler.get(coreId);
      const il = is === undefined ? undefined : ilerleme.get(smartesIsEmriNo(is.emirNo, is.opNo));
      const g = degisimler.get(m.makineKodu);
      const tanim = tanimlar.get(m.makineKodu.toLowerCase());
      return {
        makineKodu: m.makineKodu, makineAdi: m.makineAdi ?? core?.ad ?? null,
        marka: tanim?.marka ?? null, model: tanim?.model ?? null, kontrolUnitesi: tanim?.kontrolUnitesi ?? null, istasyonKodu: istasyon?.kod ?? null, istasyonAdi: istasyon?.ad ?? null,
        durum: m.durum, durumKodu: m.durumKodu, durumBaslangic: m.durumBaslangic, mod: m.mod, alarm: m.alarm, uyari: m.uyari, programNo: m.programNo,
        programAdi: m.programAdi, sayac: m.sayac, spindleYuku: m.spindleYuku, okundu: m.okundu,
        calisanIs: is === undefined ? null : {
          emirId: is.emirId, emirNo: is.emirNo, opNo: is.opNo, opAdi: is.opAdi, tamamlananYuzde: il?.tamamlananYuzde ?? null, tahminiBitis: il?.tahminiBitis ?? null,
        },
        bugun: bugunDilimleri(gunBasiMetni, g?.onceki ?? null, g?.liste ?? []),
      };
    }),
  };
}

export async function canliMakineAyrintisi(db: Db, makineKodu: string, simdi: Date = new Date()): Promise<CanliMakineAyrintisiCevabi> {
  const m = await s.makineDurumuGetir(db, makineKodu);
  if (m === null) throw bulunamadi('Bu makinenin canlı kaydı yok.');
  const gunBasi = new Date(tesisGunBasi(tesisGunu(simdi)));
  const degisimler = (await s.gunDegisimleri(db, gunBasi, makineKodu)).filter((d) => !d.onceki);
  return {
    makineKodu: m.makineKodu, okundu: m.okundu, mod: m.mod, uyari: m.uyari, sayacToplam: m.sayacToplam, eksenHizi: m.eksenHizi, eksenOrani: m.eksenOrani,
    spindle: { hiz: m.spindleHizi, yuk: m.spindleYuku, oran: m.spindleOrani }, takimCebi: m.takimCebi,
    degisimler: degisimler.map((d) => ({ zaman: d.zaman, eski: d.eski, yeni: d.yeni, aciklama: d.aciklama })).reverse(),
  };
}

/* ---------------- SmartES'in kendi hesapları (SME-33) ---------------- */

export type HesapOkumaSonucu = Engel | { tur: 'islendi'; okunan: HesapTuru[]; hatali: HesapTuru[] };

// OEE raporu ve parça çevrim süresi saatte bir okunur. Okunamayan hesap eski haliyle kalır, hatası izde saklanır.
export async function hesapTuru(vt: Pick<Veritabani, 'tx'>, o: Pick<TurOrtami, 'istemci' | 'saat'>, secenek: { zorla?: boolean } = {}): Promise<HesapOkumaSonucu> {
  const bas = await vt.tx(async (db) => {
    const e = await engel(db, o.istemci);
    if (e !== null) return e;
    const okunacak: HesapTuru[] = [];
    for (const t of HESAP_TURLERI) if (secenek.zorla === true || hesapOkunmaliMi(await s.hesapOkumasi(db, t), o.saat())) okunacak.push(t);
    return { tur: 'hazir' as const, okunacak };
  });
  if (bas.tur !== 'hazir') return bas;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const okunan: HesapTuru[] = [];
  const hatali: HesapTuru[] = [];
  for (const t of bas.okunacak) {
    const metot = HESAP_METOTLARI[t];
    if (yasakMetotMu(metot)) throw new Error('Bu akış işaretleme ya da silme metodu çağıramaz.');
    const r = await okumaCagrisi(istemci, metot, hesapParametreleri(t, o.saat()), o.saat());
    const zaman = o.saat();
    if (r.tur !== 'basarili') {
      await vt.tx((db) => s.hesapHatali(db, t, zaman, hataMetni(r)));
      hatali.push(t);
      if (r.tur === 'ag' || r.tur === 'zaman-asimi') break;
      continue;
    }
    const oeeler = t === 'oee' ? r.deger.flatMap((satir) => oeeOku(satir) ?? []) : [];
    const cevrimler = t === 'cevrim' ? r.deger.flatMap((satir) => cevrimOku(satir) ?? []) : [];
    // Satır var ama hiçbiri tanınmadı: alan adı yanlış varsayılmıştır; eski kayıtlar yerinde kalır.
    if (r.deger.length > 0 && oeeler.length + cevrimler.length === 0) {
      await vt.tx((db) => s.hesapHatali(db, t, zaman, kirp(`${metot} cevabında beklenen alanlar bulunamadı; alan adı doğrulanana kadar kayıt yazılmaz.`)));
      hatali.push(t);
      continue;
    }
    // Aynı anahtar cevapta iki kez gelirse sonuncusu geçerlidir (tek deyimde aynı satır iki kez yazılamaz).
    if (t === 'oee') await vt.tx((db) => s.oeeYaz(db, [...new Map(oeeler.map((k) => [`${k.vardiyaTarihi}|${k.vardiya}|${k.makineKodu}`, k])).values()], zaman));
    else await vt.tx((db) => s.cevrimYaz(db, [...new Map(cevrimler.map((k) => [k.anahtar, k])).values()], zaman));
    okunan.push(t);
  }
  return { tur: 'islendi', okunan, hatali };
}

const HESAP_SATIR_SINIRI = 500;
const yuzde = (oran: number | null): number | null => (oran === null ? null : Math.round(oran * 10_000) / 100);

// CORE'un makine OEE'sini kablolama verir: OEE modülü bu modülle aynı kattadır, doğrudan ithal edilemez (ADR 0006). Çözücü kendi
// yetki denetimini (oee.oku), sorgu sınırını ve iş merkezi kapsamını uygular.
export type CoreOeeCozucusu = (
  db: Db, kullanici: Kullanici, sorgu: { baslangic: string; bitis: string }, simdi?: number,
) => Promise<{ id: number; oee: number | null }[]>;
let coreOeeCozucusu: CoreOeeCozucusu | null = null;
export const coreOeeCozucusuKaydet = (c: CoreOeeCozucusu | null): void => { coreOeeCozucusu = c; };

// CORE'un aynı makine ve gün için OEE'si: SmartES makine kodu eşlemesinden CORE makinesi bulunur; OEE'yi görme yetkisi olmayana,
// eşlenmemiş makineye ve hesaplanamayan güne null. Bağ kurulmamışsa karşılaştırma boş kalır; SmartES'in değerleri yine görünür.
async function coreOeeleri(db: Db, kullanici: Kullanici, gunler: readonly string[], simdi: Date): Promise<Map<string, number | null>> {
  const sonuc = new Map<string, number | null>();
  const makineOeeleri = coreOeeCozucusu;
  if (makineOeeleri === null || !kullanici.islemler.includes('oee.oku')) return sonuc;
  const kodlar = new Map((await s.eslemeler(db, 'makine')).map((e) => [e.tmiId, e.smartesKod]));
  if (kodlar.size === 0) return sonuc;
  for (const gun of gunler) {
    for (const m of await makineOeeleri(db, kullanici, { baslangic: gun, bitis: gun }, simdi.getTime())) {
      const kod = kodlar.get(m.id);
      if (kod !== undefined) sonuc.set(`${gun}|${kod}`, yuzde(m.oee));
    }
  }
  return sonuc;
}

export async function hesaplar(db: Db, kullanici: Kullanici, simdi: Date = new Date()): Promise<HesaplarCevabi> {
  const ilkGun = tesisGunu(simdi.getTime() - OEE_PENCERESI_GUN * 86_400_000);
  const oeeler = await s.oeeSatirlari(db, ilkGun, HESAP_SATIR_SINIRI);
  const bugun = tesisGunu(simdi.getTime());
  // Gelecek tarihli vardiya satırı için CORE hesabı istenmez.
  const core = await coreOeeleri(db, kullanici, [...new Set(oeeler.map((o) => o.vardiyaTarihi))].filter((g) => g <= bugun), simdi);
  const cevrimler = await s.cevrimSatirlari(db, HESAP_SATIR_SINIRI);
  const isler = cevrimler.length === 0 ? [] : await planlanacakIsEmirleri(db);
  const adimlar = await emirAdimlari(db, isler.map((i) => i.uretimEmriId));
  const parcalar = await altParcaAdimlari(db, adimlar);
  const islenen = [...isler.map((i) => i.malzemeNo), ...[...parcalar.values()].map((p) => p.malzemeNo)];
  const malzemeler = await malzemeOzetleri(db, islenen);
  const stokKodlari = await smartesKodlari(db, islenen);
  // SmartES çevrim satırındaki OperationCode tip önekli koddur (TRN20); CORE tarafı aynı kuralla kurulur. Liste son okunandır.
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((x) => [x.id, x.kod]));
  const tipOnekleri = await eslemeHaritasi(db, 'operasyon-tipi');
  const listedekiler = new Set((await s.listeSatirlari(db, 'operasyon')).flatMap((k) => (k.var && k.kod !== null ? [k.kod.toLowerCase()] : [])));
  // 4528 b: gönderilmiş iş emri gönderdiği kodla, gönderilmemiş tür içi numarayla eşlenir.
  const numaralar = turIciNumaralar(parcaliAdimlar(adimlar, parcalar));
  const gidenler = new Map((await s.gidenSatirlari(db, isler.map((i) => i.id))).map((g) => [g.isEmriId, g.ozet]));
  const tanimli = tanimliSaniyeler(isler.flatMap((i) => {
    const malzemeNo = parcalar.get(i.id)?.malzemeNo ?? i.malzemeNo;
    const m = malzemeler.get(malzemeNo);
    if (m === undefined) return [];
    const tip = tipKodu(i.operasyonTipiId, tipler, tipOnekleri);
    const giden = gidenler.get(i.id) ?? null;
    const korunan = korunanKod(ozetAlanlari(giden).get('OperationCode'), tip);
    const kodlari = parcalar.has(i.id) ? stokKodlariAl(malzemeNo, m.kod, stokKodlari) : null;
    return [{
      stokNo: korunanStok(gidenStok(giden), kodlari, korunan)?.no ?? stokKodlari.get(malzemeNo) ?? m.kod,
      operasyonKodu: korunan ?? smartesOperasyonKodu(numaralar.get(i.id) ?? i.opNo, tip, listedekiler), birimSureDk: i.birimSureDk,
    }];
  }));
  return {
    oee: oeeler.map((o) => ({
      vardiyaTarihi: o.vardiyaTarihi, vardiya: o.vardiya, makineKodu: o.makineKodu, ...oeeYuzdeleri(o),
      coreOee: core.get(`${o.vardiyaTarihi}|${o.makineKodu}`) ?? null,
    })),
    cevrim: cevrimler.map((c) => ({
      stokNo: c.stokNo, operasyonKodu: c.operasyonKodu, makineKodu: c.makineKodu, gercekMetni: c.cevrimMetni, gercekSaniye: cevrimSaniyesi(c.cevrimMetni),
      tanimliSaniye: tanimli.get(tanimliAnahtari(c.stokNo, c.operasyonKodu)) ?? null, parcaSayisi: c.parcaSayisi, gunSayisi: c.gunSayisi,
    })),
  };
}

/* ---------------- bağlantı hazırlığı ve canlı kontrol (SME-H) ---------------- */

export async function hazirlik(db: Db, istemci: SmartesIstemcisi | null, ortam: SmartesHazirlikCevabi['ortam']): Promise<SmartesHazirlikCevabi> {
  const acik = await sistemAyariOku(db, 'smartes.baglanti');
  const okumalar = new Map((await s.okumalar(db)).map((o) => [o.kaynak as string, o]));
  const izler = await s.akisIzleri(db);
  const n = await s.sayilar(db);
  const kalite = await s.kaliteAmbarSayilari(db);
  const tanim = await s.tanimSayilari(db);
  const akisAyarlari = new Map<string, boolean>();
  for (const t of SMARTES_AKISLARI) if (t.ayar !== undefined) akisAyarlari.set(t.anahtar, await sistemAyariOku(db, t.ayar));
  const sayi: Readonly<Record<string, { islenen: number | null; hatali: number | null }>> = {
    'is-emri': { islenen: n.gidenGonderilen, hatali: n.gidenHatali },
    'is-emri-durumu': { islenen: n.isEmriDurumu, hatali: null },
    durus: { islenen: n.durus, hatali: null },
    alarm: { islenen: n.alarm, hatali: null },
    'kalite-ambar': { islenen: kalite.red + kalite.ambar + kalite.kalite, hatali: null },
    tanimlar: { islenen: tanim.gonderilen, hatali: tanim.hatali },
  };
  // Akışın izi: eski üç okuma smartes_okuma'da, yenileri smartes_akis_izi'nde. Kalite-ambar üç kaynaktan biridir; en yeni deneme ve ilk hata gösterilir.
  const iz = (anahtar: string): { sonDeneme: string | null; sonHata: string | null } => {
    const okuma = okumalar.get(anahtar);
    if (okuma !== undefined) return { sonDeneme: okuma.sonDeneme, sonHata: okuma.sonSonuc === 'hata' ? okuma.sonHata : null };
    const ilgili = izler.filter((i) => (anahtar === 'kalite-ambar' ? i.akis !== 'tanim' : (anahtar === 'tanimlar' || anahtar === 'proje') && i.akis === 'tanim'));
    return {
      sonDeneme: ilgili.map((i) => i.sonDeneme).sort().at(-1) ?? null,
      sonHata: ilgili.find((i) => i.sonSonuc === 'hata')?.sonHata ?? null,
    };
  };
  return {
    baglanti: baglantiDurumu(acik, istemci),
    ortam,
    akislar: SMARTES_AKISLARI.map((t) => {
      const son = iz(t.anahtar);
      return {
        anahtar: t.anahtar, yon: t.yon, baslik: t.baslik, aciklama: t.aciklama, teknik: t.teknik ?? null,
        durum: smartesAkisDurumu(t, { ortamVar: istemci !== null, acik, akisAcik: akisAyarlari.get(t.anahtar) ?? true }),
        ayar: t.ayar ?? null,
        islenen: sayi[t.anahtar]?.islenen ?? null,
        hatali: sayi[t.anahtar]?.hatali ?? null,
        sonDeneme: son.sonDeneme,
        sonHata: son.sonHata,
      };
    }),
  };
}

// SME-H2: kontrol "SmartES bağlantısı" anahtarına bakmaz (açmadan önce denensin diye) ve yalnız okur: WSDL (metot ve parametre adları)
// ve son bir saatin üretim listesi. Okunan satır kaydedilmez, işaretlenmez.
// İsteğe bağlı (sonradan eklenen akışların) metotları eksikse bildirilir; sonucu kırmızı yapmaz.
// 4651: proje gönderimi açıkken proje metodu isteğe bağlı değildir: yokluğu adımı kırmızı yapar.
const isteBagliNotu = (wsdldekiler: readonly string[], projeAcik: boolean): string => {
  const eksik = eksikIstegeBagliMetotlar(wsdldekiler).filter((m) => !(projeAcik && m === IS_EMRI_PROJE_METODU));
  return eksik.length === 0 ? '' : ` İsteğe bağlı akışların metotları yok: ${eksik.join(', ')}.`;
};

// 4578: üç adımdan sonra iki salt okunur adım: cevap sütun adları ve kapanış/adet. Okunan satır kaydedilmez; veritabanı yalnız okunur.
const KAPANIS_DENETIM_SINIRI = 100;

export async function kontrol(db: Db, istemci: SmartesIstemcisi | null, saat: () => Date = () => new Date()): Promise<SmartesKontrolCevabi> {
  const simdi = saat();
  const adlar = [
    'Servis tanımı (WSDL) ve metot adları', PARAMETRE_ADIMI_ADI, 'Salt okunur liste (WorkOrdersStatusList, son bir saat)', CEVAP_ALAN_ADIMI_ADI, KAPANIS_ADIMI_ADI,
    STOK_LISTESI_ADIMI_ADI,
  ];
  if (istemci === null) {
    return {
      zaman: simdi.toISOString(), ulasildi: false,
      adimlar: adlar.map((ad) => ({ ad, sonuc: 'atlandi' as const, sureMs: null, ileti: 'TMIV2_SMARTES_ADRESI tanımlı değil; istek atılmadı.' })),
    };
  }
  const adimlar: SmartesKontrolCevabi['adimlar'] = [];
  const atla = (bas: number, ileti: string): void => {
    for (const ad of adlar.slice(bas)) adimlar.push({ ad, sonuc: 'atlandi', sureMs: null, ileti });
  };
  let bas = Date.now();
  const w = await istemci.wsdl();
  let ulasildi = w.tur === 'basarili';
  if (w.tur === 'basarili') {
    const { metotlar, parametreler } = w.deger;
    // Taze tanım okuma çağrılarının ad uydurmasına da verilir: denetim okumaları WSDL'i yeniden istemez.
    wsdlOnbellegi.set(istemci, { zaman: simdi.getTime(), tanim: w.deger });
    const projeAcik = (await sistemAyariOku(db, PROJE_AYARI)) === true;
    const eksik = [...eksikMetotlar(metotlar), ...(projeAcik && !metotlar.includes(IS_EMRI_PROJE_METODU) ? [IS_EMRI_PROJE_METODU] : [])];
    adimlar.push({
      ad: adlar[0] ?? '', sonuc: eksik.length === 0 ? 'tamam' : 'hata', sureMs: Date.now() - bas,
      ileti: eksik.length === 0
        ? `${metotlar.length} metot var; gerekenlerin hepsi bulundu.${isteBagliNotu(metotlar, projeAcik)}`
        : `Servis cevap verdi, ama şu metotlar yok: ${eksik.join(', ')}.`,
    });
    adimlar.push({ ad: adlar[1] ?? '', sureMs: null, ...parametreAdimi(parametreler) });
  } else {
    adimlar.push({ ad: adlar[0] ?? '', sonuc: 'hata', sureMs: Date.now() - bas, ileti: hataMetni(w) });
    adimlar.push({ ad: adlar[1] ?? '', sonuc: 'atlandi', sureMs: null, ileti: 'Servis tanımı okunamadı; adlar karşılaştırılamadı.' });
  }
  // Servise hiç ulaşılamadıysa liste denenmez: 1/3/9 sn yeniden denemeyle boşuna beklenmesin.
  if (w.tur === 'ag' || w.tur === 'zaman-asimi') {
    atla(2, 'Servise ulaşılamadı; istek atılmadı.');
    return { zaman: simdi.toISOString(), ulasildi: false, adimlar };
  }
  const pencere = { bas: new Date(simdi.getTime() - KONTROL_PENCERESI_MS), son: simdi };
  bas = Date.now();
  const l = await istemci.liste(OKUMA_METOTLARI['is-emri-durumu'], okumaParametreleri('is-emri-durumu', pencere));
  if (l.tur === 'basarili') ulasildi = true;
  adimlar.push({
    ad: adlar[2] ?? '', sonuc: l.tur === 'basarili' ? 'tamam' : 'hata', sureMs: Date.now() - bas,
    ileti: l.tur === 'basarili' ? `${l.deger.length} satır okundu (kaydedilmedi).` : hataMetni(l),
  });
  if (w.tur !== 'basarili') {
    atla(3, 'Servis tanımı okunamadı; hangi metotların okunacağı bilinmiyor.');
    return { zaman: simdi.toISOString(), ulasildi, adimlar };
  }
  const metotlar = w.deger.metotlar;

  bas = Date.now();
  const cevapParametreleri = (metot: string): Parametreler => {
    if (metot === OKUMA_METOTLARI.durus) return okumaParametreleri('durus', pencere);
    if (metot === ILERLEME_METODU) return ilerlemeParametreleri(simdi);
    const k = KALITE_AMBAR_KAYNAKLARI.find((x) => KALITE_AMBAR_METOTLARI[x] === metot);
    return k === undefined ? [] : kaliteAmbarParametreleri(k, pencere);
  };
  let isEmirleri: IstemciSonucu<TabloSatiri[]> | null = null;
  const okumalar: CevapOkumasi[] = [];
  for (const d of CEVAP_DENETIMLERI) {
    if (!metotlar.includes(d.metot)) { okumalar.push({ metot: d.metot, gerekli: d.gerekli, wsdldeYok: true }); continue; }
    const r = d.metot === OKUMA_METOTLARI['is-emri-durumu'] ? l : await okumaCagrisi(istemci, d.metot, cevapParametreleri(d.metot), simdi);
    if (d.metot === ILERLEME_METODU) isEmirleri = r;
    okumalar.push(r.tur === 'basarili' ? cevapAlanlari(r.deger, d) : { metot: d.metot, gerekli: d.gerekli, hata: hataMetni(r) });
  }
  adimlar.push({ ad: adlar[3] ?? '', sureMs: Date.now() - bas, ...cevapAlanAdimi(okumalar) });

  bas = Date.now();
  const not = belgeKapanisNotu(metotlar);
  const notlu = (ileti: string): string => (not === null ? ileti : `${ileti}\n${not}`);
  // İsteğe bağlı metot yoksa kontrol "sorun var" demez (öteki isteğe bağlı metotlar gibi); yalnız bildirilir.
  if (isEmirleri === null) adimlar.push({ ad: adlar[4] ?? '', sonuc: 'tamam', sureMs: null, ileti: notlu(`Serviste ${ILERLEME_METODU} yok; denetlenemedi.`) });
  else if (isEmirleri.tur !== 'basarili') adimlar.push({ ad: adlar[4] ?? '', sonuc: 'atlandi', sureMs: null, ileti: notlu(`${ILERLEME_METODU} okunamadı: ${hataMetni(isEmirleri)}`) });
  else {
    const satirlar = isEmirleri.deger;
    const giden = await s.sonGidenler(db, new Date(simdi.getTime() - ILERLEME_PENCERESI_GUN * 86_400_000), KAPANIS_DENETIM_SINIRI);
    const k = kapanisDenetimi(giden.map((g) => ({ no: g.no, kapandi: g.durum === 'kapandi', adet: ozettekiAdet(g.ozet) })), satirlar);
    adimlar.push({ ad: adlar[4] ?? '', sonuc: k.sonuc, sureMs: Date.now() - bas, ileti: notlu(k.ileti) });
  }

  // 4599: stok listesi ayna turunun yaptığı gibi okunur (önce boş StockNo, boşsa parametresiz); okunan satır kaydedilmez.
  bas = Date.now();
  if (!metotlar.includes(STOK_LISTESI_METODU)) adimlar.push({ ad: adlar[5] ?? '', sonuc: 'tamam', sureMs: null, ileti: `Serviste ${STOK_LISTESI_METODU} yok; denetlenemedi.` });
  else {
    const denemeler: StokListesiDenemesi[] = [];
    for (const p of [STOK_LISTESI_PARAMETRELERI, STOK_LISTESI_YEDEK_PARAMETRELERI]) {
      const r = await okumaCagrisi(istemci, STOK_LISTESI_METODU, p, simdi);
      const ad = stokListesiDenemeAdi(p);
      if (r.tur !== 'basarili') { denemeler.push({ ad, hata: hataMetni(r) }); continue; }
      denemeler.push({ ad, satir: r.deger.length, alanlar: Object.keys(r.deger[0] ?? {}), cozulen: stokListesiOku(r.deger)?.size ?? 0 });
      if (r.deger.length > 0) break;
    }
    adimlar.push({ ad: adlar[5] ?? '', sureMs: Date.now() - bas, ...stokListesiAdimi(w.deger.parametreler.get(STOK_LISTESI_METODU)?.map((x) => x.ad) ?? null, denemeler) });
  }
  return { zaman: simdi.toISOString(), ulasildi, adimlar };
}

/* ---------------- Makine bulguları (kart 3192, adım D1) ---------------- */

type Bulgu = MakineBulgulariCevabi['bulgular'][number];
type Ton = Bulgu['ton'];
type Hucre = { metin: string | null; ton: Ton };
const BOS_HUCRE: Hucre = { metin: null, ton: 'pasif' };
const DURUM_ADI: Record<MakineDurumu, string> = {
  calisiyor: 'Çalışıyor', bekliyor: 'Bekliyor', alarm: 'Alarm', kapali: 'Kapalı', 'baglanti-yok': 'Bağlantı yok', bilinmiyor: 'Bilinmiyor',
};
const DURUM_TONU: Record<MakineDurumu, Ton> = { calisiyor: 'tamam', bekliyor: 'uyari', alarm: 'hata', kapali: 'pasif', 'baglanti-yok': 'pasif', bilinmiyor: 'pasif' };
const SAAT = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
const GUN = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'numeric' });
const saat = (iso: string): string => SAAT.format(new Date(iso));
const sayi = (n: number): string => n.toLocaleString('tr-TR');
const enKotu = (tonlar: readonly Ton[]): Ton => (tonlar.includes('hata') ? 'hata' : tonlar.includes('uyari') ? 'uyari' : 'tamam');

// Adım D1: canlı durum, nedensiz duruş, sayım farkı, termin, tekrar eden alarm ve üç grafik. Program, çevrim, OEE, ilerleme oranı ve takım
// yükü sonraki adımlardadır: kutuları "veri yok" der (null), sıfır uydurulmaz.
export async function makineBulgulari(db: Db, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<MakineBulgulariCevabi> {
  const okumaAcik = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik' && (await sistemAyariOku(db, MAKINE_AYARI));
  const iz = await s.makineOkumaIzi(db);
  if (!okumaAcik) return { okumaAcik, sonOkuma: iz?.sonBasarili ?? null, kutular: [], bulgular: [], karne: [], grafikler: null };
  const simdiMetni = simdi.toISOString();
  const gunBasi = new Date(tesisGunBasi(tesisGunu(simdi)));
  const makinelerListesi = await s.makineDurumlari(db, MAKINE_SATIR_SINIRI);
  const ad = new Map(makinelerListesi.map((m) => [m.makineKodu, m.makineAdi]));
  const coreKodu = new Map((await s.eslemeler(db, 'makine')).map((e) => [e.smartesKod, e.tmiId]));
  const smartesKodu = new Map([...coreKodu].map(([k, id]) => [id, k]));

  const degisimler = new Map<string, { onceki: MakineDurumu | null; liste: { zaman: string; yeni: MakineDurumu }[] }>();
  for (const d of await s.gunDegisimleri(db, gunBasi, null)) {
    const k = degisimler.get(d.makineKodu) ?? { onceki: null, liste: [] };
    if (d.onceki) k.onceki = d.yeni;
    else k.liste.push({ zaman: d.zaman, yeni: d.yeni });
    degisimler.set(d.makineKodu, k);
  }
  const duruslar = await s.durusAraliklari(db, gunBasi, simdi);
  const cizelge = new Map<string, CizelgeParcasi[]>(makinelerListesi.map((m) => {
    const g = degisimler.get(m.makineKodu);
    return [m.makineKodu, cizelgeParcalari(bugunDilimleri(gunBasi.toISOString(), g?.onceki ?? null, g?.liste ?? []), duruslar.filter((x) => x.makineKodu === m.makineKodu), simdiMetni)];
  }));

  // SmartES iş emri no'su giden kutusundan CORE iş emrine, oradan emir no ve opa bağlanır; bağlanamayan satırda emir boş kalır.
  const sayimlar = await s.gunSayimlari(db, gunBasi);
  const ilerlemeler = await s.butunIlerlemeler(db);
  const giden = new Map((await s.gidenNolari(db, [...sayimlar.flatMap((x) => (x.isEmriNo === null ? [] : [x.isEmriNo])), ...ilerlemeler.map((x) => x.isEmriNo)]))
    .map((g) => [g.no, g.isEmriId]));
  const isEmirleri = await isEmriOzetleri(db, [...giden.values()]);
  const zamanlar = await isEmriZamanlari(db, [...giden.values()]);
  const emri = (no: string | null) => {
    const id = no === null ? undefined : giden.get(no);
    const ie = id === undefined ? undefined : isEmirleri.get(id);
    return { emirNo: ie?.emirNo ?? null, opNo: ie?.opNo ?? null, id: id ?? null, ie };
  };

  const bulgular: Bulgu[] = [];
  const bulgu = (b: Omit<Bulgu, 'makineAdi'>) => { bulgular.push({ ...b, makineAdi: ad.get(b.makineKodu) ?? null }); };
  const nedensizDk = new Map<string, number>();
  for (const [kod, parcalar] of cizelge) {
    for (const n of nedensizDuruslar(parcalar, simdiMetni)) {
      nedensizDk.set(kod, (nedensizDk.get(kod) ?? 0) + n.sureDk);
      bulgu({
        id: `durus:${kod}:${n.baslangic}`, tur: 'durus', ton: n.suruyor ? 'hata' : 'uyari', makineKodu: kod, emirNo: null, opNo: null,
        baslik: n.suruyor ? `${n.sureDk} dakikadır duruyor, duruş nedeni girilmemiş` : `${saat(n.baslangic)}–${saat(n.bitis)} arası ${n.sureDk} dk nedeni girilmemiş duruş`,
        hesap: `Çalışmıyor ${saat(n.baslangic)}–${n.suruyor ? 'şimdi' : saat(n.bitis)} = ${n.sureDk} dk (eşik 3 dk); bu aralıkta nedenli duruş kaydı yok`,
        ne: 'Operatör terminalde duruş nedenini seçer; süre makineden gelir.', zaman: n.baslangic,
      });
    }
  }
  const sayimHucresi = new Map<string, Hucre>();
  let enBuyukFark = 0;
  let enBuyukFarkliMakine: string | null = null;
  for (const x of sayimlar) {
    const k = sayimKarsilastir(x);
    if (k === null) continue;
    const e = emri(x.isEmriNo);
    sayimHucresi.set(x.makineKodu, { metin: `${sayi(k.makine)} / ${sayi(k.operator)}`, ton: k.asti ? 'hata' : 'tamam' });
    if (!k.asti) continue;
    if (Math.abs(k.fark) > enBuyukFark) { enBuyukFark = Math.abs(k.fark); enBuyukFarkliMakine = x.makineKodu; }
    bulgu({
      id: `sayim:${x.makineKodu}:${x.isEmriNo ?? ''}`, tur: 'sayim', ton: 'hata', makineKodu: x.makineKodu, emirNo: e.emirNo, opNo: e.opNo,
      baslik: `makine ${sayi(k.makine)} saydı, operatör ${sayi(k.operator)} girdi`,
      hesap: `Makine ${sayi(k.makine)}; operatör sağlam + red ${sayi(k.operator)}; fark ${sayi(Math.abs(k.fark))} (tolerans ${k.tolerans})`,
      ne: 'Sayım kontrol edilir: girilmemiş fire ya da ayar parçası olabilir.', zaman: x.sonOkuma,
    });
  }
  const bitisHucresi = new Map<string, Hucre>();
  for (const il of ilerlemeler) {
    const e = emri(il.isEmriNo);
    const teslim = e.id === null ? null : (zamanlar.get(e.id)?.emirTeslim ?? null);
    const kaynak = e.ie?.kaynak;
    const kod = kaynak?.tur === 'makine' ? smartesKodu.get(kaynak.id) : undefined;
    if (il.tahminiBitis === null || kod === undefined) continue;
    const gecikme = teslim === null ? null : terminAsimi(il.tahminiBitis, teslim);
    bitisHucresi.set(kod, { metin: saat(il.tahminiBitis), ton: gecikme === null ? 'tamam' : 'hata' });
    if (gecikme === null || teslim === null) continue;
    bulgu({
      id: `bitis:${il.isEmriNo}`, tur: 'bitis', ton: 'hata', makineKodu: kod, emirNo: e.emirNo, opNo: e.opNo,
      baslik: `iş ${GUN.format(new Date(il.tahminiBitis))} ${saat(il.tahminiBitis)}’te biter, termin ${GUN.format(new Date(`${teslim}T12:00:00Z`))}`,
      hesap: `SmartES tahmini bitiş ${GUN.format(new Date(il.tahminiBitis))} ${saat(il.tahminiBitis)}; emrin teslimi ${teslim}; ${gecikme} gün geç`,
      ne: 'Planlama sıraya bakar: vardiya uzatılır ya da iş bölünür.', zaman: simdiMetni,
    });
  }
  const alarmSayisi = new Map<string, Hucre>();
  for (const a of await s.alarmTekrarlari(db, new Date(simdi.getTime() - 7 * 86_400_000))) {
    const t = alarmTekrarTonu(a.gunler, simdiMetni);
    const onceki = alarmSayisi.get(a.makineKodu);
    const n = a.gunler.length + Number(onceki?.metin ?? 0);
    alarmSayisi.set(a.makineKodu, { metin: String(n), ton: enKotu([onceki?.ton ?? 'tamam', t?.ton ?? 'tamam']) });
    if (t === null) continue;
    bulgu({
      id: `alarm:${a.makineKodu}:${a.alarmKodu}`, tur: 'alarm', ton: t.ton, makineKodu: a.makineKodu, emirNo: null, opNo: null,
      baslik: `“${a.aciklama ?? a.alarmKodu}” 7 günde ${t.sayi} kez`,
      hesap: `Alarm ${a.alarmKodu}: ${a.gunler.map((g) => GUN.format(new Date(g))).join(', ')} = ${t.sayi} kez (eşik 3)`,
      ne: 'Bakıma bildirilir.', zaman: a.son,
    });
  }
  bulgular.sort((a, b) => (a.ton === b.ton ? b.zaman.localeCompare(a.zaman) : a.ton === 'hata' ? -1 : b.ton === 'hata' ? 1 : 0));

  const say = (tur: Bulgu['tur']) => bulgular.filter((b) => b.tur === tur);
  const kutu = (tur: Bulgu['tur'], alt: string | null) => {
    const b = say(tur);
    return { tur, deger: String(b.length), alt: b.length === 0 ? null : alt, ton: b.length === 0 ? 'tamam' as const : enKotu(b.map((x) => x.ton)) };
  };
  const yok = (tur: Bulgu['tur']) => ({ tur, deger: null, alt: null, ton: 'pasif' as const });
  const calisan = makinelerListesi.filter((m) => m.durum === 'calisiyor').length;
  const alarmda = makinelerListesi.filter((m) => m.durum === 'alarm').length;
  const bekleyen = makinelerListesi.filter((m) => m.durum === 'bekliyor').length;
  const toplamNedensiz = [...nedensizDk.values()].reduce((t, n) => t + n, 0);
  // Durumu okunabilen makine yoksa çalışan ve nedensiz duruş sayılamaz: sıfır değil "veri yok".
  const durumBilinen = makinelerListesi.some((m) => m.durum !== 'bilinmiyor');
  const alarmOkundu = alarmSayisi.size > 0 || (await s.gelenIzleri(db)).some((i) => i.kaynak === 'alarm' && i.sonOkuma !== null);
  const kutular: MakineBulgulariCevabi['kutular'] = [
    durumBilinen
      ? { tur: 'durum', deger: `${calisan} / ${makinelerListesi.length}`, alt: `çalışıyor · ${alarmda} alarm, ${bekleyen} bekliyor`, ton: alarmda > 0 ? 'hata' : bekleyen > 0 ? 'uyari' : 'tamam' }
      : { tur: 'durum', deger: null, alt: null, ton: 'pasif' },
    durumBilinen ? kutu('durus', `toplam ${toplamNedensiz} dk nedensiz`) : yok('durus'),
    sayimHucresi.size === 0 ? yok('sayim') : kutu('sayim', `en büyük fark ${sayi(enBuyukFark)} adet`),
    yok('program'), yok('cevrim'),
    bitisHucresi.size === 0 ? yok('bitis') : kutu('bitis', 'termini geçen iş'),
    yok('oee'), yok('oran'), yok('yuk'),
    alarmOkundu ? kutu('alarm', '7 günde 3 ve üzeri') : yok('alarm'),
  ];
  const karne = makinelerListesi.map((m) => ({
    makineKodu: m.makineKodu, makineAdi: m.makineAdi,
    hucreler: {
      durum: { metin: DURUM_ADI[m.durum], ton: DURUM_TONU[m.durum] },
      durus: nedensizDk.has(m.makineKodu) ? { metin: `${nedensizDk.get(m.makineKodu)} dk`, ton: say('durus').some((b) => b.makineKodu === m.makineKodu && b.ton === 'hata') ? 'hata' as const : 'uyari' as const } : BOS_HUCRE,
      sayim: sayimHucresi.get(m.makineKodu) ?? BOS_HUCRE,
      program: BOS_HUCRE, cevrim: BOS_HUCRE,
      bitis: bitisHucresi.get(m.makineKodu) ?? BOS_HUCRE,
      oee: BOS_HUCRE, oran: BOS_HUCRE, yuk: BOS_HUCRE,
      alarm: alarmSayisi.get(m.makineKodu) ?? { metin: '0', ton: 'tamam' as const },
    },
  }));

  // Duruş nedenleri: bugünkü SmartES duruş süreleri, nedeni CORE'daki eşlenmiş adıyla; nedensiz toplam ayrı çubuk.
  const nedenAdlari = new Map<string, string>();
  const nedenler = new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  for (const e of await s.eslemeler(db, 'durus-nedeni')) { const a = nedenler.get(e.tmiId); if (a !== undefined) nedenAdlari.set(e.smartesKod, a); }
  const nedenDk = new Map<string, number>();
  for (const d of duruslar) {
    if (d.nedenKodu === null) continue;
    const bas = Math.max(Date.parse(d.baslangic), gunBasi.getTime());
    const bit = Math.min(d.bitis === null ? simdi.getTime() : Date.parse(d.bitis), simdi.getTime());
    if (bit <= bas) continue;
    const etiket = nedenAdlari.get(d.nedenKodu) ?? d.nedenKodu;
    nedenDk.set(etiket, (nedenDk.get(etiket) ?? 0) + (bit - bas) / 60_000);
  }
  const durusCubuklari = [...[...nedenDk].map(([etiket, dk]) => ({ etiket, deger: Math.round(dk) })), ...(toplamNedensiz > 0 ? [{ etiket: 'Nedeni girilmemiş', deger: toplamNedensiz }] : [])]
    .filter((x) => x.deger > 0).sort((a, b) => b.deger - a.deger);

  // Sayım eğrisi: en büyük farkı olan makine (yoksa sayımı olan ilk makine), gün başından bu saate saat saat.
  const saatBaslari: number[] = [];
  for (let t = gunBasi.getTime(); t <= simdi.getTime(); t += 3_600_000) saatBaslari.push(t);
  const secilen = enBuyukFarkliMakine ?? sayimlar[0]?.makineKodu ?? null;
  let sayimGrafigi: NonNullable<MakineBulgulariCevabi['grafikler']>['sayim'] = null;
  if (secilen !== null && saatBaslari.length > 0) {
    const makine = birikimliSayac(await s.ornekler(db, secilen, gunBasi, simdi), saatBaslari);
    const seriler = [{ ad: 'Makine sayacı', degerler: makine }];
    const coreId = coreKodu.get(secilen);
    if (coreId !== undefined) {
      const sinirlar = [...saatBaslari, simdi.getTime()].map((t) => new Date(t).toISOString());
      let toplam = 0;
      seriler.push({ ad: 'Operatör (CORE)', degerler: (await gunlukAralikAdetleri(db, 'makine', [coreId], sinirlar)).map((g) => {
        const a = g.get(coreId);
        toplam += (a?.saglam ?? 0) + (a?.hurda ?? 0);
        return toplam;
      }) });
    }
    sayimGrafigi = { makineKodu: secilen, etiketler: saatBaslari.map((t) => saat(new Date(t).toISOString())), seriler };
  }
  const bitis = new Date(Math.ceil(simdi.getTime() / 3_600_000) * 3_600_000).toISOString();
  return {
    okumaAcik, sonOkuma: iz?.sonBasarili ?? null, kutular, bulgular, karne,
    grafikler: {
      cizelge: { baslangic: gunBasi.toISOString(), bitis, simdi: simdiMetni, satirlar: [...cizelge].map(([makineKodu, parcalar]) => ({ makineKodu, parcalar: parcalar.map((p) => ({ ...p, not: p.not === null ? '' : (nedenAdlari.get(p.not) ?? p.not) })) })) },
      duruslar: durusCubuklari,
      sayim: sayimGrafigi,
    },
  };
}
/* ---------------- Adet onayı (3173 b, 3193 a; ADR 0013 eki) ---------------- */

// Okunan satırın onaya girmemiş farkı kuyruğa yazılır. Yalnız sayım kaynağı SmartES olan istasyonun, o istasyon SmartES'e geçtikten
// sonra başlamış satırı girer (gecerlilik null: istasyon terminalden sayılıyor, satır yalnız SmartES sayfasında durur). Red adedi fire
// eşlemesi (3174) gelince kuyruğa girer: şimdi yazılırsa o güne dek reddedilmiş sayılıp bir daha gelmezdi.
// Aynı satırı iki okuma aynı anda kuyruğa yazamaz: çağıran önce durum satırını yazar, satır kilidi ikinciyi bekletir ve o, ilkinin farkını görür.
// Sayımı SmartES'ten gelen istasyonlar ve satırın onaya girebileceği en erken başlangıç: istasyonun SmartES'e geçtiği an ile "SmartES:
// sayım aktarımı" anahtarının açık görüldüğü ilk andan geç olanı. Anahtar kapalıyken boştur: hiçbir satır onaya girmez ve onaylanamaz.
// Anahtar kapalıyken başlamış satır açılınca da girmez (geçmiş toptan aktarılmaz).
// 3760: geçerlilik satırın makinesinde çözülür (makine eşlemesi; makine "istasyona uy" ya da eşlenmemişse istasyonun kaynağı). Etkin
// kaynak SmartES değilse null. Değeri, makinenin (ya da istasyonun) SmartES'e geçtiği an ile anahtarın açılışından geç olanıdır.
async function karisikIstasyon(db: Db, istasyonId: number): Promise<boolean> {
  return karisikIstasyonlar(await uretimKaynakSecimleri(db, [istasyonId])).has(istasyonId);
}

// 4531 D3c: SmartES'ten alınan emirde ayrıca senkronun açılış anından (ilk tam okuma) önce başlamış kayıt girmez: o üretim emrin
// tabanıdır (SmartES'teki eski üretilen adet), CORE'a ikinci kez yazılmaz. Açılış yoksa SmartES emri de yoktur.
// 4619: o emirde alt sınır yalnız senkron açılışıdır: taban açılışta donar, açılıştan sonra başlamış kayıt tabanda değildir; sayım aktarımının
// ilk okuma anı sınır olursa açılış ile ilk okuma arasında başlamış kayıt hiç girmez. Adımın aynadaki tabanı başka değerle yazılmışsa
// (beklenmez) bugünkü sınır kalır.
// 4874: aktarımı bir kez başlamış kayıt (iz) anahtar kapatılıp açılınca da içeridedir: yoksa kalan adedi ve bitişi sessizce kaybolurdu.
async function aktarimGecerliligi(
  db: Db, istasyonId: number, makineKodu: string | null, ie: { id: number; uretimEmriId: number } | null, izliMi: (acilis: Date) => Promise<boolean>,
): Promise<Date | null> {
  const aktarim = await aktarimAcilisi(db);
  if (aktarim === null) return null;
  const izli = await izliMi(aktarim);
  const yonetim = ie === null ? null : await adimYonetimi(db, ie.id);
  const smartesEmri = ie !== null && yonetim !== null
    ? { senkron: (await s.aynaOkumaDurumu(db)).acilisAni, tabanAcilista: (await s.tabaniAcilistaAdimlar(db, [ie.id])).has(ie.id), yonetim } : null;
  const makineId = makineKodu === null ? null : koddanTekKayit(await s.eslemeler(db, 'makine'), makineKodu);
  // Makine kodu eşlenmemişse satırın hangi makinede olduğu bilinmez: makineleri farklı kaynaktan üreten istasyonda istasyonun kaynağına
  // düşmek terminalle çift sayım açar; satır aktarılmaz, makine eşlenince sonraki okumada girer.
  const makineBelirsiz = makineKodu !== null && makineId === null && await karisikIstasyon(db, istasyonId);
  return sayimSiniri({ aktarim, izli, smartesEmri, makineBelirsiz, etkin: (await uretimKaynaklari(db, [istasyonId])).etkin(istasyonId, makineId) });
}

// 4874: açılışı ayar değişikliği kendi işleminde yazar (aktarimAcilisiniYaz); okuma turu yalnız okur. Kayıtlı an yoksa (ayar dinleyicisiz
// yazılmış) ayarın son değişme anı geçer: aktarım sessizce durmaz.
export async function aktarimAcilisi(db: Db): Promise<Date | null> {
  if (!(await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI))) return null;
  const kayitli = await s.aktarimAcilisiOku(db);
  if (kayitli !== null) return kayitli;
  const zaman = (await ayarSonlari(db, [SAYIM_AKTARIMI_AYARI]))[0]?.zaman ?? null;
  return zaman === null ? null : new Date(zaman);
}

export async function aktarimAcilisiniYaz(db: Db, olay: { anahtar: string }): Promise<void> {
  if (olay.anahtar === SAYIM_AKTARIMI_AYARI) await s.aktarimAcilisiYaz(db, await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI));
}

// 5099: istasyonun SmartES sayımı bugün CORE'a yazılır mı (aktarım kapalı ya da üretim terminalden sayılıyorsa yazılmaz). Makineleri farklı
// kaynaktan üreten istasyonda karar kaydın makinesiyle verilir; burada yazılabilir sayılır.
export const istasyonSayimiAlinirMi = async (db: Db, ie: { isEmriId: number; uretimEmriId: number; istasyonId: number }): Promise<boolean> =>
  await aktarimAcilisi(db) !== null && (await karisikIstasyon(db, ie.istasyonId)
    || await aktarimGecerliligi(db, ie.istasyonId, null, { id: ie.isEmriId, uretimEmriId: ie.uretimEmriId }, () => Promise.resolve(false)) !== null);

// Açılıştan önce başlamış satırın izi sorulur; sonra başlayan zaten içeridedir.
const satirIzi = (db: Db, k: { smartesId: number; baslangic: Date | null }) => async (acilis: Date): Promise<boolean> =>
  k.baslangic !== null && k.baslangic.getTime() < acilis.getTime() && (await s.aktarimIziOlanlar(db, [k.smartesId])).size > 0;
const kuyrukta = (): Promise<boolean> => Promise.resolve(true);

// 4874: adet, aktarımın kapalı olduğu süreyi de kapsayan bir aralıkta üretilmiş ve o aralıkta aynı adıma terminalden ya da elle adet
// girilmişse iki kez sayılabilir: kararı kişi verir. Terminal işi adımın kendisidir. girisBas: terminal girişi bu andan başlayarak aranır.
async function kapaliAradaSayilan(db: Db, g: { isEmriId: number | null; bas: Date | null; girisBas: Date | null; tur: 'saglam' | 'hurda' }): Promise<number | null> {
  if (g.isEmriId === null || g.bas === null || g.girisBas === null) return null;
  const acilis = await aktarimAcilisi(db);
  return acilis !== null && g.bas.getTime() < acilis.getTime() && await elleSayimVar(db, g.isEmriId, g.tur, g.girisBas) ? g.isEmriId : null;
}

// Satırın istasyonu CORE iş emrinden bulunur (giden kutusundaki tek karşılık); iş emri bulunamıyorsa SmartES iş istasyonu kodunun
// tek eşlemesinden. İstasyon bulunamıyorsa ya da etkin kaynak terminalse null: satır onaya girmez.
export async function sayimGecerliligi(
  db: Db, k: Pick<IsEmriDurumuKaydi, 'smartesId' | 'baslangic' | 'isEmriNo' | 'istasyonKodu' | 'makineKodu'> & { operasyonKodu?: string | null },
): Promise<Date | null> {
  const isEmriId = await s.tekGidenIsEmri(db, k.isEmriNo, k.operasyonKodu ?? null);
  const ie = isEmriId === null ? null : await isEmriOzeti(db, isEmriId);
  const istasyonId = isEmriId !== null
    ? (ie?.istasyonId ?? null)
    : (k.istasyonKodu === null ? null : koddanTekKayit(await s.eslemeler(db, 'istasyon'), k.istasyonKodu));
  return istasyonId === null ? null : aktarimGecerliligi(db, istasyonId, k.makineKodu, ie === null || isEmriId === null ? null : { id: isEmriId, uretimEmriId: ie.uretimEmriId }, satirIzi(db, k));
}

export const sayimIslenisi = async (db: Db): Promise<SayimIslenisi> =>
  (await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI) ? sayimKipi(db) : 'kapali');
export const sayimKipi = async (db: Db): Promise<SayimYazimiKipi> => sayimYazimiKipi(await sistemAyariOku(db, SAYIM_YAZIMI_AYARI));

// 4851 D4: farkın üretilmiş olabileceği aralıkta tezgâhta terminal işi çalıştıysa adet o işte sayılmış olabilir. Azalan adet, daha önce terminal
// işine bırakılmış adedin düzeltmesi olabilir: o karar bilinmeden yazılmaz.
async function cakisanTerminalIsi(db: Db, g: {
  isEmriId: number | null; makineKodu: string | null; bas: Date | null; bit: Date | null; adet: number; kaynak: { smartesId: number | null; redId: number | null }; oncekiKimlik?: number;
}): Promise<number | null> {
  if (g.adet < 0) {
    const birakilan = await s.terminaleBirakilan(db, g.kaynak, g.oncekiKimlik ?? null);
    if (birakilan !== null) return birakilan;
  }
  const makineId = g.makineKodu === null ? null : koddanTekKayit(await s.eslemeler(db, 'makine'), g.makineKodu);
  if (g.isEmriId === null || makineId === null || g.bas === null || g.bit === null) return null;
  return araliktakiTerminalIsi(db, { isEmriId: g.isEmriId, makineId, bas: g.bas, bit: g.bit });
}

// 4850: okuma turu kuyruğa yazmadan önce devralmayla sıraya girer; dönen yönetim, devralma işlenmişse onun yazdığıdır. SmartES'ten gelmeyen
// emrin adımında null.
async function kuyrukKapisi(db: Db, isEmriId: number | null, coz: () => Promise<number | null>): Promise<{ isEmriId: number | null; yonetim: AdimYonetimi | null }> {
  if (isEmriId === null) return { isEmriId, yonetim: null };
  if (await adimAynasiniPaylas(db, isEmriId)) return { isEmriId, yonetim: await adimYonetimi(db, isEmriId) };
  // Kilit beklenirken bağ koparılmış olabilir: satır artık yeni emrin adımındadır.
  const bugunku = await coz();
  return { isEmriId: bugunku, yonetim: bugunku !== null && bugunku !== isEmriId && await adimAynasiniPaylas(db, bugunku) ? await adimYonetimi(db, bugunku) : null };
}

// 4277: doğrudan kipte fark onaysız yazılmak üzere kuyruğa girer (yazımı sayimlariYaz yapar); sayaç sıfırlanması gibi büyük düşüş onaya düşer (Risk k1).
export async function adetOnayinaAl(db: Db, k: IsEmriDurumuKaydi, zaman: Date, gecerlilik: Date | null, kip: SayimYazimiKipi = 'onayla'): Promise<number> {
  if (gecerlilik === null || !onayaGirerMi(k.baslangic, gecerlilik)) return 0;
  const onceki = await s.onayToplamlari(db, k.smartesId);
  const toplam = onceki.find((x) => x.tur === 'saglam')?.toplam ?? 0;
  const farklar = adetOnayFarklari({ saglam: k.saglam, red: null }, onceki);
  const coz = () => s.tekGidenIsEmri(db, k.isEmriNo, k.operasyonKodu);
  const { isEmriId, yonetim } = await kuyrukKapisi(db, farklar.length === 0 ? null : await coz(), coz);
  if (kapanmaNedeni(yonetim) === 'devralma') return 0;
  const oncekiOkuma = k.saglam === null ? null : await s.adetOkumasiYaz(db, k.smartesId, zaman);
  if (onceki.length === 0 && oncekiOkuma === null && k.saglam !== null && k.saglam !== 0 && esitlemedenOnceMi(yonetim, k.baslangic)) {
    await kapaliSayimEkle(db, { kaynak: { smartesId: k.smartesId }, tur: 'saglam', adet: k.saglam, zaman });
    if (isEmriId !== null) await kapananiTelafidenDus(db, isEmriId, 'saglam', k.saglam);
    return 0;
  }
  // SmartES'in adedi çoğu zaman üretimden sonra girilir: fark sıfırken geçen okuma, kapalı arada terminalden girileni sorulmuş saymaz.
  const sonFark = farklar.length === 0 ? null : (await s.sonSaglamFarkAni(db, k.smartesId)) ?? k.baslangic;
  const dogrudan = kip === 'dogrudan';
  const kullanici = farklar.length === 0 ? undefined : kullaniciCoz(k.kullanici, await s.listeSatirlari(db, 'kullanici'));
  const bag = isEmriId === null || farklar.length === 0 ? null : await bagZamani(db, isEmriId);
  for (const f of farklar) {
    const eksi = dogrudan && eksiFarkBekler(k.saglam, f.adet, toplam);
    const pencereBas = oncekiOkuma ?? k.baslangic;
    // Sahibi terminal olan devralınmış emirde SmartES'in adedi yazılmadan kapanır; sorulacak bir şey yoktur.
    const terminalIsEmriId = eksi || kapanmaNedeni(yonetim) !== null ? null : await kapaliAradaSayilan(db, { isEmriId, bas: sonFark, girisBas: sonFark, tur: 'saglam' }) ?? await cakisanTerminalIsi(db, {
      isEmriId, makineKodu: k.makineKodu, bas: pencereBas, bit: dogrudanKayitAni(zaman, k.bitis), adet: f.adet,
      kaynak: { smartesId: k.smartesId, redId: null },
    });
    const bekleme = eksi ? 'eksi-fark' as const : terminalIsEmriId !== null ? 'terminal-isi' as const : bagOncesiMi(bag, pencereBas) ? 'bag-oncesi' as const : null;
    await s.onaySatiriEkle(db, { smartesId: k.smartesId, ...f, zaman, dogrudan, bekleme, kullanici, terminal: { pencereBas, terminalIsEmriId } });
  }
  return farklar.length;
}

// 4676: yazımın kişi kaynakları. Okunurken koda çevrilemeyen kullanıcı (kart öncesi satır, listede henüz olmayan ID) SmartES satırının
// saklanan son halinden yeniden yorumlanır; yazılmış kayıt değişmez.
async function kisiCozucu(db: Db) {
  const liste = await s.listeSatirlari(db, 'kullanici');
  const eslemeler = await s.eslemeler(db, 'kullanici');
  const etkinler = new Set((await kisiSecenekleri(db)).map((k) => k.id));
  const yedek = await sistemAyariOku(db, ESLENMEMIS_KISI_AYARI);
  const hamdan = (ham: Record<string, unknown> | null): CozulenKullanici => {
    const k = ham === null ? null : isEmriDurumuOku(ham as TabloSatiri);
    return k === null ? { kod: null, ad: null } : kullaniciCoz(k.kullanici, liste);
  };
  return {
    hamdan,
    kullanici: (x: { smartesKullanici: string | null; smartesKullaniciAdi: string | null; ham: Record<string, unknown> | null }): CozulenKullanici =>
      (x.smartesKullanici === null ? hamdan(x.ham) : { kod: x.smartesKullanici, ad: x.smartesKullaniciAdi }),
    kisi: (k: CozulenKullanici, pasifEslenen = false) =>
      yazimKisisi(k.kod === null ? null : koddanTekKayit(eslemeler, k.kod), etkinler, yedek, pasifEslenen),
  };
}

// 4676: "Eşlenmemiş SmartES kullanıcısı için kişi" yalnız etkin kişi olabilir; ret ayar yazmasını geri alır (ayar değişti olayı).
export async function eslenmemisKisiDenetle(db: Db, olay: { anahtar: string }): Promise<void> {
  if (olay.anahtar !== ESLENMEMIS_KISI_AYARI) return;
  const kisiId = await sistemAyariOku(db, ESLENMEMIS_KISI_AYARI);
  if (kisiId !== null && !(await kisiSecenekleri(db)).some((k) => k.id === kisiId)) throw dogrulama('Etkin bir kişi seçin.', 'deger');
}

export interface SayimYazimSonucu { yazilan: number; bekleyen: number; hatali: number }

// 4277 (ADR 0013 eki): doğrudan kipte kuyruğa giren fark onaysız, sahibi modülün komutuyla yazılır. SmartES satırı başına farklar sırayla
// yazılır; her satır kendi kayıt noktasında ve kilidinde (Risk k2). Kişi SmartES kullanıcı eşlemesindendir; eşlenmemiş ya da pasif kişiyle
// yazılmaz: ayardaki yedek kişiyle yazılır (4676), o da yoksa bekler (Risk k7). Kapsam onayla aynıdır. Kayıt anı SmartES anıdır, emrin son olayından eskiyse ona yaslanır (k5). CORE
// reddederse satır "hata"da kalır ve sonraki turlarda yeniden denenir; yeniden: bekleme süresine bakılmaz ("Yeniden dene").
export async function sayimlariYaz(db: Db, zaman: Date, secenek: { yeniden?: boolean; kaynaklar?: s.DogrudanKaynaklari } = {}): Promise<SayimYazimSonucu> {
  const sonuc: SayimYazimSonucu = { yazilan: 0, bekleyen: 0, hatali: 0 };
  if (await sayimKipi(db) !== 'dogrudan' || !(await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI))) return sonuc;
  await s.aktarimSirasiAl(db);
  const kisiler = await kisiCozucu(db);
  const makineler = await s.eslemeler(db, 'makine');
  const fireler = new Map((await s.adEslemeleri(db, 'fire')).map((e) => [e.ad, e]));
  const hurdaKodlari = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.kod]));
  const sinir = { zaman, yeniden: secenek.yeniden === true, yeniSinir: DOGRUDAN_SINIRI.yeni, tekrarSinir: DOGRUDAN_SINIRI.tekrar };
  let adaylar = await s.dogrudanAdaylari(db, secenek.kaynaklar === undefined ? sinir : { ...sinir, kaynaklar: secenek.kaynaklar });
  const denenen = new Set<number>();
  while (adaylar.length > 0) {
    const ilerleyen = { smartesIdleri: [] as number[], redIdleri: [] as number[] };
    for (const { id } of adaylar) {
      if (denenen.has(id)) continue;
      denenen.add(id);
      let kaynak: { smartesId: number | null; redId: number | null } = { smartesId: null, redId: null };
      let isEmriId: number | null = null;
      let iz: { kisiKaynagi: s.FireKisiKaynagi | null; kullanici: CozulenKullanici | null } = { kisiKaynagi: null, kullanici: null };
      const r = await kayitNoktasi(db, async (): Promise<'yazildi' | 'bekledi' | 'karar' | 'atlandi' | 'kapandi'> => {
        const satir = await s.dogrudanKilitle(db, id);
        if (satir === null || !satir.dogrudan || (satir.durum !== 'bekliyor' && satir.durum !== 'hata')) return 'atlandi';
        if (satir.bekleme === 'eksi-fark') return 'atlandi';
        kaynak = { smartesId: satir.smartesId, redId: satir.redId };
        isEmriId = satir.isEmriId;
        const kapanma = isEmriId === null ? null : kapanmaNedeni(await adimYonetimi(db, isEmriId));
        if (kapanma !== null) {
          await sayimiKapat(db, id, kapanma, zaman);
          return 'kapandi';
        }
        if (satir.isEmriId !== null && await smartesEmriKapandiMi(db, satir.isEmriId)) throw cakisma(ONAY_ILETILERI.emirKapandi);
        // Terminalin çevrimdışı başlatması, fark okunduktan sonra gelmiş olabilir: yazmadan önce yeniden sorulur.
        const terminalIsEmriId = await cakisanTerminalIsi(db, {
          isEmriId: satir.isEmriId, makineKodu: satir.makineKodu, bas: satir.pencereBas, bit: satir.redId === null ? dogrudanKayitAni(satir.olusma, satir.bitis) : satir.baslangic,
          adet: satir.adet, kaynak, oncekiKimlik: id,
        });
        if (terminalIsEmriId !== null) {
          await s.dogrudanSonucYaz(db, id, zaman, { durum: 'bekliyor', bekleme: 'terminal-isi', terminalIsEmriId });
          return 'karar';
        }
        // Fire satırının kişisi aynı iş emrinin en son okunan durum satırındandır (red kaydında kullanıcı yoktur).
        const durum = satir.redId === null || satir.isEmriNo === null ? null : await s.fireKisiSatiri(db, satir.isEmriNo, satir.makineKodu);
        const kullanici = satir.redId === null ? kisiler.kullanici(satir) : kisiler.hamdan(durum?.ham ?? null);
        iz = { kisiKaynagi: durum === null ? null : { smartesId: durum.smartesId }, kullanici };
        const kisi = kisiler.kisi(kullanici);
        if (kisi === null) {
          await s.dogrudanSonucYaz(db, id, zaman, { durum: 'bekliyor', bekleme: 'kisi-eslenmedi', ...iz });
          return 'bekledi';
        }
        const { kisiId } = kisi;
        const fire = satir.redId === null || satir.fireAdi === null ? undefined : fireler.get(satir.fireAdi);
        if (satir.redId !== null && (fire === undefined || fire.sonuc === null)) {
          await s.dogrudanSonucYaz(db, id, zaman, { durum: 'bekliyor', bekleme: 'fire-eslenmedi', ...iz });
          return 'bekledi';
        }
        const ie = satir.isEmriId === null ? null : await isEmriOzeti(db, satir.isEmriId);
        if (ie === null) throw cakisma(ONAY_ILETILERI.isEmriYok);
        const gecerlilik = ie.istasyonId === null ? null : await aktarimGecerliligi(db, ie.istasyonId, satir.makineKodu, ie, kuyrukta);
        if (gecerlilik === null || !onayaGirerMi(satir.baslangic, gecerlilik)) throw cakisma(ONAY_ILETILERI.kaynakDegisti);
        const makineId = satir.makineKodu === null ? null : koddanTekKayit(makineler, satir.makineKodu);
        const makine = makineId === null ? {} : { makineId };
        // Sağlamda satırın bitişi ya da okunduğu an; firede red kaydının zamanı (LOG_DATETIME).
        const kaynakAni = satir.redId === null ? dogrudanKayitAni(satir.olusma, satir.bitis) : (satir.baslangic ?? satir.olusma);
        const an = yaslanmisAn(kaynakAni, await emrinSonAni(db, ie.uretimEmriId)).toISOString();
        const yer = { onayKimligi: id, isEmriId: ie.id, an };
        let tur: s.OnayTuru = satir.tur;
        let isaret = false;
        // 4676 (Risk k1): beklemiş satır yazılırken aynı işin adedi elle ya da terminalden de girilmiş olabilir; yazılır, işaretlenir.
        const elleGiris = beklemisSayimMi(satir.olusma, zaman) && (satir.tur === 'saglam' || fire?.sonuc === 'hurda')
          && await elleSayimVar(db, ie.id, satir.tur === 'saglam' ? 'saglam' : 'hurda', satir.baslangic ?? kaynakAni);
        if (fire === undefined) {
          isaret = (await sayimiTelafiyleYaz(db, kisiId, ie.uretimEmriId, { tur: 'saglam', adet: satir.adet, ...makine }, yer)).isaret;
        } else {
          tur = hurdaOnayTuru(fire.sonuc);
          const telafiden = satir.adet < 0 && tur === 'hurda' && await eksiHurdayiTelafidenDus(db, ie.id, satir.adet, id);
          if (satir.adet < 0 && tur !== 'sayim-duzeltme' && !telafiden) throw cakisma(ONAY_ILETILERI.eksiFire);
          if (tur === 'sayim-duzeltme') {
            isaret = (await sayimiTelafiyleYaz(db, kisiId, ie.uretimEmriId, { tur: 'saglam', adet: -satir.adet, ...makine }, yer)).isaret;
          } else if (tur === 'hurda' && !telafiden) {
            isaret = (await sayimiTelafiyleYaz(db, kisiId, ie.uretimEmriId, { tur: 'hurda', adet: satir.adet, hurdaNedeniId: fire.nedenId, ...makine }, yer)).isaret;
          } else if (tur !== 'hurda') {
            const kod = hurdaKodlari.get(fire.nedenId);
            if (kod === undefined) throw cakisma(ONAY_ILETILERI.fireEslenmemis);
            // Hatalı parça kaydı anı komutun anıdır (kalite kararı bekleyen kayıt; sayım sırasına girmez).
            await smartesHataliKaydi(db, kisiId, ie.uretimEmriId, {
              isEmriId: ie.id, hurdaNedeniKodu: kod, adet: satir.adet, aciklama: kisi.yedek ? smartesYedekKisiNotu(kullanici.ad) : null,
            }, id);
          }
        }
        await s.dogrudanSonucYaz(db, id, zaman, { durum: 'yazildi', ...kisi, elleGiris: elleGiris || isaret, kaynakAni, tur, ...iz });
        return 'yazildi';
      });
      // Denetimle emir kilidi arasında terminal çalışmayı sahiplenmiş olabilir: ret "hata" değil, başka kanalın saydığı adettir.
      const kapanma = r.tamam || isEmriId === null ? null : kapanmaNedeni(await adimYonetimi(db, isEmriId));
      if (kapanma !== null) {
        await sayimiKapat(db, id, kapanma, zaman);
      } else if (!r.tamam) {
        await s.dogrudanSonucYaz(db, id, zaman, { durum: 'hata', hata: kirp(r.hata.message || ONAY_ILETILERI.sayimYazilmadi), ...iz });
        sonuc.hatali++;
      } else if (r.deger === 'yazildi' || r.deger === 'karar' || r.deger === 'kapandi') {
        if (r.deger === 'yazildi') sonuc.yazilan++;
        else if (r.deger === 'karar') sonuc.bekleyen++;
        if (kaynak.smartesId !== null) ilerleyen.smartesIdleri.push(kaynak.smartesId);
        if (kaynak.redId !== null) ilerleyen.redIdleri.push(kaynak.redId);
      } else if (r.deger === 'bekledi') {
        sonuc.bekleyen++;
      }
    }
    // Yazılan ya da karara bırakılan farkın arkasındaki fark aynı turda sıraya girer.
    const devam = ilerleyen.smartesIdleri.length + ilerleyen.redIdleri.length > 0;
    adaylar = devam ? await s.dogrudanAdaylari(db, { ...sinir, kaynaklar: ilerleyen }) : [];
  }
  return sonuc;
}

// 4277 D4: Üretim akışı yazılamayan sayımın nedenini türüyle gösterir; tür kayıttaki CORE iletisinden tanınır, tanınmayan "diger".
const YAZILAMAMA_ILETILERI = {
  'adim-calismiyor': [ADIM_ACIK_DEGIL, MAKINE_ADIMDA_ACIK_DEGIL], 'emir-kapali': [KAPANIS_KILITLI, ONAY_ILETILERI.emirKapandi], 'is-emri-yok': [ONAY_ILETILERI.isEmriYok],
  'kaynak-degisti': [ONAY_ILETILERI.kaynakDegisti], 'eksi-fire': [ONAY_ILETILERI.eksiFire],
} as const;
export const sayimYazilamamaNedeni = (bekleme: string | null, hata: string | null): SayimYazilamamaTuru =>
  sayimYazilamamaTuru(bekleme, hata, YAZILAMAMA_ILETILERI);

export async function adetOnaylari(db: Db, q: Sayfa & { gorunum: s.OnayGorunumu; emir?: number | undefined }, simdi = new Date()): Promise<AdetOnaylariCevabi> {
  const kip = await sayimKipi(db);
  const adimlar = q.emir === undefined ? null : (await emirAdimlari(db, [q.emir])).map((a) => a.isEmriId);
  const sinir = new Date(simdi.getTime() - CAKISAN_GORUNUR_MS);
  const cevap = await sayfaliListe(q, {
    say: () => s.onaySay(db, q.gorunum, kip, sinir, adimlar), satirlar: (d) => s.onaySatirlari(db, q.gorunum, kip, sinir, d, adimlar),
  });
  const isEmirleri = await isEmriOzetleri(db, cevap.satirlar.flatMap((x) => [x.isEmriId, x.terminalIsEmriId].filter((n) => n !== null)));
  const adlar = await kisiAdlari(db, cevap.satirlar.flatMap((x) => (x.kararVerenKisiId === null ? [] : [x.kararVerenKisiId])));
  return {
    ...cevap,
    kip,
    sayimIslenisi: SAYIM_ISLENIS_METNI[await sayimIslenisi(db)],
    satirlar: cevap.satirlar.map(({ isEmriId, terminalIsEmriId, kararVerenKisiId, ...x }) => {
      const ie = isEmriId === null ? undefined : isEmirleri.get(isEmriId);
      const terminal = terminalIsEmriId === null ? undefined : isEmirleri.get(terminalIsEmriId);
      return {
        ...x,
        emirId: ie?.uretimEmriId ?? null, emirNo: ie?.emirNo ?? null, opNo: ie?.opNo ?? null,
        terminalIsi: terminal === undefined ? null : { emirNo: terminal.emirNo, opNo: terminal.opNo },
        kararVeren: kararVerenKisiId === null ? null : (adlar.get(kararVerenKisiId) ?? null),
      };
    }),
  };
}

// Her satır kendi kayıt noktasında işlenir: biri reddedilirse (adım çalışmıyor, emir kapalı) ötekiler yine yazılır, reddedilen nedeniyle döner
// ve onay bekler. Sayım üretim-emirleri komutundan geçer; makine SmartES makine eşlemesinden verilir, eşlenmemişse komut seçer. Kişi onaylayandır.
// 3760: hurda satırının türü onay anındaki fire eşlemesindendir: hurda (hurda kaydı), sayım düzeltmesi ("Fazla M30": sağlamdan düşer) ya da
// hatalı parça ("Rework": kalite kararı bekler). Fire adı eşlenmemişse onaylanmaz. Ekran gördüğü türü gönderir; tutmazsa çakışma.
export async function adetOnayla(
  db: Db, kisiId: number, idler: readonly number[], beklenen: Readonly<Record<string, s.OnayTuru>> = {},
): Promise<AdetKarariCevabi> {
  await s.aktarimSirasiAl(db);
  const makineler = new Map((await s.eslemeler(db, 'makine')).map((e) => [e.smartesKod, e.tmiId]));
  const fireler = new Map((await s.adEslemeleri(db, 'fire')).map((e) => [e.ad, e]));
  const hurdaKodlari = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.kod]));
  const simdi = new Date();
  const zaman = simdi.toISOString();
  let islenen = 0;
  const hatalar: AdetKarariCevabi['hatalar'] = [];
  for (const id of new Set(idler)) {
    const r = await kayitNoktasi(db, async () => {
      const satir = await s.onaySatiriKilitle(db, id);
      if (satir === null || (satir.durum !== 'bekliyor' && satir.durum !== 'hata')) throw cakisma(ONAY_ILETILERI.karardaDegil);
      if (satir.tur === 'red') throw cakisma(ONAY_ILETILERI.redIslenmez);
      const ie = satir.isEmriId === null ? null : await isEmriOzeti(db, satir.isEmriId);
      if (ie === null) throw cakisma(ONAY_ILETILERI.isEmriYok);
      if (await smartesEmriKapandiMi(db, ie.id)) throw cakisma(ONAY_ILETILERI.emirKapandi);
      const kapanma = kapanmaNedeni(await adimYonetimi(db, ie.id));
      if (kapanma !== null) {
        await sayimiKapat(db, id, kapanma, simdi);
        return ONAY_ILETILERI.baskaKanal;
      }
      // Satır beklerken makine terminale alınmış (ya da aktarım kapatılmış) olabilir: o üretimi terminal sayar, onay ikinci kez yazardı.
      const gecerlilik = ie.istasyonId === null ? null : await aktarimGecerliligi(db, ie.istasyonId, satir.makineKodu, ie, kuyrukta);
      if (gecerlilik === null || !onayaGirerMi(satir.baslangic, gecerlilik)) throw cakisma(ONAY_ILETILERI.kaynakDegisti);
      const makineId = satir.makineKodu === null ? undefined : makineler.get(satir.makineKodu);
      const makine = makineId === undefined ? {} : { makineId };
      const kaynak = { onayKimligi: id, isEmriId: ie.id };
      let tur: s.OnayTuru = satir.tur;
      if (satir.redId === null) {
        await sayimiTelafiyleYaz(db, kisiId, ie.uretimEmriId, { tur: 'saglam', adet: satir.adet, ...makine }, kaynak);
      } else {
        const fire = satir.fireAdi === null ? undefined : fireler.get(satir.fireAdi);
        if (fire === undefined || fire.sonuc === null) throw cakisma(ONAY_ILETILERI.fireEslenmemis);
        tur = hurdaOnayTuru(fire.sonuc);
        // Onaylayanın gördüğü tür yazılacak türdür; arada fire eşlemesi değiştiyse onay yazılmaz.
        const gorulen = beklenen[String(id)];
        if (gorulen !== undefined && gorulen !== tur) throw cakisma(ONAY_ILETILERI.fireTuruDegisti);
        const telafiden = satir.adet < 0 && tur === 'hurda' && await eksiHurdayiTelafidenDus(db, ie.id, satir.adet, id);
        if (satir.adet < 0 && tur !== 'sayim-duzeltme' && !telafiden) throw cakisma(ONAY_ILETILERI.eksiFire);
        if (tur === 'sayim-duzeltme') {
          await sayimiTelafiyleYaz(db, kisiId, ie.uretimEmriId, { tur: 'saglam', adet: -satir.adet, ...makine }, kaynak);
        } else if (tur === 'hurda' && !telafiden) {
          await sayimiTelafiyleYaz(db, kisiId, ie.uretimEmriId, { tur: 'hurda', adet: satir.adet, hurdaNedeniId: fire.nedenId, ...makine }, kaynak);
        } else if (tur !== 'hurda') {
          const kod = hurdaKodlari.get(fire.nedenId);
          if (kod === undefined) throw cakisma(ONAY_ILETILERI.fireEslenmemis);
          await smartesHataliKaydi(db, kisiId, ie.uretimEmriId, { isEmriId: ie.id, hurdaNedeniKodu: kod, adet: satir.adet, aciklama: null }, id);
        }
      }
      await s.onayKarariYaz(db, id, { durum: 'onaylandi', kisiId, zaman, redNedeni: null, tur });
      return null;
    });
    if (r.tamam && r.deger === null) islenen++;
    else hatalar.push({ id, ileti: r.tamam ? r.deger! : r.hata.message });
  }
  return { islenen, hatalar };
}

// SmartES red kaydının (WsWorkordersRejectStatusList) onaya girmemiş farkı kuyruğa yazılır; koşullar sağlam sayımla ve hareketle aynıdır
// (CORE'un gönderdiği emir, etkin kaynak SmartES, satır geçişten sonra). Tür okunduğu andaki fire eşlemesinden; eşlenmemiş ad "hurda" girer,
// onayı eşleme ister. Adet gelmeyen satır kuyruğa girmez.
// 4277: doğrudan kipte fark onaysız yazılmak üzere girer (yazımı sayimlariYaz yapar, tür o anki eşlemeden); eşlenmemiş fire eşleme bekler,
// sayaç sıfırlanması gibi büyük düşüş onaya düşer (Risk k1).
export async function hurdaOnayinaAl(db: Db, k: RedKaydi, zaman: Date, kip: SayimYazimiKipi = 'onayla'): Promise<number> {
  if (k.adet === null) return 0;
  const onceki = await s.redOnayToplami(db, k.smartesId);
  // 4874: hurda, ait olduğu çalışma satırının kararını izler: adedi dışarıda kalan satırın "Fazla M30"u hiç yazılmamış adedi düşerdi.
  const is = k.isEmriNo === null || k.zaman === null ? null : await s.andakiIsSatiri(db, k.isEmriNo, k.makineKodu, k.zaman);
  const kapsamCoz = () => hareketKapsami(db, { isEmriNo: k.isEmriNo, makineKodu: k.makineKodu, baslangic: is?.baslangic ?? k.zaman },
    onceki.satir > 0 ? kuyrukta : is === null ? undefined : satirIzi(db, is));
  const kapsam = await kapsamCoz();
  if (kapsam === null) return 0;
  const fark = k.adet - onceki.toplam;
  if (fark === 0) return 0;
  const { isEmriId, yonetim } = await kuyrukKapisi(db, kapsam.isEmriId, async () => (await kapsamCoz())?.isEmriId ?? null);
  if (isEmriId === null) return 0;
  if (kapanmaNedeni(yonetim) === 'devralma') return 0;
  const fireAdi = k.neden ?? k.nedenKodu;
  const sonuc = fireAdi === null ? null : (new Map((await s.adEslemeleri(db, 'fire')).map((e) => [e.ad, e.sonuc])).get(fireAdi) ?? null);
  if (onceki.satir === 0 && esitlemedenOnceMi(yonetim, k.zaman)) {
    await kapaliSayimEkle(db, { kaynak: { redId: k.smartesId }, tur: 'hurda', adet: k.adet, zaman });
    if (sonuc === 'hurda') await kapananiTelafidenDus(db, isEmriId, 'hurda', k.adet);
    return 0;
  }
  const dogrudan = kip === 'dogrudan';
  const eksi = dogrudan && eksiFarkBekler(k.adet, fark, onceki.toplam);
  const terminalIsEmriId = eksi || kapanmaNedeni(yonetim) !== null ? null : await kapaliAradaSayilan(db, { isEmriId, bas: k.zaman, girisBas: is?.baslangic ?? k.zaman, tur: 'hurda' }) ?? await cakisanTerminalIsi(db, {
    isEmriId, makineKodu: k.makineKodu, bas: k.zaman, bit: k.zaman, adet: fark, kaynak: { smartesId: null, redId: k.smartesId },
  });
  const bekleme = eksi ? 'eksi-fark' as const : terminalIsEmriId !== null ? 'terminal-isi' as const
    : bagOncesiMi(await bagZamani(db, isEmriId), k.zaman) ? 'bag-oncesi' as const : dogrudan && sonuc === null ? 'fire-eslenmedi' as const : null;
  await s.redOnaySatiriEkle(db, {
    redId: k.smartesId, tur: hurdaOnayTuru(sonuc), adet: fark, duzeltme: onceki.satir > 0, zaman, dogrudan, bekleme, terminal: { pencereBas: k.zaman, terminalIsEmriId },
  });
  return 1;
}

// Red CORE'a yazmaz ve SmartES'e dokunmaz (ADR 0013 karar 6); reddedilen adet aynı satırdan yeniden gelmez.
export async function adetReddet(db: Db, kisiId: number, idler: readonly number[], neden: string): Promise<AdetKarariCevabi> {
  await s.aktarimSirasiAl(db);
  const zaman = new Date().toISOString();
  let islenen = 0;
  const hatalar: AdetKarariCevabi['hatalar'] = [];
  for (const id of new Set(idler)) {
    if (await s.onayKarariYaz(db, id, { durum: 'reddedildi', kisiId, zaman, redNedeni: neden })) islenen++;
    else hatalar.push({ id, ileti: ONAY_ILETILERI.karardaDegil });
  }
  return { islenen, hatalar };
}

// Tezgah bağlantısı denemesi (3373): makine başına son okunan değerler, yalnız okuma.
export const smartesMakineDegerleri = (db: Db): Promise<s.MakineDegeri[]> => s.makineDegerleri(db);
// Ana sayfanın makine kartları: SmartES'in şu an çalışıyor okuduğu makineler (onaylı kod eşlemesiyle); 5 dakikadan eski okuma sayılmaz.
export async function smartesCalisanMakineler(db: Db, simdi: Date): Promise<number[]> {
  const calisan = (await s.makineDegerleri(db)).filter((m) => m.durum === 'calisiyor' && simdi.getTime() - Date.parse(m.okundu) <= ACIK_IS_ESKI_MS);
  if (calisan.length === 0) return [];
  const eslemeler = await s.eslemeler(db, 'makine');
  return calisan.flatMap((m) => koddanTekKayit(eslemeler, m.makineKodu) ?? []);
}
// Sayaç karşılaştırması (4128): makinenin pencere içindeki örnekleri (zaman, sayaç); yalnız okur.
export const smartesSayacOrnekleri = (db: Db, makineKodu: string, bas: Date, son: Date): Promise<s.OrnekSatiri[]> => s.ornekler(db, makineKodu, bas, son);

/* ---------------- Hareket aktarımı (3760) ---------------- */

export const ESLENMEMIS_DURUS = { kod: 'SMARTES-ESLM', ad: 'Eşlenmemiş (SmartES)' } as const;

interface HareketKapsami { isEmriId: number; uretimEmriId: number; makineId: number | null }

// Satır yalnız şu koşullarda aktarılır: iş emri CORE'un gönderdiği (giden kutusunda tek karşılık; eski programın emri atlanır), anahtar açık,
// satırın makinesinin (eşlenmemişse istasyonun) etkin kaynağı SmartES ve satır o kaynağa geçişten ve anahtarın açılışından sonra başlamış.
// Makine terminale alınınca sonraki okumalar hareket üretmez; önce yazılmış hareketler yeniden işlenmez (iz).
async function hareketKapsami(
  db: Db, k: Pick<IsEmriDurumuKaydi, 'isEmriNo' | 'makineKodu' | 'baslangic'> & { operasyonKodu?: string | null },
  izliMi: (acilis: Date) => Promise<boolean> = () => Promise.resolve(false),
): Promise<HareketKapsami | null> {
  const isEmriId = await s.tekGidenIsEmri(db, k.isEmriNo, k.operasyonKodu ?? null);
  if (isEmriId === null) return null;
  const ie = await isEmriOzeti(db, isEmriId);
  if (ie === null || ie.istasyonId === null) return null;
  const gecerlilik = await aktarimGecerliligi(db, ie.istasyonId, k.makineKodu, ie, izliMi);
  if (gecerlilik === null || !onayaGirerMi(k.baslangic, gecerlilik)) return null;
  const makineId = k.makineKodu === null ? null : koddanTekKayit(await s.eslemeler(db, 'makine'), k.makineKodu);
  return { isEmriId, uretimEmriId: ie.uretimEmriId, makineId };
}

const smartestenMi: KapsamSorusu = async (db, k) => await hareketKapsami(db, k, satirIzi(db, k)) !== null;

// 4623 B (Risk k4): adımın SmartES'te açık ama CORE'a yazılmamış işinin makineleri (eşlenmemiş makine null). Hareket yazacak satırlarla
// aynı kapsam (etkin kaynak, geçerlilik) kullanılır; 5 dakikadan eski bilgi sayılmaz. uretim-emirleri terminal başlatmasında Uyarır.
// Yalnız okur: çağıran emri kilitlemiştir, burada aktarım sırasını beklerse emri bekleyen sayım yazımıyla kilitlenirdi.
export async function acikIsMakineleri(db: Db, isEmriId: number, an: string): Promise<(number | null)[]> {
  const zaman = new Date(an);
  const sonuc: (number | null)[] = [];
  for (const k of await s.yazilmamisAcikSatirlar(db, new Date(zaman.getTime() - ACIK_IS_ESKI_MS))) {
    const kapsam = await hareketKapsami(db, k, satirIzi(db, k));
    if (kapsam?.isEmriId === isEmriId) sonuc.push(kapsam.makineId);
  }
  return sonuc;
}

// 4623 B3: terminal şeridi için adımın SmartES'te açık çalışması (en yeni başlayan): başlangıç, makine ve SmartES kullanıcısı; kişi eşlemesi
// bekliyorsa işaretli; son okuma 5 dakikadan eskiyse eski. Hareket yazacak satırlarla aynı kapsam. 12 saatten eski okunan satır sayılmaz.
export interface AdimSmartesCalismasi { an: string | null; makineKodu: string | null; kullanici: string | null; kisiBekliyor: boolean; eski: boolean }
export const ACIK_IS_GORUNUR_MS = 12 * 3_600_000;
export async function adimSmartesCalismalari(db: Db, isEmriIdleri: readonly number[], simdi: Date): Promise<Map<number, AdimSmartesCalismasi>> {
  const sonuc = new Map<number, AdimSmartesCalismasi & { bas: number }>();
  if (isEmriIdleri.length === 0) return new Map();
  const istenen = new Set(isEmriIdleri);
  const kullanicilar = await s.listeSatirlari(db, 'kullanici');
  for (const r of await s.acikSatirlar(db, new Date(simdi.getTime() - ACIK_IS_GORUNUR_MS))) {
    const k = isEmriDurumuOku(r.ham);
    if (k === null || !acikIsMi(k)) continue;
    const kapsam = await hareketKapsami(db, k, satirIzi(db, k));
    if (kapsam === null || !istenen.has(kapsam.isEmriId)) continue;
    const bas = k.baslangic?.getTime() ?? -Infinity;
    if ((sonuc.get(kapsam.isEmriId)?.bas ?? -Infinity) > bas) continue;
    sonuc.set(kapsam.isEmriId, {
      bas, an: k.baslangic?.toISOString() ?? null, makineKodu: k.makineKodu, kullanici: kullaniciCoz(k.kullanici, kullanicilar).ad, kisiBekliyor: r.kisiBekliyor,
      eski: simdi.getTime() - r.sonOkuma.getTime() > ACIK_IS_ESKI_MS,
    });
  }
  return new Map([...sonuc].map(([id, { bas: _bas, ...c }]) => [id, c]));
}

export interface BaskaSmartesIsi { isEmriNo: string; emirNo: string | null; opNo: number | null }
// 4851 D6: tezgâhta terminalin başlattığı iş çalışırken SmartES'in aynı tezgâhta gösterdiği başka iş; yoksa null.
export async function terminaldekindenBaskaIs(db: Db, makineId: number, simdi: Date): Promise<BaskaSmartesIsi | null> {
  const tezgahta = (await makinelerdekiIsler(db, [makineId])).get(makineId);
  if (tezgahta === undefined || await adimCalismaSahibi(db, tezgahta.isEmriId) === 'smartes') return null;
  const kodlar = (await s.eslemeler(db, 'makine')).filter((e) => e.tmiId === makineId).map((e) => e.smartesKod);
  const is = kodlar.length !== 1 ? null : await s.tezgahinSmartesIsi(db, kodlar[0]!, new Date(simdi.getTime() - ACIK_IS_ESKI_MS));
  if (is === null || is.isEmriId === tezgahta.isEmriId) return null;
  const core = is.isEmriId === null ? null : await isEmriOzeti(db, is.isEmriId);
  return { isEmriNo: is.isEmriNo, emirNo: core?.emirNo ?? null, opNo: core?.opNo ?? null };
}

// 4623 B4b: makinede SmartES'te çalışan ama CORE'da emri olmayan iş (tezgâh şeridi "CORE'da emri yok"). Makine SmartES kodundan onaylı
// eşlemeyle bulunur; okuma 5 dakikadan eskiyse sorulmaz (bilgi güncel değil). En yeni başlayan.
export async function makineninEmirsizIsi(db: Db, makineId: number, simdi: Date): Promise<{ isEmriNo: string; baslangic: string | null } | null> {
  const satirlar = await s.emirsizAcikSatirlar(db, new Date(simdi.getTime() - ACIK_IS_ESKI_MS));
  if (satirlar.length === 0) return null;
  const eslemeler = await s.eslemeler(db, 'makine');
  const r = satirlar.find((x) => x.makineKodu !== null && koddanTekKayit(eslemeler, x.makineKodu) === makineId);
  return r === undefined ? null : { isEmriNo: r.isEmriNo, baslangic: r.baslangic?.toISOString() ?? null };
}

// Okunan satırın yeni hareketleri ize düşer (satır kilidi altında: çağıran önce durum satırını yazar). Yazımı hareketleriYaz yapar.
export async function hareketleriAl(db: Db, k: IsEmriDurumuKaydi, zaman: Date, secenek: { gecmis?: boolean; acik?: boolean } = {}): Promise<number> {
  const kapsam = await hareketKapsami(db, k, satirIzi(db, k));
  if (kapsam === null) return 0;
  // 4619: geçmiş okumanın başla/bitir hareketi CORE'da bitmiş adımı geri çekmez; 4623 B: dakikalık açık iş okuması da (Risk k3).
  if ((secenek.gecmis === true || secenek.acik === true) && (await isEmriOzeti(db, kapsam.isEmriId))?.durum === 'tamam') return 0;
  const iz = await s.hareketIzi(db, k.smartesId);
  // Eşlemeden önce bitmiş çalışma CORE adımını başlatıp bitirmez.
  if (iz.length === 0 && k.bitis !== null && bagOncesiMi(await bagZamani(db, kapsam.isEmriId), k.bitis)) return 0;
  if (iz.length === 0 && await s.dahaYeniSatirVar(db, k)) return 0;
  const yeni = yeniHareketler(iz, k, zaman);
  if (yeni.length > 0) {
    if (kapanmaNedeni((await kuyrukKapisi(db, kapsam.isEmriId, async () => (await hareketKapsami(db, k, satirIzi(db, k)))?.isEmriId ?? null)).yonetim) === 'devralma') return 0;
    const kullanici = kullaniciCoz(k.kullanici, await s.listeSatirlari(db, 'kullanici'));
    await s.hareketleriEkle(db, k.smartesId, (iz.at(-1)?.sira ?? 0) + 1, yeni, { aktivite: k.aktivite, kullanici, zaman });
  }
  return yeni.length;
}

async function eslenmemisDurusNedeni(db: Db, kisiId: number): Promise<number> {
  const varolan = (await durusNedenleriniListele(db, { yalnizAktif: false })).find((n) => n.kod === ESLENMEMIS_DURUS.kod);
  if (varolan) return varolan.id;
  const [id] = await durusNedenleriEkle(db, kisiId, [{ ...ESLENMEMIS_DURUS, kategori: 'plansiz', aktif: false }]);
  if (id === undefined) throw new Error('Eşlenmemiş SmartES duruş nedeni açılamadı.');
  return id;
}

async function ikiYerdeMi(db: Db, h: { isEmriNo: string | null; operasyonKodu: string | null }): Promise<boolean> {
  const isEmriId = await s.tekGidenIsEmri(db, h.isEmriNo, h.operasyonKodu);
  return isEmriId !== null && (await adimCalismaSahibi(db, isEmriId)) === 'terminal';
}

// 4915: SmartES'te her satır ayrı başlar ve biter; satırın bitişi CORE'da adımı bitirir. Aynı adımda yeni satır açılınca adım yeniden açılır
// (4695'in iziyle). SmartES'in bitirmediği adım, 12 saatten eski ya da ardından yenisi açılmış satır adımı açmaz. 'acik': adımı bu satırın
// hazırlığı açmış, başlatma onu sürdürür. Hepsi hareketin ara noktasındadır: başlatma reddedilirse açılış da geri döner.
async function adimiYenidenAc(
  db: Db, kisiId: number, h: s.BekleyenHareket, kapsam: { uretimEmriId: number; isEmriId: number }, zaman: Date,
): Promise<'gerekmez' | 'acik' | 'acildi'> {
  const oku = async (): Promise<string | undefined> => (await isEmriOzeti(db, kapsam.isEmriId))?.durum;
  if ((await oku()) === 'bekliyor') return 'gerekmez';
  await toplamEmirleriniKilitle(db, [kapsam.isEmriId]);
  const durum = await oku();
  if (durum === 'calisiyor' && h.tur === 'baslat' && await s.hazirligiAdimiActiMi(db, h.smartesId)) return 'acik';
  if (durum !== 'tamam') return 'gerekmez';
  if (!(await s.smartesinBitirdikleri(db, [kapsam.isEmriId])).has(kapsam.isEmriId)) throw cakisma(HAREKET_ILETILERI.kisiBitirdi);
  const k = isEmriDurumuOku(h.ham as Record<string, string>);
  if (k === null || eskiSatirMi(k, h.sonOkuma, zaman) || (acikIsMi(k) && await s.dahaYeniSatirVar(db, k))) throw cakisma(HAREKET_ILETILERI.eskiSatir);
  const r = await smartesHareketi(db, kisiId, kapsam.uretimEmriId, kapsam.isEmriId, { tur: 'yeniden-ac', an: h.an.toISOString() }, h.smartesId);
  const metin = yenidenAcilmaMetni(r.emirBitmisti === true, r.acikTelafi ?? null, r.ayirma);
  if (metin !== null) {
    const ie = (await isEmriOzeti(db, kapsam.isEmriId))!;
    await bildirimGonder(db, {
      tur: ADIM_YENIDEN_ACILDI_TURU, kayitNo: ie.emirNo, kaynakKimlik: `${String(kapsam.isEmriId)}:${String(h.smartesId)}`, yol: `/uretim-emirleri/${String(ie.uretimEmriId)}`,
      baslik: `SmartES biten işi yeniden açtı: ${ie.emirNo}`, metin: `OP ${String(ie.opNo)}: ${metin}`,
    });
  }
  return 'acildi';
}

// Bekleyen hareketler satır satır, sırayla yazılır. Kişi eşlenmemişse ayardaki yedek kişiyle yazılır (4676); o da
// yoksa satır "kişi eşlemesi bekliyor"da durur (kişisiz yazım yok: hareket
// tablolarında kişi zorunlu); eşleme gelince aynı anla yazılır. CORE reddederse hareket "hata"da kalır, satırın sonraki hareketleri bekler.
// 4851 D7: "hata"daki hareket emrinde bir şey değiştiyse (bitiş, sayım, kalite kararı) kendiliğinden bir kez daha denenir; değişmediyse
// denenmez. 5043: SmartES'in saati ileride olduğu için reddedilen hareket, anı gelince denenir ve kendi anıyla yazılır; okuma anına çekilseydi
// işin süresi saat farkı kadar kayardı. yeniden: değişmese de denenir (izlemedeki düğme). baslayan: adımı bu çağrıda çalışmaya başlayan satırlar buraya yazılır.
export async function hareketleriYaz(db: Db, zaman: Date, secenek: { smartesId?: number; yeniden?: boolean; baslayan?: Set<number> } = {}): Promise<{ yazilan: number; bekleyen: number; hatali: number }> {
  await s.aktarimSirasiAl(db);
  const kisiler = await kisiCozucu(db);
  const durusAdlari = new Map((await s.adEslemeleri(db, 'durus')).map((e) => [e.ad, e.nedenId]));
  const sonuc = { yazilan: 0, bekleyen: 0, hatali: 0 };
  let siradakiler = bitisiOnce(await s.siradakiHareketler(db, secenek.smartesId));
  const denenen = new Set<string>();
  let kapanmaSonra: ReturnType<typeof hareketKapanmasi> = null;
  while (siradakiler.length > 0) {
    const sonraki: number[] = [];
    // İz denemeden önce okunur: bu turda sonradan değişen emir sonraki turda yeniden denenir.
    const izler = await emirUretimIzleri(db, siradakiler.flatMap((h) => (h.adimId === null ? [] : [h.adimId])));
    for (const h of siradakiler) {
      const anahtar = `${String(h.smartesId)}:${String(h.sira)}`;
      const adim = h.adimId;
      const iz = (adim === null ? undefined : izler.get(adim)) ?? '-';
      const aniGeldi = h.hata === KAYIT_ANI_ILERI && h.an.getTime() <= zaman.getTime();
      // 4943: değişiklik emri kararını bekleyen hareket her turda yeniden denenir; karar verilince sırasıyla kendiliğinden yazılır. Verilmiş
      // hurda ya da yeniden oluştur kararı geri alınmaz: ileti bir kez yazılır.
      if (denenen.has(anahtar) || (h.durum === 'hata' && !secenek.yeniden && h.denemeIzi === iz && !aniGeldi && (h.hata === null || !durduranKararIletisiMi(h.hata) || kesinKararIletisiMi(h.hata)))) continue;
      denenen.add(anahtar);
      // 4677: kapanmış SmartES emrinin hareketi yazılmaz (hareket adet ve stok taşımaz).
      if (adim !== null && await smartesEmriKapandiMi(db, adim)) {
        await s.hareketleriKapat(db, h.smartesId, HAREKET_ILETILERI.emirKapandi);
        await s.denemeIziYaz(db, h.smartesId, h.sira, iz);
        sonuc.hatali++;
        continue;
      }
      // 4850: CORE'a devralınan emirde yazılmayacak hareket kapanır; satırın sonrakileri sıraya girer.
      const kapanma = adim === null ? null : hareketKapanmasi(await adimYonetimi(db, adim), h.tur);
      if (kapanma !== null) {
        await hareketiKapat(db, h.smartesId, h.sira, kapanma);
        sonraki.push(h.smartesId);
        continue;
      }
      // 4277 (Risk k3): adım kapanırsa yazılmamış sayım bir daha yazılamazdı; "bitir" sayım yazılınca ya da reddedilince gider.
      if (h.tur === 'bitir' && await s.yazilmamisDogrudanVar(db, h.smartesId)) {
        sonuc.bekleyen++;
        continue;
      }
      const kullanici = kisiler.kullanici(h);
      const kisi = kisiler.kisi(kullanici, true);
      if (kisi === null) {
        await s.hareketDurumuYaz(db, h.smartesId, h.sira, { durum: 'kisi-bekliyor' }, kullanici);
        sonuc.bekleyen++;
        continue;
      }
      const { kisiId } = kisi;
      const r = await kayitNoktasi(db, async () => {
        const kilit = await s.hareketKilitle(db, h.smartesId, h.sira);
        if (kilit === null || kilit.durum === 'yazildi' || kilit.durum === 'kapandi') return;
        const kapsam = await hareketKapsami(db, { isEmriNo: h.isEmriNo, operasyonKodu: h.operasyonKodu, makineKodu: h.makineKodu, baslangic: h.baslangic }, kuyrukta);
        if (kapsam === null) throw cakisma(HAREKET_ILETILERI.kapsamDisi);
        const an = h.an.toISOString();
        const makineIdleri = kapsam.makineId === null ? undefined : [kapsam.makineId];
        let durusNedeniId: number | null = null;
        let eslenmemis = false;
        if (h.tur === 'durdur') {
          durusNedeniId = h.aktiviteAdi === null ? null : (durusAdlari.get(h.aktiviteAdi) ?? null);
          eslenmemis = durusNedeniId === null;
          durusNedeniId ??= await eslenmemisDurusNedeni(db, kisiId);
        }
        const acilis = h.tur === 'baslat' || h.tur === 'ayar' ? await adimiYenidenAc(db, kisiId, h, kapsam, zaman) : 'gerekmez';
        const komut = h.tur === 'durdur' ? { tur: h.tur, an, durusNedeniId: durusNedeniId ?? 0 }
          : h.tur === 'baslat' || h.tur === 'devam' ? { tur: acilis === 'gerekmez' ? h.tur : 'devam' as const, an, sonOkuma: h.sonOkuma, ...(makineIdleri ? { makineIdleri } : {}) }
            : { tur: h.tur, an };
        const yazilan: { olayId?: number } = h.tur === 'ayar' && acilis === 'acildi' ? {} : await smartesHareketi(db, kisiId, kapsam.uretimEmriId, kapsam.isEmriId, komut, h.smartesId);
        await s.hareketDurumuYaz(db, h.smartesId, h.sira, { durum: 'yazildi', ...kisi, isEmriId: kapsam.isEmriId, durusNedeniId, eslenmemis, zaman, olayId: yazilan.olayId ?? null }, kullanici);
        // 4851: SmartES'te tezgâhtan çoktan ayrılmış işin geç yazılan başlatması ya da devamı tezgâhı geri almaz; aynı işlemde bırakılır.
        if (kapsam.makineId !== null && (h.tur === 'baslat' || h.tur === 'devam')) await tezgahlariBirak(db, zaman, kapsam.makineId);
      });
      if (r.tamam) {
        sonuc.yazilan++;
        if (h.tur === 'baslat' || h.tur === 'devam') secenek.baslayan?.add(h.smartesId);
        sonraki.push(h.smartesId);
      } else if (adim !== null && (kapanmaSonra = hareketKapanmasi(await adimYonetimi(db, adim), h.tur)) !== null) {
        // Denetimle emir kilidi arasında terminal çalışmayı sahiplenmiş.
        await hareketiKapat(db, h.smartesId, h.sira, kapanmaSonra);
        sonraki.push(h.smartesId);
      } else {
        // 4623 B7: çalışmayı CORE'a önce terminal kaydettiyse SmartES'in başlatması da sonraki hareketleri de "iki yerde başlatıldı"dır.
        const ikiYerde = r.hata.message === sahipReddiMetni('terminal')
          || (h.tur === 'baslat' && r.hata.message === ADIM_BASLAMIS && await ikiYerdeMi(db, h));
        const ileti = ikiYerde ? HAREKET_ILETILERI.ikiYerde : r.hata.message || HAREKET_ILETILERI.bilinmeyen;
        await s.hareketDurumuYaz(db, h.smartesId, h.sira, { durum: 'hata', hata: kirp(kesinKararIletisiMi(ileti) ? `${ileti} ${HAREKET_ILETILERI.kararliSayim}` : ileti) }, kullanici);
        await s.denemeIziYaz(db, h.smartesId, h.sira, iz);
        sonuc.hatali++;
      }
    }
    siradakiler = sonraki.length === 0 ? [] : bitisiOnce((await s.siradakiHareketler(db)).filter((x) => sonraki.includes(x.smartesId)));
  }
  return sonuc;
}

/* ---------------- Geçiş tablosu (3760) ---------------- */

const zamanYaz = (d: Date | null): string | null => (d === null ? null : d.toISOString());

// İstasyon listede görünür: SmartES'e eşlenmişse, kaynağı SmartES ise ya da bir makinesi eşlenmiş ya da kendi kaynağını seçmişse.
export async function gecis(db: Db): Promise<GecisCevabi> {
  const [ist, mak, secim, makEsleme, istEsleme, izleme, ozet] = [
    await istasyonlar(db, { pasiflerDahil: false }), await makineler(db, { pasiflerDahil: false }), await uretimKaynakSecimleri(db),
    new Map((await s.eslemeler(db, 'makine')).map((e) => [e.tmiId, e.smartesKod])), new Set((await s.eslemeler(db, 'istasyon')).map((e) => e.tmiId)),
    new Map((await s.makineIzlemeleri(db, await sayimKipi(db))).map((m) => [m.makineKodu, m])), await s.gecisOzeti(db, await sayimKipi(db)),
  ];
  const istKaynak = new Map(secim.istasyonlar.map((i) => [i.id, i]));
  const makKaynak = new Map(secim.makineler.map((m) => [m.id, m]));
  const kaynaklar = await uretimKaynaklari(db);
  let smartesMakine = 0;
  const satirlar: GecisCevabi['satirlar'] = [];
  for (const i of ist) {
    const kendi = istKaynak.get(i.id) ?? { kaynak: 'terminal' as const, elle: true, gecerlilik: null };
    const makineleri = mak.filter((m) => m.istasyonId === i.id).map((m) => {
      const etkin = kaynaklar.etkin(i.id, m.id);
      const kod = makEsleme.get(m.id) ?? null;
      const z = kod === null ? undefined : izleme.get(kod);
      if (etkin.kaynak === 'smartes') smartesMakine++;
      return {
        id: m.id, kod: m.kod, ad: m.ad, smartesKodu: kod, secim: makKaynak.get(m.id)?.kaynak ?? null, secimElle: makKaynak.get(m.id)?.elle ?? null,
        etkin: etkin.kaynak, etkinElle: etkin.elle, gecerlilik: zamanYaz(etkin.gecerlilik),
        sonHareket: z?.sonHareketZamani ? { zaman: z.sonHareketZamani.toISOString(), tur: z.sonHareketTuru ?? '' } : null,
        sonSayim: z?.sonSayimZamani ? { zaman: z.sonSayimZamani.toISOString(), adet: z.sonSayimAdedi ?? 0 } : null,
        sonHurda: z?.sonHurdaZamani ? { zaman: z.sonHurdaZamani.toISOString(), adet: z.sonHurdaAdedi ?? 0 } : null,
        sonDurus: z?.sonDurusZamani ? { zaman: z.sonDurusZamani.toISOString(), ad: z.sonDurusAdi } : null,
        bekleyenOnay: z?.listedeOnay ?? 0, kisiBekleyen: z?.kisiBekleyen ?? 0, hataliHareket: z?.hataliHareket ?? 0,
      };
    });
    const gorunur = istEsleme.has(i.id) || kendi.kaynak === 'smartes' || kendi.kaynak === 'ikisi' || makineleri.some((m) => m.smartesKodu !== null || m.secim !== null);
    if (gorunur) satirlar.push({ istasyonId: i.id, kod: i.kod, ad: i.ad, kaynak: kendi.kaynak, elle: kendi.elle, gecerlilik: zamanYaz(kendi.gecerlilik), makineler: makineleri });
  }
  return {
    aktarimAcik: await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI), satirlar, smartesMakine,
    bekleyenOnay: { saglam: ozet.bekleyenSaglam, hurda: ozet.bekleyenHurda, duzeltme: ozet.bekleyenDuzeltme, hatali: ozet.bekleyenHatali },
    eslenmemisDurus: ozet.eslenmemisDurus, eslenmemisFire: ozet.eslenmemisFire, eslenmemisKullanici: ozet.eslenmemisKullanici,
    kisiBekleyenHareket: ozet.kisiBekleyenHareket,
  };
}

// Değişiklik önce önizlenir: etkin kaynağı değişecek makineler, üzerlerinde çalışan iş ve kuyrukta kalan onaylar. Uygulanınca geçerlilik
// şimdidir; terminale alınan makinede o andan sonraki SmartES satırları aktarılmaz, öncekiler yeniden işlenmez, bekleyen onaylar kuyrukta kalır
// (onaylanamaz, reddedilir).
export async function gecisDegistir(db: Db, g: GecisDegistirGovdesi): Promise<GecisDegistirCevabi> {
  // Risk K1: istasyon satırı kilitlenir; eşzamanlı iki değişiklik (istasyon elle kapanışı ile makine 'yok') birbirini görmeden yazmaz.
  if (!g.onizleme) await uretimKaynagiKilitle(db, g.istasyonId);
  const secim = await uretimKaynakSecimleri(db, [g.istasyonId]);
  const istasyon = secim.istasyonlar[0];
  if (istasyon === undefined) throw bulunamadi('İstasyon bulunamadı.');
  if (g.makineId !== null && !secim.makineler.some((m) => m.id === g.makineId)) throw bulunamadi('Makine bu istasyonda bulunamadı.');
  if (g.makineId === null && g.kaynak === null) throw dogrulama('İstasyonun kaynağı Terminal, SmartES ya da Elle\'den seçilir.', 'kaynak');
  // Elle verilmezse kaynağın varsayılanı (istasyonlar/disari.ts uretimKaynagiDegistir ile aynı).
  const elle = g.kaynak === null ? null : (g.elle ?? (g.kaynak === 'terminal' || g.kaynak === 'yok'));
  const ihlal = kaynakSecimiIhlali(g.kaynak, elle);
  if (ihlal !== null) throw dogrulama(ihlal, 'elle');
  const yeniIstasyon = g.makineId === null && g.kaynak !== null && elle !== null ? { kaynak: g.kaynak, elle } : { kaynak: istasyon.kaynak, elle: istasyon.elle };
  const tumMakineler = new Map((await makineler(db, { pasiflerDahil: false })).map((m) => [m.id, m.kod]));
  const etkilenen = secim.makineler.flatMap((m) => {
    const once = m.kaynak === null ? { kaynak: istasyon.kaynak, elle: istasyon.elle } : { kaynak: m.kaynak, elle: m.elle ?? istasyon.elle };
    const kendi = g.makineId === m.id ? (g.kaynak === null ? null : { kaynak: g.kaynak, elle: elle ?? false })
      : (m.kaynak === null ? null : { kaynak: m.kaynak, elle: m.elle ?? yeniIstasyon.elle });
    const sonra = kendi ?? yeniIstasyon;
    return once.kaynak === sonra.kaynak && once.elle === sonra.elle ? []
      : [{ makineId: m.id, kod: tumMakineler.get(m.id) ?? String(m.id), once: once.kaynak, sonra: sonra.kaynak, elleOnce: once.elle, elleSonra: sonra.elle }];
  });
  const isler = await makinelerdekiIsler(db, etkilenen.map((e) => e.makineId));
  // Koşul o (Risk, 4248 K): Terminal + SmartES'e giren ya da çıkan makinede süren iş varsa sahibi belirsiz kalır; uygulanmaz.
  if (!g.onizleme && etkilenen.some((e) => ikisiGecisiMi(e.once, e.sonra) && isler.has(e.makineId))) throw cakisma(KAYNAK_SUREN_IS);
  const kodlar = new Map((await s.eslemeler(db, 'makine')).map((e) => [e.tmiId, e.smartesKod]));
  const izleme = new Map((await s.makineIzlemeleri(db, await sayimKipi(db))).map((m) => [m.makineKodu, m.bekleyenOnay]));
  const bekleyenOnay = etkilenen.reduce((t, e) => t + (izleme.get(kodlar.get(e.makineId) ?? '') ?? 0), 0);
  const gecerlilik = g.onizleme ? null : await uretimKaynagiDegistir(db, { istasyonId: g.istasyonId, makineId: g.makineId, kaynak: g.kaynak, elle });
  return {
    uygulandi: !g.onizleme && gecerlilik !== null, gecerlilik: zamanYaz(gecerlilik), bekleyenOnay,
    etkilenen: etkilenen.map((e) => {
      const is = isler.get(e.makineId);
      return { ...e, calisanIs: is === undefined ? null : `${is.emirNo}/${String(is.opNo)}` };
    }),
  };
}

/* ---------------- 4531 D2: SmartES iş emri aynası ---------------- */

export type AynaSonucu = Engel | { tur: 'erken' } | { tur: 'islendi'; okunan: number; kapanan: number; hata: string | null };

// SmartES'e yalnız okuma gider (WorkordersList). Tam okuma bugünden geriye 90 günlük pencerelerle, sayfa başına ayrı transaction ve
// kalınan yer imleçte; turda en çok 40 pencere. Art arda boş pencereler geçmişin sonudur: görülmeyen satırlar silinmiş sayılır, ilk tam
// okumanın bittiği an senkronun açılış anıdır (bir kez yazılır). Arada 5 dakikada bir son 30 gün okunur.
// 4599: "Aynayı baştan oku" süren bir turla yarışabilir: tur durumu bellekte taşır ve sonraki sayfada eski imleci geri yazardı. İstek
// süreç belleğinde işaretlenir; tur her sayfadan önce bakar, sıfırlamayı kendi transaction'ında yapar (tek sunucu).
let aynaBastanIstegi = false;
export function aynaBastanOkuIste(): void {
  aynaBastanIstegi = true;
}

export async function aynaTuru(vt: Pick<Veritabani, 'tx'>, o: Pick<TurOrtami, 'istemci' | 'saat'>): Promise<AynaSonucu> {
  const bas = await vt.tx(async (db) => {
    const e = await engel(db, o.istemci, AYNA_AYARI);
    return e ?? { tur: 'hazir' as const, d: await s.aynaOkumaDurumu(db) };
  });
  if (bas.tur !== 'hazir') return bas;
  const istemci = o.istemci;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  let d = bas.d;
  let okunan = 0;
  let kapanan = 0;
  let bosTamOkuma: string | null = null;
  let stoklar: SmartesStoklari | string | null = null;
  let projeler: { liste: SmartesProjeleri | null } | null = null;
  for (let sayfa = 0; sayfa < AYNA_TUR_SAYFA_SINIRI; sayfa++) {
    if (aynaBastanIstegi) {
      aynaBastanIstegi = false;
      d = await vt.tx(async (db) => { await s.aynaTamOkumayiSifirla(db); return s.aynaOkumaDurumu(db); });
    }
    const simdi = o.saat();
    const is = aynaSiradakiIs(d, simdi);
    if (is.tur === 'erken') return sayfa === 0 ? { tur: 'erken' } : { tur: 'islendi', okunan, kapanan, hata: bosTamOkuma };
    const son30 = { bas: new Date(simdi.getTime() - ILERLEME_PENCERESI_GUN * 86_400_000), son: simdi };
    const oku = async (p: { bas: Date; son: Date }): Promise<AynaSatiri[] | string> => {
      stoklar ??= await smartesStoklari(istemci, simdi);
      if (typeof stoklar === 'string') return stoklar;
      const st = stoklar;
      const r = await okumaCagrisi(istemci, ILERLEME_METODU, aynaParametreleri(p.bas, p.son), simdi);
      if (r.tur !== 'basarili') return hataMetni(r);
      const bos = stokListesiEksigi(st, r.deger);
      if (bos !== null) return bos;
      if (projeler === null && r.deger.some((y) => satirProjeIdsi(y) !== null)) projeler = { liste: await smartesProjeleri(istemci, simdi) };
      const pj = projeler?.liste ?? (projeler === null ? new Map<number, string>() : null);
      const x = r.deger.flatMap((y) => aynaSatiriOku(y, st, pj) ?? []);
      return r.deger.length > 0 && x.length === 0 ? kirp(`${ILERLEME_METODU} cevabında ID ve WORKORDER_NO bulunamadı; alan adı doğrulanana kadar ayna yazılmaz.`) : x;
    };
    const sayfa1 = await oku(is.tur === 'tam' ? { bas: is.bas, son: is.son } : son30);
    // Tam okuma biterken son 30 gün bir kez daha okunur: okuma sürerken güncellenen satır (SmartES tarihi güncelleme anına bakıyorsa)
    // geriye giden pencerelerin dışında kalmış olabilir; silinmiş sayılmasın.
    const bitiyor = is.tur === 'tam' && typeof sayfa1 !== 'string' && (sayfa1.length === 0 ? d.bosSayfa + 1 : 0) >= AYNA_BOS_SAYFA_SINIRI;
    const sayfa2 = bitiyor ? await oku(son30) : [];
    if (typeof sayfa1 === 'string' || typeof sayfa2 === 'string') {
      const hata = typeof sayfa1 === 'string' ? sayfa1 : String(sayfa2);
      await vt.tx((db) => s.aynaHatasiYaz(db, hata));
      return { tur: 'islendi', okunan, kapanan, hata };
    }
    const satirlar = [...new Map([...sayfa1, ...sayfa2].map((x) => [x.smartesId, x])).values()];
    const sayfaBos = sayfa1.length === 0;
    const zaman = o.saat();
    const tamBaslangic = is.tur === 'tam' ? (d.tamBaslangic ?? simdi) : null;
    d = await vt.tx(async (db) => {
      const coreAdimi = await s.coreAdimBulucu(db);
      const onceki = await s.aynaDurumlari(db, satirlar.map((x) => x.smartesId));
      await s.aynaYaz(db, satirlar.map((x) => ({ ...x, ...aynaDurumu(x, onceki.get(x.smartesId) ?? null, () => coreAdimi(x)) })), zaman);
      if (is.tur === 'pencere') {
        const y = { ...d, sonPencere: zaman };
        await s.aynaOkumaYaz(db, { ...y, acilisYaz: null, sonHata: null });
        return y;
      }
      const bos = sayfaBos ? d.bosSayfa + 1 : 0;
      if (!bitiyor) {
        const y = { ...d, tamImlec: is.bas, tamBaslangic, bosSayfa: bos };
        await s.aynaOkumaYaz(db, { ...y, acilisYaz: null, sonHata: null });
        return y;
      }
      const silinen = await s.aynaSilinenleriKapat(db, tamBaslangic ?? zaman, is.bas);
      if (silinen === null) bosTamOkuma = AYNA_BOS_TAM_OKUMA;
      kapanan += silinen ?? 0;
      const y = { ...d, tamImlec: null, tamBaslangic: null, bosSayfa: 0, sonTam: zaman, sonPencere: zaman };
      await s.aynaOkumaYaz(db, { ...y, acilisYaz: zaman, sonHata: bosTamOkuma });
      return { ...y, acilisAni: d.acilisAni ?? zaman };
    });
    okunan += satirlar.length;
    if (is.tur === 'pencere') break;
  }
  return { tur: 'islendi', okunan, kapanan, hata: bosTamOkuma };
}

/* ---------------- 4531 D3: aynadan CORE emri ---------------- */

// Rota ve emir açma aynı kattadır (ADR 0006): kablolama bağlar. Bağ yoksa alım turu emir açmaz.
export type RotaAdimCozucusu = (db: Db, malzemeIdleri: readonly number[]) => Promise<ReadonlyMap<number, readonly { opNo: number; operasyonTipiId: number; sira: number; ad: string; sayimsiz: boolean }[]>>;
export type SmartesEmriAcici = (db: Db, kullanici: Kullanici, g: {
  malzemeId: number; adet: number; teslim: string | null; smartesNo: string; adimlar: readonly { opNo: number; smartesId: number }[]; projeId: number | null;
  // 4598: "Bu ayrı bir iş" ile açılan emrin açıklaması (engelleyen emirler ve gerekçe emrin üstünde görünsün).
  aciklama?: string | null;
}) => Promise<{ uretimEmriId: number }>;

// 4584 md4: grubun SmartES projesi CORE'da aynı kodla (büyük-küçük harf ve baş-son boşluk gözetilmez) aktif bir projeyse emir o projeyle
// açılır; eşleşmeyen ya da aktif olmayan proje alımı durdurmaz (projesiz açılır, sekmede bilgi). Elle seçilen proje önce gelir.
async function grupCoreProjesi(db: Db, satirlar: readonly AlimSatiri[]): Promise<{ smartes: string | null; core: { id: number; kod: string; ad: string } | null; bilgi: string | null }> {
  const g = grupProjeKodu(satirlar.map((x) => ({ proje: x.proje ?? null, silindi: x.silindi })));
  if (g.farkli) return { smartes: null, core: null, bilgi: 'Satırlarda farklı SmartES projeleri var; projesiz açılır.' };
  if (g.kod === null) return { smartes: null, core: null, bilgi: null };
  const p = await projeKoduIleBul(db, g.kod);
  if (p === null) return { smartes: g.kod, core: null, bilgi: `SmartES projesi ${g.kod} CORE'da yok; projesiz açılır.` };
  if (p.durum !== 'aktif') return { smartes: g.kod, core: null, bilgi: `CORE projesi ${p.kod} aktif değil; projesiz açılır.` };
  return { smartes: g.kod, core: { id: p.id, kod: p.kod, ad: p.ad }, bilgi: null };
}
let rotaAdimCozucusu: RotaAdimCozucusu | null = null;
let smartesEmriAcici: SmartesEmriAcici | null = null;
export const rotaAdimCozucusuKaydet = (c: RotaAdimCozucusu | null): void => { rotaAdimCozucusu = c; };
export const smartesEmriAciciKaydet = (c: SmartesEmriAcici | null): void => { smartesEmriAcici = c; };

// İlk alımda çok grup birikir; tur tek transaction'dır, kilit süresi kısa kalsın (Risk D3 notu 5): kalan sonraki turda.
export const ALIM_GRUP_SINIRI = 20;
export type AlimSonucu = Engel | { tur: 'erken' } | { tur: 'islendi'; acilan: number; bekleyen: number };

// Ayna açıldıktan (ilk tam okuma bittikten) sonra bekleyen grupların emri açılır. Emri açan kişi ayna ayarını son değiştiren kişidir
// (açma yetkisi onun yetkisidir; yoksa grup "kisi" eksiğiyle bekler). Her grup kendi kayıt noktasında: biri reddedilirse öteki açılır.
// Alım turu ve "CORE'a al" (4556) aynı hazırlığı ve aynı kararı kullanır: kart, tip, rota ve CORE'da açık emir sahibi modüllerden okunur.
// Bağ uretim-emirleri adımındadır; aynada alındı yazılamadan kalmış satır da alınmış sayılır.
async function baglariIsle<T extends AlimSatiri>(db: Db, satirlar: readonly T[]): Promise<T[]> {
  const bagli = await smartesAdimlari(db, satirlar.map((x) => x.smartesId));
  return satirlar.map((x) => (bagli.has(x.smartesId) && x.durum !== 'core' ? { ...x, durum: 'alindi' as const } : x));
}
// Elle verilen kart yalnız bu alımda geçer; rotası ve açık CORE emirleri o kart için okunur. Kart kullanımda değilse false.
async function elleKartVer(db: Db, ortam: AlimOrtami, malzemeId: number): Promise<boolean> {
  const elleKart = await smartesIcinKart(db, malzemeId);
  if (elleKart === null) return false;
  const rota = rotaAdimCozucusu === null ? undefined : (await rotaAdimCozucusu(db, [malzemeId])).get(malzemeId);
  const acik = ((await coreAcikEmirleri(db, new Set([malzemeId]))).get(malzemeId) ?? []).map((e) => e.no);
  const { rota: eskiRota, coreAcikEmri: eskiAcik } = ortam;
  Object.assign(ortam, {
    elleKart, rota: (id: number) => (id === malzemeId ? (rota ?? null) : eskiRota(id)), coreAcikEmri: (id: number) => (id === malzemeId ? acik : eskiAcik(id)),
  });
  return true;
}
async function alimHazirla(db: Db, satirlar: readonly (AlimSatiri & { grup: string })[], kullanici: Kullanici | null) {
  const gercek = await baglariIsle(db, satirlar);
  const kartlar = new Map<string, Awaited<ReturnType<typeof smartesKodundanKart>>>();
  for (const stok of new Set(gercek.flatMap((x) => (x.stok === null || x.stok.trim() === '' ? [] : [x.stok])))) kartlar.set(stok, await smartesKodundanKart(db, stok));
  const malzemeIdleri = [...new Set([...kartlar.values()].flatMap((k) => (k === null ? [] : [k.malzemeId])))];
  const rotalar = rotaAdimCozucusu === null || malzemeIdleri.length === 0 ? new Map() : await rotaAdimCozucusu(db, malzemeIdleri);
  const tumTipler = await operasyonTipleri(db, { pasiflerDahil: true });
  const onekler = await eslemeHaritasi(db, 'operasyon-tipi');
  const tipler = tumTipler.map((t) => ({ id: t.id, kod: t.kod, smartesOnek: onekler.get(t.id) ?? null }));
  const coreAcik = await coreAcikEmirleri(db, new Set(malzemeIdleri));
  const ortam: AlimOrtami = {
    kart: (stok) => kartlar.get(stok) ?? null, tip: (onek) => onektenTip(onek, tipler), rota: (id) => rotalar.get(id) ?? null,
    coreAcikEmri: (id) => (coreAcik.get(id) ?? []).map((e) => e.no), kisiVar: kullanici !== null && smartesEmriAcici !== null,
  };
  const gruplar = new Map<string, AlimSatiri[]>();
  for (const x of gercek) gruplar.set(x.grup, [...(gruplar.get(x.grup) ?? []), x]);
  return { gruplar, ortam, kartlar, coreAcik, tipAdlari: new Map(tumTipler.map((t) => [t.id, t.kod])), tipKodlari: new Map(tipler.map((t) => [t.id, { kod: t.kod, smartesOnek: t.smartesOnek }])) };
}

// 4556: tur ve "CORE'a al" aynı grubu aynı anda açmasın: grup anahtarıyla işlem kilidi (işlem bitince bırakılır). Grup adı
// SmartES'ten gelir; özetli kilit başka grubun aynı anahtara düşmesini önler.
const alimGrubuKilitle = (db: Db, grup: string) => ozetliKilitAl(db, s.alimGrubuKilidi(grup));


export const YENIDEN_YOK_SAYILDI = 'SmartES işi "Eksik emirler"de yok sayılmış; önce oradan geri alın.';
export const YENIDEN_KART_YOK = 'Emrin malzeme kartı kullanımda değil; yeni emir açılamaz.';
export const YENIDEN_KAPALI = "SmartES'te bu işin açık satırı kalmamış; baştan alınamaz.";
export const YENIDEN_SATIR_YOK = "SmartES'te bu işin bir satırı silinmiş ya da pasif; adedi yeni emre taşınamaz, baştan alınamaz.";
type GrupAlimi = { tur: 'acildi'; uretimEmriId: number } | { tur: 'bekle'; eksikler: Map<number, string[]> } | { tur: 'acilamadi'; ileti: string } | { tur: 'kapali' };
// Tek grubun alımı: karar, emir açma ve taban aynı kayıt noktasında (4531 D3c2: emir tabansız açık kalmaz); sonuç aynaya yazılır.
// 4556 (Risk): tur ve "CORE'a al" aynı grubu aynı anda açmasın diye grup kilidi alınır, satırlar ve bağ kilit altında yeniden okunur.
// taban: yeniden alınan işin açılış adedi senkron açılışında değil, acilisMetni anındadır (bağın koptuğu an).
async function grubuAl(db: Db, anahtar: string, ortam: AlimOrtami, kullanici: Kullanici | null, acilisMetni: string, yeniden = false): Promise<GrupAlimi> {
  await alimGrubuKilitle(db, anahtar);
  // 4584 (Risk): "Yok say" aynı kilitle yazılır; tur grubu kilit altında yeniden okurken kararı da yeniden okur.
  if ((await s.sonEksikKararlari(db, [anahtar])).get(anahtar)?.tur === 'yok-say') return { tur: 'kapali' };
  const grup = await baglariIsle(db, await s.alimSatirlari(db, 1, anahtar));
  const karar = alimKarari(grup, ortam);
  if (karar.tur === 'kapali') return { tur: 'kapali' };
  if (karar.tur === 'bekle') {
    await s.alimEksikleriYaz(db, karar.eksikler);
    return { tur: 'bekle', eksikler: karar.eksikler };
  }
  const acici = smartesEmriAcici;
  if (acici === null || kullanici === null) return { tur: 'kapali' };
  const { tur: _tur, ...g } = karar;
  const projeId = ortam.elleProjeId !== undefined ? ortam.elleProjeId : (await grupCoreProjesi(db, grup)).core?.id ?? null;
  const r = await kayitNoktasi(db, async () => {
    const { uretimEmriId } = await acici(db, kullanici, { ...g, projeId, aciklama: ortam.aciklama ?? null });
    return { uretimEmriId, eksik: await emrinTabaniniYaz(db, kullanici.id, uretimEmriId, await s.tabanSatirlari(db, g.adimlar.map((a) => a.smartesId)), acilisMetni, yeniden) };
  });
  if (!r.tamam) {
    const ileti = kirp(`acilamadi: ${r.hata.message}`);
    await s.alimEksikleriYaz(db, new Map(g.adimlar.map((a) => [a.smartesId, [ileti]])));
    return { tur: 'acilamadi', ileti: r.hata.message };
  }
  const baglar = await smartesAdimlari(db, g.adimlar.map((a) => a.smartesId));
  await s.alindiYaz(db, new Map([...baglar].map(([smartesId, b]) => [smartesId, b.isEmriId])));
  await s.alimEksikleriYaz(db, r.deger.eksik);
  if (await sistemAyariOku(db, YENI_EMIR_SAHIBI_AYARI) === 'core') {
    await coreYonetimindeAc(db, r.deger.uretimEmriId);
    await tabanYaz(db, await devralinanSmartesAdimlari(db, r.deger.uretimEmriId));
  }
  return { tur: 'acildi', uretimEmriId: r.deger.uretimEmriId };
}

// 4850: bağı koparılan emrin SmartES işi aynı kart, proje ve adım bağlarıyla baştan alınır. onceki: eski emrin SmartES satırı -> rota adımı.
// Önizlemede satırlar bağlıyken, komutta söküldükten sonra çağrılır: karar ikisinde aynıdır.
export interface YenidenAlim { grup: string; malzemeId: number; projeId: number | null; onceki: ReadonlyMap<number, number> }
export type YenidenAlimKarari = { adet: number; adimlar: { smartesId: number; opNo: number }[]; ortam: AlimOrtami } | { engeller: string[] };
export async function yenidenAlimKarari(db: Db, kullanici: Kullanici, g: YenidenAlim): Promise<YenidenAlimKarari> {
  if ((await s.sonEksikKararlari(db, [g.grup])).get(g.grup)?.tur === 'yok-say') return { engeller: [YENIDEN_YOK_SAYILDI] };
  const { gruplar, ortam } = await alimHazirla(db, await s.alimSatirlari(db, 1, g.grup), kullanici);
  const satirlar = (gruplar.get(g.grup) ?? []).map((x) => (g.onceki.has(x.smartesId) && x.durum === 'alindi' ? { ...x, durum: 'bekliyor' as const } : x));
  if (!(await elleKartVer(db, ortam, g.malzemeId))) return { engeller: [YENIDEN_KART_YOK] };
  Object.assign(ortam, { elleProjeId: g.projeId !== null && (await projeGetir(db, g.projeId))?.durum === 'aktif' ? g.projeId : null });
  let karar = alimKarari(satirlar, ortam);
  // Kendiliğinden bağ kurulamıyorsa (kişi önceden elle bağlamış, rotanın bir kısmı taşınıyor) eski emrin bağı geçerlidir.
  if (karar.tur === 'bekle') {
    Object.assign(ortam, { elle: g.onceki });
    karar = alimKarari(satirlar, ortam);
  }
  if (karar.tur === 'kapali') return { engeller: [YENIDEN_KAPALI] };
  if (karar.tur === 'bekle') return { engeller: [...new Set([...karar.eksikler.values()].flat())].sort((x, y) => eksikSirasi(x) - eksikSirasi(y)).map((x) => `Yeni emir açılamaz: ${alimEksikMetni(x)}.`) };
  const alinan = new Set(karar.adimlar.map((a) => a.smartesId));
  if ([...g.onceki.keys()].some((x) => !alinan.has(x))) return { engeller: [YENIDEN_SATIR_YOK] };
  return { adet: karar.adet, adimlar: karar.adimlar, ortam };
}
// Satırlar bağsız (aynayiBirak) olmalıdır. Açılamazsa hata verir: çağıranın işlemi bütünüyle geri döner, eski emir aynen kalır.
export async function yenidenAl(db: Db, kullanici: Kullanici, g: YenidenAlim, zaman: Date): Promise<number> {
  const k = await yenidenAlimKarari(db, kullanici, g);
  if ('engeller' in k) throw cakisma(k.engeller[0]!);
  const r = await grubuAl(db, g.grup, k.ortam, kullanici, zaman.toISOString(), true);
  if (r.tur === 'acildi') return r.uretimEmriId;
  throw cakisma(r.tur === 'acilamadi' ? `Yeni emir açılamadı: ${r.ileti}` : r.tur === 'kapali' ? YENIDEN_KAPALI : `Yeni emir açılamadı: ${[...new Set([...r.eksikler.values()].flat())].map(alimEksikMetni).join(', ')}`);
}

// 4850: SmartES'ten yeni alınan (bağı koparılıp baştan alınan da) emrin sahibi.
const YENI_EMIR_SAHIBI_AYARI = 'smartes.yeni-emir-sahibi';
export async function alimTuru(vt: Pick<Veritabani, 'tx'>, o: Pick<TurOrtami, 'istemci'>): Promise<AlimSonucu> {
  return vt.tx(async (db) => {
    const e = await engel(db, o.istemci, AYNA_AYARI);
    if (e !== null) return e;
    const acilis = (await s.aynaOkumaDurumu(db)).acilisAni;
    if (acilis === null) return { tur: 'erken' };
    const acilisMetni = acilis.toISOString();
    await alinanBaglariniDenetle(db);
    const kisiId = (await ayarSonlari(db, [AYNA_AYARI]))[0]?.guncelleyenKisiId ?? null;
    const satirlar = await s.alimSatirlari(db, ALIM_GRUP_SINIRI);
    if (satirlar.length === 0) {
      if (kisiId !== null) await tabanlariYaz(db, kisiId, acilisMetni);
      return { tur: 'islendi', acilan: 0, bekleyen: 0 };
    }
    const kullanici = kisiId === null ? null : await kullaniciYukle(db, kisiId);
    const { gruplar, ortam } = await alimHazirla(db, satirlar, kullanici);
    let acilan = 0;
    let bekleyen = 0;
    for (const anahtar of gruplar.keys()) {
      const r = await grubuAl(db, anahtar, ortam, kullanici, acilisMetni);
      if (r.tur === 'acildi') acilan += 1;
      else if (r.tur !== 'kapali') bekleyen += 1;
    }
    if (kullanici !== null) await tabanlariYaz(db, kullanici.id, acilisMetni);
    return { tur: 'islendi', acilan, bekleyen };
  });
}

// 4531 D3c2: emrin açılış öncesi ilerlemesi (taban) emre bir kez yazılır (uretim-emirleri smartesTabaniYaz). Açılıştan önce SmartES'te
// bitmiş satır (bitti, açılıştan sonra üretim yok) adımı kapatır. Taban sayımı, devir ve iz (taban_yazilan) aynı işlemdedir: ikinci
// kez yazılmaz. Döner: devri kurulamayan satırların eksiği (alındı yazıldıktan sonra yazılır; alındı eksikleri boşaltır).
async function emrinTabaniniYaz(
  db: Db, kisiId: number, emirId: number, satirlar: Awaited<ReturnType<typeof s.tabanSatirlari>>, acilis: string, yeniden = false,
): Promise<Map<number, string[]>> {
  const baglar = await smartesAdimlari(db, satirlar.map((x) => x.smartesId));
  const liste = satirlar.flatMap((x) => {
    const b = baglar.get(x.smartesId);
    return b === undefined || b.emirId !== emirId ? [] : [{ ...x, adimId: b.isEmriId }];
  });
  const yazilacak = liste.filter((x) => !x.yazildi);
  if (yazilacak.length === 0) return new Map();
  const { devirsiz } = await smartesTabaniYaz(db, kisiId, emirId, liste.map((x) => ({
    isEmriId: x.adimId, taban: x.taban, yaz: !x.yazildi, bitmis: x.bitti && (x.uretilen ?? 0) <= x.taban,
    baslama: !yeniden && x.isEmriTarihi !== null && Date.parse(x.isEmriTarihi) < Date.parse(acilis) ? x.isEmriTarihi : acilis, bitis: acilis,
  })));
  await s.tabanYazildi(db, yazilacak.map((x) => x.smartesId));
  const yok = new Set(devirsiz);
  return new Map(yazilacak.filter((x) => yok.has(x.adimId)).map((x) => [x.smartesId, ['devir-yok']]));
}

// D3c2'den önce açılmış (tabanı yazılmamış) emirler: her emir kendi kayıt noktasında; yazılamayan emir "taban" eksiğiyle görünür ve
// sonraki turda yeniden denenir.
async function tabanlariYaz(db: Db, kisiId: number, acilis: string): Promise<void> {
  const satirlar = await s.tabanSatirlari(db);
  if (satirlar.length === 0) return;
  const baglar = await smartesAdimlari(db, satirlar.map((x) => x.smartesId));
  const emirler = new Map<number, typeof satirlar>();
  for (const x of satirlar) {
    const b = baglar.get(x.smartesId);
    if (b !== undefined) emirler.set(b.emirId, [...(emirler.get(b.emirId) ?? []), x]);
  }
  // Devralınan emrin adedi kişinin kararıdır; taban sonradan eklenmez.
  const devralinan = await kisininYonettikleri(db, [...emirler.keys()]);
  for (const [emirId, liste] of emirler) {
    if (devralinan.has(emirId)) continue;
    const r = await kayitNoktasi(db, () => emrinTabaniniYaz(db, kisiId, emirId, liste, acilis));
    if (r.tamam) await s.alimEksikleriYaz(db, r.deger);
    else await s.alimEksikleriYaz(db, new Map(liste.filter((x) => !x.yazildi).map((x) => [x.smartesId, [kirp(`taban: ${r.hata.message}`)]])));
  }
}

// 4531 D3c: alınmış satırın aynadaki adım bağı uretim-emirleri'ndeki bağla aynı tutulur. Bağı yazılmamış satır onarılır; adımı silinmiş
// (deneme temizliği) satır "bag-koptu" eksiğiyle görünür ve yeniden emir açmaz (makine kaydı adımsız kalır, yazılmaz). Bağ geri gelirse
// eksik kalkar.
async function alinanBaglariniDenetle(db: Db): Promise<void> {
  const alinan = await s.alinanSatirlar(db);
  if (alinan.length === 0) return;
  const baglar = await smartesAdimlari(db, alinan.map((x) => x.smartesId));
  const onarilan = new Map<number, number>();
  const eksikler = new Map<number, string[]>();
  for (const x of alinan) {
    const bag = baglar.get(x.smartesId);
    const koptu = x.eksikler.includes('bag-koptu');
    if (bag === undefined) {
      if (!koptu) eksikler.set(x.smartesId, ['bag-koptu']);
    } else if (bag.isEmriId !== x.adimId || koptu) {
      onarilan.set(x.smartesId, bag.isEmriId);
    }
  }
  await s.alindiYaz(db, onarilan);
  await s.alimEksikleriYaz(db, eksikler);
}

// 4598: çift sayım denetimi emir düzeyindedir. Kartın açık (planlı ya da başlamış adımı olan) CORE emri, SmartES kaynaklı değilse ve hiçbir
// adımı (bitmiş adımları dahil) SmartES'e gönderilmemişse alımı durdurur. Bir adımı gönderilmiş emir SmartES'te kendi iş emirleriyle
// temsil edilir (gönderilmeyen tesviye, muayene gibi adımlar onu "gitmemiş" yapmaz); başka SmartES iş emrini bloklamaz.
export interface AcikCoreEmri { id: number; no: string; adet: number; durum: string; teslim: string | null }
async function coreAcikEmirleri(db: Db, malzemeIdleri: ReadonlySet<number>): Promise<Map<number, AcikCoreEmri[]>> {
  const sonuc = new Map<number, AcikCoreEmri[]>();
  if (malzemeIdleri.size === 0) return sonuc;
  const adimlar = (await planlanacakIsEmirleri(db)).filter((i) => malzemeIdleri.has(i.malzemeNo) && (i.durum === 'planli' || i.durum === 'basladi'));
  const emirler = new Map(adimlar.map((i) => [i.uretimEmriId, i]));
  const smartesten = await smartesKaynakliEmirler(db, [...emirler.keys()]);
  const adayIdleri = [...emirler.keys()].filter((id) => !smartesten.has(id));
  const butunAdimlar = await emirlerinIsEmriIdleri(db, adayIdleri);
  // Yalnız hatada kalmış, hiç başarıyla gitmemiş kayıt (özet yalnız başarıda yazılır) SmartES'te karşılığı olmayan adımdır: gitmiş sayılmaz.
  const gidenler = new Set((await s.gidenSatirlari(db, [...butunAdimlar.values()].flat()))
    .filter((g) => g.durum !== 'hata' || g.ozet !== null).map((g) => g.isEmriId));
  for (const id of adayIdleri) {
    if ((butunAdimlar.get(id) ?? []).some((a) => gidenler.has(a))) continue;
    const e = emirler.get(id)!;
    sonuc.set(e.malzemeNo, [...(sonuc.get(e.malzemeNo) ?? []), { id, no: e.emirNo, adet: e.adet, durum: e.durum, teslim: e.teslim }]);
  }
  for (const liste of sonuc.values()) liste.sort((a, b) => a.no.localeCompare(b.no, 'tr'));
  return sonuc;
}
