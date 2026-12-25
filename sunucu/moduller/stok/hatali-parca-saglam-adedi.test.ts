import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5096: orta adımda ayrılan 8 parçanın kolu rotayı kendisi bitirir; üstte kalan 1 parça son adımda ayrılmıştır. Her iş kendi adediyle biter,
// işlerin sağlamı stoğa giren ürüne eşittir. 9 parça, 5 kg/parça. Veriler uydurmadır.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];
interface Is { adet: number; durum: string; saglam: number | null; birlesme: number | null }

describe('5096 son adımda da hatalı ayrılan işin sağlam adedi (gerçek PostgreSQL)', () => {
  const { hataliylaBitir, hataliylaKolsuz, istek, kanalSec, karar, kim, kur, o, say, stok, toplam, tx } = hataliElleOrtami('stok_hatali_saglam');
  before(() => { kanalSec('ret'); });
  const kararVer = (kayit: number, karar: Karar) => tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, { karar, not: 'ORN not', ncrKimlik: null }));
  const isler = (id: number): Promise<Is[]> => o().sahip.sorgu(
    'SELECT adet, durum, saglam_adet AS saglam, birlesme_op_no AS birlesme FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1 ORDER BY id', [id]);
  const urun = async (id: number): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)', [id]))!.m;
  const siradaki = (id: number): Promise<{ id: number; adet: number } | null> => o().sahip.tek(
    `SELECT u.id, u.adet FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id AND i.durum = 'bekliyor'
      WHERE (u.id = $1 OR u.ust_emir_id = $1) AND u.durum NOT IN ('iptal', 'bitti') ORDER BY u.id DESC LIMIT 1`, [id]);

  for (const once of ['kol', 'üst'] as const) for (const [kol, ust] of [['kabul', 'kabul'], ['kabul', 'hurda'], ['kabul', 'rework'], ['rework', 'kabul'], ['hurda', 'kabul']] as const) {
    test(`önce ${once} işin kararı; 8'i ${kol}, kalanı ${ust}: işlerin sağlamı ürün stoğuna eşit, adet eksilmez`, async () => {
      const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
      await say(k.id, 9);
      const h = (await hataliylaBitir(k.id, 1, 8))[0]!, ustte = (await hataliylaKolsuz(k.id, 1)).kayit;
      if (once === 'üst') await kararVer(ustte, ust);
      await kararVer(h.kayit, kol);
      if (once === 'kol') {
        for (let e = await siradaki(h.kol); e != null; e = await siradaki(h.kol)) await say(e.id, e.adet);
        await kararVer(ustte, ust);
      }
      for (let e = await siradaki(k.id); e != null; e = await siradaki(k.id)) await say(e.id, e.adet);
      const biten = (kol === 'hurda' ? 0 : 8) + (ust === 'hurda' ? 0 : 1);
      // Hepsi hurda olan kol son adımı yapmamıştır: adedi üste döner.
      assert.deepEqual(await isler(k.id), kol === 'hurda'
        ? [{ adet: 9, durum: 'bitti', saglam: 1, birlesme: null }, { adet: 8, durum: 'iptal', saglam: null, birlesme: 305 }]
        : [{ adet: 1, durum: 'bitti', saglam: ust === 'hurda' ? 0 : 1, birlesme: null }, { adet: 8, durum: 'bitti', saglam: 8, birlesme: null }]);
      assert.equal(await urun(k.id), biten);
      assert.deepEqual(await stok(k.ham), {});
    });
  }

  test('kolun parçaları son adımda üste katılırsa iş tek adetle biter', async () => {
    const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
    await say(k.id, 9);
    const h = (await hataliylaBitir(k.id, 1, 8))[0]!;
    await kararVer(h.kayit, 'kabul');
    await say(k.id, 9);
    assert.deepEqual((await isler(k.id)).map((i) => [i.adet, i.durum, i.saglam]), [[9, 'bitti', 9], [8, 'iptal', null]]);
    assert.equal(await urun(k.id), 9);
  });

  test('son adımın rework adımından bölünen parti üste katılır; tekrar adımı yapılmadan ürün olmaz', async () => {
    kanalSec('terminal');
    try {
      const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }] });
      await say(k.id, 9);
      await karar(await hataliylaKolsuz(k.id, 9), 'rework');
      const [rework, tekrar] = await o().sahip.sorgu<{ sira: number; op: number }>("SELECT sira, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [k.id]);
      const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [k.id]))!.surum;
      assert.equal((await istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/bol`, { adimSira: rework!.sira, adet: 4, birlesmeOpNo: tekrar!.op, surum })).durum, 200);
      const parti = (await siradaki(k.id))!;
      assert.equal(parti.adet, 4);
      await say(parti.id, 4);
      assert.deepEqual((await isler(k.id)).map((i) => [i.adet, i.durum]), [[9, 'planli'], [4, 'iptal']]);
      assert.equal(await urun(k.id), 0);
      await say(k.id, 9);
      await say(k.id, 9);
      assert.deepEqual((await isler(k.id)).map((i) => [i.adet, i.durum, i.saglam]), [[9, 'bitti', 9], [4, 'iptal', null]]);
      assert.equal(await urun(k.id), 9);
      assert.equal(await toplam(k.ham), 0);
    } finally { kanalSec('ret'); }
  });
});
