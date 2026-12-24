import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CalismaGonderCevabi, CalismaGonderSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// Önizleme ve gönderim, kişinin görmediği ya da artık uygulanamayan değişiklikte ne yapar (4838). Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslaktan canlıya, görülmeyen değişiklik', () => {
  const { c, vt, tamam, istek, CANLIYA, kur, govde, yayinla, taslagim, tasi, diz, fark, gorulen, dokum, planSurumu, makineA, makineB } = taslaktanCanliyaOrtami();

  test('TC-15 (T33): önizleme ortak çalışmayı kilitlemez; başkası yazarken de cevap verir', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen(), once = await dokum();
    await vt().tx(async (db) => {
      await db.sorgu('SELECT 1 FROM plan_planlama_kaydi WHERE anahtar = $1 FOR UPDATE', [PLANLAMA_ANAHTARI]);
      const r = await istek(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
      assert.equal(r.statusCode, 200, r.body);
    });
    assert.deepEqual(await dokum(), once);
  });

  test('TC-05 (T11, T12, K4): görülmeyen çalışma, taslak ya da canlı sürümüyle yazılmaz; canlı sürümü verilmeden istek geçersizdir', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen();
    const { planSurumu: _, ...eksik } = g;
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(eksik))).statusCode, 400);
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const once = await dokum();
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(g))).statusCode, 409);
    const g2 = await gorulen();
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde({ ...g2, taslak: { surum: g2.taslak.surum - 1 } }))).statusCode, 409);
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde({ ...g2, planSurumu: g2.planSurumu - 1 }))).statusCode, 409);
    assert.deepEqual(await dokum(), once);
    await diz();
    assert.deepEqual((await fark()).isler.map((x) => x.k).toSorted(), [ka, kb].toSorted(), 'yenilenen listede öteki planlamacının işi de var');
  });

  test('TC-13 (E1): çatışmayan ama görülmeyen yazma da durdurur; yenilenen sürümle geçer', async () => {
    const { kb, ops } = await kur();
    await tamam(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: null, komut: { tur: 'ayar', ayar: { w: { mat: 'uyari' }, param: {}, ac: [], kapat: [] }, ayrinti: 'Deneme' } });
    const g = await gorulen();
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const once = await dokum();
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(g))).statusCode, 409);
    assert.deepEqual(await dokum(), once);
    await yayinla(await gorulen());
  });

  test('TC-06 (T13, T19): artık uygulanamayan komut listede adıyla döner, gönderim bütününü reddeder', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const f = await fark();
    assert.ok(f.gonderme!.bozuk.length > 0, JSON.stringify(f.gonderme));
    const once = await dokum();
    const red = await istek(c.planlama, 'POST', CANLIYA, govde(await gorulen()));
    assert.equal(red.statusCode, 409, red.body);
    assert.ok(red.body.includes(f.gonderme!.bozuk[0]!.ne), red.body);
    assert.deepEqual(await dokum(), once);
  });

  test('TC-20: aynı işi öteki planlamacı da taşıdıysa ve dizme bayatladıysa önce seçim döner; seçim verilse de bayat dizme yazılmaz', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v = await tasi(ka, makineA(), ops[ka]!.S + 120, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const f = await fark();
    assert.deepEqual([f.gonderme!.secim, f.gonderme!.bozuk.length > 0], [true, true]);
    const g = await gorulen(), once = await dokum();
    const r = await istek(c.planlama, 'POST', CANLIYA, govde(g));
    assert.equal(r.statusCode, 200, r.body);
    const s = r.json<CalismaGonderSonucu>();
    assert.ok('durum' in s && s.durum === 'secim', r.body);
    assert.deepEqual(await dokum(), once, 'seçim cevabı hiçbir şey yazmaz');
    for (const karar of ['benim', 'onun'] as const) {
      const secimler = Object.fromEntries(s.catismalar.map((x) => [x.anahtar, karar]));
      const red = await istek(c.planlama, 'POST', CANLIYA, govde({ ...g, taslak: { ...g.taslak, secimler } }));
      assert.equal(red.statusCode, 409, red.body);
      assert.deepEqual(await dokum(), once, karar);
    }
  });

  test('TC-07 (T16, T28, T30): onaya göndermede ortak plan yazılır, canlı değişmez; başkasının taslağı ve taslaksız istek taslağa dokunmaz', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v2 = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    const g = await gorulen();
    const surum = await planSurumu();
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme onay', ...g });
    assert.equal(y.senaryolar.senaryolar.find((x) => x.id === y.taslak.id)?.durum, 'onayda');
    assert.equal(await planSurumu(), surum);
    assert.deepEqual([(await taslagim()).taslak, (await taslagim(c.planlama2)).taslak?.surum], [null, v2]);
    await yayinla({ calismaSurumu: y.uygulama!.calismaSurumu });
    assert.equal((await taslagim(c.planlama2)).taslak?.surum, v2);
  });
});
