import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { sartliYoldaOrtami } from './sartli-yolda-ortak.test.ts';

// 5761: şartlı parça yoldayken sayılıp ürün olmuş; sayım azaltılıp yeniden yazılınca şart, verilen adetten çok ürüne geçmez.
const DENEMELER: readonly (readonly [string, string, string, BasIsi?])[] = [
  ['bir ürün', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-1 30+1', 'ürün sartli 2, ürün serbest 2'],
  ['iki ürün', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-2 30+2', 'ürün sartli 2, ürün serbest 2'],
  ['üç ürün', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-3 30+3', 'ürün sartli 2, ürün serbest 2'],
  ['hepsi', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-4 30+4', 'ürün sartli 2, ürün serbest 2'],
  ['birer birer', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-1 30-1 30-1 30+1 30+1 30+1', 'ürün sartli 2, ürün serbest 2'],
  ['art arda', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-1 30+1 30-3 30+3 30-1 30+1', 'ürün sartli 2, ürün serbest 2'],
  ['önceki operasyona kadar', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-2 20-2 20+2 30+2', 'ürün sartli 2, ürün serbest 2'],
  ['sağlam lot önce gelir', '10+4 S2 G2 Gs2 20+4 30+4 A A 30-3 30+3', 'ürün sartli 2, ürün serbest 2'],
  ['kısım kısım sayılmış', '10+5 S2 Gs2 G3 20+5 30+2 30+3 A A 30-4 30+4', 'ürün sartli 2, ürün serbest 3'],
  ['dört adımlı iş', '10+4 S2 Gs2 G2 20+4 30+4 40+4 A A 40-3 40+3', 'ürün sartli 2, ürün serbest 2', { adimlar: 4 }],
  ['kesirli birim', '10+4 S2 Gs2 G2 20+4 30+4 A A 30-3 30+3', 'ürün sartli 2, ürün serbest 2', { birim: '1.3333' }],
];
describe('şartlı parçanın ürünü azaltılıp yeniden yazılır', { timeout: 300_000 }, () => {
  const t = sartliYoldaOrtami('stok_sartli_azaltma');
  for (const [ad, olaylar, beklenen, g] of DENEMELER) test(ad, async () => {
    const r = await t.kos(olaylar, g);
    assert.equal(r.son, beklenen, r.iz.join('\n'));
    await t.defter();
    await t.gecisler();
  });
});
