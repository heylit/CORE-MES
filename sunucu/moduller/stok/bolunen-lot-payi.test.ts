// 5641, 5606, 5686, 5755: lotu reddedilen iş bölününce sayım ve hatalı ayırma yalnız kendi payının parçasını alır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type AyaraGore, ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';

describe('bölünen lotun reddinde sayım ve ayırma (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { kos } = ayiklamaOrtami('stok_bolunen_lot_payi');
  // 5641: sayım, bölünmüş işin öteki payının reddedilmiş parçasını sonraki operasyona geçirmez. Kırmızı tek satırda, bu operasyonda durur. Akış
  // açıkken kolun serbest parçası kendi lotunda ayrı satırdır.
  for (const lotlu of [true, false]) test(`5641: bölünmüş işte sayım öteki payın reddedilmiş parçasını almaz${lotlu ? '' : ' (üretim lotu akışı kapalı)'}`, async () => {
    for (const [d, beklenen] of [
      ['J8 R8 M3 K5 T5', 'red 3, serbest 5'], ['J8 R8 M3 K5 T3', 'red 3, serbest 2, serbest 3'], ['J8 R8 M3 K5 T5 mK3', 'serbest 3, serbest 5'], ['J8 R8 M3 K5 T3 mK3', { acik: 'serbest 2, serbest 3, serbest 3', kapali: 'serbest 3, serbest 5' }],
      ['J8 R8 M3 K5 T5 mK3 mT3', { acik: 'serbest 3, serbest 5', kapali: 'serbest 8' }], ['J8 R8 M3 K5 T3 T2 mK3 mT3', { acik: 'serbest 3, serbest 5', kapali: 'serbest 8' }],
      // Tersi: kol sayar, ana lotun kırmızısı durur.
      ['J8 R8 M3 mK3 mT3', 'red 5, serbest 3'], ['J8 R8 M3 mK3 mT2', 'red 5, serbest 1, serbest 2'], ['J8 R8 M3 mK3 mT3 K5 T5', { acik: 'serbest 3, serbest 5', kapali: 'serbest 8' }],
      // Sayım geri alınır ya da azaltılır.
      ['J8 R8 M3 K5 T5 T-5', 'red 3, serbest 5'], ['J8 R8 M3 K5 T5 T-2', 'red 3, serbest 2, serbest 3'], ['J8 R8 M3 K5 T5 T-5 mK3', { acik: 'serbest 3, serbest 5', kapali: 'serbest 8' }],
      // Üçe bölünen iş (3, 3, 2): ilk kol reddedilmiş kalır, iki kabulün sayım sırası fark etmez; partilere dağıtılan iş ve kolun kolu.
      ['J8 R8 M3 M2 K3 T3 mK2 mT2', { acik: 'red 3, serbest 2, serbest 3', kapali: 'red 3, serbest 5' }], ['J8 R8 M3 M2 K3 mK2 mT2 T3', { acik: 'red 3, serbest 2, serbest 3', kapali: 'red 3, serbest 5' }], ['J8 R8 M3 M2 mK2 mT2 K3 T3', { acik: 'red 3, serbest 2, serbest 3', kapali: 'red 3, serbest 5' }],
      ['J8 R8 D5 mK5 mT5', 'red 3, serbest 5'], ['J8 R8 D5 mM2 mK2 mT2', 'red 6, serbest 2'],
      // Bölünmüş işin sayılmış ana payından sonra kolun kolu.
      ['J8 R8 M3 M4 K1 mK4 T1 mT3', { acik: 'red 3, serbest 1, serbest 1, serbest 3', kapali: 'red 3, serbest 1, serbest 4' }],
      // Bölünmemiş iş ve bölmeden önce kabul edilmiş lot.
      ['J8 R8 K8 T5', 'serbest 3, serbest 5'], ['J8 R8 K8 M3 T5 mT3', { acik: 'serbest 3, serbest 5', kapali: 'serbest 8' }],
    ] as const satisfies readonly (readonly [string, string | AyaraGore])[]) {
      const satirlar = (await kos(lotlu, d)).lotlar.split(', ').map((x) => x.slice(x.indexOf(' ') + 1)).sort().join(', ');
      assert.equal(satirlar, typeof beklenen === 'string' ? beklenen : beklenen[lotlu ? 'acik' : 'kapali'], d);
    }
  });
  // Kolda ayrılan hatalı parça da kolun reddindendir: kararını beklerken kırmızısı ana işin sayımına girmez; bırakan karar verilince ana işin sayımı
  // yalnız onu alır, kolun kalanını almaz.
  for (const lotlu of [true, false]) test(`5641: kolda hatalı parça ayrılınca da sayım kolun kırmızısını almaz${lotlu ? '' : ' (üretim lotu akışı kapalı)'}`, async () => {
    for (const [d, beklenen, ayrilan] of [
      ['J8 R8 M3 mH1 K5 T5', '5/0/3', 'ana 5'], ['J8 R8 M3 mH1 dK K5 T5', '6/0/2', 'ana 6'], ['J8 R8 M3 K5 mH1 dK T5', '6/0/2', 'ana 6'], ['J8 R8 M3 mH1 dS K5 T5', '5/1/2', 'ana 6'],
      ['J8 R8 M3 mH1 dW K5 T5', '6/0/2', 'ana 5, kol 1'], ['J8 R8 M3 mH2 mK1 K5 T5', '6/0/2', 'ana 5, kol 1'], ['J8 R8 M3 mH1 K5 T5 dR mK2 mT2', '7/0/1', 'ana 5, kol 2'],
      ['J8 R8 M3 mH1 K5 T5 dK mK2 mY2', '8/0/0', 'ana 6, kol 2'], ['J8 R8 M3 mH1 mH1 dK K5 T5 dR', '6/0/2', 'ana 6'], ['J8 R8 M3 M2 mH1 K3 T3', '3/0/5', 'ana 3'],
      // 5795: kolda ayrılıp kabul edilen parça üst işin sayımına girmiştir; üst iş onun yerine kırmızı saymaz.
      ['J8 R8 M3 mH1 dK K5 T5 mK2 mT3', '8/0/0', 'ana 6, kol 3'],
    ] as const) {
      const r = await kos(lotlu, d);
      assert.deepEqual([[r.serbest, r.sartli, r.red].join('/'), r.ayrilan], [beklenen, ayrilan], `${d}: ${r.lotlar}`);
    }
  });
  // 5606: kolun kabul edilmiş parçasından ayrılanın bırakan kararı, kolun kabul edilmemiş parçasını kaldırmaz.
  test('5606: kolda ayrılan parçanın kararı kolun reddedilmiş kalanını bırakmaz (iki ayar)', async () => {
    for (const lotlu of [true, false]) for (const [d, beklenen] of [
      ['J8 R8 M3 mK3 mH1 dK', '3/0/5'], ['J8 R8 D6 mM3 mK3 mH1 dK', '3/0/5'], ['J8 R8 M3 mH1 dK mK2', '3/0/5'], ['J8 R8 D6 mM3 mH1 dK mK2', '3/0/5'], ['J8 R8 D6 mM3 mK3 mH1 dS', '2/1/5'],
    ] as const) {
      const r = await kos(lotlu, d);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${d} ${String(lotlu)}: ${r.lotlar}`);
    }
  });
  // 5686: kolda hem kabul edilmiş hem reddedilmiş parça varken birden çok parça ayrılınca her kalite kendi payından düşer; üst işin kırmızısı
  // ayrılana karışmaz. Toplam, kolda kalan sağlam ile bırakılan parçadır.
  test('5686: kolda kabul edilmişle reddedilmiş birlikte ayrılınca üst işin reddedilmiş parçası serbest kalmaz', async () => {
    for (const [d, beklenen] of [
      ['J8 R8 M3 mK2 mH2', '1/0/7'], ['J8 R8 M3 mK2 mH2 dK', '3/0/5'], ['J8 R8 M3 mK2 mH2 dS', '1/2/5'], ['J8 R8 M3 mK2 mH2 dW', '3/0/5'], ['J8 R8 M3 mK2 mH2 dR', '1/0/7'],
      ['J8 R8 M4 mK3 mH2 dK', '4/0/4'], ['J8 R8 M4 mK3 mH3 dK', '4/0/4'], ['J8 R8 M4 mK3 mH3 dR', '1/0/7'],
      // Üst işin kendi ayırması.
      ['J8 R8 M3 K3 H4', '1/0/7'], ['J8 R8 M3 K3 H4 dK', '5/0/3'], ['J8 R8 M3 K3 H4 dR', '1/0/7'],
      // Geri alınan ayırma her parçayı ayrıldığı kaliteye döndürür; sonradan ayrılan yine doğru paydan alınır.
      ['J8 R8 M3 mK2 mH2 dI', '2/0/6'], ['J8 R8 M3 K3 H4 dI', '3/0/5'], ['J8 R8 M3 mK2 mH2 dI mH2 dK', '3/0/5'],
      // Kısmi karar: bölünen lotların kırmızı payı bir kez sayılır.
      ['J8 R8 M3 mK2 mH2 dK1k dK', '3/0/5'], ['J8 R8 M3 mK2 mH2 dK1k dR', '2/0/6'], ['J8 R8 M3 mK2 mH2 dR1k dK', '2/0/6'], ['J8 R8 M4 mK3 mH3 dK1k dR1k dK', '3/0/5'], ['J8 R8 M4 mK3 mH3 dR2k dK', '2/0/6'],
      ['J8 R8 M3 mK2 mH2 dK K5', '8/0/0'], ['J8 R8 M3 mK2 mH2 dK mT3', '3/0/5'],
    ] as const) {
      const r = await kos(true, d);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${d}: ${r.lotlar}`);
    }
  });
  // 5755: hurda kararında çıkan, ayrılan parçaların kendisidir; kabul edilmişin yanında ayrılan reddedilmiş parçanın yerine ikinci sağlam düşmez.
  test('5755: hurda kararında ayrılan her parça kendi satırından çıkar (iki ayar)', async () => {
    for (const lotlu of [true, false]) for (const [d, beklenen] of [
      ['J8 R8 M3 mK2 mH2 dH', '1/0/5'], ['J8 R8 M3 mK2 mH1 dH', '2/0/5'], ['J8 R8 M3 mK1 mH2 dH', '1/0/5'], ['J8 R8 M3 mK2 mH3 dH', '0/0/5'],
      ['J8 R8 M3 mK2 mH2 dH1k dK', '2/0/5'], ['J8 R8 M3 mK2 mH2 dK1k dH', '2/0/5'], ['J8 R8 M3 mK2 mH2 dH mK1 K5', '6/0/0'],
      // Bölünmemiş iş: sağlamı yeten ayırma reddedileni almaz, yetmeyen kalanını alır.
      ['J8 R3 H4 dH', '1/0/3'], ['J8 R3 H6 dH', '0/0/2'], ['J8 R3 H6 dH K1', '1/0/1'],
    ] as const) {
      const r = await kos(lotlu, d);
      assert.equal([r.serbest, r.sartli, r.red].join('/'), beklenen, `${d} ${String(lotlu)}: ${r.lotlar}`);
    }
  });
});
