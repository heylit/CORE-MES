// zod taşımaz: istemci bu listeleri ve kuralları değer olarak ithal eder (eslint.config.js ZODSUZ).
// Sınıf: D1 tasarım Class I (değiştirilemez), D2 tasarım Class II, P1 proses (ilk parça ister), P2 proses (ilk parça istemez).
export const SINIFLAR = ['D1', 'D2', 'P1', 'P2'] as const;
export const SINIF_ADLARI: Readonly<Record<(typeof SINIFLAR)[number], string>> = {
  D1: 'D1 Tasarım, Sınıf I', D2: 'D2 Tasarım, Sınıf II', P1: 'P1 Proses, ilk parça kontrolü gerekir', P2: 'P2 Proses, ilk parça kontrolü gerekmez',
};
export const ACILIYETLER = ['normal', 'yuksek', 'acil'] as const;
export const ACILIYET_ADLARI: Readonly<Record<(typeof ACILIYETLER)[number], string>> = { normal: 'Normal', yuksek: 'Yüksek', acil: 'Acil' };
// Görevlerim'deki hedef süre (iş günü).
export const HEDEF_IS_GUNU: Readonly<Record<(typeof ACILIYETLER)[number], number>> = { acil: 1, yuksek: 3, normal: 5 };

// Sınıflandırma soruları; önerilen sınıfı kurallar.ts hesaplar. Yalnız süre ya da tezgah tercihi değişiyorsa talep gerekmez:
// bu planlama parametresidir ve mevcut modülde kalır (1120 a).
export const SINIFLANDIRMA_SORULARI = ['cizim', 'fff', 'proses', 'sure'] as const;
export const SINIFLANDIRMA_SORU_METINLERI: Readonly<Record<(typeof SINIFLANDIRMA_SORULARI)[number], string>> = {
  cizim: 'Çizim, model veya malzeme şartı değişiyor mu?',
  fff: 'Form, uyum veya işlev etkileniyor mu? Parça eskisinin yerine takılamaz hale geliyor mu?',
  proses: 'NC programı, proses, fason tedarikçisi veya malzeme kaynağı değişiyor mu?',
  sure: 'Değişen yalnızca süre veya tezgâh tercihi mi?',
};
export const CEVAPLAR = ['evet', 'hayir'] as const;

// Etki analizini yapanın değerlendirmesi (TMI.KYS.FR.003 maliyet ve zaman etkisi). Bilinmeyen gizlenmez, kurul görür.
export const ETKI_DEGERLERI = ['yok', 'var', 'bilinmiyor'] as const;
export const ETKI_DEGERI_ADLARI: Readonly<Record<(typeof ETKI_DEGERLERI)[number], string>> = { yok: 'Yok', var: 'Var', bilinmiyor: 'Bilinmiyor' };
export const ETKI_NOTU_ILETISI = 'Etki varsa ne kadar olduğunu açıklamaya yazın.';

export const TALEP_DURUMLARI = ['gonderildi', 'analizde', 'ccb_bekliyor', 'musteri_onayi_bekliyor', 'onaylandi', 'emir_acildi', 'reddedildi', 'geri_cekildi'] as const;
// DY-26: talebi yalnız açan, CCB kararından önce geri çeker; kararlı talep (onay, ret, ECO) geri çekilmez, iz bozulmasın.
// İstemci düğmesi ve sunucu aynı listeyi kullanır.
export const GERI_CEKILEBILIR_DURUMLAR = ['gonderildi', 'analizde', 'ccb_bekliyor'] as const satisfies readonly (typeof TALEP_DURUMLARI)[number][];
export const geriCekilebilirMi = (durum: (typeof TALEP_DURUMLARI)[number]): boolean => (GERI_CEKILEBILIR_DURUMLAR as readonly string[]).includes(durum);
export const TALEP_DURUM_ADLARI: Readonly<Record<(typeof TALEP_DURUMLARI)[number], string>> = {
  gonderildi: 'Gönderildi', analizde: 'Etki analizi', ccb_bekliyor: 'Kurul kararı', musteri_onayi_bekliyor: 'Müşteri onayı',
  onaylandi: 'Onaylandı', emir_acildi: 'Emir açıldı', reddedildi: 'Reddedildi', geri_cekildi: 'Geri çekildi',
};
export const EMIR_DURUMLARI = ['acik', 'revizyon_hazirlaniyor', 'yayina_hazir', 'karar', 'uygulamada', 'dogrulama', 'kapandi'] as const;
export const EMIR_DURUM_ADLARI: Readonly<Record<(typeof EMIR_DURUMLARI)[number], string>> = {
  acik: 'Açıldı', revizyon_hazirlaniyor: 'Revizyon hazırlığı', yayina_hazir: 'Yayın onayı', karar: 'Etki kararları',
  uygulamada: 'Uygulama ve ilk parça', dogrulama: 'Doğrulama', kapandi: 'Kapandı',
};

