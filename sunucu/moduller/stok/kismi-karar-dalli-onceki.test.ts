import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DERIN, IC_ICE, karsilastir, kismiKararOrtami, type Dizilis, type Kayit, type KismiKararOrtami } from './kismi-karar-dalli-ortak.test.ts';

// OP 10'dan bir parça kola ayrılır, kalan üçü verilen kararı alır; kol rework'ten geçip katılır.
const ucu = (k: 'hurda' | 'red') => async (t: KismiKararOrtami, e: number): Promise<void> => {
  const bir = await t.ayir(e, 10, 1);
  await t.karar(await t.ayir(e, 10, 3), k);
  await t.karar(bir, 'rework');
  await t.reworkuYurut(bir.hedef);
  for (const a of await t.adimlar(bir.hedef)) if (a.durum !== 'tamam') await t.adimiSay(bir.hedef, a.id, 1);
};
let acik: Kayit | null = null;
const DIZILER: Dizilis[] = [
  { ad: 'şartlı kabul edilmiş', rota: IC_ICE, once: (t, e) => t.hepsi(e, 10, 'sartli_kabul'), op: 30, kayitOp: 30, birlesme: 50 },
  { ad: 'üçü hurda', rota: IC_ICE, once: ucu('hurda'), op: 30, adet: 3, kayitOp: 30, birlesme: 50, urun: 1 },
  { ad: 'üçü red', rota: IC_ICE, once: ucu('red'), op: 30, adet: 3, kayitOp: 30, birlesme: 50, urun: 1 },
  {
    ad: 'önce iptal edilmiş, sonra yeniden açılıp kabul edilmiş', rota: IC_ICE, op: 30, kayitOp: 30, birlesme: 50, once: async (t, e) => {
      const h = await t.ayir(e, 10, 1);
      const c = await t.istek('operator', 'POST', `/uretim-emirleri/${e}/hatali-kayitlari/${h.id}/iptal`, {});
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.hepsi(e, 10, 'kabul');
    },
  },
  // Öteki dalın kaydı kararsızken kısmi karar verilir; onun kararı sonra gelir.
  { ad: 'kararsız, sonra rework', rota: IC_ICE, op: 30, kayitOp: 30, birlesme: 50, once: async (t, e) => { acik = await t.ayir(e, 10, 4); }, sonra: (t) => t.karar(acik!, 'rework') },
  { ad: 'kararsız, sonra kabul', rota: IC_ICE, op: 30, kayitOp: 30, birlesme: 50, once: async (t, e) => { acik = await t.ayir(e, 10, 4); }, sonra: (t) => t.karar(acik!, 'kabul') },
];
describe('5181 kısmi karardan önceki kaydın kararı (gerçek PostgreSQL)', () => {
  const t = kismiKararOrtami('stok_kismi_karar_onceki');
  for (const d of DIZILER) test(`OP 10 kaydı ${d.ad}: OP 30'da kısmi karar baştan ayrı girilmişle aynı`, () => karsilastir(t, d, 'rework', 'rework'));

  test('çarpanlı dal: kolun adımları kendi dalının çarpanını taşır', async () => {
    const rota = IC_ICE.map((a) => ({ ...a, carpan: a.op === 10 || a.op === 40 ? 2 : a.op === 30 ? 3 : 1 }));
    await karsilastir(t, { ad: '', rota, once: (o, e) => o.hepsi(e, 10, 'kabul', 8), op: 30, kayitOp: 30, birlesme: 50, adet: 12, ilkAdet: 3, uyarili: true }, 'rework', 'rework');
    await karsilastir(t, { ad: '', rota, once: (o, e) => o.hepsi(e, 10, 'kabul', 8), op: 40, kayitOp: 40, birlesme: 50, adet: 8, ilkAdet: 2, uyarili: true }, 'rework', 'rework');
  });

  test('art arda iki kısmi karar, sonra kalana karar: iki kol da OP 50\'de katılır', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: IC_ICE });
    await t.hepsi(x.id, 10, 'kabul');
    const h = await t.ayir(x.id, 30, 4);
    const kollar = [await t.karar(h, 'rework', 1), await t.karar(h, 'kabul', 1)];
    for (const k of kollar) assert.equal((await t.emir(k.hedef)).birlesme, 50);
    await t.karar(h, 'rework');
    assert.deepEqual((await t.adimlar(x.id)).find((a) => a.op === 40)!.onculler, [20], 'OP 40 öteki dalı beklemez');
    await t.yurut(x, IC_ICE, 4);
    const s = await t.sonuc(x);
    assert.deepEqual([s.durum, s.urun, s.ham.stok, s.ham.ayrilan, s.ikinci.stok, s.uyarilar], ['bitti', 4, 0, [], 18 - 8, []]);
  });

  test('bölünmüş işin kolunda: iki adımı üst üste hatalı olan kol da üst iş de biter', async () => {
    const x = await t.kur({ adet: 6, stok: '30', adimlar: DERIN });
    const kol = await t.kolAyir(x.id, 1, 4, 50);
    await t.hepsi(kol, 10, 'kabul');
    const h = await t.ayir(kol, 20, 4);
    const bir = await t.karar(h, 'rework', 1);
    await t.karar(h, 'rework');
    assert.equal((await t.emir(bir.hedef)).birlesme, 50);
    for (const e of [bir.hedef, kol]) await t.reworkuYurut(e);
    for (const a of await t.adimlar(bir.hedef)) if (a.durum !== 'tamam') await t.adimiSay(bir.hedef, a.id, 1);
    for (const [op, n] of [[10, 2], [20, 2], [30, 6], [50, 6], [60, 6]] as const) await t.adimiSay(x.id, (await t.adimi(x.id, op)).id, n);
    const s = await t.sonuc(x);
    assert.deepEqual([s.durum, s.urun, s.ham.stok, s.ham.ayrilan, s.uyarilar], ['bitti', 6, 0, [], []]);
  });

  test('ilk parçanın kolu beklerken kalan üçün ikinci hatalı kaydına kısmi karar: her kol kendi dalının yerinde katılır', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: IC_ICE });
    const ilk = await t.ayir(x.id, 10, 1);
    await t.hepsi(x.id, 10, 'kabul', 3);
    const h = await t.ayir(x.id, 30, 3);
    const bir = await t.karar(h, 'rework', 1);
    assert.deepEqual([(await t.emir(ilk.hedef)).birlesme, (await t.emir(bir.hedef)).birlesme], [40, 50]);
    assert.deepEqual((await t.adimlar(x.id)).filter((a) => a.op === 40 || a.op === 50).map((a) => a.onculler.length), [1, 2]);
  });

  test('rework fasona gitmişse tekrar adımındaki kısmi kararın kolu fason adımını taşımaz', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: IC_ICE });
    await t.karar(await t.ayir(x.id, 10, 4), 'rework');
    const rw = (await t.adimlar(x.id)).find((a) => a.tur === 'rework' && !a.tekrar)!;
    const firma = await t.fasonFirmasi();
    const [tip] = await t.sorgu<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'EP-T'", []);
    const c = await t.istek('planlama', 'POST', `/adimli-emirler/${x.id}/is-emirleri/${rw.id}/rework-adimi`, { ad: 'Deneme rework', operasyonTipiId: tip!.id, surum: await t.surum(x.id), kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    // Fason adımın dönüşü bu testin konusu değildir: adım tamamlanmış yazılır.
    await t.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 4 WHERE id = $1", [rw.id]);
    const h = await t.ayir(x.id, 'tekrar', 4, { sayilmayanNedeni: 'ORN fason dönüşü' });
    const bir = await t.karar(h, 'rework', 1);
    assert.deepEqual(await t.sorgu('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND fason_firma_id IS NOT NULL', [bir.hedef]), []);
    assert.equal((await t.emir(bir.hedef)).birlesme, 40);
  });
});
