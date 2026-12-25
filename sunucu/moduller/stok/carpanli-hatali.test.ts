import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { carpanliHataliOrtami, rota } from './carpanli-hatali-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5069: çarpanlı dal adımında elle verilen malzeme, sonradan ayırma ve iptal. Kararların tam dizisi carpanli-hatali-<karar> dosyalarındadır.
describe('5069 çarpanlı dal adımında ayırma ve iptal (gerçek PostgreSQL)', () => {
  const t = carpanliHataliOrtami('stok_carpanli_hatali');
  const { kanalSec, kur, verildi, hatali, karar, kararVer, hataliylaBitir, say, basla, bitir, sayimYaz, istek, bitti, adet, hedef, hedefler } = t;
  before(() => { kanalSec('ret'); });

  for (const elle of ['45', '10']) test(`hammaddenin ${elle} kg'ı elle verilmiş, 9 parça tekrar işlenir`, async () => {
    const x = await kur({ adimlar: rota(3).filter((a) => a.op !== 20).map((a) => (a.op === 60 ? { ...a, oncul: [10, 40] } : a)) });
    await verildi(x, elle);
    const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
    await kararVer(h, 'rework', 9);
    await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
    await bitti(x);
  });

  for (const n of [3, 9]) test(`sayılmış 26 sağlamdan ${String(n)} parça ayrılır`, async () => {
    const x = await kur({ adimlar: rota(3) });
    await basla(x.id); await sayimYaz(x.id, 25);
    const c = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${x.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: n, saglamdan: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await sayimYaz(x.id, 1); await bitir(x.id);
    assert.deepEqual(await hedefler(x.id, 10, 20), [27 - n, 27 - n]);
    await karar({ kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: true }, 'kabul');
    await say(x.id, 27, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
    await bitti(x);
  });

  test('yanlış ayırma iptal edilir: parça işe döner, mamul adedi değişmez', async () => {
    const x = await kur({ adimlar: rota(3) });
    await basla(x.id); await sayimYaz(x.id, 9);
    const h = await hatali(x.id, 9);
    assert.equal(await hedef(x.id, 10), 18);
    const c = await istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await adet(x.id), 9);
    assert.deepEqual(await hedefler(x.id, 10, 20, 60), [27, 27, 9]);
    await sayimYaz(x.id, 17); await bitir(x.id);
    await say(x.id, 27, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
    await bitti(x);
  });
});
