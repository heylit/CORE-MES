import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimGirenSiniri, bitisEksigi } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5701: kolun adedi ürün, adımın adedi parçadır. 9 ürünlük dallı işte OP20'den 4 ürünlük kol ayrılır; ana işin sınırı ve eksiği, bir üründen tek
// parça da üç parça da çıksa aynı ürünü söyler. Veriler uydurmadır.
describe('bir üründen çok parça çıkan adımda kolun payı', { timeout: 280_000 }, () => {
  const t = fasonOrtami('stok_cok_parcali_kol');
  const sayi = async (sql: string, d: unknown[]): Promise<number> => Number((await t.o().sahip.tek<{ n: number }>(sql, d))!.n);
  const bol = async (id: number, birlesmeOpNo: number): Promise<number> => {
    const c = await t.istek<{ altEmirId: number; mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${String(id)}/bol`, {
      adimSira: await sayi('SELECT sira AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]), adet: 4, surum: await sayi('SELECT surum AS n FROM uretim_emri WHERE id = $1', [id]), birlesmeOpNo,
    });
    assert.ok(c.durum === 200 || c.durum === 201, c.govde.mesaj);
    return c.govde.altEmirId;
  };
  const op10Acilir = (id: number) => t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1 AND op_no = 10", [id]);
  const eksik = async (id: number) => bitisEksigi(t.o().vt, id, await t.adimi(id, 10));
  const sinir = async (id: number): Promise<number | null> => (await adimGirenSiniri(t.o().vt, id, await t.adimi(id, 20)))?.giren ?? null;
  const kur = async (carpan: number, op10: number): Promise<number> => {
    const x = await t.isKur({
      adimlar: [{ op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '5', carpan }, { op: 20, dal: 'A', oncul: [10], carpan }, { op: 30, dal: 'A', oncul: [20], carpan }, { op: 40, oncul: [5, 30] }, { op: 50 }],
      fasonOp: 50, adet: 9, stok: '45',
    });
    await t.say(x.k.id, 9, 0, 5);
    await t.say(x.k.id, op10 * carpan, 0, 10);
    return x.k.id;
  };

  for (const carpan of [1, 3]) {
    test(`üründen ${carpan} parça: ana iş ve kol paylarını aldıktan sonra yeniden açılan OP10'da eksik yok`, async () => {
      const id = await kur(carpan, 8), kol = await bol(id, 40);
      assert.equal(await sinir(id), 4 * carpan);
      await t.say(kol, 4 * carpan, 0, 20);
      await t.say(id, 4 * carpan, 0, 20);
      await op10Acilir(id);
      assert.equal(await eksik(id), null);
    });
    test(`üründen ${carpan} parça: kol OP30'da katılınca ana işin OP20 sınırı değişmez`, async () => {
      const id = await kur(carpan, 9), kol = await bol(id, 30);
      assert.equal(await sinir(id), 5 * carpan);
      await t.say(kol, 4 * carpan, 0, 20);
      assert.equal(await sayi("SELECT count(*) AS n FROM uretim_emri WHERE id = $1 AND durum = 'iptal'", [kol]), 1, 'kol katıldı');
      assert.equal(await sinir(id), 5 * carpan);
      await t.say(id, 5 * carpan, 0, 20);
      await op10Acilir(id);
      assert.equal(await eksik(id), null);
    });
  }
});
