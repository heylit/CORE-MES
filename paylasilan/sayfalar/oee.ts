import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const OEE_SAYFALARI = [
  { yol: '/oee', islem: 'sayfa.oee', baslik: 'OEE', simge: 'bolt', grup: 'Üretim', sira: 60 },
] as const satisfies readonly SayfaTanimi[];

// Tek bölüm (4084): iş merkezi, istasyon ve makine aynı sayfada; tablo Görünüm menüsünden iş merkezine ya da istasyona göre gruplanır.
export const OEE_IKINCI_MENU = {
  kok: '/oee',
  baslik: 'OEE',
  simge: 'gauge',
  gruplar: [
    { maddeler: [
      { anahtar: 'ozet', baslik: 'Makine ve iş merkezi', yol: '/oee', simge: 'chart', islem: 'oee.oku' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