// Değişiklik emrinin etkilenebilen öğe türleri (1642, 1607 a): ürün tanımına giren ve revizyonu sahibi modülde tutulan nesneler.
// Rota reçeteyi de taşır (reçete rota adımının bileşenidir). Parçanın tek rotası, tek PFMEA'sı ve tek kontrol planı vardır (TEKIL_OGE_TURLERI).
// PFMEA revizyonu Proses'in, kontrol planı revizyonu Kalite Merkezi'nin parça başına yayın numarasıdır (3998-3, 3998-4); öğe kimliği o numaradır.
export const OGE_TURLERI = ['cizim', 'model-3b', 'rota', 'islem-sartnamesi', 'kontrol-plani', 'nc-programi', 'markalama-tanimi', 'pfmea'] as const;
export const OGE_TURU_ADLARI: Readonly<Record<(typeof OGE_TURLERI)[number], string>> = {
  cizim: 'Teknik resim', 'model-3b': '3B model', rota: 'Rota ve reçete', 'islem-sartnamesi': 'İşlem şartnamesi',
  'kontrol-plani': 'Kontrol planı', 'nc-programi': 'NC programı', 'markalama-tanimi': 'Markalama tanımı', pfmea: 'PFMEA',
};
export const TEKIL_OGE_TURLERI = ['rota', 'pfmea', 'kontrol-plani'] as const satisfies readonly (typeof OGE_TURLERI)[number][];
// Yayını kendi sayfasında yapılan ve atölyenin gördüğü revizyonu belirleyen türler; değişiklik yayınlanınca ayrıca izlenir.
export const YAYINI_IZLENEN_OGELER = ['cizim', 'model-3b', 'rota'] as const satisfies readonly (typeof OGE_TURLERI)[number][];
// 3998: parça revizyonları ekranının satır türleri öğe türleridir.
export const BELGE_SATIR_TURLERI = OGE_TURLERI;
export const BELGE_SATIR_ADLARI = OGE_TURU_ADLARI;
// Konfigürasyon ECO yayınıyla ya da ECO'suz parçada bir kez elle (ilk kilit) yazılır.
export const KILIT_KAYNAKLARI = ['ecn', 'ilk_kilit'] as const;
// Kilitli ile yürürlükteki aynı mı; kilit yoksa kilitsiz; NC'nin kilitli sürümü 3998 öncesi yayında bilinmez.
export const BELGE_UYUM_HALLERI = ['uyumlu', 'sapma', 'kilitsiz', 'bilinmiyor', 'bagli_degil'] as const;

// Geçerlilik: seri (son ürünün ilk seri numarasından), tarih (o günden sonra başlayan emirler) ya da bütün açık emirler.
export const GECERLILIK_TURLERI = ['seri', 'tarih', 'tum'] as const;

