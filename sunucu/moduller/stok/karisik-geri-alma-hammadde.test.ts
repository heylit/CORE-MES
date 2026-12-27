import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

describe('dağıtılmış işte geri alınan sayım hammaddenin ayrılanını değiştirmez (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_karisik_geri_alma_hammadde');
  before(() => t.kanalSec('terminal'));

  // İkinci malzeme iki adımda da kullanılır: ayrılanı bütün işin ihtiyacıdır, bu adımın payını aşan kısmı sonraki adımındır.
  test('sonraki adımın hammaddesi, ayrılanı eksik öteki partiye geçmez', async () => {
    const k = await t.kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20, ikinci: '2' }, { op: 30, ikinci: '2' }], adet: 5, stok: '25' });
    await t.say(k.id, 5, 0, 10);
    const [a, b] = await t.dagit(k.id, [2, 3]) as [number, number];
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 12)', [k.ikinci, b]);
    const ayrilanlar = async (): Promise<number[]> => Promise.all([a, b].map(async (e) => (await t.o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [k.ikinci, e]))!.m));
    await t.basla(a, 20);
    await t.basla(b, 20);
    const once = await ayrilanlar();
    assert.deepEqual(once, [0, 10]);
    await t.sayimYaz(b, 1);
    await t.sayimYaz(b, -1);
    assert.deepEqual(await ayrilanlar(), once);
  });
});
