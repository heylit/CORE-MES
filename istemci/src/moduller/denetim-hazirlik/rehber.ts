import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/denetim-hazirlik',
    ozet: 'ISO 9001, AS9100, ISO 27001 ve EYDEP denetiminde kayıtlardan okunan eksikler; hazırlık: öz değerlendirme, haftalık program, bulgular, aksiyonlar, KYS, iç denetim ve takvim.',
    nasil: [
      'Eksikler bölümü denetçi bugün gelse neyin eksik olduğunu gösterir; satırdaki kayda basınca düzeltileceği sayfa açılır.',
      'Üst sekmelerden bölüm seçin: Eksikler, Bugün, Denetimler, KYS, İç denetim, Kalibrasyon, Takvim, Performans, Ayarlar.',
      'Denetimlerde programı (ISO 9001, AS9100, EYDEP) ve sekmeyi seçin: Genel bakış, Değerlendirme, Hazırlık, Aksiyonlar, Rehber.',
      'Başlıktaki "Diğer işlemler" menüsündeki Yardım ya da ? tuşu açık bölümün kılavuzunu ve terimler sözlüğünü açar.',
      'Ctrl K ile bu sayfanın komutlarını çalıştırın; yazdıkça bölüm, soru, cihaz, doküman ve terim önerilir.',
    ],
    sinirlar: [
      'Kayıt girmek denetimleri düzenleme yetkisi ister; ilk kurulum, örnek firma ve silme işlemleri yalnız yöneticidedir.',
      'Ölçü aletleri Ölçü Aletleri sayfasında yönetilir; burada yalnız okunur.',
      'Sistemde kimin ne yaptığını gösteren kayıt defteri bu sayfa değildir; o, Yönetim grubundaki Denetim Kaydı sayfasıdır.',
      'Aynı anda yazılan cevaplar birleşir. Aynı yere iki kişi farklı yazarsa önce kaydedilen kalır; sizin değeriniz üstte görünür, "Benimkini yaz" ile kayda girer.',
    ],
    sozcukler: ['denetim hazırlığı', 'eksikler', '27001', 'iso', '9001', 'as9100', 'eydep', 'denetim', 'öz değerlendirme', 'bulgu', 'aksiyon', 'kys'],
  },
];
