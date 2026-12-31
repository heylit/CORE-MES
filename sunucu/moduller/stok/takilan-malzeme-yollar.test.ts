import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

describe('stok: takılan malzeme parçayla birlikte gider (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_yol');
  const { kur, o } = t;
  const tamam = async <T>(c: Promise<{ durum: number; govde: T }>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  for (const y of YERLER) for (const k of ['red', 'kabul', 'rework', 'hurda'] as const) test(`${y.rota.ad} iş, bölünmüş işin partisinde: ${k}`, async () => {
    const x = await t.isAc(y.rota, 'ret');
    const [parti, oteki] = (await t.dagit(x.id, [5, 4])) as [number, number];
    for (const op of y.once) await t.say(parti, op, 5);
    await t.basla(parti);
    await t.sayimYaz(parti, 2);
    const h = await t.ayir(x, 2, parti);
    const ara = await t.hal(x);
    assert.deepEqual([ara['A karar_bekliyor'], ara['B karar_bekliyor']], [2, 2], JSON.stringify(ara));
    await t.bitir(parti);
    await t.kararVer(h, k);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    const saglam = k === 'hurda' || k === 'red' ? 3 : 5;
    await t.kalaniSay(parti, saglam);
    await t.kalaniSay(oteki, 4);
    assert.deepEqual(await t.hal(x), { 'ürün serbest': saglam + 4, ...(k === 'red' ? { 'A red': 2, 'B red': 2 } : {}) });
  });
  // Karar beklerken istasyon sayılır; hatalı lotundaki B yanlış yazılır.
  const sayB = async (x: Is, hatali: number, kendi: number): Promise<void> => {
    const satirlar = await o().sahip.sorgu<{ malzemeId: number; konum: number; partiId: number; statuId: number | null; kaliteDurumu: string; m: number }>(
      'SELECT malzeme_id AS "malzemeId", konum_id AS konum, parti_id::int AS "partiId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu", miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.ikinci]);
    await tamam(t.istek('yonetici', 'POST', '/stok/sayim', { konumId: satirlar[0]!.konum, satirlar: satirlar.map(({ konum: _k, m, ...s }) => ({ ...s, beklenenMiktar: String(m), beklenenYolda: '0', sayilanMiktar: String(s.kaliteDurumu === 'karar_bekliyor' ? hatali : kendi) })) }));
    const { farklar } = await tamam(t.istek<{ farklar: { id: number; surum: number; durum: string; konumId: number }[] }>('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const f of farklar.filter((r) => r.durum === 'bekliyor' && r.konumId === satirlar[0]!.konum)) await tamam(t.istek('yonetici', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum }));
  };
  for (const y of YERLER) for (const [ad, hatali, kendi] of [['eksik, karşılığı kendi lotunda', 2, 8], ['fazla, karşılığı kendi lotunda', 6, 4], ['eksik', 2, 6], ['fazla', 6, 6]] as const) test(`${y.rota.ad} iş, karar beklerken B ${ad} sayıldı: kabul`, async () => {
    const x = await kur(y, 4), h = await t.ayir(x);
    await sayB(x, hatali, kendi);
    const { uyari } = await t.kararVer(h, 'kabul') as { uyari?: string | null };
    await t.sayimYaz(x.id, 3);
    await t.bitir(x.id);
    assert.match(uyari ?? '', /sayımda .* (eksik|fazla) yazılmıştı; stokta düzeltildi\./);
    await t.kalaniSay(x.id, 9);
    await t.halMi(x, { 'ürün serbest': 9 });
  });
});
