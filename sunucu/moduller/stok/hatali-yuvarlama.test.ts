import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Adim, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: hatalı parça ayrılmış işte yuvarlama', { timeout: 280_000 }, () => {
  const { ihtiyac, ikiYonde, kos } = yuvarlamaOrtami('stok_hatali_yuvarlama');
  const DIZILER: [string, number, Adim[]][] = [
    ['bir ayırma, kalan tek seferde', 9, [{ ayir: 1 }, { say: 7 }]],
    ['iki ayrı ayırma', 9, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }]],
    ['tek ayırmada iki parça', 9, [{ ayir: 2 }, { say: 6 }]],
    ['üç ayırma sayımların arasında', 9, [{ say: 1 }, { ayir: 1 }, { say: 2 }, { ayir: 1 }, { ayir: 1 }, { say: 1 }, { say: 1 }]],
    ['ret verilmiş', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'red', kacinci: 0 }, { say: 6 }]],
    ['biri kabul, biri ret, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { ayir: 1 }, { karar: 'kabul', kacinci: 0 }, { karar: 'red', kacinci: 1 }, { say: 5 }]],
    ['biri şartlı, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'sartli_kabul', kacinci: 0 }, { say: 6 }]],
    ['biri hurda, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'hurda', kacinci: 0 }, { say: 6 }]],
    ['karar sayımdan sonra', 9, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }, { karar: 'kabul', kacinci: 0 }, { karar: 'hurda', kacinci: 1 }]],
  ];
  for (const birim of ['1.3333', '0.0175', '2.1234', '0.0005', '1.25']) for (const [ad, adet, adimlar] of DIZILER) test(`${birim} kg, ${ad}: tamken temiz, azken uyarır`, () => ikiYonde(birim, adet, adimlar));

  // Verilen malzeme çoğalmaz, azalmaz: hurda olmayan dizide işlenen, ayrılan ve kalan toplamı verilendir.
  test('0,001 kaybolmaz', async () => {
    for (const birim of ['1.3333', '0.0175']) assert.equal((await kos(birim, 9, 0, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }, { karar: 'red', kacinci: 0 }])).ham, ihtiyac(9, birim));
  });
});
