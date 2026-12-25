import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { carpanliHataliOrtami, rota } from './carpanli-hatali-ortak.test.ts';

// 5085: bir mamule 3 parça işleyen dal adımında tekrar işlenen 27 parçanın bir kısmı yeniden hatalı; elle verilen malzeme ayrılan kol
// açıkken geri alınamaz. Veriler uydurmadır.
describe('5085 çarpanlı dal adımının tekrarı ve elle verileni geri alma (gerçek PostgreSQL)', () => {
  const t = carpanliHataliOrtami('stok_hatali_dar_op_carpan');
  const { kur, verildi, say, sayimYaz, bitir, karar, hatali, kalaniSay, basla, makineVer, tx, kim, bitti, istek, denkMi, o } = t;
  before(() => { t.kanalSec('ret'); });
  const tekrarda = async (e: number, adet: number): Promise<void> => {
    await makineVer(e); await tx((db) => emirBaslat(db, kim('operator'), e));
    await karar(await hatali(e, adet), 'rework'); await say(e, adet); await basla(e);
  };

  for (const elle of [null, '45']) for (const op of [10, 20]) for (const son of ['rework', 'kabul'] as const) {
    test(`KN-27 OP ${String(op)}, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}: 27 parçanın tekrarında 9'u ${son}`, async () => {
      const x = await kur({ adimlar: rota(3) });
      if (elle !== null) await verildi(x, elle);
      if (op === 20) await say(x.id, 27);
      await tekrarda(x.id, 27);
      const h = await hatali(x.id, 9);
      await karar(h, son);
      if (son === 'rework') await kalaniSay(h.kol, 9);
      await sayimYaz(x.id, 17); await bitir(x.id);
      if (op === 10) await say(x.id, 27, 0, 20);
      await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
      await bitti(x);
    });
  }

  test('KN-28: ayrılan kol açıkken elle verilen geri alınamaz, iş biter', async () => {
    const x = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    const hareket = await verildi(x, '45');
    await tekrarda(x.id, 9);
    const h = await hatali(x.id, 4);
    await karar(h, 'rework');
    const c = await istek<{ mesaj: string }>('yonetici', 'POST', `/stok/hareketler/${String(hareket)}/geri-al`, {});
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    const ayrilan = (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [x.ham]))!.m;
    assert.ok(ayrilan <= 45, String(ayrilan));
    await kalaniSay(h.kol, 4);
    await sayimYaz(x.id, 4); await bitir(x.id);
    await kalaniSay(x.id, 9);
    await denkMi(x);
  });
});
