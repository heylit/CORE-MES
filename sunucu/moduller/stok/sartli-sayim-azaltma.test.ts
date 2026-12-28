import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { donenKaliteOrtami } from './donen-kalite-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';

// 5435: fasondan şartlı dönen parçanın bir bölümü son adımdan gönderilmişse sağlam sayım, serbest dönendeki gibi istasyonda duran kadar azalır.
// Veriler uydurmadır (ORN-).
describe('stok: şartlı dönen parçanın bir bölümü gönderilmişken sağlam sayım azaltılır (gerçek PostgreSQL)', { timeout: 200_000 }, () => {
  const { o, istek, olur, oda, denge, sonIstasyon, baslat, hal, say, karar, donmus } = donenKaliteOrtami('stok_sartli_azaltma');
  const sayilan = async (e: Emir): Promise<number> => (await o().sahip.tek<{ n: number }>(
    `SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE tur = 'saglam'
        AND is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no DESC LIMIT 1)`, [e.id]))!.n;
  const gonder = async (e: Emir, adet: number, kaliteDurumu: KaliteDurumu, al: boolean): Promise<void> => {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet), statuId: null, partiId: e.parti, kaliteDurumu, kaynak: { konumId: (await sonIstasyon(e)).konum }, hedef: { konumId: await oda() },
      uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    if (al) await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet) }));
  };
  const sonuc = async (kalite: 'serbest' | 'sartli', al: boolean, azaltmalar: number[]): Promise<unknown[]> => {
    const e = await donmus({ [kalite]: 10 }, 'istasyon');
    await baslat(e);
    await say(e, 1);
    await say(e, 6);
    await gonder(e, 6, kalite, al);
    const l: unknown[] = [];
    for (const n of azaltmalar) l.push(await say(e, -n).then(() => 'yazıldı', (h: Error) => h.message), await sayilan(e));
    l.push(Object.fromEntries(Object.entries(await hal(e)).map(([k, m]) => [k.replace(kalite, 'parça'), m])));
    await denge();
    return l;
  };
  for (const al of [true, false]) for (const n of [[1], [1, 2], [4], [5], [7]]) test(`${n.join(', ')} azaltma serbest dönendeki sonucu verir: ${al ? 'teslim alınmış' : 'yolda'}`, async () => {
    const x = await sonuc('sartli', al, n), y = await sonuc('serbest', al, n);
    assert.deepEqual(x, y);
  });
  // Son adımın kendi statüsü yoksa sayım parçayı çevirmez: azaltma da hangi parçanın döneceğini seçmez, kalite dağılımı oynamaz.
  test('serbest ve şartlı bir aradayken azaltma ve geri yazma kaliteyi değiştirmez', async () => {
    const e = await donmus({ serbest: 7, sartli: 3 }, 'istasyon');
    await baslat(e);
    await say(e, 1);
    await say(e, 8);
    await gonder(e, 5, 'serbest', true);
    const once = await hal(e);
    assert.deepEqual(once, { 'istasyon serbest': 2, 'istasyon sartli': 3, 'oda serbest': 5 });
    await say(e, -4);
    assert.deepEqual([await sayilan(e), await hal(e)], [5, once]);
    await say(e, 4);
    assert.deepEqual([await sayilan(e), await hal(e)], [9, once]);
    await denge();
  });
  test('sağlam azaltma, karar bekleyen sayıma dokunmaz', async () => {
    const e = await donmus({ sartli: 10 }, 'istasyon');
    await baslat(e);
    await say(e, 1);
    await say(e, 4);
    await gonder(e, 2, 'sartli', true);
    await say(e, 3, true);
    const once = await hal(e);
    assert.deepEqual(once, { 'istasyon sartli': 5, 'istasyon karar_bekliyor': 3, 'oda sartli': 2 });
    await say(e, -2);
    assert.deepEqual([await sayilan(e), await hal(e)], [3, once]);
    await karar(e, 'onay');
    assert.deepEqual([await sayilan(e), (await hal(e))['istasyon karar_bekliyor']], [6, undefined]);
    await denge();
  });
});
