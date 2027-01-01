import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BIRLESME, takilanOrtami, TAKMA } from './takilan-malzeme-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// Takılan, parçanın kendi malzemesinden: hâlleri ayrıdır, ikisi de tutulur. 9 parça; parça başına A 5, B 2.
describe('stok: takılan parçayla aynı malzemeden (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_ayni');
  const ayni = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.map((a) => (a.ikinci === undefined ? a : { op: a.op, ...(a.dal === undefined ? {} : { dal: a.dal }), ...(a.oncul === undefined ? {} : { oncul: a.oncul }), ham: '2' })) });
  const miktar = async (x: Is): Promise<Record<string, number>> => {
    const l: Record<string, number> = {};
    for (const r of await t.satirlar(x.ham)) l[r.kalite] = (l[r.kalite] ?? 0) + r.m;
    return l;
  };
  for (const [r, once] of [[BIRLESME, [100, 200, 250]], [TAKMA, [100]]] as const) for (const k of ['red', 'kabul', 'rework', 'hurda'] as const) test(`${r.ad} iş: ${k}`, async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(ayni(r), '45');
    await t.lotluVer(x.id, x.ham, '18');
    for (const op of once) await t.say(x.id, op, 9);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const lot = (await t.o().sahip.tek<{ id: number }>('SELECT p.refakat_partisi_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.malzeme_id = $1 AND b.miktar > 0 ORDER BY b.miktar DESC LIMIT 1', [x.ham]))!.id;
    const c = await t.istekle(x.id, 2, { refakatPartisiId: lot });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await miktar(x))['karar_bekliyor'], 14);
    await t.defterTutar(x);
    await t.bitir(x.id);
    const h = { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
    await t.kararVer(h, k);
    if (k === 'red') assert.equal((await miktar(x))['red'], 14);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    const saglam = k === 'red' || k === 'hurda' ? 7 : 9;
    await t.kalaniSay(x.id, saglam);
    assert.deepEqual(await miktar(x), k === 'red' ? { red: 14 } : {});
    assert.equal((await t.hal(x))['ürün serbest'], saglam);
    await t.defterTutar(x);
  });
  // Yeniden işlenen parçayla takılanı aynı lottadır.
  for (const k of ['red', 'kabul', 'hurda'] as const) test(`${TAKMA.ad} iş, yeniden işlemede yine ayrılır: ${k}`, async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc(ayni(TAKMA), '45');
    await t.lotluVer(x.id, x.ham, '18');
    await t.say(x.id, 100, 9);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const lot = (await t.o().sahip.tek<{ id: number }>('SELECT p.refakat_partisi_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.statu_id IS NOT NULL AND b.miktar > 0 ORDER BY b.miktar DESC LIMIT 1', [x.ham]))!.id;
    const c = await t.istekle(x.id, 2, { refakatPartisiId: lot });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.bitir(x.id);
    const h = { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
    await t.kararVer(h, 'rework');
    const yine = await t.hataliylaKolsuz(h.kol, 2);
    assert.equal((await miktar(x))['karar_bekliyor'], 14);
    await t.kararVer(yine, k);
    if (k === 'kabul') await t.kalaniSay(h.kol, 2);
    const saglam = k === 'kabul' ? 9 : 7;
    await t.kalaniSay(x.id, saglam);
    assert.deepEqual(await miktar(x), k === 'red' ? { red: 14 } : {});
    assert.equal((await t.hal(x))['ürün serbest'], saglam);
    await t.defterTutar(x);
  });
});
