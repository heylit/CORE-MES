import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari, sayfaSorguAlanlari } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { EN_COK_ARACLA, TOPLU_EN_COK_SATIR } from '../toplu.ts';
import { KONTROL_MODELLERI } from '../fason-kontrol.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { fasonParcaHaliSemasi } from './fason-parca-hali.ts';
import { fazlaOzeti } from './fazla.ts';
import { AZAMI_OGE, RAF_KODLAMALARI, rafGovdesi, yerlesimGovdesi } from './atolye.ts';
import { dosyaOzeti } from './dosya.ts';
import { KATALOG_KART_DURUMLARI, KATALOG_TURLERI } from './malzemeler.ts';
import { fazlaSevkOnayi, IS_DURUMU, KALEM_KAYNAGI, SON_YAZAN_YERI, TASIMA } from './sevkiyat.ts';
import { kontrolDoldurma, kontrolMaddesiSemasi } from './sevkiyat-kontrol.ts';
import { malzemeninIstekleri, takipEki } from './stok-malzeme-takibi.ts';
import { hataliSonrakiYeri, hataliYeri } from './hatali-yeri.ts';
import { bolmeLotGrubu, emirDurumu, HATALI_KARARLARI, kartEmriSemasi, refakatKartiCevabi } from './uretim-emirleri.ts';

// ---- Sabitler -------------------------------------------------------------------------------------------------
// Kart türleri malzemelerin sözleşmesinden okunur (sahibi malzemeler); stok kopya tutmaz.
export const MALZEME_TURLERI = KATALOG_TURLERI;
export const RAF_TURLERI = ['palet', 'celik', 'konsol', 'zemin'] as const;
export const NUMARALAMALAR = ['sirali', 'tek', 'cift'] as const;
// İstasyon konumu elle açılmaz: istasyondan kendiliğinden doğar (kart #1208).
export const KONUM_TURLERI = [
  'raf_gozu', 'kabul', 'uretim_cikisi', 'depo_zemini', 'fason', 'istasyon', 'ara_alan', 'hurda', 'yolda', 'oda', 'cam_oda', 'bolge', 'karantina', 'sevkiyat', 'palet', 'kisi', 'bileme_bekler', 'bilemede',
] as const;
// Kalite durumu (134 a): rota statüsünün yanında ikinci eksen. Kullanılabilir stok serbest ya da şartlıdır; karar bekleyen ve red parça
// üretimde uyarıyla ilerler, rezerveye girmez (135). Yanıtta alan yoksa serbesttir.
export const KALITE_DURUMLARI = ['serbest', 'karar_bekliyor', 'sartli', 'red'] as const;
export type KaliteDurumu = (typeof KALITE_DURUMLARI)[number];
export const ELLE_KONUM_TURLERI = ['kabul', 'depo_zemini', 'fason', 'ara_alan', 'hurda'] as const;
// Elle mal kabulün türleri (form ve taslak). Başlangıç stoğu (3129) yalnız toplu yüklemeyle açılır; belge ve liste türleri geniş listedir.
export const MAL_KABUL_TURLERI = ['satin_alma', 'iade', 'diger'] as const;
export const MAL_KABUL_BELGE_TURLERI = [...MAL_KABUL_TURLERI, 'baslangic'] as const;
// 4892: müşteri iadesinin nedeni. Yanlış ya da fazla gönderim dışındakilerde uygunsuzluk kaydı kabulle birlikte açılır.
export const IADE_NEDENLERI = ['hatali', 'nakliye_hasari', 'yanlis_fazla', 'diger'] as const;
export type IadeNedeni = (typeof IADE_NEDENLERI)[number];
export const CIKIS_NEDENLERI = ['uretime_sarf', 'sevk', 'fire', 'numune', 'diger', 'tedarikci_iade', 'musteriye_iade'] as const;
// 1253 a: tedarikçiye iade yalnız giriş kontrolünde kalitenin red kararıyla yazılır; elle çıkışta seçilmez.
export const ELLE_CIKIS_NEDENLERI = ['uretime_sarf', 'sevk', 'fire', 'numune', 'diger'] as const;
export const AMBALAJ_TURLERI = ['kasa', 'koli', 'palet', 'bidon', 'makara'] as const;
export const HAREKET_KAYNAKLARI = ['mal_kabul', 'uretim', 'baslangic'] as const;
export type HareketKaynagi = (typeof HAREKET_KAYNAKLARI)[number];
export const HAREKET_TURLERI = ['giris', 'cikis', 'transfer', 'sayim_fazla', 'sayim_eksik', 'geri_alma'] as const;
export const LOGO_ESLESME_DURUMLARI = ['irsaliye_bekleniyor', 'eslesti', 'fark_var'] as const;
export const STOK_DURUMLARI = ['kritik', 'eksi', 'kabulde', 'statulu'] as const;

export type MalzemeTuru = (typeof MALZEME_TURLERI)[number];
export type KonumTuru = (typeof KONUM_TURLERI)[number];
export type HareketTuru = (typeof HAREKET_TURLERI)[number];
export type LogoEslesmeDurumu = (typeof LOGO_ESLESME_DURUMLARI)[number];
export type MalKabulTuru = (typeof MAL_KABUL_TURLERI)[number];
export type MalKabulBelgeTuru = (typeof MAL_KABUL_BELGE_TURLERI)[number];
export type AmbalajTuru = (typeof AMBALAJ_TURLERI)[number];
export type CikisNedeni = (typeof CIKIS_NEDENLERI)[number];
export type RafTuru = (typeof RAF_TURLERI)[number];
export type Numaralama = (typeof NUMARALAMALAR)[number];
export type StokDurumuSuzgeci = (typeof STOK_DURUMLARI)[number];
export type ElleKonumTuru = (typeof ELLE_KONUM_TURLERI)[number];

// ---- Alan şemaları --------------------------------------------------------------------------------------------
const kimlik = z.coerce.number<number>().int().min(1).max(2147483647);
const buyukKimlik = z.coerce.number<number>().int().min(1).max(Number.MAX_SAFE_INTEGER);
// Miktar metin taşınır (numeric(14,3)); en çok üç ondalık, en çok on bir tam basamak.
const MIKTAR = /^\d{1,11}(\.\d{1,3})?$/;
export const miktarSemasi = z.string().trim().regex(MIKTAR, 'Miktar en çok üç ondalıklı bir sayı olmalı (örnek: 12.5).')
  .refine((v) => /[1-9]/.test(v), 'Miktar sıfırdan büyük olmalı.');
export const sifirOlabilirMiktar = z.string().trim().regex(MIKTAR, 'Miktar en çok üç ondalıklı bir sayı olmalı (örnek: 12.5).');
const bosOlabilir = (en: number) => z.string().trim().max(en).transform((v) => (v === '' ? null : v)).nullable().optional();
const KOD = /^[A-Z0-9-]{2,20}$/;
const olcuM = z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Ölçü metre olarak, en çok iki ondalıkla yazılır.')
  .refine((v) => /[1-9]/.test(v), 'Ölçü sıfırdan büyük olmalı.');

export const kimlikParametresi = z.object({ id: kimlik });
export type KimlikParametresi = z.output<typeof kimlikParametresi>;

const ambalajGirdisi = z.object({
  tur: z.enum(AMBALAJ_TURLERI),
  olcu: z.string().trim().regex(/^[a-z0-9]{1,8}$/, 'Ambalaj ölçü kodu küçük harf ve rakamdır.'),
  ozelOlcu: z.object({ uzunlukCm: olcuM, genislikCm: olcuM, yukseklikCm: olcuM }).nullable().optional(),
  adet: z.number().int().min(1).max(100000).nullable().optional(),
}).refine((a) => (a.olcu === 'ozel') === Boolean(a.ozelOlcu), { message: 'Özel ölçüde üç ölçü girilir; hazır ölçüde girilmez.', path: ['ozelOlcu'] });

const partiGirdisi = z.object({
  tedarikciPartiNo: bosOlabilir(40),
  dokumNo: bosOlabilir(40),
  sertifikaNo: bosOlabilir(40),
});
export type PartiGirdisi = z.output<typeof partiGirdisi>;

// ---- Ortak satır şemaları -------------------------------------------------------------------------------------
const ambalaj = z.object({ tur: z.enum(AMBALAJ_TURLERI), olcu: z.string(), adet: z.number().int().nullable() }).nullable();

export const bakiyeSatiri = z.object({
  id: z.number().int(),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  konumId: z.number().int(),
  konumKod: z.string(),
  partiId: z.number().int().nullable(),
  partiEtiketi: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  ilkGiris: zamanSemasi,
  ambalaj,
  // Reçete ve Rota statüsü (#1108); null serbest stoktur. Ad ve renk istemcide `GET /recete-rota/statuler`'dan.
  statuId: z.number().int().nullable(),
  kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(),
  // DEP-63: konumun yerdeki karesi Fabrika Haritası ızgarasından ("DEPO1 C4", kart #1304); raftaki malzemenin de karesi vardır. Ayrıntı
  // ekranlarında gelir; haritada yeri olmayan konumda null.
  zemin: z.string().nullable().optional(),
  // 2099-2 c: lotun son kullanma tarihi (YYYY-AA-GG); tarihi olmayan lotta null.
  sonKullanma: z.string().nullable().optional(),
  // 2224-2 b: bu konuma geliş (`stok_bakiye.konuma_gelis`, hareketten yenilenir); ilkGiris depoya ilk giriştir, transferde taşınır.
  // Giriş hareketi bulunmayan eski satırda null. İsteğe bağlı: bu şemayı kuran öteki modüllerin örnek verisi bozulmasın.
  konumaGelis: zamanSemasi.nullable().optional(),
  // 4997: gözden gönderilmiş, karşıda alınmamış miktar (yalnız konum ayrıntısı ve göz okutma); yoksa alan gelmez.
  yolda: ondalikMetinSemasi.optional(),
  // 5415: satırdan sevkiyat alanına götürülmüş, deponun teslim almadığı miktar (yalnız konum ayrıntısında); yoksa alan gelmez.
  goturulen: ondalikMetinSemasi.optional(),
  // 5013: eksiye düşmüş işlem görmüş satır neden sayılmaz (aynı iki okumada); null: sayılabilir. Öteki satırlarda alan gelmez.
  sayilmazNedeni: z.string().nullable().optional(),
  // Satır kartın serbest sayısına giriyor mu (yalnız malzeme ayrıntısında gelir): konumun türü cevapta olmadığı için ekran bunu kendisi çıkaramaz.
  serbestte: z.boolean().optional(),
  // 5812: eksi satırın hangi işin olduğu (yalnız malzeme ayrıntısında, eksi satırda; işi bilinmiyorsa alan gelmez). miktar işin eksisidir; başka
  // işin orada duran parçası satırı daha az eksi gösterebilir.
  eksiIsler: z.array(z.object({ uretimEmriId: z.number().int(), emirNo: z.string(), durum: z.enum(['acik', 'bitti', 'iptal']), miktar: ondalikMetinSemasi })).optional(),
});
export type BakiyeSatiri = z.output<typeof bakiyeSatiri>;

export const konum = z.object({
  id: z.number().int(),
  kod: z.string(),
  tur: z.enum(KONUM_TURLERI),
  ad: z.string().nullable(),
  depoId: z.number().int(),
  depoKod: z.string(),
  rafId: z.number().int().nullable(),
  bolmeNo: z.number().int().nullable(),
  katNo: z.number().int().nullable(),
  sonSayim: zamanSemasi.nullable(),
  aktif: z.boolean(),
  satirSayisi: z.number().int(),
  // Fabrika Haritası bağı (#686): raf gözü göze, öteki konum zemin alanına bağlıdır; ikisi de boşsa haritada yoktur.
  haritaGozId: z.number().int().nullable(),
  haritaAlanId: z.number().int().nullable(),
  surum: surumSemasi,
});
export type Konum = z.output<typeof konum>;

export const raf = z.object({
  id: z.number().int(),
  depoId: z.number().int(),
  kod: z.string(),
  tur: z.enum(RAF_TURLERI),
  numaralama: z.enum(NUMARALAMALAR),
  ilkBolme: z.number().int(),
  bolmeSayisi: z.number().int(),
  katSayisi: z.number().int(),
  bolmeGenislikM: ondalikMetinSemasi,
  derinlikM: ondalikMetinSemasi,
  katAraligiM: ondalikMetinSemasi,
  aktif: z.boolean(),
  doluGoz: z.number().int(),
  toplamGoz: z.number().int(),
  surum: surumSemasi,
});
export type Raf = z.output<typeof raf>;

// 4600: Yapılanlar tablosunda satırın ne iş olduğu; sunucu hareketin kaynağından, akışından ve nedeninden türetir.
export const YAPILAN_ISLER = ['mal_kabul', 'sevk', 'transfer', 'sayim', 'akis', 'uretim', 'sarf', 'fire', 'iade', 'fason', 'baslangic', 'geri_alma', 'giris', 'cikis'] as const;
export type YapilanIs = (typeof YAPILAN_ISLER)[number];
// Yapılanlar hazır görünümleri; her görünümün kapsadığı işler sunucuda (stok kurallar.ts).
export const YAPILAN_GORUNUMLERI = ['mal_kabul', 'sevk', 'transfer', 'akis', 'sayim'] as const;
export type YapilanGorunumu = (typeof YAPILAN_GORUNUMLERI)[number];
// 4615: depo işi ve hareket satırındaki proje (kod ve ad, projeler modülünden).
export const projeBagi = z.object({ id: z.number().int(), kod: z.string(), ad: z.string() });
export type ProjeBagi = z.output<typeof projeBagi>;
export const hareket = z.object({
  id: z.number().int(),
  zaman: zamanSemasi,
  tur: z.enum(HAREKET_TURLERI),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  partiId: z.number().int().nullable(),
  partiEtiketi: z.string().nullable(),
  kaynakKonumKod: z.string().nullable(),
  hedefKonumKod: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  onayliEksi: z.boolean(),
  girisKaynagi: z.enum(['mal_kabul', 'uretim']).nullable(),
  // 3129: giriş başlangıç stoğu belgesindense belgenin numarası. Başka modülün fikstürleri alanı bilmez.
  baslangicBelgeNo: z.string().nullable().optional(),
  cikisNedeni: z.enum(CIKIS_NEDENLERI).nullable(),
  uretimEmriId: z.number().int().nullable(),
  // Başka modülün hareket fikstürleri alanı bilmez; sunucu her zaman doldurur (numara bulunamazsa null).
  emirNo: z.string().nullable().optional(),
  geriAlinanId: z.number().int().nullable(),
  geriAlindi: z.boolean(),
  fisId: z.number().int().nullable(),
  fisNo: z.string().nullable(),
  // Hareket fişi (1385 a): her hareketin fişi. Başka modülün fikstürleri alanı bilmez; sunucu her zaman doldurur.
  hareketFisiId: z.number().int().nullable().optional(),
  hareketFisiNo: z.string().nullable().optional(),
  // Hareketi bir akış (terminal, fason, sevk, kalite, CNC, emir) yazdı: Stok Merkezi'nden elle geri alınmaz (1388 a).
  otomatik: z.boolean().optional(),
  kisiAd: z.string().nullable(),
  aciklama: z.string().nullable(),
  kaynakStatuId: z.number().int().nullable(),
  hedefStatuId: z.number().int().nullable(),
  kaynakKaliteDurumu: z.enum(KALITE_DURUMLARI).nullable().optional(),
  hedefKaliteDurumu: z.enum(KALITE_DURUMLARI).nullable().optional(),
  // 4600: başka modülün hareket fikstürleri alanları bilmez; sunucu her zaman doldurur.
  is: z.enum(YAPILAN_ISLER).optional(),
  birim: z.string().nullable().optional(),
  malKabulId: z.number().int().nullable().optional(),
  malKabulNo: z.string().nullable().optional(),
  // 4615: hareketin projesi (emrin projesi; mal kabul girişinde siparişin emri ya da talebin projesi). Yalnız Yapılanlar listesi doldurur.
  proje: projeBagi.nullable().optional(),
  // 5464: fason dönüşünde verilen malzeme cevabının düzeltmesi: 'dus' düşülmemişi sonradan düşer, 'geri_koy' düşüleni yerine koyar. kalan: henüz
  // düzeltilmemiş miktar. Yalnız hareket listesi doldurur.
  fasonMalzemesi: z.object({ eylem: z.enum(['dus', 'geri_koy']), kalan: ondalikMetinSemasi }).optional(),
});
export type Hareket = z.output<typeof hareket>;

// ---- İş kutusu ve menü sayaçları -------------------------------------------------------------------------------
// Veri yoksa null: sayım hatırlatması kapalıysa sayım bekleyen sayılmaz (DEP-15).
export const isKutusuCevabi = z.object({
  kabuldeBekleyen: z.number().int(),
  eksiBakiye: z.number().int(),
  kritik: z.number().int(),
  sayimBekleyen: z.number().int().nullable(),
  logoFarki: z.number().int(),
  logoHatasi: z.number().int(),
  // Kapanmış emrin fason firmasında (yolda ya da firmada) kalan parçası: gönderilen, dönen ve hurda tutmuyor (kart #1310).
  fasondaEksik: z.number().int(),
  // Sunucu doldurana kadar isteğe bağlı: alanı henüz göndermeyen cevap sözleşmeden düşmesin. Doldurulunca zorunlu olur.
  fasonEksikGonderimi: z.number().int(),
  // Teslimi bekleyen malzeme isteği (açık ya da stok yok, yolda teslimi yok); depo işlemi olmayana null.
  teslimBekleyenIstek: z.number().int().nullable().optional(),
  // Depoya gelen, onay bekleyen teslim (iade dahil, 753 b); depo işlemi olmayana null.
  depoyaGelenTeslim: z.number().int().nullable().optional(),
  // Son gece karşılaştırmasında bakiyesi hareket defteriyle tutmayan eksen sayısı (1692 a); stok.eksi-onayla olmayana ya da hiç
  // karşılaştırma yoksa null.
  defterFarki: z.number().int().nullable().optional(),
  isStokFarki: z.number().int().nullable().optional(),
});
export type IsKutusuCevabi = z.output<typeof isKutusuCevabi>;
// Rol panosu kartları: her sayı kendi işlemiyle görünür; yetkisi olmayana null (kart çizilmez).
export const stokOzetiCevabi = z.object({
  acikIstek: z.number().int().nullable(),
  dusukStok: z.number().int().nullable(),
  sayimBekleyen: z.number().int().nullable(),
  eksikEmir: z.number().int().nullable(),
});
export type StokOzetiCevabi = z.output<typeof stokOzetiCevabi>;


// ---- Depo, konum, raf ---------------------------------------------------------------------------------------------
export const depolarCevabi = z.object({ depolar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), logoAmbarNo: z.number().int().nullable() })) });
export type DepolarCevabi = z.output<typeof depolarCevabi>;
// 4604: bölümün Logo ambarı (boş: ANA deposunun ambarını kullanır). Stoklu bölümde değişim uyarıyla yazılır.
export const logoAmbarGovdesi = z.object({ ambarNo: z.number().int().min(0).max(32767).nullable() });
export type LogoAmbarGovdesi = z.input<typeof logoAmbarGovdesi>;
// 4604 D3: zemin karesi ilk kullanımda (etiketi basılınca) konum olur; aynı kare ikinci kez aynı konumu döner. Sütun ve satır sıfırdan.
export const kareKonumuGovdesi = z.object({ salonId: z.number().int().positive(), sutun: z.number().int().min(0).max(999), satir: z.number().int().min(0).max(999) });
export type KareKonumuGovdesi = z.input<typeof kareKonumuGovdesi>;
export const logoAmbarCevabi = z.object({ depolar: depolarCevabi.shape.depolar, uyari: z.string().nullable() });
export type LogoAmbarCevabi = z.output<typeof logoAmbarCevabi>;

export const konumlarSorgusu = z.object({
  ...listeSorguAlanlari(['kod', 'tur', 'ad', 'satir', 'sayim']),
  tur: z.enum(KONUM_TURLERI).optional(),
  rafId: kimlik.optional(),
  metin: z.string().trim().max(40).optional(),
});
export type KonumlarSorgusu = z.input<typeof konumlarSorgusu>;
// 4604: Konumlar tablosu konumun haritadaki yerini (bölüm kodu ve kare aralığı, "DEPO1 C4-D5") ve içindeki malzemeyi (en çok
// miktarlı ilk malzeme ve farklı malzeme sayısı) taşır; ekran ikinci istekle birleştirmez. Haritada olmayan konumun yeri null.
export const konumListeSatiri = konum.extend({ yer: z.string().nullable(), ilkMalzemeAd: z.string().nullable(), malzemeSayisi: z.number().int(), iz: kayitIziSemasi.optional() });
export type KonumListeSatiri = z.output<typeof konumListeSatiri>;
export const konumlarCevabi = listeCevapSemasi(konumListeSatiri);
export type KonumlarCevabi = z.output<typeof konumlarCevabi>;
export const gozOlcusu = z.object({ tur: z.enum(RAF_TURLERI), bolmeGenislikM: ondalikMetinSemasi, derinlikM: ondalikMetinSemasi, katAraligiM: ondalikMetinSemasi });
export type GozOlcusu = z.output<typeof gozOlcusu>;
// haritaYeri: bağlı gözün adresi (A12-03-2-1) ya da alanın adı; bağ yoksa null.
export const konumAyrintiCevabi = z.object({ konum, raf: gozOlcusu.nullable(), bakiyeler: z.array(bakiyeSatiri), haritaYeri: z.string().nullable(), zemin: z.string().nullable(),
  // 4684: pasife alma; null: bu konum buradan kapanmaz (düğme yok). engel kapatmayı durdurur, uyari onayla geçilir.
  pasif: z.object({ engel: z.string().nullable(), uyari: z.string().nullable() }).nullable(),
  // 4997: bu cevap okunmadan önceki son stok hareketi; sayım bunu geri gönderir, sayarken çıkan ya da kararı değişen parça böyle bulunur.
  sonHareketId: z.number().int(),
  // 5031: sevkiyat alanında fasona gidecek parça, bakiye satırı başına (satırın kalanı müşteriye gidecek olandır); öteki türde gelmez. kapali:
  // parça fason için taşınmış, adımı artık açık fason değil; depo geri taşır.
  fasonlar: z.array(z.object({
    bakiyeId: z.number().int(), miktar: ondalikMetinSemasi, emirNo: z.string().nullable(), opNo: z.number().int().nullable(), adim: z.string().nullable(), firmaAd: z.string().nullable(), kapali: z.boolean(),
  })).optional() });
export type KonumAyrintiCevabi = z.output<typeof konumAyrintiCevabi>;
// Konumdaki malzemeler (2224): bütün aktif konumlardaki artı bakiye, varsayılan sıra en uzun bekleyen önce.
export const konumMalzemeleriSorgusu = z.object({
  ...listeSorguAlanlari(['gelis', 'konum']),
  tur: z.enum(KONUM_TURLERI).optional(),
  malzemeId: kimlik.optional(),
  metin: z.string().trim().max(40).optional(),
});
export type KonumMalzemeleriSorgusu = z.input<typeof konumMalzemeleriSorgusu>;
export type KonumMalzemeleriListesi = z.output<typeof konumMalzemeleriSorgusu>;
export const konumMalzemesi = bakiyeSatiri.extend({ konumTur: z.enum(KONUM_TURLERI), konumAd: z.string().nullable() });
export type KonumMalzemesi = z.output<typeof konumMalzemesi>;
export const konumMalzemeleriCevabi = listeCevapSemasi(konumMalzemesi);
export type KonumMalzemeleriCevabi = z.output<typeof konumMalzemeleriCevabi>;
export const konumCevabi = z.object({ konum });
export type KonumCevabi = z.output<typeof konumCevabi>;
// Kodu değişen açık konum (94 a): eski etiketin QR'ı artık okunmaz; ekran yeniden basmayı önerir.
export const koduDegisenKonum = z.object({
  konumId: z.number().int(), eskiKod: z.string(), yeniKod: z.string(), tur: z.enum(KONUM_TURLERI), ad: z.string().nullable(),
  bolmeNo: z.number().int().nullable(), katNo: z.number().int().nullable(),
  // Konumdaki stok satırı (3135 a): kod değişince stok yerinde kalır, pencere bunu ayrıca söyler.
  satirSayisi: z.number().int(),
});
export type KoduDegisenKonum = z.output<typeof koduDegisenKonum>;
export const konumDuzenleCevabi = z.object({ konum, koduDegisenler: z.array(koduDegisenKonum) });
export type KonumDuzenleCevabi = z.output<typeof konumDuzenleCevabi>;

export const konumAcGovdesi = z.object({
  tur: z.enum(ELLE_KONUM_TURLERI),
  kod: z.string().trim().toUpperCase().regex(KOD, 'Konum kodu 2-20 büyük harf, rakam ya da tire olmalı.'),
  ad: bosOlabilir(60),
  depoId: kimlik.optional(),
});
export type KonumAcGovdesi = z.input<typeof konumAcGovdesi>;
export const konumDuzenleGovdesi = z.object({
  ...beklenenSurum,
  kod: z.string().trim().toUpperCase().regex(KOD, 'Konum kodu 2-20 büyük harf, rakam ya da tire olmalı.'),
  ad: bosOlabilir(60),
  // Yalnız elle açılan, haritaya bağlı olmayan, boş konumun türü değişir (DEP-62).
  tur: z.enum(ELLE_KONUM_TURLERI).optional(),
});
export type KonumDuzenleGovdesi = z.input<typeof konumDuzenleGovdesi>;
// uyariOnay: ekranda gösterilen uyarı (son açık karantina) görülerek onaylandı.
export const konumPasifGovdesi = z.object({ ...beklenenSurum, uyariOnay: z.boolean().optional() });
export type KonumPasifGovdesi = z.input<typeof konumPasifGovdesi>;
export type KonumPasifKomutu = z.output<typeof konumPasifGovdesi>;
// Fabrika Haritası eşlemesi (kart #686): haritadaki göz ve stok alanları stok konumu olur; haritada silinen göz konumu kapanır.
export const haritaEslemeCevabi = z.object({
  eklenen: z.number().int(), guncellenen: z.number().int(), kapatilan: z.number().int(),
  // Kodu başka konumda olan ya da stoğu olduğu için kapatılamayan yerlerin adresi.
  atlanan: z.array(z.string()),
  koduDegisenler: z.array(koduDegisenKonum),
});
export type HaritaEslemeCevabi = z.output<typeof haritaEslemeCevabi>;
// 3177 b: sıra numaralı koda güncellemeyle kendiliğinden geçilir; ilk eşleme kodu değişen konumları bir kez saklar. Ekran stok
// tanımı olan kişiye etiketleri bastırır; "Basıldı" denince uyarı kalkar. Harf olmayan kodlu raf eski adresiyle kalır.
export const rafKodGecisi = z.object({
  zaman: zamanSemasi, kodlama: z.enum(RAF_KODLAMALARI), degisenSayisi: z.number().int(), stokluSayisi: z.number().int(),
  // atlanan: yeni kodu başka konumda olduğu için geçemeyen yerlerin adresi (eski kodda kalırlar). pasifStoklu: pasif rafta stoğu
  // olduğu için açık kalan konumlar.
  eskiKodluRaflar: z.array(z.string()), atlanan: z.array(z.string()), pasifStoklu: z.array(z.string()), basildi: z.boolean(),
});
export type RafKodGecisi = z.output<typeof rafKodGecisi>;
export const rafKodlamaDurumuCevabi = z.object({ kodlama: z.enum(RAF_KODLAMALARI), gecis: rafKodGecisi.nullable() });
export type RafKodlamaDurumuCevabi = z.output<typeof rafKodlamaDurumuCevabi>;
export const rafKodGecisiListesiCevabi = z.object({ degisenler: z.array(koduDegisenKonum) });
export type RafKodGecisiListesiCevabi = z.output<typeof rafKodGecisiListesiCevabi>;
// Eşleme özeti (#711): bağlı bölüm, göz ve alan sayısı; haritada olup stokta konumu olmayan yer; haritada karşılığı olmayan açık konumlar.
export const haritaOzetiCevabi = z.object({
  bolum: z.number().int(), goz: z.number().int(), alan: z.number().int(), eslenmemis: z.number().int(),
  // 2902: stok deposu olmayan bölümdeki raf gözü ve bölüm alanı. 4604'ten beri bölüm deposu eşlemede kendiliğinden açılır; yalnız
  // geçiş işi koşmadan önce sıfırdan büyüktür.
  deposuzYer: z.number().int().optional(),
  bagsizKonumlar: z.array(z.object({ id: z.number().int(), kod: z.string(), tur: z.enum(KONUM_TURLERI), satirSayisi: z.number().int() })),
  // Haritadaki bölümler; depoKod doluysa bölüm stok deposudur (yalnız onun gözleri konum olur).
  bolumler: z.array(z.object({ salonId: z.number().int(), kod: z.string(), gozSayisi: z.number().int(), depoKod: z.string().nullable() })),
});
// Depo bölümünün raf kaydı (kart #1304): yalnız raflar; sürüm bölümün yerleşim sürümüdür.
export const depoRaflariGovdesi = z.object({ surum: yerlesimGovdesi.shape.surum, raflar: z.array(rafGovdesi).max(AZAMI_OGE) });
export type DepoRaflariGovdesi = z.input<typeof depoRaflariGovdesi>;
// Fabrika Haritası göz paneli (#711): istemci bu uçtan okur (atölye stok/disari.ts'i ithal edemez, döngü). Stoksuz göz cevapta yoktur.
export const gozStoklariSorgusu = z.object({ gozIdler: z.string().regex(/^\d+(,\d+){0,499}$/).transform((m) => [...new Set(m.split(',').map(Number))]) });
export const gozStoklariCevabi = z.object({
  gozler: z.array(z.object({ gozId: z.number().int(), konumId: z.number().int(), kalemSayisi: z.number().int(), ilkMalzemeAd: z.string().nullable() })),
});
export type GozStoklariCevabi = z.output<typeof gozStoklariCevabi>;
export type HaritaOzetiCevabi = z.output<typeof haritaOzetiCevabi>;
export const surumGovdesi = z.object({ ...beklenenSurum });

export const raflarSorgusu = z.object({ ...listeSorguAlanlari(['kod']), tur: z.enum(RAF_TURLERI).optional(), metin: z.string().trim().max(10).optional() });
export type RaflarSorgusu = z.input<typeof raflarSorgusu>;
export const raflarCevabi = listeCevapSemasi(raf);
export type RaflarCevabi = z.output<typeof raflarCevabi>;
export const gozHucresi = z.object({
  konumId: z.number().int(),
  kod: z.string(),
  bolmeNo: z.number().int(),
  katNo: z.number().int(),
  aktif: z.boolean(),
  satirSayisi: z.number().int(),
  ilkMalzemeAd: z.string().nullable(),
  ilkMiktar: ondalikMetinSemasi.nullable(),
  sonSayim: zamanSemasi.nullable(),
  ambalajlar: z.array(z.object({ tur: z.enum(AMBALAJ_TURLERI), olcu: z.string(), adet: z.number().int().nullable() })),
});
export type GozHucresi = z.output<typeof gozHucresi>;
export const rafMatrisiCevabi = z.object({ raf, gozler: z.array(gozHucresi) });
export type RafMatrisiCevabi = z.output<typeof rafMatrisiCevabi>;
export const rafCevabi = z.object({ raf });
export const rafDuzenleCevabi = z.object({ raf, koduDegisenler: z.array(koduDegisenKonum) });
export type RafDuzenleCevabi = z.output<typeof rafDuzenleCevabi>;

const rafAlanlari = {
  kod: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,3}$/, 'Raf kodu 1-3 büyük harf ya da rakam olmalı.'),
  tur: z.enum(RAF_TURLERI),
  numaralama: z.enum(NUMARALAMALAR),
  ilkBolme: z.number().int().min(1).max(999).prefault(1),
  bolmeSayisi: z.number().int().min(1).max(80),
  katSayisi: z.number().int().min(1).max(10),
  bolmeGenislikM: olcuM,
  derinlikM: olcuM,
  katAraligiM: olcuM,
};
export const rafAcGovdesi = z.object({ ...rafAlanlari, depoId: kimlik.optional() });
export type RafAcGovdesi = z.input<typeof rafAcGovdesi>;
export const rafDuzenleGovdesi = z.object({ ...beklenenSurum, ...rafAlanlari });
export type RafDuzenleGovdesi = z.input<typeof rafDuzenleGovdesi>;

// ---- Malzeme gözüyle stok -----------------------------------------------------------------------------------------
// Kart özeti malzemeler/disari.ts'ten gelir (kimlik kartın sayı kimliği `no`); ad ve birim kartta yoksa null (birim uydurulmaz).
// Sipariş birimi verilirse kartın o birimle dönüşümü de gelir (siparişi kartsız kalemde kart mal kabulde seçilir).
export const malzemeOzetiSorgusu = z.object({ siparisBirimi: z.string().trim().min(1).max(40).optional() });
const birimDonusumu = z.object({ siparisKatsayisi: ondalikMetinSemasi.nullable(), kgBasina: ondalikMetinSemasi.nullable(), parcaKg: ondalikMetinSemasi.nullable() });
export const malzemeOzetiCevabi = z.object({
  ozet: z.object({
    id: z.number().int(),
    tur: z.enum(MALZEME_TURLERI),
    kod: z.string(),
    ad: z.string().nullable(),
    onayDurumu: z.string(),
    kullanilabilir: z.boolean(),
    birim: z.string().nullable(),
    // 4477: kart giriş kalite kontrolü istiyor (satın alma ve "diğer" girişte karantinaya karar bekliyor girer).
    gkk: z.boolean().optional(),
    // 4579: kart son kullanma takipli; mal kabulde lotun tarihi zorunlu (sunucu sktGirisEngeli), form parti bölümünü açık getirir.
    sktTakipli: z.boolean().optional(),
  }),
  donusum: birimDonusumu.nullable().optional(),
});
export type MalzemeOzetiCevabi = z.output<typeof malzemeOzetiCevabi>;

export const malzemeStokSatiri = z.object({
  malzemeId: z.number().int(),
  ad: z.string().nullable(),
  stokKodu: z.string().nullable(),
  tur: z.enum(MALZEME_TURLERI).nullable(),
  birim: z.string().nullable(),
  toplam: ondalikMetinSemasi,
  // Statüsüz (kullanılabilir) miktar; toplamdan farkı üretimde statü almış yarı parçadır. Durum serbest miktara göredir.
  serbest: ondalikMetinSemasi,
  // Yalnız statü kimliği dolu bakiyenin toplamı; karantinadaki ya da kabuldeki statüsüz miktar buna girmez.
  statude: ondalikMetinSemasi,
  // Statüdeki malzemeden açık üretim emirlerine ayrılan (rezerve); statüdekinin parçasıdır.
  rezerve: ondalikMetinSemasi,
  kritikSeviye: ondalikMetinSemasi.nullable(),
  durum: z.enum(['yeterli', 'kritik', 'eksi', 'tanimsiz']),
  konumSayisi: z.number().int(),
  // En çok miktarlı üç konum (ekranda raf etiketi); kat raf gözü değilse null.
  konumlar: z.array(z.object({ kod: z.string(), katNo: z.number().int().nullable(), miktar: ondalikMetinSemasi })),
  // Malzeme tablosu: kartın kategori adı ve onay durumu malzemelerden; varsayılan konum stok ayarından; son hareketin zamanı
  // defterden. Yoksa null.
  kategoriAdi: z.string().nullable(),
  kartDurumu: z.enum(KATALOG_KART_DURUMLARI).nullable(),
  varsayilanKonum: z.string().nullable(),
  sonHareket: zamanSemasi.nullable(),
});
export type MalzemeStokSatiri = z.output<typeof malzemeStokSatiri>;
// 'malzeme' kart numarasıdır (ad malzemeler modülündedir, stok ona göre sıralamaz).
export const MALZEME_SIRALAMA_ALANLARI = ['malzeme', 'toplam', 'serbest', 'kritik', 'son'] as const;
export type MalzemeSiralamaAlani = (typeof MALZEME_SIRALAMA_ALANLARI)[number];
// metin: kart adı ya da stok kodu (malzemeler `malzemeAra`), konum kodu, parti no ya da kart numarası.
export const malzemelerSorgusu = z.object({
  ...listeSorguAlanlari(MALZEME_SIRALAMA_ALANLARI),
  durum: z.enum(STOK_DURUMLARI).optional(),
  metin: z.string().trim().max(40).optional(),
  // 'kartlar': stoğu olmayanlar dahil bütün stoklanır malzeme kartları (#680); durum süzgeci ve sıralama uygulanmaz.
  kapsam: z.enum(['kartlar']).optional(),
});
export type MalzemelerSorgusu = z.input<typeof malzemelerSorgusu>;
// ---- Tür listeleri (2099-6 a, teyit): Stok Merkezi'nin ikinci menüsünde kimyasallar, kesici takımlar ve aparatlar ayrı liste ----
// Liste malzeme kartının türü ve kategorisiyle tanımlanır (malzemeler `kayit.g.kat`, 2099-1 a); stok kategori tutmaz.
export const STOK_TUR_LISTELERI = {
  kimyasal: { baslik: 'Kimyasallar', tur: 'sarf', kategori: 'kimyasal' },
  takim: { baslik: 'Kesici takımlar', tur: 'sarf', kategori: 'takim' },
  aparat: { baslik: 'Aparatlar', tur: 'demirbas', kategori: 'kalip' },
} as const satisfies Record<string, { baslik: string; tur: (typeof MALZEME_TURLERI)[number]; kategori: string }>;
export type StokTurListesi = keyof typeof STOK_TUR_LISTELERI;
export const STOK_TUR_LISTESI_ANAHTARLARI = Object.keys(STOK_TUR_LISTELERI) as [StokTurListesi, ...StokTurListesi[]];
export const turListesiParametresi = z.object({ liste: z.enum(STOK_TUR_LISTESI_ANAHTARLARI) });
// Kartın türe özel alan değeri (malzemeler `kartAlanDegerleri`): metin, sayı, mantık ya da metin dizisi.
const kartAlanDegeri = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
export const turListesiSatiri = malzemeStokSatiri.extend({
  alanlar: z.record(z.string(), kartAlanDegeri),
  sktTakipli: z.boolean(),
  // Stoktaki lotların en yakın son kullanma tarihi; tarihli lot yoksa null.
  enYakinSkt: z.string().nullable(),
  // SKT'si geçmiş lotlardaki miktar (müdür onayı olmadan çıkmaz, 2099-5 a).
  sktGecmisMiktar: ondalikMetinSemasi,
});
export type TurListesiSatiri = z.output<typeof turListesiSatiri>;
export const turListesiCevabi = z.object({ bugun: z.string(), satirlar: z.array(turListesiSatiri) });
export type TurListesiCevabi = z.output<typeof turListesiCevabi>;
// Lotun SKT düzeltmesi (2099-2 c): yalnız stok.skt-onayla; ilk kayıtta sürüm null, sonra okunan sürüm. Eski ve yeni tarih defterde kalır.
export const sktDuzeltGovdesi = z.object({ sonKullanma: tarihSemasi, surum: z.number().int().positive().nullable() });
export type SktDuzeltGovdesi = z.input<typeof sktDuzeltGovdesi>;
export const sktDuzeltCevabi = z.object({ partiId: z.number().int(), sonKullanma: z.string(), surum: z.number().int() });
export type SktDuzeltCevabi = z.output<typeof sktDuzeltCevabi>;
export const malzemelerCevabi = listeCevapSemasi(malzemeStokSatiri);
export type MalzemelerCevabi = z.output<typeof malzemelerCevabi>;

export const malzemeAmbalaji = z.object({ tur: z.enum(AMBALAJ_TURLERI), olcu: z.string(), iciMiktar: ondalikMetinSemasi });
export const malzemeAyrintiCevabi = z.object({
  satir: malzemeStokSatiri,
  bakiyeler: z.array(bakiyeSatiri),
  // Toplam stoğun statü kırılımı (#1108): önce serbest (statuId null), sonra statüler kimlik sırasıyla; stoğu olmayan statü yok.
  statuKirilimi: z.array(z.object({ statuId: z.number().int().nullable(), miktar: ondalikMetinSemasi, ilkGiris: zamanSemasi })),
  // Rota tanımında bu karta açılmış ama stoğu olmayan statüler (salt okunur); ad ve renk `GET /stok/statuler`'dan.
  tanimliStatuler: z.array(z.object({ statuId: z.number().int() })),
  // Statüdeki malzemenin açık üretim emirlerine ayrılanı (rezerve); ayrılmayan statülü kısmın sahipsizini aynı ürün + OP'nin herhangi bir emri, bitmiş işten artanını yalnız onayla verilen iş kullanır.
  rezerveler: z.lazy(() => rezerveSatirlari),
  // Açılışta "Stoktan rezerve et" denen ve bu malzemeden ayrılanı ihtiyacına yetmeyen açık emirler, ayrılma sırasıyla (mal kabulde gelen
  // malzeme bu sırayla ayrılır).
  bekleyenler: z.array(z.object({ uretimEmriId: z.number().int(), emirNo: z.string(), miktar: ondalikMetinSemasi })),
  ayar: z.object({
    kritikSeviye: ondalikMetinSemasi.nullable(),
    varsayilanAmbalaj: z.object({ tur: z.enum(AMBALAJ_TURLERI), olcu: z.string() }).nullable(),
    // DEP-59 (A7, #516): malzeme kartındaki depo yerinin esası.
    varsayilanKonum: z.object({ id: z.number().int(), kod: z.string() }).nullable(),
    ambalajlar: z.array(malzemeAmbalaji),
    surum: surumSemasi.nullable(),
  }),
  sonHareketler: z.array(hareket),
});
export type MalzemeAyrintiCevabi = z.output<typeof malzemeAyrintiCevabi>;

export const malzemeAyarGovdesi = z.object({
  surum: surumSemasi.nullable(),
  kritikSeviye: sifirOlabilirMiktar.nullable(),
  varsayilanAmbalaj: z.object({ tur: z.enum(AMBALAJ_TURLERI), olcu: z.string().trim().regex(/^[a-z0-9]{1,8}$/) }).nullable(),
  varsayilanKonumId: kimlik.nullable().prefault(null),
  ambalajlar: z.array(z.object({ tur: z.enum(AMBALAJ_TURLERI), olcu: z.string().trim().regex(/^[a-z0-9]{1,8}$/), iciMiktar: miktarSemasi })).max(20),
});
export type MalzemeAyarGovdesi = z.input<typeof malzemeAyarGovdesi>;

export const cikisOnerisiSorgusu = z.object({ miktar: miktarSemasi });
// Kullanılabilir bakiye yoksa `veriYetersiz` (DEP-08): göz ya da miktar uydurulmaz.
export const cikisOnerisiCevabi = z.object({
  veriYetersiz: z.boolean(),
  yeterli: z.boolean(),
  mevcut: ondalikMetinSemasi,
  oneriler: z.array(z.object({ bakiyeId: z.number().int(), konumId: z.number().int(), konumKod: z.string(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), miktar: ondalikMetinSemasi })),
});
export type CikisOnerisiCevabi = z.output<typeof cikisOnerisiCevabi>;

// Mal kabulde göz önerisi (DEP-34): malzemenin bulunduğu göz, yoksa kolay kattaki boş göz; ikisi de yoksa null (veri yetersiz).
export const gozOnerisiCevabi = z.object({ oneri: z.object({ konumId: z.number().int(), kod: z.string() }).nullable() });
export type GozOnerisiCevabi = z.output<typeof gozOnerisiCevabi>;

// ---- Panel (İş kutusunun gösterge ve özet bölümleri) ------------------------------------------------------------------
// Stok değeri yok: birim maliyet stokta tutulmaz (satın almadan gelecek); sayı uydurulmaz.
export const panelCevabi = z.object({
  malzemeCesidi: z.number().int(),
  gozDolu: z.number().int(),
  gozToplam: z.number().int(),
  kritik: z.number().int(),
  eksi: z.number().int(),
  kabulde: z.number().int(),
  // Açık (topluyor) toplama listesi sayısı.
  toplamaBekleyen: z.number().int(),
  gunluk: z.array(z.object({ gun: z.string(), giris: z.number().int(), cikis: z.number().int() })),
  kritikListe: z.array(z.object({ malzemeId: z.number().int(), ad: z.string().nullable(), kod: z.string().nullable(), toplam: ondalikMetinSemasi, kritikSeviye: ondalikMetinSemasi })),
  raflar: z.array(z.object({ rafId: z.number().int(), kod: z.string(), tur: z.enum(RAF_TURLERI), dolu: z.number().int(), toplam: z.number().int() })),
  sonHareketler: z.array(hareket),
});
export type PanelCevabi = z.output<typeof panelCevabi>;
// ---- Stok değeri (1382 d) ------------------------------------------------------------------------------------------------
// Üç yöntem, tek hesap: güncel kg (satın almanın o gün geçerli kg fiyatından stok birimi fiyatı), son alış (geri alınmamış en son
// mal kabulün net fiyatı) ve hareketli ortalama (her mal kabulde eldeki miktarla yeniden ortalanan net fiyat; çıkış ortalamayı
// değiştirmez, geri alınan mal kabul kendi fiyatıyla çıkar). Net: teklif satırı ve teklif iskontosu düşülür. Hurda her yöntemde
// talaş kg fiyatıyladır. Varsayılan güncel kg.
export const DEGERLEME_YONTEMLERI = ['guncel_kg', 'son_alis', 'hareketli_ortalama'] as const;
export type DegerlemeYontemi = (typeof DEGERLEME_YONTEMLERI)[number];
export const stokDegeriSorgusu = z.object({ yontem: z.enum(DEGERLEME_YONTEMLERI).prefault('guncel_kg') });
// 228 a: değer ve fiyatsız sayısı yalnız kullanılabilir stoktandır (raf, kabul, zemin; statüsüz; serbest ya da şartlı). Kalite
// bekleyen ve red (karantina dahil), hurda, fason, yolda (sevkiyat dahil) ve diğer (üretimde, ara alan) ayrı değerlenir; toplam
// bütün stoktur. Fiyatı olmayan stoklu kart değere katılmaz, sayılır; fiyatlı kart yoksa değer null (sıfır uydurulmaz).
// Değer yalnız finans rakamlarını görene (finans.oku) hesaplanır; değilse degerGorunur false, değerler null, sayı 0 (#680).
export const stokDegeriCevabi = z.object({
  degerGorunur: z.boolean(),
  yontem: z.enum(DEGERLEME_YONTEMLERI),
  stokDegeri: ondalikMetinSemasi.nullable(),
  fiyatsizKart: z.number().int(),
  // Bütün miktarı müşterinin olan stoklu kart sayısı; değere girmez.
  musteriKarti: z.number().int().optional(),
  ayri: z.object({
    kalite: ondalikMetinSemasi.nullable(), hurda: ondalikMetinSemasi.nullable(), fason: ondalikMetinSemasi.nullable(),
    yolda: ondalikMetinSemasi.nullable(), diger: ondalikMetinSemasi.nullable(), toplam: ondalikMetinSemasi.nullable(),
  }),
});
export type StokDegeriCevabi = z.output<typeof stokDegeriCevabi>;
// Yönetici paneli (#1079): son `ay` ayın ay sonu stok değeri (bütün stok), eskiden yeniye; içinde bulunulan ayın noktası bugündür.
// Ay sonu miktarı bugünkü bakiyeden sonraki hareketler geri sarılarak bulunur; fiyat seçilen yöntemle o ayın sonundaki fiyattır
// (kg fiyatı ve kuru o günün, alış fiyatı o güne kadarki mal kabullerin). Seri yalnız finans.oku görene hesaplanır; değilse
// degerGorunur false, aylar boş.
export const aylikStokDegeriSorgusu = z.object({
  ay: z.coerce.number<number>().int().min(1).max(24).prefault(12),
  yontem: z.enum(DEGERLEME_YONTEMLERI).prefault('guncel_kg'),
});
export const aylikStokDegeriCevabi = z.object({
  degerGorunur: z.boolean(),
  yontem: z.enum(DEGERLEME_YONTEMLERI),
  aylar: z.array(z.object({ ay: z.string().regex(/^\d{4}-\d{2}$/), stokDegeri: ondalikMetinSemasi.nullable(), fiyatsizKart: z.number().int() })),
});
export type AylikStokDegeriCevabi = z.output<typeof aylikStokDegeriCevabi>;

// ---- Parti -------------------------------------------------------------------------------------------------------------
export const parti = z.object({
  id: z.number().int(),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  lotNo: z.string(),
  tedarikciPartiNo: z.string().nullable(),
  dokumNo: z.string().nullable(),
  sertifikaNo: z.string().nullable(),
  uretimEmriId: z.number().int().nullable(),
  kayitZamani: zamanSemasi,
  eldeki: ondalikMetinSemasi,
});
export type Parti = z.output<typeof parti>;
export const partilerSorgusu = z.object({
  ...listeSorguAlanlari(['kayitZamani', 'partiNo']),
  malzemeId: kimlik.optional(),
  metin: z.string().trim().max(40).optional(),
});
export type PartilerSorgusu = z.input<typeof partilerSorgusu>;
export const partilerCevabi = listeCevapSemasi(parti);
export type PartilerCevabi = z.output<typeof partilerCevabi>;
// İleri izlenebilirlik (E-12): partinin emirlerini taşıyan iptal edilmemiş sevk işleri; müşteri işin bırakış noktasının firmasıdır.
// Araç planı olmadan depodan çıkan ürünün işi yoktur (isId null); müşterisi siparişin müşterisidir. bizimArac: bizim araçla gitti (5416).
export const partiSevki = z.object({
  emirId: z.number().int(),
  isId: z.number().int().nullable(),
  kalemId: z.number().int(),
  gun: z.string(),
  durum: IS_DURUMU,
  adet: ondalikMetinSemasi.nullable(),
  firmaId: z.number().int().nullable(),
  firmaAdi: z.string().nullable(),
  bizimArac: z.boolean().optional(),
});
export type PartiSevki = z.output<typeof partiSevki>;
// Partiye bağlı belge (Çizim merkezi kaydı); dosya stok'un `/stok/partiler/:id/belgeler/:belgeId` ucundan açılır.
// 2138-2: revKodu gösterilen revizyon kodu (belgenin kodu, yoksa bağlı malzeme kartının revizyonu); harf merkezin iç sırasıdır, gösterilmez.
export const partiBelgesi = z.object({
  id: z.number().int(), ad: z.string(), tur: z.string(), harf: z.string().nullable(), revKodu: z.string().nullable().optional(),
});
export type PartiBelgesi = z.output<typeof partiBelgesi>;
export const partiBelgeParametresi = z.object({ id: buyukKimlik, belgeId: kimlik });
// Kartın son partileri ve bağlı sertifikaları (#960, #1001); satın alma da okur (Malzemeler'de hammadde sertifikası).
// uretilen verilirse yalnız üretilen partiler (emriyle) döner; verilmezse yalnız satın alınanlar.
export const sonPartilerSorgusu = z.object({ sinir: z.coerce.number<number>().int().min(1).max(50).prefault(10), uretilen: z.literal('1').optional() });
export type SonPartilerSorgusu = z.input<typeof sonPartilerSorgusu>;
export const sonParti = z.object({
  partiId: z.number().int(),
  lotNo: z.string(),
  tedarikciPartiNo: z.string().nullable(),
  dokumNo: z.string().nullable(),
  sertifikaNo: z.string().nullable(),
  kayitZamani: zamanSemasi,
  belgeler: z.array(partiBelgesi),
  // Yalnız üretilen partide. geriAlindi: üretim girişi geri alınmış, partide üretilmiş parça yok.
  uretim: z.object({ emirId: z.number().int(), emirNo: z.string().nullable(), geriAlindi: z.boolean() }).optional(),
});
export type SonParti = z.output<typeof sonParti>;
export const sonPartilerCevabi = z.object({ partiler: z.array(sonParti) });
export type SonPartilerCevabi = z.output<typeof sonPartilerCevabi>;

// ---- Mal kabul ve üretim girişi ------------------------------------------------------------------------------------
// 5464: "malzemesi stoktan düşsün mü" sorusunun cevabı, malzeme başına. satirlar: kişinin gördüğü yer ve lotlar; düşmeden önce değiştiyse yeniden sorulur.
export const fasonMalzemeCevabi = z.object({
  malzemeId: kimlik, karar: z.enum(['dussun', 'dusuldu']),
  satirlar: z.array(z.object({ konumId: kimlik, partiId: buyukKimlik.nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI), miktar: miktarSemasi }).strict()).max(500).optional(),
}).strict();
export type FasonMalzemeCevabi = z.output<typeof fasonMalzemeCevabi>;
const malKabulSatirGirdisi = z.object({
  malzemeId: kimlik,
  miktar: miktarSemasi,
  konumId: kimlik.optional(),
  // 4682 b: giriş kalite kontrolüne giden kalemin onaydan sonra konacağı raf; yalnız bilgidir, malzeme kendiliğinden taşınmaz.
  hedefKonumId: kimlik.optional(),
  partiId: buyukKimlik.optional(),
  parti: partiGirdisi.nullable().optional(),
  ambalaj: ambalajGirdisi.nullable().optional(),
  siparisSatirId: kimlik.optional(),
  // 3332-2 a: siparişe yazılan teslimin sipariş satırının birimindeki miktarı (tartılan kg gibi). Verilmezse sunucu karttan çevirir;
  // birimler aynıysa miktarın kendisidir.
  siparisMiktari: miktarSemasi.optional(),
  // Fasondan dönüş (K-080 c): sipariş satırı hizmet kartınınsa satırın kartı dönen yarı mamuldür; giden fason konumundan düşer.
  // Miktar verilmezse dönen miktar kadardır.
  fason: z.object({ malzemeId: kimlik, konumId: kimlik, partiId: buyukKimlik.nullable().optional(), miktar: miktarSemasi.optional() }).optional(),
  // Girdili emirde fason işinden dönüş (kart #1289): satırın kartı rotaya göre dönen karttır, miktarı dönen adettir; giden işin
  // yarı parçasıdır (firmadan düşer). `fason` ile birlikte verilmez.
  // Dönüş kaydı da buradan yazılır (kullanıcı kararı 15.10 B). 1205: miktar dönen adettir; sağlam ve hurda ayrılmaz, parça karantinaya
  // karar bekliyor girer ve kararı GKK adımı verir. Konum verilirse karantina türündedir, verilmezse ilk karantina konumu.
  // 3708: kaynağında muayeneli fasonda (sonraki adım fason değil) dönüş yalnız adet ve hasar kontrolüyle girer: karantina ve GKK yok,
  // parça serbest girer; `hasarAdet` firmada hasarlı bulunan adettir (hurda gibi firmadan düşer). Diğer yolda girilmez.
  // 5526: `retAdet`, dönen miktarın içindeki muayenede ret edilmiş adettir; karantinaya red girer. Bütün parça hasarlıysa miktar sıfırdır.
  // 4298 (D4 f): dogrudanSevk, parçanın firmadan sonraki firmaya doğrudan gittiğini söyler: giriş ve çıkış birlikte yazılır.
  // 4827: miktar kişinin saydığı adettir. İşin firmadaki açık adedini aşan kısım (`fazlaBildirimi`) ve stokta firmada görünmeyen kısım
  // (`tasinmamisOnayi`) stoğa girmez; kişi gördüğü sayıyı onaylamadan sunucu 409 ONAY_GEREKLI döner (ayrıntı `fasonFazlasiAyrintisi`).
  fasonIsi: z.object({
    isEmriId: kimlik, hasarAdet: z.number().int().min(0).max(1_000_000).optional(), retAdet: z.number().int().min(0).max(1_000_000).optional(), dogrudanSevk: z.boolean().optional(),
    fazlaBildirimi: z.number().int().min(1).max(1_000_000).optional(), tasinmamisOnayi: z.number().int().min(1).max(1_000_000).optional(),
    malzemeler: z.array(fasonMalzemeCevabi).max(50).optional(),
  }).strict().optional(),
  // 3712: hizmet siparişinin işlediği parçadan farklı kartın dönüşü, depocunun açık onayıyla kabul edilir; onay yoksa sunucu reddeder.
  farkliKartOnayi: z.boolean().optional(),
  // Parti sertifikası (#960): dosya önce `/dosyalar` ile yüklenir; mal kabul belgeyi açar ve satırın partisine bağlar.
  sertifika: z.object({ ozet: dosyaOzeti, dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(120) }).optional(),
  // Depo kabulü (944, 957 a): satır sevkiyatın geliş kalemini (fason dönüşü, alım, elle dönüş) kapatır; kısmi kabulde kalem açık kalır.
  sevkKalemiId: kimlik.optional(),
  // 2099-3 b: lotun son kullanma tarihi; kart SKT takipliyse zorunludur, lot başına tek tarih.
  sonKullanma: tarihSemasi.optional(),
  // 4892: yalnız müşteri iadesinde ve orada zorunlu. sevkHareketId: parçanın geldiği sevk çıkışı (`GET /stok/iade-sevkleri`); null: sevk bulunamadı,
  // açıklama ister. "Diğer" nedeni de açıklama ister.
  // sikayetKimligi: müşterinin parçadan önce açılmış şikâyeti (`GET /stok/iade-sikayetleri`); verilirse yeni uygunsuzluk açılmaz.
  iade: z.object({ neden: z.enum(IADE_NEDENLERI), sevkHareketId: buyukKimlik.nullable(), aciklama: bosOlabilir(500), sikayetKimligi: z.string().trim().min(1).max(200).nullable().optional() }).strict().optional(),
});
export type MalKabulSatirGirdisi = z.input<typeof malKabulSatirGirdisi>;
// 4827: fason dönüşünde girilen adet firmada görünenden çoksa sorulan sayılar; belgede iş emri başına tek kalem. `satir` işin belgedeki ilk
// satırıdır (gövdedeki sıra, 0'dan). firmada: gönderilenin hesabı kapanmamış adedi; girilen sağlam ve hasarlı toplamıdır.
export const fasonFazlasiKalemi = z.object({
  satir: z.number().int(), isEmriId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), firmaAd: z.string().nullable(),
  firmada: z.number().int(), girilen: z.number().int(), islenecek: z.number().int(), fazla: z.number().int(), tasinmamis: z.number().int(),
});
export type FasonFazlasiKalemi = z.output<typeof fasonFazlasiKalemi>;
export const fasonFazlasiAyrintisi = z.object({ fasonFazlasi: z.array(fasonFazlasiKalemi).min(1) });
// 5464: ilk operasyonu fason olan işin, gönderimle stoktan taşınmamış malzemesi. Sunucu neyin nereden düşeceğini 409 ONAY_GEREKLI ile sorar;
// `satir` dönüşün belgedeki satırıdır (0'dan). eksik: stokta bu işe verilebilecek karşılığı bulunmayan miktar.
// adet: dönen adet; yazılmış dönüşün cevabı düzeltilirken null.
export const fasonMalzemeKalemi = z.object({
  satir: z.number().int(), isEmriId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), adet: z.number().int().nullable(),
  malzemeler: z.array(z.object({
    malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), gereken: z.string(), eksik: z.string(),
    satirlar: z.array(z.object({ konumId: z.number().int(), konum: z.string(), partiId: z.number().int().nullable(), parti: z.string().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI), miktar: z.string() })),
  })).min(1),
});
export type FasonMalzemeKalemi = z.output<typeof fasonMalzemeKalemi>;
export const fasonMalzemesiAyrintisi = z.object({ fasonMalzemesi: z.array(fasonMalzemeKalemi).min(1) });
// Dönüşteki cevabın sonradan düzeltilmesi: düşerken neyin nereden düşeceği aynı soruyla sorulur. konumId: geri konacak yer; boşsa düştüğü yer.
export const fasonMalzemesiDuzeltGovdesi = z.object({ malzemeler: z.array(fasonMalzemeCevabi).max(1).optional(), konumId: kimlik.optional() }).strict();
export type FasonMalzemesiDuzeltGovdesi = z.output<typeof fasonMalzemesiDuzeltGovdesi>;
// Mal kabulün fason kutusundaki açık fason işleri (kart #1289): rotaya göre dönecek kart; statülüyse yarı parça adımın statüsüne geçer.
// Hizmet sipariş satırı fason iş emrini taşıdığında iş, kutu beklemeden emriyle okunur: firmanın fason kutusu ancak sevkiyat teslimiyle
// açılır, dönüş ise kutusuz da yazılır (fasonIsi). İkisinden biri verilir.
export const fasonIsleriSorgusu = z.object({ konumId: kimlik.optional(), isEmriId: kimlik.optional() })
  .refine((x) => (x.konumId === undefined) !== (x.isEmriId === undefined), { message: 'Fason kutusu ya da fason işi verilmeli.', path: ['konumId'] });
export const fasonIsleriCevabi = z.object({
  isler: z.array(z.object({
    isEmriId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), adim: z.string().nullable(),
    gonderilen: z.number().int(), donen: z.number().int(), hurda: z.number().int(),
    donenKart: z.object({ malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable() }),
    statulu: z.boolean(),
    // 3708: rotadaki kontrol türüne göre dönüş yolu: GKK karantinası, yalnız adet ve hasar ya da sonraki firmaya aktarım.
    donusYolu: z.enum(['gkk', 'adet-hasar', 'aktarim']),
    // Aktarım yolunda parçanın gideceği firma (sonraki fason adımın firması); başka yolda boş.
    sonrakiFirma: z.string().nullable().optional(),
    // 4298: emrin kontrol modeli; 'rota' emirde dönüş her zaman TMI girişidir (aktarım yok).
    kontrolModeli: z.enum(KONTROL_MODELLERI).optional(),
    // 4298 (madde 9): ardılı GKK olmayan dönüş sonraki fasonun firmasına doğrudan sevk edilebiliyorsa o firma; değilse boş.
    dogrudanSevkFirmasi: z.string().nullable().optional(),
    // 5526: rotada firmada kaynağında muayene varsa firmada duran kabul edilmiş, ret edilmiş ve kararı beklenen adet; yoksa boş.
    muayene: z.object({ kabul: z.number().int(), ret: z.number().int(), bekleyen: z.number().int() }).optional(),
  })),
});
export type FasonIsleriCevabi = z.output<typeof fasonIsleriCevabi>;
// 3708: kaynağında muayene (sonraki adım fason) ve kontrolsüz geçişte fason adımı, parçanın firmadan doğrudan sonraki firmaya gittiği
// aktarım kaydıyla kapanır; stok hareketi yoktur. Hedef firma sonraki fason adımının firmasıdır (sunucu rotadan okur).
export const fasonAktarimGovdesi = z.object({
  isEmriId: kimlik,
  saglamAdet: z.number().int().min(0).max(1_000_000),
  hurdaAdet: z.number().int().min(0).max(1_000_000),
  malzemeler: z.array(fasonMalzemeCevabi).max(50).optional(),
}).strict();
export type FasonAktarimGovdesi = z.input<typeof fasonAktarimGovdesi>;
export const fasonAktarimCevabi = z.object({ aktarimId: z.number().int(), uyarilar: z.array(z.string()).optional() });
// 4560 D3 (tur 2 a): hizmet siparişi olmadan yazılmış fason dönüşleri ("Sipariş bağı bekliyor") ve sonradan bağlama.
export const siparisBagiBekleyenlerCevabi = z.object({
  satirlar: z.array(z.object({
    satirId: z.number().int(), malKabulId: z.number().int(), malKabulNo: z.string(), zaman: zamanSemasi,
    isEmriId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), firmaId: z.number().int().nullable(), firmaAdi: z.string().nullable(),
    malzeme: z.object({ malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable() }),
    miktar: z.string(),
    // Bağlanabilecek açık hizmet sipariş satırları: işin firmasının, ya işe bağlı ya işsiz (3990); 3712 farklı kartta onay ister.
    adaylar: z.array(z.object({
      siparisSatirId: z.number().int(), siparisNo: z.string(), kalemAdi: z.string(), kalanMiktar: z.string(), birim: z.string(),
      isineBagli: z.boolean(), farkliKart: z.boolean(),
    })),
  })),
});
export type SiparisBagiBekleyenlerCevabi = z.infer<typeof siparisBagiBekleyenlerCevabi>;
export const siparisBagiGovdesi = z.object({
  siparisSatirId: kimlik,
  // 3712: dönen kart siparişin işlediği parçadan farklıysa kabuldeki gibi onay gerekir.
  farkliKartOnayi: z.boolean().optional(),
  // 4828: sipariş birimindeki teslim; kartta dönüşüm yoksa gerekir.
  siparisMiktari: miktarSemasi.optional(),
}).strict();
export type SiparisBagiGovdesi = z.input<typeof siparisBagiGovdesi>;
export const siparisBagiCevabi = z.object({ satirId: z.number().int(), siparisSatirId: z.number().int() });
// 4820: siparişi aşan ya da belgede kopya görünen kalem ONAY_GEREKLI cevabının ayrıntısında döner; miktarlar sipariş birimindedir.
// fazla null: sipariş aşılmadı, yalnız kopya. tekrar: aynı lot ve aynı miktar birden çok satırda.
export const kabulAsimi = z.object({
  siparisSatirId: z.number().int(), siparisNo: z.string().nullable(), kalemAdi: z.string(), birim: z.string(),
  siparis: ondalikMetinSemasi, onceki: ondalikMetinSemasi, simdiki: ondalikMetinSemasi, fazla: ondalikMetinSemasi.nullable(), tekrar: z.boolean(),
});
export type KabulAsimi = z.output<typeof kabulAsimi>;
export const kabulAsimiAyrintisi = z.object({ kabulAsimi: z.array(kabulAsimi).min(1) });
// Kişinin onayladığı fazla; kabul anında fazla bundan büyükse yeniden sorulur.
export const asimOnayi = z.object({ siparisSatirId: kimlik, fazla: ondalikMetinSemasi.nullable(), tekrar: z.boolean() }).strict();
export type AsimOnayi = z.output<typeof asimOnayi>;
const asimOnaylari = z.array(asimOnayi).max(50).optional();
// 4927: siparişe bağlı olmayan satırın miktarı malzemenin bugüne dek en büyük kabulünün çok üstündeyse ONAY_GEREKLI ayrıntısında döner.
export const olagandisiMiktar = z.object({ malzemeId: z.number().int(), ad: z.string(), birim: z.string().nullable(), miktar: ondalikMetinSemasi, enBuyuk: ondalikMetinSemasi });
export type OlagandisiMiktar = z.output<typeof olagandisiMiktar>;
export const olagandisiMiktarAyrintisi = z.object({ olagandisiMiktar: z.array(olagandisiMiktar).min(1) });
export const miktarOnayi = z.object({ malzemeId: kimlik, miktar: ondalikMetinSemasi }).strict();
export type MiktarOnayi = z.output<typeof miktarOnayi>;
const miktarOnaylari = z.array(miktarOnayi).max(50).optional();
// 5416: malı kim getirdi. Kabulü durdurmaz, boş olabilir; araç ve şoför yalnız bizim aldığımız malda, o da isteğe bağlı.
const getirenAlanlari = { getiren: TASIMA.nullable().optional(), getirenAracId: kimlik.nullable().optional(), getirenSoforKisiId: kimlik.nullable().optional() };
export const malKabulGovdesi = z.object({
  tur: z.enum(MAL_KABUL_TURLERI),
  irsaliyeNo: bosOlabilir(30),
  // 3142: irsaliyenin üstündeki tarih; mal kabul zamanından ayrıdır, boş olabilir.
  irsaliyeTarihi: tarihSemasi.nullable().optional(),
  satirlar: z.array(malKabulSatirGirdisi.extend({ miktar: sifirOlabilirMiktar }).refine((s) => Number(s.miktar) > 0 || (s.fasonIsi?.hasarAdet ?? 0) > 0, { message: 'Miktar sıfırdan büyük olmalı.', path: ['miktar'] }))
    .min(1, 'En az bir satır girin.').max(50),
  // 4892: iadeyi gönderen müşteri; yalnız müşteri iadesinde ve orada zorunlu.
  musteriFirmaId: kimlik.optional(),
  // 5459: hem bizim hem müşterinin malı olabilen kartta kimin malzemesi (null: bizim). Yalnız "Diğer" girişinde.
  sahipFirmaId: kimlik.nullable().optional(),
  // Fason konumunda giden yetmezse onayla eksiye düşülür (çıkıştaki gibi).
  eksiOnay: z.boolean().optional(),
  // 3091 a: form taslaktan devam ettiyse ya da taslağı kendisi yazdıysa kişinin taslağı aynı işlemde silinir.
  taslakSil: z.boolean().optional(),
  asimOnayi: asimOnaylari,
  miktarOnayi: miktarOnaylari,
  ...getirenAlanlari,
});
export type MalKabulGovdesi = z.input<typeof malKabulGovdesi>;

// ---- Depo sevk (944, 957 a, 966 b) ------------------------------------------------------------------------------------
// Sevkiyatın tetiklediği gidişler son çıkış, gelişler kabul bekler. Kabul mal kabul belgesiyle yapılır (satır `sevkKalemiId` taşır);
// çıkış bu listeden: ürün sevk çıkışıyla düşer, fason gidişi yarı parçayı firmanın fason konumuna taşır ve gidiş kaydını emre yazar.
export const DEPO_SEVK_ISI = ['cikis', 'kabul'] as const;
export const depoSevkSatiri = z.object({
  kalemId: z.number().int(), is: z.enum(DEPO_SEVK_ISI), kaynak: KALEM_KAYNAGI,
  uretimEmriId: z.number().int().nullable(), emirNo: z.string().nullable(), isEmriId: z.number().int().nullable(), opNo: z.number().int().nullable(),
  malzemeId: z.number().int().nullable(), malzemeAd: z.string().nullable(), adet: ondalikMetinSemasi.nullable(), kabulAdet: ondalikMetinSemasi.nullable(),
  firmaId: z.number().int().nullable(), firmaAd: z.string().nullable(), tasima: TASIMA,
  // Tetik zamanı; firma taşımasında serbest bırakma zamanı.
  tetiklendi: zamanSemasi, erken: z.boolean(),
  // Sipariş satırı (alım) ya da fason işi: mal kabul satırını önceden doldurmak için.
  siparisSatirId: z.number().int().nullable(),
  // 5588: malzeme alımının mal bekleyen sipariş satırları; mal kabul bunlarla dolar.
  siparisSatirIdleri: z.array(z.number().int()).optional(),
  // Miktarın birimi (kart birimi); kartı ya da birimi yoksa null. 4935: çıkışta yazılan miktarın kuralı buna bağlıdır.
  birim: z.string().nullable().optional(),
  // 4708: gidişi zaten yazılmış fason kalemi (çıkışı geri alınmış); adedi kayıttadır, çıkışta değişmez.
  adetSabit: z.boolean().optional(),
  // 4731: üretim emri olmayan fason gönderiminin dönüşü (mal kabul satırı firmadaki parçayla dolar) ve depodan çıkacak gidişi.
  emirsizDonus: z.object({ konumId: z.number().int(), partiId: z.number().int().nullable(), siparisNo: z.string().nullable() }).optional(),
  emirsizGidis: z.object({ konumKod: z.string().nullable() }).optional(),
  // 5416: gidişin neyi, kimden beklediği; beklenen yoksa null. Satır yine gönderilir.
  neden: z.string().nullable().optional(),
  // 5455: fason gidiş ve dönüşünde parçanın hangi operasyondan çıktığı.
  parcaHali: fasonParcaHaliSemasi.optional(),
});
export type DepoSevkSatiri = z.output<typeof depoSevkSatiri>;
export const depoSevkCevabi = z.object({ satirlar: z.array(depoSevkSatiri) });
export type DepoSevkCevabi = z.output<typeof depoSevkCevabi>;
// 4699, 4708, 4746: fason gidişinde ve ürün çıkışında çıkacak adet (gidecekten az olabilir, kalan sonraki çıkıştır); verilmezse o an
// gidecek adet yazılır. 4935: stoktan giden sipariş kaleminde de az yazılabilir; birimi adet değilse en çok üç ondalıkla (stoğun duyarlığı).
// Öteki kalemler bölünmez; farklı adet reddedilir. fazlaOnayi: çıkan adet satış siparişini aşıyorsa görülen fazla (4819).
const cikisAdedi = z.number().positive().max(99_999_999_999).refine((x) => Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-4 && Math.round(x * 1000) > 0, 'Miktar en çok üç ondalık olabilir.').optional();
export const depoCikisGovdesi = z.object({
  adet: cikisAdedi,
  fazlaOnayi: fazlaSevkOnayi,
  // 4935: firmanın aldığı kalemde kontrol listesi çıkışla birlikte yazılır; verilmezse çıkış durmaz, listesi doldurulmamış diye işaretlenir.
  kontrol: kontrolDoldurma.optional(),
}).strict().optional();
export type DepoCikisGovdesi = z.input<typeof depoCikisGovdesi>;
// Erken çıkışta (945 a) stok yetmezse çıkış durmaz: eldeki kadar çıkar, eksik uyarıyla döner. Erken olmayanda eksik reddedilir.
export const depoCikisCevabi = z.object({ kalemId: z.number().int(), hareketIdler: z.array(z.number().int()), uyarilar: z.array(z.string()).optional() });
export type DepoCikisCevabi = z.output<typeof depoCikisCevabi>;
// 5416: gönderim araç planını beklemez. Hedef bırakılmamış gidişin anahtarı (birak) ya da bırakılmış kalemdir (kalemId). gorulenIsId: pencerenin
// gösterdiği sevkiyat işi; arada değiştiyse yazılmaz. 'plana-birak' stok yazmaz, kalem Araç planı'nda araç bekler.
const GONDERIM_HEDEFI_TEK = 'Gönderilecek kalem seçilmeli.';
const gonderimHedefi = { birak: z.string().regex(/^(kalem|fason):[1-9]\d{0,9}$/, 'Kalem anahtarı okunamadı.').optional() };
export const depoGonderimSorgusu = z.object({ ...gonderimHedefi, kalemId: kimlik.optional() }).refine((g) => (g.birak === undefined) !== (g.kalemId === undefined), GONDERIM_HEDEFI_TEK);
export const depoGonderimGovdesi = z.object({
  ...gonderimHedefi, kalemId: kimlik.optional(), gorulenIsId: kimlik.nullable().optional(), tasima: TASIMA, eylem: z.enum(['gonder', 'plana-birak']), aracId: kimlik.optional(), soforKisiId: kimlik.optional(),
  adet: cikisAdedi, fazlaOnayi: fazlaSevkOnayi, kontrol: kontrolDoldurma.optional(),
}).strict().refine((g) => (g.birak === undefined) !== (g.kalemId === undefined), GONDERIM_HEDEFI_TEK);
export type DepoGonderimGovdesi = z.input<typeof depoGonderimGovdesi>;
export const depoGonderimBilgisi = z.object({
  // Önceden seçilen taşıma ve seçeni; bırakılmamış kalemde null.
  tasima: TASIMA.nullable(), secen: z.object({ yer: SON_YAZAN_YERI, zaman: zamanSemasi, kisiAd: z.string().nullable() }).nullable(),
  // firmaEngeli: kalem işinden ayrılamıyorsa nedeni; bizdeKalir: "Bizim araç" gönderimde yük plandaki aracında kalır (başka araç seçilirse ayrılır).
  is: z.object({
    id: z.number().int(), tarih: tarihSemasi, belgeNo: z.string().nullable(), arac: z.object({ id: z.number().int(), ad: z.string(), plaka: z.string().nullable() }).nullable(), sofor: z.object({ id: z.number().int(), ad: z.string() }).nullable(), onayli: z.boolean(),
    firmaEngeli: z.string().nullable(), bizdeKalir: z.boolean(),
  }).nullable(),
  araclar: z.array(z.object({ id: z.number().int(), ad: z.string(), plaka: z.string().nullable() })),
  // Kontrol listesi yalnız yükü araç planında olmayan gönderimde sorulur; planlı yükünki durakta doldurulur.
  maddeler: z.array(kontrolMaddesiSemasi),
  // 5415: fasona gidecek parçanın depo teslim almadan istasyonda duranı; yoksa null. alir: kişi istasyondakini aynı gönderimde teslim alabilir.
  // siralar: gidişin parçayı alacağı yerler sırasıyla; birleştirmede dal başına bir sıradır, bir adet her daldan bir parça alır.
  teslim: z.object({
    alir: z.boolean(), siralar: z.array(z.array(z.object({ istasyonda: z.boolean(), adet: z.number().int() }))), yerler: z.array(z.object({ yer: z.string(), adet: z.number().int(), birakan: z.string().nullable() })),
  }).nullable(),
  // 5464: ilk operasyonu fason olan işte parçanın yerine giden malzemeler, `adet` kadar gidiş için. yer null: işe elle verilmiş malzeme.
  // yeten: malzemesi boşta olan adet. kirmizi, bekleyen: en az bir adetlik gidemeyen malzeme; eksiği o açıklıyorsa gönderim yazılmaz (5432).
  malzemeler: z.array(z.object({
    malzemeId: z.number().int(), ad: z.string().nullable(), birim: z.string().nullable(), adet: z.number().int(), miktar: ondalikMetinSemasi,
    yeten: z.number().int(), kirmizi: ondalikMetinSemasi, bekleyen: ondalikMetinSemasi,
    yerler: z.array(z.object({ yer: z.string().nullable(), parti: z.string().nullable(), miktar: ondalikMetinSemasi })),
  })).optional(),
});
export type DepoGonderimBilgisi = z.output<typeof depoGonderimBilgisi>;
// 5416: araç, şoför ve onayla gönderim. Satırlar tek işlemde gider: biri gönderilemezse hiçbiri yazılmaz. surum: pencerenin gördüğü gün planı.
const gonderimHedefiAnahtari = (s: { birak?: string | undefined; kalemId?: number | undefined }): string => s.birak ?? `kalem:${String(s.kalemId)}`;
export const araclaGonderimGovdesi = z.object({
  tarih: tarihSemasi, aracId: kimlik, soforKisiId: kimlik, cikisSaati: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Saat SS:DD biçiminde olmalı.').nullable(), surum: kimlik.nullable(), yeniSefer: z.boolean(),
  satirlar: z.array(z.object({ ...gonderimHedefi, kalemId: kimlik.optional(), gorulenIsId: kimlik.nullable(), adet: cikisAdedi }).strict()
    .refine((g) => (g.birak === undefined) !== (g.kalemId === undefined), GONDERIM_HEDEFI_TEK)).min(1, 'Gönderilecek satır seçin.').max(EN_COK_ARACLA, `Bir seferde en çok ${String(EN_COK_ARACLA)} satır gönderilir.`)
    .refine((l) => new Set(l.map(gonderimHedefiAnahtari)).size === l.length, 'Aynı satır iki kez seçilmiş.'),
  fazlaOnayi: fazlaSevkOnayi,
}).strict();
export type AraclaGonderimGovdesi = z.input<typeof araclaGonderimGovdesi>;
export type AraclaGonderimKomutu = z.output<typeof araclaGonderimGovdesi>;
export const araclaGonderimCevabi = z.object({ kalemIdler: z.array(z.number().int()), uyarilar: z.array(z.string()).optional() });
export type AraclaGonderimCevabi = z.output<typeof araclaGonderimCevabi>;
// Ret ayrıntısı: satırların nedeni (sira gövdedeki yeridir) ya da aracın nedeni; aracın nedeni hiçbir satırı suçlamaz.
export const araclaGonderimReddi = z.object({ satirlar: z.array(z.object({ sira: z.number().int(), neden: z.string() })), arac: z.string().nullable() });
export type AraclaGonderimReddi = z.output<typeof araclaGonderimReddi>;
// 4731: üretim emri olmayan parçayı fasona gönderme. Gidiş ve beklenen dönüş birlikte açılır; firma alırsa stok hemen, biz götürürsek araç
// yüklenince firmanın fason konumuna geçer. Dönüş günü ve hizmet sipariş satırı boş olabilir.
export const emirsizFasonGovdesi = z.object({
  malzemeId: kimlik, partiId: kimlik.nullable().optional(), konumId: kimlik, firmaId: kimlik, miktar: miktarSemasi,
  islem: z.string().trim().min(1, 'Yapılacak işlemi yazın.').max(200), donusTarihi: tarihSemasi.nullable().optional(), tasima: TASIMA, siparisSatirId: kimlik.optional(),
}).strict();
export type EmirsizFasonGovdesi = z.input<typeof emirsizFasonGovdesi>;
export type EmirsizFasonKomutu = z.output<typeof emirsizFasonGovdesi>;
export const emirsizFasonCevabi = z.object({ kalemId: z.number().int(), donusKalemId: z.number().int(), hareketIdler: z.array(z.number().int()), uyarilar: z.array(z.string()).optional() });
export type EmirsizFasonCevabi = z.output<typeof emirsizFasonCevabi>;
// Gönderme penceresinin seçenekleri: malzemenin fasona çıkabileceği yerler, fason firmaları ve açık hizmet sipariş satırları.
export const emirsizFasonSecenekleriSorgusu = z.object({ malzemeId: kimlik }).strict();
export const emirsizFasonSecenekleriCevabi = z.object({
  birim: z.string().nullable(),
  yerler: z.array(z.object({ konumId: z.number().int(), konumKod: z.string(), partiId: z.number().int().nullable(), lotNo: z.string().nullable(), miktar: ondalikMetinSemasi })),
  firmalar: z.array(z.object({ id: z.number().int(), ad: z.string() })),
  siparisler: z.array(z.object({ siparisSatirId: z.number().int(), firmaId: z.number().int(), siparisNo: z.string(), kalemAdi: z.string(), kalan: ondalikMetinSemasi, birim: z.string() })),
});
export type EmirsizFasonSecenekleriCevabi = z.output<typeof emirsizFasonSecenekleriCevabi>;
// Mal kabulde aynı parçadan firmada birden çok gönderim varsa 409 ayrıntısı: kişi hangisinin döndüğünü seçer.
export const emirsizDonusSecenekleri = z.object({
  alan: z.string(),
  kalemler: z.array(z.object({ kalemId: z.number().int(), islem: z.string(), kalan: ondalikMetinSemasi, birim: z.string().nullable(), gonderildi: zamanSemasi, siparisSatirId: z.number().int().nullable() })),
});
export type EmirsizDonusSecenekleri = z.output<typeof emirsizDonusSecenekleri>;
// Firmada hurda ya da kayıp: beklenen dönüşün gelmeyecek kısmı fire çıkışıyla düşer; kalanı biten dönüş kapanır. kalan: hâlâ beklenen miktar.
export const fasonHurdaGovdesi = z.object({ miktar: miktarSemasi, neden: z.string().trim().min(3, 'Neden en az 3 karakter olmalı.').max(120) }).strict();
export type FasonHurdaGovdesi = z.input<typeof fasonHurdaGovdesi>;
export const fasonHurdaCevabi = z.object({ kalemId: z.number().int(), hareketId: z.number().int(), kalan: ondalikMetinSemasi });
export type FasonHurdaCevabi = z.output<typeof fasonHurdaCevabi>;
// Düzeltmede sıfır miktar o kalemin gelmediğidir; satırsız ya da hepsi sıfır düzeltme belgeyi tamamen iptal eder.
export const malKabulDuzeltGovdesi = z.object({
  satirlar: z.array(malKabulSatirGirdisi.extend({ miktar: sifirOlabilirMiktar })).max(50),
  // 4892: verilmezse düzeltilen belgenin müşterisi kalır; müşterisi yazılmamış eski iadede zorunludur.
  musteriFirmaId: kimlik.optional(),
  // 5459: verilmezse düzeltilen belgenin sahibi kalır.
  sahipFirmaId: kimlik.nullable().optional(),
  eksiOnay: z.boolean().optional(),
  asimOnayi: asimOnaylari,
  miktarOnayi: miktarOnaylari,
  // 5416: getiren verilmezse düzeltilen belgedeki kalır.
  ...getirenAlanlari,
});
export type MalKabulDuzeltGovdesi = z.input<typeof malKabulDuzeltGovdesi>;

// 4892: müşteri iadesinin geldiği sevk çıkışı. Lot başına tek harekettir; iki lottan çıkan sevk iki satırdır. iadeEdilen: geri alınmamış
// önceki iadeler, kalan: en çok iade alınabilecek miktar. musteriBelli false: sevk kişi eliyle yazılmış, müşterisi kayıtta yok.
export const iadeSevki = z.object({
  hareketId: z.number().int(), zaman: zamanSemasi, miktar: ondalikMetinSemasi, iadeEdilen: ondalikMetinSemasi, kalan: ondalikMetinSemasi,
  partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), parcaRevizyonu: z.string().nullable(), sonKullanma: z.string().nullable(),
  uretimEmriId: z.number().int().nullable(), emirNo: z.string().nullable(), siparisNo: z.string().nullable(), irsaliyeNo: z.string().nullable(), musteriBelli: z.boolean(),
});
export type IadeSevki = z.output<typeof iadeSevki>;
// duzeltilenId: düzeltilen iade belgesi; kendi miktarı kalandan düşülmez. sinirda: daha eski sevkler listeye sığmadı.
export const iadeSevkleriSorgusu = z.object({ malzemeId: kimlik, firmaId: kimlik, duzeltilenId: kimlik.optional() });
export const iadeSevkleriCevabi = z.object({ satirlar: z.array(iadeSevki), sinirda: z.boolean() });
export type IadeSevkleriCevabi = z.output<typeof iadeSevkleriCevabi>;
// 4892: müşterinin açık şikâyeti (Kalite Merkezi uygunsuzluğu). musteriBelli false: kayıtta müşteri yazmaz, kişi tanımından tanır.
export const iadeSikayeti = z.object({
  kimlik: z.string(), no: z.string(), tarih: z.string().nullable(), parcaNo: z.string().nullable(), miktar: z.number().nullable(), tanim: z.string(), musteriBelli: z.boolean(),
});
export type IadeSikayeti = z.output<typeof iadeSikayeti>;
export const iadeSikayetleriSorgusu = iadeSevkleriSorgusu;
export const iadeSikayetleriCevabi = z.object({ satirlar: z.array(iadeSikayeti) });
export type IadeSikayetleriCevabi = z.output<typeof iadeSikayetleriCevabi>;
export const iadeBilgisi = z.object({
  neden: z.enum(IADE_NEDENLERI), aciklama: z.string().nullable(), sevk: iadeSevki.nullable(),
  // Seçilmiş şikâyet; kabulün kendi açtığı uygunsuzluk burada yazmaz.
  sikayet: z.object({ kimlik: z.string(), no: z.string() }).nullable().optional(),
});
export type IadeBilgisi = z.output<typeof iadeBilgisi>;
export const malKabulOzeti = z.object({
  id: z.number().int(),
  no: z.string(),
  tur: z.enum(MAL_KABUL_BELGE_TURLERI),
  irsaliyeNo: z.string().nullable(),
  irsaliyeTarihi: tarihSemasi.nullable(),
  zaman: zamanSemasi,
  kisiAd: z.string().nullable(),
  satirSayisi: z.number().int(),
  farkSayisi: z.number().int(),
  duzeltilenId: z.number().int().nullable(),
  duzeltenId: z.number().int().nullable(),
  // 3129: belgedeki ayrı malzeme sayısı (başlangıç stoğu listesi). Başka modülün fikstürleri alanı bilmez.
  malzemeSayisi: z.number().int().optional(),
  // 4892: iadeyi gönderen müşteri; öteki türlerde ve önceki iadelerde null. Yalnız belge ayrıntısı ve yazma cevabı doldurur.
  musteri: z.object({ id: z.number().int(), ad: z.string() }).nullable().optional(),
  // 5459: partilerin sahibi müşteri; bizimse null. Yalnız belge ayrıntısı doldurur, adı yalnız müşterileri okuyana gelir.
  sahip: z.object({ id: z.number().int(), ad: z.string().nullable() }).nullable().optional(),
  // 5416: malı kim getirdi; yazılmadıysa null. Yalnız belge ayrıntısı ve yazma cevabı doldurur.
  getiren: z.object({
    kim: TASIMA, arac: z.object({ id: z.number().int(), ad: z.string(), plaka: z.string().nullable() }).nullable(), sofor: z.object({ id: z.number().int(), ad: z.string() }).nullable(),
  }).nullable().optional(),
});
export type MalKabulOzeti = z.output<typeof malKabulOzeti>;
export const malKabulSatiri = z.object({
  sira: z.number().int(),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  sayilanMiktar: ondalikMetinSemasi,
  partiId: z.number().int().nullable(),
  partiEtiketi: z.string().nullable(),
  partiBelgeleri: z.array(partiBelgesi),
  // Saf hizmet satırı stok yazmaz: konum ve hareket boştur.
  konumKod: z.string().nullable(),
  hareketId: z.number().int().nullable(),
  siparisSatirId: z.number().int().nullable(),
  // hizmetMalzemeId: sipariş satırının hizmet kartı; düzeltmede satır yeniden kurulurken gerekir.
  // emirsizDonus: satır emirsiz gönderimin dönüşüdür (4731); düzeltme aynı gönderime bağlı kalır.
  fason: z.object({
    malzemeId: z.number().int(), malzemeAd: z.string().nullable(), miktar: ondalikMetinSemasi, konumId: z.number().int(), konumKod: z.string(), hareketId: z.number().int(), hizmetMalzemeId: z.number().int().nullable(),
    emirsizDonus: z.object({ kalemId: z.number().int(), partiId: z.number().int().nullable() }).optional(),
  }).nullable(),
  logoDurumu: z.enum(LOGO_ESLESME_DURUMLARI),
  logoIrsaliyeSatirNo: z.number().int().nullable(),
  logoIrsaliyeMiktari: ondalikMetinSemasi.nullable(),
  // 1246: kartı GKK isteyen satın alma satırı karantinaya karar bekliyor girer; kararı giriş kontrolü verir.
  gkk: z.boolean(),
  // 4682 b: onaydan sonra konacağı raf (yalnız GKK satırında seçilebilir).
  hedefKonum: z.object({ konumId: z.number().int(), kod: z.string() }).nullable(),
  // 4892: yalnız müşteri iadesinde dolu; önceki iade belgelerinde null.
  iade: iadeBilgisi.nullable().optional(),
  // 4827: fason dönüşünde firmada görünenden çok girilip bildirilen adet; stoğa girmemiştir. Bildirim yoksa null.
  fazlaBildirimi: z.number().int().nullable().optional(),
  // 4827: satırın sipariş kaleminin (siparişe bağlanmamış fason dönüşünde işinin) bugünkü fazlası; düzeltilmiş belgede null.
  fazla: fazlaOzeti.nullable().optional(),
  fasonIsEmriId: z.number().int().nullable().optional(),
});
// Başlangıç stoğu belgesinde dosya adı ve tabloda yapılan düzeltmeler (3129); öbür türlerde null.
export const malKabulAyrintiCevabi = z.object({ belge: malKabulOzeti, satirlar: z.array(malKabulSatiri), baslangic: z.lazy(() => baslangicBilgisi).nullable().optional() });
export type MalKabulAyrintiCevabi = z.output<typeof malKabulAyrintiCevabi>;
// Satın alma kabulünde seçilecek açık sipariş satırları (satın almanın `siparisSatirlari`; fiyatsız). Malzeme no kalem kataloğa
// bağlı değilse null: kart elle seçilir.
export const acikSiparisSatiri = z.object({
  id: z.number().int(),
  siparisNo: z.string(),
  talepNo: z.string(),
  tedarikciAdi: z.string(),
  malzemeId: z.number().int().nullable(),
  // Kartın türü; hizmetse satır fason dönüşü ya da saf hizmettir.
  malzemeTur: z.enum(MALZEME_TURLERI).nullable(),
  kalemAdi: z.string(),
  miktar: ondalikMetinSemasi,
  // Sipariş - net teslim, eksiye inmez; mal kabulde önerilen miktar budur.
  kalanMiktar: ondalikMetinSemasi,
  birim: z.string(),
  beklenenTeslim: z.string().nullable(),
  // 5416: siparişte yazılı getiren; seçilmediyse null.
  getiren: TASIMA.nullable().optional(),
  // 3332: kartın stok birimi ve sipariş birimiyle dönüşümü (stok kurallar malKabulDonusumu). Sipariş katsayısı 1 sipariş biriminin kaç
  // stok birimi olduğu, kgBasina stok biriminin kg'ı, parcaKg kg stoklu kartta bir parçanın kg'ı; bilinmeyen null. Kartsız satırda donusum null.
  stokBirimi: z.string().nullable().optional(),
  donusum: birimDonusumu.nullable().optional(),
  // Mal kabul araması: satırın üretim emri (talebin ya da kalemin kaynak talebinin emri; fason satırında iş emrinin emri) ve
  // emrin projesi; emirsiz satırda talebin kendi projesi (4615). Emre ve projeye bağlı olmayan satırda hepsi null. Sunucu hep yazar; seçimli
  // olmaları bu satırı kuran başka modül fikstürlerinin (plan) değişmemesi için.
  uretimEmriId: z.number().int().nullable().optional(),
  emirNo: z.string().nullable().optional(),
  projeId: z.number().int().nullable().optional(),
  projeAdi: z.string().nullable().optional(),
  // 2877: satırın fason iş emri (doluysa hizmet satırı fason dönüşüdür), sipariş verilirken yazılan parça revizyonu ve yürürlükteki
  // revizyon; uyuşmazlık ikisi de doluyken boşluk ve büyük-küçük harf gözetmeden farkta true, biri boşsa null.
  isEmriId: z.number().int().nullable().optional(),
  parcaRevizyonu: z.string().nullable().optional(),
  yururlukRevizyonu: z.string().nullable().optional(),
  revizyonUyusmuyor: z.boolean().nullable().optional(),
  // 3712: hizmet (fason) satırında işlenen parça; mal kabulde dönen kalem bununla eşleştirilir. Hizmet olmayan satırda null.
  uygulananMalzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string().nullable() }).nullable().optional(),
  // 5455: işlenen parçanın hangi operasyondan çıktığı; fason iş emri olmayan satırda alan gelmez.
  parcaHali: fasonParcaHaliSemasi.optional(),
  // Hizmet kartının adı; hizmet olmayan satırda null. kalemAdi talebi açanın serbest metnidir.
  hizmetAdi: z.string().nullable().optional(),
  // Fason hizmet satırının işi ve sayıları (bölünen işte partilerin toplamı); firmada, gidip dönmemiş adettir. İş emri olmayan satırda null.
  fasonIsi: z.object({
    emirNo: z.string(), opNo: z.number().int(), adim: z.string().nullable(), gonderilen: z.number().int(), cikacak: z.number().int(), donen: z.number().int(), hurda: z.number().int(), firmada: z.number().int(),
  }).nullable().optional(),
  // Satırın emri iptal edildi ve ihtiyacı başka emirde sürmüyor (birleşen emir iptal sayılmaz).
  emirIptal: z.boolean().optional(),
});
export type AcikSiparisSatiri = z.output<typeof acikSiparisSatiri>;
export const acikSiparisSatirlariCevabi = z.object({ satirlar: z.array(acikSiparisSatiri) });
export type AcikSiparisSatirlariCevabi = z.output<typeof acikSiparisSatirlariCevabi>;
export const malKabullerSorgusu = z.object({
  ...listeSorguAlanlari(['zaman', 'no']),
  tur: z.enum(MAL_KABUL_BELGE_TURLERI).optional(),
  logoDurumu: z.enum(LOGO_ESLESME_DURUMLARI).optional(),
  // 3129: yalnız asıl belgeler (iptal ve düzeltme kaydı olmayanlar).
  asil: z.literal('1').optional(),
  baslangic: zamanSemasi.optional(),
  bitis: zamanSemasi.optional(),
  metin: z.string().trim().max(30).optional(),
});
export type MalKabullerSorgusu = z.input<typeof malKabullerSorgusu>;
export const malKabullerCevabi = listeCevapSemasi(malKabulOzeti);
export type MalKabullerCevabi = z.output<typeof malKabullerCevabi>;

// Kart #1124: satın almanın sipariş panelindeki "Mal kabul: irsaliye girildi" satırı. Sipariş satırına bağlı, düzeltilmemiş
// mal kabul belgeleri; irsaliye tarihi belgenin kayıt zamanıdır (stokta ayrı irsaliye tarihi yoktur).
export const siparisIrsaliyeleriSorgusu = z.object({
  siparisSatirlari: z.string().regex(/^\d{1,10}(,\d{1,10}){0,199}$/, 'Virgülle ayrılmış sipariş satırı kimlikleri.')
    .transform((t) => [...new Set(t.split(',').map(Number))]).pipe(z.array(z.number().int().min(1).max(2147483647))),
});
export const siparisIrsaliyesi = z.object({
  siparisSatirId: z.number().int(), malKabulId: z.number().int(), malKabulNo: z.string(), irsaliyeNo: z.string().nullable(), zaman: zamanSemasi,
  // 3063 (3057 a): mal kabulün irsaliye belgeleri; dosya `/stok/mal-kabuller/:id/irsaliyeler/:belgeId`'den iner.
  belgeler: z.array(z.object({ id: z.number().int(), ad: z.string() })),
});
export type SiparisIrsaliyesi = z.output<typeof siparisIrsaliyesi>;
export const siparisIrsaliyeleriCevabi = z.object({ irsaliyeler: z.array(siparisIrsaliyesi) });
export type SiparisIrsaliyeleriCevabi = z.output<typeof siparisIrsaliyeleriCevabi>;

export const uretimGirisiGovdesi = z.object({ uretimEmriId: kimlik, malzemeId: kimlik, miktar: miktarSemasi, konumId: kimlik.optional() });
export type UretimGirisiGovdesi = z.input<typeof uretimGirisiGovdesi>;

// Emir tamamlama (EK "Stok ve tamamlama"): bitmiş emrin kalan sarfı en eski girişten düşülür, çıktısı üretim alanına girer.
// Önizleme ile komut aynı hesabı yapar; engel varsa komut reddeder. Çıktı emrin girilmemiş sağlam adedidir; `miktar` daha azını girer.
export const emirTamamlamaCevabi = z.object({
  emir: z.object({ id: z.number().int(), emirNo: z.string(), durum: z.string(), adet: z.number().int(), malzemeId: z.number().int(), malzemeAd: z.string().nullable() }),
  // girmeyen: SmartES'ten devreye alırken depoya girilmeyecek denen parça (4760). İsteğe bağlı: sunucu her zaman yazar.
  cikti: z.object({ girilen: z.string(), kalan: z.string(), girmeyen: z.number().int().optional() }),
  bilesenler: z.array(z.object({
    malzemeId: z.number().int(), malzemeAd: z.string().nullable(), hizmet: z.boolean(),
    brut: z.string(), verilen: z.string(), kalan: z.string(), mevcut: z.string(), eksik: z.string(),
    // 3437: bileşen alternatif kartla ikame edildiyse alınan ve istenen kartın kodu; ikame yoksa null. İsteğe bağlı: sunucu her zaman yazar.
    // 4143: ikame alternatif kartla kabul edildiyse kartın adı ve özeti (sipariş anındaki kopya); kartsızda null.
    ikame: z.object({ kod: z.string(), istenenKod: z.string(), kart: z.string().nullable().optional() }).nullable().optional(),
  })),
  engel: z.string().nullable(),
});
export type EmirTamamlamaCevabi = z.output<typeof emirTamamlamaCevabi>;
// `miktar: '0'` çıktı girmeden yalnız kalan sarfı yazar (sağlam adedi önceden girilmiş ya da hepsi fire olmuş emir).
export const emirTamamlaGovdesi = z.object({ miktar: sifirOlabilirMiktar.optional(), aciklama: bosOlabilir(200) });
export type EmirTamamlaGovdesi = z.input<typeof emirTamamlaGovdesi>;
export type EmirTamamlaKomutu = z.output<typeof emirTamamlaGovdesi>;

// ---- Taşıma, çıkış, sayım, geri alma -----------------------------------------------------------------------------------
// `partiId` verilmezse gözdeki tek parti kullanılır, birden çok parti varsa seçim istenir (DEP-23); null partisiz satırdır.
// 5415: yazılan işlem, sevkiyat alanına götürülmüş ve deponun teslim almadığı parçayı da azaltıyorsa sunucu ONAY_GEREKLI döner; onaylanan
// gövde goturulenOnayi ile yinelenir.
export const goturulenAyrintisi = z.object({ goturulen: z.object({ adet: z.number().int() }) });
export type GoturulenAyrintisi = z.infer<typeof goturulenAyrintisi>;
const goturulenOnayi = z.boolean().optional();
export const tasimaGovdesi = z.object({
  malzemeId: kimlik,
  kaynakKonumId: kimlik,
  partiId: buyukKimlik.nullable().optional(),
  hedefKonumId: kimlik,
  miktar: miktarSemasi,
  eksiOnay: z.boolean().optional(),
  goturulenOnayi,
  aciklama: bosOlabilir(200),
});
export type TasimaGovdesi = z.input<typeof tasimaGovdesi>;
// 4592: kabul alanındaki kullanılabilir lotun (serbest ya da şartlı) bakiye satırı rafa taşınır; kalite durumu aynı kalır, eksiye düşmez.
export const rafaYerlestirGovdesi = z.object({
  bakiyeId: kimlik,
  hedefKonumId: kimlik,
  miktar: miktarSemasi,
  aciklama: bosOlabilir(200),
});
export type RafaYerlestirGovdesi = z.input<typeof rafaYerlestirGovdesi>;
// Pencerenin bilgisi: lot, kabul alanı, kullanılabilir miktar (yoldaki teslime ayrılan düşülmüş) ve göz önerisi (DEP-34; yoksa null).
export const rafaYerlestirCevabi = z.object({
  bakiyeId: z.number().int(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  lotNo: z.string().nullable(), konumId: z.number().int(), konumKod: z.string(), kaliteDurumu: z.enum(KALITE_DURUMLARI), miktar: ondalikMetinSemasi,
  // 5440: istasyonda çalışan "Depo rafa koysun" ile bıraktı; depocu parçayı o istasyondan alır.
  birakanIstasyon: z.string().optional(),
  oneri: z.object({ konumId: z.number().int(), kod: z.string() }).nullable(),
  // 4682 b: mal kabulde seçilen hedef raf; `uygun` değilse (kapalı ya da türü değişmiş) öneriye dönülür. Diğer iki alan yalnız bilgidir:
  // rafta başka malzeme var, aynı lot iki kabulde farklı hedefle gelmiş (en yenisi geçerlidir).
  hedef: z.object({ konumId: z.number().int(), kod: z.string(), uygun: z.boolean(), baskaMalzemeVar: z.boolean(), farkliHedefVar: z.boolean() }).nullable(),
  // Rafa yerleştirilemiyorsa nedeni (kabul alanında değil, kalite kararı bekliyor, red); pencere düğmeyi kapatır.
  engel: z.string().nullable(),
  // 4682: lot rafa konmadan üretime de verilebilir (kabul alanında, serbest, statüsüz).
  uretimeVerilir: z.boolean(),
});
// 4682: kabul alanındaki lotu ilk hammadde adımında bekleyen açık emirler. Okumadır; teslim "Malzeme hazırla" ve teslim penceresiyle yapılır.
export const uretimeVerCevabi = z.object({
  partiId: z.number().int().nullable().optional(),
  bakiyeId: z.number().int(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(), birim: z.string().nullable(), lotNo: z.string().nullable(), konumKod: z.string(), miktar: ondalikMetinSemasi,
  engel: z.string().nullable(),
  emirler: z.array(z.object({
    emirId: z.number().int(), emirNo: z.string(), urun: z.string().nullable(), opNo: z.number().int(), istasyonAd: z.string().nullable(), teslim: z.string().nullable(),
    // eksik: adımın bu malzemeden bekleyeni; ayrilan: emre rezerve; verilebilecek: bu lottan verilebilen (başka emirlere ayrılan düşülür).
    eksik: ondalikMetinSemasi, ayrilan: ondalikMetinSemasi, verilebilecek: ondalikMetinSemasi,
    istek: z.object({ id: z.number().int(), no: z.string() }).nullable(),
    // Açık istek yokken adımın bu malzemeden başka kaç malzemesine de istek açılacağı.
    digerMalzeme: z.number().int(),
    engel: z.string().nullable(),
  })),
});
export type UretimeVerCevabi = z.output<typeof uretimeVerCevabi>;
export type RafaYerlestirCevabi = z.output<typeof rafaYerlestirCevabi>;
// 4746: depodaki emir parçasını (fasondan dönen, rafa konan) sıradaki adımın istasyonuna verme. Yol kimliği bakiye satırıdır; aynı satırda
// birden çok emrin parçası durabildiği için emir ayrıca verilir. Adım ve istasyon rotadan gelir, istemci göndermez.
export const parcaHazirlaSorgusu = z.object({ emir: kimlik });
export const parcaHazirlaCevabi = z.object({
  bakiyeId: z.number().int(), emirId: z.number().int(), emirNo: z.string(), malzemeAd: z.string().nullable(), lotNo: z.string().nullable(), yer: z.string(),
  kaliteDurumu: z.enum(KALITE_DURUMLARI), adet: ondalikMetinSemasi, opNo: z.number().int(), adimAd: z.string(), istasyonAd: z.string().nullable(), engel: z.string().nullable(),
});
export type ParcaHazirlaCevabi = z.output<typeof parcaHazirlaCevabi>;
export const parcaHazirlaGovdesi = z.object({ bakiyeId: kimlik, emirId: kimlik, adet: miktarSemasi, kaynakKimligi: z.string().trim().min(3).max(80) });
export type ParcaHazirlaGovdesi = z.input<typeof parcaHazirlaGovdesi>;
// Statü değişimi (#1108, STK-S1): aynı konumda kaynak statüden hedef statüye transfer hareketi; null serbesttir. Eksiye düşmez.
export const statuDegistirGovdesi = z.object({
  malzemeId: kimlik,
  konumId: kimlik,
  partiId: buyukKimlik.nullable(),
  kaynakStatuId: kimlik.nullable(),
  hedefStatuId: kimlik.nullable(),
  miktar: miktarSemasi,
  aciklama: bosOlabilir(200),
});
export type StatuDegistirGovdesi = z.input<typeof statuDegistirGovdesi>;
export type StatuDegistirKomutu = z.output<typeof statuDegistirGovdesi>;
// 5279: başka iş için istasyona getirilmiş hammadde gönderilirken ONAY_GEREKLI döner (ayrıntı `baskaIsAyrintisi`). Onay, kişinin gördüğü iş ve
// miktarlardır; o arada artmışsa yeniden sorulur. Açık işin depodaki lotu başka işe verilirken de sorulur (5594); stoktan düşerken eylem 'ver'dir.
// malzeme alanları yalnız sorulan malzeme birden çoksa dolar (sepet).
export const baskaIsPayi = z.object({ uretimEmriId: z.number().int(), emirNo: z.string(), miktar: ondalikMetinSemasi, birim: z.string().nullable(), malzemeId: z.number().int().optional(), malzemeAd: z.string().nullable().optional() });
export type BaskaIsPayi = z.output<typeof baskaIsPayi>;
export const baskaIsAyrintisi = z.object({ eylem: z.enum(['gonder', 'al', 'ver']), baskaIs: z.array(baskaIsPayi).min(1) });
export type BaskaIsAyrintisi = z.output<typeof baskaIsAyrintisi>;
export const baskaIsOnayi = z.array(z.object({ uretimEmriId: kimlik, miktar: miktarSemasi, malzemeId: kimlik.optional() }).strict()).min(1).max(50);
export type BaskaIsOnayi = z.input<typeof baskaIsOnayi>;
export const cikisGovdesi = z.object({
  malzemeId: kimlik,
  konumId: kimlik,
  partiId: buyukKimlik.nullable().optional(),
  miktar: miktarSemasi,
  cikisNedeni: z.enum(ELLE_CIKIS_NEDENLERI),
  uretimEmriId: kimlik.optional(),
  eksiOnay: z.boolean().optional(),
  aciklama: bosOlabilir(200),
  // Verilmezse serbest satırdan düşülür; red sevke uyarıyla çıkar, karar bekleyen çıkamaz (147 b).
  kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(),
  // İşlenmiş (hâlli) parçadan yalnız reddedileni, yalnız fire ile çıkar; ötekiler üretim sayımıyla düşer.
  statuId: kimlik.nullable().optional(),
  // 2099-5 a: SKT'si geçmiş lotun çıkış onayı; yalnız stok.skt-onayla taşıyan verir.
  sktOnay: z.boolean().optional(),
  goturulenOnayi,
  baskaIsOnayi: baskaIsOnayi.optional(),
});
export type CikisGovdesi = z.input<typeof cikisGovdesi>;
export const sayimGovdesi = z.object({
  konumId: kimlik,
  // Kör sayım (1279 a): beklenen miktar verilmezse sayan sistem miktarını görmeden saymıştır; sunucu kilit altında kendisi okur.
  // Verilirse arada stok değiştiyse 409 (DEP-16).
  // 4997: statü ve kalite verilmezse satır statüsüz serbesttir. İşlem görmüş ya da serbest olmayan satırda ve onunla karışabilen satırda ekranın
  // okuduğu miktar (kişiye gösterilmeden) zorunludur; gözden yola çıkmış parçası olan satırda yoldaki miktar da.
  okunanHareketId: z.number().int().nonnegative().optional(),
  satirlar: z.array(z.object({
    malzemeId: kimlik, partiId: buyukKimlik.nullable(), statuId: kimlik.nullable().optional(), kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(),
    beklenenMiktar: z.string().trim().regex(/^-?\d{1,11}(\.\d{1,3})?$/).optional(), beklenenYolda: z.string().trim().regex(/^\d{1,11}(\.\d{1,3})?$/).optional(),
    sayilanMiktar: sifirOlabilirMiktar,
  })).max(200),
  goturulenOnayi,
});
export type SayimGovdesi = z.input<typeof sayimGovdesi>;
export const geriAlGovdesi = z.object({ eksiOnay: z.boolean().optional(), aciklama: bosOlabilir(200) });
export type GeriAlGovdesi = z.input<typeof geriAlGovdesi>;
// Toplu geri alma: hepsi tek işlemde ya da hiçbiri.
export const topluGeriAlGovdesi = z.object({ hareketIdler: z.array(buyukKimlik).min(1).max(200), eksiOnay: z.boolean().optional(), aciklama: bosOlabilir(200) });
export type TopluGeriAlGovdesi = z.input<typeof topluGeriAlGovdesi>;
export type TopluGeriAlKomutu = z.output<typeof topluGeriAlGovdesi>;

// Yazma komutlarının ortak cevabı: yazılan hareketler (kimlikler) ve onaylı eksi olup olmadığı.
// uyari: karar bekleyen ya da red parça düşüldüyse kullanıcıya gösterilecek not (135, 147 b).
// uyariKalir: uyarı başka yerde okunmayan bir işi söyler (5488: uygunsuz olabilecek malzeme serbest girdi); kişi kapatana kadar ekranda durur.
export const hareketCevabi = z.object({ hareketIdler: z.array(z.number().int()), onayliEksi: z.boolean(), uyari: z.string().optional(), uyariKalir: z.literal(true).optional() });
export type HareketCevabi = z.output<typeof hareketCevabi>;
// 4638: mal kabulde emre ayrılan malzemenin Rezerve fişi (ayırma yoksa null); satır emir ve malzeme başına.
export const rezerveFisiOzeti = z.object({
  no: z.string(),
  satirlar: z.array(z.object({ uretimEmriId: z.number().int(), emirNo: z.string().nullable(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(), miktar: ondalikMetinSemasi, birim: z.string().nullable() })),
});
export type RezerveFisiOzeti = z.output<typeof rezerveFisiOzeti>;
// uyarilar: kayıt yazıldı ama kullanıcının bilmesi gereken bir eksik kaldı (4828: siparişe bağlanamayan fason dönüşü).
export const malKabulCevabi = z.object({
  belge: malKabulOzeti, hareketIdler: z.array(z.number().int()), rezerveFisi: rezerveFisiOzeti.nullable().optional(), uyarilar: z.array(z.string()).optional(),
  // 4827: girilenden azı işlenen fason dönüşleri; hepsi işlendiyse alan yoktur.
  fasonFazlalari: z.array(fasonFazlasiKalemi).optional(),
});
export type MalKabulCevabi = z.output<typeof malKabulCevabi>;
// farkSayisi: stoğa yazılan fark; onayaGiden: onay bekleyen fark (deponun eşiğini aşan, 1279 a; dört göz açıkken onay yetkilisinin kendi sayımı, 4815).
export const sayimCevabi = z.object({ hareketIdler: z.array(z.number().int()), farkSayisi: z.number().int(), onayaGiden: z.number().int() });
export type SayimCevabi = z.output<typeof sayimCevabi>;
export const SAYIM_FARKI_DURUMLARI = ['bekliyor', 'onaylandi', 'reddedildi'] as const;
export const SAYIM_FARKI_KAYNAKLARI = ['sayim', 'sifirlama'] as const;
export const SIFIRLAMA_NEDENLERI = ['kart_kapatilacak', 'kayip', 'hasarli', 'yanlis_giris'] as const;
export type SifirlamaNedeni = (typeof SIFIRLAMA_NEDENLERI)[number];
export const sayimFarki = z.object({
  id: z.number().int(), konumId: z.number().int(), konumKod: z.string(), depoId: z.number().int(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(),
  partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), sistemMiktar: ondalikMetinSemasi, sayilanMiktar: ondalikMetinSemasi,
  // Onayda stoğa yazılacak fark (sayılan - sistem); bugünkü bakiye sayımdan sonra değişmiş olabilir.
  fark: ondalikMetinSemasi, guncelMiktar: ondalikMetinSemasi, sayanKisiId: z.number().int(), sayanAd: z.string().nullable(), sayimZamani: zamanSemasi,
  durum: z.enum(SAYIM_FARKI_DURUMLARI), kararAd: z.string().nullable(), kararZamani: zamanSemasi.nullable(), kararNotu: z.string().nullable(),
  hareketId: z.number().int().nullable(), surum: surumSemasi,
  // 3417 a: farkın kaynağı (göz sayımı ya da kartı sıfırlama); sıfırlamanın nedeni ve onaylayana açıklaması. Sayımda ikisi de null.
  kaynak: z.enum(SAYIM_FARKI_KAYNAKLARI), neden: z.enum(SIFIRLAMA_NEDENLERI).nullable(), aciklama: z.string().nullable(),
  // 4745: kararı sayanın kendisi verdi (dört göz ayarı kapalıyken).
  dortGozsuz: z.boolean(),
  // Bekleyen farkın lotu açık bir üretim emrininse emrin numarası; emirsiz lotta, kapalı emirde ve karara bağlananda null.
  acikEmirNo: z.string().nullable(),
  // 5003: malzeme aynı gözde işlem görmüş ya da kalitesi serbest olmayan durumda da duruyor (yalnız bekleyen farkta); fazla onaylanmaz.
  baskaDurumda: z.boolean(),
  // 4997: sayılan satırın durumu (boş ve serbest: serbest stok); toplamı tutan fark yalnız reddedilir; notlar onaylayana (yalnız bekleyende).
  statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI), yalnizRet: z.boolean(),
  ayiranlar: z.array(z.object({ emirNo: z.string(), miktar: ondalikMetinSemasi })), notlar: z.array(z.string()),
});
export type SayimFarki = z.output<typeof sayimFarki>;
export const sayimFarklariCevabi = z.object({
  farklar: z.array(sayimFarki),
  // `stok.sayim-dort-goz` (4745): açıkken sayan kendi farkını karara bağlayamaz. Ekran içindir; ret sunucudadır.
  dortGoz: z.boolean(),
  esikler: z.array(z.object({ depoId: z.number().int(), depoKod: z.string(), depoAd: z.string(), esikYuzde: ondalikMetinSemasi, surum: surumSemasi })),
});
export type SayimFarklariCevabi = z.output<typeof sayimFarklariCevabi>;
export const sayimFarkiOnayGovdesi = z.object({ ...beklenenSurum, not: bosOlabilir(200) });
export type SayimFarkiOnayGovdesi = z.input<typeof sayimFarkiOnayGovdesi>;
export const sayimFarkiRedGovdesi = z.object({ ...beklenenSurum, neden: z.string().trim().min(1, 'Red nedeni yazın.').max(200) });
export type SayimFarkiRedGovdesi = z.input<typeof sayimFarkiRedGovdesi>;
export const sayimEsigiGovdesi = z.object({
  ...beklenenSurum, esikYuzde: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Eşik en çok iki ondalıklı yüzde olmalı (örnek: 2.5).')
    .refine((v) => Number(v) <= 100, 'Eşik 100\'ü aşamaz.'),
});
export type SayimEsigiGovdesi = z.input<typeof sayimEsigiGovdesi>;

// ---- Sayım ve düzeltme (3417 a) ---------------------------------------------------------------------------------------------
// Kartı sıfırla: malzemenin bütün bakiye satırları. Yalnız serbest (statüsüz, kalitesi serbest) satır sıfırlanır; statüdeki (emre ayrılmış),
// karantinadaki ya da red satır ve bekleyen farkı olan satır gösterilir ama gönderilmez. Serbest stoktan emre ayırma ya da açık "stoktan
// karşıla" isteği varken kart sıfırlanmaz.
export const SIFIRLAMA_ENGELLERI = ['statude', 'kalite', 'bekleyen_fark'] as const;
export const sifirlamaSatiri = z.object({
  konumId: z.number().int(), konumKod: z.string(), depoKod: z.string(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(),
  miktar: ondalikMetinSemasi, statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI), engel: z.enum(SIFIRLAMA_ENGELLERI).nullable(),
});
export type SifirlamaSatiri = z.output<typeof sifirlamaSatiri>;
export const sifirlamaAdaylariCevabi = z.object({
  malzemeId: z.number().int(), malzemeAd: z.string().nullable(), kod: z.string(), birim: z.string().nullable(),
  satirlar: z.array(sifirlamaSatiri),
  // Emirlere ayrılan (rezerve). Statüsüz ayırma serbest stoğun ayrılanıdır: varken kart sıfırlanmaz (önce ayırma kaldırılır).
  rezerveler: z.array(z.object({ uretimEmriId: z.number().int(), emirNo: z.string().nullable(), statuId: z.number().int().nullable(), miktar: ondalikMetinSemasi })),
  // Açık "stoktan karşıla" istekleri (talep numarası); biri bile varsa sıfırlama reddedilir.
  ayirmaIstekleri: z.array(z.object({ id: z.number().int(), talepNo: z.string(), miktar: ondalikMetinSemasi })),
});
export type SifirlamaAdaylariCevabi = z.output<typeof sifirlamaAdaylariCevabi>;
export const sifirlamaGovdesi = z.object({
  malzemeId: kimlik,
  neden: z.enum(SIFIRLAMA_NEDENLERI),
  aciklama: bosOlabilir(200),
  // Ekranda görülen miktar: arada değiştiyse 409 (sayımdaki beklenen miktar gibi).
  satirlar: z.array(z.object({ konumId: kimlik, partiId: buyukKimlik.nullable(), beklenenMiktar: z.string().trim().regex(/^-?\d{1,11}(\.\d{1,3})?$/) })).min(1).max(200),
});
export type SifirlamaGovdesi = z.input<typeof sifirlamaGovdesi>;
export type SifirlamaKomutu = z.output<typeof sifirlamaGovdesi>;
export const sifirlamaCevabi = z.object({ onayaGiden: z.number().int() });
export type SifirlamaCevabi = z.output<typeof sifirlamaCevabi>;
// Seçilenleri onayla: her fark kendi ara kaydında; biri reddedilirse ötekiler yazılır.
export const topluSayimOnayGovdesi = z.object({ farklar: z.array(z.object({ id: buyukKimlik, ...beklenenSurum })).min(1).max(200) });
export type TopluSayimOnayGovdesi = z.input<typeof topluSayimOnayGovdesi>;
export const topluSayimOnayCevabi = sayimFarklariCevabi.extend({
  sonuclar: z.array(z.object({ id: z.number().int(), tamam: z.boolean(), ileti: z.string().nullable() })),
});
export type TopluSayimOnayCevabi = z.output<typeof topluSayimOnayCevabi>;
// Son düzeltmeler: sayım fazlası ve eksiği hareketleri. Eşik içinde onaysız yazılan sayımın fark kaydı yoktur (kaynak sayım, onaylayan null).
export const SON_DUZELTME_GUNLERI = [7, 30, 90] as const;
// malzemeId (4470): malzeme içindeki Sayım sekmesi yalnız o malzemenin düzeltmelerini ister.
export const sonDuzeltmelerSorgusu = z.object({ gun: z.coerce.number<number>().int().refine((g) => (SON_DUZELTME_GUNLERI as readonly number[]).includes(g)).default(30), malzemeId: kimlik.optional() });
export const sonDuzeltmelerCevabi = z.object({
  satirlar: z.array(z.object({
    hareketId: z.number().int(), fisNo: z.string().nullable(), zaman: zamanSemasi, konumId: z.number().int(), konumKod: z.string(), malzemeId: z.number().int(),
    malzemeAd: z.string().nullable(), partiEtiketi: z.string().nullable(), fark: ondalikMetinSemasi, kaynak: z.enum(SAYIM_FARKI_KAYNAKLARI),
    neden: z.enum(SIFIRLAMA_NEDENLERI).nullable(), sayanAd: z.string().nullable(), onaylayanAd: z.string().nullable(), geriAlindi: z.boolean(),
    dortGozsuz: z.boolean(), statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI),
  })),
  // Liste en çok 500 satırdır; daha fazlası varsa true.
  kesildi: z.boolean(),
});
export type SonDuzeltmelerCevabi = z.output<typeof sonDuzeltmelerCevabi>;
// 4927: ham malzeme sayım formunun sütunları; satır göz, lot ve hâl başınadır. Emir, malzemeye ayrılmışsa yazar; bilinmeyen alan null.
export const sayimListesiCevabi = z.object({
  satirlar: z.array(z.object({
    parcaAdi: z.string().nullable(), raf: z.string(), miktar: ondalikMetinSemasi, malzemeCinsi: z.string(), olcu: z.string().nullable(), emirNo: z.string().nullable(),
    malKabulNo: z.string().nullable(), proje: z.string().nullable(), musteri: z.string().nullable(), birim: z.string().nullable(), lotNo: z.string().nullable(), stokKodu: z.string(),
  })),
});
export type SayimListesiCevabi = z.output<typeof sayimListesiCevabi>;

export const hareketlerSorgusu = z.object({
  ...listeSorguAlanlari(['zaman']),
  metin: z.string().trim().max(40).optional(),
  malzemeId: kimlik.optional(),
  konumId: kimlik.optional(),
  partiId: buyukKimlik.optional(),
  tur: z.enum(HAREKET_TURLERI).optional(),
  // 3129: girişin kaynağı. Mal kabul başlangıç stoğunu içermez; başlangıç stoğu geri almalarını da getirir.
  kaynak: z.enum(HAREKET_KAYNAKLARI).optional(),
  // 4600: Yapılanlar görünümü (Mal kabul, Sevk, Transfer, Malzeme akışı, Sayım).
  gorunum: z.enum(YAPILAN_GORUNUMLERI).optional(),
  uretimEmriId: kimlik.optional(),
  baslangic: zamanSemasi.optional(),
  bitis: zamanSemasi.optional(),
});
export type HareketlerSorgusu = z.input<typeof hareketlerSorgusu>;
export const hareketlerCevabi = listeCevapSemasi(hareket);
export type HareketlerCevabi = z.output<typeof hareketlerCevabi>;

export const sayfaSorgusu = z.object({ ...sayfaSorguAlanlari });

// Sunucunun gördüğü (dönüştürülmüş) komut tipleri.
export type MalKabulKomutu = z.output<typeof malKabulGovdesi>;
export type MalKabulDuzeltKomutu = z.output<typeof malKabulDuzeltGovdesi>;
export type RafAcKomutu = z.output<typeof rafAcGovdesi>;
export type RafDuzenleKomutu = z.output<typeof rafDuzenleGovdesi>;
export type MalzemeAyarKomutu = z.output<typeof malzemeAyarGovdesi>;
export type UretimGirisiKomutu = z.output<typeof uretimGirisiGovdesi>;
export type TasimaKomutu = z.output<typeof tasimaGovdesi>;
export type CikisKomutu = z.output<typeof cikisGovdesi>;
export type SayimKomutu = z.output<typeof sayimGovdesi>;
export type KonumlarListesi = z.output<typeof konumlarSorgusu>;
export type RaflarListesi = z.output<typeof raflarSorgusu>;
export type MalzemelerListesi = z.output<typeof malzemelerSorgusu>;
export type PartilerListesi = z.output<typeof partilerSorgusu>;
export type MalKabullerListesi = z.output<typeof malKabullerSorgusu>;
export type HareketlerListesi = z.output<typeof hareketlerSorgusu>;

// ---- Sepet, teslim ve fiş (DEP-40, DEP-41, DEP-54) ------------------------------------------------------------------------
// Sepet kişinindir. Kaynak konumu boş satır teslimde en eski girişten alınır; `mevcut` o kaynakta ya da depoda kullanılabilir miktardır.
// 4703: numarasız refakat kartının depodan verilecek kalanı; ihtiyacı bilinmeyen (reçetesiz emir, ikame) kartta alan gelmez.
export const kartKalani = z.object({ ihtiyac: ondalikMetinSemasi, kalan: ondalikMetinSemasi });
export type KartKalani = z.output<typeof kartKalani>;
export const sepetSatiri = z.object({
  id: z.number().int(),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  malzemeKod: z.string().nullable(),
  kaynakKonumId: z.number().int().nullable(),
  kaynakKonumKod: z.string().nullable(),
  partiId: z.number().int().nullable(),
  partiEtiketi: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  mevcut: ondalikMetinSemasi,
  eklenme: zamanSemasi,
  // Herkese sepet (Soru 133): satırın kartı ve hedefi (istasyon ya da konum); hedef sepete eklerken önerilir, Teslim et'te değişebilir.
  refakat: z.object({ id: z.number().int(), etiket: z.string() }).nullable().optional(),
  hedef: z.object({ konumId: z.number().int(), kod: z.string(), ad: z.string().nullable(), istasyonId: z.number().int().nullable() }).nullable().optional(),
  istekId: z.number().int().nullable().optional(),
  // 4703: yalnız kartla depodan alınan satırda; sepetteki miktar kalanı aşınca ekran uyarır, Teslim et geçer.
  kartKalani: kartKalani.optional(),
  birim: z.string().nullable().optional(),
  takip: takipEki.optional(),
});
export type SepetSatiri = z.output<typeof sepetSatiri>;
export const sepetCevabi = z.object({ satirlar: z.array(sepetSatiri) });
export type SepetCevabi = z.output<typeof sepetCevabi>;
export const sepetEkleGovdesi = z.object({
  malzemeId: kimlik, miktar: miktarSemasi, kaynakKonumId: kimlik.optional(), partiId: buyukKimlik.nullable().optional(),
  statuId: kimlik.nullable().optional(), refakatPartisiId: kimlik.nullable().optional(), hedef: z.union([z.object({ istasyonId: kimlik }).strict(), z.object({ konumId: kimlik }).strict()]).nullable().optional(),
  // 3924 a: teslim penceresinden sepete atılan satır isteği taşır; sepet isteğin istasyonuna teslim edilince istek o teslimle karşılanır.
  istekId: kimlik.nullable().optional(),
});
export type SepetEkleGovdesi = z.input<typeof sepetEkleGovdesi>;
export type SepetEkleKomutu = z.output<typeof sepetEkleGovdesi>;
// 4868: başka depocunun arabasındaki isteğe bağlı satırı alan, gördüğü sahibi yazar; satır o arada el değiştirdiyse alınmaz.
export const sepetDevralGovdesi = z.object({ kisiId: kimlik });
export type SepetDevralGovdesi = z.input<typeof sepetDevralGovdesi>;
export const sepetDegistirGovdesi = z.object({ miktar: miktarSemasi });
export type SepetDegistirGovdesi = z.input<typeof sepetDegistirGovdesi>;
// Taşı: satır başına hedef verilebilir; hedefi verilmeyen satır ortak hedefe gider. Her hedef için ayrı fiş yazılır.
export const teslimGovdesi = z.object({
  hedefKonumId: kimlik.optional(),
  satirHedefleri: z.array(z.object({ satirId: buyukKimlik, hedefKonumId: kimlik })).max(200).optional(),
  aciklama: bosOlabilir(200), eksiOnay: z.boolean().optional(),
}).refine((g) => g.hedefKonumId !== undefined || (g.satirHedefleri?.length ?? 0) > 0, { message: 'Teslim yerini seçin.', path: ['hedefKonumId'] });
export type TeslimGovdesi = z.input<typeof teslimGovdesi>;
// Sepetten Teslim et (Soru 133, herkes): her satır hedefine "yolda" teslim olur; hedefi verilmeyen satır kaydındaki hedefe gider.
// Kart, satırın kartıdır. Satır teslim açılınca sepetten düşer; açılamayan satır nedeniyle döner, sepette kalır.
export const sepetTeslimEtGovdesi = z.object({
  // miktar (1338 a, parçalı bırakma): verilmezse satırın tamamı gider; azsa kalan sepette kalır.
  satirlar: z.array(z.object({ satirId: buyukKimlik, hedef: z.union([z.object({ istasyonId: kimlik }).strict(), z.object({ konumId: kimlik }).strict()]).optional(), miktar: miktarSemasi.optional(), baskaIsOnayi: baskaIsOnayi.optional() })).min(1).max(200),
  aliciKodu: z.string().trim().min(1).max(80).nullable().optional(),
  kaynakKimligi: z.string().trim().min(3).max(120),
});
export type SepetTeslimEtGovdesi = z.input<typeof sepetTeslimEtGovdesi>;
export type SepetTeslimEtKomutu = z.output<typeof sepetTeslimEtGovdesi>;
// 2931 a, 2944, 4595 a: teslimle açılan refakat kayıtları (yalnız kimlik ve etiket); kâğıt isteğe bağlıdır. Yoksa alan gelmez.
// 4348 A1: `uyari` kart reçete dışı lotla açıldıysa (Uyarır ayarında) gönderene söylenen metindir.
export const acilanKart = z.object({
  id: z.number().int(), etiket: z.string(), uyari: z.string().optional(),
  // 4706: kart üretim lotunun malzeme kartıdır; ekran onu basar. Numarasız kartın kâğıdı kendiliğinden basılmaz.
  uretimLotu: z.literal(true).optional(),
}).strict();
export type AcilanKart = z.output<typeof acilanKart>;
export const sepetTeslimEtCevabi = z.object({
  teslimler: z.array(z.object({ satirId: z.number().int(), teslimNo: z.string() })),
  // baskaIs (5279): satır yalnız onay bekliyorsa; aynı satır bu işlerin onayıyla yeniden gönderilir.
  kalanlar: z.array(z.object({ satirId: z.number().int(), neden: z.string(), baskaIs: z.array(baskaIsPayi).optional() })),
  acilanKartlar: z.array(acilanKart).optional(),
});
export type SepetTeslimEtCevabi = z.output<typeof sepetTeslimEtCevabi>;
export type TeslimKomutu = z.output<typeof teslimGovdesi>;
export const stoktanDusGovdesi = z.object({ cikisNedeni: z.enum(ELLE_CIKIS_NEDENLERI), uretimEmriId: kimlik.optional(), aciklama: bosOlabilir(200), eksiOnay: z.boolean().optional(), baskaIsOnayi: baskaIsOnayi.optional() });
export type StoktanDusGovdesi = z.input<typeof stoktanDusGovdesi>;
export type StoktanDusKomutu = z.output<typeof stoktanDusGovdesi>;
export const fisOzeti = z.object({
  id: z.number().int(),
  no: z.string(),
  zaman: zamanSemasi,
  hedefKonumId: z.number().int().nullable(),
  hedefKonumKod: z.string().nullable(),
  cikisNedeni: z.enum(CIKIS_NEDENLERI).nullable(),
  uretimEmriId: z.number().int().nullable(),
  // Başka modülün fiş fikstürleri alanı bilmez; sunucu her zaman doldurur (numara bulunamazsa null).
  emirNo: z.string().nullable().optional(),
  aciklama: z.string().nullable(),
  kisiAd: z.string().nullable(),
  satirSayisi: z.number().int(),
});
export type FisOzeti = z.output<typeof fisOzeti>;
export const fisCevabi = z.object({ fis: fisOzeti });
export type FisCevabi = z.output<typeof fisCevabi>;
// Taşı birden çok hedefe gidebilir: `fis` ilk fiştir, `fisler` hepsi.
export const sepetTeslimCevabi = z.object({ fis: fisOzeti, fisler: z.array(fisOzeti).min(1) });
export type SepetTeslimCevabi = z.output<typeof sepetTeslimCevabi>;
export const fisAyrintiCevabi = z.object({ fis: fisOzeti, hareketler: z.array(hareket) });
export type FisAyrintiCevabi = z.output<typeof fisAyrintiCevabi>;
export const fislerSorgusu = z.object({ ...listeSorguAlanlari(['zaman']) });
export type FislerSorgusu = z.input<typeof fislerSorgusu>;
export type FislerListesi = z.output<typeof fislerSorgusu>;
export const fislerCevabi = listeCevapSemasi(fisOzeti);
export type FislerCevabi = z.output<typeof fislerCevabi>;

// ---- Refakat partisi (kart #123): emir + depodan verilen lot. Depo lotu okutup emre ayırınca doğar, kartı basılır; teslim kartla
// yapılır. Aynı emre aynı lotun kalanı aynı kartla, başka lot yeni kartla gider (Soru 120 b, 116 b).
export const REFAKAT_PARTISI_DURUMLARI = ['acik', 'iptal'] as const;
const refakatBagi = z.object({ id: z.number().int(), etiket: z.string() });
export const refakatPartisi = z.object({
  id: z.number().int(),
  // QR metni (`RP:<id>`) ve kartın okunur adı (emir no + sıra, UE-000120-P2).
  qr: z.string(), etiket: z.string(),
  uretimEmriId: z.number().int(), emirNo: z.string().nullable(), sira: z.number().int(),
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  // İstisna kartının (Soru 129, 131 a) lotu, depo bağlayana kadar boştur; bağlanınca zamanı yazılır.
  partiId: z.number().int().nullable(), lotNo: z.string().nullable(), tedarikciPartiNo: z.string().nullable(), dokumNo: z.string().nullable(), sertifikaNo: z.string().nullable(),
  lotaBaglanmaZamani: zamanSemasi.nullable(),
  // Bu kartla emre verilen: alınan teslimde alınan, yoldakinde gönderilen miktar.
  verilen: ondalikMetinSemasi,
  // 3337-3 a: kartın taşıdığı parça adedi; açılışta bir kez yazılır, değişmez. Eski kartta null. Üretim lotunun kartında lotta kalandır:
  // parçaların tamamı bölünüp ya da kaliteye ayrılıp gidince 0'dır.
  adet: z.number().int().nonnegative().nullable(),
  durum: z.enum(REFAKAT_PARTISI_DURUMLARI), surum: surumSemasi, kayitZamani: zamanSemasi,
  // Kart #126: alt parti (kol) kartı üst emrin kartından açılır; birleşen kolun kartı birleştiği karta yönlenir (okutma, teslim, sayım).
  ust: refakatBagi.nullable(), birlestigi: refakatBagi.nullable(), birlesmeZamani: zamanSemasi.nullable(),
});
export type RefakatPartisi = z.output<typeof refakatPartisi>;
export const refakatKolAcGovdesi = z.object({ uretimEmriId: kimlik });
export type RefakatKolAcGovdesi = z.input<typeof refakatKolAcGovdesi>;
// Kartlarla sayılan üretim partisi ve bugün eldeki; kartların üretim partilerinden yapılmış, geri alınmamış sevk çıkışı.
export const refakatCiktisi = z.object({
  partiId: z.number().int(), lotNo: z.string(), refakatPartisiId: z.number().int(),
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(), eldeki: ondalikMetinSemasi,
});
export type RefakatCiktisi = z.output<typeof refakatCiktisi>;
export const refakatSevki = z.object({
  hareketId: z.number().int(), zaman: zamanSemasi, partiId: z.number().int(), lotNo: z.string(),
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  miktar: ondalikMetinSemasi, emirId: z.number().int().nullable(), emirNo: z.string().nullable(), aciklama: z.string().nullable(),
});
export type RefakatSevki = z.output<typeof refakatSevki>;
// İz (kart #126): kartın lotu (kartta), üst ve alt kartları, birleşenler, aynı lotun başka kartları, kartlarla sayılan üretim
// partileri ve bugün eldekiler, bu partilerden yapılmış sevkler. Kartlar kartın kendisi, üstleri ve ona birleşenlerdir.
export const refakatIziCevabi = z.object({
  refakat: refakatPartisi,
  ustler: z.array(refakatPartisi), altlar: z.array(refakatPartisi), birlesenler: z.array(refakatPartisi), ayniLot: z.array(refakatPartisi),
  ciktilar: z.array(refakatCiktisi),
  sevkler: z.array(refakatSevki),
});
export type RefakatIziCevabi = z.output<typeof refakatIziCevabi>;
// Lot izi (Dal 9): partinin hareketleri, emirleri ve sevk işleri; lotun kartları (lotu taşıyan, üreten, kol ve birleşen kartlar),
// bu kartlarla sayılan üretim partileri ve eldekileri, bu partilerden yapılmış sevk çıkışları.
export const iadeLotu = z.object({
  partiId: z.number().int(), lotNo: z.string().nullable(), malKabulId: z.number().int(), malKabulNo: z.string(), zaman: zamanSemasi, miktar: ondalikMetinSemasi,
});
export type IadeLotu = z.output<typeof iadeLotu>;
// yapildigi: üretilen partinin malzemesi, satın alınan partide null. Satır lot ve emir başınadır; kaynak düşümün emriyle bağı söyler: partinin
// emri, ona katılan emir (birlesen), bölünmeden önceki üst emir ya da lotun devralındığı emir. kart: lot partiyi üreten kartındır; miktar null:
// kartın lotu bağlı, düşüm yazılmamış. partiId null: lotsuz düşüm.
export const YAPILDIGI_KAYNAKLARI = ['emir', 'birlesen', 'ust', 'devir'] as const;
export const yapildigiMalzeme = z.object({
  partiId: z.number().int().nullable(), lotNo: z.string().nullable(), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  tedarikciPartiNo: z.string().nullable(), dokumNo: z.string().nullable(), sertifikaNo: z.string().nullable(),
  miktar: ondalikMetinSemasi.nullable(), emirId: z.number().int(), emirNo: z.string().nullable(), kaynak: z.enum(YAPILDIGI_KAYNAKLARI), kart: z.boolean(),
});
export type YapildigiMalzeme = z.output<typeof yapildigiMalzeme>;
// Lotun düşüldüğü emirlerden çıkan partiler; hangi partiye girdiğini kart söylemiyorsa emrin bütün partileri gelir.
export const emirCiktisi = z.object({
  partiId: z.number().int(), lotNo: z.string(), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  eldeki: ondalikMetinSemasi, emirId: z.number().int(), emirNo: z.string().nullable(),
});
export type EmirCiktisi = z.output<typeof emirCiktisi>;
export const partiIziCevabi = z.object({
  parti, hareketler: z.array(hareket), emirler: z.array(z.number().int()), sevkler: z.array(partiSevki),
  kartlar: z.array(refakatPartisi), ciktilar: z.array(refakatCiktisi), sevkCikislari: z.array(refakatSevki),
  yapildigi: z.array(yapildigiMalzeme).nullable(), emirCiktilari: z.array(emirCiktisi), emirCiktilariKesildi: z.boolean(),
  emirNolari: z.array(z.object({ id: z.number().int(), emirNo: z.string().nullable() })),
  // 4892: lot müşteri iadesiyle açıldıysa geldiği sevkin lotu; bu lottan sevk edilip geri dönen lotlar.
  iadeninLotu: iadeLotu.nullable().optional(), iadeler: z.array(iadeLotu).optional(),
});
export type PartiIziCevabi = z.output<typeof partiIziCevabi>;
// Lot iki yoldan gelir (Soru 116 b): okutulan lot etiketi (`LOT:<lot no>`) ya da lot okutularak eklenmiş depo sepeti satırı. Kart
// etiketi lot yerine geçmez. Sepet satırından açılınca satır sepetten çıkar; malzeme bundan sonra kartla ilerler.
// 3337: `partiId` teslim penceresinin "Refakat kartına dönüştür" yoludur (kartsız gönderimin ayrıntısındaki lot); üçünden yalnız biri verilir.
export const refakatPartisiAcGovdesi = z.object({
  uretimEmriId: kimlik, lotKodu: z.string().trim().min(1).max(120).optional(), sepetSatirId: buyukKimlik.optional(), partiId: kimlik.optional(),
  // 3337-3 a: depocunun düzelttiği kart adedi; verilmezse sunucu önerir (lot miktarı ve emrin kalanı).
  adet: z.number().int().positive().max(1_000_000).optional(),
  // 4348 A1: lot emrin reçetesinde yoksa (Uyarır ayarında) ilk istek 409 `receteDisi` döner; kullanıcı "Yine de aç" deyince bu alanla yinelenir.
  receteDisiOnay: z.literal(true).optional(),
}).refine((g) => [g.lotKodu, g.sepetSatirId, g.partiId].filter((x) => x !== undefined).length === 1, { message: 'Lotu okutun ya da sepetteki lot satırını seçin.', path: ['lotKodu'] });
// 4494 D1: emri verilmeyen (ya da payı aşan) teslimde seçilecek emirler; seçenekler yalnız satırda payı olan emirlerdir.
export const teslimEmirSecimiAyrintisi = z.object({ emirSecimi: z.object({
  secenekler: z.array(z.object({ uretimEmriId: z.number().int(), emirNo: z.string().nullable(), pay: ondalikMetinSemasi })), emirsizKalan: ondalikMetinSemasi,
}) });
export type TeslimEmirSecimiAyrintisi = z.output<typeof teslimEmirSecimiAyrintisi>;
export type RefakatPartisiAcGovdesi = z.input<typeof refakatPartisiAcGovdesi>;
export const refakatPartisiCevabi = z.object({ refakat: refakatPartisi });
export type RefakatPartisiCevabi = z.output<typeof refakatPartisiCevabi>;
// Lot bekleyen kartlar (Soru 129): lotsuz istisna kartları ve bağlanmamış lotsuz düşüm toplamı (kartın malzemesinin biriminde).
export const lotBekleyenKartlarCevabi = z.object({ kartlar: z.array(z.object({ refakat: refakatPartisi, bekleyen: ondalikMetinSemasi })) });
export type LotBekleyenKartlarCevabi = z.output<typeof lotBekleyenKartlarCevabi>;
// Refakat kartları sayfası (kart #708): en yeni kart önce, emrin ürünü, adedi, termini ve adım sayısıyla. İptal kart yalnız "tümü"nde.
// Arama gelen listede yapılır; liste sınıra dayanırsa `sinirda` söyler.
export const REFAKAT_KARTLARI_SINIRI = 200;
export const refakatKartlariSorgusu = z.object({ durum: z.enum(['acik', 'tumu']).prefault('acik'), malzemeId: kimlik.optional() });
export type RefakatKartlariSorgusu = z.input<typeof refakatKartlariSorgusu>;
export const refakatKartlariCevabi = z.object({
  // 3716: liste basım kuralını uygulamaz. `emir`: 'tamam' okundu, 'iptal' emir iptal (kart yazdırılamaz, iptal edilebilir), 'okunamadi' emir okunamadı
  // (yalnız o satır; ürün, adet, termin ve adım sayısı null).
  kartlar: z.array(z.object({
    refakat: refakatPartisi, emir: z.enum(['tamam', 'iptal', 'okunamadi']),
    urun: refakatKartiCevabi.shape.urun.nullable(), adet: refakatKartiCevabi.shape.adet.nullable(), teslim: refakatKartiCevabi.shape.teslim,
    adimSayisi: z.number().int().nullable(),
  })),
  sinirda: z.boolean(),
});
export type RefakatKartlariCevabi = z.output<typeof refakatKartlariCevabi>;
export type RefakatKartlariSatiri = RefakatKartlariCevabi['kartlar'][number];
// Okutulan kodun üst sınırı: refakat kartı gibi özet kodlar (CM1: kimlik, parça, işlemler, lot, termin, basım) 80 karakteri aşar.
export const OKUTULAN_KOD_EN_FAZLA = 300;
// Lota bağlama: okutulan lot etiketi ya da (eksik malzeme başka kartın malzemesiyse) o refakat kartı. Lot yetmezse yeten düşümler
// bağlanır, kalan bekler; hepsi bağlanınca kart o lotu alır ya da emrin aynı lotlu kartına birleşir.
export const refakatLotaBaglaGovdesi = z.object({ kod: z.string().trim().min(1).max(OKUTULAN_KOD_EN_FAZLA), surum: surumSemasi });
export type RefakatLotaBaglaGovdesi = z.input<typeof refakatLotaBaglaGovdesi>;
// 4348 A1: `uyari` bağlanan lot kartın emrinin reçetesinde yoksa (Uyarır ayarında) döner; bağlama yapılmıştır.
export const refakatLotaBaglaCevabi = z.object({ refakat: refakatPartisi, baglanan: ondalikMetinSemasi, bekleyen: ondalikMetinSemasi, uyari: z.string().optional() });
export type RefakatLotaBaglaCevabi = z.output<typeof refakatLotaBaglaCevabi>;
// Kartın satırları (Soru 128): kartın malzemesi rota boyunca nerede. Hammadde satırı kartla verilen lotun bakiyesi, adım satırı kartın
// üretim partisinin bakiyesi (statü adımı söyler). miktar konumdaki bakiye; yolda, oradan gönderilmiş ama alınmamış kısım.
// alinabilir: kalitesi serbest ve yoldaki düşülünce artı kalan (okutarak alınır, sepete eklenir, bırakılır).
// 5417: satırdaki parçanın sıradaki adımı; dallı rotada birden çok. Adım yoksa neden: bitti (son adımdan çıktı), artan
// (işlenmemiş malzemeyi alan adımların hepsi bitti) ya da bilinmiyor. opNo ve ad,
// malzemeyi rotada adımı olmayan istasyon istediyse null.
export const kartSiradaki = z.object({
  // isEmriId: fason adımının kimliği; satırın fason işi (`fasonIsleri`) onunla bulunur.
  adimlar: z.array(z.object({ isEmriId: z.number().int().optional(), opNo: z.number().int().nullable(), ad: z.string().nullable(), istasyon: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }).nullable(), fason: z.boolean() })),
  neden: z.enum(['bitti', 'bilinmiyor', 'artan']).nullable(),
});
export type KartSiradaki = z.output<typeof kartSiradaki>;
export const refakatKartSatiri = z.object({
  konumId: z.number().int(), konumKod: z.string(), konumAd: z.string().nullable(), konumTur: z.enum(KONUM_TURLERI), istasyonId: z.number().int().nullable(),
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  partiId: z.number().int(), partiEtiketi: z.string(), statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI),
  miktar: ondalikMetinSemasi, yolda: ondalikMetinSemasi, alinabilir: ondalikMetinSemasi,
  // Satırda hatalı ayrılmış pay; alinabilir'den düşülmüştür. Hatalı yoksa alan yok.
  hatali: ondalikMetinSemasi.optional(),
  siradaki: kartSiradaki.optional(),
  // Yoldaki miktarın gittiği yerler.
  yoldaHedefler: z.array(z.string()).optional(),
  // teslim.birAdet ile aynı; yalnız okutma cevabında gelir.
  birAdet: z.number().positive().optional(),
});
export type RefakatKartSatiri = z.output<typeof refakatKartSatiri>;
export const refakatKartSatirlariCevabi = z.object({ refakat: refakatPartisi, satirlar: z.array(refakatKartSatiri) });
export type RefakatKartSatirlariCevabi = z.output<typeof refakatKartSatirlariCevabi>;
// Serbest Al (Soru 133): kartı okutan, kartın bir satırından kendi istasyonuna alır; kaynak onayı yok, kaynak taraf itiraz eder (96 b).
export const kartlaAlGovdesi = z.object({
  konumId: kimlik, partiId: buyukKimlik, statuId: kimlik.nullable(), miktar: miktarSemasi, istasyonId: kimlik, kaynakKimligi: z.string().trim().min(3).max(120),
});
export type KartlaAlGovdesi = z.input<typeof kartlaAlGovdesi>;
export const refakatPartileriCevabi = z.object({ partiler: z.array(refakatPartisi) });
export type RefakatPartileriCevabi = z.output<typeof refakatPartileriCevabi>;
// Kart: emrin refakat kartı (Üretim Emirleri'nin verisi) partinin QR'ı ve lot bilgisiyle.
export const refakatPartisiKartiCevabi = z.object({ refakat: refakatPartisi, kart: refakatKartiCevabi });
export type RefakatPartisiKartiCevabi = z.output<typeof refakatPartisiKartiCevabi>;

// ---- Kod çözümleme (Okut): konum kodu, "LOC:" önekli konum, kart numarası ya da "MLZ:" önekli kart numarası (DEP-55) --------
export const kodCozSorgusu = z.object({ kod: z.string().trim().min(1).max(OKUTULAN_KOD_EN_FAZLA) });
// 3215 c: hammaddede kesit çizimi için biçim ve ölçüler (mm); başka kart alanı taşınmaz. Hammadde değilse ya da ölçü yoksa null.
export const malzemeKesiti = z.object({ form: z.string().min(1).max(40), olcu: z.record(z.string().max(10), z.number().positive()) }).strict();
// 4404 D5: terminal işi malzeme etiketiyle (TS) başlatırken etiketi emrin refakat kartına çevirtir; başlatma bugünkü kart yoluyla gider.
export const baslatmaKartiSorgusu = z.object({
  kod: z.string().trim().min(1).max(OKUTULAN_KOD_EN_FAZLA), uretimEmriId: z.coerce.number<number>().int().min(1), isEmriId: z.coerce.number<number>().int().min(1),
});
export const baslatmaKartiCevabi = z.object({ refakatPartisiId: z.number().int(), etiket: z.string(), teslimNo: z.string() });
export type BaslatmaKartiCevabi = z.output<typeof baslatmaKartiCevabi>;
export const kodCozCevabi = z.discriminatedUnion('tur', [
  // sonHareketId (4997): sayım geri gönderir; konum ayrıntısındaki gibi.
  z.object({ tur: z.literal('konum'), konum, bakiyeler: z.array(bakiyeSatiri), sonHareketId: z.number().int() }),
  z.object({ tur: z.literal('malzeme'), ozet: malzemeOzetiCevabi.shape.ozet, toplam: ondalikMetinSemasi, bakiyeler: z.array(bakiyeSatiri), kesit: malzemeKesiti.nullable() }),
  // Okutulan lot: bakiyeler yalnız o lotun gözleridir; düşüm o lottan yapılır.
  // Refakat kartı okutulunca lotun çözümüne kartın partisi eklenir; gözler lotun bütün gözleridir.
  z.object({
    tur: z.literal('lot'), parti: z.object({ id: z.number().int(), lotNo: z.string(), etiket: z.string() }), ozet: malzemeOzetiCevabi.shape.ozet, toplam: ondalikMetinSemasi, bakiyeler: z.array(bakiyeSatiri),
    refakat: refakatPartisi.optional(),
  }),
  z.object({ tur: z.literal('bilinmiyor'), kod: z.string() }),
]);
export type KodCozCevabi = z.output<typeof kodCozCevabi>;

// ---- Lot etiketi (#1060): QR yalnız `LOT:<lot no>` taşır; geri kalanı basımda okunur. Veri yoksa null, alan basılmaz.
export const lotEtiketi = z.object({
  partiId: z.number().int(),
  lotNo: z.string(),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  malzemeKod: z.string().nullable(),
  malzemeTuru: z.enum(MALZEME_TURLERI).nullable(),
  tedarikciPartiNo: z.string().nullable(),
  dokumNo: z.string().nullable(),
  sertifikaNo: z.string().nullable(),
  giris: zamanSemasi,
  miktar: ondalikMetinSemasi.nullable(),
  birim: z.string().nullable(),
  belgeNo: z.string().nullable(),
  // Mal kabul belgesindeki satır sırası (kopya sayısı satırın ambalaj sayısından önerilir); yeniden basımda null.
  sira: z.number().int().nullable(),
});
export type LotEtiketi = z.output<typeof lotEtiketi>;
export const lotEtiketleriCevabi = z.object({ etiketler: z.array(lotEtiketi) });
export type LotEtiketleriCevabi = z.output<typeof lotEtiketleriCevabi>;

// 4620 D2: hazirlandi = üretim lotu hazırlıkta doğdu, depoda teslimi bekler (açık sayılır).
export const MALZEME_ISTEGI_DURUMLARI = ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi', 'teslim', 'iptal'] as const;
export type MalzemeIstegiDurumu = (typeof MALZEME_ISTEGI_DURUMLARI)[number];

// ---- Toplama (DEP-42, DEP-56) -------------------------------------------------------------------------------------------
export const TOPLAMA_DURUMLARI = ['topluyor', 'bitti', 'iptal'] as const;
export type ToplamaDurumu = (typeof TOPLAMA_DURUMLARI)[number];
// Hazırlık listesi: kalemler elle girilir ya da isteklerden gelir (aynı malzemenin istekleri toplanır). Hedef verilirse
// toplanan mal oraya taşınır; verilmezse eskisi gibi sevk çıkışı yazılır.
export const toplamaAcGovdesi = z.object({
  ad: z.string().trim().min(1, 'Listeye ad verin (örn. sipariş no).').max(80),
  kalemler: z.array(z.object({ malzemeId: kimlik, miktar: miktarSemasi })).max(50).prefault([]),
  istekIdler: z.array(kimlik).max(50).optional(),
  hedef: z.union([z.object({ konumId: kimlik }), z.object({ istasyonId: kimlik })]).nullable().optional(),
}).refine((g) => g.kalemler.length > 0 || (g.istekIdler?.length ?? 0) > 0, { message: 'En az bir kalem girin.', path: ['kalemler'] });
export type ToplamaAcGovdesi = z.input<typeof toplamaAcGovdesi>;
export type ToplamaAcKomutu = z.output<typeof toplamaAcGovdesi>;
export const toplamaOzeti = z.object({
  id: z.number().int(), no: z.string(), ad: z.string(), durum: z.enum(TOPLAMA_DURUMLARI), acilis: zamanSemasi, kapanis: zamanSemasi.nullable(),
  kisiAd: z.string().nullable(), kapatanKisiAd: z.string().nullable(), adimSayisi: z.number().int(), toplanan: z.number().int(), eksikVar: z.boolean(), surum: surumSemasi,
  // İlk kalemin adı ve kaç malzeme olduğu; istenen ve birim yalnız tek malzemeli listede doludur.
  malzemeSayisi: z.number().int(), malzemeAd: z.string().nullable(), istenen: ondalikMetinSemasi.nullable(), birim: z.string().nullable(),
});
export type ToplamaOzeti = z.output<typeof toplamaOzeti>;
export const toplamaAdimi = z.object({
  id: z.number().int(), sira: z.number().int(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(), konumId: z.number().int(), konumKod: z.string(),
  partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), miktar: ondalikMetinSemasi, toplandi: z.boolean(), hareketId: z.number().int().nullable(),
  // Gerçekte toplanan (kısmi olabilir); toplanmadıysa null.
  toplanan: ondalikMetinSemasi.nullable(),
});
export type ToplamaAdimi = z.output<typeof toplamaAdimi>;
export const toplamaAyrintiCevabi = z.object({
  toplama: toplamaOzeti,
  kalemler: z.array(z.object({ malzemeId: z.number().int(), malzemeAd: z.string().nullable(), istenen: ondalikMetinSemasi, eksik: ondalikMetinSemasi })),
  adimlar: z.array(toplamaAdimi),
  // Hedef yoksa toplanan sevk çıkışıdır.
  hedef: z.object({ konumId: z.number().int(), kod: z.string(), ad: z.string().nullable(), istasyonId: z.number().int().nullable() }).nullable(),
  istekler: z.array(z.object({ id: z.number().int(), no: z.string(), malzemeId: z.number().int(), miktar: ondalikMetinSemasi, karsilanan: ondalikMetinSemasi.nullable(), durum: z.enum(MALZEME_ISTEGI_DURUMLARI) })),
  // 4706: kapanışta doğan üretim lotlarının kartları; yalnız kapatma cevabında gelir.
  acilanKartlar: z.array(acilanKart).optional(),
  // 4927: emri kapandığı için listeyle birlikte iptal olan istekler; yalnız kapatma cevabında gelir.
  dusenIstekler: z.array(z.object({ no: z.string(), emirNo: z.string().nullable() })).optional(),
});
export type ToplamaAyrintiCevabi = z.output<typeof toplamaAyrintiCevabi>;
export const toplamalarSorgusu = z.object({ ...listeSorguAlanlari(['acilis']), durum: z.enum(TOPLAMA_DURUMLARI).optional() });
export type ToplamalarSorgusu = z.input<typeof toplamalarSorgusu>;
export type ToplamalarListesi = z.output<typeof toplamalarSorgusu>;
export const toplamalarCevabi = listeCevapSemasi(toplamaOzeti);
export type ToplamalarCevabi = z.output<typeof toplamalarCevabi>;
// Miktar verilmezse adımın planlanan miktarı toplanır; daha azı kısmi toplamadır, fazlası reddedilir.
export const adimToplaGovdesi = z.object({ ...beklenenSurum, miktar: miktarSemasi.optional(), eksiOnay: z.boolean().optional() });
export type AdimToplaGovdesi = z.input<typeof adimToplaGovdesi>;
export const toplamaKapatGovdesi = z.object({ ...beklenenSurum, durum: z.enum(['bitti', 'iptal']) });
export type ToplamaKapatGovdesi = z.input<typeof toplamaKapatGovdesi>;
export const toplamaAdimParametresi = z.object({ id: kimlik, adimId: buyukKimlik });

// ---- Malzeme isteği: üretimden (Arkon) gelir, depo hazırlar ve teslim eder ------------------------------------------------
// stok_yok: açılışta kullanılabilir stok istenenden azdı; depo ve satın alma görür, istek yine karşılanabilir (kart #1208).
// Başka modülün `malzemeIstegiAc` çağrısının girdisi. Kaynak kimliği çağıranın belgesidir (ör. `arkon:logi:<id>`) ve tekrar korumasıdır.
export const malzemeIstegiAcGirdisi = z.object({
  malzemeId: kimlik,
  miktar: miktarSemasi,
  istasyonId: kimlik,
  uretimEmriId: kimlik.nullable(),
  not: bosOlabilir(200),
  kaynakKimligi: z.string().trim().min(3).max(120),
});
export type MalzemeIstegiAcGirdisi = z.input<typeof malzemeIstegiAcGirdisi>;
export const malzemeIstegi = z.object({
  id: z.number().int(), no: z.string(), kaynakKimligi: z.string(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(),
  miktar: ondalikMetinSemasi, karsilanan: ondalikMetinSemasi.nullable(), istasyonId: z.number().int().nullable(), istasyonAd: z.string().nullable(),
  uretimEmriId: z.number().int().nullable(), aciklama: z.string().nullable(), durum: z.enum(MALZEME_ISTEGI_DURUMLARI),
  acilis: zamanSemasi, guncelleme: zamanSemasi, kisiAd: z.string().nullable(), kapatanKisiAd: z.string().nullable(), surum: surumSemasi,
  // İstek bir hazırlık listesindeyse o liste; tek tek teslim edilmez.
  toplamaId: z.number().int().nullable(), toplamaNo: z.string().nullable(),
  // İsteğe gönderilmiş, henüz teslim alınmamış teslim: istek açık kalır ama depo için iş bitmiştir (Akış A provası D1).
  yoldaTeslim: z.object({ id: z.number().int(), no: z.string() }).nullable().optional(),
  // 4746: bir kısmı yolda olan isteğin yoldaki ve gönderilecek kalan miktarı; tamamı yoldaysa ya da yolda teslim yoksa null.
  yoldaKismi: z.object({ yolda: ondalikMetinSemasi, kalan: ondalikMetinSemasi }).nullable().optional(),
  // Soru 96 a: istek bir istasyondan istendiyse o istasyon (depoya düşmez); reddedildiyse nedeni.
  kaynakIstasyonId: z.number().int().nullable().optional(), kaynakIstasyonAd: z.string().nullable().optional(), redNedeni: z.string().nullable().optional(),
  // 4843: isteğin emrinin numarası ve ürününün adı; istek listesinde ve teslim kutusunda gelir, emirsiz istekte ikisi de gelmez.
  emirNo: z.string().optional(), urunAd: z.string().optional(),
});
export type MalzemeIstegi = z.output<typeof malzemeIstegi>;
export const izliIstek = malzemeIstegi.extend({ takip: takipEki });
export type IzliIstek = z.output<typeof izliIstek>;
export const malzemeIstekleriSorgusu = z.object({ ...listeSorguAlanlari(['no', 'durum', 'kim', 'acilis']), durum: z.enum(MALZEME_ISTEGI_DURUMLARI).optional() });
export type MalzemeIstekleriSorgusu = z.input<typeof malzemeIstekleriSorgusu>;
export type MalzemeIstekleriListesi = z.output<typeof malzemeIstekleriSorgusu>;
// 4868 Götürülecek: açık isteklerin tamamı tek okumayla. `kalan` arabada olmayan ve yola çıkmamış miktardır. Öneri yoksa `neden` söyler:
// stokta hiç yok ya da olanın tamamı yolda ve arabalarda.
export const goturulecekIstek = izliIstek.extend({
  kalan: ondalikMetinSemasi,
  arabadakiler: z.array(z.object({
    satirId: z.number().int(), kisiId: z.number().int(), kisiAd: z.string().nullable(), benim: z.boolean(), miktar: ondalikMetinSemasi, eklenme: zamanSemasi,
    konumKod: z.string().nullable(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(),
  })),
  oneriler: z.array(z.object({ konumId: z.number().int(), konumKod: z.string(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), miktar: ondalikMetinSemasi })),
  neden: z.enum(['stok-yok', 'ayrilmis']).nullable(),
  red: z.object({ neden: z.string().nullable(), konumKod: z.string(), miktar: ondalikMetinSemasi }).nullable(),
});
export type GoturulecekIstek = z.output<typeof goturulecekIstek>;
export const goturulecekCevabi = z.object({ istekler: z.array(goturulecekIstek), yolda: z.number().int(), gizli: z.number().int() });
export type GoturulecekCevabi = z.output<typeof goturulecekCevabi>;
// Listeyi stok sayfasını gören herkes açar; iz yalnız isteği Okut'ta da görebilene gelir.
export const malzemeIstekleriCevabi = listeCevapSemasi(izliIstek.partial({ takip: true }));
export type MalzemeIstekleriCevabi = z.output<typeof malzemeIstekleriCevabi>;
// Depo isteği teslim ederken emre giden malzemenin kartı açıldıysa `acilanKartlar` taşır.
export const malzemeIstegiCevabi = z.object({ istek: malzemeIstegi, acilanKartlar: z.array(acilanKart).optional() });
export type MalzemeIstegiCevabi = z.output<typeof malzemeIstegiCevabi>;
// Teslimde depo karşıladığı miktarı yazar; istenenden çok olabilir (tam boy çubuk gibi).
// İstasyonsuz (kişiye) istekte malzeme verildiği konumdan kişinin istasyonuna taşınır (kart #1289): kaynak konum zorunludur;
// istasyon verilmezse kişinin bulunduğu istasyon kullanılır.
// Kart onayı (632 a): ONAY_GEREKLI cevabının ayrıntısı; depocuya açılacak ya da eklenecek kartı söyler.
export const kartOnayiAyrintisi = z.object({
  kartOnayi: z.object({
    tur: z.enum(['lot', 'istisna']), emirNo: z.string(), lotNo: z.string().nullable(), malzeme: z.string().nullable(), miktar: z.string(), kart: z.string().nullable(),
  }),
});
export type KartOnayiAyrintisi = z.infer<typeof kartOnayiAyrintisi>;
export const istekTeslimGovdesi = z.object({
  ...beklenenSurum,
  karsilanan: miktarSemasi,
  kaynakKonumId: kimlik.optional(),
  partiId: kimlik.nullable().optional(),
  statuId: kimlik.nullable().optional(),
  istasyonId: kimlik.nullable().optional(),
  kartOnayi: z.boolean().optional(),
  baskaIsOnayi: baskaIsOnayi.optional(),
});
export type IstekTeslimGovdesi = z.input<typeof istekTeslimGovdesi>;

// ---- Malzeme · Teslim: bütün sayfalardan istek ve iki adımlı teslim (kart #1208) --------------------------------------------
// Herkes (stok.istek) katalogdan malzeme ister; istasyonsuz istek isteyen kişiye teslim edilir.
export const istekAcGovdesi = z.object({
  malzemeId: kimlik,
  miktar: miktarSemasi,
  istasyonId: kimlik.nullable(),
  uretimEmriId: kimlik.nullable().optional(),
  not: bosOlabilir(200),
  kaynakKimligi: z.string().trim().min(3).max(120),
  // Soru 96 a: verilirse istek o istasyondan istenir; teslim yeri istasyon olmalıdır. Verilmezse depodan.
  kaynakIstasyonId: kimlik.nullable().optional(),
});
export type IstekAcGovdesi = z.input<typeof istekAcGovdesi>;
// 4638 D3: depo emir satırından "Malzeme hazırla": emrin ilk hammadde adımı için istek açılır ve hazırlanır (tek işlem). Kimlik istemcinin
// her basışta ürettiği anahtardır; aynı anahtarla tekrar aynı istekleri döner, iptalden sonra yeni basış yeni istek açar.
// 4746: adım verilirse o adımın, malzeme de verilirse yalnız o malzemenin isteği açılır; verilmezse ilk hammadde adımının.
export const emirMalzemeHazirlaGovdesi = z.object({
  kaynakKimligi: z.string().trim().min(3).max(80), opNo: z.number().int().positive().optional(), malzemeId: z.number().int().positive().optional(),
});
export type EmirMalzemeHazirlaGovdesi = z.input<typeof emirMalzemeHazirlaGovdesi>;
export const emirMalzemeHazirlaCevabi = z.object({ istekler: z.array(z.object({ id: z.number().int(), no: z.string(), malzemeId: z.number().int() })) });
export type EmirMalzemeHazirlaCevabi = z.output<typeof emirMalzemeHazirlaCevabi>;
// İstasyondan istenen isteği o istasyonun yetkilisi kabul edip teslim gönderir (iki imza korunur: alan teslimi alır) ya da reddeder.
export const istekKabulGovdesi = z.object({
  ...beklenenSurum, miktar: miktarSemasi, partiId: buyukKimlik.nullable().optional(), statuId: kimlik.nullable().optional(), kaynakKimligi: z.string().trim().min(3).max(120),
  baskaIsOnayi: baskaIsOnayi.optional(),
});
export type IstekKabulGovdesi = z.input<typeof istekKabulGovdesi>;
export const istekReddetGovdesi = z.object({ ...beklenenSurum, neden: z.string().trim().min(1, 'Red nedeni yazın.').max(200) });
export type IstekReddetGovdesi = z.input<typeof istekReddetGovdesi>;
// "Nerede var" (soru 96 a, 93 a): depodaki kullanılabilir toplam ve istasyonlardaki serbest miktar (yoldaki düşülür, kalitesi serbest).
export const malzemeYerleriSorgusu = z.object({ malzemeId: kimlik });
export const malzemeYerleriCevabi = z.object({
  depo: ondalikMetinSemasi,
  istasyonlar: z.array(z.object({ istasyonId: z.number().int(), kod: z.string(), ad: z.string(), statuId: z.number().int().nullable(), miktar: ondalikMetinSemasi })),
  // Kişinin görebildiği açık istekler: aynı malzeme ikinci kez istenmesin.
  ...malzemeninIstekleri.partial().shape,
});
export type MalzemeYerleriCevabi = z.output<typeof malzemeYerleriCevabi>;
// Okutarak al (soru 96 b): alan kişi malzemeyi (ya da lotu) ve aldığı yerin etiketini okutur; sunucu iki kodu yeniden çözer.
export const okutarakAlSorgusu = z.object({ kod: z.string().trim().min(1).max(OKUTULAN_KOD_EN_FAZLA), yerKodu: z.string().trim().min(1).max(120) });
export const okutarakAlCevabi = z.object({
  malzeme: z.object({ id: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable() }),
  yer: z.object({ konumId: z.number().int(), istasyonId: z.number().int(), kod: z.string(), ad: z.string() }),
  satirlar: z.array(z.object({
    partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), statuId: z.number().int().nullable(), uretimEmriId: z.number().int().nullable(), miktar: ondalikMetinSemasi,
  })),
});
export type OkutarakAlCevabi = z.output<typeof okutarakAlCevabi>;
export const okutarakAlGovdesi = z.object({
  kod: z.string().trim().min(1).max(OKUTULAN_KOD_EN_FAZLA), yerKodu: z.string().trim().min(1).max(120), istasyonId: kimlik,
  partiId: buyukKimlik.nullable(), statuId: kimlik.nullable(), miktar: miktarSemasi, uretimEmriId: kimlik.nullable().optional(),
  kaynakKimligi: z.string().trim().min(3).max(120), baskaIsOnayi: baskaIsOnayi.optional(),
});
export type OkutarakAlGovdesi = z.input<typeof okutarakAlGovdesi>;
export const itirazGovdesi = z.object({ ...beklenenSurum, neden: z.string().trim().min(1, 'İtiraz nedenini yazın.').max(200) });
export type ItirazGovdesi = z.input<typeof itirazGovdesi>;
export const TESLIM_DURUMLARI = ['yolda', 'teslim', 'red', 'iptal'] as const;
export type TeslimDurumu = (typeof TESLIM_DURUMLARI)[number];
// Teslimin iki ucu: istasyon (konumu kendiliğinden açılır) ya da stok konumu.
export const teslimYeri = z.union([z.object({ istasyonId: kimlik }).strict(), z.object({ konumId: kimlik }).strict()]);
export type TeslimYeri = z.input<typeof teslimYeri>;
export const teslimGonderGovdesi = z.object({
  malzemeId: kimlik,
  miktar: miktarSemasi,
  partiId: buyukKimlik.nullable().optional(),
  // Teslim statüyü değiştirmez; parça olduğu statüyle taşınır (boş: serbest).
  statuId: kimlik.nullable(),
  // Kalite durumu da değişmez; verilmezse serbest satırdan gönderilir (134 a).
  kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(),
  kaynak: teslimYeri,
  hedef: teslimYeri,
  uretimEmriId: kimlik.nullable().optional(),
  // 4475: emrin hangi adımına (iş emri) teslim edildiği; verilirse tahmin edilmez, etiket bu adımın OP'sini yazar. Emir de verilmelidir.
  isEmriId: kimlik.nullable().optional(),
  // Depo isteği karşılıyorsa: teslim alınınca istek de alınan miktarla kapanır.
  istekId: kimlik.nullable().optional(),
  not: bosOlabilir(200),
  kaynakKimligi: z.string().trim().min(3).max(120),
  // Kişiye teslim (299 b): alacak kişinin gösterdiği kod; sunucu yeniden doğrular, teslimi yalnız o kişi alır.
  aliciKodu: z.string().trim().min(1).max(80).nullable().optional(),
  // Refakat kartıyla teslim (kart #123): lot ve emir karttan okunur; verilen parti ya da emir kartınkiyle aynı olmalıdır.
  refakatPartisiId: kimlik.nullable().optional(),
  // 4494 D1: "Emirsiz gönder" (emir seçimi penceresinden); sunucu rezervden emir aramaz. uretimEmriId ile birlikte verilmez.
  emirsiz: z.literal(true).optional(),
  // Emre giden malzeme kartla gider (632 a): kartsız ilk gönderim ONAY_GEREKLI döner; depocu onaylayınca aynı gövde bununla yinelenir.
  kartOnayi: z.boolean().optional(),
  goturulenOnayi,
  // Bırakınca teslim (Soru 133): taşıyan varışta bırakır; teslim anında kapanır, yolda olmaz. Hedef taraf süre içinde itiraz eder.
  // Depo rafına yalnız depo bırakır; başkasının depoya bıraktığı kabul alanına düşer.
  birak: z.boolean().optional(),
  // 4248 G5: üretim akışından gönderilen adım çıktısı. Sunucu adımın emre ait olduğunu, parçanın adımın çıktısı olduğunu denetler ve rota
  // hedefini (sonraki adımın istasyonu) gerçek hedefe göre hesaplar; rota dışında gerekçe zorunludur, rota içinde yazılmaz.
  akis: z.object({ isEmriId: kimlik, gerekce: z.string().trim().min(3, 'Gerekçe en az 3 karakter.').max(200).nullable().optional() }).strict().optional(),
  baskaIsOnayi: baskaIsOnayi.optional(),
});
export type TeslimGonderGovdesi = z.input<typeof teslimGonderGovdesi>;
// 4401 D3: Üretim akışından yanlış yere bırakılan parça tek işlemde doğru yere: taşıma geri alınır, aynı parça aynı kaynaktan yeni
// hedefe yeniden gönderilir (akış teslimi; rota dışında gerekçe). Eksi onayı geri almanındır (yanlış yerde parça kullanıldıysa).
export const akisBaskaYereGovdesi = z.object({
  hedef: teslimYeri,
  gerekce: z.string().trim().min(3, 'Gerekçe en az 3 karakter.').max(200).nullable().optional(),
  eksiOnay: z.boolean().optional(),
  kaynakKimligi: z.string().trim().min(3).max(120),
}).strict();
export type AkisBaskaYereGovdesi = z.input<typeof akisBaskaYereGovdesi>;
// Teslim alan eksi onay veremez (STK-T6): kaynakta yetmezse teslim reddedilir, gönderen düzeltir.
// 4404 k1: gönderilenden fazla sayıldıysa alan onaylar (fazlaOnayi); onaysız fazla reddedilir.
// karantinaKonumId: hatalı parça alınırken konduğu karantina alanı; tek alan varsa verilmez, birden çoksa verilmeyince KarantinaSecimi ile sorulur.
export const teslimAlGovdesi = z.object({ ...beklenenSurum, alinan: miktarSemasi, fazlaOnayi: z.literal(true).optional(), karantinaKonumId: kimlik.optional() });
export type TeslimAlGovdesi = z.input<typeof teslimAlGovdesi>;
export const teslimReddetGovdesi = z.object({ ...beklenenSurum, neden: z.string().trim().min(1, 'Red nedeni yazın.').max(200) });
export type TeslimReddetGovdesi = z.input<typeof teslimReddetGovdesi>;
const teslimUcu = z.object({ konumId: z.number().int(), kod: z.string(), ad: z.string().nullable(), istasyonId: z.number().int().nullable() });
export const teslim = z.object({
  id: z.number().int(), no: z.string(), malzemeId: z.number().int(), malzemeAd: z.string().nullable(), miktar: ondalikMetinSemasi,
  partiId: z.number().int().nullable(), statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(), kaynak: teslimUcu, hedef: teslimUcu,
  uretimEmriId: z.number().int().nullable(), istekId: z.number().int().nullable(), aciklama: z.string().nullable(), durum: z.enum(TESLIM_DURUMLARI),
  alinan: ondalikMetinSemasi.nullable(), redNedeni: z.string().nullable(), gonderenAd: z.string().nullable(), kapatanAd: z.string().nullable(),
  // Kişiye teslimde alacak kişi; boşsa istasyonun ya da deponun yetkilisi alır.
  aliciAd: z.string().nullable(),
  gonderim: zamanSemasi, kapanis: zamanSemasi.nullable(), surum: surumSemasi,
  // Soru 96 b: okutarak alındı, kaynak onayı yok; kaynak taraf itirazSonu'na kadar itiraz eder. İtiraz geri almaz, iade teslimi açar.
  okutarak: z.boolean().optional(), itirazSonu: zamanSemasi.nullable().optional(),
  // Yolda süresi (Soru 133, ayar `stok.yolda-suresi-dk`): bu andan sonra teslim "süre doldu" diye iptal olur; ayar boşsa null.
  sureSonu: zamanSemasi.nullable().optional(),
  itiraz: z.object({ neden: z.string(), kisiAd: z.string().nullable(), zaman: zamanSemasi, iadeTeslimId: z.number().int().nullable() }).nullable().optional(),
  // 4570: teslimin, teslimsiz basılmış üretim etiketli payı (etiket no ve bu teslime düşen adet). Bu pay yeniden etiketlenmez.
  uretimEtiketleri: z.array(z.object({ no: z.string(), miktar: ondalikMetinSemasi })).optional(),
  // 4706: üretim lotunun depodan ilk çıkışı lotun kartıyla gider, ayrı teslim etiketi basılmaz. basili: kartın kâğıdı zaten var.
  malzemeKarti: z.object({ id: z.number().int(), lotNo: z.string(), basili: z.boolean() }).optional(),
  // 4698: yoldaki ara adım parçasının bir adedi stokta kaç birim (hammaddesi kg ise 0,5 gibi). Bir adet bir birimse ya da bilinmiyorsa gelmez.
  birAdet: z.number().positive().optional(),
  // 4698: parça olmayan malzemenin (yoldaki 40 kg çubuk) stok birimi; adetle izlenen kartta ve adede çevrilen parçada gelmez.
  birim: z.string().optional(),
  // 4843: teslimin emrinin numarası ve ürününün adı; yalnız teslim kutusunda gelir, emirsiz teslimde ikisi de gelmez.
  emirNo: z.string().optional(), urunAd: z.string().optional(),
  // 5350: teslim kutusunun gelenlerinde, hedef istasyona atanmış başka kişilerin işi. Kişinin "Teslim al" listesine ve sayacına girmez; hedef
  // istasyonun kendi ekranında ve okutunca yine alınır.
  baskasinin: z.literal(true).optional(),
  // 5349: kaliteye giden hatalı parçanın kaydı ve lotu (kalite elindeki etiketi satırla bununla eşler); başka teslimde gelmez.
  hataliKaydiId: z.number().int().optional(), hataliLotNo: z.string().optional(),
  takip: takipEki.optional(),
});
export type Teslim = z.output<typeof teslim>;
// 1229 a: parti seçilmeden gönderilen miktar aynı statüdeki partilere en eskiden bölünürse ilk kayıt `teslim`, kalanlar `ekTeslimler`'dedir.
// 4404 D6: kartın malzeme akışı (teslim zinciri). ortakIdler: iki lot kartlı emirde lotu ayrılamayan (parti boş ya da üretim partisi) teslimler;
// her iki kartta da görünür, toplanırsa çift sayılır. sinirda: TESLIM_ZINCIRI_SINIRI aşıldı, ilk satırlar gösterilir.
export const TESLIM_ZINCIRI_SINIRI = 200;
export const teslimCevabi = z.object({ teslim, ekTeslimler: z.array(teslim).optional(), acilanKartlar: z.array(acilanKart).optional(), uyari: z.string().optional() });
export const teslimZinciriCevabi = z.object({ teslimler: z.array(teslim), ortakIdler: z.array(z.number().int()), sinirda: z.boolean() });
export type TeslimZinciriCevabi = z.output<typeof teslimZinciriCevabi>;
export type TeslimCevabi = z.output<typeof teslimCevabi>;

// ---- 5349: hatalı parçanın kaliteye teslimi ------------------------------------------------------------------------------------------------
// hedefIstasyonId yalnız kalite istasyonu birden çoksa ve kalite adımınınki belli değilse aranır (KaliteIstasyonuSecimi ile sorulur). karantinaKonumId:
// parça zaten kalite istasyonundaysa yola çıkmaz, doğrudan karantina alanına geçer.
export const hataliTeslimParametresi = z.object({ kayitId: kimlik });
export const hataliTeslimGovdesi = z.object({ hedefIstasyonId: kimlik.optional(), karantinaKonumId: kimlik.optional() }).strict();
export type HataliTeslimGovdesi = z.output<typeof hataliTeslimGovdesi>;
export const hataliTeslimCevabi = z.object({ teslimler: z.array(teslim), yer: hataliYeri, uyari: z.string().nullable() });
export type HataliTeslimCevabi = z.output<typeof hataliTeslimCevabi>;
export const hataliGonderCevabi = z.object({ teslimler: z.array(teslim), sonraki: hataliSonrakiYeri.nullable() });
export type HataliGonderCevabi = z.output<typeof hataliGonderCevabi>;
const secilecekYer = z.object({ id: z.number().int(), ad: z.string() });
// onerilenId: kişinin hatalı parçayı son koyduğu alan.
export const karantinaAlanlariCevabi = z.object({ alanlar: z.array(secilecekYer), onerilenId: z.number().int().nullable() });
export type KarantinaAlanlariCevabi = z.output<typeof karantinaAlanlariCevabi>;
export interface KarantinaSecimi extends KarantinaAlanlariCevabi { neden: 'karantina-secilmeli' }
export interface KaliteIstasyonuSecimi { neden: 'kalite-istasyonu-secilmeli'; istasyonlar: { id: number; ad: string }[] }

// 5415: Fabrika Haritası'nda çizili sevkiyat alanı. yer: bölüm kodu ve kare aralığı ("ORN1 A4-B5"); karesi okunamıyorsa null. alanId harita
// adresinindir ("Haritada göster").
export const sevkiyatAlani = z.object({ konumId: z.number().int(), alanId: z.number().int(), ad: z.string(), kod: z.string(), yer: z.string().nullable() });
export type SevkiyatAlani = z.output<typeof sevkiyatAlani>;

// ---- 5031: fasona gidecek parça sevkiyat alanına ---------------------------------------------------------------------------------------
// Kaynak, parçanın alan dışında durduğu yerdir; kalan ve alanda adettir. dallar: birleştirmede parçayı veren dalın son adımları (OP no).
// alinir: kişi bu yerden taşıyabilir (istasyonda kapsamı, depoda stok.transfer). istasyonId: yer bir istasyonunsa; terminal kendi yerini bununla bulur.
// 5415: birakilabilir, kalanın henüz bırakılmamış kısmıdır; yer istasyon değilse bırakma yoktur, kalana eşittir.
// birakmalar: bırakılmış, deponun teslim almadığı parça. id ilk lotun kaydıdır, bütün bırakmayı gösterir; hedef null ise çıkış alanındadır.
export const fasonBirakmasi = z.object({
  id: z.number().int(), no: z.string(), konumId: z.number().int(), istasyonId: z.number().int().nullable(), yerAd: z.string(), malzemeId: z.number().int(), statuId: z.number().int().nullable(),
  hedef: z.object({ konumId: z.number().int(), ad: z.string(), yer: z.string().nullable() }).nullable(), ilkAdet: z.number().int(), adet: z.number().int(), alinan: z.number().int(),
  eksikNedeni: z.string().nullable(), kisiAd: z.string().nullable(), zaman: zamanSemasi, etiketler: z.array(z.string()), geriCekilir: z.boolean(), alinir: z.boolean(),
});
export type FasonBirakmasi = z.output<typeof fasonBirakmasi>;
export const fasonTasimaCevabi = z.object({
  isEmriId: z.number().int(), uretimEmriId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), adim: z.string().nullable(), firmaAd: z.string().nullable(), alanda: z.number().int(),
  kaynaklar: z.array(z.object({
    konumId: z.number().int(), istasyonId: z.number().int().nullable(), ad: z.string(), malzemeId: z.number().int(), statuId: z.number().int().nullable(), dallar: z.array(z.number().int()), kalan: z.number().int(),
    birakilabilir: z.number().int(), alinir: z.boolean(),
  })),
  alanlar: z.array(sevkiyatAlani),
  // lotlar: parçanın etiketinde yazan lot numaraları; okutulan etiketin hangi bırakma olduğu bununla bulunur. lotsuz: lotu bilinmeyen parça da var.
  birakmalar: z.array(fasonBirakmasi.extend({ lotlar: z.array(z.string()), lotsuz: z.boolean() })),
  // Kişi teslim alabiliyorsa götürdüğü parça aynı anda teslim alınır.
  teslimAlir: z.boolean(),
});
export type FasonTasimaCevabi = z.output<typeof fasonTasimaCevabi>;
const fasonParcasi = { kaynakKonumId: kimlik, malzemeId: kimlik, statuId: kimlik.nullable(), adet: z.number().int().positive().max(1_000_000), gorulenKalan: z.number().int().nonnegative(), kaynakKimligi: z.string().trim().min(3).max(80) };
// gorulenKalan: ekranın o yerde gösterdiği adet; değiştiyse taşıma reddedilir. birakilmislar: depo, bırakılmış parçayı da alır; gorulenKalan
// o zaman yerin bütün kalanı, yoksa yalnız bırakılmamış kısmıdır.
export const fasonTasiGovdesi = z.object({ ...fasonParcasi, hedefKonumId: kimlik, birakilmislar: z.boolean().optional() }).strict();
export type FasonTasiGovdesi = z.input<typeof fasonTasiGovdesi>;
export const fasonBirakGovdesi = z.object(fasonParcasi).strict();
export type FasonBirakGovdesi = z.input<typeof fasonBirakGovdesi>;
// etiketler: bu istekle açılan, basılacak üretim etiketleri. teslimler: aynı anda teslim alındıysa.
export const fasonTasiCevabi = z.object({
  teslimler: z.array(teslim), birakmaId: z.number().int().nullable(), etiketler: z.array(z.object({ id: z.number().int(), no: z.string(), miktar: ondalikMetinSemasi })), uyari: z.string().nullable(),
});
export type FasonTasiCevabi = z.output<typeof fasonTasiCevabi>;
export const fasonGeriCekGovdesi = z.object({ gorulenKalan: z.number().int().positive(), kaynakKimligi: z.string().trim().min(3).max(80) }).strict();
export type FasonGeriCekGovdesi = z.input<typeof fasonGeriCekGovdesi>;
export const fasonGeriCekCevabi = z.object({ adet: z.number().int() });
// alinan: depocunun gördüğü adet; bırakılandan azsa neden zorunludur, kalan operatörde açık kalır. okutuldu yalnız kayda düşer.
export const FASON_EKSIK_NEDENLERI = ['Yerinde eksik', 'Yerinde yok', 'Hatalı parça var', 'Yanlış yere bırakılmış'] as const;
export const fasonTeslimAlGovdesi = z.object({
  alinan: z.number().int().nonnegative().max(1_000_000), gorulenKalan: z.number().int().positive(), neden: z.string().trim().min(3).max(200).nullable(), okutuldu: z.boolean(), hedefKonumId: kimlik,
  // Okutulan etiketlerin lotu ya da numarası, okutma sırasıyla: birden çok lotlu bırakma eksik alınınca parça önce bunlardan düşer.
  okutulanlar: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  kaynakKimligi: z.string().trim().min(3).max(80),
}).strict();
export type FasonTeslimAlGovdesi = z.input<typeof fasonTeslimAlGovdesi>;

// ---- 3187 a: teslim penceresi (öneri kartları ve hızlı liste) -----------------------------------------------------------------------
// Verilebilecek lotlar çıkış önerisinin sırasıyla (2099-4 a, 2099-5 a): konum, lot, depoya giriş ve son kullanma tarihi. `onerilen`
// önerinin o lottan düşen payıdır; öneride olmayan lotta null. Yalnız serbest stok; statülü parça elle seçilen konumdan gider.
// 3191 a: sıra o teslim için seçilir; verilmezse bugünkü kural (son kullanma tarihi olan önce, yoksa ilk giren).
export const LOT_SIRALARI = ['fefo', 'fifo', 'lifo'] as const;
export type LotSirasi = (typeof LOT_SIRALARI)[number];
// uretimEmriId: malzeme bu emre verilecek; başka emre hazırlanmış üretim lotu önerilmez (verilmezse hiçbiri önerilmez).
export const teslimLotlariSorgusu = z.object({ miktar: miktarSemasi, sira: z.enum(LOT_SIRALARI).optional(), uretimEmriId: kimlik.optional() });
export const teslimLotlariCevabi = z.object({
  veriYetersiz: z.boolean(),
  yeterli: z.boolean(),
  mevcut: ondalikMetinSemasi,
  lotlar: z.array(z.object({
    bakiyeId: z.number().int(), konumId: z.number().int(), konumKod: z.string(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(),
    miktar: ondalikMetinSemasi, ilkGiris: zamanSemasi, sonKullanma: z.string().nullable(), onerilen: ondalikMetinSemasi.nullable(),
  })),
});
export type TeslimLotlariCevabi = z.output<typeof teslimLotlariCevabi>;
// İstek birden çok lottan karşılanır: her parça kendi teslim kaydıdır, istek parçaların sonuncusu alınınca kapanır (1229 a ile aynı
// kapanış). `okutuldu` yalnız kayda düşer (okutmadan teslim serbesttir); sunucu lotu ve miktarı her parçada yeniden denetler.
export const istegeLotlarlaGonderGovdesi = z.object({
  // refakatPartisiId (3916): emre giden lotlu hammadde kartla gider; pencere kartı dönüştürünce parça o kartla yinelenir.
  parcalar: z.array(z.object({ konumId: kimlik, partiId: buyukKimlik.nullable(), miktar: miktarSemasi, okutuldu: z.boolean(), refakatPartisiId: kimlik.nullable().optional() })).min(1).max(10),
  kaynakKimligi: z.string().trim().min(3).max(100),
  // 4475 D3: isteğin emrinde teslim edilen adım; her parça bu adımla kaydolur, etiket OP'yi buradan basar.
  isEmriId: kimlik.nullable().optional(),
  // 5279: parçaların toplamı için tek onay.
  baskaIsOnayi: baskaIsOnayi.optional(),
});
export type IstegeLotlarlaGonderGovdesi = z.input<typeof istegeLotlarlaGonderGovdesi>;
// Panelin tek okuması: bana gelenler (kapsamımdaki istasyonlara; depo işlemi olana depo konumlarına), gönderdiklerim ve isteklerim.
export const teslimKutusuCevabi = z.object({
  gelenler: z.array(teslim),
  gonderdiklerim: z.array(teslim),
  isteklerim: z.array(izliIstek),
  // Soru 96: kapsamımdaki istasyonlardan istenenler (kabul ya da red bekler) ve okutarak alınan, itiraz süresi süren teslimler.
  bendenIstenenler: z.array(izliIstek).optional(),
  okutarakAlinanlar: z.array(teslim).optional(),
  // Kaynak olarak seçilebilen istasyonlar (kişinin kapsamı); hedef olarak bütün aktif istasyonlar ve depo konumları.
  istasyonlar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  hedefIstasyonlar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  depoKonumlari: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() })),
  // Serbest ara alanlar (istasyona bağlı olmayan bekleme yerleri): herkes bırakır ve alır; bırakılan teslim hemen alınmış sayılır.
  araAlanlar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() })),
  // Kişinin şu an bulunduğu istasyon (açık işi ya da kapsamındaki tek istasyon); bilinmiyorsa null (STK-T7).
  buradakiIstasyonId: z.number().int().nullable(),
  // 5440: rotası biten parçanın bırakılacağı yerler, önerilen sırayla. raf: depoya geçer, gözünü depocu seçer; konumu arka plandaki depo
  // girişidir, adı ekranda yazılmaz. yer yalnız çizili sevkiyat alanında gelir.
  sonAdimYerleri: z.array(z.object({
    konumId: z.number().int(), tur: z.enum(['sevkiyat', 'raf', 'zemin', 'ara']), kod: z.string(), ad: z.string().nullable(), yer: z.string().nullable(),
  })).optional(),
  // 4653: kişinin kapsamındaki atandığı istasyonlar (istasyon ya da makine ataması, bugün geçerli); konum seçiminde önce bunlar gelir.
  atananIstasyonIdler: z.array(z.number().int()).optional(),
  // Teslim et'teki harita: depo zemini dama tahtası (harfler ön kenar boyunca, numaralar içeri); kare konumu "D-<kare>" kodlu
  // depo konumudur. Yerleşim yoksa null.
  harita: z.object({
    bina: z.object({ x0: z.number(), x1: z.number(), z0: z.number(), z1: z.number() }), kareBoyu: z.number(),
  }).nullable(),
  // Taşıma yolu (#1304): istasyonların ve seçilebilen konumların Fabrika Haritası karesi; panel kaynaktan hedefe yolu bu
  // karelerle çizer. Haritada bölüm yoksa null; karesi olmayan yer listede yoktur.
  zemin: z.object({
    bolumler: z.array(z.object({ salonId: z.number().int(), kod: z.string(), sutunlar: z.array(z.string()), satirlar: z.array(z.string()) })),
    istasyonlar: z.array(z.object({ istasyonId: z.number().int(), salonId: z.number().int(), hucre: z.string() })),
    konumlar: z.array(z.object({ konumId: z.number().int(), salonId: z.number().int(), hucre: z.string() })),
  }).nullable(),
});
export type TeslimKutusuCevabi = z.output<typeof teslimKutusuCevabi>;
export type SonAdimYeri = NonNullable<TeslimKutusuCevabi['sonAdimYerleri']>[number];
// Son yaptıklarım (3085): kişinin bugünkü teslim ve taşıma kayıtları, yeniden eskiye; yalnız kendi kaydı okunur.
export const SON_ISLEM_DURUMLARI = ['yapildi', 'yolda', 'alindi', 'red', 'iptal'] as const;
export const sonIslemlerimCevabi = z.object({
  islemler: z.array(z.object({
    tur: z.enum(['teslim', 'tasima']), id: z.number().int(), no: z.string().nullable(),
    malzemeAd: z.string().nullable(), partiEtiketi: z.string().nullable(), miktar: ondalikMetinSemasi,
    nereye: z.object({ kod: z.string(), ad: z.string().nullable() }), aliciAd: z.string().nullable(),
    durum: z.enum(SON_ISLEM_DURUMLARI), redNedeni: z.string().nullable(), zaman: zamanSemasi, surum: surumSemasi.nullable(),
  })),
});
export type SonIslemlerimCevabi = z.output<typeof sonIslemlerimCevabi>;
export type SonIslem = SonIslemlerimCevabi['islemler'][number];
// İstek panelinin malzeme seçicisi: katalogdaki stoklanan kart ve kullanılabilir miktar; statülü stok ayrı satırda.
export const istekMalzemeSorgusu = z.object({ ara: z.string().trim().max(80).optional() });
export const istekMalzemeleriCevabi = z.object({
  malzemeler: z.array(z.object({
    id: z.number().int(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable(), tur: z.enum(KATALOG_TURLERI).optional(), kullanilabilir: ondalikMetinSemasi,
    statuler: z.array(z.object({ statuId: z.number().int(), miktar: ondalikMetinSemasi })),
  })),
});
export type IstekMalzemeleriCevabi = z.output<typeof istekMalzemeleriCevabi>;
// 3582: alternatif kartların toplu stok miktarı (kart föyü, sonra talep ve üretim seçicileri). Miktar istek seçicisiyle aynı tanımdır:
// depo konumlarındaki (raf, kabul, zemin) serbest ve şartlı bakiye; statüsüz olan kullanılabilir, statülü olan adıyla ayrı. Açık emre
// ayrılan (rezerve) düşülmez. Stok takibinde olmayan ya da bulunmayan kartta kullanilabilir null (sıfır uydurulmaz).
// elde (5457): Stok ekranının aynı kart için yazdığı sayılar. Boştaki miktar serbest eksi ayrılandır; ayrılan yalnız statüsüz olandır,
// statülü ayrılan ara durumdaki parçadandır ve serbestte zaten yoktur. gruplar toplamın nerede durduğudur, toplamı toplama eşittir.
export const STOK_GRUPLARI = ['kullanilabilir', 'kalite', 'fason', 'yolda', 'hurda', 'diger'] as const;
export type StokGrubu = (typeof STOK_GRUPLARI)[number];
export const MALZEME_MIKTARLARI_EN_COK = 50 as const;
export const malzemeMiktarlariSorgusu = z.object({
  idler: z.string().regex(/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,49}$/, 'idler en çok 50 kart numarasının virgüllü listesi olmalı.')
    .transform((m) => [...new Set(m.split(',').map(Number))]),
});
export const malzemeMiktarlariCevabi = z.object({
  satirlar: z.array(z.object({
    malzemeId: z.number().int(), birim: z.string().nullable(), kullanilabilir: ondalikMetinSemasi.nullable(),
    statuler: z.array(z.object({ statuId: z.number().int(), ad: z.string().nullable(), miktar: ondalikMetinSemasi })),
    elde: z.object({
      toplam: ondalikMetinSemasi, serbest: ondalikMetinSemasi, ayrilan: ondalikMetinSemasi,
      gruplar: z.array(z.object({ grup: z.enum(STOK_GRUPLARI), miktar: ondalikMetinSemasi })),
    }).nullable(),
  })),
});
export type MalzemeMiktarlariCevabi = z.output<typeof malzemeMiktarlariCevabi>;
export type MalzemeMiktari = MalzemeMiktarlariCevabi['satirlar'][number];
// 5000: satırın emri kapanmıştır; parçası sonraki istasyondaki eksisini kapatacağı için görünür.
const kapaliIs = z.enum(['bitti', 'iptal']);
// Teslim et: seçilen yerdeki stok (malzeme, parti, statü); yalnız kişinin gönderebildiği yer okunur.
export const yerdekiStokSorgusu = z.object({ istasyonId: kimlik.optional(), konumId: kimlik.optional() })
  .refine((v) => (v.istasyonId === undefined) !== (v.konumId === undefined), 'İstasyon ya da konum verin.');
export const yerdekiStokCevabi = z.object({
  satirlar: z.array(z.object({
    malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(),
    statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(), miktar: ondalikMetinSemasi,
    // 4494 D1: satırın emri (partiden ya da 4481 D2 rezerv payından); gönderim bununla yapılır.
    uretimEmriId: z.number().int().nullable().optional(), emirNo: z.string().nullable().optional(), rezervPayi: z.boolean().optional(), kapaliIs: kapaliIs.optional(), birAdet: z.number().positive().optional(),
    // 5835: adetle sayılmayan malzemenin birimi (kg, metre); yoksa sayı adettir.
    birim: z.string().optional(),
    // 5427: satırdaki hatalı pay, ayrıldığı istasyon başına; miktarın dışındadır ve yalnız o istasyona gönderilir. Kendi istasyonunda gelmez.
    hatali: z.array(z.object({ istasyonId: z.number().int(), ad: z.string(), miktar: ondalikMetinSemasi })).optional(),
  })),
});
export type YerdekiStokCevabi = z.output<typeof yerdekiStokCevabi>;
// QR Okut paneli (karar 91 a): stok.istek olan herkes okutur. Konum her zaman çözülür (teslim yeri olabilir); `satirlar` yalnız kişinin
// alabileceği yerde gelir, alamadığı yerde null. Malzeme ve lotta `yerler` yalnız alabileceği yerlerin serbest stoğudur (yoldaki düşülür).
export const okutYeri = z.object({ konumId: z.number().int(), kod: z.string(), ad: z.string().nullable(), tur: z.enum(KONUM_TURLERI), istasyonId: z.number().int().nullable() });
// Başkasının sepetindeki miktar (1338 a, 1342 a): yalnız bilgi; stok ayrılmaz, bırakırken sunucu serbest miktarı yeniden denetler.
const baskaSepetler = z.array(z.object({ konumId: z.number().int(), malzemeId: z.number().int(), partiId: z.number().int().nullable(), kisiAd: z.string().nullable(), miktar: ondalikMetinSemasi })).optional();
// 4704: okutulan kartın emri. kartAdedi kartın taşıdığı adet (eski kartta null); hedefAdimlar okutanın yapacağı adım, birden çok başlatılabilir
// adım varsa hepsi (sistem seçmez). Emrin hiçbir adımı okutanın istasyonunda değilse alan yoktur. engel: kartla iş açılmaz, parça gönderilmez;
// nedeni (kalite kararı bekleyen ya da kapanan lot).
const okutulanKartEmri = kartEmriSemasi.extend({ kartAdedi: z.number().nullable(), hedefAdimlar: z.array(z.number().int()).min(1), engel: z.string().nullable() }).optional();
const lotSecenegi = z.object({ acik: z.boolean(), metin: z.string() });
// 5415 D10: okutulan parçanın sırası fasondaysa Depo işlerindeki gidiş satırı (yer, adet, firma, neyi beklediği, düğmeler). Kartta, malzeme
// etiketinde ve üretim etiketinde gelir. Bekleyen iş yoksa, kişi Depo işlerini okuyamıyorsa ya da okuma düştüyse gelmez.
const okutulanFasonIsleri = z.array(z.lazy(() => fasonIsi)).optional();
export const okutCozCevabi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('yer'), yer: okutYeri, satirlar: yerdekiStokCevabi.shape.satirlar.nullable(), stok: kodCozCevabi.optional(), baskaSepetler }),
  z.object({
    tur: z.literal('malzeme'),
    // tur ve partinin emri (kart #95): panel Teslim et'te mamul ve yarı mamulü sevke, emri fasona yönlendirir; stok okuması gerektirmez.
    malzeme: z.object({ id: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), tur: z.enum(MALZEME_TURLERI).optional() }),
    parti: z.object({ id: z.number().int(), etiket: z.string(), uretimEmriId: z.number().int().nullable().optional() }).nullable(),
    yerler: z.array(okutYeri.extend({ partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(), statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(), miktar: ondalikMetinSemasi, siradaki: kartSiradaki.optional(), birAdet: z.number().positive().optional() })),
    // Soru 93 a: kapsam dışı istasyonlardaki serbest miktar; buradan teslim gönderilmez, Malzeme iste ile istenir ya da okutarak alınır.
    digerIstasyonlar: z.array(z.object({ istasyonId: z.number().int(), kod: z.string(), ad: z.string(), miktar: ondalikMetinSemasi })).optional(),
    // Refakat kartı okutulduysa (kart #123): kartın partisi ve kişinin alabileceği, o kartla yoldaki teslimler (Soru 118 a).
    refakat: refakatPartisi.optional(),
    gelenler: z.array(teslim).optional(),
    fasonIsleri: okutulanFasonIsleri,
    // Kartın satırları (Soru 128): kart okutulunca gelir; okutma yetkisi olan herkes görür (stok okuması gerekmez).
    kartSatirlari: z.array(refakatKartSatiri).optional(),
    // 5417: depo işlemi olanın okuttuğu geçerli kart. atanmis: kartın adımı kişinin atandığı istasyonda (kendi işi ona 4704 ekranıyla açılır);
    // engel: lotun kalite kararı; emirDurumu: emir okunamıyorsa null. yoldakiler: kart satırı olmayan (depodan numarasız kartla gönderilmiş)
    // yoldaki teslimler; okutana gelenler `gelenler`dedir.
    depoKarti: z.object({
      atanmis: z.boolean(), emirDurumu: emirDurumu.nullable(), engel: z.string().nullable(),
      yoldakiler: z.array(z.object({
        malzemeId: z.number().int(), partiId: z.number().int().nullable(), statuId: z.number().int().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI), miktar: ondalikMetinSemasi, kaynak: okutYeri, hedef: z.string().nullable(), birAdet: z.number().positive().optional(),
      })).optional(),
    }).optional(),
    // 4703: depodaki serbest satırdan kartla verilecek kalan; `yerler` satırın serbest miktarını taşımayı sürdürür.
    kartKalani: kartKalani.optional(),
    // 4703: lot etiketi okutuldu; lotun bu miktarı refakat kartıyla okutana yolda, kartla teslim alınır. Etiket: kart kapandıysa null.
    kartliYolda: z.array(z.object({ etiket: z.string().nullable(), teslimNo: z.string(), miktar: ondalikMetinSemasi })).optional(),
    // Tek kart (614 1a): refakat kartında okutmanın ana eylemi; gelen teslim varsa al, malzeme okutanın istasyonundaysa işi aç
    // (o istasyonda adım başlamışsa işe git, 3744), yoksa teslim et.
    anaEylem: z.enum(['teslim-al', 'isi-ac', 'ise-git', 'teslim-et']).optional(),
    // 4620 D4b: üretim lotu kartında üç seçenek (iş emri, teslim et, teslim al); uymayan kapalı, metni nedenidir. Eski kartta yok.
    lotSecenekleri: z.object({ isEmri: lotSecenegi, teslimEt: lotSecenegi, teslimAl: lotSecenegi, onerilen: z.enum(['is-emri', 'teslim-et', 'teslim-al']) }).optional(),
    kartEmri: okutulanKartEmri,
    // Stok okuması olana tam çözüm aynı cevapla gelir (tek istek); okuması olmayanda yoktur.
    stok: kodCozCevabi.optional(),
    baskaSepetler,
  }),
  // Raf etiketi (RAF:<kod>): raf stok yeri değildir; okutan rafın açık gözlerinden birini seçer.
  // Gözün içeriği (1338 a) yer okutmasıyla aynı kuraldır: alabileceği gözde serbest satırlar, alamadığında null.
  z.object({ tur: z.literal('raf'), raf: z.object({ id: z.number().int(), kod: z.string() }), gozler: z.array(okutYeri.extend({ satirlar: yerdekiStokCevabi.shape.satirlar.nullable().optional() })), baskaSepetler }),
  // 4404 D4: malzeme etiketi (TS). eylem okutana göredir (teslim-al, gonderdin, yolda, kapandi); kapanmış etikette `guncel` aynı emrin
  // malzemesiyle açılan en son teslimdir (parça şimdi orada ya da oraya yolda), yoksa null. Etiket okutma yetkisi olan herkese gelir.
  // 4475 D4: isi-ac / ise-git alınmış etiketin alan istasyonda işi açması (refakat kartı gibi, başlatmaz); adim etiketin alan adımı (yoksa null).
  // 4666: bekliyor: adıma bağlanmamış alınmış teslimin parçası ilerlemedi, bırakıldığı yerde rotadaki sıradaki adımını (siradaki) bekler.
  z.object({
    tur: z.literal('teslim'), kod: z.string(), teslim, eylem: z.enum(['teslim-al', 'isi-ac', 'ise-git', 'gonderdin', 'yolda', 'bekliyor', 'kapandi']), guncel: teslim.nullable(),
    adim: z.object({ opNo: z.number().int(), isEmriId: z.number().int() }).nullable().optional(),
    siradaki: z.object({ opNo: z.number().int(), ad: z.string() }).optional(),
    kartEmri: okutulanKartEmri,
    fasonIsleri: okutulanFasonIsleri,
  }),
  // Eski refakat kartı (UE:<emir>, 614 3a): teslimde geçmez; depodan refakat kartı istenir.
  z.object({ tur: z.literal('eski-kart'), kod: z.string(), uretimEmriId: z.number().int() }),
  // Kişi kodu (299 b): imzası ve süresi doğrulanmış; teslim o kişinin bulunduğu istasyona, o kişiye yazılır.
  z.object({
    tur: z.literal('kisi'), kod: z.string(), kisi: z.object({ id: z.number().int(), ad: z.string().nullable() }),
    istasyon: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }),
  }),
  z.object({ tur: z.literal('bilinmiyor'), kod: z.string() }),
]);
export type OkutCozCevabi = z.output<typeof okutCozCevabi>;
export type OkutYeri = z.output<typeof okutYeri>;
// Teslim al'da gösterilen kişi kodu: sunucu anahtarıyla imzalı, kısa süre geçerli; ekran süresi bitmeden yenisini alır.
export const kisiKoduCevabi = z.object({ kod: z.string(), gecerlilikSonu: zamanSemasi });
export type KisiKoduCevabi = z.output<typeof kisiKoduCevabi>;
// İstasyon sepeti (kart #1353): istasyondaki stok, getiren ya da üreten kişi ve emrin rotasındaki sonraki istasyon. Sonraki
// istasyon yoksa nedeni yazılır: son adım, fason adım ya da emrin rotası bu istasyondan geçmiyor (emirsiz malzeme dahil).
export const istasyonSepetiSorgusu = z.object({ istasyonId: kimlik });
// ayni-istasyon (4565): rotada hemen sonraki adım bu istasyonda; teslim gerekmez, parça burada sonraki adımda işlenir.
export const SONRAKI_YOK_NEDENLERI = ['son-adim', 'fason', 'ayni-istasyon', 'rota-disi'] as const;
export const istasyonSepetiCevabi = z.object({
  istasyon: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }),
  // Sepetten üretimde kullanılabilen emirler: bu istasyonda bitmemiş adımı olan, yayımlanmış ve kapanmamış emirler.
  emirler: z.array(z.object({ id: z.number().int(), emirNo: z.string() })),
  satirlar: z.array(z.object({
    malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), partiId: z.number().int().nullable(), partiEtiketi: z.string().nullable(),
    // miktar serbest olandır; yolda, gönderilip henüz alınmamış ve burada ayrılmış miktardır (kart #1410).
    statuId: z.number().int().nullable(), miktar: ondalikMetinSemasi, yolda: ondalikMetinSemasi, uretimEmriId: z.number().int().nullable(),
    // Serbest satırda gelmez. Aynı lotun serbest ve şartlı parçası iki ayrı satırdır; gönderim satırın kalitesiyle yazılır.
    kaliteDurumu: z.enum(KALITE_DURUMLARI).optional(),
    // 4494 D1: satırın emrinin numarası (Okut > Teslim et seçeneğinde yazılır); emirsiz satırda null.
    emirNo: z.string().nullable().optional(),
    // 4652 D3: emrin ürününün adı; satır emirsizse ya da satırın malzemesi zaten ürünse gelmez.
    urunAd: z.string().optional(),
    getiren: z.string().nullable(), gelis: zamanSemasi.nullable(),
    // Sepet süzgeci (soru 89): satıra son giren hareket üretim (giriş, aynı yerde statü dönüşümü) mi, başka yerden teslim mi; giriş yoksa null.
    koken: z.enum(['uretim', 'teslim']).nullable().optional(),
    sonraki: z.object({ istasyonId: z.number().int(), kod: z.string().nullable(), ad: z.string(), opNo: z.number().int() }).nullable(),
    sonrakiYok: z.enum(SONRAKI_YOK_NEDENLERI).nullable(),
    // 4565: sonrakiYok fason ya da ayni-istasyon iken rotada hemen sonraki adım; ileti onu OP no ve adıyla yazar.
    // fason (5031): gidecek parçanın adımı, istasyonun haritada çıkış alanı çizili mi ve götürülebilecek çizili sevkiyat alanları (5415: yoksa
    // götürme sunulmaz); yalnız sonrakiYok fason iken gelir.
    sonrakiAdim: z.object({
      opNo: z.number().int(), ad: z.string().nullable(), // birakilabilir ve birakmalar yalnız satırın yerinde bırakılmış, teslim alınmamış parça varken gelir; birakilabilir yerin bırakılmamış adedidir.
      fason: z.object({
        isEmriId: z.number().int(), cikisAlani: z.boolean(), alanlar: z.array(sevkiyatAlani), birakilabilir: z.number().int().optional(), birakmalar: z.array(fasonBirakmasi).optional(),
      }).optional(),
    }).nullable().optional(),
    // 5440: rotası biten parça depo türündeki istasyonda üretildi; depodadır, teslim istenmez, rafa yerleştirme Depo işleri'ndedir.
    // sevkiyatAlani: haritada çizili alan var, parça istenirse oraya taşınır.
    depoda: z.object({ sevkiyatAlani: z.boolean() }).optional(),
    // 5340: parçayı üreten adım; aynı istasyonda iki adımı olan işte parça kendi adımında gösterilir. Bilinmiyorsa gelmez.
    uretenOpNo: z.number().int().optional(),
    // 4570: teslimsiz üretim etiketi. etiketlenen, satırın açık etiketli payıdır (etiketler eksi yolda ya da teslim edilmiş teslime bağlanan);
    // sonEtiketId yeniden basılacak son etiket. Etiketi olmayan satırda ikisi de gelmez.
    etiketlenen: ondalikMetinSemasi.optional(),
    sonEtiketId: z.number().int().optional(),
    // 4481 D2: satırın emri partiden değil emrin rezervinden (emirsiz partinin payı); gönderim emirle yazılır.
    rezervPayi: z.boolean().optional(),
    kapaliIs: kapaliIs.optional(),
    // 4700: satır emrin burada ürettiğinden az gösteriyorsa payın geçtiği öteki konumlar; fark yoksa gelmez.
    baskaYerde: z.array(z.object({ konumKod: z.string(), miktar: ondalikMetinSemasi })).optional(),
    // 4698: teslim.birAdet ve teslim.birim ile aynı; miktarlar stok biriminde kalır, ekran adet yazar ve okur ya da birimi yazar.
    birAdet: z.number().positive().optional(), birim: z.string().optional(),
  })),
});
export type IstasyonSepetiCevabi = z.output<typeof istasyonSepetiCevabi>;
// 4570: sonraki adımı aynı istasyonda ya da fason olan üretim satırının etiketi teslim yazmadan basılır. Satır anahtarı sepet satırınınkidir;
// miktar verilmezse etiketsiz kalanın tamamı. yeniden: son etiketi döner, yeni adet yazmaz.
export const uretimEtiketiGovdesi = z.object({
  istasyonId: kimlik, malzemeId: kimlik, partiId: buyukKimlik.nullable(), statuId: kimlik.nullable(), uretimEmriId: kimlik,
  miktar: miktarSemasi.optional(), yeniden: z.literal(true).optional(), kaynakKimligi: z.string().trim().min(3).max(100),
});
export type UretimEtiketiGovdesi = z.input<typeof uretimEtiketiGovdesi>;
export const uretimEtiketiCevabi = z.object({
  etiket: z.object({ id: z.number().int(), no: z.string(), miktar: ondalikMetinSemasi }),
  // Basımdan sonra satırın açık etiketli payı ve etiketsiz kalanı.
  etiketlenen: ondalikMetinSemasi, etiketsiz: ondalikMetinSemasi,
  // 4620 D8: emir üretim lotuyla yürüyorsa etiket yine basılır, lot kartının kullanılacağı uyarısı döner (lotsuz emirde yok).
  uyari: z.string().nullable().optional(),
});
export type UretimEtiketiCevabi = z.output<typeof uretimEtiketiCevabi>;
export type IstasyonSepetiSatiri = IstasyonSepetiCevabi['satirlar'][number];
// Teslim edilmeyen parçayı kullanacak istasyon çeker (kart #1289): öteki istasyonların sepetinde sonraki adımı bu istasyon olan satırlar.
export const gelecekSepetCevabi = z.object({
  satirlar: z.array(istasyonSepetiCevabi.shape.satirlar.element.extend({ kaynak: istasyonSepetiCevabi.shape.istasyon })),
});
export type GelecekSepetCevabi = z.output<typeof gelecekSepetCevabi>;
// Terminalin iki sepeti (745, kullanıcı kararı 758 a): seçili emir için gelen (önceki adımlarda üretilip buraya gelmemiş parça ve bu
// istasyona yoldaki teslim; çekme) ve çıkan (burada duran parça ve rotadaki sonraki istasyon; itme). Satırlar var olan iki okumanın aynısıdır.
export const istasyonSepetleriSorgusu = z.object({ istasyonId: kimlik, uretimEmriId: kimlik });
export const istasyonSepetleriCevabi = z.object({
  istasyon: istasyonSepetiCevabi.shape.istasyon,
  gelen: z.object({ bekleyen: gelecekSepetCevabi.shape.satirlar, yolda: z.array(teslim) }),
  cikan: istasyonSepetiCevabi.shape.satirlar,
  // 4564: emrin bu istasyondan teslim edilen miktarı malzeme başına (yoldaki ve alınan; red ve iptal sayılmaz). Terminal adet birimlileri toplar.
  edilen: z.array(z.object({ malzemeId: z.number().int(), kod: z.string().nullable(), statuId: kimlik.nullable().optional(), miktar: ondalikMetinSemasi })),
  // 4698: emrin parçası stokta malzemesinin biriminde durur (ara adımda hammadde kg olabilir). birAdet: bir parçanın o satırdaki miktarı.
  parcaBirimleri: z.array(z.object({ malzemeId: kimlik, statuId: kimlik.nullable(), birAdet: z.number().positive() })).optional(),
});
export type IstasyonSepetleriCevabi = z.output<typeof istasyonSepetleriCevabi>;
// 4569: terminalin Etiketler penceresi. Emrin bu istasyondan basılan etiketleri: teslimsiz üretim etiketi (4570) ve teslim etiketi; yeni önce.
// durum: üretim etiketinin açık payı varsa sepette; payı yoldaki teslime bağlıysa yolda; ötekiler teslim. Red ve iptal edilen teslim listede yok.
export const ISTASYON_ETIKETI_DURUMLARI = ['sepette', 'yolda', 'teslim'] as const;
// 5429: durumu tamamlar, olağan halde yoktur. karar-bekliyor: sepette, parçası burada kalite kararı bekliyor; kapandi: teslim, ama hiçbir
// parçası teslim edilmedi; hepsi burada satırından çıktı (sonraki adımda işlendi, hurda oldu ya da hatalı ayrılınca sağlamların lotu değişti).
export const ISTASYON_ETIKETI_HALLERI = ['karar-bekliyor', 'kapandi'] as const;
export const ISTASYON_ETIKETI_EN_COK = 200;
// 5346 D5: hatalı parça etiketinin hali Basılacaklar listesiyle aynıdır. bekliyor: o listededir; basildi: son ayrılma ya da karardan sonra
// basıldı; basilmadi: basılmadı ama listede de değil (basılmayacak dendi ya da listenin gün sınırından eski).
export const HATALI_ETIKET_HALLERI = ['bekliyor', 'basildi', 'basilmadi'] as const;
export type HataliEtiketHali = (typeof HATALI_ETIKET_HALLERI)[number];
export const istasyonEtiketleriCevabi = z.object({
  etiketler: z.array(z.object({
    tur: z.enum(['uretim-etiketi', 'teslim']), id: z.number().int(), no: z.string(), miktar: ondalikMetinSemasi, zaman: zamanSemasi,
    kisiAd: z.string().nullable(), hedef: z.string().nullable(), durum: z.enum(ISTASYON_ETIKETI_DURUMLARI), hal: z.enum(ISTASYON_ETIKETI_HALLERI).optional(), birAdet: z.number().positive().optional(),
  })),
  // 4620 D8: lotlu emirde istasyonda stoğu olan açık lot kartları (emrin ve ona katılmış kolların; birleşmiş, iptal ve -H yok), yeni önce.
  // miktar: lotun kart malzemesindeki bu istasyondaki bakiyesi. Yeniden basım POST /stok/uretim-lotlari/:id/yeniden-bas ile.
  lotKartlari: z.array(z.object({ id: z.number().int(), lotNo: z.string(), miktar: ondalikMetinSemasi, zaman: zamanSemasi, kisiAd: z.string().nullable() })).optional(),
  // 5346 D5: emrin ve ona katılmış kolların bu istasyonda ayrılan hatalı parçaları; geri alınan ve kabul edilip hattına dönen yoktur. Etiketi
  // bekleyen önce, sonra yeni önce. id: hatalı kaydı (etiketin kaydı); lotNo: ayrı lotu yoksa null; etiket: baskı defteri okunamazsa null.
  hataliParcalar: z.array(z.object({
    id: z.number().int(), lotNo: z.string().nullable(), opNo: z.number().int(), adet: z.number().int().positive(), neden: z.string(),
    karar: z.enum(HATALI_KARARLARI).nullable(), zaman: zamanSemasi, etiket: z.enum(HATALI_ETIKET_HALLERI).nullable(),
    // 5349: kararsız parçanın yeri, kararlının sonraki yeri; ayrı lotu yoksa ikisi de null.
    uretimEmri: z.object({ id: z.number().int(), emirNo: z.string() }), yer: hataliYeri.nullable(), sonraki: hataliSonrakiYeri.nullable(),
  })).optional(),
});
export type IstasyonHataliParcasi = NonNullable<z.output<typeof istasyonEtiketleriCevabi>['hataliParcalar']>[number];
export type IstasyonEtiketleriCevabi = z.output<typeof istasyonEtiketleriCevabi>;
// 5349: istasyonda ayrılıp kaliteye teslim edilmemiş hatalılar, hangi işin olursa olsun; iş bitince de listede kalır.
// hepsi: kaliteye yolda ya da kalitede kararını bekleyenler de gelir.
export const teslimBekleyenHatalilarSorgusu = z.object({ istasyonId: kimlik, hepsi: z.literal('1').optional() });
export const teslimBekleyenHatalilarCevabi = z.object({
  hataliParcalar: z.array(istasyonEtiketleriCevabi.shape.hataliParcalar.unwrap().element.extend({ adimAd: z.string().nullable().optional(), urunAd: z.string().nullable().optional() })),
});
export type BekleyenHatali = z.output<typeof teslimBekleyenHatalilarCevabi>['hataliParcalar'][number];
export type TeslimBekleyenHatalilarCevabi = z.output<typeof teslimBekleyenHatalilarCevabi>;
export const sepettenCekGovdesi = z.object({
  istasyonId: kimlik, kaynakIstasyonId: kimlik, malzemeId: kimlik, partiId: buyukKimlik.nullable(), statuId: kimlik.nullable(), miktar: miktarSemasi,
  kaynakKimligi: z.string().trim().min(3).max(120),
  // 4481 D2: emirsiz partinin aynı satırı birden çok emrin rezervine bölünür; çekilen pay satırın emriyle seçilir. Verilmezse ilk satır.
  uretimEmriId: kimlik.nullable().optional(),
  // Verilmezse serbest satır çekilir; karar bekleyen ve red parça çekilmez.
  kaliteDurumu: z.enum(['serbest', 'sartli']).optional(),
});
export type SepettenCekGovdesi = z.input<typeof sepettenCekGovdesi>;

// Üretime hazırlık (kart #1289): terminal başlatmadan önce sorar. Adımın girdisi istasyonda bir adetlik yoksa eksiktir; her eksik için
// istasyona malzeme isteği bir kez açılır (bulunduğu yerler açıklamaya yazılır). Eksik varken başlatma reddedilir.
export const uretimHazirligiGovdesi = z.object({ uretimEmriId: kimlik, istasyonId: kimlik });
export type UretimHazirligiGovdesi = z.input<typeof uretimHazirligiGovdesi>;
export const uretimHazirligiCevabi = z.object({
  hazir: z.boolean(),
  eksikler: z.array(z.object({
    malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(),
    // Bir adet için gereken ve istasyondaki serbest miktar.
    gereken: ondalikMetinSemasi, istasyonda: ondalikMetinSemasi,
    // Bulunduğu yerler (en eskisi önce); hiçbir yerde yoksa boş. istasyonId: yer bir istasyonsa (kart #1418, "Oradan al").
    // buEmrin: bu emre ayrılmış parti mi, emirsiz mi; aynı yerde ikisi ayrı satırdır. Emrin fason dönüşüyle kabule giren parça da bu emrindir (3942).
    // tur: yerin konum türü (3941: önceki adımın parçası depo tarafında yalnız mal kabulden alınır); konum okunamazsa null.
    yerler: z.array(z.object({
      konum: z.string(), miktar: ondalikMetinSemasi, konumId: z.number().int(), istasyonId: z.number().int().nullable(), tur: z.enum(KONUM_TURLERI).nullable(), buEmrin: z.boolean(),
    })),
    istek: z.object({ id: z.number().int(), no: z.string(), durum: z.enum(MALZEME_ISTEGI_DURUMLARI), yoldaTeslim: malzemeIstegi.shape.yoldaTeslim }).nullable(),
  })),
});
export type UretimHazirligiCevabi = z.output<typeof uretimHazirligiCevabi>;
// Teslim al'da istasyondaki işlerin girdileri (kart #1289): bitmemiş her adım için, adım bitene kadar görünür.
export const isMalzemeleriCevabi = z.object({
  isler: z.array(z.object({
    uretimEmriId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), adimAd: z.string(), calisiyor: z.boolean(), kalanAdet: z.number().int(),
    // 4843: emrin ürününün adı; bilinmiyorsa gelmez.
    urunAd: z.string().optional(),
    // 4876: emrin sıradaki adımı mı; başlatma denetimi eksiği yalnız bu adımda arar. Değilse alan gelmez.
    siradaki: z.literal(true).optional(),
    malzemeler: z.array(z.object({
      malzemeId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), tur: z.enum(KATALOG_TURLERI).optional(),
      // Miktarların birimi (kartın birimi); bilinmiyorsa null.
      birim: z.string().nullable(),
      // birAdet: bir adet için, yuvarlanmamış (0,0175 çubuk); gereken: kalan adet için. eksik: istasyondan beklenen bir adetlik yok.
      birAdet: ondalikMetinSemasi, gereken: ondalikMetinSemasi, istasyonda: ondalikMetinSemasi, eksik: z.boolean(),
      // Gerekenin emre elle verilenden (üretime sarf) karşılanan payı; istasyon bakiyesinde değildir. Yoksa alan gelmez.
      emreVerilen: ondalikMetinSemasi.optional(),
      // Bu emir için bu istasyona yolda, alınmamış miktar; istek onu düşer (4868). Yoksa alan gelmez.
      yolda: ondalikMetinSemasi.optional(),
      // 5250: bu adım için başka yerden (depo, istek ekranı) istenmiş, yola çıkmamış miktar; eksiği karşılamıyorsa gelir, istek onu düşer.
      istenen: ondalikMetinSemasi.optional(),
      yerler: uretimHazirligiCevabi.shape.eksikler.element.shape.yerler,
      istek: uretimHazirligiCevabi.shape.eksikler.element.shape.istek,
      // Önceki adımın parçası: depodan istenmez, yalnız bulunduğu istasyondan alınır.
      tasinan: z.boolean(),
      // 4985: eksik taşınan parçayı karşılayabilecek, bitmiş işten artan miktar; bu işe Planlama onayıyla verilir. bildirildi: açık onay isteğinin
      // zamanı. Artan yoksa alan gelmez.
      artan: z.object({ miktar: ondalikMetinSemasi, statuId: z.number().int(), bildirildi: zamanSemasi.nullable() }).optional(),
    })),
  })),
  acilanKartlar: z.array(acilanKart).optional(),
});
export type IsMalzemeleriCevabi = z.output<typeof isMalzemeleriCevabi>;
// İşin malzemesini tek dokunuşla iste (kart #1418): kaynak verilmezse ya da depo konumuysa eksik miktarla depodan istek açılır;
// emrin rotasındaki başka istasyonsa oradaki malzeme teslim kaydıyla bu istasyona alınır.
export const isMalzemesiIsteGovdesi = z.object({
  istasyonId: kimlik, uretimEmriId: kimlik, opNo: z.number().int(), malzemeId: kimlik, kaynakKonumId: kimlik.nullable(),
  // İstasyondan alırken yalnız bu emrin (true) ya da yalnız emirsiz (false) partisi; null ikisi.
  buEmrin: z.boolean().nullable().prefault(null),
  // 4843: kişinin onayladığı miktar; yazılacak miktar bu değilse sunucu yazmaz (409) ve ekran yenisini gösterir. Vermeyen istemcide denetlenmez.
  beklenenMiktar: ondalikMetinSemasi.optional(),
  kaynakKimligi: z.string().trim().min(3).max(100),
  kartOnayi: z.boolean().optional(),
});
export type IsMalzemesiIsteGovdesi = z.input<typeof isMalzemesiIsteGovdesi>;
export const artanOnayiIsteGovdesi = z.object({ istasyonId: kimlik, uretimEmriId: kimlik, opNo: z.number().int(), malzemeId: kimlik });
export type ArtanOnayiIsteGovdesi = z.input<typeof artanOnayiIsteGovdesi>;

// ---- Depo yerleşimi (2B düzenleyici; önizlemedeki eksen: rafın bölmeleri -z yönünde, derinlik x'te, açı saat yönünün tersine) ----
const metre = (en: number, boy: number) => z.number().min(en).max(boy);
const binaSemasi = z.object({ x0: metre(-500, 500), x1: metre(-500, 500), z0: metre(-500, 500), z1: metre(-500, 500) })
  .refine((b) => b.x1 - b.x0 >= 5 && b.z1 - b.z0 >= 5, 'Bina en az 5 × 5 m olmalı.');
const kabulSemasi = z.object({ x: metre(-500, 500), z: metre(-500, 500), genislik: metre(1, 200), derinlik: metre(1, 200) });
const fasonSemasi = z.object({ x: metre(-500, 500), z: metre(-500, 500), aci: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]) });
const yerlesimRafAlanlari = {
  kod: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,3}$/, 'Raf kodu 1-3 büyük harf ya da rakam olmalı.'),
  tur: z.enum(RAF_TURLERI),
  numaralama: z.enum(NUMARALAMALAR),
  ilkBolme: z.number().int().min(1).max(999),
  bolmeSayisi: z.number().int().min(1).max(80),
  katSayisi: z.number().int().min(1).max(10),
  bolmeGenislikM: metre(0.3, 6),
  derinlikM: metre(0.2, 3),
  katAraligiM: metre(0.2, 4),
  xM: metre(-500, 500),
  zM: metre(-500, 500),
  aci: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  onYuzTers: z.boolean(),
};
export const yerlesimRafi = z.object({ id: z.number().int(), surum: surumSemasi, ...yerlesimRafAlanlari, doluBolmeler: z.array(z.number().int()), stokluGoz: z.number().int() });
export type YerlesimRafi = z.output<typeof yerlesimRafi>;
export const yerlesimCevabi = z.object({
  depo: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }),
  yerlesim: z.object({ bina: binaSemasi, kabul: kabulSemasi, kareBoyu: metre(1, 50), sayimSuresiGun: z.number().int().min(1).max(365), fason: fasonSemasi, surum: surumSemasi }),
  raflar: z.array(yerlesimRafi),
});
export type YerlesimCevabi = z.output<typeof yerlesimCevabi>;
// Tek işlemde: yerleşim, değişen ve yeni raflar, kaldırılan raflar. Stoklu göz kaldırılamaz; numaralama değişirse gözler bölme
// sırasıyla yeni adrese geçer (stok gözle birlikte kalır).
export const yerlesimKaydetGovdesi = z.object({
  ...beklenenSurum,
  depoAdi: z.string().trim().min(1).max(60),
  bina: binaSemasi, kabul: kabulSemasi, kareBoyu: metre(1, 50), sayimSuresiGun: z.number().int().min(1).max(365), fason: fasonSemasi,
  raflar: z.array(z.object({ id: z.number().int().nullable(), surum: surumSemasi.nullable(), ...yerlesimRafAlanlari })).max(200),
  silinenler: z.array(z.object({ id: z.number().int(), surum: surumSemasi })).max(200),
});
export type YerlesimKaydetGovdesi = z.input<typeof yerlesimKaydetGovdesi>;
export type YerlesimKaydetKomutu = z.output<typeof yerlesimKaydetGovdesi>;

// ---- Stok içi arama (önizlemedeki Ctrl K): konum kodu ve adı, raf kodu, parti no, kart numarası ----------------------------------
// elleHedef: elle seçilen hedef aranır; sunucunun reddedeceği fason konumu önerilmez (4731).
export const araSorgusu = z.object({ q: z.string().trim().min(1).max(40), elleHedef: z.literal('1').optional() });
export const araCevabi = z.object({
  sonuclar: z.array(z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('konum'), konumId: z.number().int(), kod: z.string(), ad: z.string().nullable(), satirSayisi: z.number().int() }),
    z.object({ tur: z.literal('raf'), rafId: z.number().int(), kod: z.string(), rafTuru: z.enum(RAF_TURLERI) }),
    z.object({ tur: z.literal('parti'), partiId: z.number().int(), etiket: z.string(), malzemeId: z.number().int() }),
    z.object({ tur: z.literal('malzeme'), malzemeId: z.number().int(), ad: z.string().nullable(), kod: z.string(), toplam: ondalikMetinSemasi }),
  ])),
});
export type AraCevabi = z.output<typeof araCevabi>;

// gun null: sayım hatırlatması kapalı (stok.sayim-hatirlatma-gun boş), liste boştur.
export const sayimBekleyenlerCevabi = z.object({ gun: z.number().int().nullable(), gozler: z.array(z.object({ konumId: z.number().int(), kod: z.string(), sonSayim: zamanSemasi.nullable() })) });
export type SayimBekleyenlerCevabi = z.output<typeof sayimBekleyenlerCevabi>;

// DEP-60 (A7, #516): malzeme kartı sipariş noktasını (kritik seviye) ve depo yerini (varsayılan konum) stoktan gösterir.
// Kart, satırı kimliğiyle eşler; yalnız ikisinden biri dolu olan malzemeler gelir.
export const malzemeKartBilgisi = z.object({
  malzemeId: z.number().int(),
  kartKimligi: z.string().nullable(),
  kritikSeviye: ondalikMetinSemasi.nullable(),
  varsayilanKonum: z.string().nullable(),
});
export const malzemeKartBilgileriCevabi = listeCevapSemasi(malzemeKartBilgisi);
export type MalzemeKartBilgileriCevabi = z.output<typeof malzemeKartBilgileriCevabi>;

// ---- Zemin ızgarası (kart #1304) ----------------------------------------------------------------------------------
// Stok Merkezi kareleri Fabrika Haritası'ndan alır: bölümün harf (sütun) ve numara (satır) adları, karedeki öğeler (raf,
// istasyon, makine, alan; simgeyle çizilir) ve kareye düşen stok konumları. Konumun karesi bağlı olduğu öğenin karesidir.
export const ZEMIN_NESNE_TURLERI = ['raf', 'istasyon', 'makine', 'alan'] as const;
export const zeminCevabi = z.object({
  bolumler: z.array(z.object({
    salonId: z.number().int(), kod: z.string(), ad: z.string(), surum: z.number().int(), depoKod: z.string().nullable(),
    sutunlar: z.array(z.string()), satirlar: z.array(z.string()),
    nesneler: z.array(z.object({
      tur: z.enum(ZEMIN_NESNE_TURLERI), id: z.number().int(), kod: z.string().nullable(), ad: z.string(), altTur: z.string(), hucre: z.string(),
      // 4604: kapladığı kare aralığı (sıfırdan); öğe bütün karelerinde çizilir.
      kapsam: z.object({ sutun0: z.number().int(), sutun1: z.number().int(), satir0: z.number().int(), satir1: z.number().int() }),
    })),
    konumlar: z.array(z.object({ id: z.number().int(), kod: z.string(), tur: z.enum(KONUM_TURLERI), hucre: z.string(), aralik: z.string(), satirSayisi: z.number().int() })),
  })),
  istasyonlar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), tip: z.string(), salonId: z.number().int().nullable() })),
});
export type ZeminCevabi = z.output<typeof zeminCevabi>;

// Malzemenin emre ayrılması (rezerve; statuId null: serbest malzeme): terminal statüye geçirdiğinde kendiliğinden, Stok Merkezi'nde elle. Kapanan ya da
// iptal edilen emrin ayrılanı sayılmaz.
export const rezerveSatirlari = z.array(z.object({ statuId: z.number().int().nullable(), uretimEmriId: z.number().int(), emirNo: z.string().nullable(), miktar: ondalikMetinSemasi }));
export const rezervelerCevabi = z.object({ rezerveler: rezerveSatirlari });
export type RezervelerCevabi = z.output<typeof rezervelerCevabi>;
// 2547 a (B-2482-12): statüde durup açık hiçbir emre ayrılmamış stok (rezervesi kaldırılan ya da emri kapanan). Aynı ürün ve OP'nin herhangi
// bir emri kullanabilir; plan onu bir emrin zincirinde görmez. Satır malzeme, statü ve kalite başınadır, red yoktur; sahipsiz = miktar - ayrilan (açık emirlere).
export const sahipsizStatuluCevabi = z.object({
  satirlar: z.array(z.object({
    malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), statuId: z.number().int(), kaliteDurumu: z.enum(KALITE_DURUMLARI),
    miktar: ondalikMetinSemasi, ayrilan: ondalikMetinSemasi, sahipsiz: ondalikMetinSemasi, konumlar: z.array(z.string()),
    // 2561 a: statüye son sokan emir ve statüdeki son hareket; iz yoksa null.
    kaynakEmirId: z.number().int().nullable().optional(), kaynakEmirNo: z.string().nullable().optional(), sonHareket: zamanSemasi.nullable().optional(),
  })),
});
export type SahipsizStatuluCevabi = z.output<typeof sahipsizStatuluCevabi>;
// 4967 RT-1: depodaki statülü miktar ile emirlere göre süreçte bekleyen miktar, ürün ve OP başına. Bilinmeyen miktar null'dır. depoda redi
// saymaz, karar bekleyeni sayar (kararBekleyen ayrıca verilir). emirGorunur false ise çağıranın emir okuma yetkisi yoktur: emir miktarı,
// fark, emirler ve kaynak emir gelmez. elleVerilen: emre elle verildiği için depoda görünmeyen miktar; farktan
// düşülmüştür. neden: statüsü bilinen satırda emir tarafının neden hesaplanamadığı.
export const statuluKarsilastirmaCevabi = z.object({
  emirGorunur: z.boolean(),
  satirlar: z.array(z.object({
    anahtar: z.string(), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
    urunKod: z.string().nullable(), opNo: z.number().int().nullable(), statuler: z.array(z.string()),
    depoda: ondalikMetinSemasi.nullable(), emirlere: ondalikMetinSemasi.nullable(), fark: ondalikMetinSemasi.nullable(),
    sahipsiz: ondalikMetinSemasi.nullable(), kararBekleyen: ondalikMetinSemasi.nullable(), elleVerilen: ondalikMetinSemasi.nullable(),
    neden: z.enum(['rotada-yok', 'alt-parca', 'dal']).nullable(),
    emirler: z.array(z.object({ id: z.number().int(), no: z.string(), miktar: ondalikMetinSemasi })),
    kaynakEmir: z.object({ id: z.number().int(), no: z.string().nullable() }).nullable(), sonHareket: zamanSemasi.nullable(),
  })),
});
export type StatuluKarsilastirmaCevabi = z.output<typeof statuluKarsilastirmaCevabi>;
// 4985: bitmiş ya da iptal edilmiş işten artan işlenmiş parça, durduğu satırla. butun: numaralı üretim lotu, bölünmeden verilir. engel: parça şu an
// verilemiyorsa nedeni. devirler: geri alınmamış son onaylar.
export const artanParcalarCevabi = z.object({
  satirlar: z.array(z.object({
    malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), statuId: z.number().int(), konumId: z.number().int(), konumKod: z.string(),
    partiId: z.number().int().nullable(), lotNo: z.string().nullable(), kaliteDurumu: z.enum(KALITE_DURUMLARI), eskiEmirId: z.number().int(), eskiEmirNo: z.string().nullable(),
    miktar: ondalikMetinSemasi, butun: z.boolean(), engel: z.string().nullable(),
  })),
  devirler: z.array(z.object({
    id: z.number().int(), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), statuId: z.number().int(), konumKod: z.string(), lotNo: z.string().nullable(),
    miktar: ondalikMetinSemasi, eskiEmirNo: z.string().nullable(), yeniEmirNo: z.string().nullable(), kisiAd: z.string().nullable(), zaman: zamanSemasi,
  })),
});
export type ArtanParcalarCevabi = z.output<typeof artanParcalarCevabi>;
// statuId, partiId: verilecek satırın hâli ve lotu; verilmezse yalnız iki işin rota revizyonu karşılaştırılır.
export const artanHedefleriSorgusu = z.object({
  eskiEmirId: z.coerce.number().int().positive(), statuId: z.coerce.number().int().positive().optional(), partiId: z.coerce.number().int().positive().optional(),
});
export type ArtanHedefleriIstegi = z.output<typeof artanHedefleriSorgusu>;
// Aynı ürünün açık işleri; engel: parça bu işe verilemiyorsa nedeni.
export const artanHedefleriCevabi = z.object({
  isler: z.array(z.object({ uretimEmriId: z.number().int(), emirNo: z.string(), adet: z.number().int(), engel: z.string().nullable() })),
});
export type ArtanHedefleriCevabi = z.output<typeof artanHedefleriCevabi>;
export const artanVerGovdesi = z.object({
  malzemeId: kimlik, konumId: kimlik, partiId: kimlik.nullable(), statuId: kimlik, kaliteDurumu: z.enum(['serbest', 'sartli']), eskiEmirId: kimlik, uretimEmriId: kimlik, miktar: miktarSemasi,
});
export type ArtanVerGovdesi = z.input<typeof artanVerGovdesi>;
export type ArtanVerKomutu = z.output<typeof artanVerGovdesi>;
// eksiKalan: yeni işin eksisi, parça işin istasyonunda alınana kadar açık kalır.
export const artanVerCevabi = z.object({ devirId: z.number().int().nullable(), eksiKalan: z.boolean(), uyari: z.string().optional() });
export type ArtanVerCevabi = z.output<typeof artanVerCevabi>;
export const rezerveEtGovdesi = z.object({ malzemeId: kimlik, statuId: kimlik, uretimEmriId: kimlik, miktar: miktarSemasi });
export type RezerveEtGovdesi = z.input<typeof rezerveEtGovdesi>;
export type RezerveEtKomutu = z.output<typeof rezerveEtGovdesi>;
// Miktar verilmezse emrin bu statüdeki bütün ayrılanı kalkar; neden zorunludur (kim ve ne zaman kaydedilir).
export const rezerveKaldirGovdesi = z.object({
  malzemeId: kimlik, statuId: kimlik.nullable(), uretimEmriId: kimlik, miktar: miktarSemasi.optional(),
  neden: z.string().trim().min(1, 'Neden zorunlu.').max(200),
});
export type RezerveKaldirGovdesi = z.input<typeof rezerveKaldirGovdesi>;
export type RezerveKaldirKomutu = z.output<typeof rezerveKaldirGovdesi>;

// ---- Malzeme fişi (293 a, 294 c, 295 a, 298 a; kart #492) ---------------------------------------------------------------------------
// Fiş stoğundur ve stok hareketinden doğar; elle düzenlenmez. Emir fişleri (sarf, üretimden giriş, fire) emir açılınca boş açılır;
// sayım ve depolar arası (Logo ambarı farklı) taşıma fişi komut başına tek fiştir. Logo durumu Logo modülündedir; stok onu çözücüyle okur.
export const MALZEME_FISI_TURLERI = ['sarf', 'uretim_girisi', 'fire', 'sayim_fazlasi', 'sayim_eksigi', 'ambar'] as const;
export type MalzemeFisiTuru = (typeof MALZEME_FISI_TURLERI)[number];
// 4760: SmartES devreye almasının kendi fişleri: düşülen hammadde, depoya giren bitmiş parça, ara parça. Emrin olağan fişine karışmaz,
// Belgeler listesine girmez; yalnız emrin Fişler sekmesinde görünür. Hammadde ve bitmiş parça fişi Logo'ya yalnız kişi gönderirse gider, ara
// parçanın Logo'da karşılığı yoktur.
export const DEVREYE_FISI_TURLERI = ['devreye_sarf', 'devreye_giris', 'devreye_ara'] as const;
export type DevreyeFisiTuru = (typeof DEVREYE_FISI_TURLERI)[number];
export type DevreyeLogoFisi = Exclude<DevreyeFisiTuru, 'devreye_ara'>;
export const EMIR_FISI_TURLERI = ['sarf', 'uretim_girisi', 'fire'] as const satisfies readonly MalzemeFisiTuru[];
// Malzeme fişleri listesinde mal kabul belgesi de görünür (515 a); Logo'ya gitmez, irsaliye Logo'da kesilip mal kabulle eşlenir (K7).
// Liste türü bu yüzden fiş türünden ayrıdır: Logo'ya giden fiş türleri (MalzemeFisiTuru) değişmez.
// Belgeler listesi (2023 b): malzeme fişleri, mal kabul, teslim fişi, toplama listesi ve hareket fişi tek listede.
export const LISTE_FISI_TURLERI = [...MALZEME_FISI_TURLERI, 'mal_kabul', 'teslim_fisi', 'toplama', 'hareket_fisi'] as const;
export type ListeFisiTuru = (typeof LISTE_FISI_TURLERI)[number];
// Fiş türünün Logo'ya gidiş biçimi Logo ayarıdır; stok yalnız gösterir ve elle gönderim isteğini yazar.
export const FIS_GONDERIM_SEKILLERI = ['kapali', 'otomatik', 'elle'] as const;
export type FisGonderimSekli = (typeof FIS_GONDERIM_SEKILLERI)[number];
// bekliyor: değişiklik Logo'ya gitmedi (bağlantı kapalı, sırada ya da elle gönderim bekliyor); gonderildi: Logo'daki fiş güncel;
// hata: son deneme başarısız; gonderilmez: tür kapalı ya da fişte satır yok. bilinmiyor: Logo modülü bağlı değil.
export const LOGO_FIS_DURUMLARI = ['bekliyor', 'gonderildi', 'hata', 'gonderilmez', 'bilinmiyor'] as const;
export type LogoFisDurumu = (typeof LOGO_FIS_DURUMLARI)[number];

export const logoFisBilgisi = z.object({
  durum: z.enum(LOGO_FIS_DURUMLARI),
  gonderimSekli: z.enum(FIS_GONDERIM_SEKILLERI).nullable(),
  // Kısa neden: bekleme nedeni ya da son hata metni. Yoksa null.
  neden: z.string().nullable(),
  kayitNo: z.string().nullable(),
  sonDeneme: zamanSemasi.nullable(),
  sonrakiDeneme: zamanSemasi.nullable(),
  denemeSayisi: z.number().int().min(0),
  ardisikHata: z.number().int().min(0),
});
export type LogoFisBilgisi = z.output<typeof logoFisBilgisi>;

export const malzemeFisiOzeti = z.object({
  id: z.number().int(),
  no: z.string(),
  tur: z.enum(MALZEME_FISI_TURLERI),
  acilis: zamanSemasi,
  uretimEmriId: z.number().int().nullable(),
  emirNo: z.string().nullable(),
  satirSayisi: z.number().int().min(0),
  // Elle gönderim ya da yeniden gönderim isteği; yoksa null.
  gonderimIstegi: zamanSemasi.nullable(),
  logo: logoFisBilgisi,
  // Gönder düğmesi: elle türde ya da hatalı fişte, satırı varken. Yetkiyi istemci ayrıca denetler; sunucu her istekte yeniden bakar.
  gonderilebilir: z.boolean(),
  surum: surumSemasi,
});
export type MalzemeFisiOzeti = z.output<typeof malzemeFisiOzeti>;
// Liste satırı: mal kabul satırında kimlik mal kabul belgesinindir (ayrıntısı /stok/mal-kabul/:id), Logo durumu "gonderilmez".
export const malzemeFisiListeSatiri = malzemeFisiOzeti.extend({
  tur: z.enum(LISTE_FISI_TURLERI),
  // Yalnız mal kabulde; yoksa null.
  irsaliyeNo: z.string().nullable(),
});
export type MalzemeFisiListeSatiri = z.output<typeof malzemeFisiListeSatiri>;

// Bütün miktarı müşterinin olan kartlar; ad yalnız müşterileri okuyana gelir.
export const musteriMallariCevabi = z.object({
  mallar: z.array(z.object({ malzemeId: z.number().int(), musteri: z.string().nullable() })),
  // Hem bizim hem müşterinin malı olabilen kartların eldeki müşteri partileri.
  partiler: z.array(z.object({ partiId: z.number().int(), malzemeId: z.number().int(), musteri: z.string().nullable() })),
});
export type MusteriMallariCevabi = z.output<typeof musteriMallariCevabi>;
// "Diğer" girişinin sorusu: verilen kartlardan kimin malzemesi olduğu sorulanlar ve kartta yazılı müşteri; ad yalnız müşterileri okuyana gelir.
export const kiminMalzemesiSorgusu = z.object({
  malzemeler: z.string().trim().max(600).regex(/^\d+(,\d+)*$/).transform((m) => [...new Set(m.split(',').map(Number))]).pipe(z.array(z.number().int().positive().max(2_147_483_647)).min(1).max(50)),
});
export const kiminMalzemesiCevabi = z.object({ sorulanlar: z.array(z.object({ malzemeId: z.number().int(), musteri: z.object({ id: z.number().int(), ad: z.string().nullable() }).nullable() })) });
export type KiminMalzemesiCevabi = z.output<typeof kiminMalzemesiCevabi>;
export const malzemeFisiSatiri = z.object({
  // Hurda satırında kart üretim emrinindir; kimlik yine malzeme kartıdır.
  malzemeId: z.number().int(),
  stokKodu: z.string().nullable(),
  malzemeAd: z.string().nullable(),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  // "Hurda" (üretimden girişte mamul hurdası) ya da null.
  aciklama: z.string().nullable(),
  // Yalnız ambar fişinde: kaynak ve hedef deponun Logo ambar numarası.
  kaynakAmbarNo: z.number().int().nullable(),
  hedefAmbarNo: z.number().int().nullable(),
  // Müşterinin malı: Logo'ya giden fişte yoktur.
  musteriMali: z.literal(true).optional(),
});
export type MalzemeFisiSatiri = z.output<typeof malzemeFisiSatiri>;

export const LOGO_FIS_SUZGECLERI = ['bekliyor', 'gonderildi', 'hata', 'gonderilmez'] as const;
export const malzemeFisleriSorgusu = z.object({
  ...listeSorguAlanlari(['acilis']),
  metin: z.string().trim().max(40).optional(),
  tur: z.enum(LISTE_FISI_TURLERI).optional(),
  logoDurumu: z.enum(LOGO_FIS_SUZGECLERI).optional(),
  uretimEmriId: kimlik.optional(),
  // 4470: malzeme içindeki Belgeler sekmesi; yalnız o malzemenin satırı olan belgeler.
  malzemeId: kimlik.optional(),
  // 4927: '1' ise hiç işlenmemiş boş fiş (satırı, değişikliği ve Logo izi olmayan) listeye ve toplama girmez. Belge no, emir, malzeme ya da
  // Logo durumuyla aranan listede uygulanmaz: aranan fiş "yok" denmez.
  bosHaric: z.literal('1').optional(),
});
export type MalzemeFisleriSorgusu = z.input<typeof malzemeFisleriSorgusu>;
export type MalzemeFisleriListesi = z.output<typeof malzemeFisleriSorgusu>;
export const malzemeFisleriCevabi = listeCevapSemasi(malzemeFisiListeSatiri);
export type MalzemeFisleriCevabi = z.output<typeof malzemeFisleriCevabi>;
export const malzemeFisiAyrintiCevabi = z.object({ fis: malzemeFisiOzeti, satirlar: z.array(malzemeFisiSatiri), hareketler: z.array(hareket) });
export type MalzemeFisiAyrintiCevabi = z.output<typeof malzemeFisiAyrintiCevabi>;
// Gönder ve Yeniden gönder aynı komuttur; sunucu fişin türüne ve Logo durumuna göre izin verir.
// ---- Emrin fişleri (3175 a) -----------------------------------------------------------------------------------------------------------
// Emrin sayfasındaki "Fişler": tür başına kart ve emrin bütün stok hareketleri tek listede. Yalnız okuma; fiyat taşımaz. Ambar transferi ve
// teslim emre bağlı hareketlerden gelir; emre bağlanmayan transfer görünmez. "Hareket fişi" ayrı belge değildir, bu listedir.
// Rezerve (3179 a) fiş değil ayırma kaydıdır (ayır / kaldır, nedeniyle): stok miktarı değişmez, Logo'ya gitmez.
// 4760: devreye alma fişleri tek kartta toplanır; kart yalnız devreye alınmış emirde gelir.
export const EMIR_FIS_KARTLARI = ['uretim_girisi', 'fire', 'sarf', 'ambar', 'teslim', 'rezerve', 'devreye'] as const;
export type EmirFisKarti = (typeof EMIR_FIS_KARTLARI)[number];
// Hareketi yazan: terminal, Stok Merkezi'nden elle ya da başka bir akış (fason, sevk, kalite, CNC, emir). SmartES kaynak işi (3173) gelince eklenir.
export const HAREKET_YAZANLARI = ['terminal', 'elle', 'fason', 'sevk', 'kalite', 'cnc', 'emir'] as const;
export type HareketYazani = (typeof HAREKET_YAZANLARI)[number];
export const emirFisKartiSemasi = z.object({
  tur: z.enum(EMIR_FIS_KARTLARI),
  // Tek belgeyse numarası; birden çok belgede null (sayi dolu). Sarf, üretimden giriş ve fire emirle birlikte açılır (294 c).
  no: z.string().nullable(),
  belgeSayisi: z.number().int().min(0),
  satirSayisi: z.number().int().min(0),
  // Satırların birimi tekse net toplam; birimler karışıksa ya da satır yoksa null (sıfır uydurulmaz).
  toplam: ondalikMetinSemasi.nullable(),
  birim: z.string().nullable(),
  sonHareket: zamanSemasi.nullable(),
  // Logo'ya giden fişte (sarf, üretimden giriş, fire, ambar) durum; teslim ve rezerve Logo'ya gitmez: null. Birden çok ambar fişinde en kötüsü.
  logo: z.enum(LOGO_FIS_DURUMLARI).nullable(),
});
export type EmirFisKartiCevabi = z.output<typeof emirFisKartiSemasi>;
export const emirHareketiSemasi = z.object({
  id: z.number().int(),
  zaman: zamanSemasi,
  tur: z.enum(EMIR_FIS_KARTLARI),
  // Geri alma satırı asıl hareketin türündedir ve miktarı eksidir. Rezervede ayırma artı, kaldırma eksidir.
  geriAlma: z.boolean(),
  belgeNo: z.string().nullable(),
  malzemeId: z.number().int(),
  malzemeKod: z.string().nullable(),
  malzemeAd: z.string().nullable(),
  birim: z.string().nullable(),
  partiEtiketi: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  kaynakKonumKod: z.string().nullable(),
  hedefKonumKod: z.string().nullable(),
  opNo: z.number().int().nullable(),
  kaynak: z.enum(HAREKET_YAZANLARI),
  kisiAd: z.string().nullable(),
  // Rezerve satırında neden ("Emir açılışı", "Emir iptal edildi", elle kaldırmada yazılan); düzeltilmiş devreye alma satırında gerekçe; ötekilerde null.
  aciklama: z.string().nullable(),
  // Devreye almanın geri alınmamış satırı düzeltilebilir; yetkiyi sunucu ayrıca denetler.
  duzeltilebilir: z.boolean(),
});
export type EmirHareketi = z.output<typeof emirHareketiSemasi>;
// 4760 D4: emrin devreye alma fişleri. Gönder ve Vazgeç düğmelerini sunucu söyler; yetkiyi her istekte yeniden denetler.
export const devreyeFisi = z.object({
  id: z.number().int(),
  no: z.string(),
  tur: z.enum(DEVREYE_FISI_TURLERI),
  acilis: zamanSemasi,
  satirlar: z.array(malzemeFisiSatiri),
  logo: logoFisBilgisi,
  // Logo'daki fiş CORE'dakinden farklı: düzeltildi ya da devreye alma geri alındı; kişi basmadan değişmez.
  logodaEski: z.boolean(),
  // Kişi gönderdi, Logo'ya gitmesi bekleniyor.
  istekBekliyor: z.boolean(),
  gonderilebilir: z.boolean(),
  vazgecilebilir: z.boolean(),
  surum: surumSemasi,
});
export type DevreyeFisi = z.output<typeof devreyeFisi>;
export const emirFisleriCevabi = z.object({ kartlar: z.array(emirFisKartiSemasi), hareketler: z.array(emirHareketiSemasi), devreyeFisleri: z.array(devreyeFisi) });
export type EmirFisleriCevabi = z.output<typeof emirFisleriCevabi>;

export const malzemeFisiGonderGovdesi = z.object({ ...beklenenSurum });
export type MalzemeFisiGonderGovdesi = z.input<typeof malzemeFisiGonderGovdesi>;

// 4760 D4: devreye almanın yazdığı stok satırının düzeltmesi. Hammaddede miktar, malzeme ve alındığı yer; girişte ve ara parçada yalnız miktar.
export const devreyeHareketiSorgusu = z.object({ malzemeId: kimlik.optional() });
export const devreyeHareketiCevabi = z.object({
  id: z.number().int(),
  fisNo: z.string(),
  yon: z.enum(['giris', 'cikis']),
  malzemeId: z.number().int(),
  malzemeKod: z.string().nullable(),
  malzemeAd: z.string().nullable(),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  konumId: z.number().int(),
  konum: z.string(),
  partiId: z.number().int().nullable(),
  // Karara bağlanan adedin miktarı; yeni miktar bunu aşamaz. Hammaddede sınır yalnız stoktur: null.
  enCok: ondalikMetinSemasi.nullable(),
  // Sorulan malzeme satır yazıldıktan sonra depoda sayılmışsa son sayımı: sayım düzeltmeyi zaten içeriyor olabilir, pencere uyarır.
  sonSayim: zamanSemasi.nullable(),
  // Kaynağı seçilebilen satırda (hammadde) sorulan malzemenin alınabileceği yerler.
  kaynakSecilir: z.boolean(),
  adaylar: z.array(z.object({ konumId: z.number().int(), konum: z.string(), partiId: z.number().int().nullable(), lotNo: z.string().nullable(), eldeki: ondalikMetinSemasi })),
});
export type DevreyeHareketiCevabi = z.output<typeof devreyeHareketiCevabi>;
export const devreyeDuzeltGovdesi = z.object({
  miktar: miktarSemasi,
  // null: aynı malzeme, aynı yer.
  kaynak: z.object({ malzemeId: kimlik, konumId: kimlik, partiId: kimlik.nullable() }).nullable(),
  gerekce: z.string().trim().min(1, 'Gerekçe yazın.').max(200),
});
export type DevreyeDuzeltGovdesi = z.input<typeof devreyeDuzeltGovdesi>;
export type DevreyeDuzeltKomutu = z.output<typeof devreyeDuzeltGovdesi>;
export const devreyeDuzeltCevabi = z.object({ hareketId: z.number().int() });

// Gece defter karşılaştırması (1692 a): son turun bakiye ile hareket defteri farkları. Tur yoksa karsilastirma null.
export const defterFarki = z.object({
  malzemeId: z.number().int(), malzemeAd: z.string().nullable(), konumId: z.number().int(), konumKod: z.string().nullable(),
  partiId: z.number().int().nullable(), lotNo: z.string().nullable(), statuId: z.number().int().nullable(), kaliteDurumu: z.string(),
  bakiye: z.string(), defter: z.string(),
});
export type DefterFarki = z.output<typeof defterFarki>;
// 5202: işin sayımlarının ve kalite kararlarının gerektirdiği stok ile iş adına yazılmış stok arasındaki fark; gece hesaplanır. yer: 'girdi' hammadde,
// 'hal' bir adımdan geçmiş parça (statuId), 'urun' biten parça. sonradanSayildi: işin son hareketinden sonra o malzemenin o hâli sayımla düzeltilmiş.
export const IS_STOK_NEDENLERI = [
  'malzemesiz', 'girdisiz', 'alt-parca', 'carpanli', 'sinirli-sayim', 'fason-red', 'adim-yok', 'atlanan-adim', 'malzeme-degisti', 'taninmayan-hareket', 'hata',
] as const;
export type IsStokNedeni = typeof IS_STOK_NEDENLERI[number];
export const isStokFarki = z.object({
  emirId: z.number().int(), emirNo: z.string(), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  yer: z.enum(['girdi', 'hal', 'urun']), statuId: z.number().int().nullable(), gereken: ondalikMetinSemasi, yazilan: ondalikMetinSemasi, fark: ondalikMetinSemasi, sonradanSayildi: z.boolean(),
});
export type IsStokFarki = z.output<typeof isStokFarki>;
// zaman null: henüz hesaplanmadı. guncel false: son gecenin hesabı yapılamadı, gösterilen zaman'ınkidir. Listeler sınırlıdır, sayılar tamdır.
export const isStokKarsilastirmasi = z.object({
  zaman: zamanSemasi.nullable(), guncel: z.boolean(), bakilan: z.number().int(), farkSayisi: z.number().int(), farklar: z.array(isStokFarki),
  hesaplanamayanSayisi: z.number().int(), hesaplanamayanlar: z.array(z.object({ emirId: z.number().int(), emirNo: z.string(), neden: z.enum(IS_STOK_NEDENLERI) })),
});
export type IsStokKarsilastirmasi = z.output<typeof isStokKarsilastirmasi>;
// Eski ilk parça kararlarının izi (5327). karisan: karar, sahipleri olan işlerin parçasına yazılmış; bekleyen: kararı verilmiş işin parçası hâlâ karar
// bekliyor. karar parçaya yazılandır; yerde o kaliteden orada kalan.
export const kararIzi = z.object({
  tur: z.enum(['karisan', 'bekleyen']), emirId: z.number().int(), emirNo: z.string(), karar: z.enum(['onay', 'ret']), zaman: zamanSemasi,
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), statuId: z.number().int().nullable(),
  konumId: z.number().int(), konumKod: z.string().nullable(), lotNo: z.string().nullable(), miktar: ondalikMetinSemasi, yerde: ondalikMetinSemasi,
  sahipler: z.array(z.object({ emirId: z.number().int(), emirNo: z.string() })),
});
export type KararIzi = z.output<typeof kararIzi>;
// 5247: yarı mamul stokta parçanın hangi işin olduğu. Ekranın bugünkü hesabı ile yazılı kaydın gece karşılaştırması; 'farkli' dışındaki farkların nedeni bilinir.
export const PARCA_SAHIBI_SINIFLARI = ['farkli', 'eksi', 'belirsiz', 'sahipsiz', 'aile', 'yer'] as const;
export type ParcaSahibiSinifi = typeof PARCA_SAHIBI_SINIFLARI[number];
export const PARCA_SAHIBI_KAPANISLARI = ['kilit', 'hata', 'silme', 'eski-geri-alma', 'acilmadi'] as const;
export type ParcaSahibiKapanisi = typeof PARCA_SAHIBI_KAPANISLARI[number];
// toplam: işlerin payı stoktaki miktarı tutmuyor. hareket: açılış ve sonraki hareketler kaydı vermiyor. issiz: silinmiş işe yazılı. hesap: hesap tamamlanamadı.
export const PARCA_SAHIBI_HATALARI = ['toplam', 'hareket', 'issiz', 'hesap'] as const;
export type ParcaSahibiHatasi = typeof PARCA_SAHIBI_HATALARI[number];
export const parcaSahibiFarki = z.object({
  sinif: z.enum(PARCA_SAHIBI_SINIFLARI), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  statuId: z.number().int(), konumId: z.number().int(), konumKod: z.string().nullable(), partiId: z.number().int().nullable(), lotNo: z.string().nullable(),
  // null: hiçbir işin değil.
  emirId: z.number().int().nullable(), emirNo: z.string().nullable(), ekranda: ondalikMetinSemasi, kayitta: ondalikMetinSemasi,
});
export type ParcaSahibiFarki = z.output<typeof parcaSahibiFarki>;
// zaman ve guncel isStokKarsilastirmasi'ndaki gibidir. bakilan, ayni ve siniflar stok satırı sayar; kapali ve hatali malzeme sayar.
export const parcaSahibiKarsilastirmasi = z.object({
  zaman: zamanSemasi.nullable(), guncel: z.boolean(), bakilan: z.number().int(), ayni: z.number().int(), siniflar: z.record(z.enum(PARCA_SAHIBI_SINIFLARI), z.number().int()),
  // kapali: karşılaştırma anında kaydı kapalı olanlar. acilamayan: gece yeniden açılamayıp kapalı kalanlar; null: bu gece daha açılmadı.
  kapali: z.record(z.enum(PARCA_SAHIBI_KAPANISLARI), z.number().int()), acilamayan: z.number().int().nullable(), farkSayisi: z.number().int(), farklar: z.array(parcaSahibiFarki),
  hatalar: z.array(z.object({ malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), neden: z.enum(PARCA_SAHIBI_HATALARI) })), hataSayisi: z.number().int(),
});
export type ParcaSahibiKarsilastirmasi = z.output<typeof parcaSahibiKarsilastirmasi>;
// 5512: stok kayıtlarının ne kadarı lota bağlı. İstasyon satırının sınıfları birbirini dışlar. eskiKartli: numarasız eski
// refakat kartının parçası. eskiAkista: stok hareketi olup lot akışına girmemiş iş.
const lotSayisi = z.number().int();
export const lotSayilari = z.object({
  zaman: zamanSemasi,
  acikIs: z.object({ toplam: lotSayisi, lotAkisinda: lotSayisi, eskiAkista: lotSayisi }), bolunmusIs: z.object({ toplam: lotSayisi, lotAkisinda: lotSayisi }),
  istasyonSatiri: z.object({ toplam: lotSayisi, uretimLotlu: lotSayisi, eskiKartli: lotSayisi, iseBagli: lotSayisi, alisLotlu: lotSayisi, lotsuz: lotSayisi }), eksiSatir: z.object({ toplam: lotSayisi, lotsuz: lotSayisi }),
  malKabul: z.object({ gun: lotSayisi, toplam: lotSayisi, lotsuz: lotSayisi }),
});
export type LotSayilari = z.output<typeof lotSayilari>;
// 2522: işe elle verilen (iş emri seçilmeden üretime sarf edilen) hammadde, geri alınan hariç. kayit ve is son gun günün; acikIs ve payAlanParti açık işlerin tamamınındır.
export const elleVerisSayilari = z.object({ zaman: zamanSemasi, gun: lotSayisi, kayit: lotSayisi, is: lotSayisi, acikIs: lotSayisi, payAlanParti: lotSayisi });
export type ElleVerisSayilari = z.output<typeof elleVerisSayilari>;
// 5522: üretim lotunun kaç kez kaybolduğu ve stok kuralının kaç kez bozulduğu; gece, lot akışına girmiş işlerde sayılır. Hata listesi değildir.
// sayi sayacın kendi birimidir (hareket, satır, sayım, iş ya da adet), is iş sayısı, isler o işlerin en çok LOT_SAYACI_IS_SINIRI tanesi.
export const LOT_SAYACI_IS_SINIRI = 20;
export const LOTSUZ_HAREKET_NEDENLERI = ['hammadde', 'islenmis', 'kartsiz-sayim', 'eksiden', 'elle', 'oteki'] as const;
export type LotsuzHareketNedeni = typeof LOTSUZ_HAREKET_NEDENLERI[number];
export const URUN_HESABI_ENGELLERI = ['malzemesiz', 'alt-parca', 'carpanli', 'sinirli-sayim', 'fason-red', 'adim-yok', 'son-adim-belirsiz', 'stoklanmaz'] as const;
export type UrunHesabiEngeli = typeof URUN_HESABI_ENGELLERI[number];
const lotSayaci = z.object({ sayi: lotSayisi, is: lotSayisi, isler: z.array(z.object({ emirId: z.number().int(), emirNo: z.string() })) });
export type LotSayaci = z.output<typeof lotSayaci>;
export const lotSayaclari = z.object({
  // zaman ve guncel isStokKarsilastirmasi'ndaki gibidir; hesap yokken sayaclar null'dır, sıfır değildir.
  zaman: zamanSemasi.nullable(), guncel: z.boolean(),
  sayaclar: z.object({
    bakilan: lotSayisi, gun: lotSayisi,
    // nedenler: işin ilk lotsuz hareketinin nedeni, iş başına bir. otekiler: 'oteki' sayılan işlerin en sık açıklama başlıkları.
    lotsuz: lotSayaci.extend({ nedenler: z.array(z.object({ neden: z.enum(LOTSUZ_HAREKET_NEDENLERI), is: lotSayisi, hareket: lotSayisi })), otekiler: z.array(z.object({ baslik: z.string(), is: lotSayisi })), otekiCok: z.boolean() }),
    eksi: lotSayaci.extend({ enEski: zamanSemasi.nullable() }), yanYana: lotSayaci, ustLot: lotSayaci.extend({ hammadde: lotSayisi, islenmis: lotSayisi }),
    lotSecilen: lotSayaci.extend({ sonGun: lotSayisi, enCokAday: lotSayisi }), lotsuzKarar: lotSayaci.extend({ kararsizLot: lotSayisi, kayitsizLot: lotSayisi }),
    tutansiz: lotSayaci.extend({ lotsuz: lotSayisi, lotlu: lotSayisi }),
    // null: SmartES bağlantısı kapalı.
    yazilamayan: lotSayaci.extend({ nedenler: z.array(z.object({ neden: z.string(), sayi: lotSayisi })) }).nullable(),
    biten: lotSayisi, tutmayan: lotSayaci.extend({ eksik: lotSayisi, fazla: lotSayisi, sartliEksik: lotSayisi }), kalan: lotSayaci,
    belirsiz: lotSayaci.extend({ sartliFazla: lotSayisi, sartliDusmus: lotSayisi, malzemesiz: lotSayisi }),
    hesaplanamayan: lotSayaci.extend({ nedenler: z.array(z.object({ neden: z.enum(URUN_HESABI_ENGELLERI), is: lotSayisi })) }),
  }).nullable(),
});
export type LotSayaclari = z.output<typeof lotSayaclari>;
// 5563 3b-1c: tutulan parçanın kaydı her gece stokla karşılaştırılır; ölçümdür, hiçbir kural okumaz. Miktarlar stok birimlerinin toplamıdır.
// ilk: karşılaştırılacak önceki gece yok. bos: bakılacak parça yok. yeniden: sunucu gün içinde yeniden başladı. yarim: işlenemeyen var. farkli: nedeni bilinmeyen fark var.
export const TUTAN_GECE_DURUMLARI = ['ilk', 'temiz', 'bos', 'yeniden', 'yarim', 'farkli'] as const;
export const TUTAN_FARK_TURLERI = ['kayitsiz', 'stokta-yok', 'serbestte', 'bilinmeyen', 'tutmayani-birakan', 'hatali-adedi'] as const;
export type TutanFarkTuru = typeof TUTAN_FARK_TURLERI[number];
const tutanKaydiFarki = z.object({
  tur: z.enum(TUTAN_FARK_TURLERI), malzemeId: z.number().int().nullable(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(), konumKod: z.string().nullable(), lotNo: z.string().nullable(),
  kaliteDurumu: z.enum(KALITE_DURUMLARI).nullable(), stokta: ondalikMetinSemasi, kayitta: ondalikMetinSemasi, miktar: ondalikMetinSemasi, hareketler: z.array(z.number().int()),
});
export type TutanKaydiFarki = z.output<typeof tutanKaydiFarki>;
export const tutanKaydiKarti = z.object({
  zaman: zamanSemasi.nullable(), guncel: z.boolean(),
  sonuc: z.object({
    durum: z.enum(TUTAN_GECE_DURUMLARI), artArda: lotSayisi, gece: lotSayisi,
    // Bütün gecelerin kapanışları. esit: bütünü bırakıldı ve satır satır aynı; ölçüte yalnız o girer.
    kapanis: z.object({ esit: lotSayisi, kismi: lotSayisi, aciklanan: lotSayisi, bekleyen: lotSayisi, fark: lotSayisi, karsilastirilamadi: lotSayisi, birakmayan: lotSayisi }), bekleyenKapanis: lotSayisi,
    bakilanParca: ondalikMetinSemasi, kayitli: ondalikMetinSemasi, partisiz: ondalikMetinSemasi, onceden: ondalikMetinSemasi, olaysiz: ondalikMetinSemasi, takaslanan: ondalikMetinSemasi, donusumden: ondalikMetinSemasi, islenemeyen: lotSayisi, yutulan: lotSayisi,
    turler: z.array(z.object({ tur: z.enum(TUTAN_FARK_TURLERI), satir: lotSayisi, miktar: ondalikMetinSemasi })), farkSayisi: lotSayisi, farklar: z.array(tutanKaydiFarki),
  }).nullable(),
});
export type TutanKaydiKarti = z.output<typeof tutanKaydiKarti>;
// 5515: yazılım hatasından etkilenmiş olabilecek işler; gece hesaplanır, kesin sonuç değildir. miktar en çok adettir, birim doluysa stok birimiyledir.
// once: beklemeden bakılacak. elde: parçanın sevk edilmemiş kısmı var. zaman null: henüz hesaplanmadı; guncel false: son gecenin hesabı yapılamadı, liste zaman'ınkidir.
export const BAKILACAK_IS_NEDENLERI = ['karismis', 'hurda', 'gecmis', 'erken', 'alis-lotu', 'kararda', 'takili', 'girmeyen', 'eksik-teslim', 'donen-malzeme', 'eksik-dal', 'atlanan-kirmizi'] as const;
export type BakilacakIsNedeni = typeof BAKILACAK_IS_NEDENLERI[number];
export const bakilacakIs = z.object({
  anahtar: z.string(), neden: z.enum(BAKILACAK_IS_NEDENLERI), once: z.boolean(), emirId: z.number().int().nullable(), emirNo: z.string().nullable(), opNo: z.number().int().nullable(),
  miktar: ondalikMetinSemasi.nullable(), birim: z.string().nullable(), malzemeId: z.number().int().nullable(), sevkEdildi: z.boolean(), elde: z.boolean(), ayrinti: z.array(z.string()),
});
export type BakilacakIs = z.output<typeof bakilacakIs>;
export const bakilacakIslerCevabi = z.object({ zaman: zamanSemasi.nullable(), guncel: z.boolean(), satirSayisi: z.number().int(), satirlar: z.array(bakilacakIs) });
export type BakilacakIslerCevabi = z.output<typeof bakilacakIslerCevabi>;
// 5588: alım kaleminden siparişsiz alınmış teslim. cift: aynı mal siparişin satırından da alınmış; bagsiz: sipariş aynı malı hâlâ bekliyor.
export const siparissizTeslim = z.object({
  tur: z.enum(['cift', 'bagsiz']), satirId: z.number().int(), malKabulId: z.number().int(), malKabulNo: z.string(), zaman: zamanSemasi,
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(), miktar: ondalikMetinSemasi,
  siparisNo: z.string(), siparistenGelen: ondalikMetinSemasi,
  siparisKabulleri: z.array(z.object({ id: z.number().int(), no: z.string(), zaman: zamanSemasi })),
});
export type SiparissizTeslim = z.output<typeof siparissizTeslim>;
export const defterFarklariCevabi = z.object({
  kararIzleri: z.array(kararIzi),
  // null: ayar kapalı (stok.parca-sahibi).
  parcaSahibi: parcaSahibiKarsilastirmasi.nullable(),
  // null: ayar kapalı (stok.gece-is-karsilastirmasi).
  isler: isStokKarsilastirmasi.nullable(),
  karsilastirma: z.object({ id: z.number().int(), zaman: z.string(), farkSayisi: z.number().int() }).nullable(),
  farklar: z.array(defterFarki),
  // Bakiyesi olan stok satırı; sıfırsa denetlenecek kayıt yoktur.
  stokSatiri: z.number().int(),
  // Yalnız sayfanın okumasında dolar; elle istenen denetim hesaplamaz.
  lotSayilari: lotSayilari.optional(),
  siparissizTeslimler: z.array(siparissizTeslim).optional(),
  // null: ayar kapalı (stok.gece-is-karsilastirmasi).
  lotSayaclari: lotSayaclari.nullable().optional(),
  // null: ayar kapalı (stok.gece-is-karsilastirmasi).
  tutanKaydi: tutanKaydiKarti.nullable().optional(),
  elleVeris: elleVerisSayilari.optional(),
});
// Elle istenen karşılaştırma (5110 D4). `kostu` false: az önce yapılmış karşılaştırmanın sonucu, yenisi yazılmadı.
export const defterDenetimiCevabi = defterFarklariCevabi.extend({ kostu: z.boolean() });
export type DefterDenetimiCevabi = z.output<typeof defterDenetimiCevabi>;
export type DefterFarklariCevabi = z.output<typeof defterFarklariCevabi>;

// ---- Seri liste (1915, 1914 teyit) ---------------------------------------------------------------------------------
// Okut panelinin Seri modu ve okuyucu hafızası: okutulan kodlar seçimsiz, kişinin taslak listesine sırayla düşer; stok değişmez.
// Liste yalnız sahibinindir. Satırlar bilgisayarda düzeltilip bir işe (taşıma, sayım, depo sepeti) verilir; işin kendi ucu ve
// yetkisi geçerlidir, burada yalnız "işlendi" işaretlenir.
export const SERI_KAYNAKLARI = ['okutma', 'hafiza'] as const;
export type SeriKaynagi = (typeof SERI_KAYNAKLARI)[number];
export const SERI_SATIR_SINIRI = 500;
export const seriListeOzeti = z.object({
  id: z.number().int(), kaynak: z.enum(SERI_KAYNAKLARI), acilis: z.string(), degisim: z.string(), kapanis: z.string().nullable(),
  satirSayisi: z.number().int(), acikSatir: z.number().int(),
});
export type SeriListeOzeti = z.output<typeof seriListeOzeti>;
export const seriListelerCevabi = z.object({ listeler: z.array(seriListeOzeti) });
export type SeriListelerCevabi = z.output<typeof seriListelerCevabi>;
// Adet yalnız sayılan etikette (lot, malzeme) dolu; göz, raf, kart ve tanınmayan kodda null.
export const seriSatiri = z.object({
  id: z.number().int(), sira: z.number().int(), kod: z.string(), adet: z.string().nullable(), okutma: z.string(), islendi: z.string().nullable(),
});
export type SeriSatiri = z.output<typeof seriSatiri>;
export const seriListeCevabi = z.object({ liste: seriListeOzeti, satirlar: z.array(seriSatiri) });
export type SeriListeCevabi = z.output<typeof seriListeCevabi>;
const seriKodu = z.string().trim().min(1).max(200);
// `listeId` yoksa yeni liste açılır (telefonun ilk okutması, hafıza aktarımı).
export const seriEkleGovdesi = z.object({
  listeId: buyukKimlik.optional(), kaynak: z.enum(SERI_KAYNAKLARI).prefault('okutma'), kodlar: z.array(seriKodu).min(1).max(SERI_SATIR_SINIRI),
});
export type SeriEkleGovdesi = z.input<typeof seriEkleGovdesi>;
export type SeriEkleKomutu = z.output<typeof seriEkleGovdesi>;
export const seriSatirParametresi = z.object({ id: buyukKimlik, satirId: buyukKimlik });
export const seriAdetGovdesi = z.object({ adet: sifirOlabilirMiktar });
export type SeriAdetGovdesi = z.input<typeof seriAdetGovdesi>;
export const seriIslendiGovdesi = z.object({ satirIdler: z.array(buyukKimlik).min(1).max(SERI_SATIR_SINIRI) });
export type SeriIslendiGovdesi = z.input<typeof seriIslendiGovdesi>;
export const seriListeParametresi = z.object({ id: buyukKimlik });

// ---- Başlangıç stoğu (3129, 3134 a) ---------------------------------------------------------------------------------
// Excel'den toplu giriş: istemci sütunları eşler ve satırları düzeltir; sunucu son satırları mal kabul kurallarıyla yeniden denetler.
// Satır alanları metindir: hatalı değer bütün isteği düşürmez, satırın denetim sonucunda döner.
const baslangicMetni = (n: number) => z.string().trim().max(n).optional();
export const baslangicSatirGirdisi = z.object({
  // Dosyadaki satır numarası (başlık 1); düzeltme ve hata bununla eşlenir.
  sira: z.number().int().min(1).max(1_000_000),
  malzemeId: kimlik.optional(),
  malzemeKodu: baslangicMetni(60),
  konumId: kimlik.optional(),
  konumKodu: baslangicMetni(60),
  miktar: z.string().trim().max(30),
  lotNo: baslangicMetni(40),
  tedarikciPartiNo: baslangicMetni(40),
  dokumNo: baslangicMetni(40),
  sertifikaNo: baslangicMetni(40),
  tedarikci: baslangicMetni(60),
  sonKullanma: baslangicMetni(20),
  not: baslangicMetni(120),
}).strict();
export type BaslangicSatirGirdisi = z.input<typeof baslangicSatirGirdisi>;
const baslangicSatirlari = z.array(baslangicSatirGirdisi).min(1, 'En az bir satır girin.').max(TOPLU_EN_COK_SATIR, `En çok ${TOPLU_EN_COK_SATIR} satır; dosyayı bölün.`);
export const baslangicDenetleGovdesi = z.object({ satirlar: baslangicSatirlari, dosyaOzeti: dosyaOzeti.optional() }).strict();
export type BaslangicDenetleGovdesi = z.input<typeof baslangicDenetleGovdesi>;

export const BASLANGIC_DUZELTME_ALANLARI = ['malzeme', 'konum', 'miktar', 'lotNo', 'tedarikciPartiNo', 'dokumNo', 'sertifikaNo', 'tedarikci', 'sonKullanma', 'not', 'haric'] as const;
export const baslangicDuzeltmesi = z.object({
  sira: z.number().int().min(1).max(1_000_000),
  alan: z.enum(BASLANGIC_DUZELTME_ALANLARI),
  dosyada: z.string().max(120).nullable(),
  girilen: z.string().max(120).nullable(),
  // Üst panelden kodun bütün satırlarına uygulanan eşleme.
  toplu: z.boolean(),
}).strict();
export type BaslangicDuzeltmesi = z.output<typeof baslangicDuzeltmesi>;
export const baslangicYukleGovdesi = z.object({
  dosyaOzeti,
  dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(120),
  satirlar: baslangicSatirlari,
  duzeltmeler: z.array(baslangicDuzeltmesi).max(TOPLU_EN_COK_SATIR * 12),
}).strict();
export type BaslangicYukleGovdesi = z.input<typeof baslangicYukleGovdesi>;

const baslangicIletisi = z.object({ alan: z.string(), ileti: z.string() });
export const BASLANGIC_SATIR_DURUMLARI = ['eklenecek', 'uyarili', 'hatali'] as const;
export const baslangicSatirDenetimi = z.object({
  sira: z.number().int(),
  malzeme: z.object({
    id: z.number().int(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable(), tur: z.enum(MALZEME_TURLERI),
    kalite: z.string().nullable(), durum: z.string().nullable(), islem: z.string().nullable(), olcu: z.string().nullable(),
  }).nullable(),
  konum: z.object({ id: z.number().int(), kod: z.string() }).nullable(),
  durum: z.enum(BASLANGIC_SATIR_DURUMLARI),
  hatalar: z.array(baslangicIletisi),
  uyarilar: z.array(baslangicIletisi),
});
export type BaslangicSatirDenetimi = z.output<typeof baslangicSatirDenetimi>;
export const baslangicDenetleCevabi = z.object({
  satirlar: z.array(baslangicSatirDenetimi),
  // Aynı dosya geri alınmamış bir belgeyle yüklendiyse o belge.
  tekrar: z.object({ id: z.number().int(), no: z.string() }).nullable(),
});
export type BaslangicDenetleCevabi = z.output<typeof baslangicDenetleCevabi>;
// Denetim tutmazsa hiçbir şey yazılmaz: belge null, denetim satırlarla döner (tablo hatalı satırları gösterir, düzenleme kaybolmaz).
export const baslangicYukleCevabi = z.object({ belge: malKabulOzeti.nullable(), denetim: baslangicDenetleCevabi.nullable() });
export type BaslangicYukleCevabi = z.output<typeof baslangicYukleCevabi>;

export const baslangicBilgisi = z.object({ dosyaAdi: z.string().nullable(), duzeltmeler: z.array(baslangicDuzeltmesi) });
// Geri almadan önce: belgenin lotlarından sonradan hareket görenler (varsa geri alma yapılmaz).
export const baslangicGeriAlmaDurumu = z.object({
  satirSayisi: z.number().int(), lotSayisi: z.number().int(), geriAlindi: z.boolean(),
  // Lot (lotsuzda göz) ve girişten sonraki ilk başka hareketi.
  hareketGorenler: z.array(z.object({ etiket: z.string(), tur: z.enum(HAREKET_TURLERI), cikisNedeni: z.enum(CIKIS_NEDENLERI).nullable(), zaman: zamanSemasi })),
});
export type BaslangicGeriAlmaDurumu = z.output<typeof baslangicGeriAlmaDurumu>;
// ---- Açılış sayımı (4596 b) ------------------------------------------------------------------------------------------------
// Depo başına tek açık oturum; sayan palet başına satır yazar, satır lot no'sunu o an alır ve etiketi basılır. Aktif kartın satırı stoğa
// girer; taslak kartınki kart onayını bekler. Sayanın cevabında Logo miktarı yoktur (kör sayım, M9).
export const ACILIS_SAYIM_DURUMLARI = ['acik', 'bitti', 'iptal'] as const;
export const ACILIS_SATIR_DURUMLARI = ['bekliyor', 'yazildi', 'iptal'] as const;
export type AcilisSatirDurumu = (typeof ACILIS_SATIR_DURUMLARI)[number];
// 4614: sayım yeri tam olarak biridir: bütün depo, raf ya da tek göz (rafsız konum dahil). Raf Fabrika Haritası rafıdır (haritaRafId);
// haritaya geçmemiş eski stok rafı rafId ile.
export const ACILIS_KAPSAM_TURLERI = ['depo', 'raf', 'goz'] as const;
export const acilisAcGovdesi = z.object({ depoId: kimlik.optional(), haritaRafId: kimlik.optional(), rafId: kimlik.optional(), konumId: kimlik.optional() }).strict()
  .refine((g) => [g.depoId, g.haritaRafId, g.rafId, g.konumId].filter((x) => x !== undefined).length === 1, { message: 'Sayım yeri olarak depo, raf ya da göz seçin.', path: ['depoId'] });
export type AcilisAcGovdesi = z.input<typeof acilisAcGovdesi>;
export const acilisSatirGovdesi = z.object({
  // İstemcinin "Kaydet ve bas" basışına verdiği kimlik: yinelenen istek aynı satırı ve lot no'yu döndürür.
  kaynakKimligi: z.string().trim().min(3).max(100),
  konumId: kimlik, malzemeId: kimlik, miktar: miktarSemasi,
  tedarikciPartiNo: bosOlabilir(40), dokumNo: bosOlabilir(40), sertifikaNo: bosOlabilir(40),
  sonKullanma: tarihSemasi.nullable().optional(),
}).strict();
export type AcilisSatirGovdesi = z.input<typeof acilisSatirGovdesi>;
export type AcilisSatirKomutu = z.output<typeof acilisSatirGovdesi>;
export const acilisSatirSorgusu = z.object({ konumId: kimlik.optional(), malzemeId: kimlik.optional() });
export const acilisSatiri = z.object({
  id: z.number().int(), konumId: z.number().int(), konumKod: z.string(),
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  // M8 kör tekrar sayım: tekrar sayımı bekleyen paletin miktarı sayım onaylamayana dönmez (null).
  lotNo: z.string().nullable(), paletNo: z.number().int(), miktar: ondalikMetinSemasi.nullable(),
  tedarikciPartiNo: z.string().nullable(), dokumNo: z.string().nullable(), sertifikaNo: z.string().nullable(), sonKullanma: tarihSemasi.nullable(),
  durum: z.enum(ACILIS_SATIR_DURUMLARI), beklemeNedeni: z.string().nullable(), kisiAd: z.string().nullable(), zaman: zamanSemasi,
  tekrar: z.enum(['bekliyor', 'karar']).nullable(),
  // M10: etiketi en az bir kez basıldı mı (Etiket Merkezi defteri; "Çıkmadı" işaretli basım sayılmaz).
  basildi: z.boolean(),
});
export type AcilisSatiri = z.output<typeof acilisSatiri>;
export const acilisOturumu = z.object({
  id: z.number().int(), depoId: z.number().int(), depoKod: z.string(), depoAd: z.string(), durum: z.enum(ACILIS_SAYIM_DURUMLARI),
  // 4614: sayım yeri; yer ekranda gösterilen ad ("Raf A12 · ANA"). Raf ve göz sayımında rafKod ya da konumKod doludur.
  kapsamTur: z.enum(ACILIS_KAPSAM_TURLERI), rafId: z.number().int().nullable(), haritaRafId: z.number().int().nullable(), rafKod: z.string().nullable(), konumId: z.number().int().nullable(),
  konumKod: z.string().nullable(), yer: z.string(),
  belgeId: z.number().int().nullable(), belgeNo: z.string().nullable(),
  acilis: zamanSemasi, acanAd: z.string().nullable(), bitis: zamanSemasi.nullable(), bitirenAd: z.string().nullable(),
  iptalZamani: zamanSemasi.nullable(), iptalEdenAd: z.string().nullable(),
  // Açılışta depoda bakiyesi olan anahtar sayısı (bitirde sıfırlanacak eski stok bundan çıkar).
  goruntuSatiri: z.number().int(),
  // tekrar: açık tekrar sayım görevi (bekliyor ya da karar bekliyor).
  sayilar: z.object({ satir: z.number().int(), yazildi: z.number().int(), bekliyor: z.number().int(), iptal: z.number().int(), malzeme: z.number().int(), konum: z.number().int(), tekrar: z.number().int() }),
});
export type AcilisOturumu = z.output<typeof acilisOturumu>;
export const acilisSayimlariCevabi = z.object({ oturumlar: z.array(acilisOturumu) });
export type AcilisSayimlariCevabi = z.output<typeof acilisSayimlariCevabi>;
// Satırlar yeni önce, en çok ACILIS_SATIR_SINIRI; ekran gözün ya da malzemenin satırlarını süzer.
export const ACILIS_SATIR_SINIRI = 500;
// M10 baskiKipi: sistem ayarı stok.acilis-sayimi-baski (hemen: kayıtta bas; goz: göz bitince toplu bas).
export const acilisSayimiCevabi = z.object({ oturum: acilisOturumu, satirlar: z.array(acilisSatiri), baskiKipi: z.enum(['hemen', 'goz']) });
export type AcilisSayimiCevabi = z.output<typeof acilisSayimiCevabi>;
export const acilisSatirCevabi = z.object({ oturum: acilisOturumu, satir: acilisSatiri });
export type AcilisSatirCevabi = z.output<typeof acilisSatirCevabi>;
// 4614: sayım yeri araması (raf önce, sonra göz, sonra depo); açık sayımı olan yer sayımıyla döner.
export const acilisYerSorgusu = z.object({ q: z.string().trim().min(1).max(40) });
// haritaRafi: tur raf iken kimlik Fabrika Haritası rafınındır (açarken haritaRafId), değilse eski stok rafı (rafId).
export const acilisYeri = z.object({
  tur: z.enum(ACILIS_KAPSAM_TURLERI), id: z.number().int(), haritaRafi: z.boolean(), kod: z.string(), ad: z.string().nullable(), depoId: z.number().int(), depoKod: z.string(),
  gozSayisi: z.number().int(), acikSayimId: z.number().int().nullable(),
});
export type AcilisYeri = z.output<typeof acilisYeri>;
export const acilisYerleriCevabi = z.object({ yerler: z.array(acilisYeri) });
export type AcilisYerleriCevabi = z.output<typeof acilisYerleriCevabi>;
// 4614: sayımın göz araması yalnız sayım yerindeki konumları döndürür (öteki yerin gözü seçilemez).
export const acilisKonumSorgusu = z.object({ q: z.string().trim().min(1).max(40) });
// 4596: sayımda kart araması onay bekleyen (taslak, onayda) kartları da getirir: Logo'dan alınan kartın ikinci paleti de sayılır.
export const acilisKartSorgusu = z.object({ q: z.string().trim().min(2).max(100) });
export const acilisKarti = z.object({
  id: z.number().int(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable(), tur: z.enum(MALZEME_TURLERI),
  onayBekliyor: z.boolean(),
});
export type AcilisKarti = z.output<typeof acilisKarti>;
export const acilisKartlariCevabi = z.object({ kartlar: z.array(acilisKarti) });
export type AcilisKartlariCevabi = z.output<typeof acilisKartlariCevabi>;
// 4596 Logo farkı (yalnız stok.sayim-onayla; sayan görmez, M9). Depo Logo ambarıyla eşli değilse eslesme-yok ve boş satırlar.
export const ACILIS_FARK_DURUMLARI = ['esit', 'fark', 'sayilmadi', 'logoda-yok'] as const;
export const acilisLogoFarkiCevabi = z.object({
  durum: z.enum(['hazir', 'eslesme-yok']), ambarNo: z.number().int().nullable(), okumaAcik: z.boolean(), sonOkuma: zamanSemasi.nullable(),
  // 4614: Logo ambarı bütün depodur. Raf ya da göz sayımında yalnız sayılan malzemeler karşılaştırılır; Logo'da olup bu yerde sayılmayanlar
  // listelenmez (başka yerdedir), sayısı gizlenenSayilmadi'dadır. Logo miktarı ambarın tamamıdır. Kendi ambarı olmayan depo ANA'nın ambarını
  // kullanır (ambarMiras): depo sayımında da ambar sayılan yerden geniştir, aynı süzgeç uygulanır (Risk D3 not 1).
  kapsamTur: z.enum(ACILIS_KAPSAM_TURLERI), yer: z.string(), gizlenenSayilmadi: z.number().int(), ambarMiras: z.boolean(),
  satirlar: z.array(z.object({
    malzemeId: z.number().int().nullable(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable(),
    logo: ondalikMetinSemasi.nullable(), sayilan: ondalikMetinSemasi.nullable(), fark: z.string().nullable(), durum: z.enum(ACILIS_FARK_DURUMLARI),
  })),
});
export type AcilisLogoFarkiCevabi = z.output<typeof acilisLogoFarkiCevabi>;
// 4596 D5 Bitir (yalnız stok.sayim-onayla). Açılış görüntüsündeki eski bakiye anahtar başına min(şimdiki, açılıştaki) kadar "sayım eksiği"
// ile sıfırlanır (Risk R-1); açılıştan sonra giren korunur. Emre ayrılmış, kalitede bekleyen ya da ayırması olan kartın satırı sıfırlanmaz,
// özette nedeniyle durur (Uyarıyla geç). Kart onayı bekleyen paletler bitirden sonra da onayla stoğa girer.
export const ACILIS_SIFIR_ENGELLERI = ['akista', 'statude', 'kalite', 'ayrilmis'] as const;
export const acilisBitirSatiri = z.object({
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  konumKod: z.string(), lotNo: z.string().nullable(), acilis: ondalikMetinSemasi, simdiki: ondalikMetinSemasi, sifirlanacak: ondalikMetinSemasi,
  engel: z.enum(ACILIS_SIFIR_ENGELLERI).nullable(),
});
export type AcilisBitirSatiri = z.output<typeof acilisBitirSatiri>;
export const acilisBitirOzetiCevabi = z.object({
  oturum: acilisOturumu, satirlar: z.array(acilisBitirSatiri), sifirlanacakSatir: z.number().int(), engelliSatir: z.number().int(), kesildi: z.boolean(),
  // M10: iptal dışı paletlerden etiketi hiç basılmamış olanlar (bitirmeyi durdurmaz).
  basilmamisEtiket: z.number().int(),
  // 4614 (Risk not 5): sayım başladıktan sonra yere taşınmış, sayımda okutulmamış eski lot bakiyesi. Görüntüde olmadığı için bitir
  // sıfırlamaz; uyarıdır (bitirmeyi durdurmaz), en çok ACILIS_GORUNTU_DISI_SINIRI satır.
  goruntuDisi: z.array(z.object({
    malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(), konumKod: z.string(),
    lotNo: z.string().nullable(), miktar: ondalikMetinSemasi,
  })),
});
export const ACILIS_GORUNTU_DISI_SINIRI = 50;
export type AcilisBitirOzetiCevabi = z.output<typeof acilisBitirOzetiCevabi>;
export const acilisBitirCevabi = z.object({ oturum: acilisOturumu, sifirlanan: z.number().int(), atlanan: z.number().int() });
export type AcilisBitirCevabi = z.output<typeof acilisBitirCevabi>;

// 4614 madde 6: sayımı iptal et. Özet geri alınacak, kapanacak ve iptali durduran paletleri gösterir; engel varken iptal durur (Durdur:
// taşınmış ya da kullanılmış lotu geri almak stoğu eksiye düşürür ya da başka yerin stoğunu siler).
export const acilisIptalEngeli = z.object({
  satirId: z.number().int(), malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  lotNo: z.string().nullable(), paletNo: z.number().int(), konumKod: z.string(), miktar: z.string(), simdiki: z.string().nullable(), neden: z.string(),
});
export type AcilisIptalEngeli = z.output<typeof acilisIptalEngeli>;
export const acilisIptalOzetiCevabi = z.object({
  oturum: acilisOturumu, geriAlinacak: z.number().int(), kapanacak: z.number().int(), tekrar: z.number().int(), engeller: z.array(acilisIptalEngeli),
  // Lotsuz (demirbaş) paletler gözdeki lotsuz stoktan düşer: palet taşındıysa aynı gözdeki başka lotsuz stok azalır (Risk D2 not 3).
  lotsuzPalet: z.number().int(),
});
export type AcilisIptalOzetiCevabi = z.output<typeof acilisIptalOzetiCevabi>;
export const acilisIptalCevabi = z.object({ oturum: acilisOturumu, geriAlinan: z.number().int(), kapanan: z.number().int(), tekrar: z.number().int() });
export type AcilisIptalCevabi = z.output<typeof acilisIptalCevabi>;

// 3202 B: Fabrika Haritası raf sahnesi gözdeki malzemeleri gerçek biçimiyle çizer. Göz başına malzeme toplamı (bakiyeler malzemeye
// göre toplanır, miktar numeric metin); ambalaj malzemenin ilk ambalajlı bakiyesindendir, yoksa null. Eksiye
// düşen bakiye aynı malzemenin artısından düşülmez, eksi miktarlı ayrı satırdır. Stoksuz göz cevapta yoktur.
export const gozOzetleriCevabi = z.object({
  gozler: z.array(z.object({
    gozId: z.number().int(), konumId: z.number().int(),
    malzemeler: z.array(z.object({
      malzemeId: z.number().int(), stokKodu: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), miktar: ondalikMetinSemasi,
      ambalaj: z.enum(AMBALAJ_TURLERI).nullable(),
    })),
  })),
});
export type GozOzetleriCevabi = z.output<typeof gozOzetleriCevabi>;

// Depo işleri (4470): bekleyen her iş tek satır. Satır yalnız kaynağının bugünkü okuma yetkisini taşıyana gelir; eylem yalnız
// yapabilene gider (anahtar istemcide var olan pencereye ya da kayda bağlanır). Fiyat ve tutar yoktur. Okunamayan kaynak
// "okunamadı" olarak döner, sayısı uydurulmaz.
// 4638 D3: 'uretim' emrin ilk hammadde adımının malzeme işidir (emir satırı); emre bağlı istek, fason ve sipariş satırları altında durur.
// 4827: 'fazla' siparişten fazla gelen, kimsenin "doğru" demediği kalemdir.
export const IS_TURLERI = ['mal_kabul', 'sevk', 'transfer', 'istek', 'teslim', 'fason', 'sayim', 'uyari', 'uretim', 'fazla'] as const;
export type IsTuru = (typeof IS_TURLERI)[number];
export const IS_EYLEMLERI = ['kabul-et', 'sevk-et', 'transfer-et', 'teslim-et', 'say', 'rafa-yerlestir', 'incele', 'malzeme-hazirla', 'uretime-ver', 'fasona-gonder', 'alana-al', 'sevkiyata-birak', 'parca-hazirla', 'fason-hurda', 'fason-teslim-al', 'ise-gonder'] as const;
export type IsEylemiAnahtari = (typeof IS_EYLEMLERI)[number];
export const IS_TONLARI = ['bilgi', 'uyari', 'hata', 'tamam', 'pasif'] as const;
export const islerCevabi = z.object({
  satirlar: z.array(z.object({
    anahtar: z.string(), tur: z.enum(IS_TURLERI), no: z.string(), ozet: z.string(), malzeme: z.string().nullable(),
    miktar: ondalikMetinSemasi.nullable(), birim: z.string().nullable(), nereden: z.string().nullable(), nereye: z.string().nullable(),
    aciklama: z.string(), durum: z.string(), ton: z.enum(IS_TONLARI),
    // 5136: işin depoya düştüğü an (bekleme başlangıcı): siparişte siparişin verildiği, fasona gidecekte önceki adımın son üretimi, sayımda
    // süresinin dolduğu an. Bilinmiyorsa ve özet satırında null.
    zaman: zamanSemasi.nullable(),
    // 5136: işi depoya düşüren kişi ya da istasyon; kişisi olmayan işte (sayım, uyarı) ve okunamazsa null.
    kimden: z.string().nullable().optional(),
    // 5416: işin neyi, kimden beklediği ("Araca verilmesi bekleniyor. Beklenen: sevkiyat."); beklenen yoksa gelmez.
    neden: z.string().optional(),
    // 4731: üretim emri olmayan fason gönderiminin dönüş satırı.
    emirsizDonus: z.boolean().optional(),
    eylemler: z.array(z.object({ anahtar: z.enum(IS_EYLEMLERI), kayitId: z.number().int().nullable() })),
    // 4600: işin malzemesinin lot etiketi (bas ya da yeniden bas); lotu henüz belli olmayan işte null.
    etiket: z.object({ partiId: z.number().int(), no: z.string() }).nullable().optional(),
    // 4615: işin projesi (siparişin emri ya da talebi, emrin projesi); projesiz ya da emirsiz işte null.
    proje: projeBagi.nullable().optional(),
    // 4638: işin üretim emri (no, ürünün adı, adımın OP'si); emirsiz işte ya da emir okunamazsa null.
    emir: z.object({ id: z.number().int(), no: z.string(), urun: z.string().nullable(), opNo: z.number().int().nullable() }).nullable().optional(),
    // 4638 D3: emir satırının altında duran satırda o satırın anahtarı ("emir:<id>"); emir satırı olmayan işte null.
    ust: z.string().nullable().optional(),
    // 4643: işin malzemesinin kalitesi (ör. S235) ve ölçüsü (hammaddede biçim ve boyut, ör. Ø130), malzeme kartından; malzemesiz
    // ya da kartta yazmayan işte null.
    kalite: z.string().nullable().optional(),
    olcu: z.string().nullable().optional(),
    // 4690: malzeme kartının kodu (fason satırında işlenen malzemeninki); malzemesiz işte null.
    malzemeKod: z.string().nullable().optional(),
    // 4643 b: işin lotunun kalite durumu (serbest, şartlı, karar bekliyor = karantina, red); lotu belli olmayan işte null.
    lotKalite: z.enum(KALITE_DURUMLARI).nullable().optional(),
    // 4661 D3: fason (hizmet) satırında işlenen malzemenin kodu ve adı (Mal kabul'deki "İşlenen malzeme" ile aynı kaynak); öbür işte null.
    islenen: z.string().nullable().optional(),
    // 5455: fason satırında parçanın hangi operasyondan çıktığı.
    parcaHali: fasonParcaHaliSemasi.optional(),
    // 4699, 4746: 'fasona-gonder' ve 'sevkiyata-birak' eylemlerinin sevkiyata bırakma anahtarı (serbest-birak); bırakılacak parçası olmayan işte null.
    birak: z.string().nullable().optional(),
    // 4708: 'sevk-et' eylemindeki fason gidişinin adedi değiştirilemez (depoSevkSatiri.adetSabit).
    adetSabit: z.boolean().optional(),
    // 4746: 'sevk-et' biten ürünün son çıkışıdır; pencerede çıkacak adet yazılır.
    urunCikisi: z.boolean().optional(),
    // 5416: 'sevk-et' stoktan giden sipariş kaleminin çıkışıdır (miktar birimiyle yazılır) ya da üretim emri olmayan fason gidişidir (miktarı bölünmez).
    siparisCikisi: z.object({ birim: z.string().nullable() }).optional(),
    emirsizGidis: z.boolean().optional(),
    // 5415: fasona gidecek parçadan bırakılıp depoya teslim edilmemiş adet; bilgi eksik almanın ya da alınamamanın nedenidir. yerler (5417):
    // parçanın şimdi durduğu yer ve oradaki adet; okutulan parçada yalnız kendi yerinin bırakması teslim alınır.
    birakilan: z.object({ adet: z.number().int(), bilgi: z.string().nullable(), yerler: z.array(z.object({ konumId: z.number().int(), adet: z.number().int() })) }).optional(),
    // 5695: işin adetleri; yalnız fason ve ürün sevki satırında. Bilinmeyen null, gerçekten yoksa 0. hazir: şimdi gönderilebilen sağlam; donen:
    // sağlam dönen. isinToplami: adetler satırın değil işin bütün siparişlerinin ve gidişlerinin toplamıdır.
    adetler: z.object({
      hazir: z.number().nullable(), giden: z.number().nullable(), donen: z.number().nullable(), hurda: z.number().nullable(), firmada: z.number().nullable(), isinToplami: z.literal(true).optional(),
    }).optional(),
    // 5695: gönderim penceresinin en çok yazdığı adet, satırın miktarından azsa (kalanı hatalı ya da kalite kararı bekliyor).
    enCokGonderilir: z.number().int().optional(),
    // 5695: satırda yeri duran ama şimdi yapılamayan eylemler ve nedenleri; yetkisi olmayana gitmez, `eylemler`de olan burada olmaz.
    pasifEylemler: z.array(z.object({ anahtar: z.enum(IS_EYLEMLERI), neden: z.string() })).optional(),
    // 5812: 'ise-gonder' eyleminde gönderim penceresinin açılışı: önerilen lotun yeri, bitmiş işin eksiye düştüğü istasyon ve oraya gönderilecek miktar.
    iseGonder: z.object({
      konumId: z.number().int(), konumKod: z.string(), malzemeId: z.number().int(), partiId: z.number().int(), uretimEmriId: z.number().int(), istasyonId: z.number().int(), miktar: ondalikMetinSemasi,
    }).optional(),
    // 5695: satırın üretim emri iptal ve ihtiyacı başka emirde sürmüyor.
    emirIptal: z.literal(true).optional(),
  })),
  sayilar: z.record(z.enum(IS_TURLERI), z.number().int()),
  // 5136: kaynağında okunabilenden çok işi olan türler; `sayilar` bu türde okunan kadardır, gerçek sayı daha çoktur.
  sinirAsan: z.array(z.enum(IS_TURLERI)).optional(),
  okunamayanlar: z.array(z.enum(IS_TURLERI)),
});
export type IslerCevabi = z.output<typeof islerCevabi>;
export type IsSatiri = IslerCevabi['satirlar'][number];
// 5415 D10: Depo işlerinin fason gidiş satırı, adımının kimliğiyle (okutulan parçanın `siradaki.adimlar[].isEmriId` değeri).
export const fasonIsi = islerCevabi.shape.satirlar.element.extend({ isEmriId: z.number().int() });
export type FasonIsi = z.output<typeof fasonIsi>;
// 4596 M7: sayımdan gelen onay bekleyen kartlar (bütün oturumların bekleyen paletleriyle). Kart ya Malzemeler'de onaylanır ya da var olan
// aktif kartla birleştirilir: bekleyen paletler hedef karta geçer (lot no, dolayısıyla etiketin QR'ı değişmez), taslak kart iptal edilir.
export const acilisTaslakKarti = z.object({
  malzemeId: z.number().int(), kimlik: z.string(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable(), tur: z.enum(MALZEME_TURLERI),
  onayDurumu: z.enum(['taslak', 'onayda']), palet: z.number().int(), miktar: ondalikMetinSemasi, logoda: z.boolean(),
});
export type AcilisTaslakKarti = z.output<typeof acilisTaslakKarti>;
export const acilisTaslakKartlariCevabi = z.object({ kartlar: z.array(acilisTaslakKarti), kesildi: z.boolean() });
export type AcilisTaslakKartlariCevabi = z.output<typeof acilisTaslakKartlariCevabi>;
export const acilisBirlestirGovdesi = z.object({ hedefMalzemeId: kimlik }).strict();
export type AcilisBirlestirGovdesi = z.input<typeof acilisBirlestirGovdesi>;
// tasinan: hedef karta geçen palet; yazilan: bunlardan stoğa giren; bekleyen: hedef kartla denetimi tutmayıp nedeniyle bekleyen.
export const acilisBirlestirCevabi = z.object({ tasinan: z.number().int(), yazilan: z.number().int(), bekleyen: z.number().int(), hedefKod: z.string() });
export type AcilisBirlestirCevabi = z.output<typeof acilisBirlestirCevabi>;
// 4596 M8: palet başına tekrar sayım. Onaylayan ister; ilk sayandan başka biri kör sayar (ilk miktar ve ikinci sayı sayana dönmez). Aynıysa görev
// kendiliğinden kapanır; farklıysa onaylayan seçer, seçilen satırın miktarına göre fark hareketiyle o lota yazılır.
export const acilisTekrari = z.object({
  id: z.number().int(), satirId: z.number().int(), lotNo: z.string().nullable(), paletNo: z.number().int(), konumKod: z.string(),
  malzemeId: z.number().int(), malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(),
  durum: z.enum(['bekliyor', 'karar']), ilk: ondalikMetinSemasi.nullable(), ikinci: ondalikMetinSemasi.nullable(),
  ilkSayanAd: z.string().nullable(), sayanAd: z.string().nullable(),
});
export type AcilisTekrari = z.output<typeof acilisTekrari>;
export const acilisTekrarlariCevabi = z.object({ tekrarlar: z.array(acilisTekrari) });
export type AcilisTekrarlariCevabi = z.output<typeof acilisTekrarlariCevabi>;
export const acilisTekrarSayGovdesi = z.object({ miktar: miktarSemasi }).strict();
export type AcilisTekrarSayGovdesi = z.input<typeof acilisTekrarSayGovdesi>;
export const acilisTekrarKararGovdesi = z.object({ secim: z.enum(['ilk', 'ikinci']) }).strict();
export type AcilisTekrarKararGovdesi = z.input<typeof acilisTekrarKararGovdesi>;
// esit: ikinci sayı ilkine eşit, görev kapandı (yalnız sayana); farkHareketi: kararda stoğa fark yazıldı.
export const acilisTekrarCevabi = z.object({ tekrarlar: z.array(acilisTekrari), esit: z.boolean().nullable(), farkHareketi: z.boolean().nullable() });
export type AcilisTekrarCevabi = z.output<typeof acilisTekrarCevabi>;

// 4620: üretim lotu (refakat partisinin numaralı, yeni akıştaki hâli). Liste lotun doğarken donan künyesini ve bakiyesinden okunan
// şimdiki hâlini (operasyon, kalite, yer) taşır.
// 4620 D6: birlesti = lot başka lota birleşti (stoğu orada); kartı okutulunca birleştiği lot açılır.
export const URETIM_LOTU_DURUMLARI = ['acik', 'iptal', 'birlesti'] as const;

export const uretimLotuSatiri = z.object({
  id: z.number().int(),
  lotNo: z.string(),
  kokLotNo: z.string().nullable(),
  uretimEmriId: z.number().int(),
  emirNo: z.string().nullable(),
  malzemeId: z.number().int(),
  malzemeAd: z.string().nullable(),
  // Kaynak malzeme lotu (LT); lotsuz hammaddede boş, uydurulmaz.
  kaynakLotNo: z.string().nullable(),
  mamulRevizyonu: z.string().nullable(),
  adet: z.number().int().nullable(),
  durum: z.enum(URETIM_LOTU_DURUMLARI),
  // 4620 D5c: hatalı parçayla ayrılan lot (-H; 4694 öncesi -K); kalite kararını bekler, teslim edilmez ve bölünmez.
  kaliteKarariBekliyor: z.boolean(),
  // 4620 D5d: kalite eki lotunun durumu: kalitede (kararsız -H ya da eski -K), kapandi (öteki karar; eski -K hurdada da), hurda (hurda kararlı -H), rework (-W); öteki lotlarda null.
  kaliteLotu: z.enum(['kalitede', 'kapandi', 'hurda', 'rework']).nullable(),
  kayitZamani: zamanSemasi,
  // 4620 D7e: doğarken donan rota revizyonu (harf) ve atlanan adımlar (OP no).
  rotaRevizyonu: z.string().nullable(),
  atlananAdimlar: z.array(z.number().int()),
  // Lotun şimdiki hâli: kendi partilerinin artı bakiye satırları (yer, statü = son OP, kalite). Stoksuz lotta (birleşmiş, kapanmış) boş.
  stok: z.array(z.object({
    malzemeId: z.number().int(), konumId: z.number().int(), konumKod: z.string(), statuId: z.number().int().nullable(),
    kaliteDurumu: z.enum(KALITE_DURUMLARI), miktar: ondalikMetinSemasi,
  })),
  yoldaki: z.object({ teslimNo: z.string(), hedefKod: z.string().nullable() }).nullable(),
  // Lotun son tamamlanan rota adımı (soydaki üst lotların sayımları dahil); sayım yoksa null.
  sonAdim: z.object({ opNo: z.number().int(), ad: z.string() }).nullable(),
  // Birleşmiş lotun üstleri farklı adımdaysa son adım belirsizdir (sonAdim null); sayımsız lottan ayrı yazılır.
  sonAdimBelirsiz: z.boolean(),
  // 4771: lot başka emre devredildiyse (durum 'birlesti', soy 'devir') devraldığı lotun numarası; öteki lotlarda null.
  devredildigi: z.string().nullable(),
});
export type UretimLotuSatiri = z.output<typeof uretimLotuSatiri>;

// akisAcik: stok.uretim-lotu-akisi ayarı. Kapalıyken de var olan lotlar listelenir (yarım emirler kendi akışıyla biter).
export const uretimLotlariCevabi = z.object({ akisAcik: z.boolean(), lotlar: z.array(uretimLotuSatiri), sinirda: z.boolean() });
export type UretimLotlariCevabi = z.output<typeof uretimLotlariCevabi>;
// 5500: üretim emri sayfası. cokLotlu: işin aynı hâldeki parçası birden çok lotta (bölme penceresi öneri ister). bekleyen: partilerin hâlâ
// işin lotunda duran payı.
export const isinLotlariCevabi = z.object({ cokLotlu: z.boolean(), bekleyen: z.array(bolmeLotGrubu) });
export type IsinLotlariCevabi = z.output<typeof isinLotlariCevabi>;
export const lotAyirCevabi = isinLotlariCevabi.extend({ acilanKartlar: z.array(acilanKart) });
export type LotAyirCevabi = z.output<typeof lotAyirCevabi>;
// 4620 D5: elle bölme. Lotta stoklu tek malzeme varsa malzemeId gerekmez.
export const uretimLotuBolGovdesi = z.object({ miktar: miktarSemasi, malzemeId: kimlik.optional() });
export type UretimLotuBolGovdesi = z.input<typeof uretimLotuBolGovdesi>;
// 4620 D6: elle birleştirme (madde 2 a, 6; T9). En az iki, en çok yirmi lot, yinelenmeden.
export const URETIM_LOTU_BIRLESME_EN_COK = 20;
const birlesecekIdler = z.array(kimlik).min(2, 'Birleştirmek için en az iki lot seçin.').max(URETIM_LOTU_BIRLESME_EN_COK, 'Bir seferde en çok 20 lot birleşir.')
  .refine((a) => new Set(a).size === a.length, 'Aynı lot iki kez seçildi.');
export const uretimLotuBirlesmeSorgusu = z.object({
  idler: z.preprocess((v) => (typeof v === 'string' ? v.split(',').filter((x) => x !== '').map(Number) : v), birlesecekIdler),
});
export const uretimLotuBirlesmeCevabi = z.object({
  lotlar: z.array(z.object({ id: z.number().int(), lotNo: z.string(), adet: z.number().int().nullable(), miktar: ondalikMetinSemasi, konumKod: z.string().nullable() })),
  sonrakiNo: z.string().nullable(), miktar: ondalikMetinSemasi, adet: z.number().int().nullable(), engel: z.string().nullable(),
  // 4620 D7e: miktarın birimi (kart malzemesinin); kartta birim yoksa null.
  birim: z.string().nullable(),
});
export type UretimLotuBirlesmeCevabi = z.output<typeof uretimLotuBirlesmeCevabi>;
export const uretimLotuBirlestirGovdesi = z.object({ lotIdler: birlesecekIdler });
export type UretimLotuBirlestirGovdesi = z.input<typeof uretimLotuBirlestirGovdesi>;
export const uretimLotuBirlestirCevabi = z.object({
  yeni: z.object({ id: z.number().int(), lotNo: z.string(), adet: z.number().int().nullable() }), birlesenler: z.array(z.string()),
});
export type UretimLotuBirlestirCevabi = z.output<typeof uretimLotuBirlestirCevabi>;
// 4620 D7d3: sahipsiz lotu (emri bitmiş ya da iptal) aynı ürün ve revizyondaki açık emre bağlama; uyarı hep döner (ayrım kayması).
export const uretimLotuEmreBaglaGovdesi = z.object({ uretimEmriId: z.number().int().positive() });
export type UretimLotuEmreBaglaGovdesi = z.input<typeof uretimLotuEmreBaglaGovdesi>;
export const uretimLotuEmreBaglaCevabi = z.object({
  yeni: z.object({ id: z.number().int(), lotNo: z.string() }), sonOpNo: z.number().int().nullable(), uyari: z.string(),
});
export type UretimLotuEmreBaglaCevabi = z.output<typeof uretimLotuEmreBaglaCevabi>;
// Sahipsiz lotlar: emri açık olmayan stoklu numaralı lotlar; engel lota ait bağlama engeli (null: bağlanabilir). statulu: bütün stoğu
// bir statüde (son OP stoğu); kalite tek satırdaysa o, karışıksa null. miktar kart malzemesinin (yoksa ilk malzemenin) toplamı.
export const sahipsizUretimLotlariSorgusu = z.object({ malzemeId: z.coerce.number().int().positive().optional() });
export const sahipsizUretimLotlariCevabi = z.object({
  lotlar: z.array(z.object({
    id: z.number().int(), lotNo: z.string(), uretimEmriId: z.number().int(), urunMalzemeNo: z.number().int().nullable(), rotaRevizyonuId: z.number().int().nullable(),
    mamulRevizyonu: z.string().nullable(), sonOpNo: z.number().int().nullable(), belirsiz: z.boolean(), adet: z.number().int().nullable(),
    malzemeId: z.number().int(), miktar: ondalikMetinSemasi, statulu: z.boolean(), kalite: z.enum(KALITE_DURUMLARI).nullable(), engel: z.string().nullable(),
  })),
});
export type SahipsizUretimLotlariCevabi = z.output<typeof sahipsizUretimLotlariCevabi>;
// Lotun soyu: üst (geldiği) ve alt (doğurduğu) lotlar; birleştiyse birleştiği lot.
export const URETIM_LOTU_SOY_TURLERI = ['bolme', 'birlesme', 'karantina', 'hurda', 'rework', 'tuketim', 'devir'] as const;
export const uretimLotuSoyuCevabi = z.object({
  lotNo: z.string(), birlestigi: z.object({ id: z.number().int(), lotNo: z.string().nullable() }).nullable(),
  satirlar: z.array(z.object({
    yon: z.enum(['ust', 'alt']), lotId: z.number().int(), lotNo: z.string().nullable(), tur: z.enum(URETIM_LOTU_SOY_TURLERI), miktar: ondalikMetinSemasi,
    kisiAd: z.string().nullable(), zaman: zamanSemasi,
  })),
});
export type UretimLotuSoyuCevabi = z.output<typeof uretimLotuSoyuCevabi>;
// 4620 D8: lot kartının yeniden basımı (kayıp, yıpranma); kart aynı lot numarası ve QR ile döner, iz uç denetim kaydındadır.
export const URETIM_LOTU_YENIDEN_BASIM_NEDENLERI = ['kayip', 'yipranma', 'diger'] as const;
export const uretimLotuYenidenBasGovdesi = z.object({ neden: z.enum(URETIM_LOTU_YENIDEN_BASIM_NEDENLERI), aciklama: z.string().trim().max(200).nullable().optional() });
export type UretimLotuYenidenBasGovdesi = z.input<typeof uretimLotuYenidenBasGovdesi>;
export const uretimLotuBolCevabi = z.object({
  yeni: z.object({ id: z.number().int(), lotNo: z.string(), partiId: z.number().int(), miktar: ondalikMetinSemasi }),
  ustKalan: ondalikMetinSemasi,
});
export type UretimLotuBolCevabi = z.output<typeof uretimLotuBolCevabi>;
// Bölme penceresi: sıradaki numara ve lotun bölünebilir malzemeleri; bölünemiyorsa neden (lot yolda, iptal, karışık satır, ek bitti).
export const uretimLotuBolmeCevabi = z.object({
  lotNo: z.string(),
  sonrakiNo: z.string().nullable(),
  engel: z.string().nullable(),
  malzemeler: z.array(z.object({
    malzemeId: z.number().int(), malzemeAd: z.string().nullable(), miktar: ondalikMetinSemasi, konumKod: z.string().nullable(), engel: z.string().nullable(),
  })),
});
export type UretimLotuBolmeCevabi = z.output<typeof uretimLotuBolmeCevabi>;

// 4655: Üretim emri işleri. Her açık emir tek satır, altında operasyon operasyon iş emirleri: emrin depo yolu (ilk adımın malzemesi,
// fason, ürün sevki), firma, hazır adet ve adetlerin durduğu yerler. Eylemler var olan uçlardır; kayıt Depo işleriyle aynıdır. Fiyat yoktur.
const emirYoluTonu = z.enum(['bilgi', 'tamam', 'uyari', 'hata', 'pasif']);
export const emirYoluEylemi = z.object({ anahtar: z.enum(['malzeme-hazirla', 'teslim-et']), kayitId: z.number().int() });
export type EmirYoluEylemi = z.output<typeof emirYoluEylemi>;
const emirYoluKonumu = z.object({ yer: z.string(), adet: z.number().int() });
export const emirYoluSatiri = z.object({
  emirId: z.number().int(), emirNo: z.string(), urun: z.string().nullable(), firma: z.string().nullable(),
  adet: z.number().int(), uretilen: z.number().int().nullable(),
  // Sıradaki aşama: malzeme verilmeden malzeme, sonra fason, biten emirde sevk; hiçbiri beklemiyorsa üretimde.
  asama: z.object({ tur: z.enum(['malzeme', 'fason', 'sevk', 'uretim']), metin: z.string(), ton: emirYoluTonu }),
  siradaki: emirYoluEylemi.nullable(),
  konumlar: z.array(emirYoluKonumu),
  // İlk hammadde adımının malzemesi; reçetesi tanımsız emirde null.
  malzeme: z.object({
    opNo: z.number().int(), istasyon: z.string().nullable(), durum: z.string(), ton: emirYoluTonu,
    kalemler: z.array(z.object({ ad: z.string().nullable(), birim: z.string().nullable(), ihtiyac: ondalikMetinSemasi, verilen: ondalikMetinSemasi, rezerve: ondalikMetinSemasi })),
    rezerveFisNo: z.string().nullable(),
    istek: z.object({ id: z.number().int(), no: z.string(), durum: z.string() }).nullable(),
    siparis: z.object({ no: z.string().nullable(), durum: z.string(), termin: z.string().nullable() }).nullable(),
  }).nullable(),
  sevk: z.object({ durum: z.string(), ton: emirYoluTonu, tarih: z.string().nullable(), adet: z.number().int().nullable(), nokta: z.string().nullable() }).nullable(),
  operasyonlar: z.array(z.object({
    isEmriId: z.number().int(), opNo: z.number().int(), ad: z.string(), fason: z.boolean(), yer: z.string().nullable(),
    durum: z.string(), ton: emirYoluTonu,
    // 4699: fason adımında durumun adetli hâli ("Fasonda 5 · Gidecek 3"); öbür adımda durumla aynı.
    durumMetni: z.string(),
    // 4699: fason adımının verilmiş siparişleri; öbür adımda ve sipariş okunamazsa null, sipariş yoksa boş dizi.
    siparisler: z.array(z.object({ no: z.string().nullable(), firma: z.string().nullable(), miktar: ondalikMetinSemasi.nullable(), birim: z.string().nullable() })).nullable(),
    hazir: z.number().int().nullable(), hurda: z.number().int().nullable(),
    konumlar: z.array(emirYoluKonumu),
    malzeme: z.string().nullable(),
    // D2: adımın Depo işlerindeki satırları (fason gidişi ve dönüşü); eylemleri ve kaydı Depo işleriyle aynıdır, yetkiye göre süzülür.
    isler: islerCevabi.shape.satirlar,
  })),
  // D2, 4746: emrin adıma bağlı olmayan depo işleri (ürünü sevkiyata bırakma ve sevk); yetkiye göre süzülür.
  isler: islerCevabi.shape.satirlar,
});
export type EmirYoluSatiri = z.output<typeof emirYoluSatiri>;
export const uretimEmriIsleriCevabi = z.object({ satirlar: z.array(emirYoluSatiri), okunamayanlar: z.array(z.enum(['malzeme', 'siparis', 'sevk', 'konum', 'depo'])) });
export type UretimEmriIsleriCevabi = z.output<typeof uretimEmriIsleriCevabi>;
// 4746: Üretim emri işlerinde bir emrin ayrıntısı: adım adım yapılacak işler, malzemenin ve parçanın yeri, siparişler. Fiyat yoktur.
// Elle yapılacak iş o an yapılamıyorsa nedeniyle döner; ekran gizlemez, soluk çizer.
const yapilamayanIs = z.object({ eylem: z.enum(IS_EYLEMLERI), neden: z.string() });
export const emirDetayiCevabi = z.object({
  emirId: z.number().int(),
  adimlar: z.array(z.object({
    isEmriId: z.number().int(),
    // Adıma verilecek malzemeler (hepsi verilen gelmez). `eylem` yoksa `neden` yazar; yolda bekleyende ikisi de boştur.
    malzemeler: z.array(z.object({
      malzemeId: z.number().int(), ad: z.string().nullable(), birim: z.string().nullable(), ihtiyac: ondalikMetinSemasi, verilen: ondalikMetinSemasi, rezerve: ondalikMetinSemasi,
      durum: z.string(), ton: emirYoluTonu, istek: z.object({ id: z.number().int(), no: z.string() }).nullable(),
      eylem: z.enum(['malzeme-hazirla', 'teslim-et']).nullable(), neden: z.string().nullable(),
    })),
    // Adımın Depo işlerindeki satırları: aynı kayıt, aynı eylem.
    isler: islerCevabi.shape.satirlar, yapilamayan: z.array(yapilamayanIs),
  })),
  sevk: z.object({ durum: z.string(), ton: emirYoluTonu, isler: islerCevabi.shape.satirlar, yapilamayan: z.array(yapilamayanIs) }),
  // Emre verilmiş malzeme ve emrin parçaları, durdukları yer başına; eksik malzemenin depodaki lotları da (verildi: false). Yoldaki miktar
  // gönderen yerin içindedir.
  malzemeler: z.array(z.object({
    anahtar: z.string(), ad: z.string().nullable(), hal: z.string(), yer: z.string(), lotNo: z.string().nullable(), miktar: ondalikMetinSemasi, birim: z.string().nullable(),
    kalite: z.enum(KALITE_DURUMLARI), yolda: ondalikMetinSemasi.nullable(), verildi: z.boolean(),
  })),
  siparisler: z.array(z.object({
    anahtar: z.string(), tur: z.enum(['satis', 'malzeme', 'fason']), no: z.string().nullable(), firma: z.string().nullable(), kalem: z.string().nullable(), birim: z.string().nullable(),
    miktar: ondalikMetinSemasi.nullable(), gelen: ondalikMetinSemasi.nullable(), kalan: ondalikMetinSemasi.nullable(), termin: z.string().nullable(), durum: z.string(), ton: emirYoluTonu,
  })),
  okunamayanlar: uretimEmriIsleriCevabi.shape.okunamayanlar,
});
export type EmirDetayiCevabi = z.output<typeof emirDetayiCevabi>;
