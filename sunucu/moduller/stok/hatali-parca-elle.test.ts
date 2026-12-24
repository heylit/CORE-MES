import { before, describe, test } from 'node:test';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5058: işe elle malzeme verilmişken ayrılan hatalı parça kabul edilir, reworke gider ya da hurda olur. 9 adet, 3 adım, hammadde OP10'da 5 kg
// (stok 45). Ölçü: iş biter, stok sıfıra iner, eksi satır ve ayrılan kalmaz, terminal eksik uyarısı vermez. Veriler uydurmadır.
describe('5058 elle malzeme verilmiş işte hatalı parça (gerçek PostgreSQL)', () => {
  const { kanalSec, kur, verildi, denkMi, karar, kalaniSay, hataliylaBitir } = hataliElleOrtami('stok_hatali_elle');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    // 45: hepsi elle; 27 ve 10: bir kısmı stoktan; 0: elle verilmemiş (karşılaştırma).
    for (const elle of ['45', '27', '10', '0']) for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) test(`K1: OP10'da 2 hatalı, karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur();
      if (elle !== '0') await verildi(x, elle);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, k);
      await kalaniSay(h.kol, 2);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const [a, b] of [['kabul', 'kabul'], ['kabul', 'rework'], ['rework', 'sartli_kabul']] as const) for (const elle of ['45', '10']) test(`K3: iki kayıt, kararlar ${a} ve ${b}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      const [h1, h2] = await hataliylaBitir(x.id, 6, 2, 1) as [Ayrilan, Ayrilan];
      await karar(h1, a); await karar(h2, b);
      await kalaniSay(h1.kol, 2); await kalaniSay(h2.kol, 1);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });
  });
});
