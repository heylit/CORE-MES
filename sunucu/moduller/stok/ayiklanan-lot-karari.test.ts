// 5597, 5620, 5574: reddedilen lottan ayrılan parçanın kararı ile uygunsuzluğun kapanışı hangi sırayla gelirse gelsin her parça kendi kararıyla döner.
// Kısaltmalar ortak dosyadadır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ACIK, ayiklamaOrtami, BASKA, type Dizi, HURDA } from './ayiklanan-lot-ortak.test.ts';

describe('ayıklanan parçanın kararı ve uygunsuzluğun kapanışı (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { kos, olcul } = ayiklamaOrtami('stok_ayiklanan_lot_karari');
  // 5597: kararın sayımı reddi kalkan parçanın kendisini alır, lotun kırmızısını değil; uygunsuzluğu kapanınca kırmızı kalmaz.
  const KARARLA: Record<string, readonly Dizi[]> = {
    'açık uygunsuzlukta kabul edilen hatalı parça kapanışta bırakılır': [
      ['A3 R8 H2 dK2 K6 aK Y6 Y8', '8/0/0 0,5,yok', ACIK], ['A3 R8 H2 dS2 K6 aK Y6', '6/2/0 0,5', ACIK], ['A3 R8 H2 dK2 aK K6', '8/0/0 6', ACIK], ['A3 R8 H2 dK2 aH K6', '3/0/5 3', HURDA], ['B2 A2 R6 H2 dK2 aK K4', '6/0/2 4', ACIK],
      ['N2 B2 C2 R6 K6', '4/0/2 4', BASKA],
    ],
    'bölünmüş işte kabul edilen hatalı parça kırmızı kalmaz': [
      ['M3 R8 H2 dK2 K6', { acik: '8/0/0 3', kapali: '8/0/0 6' }], ['M3 R8 H2 dS2 K6', { acik: '6/2/0 3', kapali: '6/2/0 6' }], ['M3 R8 H2 dW2 K6', { acik: '8/0/0 3', kapali: '8/0/0 6' }], ['M3 R8 H2 dR2 K6', { acik: '6/0/2 3', kapali: '6/0/2 6' }], ['M3 B2 H2 dK2', '6/0/2'], ['M3 mR3 R5 H2 dK2 K3', '5/0/3 3'], ['M3 H2 dK2', '8/0/0'],
      ['M3 R8 H4 dK4 K4', { acik: '8/0/0 1', kapali: '8/0/0 4' }], ['M3 R8 H5 dK5 K3', { acik: '8/0/0 0', kapali: '8/0/0 3' }],
    ],
    'ayrıldıktan sonra reddedilen lotta kabul edilen parça lotun reddiyle karışmaz': [
      ['M3 H3 R5 dK3 K5', { acik: '8/0/0 2', kapali: '8/0/0 5' }], ['M3 H4 R4 dK4 K4', { acik: '8/0/0 1', kapali: '8/0/0 4' }], ['M4 H2 R4 dK2 K4', { acik: '8/0/0 2', kapali: '8/0/0 4' }], ['M3 H2 R6 dS2 K6', { acik: '6/2/0 3', kapali: '6/2/0 6' }], ['M3 H2 R6 dS2', { acik: '3/2/3', kapali: '0/2/6' }], ['M3 H3 R2 dK3 K2', '8/0/0 2'], ['M3 H2 R3 dS2', '3/2/3'],
      ['M3 B2 H3 R3 dS3 K3', { acik: '3/3/2 0', kapali: '3/3/2 3', acikUyari: BASKA }], ['M3 A2 H3 R5 dS3 K5 aK', { acik: '5/3/0 0', kapali: '2/3/3 0' }, ACIK],
    ],
    'reddedilen lottan iki kez ayrılan parça': [['R6 H4 H4 dK4 dK4', '8/0/0'], ['R5 H4 dS4 K4', '4/4/0 1'], ['R5 H3 dS3 K5', { acik: '5/3/0 5', kapali: '5/3/0 2' }]],
  };
  // Lotun bir kısmı kırmızıyken hepsi birden ayrılır: pay iki satırdan dolar, her parça kendi hâline ya da kararına gider (yalnız açık ayar: kapalıda 5694).
  test('5722: bir kısmı reddedilmiş lotun bütün parçası bir kerede ayrılır', async () => {
    for (const d of [
      ['J8 R1 H8 dR', '0/0/8'], ['J8 R1 H8 dK', '8/0/0'], ['J8 R1 H8 dS', '0/8/0'], ['J8 R1 H1 H7 dR dR', '0/0/8'], ['J8 R1 H1 H7 dK dR', '1/0/7'], ['J8 M4 mR1 MB H8 dR', '0/0/8'],
      ['J8 R3 H6 dR', '0/0/8'], ['J8 R3 H6 dK K3', '8/0/0 2'], ['J8 R3 H6 dR3k dK3', '3/0/5'], ['J8 R3 H6 dK3k dR3', '3/0/5'], ['J8 R3 H6 dI', '5/0/3'], ['J8 R3 H6 dW', '6/0/2'], ['J8 R3 H6 dW3k dR3', '3/0/5'], ['J8 D5 mR2 mH5 dR', '3/0/5'], ['J8 P2 R1 H6 dR', '0/0/8'],
      ['B2 R3 H8 dR', '0/0/8'], ['B2 R3 H8 dK', '6/0/2', /dışında bir nedenle red/],
    ] as const) await olcul(true, d);
  });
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
  // Ayrılan parça sağlamdan sayılır; kırmızıdan ayrılsın diye sağlamın yetmediği adet ayrılır.
  // 5620: kapanış, kararını bekleyen ayrılmış parçaya dokunmaz; parça karardan sonra kaydın kararıyla döner.
  test('ayrılan parça kararını beklerken kapanan uygunsuzluk onu da bırakır', async () => {
    const DURUR = /dışında bir nedenle red/;
    for (const d of [
      ['A5 H4 aK dK4', '8/0/0'], ['A5 H4 aK dS4', '4/4/0'], ['A5 H4 aK dW4', '8/0/0'], ['A5 H4 aK dR4', '4/0/4'], ['A5 H4 aK dI', '8/0/0'],
      ['A6 H3 H3 aK dK3 dK3', '8/0/0'], ['A3 A2 H5 aK aK dK5', '8/0/0'], ['A3 A2 H5 aK dK5 aK', '8/0/0', DURUR], ['M3 A5 H2 aK dK2', '8/0/0'],
      ['A5 H3 aK R5 dK3 K5', '8/0/0 5'], ['M3 A2 H3 aK R5 dK3 K5', '8/0/0 2'], ['A5 H3 R5 aK dK3 K5', '8/0/0 5'], ['R8 AR5 H2 aK dK2 K6', '8/0/0 6'], ['B2 A2 H3 aK dK3', '6/0/2'],
      // Kararla gelenin kırmızı kalanı sayıma verilmez.
      ['M4 mR2 H1 R8 H2 dW1 K5 dS2', '4/2/2 1'],
      ['A5 H4 aH dK4', '3/0/5', DURUR], ['A5 H4 aH dI', '3/0/5'], ['A5 H1 aH dK1', '3/0/5'], ['A8 H8 aH dK8', '0/0/8', DURUR], ['A8 H8 aK dK8', '8/0/0'], ['A8 H8 dK8', '0/0/8', DURUR], ['P8 AP8 H8 aK dK8', '0/0/8', DURUR], ['A5 H4 aH C1 dK4', '3/0/4', DURUR], ['A3 A3 H4 aH C1 aK dK4', '4/0/3', DURUR],
      // Kapanışta bırakılmamış parça varsa ayrılan da kalır; kapalı ayarda da böyledir.
      ['A5 H4 aK0 dK4', '3/0/5', DURUR], ['A5 H4 aK0 dI', '3/0/5'], ['A5 H1 aK0 dK1', '3/0/5'], ['A5 H4 A2 aK dK4', '1/0/7', DURUR], ['A5 H4 A2 aK dK4 aK', '8/0/0', DURUR],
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
    // Kolda ayrılan parça.
    for (const lotlu of [true, false]) await olcul(lotlu, ['M3 A5 mH2 dS2 aK', '6/2/0']);
  });
  for (const [ad, diziler] of Object.entries(SARTLI)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
});
