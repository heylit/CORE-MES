import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBitir, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

describe('5458 hepsi hatalı işte kararın bir kısmı gelince sonraki operasyon (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami('stok_karar_bekleyen_kismi');
  const { kim, tx, yolla } = t;
  const kismi = (kayit: number, karar: 'hurda' | 'kabul', adet: number, beklenenAdet: number) =>
    tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, { karar, not: 'ORN not', ncrKimlik: null, adet, beklenenAdet }));
  test('9 parçanın 2 si kabul: OP 30 başlar, yalnız 2 sayılır; kalan 7 kararını bekler', async () => {
    const { k, h, sonraki } = await t.hepsi();
    await kismi(h.kayit, 'kabul', 2, 9);
    await t.makineliBaslat(k.id, sonraki.id);
    await t.reddeder(k, () => t.sayAdim(k.id, sonraki.id, 3), /OP 30 için yalnız gelen 2 parça sayılır/);
    await t.sayAdim(k.id, sonraki.id, 2);
    await t.reddeder(k, () => t.sayAdim(k.id, sonraki.id, 1), /OP 30 için yalnız gelen 2 parça sayılır/);
    await t.reddeder(k, () => t.sayAdim(k.id, sonraki.id, 1, 'hurda'), /OP 30 için yalnız gelen 2 parça sayılır/);
    await t.reddeder(k, () => yolla((db) => emirBitir(db, kim('yonetici'), k.id, 3, undefined, sonraki.id)), /./);
    await tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar: 'kabul', not: 'ORN not', ncrKimlik: null, beklenenAdet: 7 }));
    await t.sayAdim(k.id, sonraki.id, 7);
    await t.bitirAdim(k.id, sonraki.id);
    await t.bitti(k, 9);
    assert.equal(await t.urun(k), 9);
  });
  for (const tur of ['hurda', 'ilk parça bekleyen'] as const) test(`tekrarda yalnız ${tur} sayılmışsa da hurda ve kabul durur`, async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => {
      await t.baslat(h.kol, tekrar.id);
      if (tur === 'hurda') await t.sayAdim(h.kol, tekrar.id, 1, 'hurda');
      else await yolla((db) => t.sayBekler(db, h.kol, tekrar.id, 1));
    });
    for (const karar of ['hurda', 'kabul'] as const) await t.reddeder(k, () => t.karar(h, karar), /OP 20 üzerinde 1 parça kalite kararı gelmeden sayılmış/);
    await t.karar(h, 'rework');
  });
});
