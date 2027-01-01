import { BILDIRIM_TURLERI, KADEME_TURLERI, type BildirimTuruTanimi } from '#paylasilan/sozlesme/bildirim.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import { ONAY_ISLEMLERI, type KendiGonderdi } from '#paylasilan/sozlesme/bildirim-onaylar.ts';

// 4455 varsayım 7: Onaylar sayfasına giren görev türleri kuraldan türer: sınıf görev ve alıcı işlemi onay işlemlerinden biri.
// Görev olup onay olmayan türler adıyla dışarıdadır; yeni görev türü iki listeden birine girmeden eklenirse test kırılır.
export const ONAY_DISI_GOREV_TURLERI: readonly string[] = [
  // Operatörün anlık izin çağrısı; kararı Adım Durumu'nda.
  'uretim-emirleri.kartsiz-izin-istendi',
  // Kurul imzası (4952): birim başına, talebin kendi ekranında verilir.
  'degisiklik-yonetimi.kurul-kalite', 'degisiklik-yonetimi.kurul-planlama', 'degisiklik-yonetimi.kurul-uretim', 'degisiklik-yonetimi.kurul-tasarim',
  // ECN bölüm teyidi; onay işlemi değil, kendi ekranında.
  'degisiklik-yonetimi.ecn-uretim', 'degisiklik-yonetimi.ecn-kalite', 'degisiklik-yonetimi.ecn-takimhane',
  'degisiklik-yonetimi.ecn-satin-alma', 'degisiklik-yonetimi.ecn-depo',
  // Proje hazırlık gecikmesi: iş görevi, onay değil (alıcısında görev kontrolü olsa da).
  'projeler.hazirlik-gecikti', 'projeler.hazirlik-yoneticiye', 'projeler.hazirlik-devret',
  'toplantilar.aksiyon', 'stok.teslim-yolda',
  // 4507 (6.1): yeni talep satın almaya iş görevidir, onay değil; talep işleme alınınca kapanır.
  'satin-alma.talep-acildi',
  // 4509: sipariş değerlendirmesi satın almanın iş görevidir, onay değil; değerlendirilince kapanır.
  'satin-alma.siparis-degerlendirme-bekliyor',
  // 4686: onaylanan talebin siparişini vermek satın almanın iş görevidir, onay değil.
  'satin-alma.siparis-bekliyor',
  // 4898: emri iptal edilen talebi kapatmak ya da sürdürmek satın almanın iş görevidir, onay değil.
  'satin-alma.emir-iptal',
  // 4966: bekleyen 3B modeli yayınlamak kendi sayfasında verilen iş görevidir, onay değil; model yayınlanınca kapanır.
  'belge-merkezi.model-yayin-bekliyor',
  // 4761: yazılamayan sayımın nedenini gidermek iş görevidir, onay değil; sayım yazılınca kapanır.
  'smartes.sayim-yazilamadi',
  // 4985: bitmiş işten artan parça isteği bir kayda onay beklemez; Planlama parçayı Sahipsiz statülü listesinden verir ya da vermez.
  'stok.artan-onayi-istendi',
  // 4881: denetim bulgusunun düzeltmesi sorumlunun işidir, onay değil; DÖF kapanınca kapanır.
  'kalite-merkezi.dof-verildi',
  // 5415: sevkiyat alanını haritada çizmek iş görevidir, onay değil; alan çizilince kapanır.
  'stok.sevkiyat-alani-cizili-degil',
  // 5453: planlama öneriyi adımını doldurarak açar; satırı Üretim Emirleri'nin Bekleyen işler listesindedir.
  'uretim-emirleri.rework-onay-bekliyor',
  // 5818: dönen parçanın yenisi gönderilecek mi kararı satışın iş görevidir, onay değil; bütün iadelerin kararı verilince kapanır.
  'siparisler.iade-karari-bekliyor',
];

// Alıcısı onay işlemi taşımayan, kayda bağlı kişiye giden onay türleri (4445 form kaydı onayı).
// Değeri olan türde alıcı ayrıca o işlemi bugün taşımalıdır (vekâleti biten görmez).
const EK_ONAY_TURLERI: Readonly<Record<string, Islem | null>> = {
  'formlar.kayit-onay-bekliyor': null, 'belge-merkezi.yonetim-onay-bekliyor': 'belge-merkezi.yonetim-yayimla',
  // 4877: birimi olan imzacı altı ayrı işlemden birini taşır; kimin imzalayabileceğini kurul söyler. Onay işlemi sayılmaz: vekile geçmez.
  'kalite-merkezi.kurul-imza-bekliyor': null, 'kalite-merkezi.kurul-ret-kabulu-bekliyor': null,
  'kalite-merkezi.dof-kapanis-bekliyor': 'kalite-merkezi.denetim-dofu-kapat',
};

const onayIslemleri = (t: BildirimTuruTanimi): string[] => t.alanIslemler.filter((i) => (ONAY_ISLEMLERI as readonly string[]).includes(i));

function onayTuruMu(tur: string, t: BildirimTuruTanimi): boolean {
  if (t.sinif !== 'gorev') return false;
  if (Object.hasOwn(EK_ONAY_TURLERI, tur)) return true;
  // Kademe gecikmesi aynı kaydın hatırlatmasıdır; kayıt zaten bekleyende.
  if (ONAY_DISI_GOREV_TURLERI.includes(tur) || (KADEME_TURLERI as readonly string[]).includes(tur)) return false;
  return onayIslemleri(t).length > 0;
}

