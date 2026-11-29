import type { SablonDayanagi } from '#paylasilan/sozlesme/projeler.ts';

// Talaşlı imalatta üretimden önceki hazırlık için örnek şablon. Kayıt değildir: yeni şablon formunu doldurur, kişi düzenleyip kaydeder.
// Madde açık değilse satır proje başına bir kez açılır. Yapan ve kontrol eden boştur; roller kurumdan kuruma değişir.
export interface OrnekSatir {
  ad: string; asama: string; madde: string | null; dayanak: SablonDayanagi; gun: number; sureGun: number;
  onceki: number | null; adimlar: readonly string[]; kanitZorunlu: boolean;
}

export const ORNEK_SABLON_ADI = 'Talaşlı imalat hazırlığı (örnek)';

export const ORNEK_SABLON: readonly OrnekSatir[] = [
  {
    ad: 'Sipariş ve çizim gözden geçirme', asama: 'Mühendislik', madde: 'cizim', dayanak: 'baslangic', gun: 0, sureGun: 1, onceki: null, kanitZorunlu: false,
    adimlar: ['Çizim revizyonunu siparişle karşılaştır', 'Kritik ölçü ve toleransları işaretle', 'Yüzey ve ısıl işlem isteklerini not et', 'Belirsiz noktaları müşteriye sor'],
  },
  {
    ad: 'Proses ve rota planı', asama: 'Mühendislik', madde: null, dayanak: 'baslangic', gun: 1, sureGun: 2, onceki: 0, kanitZorunlu: false,
    adimlar: ['Operasyon sırasını belirle', 'Tezgah ve bağlama planını yaz', 'Çevrim sürelerini tahmin et', 'Rotayı yürürlüğe al'],
  },
  {
    ad: 'Malzeme ve sertifika', asama: 'Malzeme', madde: 'malzeme', dayanak: 'baslangic', gun: 1, sureGun: 3, onceki: 0, kanitZorunlu: true,
    adimlar: ['Malzeme kalitesi ve ölçüsünü doğrula', 'Malzeme sertifikasını ekle', 'Kesim ölçüsünü ve adedini hazırla'],
  },
  {
    ad: 'Takım ve tutucu hazırlığı', asama: 'Atölye', madde: 'takim-hazirla', dayanak: 'baslangic', gun: 2, sureGun: 2, onceki: 1, kanitZorunlu: false,
    adimlar: ['Takım listesini çıkar', 'Eksik takımı talep et', 'Takım ömürlerini kontrol et', 'Takımları ön ayar cihazında ölç'],
  },
  {
    ad: 'Fikstür ve bağlama aparatı', asama: 'Atölye', madde: 'aparat', dayanak: 'baslangic', gun: 2, sureGun: 2, onceki: 1, kanitZorunlu: false,
    adimlar: ['Aparatın hazır ve sağlam olduğunu kontrol et', 'Gerekirse aparat tasarımını iste', 'Bağlama referanslarını işaretle'],
  },
  {
    ad: 'CNC programı ve simülasyon', asama: 'Programlama', madde: 'cnc', dayanak: 'baslangic', gun: 3, sureGun: 2, onceki: 1, kanitZorunlu: false,
    adimlar: ['Programı yaz', 'Simülasyonda çarpışma kontrolü yap', 'Kesme değerlerini takım listesiyle eşle', 'Programı terminale gönder'],
  },
  {
    ad: 'Ölçü aletleri ve kontrol planı', asama: 'Kalite', madde: 'olcu-aleti', dayanak: 'baslangic', gun: 3, sureGun: 1, onceki: 0, kanitZorunlu: false,
    adimlar: ['Kontrol planını hazırla', 'Ölçü aletlerinin kalibrasyonunu kontrol et', 'Özel mastar gerekiyorsa iste'],
  },
  {
    ad: 'İlk parça onayı', asama: 'Kalite', madde: null, dayanak: 'baslangic', gun: 5, sureGun: 1, onceki: 5, kanitZorunlu: true,
    adimlar: ['İlk parçayı kontrol planına göre ölç', 'Ölçü raporunu ekle', 'Seri üretime onay ver'],
  },
];

