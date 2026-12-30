import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const URETIM_EMIRLERI_SAYFALARI = [
  // Salt okunur emir izleme (kart #1191): emirler yalnız Reçete ve Rota'da açılır, iptal edilir ve düzenlenir; burada listelenir.
  { yol: '/uretim-emirleri', islem: 'sayfa.uretim-emirleri', baslik: 'Üretim Emirleri', simge: 'list', grup: 'Üretim', sira: 10 },
  // Adım Durumu (2893): 5656'dan beri ayrı sayfa değildir, adımların durumu emir listesindedir. Tanım yetki işlemi (sayfa.adim-durumu:
  // listedeki adım sütunlarını, hazırlık listesini ve son durumu açar) ve eski adresin yönlendirmesi için kalır; menüde görünmez.
  { yol: '/adim-durumu', islem: 'sayfa.adim-durumu', baslik: 'Adım Durumu', simge: 'kanban', grup: 'Üretim', sira: 11, menudeGizli: true },
] as const satisfies readonly SayfaTanimi[];

// Kapanış onayları (1081 b, 1073 a): ayrı sayfa; emir ayrıntısı değişmez. Kuyruğu kalite, müdür ve planlama görür (1078 teyit).
export const URETIM_EMIRLERI_IKINCI_MENU = {
  kok: '/uretim-emirleri',
  baslik: 'Üretim Emirleri',
  simge: 'list',
  gruplar: [
    {
      maddeler: [
        { anahtar: 'emirler', baslik: 'Emirler', yol: '/uretim-emirleri', simge: 'list', islem: 'sayfa.uretim-emirleri' },
        // 4770, 5655: operasyon toplamlarıyla giriş ve sayımı tutmayan işler.
        { anahtar: 'giris', baslik: 'Üretim girişi', yol: '/uretim-emirleri/giris', simge: 'edit', islem: 'sayfa.uretim-emirleri' },
        // 5425: bütün emirlerin hareketleri, girişleri ve reddedilen komutları.
        { anahtar: 'kayitlar', baslik: 'Kayıtlar', yol: '/uretim-emirleri/kayitlar', simge: 'route', islem: 'sayfa.uretim-emirleri', okur: ['/akis/uretim-akisi'] },
        // 4292: açık adımların hazırlık maddeleri tek tabloda (satır adım, sütun madde). Üst menü sayfası kendi yetkisini ister; burada Adım Durumu'nu gören görür.
        { anahtar: 'hazirlik-listesi', baslik: 'Hazırlık listesi', yol: '/uretim-emirleri/hazirlik-listesi', simge: 'check', islem: 'sayfa.adim-durumu' },
        // 4318: yöneticiye haftalık rapor; Arkon yönetici paneliyle aynı kişiler ve planlama görür.
        { anahtar: 'haftalik-rapor', baslik: 'Haftalık rapor', yol: '/uretim-emirleri/haftalik-rapor', simge: 'calendar', islem: 'arkon.yonetici', veya: ['uretim-emirleri.plana-al'] },
        { anahtar: 'kapanis', baslik: 'Kapanış onayları', yol: '/uretim-emirleri/kapanis', simge: 'clipboard-check', islem: 'uretim-emirleri.kapanis-oku', okur: ['/kapanislar'] },
      ],
    },
  ],
} as const satisfies IkinciMenuTanimi;
