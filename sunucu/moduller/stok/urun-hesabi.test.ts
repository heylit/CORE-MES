// 5494, 5493: reddedilen parça, operasyonlar sırasız sayılsa ya da ham madde elle verilse de serbest ürün olmaz. Adetler [serbest, bekleyen, red].
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

const AYARLAR = [{}, { lotlu: true }] as const;

describe('5493 ham maddesi elle verilen iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, denge, elleVer, istek, izle, o, olur, sonuc, urunYeri } = urunHesabiOrtami('stok_urunhesabi_elle');
  for (const ayar of AYARLAR) for (const adet of [35, 12, 10]) test(`K1, K2: ${String(adet)} adet elle, ${JSON.stringify(ayar)}`, async () => {
    for (const [olaylar, urun] of [
      ['10+31 10?4 10ret 20+35 30+35', [31, 0, 4]], ['10+31 10?4 20+35 10ret 30+35', [31, 0, 4]], ['10+31 10?4 20+35 30+35', [31, 4, 0]],
    ] as const) {
      const e = await ac(ayar);
      await elleVer(e, adet);
      assert.deepEqual(await sonuc(e, olaylar), urun, olaylar);
      if (urun[1] === 0) continue;
      assert.deepEqual(await sonuc(e, adet === 12 ? '10onay' : '10ret'), adet === 12 ? [35, 0, 0] : [31, 0, 4]);
    }
    await denge();
  });
  test('K3, K6: her olaydan sonra ürün, malzemesi elle verilmemiş eşiyle aynıdır', async () => {
    for (const [adet, olaylar] of [
      [35, '10+5 10?4 20+6 30+3 10ret 20+3 30+6'], [7, '10?4 10+8 20+7 10ret 30+7 20+5 30+5'], [10, '20+2 10?1 10?4 30+3 10ret 10+1 20+4 30+1 30+2 20+1 10+1 30+1'], [6, '10+9 10?4 30+9 10ret 20+13 30+4'],
      [12, '10+8 10?4 20+12 30+12 10ret 30-5 30+5'],
    ] as const) for (const ayar of AYARLAR) {
      const e = await ac(ayar);
      await elleVer(e, adet);
      const izi = await izle(e, olaylar);
      assert.deepEqual(izi, await izle(await ac(ayar), olaylar), olaylar);
    }
    await denge();
  });
  test('K22: malzeme iş sürerken elle verilirse önceden yazılmış ret ikinci kez yazılmaz', async () => {
    const e = await ac();
    assert.deepEqual(await sonuc(e, '10+5 10?3 10ret 20+8 30+8'), [5, 0, 3]);
    await elleVer(e, 5);
    assert.deepEqual(await sonuc(e, '10+6 20+6 30+6'), [11, 0, 3]);
    assert.deepEqual(await sonuc(e, '10?2 20+2 30+2 10ret'), [11, 0, 5]);
    await denge();
  });
  test('K24: işe yazılan elle çıkışın açıklaması sayımınkine benzese de ürüne yazılmış redden düşülmez', async () => {
    for (const [geriAl, urun] of [[false, [11, 0, 2]], [true, [11, 0, 4]]] as const) {
      const e = await ac();
      assert.deepEqual(await sonuc(e, '20+10 30+10 10+6 10?4 10ret'), [6, 0, 4]);
      const { emirNo } = (await o().vt.tek<{ emirNo: string }>('SELECT emir_no AS "emirNo" FROM uretim_emri WHERE id = $1', [e.id]))!;
      await olur(istek('yonetici', 'POST', '/stok/cikis', { ...await urunYeri(e), miktar: '2', cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, kaliteDurumu: 'red', aciklama: `Üretim sayımı · emir ${emirNo}` }));
      if (geriAl) await olur(istek('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [(await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_hareketi WHERE uretim_emri_id = $1', [e.id]))!.id] }));
      assert.deepEqual(await sonuc(e, '10+5 20+5 30+5'), urun, String(geriAl));
    }
    await denge();
  });
});
