import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Denetim (eski adı Denetim Hazırlığı, 4881) tek sayfadır; adresi eski bağlantılar çalışsın diye değişmez (`/denetim`, Denetim Kaydı'nındır); ekran kendi bölümlerini (Bugün, Denetimler, KYS, İç denetim, Kalibrasyon, Takvim, Performans,
// Ayarlar) sekme olarak çizer ve görünümleri `/denetim-hazirlik/yeni` altında açar (1392 a). İkinci menü tek maddedir.
// Çerçeveli düzen (CNC ve Finans gibi): içerik alanı boşluksuzdur ve tam ekran düğmesi durur; ekran kendi kaydırmasını kurmaz,
// taşan içeriği içerik alanı kaydırır.
export const DENETIM_HAZIRLIK_SAYFALARI = [
  { yol: '/denetim-hazirlik', islem: 'sayfa.denetim-hazirlik', baslik: 'Denetim', simge: 'search', grup: 'Kalite', sira: 20 },
] as const satisfies readonly SayfaTanimi[];

export const DENETIM_HAZIRLIK_IKINCI_MENU = {
  kok: '/denetim-hazirlik',
  baslik: 'Denetim',
  simge: 'search',
  cerceveli: true,
  gruplar: [{ maddeler: [{ anahtar: 'ana-sayfa', baslik: 'Denetim', yol: '/denetim-hazirlik', simge: 'search', islem: 'sayfa.denetim-hazirlik' }] }],
} as const satisfies IkinciMenuTanimi;
