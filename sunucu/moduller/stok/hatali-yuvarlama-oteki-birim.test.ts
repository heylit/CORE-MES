import { describe, test } from 'node:test';
import { YUVARLAMA_DIZILERI, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: hatalı parça ayrılmış işte yuvarlama, öteki birimler', { timeout: 280_000 }, () => {
  const { ikiYonde } = yuvarlamaOrtami('stok_hatali_yuvarlama_o');
  for (const birim of ['2.1234', '0.0005', '1.25']) for (const [ad, adet, adimlar] of YUVARLAMA_DIZILERI) test(`${birim} kg, ${ad}: tamken temiz, azken uyarır`, () => ikiYonde(birim, adet, adimlar));
});
