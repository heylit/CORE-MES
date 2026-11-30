import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Ortak Formlar (4016): şirket formları tek kütüphanede. Kalite grubunda: formlar kalite yönetim sisteminin dokümanlarıdır.
// Şablon tasarımı burada değil, Sistem Ayarları > Formlar'dadır (yalnız yönetici).
export const FORMLAR_SAYFALARI = [
  { yol: '/formlar', islem: 'sayfa.formlar', baslik: 'Formlar', simge: 'grid', grup: 'Kalite', sira: 40 },
] as const satisfies readonly SayfaTanimi[];

export const FORMLAR_IKINCI_MENU = {
  kok: '/formlar',
  baslik: 'Formlar',
  simge: 'grid',
  gruplar: [
    { maddeler: [
      { anahtar: 'sablonlar', baslik: 'Formlar', yol: '/formlar', simge: 'grid', islem: 'sayfa.formlar' },
      { anahtar: 'kayitlar', baslik: 'Kayıtlar', yol: '/formlar/kayitlar', simge: 'list', islem: 'sayfa.formlar' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
