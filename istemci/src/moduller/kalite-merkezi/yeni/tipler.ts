import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { KaliteMerkeziKoleksiyonu } from '#paylasilan/sozlesme/kalite-merkezi.ts';

// Kayıt gövdesi uygulamanın JSON nesnesidir ve sunucuda şeması yoktur (Arkon kalıbı, 204 a): alan adları uygulamanındır, hepsi
// isteğe bağlıdır. Tip yalnız ekranın okuduğu alanları adlandırır; bilinmeyen alan kaydedilirken korunur.
export type KmKoleksiyonu = Exclude<KaliteMerkeziKoleksiyonu, 'kullanici' | 'settings' | 'iz'>;

export interface KmKayit {
  _id: string;
  // Kaydın kişinin gördüğü sürümü; yazarken beklenen sürüm olarak gider, gövdeye girmez. Ekranın yeni açtığı kayıtta yoktur.
  _surum?: number | undefined;
  // Son yazılışı (sunucunun saati); gövdeye girmez. Bu oturumda yazılan kayıtta akış yenilenene kadar yoktur.
  _degisti?: string | undefined;
  // Açan ve son düzenleyen; gövdeye girmez.
  _iz?: KayitIzi | undefined;
  guncelleme?: string;
  // Eski "Arşive al" işlemi; yeni yazan yok, kapalı kayıtta Arşiv süzgeci okur.
  arsiv?: boolean;
  [alan: string]: unknown;
}

export interface Ncr extends KmKayit {
  no?: string; tarih?: string; kaynak?: string; ciddiyet?: string; parcaNo?: string; parcaAdi?: string; rev?: string; lot?: string;
  proje?: string; emir?: string; miktar?: number | null; hataTipi?: string; tedarikci?: string; sorumlu?: string; durum?: string;
  tanim?: string; mrb?: string; mrbGerekce?: string;
}

export interface Dof extends KmKayit {
  no?: string; ncrRef?: string; acilis?: string; termin?: string; baslik?: string; sorumlu?: string; tur?: string; yontem?: string;
  adim?: number; durum?: string; kokNeden?: string; aksiyon?: string; etkinlik?: string; etkinlikKanit?: string;
  kapatan?: string; kapanisNotu?: string; kaynak?: string; kaynakAnahtari?: string; kaynakMadde?: string; kaynakSeviye?: string; kaynakAciklama?: string;
}

export interface Karakteristik {
  ad?: string; tip?: string; nominal?: string | number; alt?: string | number; ust?: string | number; olcum?: string | number;
  olcumler?: (string | number | null)[]; cihaz?: string; sonuc?: string; [alan: string]: unknown;
}

// 4024: müşteriden taviz (olduğu gibi kullan) ya da tamir onayı talebi. NCR'nin ürün bilgisi kopyalanarak başlar; ölçüm satırları
// seri no başınadır, kök neden bağlı DÖF'ten okunur. Müşteri alanları onay işlemiyle yazılır.
export interface VirOlcumu { seri?: string; olcum?: string | number }
export interface Vir extends KmKayit {
  no?: string; tarih?: string; durum?: string; ncrRef?: string; po?: string; proje?: string; parcaNo?: string; parcaAdi?: string; rev?: string;
  hazirlayan?: string; iletisim?: string; siparisAdet?: number | null; etkilenen?: number | null; lot?: string; seriler?: string; heat?: string;
  karantina?: boolean; referans?: string; nominal?: string; birim?: string; alt?: string | number; ust?: string | number; olcumler?: VirOlcumu[]; tespit?: string;
  talep?: string; tamirAdimlari?: string; gerekce?: string; dofRef?: string; anlikOnlem?: string; kokNeden?: string; kaliciOnlem?: string;
  onlemTermini?: string; gonderim?: string; musteriKarari?: string; ozelSartlar?: string; musteriYetkili?: string; musteriUnvan?: string;
  musteriOnayTarihi?: string;
}

