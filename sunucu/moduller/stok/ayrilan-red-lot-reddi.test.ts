// 5717: hatalı ayrılan parça, ayrılmadan önce lotuyla birlikte reddedilmişse zaten kırmızıdır; kararı "red" olunca lotun sağlamından bir daha
// alınmaz. Yalnız serbest olan payı kırmızı olur. Veriler uydurmadır (ORN-).
import { describe, test } from 'node:test';
import { ayiklamaOrtami, type Dizi } from './ayiklanan-lot-ortak.test.ts';

describe('reddedilmiş lottan ayrılan parçanın reddi (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { olcul } = ayiklamaOrtami('stok_ayrilan_red_lot_reddi');
  const DIZILER: Record<string, readonly Dizi[]> = {
    'zaten kırmızı olan parça bir kez sayılır, "bulunamadı" denmez': [
      ['R8 H3 dR3', '0/0/8'], ['R8 H8 dR8', '0/0/8'], ['R8 H3 K5 dR3', '5/0/3 5'], ['R8 H3 K8 dR3', '5/0/3 5'], ['R8 H3 dR3 K5', '5/0/3 5'],
    ],
    'birden çok kayıt, bir kısmına karar': [
      ['R8 H3 H2 dR3 dR2 K3', '3/0/5 3'], ['R8 H3 H2 K3 dR3 dR2', '3/0/5 3'], ['R8 H3 H2 K3 dK3 dR2', '6/0/2 3'], ['R8 H3 K5 dR2k dR1', '5/0/3 5'], ['R8 H3 K5 dR2k dK1', '6/0/2 5'],
    ],
    'serbest olan payı kırmızı olur': [
      ['H3 dR3', '5/0/3'], ['H3 R5 K5 dR3', '5/0/3 5'], ['H3 R5 dR3 K5', '5/0/3 5'], ['R8 K8 H3 dR3', '5/0/3 8'], ['R8 H3 K5 H2 dR3 dR2', '3/0/5 5'],
    ],
    'karardan sonraki kabul reddedilen parçayı bırakmaz': [
      ['R8 H3 dR3 K8', '5/0/3 5'], ['R8 H2 dR2 H2 dK2 K4', '6/0/2 4'], ['R4 H2 dR2 K4', { acik: '6/0/2 4', kapali: '6/0/2 2' }], ['R4 H2 K4 dR2', { acik: '6/0/2 4', kapali: '6/0/2 2' }],
    ],
    'reddedilen parça hurdaya çıktıysa kabul kalanın hepsini bırakır': [
      ['R8 H3 dR3 E3 K5', '5/0/0 5'], ['R8 H3 dR3 E1 K5', '5/0/2 5'], ['R8 C3 H3 dR3 K2', '2/0/3 2'],
    ],
  };
  for (const [ad, diziler] of Object.entries(DIZILER)) for (const lotlu of [true, false]) for (const d of diziler) test(`${ad}: ${d[0]} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, () => olcul(lotlu, d));
});