// Karar (disposition) kodları. Mod: otomatik (sistem uygular), onaylı (planlama ya da kalite onaylar), MRB (kalite karar verir).
export const KARAR_KODLARI = [
  'yeniden_olustur', 'kalanlari_gecir', 'eskiyle_tamamla', 'eskiyle_tamamla_sapma', 'rework', 'eski_yedek', 'hurda', 'beklet', 'islem_yok',
] as const;
export const KARAR_KODU_ADLARI: Readonly<Record<(typeof KARAR_KODLARI)[number], string>> = {
  yeniden_olustur: 'Yeni revizyonla yeniden oluştur', kalanlari_gecir: 'Kalanları yeni revizyona geçir',
  eskiyle_tamamla: 'Eski revizyonla tamamla', eskiyle_tamamla_sapma: 'Eski revizyon + sapma', rework: 'Yeniden işlem emri aç',
  eski_yedek: 'Eski konfigürasyon yedeği', hurda: 'Hurdaya ayır', beklet: 'Karantinada beklet', islem_yok: 'İşlem yok',
};
export const KARAR_MODLARI = ['otomatik', 'onayli', 'mrb'] as const;
export const KARAR_MODU_ADLARI: Readonly<Record<(typeof KARAR_MODLARI)[number], string>> = { otomatik: 'Otomatik', onayli: 'Onaylı', mrb: 'Uygunsuzluk kararı' };
// Hurda, rework, sapma ve yedek her zaman MRB kararıdır (1122 düzeltmesi: ayrı işlem).
export const MRB_KODLARI = ['eskiyle_tamamla_sapma', 'rework', 'hurda', 'eski_yedek'] as const satisfies readonly (typeof KARAR_KODLARI)[number][];
// Stok hedefi partidir; partisiz bakiye malzeme başına ayrı hedeftir; sipariş satırı yoldaki malzemedir (1647).
export const KARAR_HEDEFLERI = ['emir', 'stok', 'partisiz_stok', 'siparis_satiri'] as const;
export const KARAR_HEDEFI_ADLARI: Readonly<Record<(typeof KARAR_HEDEFLERI)[number], string>> = {
  emir: 'Emir', stok: 'Parti', partisiz_stok: 'Stok', siparis_satiri: 'Sipariş satırı',
};

// Kararın hedefi olan üretim emrinin durumu; sahibi Üretim Emirleri.
export const HEDEF_DURUMLARI = ['taslak', 'planli', 'basladi', 'bitti', 'iptal'] as const;
export const HEDEF_DURUMU_ADLARI: Readonly<Record<(typeof HEDEF_DURUMLARI)[number], string>> = {
  taslak: 'Taslak', planli: 'Planlı', basladi: 'Üretimde', bitti: 'Bitti', iptal: 'İptal',
};

// Hangi işlemin (karar-ver ya da mrb-karar) kararı verdiğini istemci ve sunucu aynı yerden okur.
export function mrbKarariMi(mod: (typeof KARAR_MODLARI)[number], kod: (typeof KARAR_KODLARI)[number]): boolean {
  return mod === 'mrb' || (MRB_KODLARI as readonly string[]).includes(kod);
}

// Soruların cevabından önerilen sınıf; istemci formu ve sunucu aynı kuralı kullanır. 'planlama': yalnız süre ya da tezgah tercihi, talep gerekmez.
// Eksik cevapta null.
type SoruCevabi = (typeof CEVAPLAR)[number] | null;
export function onerilenSinif(c: Readonly<Record<(typeof SINIFLANDIRMA_SORULARI)[number], SoruCevabi>>): (typeof SINIFLAR)[number] | 'planlama' | null {
  if (c.cizim === 'evet') return c.fff === 'evet' ? 'D1' : c.fff === 'hayir' ? 'D2' : null;
  if (c.cizim !== 'hayir') return null;
  if (c.proses === 'evet') return 'P1';
  if (c.proses !== 'hayir') return null;
  return c.sure === 'evet' ? 'planlama' : c.sure === 'hayir' ? 'P2' : null;
}

