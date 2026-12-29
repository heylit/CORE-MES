import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

const ROTALAR: Record<string, DalAdimi[]> = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }],
};

// Hammaddesi stokta yokken sayılan OP 10'un parçası lotsuzdur. OP 10'da 8 parçanın 4'ü sayılıp
// OP 20'nin istasyonuna gelmiştir (bu rotalarda OP 20 başka istasyondaki parçayı da harcar); 1'i geri yoldayken 6 sayılır, OP 10'un kalanı sonra gelir.
describe('stok: öncüllü ve dallı rotada yoldakini aşan sayım (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = kararBekleyenOrtami('stok_yoldaki_asan_dalli');
  const { o } = t;
  for (const [ad, adimlar] of Object.entries(ROTALAR)) test(`${ad} rota: eksi sayan istasyonda kalır, kalan gelince kapanır`, async () => {
    const k = await t.kur({ adet: 8, stok: '0.001', adimlar });
    const a10 = await t.adim(k.id, (a) => a.op === 10);
    await t.makineliBaslat(k.id, a10.id);
    await t.sayAdim(k.id, a10.id, 4);
    await t.baskaIstasyona(k.id);
    const a20 = await t.adim(k.id, (a) => a.op === 20);
    const yeni = (await o().sahip.tek<{ y: number }>("SELECT k.id AS y FROM uretim_emirleri_is_emri i JOIN stok_konum k ON k.istasyon_id = i.istasyon_id AND k.tur = 'istasyon' WHERE i.id = $1", [a20.id]))!.y;
    const statuId = (await o().sahip.tek<{ s: number }>('SELECT statu_id AS s FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND parti_id IS NULL AND miktar > 0', [k.ham]))!.s;
    const gonderilir = async (adet: number, kaynak: number, hedef: number): Promise<{ id: number; surum: number }> => {
      const c = await t.istek<{ teslim: { id: number; surum: number }; mesaj?: string }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: k.ham, miktar: String(adet * 5), statuId, partiId: null, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(c.durum, 200, c.govde.mesaj);
      return c.govde.teslim;
    };
    const alinir = async (x: { id: number; surum: number }, adet: number): Promise<void> => {
      const c = await t.istek<{ mesaj?: string }>('operator', 'POST', `/stok/teslimler/${String(x.id)}/teslim-al`, { surum: x.surum, alinan: String(adet * 5) });
      assert.equal(c.durum, 200, c.govde.mesaj);
    };
    const duran = async (): Promise<number[]> => (await Promise.all([k.konum, yeni].map((y) => o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float8 / 5 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [k.ham, y, statuId])))).map((x) => x!.m);
    await alinir(await gonderilir(4, k.konum, yeni), 4);
    const geri = await gonderilir(1, yeni, k.konum);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, a20.id));
    await t.sayAdim(k.id, a20.id, 6);
    assert.deepEqual(await duran(), [0, -2]);
    await alinir(geri, 1);
    assert.deepEqual(await duran(), [0, -2]);
    await t.sayAdim(k.id, a10.id, 4);
    await t.bitirAdim(k.id, a10.id);
    await alinir(await gonderilir(4, k.konum, yeni), 4);
    await t.sayAdim(k.id, a20.id, 2);
    assert.deepEqual(await duran(), [0, 0]);
  });
});
