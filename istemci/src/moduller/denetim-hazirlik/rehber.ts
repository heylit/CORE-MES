import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/denetim-hazirlik',
    ozet: 'ISO 9001, AS9100, ISO 27001 ve EYDEP denetiminde kayıtlardan okunan eksikler, iç denetimin yürütülmesi, belge denetimlerinin tarihleri ve son günleri; önceki hazırlık kayıtları okunur.',
    nasil: [
      'Eksikler bölümü denetçi bugün gelse neyin eksik olduğunu gösterir; satırdaki kayda basınca düzeltileceği sayfa açılır.',
      'İç denetim bölümünde denetimi planlayın, telefonda ya da bilgisayarda soru soru cevaplayıp bitirin; sorular Soru listeleri sekmesindedir.',
      'Belge denetimleri bölümüne belge kuruluşunun denetim tarihlerini ve teslim son günlerini girin; denetim bitince sonucunu yazın.',
      'Puanlar, KYS şablonları, eski takvim ve performans Eski kayıtlar bölümünde okunur.',
      'Başlıktaki "Diğer işlemler" menüsündeki Yardım ya da ? tuşu açık bölümün kılavuzunu ve terimler sözlüğünü açar.',
      'Ctrl K ile bu sayfanın komutlarını çalıştırın; yazdıkça bölüm, soru, cihaz, doküman ve terim önerilir.',
    ],
    sinirlar: [
      'Kayıt girmek denetimleri düzenleme yetkisi ister; eski kayıtlara kimse yazamaz.',
      'Ölçü aletleri Ölçü Aletleri sayfasında yönetilir; burada yalnız okunur.',
      'Sistemde kimin ne yaptığını gösteren kayıt defteri bu sayfa değildir; o, Yönetim grubundaki Denetim Kaydı sayfasıdır.',
      'İç denetimde aynı soruyu iki kişi cevaplarsa önce kaydedilen kalır; ikinci kişi ikisini görür ve hangisinin kalacağını seçer.',
    ],
    sozcukler: ['denetim hazırlığı', 'eksikler', '27001', 'iso', '9001', 'as9100', 'eydep', 'denetim', 'öz değerlendirme', 'bulgu', 'aksiyon', 'kys'],
  },
];