// Cevaplardan çıkan önerinin dışında sınıf seçilirse gerekçe zorunludur; seçim izlenebilir kalsın. Eksik cevapta öneri yoktur, gerekçe istenmez.
export function sinifGerekcesiGerekir(c: Readonly<Record<(typeof SINIFLANDIRMA_SORULARI)[number], SoruCevabi>>, sinif: (typeof SINIFLAR)[number]): boolean {
  const oneri = onerilenSinif(c);
  return oneri !== null && oneri !== 'planlama' && oneri !== sinif;
}
export const SINIF_GEREKCESI_ILETISI = 'Önerilen sınıftan farklı sınıf seçildi; gerekçeyi Not alanına yazın.';

export const FAI_TURLERI = ['tam', 'kismi'] as const;
export const FAI_DURUMLARI = ['bekliyor', 'onaylandi'] as const;
// Kanıtı sistemde bulunamayan kapanış koşulu 'bilinmiyor' döner.
export const KAPANIS_KOSULLARI = ['kararlar', 'fai', 'ecn', 'uyumsuz_seri', 'yeni_revizyonla_uretim'] as const;

// ECN (3832): yayınlanan değişikliğin bölümlere bildirimi. Her bölüm önce okuduğunu, sonra uyguladığını teyit eder; teyit geri alınmaz.
// Bölüm teyidi o bölümün işlemiyle verilir; gerekli bölümleri yayın kalemlerden önerir, yayınlayan değiştirebilir.
export const ECN_BOLUMLERI = ['uretim', 'kalite', 'takimhane', 'satin_alma', 'depo'] as const;
export type EcnBolumu = (typeof ECN_BOLUMLERI)[number];
export const ECN_BOLUM_ADLARI: Readonly<Record<EcnBolumu, string>> = {
  uretim: 'Üretim', kalite: 'Kalite', takimhane: 'Takımhane', satin_alma: 'Satın alma', depo: 'Depo',
};
export const ECN_BOLUM_ISLEMLERI = {
  uretim: 'degisiklik-yonetimi.ecn-teyit-uretim', kalite: 'degisiklik-yonetimi.ecn-teyit-kalite',
  takimhane: 'degisiklik-yonetimi.ecn-teyit-takimhane', satin_alma: 'degisiklik-yonetimi.ecn-teyit-satin-alma',
  depo: 'degisiklik-yonetimi.ecn-teyit-depo',
} as const satisfies Record<EcnBolumu, `degisiklik-yonetimi.ecn-teyit-${string}`>;
// 3856: bölümün ECN görev bildirimi (paylasilan/sozlesme/bildirim.ts türleri).
export const ECN_BILDIRIM_TURLERI = {
  uretim: 'degisiklik-yonetimi.ecn-uretim', kalite: 'degisiklik-yonetimi.ecn-kalite', takimhane: 'degisiklik-yonetimi.ecn-takimhane',
  satin_alma: 'degisiklik-yonetimi.ecn-satin-alma', depo: 'degisiklik-yonetimi.ecn-depo',
} as const satisfies Record<EcnBolumu, `degisiklik-yonetimi.ecn-${string}`>;
// Değişiklik kurulu (4952): dört birim ayrı imzalar, sıra yoktur; biri reddederse talep kapanır.
export const KURUL_BIRIMLERI = ['kalite', 'planlama', 'uretim', 'tasarim'] as const;
export type KurulBirimi = (typeof KURUL_BIRIMLERI)[number];
export const KURUL_BIRIM_ADLARI: Readonly<Record<KurulBirimi, string>> = {
  kalite: 'Kalite ve Süreç', planlama: 'Proje ve Planlama', uretim: 'Üretim', tasarim: 'Tasarım',
};
export const KURUL_BIRIM_ISLEMLERI = {
  kalite: 'degisiklik-yonetimi.ccb-kalite', planlama: 'degisiklik-yonetimi.ccb-planlama',
  uretim: 'degisiklik-yonetimi.ccb-uretim', tasarim: 'degisiklik-yonetimi.ccb-tasarim',
} as const satisfies Record<KurulBirimi, `degisiklik-yonetimi.ccb-${string}`>;
export const KURUL_BILDIRIM_TURLERI = {
  kalite: 'degisiklik-yonetimi.kurul-kalite', planlama: 'degisiklik-yonetimi.kurul-planlama',
  uretim: 'degisiklik-yonetimi.kurul-uretim', tasarim: 'degisiklik-yonetimi.kurul-tasarim',
} as const satisfies Record<KurulBirimi, `degisiklik-yonetimi.kurul-${string}`>;
export const KURUL_KARARLARI = ['onay', 'ret'] as const;
export type KurulKarari = (typeof KURUL_KARARLARI)[number];
export const KURUL_HAKLARI = ['kendi', 'yerine'] as const;
export type KurulHakki = (typeof KURUL_HAKLARI)[number];
// yetkilisiz: birimde bu talebi imzalayabilecek kişi yok. imzalanmadi: kurul bitti, birim imza vermeden kaldı.
export const KURUL_HALLERI = ['onayladi', 'reddetti', 'bekliyor', 'yetkilisiz', 'imzalanmadi'] as const;
export type KurulHali = (typeof KURUL_HALLERI)[number];
export const KURUL_HALI_ADLARI: Readonly<Record<KurulHali, string>> = {
  onayladi: 'Onayladı', reddetti: 'Reddetti', bekliyor: 'Bekliyor', yetkilisiz: 'Yetkili kişi yok', imzalanmadi: 'İmzalanmadı',
};
// Yerine imza kayıtta kendi sözüyle ayrılır: imzalayan o birimin yetkilisi değildir.
export const YERINE_IMZA_ANLAMLARI = { onay: 'Yetkilisi olmayan birimin yerine onaylıyorum', ret: 'Yetkilisi olmayan birimin yerine reddediyorum' } as const satisfies Record<(typeof KURUL_KARARLARI)[number], string>;
export const RET_GEREKCESI_ILETISI = 'Ret gerekçesini yazın.';
export const YERINE_GEREKCESI_ILETISI = 'Yetkilisi olmayan birimin yerine imzalıyorsunuz; gerekçeyi yazın.';
// 4952: değişiklik emri olmadan yürürlüğe giren revizyon. Ne olacağını tür başına ayar söyler (paylasilan/ayarlar/degisiklik-yonetimi.ts).
export const YURURLUK_TURLERI = ['teknik-resim', 'rota-operasyon', 'rota-sure', 'nc-programi', 'pfmea', 'kontrol-plani', 'markalama'] as const;
export type YururlukTuru = (typeof YURURLUK_TURLERI)[number];
export const YURURLUK_TURU_ADLARI: Readonly<Record<YururlukTuru, string>> = {
  'teknik-resim': 'Teknik resim', 'rota-operasyon': 'Rota: operasyon değişti', 'rota-sure': 'Rota: süre ya da açıklama değişti',
  'nc-programi': 'NC programı', pfmea: 'PFMEA', 'kontrol-plani': 'Kontrol planı', markalama: 'Markalama tanımı',
};
// Cümle içindeki adı küçük harfle başlar; kısaltma (NC, PFMEA) olduğu gibi kalır.
export const yururlukTuruMetni = (tur: YururlukTuru): string => YURURLUK_TURU_ADLARI[tur].replace(/^\p{Lu}(?!\p{Lu})/u, (h) => h.toLocaleLowerCase('tr'));
export const YURURLUK_KIPLERI = ['durdur', 'uyar', 'gec'] as const;
export type YururlukKipi = (typeof YURURLUK_KIPLERI)[number];
// onay_istenmedi: ayar Geçer'ken girdi, yalnız geçmiştir. yerine_gecti: reddedilen revizyonun yerine yenisi yürürlüğe girdi.
export const YURURLUK_KAYDI_HALLERI = ['onay_istenmedi', 'bekliyor', 'onaylandi', 'emirle_onaylandi', 'reddedildi', 'kabul_edildi', 'yerine_gecti'] as const;
export type YururlukKaydiHali = (typeof YURURLUK_KAYDI_HALLERI)[number];
export const YURURLUK_KAYDI_HALI_ADLARI: Readonly<Record<YururlukKaydiHali, string>> = {
  onay_istenmedi: 'Onay istenmedi', bekliyor: 'Onay bekliyor', onaylandi: 'Onaylandı', emirle_onaylandi: 'Emirle onaylandı',
  reddedildi: 'Reddedildi', kabul_edildi: 'Gerekçeyle kabul edildi', yerine_gecti: 'Yerine yenisi geçti',
};
export const ACIK_YURURLUK_HALLERI = ['bekliyor', 'reddedildi'] as const satisfies readonly YururlukKaydiHali[];
// Uzun fark kayıtta kesilir; toplam sayı ayrıca durur.
export const YURURLUK_DEGISEN_SINIRI = 50;
export const YURURLUK_UYARI_NEDENI = 'emirsiz-yururluk';
export const KABUL_GEREKCESI_ILETISI = 'Kabul gerekçesini yazın.';
export const ECN_ADIMLARI = ['okudum', 'uyguladim'] as const;
export const ECN_TEYIT_HALLERI = ['bekliyor', 'okundu', 'uygulandi'] as const;
export const ECN_TEYIT_HALI_ADLARI: Readonly<Record<(typeof ECN_TEYIT_HALLERI)[number], string>> = {
  bekliyor: 'Bekliyor', okundu: 'Okundu', uygulandi: 'Uygulandı',
};
export const ecnNo = (emirNo: string): string => emirNo.replace(/ECO-/, 'ECN-');
export const KOSUL_HALLERI = ['tamam', 'eksik', 'bilinmiyor'] as const;

