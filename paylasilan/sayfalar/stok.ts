import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const STOK_SAYFALARI = [
  { yol: '/stok', islem: 'sayfa.stok', baslik: 'Stok Merkezi', simge: 'box', grup: 'Stok', sira: 10 },
] as const satisfies readonly SayfaTanimi[];

// İkinci menü veridir; kabuk çizer ve kullanıcının işlemlerine göre süzer (K6). Herkese açık okuma maddeleri sayfanın
// kendi işlemini taşır.
export const STOK_IKINCI_MENU = {
  kok: '/stok',
  baslik: 'Stok Merkezi',
  simge: 'box',
  sayacUcu: '/stok/menu-sayaclari',
  gruplar: [
    {
      maddeler: [
        // 4470: Stok Merkezi uc sayfadir; 4620 (karar a) dorduncu sayfa olarak Uretim lotlari'ni ekler. Mal kabul, sevk, transfer, istek, sayim ve belgeler Isler'in satirlarindan ve
        // basligindan acilir; olcuyle arama Malzemeler'in sekmesidir (satin alma ve plan da gorur); ayarlar Sistem Ayarlari'ndadir.
        { anahtar: 'is-kutusu', baslik: 'İşler', yol: '/stok', simge: 'list', islem: 'sayfa.stok' },
        { anahtar: 'uretim-emri-isleri', baslik: 'Üretim emri işleri', yol: '/stok/uretim-emri-isleri', simge: 'route', islem: 'sayfa.stok' },
        { anahtar: 'malzemeler', baslik: 'Malzemeler', yol: '/stok/malzemeler', simge: 'layers', islem: 'sayfa.stok', veya: ['satin-alma.yaz', 'plan.yaz'] },
        { anahtar: 'depo', baslik: 'Depo ve konumlar', yol: '/stok/depo', simge: 'cube', islem: 'sayfa.stok' },
        { anahtar: 'uretim-lotlari', baslik: 'Üretim lotları', yol: '/stok/uretim-lotlari', simge: 'route', islem: 'sayfa.stok' },
      ],
    },
  ],
} as const satisfies IkinciMenuTanimi;
