import { DUSULMEDI, type YoldaSirasi } from './yoldaki-parca-ortak.test.ts';

// 5300: bir parti adedini aşan sayım yapar, kardeşi o kadar az sayar. Parçaların hepsi istasyondadır ("AG2 BG2 L"); sıra yazımı yoldaki-parca-ortak'tadır.
// Beklenen üç rotada aynıdır: aşan sayı istasyonda eksiye yazılır, kardeşin bıraktığı parça onu kapatır; kardeş de tam saydıysa eksi açık kalır.
const IKI = { partiler: [2, 2] };
const UC = { partiler: [2, 3] };
const HATALI = { partiler: [3, 2] };
export const ASAN_SIRALARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'biri fazla, kardeşi eksik sayar', sira: 'AG2 BG2 L Ab A+2 ? A| Bb B|', ara: [[0, 1, 0]] },
  { ...IKI, ad: 'ikisi birden açıkken biri fazla sayar', sira: 'AG2 BG2 L Ab Bb A+2 ? A| B|', ara: [[0, 0, 0]] },
  { ...IKI, ad: 'biri eksik biter, sonra kardeşi fazla sayar', sira: 'AG2 BG2 L Ab A| Bb B+2 ? B|', ara: [[0, 0, 0]] },
  { partiler: [3, 2, 2], ad: 'üç partide iki fazla', sira: 'AG3 BG2 CG2 L Ab A+4 ? A| Bb B| Cb C|', ara: [[0, 2, 0]] },
  { ...IKI, ad: 'kardeşi tam sayar, olmayan parça eksi kalır', sira: 'AG2 BG2 L Ab A+2 ? A| Bb B+1 ? B|', ara: [[0, 1, 0], [0, -1, 0]], eksik: 1 },
  { ...IKI, ad: 'eksi açıkken kardeşi Durdur ayarında tam sayar', sira: 'AG2 BG2 L Ab A+2 A| Y Bb B+1 ? B|', ara: [[0, -1, 0]], eksik: 1 },
  { ...IKI, ad: 'fazla kardeşten önce geri alınır', sira: 'AG2 BG2 L Ab A+2 ? A-1 ? A| Bb B+1 B|', ara: [[0, 1, 0], [0, 2, 0]] },
  { ...IKI, ad: 'fazla kardeşten sonra geri alınır', sira: 'AG2 BG2 L Ab Bb A+2 B+1 ? A-1 ? A| B|', ara: [[0, -1, 0], [0, 0, 0]] },
  { ...IKI, ad: 'fazla, kardeşi eksik bitince geri alınır, kardeşi yeniden açılıp tamamlar', sira: 'AG2 BG2 L Ab Bb A+2 B| ? A-1 ? B< B+1 B| A|', ara: [[0, 0, 0], [0, 1, 0]] },
  { ...IKI, ad: 'kardeşi eksik bitip yeniden açılarak tamamlar, sonra fazla geri alınır', sira: 'AG2 BG2 L Ab A+2 Bb B| ? B< B+1 ? A-1 ? A| B|', ara: [[0, 0, 0], [0, -1, 0], [0, 0, 0]] },
  { ...UC, ad: 'iki fazla, kardeşi yeniden açılarak tamamlayınca geri alınır', sira: 'AG2 BG3 L Ab A+3 Bb B| B< B+2 ? A-2 ? A| B|', ara: [[0, -2, 0], [0, 0, 0]] },
  { ...IKI, ad: 'kardeşi tam saymışken fazla sayılır, kardeşinki geri alınır', sira: 'AG2 BG2 L Ab A+1 Bb B+1 A+1 ? B-1 ? A| B|', ara: [[0, -1, 0], [0, 0, 0]] },
  { ...IKI, ad: 'kardeşi tam saymışken fazla sayılır, kardeşin hurdası geri alınır', sira: 'AG2 BG2 L Bb B+1h Ab A+2 ? B-1h ? A| B|', ara: [[0, -1, 0], [0, 0, 0]] },
  { ...IKI, ad: 'kardeşi bitmişken fazla sayılır', sira: 'AG2 BG2 L Bb B+1 B| Ab A+1 ? A+1 A|', ara: [[0, 0, 0]], eksik: 1 },
  { ...IKI, ad: 'fazla bütün stoğu aşar, sonra düzeltilir', sira: 'AG2 BG2 L Ab Bb A+4 ? B+1 ? A-3 ? A| B|', ara: [[0, -2, 0], [0, -3, 0], [0, 0, 0]] },
  { ...IKI, birim: '1.6666', ad: 'kesirli ağırlıkta fazla sayılır, geri alınıp yeniden yazılır', sira: 'AG2 BG2 L Ab A+2 ? A-1 ? A+1 A| Bb B|', ara: [[0, 1, 0], [0, 2, 0]] },
  { ...UC, ad: 'iki fazladan biri geri alınır', sira: 'AG2 BG3 L Ab A+3 ? A-1 ? A| Bb B+1 B|', ara: [[0, 1, 0], [0, 2, 0]] },
  { ...IKI, ad: 'hurda sayımından sonra fazla sayar', sira: 'AG2 BG2 L Ab A+1h A+1 ? A| Bb B|', ara: [[0, 1, 0]] },
  { ...IKI, ad: 'parçalar yoldayken fazla sayılır', sira: 'AG2 BG2 Ab A+2 ? A| Bb ? B| L', ara: [[4, -3, 0], [4, -4, 0]] },
  { ...UC, ad: 'fazla sayım ile kardeşin sayımı aynı anda', sira: 'AG2 BG3 L Ab Bb A+2~B+1 ? A| B|', ara: [[0, 0, 0]] },
  { ...IKI, ad: 'makineden gelen fazla yazılmaz', sira: 'AG2 BG2 L Ab A+1 A!1 ? A| Bb B+1 B|', ara: [[0, 2, 0]], yazilmaz: 'makine' },
  { ...IKI, ad: 'ayar Durdur ise fazla yazılmaz', sira: 'AG2 BG2 L Ab A+1 A!1 ? A| Bb B+1 B|', ara: [[0, 2, 0]], yazilmaz: 'durdur' },
  { ...IKI, ayri: true, karsilikli: true, ad: 'partiler ayrı istasyonda, ilki fazla sayar', sira: 'AG2 BG2 L Ab A+2 ? A| Bb B|', ara: [[0, 1, 0]] },
  { ...IKI, ayri: true, karsilikli: true, ad: 'partiler ayrı istasyonda, ikincisi fazla sayar', sira: 'AG2 BG2 L Ab A| Bb B+2 ? B|', ara: [[0, 0, 0]] },
  { ...IKI, lotlu: true, karsilikli: true, ad: 'partilerin lotu ayrı, ilki fazla sayar', sira: 'AG2 BG2 L Ab A+2 ? A| Bb B|', ara: [[0, 1, 0]] },
  { ...IKI, lotlu: true, ad: 'partilerin lotu ayrı, ikincisi fazla sayar', sira: 'AG2 BG2 L Ab A| Bb B+2 ? B|', ara: [[0, 0, 0]] },
  { partiler: [4], dort: true, kol: 2, ad: 'ayrılıp katılan kol fazla sayar', sira: 'AG2 BG2 L Bb B+2 ? B| Ab A| A=4', ara: [[0, 1, 0]] },
  { ...HATALI, dort: true, ad: 'kolu katılmış parti fazla sayar', sira: 'AG3 BG2 L A/1 Cb C| Ab A+2 ? A| Bb B| A=4 B=1', ara: [[0, 1, 0]] },
];
// 5106: elle verilenin karşıladığı fazla stoktan düşmez, eksiye de yazılmaz. İki parça elle verilenle yapılmıştır, stokta görünmez. Düz rotada elle verilen
// işin bütününden düşülür, ara değerler başkadır; bu sıralar öncüllü ve dallı rotadadır.
export const ELLE_VE_FAZLA: readonly YoldaSirasi[] = [
  { ...IKI, elle: '10', ad: 'elle malzemeli işte biri fazla, kardeşi eksik sayar', sira: 'AG1 BG1 L Ab A+2 ? A| Bb B|', ara: [[0, 1, 0]] },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte biri eksik biter, kardeşi fazla sayar', sira: 'AG1 BG1 L Ab A| Bb B+2 ? B|', ara: [[0, 0, 0]] },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte fazla geri alınır, kardeşi tam sayar', sira: 'AG1 BG1 L Ab A+2 A-1 ? A| Bb B+1 B|', ara: [[0, 1, 0]] },
  { partiler: [3, 3], elle: '10', ad: 'elle verileni de aşan fazla geri alınır: önce eksiye yazılan döner', sira: 'AG2 BG2 L Bb B+1 B| Ab A+2 A+1 A+1 A+1 ? A-1 ? A-1 ? A|', ara: [[0, -1, 0], [0, -1, 0], [0, 0, 0]] },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte parça yoldayken fazla geri alınır, teslim sonda', sira: 'AG1 BG1 Bb B+1 B| Ab A+1 A+1 A-1 A| L' },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte parça yoldayken fazla geri alınır, teslim arada', sira: 'AG1 BG1 Bb B+1 B| Ab A+1 A+1 L A-1 A|' },
  { partiler: [3, 3], elle: '10', ad: 'elle malzemeli işte parça yoldayken beş sayımın üçü geri alınır, teslim sonda', sira: 'AG2 BG2 Ab A+1 A+1 A+1 A+1 A+1 A-1 A-1 A-1 A| Bb B+1 B+1 B| L' },
  { partiler: [3, 3], elle: '10', ad: 'elle malzemeli işte parça yoldayken beş sayımın üçü geri alınır, teslim arada', sira: 'AG2 BG2 Ab A+1 A+1 A+1 A+1 A+1 A-1 L A-1 A-1 A| Bb B+1 B+1 B|' },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte biri fazla biter, kardeşi iki kez sayıp geri alır', sira: 'AG1 BG1 Ab A+1 A+1 A| Bb B+1 B-1 B+1 B-1 B| L' },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte fazla, kardeşi araya sayarken geri alınır', sira: 'AG1 BG1 L Bb B+1 B-1 B+1 Ab B+1 A+1 B| A+1 A-1 A-1 A|' },
  { ...IKI, elle: '10', ad: 'elle malzemeli işte üç sayımın ikisi geri alınıp yeniden sayılır', sira: 'AG1 BG1 L Bb B+1 B+1 B-1 B-1 B+1 B+1 B| Ab A|' },
  { partiler: [3, 3], elle: '5', ad: 'elle verilen partilere tam bölünmez: iki fazla, kardeşi saydıktan sonra geri alınır', sira: 'AG* BG* L Bb B+1 B+1 B+1 B+1 Ab A+1 A+1 A| B-1 B-1 B|' },
  { partiler: [2, 3], elle: '5', ad: 'elle verilen partilere tam bölünmez: iki fazla, kardeşin hurda kararından sonra geri alınır', sira: 'AG* BG* L Ab Ah Bb B+1 B+1 B+1 B+1 AH A| B-1 B-1 B|' },
  { partiler: [2, 3], elle: '15', ad: 'başka iş eksideyken fazla geri alınır: o eksi bu işin parçasıyla kapanmaz', sira: 'AG* BG* L Bb Ab A+1 A+1 B+1 N A-1 A| B+1 B|', son: [0, -1, 0] },
  { partiler: [2, 3], elle: '15', ad: 'başka iş eksideyken hatalısı bekleyen partinin fazlası geri alınır', sira: 'AG* BG* L Bb Ab B+1 Ah B+1 B+1 A+1 N B-1 A-1 AH A| B|', son: [0, -1, 0] },
  { partiler: [3, 3], elle: '10', ad: 'elle malzemeli işte altı parçanın dördünü biri sayar', sira: 'AG2 BG2 L Ab A+3 ? A| Bb B+1 B|', ara: [[0, 2, 0]] },
];
// Dallı rotada öteki dalın parçası burada istasyonda kalır (5300'den önce de).
export const ELLE_ONCULU: readonly YoldaSirasi[] = [
  { ...IKI, elle: '10', ad: 'elle malzemeli işte beş sayımın ikisi teslimin iki yanında geri alınır', sira: 'AG1 BG1 Bb B+1 B+1 B+1 B+1 B-1 L B-1 B| Ab A+1 A-1 A+1 A-1 A|' },
];
export const ASAN_KARARLARI: readonly YoldaSirasi[] = [
  { ...HATALI, ad: 'hatalısı olan parti fazla sayar, karar hurda', sira: 'AG3 BG2 L Ab Ah A+2 ? AH ? A| Bb B|', ara: [[0, 2, 0], [0, 1, 0]] },
  { ...HATALI, ad: 'hatalısı olan parti fazla sayar, karar kabul', sira: 'AG3 BG2 L Ab Ah A+2 ? AK ? A| Bb B|', ara: [[0, 2, 0], [0, 1, 0]] },
  { ...HATALI, ad: 'hatalısı olan parti fazla sayar, karar rework', sira: 'AG3 BG2 L Ab Ah A+2 AR ? A| Bb B|', ara: [[0, 1, 0]] },
  { ...HATALI, ad: 'karar hurda, kardeşi tam sayar', sira: 'AG3 BG2 L Ab Ah A+2 AH A| Bb B+1 B|', eksik: 1 },
  { ...HATALI, ad: 'karar kabul, kardeşi tam sayar', sira: 'AG3 BG2 L Ab Ah A+2 AK A| Bb B+1 B|', eksik: 1 },
  { ...HATALI, ad: 'karar rework, kardeşi tam sayar', sira: 'AG3 BG2 L Ab Ah A+2 AR A| Bb B+1 B|', eksik: 1 },
  { ...HATALI, ad: 'karar bitişlerden sonra', sira: 'AG3 BG2 L Ab Ah A+2 A| Bb B| AH' },
  { ...HATALI, ad: 'karardan sonra fazla geri alınır', sira: 'AG3 BG2 L Ab Ah A+2 AH A-1 ? A| Bb B+1 B|', ara: [[0, 2, 0]] },
  { ...HATALI, ad: 'fazla geri alınır, sonra karar', sira: 'AG3 BG2 L Ab Ah A+2 A-1 AK ? A| Bb B+1 B|', ara: [[0, 2, 0]] },
  { ...UC, ad: 'kardeşin hatalısına hurda kararı', sira: 'AG2 BG3 L Ab A+2 ? A| Bb Bh BH ? B|', ara: [[0, 2, 0], [0, 0, 0]] },
  { ...UC, ad: "kardeşin hatalısı rework'te sayılır", sira: 'AG2 BG3 L Ab A+2 ? A| Bb Bh BR ? B|', ara: [[0, 2, 0], [0, 0, 0]] },
];
// Bölmeden önce eski kodla sayılmış işin parçası hâlde hiç yoktur: adedi kadarı bugünkü gibi kabul edilir. Aşan da yalnız kardeşinin duran parçası
// kadar eksiye yazılır: hiç parça durmuyorsa eksiyi kapatacak bir şey yoktur, kabul edilir. Hatalıya sonradan verilen karar kardeşin parçasını almaz.
// Düz rotada kabul yoktur; bu sıralar yalnız öncüllü ve dallı rotadadır.
export const PARCASI_YOK: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'parçası hiç olmayan parti adedi kadar sayar', sira: 'BG2 L AS AS Ab A+1 ? A| Bb B+1 B|', ara: [[0, 2, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'parçası hiç olmayan parti bir fazla sayar', sira: 'BG2 L AS AS Ab A+1 A+1 ? A| Bb B|', ara: [[0, 1, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'parçası hiç olmayan partinin fazlası geri alınır', sira: 'BG2 L AS AS Ab A+1 A+1 ? A-1 ? A| Bb B+1 B|', ara: [[0, 1, 0], [0, 2, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'işin hiç parçası yokken fazla sayılıp geri alınır', sira: 'AS AS BS BS Ab A+1 A+1 A-1 ? A| Bb B+1 B|', ara: [[0, 0, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'yalnız başka işe ayrılı parça varken fazla sayılır', sira: 'AS AS BS BS E Ab A+1 A+1 ? A| Bb B|', ara: [[0, 0, 1]], son: [0, 0, 1], uyari: DUSULMEDI },
  { ...UC, ad: 'parçası eksik parti sayarken kardeşin bir fazlası yalnız bir eksiğe sayılır', sira: 'AG2 BG1 L BS BS Ab A+2 ? Bb ? B+1 ? B+1 ? A-1 ? A| B|', ara: [[0, 0, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, 0, 0]], uyari: DUSULMEDI },
  { partiler: [2, 3], ad: 'işin hiç parçası yokken biri fazla, kardeşi tam sayar', sira: 'AS AS BS BS BS Ab A+1 A+1 A| ? Bb B+1 B+1 B|', ara: [[0, 0, 0]], uyari: DUSULMEDI },
];
export const PARCASI_YOK_KARARLARI: readonly YoldaSirasi[] = [
  { ...UC, ad: 'parçası eksik partinin hurdası, sonra sayımı: kardeşin bir fazlası yalnız bir eksiğe sayılır', sira: 'AG2 BG1 L BS BS Ab A+2 ? Bb Bh BH ? B+1 ? A-1 ? A| B|', ara: [[0, 0, 0], [0, -1, 0], [0, -1, 0], [0, 0, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'parçası hiç olmayan parti fazla sayar, karar hurda', sira: 'BG2 L AS AS Ab Ah A+1 ? AH ? A| Bb B|', ara: [[0, 1, 0], [0, 1, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'parçası hiç olmayan parti fazla sayar, karar kabul', sira: 'BG2 L AS AS Ab Ah A+1 ? AK ? A| Bb B|', ara: [[0, 1, 0], [0, 1, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'parçası hiç olmayan parti fazla sayar, karar rework', sira: 'BG2 L AS AS Ab Ah A+1 ? AR ? A| Bb B|', ara: [[0, 1, 0], [0, 1, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'parçası hiç olmayan partinin fazlası, kararı ve kardeşin tam sayımı', sira: 'BG2 L AS AS Ab Ah A+1 AH A| Bb B+1 B|', eksik: 1, uyari: DUSULMEDI },
];
// İş OP 20'den önce bölünür, fazla orada sayılır; sonraki adımda sayılan da fazla ya da eşit olabilir. Dallı rotada bu bölme yapılamaz.
export const ARA_ADIM: readonly YoldaSirasi[] = [
  { ...IKI, ilk: true, ad: 'ara adımın fazlası sonraki adımda da sayılır', sira: 'AG2 BG2 L A20:3 ? B20:1 ? A30:3 B30:1', ara: [[0, 1, 0], [0, 0, 0]] },
  { ...IKI, ilk: true, ad: 'ara adımın fazlasını sonraki adımda kardeşi sayar', sira: 'AG2 BG2 L A20:3 ? B20:1 ? A30:2 B30:2', ara: [[0, 1, 0], [0, 0, 0]] },
];
