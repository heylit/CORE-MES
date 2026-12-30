import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { lotSayaciOrtami, ozet } from './lot-sayaclari-ortak.test.ts';

// 5522: sayaçların kapsam koşulları; her deneme tek koşulu tutar. Veriler uydurmadır.
describe('lot takibi sayaçlarının koşulları (5522)', () => {
  const t = lotSayaciOrtami('stok_lot_sayac_kosul'), { o, lotluIs, lotsuzIs, sayaclar, hesapla } = t, sahip = () => o().sahip;
  const tetiksiz = (sql: string, p: unknown[]): Promise<void> => sahip().tx(async (db) => {
    for (const x of ['stok_hareketi_degismez', 'stok_hareketi_fisli']) await db.sorgu(`ALTER TABLE stok_hareketi DISABLE TRIGGER ${x}`);
    await db.sorgu(sql, p);
    await db.sorgu('SET CONSTRAINTS ALL IMMEDIATE');
    for (const x of ['stok_hareketi_degismez', 'stok_hareketi_fisli']) await db.sorgu(`ALTER TABLE stok_hareketi ENABLE TRIGGER ${x}`);
  });
  const isaret = (sql: string, p: unknown[]): Promise<void> => sahip().tx(async (db) => {
    await db.sorgu('ALTER TABLE stok_uretim_lotu_emri DISABLE TRIGGER stok_uretim_lotu_emri_yalniz_ekleme');
    await db.sorgu(sql, p);
    await db.sorgu('ALTER TABLE stok_uretim_lotu_emri ENABLE TRIGGER stok_uretim_lotu_emri_yalniz_ekleme');
  });
  test('işaretten önceki lotsuz hareket sayılmaz', async () => {
    const x = await lotsuzIs();
    assert.equal((await hesapla(x.id)).lotsuz.is, 1);
    await isaret("UPDATE stok_uretim_lotu_emri SET zaman = now() + interval '1 hour' WHERE uretim_emri_id = $1", [x.id]);
    assert.equal((await hesapla(x.id)).lotsuz.sayi, 0);
  });
  test('işi yalnız teslimde yazılı lotsuz taşıma sayılır', async () => {
    const x = await lotsuzIs(), once = (await hesapla(x.id)).lotsuz.sayi;
    await tetiksiz('UPDATE stok_hareketi SET uretim_emri_id = NULL WHERE id IN (SELECT hareket_id FROM stok_teslim WHERE uretim_emri_id = $1)', [x.id]);
    assert.equal((await hesapla(x.id)).lotsuz.sayi, once);
  });
  test('son operasyonda düzeltilen sayım: geri alınan ürün girişi hesaba girmez', async () => {
    const x = await lotluIs();
    for (const op of [10, 20]) await t.say(x.id, 9, 0, op);
    await t.basla(x.id, 30); await t.sayimYaz(x.id, 4); await t.sayimYaz(x.id, -2); await t.sayimYaz(x.id, 6); await t.bitir(x.id);
    const g = await sahip().tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'geri_alma'", [x.id]);
    assert.deepEqual([(await hesapla(x.id)).biten, await sayaclar(x.id)], [1, {}], `geri alma ${String(g?.n)}`);
  });
  test('ürün girişi geri alınırsa eksik sayılır', async () => {
    const x = await lotluIs();
    await t.kalaniSay(x.id, 9);
    await tetiksiz(`INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu, geri_alinan_id, uretim_emri_id, kisi_id, parti_id, parti_secimi)
      SELECT 'geri_alma', malzeme_id, miktar, hedef_konum_id, kaynak_konum_id, hedef_statu_id, kaynak_statu_id, hedef_kalite_durumu, kaynak_kalite_durumu, id, uretim_emri_id, kisi_id, parti_id, parti_secimi
        FROM stok_hareketi WHERE id = (SELECT max(id) FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1))`, [x.id]);
    assert.deepEqual((await sayaclar(x.id)).tutmayan, { sayi: 1, is: 1, eksik: 1 });
  });
  test('işareti yalnız kolunda olan iş de sayılır', async () => {
    const x = await lotluIs(), [kol] = await t.dagit(x.id, [5, 4]);
    assert.equal((await sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [kol!]))!.n, 1);
    await isaret('DELETE FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [x.id]);
    assert.equal((await hesapla(x.id)).bakilan, 1);
  });
  test('fasondan reddedilmiş dönen işte ürün hesabı yapılmaz', async () => {
    const x = await lotluIs();
    await t.kalaniSay(x.id, 9);
    await tetiksiz(`INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, kaynak_kalite_durumu, hedef_kalite_durumu, uretim_emri_id, kisi_id, aciklama, parti_id, parti_secimi)
      SELECT 'transfer', $2, 5, $3, k.id, 'red', 'red', $1, $4, 'Fason dönüşü · deneme', (SELECT max(id) FROM stok_parti WHERE malzeme_id = $2), 'kisi' FROM stok_konum k WHERE k.id <> $3 ORDER BY k.id LIMIT 1`, [x.id, x.ham, x.konum, t.yonetici()]);
    assert.deepEqual(ozet(await hesapla(x.id)), { hesaplanamayan: { sayi: 1, is: 1, nedenler: [{ neden: 'fason-red', is: 1 }] } });
  });
  const SONRA_HAM: DalAdimi[] = [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }];
  const SONRA_HAM_ONCULLU: DalAdimi[] = [{ op: 10, oncul: [] }, { op: 20, ham: '5', oncul: [10] }, { op: 30, oncul: [20] }];
  for (const [ad, adimlar] of [['düz', SONRA_HAM], ['öncüllü', SONRA_HAM_ONCULLU]] as const) {
    test(`malzemesi ikinci operasyonda alınan temiz iş, ${ad} rota: bütün sayaçlar sıfır`, async () => {
      const x = await lotluIs(adimlar);
      await t.kalaniSay(x.id, 9);
      assert.deepEqual([(await hesapla(x.id)).biten, await sayaclar(x.id)], [1, {}]);
    });
  }
  for (const [karar, beklenen] of [['kabul', {}], ['sartli_kabul', { belirsiz: { sayi: 1, is: 1, malzemesiz: 1 } }]] as const) {
    test(`malzeme alınmadan verilen karar hata sayılmaz: ${karar}`, async () => {
      const x = await lotluIs(SONRA_HAM), [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.karar(a!, karar);
      await t.kalaniSay(a!.kol, 2);
      await t.kalaniSay(x.id, 9);
      assert.deepEqual(await sayaclar(x.id), beklenen);
    });
  }
});
