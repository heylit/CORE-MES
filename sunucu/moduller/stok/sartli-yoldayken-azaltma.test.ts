import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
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

  // Kişinin şartlı yaptığı ürün, teslimle gelen şartlının hesabına girmez.
  test('biri teslimde, biri elle şartlı: birer birer azaltma ve yeniden sayma', async () => {
    const { e } = await t.kos('10+4 S1 Gs1 G3 20+4 30+4 A A'), { id } = await t.kisi('yonetici');
    const u = (await t.o().vt.tek<{ p: number; k: number }>(
      "SELECT b.parti_id::int AS p, b.konum_id::int AS k FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.kalite_durumu = 'serbest' AND b.miktar > 0", [e.id, t.yer.hm]))!;
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: u.p, hedef: 'sartli', aciklama: 'ORN elle', uretimEmriId: e.id, satirlar: [{ konumId: u.k, statuId: null, kaliteDurumu: 'serbest', miktar: '1' }] }));
    const iz = [await t.parcalar(e)];
    for (const o of ['30-1', '30-1', '30-1', '30-1', '30+4']) { await t.yurut(e, o); iz.push(await t.parcalar(e)); }
    assert.deepEqual(iz, [
      'ürün sartli 2, ürün serbest 2', 'OP20 serbest 1, ürün sartli 2, ürün serbest 1', 'OP20 serbest 2, ürün sartli 2', 'OP20 sartli 1, OP20 serbest 2, ürün sartli 1', 'OP20 sartli 1, OP20 serbest 3', 'ürün sartli 1, ürün serbest 3',
    ]);
    await t.defter();
  });
});
