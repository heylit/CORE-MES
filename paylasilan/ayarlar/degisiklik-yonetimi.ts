import type { AyarTanimi } from '../ayar-tanimi.ts';

// 4952: değişiklik emri olmadan yürürlüğe giren revizyonda ne olur. Kurulumda hepsi geçer (kullanıcı 24.12); yönetici türleri tek tek değiştirir.
const YURURLUK_KIPLERI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'uyar', etiket: 'Uyarır' }, { deger: 'gec', etiket: 'Geçer' }];
const yururluk = { modul: 'degisiklik-yonetimi', tur: 'secim', varsayilan: 'gec', secenekler: YURURLUK_KIPLERI } as const;

export const DEGISIKLIK_YONETIMI_AYARLARI = {
  'degisiklik-yonetimi.yururluk-teknik-resim': { ...yururluk, baslik: 'Teknik resim revizyonu', aciklama: 'Parçanın ilk teknik resmi sayılmaz.' },
  'degisiklik-yonetimi.yururluk-rota-operasyon': { ...yururluk, baslik: 'Rota revizyonu: operasyon, sıra ya da tezgâh değişti', aciklama: 'Yalnız Standart rota; süre ve açıklama dışında bir şey değiştiyse.' },
  'degisiklik-yonetimi.yururluk-rota-sure': { ...yururluk, baslik: 'Rota revizyonu: yalnız süre ya da açıklama değişti', aciklama: 'Yalnız Standart rota.' },
  'degisiklik-yonetimi.yururluk-nc-programi': { ...yururluk, baslik: 'NC programı', aciklama: 'Yalnız parçanın kayıtlı konfigürasyonunda olan program.' },
  'degisiklik-yonetimi.yururluk-pfmea': { ...yururluk, baslik: 'PFMEA yayını', aciklama: 'Yalnız parçanın kayıtlı konfigürasyonunda PFMEA varsa.' },
  'degisiklik-yonetimi.yururluk-kontrol-plani': { ...yururluk, baslik: 'Kontrol planı yayını', aciklama: 'Yalnız parçanın kayıtlı konfigürasyonunda kontrol planı varsa.' },
  'degisiklik-yonetimi.yururluk-markalama': { ...yururluk, baslik: 'Markalama tanımı', aciklama: 'Yalnız parçanın kayıtlı konfigürasyonunda olan tanım.' },
} as const satisfies Record<string, AyarTanimi>;