// Geçmiş satırı olayı; imzalı olaylar imza anlamını da taşır.
export const GECMIS_OLAYLARI = [
  'talep_gonderildi', 'siniflandirildi', 'etki_analizi', 'ccb_onay', 'ccb_ret', 'musteri_onayi', 'emir_acildi', 'taslak_acildi',
  'kalem_kaydedildi', 'yayina_gonderildi', 'geri_gonderildi', 'yayinlandi', 'karar', 'mrb_karar', 'toplu_karar', 'karar_ertelendi',
  'kararlar_tamam', 'fai_onaylandi', 'fai_tamam', 'kapandi', 'geri_cekildi', 'ecn_okundu', 'ecn_uygulandi',
  'ccb_birim_onayi',
] as const;
export const IMZA_ANLAMLARI = {
  ccb_onay: 'Değişikliği onaylıyorum',
  ccb_birim_onayi: 'Değişikliği birimim için onaylıyorum',
  ccb_ret: 'Reddediyorum',
  musteri_onayi: 'Müşteri onay belgesini doğruladım',
  yayinlandi: 'Yayın ve geçerliliği onaylıyorum',
  karar: 'Etki kararını onaylıyorum',
  mrb_karar: 'Uygunsuzluk kararını onaylıyorum',
  toplu_karar: 'Sistem önerilerini onaylıyorum',
  fai_onaylandi: 'İlk parçanın tasarıma uygunluğunu onaylıyorum',
  kapandi: 'Değişikliğin uygulandığını ve doğrulandığını onaylıyorum',
} as const satisfies Partial<Record<(typeof GECMIS_OLAYLARI)[number], string>>;
// ECO bütün koşullar kanıtlıyken kapanır (K16 a; yöneticinin gerekçeli kapanışı ayrı imzalıdır): kanıtı sistemde olmayan koşul ('bilinmiyor') da kapanışı engeller,
// yoksa imza sistemde kanıtı olmayan uygulamayı onaylamış olur. İstemci düğmesi ve sunucu aynı kuralı kullanır.
export const kapatilabilirMi = (kosullar: readonly { durum: (typeof KOSUL_HALLERI)[number] }[]): boolean => kosullar.every((k) => k.durum === 'tamam');
export const KAPANIS_ENGELI = 'Kapanış koşullarının hepsi tamam olmadan değişiklik emri kapanmaz. Eksik koşulun nedeni kapanış listesinde yazar.';
// Yönetici aşması (3832, 4944 a): kalan engeller ECN teyidi ya da artık oluşamayacak kanıtsa yalnız yönetici gerekçeyle kapatır; ölçü sunucudadır.
// Doğrulanmayan koşulla kapatan "doğrulandı" diye imzalamaz.
export const GEREKCEYLE_KAPANIS_IMZASI = 'Doğrulanmayan koşullarla, yazdığım gerekçeyle kapattığımı onaylıyorum';
export const GEREKCEYLE_KAPANIS_ILETISI = 'Koşullar tamam değilken kapatmak için gerekçe yazın.';

