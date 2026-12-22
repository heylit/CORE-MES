import type { ImzaRolu, IMZA_IS_TURLERI, IMZA_OLCULERI, IMZA_VEKILLERI } from './imza-yetkisi-sabitleri.ts';
import type { ImzaHucresi } from './sozlesme/imza-yetkileri.ts';

// İlk taslağın şablonu (4674): işin adı, bölümü ve hangi görevin ne yaptığı.
// Limit, çift imza eşiği, belge ve karar no'su burada durmaz; düzenleyen kişi ekranda yazar. Limitsiz kalan iş yayımlanamaz.
type SablonHucresi = Omit<ImzaHucresi, 'rol'>;
export interface SablonIsi {
  ad: string;
  aciklama?: string;
  gorus?: string;
  aramaSozcukleri?: string;
  olcu?: (typeof IMZA_OLCULERI)[number];
  tur?: (typeof IMZA_IS_TURLERI)[number];
  // Çift imza eşiği olan iş: eşiği yazılmadan yayımlanırsa düzenleyen uyarılır.
  ciftImzali?: true;
  hucreler: Partial<Record<ImzaRolu, SablonHucresi>>;
}

type Vekil = (typeof IMZA_VEKILLERI)[number];
const hucre = (ek: Partial<SablonHucresi> & Pick<SablonHucresi, 'eylem'>): SablonHucresi => ({
  ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const HAZIRLAR = hucre({ eylem: 'hazirlar' });
const GORUS = hucre({ eylem: 'gorus' });
const onaylar = (vekil: Vekil | null, metin: string | null = null, altMetin: string | null = null) => hucre({ eylem: 'onaylar', vekil, metin, altMetin });
const birinciImza = (vekil: Vekil) => hucre({ eylem: 'birinci-imza', vekil });
const metin = (yazi: string, altMetin: string | null, birlikte = false) => hucre({ eylem: 'metin', metin: yazi, altMetin, birlikte });

export const IMZA_SABLONU: readonly { bolum: string; isler: readonly SablonIsi[] }[] = [
  { bolum: 'Yasal imza', isler: [
    { ad: 'İmza sirküleri', aciklama: 'Vekil yerine noter vekâletnamesi gerekir', aramaSozcukleri: 'sirkü noter temsil', tur: 'metin', hucreler: { 'finans-muduru': metin('B grubu', 'A grubuyla birlikte', true), 'genel-mudur-yardimcisi': metin('A grubu', 'Tek başına'), 'genel-mudur': metin('A grubu', 'Tek başına'), 'yonetim-kurulu': metin('Yetkiyi verir', null) } },
    { ad: 'Banka ödeme talimatı', aciklama: 'Her zaman çift imza', aramaSozcukleri: 'havale eft transfer', olcu: 'tl', tur: 'cift-sabit', hucreler: { 'birim-muduru': HAZIRLAR, 'finans-muduru': birinciImza('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
  ] },
  { bolum: 'Satın alma', isler: [
    { ad: 'Satın alma talebi', aramaSozcukleri: 'alım istek', olcu: 'tl', hucreler: { 'birim-sefi': onaylar('diger-sef'), 'birim-muduru': onaylar('birim-sefi'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Satın alma siparişi', aciklama: 'Logo: mal alım (1)', aramaSozcukleri: 'tedarikçi alım mal', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-sefi': onaylar('diger-sef'), 'birim-muduru': onaylar('birim-sefi'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Fatura ile sipariş fiyat farkı', aramaSozcukleri: 'fark tutarsız', olcu: 'yuzde', hucreler: { 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
    { ad: 'Yeni tedarikçi onayı', gorus: 'Kalite', aramaSozcukleri: 'firma kayıt', hucreler: { 'birim-muduru': HAZIRLAR, 'finans-muduru': GORUS, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
  ] },
  { bolum: 'Finans ve yatırım', isler: [
    { ad: 'Ödeme onayı', aramaSozcukleri: 'fatura öde', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Avans ve masraf', aramaSozcukleri: 'harcırah seyahat fiş', olcu: 'tl', hucreler: { 'birim-sefi': onaylar('diger-sef'), 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Alacak silme', gorus: 'Hukuk', aramaSozcukleri: 'şüpheli tahsil', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-muduru': HAZIRLAR, 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Demirbaş ve yatırım', aramaSozcukleri: 'makine tezgah alımı', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
  ] },
  { bolum: 'Satış', isler: [
    { ad: 'Satış siparişi ve sözleşmesi', aciklama: 'Logo: toptan satış (8)', gorus: 'Hukuk (sözleşmede)', aramaSozcukleri: 'müşteri teklif', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-sefi': onaylar('diger-sef'), 'birim-muduru': onaylar('birim-sefi'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Konsinye çıkış', aciklama: 'Logo: konsinye çıkış (9)', aramaSozcukleri: 'emanet', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-muduru': onaylar('birim-sefi'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Müşteri kredi limiti', aramaSozcukleri: 'risk vade', olcu: 'tl', ciftImzali: true, hucreler: { 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Satış iskontosu', aramaSozcukleri: 'indirim', olcu: 'yuzde', hucreler: { 'birim-sefi': onaylar('diger-sef'), 'birim-muduru': onaylar('birim-sefi'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Fiyat listesi yayımlama', aramaSozcukleri: 'zam', hucreler: { 'birim-muduru': HAZIRLAR, 'finans-muduru': GORUS, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
    { ad: 'Yeni müşteri açılışı', aramaSozcukleri: 'firma cari kayıt', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur'), 'finans-muduru': GORUS } },
  ] },
  { bolum: 'Lojistik ve depo', isler: [
    { ad: 'Sevkiyat çıkışı', aciklama: 'İrsaliye', gorus: 'Kalite', aramaSozcukleri: 'sevk yükleme', hucreler: { 'birim-sefi': onaylar('diger-sef') } },
    { ad: 'Depolar arası transfer', aramaSozcukleri: 'stok taşıma', hucreler: { 'birim-sefi': onaylar('diger-sef') } },
  ] },
  { bolum: 'Ar-Ge ve tasarım', isler: [
    { ad: 'Tasarım değişikliği', aciklama: 'Müşteri onaylı üründe', gorus: 'Kalite, Üretim', aramaSozcukleri: 'revizyon ecn resim', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
    { ad: 'Numune, prototip gönderimi', gorus: 'Kalite', aramaSozcukleri: 'örnek', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
  ] },
  { bolum: 'İnsan kaynakları', isler: [
    { ad: 'Kadrolu pozisyona işe alım', gorus: 'İK', aramaSozcukleri: 'personel', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
    { ad: 'Yeni kadro açılması', gorus: 'İK', aramaSozcukleri: 'personel pozisyon', hucreler: { 'birim-muduru': HAZIRLAR, 'finans-muduru': GORUS, 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
    { ad: 'Yıllık izin', aramaSozcukleri: 'tatil', tur: 'kisiye-gore', hucreler: { 'birim-sefi': onaylar('diger-sef', 'Ekibini onaylar', 'Ekip çalışanı'), 'birim-muduru': onaylar('diger-mudur', 'Şefleri onaylar', 'Birim Şefi') } },
    { ad: 'Fazla mesai', gorus: 'İK', aramaSozcukleri: 'vardiya', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
    { ad: 'Ücret artışı ve terfi', gorus: 'İK', aramaSozcukleri: 'maaş zam', hucreler: { 'birim-muduru': HAZIRLAR, 'finans-muduru': GORUS, 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
    { ad: 'Disiplin ve işten çıkarma', gorus: 'İK, Hukuk', aramaSozcukleri: 'fesih ihtar', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': GORUS, 'genel-mudur': onaylar('yok') } },
    { ad: 'Yıllık eğitim planı', gorus: 'İK', aramaSozcukleri: 'kurs', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
  ] },
  { bolum: 'Üretim ve bakım', isler: [
    { ad: 'Haftalık üretim planı', gorus: 'Satış', aramaSozcukleri: 'planlama', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
    { ad: 'Üretim emri açma ve kapatma', aramaSozcukleri: 'iş emri', hucreler: { 'birim-sefi': onaylar('diger-sef') } },
    { ad: 'Reçete veya rota değişikliği', gorus: 'Kalite, Ar-Ge', aramaSozcukleri: 'operasyon ürün ağacı bom', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
    { ad: 'Vardiya düzeni değişikliği', gorus: 'İK', aramaSozcukleri: 'mesai', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
    { ad: 'Sayım farkı ve fire', aramaSozcukleri: 'stok envanter', olcu: 'tl', hucreler: { 'birim-sefi': onaylar('diger-sef'), 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Hurda ve imha', gorus: 'Kalite', aramaSozcukleri: 'talaş', olcu: 'tl', hucreler: { 'birim-muduru': onaylar('birim-sefi'), 'finans-muduru': onaylar('muhasebe-muduru'), 'genel-mudur-yardimcisi': onaylar('genel-mudur'), 'genel-mudur': onaylar('genel-mudur-yardimcisi'), 'yonetim-kurulu': onaylar(null) } },
    { ad: 'Planlı bakım, makine durdurma', gorus: 'Üretim', aramaSozcukleri: 'arıza duruş', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
  ] },
  { bolum: 'Kalite', isler: [
    { ad: 'Ürün serbest bırakma', aciklama: 'Sevk onayı', aramaSozcukleri: 'sevk muayene', hucreler: { 'birim-sefi': onaylar('diger-sef') } },
    { ad: 'Uygunsuz ürün kararı', gorus: 'Üretim', aramaSozcukleri: 'ncr hatalı red', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
    { ad: 'Şartlı kabul, sapma izni', gorus: 'Satış', aramaSozcukleri: 'ncr tolerans', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
    { ad: 'Müşteri şikâyeti kapatma (8D)', gorus: 'Satış', aramaSozcukleri: 'döf düzeltici', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
    { ad: 'Prosedür ve talimat yayımlama', gorus: 'Kullanan birim', aramaSozcukleri: 'doküman sop', hucreler: { 'birim-sefi': HAZIRLAR, 'birim-muduru': onaylar('diger-mudur') } },
  ] },
  { bolum: 'BT, İSG ve kurumsal', isler: [
    { ad: 'Logo ve MES kullanıcı yetkisi', gorus: 'Talep eden birim', aramaSozcukleri: 'şifre rol erişim', hucreler: { 'birim-muduru': onaylar('birim-sefi') } },
    { ad: 'Sistem, yazılım değişikliği', gorus: 'Kullanıcı birimler', aramaSozcukleri: 'güncelleme', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur-yardimcisi': onaylar('genel-mudur') } },
    { ad: 'İş izni', aciklama: 'Sıcak iş, yüksekte çalışma', gorus: 'İSG uzmanı', aramaSozcukleri: 'kaynak güvenlik', hucreler: { 'birim-sefi': onaylar('diger-sef') } },
    { ad: 'Risk değerlendirmesi', gorus: 'İSG, hekim', aramaSozcukleri: 'güvenlik', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
    { ad: 'Gizlilik sözleşmesi (NDA)', gorus: 'Hukuk', aramaSozcukleri: 'gizli', hucreler: { 'birim-muduru': onaylar('diger-mudur') } },
    { ad: 'Resmi kurum yazışması', gorus: 'Hukuk', aramaSozcukleri: 'dilekçe', hucreler: { 'birim-muduru': HAZIRLAR, 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
    { ad: 'Basın, kamuya açıklama', aramaSozcukleri: 'medya duyuru', hucreler: { 'genel-mudur': onaylar('genel-mudur-yardimcisi') } },
  ] },
];
