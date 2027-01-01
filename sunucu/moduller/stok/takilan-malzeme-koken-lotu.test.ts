import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kaliteDegistir } from './servis/hareket.ts';
import { takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';

// Takılan malzeme kararda kendi geldiği lota ya da partiye döner; ana parçanın lotuna yazılmaz.
describe('stok: takılan malzemenin kökeni (gerçek PostgreSQL), B’nin lotu', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_koken_l');
  const { kur, lotsuzKur, o, sayilan } = t;
  const toplam = (l: { m: number }[]): number => l.reduce((n, r) => n + r.m, 0);
  for (const son of ['hurda'] as ('kabul' | 'red' | 'hurda')[]) for (const y of YERLER) {
    for (const yer of ['rework adımında', 'tekrar operasyonunda'] as const) test(`${y.rota.ad} iş, ${yer} yine hatalı: ${son}`, async () => {
      const x = await kur(y), h = await t.ayir(x);
      await t.bitir(x.id);
      await t.kararVer(h, 'rework');
      if (yer === 'tekrar operasyonunda') await t.say(h.kol, undefined, 2);
      const h2 = await t.hataliylaKolsuz(h.kol, 2);
      await t.halMi(x, { ...sayilan(y, 7), 'A karar_bekliyor': 2, 'B karar_bekliyor': 2 });
      await t.kararVer(h2, son);
      if (son === 'red') await t.halMi(x, { ...sayilan(y, 7), 'A red': 2, 'B red': 2 });
      if (son === 'kabul') { if (h2.kol !== h.kol) await t.kalaniSay(h2.kol, 2); await t.kalaniSay(h.kol, 2); }
      await t.kalaniSay(x.id, son === 'kabul' ? 9 : 7);
      await t.halMi(x, son === 'kabul' ? { 'ürün serbest': 9 } : { 'ürün serbest': 7, ...(son === 'red' ? { 'A red': 2, 'B red': 2 } : {}) });
    });
  }
  test('düz iş, B lotsuz partide: tutulur, kendi partisine döner, ana lotun soyuna yazılmaz', async () => {
    const x = await lotsuzKur([18]), once = await t.satirlar(x.ikinci);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const ara = await t.satirlar(x.ikinci);
    assert.deepEqual(ara.map((r) => [r.lot, r.m]), [[null, 4]]);
    const h = await t.ayir(x);
    assert.equal((await t.hal(x))['B karar_bekliyor'], 2);
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await t.satirlar(x.ikinci), ara);
    assert.equal(ara[0]!.parti, once[0]!.parti);
    const h2 = await t.ayir(x);
    await t.bitir(x.id);
    await t.kararVer(h2, 'kabul');
    await t.kalaniSay(x.id, 9);
    await t.halMi(x, { 'ürün serbest': 9 });
  });
  test('düz iş, B iki lotsuz partide: biri yetiyorsa ondan alınır, hiçbiri tek başına yetmiyorsa dokunulmaz', async () => {
    for (const [partiler, tutulan] of [[[14, 1, 4], 2], [[14, 2, 2], undefined]] as const) {
      const x = await lotsuzKur([...partiler]);
      await t.basla(x.id);
      await t.sayimYaz(x.id, 6);
      const once = await t.satirlar(x.ikinci), c = await t.istekle(x.id, 2);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await t.hal(x))['B karar_bekliyor'], tutulan);
      assert.equal(/yetmiyor/.test(c.govde.uyari ?? ''), tutulan === undefined);
      assert.equal(toplam(await t.satirlar(x.ikinci)), toplam(once));
      await t.defterTutar(x);
    }
  });
  for (const y of YERLER) test(`${y.rota.ad} iş, B şartlı stok: tutulur, şartlı döner`, async () => {
    const x = await kur(y);
    const s = (await o().sahip.tek<{ konum: number; parti: number; statu: number | null }>("SELECT konum_id AS konum, parti_id::int AS parti, statu_id AS statu FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0", [x.ikinci]))!;
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaynak: 'serbest', hedef: 'sartli', miktar: 4000n, uretimEmriId: x.id, aciklama: 'ORN şart' }));
    const h = await t.ayir(x);
    assert.equal((await t.hal(x))['B karar_bekliyor'], 2);
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await t.hal(x))['B sartli'], 2);
    await t.defterTutar(x);
  });
  for (const y of YERLER) for (const k of ['kabul', 'red'] as const) test(`${y.rota.ad} iş, B'nin lotu ayrılmadan sonra reddedilir, sonra ${k}: B serbest dönmez`, async () => {
    const x = await kur(y), h = await t.ayir(x);
    const lot = (await t.lotlar(x, x.ikinci))[0]!;
    const y1 = await t.istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/orn-tk-${x.id}/yaz`, { govde: { no: `ORN-TK-${x.id}`, durum: 'Açık', lot: lot.lotNo, emir: '' }, surum: null });
    assert.equal(y1.durum, 200, JSON.stringify(y1.govde));
    await t.bitir(x.id);
    const { uyari } = await t.kararVer(h, k) as { uyari?: string | null };
    // Dallıda birleşmiş ürün, kırmızı B'yle yapıldığı için kırmızıdır; düzde A'ya dokunulmaz.
    if (k === 'kabul') assert.match(uyari ?? '', new RegExp(`${lot.lotNo}.* 4 kg ORN-TK-${x.id} uygunsuzluğuna katıldı`));
    const son = await t.hal(x);
    assert.deepEqual([son['B serbest'], son['B karar_bekliyor']], [undefined, undefined], JSON.stringify(son));
    await t.defterTutar(x);
  });
  test('düz iş, B sonradan gelir: ayrılırken uyarı, gelen B serbest kalır', async () => {
    const x = await lotsuzKur([14]);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const c = await t.istekle(x.id, 2);
    assert.match(c.govde.uyari ?? '', /yetmiyor/);
    await t.lotluVer(x.id, x.ikinci, '4');
    await t.bitir(x.id);
    await t.kararVer({ kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, 'red');
    await t.halMi(x, { 'A serbest': 7, 'A red': 2, 'B serbest': 2 });
  });
  test("düz iş, B'nin lotu ayrılmadan sonra başka lotla birleşir: B birleşen lota döner", async () => {
    const x = await kur(YERLER[1], 4);
    const bol = await t.istek('yonetici', 'POST', `/stok/uretim-lotlari/${(await t.lotlar(x, x.ikinci))[0]!.id}/bol`, { miktar: '3', malzemeId: x.ikinci });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const h = await t.ayir(x);
    const b = await t.istek<{ yeni: { lotNo: string } }>('yonetici', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: (await t.lotlar(x, x.ikinci)).map((l) => l.id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const c = await t.istek<{ uyari?: string | null }>('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await t.satirlar(x.ikinci)).map((r) => [r.lot, r.kalite, r.m]), [[b.govde.yeni.lotNo, 'serbest', 10]]);
    await t.defterTutar(x);
  });
  test("düz iş, B'nin lotu ayrılmadan sonra başka işe geçer: B o lotun partisine döner, uyarı yazar, karar durmaz", async () => {
    const x = await kur(YERLER[1], 4), [once] = await t.satirlar(x.ikinci), h = await t.ayir(x);
    const oteki = await t.miktarlaAc(YERLER[1].rota, '0');
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET uretim_emri_id = $2 WHERE lot_no = $1', [once!.lot, oteki.id]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    const { uyari } = await t.kararVer(h, 'kabul') as { uyari?: string | null };
    assert.match(uyari ?? '', new RegExp(`${once!.lot} artık bu işte açık değil; EP-DNM-\\d+ o lotun partisine döndü\\.`));
    await t.defterTutar(x);
  });
});
