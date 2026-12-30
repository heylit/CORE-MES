import type { Islem } from '#paylasilan/islemler.ts';
import { maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

// Sistem Ayarları'nın yerleşimi: hangi ayar hangi bölümün hangi konusunda durur. Yalnız düzendir; değer, uç ve yazma yetkisi burada
// değişmez. Her ayarın tek yeri vardır; burada yeri olmayan ayar kaybolmaz, Bakım'daki "Yeri verilmemiş ayarlar"da görünür ve test kırılır.
export type PanelAdi = 'logo-resmi' | 'gorunum' | 'sayfalar' | 'numaralar' | 'firma-kodlari' | 'kalite-basliklari' | 'hazirlik' | 'posta-hesaplari'
  | 'rol-yetkileri' | 'kisi-yetkileri' | 'cihazlar' | 'mesai' | 'guncelleme' | 'yedekler' | 'temizlik' | 'eski-kayitlar' | 'surum';

// Modülün bildirdiği ayar ekranının (AyarEkrani) yerleşime gereken yanı.
export interface ModulEkrani { anahtar: string; baslik: string; islem: Islem; veya?: readonly Islem[]; ayrica?: Islem }

export interface Konu {
  anahtar: string;
  ad: string;
  // Günlük dildeki karşılıkları: aramada geçer, ekranda yazmaz.
  sozcukler?: string;
  not?: string;
  // Konunun ana anahtarı: kapalıyken altındaki ayarlar gizlenir.
  ana?: string;
  ayarlar?: readonly string[];
  // Seyrek ve teknik olanlar; "Gelişmiş" altında kapalı durur.
  ileri?: readonly string[];
  // Konunun kendi ekranı: bu modülün parçası (`panel`) ya da bir modülün bildirdiği ayar ekranı (`ekran`: AyarEkrani anahtarı).
  panel?: PanelAdi;
  ekran?: string;
  // O ekranın içinde değiştirilen ayarlar; "*" ile biten ad bütün devamını, "#numara" bütün numara kalıplarını kapsar.
  paneldeki?: readonly string[];
  // Panel bu işlemlerden birine sahip olana görünür; yoksa `ayarlar.yaz`. Modül ekranında koşul ekranın kendisindedir.
  islem?: readonly Islem[];
  // Konunun ayarları da yalnız bu işlemlerle görünür: güvenlik ayarları ayar yazarına salt okunur kopya olarak da çıkmaz.
  yalnizIslemle?: true;
  baglanti?: { yol: string; ad: string; islem: Islem };
}
export const KUMELER = ['Firma geneli', 'İş kuralları', 'Sistem'] as const;
export interface Bolum { anahtar: string; ad: string; aciklama: string; simge: SimgeAdi; grup: (typeof KUMELER)[number]; konular: readonly Konu[] }

export const KALITE_FORMLARI = [['kalite-merkezi.gkk-formu', 'Giriş kalite kontrol formu'], ['kalite-merkezi.hatali-formu', 'Hatalı parça inceleme formu'], ['kalite-merkezi.olcum-raporu', 'Ölçüm raporu'], ['kalite-merkezi.fai', 'İlk ürün muayenesi (FAI)'], ['kalite-merkezi.uygunluk', 'Uygunluk belgesi'], ['sevkiyat.sevk-formu', 'Sevk formu']] as const;
export const KALITE_ALANLARI = [['dok-no', 'Doküman no'], ['rev-no', 'Revizyon no'], ['rev-tarihi', 'Revizyon tarihi'], ['gizlilik', 'Gizlilik'], ['uyari', 'Alt uyarı']] as const;

export const BOLUMLER: readonly Bolum[] = [
  { anahtar: 'firma', ad: 'Firma ve görünüm', simge: 'building', grup: 'Firma geneli', aciklama: 'Firma adı, logo, açılış ekranı ve menüde görünen sayfalar.', konular: [
    { anahtar: 'firma-bilgileri', ad: 'Firma bilgileri', sozcukler: 'ünvan şirket kurum amblem logo resmi konum koordinat harita adres', ayarlar: ['kabuk.kurum-adi', 'sevkiyat.fabrika-adres', 'sevkiyat.fabrika-enlem', 'sevkiyat.fabrika-boylam'], panel: 'logo-resmi' },
    { anahtar: 'karsilama', ad: 'Karşılama mesajı', sozcukler: 'hoş geldin günaydın bayram tatil selam açılış', ana: 'kabuk.karsilama', ayarlar: ['kabuk.karsilama-metni', 'kabuk.karsilama-gece-metni', 'kabuk.karsilama-soz', 'kabuk.karsilama-gun-notu', 'kabuk.karsilama-ramazan', 'kabuk.karsilama-kurban'], ileri: ['kabuk.gunduz-baslangic', 'kabuk.gece-baslangic'] },
    { anahtar: 'giris-sesi', ad: 'Giriş ekranı sesi', sozcukler: 'ses müzik sustur gürültü', ana: 'kabuk.giris-sesi', ayarlar: ['kabuk.giris-sesi-duzeyi'] },
    { anahtar: 'gorunum', ad: 'Görünüm ve hareket', sozcukler: 'animasyon efekt geçiş açılış gösterisi hız yavaş', panel: 'gorunum', paneldeki: ['kabuk.hareket', 'kabuk.acilis', 'kabuk.acilis-suresi', 'kabuk.gecis-hizi', 'kabuk.etki-*'] },
    { anahtar: 'sayfalar', ad: 'Menüde görünen sayfalar', sozcukler: 'menü modül gizle kapat aç sayfa', panel: 'sayfalar' },
  ] },
  { anahtar: 'belge', ad: 'Belge ve numaralar', simge: 'file', grup: 'Firma geneli', aciklama: 'Belge numaralarının kalıbı, firma kodları ve basılan formların şablonları.', konular: [
    { anahtar: 'numaralar', ad: 'Belge numaraları', sozcukler: 'sayaç kalıp önek seri numara sıfırla', panel: 'numaralar', paneldeki: ['#numara'] },
    { anahtar: 'firma-kodlari', ad: 'Firma kodları', sozcukler: 'kısaltma', panel: 'firma-kodlari' },
    { anahtar: 'teklif-formu', ad: 'Teklif formu', sozcukler: 'şablon antet satış pdf', ekran: 'teklif-formu' },
    { anahtar: 'siparis-formu', ad: 'Sipariş formu', sozcukler: 'şablon antet satış pdf', ekran: 'siparis-formu' },
    { anahtar: 'rfq-formlari', ad: 'RFQ formları', sozcukler: 'ön teknik go no-go şablon', ekran: 'rfq-formlari' },
    { anahtar: 'teklif-isteme-formu', ad: 'Teklif isteme formu', sozcukler: 'satın alma tedarikçi şablon', ekran: 'teklif-isteme-formu' },
    { anahtar: 'siparis-emri-formu', ad: 'Sipariş emri formu', sozcukler: 'satın alma tedarikçi şartlar şablon', ekran: 'siparis-emri-formu' },
    { anahtar: 'sirket-formlari', ad: 'Şirket formları', sozcukler: 'şablon', ekran: 'sirket-formlari' },
    { anahtar: 'form-bolumleri', ad: 'Form bölümleri', sozcukler: 'önek numara', ekran: 'form-bolumleri' },
  ] },
  { anahtar: 'onay', ad: 'Onaylar', simge: 'check', grup: 'Firma geneli', aciklama: 'Hangi iş onay ister, işi yapan kendi işini onaylayabilir mi.', konular: [
    { anahtar: 'dort-goz', ad: 'Dört göz kuralı', sozcukler: 'ikinci kişi kendi işini onaylama onay', not: 'Açıkken işi yapan kişi kendi işini onaylayamaz; onayı başka bir yetkili verir.', ayarlar: ['plan.dort-goz', 'rota.dort-goz', 'malzemeler.dort-goz', 'stok.sayim-dort-goz', 'satin-alma.dort-goz', 'siparisler.iskonto-dort-goz', 'siparisler.termin-dort-goz', 'ortak-dosyalar.silme-dort-goz', 'ik.dort-goz', 'smartes.devreye-dort-goz'] },
    { anahtar: 'satin-alma-onayi', ad: 'Satın alma onayı', sozcukler: 'onay sınırı limit basamak kademe tutar', ayarlar: ['satin-alma.talep-onayi', 'satin-alma.onay-kademesi'], not: 'Basamakların tutarı ve rolü Satın alma bölümündedir.' },
    { anahtar: 'teklif-onayi', ad: 'Satış teklifi onayı', sozcukler: 'onay sınırı limit iskonto tutar', ayarlar: ['siparisler.teklif-onay-siniri', 'siparisler.teklif-onay-siniri-para-birimi'] },
    { anahtar: 'yururluk', ad: 'Revizyon yürürlüğe girerken', sozcukler: 'değişiklik emri ecn revizyon', not: 'Durdurur: önce değişiklik emri ister. Uyarır: sorar, onay arkadan toplanır. Geçer: sormaz. Uyarır ve Geçer’de kim, ne zaman, neyi değiştirdi kayda yazılır.', ayarlar: ['teknik-resim', 'rota-operasyon', 'rota-sure', 'nc-programi', 'pfmea', 'kontrol-plani', 'markalama'].map((a) => `degisiklik-yonetimi.yururluk-${a}`) },
  ] },
  { anahtar: 'uretim', ad: 'Üretim ve plan', simge: 'gear', grup: 'İş kuralları', aciklama: 'Gönderirken, başlatırken ve sayarken geçerli kurallar, gecikme uyarıları, plan motoru.', konular: [
    { anahtar: 'uretim-kurallari', ad: 'Üretim kuralları', sozcukler: 'üretim terminali terminal başlatma engel uyarı durdur gönder elle giriş yetkinlik operatör', ekran: 'uretim-kurallari', paneldeki: ['uretim-emirleri.terminal-*', 'uretim-emirleri.elle-engel-*', 'uretim-emirleri.gonderme-*', 'uretim-emirleri.uyari-*', 'uretim-emirleri.onceki-*', 'uretim-emirleri.fazla-sayim-stogu'] },
    { anahtar: 'uretim-emri', ad: 'Üretim emri', sozcukler: 'iş emri açma rotasız sipariş onayı', ayarlar: ['uretim-emirleri.siparis-onayinda-ac', 'uretim-emirleri.rotasiz-emir', 'arkon.yalniz-canli-plan'] },
    { anahtar: 'anomali', ad: 'Üretim anomalisi', sozcukler: 'uyarı gecikme sapma tolerans alarm', ayarlar: ['giris-yok-dk', 'adet-tolerans-yuzde', 'gec-giris-dk', 'gec-teslim-dk', 'bitis-kayma-dk', 'sure-asim-yuzde'].map((a) => `arkon.anomali-${a}`) },
    { anahtar: 'eksik-is', ad: 'Eksik iş uyarıları', sozcukler: 'geciken yarım kalan unutulan plansız', ayarlar: ['plan-gerisi-dk', 'kayitsiz-gun', 'yarim-is-saat', 'plansiz-is-saat', 'geciken-emir-gun', 'bayat-plan-saat', 'geride-onceki', 'olcumsuz-is-gun'].map((a) => `arkon.eksik-${a}`) },
    { anahtar: 'plan', ad: 'Plan motoru', sozcukler: 'çizelge planlama ufuk bakım zamanında otd', ayarlar: ['plan.motor-ufuk-gun', 'plan.bakim-girdisi', 'plan.zamaninda-tolerans-saat'], ileri: ['plan.motor-dilim-dk', 'plan.hesap-suresi-sn', 'plan.tipli-girdi'] },
    { anahtar: 'nedenler', ad: 'Duruş ve hurda nedenleri, çalışma kuralları', sozcukler: 'mola vardiya neden talimat onayı', ekran: 'arkon' },
  ] },
  { anahtar: 'stok', ad: 'Stok ve malzeme', simge: 'box', grup: 'İş kuralları', aciklama: 'Lot, sayım, raf ve etiket kuralları; malzeme kataloğunun tanımları.', konular: [
    { anahtar: 'lot', ad: 'Lot ve teslim', sozcukler: 'parti malzeme kartı refakat yolda', ayarlar: ['stok.uretim-lotu-akisi', 'stok.recete-disi-lot', 'stok.yolda-suresi-dk', 'etiket-merkezi.ilk-teslimde-refakat-karti'] },
    { anahtar: 'sayim', ad: 'Sayım', sozcukler: 'envanter açılış sayımı fark gece hatırlatma sayım zamanı geldi', ayarlar: ['stok.sayim-hatirlatma-gun', 'stok.acilis-sayimi-baski', 'stok.gece-is-karsilastirmasi', 'stok.parca-sahibi'] },
    { anahtar: 'raf', ad: 'Raf kodlama ve harita', sozcukler: 'göz adres depo kroki yerleşim', ayarlar: ['atolye.kroki-saydamligi'], ekran: 'stok', paneldeki: ['atolye.raf-kodlama'] },
    { anahtar: 'malzeme-katalogu', ad: 'Malzeme kataloğu', sozcukler: 'kalite birim özellik logo karşılığı', ekran: 'malzemeler' },
    { anahtar: 'ham-olcu', ad: '3D Atölyesi ölçü önerisi', sozcukler: 'ham malzeme matkap diş işleme payı', ayarlar: ['geometri.ham-payi-mm', 'geometri.dis-matkap-tablosu'] },
  ] },
  { anahtar: 'satin-alma', ad: 'Satın alma', simge: 'truck', grup: 'İş kuralları', aciklama: 'Talep kategorileri ve sorumluları, hatırlatmalar, termin takibi, kg fiyatı ve onay basamakları.', konular: [
    { anahtar: 'talep-kategorileri', ad: 'Talep kategorileri ve sorumluları', sozcukler: 'ön kod talep no kim açar planlama 1. onay bütçe kalemi yedek satın almacı', ekran: 'talep-kategorileri' },
    { anahtar: 'hatirlatma', ad: 'Hatırlatmalar', sozcukler: 'uyarı bekleyen talep süre', ayarlar: ['taslak-bekliyor', 'degerlendirme-bekliyor', 'ihtiyac-yaklasiyor', 'teklif-gecerlilik'].map((a) => `satin-alma.hatirlatma-${a}`) },
    { anahtar: 'termin', ad: 'Termin ve teslim performansı', sozcukler: 'otd gecikme erken', ayarlar: ['satin-alma.erken-geliyor-gun', 'satin-alma.ihtiyac-kayma-gun', 'satin-alma.teslim-erken-sinir-gun'] },
    { anahtar: 'kg-fiyati', ad: 'Kg fiyatı', sozcukler: 'fiyat sapma eski', ayarlar: ['satin-alma.kg-fiyati-eskime-gun', 'satin-alma.kg-fiyati-sapma-esigi'] },
    { anahtar: 'basamaklar', ad: 'Onay basamakları ve onaylı tedarikçiler', sozcukler: 'onay sınırı limit tutar rol bütçe', ekran: 'satin-alma' },
  ] },
  { anahtar: 'satis', ad: 'Satış', simge: 'tag', grup: 'İş kuralları', aciklama: 'Satış birimleri, ödeme seçenekleri ve teslim performansı.', konular: [
    { anahtar: 'satis-listeleri', ad: 'Birimler ve ödeme seçenekleri', sozcukler: 'vade ölçü birimi adet', ekran: 'siparisler' },
    { anahtar: 'satis-performans', ad: 'Teslim performansı', sozcukler: 'otd erken sevk', ayarlar: ['siparisler.teslim-erken-sinir-gun'] },
  ] },
  { anahtar: 'kalite', ad: 'Kalite', simge: 'clipboard-check', grup: 'İş kuralları', aciklama: 'İlk parça ve belge kararları, ölçüm yeterliliği, muayene seviyesi ve AQL, form başlıkları.', konular: [
    { anahtar: 'kalite-karar', ad: 'Karar kuralları', sozcukler: 'ilk parça onay belge gerekçe', ayarlar: ['kalite-merkezi.ilk-parca-olcusuz', 'kalite-merkezi.belge-bekleyen-karar'] },
    { anahtar: 'kurul', ad: 'Kurul imzası sürerken', sozcukler: 'inceleme kurulu hatalı parça hurda red rework kabul şartlı imza', ayarlar: ['hurda', 'red', 'rework', 'kabul', 'sartli-kabul'].map((a) => `kalite-merkezi.kurul-${a}`) },
    { anahtar: 'yeterlilik', ad: 'Ölçüm ve proses yeterliliği', sozcukler: 'cpk ppk msa grr ndc gage', ayarlar: ['kalite-merkezi.yeterlilik-ppk-en-az', 'kalite-merkezi.yeterlilik-en-az-olcum', 'kalite-merkezi.msa-grr-yeterli', 'kalite-merkezi.msa-grr-sinir', 'kalite-merkezi.msa-ndc-en-az'] },
    { anahtar: 'kalite-aql', ad: 'Muayene seviyesi ve AQL', sozcukler: 'aql muayene seviyesi kritik majör minör numune örnekleme müşteri terim açıklama', ekran: 'kalite-aql' },
    { anahtar: 'kalite-ortak-baslik', ad: 'Ortak form başlığı', sozcukler: 'antet firma adı adres yürürlük revizyon ncr 8d vir muayene lot kabul', ekran: 'kalite-ortak-baslik' },
    { anahtar: 'form-basliklari', ad: 'Formların doküman numaraları', sozcukler: 'form başlıkları doküman no revizyon gizlilik antet pdf bant', not: 'Giriş kalite kontrol, hatalı parça, ölçüm raporu, FAI, uygunluk belgesi ve sevk formunun başlığında ve altında yazar.', panel: 'kalite-basliklari', paneldeki: KALITE_FORMLARI.flatMap(([f]) => KALITE_ALANLARI.map(([a]) => `${f}-${a}`)) },
  ] },
  { anahtar: 'finans', ad: 'Finans', simge: 'lira', grup: 'İş kuralları', aciklama: 'Hesaplar, KDV oranları, düzenli ödemeler ve amortisman.', konular: [
    { anahtar: 'finans-ayarlari', ad: 'Finans tanımları', sozcukler: 'kdv kur döviz banka kasa hesap amortisman bütçe', ekran: 'finans' },
  ] },
  { anahtar: 'logo', ad: 'Logo (muhasebe)', simge: 'upload', grup: 'Sistem', aciklama: 'Muhasebe programıyla neyin gidip geldiği.', konular: [
    { anahtar: 'logo-genel', ad: 'Bağlantı ve KDV', sozcukler: 'muhasebe tiger vergi', ayarlar: ['logo.baglanti', 'logo.kdv-orani', 'logo.hizmet-kdv-orani', 'logo.satin-alma-siparis-durumu'] },
    { anahtar: 'logo-gonderim', ad: 'Logo’ya gidenler', sozcukler: 'gönderim yazma muhasebe aktarım', ayarlar: ['logo.malzeme-gonderimi', 'logo.proje-gonderimi', 'logo.satis-teklifi-gonderimi', 'logo.satis-gonderimi', 'logo.teklifsiz-satis-siparisi-gonderimi', 'logo.satin-alma-talebi-gonderimi', 'logo.satin-alma-gonderimi', 'logo.hizmet-alinan-gonderimi', 'logo.hizmet-verilen-gonderimi'], ileri: ['logo.malzeme-guncelleme-gonderimi', 'logo.malzeme-pasif-gonderimi', 'logo.satis-degisiklik-gonderimi', 'logo.satis-siparisi-iptal-gonderimi', 'logo.satis-teklifi-durum-gonderimi', 'logo.teklif-kapatma-gonderimi', 'logo.siparis-bekletme-gonderimi', 'logo.siparis-onay-gonderimi', 'logo.talep-guncelleme-gonderimi', 'logo.talep-iptali-gonderimi'] },
    { anahtar: 'logo-okuma', ad: 'Logo’dan okunanlar', sozcukler: 'okuma sıklık muhasebe aktarım kopya', ayarlar: ['logo.mal-kabul-okumasi', 'logo.irsaliye-okumasi', 'logo.fatura-okumasi', 'logo.fatura-listesi-okumasi', 'logo.cari-hareket-okumasi', 'logo.liste-okumasi', 'logo.son-alis-okumasi', 'logo.sozluk-okumasi', 'logo.malzeme-okumasi', 'logo.stok-okumasi', 'logo.satis-siparisi-okumasi', 'logo.satin-alma-siparisi-okumasi', 'logo.talep-okumasi'], ileri: ['logo.kullanim-okumasi', 'logo.malzeme-anlik-okumasi', 'logo.malzeme-hareketleri-okumasi', 'logo.son-alis-fiyatlari-okumasi', 'logo.belge-icerigi-okumasi', 'logo.malzeme-aramasi', 'logo.cari-aramasi', 'logo.belge-aramasi', 'logo.malzeme-kodu-sikligi'] },
    { anahtar: 'logo-otomatik', ad: 'Otomatik alma', sozcukler: 'içe aktar sipariş talep teklif', ayarlar: ['logo.satis-teklifi-otomatik-alma', 'logo.satis-siparisi-otomatik-alma', 'logo.satin-alma-talebi-otomatik-alma', 'logo.satin-alma-siparisi-otomatik-alma'] },
    { anahtar: 'logo-fis', ad: 'Malzeme fişleri ve irsaliyeler', sozcukler: 'sarf fire ambar sayım üretimden giriş sevk', ana: 'logo.malzeme-fisi-gonderimi', ayarlar: ['logo.malzeme-fisi-sarf', 'logo.malzeme-fisi-uretim-girisi', 'logo.malzeme-fisi-fire', 'logo.malzeme-fisi-sayim-fazlasi', 'logo.malzeme-fisi-sayim-eksigi', 'logo.malzeme-fisi-ambar', 'logo.satin-alma-irsaliyesi', 'logo.sevk-irsaliyesi'] },
    { anahtar: 'logo-ambar', ad: 'Logo ambarları', sozcukler: 'depo eşleme', ekran: 'logo' },
  ] },
  { anahtar: 'smartes', ad: 'SmartES', simge: 'bolt', grup: 'Sistem', aciklama: 'Makinelerden gelen üretim, duruş ve alarm bilgisi.', konular: [
    { anahtar: 'smartes-genel', ad: 'Bağlantı ve gönderim', sozcukler: 'mes makine iş emri', ayarlar: ['smartes.baglanti', 'smartes.gonderim-kipi', 'smartes.is-emri-senkronu', 'smartes.sure-gonderimi', 'smartes.tanim-gonderimi', 'smartes.proje-gonderimi', 'smartes.yeni-emir-sahibi', 'smartes.devralinan-guncelleme', 'smartes.bekletme-yansitma'] },
    { anahtar: 'smartes-okuma', ad: 'Okuma ve sayım', sozcukler: 'sıklık duruş alarm oee', ayarlar: ['smartes.makine-okumasi', 'smartes.kalite-ambar-okumasi', 'smartes.sayim-aktarimi', 'smartes.sayim-yazimi', 'smartes.eslenmemis-kisi'], ileri: ['smartes.is-emri-durumu-sikligi', 'smartes.durus-sikligi', 'smartes.alarm-sikligi', 'smartes.ilerleme-sikligi', 'smartes.hesap-sikligi', 'smartes.liste-sikligi'] },
    { anahtar: 'smartes-durum', ad: 'Durum ve kod eşlemeleri', sozcukler: 'eşleme alarm duruş listesi', ekran: 'smartes' },
  ] },
  { anahtar: 'baglanti', ad: 'Cihazlar ve e-posta', simge: 'cpu', grup: 'Sistem', aciklama: 'Bağlantıların durumu, tezgâh okuması, kart okuyucu, etiket yazıcısı ve e-posta.', konular: [
    { anahtar: 'hazirlik', ad: 'Bağlantıların durumu', sozcukler: 'hazırlık deneme akış çalışıyor mu', panel: 'hazirlik', islem: ['saglik.ayrinti-oku'] },
    { anahtar: 'tezgah', ad: 'Tezgâh okuması', sozcukler: 'cnc makine mtconnect heidenhain sayaç program', ayarlar: ['tezgah-baglantisi.okuma', 'tezgah-baglantisi.lsv2-okuma', 'tezgah-baglantisi.lsv2-makineleri', 'tezgah-baglantisi.sayim-yazimi', 'tezgah-baglantisi.sayilmayan-programlar'], ileri: ['tezgah-baglantisi.okuma-araligi', 'tezgah-baglantisi.satir-siniri', 'tezgah-baglantisi.lsv2-plc-sayaci', 'tezgah-baglantisi.lsv2-seyrek-okuma', 'tezgah-baglantisi.lsv2-seyrek-aralik-dk'] },
    { anahtar: 'kart-okuyucu', ad: 'Kart okuyucu', sozcukler: 'pdks turnike giriş çıkış personel kartı', ayarlar: ['nizamiye.pdks-cihaz-girisi'], ekran: 'kart-okuyucu' },
    { anahtar: 'etiket-yazici', ad: 'Etiket yazıcısı', sozcukler: 'barkod zebra usb baskı', ayarlar: ['etiket-merkezi.dogrudan-baski', 'etiket-merkezi.usb-baski'] },
    { anahtar: 'eposta', ad: 'E-posta', sozcukler: 'mail smtp posta sunucusu sessiz saat özet gönderen hesap parola şifre', ayarlar: ['bildirim.eposta', 'bildirim.eposta-kipi', 'bildirim.eposta-dis-ayrinti', 'bildirim.belge-epostasi', 'bildirim.eposta-gonderen-adi', 'bildirim.eposta-sessiz-baslangic', 'bildirim.eposta-sessiz-bitis', 'bildirim.eposta-ozet-saati'], ileri: ['bildirim.eposta-gunluk-en-cok', 'bildirim.eposta-uygulama-adresi'], panel: 'posta-hesaplari', islem: ['bildirim.eposta-yonet'], baglanti: { yol: '/bildirim-merkezi/yonetim?sekme=eposta', ad: 'Şablonlar, sunucu durumu ve gönderim defteri: Bildirim Merkezi › E-posta', islem: 'bildirim.eposta-yonet' } },
  ] },
  { anahtar: 'yetki', ad: 'Yetki ve güvenlik', simge: 'lock', grup: 'Sistem', aciklama: 'Kim neyi görür ve değiştirir, ortak cihazlar, otomatik engeller.', konular: [
    { anahtar: 'roller', ad: 'Rol yetkileri', sozcukler: 'izin rol matris kim yapabilir', baglanti: { yol: '/personel/sistem-yetkileri', ad: 'Aynı yetkileri kişiden başlayarak: Personel › Sistem yetkileri', islem: 'kisiler.rol-yonet' }, panel: 'rol-yetkileri', islem: ['kisiler.rol-yonet'] },
    { anahtar: 'kisiler', ad: 'Kişiye özel yetkiler', sozcukler: 'izin kişi sayfa ek yetki kaldır', panel: 'kisi-yetkileri', islem: ['kisiler.rol-yonet'] },
    { anahtar: 'cihazlar', ad: 'Ortak cihazlar', sozcukler: 'tablet terminal istasyon telefon', panel: 'cihazlar', islem: ['oturum.ortak-cihaz'] },
    { anahtar: 'engeller', ad: 'Otomatik engeller', sozcukler: 'güvenlik saldırı kilit oturum alarm vpn', not: 'Yalnız kaydet: engel uygulanmaz, olay Güvenlik Merkezi’nde görünür. Engelle: aşağıdaki sınır aşılınca uygulanır.', ayarlar: ['guvenlik.engel-adres-taramasi', 'guvenlik.engel-cok-ad', 'guvenlik.engel-istek-siniri', 'guvenlik.engel-yetki-reddi', 'guvenlik.engel-toplu-islem', 'guvenlik.cok-oturum-esigi', 'guvenlik.vpn-adres-araligi'], islem: ['guvenlik.yonet'], yalnizIslemle: true },
    { anahtar: 'mesai', ad: 'Mesai dışı kullanım', sozcukler: 'gece çalışma saati muaf rol engel', panel: 'mesai', islem: ['guvenlik.oku'], yalnizIslemle: true, paneldeki: ['guvenlik.engel-mesai-disi', 'guvenlik.mesai-penceresi', 'guvenlik.mesai-muaf-roller'] },
  ] },
  { anahtar: 'bakim', ad: 'Bakım', simge: 'wrench', grup: 'Sistem', aciklama: 'Güncelleme, yedek ve veri temizliği.', konular: [
    { anahtar: 'guncelleme', ad: 'Güncelleme', sozcukler: 'sürüm paket yükle yeni versiyon', panel: 'guncelleme', islem: ['ayarlar.guncelleme-yukle'] },
    { anahtar: 'yedekler', ad: 'Yedekler', sozcukler: 'yedekleme backup geri yükle indir', panel: 'yedekler', islem: ['ayarlar.yedek-indir'] },
    { anahtar: 'temizlik', ad: 'Veri temizleme', sozcukler: 'sil deneme kaydı sıfırla', panel: 'temizlik', islem: ['ayarlar.veri-temizle'] },
    { anahtar: 'eski-kayitlar', ad: 'Eski kayıtlar', sozcukler: 'geçmiş aktarım', panel: 'eski-kayitlar', islem: ['ayarlar.veri-temizle'] },
    { anahtar: 'surum', ad: 'Sürüm', sozcukler: 'versiyon hangi sürüm', panel: 'surum' },
  ] },
];

export const YERSIZ_KONU = 'yeri-verilmemis';

// Okuma ile sıklığı tek satırda durur: anahtar satırın kendisi, sıklık yanındaki kutu.
export const YANINDA: Readonly<Record<string, string>> = {
  'logo.mal-kabul-okumasi': 'logo.mal-kabul-sikligi', 'logo.irsaliye-okumasi': 'logo.irsaliye-sikligi', 'logo.fatura-okumasi': 'logo.fatura-sikligi',
  'logo.fatura-listesi-okumasi': 'logo.fatura-listesi-sikligi', 'logo.cari-hareket-okumasi': 'logo.cari-hareket-sikligi', 'logo.liste-okumasi': 'logo.liste-sikligi',
  'logo.son-alis-okumasi': 'logo.son-alis-sikligi', 'logo.sozluk-okumasi': 'logo.sozluk-sikligi', 'smartes.makine-okumasi': 'smartes.makine-sikligi',
  'smartes.kalite-ambar-okumasi': 'smartes.kalite-ambar-sikligi',
};

type AyarKimligi = Pick<Ayar, 'anahtar' | 'tur'>;
const kapsar = (kalip: string, { anahtar, tur }: AyarKimligi): boolean =>
  (kalip === '#numara' ? tur === 'numara' : kalip.endsWith('*') ? anahtar.startsWith(kalip.slice(0, -1)) : kalip === anahtar);

export const paneldeMi = (konu: Konu, ayar: AyarKimligi): boolean => (konu.paneldeki ?? []).some((k) => kapsar(k, ayar));

// Satır olarak yazılan anahtarlar, yanındaki kutuyla birlikte.
const satirlari = (konu: Konu): readonly string[] =>
  [...(konu.ana === undefined ? [] : [konu.ana]), ...(konu.ayarlar ?? []), ...(konu.ileri ?? [])].flatMap((a) => { const yan = YANINDA[a]; return yan === undefined ? [a] : [a, yan]; });

export interface Yer { bolum: Bolum; konu: Konu }

// Bir ayarın bütün yerleri; doğru yerleşimde her ayar için tam bir yer döner.
export const yerleri = (ayar: AyarKimligi, bolumler: readonly Bolum[] = BOLUMLER): Yer[] =>
  bolumler.flatMap((bolum) => bolum.konular.filter((k) => satirlari(k).includes(ayar.anahtar) || paneldeMi(k, ayar)).map((konu) => ({ bolum, konu })));

export interface Yerlesim { bolumler: readonly Bolum[]; yer: ReadonlyMap<string, Yer>; konununAyarlari: ReadonlyMap<string, readonly string[]> }

// Sunucunun verdiği listeyle yerleşimi birleştirir: yeri olmayan ayar ve modül ekranı Bakım'ın sonuna eklenir.
export function yerlestir(ayarlar: readonly AyarKimligi[], ekranlar: readonly ModulEkrani[]): Yerlesim {
  const yersiz = ayarlar.filter((a) => yerleri(a).length === 0).map((a) => a.anahtar);
  const bilinen = new Set(BOLUMLER.flatMap((b) => b.konular.map((k) => k.ekran)));
  const ek: Konu[] = [
    ...ekranlar.filter((e) => !bilinen.has(e.anahtar)).map((e): Konu => ({ anahtar: `ekran-${e.anahtar}`, ad: e.baslik, ekran: e.anahtar })),
    ...(yersiz.length === 0 ? [] : [{ anahtar: YERSIZ_KONU, ad: 'Yeri verilmemiş ayarlar', ayarlar: yersiz }]),
  ];
  const bolumler = ek.length === 0 ? BOLUMLER : BOLUMLER.map((b) => (b.anahtar === 'bakim' ? { ...b, konular: [...b.konular, ...ek] } : b));
  const yer = new Map<string, Yer>();
  const konununAyarlari = new Map<string, string[]>();
  for (const a of ayarlar) {
    const y = yerleri(a, bolumler)[0];
    if (y === undefined) continue;
    yer.set(a.anahtar, y);
    const l = konununAyarlari.get(y.konu.anahtar);
    if (l) l.push(a.anahtar); else konununAyarlari.set(y.konu.anahtar, [a.anahtar]);
  }
  return { bolumler, yer, konununAyarlari };
}

const biri = (gereken: readonly Islem[], islemler: readonly string[]): boolean => gereken.some((i) => islemler.includes(i));

// Konunun kendi ekranını görme koşulu, ekranın eski yerindekiyle aynıdır.
export function panelGorunur(konu: Konu, islemler: readonly string[], ekranlar: readonly ModulEkrani[]): boolean {
  if (konu.ekran !== undefined) return ekranlar.some((e) => e.anahtar === konu.ekran && maddeGorunurMu({ islem: e.islem, veya: e.veya }, islemler)
    && (e.ayrica === undefined || islemler.includes(e.ayrica)));
  return konu.panel !== undefined && biri(konu.islem ?? ['ayarlar.yaz'], islemler);
}
// Ayar satırları `ayarlar.yaz` ister (listeyi okuyan uç da); modülün ekranını göremeyen ayar yazarı o ayarları satır olarak görür.
export const ayarlariGorur = (konu: Konu, islemler: readonly string[]): boolean =>
  islemler.includes('ayarlar.yaz') && (konu.yalnizIslemle !== true || biri(konu.islem ?? [], islemler));
export const ayariVar = (konu: Konu): boolean => satirlari(konu).length > 0 || (konu.paneldeki?.length ?? 0) > 0;
export const konuGorunur = (konu: Konu, islemler: readonly string[], ekranlar: readonly ModulEkrani[]): boolean =>
  panelGorunur(konu, islemler, ekranlar) || (ayariVar(konu) && ayarlariGorur(konu, islemler));

export const gorunenBolumler = (bolumler: readonly Bolum[], islemler: readonly string[], ekranlar: readonly ModulEkrani[]): Bolum[] =>
  bolumler.map((b) => ({ ...b, konular: b.konular.filter((k) => konuGorunur(k, islemler, ekranlar)) })).filter((b) => b.konular.length > 0);

// --- Adres ---------------------------------------------------------------------------------------------------------------

// Eski sekme adları: bağlantı, bildirim ve yer imlerinde yaşar.
export const ESKI_SEKMELER = {
  genel: ['firma', 'firma-bilgileri'], gorunum: ['firma', 'gorunum'], sayfalar: ['firma', 'sayfalar'], onay: ['onay'], firma: ['belge', 'firma-kodlari'],
  numara: ['belge', 'numaralar'], formlar: ['belge'], baglanti: ['baglanti'], eposta: ['baglanti', 'eposta'], moduller: ['uretim'], guncelleme: ['bakim', 'guncelleme'],
  yedek: ['bakim', 'yedekler'], temizlik: ['bakim', 'temizlik'], 'eski-kayitlar': ['bakim', 'eski-kayitlar'], cihazlar: ['yetki', 'cihazlar'],
} as const satisfies Readonly<Record<string, readonly [string, string?]>>;

export interface Secim { bolum: string | null; konu: string | null; ayar: string | null }

// Modül ekranının yeri tanımdan bulunur: yeni ekran için ayrıca adres yazılmaz.
export function ekranYeri(anahtar: string, bolumler: readonly Bolum[] = BOLUMLER): readonly [string, string] | null {
  for (const b of bolumler) for (const k of b.konular) if (k.ekran === anahtar) return [b.anahtar, k.anahtar];
  return null;
}

// Adresteki yer: `?ayar=`, `?bolum=&konu=`, yoksa eski `?sekme=&modul=`. Bölümü bilinen adreste `sekme` o konunun ekranınındır (Finans).
export function adrestekiSecim(sorgu: URLSearchParams, { yer, bolumler }: Pick<Yerlesim, 'yer' | 'bolumler'>): Secim & { eski: boolean } {
  const ayar = sorgu.get('ayar');
  const y = ayar === null ? undefined : yer.get(ayar);
  if (ayar !== null) return { bolum: y?.bolum.anahtar ?? null, konu: y?.konu.anahtar ?? null, ayar, eski: false };
  const bolum = sorgu.get('bolum');
  if (bolum !== null) return { bolum, konu: sorgu.get('konu'), ayar: null, eski: false };
  const sekme = sorgu.get('sekme');
  const hedef = sekme === null ? undefined : (sekme === 'moduller' ? ekranYeri(sorgu.get('modul') ?? '', bolumler) : null)
    ?? (Object.hasOwn(ESKI_SEKMELER, sekme) ? ESKI_SEKMELER[sekme as keyof typeof ESKI_SEKMELER] : undefined);
  return { bolum: hedef?.[0] ?? null, konu: hedef?.[1] ?? null, ayar: null, eski: sekme !== null };
}

export function secimSorgusu({ bolum, konu, ayar }: { bolum: string | null; konu?: string | null; ayar?: string | null }): Record<string, string> {
  if (ayar !== undefined && ayar !== null) return { ayar };
  if (bolum === null) return {};
  return konu === undefined || konu === null ? { bolum } : { bolum, konu };
}
