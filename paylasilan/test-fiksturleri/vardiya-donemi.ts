// 4931: vardiya düzeni ileri tarihte değişen uydurma atölye ve elle hesaplanmış saatleri. Plan motoru (sunucu) ile planlama ekranları (istemci)
// aynı tabloyla sınanır; beklenen değer hiçbir koddan üretilmez. Plan 21 Ekim 2026 çarşamba 00:00'da başlar; saatler o andan sayılır.
// Düzen: dün (22 Ekim) V1 09-18'di; 26 Ekim pazartesiden başlayarak saatler kayar ve V4 açılır; 2 Kasım pazartesiden başlayarak bugünküne döner.
const mola = (bas: string, bit: string) => [{ bas, bit }];
const ISGUNU = ['pzt', 'sal', 'car', 'per', 'cum'];
const hafta = (l: string[]) => Object.fromEntries([...ISGUNU.map((g) => [g, l]), ['cmt', []], ['paz', []]]) as Record<string, string[]>;
const BUGUN = {
  vardiyalar: [{ id: 'V1', bas: '08:00', bit: '17:00', molalar: mola('12:00', '13:00') }, { id: 'V3', bas: '22:00', bit: '06:00', molalar: mola('02:00', '02:30') }],
  calismaGunleri: hafta(['V1', 'V3']),
};
const satirlar = (t1: string[], t2: string[]) => ({ 'ORN-T1': { hafta: hafta(t1), vardiyalar: t1 }, 'ORN-T2': { hafta: hafta(t2), vardiyalar: t2 } });
export const DONEMLI_VERI = {
  meta: { baslangic: '2026-10-21' }, ...BUGUN, tatiller: ['2026-10-29'],
  tezgahlar: [
    { id: 'ORN-T1', ad: 'ORN torna', grup: 'TORNA', ucret: 100, verim: 1, opOran: 1, ...satirlar(['V1', 'V3'], [])['ORN-T1'] },
    { id: 'ORN-T2', ad: 'ORN freze', grup: 'FREZE', ucret: 100, verim: 1, opOran: 1, ...satirlar([], ['V1'])['ORN-T2'] },
  ],
  personel: [{ id: 'K1', ad: 'ORN-Kisi 1', vardiya: 'V1', gruplar: ['TORNA'], ayar: true }, { id: 'K2', ad: 'ORN-Kisi 2', vardiya: 'V3', gruplar: ['TORNA', 'FREZE'], ayar: true }],
  donemler: [
    {
      ilkGun: '2026-10-26',
      vardiyalar: [
        { id: 'V1', bas: '07:00', bit: '15:00', molalar: mola('11:00', '12:00') }, { id: 'V4', bas: '15:00', bit: '23:00', molalar: [] }, { id: 'V3', bas: '23:00', bit: '07:00', molalar: mola('03:00', '04:00') },
      ],
      calismaGunleri: hafta(['V1', 'V4', 'V3']), tezgahlar: satirlar(['V1', 'V3'], ['V4']), personel: { K1: 'V4' },
    },
    { ilkGun: '2026-11-02', ...BUGUN, tezgahlar: satirlar(['V1', 'V3'], ['V1']), personel: { K1: 'V1' } },
  ],
  dunkuDuzen: {
    ilkGun: '2026-10-22', vardiyalar: [{ id: 'V1', bas: '09:00', bit: '18:00', molalar: mola('12:00', '13:00') }, BUGUN.vardiyalar[1]!], calismaGunleri: BUGUN.calismaGunleri,
    tezgahlar: satirlar(['V1', 'V3'], ['V1']), personel: {},
  },
  urunler: [], siparisler: [], malzemeler: [], fasoncular: [], devamsizlik: [], satinalma: [], ayarlar: {},
};

// Tezgâhın [a, b) saatleri arasındaki açık pencereleri.
export const DONEMLI_PENCERELER: readonly { ad: string; tezgah: string; a: number; b: number; pencere: readonly (readonly [number, number])[] }[] = [
  { ad: 'bugünün düzeni', tezgah: 'ORN-T1', a: 8, b: 32, pencere: [[8, 12], [13, 17], [22, 26], [26.5, 30]] },
  { ad: 'dünün düzeni yalnız kendi gününde', tezgah: 'ORN-T1', a: 32, b: 80, pencere: [[33, 36], [37, 42], [46, 50], [50.5, 54], [56, 60], [61, 65], [70, 74], [74.5, 78]] },
  { ad: 'değişim gününden başlayarak yeni saat ve mola', tezgah: 'ORN-T1', a: 80, b: 151, pencere: [[127, 131], [132, 135], [143, 147], [148, 151]] },
  { ad: 'değişimden sonra yeni vardiyaya geçen tezgâh', tezgah: 'ORN-T2', a: 56, b: 168, pencere: [[56, 60], [61, 65], [135, 143], [159, 167]] },
  { ad: 'tatil dönemde de kapalı', tezgah: 'ORN-T2', a: 183, b: 239, pencere: [[183, 191], [231, 239]] },
  { ad: 'ikinci dönem', tezgah: 'ORN-T1', a: 280, b: 318, pencere: [[296, 300], [301, 305], [310, 314], [314.5, 318]] },
];
// O gün o vardiyanın süresi (mola düşülmeden); o günün düzeninde olmayan vardiya 0. 4: pazar, eski düzen; 10: cumartesi, yeni düzen.
export const DONEMLI_VARDIYA_SAATI: readonly (readonly [gun: number, vardiya: string, saat: number])[] = [[1, 'V1', 9], [4, 'V1', 9], [10, 'V1', 8], [4, 'V4', 0], [10, 'V4', 8], [17, 'V4', 0], [10, 'V3', 8]];
// Tahmini gelişin tabanı: planın ilk çalışma gününün ilk vardiya başı. Cumartesi başlayan planda ilk çalışma günü yeni dönemdedir (26 Ekim 07:00).
export const DONEMLI_ILK_VARDIYA: readonly (readonly [baslangic: string, saat: number])[] = [['2026-10-21', 8], ['2026-10-24', 55]];
