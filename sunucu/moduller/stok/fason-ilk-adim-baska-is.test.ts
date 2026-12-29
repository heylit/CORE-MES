import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464: raftakinin başka işe ayrılmış kısmı fasona gitmez; ayrılanı firmada duran iş raftaki satırda görünmez.
describe('ilk operasyonu fason iş: firmadakinin başka işe ve sayım listesine etkisi', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_baska_is');
  test('ikinci gidiş, raftakinin başka işe ayrılmış kısmını almaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '65' });
    const y = await t.isKur({ stok: '0' });
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [x.k.ham]);
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 40)', [x.k.ham, y.k.id]);
    assert.equal(((await t.gidisYaz(x, 5)).govde as { uyari?: string }).uyari, undefined);
    assert.match(((await t.gidisYaz(x, 4)).govde as { uyari?: string }).uyari ?? '', /4 adedin malzemesi boşta yok/);
    assert.deepEqual((await t.ozetle(x, x.k.ham)).map((s) => s[2]).sort(), [25, 40]);
  });
  test('ayrılanının hepsi firmada duran iş, sayım listesinde raftaki satırda yazmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0' });
    const raf = await t.konumAc('EP-RAF-1', 'raf_gozu');
    await t.koy(x.k.ham, raf, '100');
    const satir = async (): Promise<string | null | undefined> => (await t.istek<{ satirlar: { raf: string; emirNo: string | null }[] }>('yonetici', 'GET', '/stok/sayim-listesi')).govde.satirlar.find((s) => s.raf === 'EP-RAF-1')?.emirNo;
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [x.k.id]);
    assert.equal(await satir(), null);
    assert.equal((await t.gidisYaz(x, 9)).durum, 200);
    assert.equal(await t.ayrilan(x), 45);
    assert.equal(await satir(), null);
  });
});