// İç olay günlüğü (1124 a): salt okunur, dışarı gönderilmez. `ilgili`, Aşama 2'de olayı işleyecek modüldür.
export const OLAY_TURLERI = [
  'talep_gonderildi', 'etki_analizi', 'musteri_onayi_istendi', 'emir_acildi', 'revizyon_yayinlandi', 'gecerlilik', 'karar_onerildi',
  'emir_karari', 'stok_karari', 'emir_karantinada', 'rework_istendi', 'sapma_acildi', 'fai_onaylandi', 'emir_kapandi',
  'talep_reddedildi', 'talep_geri_cekildi', 'kayitsiz_yururluk',
] as const;
export const OLAY_ILGILILERI = ['uretim-emirleri', 'rota', 'belge-merkezi', 'malzemeler', 'stok', 'plan', 'kalite-merkezi', 'sevkiyat', 'proses', 'markalama'] as const;

// planli: açık emrin henüz başlamamış seri aralığı; başlamışsa uretimde (1143 a).
export const SERI_DURUMLARI = ['planli', 'uretimde', 'stokta', 'sahada'] as const;
export const UYUM_HALLERI = ['uyumlu', 'uyumsuz', 'sapmali', 'bilinmiyor'] as const;
export const IPLIK_KATMANLARI = ['tasarim', 'planlama', 'emir', 'uretim'] as const;
export const IPLIK_HALLERI = ['yururlukte', 'gecersiz', 'calisiyor', 'karantina', 'acik'] as const;
export const TASARIM_OTORITELERI = ['musteri', 'ic'] as const;
export const PARCA_HALLERI = ['aktif', 'yalniz_yedek'] as const;
export const STOK_HALLERI = ['serbest', 'eski_yedek', 'hurda', 'rework'] as const;

