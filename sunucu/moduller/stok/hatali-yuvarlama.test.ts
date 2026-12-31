import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { YUVARLAMA_DIZILERI, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: hatalı parça ayrılmış işte yuvarlama', { timeout: 280_000 }, () => {
  const { ihtiyac, ikiYonde, kos } = yuvarlamaOrtami('stok_hatali_yuvarlama');
  for (const birim of ['1.3333', '0.0175']) for (const [ad, adet, adimlar] of YUVARLAMA_DIZILERI) test(`${birim} kg, ${ad}: tamken temiz, azken uyarır`, () => ikiYonde(birim, adet, adimlar));

  // Verilen malzeme çoğalmaz, azalmaz: hurda olmayan dizide işlenen, ayrılan ve kalan toplamı verilendir.
  test('0,001 kaybolmaz', async () => {
    for (const birim of ['1.3333', '0.0175']) assert.equal((await kos(birim, 9, 0, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }, { karar: 'red', kacinci: 0 }])).ham, ihtiyac(9, birim));
  });
});
