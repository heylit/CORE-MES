// 5573: reddedilen lottan hatalı parça ayrılınca lot numarası değişir; ret yeni numarada da kalkar. Sonuç, lot numarasının değişmediği ayardakiyle aynıdır:
// kabul edilen sağlam parça kırmızı kalmaz, hurdaya ya da başka nedenle ayrılan serbest kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ACIK, ayiklamaOrtami, BASKA, type Dizi, HURDA } from './ayiklanan-lot-ortak.test.ts';

describe('ayıklanan lotun reddi (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { t, kos, rastgele, olcul } = ayiklamaOrtami('stok_ayiklanan_lot_reddi');
  const IKISINDE: Record<string, readonly Dizi[]> = {
    'ayıklanan lotun sağlamı kabulle, hatalısı kararıyla kalkar': [
      ['R8 H3 dK3 K5', '8/0/0 5'], ['R8 H3 K5 dK3', '8/0/0 5'], ['R8 H3 dW3 K5', '8/0/0 5'], ['R8 H3 K5 dW3', '8/0/0 5'], ['R8 H3 dR3 K5', '5/0/3 5'], ['R8 H3 K5 dR3', '5/0/3 5'],
      ['R8 H3 H2 dK3 dK2 K3', '8/0/0 3'], ['R8 H8 dK8', '8/0/0'], ['R8 H3 dS3 K5', '5/3/0 5'], ['R8 H3 K8', '5/0/3 5'], ['R8 H3 K3 dK3 K5', '8/0/0 3,2'], ['R8 H3 dK3 K5 K8', '8/0/0 5,0'],
    ],
    'ret ayıklamadan önce, sonra ya da ikisinde de': [
      ['H3 R5 dK3 K5', '8/0/0 5'], ['H3 dK3 R5 K5', '8/0/0 5'], ['R8 H3 dS3 R5 K8', '5/3/0 5'], ['R4 H2 R6 dK2 K6', '8/0/0 6'],
    ],
    'hurdaya ayrılan ve sayılan kırmızı kalır, çıkışı bir kez düşer': [
      ['R8 S3 H2 K6 dK2', '5/0/3 3', HURDA], ['R8 S3 H2 C3 K6 dK2', '5/0/0 3'], ['N2 R6 H2 K4 dK2', '6/0/2 4'], ['R8 H3 dR3 E3 K5', '5/0/0 5'],
    ],
    'açık uygunsuzluğun tuttuğu ve başka nedenle kırmızı parça kalkmaz': [
      ['A2 R8 H2 K6 dK2', '0/0/8 0', ACIK], ['R8 AR2 H2 K6 dK2 aK', '0/0/8 0', ACIK], ['R8 AR2 H2 K6 aK dK2', '2/0/6 0', ACIK], ['A2 R8 H2 aK dK2 K6', '8/0/0 6'],
      ['B2 R6 H2 K6 dK2', '6/0/2 4', BASKA], ['B2 R6 H2 dK2 K6', '6/0/2 4', BASKA],
    ],
  };
  for (const [ad, diziler] of Object.entries(IKISINDE)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // 5572: kabul edildiğinde uygunsuzluğun ya da eski kodun kırmızı bıraktığı parça.
  const YENIDEN: Record<string, readonly Dizi[]> = {
    'uygunsuzluk kapanınca kabul edilmiş lot yeniden kabul edilir': [
      ['A3 R8 K8 Y8 aK Y8 Y8', '8/0/0 0,tutuyor,5,yok', ACIK], ['R8 AR3 K8 Y8 aK Y8 Y8', '8/0/0 0,tutuyor,8,yok', ACIK], ['R8 AR8 K8 aK Y8', '8/0/0 0,8', ACIK],
      ['R8 H2 AR3 K6 aK Y6 dK2', '8/0/0 0,6', ACIK], ['R8 AR2 H2 K6 dK2 aK Y6 Y6', '6/0/2 0,6,yok', ACIK], ['A2 R8 K8 aK R8 K8 Y8', '8/0/0 0,8,yok', ACIK],
    ],
    'kalkacak parça yoksa yeniden kabul açılmaz': [
      ['R8 K8 Y8', '8/0/0 8,yok'], ['R8 H3 dK3 K5 Y5', '8/0/0 5,yok'], ['R8 S3 K8 Y8', '5/0/3 5,yok', HURDA], ['B2 R6 K8 Y8', '6/0/2 6,yok', BASKA], ['R8 H3 K5 Y5', '5/0/3 5,yok'],
    ],
    'reddine karar verilen hatalı parça yeniden kabulle kalkmaz': [
      ['R8 H3 dR3 K5 Y5', '5/0/3 5,yok'], ['R8 H3 K5 dR3 Y5', '5/0/3 5,yok'], ['A3 R8 H2 dR2 K6 aK Y6', '6/0/2 0,3', ACIK], ['A3 R8 H2 dR2 K6 Y6 aK Y6 Y6', '6/0/2 0,tutuyor,3,yok', ACIK],
      ['R8 H3 dR3 K5 A2 Y5', '3/0/5 5,yok'],
    ],
  };
  for (const [ad, diziler] of Object.entries(YENIDEN)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // 5572: terminal kabulle birlikte adedi sağlam yazar; önceki operasyonun kırmızı parçası çıktıya, son adımda ürüne kırmızı geçer.
  const SAYILAN: readonly Dizi[] = [
    ['R8 AR3 K8 T8 Y8 aK Y8 Y8', '8/0/0 0,tutuyor,8,yok', ACIK], ['A3 R8 K8 T8 Y8 aK Y8', '8/0/0 0,tutuyor,5', ACIK], ['R8 AR3 K8 T5 Y8 aK Y8', '8/0/0 0,tutuyor,8', ACIK],
    ['A3 R8 AR2 K8 T8 aK Y8 aK Y8', '8/0/0 0,tutuyor,5', ACIK], ['R8 AR3 H2 dR2 K6 T6 aK Y6', '6/0/2 0,6', ACIK], ['B2 R8 AR3 K8 T8 aK Y8', '6/0/2 0,6', BASKA],
    ['R8 AR3 S2 K8 T8 aK Y8', '6/0/2 0,6', HURDA], ['R8 S3 AR2 K8 T6 aK Y8', '5/0/3 0,5', HURDA], ['N2 R6 K6 T6 Y6', '6/0/2 6,yok'], ['R8 T5 Y2', '2/0/6 2'],
    ['R8 AR3 K8 T8 S2 aK Y8', '6/0/2 0,6', HURDA], ['R8 T8 AR3 Y8 aK Y8', '8/0/0 tutuyor,8'],
  ];
  for (const [ad, sonAdim] of [['sonraki operasyona', false], ['son adımda ürüne', true]] as const) for (const lotlu of [true, false]) test(`kabulden sonra sayılan parça ${ad} kırmızı geçse de yeniden kabul edilir (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of SAYILAN) await olcul(lotlu, d, { sonAdim });
  });
  // Yan malzemenin kırmızısı elle yazılır: ortamın son adımı yan malzeme sarf etmez.
  test('kırmızı yan malzemeyle yapılmış ürün kadarı yeniden kabulle kalkmaz (iki ayar)', async () => {
    await t.kur(true, { a: 8, sayilan: 8, b: 0 });
    for (const lotlu of [true, false]) await olcul(lotlu, ['R8 AR3 K8 T8 X2 aK Y8', '6/0/2 0,6', BASKA], { sonAdim: true });
  });
  // 5597: kararın sayımı reddi kalkan parçanın kendisini alır, lotun kırmızısını değil; uygunsuzluğu kapanınca kırmızı kalmaz.
  const KARARLA: Record<string, readonly Dizi[]> = {
    'açık uygunsuzlukta kabul edilen hatalı parça kapanışta bırakılır': [
      ['A3 R8 H2 dK2 K6 aK Y6 Y8', '8/0/0 0,5,yok', ACIK], ['A3 R8 H2 dS2 K6 aK Y6', '6/2/0 0,5', ACIK], ['A3 R8 H2 dK2 aK K6', '8/0/0 6', ACIK], ['A3 R8 H2 dK2 aH K6', '3/0/5 3', HURDA], ['B2 A2 R6 H2 dK2 aK K4', '6/0/2 4', ACIK],
      ['N2 B2 C2 R6 K6', '4/0/2 4', BASKA],
    ],
    'bölünmüş işte kabul edilen hatalı parça kırmızı kalmaz': [
      ['M3 R8 H2 dK2 K6', '8/0/0 6'], ['M3 R8 H2 dS2 K6', '6/2/0 6'], ['M3 R8 H2 dW2 K6', '8/0/0 6'], ['M3 R8 H2 dR2 K6', '6/0/2 6'], ['M3 B2 H2 dK2', '6/0/2'], ['M3 mR3 R5 H2 dK2 K3', '5/0/3 3'], ['M3 H2 dK2', '8/0/0'],
      ['M3 R8 H4 dK4 K4', '8/0/0 4'], ['M3 R8 H5 dK5 K3', '8/0/0 3'],
    ],
    'ayrıldıktan sonra reddedilen lotta kabul edilen parça lotun reddiyle karışmaz': [
      ['M3 H3 R5 dK3 K5', '8/0/0 5'], ['M3 H4 R4 dK4 K4', '8/0/0 4'], ['M4 H2 R4 dK2 K4', '8/0/0 4'], ['M3 H2 R6 dS2 K6', '6/2/0 6'], ['M3 H2 R6 dS2', '0/2/6'], ['M3 H3 R2 dK3 K2', '8/0/0 2'], ['M3 H2 R3 dS2', '3/2/3'],
      ['M3 B2 H3 R3 dS3 K3', '3/3/2 3'], ['M3 A2 H3 R5 dS3 K5 aK', '2/3/3 0', ACIK],
    ],
    'reddedilen lottan iki kez ayrılan parça': [['R6 H4 H4 dK4 dK4', '8/0/0'], ['R5 H3 dS3 K5', '5/3/0 2']],
  };
  // Başka nedenle kırmızının adedi hatalı ayırmayla azalmaz da çoğalmaz da; iki ayarda sonuç aynıdır, uyarı farklı olabilir.
  for (const lotlu of [true, false]) test(`başka nedenle kırmızı parçası da ayrılan lot (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const [dizi, beklenen] of [
      ['B2 R6 H8 dK8 K8', '6/0/2'], ['B2 R6 H4 H4 dK4 dK4', '6/0/2'], ['B4 R4 H4 H4 dK4 dK4', '4/0/4'], ['B4 R4 H4 H4 dR4 dK4', '4/0/4'], ['B3 R5 H5 H3 dK5 dK3', '5/0/3'], ['B2 R6 H4 H4 dS4 dW4', '2/4/2'],
    ] as const) {
      const r = await kos(lotlu, dizi);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${dizi}: ${r.lotlar}`);
      assert.ok(!r.uyarilar.some((u) => /eksiye düştü/.test(u)), dizi);
    }
  });
  for (const [ad, diziler] of Object.entries(KARARLA)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // 5620: kapanış, kararını bekleyen ayrılmış parçaya dokunmaz; parça karardan sonra kaydın kararıyla döner.
  test('ayrılan parça kararını beklerken kapanan uygunsuzluk onu da bırakır', async () => {
    const DURUR = /dışında bir nedenle red/;
    for (const d of [
      ['A5 H1 aK dK1', '8/0/0'], ['A5 H1 aK dS1', '7/1/0'], ['A5 H1 aK dW1', '8/0/0'], ['A5 H1 aK dR1', '7/0/1'], ['A5 H1 aK dI', '8/0/0'],
      ['A5 H1 H1 aK dK1 dK1', '8/0/0'], ['A3 A2 H5 aK aK dK5', '8/0/0'], ['A3 A2 H5 aK dK5 aK', '8/0/0', DURUR], ['M3 A5 H2 aK dK2', '8/0/0'],
      ['A5 H3 aK R5 dK3 K5', '8/0/0 5'], ['M3 A2 H3 aK R5 dK3 K5', '8/0/0 5'], ['A5 H3 R5 aK dK3 K5', '8/0/0 5'], ['R8 AR5 H2 aK dK2 K6', '8/0/0 6'], ['B2 A2 H3 aK dK3', '6/0/2'],
      // Kararla gelenin kırmızı kalanı sayıma verilmez.
      ['M4 mR2 H1 R8 H2 dW1 K5 dS2', '5/1/2 5', DURUR],
      ['A5 H1 aH dK1', '3/0/5', DURUR], ['A5 H1 aH dI', '3/0/5'], ['A8 H8 aH dK8', '0/0/8', DURUR], ['A8 H8 aK dK8', '8/0/0'], ['A8 H8 dK8', '0/0/8', DURUR], ['P8 AP8 H8 aK dK8', '0/0/8', DURUR], ['A5 H1 aH C4 dK1', '3/0/1', DURUR], ['A3 A3 H4 aH C1 aK dK4', '4/0/3', DURUR],
      // Kapanışta bırakılmamış parça varsa ayrılan da kalır; kapalı ayarda da böyledir.
      ['A5 H1 aK0 dK1', '3/0/5', DURUR], ['A5 H1 aK0 dI', '3/0/5'], ['A5 H3 A2 aK dK3', '1/0/7', DURUR], ['A5 H3 A2 aK dK3 aK', '8/0/0', DURUR],
    ] as const) await olcul(true, d);
  });
  test('lot numarası değişmeyen ayarda kapanan uygunsuzluğun parçası sonraki reddin kabulünü eksiltmez', async () => {
    for (const d of [['H3 A8 dK3 aK R8 K8', '8/0/0 5'], ['H3 A8 dS3 aK R8 K8', '5/3/0 5'], ['H3 A8 dK3 aK B2 R8 K8', '6/0/2 3', BASKA]] as const) await olcul(false, d);
  });
  // 5574: uygunsuzluk karardan önce açıldıysa kapalı ayarda parça kırmızıdan kırmızıya sayılır; şartlı kararı kapanışta korunur.
  const SARTLI: Record<string, readonly Dizi[]> = {
    'şartlı kabul açık uygunsuzlukta kaybolmaz': [
      ['H3 dS3 A5 aK', '5/3/0'], ['H3 A5 dS3 aK', '5/3/0'], ['H3 A3 dS3 aK', '5/3/0'], ['H3 A5 dK3 aK', '8/0/0'], ['H3 A5 dW3 aK', '8/0/0'], ['H3 H2 A3 dS3 dK2 aK', '5/3/0'], ['H3 H2 A3 dK3 dS2 aK', '6/2/0'],
      ['H3 A5 dS3 aH', '0/3/5'], ['H3 A5 dS3 aK A2 aK', '5/3/0'], ['H3 A5 R5 dS3 aK K5', '5/3/0 5'],
    ],
  };
  test('lot numarası değişmeyen ayarda kayıt ayrılan parçayı da tutar: yalnız şartlı kabul edilen adet şartlı döner, ürüne de geçer', async () => {
    for (const [dizi, beklenen, urun, uyari] of [
      ['H3 A8 dS3 aK', '5/3/0', '0/0/0'], ['H3 A8 dS3 aH', '0/0/8', '0/0/0'], ['H3 A8 dK3 aK', '8/0/0', '0/0/0'], ['H3 A8 dW3 aK', '8/0/0', '0/0/0'],
      ['H3 H2 A8 dS3 dK2 aK', '5/3/0', '0/0/0'], ['H3 H2 A8 dK3 dS2 aK', '6/2/0', '0/0/0'], ['H3 A6 dS3 aK', '5/3/0', '0/0/0'],
      ['H3 A8 dS3 U3 aK', '5/0/0', '0/3/0'], ['H3 A8 dS3 U2 aK', '5/1/0', '0/2/0'], ['H3 A8 dS3 U3 U-1 aK', '5/1/0', '0/2/0'], ['H3 A8 dS3 aK U3', '5/0/0', '0/3/0'], ['H3 A8 dK3 U3 aK', '5/0/0', '3/0/0'],
      ['H3 A5 A2 dS3 aK aK', '5/3/0', '0/0/0'],
      ['R8 H3 AR8 dS3 aK', '0/0/8', '0/0/0', ACIK], ['R8 H3 AR8 dS3 aK K5', '5/0/3 5', '0/0/0', ACIK],
    ] as readonly (readonly [string, string, string, RegExp?])[]) await olcul(false, [dizi, beklenen, uyari], { urun });
    // Kolda ayrılan parça; açık ayarda uygunsuzluğa sayılan ham maddenin uyarısı da gelir.
    for (const lotlu of [true, false]) await olcul(lotlu, lotlu ? ['M3 A5 mH2 dS2 aK', '6/2/0', /dışında bir nedenle red/] : ['M3 A5 mH2 dS2 aK', '6/2/0']);
  });
  for (const [ad, diziler] of Object.entries(SARTLI)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // Yalnız açık ayar: kapalıda uyuşmazlık yaratan eski kusur (R4 H3 R5 K5 dK3) bu işin dışındadır. Kurulamayan adım atlanır.
  test('rastgele dizilerde kabul ve karar istenenden çok parça bırakmaz, sonunda yalnız sağlam parça serbesttir', async () => {
    for (let tohum = 1; tohum <= 12; tohum += 1) {
      let x = tohum * 7919;
      const rast = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
      const yalin = tohum % 2 === 1, adlar = yalin ? ['R', 'H', 'd', 'K', 'R', 'H', 'd'] : ['R', 'H', 'd', 'K', 'S', 'A', 'AR', 'N', 'B', 'C', 'aK'];
      const adimlar = [`R${String(4 + rast(5))}`, ...Array.from({ length: 7 }, () => { const a = adlar[rast(adlar.length)]!; return a === 'd' ? `d${'KSWR'[rast(4)]!}` : a === 'aK' ? a : `${a}${String(1 + rast(a === 'R' || a === 'K' ? 8 : 3))}`; })];
      await rastgele(adimlar, yalin, tohum);
    }
  });
  test('bölünmüş lotta birden çok ret: yalnız sunulanın adedi kalkar, torun lotta da izlenir', async () => {
    for (const d of [
      ['R4 R4 H3 K4:1', '4/0/4 4'], ['R4 R4 H3 K4:1 dK3', '7/0/1 4'], ['R4 R4 H3 K8:1 dK3', '7/0/1 4', BASKA], ['R4 R4 H2 K4:1 K4:0 dK2', '8/0/0 4,2'], ['R4 R4 H2 K4:0 K4:1 dK2', '8/0/0 4,2'],
      ['R8 H4 H2 dK4 dK2 K2', '8/0/0 2'], ['R8 H4 H2 K2 dK4 dK2', '8/0/0 2'], ['R4 H3 dK3', '4/0/4'], ['R4 H3 R5 K5 dK3', '8/0/0 5'], ['R8 H4 dK4 H2 dK2 K8', '8/0/0 2'],
      ['R8 L3 K8', '8/0/0 8'], ['L3 R8 K8', '8/0/0 8'], ['L3 R8 H2 K6 dK2', '8/0/0 6'], ['L3 R5 H2 dK2 K3', '8/0/0 3'], ['R8 L3 Z K8', '5/0/3 5'],
      ['A2 R8 H2 K6 aK dK2', '4/0/4 0', ACIK], ['B8 H2 dK2', '0/0/8', /lot reddi dışında/], ['B8 H2 dW2', '0/0/8', /lot reddi dışında/],
    ] as const) await olcul(true, d);
    // Kırmızının nedeni lotundadır: kalkan, başka nedenle kırmızı duran öteki lottan alınmaz. İlk satırlar bölünen lotun, sonuncusu yeni lotundur.
    for (const [dizi, beklenen] of [['L3 B5 R3 K3', ['red 5', 'serbest 3']], ['L3 B3 R5 K5', ['red 3', 'serbest 2', 'serbest 3']]] as const) {
      const { lotlar } = await kos(true, dizi), satirlar = lotlar.split(', ').map((s) => s.split(' '));
      assert.deepEqual(satirlar.map(([, kalite, adet]) => `${kalite!} ${adet!}`), beklenen, `${dizi}: ${lotlar}`);
      assert.deepEqual([new Set(satirlar.slice(0, -1).map(([lot]) => lot)).size, new Set(satirlar.map(([lot]) => lot)).size], [1, 2], lotlar);
    }
  });
  test('aynı lotta aynı anda karar ve kabul: kilitlenmez, toplam aynıdır', async () => {
    for (let i = 0; i < 6; i += 1) {
      const r = await kos(true, i % 2 === 0 ? 'R8 H3 dK3|K5' : 'R8 H3 K5|dK3');
      assert.deepEqual([r.serbest, r.sartli, r.red, r.uyarilar.length], [8, 0, 0, 0], r.lotlar);
    }
  });
});
