import type { YoldaSirasi } from './yoldaki-parca-ortak.test.ts';

// 5309: bölünmüş işte bir parti adedini aşan hurda sayar, kardeşi eksik biter; yeni istasyonda serbest hammadde de durur. Fazla hurda önce hammaddeden
// düşer, bütün partiler kapanınca kardeşin kalan parçasından düşülür ve hammadde döner. Sıra yazımı yoldaki-parca-ortak'tadır.
const IKI = { partiler: [2, 2], ham: 3 };
const UC = { partiler: [3, 2, 2], ham: 3 };
const YOLDAN = 'AG2 BG2 L';
const K1 = `${YOLDAN} Ab A+1 A+1h A| Bb B|`;
export const TAKAS_SIRALARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'biri fazla hurda sayar, kardeşi eksik biter', sira: `${YOLDAN} Ab A+1 A+1h A| Bb ? B|`, ara: [[0, 1, 0]], hamAra: [-1] },
  { ...IKI, ad: 'kardeşi önce eksik biter', sira: `${YOLDAN} Bb B| Ab A+1 A+1h A|` },
  { ...IKI, ad: 'kardeşi tam sayar', sira: `${YOLDAN} Ab A+1 A+1h A| Bb B+1 B|`, hamSon: -1 },
  { ...IKI, ad: 'iki fazla hurdanın biri kardeşin parçasıdır', sira: `${YOLDAN} Ab A+1 A+1h A+1h A| Bb B|`, hamSon: -1 },
  { ...UC, ad: 'iki kardeş de eksik biter', sira: 'AG3 BG2 CG2 L Ab A+2 A+1h A+1h A| Bb B| Cb ? C|', ara: [[0, 2, 0]], hamAra: [-2] },
  { ...UC, ad: 'açık kardeşi parçasını sonra sayar', sira: 'AG3 BG2 CG2 L Ab A+2 A+1h A| Bb B| Cb ? C+2 C|', ara: [[0, 2, 0]], hamAra: [-1], hamSon: -1 },
  { ...IKI, ad: 'hurda bittikten sonra düzeltilir', sira: `${K1} Adh`, son: [0, 1, 0], kalan: 1 },
  { ...IKI, hamAyrili: true, ad: 'iki fazla hurdanın biri düzeltilir', sira: `${YOLDAN} Ab A+1 A+1h A+1h A| Bb B| Adh` },
  { ...IKI, ad: 'kardeşi yeniden açılıp tamamlar', sira: `${K1} ? B< ? B+1 B|`, ara: [[0, 0, 0], [0, 1, 0]], hamAra: [0, -1], hamSon: -1 },
  { ...UC, ad: 'iki kardeşten biri yeniden açılır, yalnız onun parçası döner', sira: 'AG3 BG2 CG2 L Ab A+2 A+1h A+1h A| Bb B| Cb C| B< ? B|', ara: [[0, 1, 0]], hamAra: [-1] },
  { ...IKI, ad: 'kardeşi yeniden açılıp sayım girmeden biter', sira: `${K1} B< B| B< ? B|`, ara: [[0, 1, 0]], hamAra: [-1] },
  { ...IKI, ad: 'kardeşi Durdur ayarında yeniden açılıp tamamlar', sira: `${K1} Y B< B+1 B|`, hamSon: -1 },
  { partiler: [2, 2], ham: 1, ad: 'dönen hammadde başka işe ayrılmışken kardeşi yeniden açılır', sira: `${K1} P Y B< ? B+1 B|`, ara: [[0, 1, 0]], hamAra: [-1], hamSon: -1 },
  { ...IKI, ad: 'kardeşi sayım girmeden iptal edilir', sira: `${YOLDAN} Ab A+1 A+1h A+1h A| ? BI`, ara: [[0, 2, 0]], hamAra: [-2] },
  { ...IKI, ad: 'biten işte sağlam düzeltilir', sira: `${K1} Ads`, son: [0, 1, 0], kalan: 1 },
  { ...IKI, ad: 'kardeşi tam saymışken sağlam düzeltilir', sira: `${YOLDAN} Ab A+1 A+1h A| Bb B+1 B| Ads` },
  { ...IKI, ad: 'kardeşi tam saymışken onun sağlamı düzeltilir', sira: `${YOLDAN} Ab A+1 A+1h A| Bb B+1 B| Bds` },
  { ...IKI, ad: 'fazlası hem sağlam hem hurdadır', sira: `${YOLDAN} Ab A+2 A+1h A| Bb B|`, hamSon: -1 },
  { ...IKI, ad: 'ikisi aynı anda biter', sira: `${YOLDAN} Ab A+1 A+1h Bb A|~B|` },
  { ...IKI, ad: 'kardeşinin parçası biten işlerden sonra teslim alınır', sira: 'AG2 L BG2 Ab A+1 A+1h A| Bb B| ? L', ara: [[2, -1, 0]], hamAra: [-1] },
  { ...IKI, ayri: true, ad: 'partiler ayrı istasyonda', sira: K1 },
  { ...IKI, lotlu: true, ad: 'partilerin lotu ayrı', sira: K1 },
  { ...IKI, hamLotlu: true, ad: 'hammadde üç ayrı lotta', sira: K1 },
  { partiler: [3, 2, 2], ham: 2, hamLotlu: true, ad: 'iki lotun ikisi de döner', sira: 'AG3 BG2 CG2 L Ab A+2 A+1h A+1h A| Bb B| Cb ? C|', ara: [[0, 2, 0]], hamAra: [-2] },
  { ...IKI, birim: '1.6666', ad: 'kesirli ağırlıkta', sira: K1 },
  { ...IKI, ad: 'arada hammadde sayılmış, farkı onay bekler', sira: `${YOLDAN} Ab A+1 A+1h A| C Bb B| ? V`, ara: [[0, 1, 0]], hamAra: [-1], son: [0, 1, 0], hamSon: -2 },
  { ...IKI, ad: 'arada hammadde sayılmış, farkı onaylanmış', sira: `${YOLDAN} Ab A+1 A+1h A| C V Bb B|`, son: [0, 1, 0], hamSon: -2 },
  { ...IKI, ad: 'arada sayılmış, sonra hurdanın biri geri alınmış', sira: `${YOLDAN} Ab A+1 A+2h C V A-1h A| Bb B|`, son: [0, 1, 0], hamSon: -2 },
  { ...IKI, ad: 'hurdanın biri geri alınmış, sayım farkı onay bekler', sira: `${YOLDAN} Ab A+1 A+2h C A-1h A| Bb B| V`, son: [0, 1, 0], hamSon: -2 },
  { ...IKI, ayri: true, ad: 'partiler ayrı istasyonda, hurdanın yerinde hammadde sayılmış', sira: `${YOLDAN} Ab A+1 A+1h A| C V Bb B|`, son: [0, 1, 0], hamSon: -2 },
  { ...IKI, ad: 'hammadde hurdadan önce sayılmış', sira: `${YOLDAN} Ab C V A+1 A+1h A| Bb B|`, hamSon: -1 },
];
// Karar bekleyen hatalının parçası kardeşin hurdasına verilmez.
export const TAKAS_KARARLARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'kardeşin hatalısı karar bekler, sonra hurda', sira: `${YOLDAN} Ab A+1 A+1h A| Bb Bh B| ? BH`, ara: [[0, 1, 0]], hamAra: [-1], hamSon: -1 },
  { ...IKI, ad: 'kardeşin hatalısı karar bekler, sonra kabul', sira: `${YOLDAN} Ab A+1 A+1h A| Bb Bh B| ? BK`, ara: [[0, 1, 0]], hamAra: [-1], hamSon: -1 },
  { ...IKI, ad: "kardeşin hatalısı karar bekler, sonra rework'te sayılır", sira: `${YOLDAN} Ab A+1 A+1h A| Bb Bh B| ? BR`, ara: [[0, 1, 0]], hamAra: [-1], hamSon: -1 },
  { ...IKI, ad: 'fazlası hatalı ayrılıp hurda olur', sira: `${YOLDAN} Ab Ah A+1 AH A| Bb B|` },
];
// Hammadde istasyonda değilse fazla hurda ondan düşmez: 5300'ün sonucu değişmez.
export const HAMSIZ: readonly YoldaSirasi[] = [{ partiler: [2, 2], ad: 'istasyonda hammadde yok', sira: K1 }];
