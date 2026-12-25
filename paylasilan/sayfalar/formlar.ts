import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Ortak Formlar (4016, 4886): şirket formları, prosedür ve talimatlar tek kütüphanede; sayaç gözden geçirme günü geçen belgelerdir. Kalite grubunda: formlar kalite yönetim sisteminin dokümanlarıdır.
// Şablon tasarımı burada değil, Sistem Ayarları > Formlar'dadır (yalnız yönetici).
export const FORMLAR_SAYFALARI = [
  { yol: '/formlar', islem: 'sayfa.formlar', baslik: 'Formlar ve Belgeler', simge: 'grid', grup: 'Kalite', sira: 40, telefondaAcik: ['/formlar/belge'] },
] as const satisfies readonly SayfaTanimi[];

export const FORMLAR_IKINCI_MENU = {
  kok: '/formlar',
  baslik: 'Formlar ve Belgeler',
  simge: 'grid',
  sayacUcu: '/yonetim-belgeleri/menu-sayaclari',
  gruplar: [
    { maddeler: [
      { anahtar: 'sablonlar', baslik: 'Formlar ve Belgeler', yol: '/formlar', simge: 'grid', islem: 'sayfa.formlar' },
      { anahtar: 'kayitlar', baslik: 'Kayıtlar', yol: '/formlar/kayitlar', simge: 'list', islem: 'sayfa.formlar' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
