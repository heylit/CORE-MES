import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K komutu: genel arama sayfayı yalnız adıyla bulur; eski adını ("Denetim Hazırlığı", 4881) ve standart adlarını yazan da ulaşsın.
export const komutlar: readonly Komut[] = [
  {
    anahtar: 'denetim-ac', sira: 10, baslik: 'Denetimleri aç', aciklama: 'Denetim: ISO 9001, AS9100, EYDEP ve iç denetimler.',
    sozcukler: ['denetim hazırlığı', 'iso 9001', 'as9100', 'eydep', 'iç denetim', 'bulgu', 'saha kontrolü'], simge: 'search', yol: '/denetim-hazirlik', islem: 'sayfa.denetim-hazirlik',
  },
];
