import { type DagitimSirasi } from './dagitilan-elle-fazlasi-ortak.test.ts';

// 5292: partilerin son adımı başka istasyonda, parçalar önceki adımın istasyonunda duruyor ve teslim alınmadan sayılıyor. Bir partinin parçası
// hatalı ayrılıp kapanınca öteki partinin parçası eski istasyonda artı, yenisinde eksi kalmamalı. Sıra yazımı dagitilan-elle-fazlasi-ortak'tadır;
// parca artı ve eksiyi ayrı gösterir: toplamı doğru, yeri yanlış parça [-5, 5] çıkar.
const AYRI = { partiler: [3, 2], ayriIstasyon: true } as const satisfies Partial<DagitimSirasi>;
const ikili = (ek: Omit<DagitimSirasi, 'partiler'>): DagitimSirasi => ({ ...AYRI, partiler: [...AYRI.partiler], ...ek });
export const TESLIMSIZ_SIRALARI: readonly DagitimSirasi[] = [
  ikili({ ad: 'hatalı hurda', sira: 'Ah AH1 A+1 A| B+1 B|' }),
  ikili({ ad: 'hatalı kabul', sira: 'Ah AK1 A+1 A| B+1 B|' }),
  ikili({ ad: "hatalı rework'te sayılır", sira: 'Ah AR1 AT1 A+1 A| B+1 B|' }),
  ikili({ ad: 'karar en son', sira: 'Ah A+1 A| B+1 B| AH1' }),
  ikili({ ad: 'karar ile öteki partinin sayımı aynı anda', sira: 'Ah A+1 AH1~B+1 A| B|' }),
  ikili({ ad: 'iptal edilen hatalının yerine yenisi', sira: 'Ah A+1 AX1 Ah AH2 A| B+1 B|' }),
  { partiler: [3, 3], ayriIstasyon: true, ad: 'iki partide karar aynı anda', sira: 'Ah Bh AH1~BH1 A+1 A| B+1 B|' },
  { partiler: [3, 2, 1], ayriIstasyon: true, ad: 'üç parti, ikisinde hatalı', sira: 'Ah AH1 Bh BH1 A+1 A| B| C|' },
  { partiler: [3, 2, 1], ayriIstasyon: true, ad: 'üç parti, ters sırada biter', sira: 'Ah AH1 Bh BH1 C| B| A+1 A|' },
];
// Parçanın hepsi, bir partininki ya da yarısı teslim edilmiş.
export const TESLIM_SIRALARI: readonly DagitimSirasi[] = [
  ikili({ ad: 'iki parti de teslim almış', sira: 'AG2 AL BG1 BL Ah AH1 A+1 A| B+1 B|' }),
  ikili({ ad: 'yalnız ayıran parti teslim almış', sira: 'AG2 AL Ah AH1 A+1 A| B+1 B|' }),
  ikili({ ad: 'yalnız öteki parti teslim almış', sira: 'BG1 BL Ah AH1 A+1 A| B+1 B|' }),
  ikili({ ad: 'yoldaki parça işin sonunda teslim alınır, karar ondan sonra', sira: 'AG2 Ah A+1 A| B+1 B| AL AH1' }),
];
// Payından fazla sayan partinin eksisi kendisindedir; önceki istasyonda duran başka işin parçası (20 kg) yerinde kalır.
export const FAZLA_SIRALARI: readonly DagitimSirasi[] = [
  { partiler: [3, 2], tasinan: [0], baskaIs: 20, ad: 'eski istasyondaki parti fazla sayar', sira: 'Bh BH1 B+1 Ah AH1 A+1 A| B|', parca: [-5, 20] },
  { partiler: [3, 2], tasinan: [1], baskaIs: 20, ad: 'eski istasyondaki parti hatalısından sonra fazla sayar', sira: 'Ah AH1 A+2 B+1 B| A|', parca: [-5, 20] },
  { partiler: [3, 2, 2], tasinan: [0, 2], baskaIs: 20, ad: 'üç partide bir fazla iki kardeşten bir kez düşer', sira: 'B+2 B| A+2 A| C+1 C|', parca: [-5, 20] },
];
