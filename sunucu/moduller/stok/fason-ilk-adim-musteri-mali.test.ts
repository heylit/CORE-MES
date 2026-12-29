import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5459: ilk operasyonu fason işin malzemesi gönderimle depodan firmaya geçer; bu bir vermedir, müşterinin malı başkasının işiyle gitmez.
describe('ilk operasyonu fason iş: müşterinin malı gönderimde', { timeout: 240_000 }, () => {
  const t = ilkAdimOrtami('stok_fason_ilk_adim_musteri');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  let sira = 0;
  const firma = async (): Promise<number> => (await t.o().sahip.tek<{ id: number }>(
    "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira += 1)}`, t.yonetici()]))!.id;
  const musterinin = async (malzemeId: number, sahip: number): Promise<void> => {
    await t.o().sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [malzemeId, sahip]);
  };
  const isAc = async (musteri: number, g: Parameters<typeof t.isKur>[0] = {}): Promise<{ x: Is; raf: number }> => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', ...g });
    const proje = (await t.o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.FM${String(sira += 1)}`, musteri, t.yonetici()]))!.id;
    await t.o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [x.k.id, proje]);
    const raf = await t.konumAc(`ORN-RAF-${String(sira)}`, 'raf_gozu');
    await t.koy(x.k.ham, raf, '45');
    return { x, raf };
  };
  const durum = async (x: Is) => [await t.ozetle(x, x.k.ham), await t.ozetle(x, x.k.ikinci), await t.ayrilan(x), await t.ayrilan(x, x.k.ikinci),
    (await t.o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1", [x.isEmriId]))!.n];
  const gonder = async (x: Is) => await t.gidisYaz(x, 9) as { durum: number; govde: { mesaj?: string; uyari?: string } };

  test('işlenen malzeme başka müşterininse gönderim reddedilir, iz kalmaz; kendi müşterisininse gider ve uyarmaz', async () => {
    const [a, b] = [await firma(), await firma()];
    const { x } = await isAc(b);
    await musterinin(x.k.ham, a);
    const once = await durum(x);
    const c = await gonder(x);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /müşterinin/);
    assert.deepEqual(await durum(x), once);
    await musterinin(x.k.ham, b);
    const d = await gonder(x);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.uyari, undefined);
    assert.equal(await t.ayrilan(x), 45);
    assert.deepEqual((await t.don(x, 9)).filter((u) => /müşterinin/.test(u)), []);
  });

  test('operasyonda yazılı ikinci malzeme başka müşterininse gönderim reddedilir, işlenen malzeme de gitmez', async () => {
    const [a, b] = [await firma(), await firma()];
    const { x, raf } = await isAc(b, { ikinciOp: 10 });
    await musterinin(x.k.ikinci, a);
    await t.koy(x.k.ikinci, raf, '18');
    const once = await durum(x);
    const c = await gonder(x);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(await durum(x), once);
  });

  test('depoda hiç yoksa gönderim yine yazılır: verilen mal yoktur', async () => {
    const [a, b] = [await firma(), await firma()];
    const { x } = await isAc(b);
    await musterinin(x.k.ham, a);
    await t.o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [x.k.ham]);
    const c = await gonder(x);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await t.ayrilan(x), 0);
  });
});
