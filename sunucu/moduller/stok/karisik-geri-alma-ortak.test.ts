import { type DagitimSirasi } from './dagitilan-elle-fazlasi-ortak.test.ts';

// 5285: partilere dağıtılmış işte birden çok parti fazla sayım yazar, sonra hepsi düzeltir. Sıra yazımı dagitilan-elle-fazlasi-ortak'tadır; adım
// başlayınca partinin bir parçası sayılmıştır. Partiler 2 ve 3 parçayken A 3, B 4 sayar; ikisi de adedine iner.
const IKI_FAZLA = { partiler: [2, 3] };
export const KARISIK_SIRALAR: readonly DagitimSirasi[] = [
  { ...IKI_FAZLA, ad: 'ikisi de geri alır, sonra birinin hatalısı hurda', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 Ah AH1 A| B|' },
  { ...IKI_FAZLA, ad: 'geri alma ters sırada', sira: 'A+1 A+1 B+2 B+1 B-1 A-1 A-1 Ah AH1 A| B|' },
  { ...IKI_FAZLA, ad: 'hurda kararı öteki partinin geri almasından önce', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 Ah AH1 B-1 A| B|' },
  { ...IKI_FAZLA, ad: 'hatalı kabul edilir', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 Ah AK1 A| B|' },
  { ...IKI_FAZLA, ad: 'hatalı geri almadan önce ayrılır, sonra kabul edilir', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 Ah B-1 AK1 A| B|' },
  { ...IKI_FAZLA, ad: "hatalı rework'e gider", sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 Ah AR1 AT1 A| B|' },
  { ...IKI_FAZLA, ad: 'fazla hurda sayımıdır', sira: 'B+1h A+1 A+1 B+1 B+1 A-1 A-1 B-1h Ah AH1 A| B|' },
  { ...IKI_FAZLA, ad: 'hurda yerine parça yeniden sayılır', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 A+1 A| B|' },
  { ...IKI_FAZLA, ad: 'öteki parti yeniden sayıp yeniden geri alır', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 B+1 B-1 Ah AH1 A| B|' },
  { ad: 'azaltan partinin kendi hatalısı karar bekler', partiler: [2, 3], sira: 'Bh A+1 A+1 B+1 B+1 A-1 A-1 B-1 Ah AH1 BH1 A| B|' },
  { ad: 'üç parti, biri eksik kalır', partiler: [2, 1, 2], sira: 'A+1 A+1 B+1 C+1 C+1 A-1 A-1 B-1 C-1 Ah AH1 A| B| C|' },
  { ad: 'üç parti, ikisi eksik kalır', partiler: [2, 2, 3], sira: 'A+1 A+1 B+1 B+1 C+2 C+2 A-1 A-1 B-1 B-1 C-2 Ah Bh AH1 BH1 A| B| C|' },
  { ...IKI_FAZLA, ad: 'partiler ayrı istasyonda', ayriIstasyon: true, sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 Ah AH1 A| B|' },
  { ...IKI_FAZLA, ad: 'ayrı istasyonda aynı anda geri alırlar', ayriIstasyon: true, sira: 'A+1 A+1 B+2 B+1 A-1 A-1~B-1 Ah AH1 A| B|' },
  { ...IKI_FAZLA, ad: 'aynı istasyonda aynı anda geri alırlar', sira: 'A+1 A+1 B+2 B+1 A-1 B-1~A-1 Ah AH1 A| B|' },
];
// Partiler adımın gelen parçasını kendileri yapmamıştır: önceki adım bölünmeden yapılmıştır.
export const ARA_ADIM_SIRALARI: readonly DagitimSirasi[] = [
  { ...IKI_FAZLA, op: 20, ad: 'ara adımda ikisi de geri alır, sonra birinin hatalısı hurda', sira: 'A+1 A+1 B+2 B+1 A-1 A-1 B-1 Ah AH1 A| B|' },
  { ...IKI_FAZLA, op: 20, ad: 'ara adımda fazla hurda sayımıdır', sira: 'B+1h A+1 A+1 B+1 B+1 A-1 A-1 B-1h Ah AH1 A| B|' },
  { op: 20, ad: 'ara adımda azaltan partinin kendi hatalısı karar bekler', partiler: [2, 3], sira: 'Bh A+1 A+1 B+1 B+1 A-1 A-1 B-1 Ah AH1 BH1 A| B|' },
];
// Ayrılan okunur: kural yalnız eksik olana ve yalnız fazlayı geçirir.
export const AYRILAN_SIRALARI: readonly DagitimSirasi[] = [
  { ad: 'fazla, parçası eksik kalan partiye geçer', partiler: [2, 3], sira: 'A+1 A+1 B+2 B+1 A-1 A-1 ? B-1 ? A+1 A| B|', ayrilan: [[0, 0], [5, 0]] },
  { ad: 'yalnız bir parti fazla yazıp düzeltir', partiler: [2, 3], sira: 'A+1 A+1 ? A-1 ? B+2 A| B|', ayrilan: [[0, 10], [0, 10]] },
  { ad: 'adımını eksik sayıyla bitirmiş partiye geçmez', partiler: [2, 3], sira: 'A| B+2 B+1 B-1 ? B|', ayrilan: [[0, 5]], parca: [5] },
  { ad: 'kesirli kiloda binde bir de kalmaz', birim: '1.6666', partiler: [2, 1, 2], sira: 'A+1 A+1 B+1 C+1 C+1 A-1 A-1 B-1 ? C-1 ? Ah AH1 A| B| C|', ayrilan: [[0.001, 0, 0], [1.667, 0, 0]] },
  { ad: 'önceki adımını yapmamış partiye geçmez', partiler: [2, 2, 3], onceki: [null, 2, 3], sira: 'B+1 B+1 C+2 C+1 B-1 B-1 ? C-1 ? Ab A+1 B+1 A| B| C|', ayrilan: [[0, 0, 0], [0, 5, 0]] },
];
// Hatalının elle verilene düşmeyen parçası partisinde ayrılı durur. Düz rotada elle verilen partilere bölünür, partide ayrılı parça durmaz.
export const PARTIDE_DURAN: readonly DagitimSirasi[] = [
  { ad: 'karar bekleyen hatalının partide duran parçası geçmez', elle: '12', partiler: [3, 3], sira: 'Ah Ah A+1 Bh B+1 A-1 ? A+1 A-1 B-1 AH1 AK2 BH1 B+1 A| B|', ayrilan: [[5, 0]] },
];