// 3845 a: müşteri projesinde yeni parçayı seri üretime alma (AIAG APQP'nin beş fazı, resme göre imalata uyarlanmış). Aşama fazdır;
// kapı görevleri fazın gözden geçirmesidir. Hazırlık maddesi yok: APQP proje başınadır, emir açılmadan başlar.
export const APQP_SABLON_ADI = 'APQP: yeni parçayı seri üretime alma (örnek)';

const F1 = 'Faz 1 · Planlama';
const F2 = 'Faz 2 · Resim ve gereksinim';
const F3 = 'Faz 3 · Proses';
const F4 = 'Faz 4 · Doğrulama';
const F5 = 'Faz 5 · Seri ve geri bildirim';
const kapi = (no: number, ad: string, asama: string, gun: number, onceki: number): OrnekSatir => ({
  ad: `Kapı ${String(no)} · ${ad}`, asama, madde: null, dayanak: 'baslangic', gun, sureGun: 1, onceki, kanitZorunlu: false,
  adimlar: [`Faz ${String(no)} görevlerinin bittiğini kontrol et`, 'Açık maddeleri sorumlusu ve son günüyle yaz', 'Kararı ver: geç, şartlı geç ya da dur'],
});

export const APQP_SABLONU: readonly OrnekSatir[] = [
  {
    ad: 'Müşteri istekleri ve özel istekler', asama: F1, madde: null, dayanak: 'baslangic', gun: 0, sureGun: 2, onceki: null, kanitZorunlu: true,
    adimlar: ['RFQ ve sipariş belgelerini topla', 'Müşteriye özel istekleri listele', 'İstenen PPAP seviyesini yaz', 'Numune ve teslim takvimini not et'],
  },
  {
    ad: 'Fizibilite ve ekip taahhüdü', asama: F1, madde: null, dayanak: 'baslangic', gun: 2, sureGun: 2, onceki: 0, kanitZorunlu: true,
    adimlar: ['Ön teknik değerlendirmeyi gözden geçir', 'Kapasite ve tezgah uygunluğunu kontrol et', 'APQP ekibini ve sorumluları belirle', 'Ekip taahhüdünü ekle'],
  },
  kapi(1, 'Planlama gözden geçirme', F1, 4, 1),
  {
    ad: 'Resim revizyonu ve kritik ölçüler', asama: F2, madde: null, dayanak: 'baslangic', gun: 5, sureGun: 2, onceki: 2, kanitZorunlu: false,
    adimlar: ['Teknik resim revizyonunu siparişle karşılaştır', 'Kritik ve özel karakteristikleri işaretle', 'Belirsiz noktaları müşteriye sor'],
  },
  {
    ad: 'Malzeme ve özel proses istekleri', asama: F2, madde: null, dayanak: 'baslangic', gun: 5, sureGun: 2, onceki: 2, kanitZorunlu: true,
    adimlar: ['Malzeme kalitesini ve sertifika isteğini doğrula', 'Isıl işlem, kaplama gibi özel prosesleri listele', 'Fason gerekiyorsa onaylı tedarikçiden seç'],
  },
  kapi(2, 'Resim ve gereksinim gözden geçirme', F2, 8, 3),
  {
    ad: 'Proses akışı ve rota', asama: F3, madde: null, dayanak: 'baslangic', gun: 9, sureGun: 2, onceki: 5, kanitZorunlu: false,
    adimlar: ['Operasyon sırasını belirle', 'Tezgah ve bağlama planını yaz', 'Rotayı yürürlüğe al'],
  },
  {
    ad: 'PFMEA (müşteri isterse)', asama: F3, madde: null, dayanak: 'baslangic', gun: 11, sureGun: 3, onceki: 6, kanitZorunlu: true,
    adimlar: ['Her operasyon için olası hataları yaz', 'Şiddet, olasılık ve fark edilebilirliği puanla', 'Yüksek riskli maddeler için aksiyon aç'],
  },
  {
    ad: 'Kontrol planı (ön seri)', asama: F3, madde: null, dayanak: 'baslangic', gun: 11, sureGun: 2, onceki: 6, kanitZorunlu: false,
    adimlar: ['Karakteristikleri ve ölçüm yöntemini Kalite Merkezi\'nde tanımla', 'Ölçüm sıklığını ve numune planını yaz', 'Ön seri için artırılmış kontrolü işaretle'],
  },
  {
    ad: 'NC programı, takım ve bağlama aparatı', asama: F3, madde: null, dayanak: 'baslangic', gun: 11, sureGun: 3, onceki: 6, kanitZorunlu: false,
    adimlar: ['Programı yaz ve simülasyonda dene', 'Takım listesini ve aparatı hazırla', 'Programı onaya gönder'],
  },
  {
    ad: 'Ölçüm sistemi analizi (GRR)', asama: F3, madde: null, dayanak: 'baslangic', gun: 13, sureGun: 3, onceki: 8, kanitZorunlu: true,
    adimlar: ['Kritik ölçüler için ölçüm aletini seç', 'Tekrarlanabilirlik ve yeniden üretilebilirlik çalışmasını yap', 'Sonucu ekle'],
  },
  {
    ad: 'Paketleme ve etiket', asama: F3, madde: null, dayanak: 'baslangic', gun: 13, sureGun: 2, onceki: 6, kanitZorunlu: false,
    adimlar: ['Ambalaj ve etiket isteğini müşteriden al', 'Paket başına parça sayısını yaz'],
  },
  kapi(3, 'Proses gözden geçirme', F3, 16, 10),
  {
    ad: 'Deneme üretimi', asama: F4, madde: null, dayanak: 'baslangic', gun: 17, sureGun: 3, onceki: 12, kanitZorunlu: false,
    adimlar: ['Deneme emrini aç', 'Seri koşullarında üret: aynı tezgah, program ve operatör', 'Çıkan sorunları kaydet'],
  },
  {
    ad: 'İlk parça ve boyutsal rapor', asama: F4, madde: null, dayanak: 'baslangic', gun: 20, sureGun: 1, onceki: 13, kanitZorunlu: true,
    adimlar: ['İlk parçayı kontrol planına göre ölç', 'Boyutsal raporu ekle', 'İlk parça kararını ver'],
  },
  {
    ad: 'İlk proses çalışması (Cpk)', asama: F4, madde: null, dayanak: 'baslangic', gun: 20, sureGun: 3, onceki: 13, kanitZorunlu: true,
    adimlar: ['Kritik ölçülerde yeterli parça ölç', 'Cp ve Cpk değerlerini Ölçüm analizinden al', 'Hedefin altındakiler için aksiyon aç'],
  },
  {
    ad: 'PPAP dosyası ve PSW', asama: F4, madde: null, dayanak: 'baslangic', gun: 23, sureGun: 2, onceki: 15, kanitZorunlu: true,
    adimlar: ['Seviyeye göre gerekli öğeleri topla', 'Parça sunum garantisini (PSW) doldur', 'Müşteriye gönder ve onayı ekle'],
  },
  kapi(4, 'Doğrulama gözden geçirme', F4, 25, 16),
  {
    ad: 'Güvenli devreye alma (ilk 30 gün)', asama: F5, madde: null, dayanak: 'baslangic', gun: 26, sureGun: 30, onceki: 17, kanitZorunlu: false,
    adimlar: ['İlk sevkiyatlarda artırılmış kontrol uygula', 'Uygunsuzlukları NCR ile kaydet', 'Süre sonunda normal kontrol planına geç'],
  },
  {
    ad: 'Çıkan dersler ve kapanış', asama: F5, madde: null, dayanak: 'baslangic', gun: 56, sureGun: 1, onceki: 18, kanitZorunlu: true,
    adimlar: ['Çıkan dersleri yaz', 'Açık aksiyonları kapat ya da devret', 'APQP çalışmasını kapat'],
  },
];
