import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirDevam, emirSayim } from '../uretim-emirleri/disari.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';

// 5509: girdisiz rotada fasondan dönen parçanın hepsi son operasyonda hatalı ayrılır. Son operasyon ve tekrarı aynı işin mamulünü sayar; dönen
// parça hangisinde sayıldıysa oradan bir kez geçer. Veriler uydurmadır.
describe('stok: fasondan dönen işte son operasyonda hepsi hatalı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = donenParcaOrtami('stok_son_adimda_hatali_fason');
  type Adim = { id: number; op: number; tur: string; durum: string };
  const adimlar = (e: Emir) => t.o().sahip.sorgu<Adim>('SELECT id, op_no AS op, tur, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id]);
  const adimi = async (e: Emir, op: number): Promise<number> => (await adimlar(e)).find((a) => a.op === op)!.id;
  const makineVer = async (e: Emir) => {
    const { istasyon } = await t.sonIstasyon(e);
    for (const a of (await adimlar(e)).filter((x) => x.durum === 'bekliyor' && x.tur !== 'kontrol')) {
      const m = await t.ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) ON CONFLICT (kod) DO UPDATE SET ad = EXCLUDED.ad RETURNING id', [`SHF${String(a.id)}`, istasyon]);
      await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1 AND makine_id IS NULL', [a.id, m, istasyon]);
    }
  };
  const ac = async (e: Emir, id: number) => { await makineVer(e); const op = await t.kisi('operator'); await t.o().vt.tx((db) => emirBaslat(db, op, e.id, undefined, undefined, id)); };
  const yaz = async (e: Emir, id: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam') => {
    const op = await t.kisi('operator'), neden = tur === 'hurda' ? { hurdaNedeniId: await t.ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {};
    await t.o().vt.tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur, adet, ...neden }), { isEmriId: id }));
  };
  const kapat = async (e: Emir, id: number) => { const op = await t.kisi('operator'); await t.o().vt.tx((db) => emirBitir(db, op, e.id, undefined, undefined, id)); };
  const arttir = async (e: Emir, op: number, adet: number) => {
    const id = await adimi(e, op), k = await t.kisi('operator');
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(id)}/bitisi-geri-al`, {}));
    await t.o().vt.tx((db) => emirDevam(db, k, e.id, undefined, undefined, id));
    await yaz(e, id, adet);
    await kapat(e, id);
  };
  const azalt = async (e: Emir, id: number, fark: number) => {
    const k = (await t.o().sahip.tek<{ id: number; adet: number }>("SELECT id, adet FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' AND adet > 0 ORDER BY adet DESC, id LIMIT 1", [id]))!;
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-duzeltme`, { sayimId: k.id, adet: k.adet - fark, hurdaNedeniId: null, neden: 'ORN' }));
  };
  // Rework adımı sayılır, tekrar adımı açık bırakılır; döner: tekrar adımı.
  const reworkSay = async (e: Emir, adet: number): Promise<number> => {
    const [rework, tekrar] = (await adimlar(e)).filter((a) => a.durum === 'bekliyor' && a.tur !== 'kontrol');
    await ac(e, rework!.id); await yaz(e, rework!.id, adet); await kapat(e, rework!.id);
    await ac(e, tekrar!.id);
    return tekrar!.id;
  };
  const hepsiHatali = async (teslimli: boolean) => {
    const e = await t.hazir(teslimli), son = await adimi(e, 30);
    await ac(e, son);
    return { e, h: await t.hatali(e.id, 10) };
  };

  for (const teslimli of [false, true]) {
    const yer = teslimli ? 'istasyona teslim edilmiş' : 'kabul alanında';
    for (const [k, kalan] of [['kabul', { istasyon: 10 }], ['hurda', {}]] as const) test(`${yer}: hepsi hatalı, ${k}`, async () => {
      const { e, h } = await hepsiHatali(teslimli);
      await t.karar(h, k);
      assert.deepEqual(await t.stokta(e), kalan);
    });
    test(`${yer}: rework, tekrarda 8 sağlam 2 hurda; sayım azaltılınca parça yerine döner`, async () => {
      const { e, h } = await hepsiHatali(teslimli);
      await t.karar(h, 'rework');
      const tekrar = await reworkSay(e, 10);
      await yaz(e, tekrar, 8);
      await yaz(e, tekrar, 2, 'hurda');
      await kapat(e, tekrar);
      assert.deepEqual(await t.stokta(e), { istasyon: 8 });
      await azalt(e, tekrar, 3);
      assert.deepEqual(await t.stokta(e), teslimli ? { istasyon: 8 } : { istasyon: 5, kabul: 3 });
    });
    for (const [k, kalan] of [['kabul', 10], ['hurda', 7]] as const) test(`${yer}: rework, tekrarda 3 parça yeniden hatalı, ${k}`, async () => {
      const { e, h } = await hepsiHatali(teslimli);
      await t.karar(h, 'rework');
      const tekrar = await reworkSay(e, 10);
      await yaz(e, tekrar, 7);
      const b = await t.hatali(e.id, 3);
      await kapat(e, tekrar);
      await t.karar(b, k);
      assert.deepEqual(await t.stokta(e), { istasyon: kalan });
    });
    for (const k of ['hurda', 'kabul', 'rework'] as const) test(`${yer}: ara operasyon eksik biter, gelen 3 parçanın hepsi hatalı, ${k}; sonra gelen 7 sayılır`, async () => {
      const e = await t.hazir(teslimli, true), ara = await adimi(e, 30), son = await adimi(e, 40);
      await ac(e, ara); await yaz(e, ara, 3); await kapat(e, ara);
      await ac(e, son);
      await t.karar(await t.hatali(e.id, 3), k);
      await arttir(e, 30, 7);
      await arttir(e, 40, 7);
      const once = await t.stokta(e);
      assert.equal(await t.toplam(e), k === 'hurda' ? 7 : 10);
      if (k !== 'rework') { assert.deepEqual(once, { istasyon: k === 'hurda' ? 7 : 10 }); return; }
      const tekrar = await reworkSay(e, 3);
      await yaz(e, tekrar, 2);
      await yaz(e, tekrar, 1, 'hurda');
      await kapat(e, tekrar);
      assert.deepEqual(await t.stokta(e), { istasyon: 9 });
    });
  }
  // Dönen 10 parçanın 6'sı istasyonda, 4'ü kabuldedir: ikinci son adım, birincinin istasyondan saydığını yeniden saymaz, kalanı kabulden alır.
  test('dönen parçanın bir kısmı istasyondayken son operasyon ve tekrarı ayrı ayrı sayılır', async () => {
    const e = await t.hazir(false, true), ara = await adimi(e, 30), son = await adimi(e, 40);
    await t.istasyona(e, 6, 40);
    await ac(e, ara); await yaz(e, ara, 4); await kapat(e, ara);
    await ac(e, son);
    await t.karar(await t.hatali(e.id, 4), 'rework');
    await arttir(e, 30, 6);
    await arttir(e, 40, 6);
    const tekrar = await reworkSay(e, 4);
    await yaz(e, tekrar, 4);
    await kapat(e, tekrar);
    assert.deepEqual(await t.stokta(e), { istasyon: 10 });
  });
});
