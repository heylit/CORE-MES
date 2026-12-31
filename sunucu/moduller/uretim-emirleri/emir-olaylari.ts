import type { Db } from '#cekirdek/db.ts';
import type { BolmeLotGrubu } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Emir bitti ve fason hareketi olayları (kart #1310): sevkiyat ve stok bu modülü okur; bu modül onları ithal etseydi modüller
// döngüye girerdi. Bu yüzden dinleyici kendini kaydeder (sayim-olayi.ts ile aynı kalıp). Olay komutla aynı işlemde verilir;
// dinleyicinin reddi bütün işlemi geri alır.
export interface EmirBittiOlayi {
  uretimEmriId: number;
  saglamAdet: number;
  kisiId: number;
}

// Emir iptal edildi (kart #1413): stok açık malzeme isteklerini kapatır. Birleşmeyle kapanan kol bu olay değildir; üretim üst emirde sürer.
export interface EmirIptalOlayi {
  uretimEmriId: number;
  kisiId: number;
}

// 5098: biten emir, adımının bitişi geri alınınca yeniden açıldı. Stok, bitişte kalkan malzeme ayırmasını boşta duran kadar geri verir.
// 'yok': bitişte kalkan ayırma yoktu; 'eksik': bir kısmı ya da hepsi başka işe gitmiş.
export interface EmirYenidenAcildiOlayi {
  uretimEmriId: number;
  kisiId: number;
}
export type AyirmaSonucu = 'yok' | 'tam' | 'eksik';
type AyirmayiGeriVer = (db: Db, olay: EmirYenidenAcildiOlayi) => Promise<AyirmaSonucu>;
let ayirmayiGeriVeren: AyirmayiGeriVer | null = null;
// Önceki kaydı döner (testler kendi kaydını bırakır).
export function ayirmayiGeriVerenKaydet(c: AyirmayiGeriVer | null): AyirmayiGeriVer | null {
  const onceki = ayirmayiGeriVeren;
  ayirmayiGeriVeren = c;
  return onceki;
}
export const ayirmayiGeriVer = (db: Db, olay: EmirYenidenAcildiOlayi): Promise<AyirmaSonucu> =>
  ayirmayiGeriVeren === null ? Promise.resolve('yok') : ayirmayiGeriVeren(db, olay);

// Parti üst emre birleşti (elle birleştirme ya da planlı kolun katılması): kaynak iptale geçer, üretim hedefte sürer. Stok kaynağın
// ayrılanını hedefe taşır; açık istekler kapanmaz. istekleriKapat: parti elle üst emrine döndü (4673); parça üstün işidir, partinin
// malzeme isteği iptaldeki gibi düşer.
export interface EmirBirlestiOlayi {
  uretimEmriId: number;
  hedefEmirId: number;
  istekleriKapat?: boolean;
  kisiId: number;
}

// 4282: emrin üretilmemiş adedi partilere dağıtıldı. Stok emrin ayrılanını partilere adet oranında paylaştırır; aynı işlemde gelir,
// stoğun reddi dağıtımı da geri alır. ustKayit: ana emir artık üretmez (başlamış emirde sayılan adedi üretmeye devam eder).
export interface EmirDagitildiOlayi {
  uretimEmriId: number;
  ustKayit: boolean;
  // 5701: fasona gittiği için ana işte kalan, dönmemiş adet (adımın parçasıyla); ayrılanı partilere geçmez. Yoksa alan yok.
  fasonda?: { isEmriId: number; adet: number };
  partiler: readonly { emirId: number; adet: number }[];
  kisiId: number;
  // 5500: planlamacının seçtiği lotlar; oneriAl yalnız denenip geri alınan bölmede vardır, stok kimin hangi lottan aldığını buna yazar.
  lotlar?: readonly BolmeLotSecimi[];
  oneriAl?: (gruplar: BolmeLotGrubu[]) => void;
}
export interface BolmeLotSecimi { emirId: number; lotId: number; malzemeId: number; statuId: number | null; adet: string }

// 4641 D2: emir bölündü (planlamanın bölmesi ya da hatalı parça kolu; kilitliEmriBol). Kola giden parçalar üst emrin bölünmeden önceki
// adımlarından geçmiştir: stok, kolun ilk adımının girdi payını üstün ayrılanından kola taşır. Bölmeyle aynı işlemdedir.
// ayrildigiIsEmriId: hatalı parça bir kolun son adımından ayrıldıysa o adım (kısmi kararda kaydın hatalı adımı). Kardeş kol önceki
// adımları bilmez, payı bu adımdan okunur.
export interface EmirBolunduOlayi {
  uretimEmriId: number;
  kolEmirId: number;
  adet: number;
  kisiId: number;
  ayrildigiIsEmriId?: number;
  // Kol hatalı parça için açıldı.
  hatali?: true;
  // Dağıtma olayındaki gibi (5500).
  lotlar?: readonly BolmeLotSecimi[];
  oneriAl?: (gruplar: BolmeLotGrubu[]) => void;
}

// 5022: "Ayrı ilerler" deyince ana işin kalan adımları kola kopyalanır; katılma planı kurulunca (geri) kol onları yeniden bırakır. Stok, yalnız
// bu adımların malzemesini iki iş arasında taşır. Kopyada plan yazıldıktan sonra, geride adımlar silinmeden önce bildirilir: ihtiyaç doğru okunsun.
export interface KolAdimlariDegistiOlayi {
  uretimEmriId: number;
  kolEmirId: number;
  opNolari: number[];
  geri: boolean;
  kisiId: number;
}

// 4641 D2 (Risk D2 kod): hatalı kaydı geri alınınca (Hatalı -1, 4637 D6) kol iptal yazılır ama emir iptal olayı verilmez (D6 koşul 5).
// Bölmede kola geçen ayrılan üst emre döner; aynı işlemdedir.
export interface KolGeriAlindiOlayi {
  uretimEmriId: number;
  hedefEmirId: number;
  kisiId: number;
}

// Emir açıldı: stok, istendiyse emrin girdilerini serbest stoktan ayırır (rezerve); yetmeyen kısım gelen malzemeyi bekler.
export interface EmirAcildiOlayi {
  uretimEmriId: number;
  kisiId: number;
  stoktanRezerve: boolean;
}

// Hazırlık tamamlandı (233, 264 2a): emrin ilk iş emri hazırlık denetiminden geçip başladı. Emir başına bir kez; Logo emrin boş sarf ve
// üretimden giriş fişini burada açar.
export interface HazirlikTamamlandiOlayi {
  uretimEmriId: number;
  kisiId: number;
}

export interface FasonHareketiOlayi {
  // Ayrıntı fasonHareketiOzeti ile okunur.
  hareketId: number;
  // Fason adımından önceki iş emri (parça onun istasyonundan gider); fason ilk adımsa null.
  oncekiIsEmriId: number | null;
  kisiId: number;
  // Depo çıkışının yazdığı gidişte sevkiyat kalemi (960); elle gidişte ve dönüşte null.
  sevkKalemiId: number | null;
  // 4000: stok dinleyicisi gidişte istasyondan taşıyamadığı adedi yazar; gidişi yazan uç ekrana uyarı olarak döner (gönderim yine yazılır).
  tasinamayan?: number;
  // 5526: aynı kayıtta sağlam dönecek adet; hasar firmadaki stoktan düşerken bu kadar sağlam parça bırakılır.
  donecekSaglam?: number;
  // 5464: ilk operasyonda malzemesi stokta olmayan adet; gönderim yazılır, ileti gidişi yazan ekranda görünür.
  uyari?: string;
  // 4298 (D4 f): doğrudan sevkte gidiş parçayı bu konumdaki girişten alır; iki satır doğrudan sevk işaretini taşır.
  dogrudanSevk?: { kaynakKonumId: number };
  // 4298 (D4 e): 'rota' emirde önceki adım dış kontrolse yarı parçanın statüsü bu OP'ninkidir (kontrolün fasonu; kontrol parçayı çevirmez).
  statuOpNo?: number;
  // 4560: onaylı gidişte önceki adımda sayılmamış adet; stok istasyonda bulamadığı parçayı en çok bu kadar onaylı eksiden gönderir.
  asimEksi?: number;
  // 5415: gidişi yazan kişi depo adına teslim alabiliyor mu. İstasyondan giden parça alabilende aynı kayıtta teslim alınmış yazılır, alamayanda
  // gidiş reddedilir. Verilmeyen gidiş teslim sormaz: üretim girişi tablosu olmuş gidişi yazar, doğrudan sevk istasyona uğramaz.
  depoTeslimAlir?: boolean;
  // 4770 D3: gidiş geçmişe yazıldı ya da parçası aynı kayıtta döndü; taşınacak yük yoktur, sevkiyat iş ve kalem açmaz.
  geriyeDonuk?: boolean;
}

// 4410: fazla yazılmış gidiş ters satırla düzeltildi. Aynı işlemde: stok fazla parçayı firmadan hedefe geri taşır (gidişin lotuyla),
// sevkiyat gidişin çıkmamış kalemini net adede indirir, plan bayat işareti yazar. Dinleyici uyarıyı ve kalemin çıkmış olduğunu olaya yazar;
// ters satır fasonHareketiBildir ile duyurulmaz (yeni kalem ve stok gidişi doğmasın).
export interface FasonGidisiDuzeltildiOlayi {
  tersHareketId: number;
  gidisHareketId: number;
  isEmriId: number;
  uretimEmriId: number;
  // Firması seçilmemiş adımda null.
  firmaId: number | null;
  // Düşülen adet (artı) ve gidişin düzeltmeden sonraki net adedi.
  adet: number;
  net: number;
  // Dönen parçaya kalite kararı verilmiş mi.
  kararVar: boolean;
  // Fason adımından önceki iş emri (varsayılan hedef: onun istasyonu); fason ilk adımsa null.
  oncekiIsEmriId: number | null;
  // Kullanıcının seçtiği stok konumu; null ise önceki adımın istasyon konumu.
  hedefKonumId: number | null;
  // Gidişi yazan veritabanı işleminin kimliği (satırın xmin'i) ve gidiş anı: etiketsiz eski gidişin stok hareketi bu işlemle eşlenir.
  gidisIslemi: string;
  gidisZamani: string;
  eksiOnay: boolean;
  kisiId: number;
  uyarilar: string[];
  kalemCikmis?: boolean;
}

// 5382: firması seçilmeden gidişi yazılmış fason adımın firması seçildi; stok adımın firmada kalan parçasını firmanın konumuna geçirir.
export interface FasonFirmasiSecildiOlayi { uretimEmriId: number; isEmriId: number; firmaId: number; kisiId: number }

// İş emri kopyalandı (1203 b): bölünen partinin kolu ve hatalı adımın tekrarı kaynak adımın kopyasıdır. Rota, kopyaya kaynak adımın
// rota bağlarını bugünkü yürürlükteki şartname sürümüyle yeniden sabitler; şartname tablosu rotanındır, bu modül ona yazmaz.
export interface IsEmriKopyalandiOlayi {
  uretimEmriId: number;
  kisiId: number;
  // kaynakOpNo kaynak adımın op numarasıdır (tekrarın kendi numarası başkadır); rotaAdimi kaynak adımın rotadan gelip gelmediğidir.
  isEmirleri: { kaynakIsEmriId: number; yeniIsEmriId: number; kaynakOpNo: number; rotaAdimi: boolean }[];
}

// İş emirleri değişti (2327-1 a): açık emrin kendi adımı eklendi, çıkarıldı ya da değişti (rota uygulandı, ek ya da rework adımı,
// rotasız adım, üretim yeri). Plan canlı planı eskimiş işaretler. Kaynak ataması (planın kendi çıktısı), bölme ve birleşme bu olay değildir.
export interface IsEmirleriDegistiOlayi {
  uretimEmriId: number;
  kisiId: number;
}

// Adım bitti (2497, B-2499-12): terminalde çalışan iş emri bitirildi (emirle biten son adım dahil). Plan erken ya da geç bitişi canlı
// planın eskimesine sayar. Adımsız eski emir ve katılımdan ayrılma bu olay değildir.
export interface AdimBittiOlayi {
  isEmriId: number;
  uretimEmriId: number;
  kisiId: number;
}

// 4695: eksik bitirilmiş adım yeniden açıldı ve duraklamış durumda bekliyor. Terminalin sonuç belgesi açılır, plan canlı planı eskimiş sayar.
// Stok ve rota ölçümü bu olayı dinlemez: sayımlar yerinde durur, ikinci bitiş yalnız yeni sayımı ekler.
export interface AdimYenidenAcildiOlayi {
  isEmriId: number;
  uretimEmriId: number;
  kisiId: number;
}

// 4870: terminalde sayılmış parça hatalıya ayrıldı; sağlam aynı işlemde düştü. Terminalin kendi sayım defteri de düşer: açılış sayısı, parça
// sınırı ve ilk parça kapısı oradan okunur. payNo: bölünmüş adımın payı.
export interface SayilmisAyrildiOlayi {
  isEmriId: number;
  uretimEmriId: number;
  payNo: number | null;
  adet: number;
  hataliKaydiId: number;
  kisiId: number;
}

// 3809: fason adımı "Fasonu tamamla" ile kapandı (emrin ilerlemesinden sonra). Kalite Merkezi, dönüşlerin kararı önce verildiyse
// arkadaki otomatik GKK adımını burada kapatır; karar sonra verilirse adımı karar kapatır.
export interface FasonTamamlandiOlayi {
  isEmriId: number;
  uretimEmriId: number;
  kisiId: number;
}

// 4474: başlamamış emrin adedi değişti. Stok, adet azaldıysa yeni ihtiyacı aşan ayırmayı çözer (aynı işlemde; reddi değişimi geri alır).
export interface EmirAdediDegistiOlayi {
  uretimEmriId: number;
  eskiAdet: number;
  yeniAdet: number;
  kisiId: number;
}

// Emir beklemeye alındı ya da bekletmesi kalktı.
export interface EmirBekletmesiDegistiOlayi { uretimEmriId: number }

type Dinleyici<T> = (db: Db, olay: T) => Promise<void>;
export type FasonTamamlandiDinleyicisi = Dinleyici<FasonTamamlandiOlayi>;
export type EmirBittiDinleyicisi = Dinleyici<EmirBittiOlayi>;
export type FasonHareketiDinleyicisi = Dinleyici<FasonHareketiOlayi>;
export type FasonGidisiDuzeltildiDinleyicisi = Dinleyici<FasonGidisiDuzeltildiOlayi>;
export type EmirIptalDinleyicisi = Dinleyici<EmirIptalOlayi>;
export type EmirAcildiDinleyicisi = Dinleyici<EmirAcildiOlayi>;
export type EmirBirlestiDinleyicisi = Dinleyici<EmirBirlestiOlayi>;
export type EmirDagitildiDinleyicisi = Dinleyici<EmirDagitildiOlayi>;
export type HazirlikTamamlandiDinleyicisi = Dinleyici<HazirlikTamamlandiOlayi>;
export type IsEmriKopyalandiDinleyicisi = Dinleyici<IsEmriKopyalandiOlayi>;
export type IsEmirleriDegistiDinleyicisi = Dinleyici<IsEmirleriDegistiOlayi>;
export type AdimBittiDinleyicisi = Dinleyici<AdimBittiOlayi>;
export type AdimYenidenAcildiDinleyicisi = Dinleyici<AdimYenidenAcildiOlayi>;
export type EmirAdediDegistiDinleyicisi = Dinleyici<EmirAdediDegistiOlayi>;

function kayit<T>() {
  const dinleyiciler: Dinleyici<T>[] = [];
  // Dönen işlev kaydı kaldırır (testler kendi dinleyicisini bırakır).
  const dinle = (d: Dinleyici<T>): (() => void) => {
    dinleyiciler.push(d);
    return () => {
      const i = dinleyiciler.indexOf(d);
      if (i >= 0) dinleyiciler.splice(i, 1);
    };
  };
  const bildir = async (db: Db, olay: T): Promise<void> => {
    for (const d of [...dinleyiciler]) await d(db, olay);
  };
  return { dinle, bildir };
}

const bitti = kayit<EmirBittiOlayi>();
const fason = kayit<FasonHareketiOlayi>();
const fasonTers = kayit<FasonGidisiDuzeltildiOlayi>();
const fasonFirmasi = kayit<FasonFirmasiSecildiOlayi>();
const iptal = kayit<EmirIptalOlayi>();
const acildi = kayit<EmirAcildiOlayi>();
const birlesti = kayit<EmirBirlestiOlayi>();
const dagitildi = kayit<EmirDagitildiOlayi>();
const bolundu = kayit<EmirBolunduOlayi>();
const kolAdimlari = kayit<KolAdimlariDegistiOlayi>();
const kolGeri = kayit<KolGeriAlindiOlayi>();
const hazirlik = kayit<HazirlikTamamlandiOlayi>();
const kopyalandi = kayit<IsEmriKopyalandiOlayi>();
const degisti = kayit<IsEmirleriDegistiOlayi>();
const adimBitti = kayit<AdimBittiOlayi>();
const yenidenAcildi = kayit<AdimYenidenAcildiOlayi>();
const fasonTamam = kayit<FasonTamamlandiOlayi>();
const adetDegisti = kayit<EmirAdediDegistiOlayi>();
const bekletme = kayit<EmirBekletmesiDegistiOlayi>();
const sayilmisAyrildi = kayit<SayilmisAyrildiOlayi>();

export const emirBittiDinle = bitti.dinle;
export const emirBittiBildir = bitti.bildir;
export const fasonHareketiDinle = fason.dinle;
export const fasonHareketiBildir = fason.bildir;
export const fasonGidisiDuzeltildiDinle = fasonTers.dinle;
export const fasonGidisiDuzeltildiBildir = fasonTers.bildir;
export const fasonFirmasiSecildiDinle = fasonFirmasi.dinle;
export const fasonFirmasiSecildiBildir = fasonFirmasi.bildir;
export const emirIptalDinle = iptal.dinle;
export const emirIptalBildir = iptal.bildir;
export const emirAcildiDinle = acildi.dinle;
export const emirAcildiBildir = acildi.bildir;
export const emirBirlestiDinle = birlesti.dinle;
export const emirBirlestiBildir = birlesti.bildir;
export const emirDagitildiDinle = dagitildi.dinle;
export const emirDagitildiBildir = dagitildi.bildir;
export const emirBolunduDinle = bolundu.dinle;
export const emirBolunduBildir = bolundu.bildir;
export const kolAdimlariDegistiDinle = kolAdimlari.dinle;
export const kolAdimlariDegistiBildir = kolAdimlari.bildir;
export const kolGeriAlindiDinle = kolGeri.dinle;
export const kolGeriAlindiBildir = kolGeri.bildir;
export const hazirlikTamamlandiDinle = hazirlik.dinle;
export const hazirlikTamamlandiBildir = hazirlik.bildir;
export const isEmriKopyalandiDinle = kopyalandi.dinle;
export const isEmriKopyalandiBildir = kopyalandi.bildir;
export const isEmirleriDegistiDinle = degisti.dinle;
export const isEmirleriDegistiBildir = degisti.bildir;
export const adimBittiDinle = adimBitti.dinle;
export const adimBittiBildir = adimBitti.bildir;
export const adimYenidenAcildiDinle = yenidenAcildi.dinle;
export const adimYenidenAcildiBildir = yenidenAcildi.bildir;
export const fasonTamamlandiDinle = fasonTamam.dinle;
export const fasonTamamlandiBildir = fasonTamam.bildir;
export const emirAdediDegistiDinle = adetDegisti.dinle;
export const emirAdediDegistiBildir = adetDegisti.bildir;
export const emirBekletmesiDegistiDinle = bekletme.dinle;
export const emirBekletmesiDegistiBildir = bekletme.bildir;
export const sayilmisAyrildiDinle = sayilmisAyrildi.dinle;
export const sayilmisAyrildiBildir = sayilmisAyrildi.bildir;
