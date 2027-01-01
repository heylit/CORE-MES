import { describe, test } from 'node:test';
import { YUVARLAMA_DIZILERI, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: hatalı parça ayrılmış işte yuvarlama, küçük birim, yarım gram', { timeout: 280_000 }, () => {
  const { ikiYonde } = yuvarlamaOrtami('stok_hatali_yuvarlama_kg');
  for (const birim of ['0.0005']) for (const [ad, adet, adimlar] of YUVARLAMA_DIZILERI) test(`${birim} kg, ${ad}: tamken temiz, azken uyarır`, () => ikiYonde(birim, adet, adimlar));
});
