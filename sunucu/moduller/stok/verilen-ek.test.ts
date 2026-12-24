import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5023: biten adımın payı yalnız o adımın çektiğiyle ölçülür; hazır stoktan ayrılan kolun üstüne sayılır. Ölçü [brüt, verilen, stoktan,
// alınacak]; 9 adet x 5 kg. Veriler uydurmadır.
describe('5023 emre verilen: ek diziler (gerçek PostgreSQL)', () => {
  const t = verilenOrtami(ellePayiOrtami('verilen_ek'));
  const { kur, say, basla, sayimYaz, kolAyir, o, satirlar, olcu } = t;

  test('K31b: aynı malzemeyi çeken ikinci adım yarımken birincinin kapanan fire payı değişmez', async () => {
    const k = await kur({ stok: '63' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = $1', [k.ham]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [k.id, k.ham]);
    await say(k.id, 9);
    await olcu(k, [67.5, 45, 18, 0]);
    await basla(k.id); await sayimYaz(k.id, 3);
    await olcu(k, [67.5, 53, 10, 0]);
  });

  test('işlenmiş hazır stoktan kola ayrılan, hiç malzeme çekmemiş ana işin ihtiyacına sayılır', async () => {
    const k = await kur();
    const kol = await kolAyir(k.id, 2, 3);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 15)', [k.ham, k.statuler[0], kol]);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [45, 15, 30, 0] });
  });
});
