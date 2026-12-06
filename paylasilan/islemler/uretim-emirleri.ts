// Okuma uçları oturumla açılır; yaz sekiz eyleme bölündü (3165 a, 3207 a), eski anahtar hiçbir ucu açmaz, satırı ayrı kartla kalkar; fason dış atölyeye gidişi, dönüşü ve tamamlamayı kaydeder.
// ara-istasyon: emir listesini göremeyen (operatör) üst çubuk aramasında yalnız bugün atandığı istasyonun açık emirlerini bulur.
// hazirlik-muaf: eksik hazırlık maddesini gerekçeyle geçmek (264 a, yalnız müdür); kalibrasyon ve çizimde muafiyet yoktur.
// sayim-duzelt: başkasının sayımını düzeltmek (185 a, yalnız yönetici ve vardiya sorumlusu); `arkon.amir` müdürde de olduğu için ayrıdır.
// kapanis-oku: Kapanış onayları sayfası; kapanis-kalite: kalite onayı ve reti; kapanis-onay: müdür onayı, reti, madde muafiyeti ve tamamlanan
// emri geri açma (1078 teyit).
// kartsiz-baslat: refakat kartı okutulmadan iş adımını gerekçeyle başlatmak (3337-2 a, yönetici ve üretim müdürü).
// hazirlik-ayar: hazırlık maddesi listesini (ad, sıra, açık/kapalı, özel madde) yazmak (3396 a).
// gecmis-giris: geçmişte yapılmış adımı tarih ve adetle girmek ve geri almak (3455-1; 3455-S2 a: yalnız yönetici, rol satırı yok).
// terminal-kural: Üretim Terminali başlatma ve bitirme engellerinin kipini değiştirmek (4213 karar 3, yönetici ve üretim müdürü).
// uretim-ekle: Üretim akışında saatle üretim girmek ve girişi nedenle düzeltmek (4248 madde 3 a, adım yazabilen roller).
// adim-durumu-yaz: Adım Durumu sayfasında statüyü elle yazmak ve hazırlık maddesini gerekçeyle elle onaylamak (2893-1 a, 2893-2 b).
export const URETIM_EMIRLERI_ISLEMLERI = [
  'uretim-emirleri.yaz', 'uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz',
  'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal', 'uretim-emirleri.fason', 'uretim-emirleri.ara-istasyon', 'uretim-emirleri.hazirlik-muaf', 'uretim-emirleri.sayim-duzelt',
  'uretim-emirleri.kapanis-oku', 'uretim-emirleri.kapanis-kalite', 'uretim-emirleri.kapanis-onay', 'uretim-emirleri.adim-durumu-yaz',
  'uretim-emirleri.kartsiz-baslat', 'uretim-emirleri.hazirlik-ayar', 'uretim-emirleri.gecmis-giris', 'uretim-emirleri.terminal-kural',
  'uretim-emirleri.uretim-ekle',
] as const;
