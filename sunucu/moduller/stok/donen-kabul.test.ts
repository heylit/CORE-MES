import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { donenParcaOrtami, type Kol } from './donen-parca-ortak.test.ts';

// 5268: hatalı ayrılıp kabul edilen dönen parça sayılmış sayılır; sonraki sağlam ve hurda onu yeniden harcamaz. Veriler uydurmadır (ORN-).
describe('stok: kabul edilen dönen parça bir kez sayılır (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { tekFason, bolunmus, donmus, ayriTezgah, istasyona, baslat, say, hurda, toplam, hatali, karar, hazir, kolAdimi, kapat, yolla, kabulKonumu, sonIstasyon, denge } = donenParcaOrtami('stok_donen_kabul');
  const kur = async (istasyondaki: number, model: 'rota' | 'karantina' = 'rota') => {
    const e = await tekFason(model);
    await donmus(e, 10, model);
    if (istasyondaki > 0) await istasyona(e, istasyondaki);
    const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
    for (const k of [bes, uc, iki]) { await ayriTezgah(k); await baslat(k); }
    return { e, bes, uc, iki };
  };
  for (const teslimli of [false, true]) for (const once of [true, false]) {
    test(`bölünmemiş iş: 1 kabul ve 10 sağlam 11, düzeltilince 10; kabul ${once ? 'önce' : 'sonda'}, parça ${teslimli ? 'istasyonda' : 'kabulde'}`, async () => {
      const e = await hazir(teslimli);
      await baslat(e);
      const h = await hatali(e.id, 1);
      if (once) await karar(h, 'kabul');
      await say(e, 10);
      if (!once) await karar(h, 'kabul');
      assert.equal(await toplam(e), 11);
      await say(e, -1);
      assert.equal(await toplam(e), 10);
      await say(e, -1);
      assert.equal(await toplam(e), 10, 'azalan parça dönen parçadır, stokta kalır');
      await denge();
    });
    test(`bölünmüş iş: kardeşlerin sayımı kabul edileni görür; kabul ${once ? 'önce' : 'sonda'}, parça ${teslimli ? 'istasyonda' : 'kabulde'}`, async () => {
      const { e, bes, uc, iki } = await kur(teslimli ? 10 : 0);
      const h = await hatali(bes.id, 1);
      if (once) await karar(h, 'kabul');
      await say(bes, 5); await say(uc, 3); await say(iki, 2);
      if (!once) await karar(h, 'kabul');
      assert.equal(await toplam(e), 11);
      await say(bes, -1);
      assert.equal(await toplam(e), 10);
      await denge();
    });
  }
  test('kabulden sonra girilen hurda: gerçek fazla kalır', async () => {
    const { e, bes, uc, iki } = await kur(0);
    await karar(await hatali(uc.id, 1), 'kabul');
    await hurda(uc, 1); await say(bes, 4); await say(uc, 4); await say(iki, 2);
    assert.equal(await toplam(e), 11);
    await say(uc, -1);
    assert.equal(await toplam(e), 10);
    await say(uc, -1);
    assert.equal(await toplam(e), 9);
    await denge();
  });
  test('partinin hepsi hatalı ayrılıp kabul edilse de sayılmış olur', async () => {
    const { e, bes, uc, iki } = await kur(0);
    await karar(await hatali(iki.id, 2), 'kabul');
    await say(bes, 5); await say(uc, 3);
    assert.equal(await toplam(e), 10);
    await say(uc, 1);
    assert.equal(await toplam(e), 11);
    await denge();
  });
  test('ara adımda kabul edilen parça son adımda bir kez sayılır', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await karar(await hatali(e.id, 1), 'kabul');
    await say(e, 9);
    await kapat(e);
    await baslat(e);
    await say(e, 10);
    assert.equal(await toplam(e), 10);
    await say(e, 1);
    assert.equal(await toplam(e), 11);
    await denge();
  });
  test('hurda, kardeşin kendi adıyla fasondan döndürdüğünden düşmez: parça yoldaysa uyarılır', async () => {
    const e = await tekFason('rota');
    const [alti, dort] = await bolunmus(e, [6, 4]) as [Kol, Kol];
    for (const k of [alti, dort]) { await donmus(k, k.adet, 'rota'); await ayriTezgah(k); }
    await istasyona(alti, 6);
    for (const k of [alti, dort]) await baslat(k);
    await yolla(dort, await kabulKonumu(), { istasyonId: (await sonIstasyon(dort)).istasyon }, 4);
    assert.match(await hurda(dort, 1) ?? '', /^Hurda sayılan 1 parça yolda/);
    assert.equal(await toplam(e), 10);
    await denge();
  });
  test('rework edilen parça kendi son adımında bir kez sayılır', async () => {
    const e = await hazir();
    await baslat(e);
    const h = await hatali(e.id, 1);
    await karar(h, 'rework');
    for (let i = 0; i < 2; i += 1) await kolAdimi(h.kol, e, 1);
    await say(e, 9);
    assert.equal(await toplam(e), 10);
    await say(e, 1);
    assert.equal(await toplam(e), 11);
    await denge();
  });
  test('hurda, kardeşin kendi adıyla istasyona getirdiği üst iş parçasından da düşer', async () => {
    const { e, bes, uc, iki } = await kur(0, 'karantina');
    await istasyona(uc, 2);
    await hurda(bes, 1); await say(iki, 3); await say(bes, 3);
    const h = await hatali(uc.id, 1);
    await say(bes, -1);
    await karar(h, 'kabul');
    await say(iki, 2);
    assert.equal(await toplam(e), 9);
    await karar(await hatali(bes.id, 1), 'hurda');
    assert.equal(await toplam(e), 8);
    await denge();
  });
});