const TANIMLAR = BILDIRIM_TURLERI as Readonly<Record<string, BildirimTuruTanimi>>;

export const ONAY_TURLERI: readonly string[] = Object.keys(TANIMLAR).filter((tur) => onayTuruMu(tur, TANIMLAR[tur] as BildirimTuruTanimi));

// Bekleyende yalnız kişinin bugün kararını verebildiği görev görünür (vekaleti biten, rolü değişen görmez). Ek türler kayda bağlı
// kişiye gider; işlemi yazılı değilse görünür.
export function bugunGorurMu(tur: string, islemler: readonly string[]): boolean {
  const t = TANIMLAR[tur];
  if (t === undefined) return false;
  const ek = EK_ONAY_TURLERI[tur] ?? null;
  const gereken = ek === null ? onayIslemleri(t) : [ek];
  return gereken.length === 0 || gereken.some((i) => islemler.includes(i));
}

export const turunModulu = (tur: string): string => tur.slice(0, tur.indexOf('.'));

// 4663 D1: onay görevinde gönderen (olayın `haric` kişisi) türü alacak biriyse kendi satırını alır; satır haber değildir.
export const kendiSatiriAlirMi = (tur: string, gonderen: number | null | undefined, haricsizAlicilar: readonly number[]): gonderen is number =>
  gonderen !== null && gonderen !== undefined && ONAY_TURLERI.includes(tur) && haricsizAlicilar.includes(gonderen);

// 4663 D3: gönderen kendi kaydına kararı verebilir mi. Yasak modülün kendi kuralındadır (sunucu reddeder); burası yalnız satırın yazısı ve
// bekleyen sayısı içindir. 'yasak': modül gönderenin kararını hiç kabul etmez; ayar anahtarı: dört göz ayarı açıkken yasak.
type KendiOnayi = 'serbest' | 'yasak' | AyarAnahtari;
export const KENDI_ONAYI: Readonly<Record<string, KendiOnayi>> = {
  'satin-alma.planlama-onayi-bekliyor': 'satin-alma.dort-goz',
  'satin-alma.talep-onay-bekliyor': 'satin-alma.dort-goz',
  'malzemeler.kart-onay-bekliyor': 'malzemeler.dort-goz',
  'malzemeler.degisiklik-talebi-bekliyor': 'malzemeler.dort-goz',
  'siparisler.onay-bekliyor': 'serbest',
  'kalite-merkezi.dof-kapanis-bekliyor': 'serbest',
  'siparisler.iskonto-onay-bekliyor': 'siparisler.iskonto-dort-goz',
  'siparisler.termin-onay-bekliyor': 'siparisler.termin-dort-goz',
  // IK-7: kimse kendi izin talebine karar veremez.
  'ik.izin-onay-bekliyor': 'yasak',
  'stok.gkk-bekliyor': 'serbest',
  'stok.fason-gkk-bekliyor': 'serbest',
  'kalite-merkezi.gkk-karar-bekliyor': 'serbest',
  'uretim-emirleri.kaynakta-muayene-bekliyor': 'serbest',
  // Kararı yazan aynı karara başka imza veremez.
  'kalite-merkezi.kurul-imza-bekliyor': 'yasak',
  'kalite-merkezi.kurul-ret-kabulu-bekliyor': 'yasak',
  // İşi bitiren kontrol edemez.
  'projeler.gorev-kontrol-bekliyor': 'yasak',
  'plan.taslak-onay-bekliyor': 'plan.dort-goz',
  'rota.revizyon-onay-bekliyor': 'rota.dort-goz',
  // Hazırlayan kendi formunu onaylayamaz.
  'formlar.kayit-onay-bekliyor': 'yasak',
  // Karar: yayımlayan kendi hazırladığını da yayımlayabilir.
  'belge-merkezi.yonetim-onay-bekliyor': 'serbest',
  // Talep eden kendi finans talebine karar veremez.
  'finans.onay-bekliyor': 'yasak',
  'stok.sayim-farki-onay-bekliyor': 'stok.sayim-dort-goz',
};

export const kendiOnayAyari = (tur: string): AyarAnahtari | null => {
  const k = KENDI_ONAYI[tur];
  return k === undefined || k === 'serbest' || k === 'yasak' ? null : k;
};

// Bilinmeyen tür yasak sayılır: yanlışlıkla "onaylayabilirsiniz" demek sayıyı şişirir, tersi yalnız yazıdır.
export function kendiGonderdiDurumu(tur: string, ayarAcik: boolean): KendiGonderdi {
  const k = KENDI_ONAYI[tur];
  if (k === 'serbest') return 'onaylayabilir';
  if (k === undefined || k === 'yasak') return 'baskasi-onaylar';
  return ayarAcik ? 'baskasi-onaylar' : 'onaylayabilir';
}

// Bekleyen sayısına yalnız kişinin bugün karar verebildiği satır girer.
export const sayilirMi = (kendi: KendiGonderdi | null): boolean => kendi !== 'baskasi-onaylar';
