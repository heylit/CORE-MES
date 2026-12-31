// 5830: üst iş, alt işin istasyonunda duran parçayı taşımadan sayar; ürün parçanın kararını yine taşır.
// Dizinin yazımı alt-parca-karari-ortak'tadır; baştaki sayı alt işin sağlam adedidir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

const DIZILER: readonly (readonly [string, string])[] = [
  ['0 u10+6 u20+6 u30+6', '0/0/6/0 e6 d6'],
  ['0 Aret u10+6 u20+6 u30+6', '0/0/0/6 e6 d6'],
  ['0 Asartli u10+6 u20+6 u30+6', '0/6/0/0 e6 d6'],
  ['1 u10+3 u10+3 u20+6 u30+6', '1/0/5/0 e6 d6'],
  ['0 u10+9 u20+9 u30+9', '3/0/6/0 e9 d6'],
  ['0 h10+1 u10+5 u20+5 u30+5', '0/0/5/0 e6 d6'],
  ['0 u10+6 u10-6 Aonay u10+6 u20+6 u30+6', '6/0/0/0 e6 d6'],
  ['0 u10?6 Uonay u20+6 u30+6', '0/0/6/0 e6 d6'],
  ['1 u10?6 Uonay u20+6 u30+6', '1/0/5/0 e6 d6'],
  ['0 u10?6 Uret u20+6 u30+6', '0/0/0/6 e6 d6'],
  ['0 u10+6 u20+6 G dk u30+6', '0/0/6/0 e6 d6'],
  // Son operasyondan başlayarak sayım: eksiden alınan parçanın kararı, sayılmış ürüne sonradan işler.
  ['0 Aret u10+6 u30+6 u20+6', '0/0/0/6 e6 d6'],
  ['0 Aret u30+6 u20+6 u10+6', '0/0/0/6 e6 d6'],
  ['0 u30+6 u20+6 u10+6', '0/0/6/0 e6 d6'],
  ['0 u30+6 u10+6 u20+6', '0/0/6/0 e6 d6'],
  ['0 u30+3 u10+6 u20+6 u30+3', '0/0/6/0 e6 d6'],
  ['1 u30+6 u20+6 u10+6', '1/0/5/0 e6 d6'],
];

describe('taşınmamış kararsız alt parçayla sayım', { timeout: 280_000 }, () => {
  const { adim, defter, hal, kur } = kararliAltParcaOrtami('alt_parca_tasinmadan');
  for (const lotlu of [true, false]) {
    const akis = lotlu ? 'açık' : 'kapalı';
    for (const [dizi, beklenen] of DIZILER) test(`lot akışı ${akis}: ${dizi}`, async () => {
      const [saglam, ...adimlar] = dizi.split(' '), c = await kur(lotlu, Number(saglam)), iz: string[] = [];
      for (const o of adimlar) { await adim(c, o); iz.push(`${o}: ${await hal(c)}`); }
      assert.equal(await hal(c), beklenen, iz.join(' | '));
      await defter();
    });
  }
});
