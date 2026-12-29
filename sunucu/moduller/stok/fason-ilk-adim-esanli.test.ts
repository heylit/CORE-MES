import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Hareket } from '#paylasilan/sozlesme/stok.ts';
import { KAPANIS_KILITLI } from '../uretim-emirleri/disari.ts';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';

// 5464 kural 7g: kişi yerleri onayladıktan sonra, dönüş yazılırken malzeme başka bir kayıtla yerinden alınır. Soru yenilenir ya da dönüş
// eksiğiyle yazılır; "Yolda konumuna taşıyın" ya da "firmada görünmüyor" denmez. Dallı rotada küsuratlı pay artık bırakmaz.
describe('ilk operasyonu fason iş: dönüş yazılırken yerinden alınan malzeme', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_esanli');
  const alinirken = async (kalan: string) => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    const cevap = t.cevapla(await t.sorulur(x, 9), 'dussun');
    let birak = (): void => undefined;
    const bekle = new Promise<void>((c) => { birak = c; });
    let tutuldu = (): void => undefined;
    const tutuluyor = new Promise<void>((c) => { tutuldu = c; });
    const kosul = 'malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL';
    const oteki = t.o().sahip.tx(async (sahip) => {
      await (kalan === '0' ? sahip.sorgu(`DELETE FROM stok_bakiye WHERE ${kosul}`, [x.k.ham, x.k.konum]) : sahip.sorgu(`UPDATE stok_bakiye SET miktar = $3 WHERE ${kosul}`, [x.k.ham, x.k.konum, kalan]));
      tutuldu();
      await bekle;
    });
    await tutuluyor;
    const donus = t.donusDene(x, 9, cevap);
    await new Promise((c) => { setTimeout(c, 1500); });
    birak();
    await oteki;
    return { x, c: await donus };
  };
  for (const kalan of ['0', '20']) test(`yerinde ${kalan} kg kaldı`, async () => {
    const { x, c } = await alinirken(kalan);
    if (c.durum === 200) {
      assert.equal(await t.dusulmemis(x), 45 - Number(kalan));
      assert.match((c.govde.uyarilar ?? []).join(' '), /malzemesi stoktan düşülmedi/);
      return;
    }
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.ok(c.govde.ayrinti?.fasonMalzemesi !== undefined, JSON.stringify(c.govde));
    assert.equal(await t.donen(x), 0);
  });
  test('dalın ilk operasyonu fason, çarpan 3: parça başı 1,667 kg üç dönüşte artık bırakmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45', adet: 3, adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5', carpan: 3 }, { op: 20, dal: 'B', oncul: [] }, { op: 30, oncul: [10, 20] }] });
    await t.gidis(x, 9);
    for (const n of [4, 1, 4]) await t.don(x, n, 'dussun');
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual((await t.stokOzeti(x)).filter((s) => s[1] !== null).map((s) => s[3]), [15]);
    await t.istasyonaAl(x);
    for (const op of [20, 30]) await t.say(x.k.id, 3, 0, op);
    assert.equal(await t.toplam(x.k.ham), 30);
    assert.equal(await t.urunAdedi(x), 3);
  });
  test('başka işin partisi ve başka işin üretim lotu seçilmez', async () => {
    const [x, y] = [await t.isKur({ fasonOp: 10, stok: '45' }), await t.isKur({ fasonOp: 10, stok: '45' })];
    const s = t.o().sahip;
    const parti = (await s.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, 'ORN-BASKA-1', $2, $3) RETURNING id::int", [x.k.ham, y.k.id, t.yonetici()]))!.id;
    const kart = (await s.tek<{ id: number }>("INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, lot_no, acan_kisi_id, adet) VALUES ($1, 90, $2, 'ORN-UL-90', $3, 9) RETURNING id::int", [y.k.id, x.k.ham, t.yonetici()]))!.id;
    const lot = (await s.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, refakat_partisi_id, uretim_emri_id, acan_kisi_id) VALUES ($1, 'ORN-BASKA-2', $2, $3, $4) RETURNING id::int", [x.k.ham, kart, y.k.id, t.yonetici()]))!.id;
    await s.sorgu('UPDATE stok_bakiye SET miktar = 20 WHERE malzeme_id = $1', [x.k.ham]);
    for (const [ad, partiId] of [['ORN-RAF-B1', parti], ['ORN-RAF-B2', lot]] as const) await t.koy(x.k.ham, await t.konumAc(ad, 'raf_gozu'), '45', { partiId });
    await t.gidis(x, 9);
    const soru = await t.sorulur(x, 9);
    assert.deepEqual(soru.map((m) => [m.gereken, m.eksik, m.satirlar.map((r) => [r.partiId, r.miktar])]), [['45', '25', [[null, '20']]]]);
  });
  test('kapanışı tamamlanan emirde malzeme cevabı düzeltilemez', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun');
    const l = await t.istek<{ satirlar: Hareket[] }>('yonetici', 'GET', `/stok/hareketler?uretimEmriId=${String(x.k.id)}&sayfaBoyu=200`);
    const id = l.govde.satirlar.find((h) => h.fasonMalzemesi !== undefined)!.id;
    await t.o().sahip.sorgu(`INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
      ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [x.k.id]);
    const once = await t.stokOzeti(x);
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(id)}/fason-malzemesi`, {});
    assert.deepEqual([c.durum, c.govde.mesaj, await t.stokOzeti(x)], [409, KAPANIS_KILITLI, once]);
  });
});
