import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085, 5096: son adımda da parça ayrılmış işte, kolun tekrar adımında parçanın bir kısmı yeniden hatalı çıkar. Her iş kendi adediyle biter,
// işlerin sağlamı stoğa giren ürüne eşittir, malzeme bir kez düşer. 9 parça, 5 kg/parça. Veriler uydurmadır.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];

describe('5085 tekrar adımından ayrılan parça ve son adımda da hatalı ayrılan iş (gerçek PostgreSQL)', () => {
  const { hataliylaBitir, hataliylaKolsuz, kanalSec, karar, kur, o, say, stok, verildi } = hataliElleOrtami('stok_hatali_dar_op_son');
  before(() => { kanalSec('ret'); });
  const siradaki = (id: number): Promise<{ id: number; adet: number } | null> => o().sahip.tek(
    `WITH RECURSIVE a(id) AS (SELECT $1::int UNION SELECT u.id FROM a JOIN uretim_emri u ON u.ust_emir_id = a.id)
     SELECT u.id, u.adet FROM uretim_emri u JOIN a ON a.id = u.id JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id AND i.durum = 'bekliyor'
      WHERE u.durum NOT IN ('iptal', 'bitti') ORDER BY u.id DESC LIMIT 1`, [id]);
  const bitirVeBak = async (k: Awaited<ReturnType<typeof kur>>, biten: number, hurdali?: { is: number; saglam: number }): Promise<void> => {
    // Hurda olan kolun adedi ayrıldığı işe döner, sayılacak parça azdır.
    for (let e = await siradaki(k.id); e != null; e = await siradaki(k.id)) await say(e.id, e.id === hurdali?.is ? hurdali.saglam : e.adet);
    const isler = await o().sahip.sorgu<{ durum: string; adet: number; saglam: number | null }>(
      `WITH RECURSIVE a(id) AS (SELECT $1::int UNION SELECT u.id FROM a JOIN uretim_emri u ON u.ust_emir_id = a.id)
       SELECT u.durum, u.adet, u.saglam_adet AS saglam FROM uretim_emri u JOIN a ON a.id = u.id ORDER BY u.id`, [k.id]);
    assert.ok(isler.every((i) => i.durum === 'bitti' || i.durum === 'iptal'), JSON.stringify(isler));
    const urun = (await o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)', [k.id]))!.m;
    assert.deepEqual({ urun, saglam: isler.reduce((t, i) => t + (i.saglam ?? 0), 0), ham: await stok(k.ham) }, { urun: biten, saglam: biten, ham: {} }, JSON.stringify(isler));
  };
  const hazirla = async (elle: string | null, gecilen: number) => {
    const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    if (elle !== null) await verildi(k, elle);
    for (let i = 0; i < gecilen; i += 1) await say(k.id, 9);
    return k;
  };
  const kalanSaglam = (k: Karar, adet: number): number => (k === 'hurda' ? 0 : adet);

  for (const son of ['kabul', 'rework', 'hurda'] as const) for (const elle of [null, '10'] as const) {
    const hal = `${son}, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}`;
    test(`KN-29 orta adımda ayrılan 8'in tekrarında 5'i yeniden hatalı, üstte kalan 1 son adımda ayrılmış: ${hal}`, async () => {
      const k = await hazirla(elle, 1);
      const h = (await hataliylaBitir(k.id, 1, 8))[0]!, ustte = await hataliylaKolsuz(k.id, 1);
      await karar(h, 'rework'); await say(h.kol, 8);
      const ic = (await hataliylaBitir(h.kol, 3, 5))[0]!;
      assert.equal(ic.kolAcildi, true);
      await karar(ic, son); await karar(ustte, 'kabul');
      await bitirVeBak(k, 4 + kalanSaglam(son, 5), son === 'hurda' ? { is: h.kol, saglam: 3 } : undefined);
    });
    test(`KN-30 kolun son adımında hepsi, tekrarında 5'i yeniden hatalı, üstte kalan 1 son adımda ayrılmış: ${hal}`, async () => {
      const k = await hazirla(elle, 1);
      const h = (await hataliylaBitir(k.id, 1, 8))[0]!, ustte = await hataliylaKolsuz(k.id, 1);
      await karar(h, 'kabul');
      const sonda: Ayrilan = await hataliylaKolsuz(h.kol, 8);
      await karar(sonda, 'rework'); await say(sonda.kol, 8);
      const ic = (await hataliylaBitir(sonda.kol, 3, 5))[0]!;
      await karar(ic, son); await karar(ustte, 'kabul');
      await bitirVeBak(k, 4 + kalanSaglam(son, 5));
    });
    test(`KN-31 işin son adımında hepsi, tekrarında 5'i, onun tekrarında 2'si yeniden hatalı: ${hal}`, async () => {
      const k = await hazirla(elle, 2);
      await karar(await hataliylaKolsuz(k.id, 9), 'rework'); await say(k.id, 9);
      const h = (await hataliylaBitir(k.id, 4, 5))[0]!;
      await karar(h, 'rework'); await say(h.kol, 5);
      const ic = (await hataliylaBitir(h.kol, 3, 2))[0]!;
      await karar(ic, son);
      await bitirVeBak(k, 7 + kalanSaglam(son, 2));
    });
  }
});