export interface Muayene extends KmKayit {
  no?: string; tur?: string; tarih?: string; muayeneci?: string; parcaNo?: string; parcaAdi?: string; rev?: string; lot?: string;
  emir?: string; miktar?: number | null; numune?: number | null; tedarikci?: string; sonuc?: string; adimli?: boolean;
  chars?: Karakteristik[]; gchk?: string[]; fchk?: string[]; faiNeden?: string; faiKapsam?: string;
}

export interface Lot extends KmKayit {
  no?: string; tarih?: string; tip?: string; sonLotNo?: string; parcaNo?: string; parcaAdi?: string; tedarikci?: string; lotNo?: string; emir?: string;
  siparis?: string; N?: number | null; yenidenSunum?: boolean; seviye?: string; kr?: string; mj?: string; mn?: string;
  bKr?: number | null; bMj?: number | null; bMn?: number | null; muayeneci?: string; not?: string; anahtar?: string; siddet?: string;
  karar?: string; plan?: Record<string, { kod: string; n: number; ac: number; re: number; aql: string }>;
  // 5682: kontrol lotlarına bölünmüş işin operasyonu, lot numarası ve karar anındaki lot sayısı.
  emirLotu?: { isEmriId: number; no: number; sayi: number; sira?: number };
}

export interface OlcumSerisi extends KmKayit {
  no?: string; tarih?: string; parcaNo?: string; parcaAdi?: string; ad?: string; nominal?: string | number; alt?: string | number;
  ust?: string | number; cihaz?: string; olcen?: string; degerler?: (number | string)[];
}

export interface KalibrasyonGecmisi { tarih?: string; sonuc?: string; sertifika?: string; not?: string; [alan: string]: unknown }

export interface Cihaz extends KmKayit {
  kod?: string; ad?: string; tip?: string; marka?: string; seri?: string; lokasyon?: string; aralik?: string; cozunurluk?: string;
  sonKal?: string; periyot?: number | null; periyotGerekce?: string; lab?: string; izlenebilirlik?: string; sertifika?: string;
  kullanimDisi?: boolean; gecmis?: KalibrasyonGecmisi[]; periyotGun?: number | null;
  // Ölçü aletinin kendi kaydı; aletle eşleşmeyen eski cihazda yoktur.
  aletId?: number;
  // Kalibrasyonun sunucuda hesapladığı durum (329 a); yoksa kural istemcide koşar.
  kalibrasyonDurumu?: string; kalibrasyonVadesi?: string | null; kalibrasyonKalanGun?: number | null;
}

export interface Tedarikci extends KmKayit {
  firmaId?: number | null; kod?: string; ad?: string; kategori?: string; onay?: string; kritik?: string; yetkili?: string; sertBitis?: string; serts?: string[];
  kaliteSkor?: number | null; teslimatSkor?: number | null; sonDenetim?: string; iletisim?: string; not?: string;
}

export interface FormKaydi extends KmKayit {
  kod?: string; ad?: string; tarih?: string; dolduran?: string; onaylayan?: string; onayTarihi?: string; durum?: string;
  veri?: Record<string, unknown>; liste?: unknown; rev?: string;
  // 4060: formun doldurulduğu iş emri ya da sipariş ve parçası (üretim bağı).
  emir?: string; parcaNo?: string;
}

export interface Sablon extends KmKayit {
  kod?: string; ad?: string; rev?: string; yurur?: string; kat?: string; std?: string; ne?: string; dsl?: string;
  // 3118: GKK şablonunda varsayılan türler ve açık bölümler (paylasilan/gkk-sablonlari.ts GkkAyari).
  gkk?: unknown;
}

export interface Balon { [alan: string]: unknown }

export interface Resim extends KmKayit {
  parcaNo?: string; parcaAdi?: string; rev?: string; tarih?: string; dosyaTip?: string; dosyaAdi?: string; balonlar?: Balon[];
}

