import type { KalemSartnamesi, OnaysizTedarikci, IptalEdilenSiparis, SiparisDegisikligi, SiparisGrubuOzeti, SiparisOnerisi, AlternatifSonucu, SiparisLogo, TalepDegisimi, TalepOnayi, TalepStatusu, TeklifAlternatifi, VadeBaslangici } from '#paylasilan/sozlesme/satin-alma.ts';
import type { KayitOnayi } from '#paylasilan/kayit-izi.ts';
import type { SiparisKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import type { TALEP_SEBEPLERI } from '#paylasilan/sozlesme/satin-alma.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import type { SiparisOdemeYontemi } from '#paylasilan/sozlesme/finans.ts';
import type { SiparisDegerlendirmesi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
/**
 * Sunucu ve arayüzün ortak veri tipleri.
 * Arayüz talepleri "toplu kayıt" (aggregate) olarak işler: kalemler, teklif istekleri,
 * teklifler, karar ve hareket geçmişi talebin içinde gelir. Sunucu bunları
 * normalleştirilmiş PostgreSQL tablolarına yazar ve geri birleştirir.
 */

export const CURRENCIES = ["TRY", "USD", "EUR", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];

// 4416 a: "reqApproval" talebin kendisinin onayda olduğu hâl (sunucuda talep_onayda); onaylanınca "draft" olur.
export const REQUEST_STATUSES = ["reqApproval", "draft", "rfq", "eval", "approval", "ordered", "received", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const PRIORITIES = ["low", "normal", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

// 3279 a: "unregistered" Kalite Merkezi'nde kaydı olmayan firmadır; onaylı sayılmaz.
export const SUPPLIER_STATUSES = ["approved", "trial", "suspended", "unregistered"] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export const QUALITIES = ["ok", "partial", "rejected"] as const;
export type Quality = (typeof QUALITIES)[number];

export type AwardMode = "single" | "split";
export type ApprovalDecision = "approved" | "rejected";

/** Tarih alanları "YYYY-MM-DD" metni, zaman damgaları milisaniye cinsinden sayıdır. */
export type DateStr = string;

export interface Weights { cost: number; lead: number; supplier: number; warranty: number }
/** Güncel kur finanstan gelir (SA3 a); finansta kuru olmayan para biriminde boş. */
export interface CurrencySetting { rate: number | null; monthly: number | null }
/** budget: eski (yılsız) tutar, 0 tanımsızdır. gecerli: bu yıl okunan bütçe (boş: girilmemiş ya da departmana eşlenmemiş). */
export interface DepartmentSetting { name: string; budget: number; departmanNo?: number | null; gecerli?: number | null }
export interface ButceDurumu { yil: number; kaynak: "yil" | "eski" | "kayit"; onay: string | null; kapaliYil: number | null; sirketGeneli: number | null; birimsizDepartman: number | null }
// rolId: basamağı onaylayan rol (2397 b; null rolsüz, undefined bilinmiyor); rolAdi yalnız okumadır, sunucu verir.
// kisiler: basamağa yazılı kişiler (3442-7b a; undefined bilinmiyor, kayıtta gönderilmez ve sunucu eskisini korur).
export interface ApprovalLimit { max: number | null; role: string; rolId?: number | null; rolAdi?: string | null; kisiler?: { id: number; ad: string }[] }

export interface Settings {
  company: string;
  currencies: Record<Currency, CurrencySetting>;
  weights: Weights;
  validityDays: number;
  minQuotes: number;
  priceAlertPct: number;
  ratesDate: DateStr;
  categories: string[];
  departments: DepartmentSetting[];
  // Bu yılın bütçesinin kaynağı ve birimin eşleneceği İK departmanları (4947); eski sunucu göndermez.
  butceDurumu?: ButceDurumu;
  departmanlar?: { no: number; ad: string }[];
  approvalLimits: ApprovalLimit[];
  // Basamak denetimi (sistem ayarı satin-alma.onay-kademesi); burada yalnız gösterilir.
  onayKademesi?: boolean;
  // Dört göz (sistem ayarı satin-alma.dort-goz); sipariş değişikliği penceresinin tahmininde kullanılır, kesin karar sunucudadır.
  dortGoz?: boolean;
  version?: number;
}

export interface Material {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  spec: string;
  notes: string;
  aliases: string[];
  /** SA2: katalog kalemi bir malzeme kartına bağlıdır; kod, ad, kategori ve birim karttan okunur. */
  malzemeNo?: number;
  sample?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
}

/** Katalog kalemi eklerken aranan malzeme kartı; katalogId doluysa kart zaten katalogdadır. */
/** D6 b: siparişin tedarikçisinin finanstaki alış faturası; tutar gelmez (FNS-48) */
export interface SiparisFaturasi { id: number; belgeNo: string | null; belgeTarihi: string; aciklama: string | null; bagli: boolean; baskaSipariste: boolean }
export interface MalzemeSecenegi { no: number; kod: string; ad: string; birim: string | null; kategori: string | null; katalogId: string | null }

export interface SupplierEval {
  id: string;
  date: DateStr;
  rating: number;
  text: string;
  name: string;
  by: string;
}

export interface Supplier {
  id: string;
  name: string;
  categories: string[];
  /** 4466: firma kartında beyan edilen kategoriler ("tür|kod"); Teklif iste önerisinin nedeni. */
  kartKategorileri?: string[];
  contact: string;
  phone: string;
  email: string;
  city: string;
  taxNo: string;
  /** Formlardaki "Cari kodu" (4441 a madde 4); sunucudan gelir, yazılmaz. */
  cariKodu?: string;
  status: SupplierStatus;
  /** Kalite Merkezi'nin onay durumu (236 a); sunucudan gelir, yazılmaz. Kaydı yoksa null. */
  kaliteDurumu?: string | null;
  /** Finans firma kartının aktifliği; sunucudan gelir, yazılmaz. Boşsa bilinmiyor (pasif sayılmaz). */
  active?: boolean;
  /** Elle verilen 1-5 puan; verilmemişse null (2157-1 a). */
  rating: number | null;
  notes: string;
  evals: SupplierEval[];
  sample?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
}

export interface RequestItem {
  id: string;
  materialId?: string | null;
  name: string;
  spec: string;
  qty: number | null;
  unit: string;
  category?: string;
  /** Hizmet kaleminin bağları (2429): uygulanan parça ve fason adımı; yalnız okunur, kayıtta gönderilmez. */
  parca?: { no: number; kod: string | null; ad: string | null; revizyon?: string | null } | null;
  fason?: { emirNo: string | null; opNo: number | null; adim: string | null; firmaAdi: string | null; parcaHali?: FasonParcaHali } | null;
  /** 5314: fason adımın iş emrine sabitlenen şartnameleri, belgeye basılan metniyle (Sipariş Emri, Teklif Talep Formu); yalnız okunur. */
  sartnameler?: KalemSartnamesi[];
  /** 3100: yaklaşık karşılık metni ("≈ 4 adet", "≈ 12,5 kg"); sunucu hesaplar, yalnız okunur, kayıtta gönderilmez. */
  karsilik?: string | null;
  /** 3121: kartın kalite, durum, işlem ve ölçüsü (bugünkü hâli); kartsız kalemde yok. Yalnız okunur. */
  malzeme?: MalzemeOzelligi;
  /** 3593: talep edenin işaretlediği alternatif kartları (işaretlendiği hâliyle: ad, tür, özet). Yalnız okunur, kayıtta gönderilmez. */
  alternatifler?: { setId: number | null; ad: string; tur: 'tam' | 'ust' | 'sartli'; ozet: string }[];
  /** 3696: kalemin kendi istenen termini (talepten farklıysa); boşsa talebin terminidir. Yalnız okunur, kayıtta gönderilmez. */
  istenenTermin?: string;
  /** 4441 a madde 7: Teklif Talep Formu'nda kalemin istenen teslim günü ve forma özel açıklaması ("Düzenle"de kaydedilir). Kayıtta gönderilmez. */
  formTeslim?: string;
  formAciklama?: string;
  /** 3442-5: kimliği değişmemesi gereken kalem (parça, fason, die ya da satış siparişi bağı; birleşik talebin kaynak kalemi). Yalnız okunur. */
  sabit?: "bag" | "kaynak";
}

/** 3121: satın alma tablolarında ayrı sütun olan kart alanları; `kayitsiz` sipariş kopyası işlem ve ölçüden önce alınmış demektir. */
export interface MalzemeOzelligi {
  kalite: string | null; durum: string | null; islem: string | null; olcu: string | null; aciklama: string | null;
  /** 3133: kart föyündeki ayrıntılar, föy sırasıyla; boş alan yok. */
  ayrinti: { ad: string; deger: string }[]; kayitsiz?: boolean;
  /** 3706-2: hizmet, sarf ve demirbaş kartının türe özel kaydı (satırları `kart-satirlari.ts` kurar) ve satın almanın iç alanları (tedarikçiye gitmez). */
  kart?: { tur: string; g: Record<string, unknown>; com: { ad: string | null; kod: string | null; birim: string | null; sertifika: string[] } };
  ic?: { ad: string; deger: string }[];
  /** 4550: kartın dolu Açıklama 1-3 alanları ve stok kodu (teklif formu). */
  aciklamalar?: string[]; kod?: string | null;
  /** 5637: sipariş kopyasında kartın o günkü adı; eski kopyada kod ve ad yoktur. */
  ad?: string | null;
}

// sentAt boşsa tedarikçi tabloya eklenmiş ama henüz sorulmamıştır (form indirilince ya da e-posta gidince dolar, 4450).
/** 4508: items firmadan istenen kalemlerdir; null ya da yoksa eski istek (bütün kalemler). */
// 4508 D5: yenidenGonderilecek sunucudan okunur (gönderilmiş isteğe sonradan kalem eklendi); kalemleriGonderildi yalnız bir kayıtta gider
// (form yeniden verildi, gitmemiş kalemler bugünün gönderimini alır).
export interface Rfq { supplierId: string; sentAt: DateStr | null; dueDate: DateStr; items?: string[] | null; yenidenGonderilecek?: boolean; kalemleriGonderildi?: true }

export interface PriceTier { min: number; price: number }
/** Kalemin kendi koşulu. Boş (null) teklifin geneline uyar; 0 gün vade peşindir. Olmayan alan gönderilmez, sunucu saklananı korur. */
export interface LineTerms { disc?: number | null; lead?: number | null; pay?: number | null; term?: string | null }

export interface Quote {
  id: string;
  supplierId: string;
  supplierName: string;
  date: DateStr;
  validUntil: DateStr;
  currency: Currency;
  fxRate: number | null;
  /** kalem kimliği → birim fiyat (teklif para biriminde, KDV hariç) */
  prices: Record<string, number>;
  lineTerms?: Record<string, LineTerms>;
  /** Kademeli fiyat (2975): kalem kimliği → "eşik ve üstü" ek basamaklar; taban basamak `prices`'tır. */
  tiers?: Record<string, PriceTier[]>;
  /** 2974-1 a: ilk basamağın eşiği satırın en az miktarıdır; talep altında kalırsa alınan miktar eşiğe yükselir.
   *  Anahtarı olmayan kalemde alan gönderilmez (sunucu saklananı korur); null temizler. */
  minQty?: Record<string, number | null>;
  /** 3437 a: kalem kimliği → teklif edilen alternatif (boş nitelik istenenle aynı); null alternatifi kaldırır. */
  alternatives?: Record<string, TeklifAlternatifi | null>;
  /** 3437 a: sunucunun hesapladığı sonuç (yalnız okunur). */
  altResults?: Record<string, AlternatifSonucu>;
  /** 5124: talep teklif alındıktan sonra değişti (yalnız okunur): 'fiyat' yenilenmeden seçilmez, 'termin' uyarıdır. */
  talepDegisimi?: Record<string, TalepDegisimi>;
  discountPct: number;
  shipping: number;
  /** Tedarikçiye ödenen masraf. */
  otherCost: number;
  /** Başkasına (ör. gümrükçü) ödenen masraf: maliyete ve bütçeye girer, tedarikçinin siparişine girmez. Boşsa eski kayıttır: masrafın
   *  kime ödendiği bilinmez, tutarı `otherCost`tadır. */
  thirdPartyCost?: number | null;
  deliveryTerm: string;
  deliveryIncluded: boolean;
  leadDays: number | null;
  payDays: number;
  advancePct: number;
  /** Ödeme yöntemi; boş belirtilmedi. Alan yoksa sunucu saklananı korur. */
  payMethod?: SiparisOdemeYontemi | null;
  warrantyMonths: number | null;
  compliant: boolean;
  note: string;
  firstTotal?: number;
  revisions?: number;
  createdAt?: number;
  /** 3574-1 (R2): siparişte eklenen firmanın kaydı; teklif sayısına, karşılaştırmaya ve analize girmez. Yalnız okunur. */
  source?: "siparis";
}

/** Önerilen teklifin kalemdeki koşulu, teklifin para biriminde: iskonto sonrası birim fiyat, teklifin nakliye ve masrafı, vade günü, avans yüzdesi. */
export interface OneriKosulu { birim: number; para: Currency; masraf: number; vade: number; avans: number }
export interface Approval {
  id: string;
  at: number;
  by: string;
  name: string;
  decision: ApprovalDecision;
  note: string;
  /** 3696: onaylayanın karşı önerisi (kalem kimliği -> teklif kimliği); yalnız ret kaydında, kararı değiştirmez. */
  oneri?: { atama: Record<string, string>; gerekce: string; /** Önerilen teklifin o günkü koşulu; eski kayıtta yoktur. */ kosullar?: Record<string, OneriKosulu> };
  /** 4421: karar vekaletle verildiyse vekaleti verenin adı. */
  vekaleten?: string | null;
}

/** Kalem bazlı kararda her tedarikçiye (teklife) ayrı sipariş ve teslimat */
export interface AwardOrder {
  /** TMI'nin verdiği sipariş numarası (numara kuralı); sunucu yazar. poNo Logo / tedarikçi numarasıdır. */
  orderNo?: string;
  poNo?: string;
  orderDate?: DateStr;
  expectedDate?: DateStr;
  /** 2417: vade teslimattan (varsayılan) ya da siparişten sayılır */
  vadeBaslangici?: VadeBaslangici;
  deliveredDate?: DateStr;
  /** 5692: kalanı kapatılan sipariş nasıl kapandı; açık ya da tam gelmiş siparişte yok. Sunucu yazar. */
  kapanis?: SiparisKapanisi | null;
  quality?: Quality | "";
  /** 4046: GKK ya da hatalı miktar kararı bekleyen mal kabul satırı sayısı (sunucudan). */
  gkkBekleyen?: number;
  excess?: ExcessLine[];
  /** Siparişin Logo durumu (#205 karar 1); sunucu yazar, Logo'ya sıraya girmemiş siparişte yok. */
  logo?: SiparisLogo | null;
  /** 4217-2: sipariş kaydının sayı kimliği ve bağlı olduğu grup; sunucu yazar. */
  siparisId?: number;
  grup?: SiparisGrubuOzeti | null;
  /** 4509: teslim sonrası değerlendirme (bekliyor, kayıt, öneri); sunucu yazar. */
  degerlendirme?: SiparisDegerlendirmesi;
  /** 4921: onaylı olmayan tedarikçiye verilen siparişin gerekçesi; sunucu yazar. */
  onaysizTedarikci?: OnaysizTedarikci;
  /** 3574-1: firma başlığı; tedarikçiye not sipariş metnine girer, iç not girmez. */
  teslimYeri?: string;
  /** Sipariş Emri'nde yazan tedarikçi adresi; boş: yazılmaz (5580). */
  tedarikciAdresi?: string;
  tedarikciNotu?: string;
  icNot?: string;
}

/** Siparişten fazla gelen ya da fason dönüşünde fazlası bildirilen sipariş satırı; sayı ve kabul sunucudandır (4827). */
export interface ExcessLine { satirId: number; item: string; ozet: FazlaOzeti }

export interface Award {
  mode: AwardMode;
  quoteId: string | null;
  /** kalem kimliği → teklif kimliği (kalem bazlı kararda) */
  splits?: Record<string, string>;
  /** Onaya gönderildiği andaki öneri (kalem kimliği → teklif kimliği); eski kararda yok. */
  suggested?: Record<string, string>;
  reason: string;
  by: string;
  /** 4661 D2: kararı verenin kişi kimliği (sunucudan); kendi kararını onaylayana ayrı onay penceresi açılır. */
  kararVerenId?: string | null;
  decidedAt: DateStr;
  approvals?: Approval[];
  orderNo?: string;
  poNo?: string;
  orderDate?: DateStr;
  expectedDate?: DateStr;
  vadeBaslangici?: VadeBaslangici;
  deliveredDate?: DateStr;
  /** 5692: kalanı kapatılan sipariş nasıl kapandı; açık ya da tam gelmiş siparişte yok. Sunucu yazar. */
  kapanis?: SiparisKapanisi | null;
  quality?: Quality;
  gkkBekleyen?: number;
  excess?: ExcessLine[];
  logo?: SiparisLogo | null;
  siparisId?: number;
  grup?: SiparisGrubuOzeti | null;
  /** 4509: teslim sonrası değerlendirme (bekliyor, kayıt, öneri); sunucu yazar. */
  degerlendirme?: SiparisDegerlendirmesi;
  onaysizTedarikci?: OnaysizTedarikci;
  /** 3574-1: tek siparişin firma başlığı (bölünmüş kararda orders içinde). */
  teslimYeri?: string;
  /** Sipariş Emri'nde yazan tedarikçi adresi; boş: yazılmaz (5580). */
  tedarikciAdresi?: string;
  tedarikciNotu?: string;
  icNot?: string;
  lessons?: string;
  /** Sipariş anında sabitlenen kurlar (para birimi → TL). Açık taleplerde güncel kur kullanılır. */
  fx?: Record<string, number>;
  /** Karar onaya gönderilince sunucunun kuru ve aylık faizi sabitlediği an (yalnız okunur); eski kararlarda yok. */
  kurKilidi?: string | null;
  /** Sabitlenen aylık faiz (para birimi → yüzde); finansta faiz yoksa boş. */
  sabitFaiz?: Record<string, number | null>;
  /** teklif kimliği → sipariş (yalnızca kalem bazlı kararda) */
  orders?: Record<string, AwardOrder>;
  /** Sipariş satırları (sunucu kimliğiyle): sertifika ve rapor satıra bağlanır. */
  lines?: OrderLine[];
}

/** Sipariş satırı; miktar ve stokta kabul edilen miktar Siparişler sayfası (2430) içindir, sunucuya geri gitmez. */
/** parcaRevizyonu: sipariş anında sabitlenen parça revizyonu (2881); yalnız okunur. */
export interface OrderLine { id: number; itemId: string; quoteId: string; qty?: number; unit?: string; received?: number | null; /** 4829: tedarikçiye iade edilen; bekleme günü yalnız iadenin yenisi bekleniyorsa. */ iade?: number | null; iadeBekleme?: string | null; parcaRevizyonu?: string | null; malzeme?: MalzemeOzelligi;
  /** 3574-1: satırın kendi termini (boşsa siparişin) ve notu; yalnız okunur. */
  expectedDate?: string | null; note?: string;
  /** Satır alternatif kartla sipariş edildiyse iki kartın kodu; yalnız okunur. */
  ikame?: { kod: string; istenenKod: string } }

export interface LogEntry { id: string; at: number; by: string; t: string }

/** Dağıtım denemesinde kaydedilen senaryo: kalem → teklif → miktar */
export interface SimScenario {
  id: string;
  name: string;
  alloc: Record<string, Record<string, number>>;
  itemBal?: Record<string, number | null>;
  createdAt: number;
  by: string;
}

export interface PurchaseRequest {
  id: string;
  no: string;
  /** 3571: talebin çizim sayısı (ilk tabloda ataç); yalnız okunur. */
  cizimSayisi?: number;
  /** 4414 (B1): talebin RFQ numarası; ilk teklif isteğinde bir kez verilir; yoksa numarasız. */
  rfqNo?: string | null;
  title: string;
  department: string;
  requester: string;
  priority: Priority;
  needDate: DateStr;
  notes: string;
  status: RequestStatus;
  /** 4420: sunucunun hesapladığı görünen statü (TALEP_STATU_ADLARI); merkez yazmaz, kaydederken göndermez. */
  statu?: TalepStatusu;
  /** 4420: talep onayı defteri (gönder, onay, ret); son kayıt talebin onaydaki hâli. Yalnız okunur. */
  talepOnaylari?: TalepOnayi[];
  siparisOnaylari?: { teklifId: string; onaylar: KayitOnayi[] }[];
  /** 4420: talebi açan kişi (talep onayında açan onaylayamaz). */
  acanKisiId?: number;
  cancelReason?: string;
  /** Kart #1310: malzemeyi tedarikçi mi getirir, biz mi alırız; boş: belirtilmedi. */
  teslimYontemi?: 'firma_getirir' | 'biz_alacagiz' | null;
  /** Talebin açıldığı üretim emri (boş: bağlı değil); merkez değiştirmez, kaydederken olduğu gibi geri yollar. */
  uretimEmriId?: number | null;
  uretimEmriNo?: string | null;
  projeId?: number | null;
  /** 4615: talebin projesi (emirli talepte emrin projesi); teklif ve sipariş listeleri gösterir. Sunucu yazar, merkez kaydetmez. */
  proje?: { id: number; kod: string; ad: string } | null;
  /** 4708: talebin sebebi; siparişleri aynı sebebi gösterir. Sunucu yazar, merkez kaydetmez. */
  sebep?: (typeof TALEP_SEBEPLERI)[number];
  /** 5050: talep Logo'dan alınarak açıldı. */
  logodanAlindi?: boolean;
  /** 2876: güncelleme grubu (kök önce; tek üyeli grup yok); sunucu yazar, merkez yalnız gösterir. */
  guncellemeGrubu?: { id: string; no: string; status: RequestStatus; kok: boolean; kapanis?: SiparisKapanisi }[];
  /** 3590: talebin ayrıldığı talep ve ondan ayrılanlar (kararın bir kısmı onaya gidince kalan kalemler); sunucu yazar. */
  ayrilma?: { ayrildigi: { id: string; no: string } | null; ayrilanlar: { id: string; no: string; kalemSayisi: number }[] };
  /** 4658 D2: "Düzenlemeye aç" ile iptal edilen siparişlerin izi ve Logo iptali bekliyorsa ya da hatadaysa uyarı; sunucu yazar, yalnız okunur. */
  iptalEdilenSiparisler?: IptalEdilenSiparis[];
  siparisIptalUyarisi?: string | null;
  /** 4898: üretim emri iptal edilen kalemler; sunucu yazar, yalnız okunur. */
  iptalEmirler?: { kalemId: string; emirNo: string }[];
  /** 5692: siparişteki talepte kalemin üretim emri ve hâli; emirsiz kalem listede yoktur. */
  kalemEmirleri?: { kalemId: string; emirNo: string; hal: "acik" | "bitti" | "iptal" }[];
  /** İptal emirli talepte emre bağlı bütün kalemler; sunucu yazar, yalnız okunur. */
  emirliKalemler?: string[];
  /** 2414 a: bu talep başka bir talepte birleştirildiyse o birleşik talep; sunucu yazar, yalnız okunur. */
  birlesme?: { id: string; no: string; status: RequestStatus } | null;
  /** 2414 a: birleşik talebin kaynak talepleri (boş ya da yok: birleşik değil); sunucu yazar, yalnız okunur. */
  kaynaklar?: { id: string; no: string; kalemIdleri: string[] }[];
  weights?: Weights | null;
  items: RequestItem[];
  rfqs: Rfq[];
  quotes: Quote[];
  award?: Award | null;
  log: LogEntry[];
  /** dağıtım denemesi senaryoları (kararı etkilemez) */
  scenarios?: SimScenario[];
  /** 3574-1 (S1 a): onay bekleyen sipariş; yalnız okunur. */
  siparisOnerisi?: SiparisOnerisiEkrani | null;
  /** 3574-2a: teklif kimliği → siparişin değişiklik numarası, KDV oranı ve geçmişi (fiyat görmeyene gelmez). */
  siparisGecmisi?: Record<string, SiparisGecmisiEkrani>;
  sample?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
}

export interface SiparisGecmisiEkrani { no: number; kdvOrani: string | null; genelKdvOrani?: string | null; degisiklikler: SiparisDegisikligi[] | null }

export interface SiparisOnerisiEkrani {
  /** 3574-2a: öneri sipariş verme ya da verilmiş siparişin değişikliğidir; değişiklikte paylar ve başlıklar boş, `degisiklik` dolu. */
  tur?: "siparis-ver" | "siparis-degistir";
  degisiklik?: SiparisOnerisi["degisiklik"];
  /** 4947: öneri onaylı yıl bütçesini aşıyorsa aşan birim ve kalem. */
  butceAsimi?: string | null;
  onayliTutar: number | null; yeniTutar: number | null; yeniFirmalar: string[]; gerekce: string; onerenId: string; onerenAdi: string; zaman: number;
  /** Onaylanacak siparişin kendisi (yalnız okunur): pay ve firma başlıkları. */
  paylar: { itemId: string; quoteId: string; qty: number; price: number; exp: string; note: string }[];
  basliklar: { quoteId: string; yeniFirmaId: string | null; currency: Currency | null; poNo: string; orderDate: string; expectedDate: string; teslimYeri: string; tedarikciAdresi: string; tedarikciNotu: string; icNot: string; tedarikciGerekcesi?: string;
    /** 4467 D6: siparişte tekliften farklı girilen koşul; yoksa teklifteki. */
    kosul?: { iskontoYuzdesi: string; nakliye: string; nakliyeDahil: boolean; vadeGun: number; avansYuzdesi: string } | null }[];
}

export interface AppUser { id: string; email: string; name: string }

export interface Bootstrap {
  requests: PurchaseRequest[];
  suppliers: Supplier[];
  materials: Material[];
  settings: Settings;
  users: AppUser[];
  me: AppUser | null;
}

/** Sunucunun LISTEN/NOTIFY üzerinden yayınladığı değişiklik olayı */
export interface ChangeEvent {
  table: "purchase_request" | "supplier" | "material" | "app_settings";
  id: string;
  op: "insert" | "update" | "delete";
}

/** Dışa/içe aktarma biçimi (tarayıcı sürümünün JSON yedeğiyle uyumlu) */
export interface ExportFile {
  app?: string;
  version?: number;
  exportedAt?: string;
  requests: Record<string, PurchaseRequest> | PurchaseRequest[];
  suppliers: Record<string, Supplier> | Supplier[];
  materials: Record<string, Material> | Material[];
  settings?: Partial<Settings> | null;
}
