import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirMalzemeIhtiyaci, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { DUZ, hal, tekrarOrtami } from './hatali-dar-op-yan-ortak.test.ts';

describe('5085 tekrar adımından ayrılan parça: malzeme ihtiyacı, dar aralık, eşzamanlı karar (gerçek PostgreSQL)', () => {
  const t = tekrarOrtami('stok_hatali_dar_op_numara');
  const { kur, verildi, say, sayimYaz, bitir, basla, denkMi, karar, hatali, kalaniSay, tx, o, istek, ac, tekrardaBasla, op20Tekrari, kismi, oplar, kayitSayisi, retMi } = t;

  // Yolda ayrılan parçanın malzemesi ailede bir kez istenir.
  const aileIhtiyaci = async (emirler: readonly number[]): Promise<number> => {
    let n = 0;
    for (const e of emirler) if ((await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [e]))!.d !== 'iptal') {
      n += ((await tx((db) => emirMalzemeIhtiyaci(db, e))) ?? []).reduce((s, m) => s + Number(m.brut), 0);
    }
    return Math.round(n * 1000) / 1000;
  };
  for (const fire of [0, 10]) for (const son of ['rework', 'kabul', 'hurda', 'geri al'] as const) test(`KN-15 fire payı %${String(fire)}, ${son}: ayrılan kolla ana işin malzeme ihtiyacının toplamı değişmez`, async () => {
    const k = await kur({ adimlar: DUZ, stok: '60' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = $2 WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [k.id, fire]);
    await ac(k.id);
    await karar(await hatali(k.id, 9), 'rework');
    await say(k.id, 9); await basla(k.id);
    const once = await aileIhtiyaci([k.id]);
    assert.equal(once, fire === 0 ? 45 : 49.5);
    const h = await hatali(k.id, 4);
    assert.equal(await aileIhtiyaci([k.id, h.kol]), once);
    if (son === 'geri al') {
      const c = await istek('operator', 'POST', `/uretim-emirleri/${k.id}/hatali-kayitlari/${h.kayit}/iptal`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    } else await karar(h, son);
    assert.equal(await aileIhtiyaci([k.id, h.kol]), once);
    if (son === 'rework') { await kalaniSay(h.kol, 4); assert.equal(await aileIhtiyaci([k.id]), once); }
  });

  test('KN-16: 10 aralıkta dördüncü kez hepsi hatalı ayrılamaz, kayıt yazılmaz; bir kısmı ayrılır', async () => {
    const k = await op20Tekrari('10');
    for (let i = 0; i < 2; i += 1) { await sayimYaz(k.id, -1); await karar(await hatali(k.id, 9), 'rework'); await say(k.id, 9); await basla(k.id); }
    await sayimYaz(k.id, -1);
    await retMi(k.id, 9);
    const h = await hatali(k.id, 8);
    await karar(h, 'kabul');
    await sayimYaz(k.id, 1); await bitir(k.id);
    await kalaniSay(k.id, 9);
    await denkMi(k);
  });

  for (const son of ['rework', 'hurda'] as const) test(`KN-17: ilk üçlüsü eski numarayla (25-27) açılmış işin tekrarında 4 parça ${son}; hepsi ayrılamaz`, async () => {
    const k = await op20Tekrari('10');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET op_no = op_no + 4 WHERE uretim_emri_id = $1 AND op_no BETWEEN 21 AND 23', [k.id]);
    assert.deepEqual(await oplar(k.id), [10, 20, 25, 26, 27, 30]);
    await sayimYaz(k.id, -1);
    await retMi(k.id, 9);
    await sayimYaz(k.id, 1);
    const h = await hatali(k.id, 4);
    await karar(h, son);
    if (son === 'rework') await kalaniSay(h.kol, 4);
    await sayimYaz(k.id, 4); await bitir(k.id);
    await kalaniSay(k.id, son === 'hurda' ? 5 : 9);
    await denkMi(k);
  });

  test('KN-18: aralığı 5 olan rotada hepsi bir kez, sonra bir kısmı ayrılır', async () => {
    const k = await kur({ adimlar: [{ op: 5, ham: '5' }, { op: 10 }, { op: 15 }] });
    await verildi(k, '10');
    await say(k.id, 9);
    await tekrardaBasla(k.id, 9);
    const h = await hatali(k.id, 4);
    await karar(h, 'rework'); await kalaniSay(h.kol, 4);
    await sayimYaz(k.id, 4); await bitir(k.id);
    await kalaniSay(k.id, 9);
    await denkMi(k);
  });
  test('KN-19: aralığı 1 olan rotada hepsi ayrılamaz, kayıt yazılmaz; bir kısmı ayrılır', async () => {
    const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 11 }, { op: 12 }] });
    await verildi(k, '10');
    await say(k.id, 9);
    await ac(k.id);
    await retMi(k.id, 9);
    await sayimYaz(k.id, 1);
    await tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), k.id, 'onay'));
    const h = await hatali(k.id, 4);
    await karar(h, 'rework'); await kalaniSay(h.kol, 4);
    await sayimYaz(k.id, 4); await bitir(k.id);
    await kalaniSay(k.id, 9);
    await denkMi(k);
  });

  for (const elle of [null, '5']) test(`KN-20 ${hal(elle)}: parça başına 1,666 kg malzemede tekrardan 4 parça ayrılır, küsurat kalmaz`, async () => {
    const k = await op20Tekrari(elle, { adimlar: [{ op: 10, ham: '1.666' }, { op: 20 }, { op: 30 }], stok: '14.994' });
    const h = await hatali(k.id, 4);
    await karar(h, 'rework'); await kalaniSay(h.kol, 4);
    await sayimYaz(k.id, 4); await bitir(k.id);
    await kalaniSay(k.id, 9);
    await denkMi(k);
  });

  test('KN-21: aynı kayda iki karar aynı anda verilir: biri geçer, öteki reddedilir, tek kol durur', async () => {
    const k = await op20Tekrari('10');
    const h = await hatali(k.id, 4);
    const sonuc = await Promise.allSettled([kismi(h.kayit, 'rework', 4, 2), kismi(h.kayit, 'rework', 4, 2)]);
    assert.deepEqual(sonuc.map((s) => s.status).sort(), ['fulfilled', 'rejected']);
    const red = sonuc.find((s) => s.status === 'rejected');
    assert.equal((red?.reason as { durum?: number }).durum, 409, String(red?.reason));
    assert.equal((await kayitSayisi(k.id) as { emir: number }).emir, 3);
  });

  for (const kolda of [false, true]) test(`KN-25: ${kolda ? 'ayrılan partide' : 'ana işte'} rework adımında bir kısmı ayrılamaz, kayıt yazılmaz; orada hurda sayılır, iş biter`, async () => {
    const k = await kur({ adimlar: DUZ });
    await verildi(k, '45');
    await say(k.id, 9);
    if (kolda) await basla(k.id); else await ac(k.id);
    const n = kolda ? 5 : 9;
    const h = await hatali(k.id, n);
    await karar(h, 'rework');
    await basla(h.kol);
    await retMi(h.kol, 3, /Rework adımında parçanın bir kısmı ayrılmaz/);
    await sayimYaz(h.kol, n - 3);
    await sayimYaz(h.kol, 2, 'hurda'); await bitir(h.kol);
    await kalaniSay(h.kol, n - 2);
    if (kolda) { await sayimYaz(k.id, 3); await bitir(k.id); await kalaniSay(k.id, 7); }
    await denkMi(k);
  });
  test('KN-26: ayrılan partinin rework adımında hepsi hatalıysa karar bölünmez ve tekrarından bir kısmı ayrılmaz', async () => {
    const k = await kur({ adimlar: DUZ });
    await say(k.id, 9); await basla(k.id);
    const h = await hatali(k.id, 5);
    await karar(h, 'rework');
    await ac(h.kol);
    const ic = await hatali(h.kol, 5);
    await assert.rejects(kismi(ic.kayit, 'hurda', 5, 2), /Rework adımında ayrılan parça bölünmez/);
    await karar(ic, 'rework');
    await say(h.kol, 5); await basla(h.kol);
    await retMi(h.kol, 2, /Rework adımında parçanın bir kısmı ayrılmaz/);
    await sayimYaz(h.kol, 4); await bitir(h.kol);
    await kalaniSay(h.kol, 5);
    await sayimYaz(k.id, 3); await bitir(k.id); await kalaniSay(k.id, 9);
    await denkMi(k);
  });
});
