import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const BELGE_MERKEZI_SAYFALARI = [
  { yol: '/cizimler', islem: 'sayfa.cizimler', baslik: 'Çizim Merkezi', simge: 'fit', grup: 'Tanımlar', sira: 50 },
] as const satisfies readonly SayfaTanimi[];

// Belge türleri menü maddesi değil listenin süzgecidir (5361). Sayaç etkin belge sayısıdır.
export const BELGE_MERKEZI_IKINCI_MENU = {
  kok: '/cizimler',
  baslik: 'Çizim Merkezi',
  simge: 'fit',
  sayacUcu: '/cizimler/menu-sayaclari',
  gruplar: [
    { maddeler: [
      { anahtar: 'tumu', baslik: 'Belgeler', yol: '/cizimler', simge: 'list', islem: 'sayfa.cizimler' },
      // CNC Kurulum Motoru'nun makineleri burada istasyonla eşleştirilir (ekranı cnc-kurulum modülündedir); eşleştirme yazmadır.
      { anahtar: 'cnc-makineleri', baslik: 'CNC makineleri', yol: '/cizimler/cnc-makineleri', simge: 'rotate', islem: 'belge-merkezi.yaz' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
