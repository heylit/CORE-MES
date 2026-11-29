import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const PROSES_SAYFALARI = [
  { yol: '/proses', islem: 'sayfa.proses', baslik: 'Proses', simge: 'next', grup: 'Üretim', sira: 45 },
] as const satisfies readonly SayfaTanimi[];

// 3923: pano girişte; PFMEA ve NC/CAM kendi sayfalarına sonraki dilimlerde taşınır.
export const PROSES_IKINCI_MENU = {
  kok: '/proses',
  baslik: 'Proses',
  simge: 'next',
  gruplar: [
    { maddeler: [
      { anahtar: 'pano', baslik: 'Proses panosu', yol: '/proses', simge: 'grid', islem: 'proses.oku' },
      { anahtar: 'parca', baslik: 'Parça dosyası', yol: '/proses/parca', simge: 'file', islem: 'proses.oku' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
