import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecKararOrtami } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5533: şartlı parça çok parçalı üründe, şartlı malzemeyle, yeniden hatalı ayrılınca ve eski yanlış kaydın üstünde. Veriler uydurmadır.
const IKI_PARCA: Rota = { ad: 'ürüne iki parça', malzemesiz: [], adimlar: [{ op: 10, dal: 'A', ham: '5', carpan: 2, oncul: [] }, { op: 20, dal: 'A', carpan: 2, oncul: [10] }, { op: 40, oncul: [20] }] };
const MALZEME_SONDA: Rota = { ad: 'malzeme son operasyonda', malzemesiz: [], adimlar: [{ op: 10 }, { op: 20 }, { op: 30, ham: '5' }] };
const UC: Rota = { ad: 'düz', malzemesiz: [], adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] };
for (const lotlu of [true, false]) describe(`5533 şartlı parça ve malzeme, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = gecKararOrtami(`stok_sartli_urun_yollar_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);
  const urunu = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await t.durum(x) as { kart: string; kalite: string; m: number }[]).filter((s) => s.kart === 'ürün').map((s) => [s.kalite, s.m]));
  test('ürüne iki parça giriyorsa her şartlı parça ayrı ürüne düşer; azaltılıp yeniden sayılınca aynı', async () => {
    for (const n of [1, 3]) {
      t.kanalSec('ret');
      const x = await t.isAc(IKI_PARCA, 'ret');
      const [h] = await t.hataliylaBitir(x.id, 18 - n, n);
      await t.karar(h!, 'sartli_kabul');
      await t.say(x.id, 20, 18);
      await t.basla(x.id, 40);
      await t.sayimYaz(x.id, 8);
      assert.deepEqual(await urunu(x), { serbest: 9 - n, sartli: n });
      await t.sayimYaz(x.id, -9);
      assert.deepEqual(await urunu(x), {});
      await t.sayimYaz(x.id, 9);
      await t.bitir(x.id);
      await t.bitti(x, { serbest: 9 - n, sartli: n });
    }
  });
  test('son operasyonda giren ham madde şartlıysa sayımın bütün ürünü şartlıdır', async () => {
    const x = await t.isAc(MALZEME_SONDA, 'ret');
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE malzeme_id = $1", [x.ham]);
    for (const op of [10, 20, 30]) await t.say(x.id, op, 9);
    await t.urun(x, { sartli: 9 });
  });
  // Akış kapalıyken şartlı parçanın hurdası serbest satırdan düşer; o satır ayrı işin konusudur.
  if (lotlu) test('şartlı kabul edilmiş parça yeniden hatalı ayrılıp hurdaya çıkarsa üründe şartlı kalmaz', async () => {
    const x = await t.isAc(UC, 'terminal');
    const [a] = await t.hataliylaBitir(x.id, 7, 2);
    await t.say(x.id, 20, 7);
    await t.karar(a!, 'sartli_kabul');
    const [b] = await t.hataliylaBitir(a!.kol, 1, 1);
    await t.karar(b!, 'hurda');
    await t.kalaniSay(x.id, 8);
    await t.bitti(x, { serbest: 7, sartli: 1 });
  });
  test('düzeltmeden önce toptan şartlı yazılmış ürün: sayım azaltılır, sıfırlanır, yeniden sayılınca doğru girer; eksi kalmaz', async () => {
    const x = await t.isAc(UC, 'ret');
    const [h] = await t.hataliylaBitir(x.id, 8, 1);
    await t.karar(h!, 'sartli_kabul');
    await t.say(x.id, 20, 9);
    await t.basla(x.id, 30);
    await t.sayimYaz(x.id, 8);
    // Eski yazım: ikinci sayımın sekizi tek satırda, şartlı.
    const sahip = t.o().sahip;
    await sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    try {
      await sahip.sorgu(`UPDATE stok_hareketi h SET hedef_kalite_durumu = 'sartli' FROM uretim_emri e WHERE e.id = $1 AND h.malzeme_id = e.malzeme_no AND h.tur = 'giris' AND h.miktar = 7`, [x.id]);
    } finally { await sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER'); }
    await sahip.sorgu(`UPDATE stok_bakiye b SET miktar = b.miktar + CASE b.kalite_durumu WHEN 'sartli' THEN 7 ELSE -7 END FROM uretim_emri e WHERE e.id = $1 AND b.malzeme_id = e.malzeme_no`, [x.id]);
    assert.deepEqual(await urunu(x), { serbest: 1, sartli: 8 });
    await t.sayimYaz(x.id, -4);
    const u = await urunu(x);
    assert.equal((u['serbest'] ?? 0) + (u['sartli'] ?? 0), 5);
    await t.sayimYaz(x.id, -5);
    assert.deepEqual(await urunu(x), {});
    await t.sayimYaz(x.id, 9);
    await t.bitir(x.id);
    await t.bitti(x, { serbest: 8, sartli: 1 });
  });
});
