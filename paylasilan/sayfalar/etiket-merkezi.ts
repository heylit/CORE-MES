import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const ETIKET_MERKEZI_SAYFALARI = [
  { yol: '/etiket-merkezi', islem: 'sayfa.etiket-merkezi', baslik: 'Etiket Merkezi', simge: 'printer', grup: 'Stok', sira: 40 },
] as const satisfies readonly SayfaTanimi[];

// 4871: bulma, basma ve geçmiş tek sayfadadır; ikinci madde bu cihazın yazıcıları ve yazıcı tanımlarıdır.
export const ETIKET_MERKEZI_IKINCI_MENU = {
  kok: '/etiket-merkezi',
  baslik: 'Etiket Merkezi',
  simge: 'printer',
  gruplar: [
    { maddeler: [
      { anahtar: 'bas', baslik: 'Etiket bas', yol: '/etiket-merkezi', simge: 'printer', islem: 'sayfa.etiket-merkezi' },
      { anahtar: 'yazicilar', baslik: 'Yazıcılar', yol: '/etiket-merkezi/yazicilar', simge: 'cpu', islem: 'etiket-merkezi.yazici-yaz', veya: ['etiket-merkezi.oku'] },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
