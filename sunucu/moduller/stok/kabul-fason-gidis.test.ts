import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5067: kabul edilen hatalı parçanın sıradaki adımı fasonsa parça, hatalı adımın istasyonundan firmaya gider; kalite kararı adımının istasyonu
// yoktur. 9 adet, hammadde OP10'da 5 kg, OP20 fason. Veriler uydurmadır.
describe('5067 kabul edilen hatalı parçanın fasona gidişi (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_kabul_fason_gidis');
  const { o, kim, tx, istek, isKur, verildi, makineVer, basla, sayimYaz, bitir, say, gidis, donusYazildi, tamamla, gidisDuzelt, firmada, sonaErdir } = t;
  const sahip = () => o().sahip;
  const hataliYaz = async (e: number, adet: number): Promise<{ kayitId: number; kolAcildi: boolean }> => {
    const h = await istek<{ kayitId: number; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return h.govde;
  };
  const karar = (kayitId: number, k: 'kabul' | 'sartli_kabul') => tx((db) => hataliKarariVer(db, kim('yonetici'), kayitId, { karar: k, not: 'ORN not', ncrKimlik: null }));
  const hepsiHatali = async (x: FasonIsi, k: 'kabul' | 'sartli_kabul'): Promise<number> => {
    await makineVer(x.k.id);
    await tx((db) => emirBaslat(db, kim('operator'), x.k.id));
    const h = await hataliYaz(x.k.id, 9);
    assert.equal(h.kolAcildi, false);
    await karar(h.kayitId, k);
    return h.kayitId;
  };
  // Son adımın önündeki fason adımı kolda da açılabilir: kabul, ana işin fason adımı tamamlandıktan sonra gelmiştir.
  const koldakiFason = async (e: number): Promise<number> =>
    (await sahip().tek<{ id: number }>('SELECT i.id FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE u.ust_emir_id = $1 AND i.fason_firma_id IS NOT NULL', [e]))!.id;

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    t.kanaliAyarla(kanal);

    for (const k of ['kabul', 'sartli_kabul'] as const) for (const elle of ['0', '10', '45']) test(`K1: bütün parçalar hatalı, karar ${k}, elle ${elle} kg`, async () => {
      const x = await isKur();
      if (elle !== '0') await verildi(x.k, elle);
      await hepsiHatali(x, k);
      assert.equal(await gidis(x, 9), 0);
      assert.deepEqual(await firmada(x), [[10, 45]]);
      await donusYazildi(x, 9);
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    });

    for (const elle of ['0', '10', '45']) test(`K2: ana işin fason adımı bittikten sonra 2 parça kabul edilir, elle ${elle} kg`, async () => {
      const x = await isKur();
      if (elle !== '0') await verildi(x.k, elle);
      await basla(x.k.id);
      await sayimYaz(x.k.id, 6);
      const h = await hataliYaz(x.k.id, 2);
      await bitir(x.k.id);
      assert.equal(await gidis(x, 7), 0);
      await donusYazildi(x, 7);
      assert.equal(await tamamla(x), 200);
      await karar(h.kayitId, 'kabul');
      const kol = { ...x, isEmriId: await koldakiFason(x.k.id) };
      assert.equal(await gidis(kol, 2), 0);
      assert.deepEqual(await firmada(kol), [[10, 10]]);
      await donusYazildi(kol, 2);
      assert.equal(await tamamla(kol), 200);
      await sonaErdir(x, 9);
    });
  });

  test('K3: gidiş düzeltilince parça hatalı adımın istasyonuna döner', async () => {
    const x = await isKur();
    await hepsiHatali(x, 'kabul');
    assert.equal(await gidis(x, 9), 0);
    const c = await gidisDuzelt(x, 4);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await firmada(x), [[10, 20]]);
    assert.equal(await gidis(x, 5), 0);
    assert.deepEqual(await firmada(x), [[10, 45]]);
  });

  test('K4: düzeltmeden önce parçasız yazılmış gidiş sıfırlanıp yeniden yazılınca parça firmaya geçer', async () => {
    const x = await isKur();
    const kayit = await hepsiHatali(x, 'kabul');
    // Eski gidiş gibi: kalite kararı adımı bir an için hatalı kaydın adımı sayılmaz.
    const bagla = (id: number) => sahip().tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER USER');
      await db.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET kalite_is_emri_id = $2 WHERE id = $1', [kayit, id]);
      await db.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER USER');
    });
    const bag = (await sahip().tek<{ id: number }>('SELECT kalite_is_emri_id AS id FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayit]))!.id;
    await bagla(await t.adimi(x.k.id, 30));
    assert.equal(await gidis(x, 9), 9);
    await bagla(bag);
    const c = await gidisDuzelt(x, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual(await firmada(x), [[10, 45]]);
    await donusYazildi(x, 9);
    assert.equal(await tamamla(x), 200);
    await sonaErdir(x, 9);
  });
});
