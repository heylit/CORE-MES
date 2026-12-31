// 5830: kararı verilmemiş ya da reddedilmiş alt parçayla yapılan üst ürün serbest çıkmaz. Parça üst istasyona işsiz gönderilmiş ya da hiç taşınmamıştır.
// Dizinin yazımı alt-parca-karari-ortak'tadır; baştaki sayı alt işin sağlam adedidir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

type Dizi = readonly [string, string];
const YERINDE: readonly Dizi[] = [
  ['0 G u10+6 u20+6 u30+6', '0/0/6/0 e0 d0'],
  ['0 Aret G u10+6 u20+6 u30+6', '0/0/0/6 e0 d0'],
  ['0 Asartli G u10+6 u20+6 u30+6', '0/6/0/0 e0 d0'],
  ['1 G u10+1 u10+5 u20+6 u30+6', '1/0/5/0 e0 d0'],
  ['0 G Aonay u10+6 u20+6 u30+6', '6/0/0/0 e0 d0'],
  ['0 G u10+2 Aonay u10+4 u20+6 u30+6', '4/0/2/0 e0 d0'],
  ['0 G u10+6 u20+6 u30+6 u30-6 u20-6 u10-6', '0/0/0/0 e0 d6'],
  ['0 G u10+6 u10-6 Aonay u10+6 u20+6 u30+6', '6/0/0/0 e0 d0'],
  ['0 G h10+1 u10+5 h20+1 u20+4 u30+4', '0/0/4/0 e0 d0'],
  ['0 Aret G h10+1 u10+5 u20+5 u30+5', '0/0/0/5 e0 d0'],
  ['0 G s+3 u10+3 u20+3 u30+3', '3/0/0/0 e0 d6'],
  ['0 Aret G s+6 u10+6 u20+6 u30+6', '6/0/0/0 e0 d6'],
  ['0 s+3 Aret G u10+6 u20+6 u30+6', '3/0/0/3 e0 d3'],
  ['0 G u10+9 u20+9 u30+9', '3/0/6/0 e3 d0'],
  ['0 G u10?6 Uonay u20+6 u30+6', '0/0/6/0 e0 d0'],
  ['1 G u10?6 Uonay u20+6 u30+6', '1/0/5/0 e0 d0'],
  ['0 G u10?6 Uret u20+6 u30+6', '0/0/0/6 e0 d0'],
];
const TASINMADAN: readonly Dizi[] = [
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
];

describe('kararı verilmemiş alt parçayla sayım', { timeout: 280_000 }, () => {
  const { adim, defter, hal, kur } = kararliAltParcaOrtami('alt_parca_karari');
  for (const lotlu of [true, false]) {
    const akis = lotlu ? 'açık' : 'kapalı';
    for (const [dizi, beklenen] of [...YERINDE, ...TASINMADAN]) test(`lot akışı ${akis}: ${dizi}`, async () => {
      const [saglam, ...adimlar] = dizi.split(' '), c = await kur(lotlu, Number(saglam)), iz: string[] = [];
      for (const o of adimlar) { await adim(c, o); iz.push(`${o}: ${await hal(c)}`); }
      assert.equal(await hal(c), beklenen, iz.join(' | '));
      await defter();
    });
  }
});