// Açık: talepte emir_acildi, reddedildi ve geri_cekildi dışı, emirde kapandi dışı.
export const LISTE_KAPSAMLARI = ['acik', 'kapali', 'tumu'] as const;
// Görevlerim'deki değişiklik hattı aşamaları.
export const HAT_ASAMALARI = ['talep', 'revizyon', 'yayin', 'karar', 'fai', 'kapanis'] as const;
// Görevlerim kapsamı (1146 b): benim, oturumdaki kişinin işlemlerine göre; ekip, bütün bekleyen işler.
export const GOREV_KAPSAMLARI = ['benim', 'ekip'] as const;
// 3908: Değişiklikler listesinin hızlı süzgeci; 'benim' oturumdaki kişinin yapacağı adımı olanlar, 'geciken' hedef süresi geçenler.
export const DEGISIKLIK_SUZGECLERI = ['hepsi', 'benim', 'geciken'] as const;
// 3908: talep ve emir durumları değişikliğin yedi aşamalı şeridine eşlenir (AKIS_ASAMALARI: Talep, Değerlendirme, CCB, ECO, ECN, Uygulama, Kapanış).
// Müşteri onayı CCB'den sonra, ECO'dan önce beklenir; ECO sırasındadır. Liste ucu ve istemci şeridi aynı eşlemeyi kullanır.
export const TALEP_ASAMASI = {
  gonderildi: 1, analizde: 1, ccb_bekliyor: 2, musteri_onayi_bekliyor: 3, onaylandi: 3, emir_acildi: 3, reddedildi: 2, geri_cekildi: 1,
} as const satisfies Record<(typeof TALEP_DURUMLARI)[number], number>;
export const EMIR_ASAMASI = {
  acik: 3, revizyon_hazirlaniyor: 3, yayina_hazir: 4, karar: 5, uygulamada: 5, dogrulama: 6, kapandi: 7,
} as const satisfies Record<(typeof EMIR_DURUMLARI)[number], number>;
// Bekleyen adımı yapacak işlem; Sorumlu sütunu işlem adından yazılır. Talep açma bekleyen adım değildir.
export const GOREV_ISLEMLERI = [
  'degisiklik-yonetimi.siniflandir', 'degisiklik-yonetimi.ccb-karar', 'degisiklik-yonetimi.musteri-onayi', 'degisiklik-yonetimi.emir-ac',
  'degisiklik-yonetimi.revizyon-hazirla', 'degisiklik-yonetimi.yayinla', 'degisiklik-yonetimi.karar-ver', 'degisiklik-yonetimi.mrb-karar',
  'degisiklik-yonetimi.fai-onayla', 'degisiklik-yonetimi.kapat',
  'degisiklik-yonetimi.ccb-kalite', 'degisiklik-yonetimi.ccb-planlama', 'degisiklik-yonetimi.ccb-uretim', 'degisiklik-yonetimi.ccb-tasarim',
  'degisiklik-yonetimi.ecn-teyit-uretim', 'degisiklik-yonetimi.ecn-teyit-kalite', 'degisiklik-yonetimi.ecn-teyit-takimhane',
  'degisiklik-yonetimi.ecn-teyit-satin-alma', 'degisiklik-yonetimi.ecn-teyit-depo',
] as const;

