// 5831: alt parça taşınmadan ya da bir bölümü taşınmadan, son operasyon önden ve parça parça sayılınca da ürün alt parçanın kararını taşır.
// Dizinin yazımı alt-parca-karari-ortak'tadır; baştaki sayı alt işin sağlam adedidir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

const DIZILER: readonly (readonly [string, string])[] = [
  ['0 Aret u10+5 u20+6 u30+3 u10+1 u30+3', '0/0/0/6'],
  ['0 u10+5 u20+6 u30+3 u10+1 u30+3', '0/0/6/0'],
  ['1 Aret u30+3 u30+1 u10+3 u20+2 u20+4 u10+3 u30+2', '1/0/0/5'],
  ['1 u20+1 u30+3 u10+1 u20+4 u10+3 u20+1 u10+2 u30+3', '1/0/5/0'],
  ['0 Asartli u10+3 u30+4 u10+2 u20+2 u20+4 u30+1 u10+1 u30+1', '0/6/0/0'],
  ['0 Aret u10+3 u20+1 G u30+3 u10+2 u20+5 u10+1 u30+3', '0/0/0/6'],
  // İşin kendi ilk parçası beklerken taşınmadan giren reddedilmiş alt parça.
  ['0 Aret u10?3 u30+4 u20+3 u10+3 u20+3 u30+2 Uonay', '0/0/0/6'],
  ['0 Aret u10?3 G u10+3 u20+1 u20+1 u20+1 u30+4 u20+2 u30+2 u20+1 Uonay', '0/0/0/6'],
  ['1 Aret u10?2 u10+1 u30+4 u10+3 G u30+2 u20+2 u20+3 u20+1 Uonay', '1/0/0/5'],
];

describe('taşınmamış kararsız alt parçayla sırasız ve parça parça sayım', { timeout: 280_000 }, () => {
  const { adim, defter, hal, kur } = kararliAltParcaOrtami('alt_parca_sirasiz');
  for (const lotlu of [true, false]) for (const [dizi, beklenen] of DIZILER) test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}: ${dizi}`, async () => {
    const [saglam, ...adimlar] = dizi.split(' '), c = await kur(lotlu, Number(saglam)), iz: string[] = [];
    for (const o of adimlar) { await adim(c, o); iz.push(`${o}: ${await hal(c)}`); }
    assert.equal((await hal(c)).split(' ')[0], beklenen, iz.join(' | '));
    await defter();
  });
});