export interface ParcaKarti extends KmKayit {
  // 592 B2 a: numara ve ad Malzemeler kartındandır (malzemeNo); parça numarası kayıtların bağ anahtarı olarak kalır. Ad, malzeme ve
  // tedarikçi eski kartlarda durur, yeni kartta yazılmaz.
  parcaNo?: string; malzemeNo?: number; ad?: string; malzeme?: string; tedarikci?: string; sinif?: string; not?: string;
}

export interface BelgeBagi { col: string; id: string; no?: string; parcaNo?: string; balon?: number | string | null }

export interface BelgeKaydi extends KmKayit {
  ad?: string; assetId?: string; mime?: string; boyut?: number; tarih?: string; yukleyen?: string; tur?: string; belgeNo?: string;
  gecerlilik?: string; not?: string; parcaNo?: string; bagli?: BelgeBagi;
}

export interface Emir extends KmKayit {
  no?: string; tip?: string; durum?: string; parcaNo?: string; parcaAdi?: string; miktar?: number | null; termin?: string;
  tedarikci?: string; musteri?: string; proje?: string; not?: string;
  // 592 B1 c: sahibinden gelen satır (Üretim emirleri, Satın alma, Siparişler); kimliği kaynağın kimliğidir (ue-12, sa-34, ms-5).
  // Firma satın almada tedarikçi, müşteri siparişinde müşteridir. Aynı numaralı eski kendi kayıtlarının kimlikleri belge bağı içindir.
  // Malzeme kartı yalnız iş emrinde doludur.
  kaynak?: boolean; malzemeNo?: number | null; firmaId?: number | null; firmaAd?: string | null; eskiKimlikler?: readonly string[];
}

export interface Bayrak extends KmKayit {
  metin?: string; sekil?: string; anlam?: string; sinif?: string; ozel?: string; kanal?: string; firma?: string;
}

// `settings/genel`: firma başlığı, form yürürlüğü ve varsayılan AQL. `settings/maturity` yalnız korunur (ekranı yok).
export interface KmAyarlari {
  _surum?: number | undefined;
  firma?: string; adres?: string; onaylayan?: string; yururluk?: string; rev?: string;
  seviye?: string; kritik?: string; major?: string; minor?: string;
  // Terimler ekranındaki "Ekranlarda gizle" (uygulamadaki terimKapali).
  terimKapali?: boolean;
  // 4367 D5: müşteriye göre AQL (opun kuralı yoksa müşterinin emirlerinde kalite adımı bununla; sunucu kalite-merkezi musteriAqlAyarlari).
  musteriAql?: KmMusteriAqli[];
  [alan: string]: unknown;
}
export interface KmMusteriAqli { firmaId: number; firma: string; seviye: string; kritik: string; major: string; minor: string }

export interface KmKoleksiyonTipleri {
  ncr: Ncr; capa: Dof; insp: Muayene; dev: Cihaz; sup: Tedarikci; frm: FormKaydi; lot: Lot; tpl: Sablon; spc: OlcumSerisi;
  cizim: Resim; parca: ParcaKarti; belge: BelgeKaydi; emir: Emir; bayrak: Bayrak; vir: Vir;
}

// Görünüm anahtarı ikinci menü yolunun son parçasıdır (paylasilan/sayfalar/kalite-merkezi.ts); Kalite işleri köktür.
export const KM_GORUNUMLERI = [
  'bugun', 'giris-kontrolu', 'hatali-parcalar', 'bakilacak-isler', 'is-emirleri', 'uygunsuzluklar', 'parcalar', 'resimler', 'cihazlar', 'alet-turleri', 'kayitlar', 'gostergeler',
] as const;
export type KmGorunum = (typeof KM_GORUNUMLERI)[number];

// Başka görünüme geçerken ne açılacağı: kayıt kimliği ya da 'yeni' (ön değerlerle). Görünüm geçişi bir kez işler.
export interface KmGecis {
  ac?: string;
  on?: Record<string, unknown>;
  parca?: string;
  // Yalnız `parca` ile: parça sayfasının açılacak sekmesi.
  sekme?: string;
}
export const YENI_KAYIT = 'yeni';