export type Sinif = (typeof SINIFLAR)[number];
export type Aciliyet = (typeof ACILIYETLER)[number];
export type SiniflandirmaSorusu = (typeof SINIFLANDIRMA_SORULARI)[number];
export type Cevap = (typeof CEVAPLAR)[number];
export type OgeTuru = (typeof OGE_TURLERI)[number];
export type KilitKaynagi = (typeof KILIT_KAYNAKLARI)[number];
export type BelgeUyumHali = (typeof BELGE_UYUM_HALLERI)[number];
export type TalepDurumu = (typeof TALEP_DURUMLARI)[number];
export type EmirDurumu = (typeof EMIR_DURUMLARI)[number];
export type GecerlilikTuru = (typeof GECERLILIK_TURLERI)[number];
export type KararKodu = (typeof KARAR_KODLARI)[number];
export type KararModu = (typeof KARAR_MODLARI)[number];
export type KararHedefi = (typeof KARAR_HEDEFLERI)[number];
export type EtkiDegeri = (typeof ETKI_DEGERLERI)[number];
export type FaiTuru = (typeof FAI_TURLERI)[number];
export type FaiDurumu = (typeof FAI_DURUMLARI)[number];
export type KapanisKosulu = (typeof KAPANIS_KOSULLARI)[number];
export type KosulHali = (typeof KOSUL_HALLERI)[number];
export type GecmisOlayi = (typeof GECMIS_OLAYLARI)[number];
export type OlayTuru = (typeof OLAY_TURLERI)[number];
export type OlayIlgilisi = (typeof OLAY_ILGILILERI)[number];
export type SeriDurumu = (typeof SERI_DURUMLARI)[number];
export type UyumHali = (typeof UYUM_HALLERI)[number];
export type IplikHali = (typeof IPLIK_HALLERI)[number];
export type HatAsamasi = (typeof HAT_ASAMALARI)[number];
export type GorevKapsami = (typeof GOREV_KAPSAMLARI)[number];
export type GorevIslemi = (typeof GOREV_ISLEMLERI)[number];
export type ListeKapsami = (typeof LISTE_KAPSAMLARI)[number];
export type DegisiklikSuzgeci = (typeof DEGISIKLIK_SUZGECLERI)[number];
export type TasarimOtoritesi = (typeof TASARIM_OTORITELERI)[number];
export type ParcaHali = (typeof PARCA_HALLERI)[number];
export type StokHali = (typeof STOK_HALLERI)[number];
