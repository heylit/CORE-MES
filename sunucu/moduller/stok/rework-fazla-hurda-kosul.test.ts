import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fazlaHurdaOrtami, ROTALAR } from './rework-fazla-hurda-ortak.test.ts';

describe('5334 fazla hurdanın yeri ne zaman değişir, ne zaman değişmez (gerçek PostgreSQL)', () => {
  const t = fazlaHurdaOrtami('stok_rework_kosul');
  const duz = ROTALAR.duz;
  const iptal = async (e: number, kayit: number): Promise<void> => {
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali-kayitlari/${String(kayit)}/iptal`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  test('bölünmüş işte kardeş partinin kabul edilmiş parçasına dokunulmaz', async () => {
    const k = await t.kur({ adimlar: duz });
    const [a, b] = await t.dagit(k.id, [4, 5]) as [number, number];
    await t.say(b, 5);
    const h = await t.hataliylaKolsuz(a, 4);
    await t.karar(h, 'rework');
    assert.equal(await t.bak(k.ham), '25/20');
    // Rework adımında 4 parça var: 3 sağlamdan sonra ikinci hurda orada olmayan parçanındır, A'nın kabul edilmiş parçası yoktur.
    assert.deepEqual(await t.kos({ id: a, kol: 0, ham: k.ham }, [['S', 3], ['H', 1], ['H', 1]]), ['25/20', '25/15', '25/10']);
    t.temiz();
  });
  test('bölünmüş işte hurda, kendi partisinin kabul edilmiş parçasından düşer', async () => {
    const k = await t.kur({ adimlar: duz });
    const [a, b] = await t.dagit(k.id, [4, 5]) as [number, number];
    await t.say(b, 5);
    const h = await t.hataliylaKolsuz(a, 4);
    await t.karar2((await t.karar2(h.kayit, 'kabul', 4, 3))!, 'rework', 1);
    const once = await t.stok(k.ham);
    const kos = await t.kos({ id: a, kol: 0, ham: k.ham }, [['S', 1], ['H', 1], ['S', -1]]);
    assert.deepEqual([JSON.stringify(Object.values(once).sort()), kos], [JSON.stringify([40, 5]), ['40/5', '35/5', '40/0']]);
    t.temiz();
  });
  test('tekrar adımında 3 parçadan biri yeniden hatalı ayrılıp 3 hurda sayılır, ayırma geri alınır: hurda gelen hâle döner', async () => {
    const k = await t.kurFazla({ adimlar: duz });
    assert.deepEqual(await t.kos(k, [['KS', 3], ['KB'], ['KH', 2]]), ['25/20', '25/10']);
    const h = await t.hatali(k.kol, 1);
    assert.equal(await t.bak(k.ham), '25/10');
    await t.sayimYaz(k.kol, 1, 'hurda');
    const ayrili = await t.bak(k.ham);
    await iptal(k.kol, h.kayit);
    assert.deepEqual([ayrili, await t.bak(k.ham)], ['20/10', '25/5']);
    t.temiz();
  });
  test('önceki kuralla yazılmış hurda çıkışı yerinde kalır', async () => {
    const k = await t.kurFazla({ adimlar: duz });
    assert.deepEqual(await t.kos(k, [['H', 1]]), ['25/15']);
    // Hareket defteri yalnız ekleme alır; işaretsiz eski çıkış denetim kapatılarak kurulur.
    const { sahip } = t.o();
    await sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    try { await sahip.sorgu("UPDATE stok_hareketi SET aciklama = split_part(aciklama, ' · rework', 1) WHERE uretim_emri_id = $1 AND cikis_nedeni = 'fire'", [k.id]); }
    finally { await sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER'); }
    await t.sayimYaz(k.id, 1);
    assert.equal(await t.bak(k.ham), '25/15');
    t.temiz();
  });
  test('hurdadan sonra yeri sayılmışsa çıkış taşınmaz', async () => {
    const k = await t.kurFazla({ adimlar: duz });
    assert.deepEqual(await t.kos(k, [['H', 1]]), ['25/15']);
    await t.o().sahip.sorgu('UPDATE stok_konum SET son_sayim = clock_timestamp() WHERE id IN (SELECT kaynak_konum_id FROM stok_hareketi WHERE uretim_emri_id = $1)', [k.id]);
    await t.sayimYaz(k.id, 1);
    assert.equal(await t.bak(k.ham), '25/15');
    t.temiz();
  });
  test('hurda gelen hâle dönerken hammadde kalmamışsa geri alma durmaz, eksik eksiye yazılır', async () => {
    const k = await t.kurFazla({ adimlar: duz });
    assert.deepEqual(await t.kos(k, [['S', 1], ['H', 1]]), ['25/20', '20/20']);
    const { sahip } = t.o();
    await sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [k.ham]);
    await sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [k.ham]);
    await t.sayimYaz(k.id, -1);
    assert.equal(await t.bak(k.ham), '25/-5');
    t.temiz();
  });
  test('kalite kararıyla hurdaya ayrılan parça gelen hâlden düşer', async () => {
    const k = await t.kurFazla({ adimlar: duz });
    assert.deepEqual(await t.kos(k, [['S', 1], ['B']]), ['25/20']);
    await t.karar(await t.hataliylaKolsuz(k.id, 1), 'hurda');
    assert.equal(await t.bak(k.ham), '25/15');
    t.temiz();
  });
});
