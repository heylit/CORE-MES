import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import { takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

// Lotu reddedildikten sonra bölünen işte kolun hatalı parçası üst işin lotundaki kırmızıdan alınır (5625). Ana parça öteki lottan gelse de parçadır,
// takılan sayılmaz; takılan malzeme (B) yine onunla birlikte tutulur (5713).
describe('stok: reddedilip bölünen işte takılan malzeme (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_ret');
  const { o } = t;
  const lotun = async (x: Is, emir: number) => {
    const a = (await o().sahip.tek<{ id: number; ist: number }>(
      'SELECT e.id, k.istasyon_id AS ist FROM uretim_emirleri_is_emri e, stok_konum k WHERE e.uretim_emri_id = $1 AND e.op_no = 200 AND k.id = $2', [emir, x.konum]))!;
    return { uretimEmriId: emir, isEmriId: a.id, istasyonId: a.ist, kisiId: t.yonetici() };
  };
  // Dokuz parçanın hepsi reddedilir, dördü kola bölünür, kolun kabulEdilen kadarı yeniden kabul edilir, ikisi hatalı ayrılır.
  const kur = async (kabulEdilen: number) => {
    const x = await t.kur(YERLER[1], 0), g = await lotun(x, x.id);
    await t.tx((db) => istasyonLotKarari(db, { ...g, adet: '9', karar: 'ret', lotNo: `ORN-R-${String(x.id)}`, redler: [] }));
    const adim = (await o().sahip.tek<{ sira: number; surum: number }>('SELECT a.sira, e.surum FROM uretim_emirleri_is_emri a JOIN uretim_emri e ON e.id = a.uretim_emri_id WHERE e.id = $1 AND a.op_no = 200', [x.id]))!;
    const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/bol`, { adimSira: adim.sira, adet: 4, surum: adim.surum, birlesmeOpNo: 300 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = c.govde.altEmirId;
    if (kabulEdilen > 0) await t.tx(async (db) => yenidenSunulanLotuKabulEt(db, { ...await lotun(x, kol), adet: String(kabulEdilen), lotNo: `ORN-K-${String(x.id)}`, redler: [`ORN-R-${String(x.id)}`] }));
    await t.basla(kol);
    return { x, kol, once: await t.satirlar(x.ikinci), h: await t.ayir(x, 2, kol) };
  };
  // Biri sayılmış dört parçadan ayrılan ikisi: ikisi de kırmızı, biri kırmızı biri kabul edilmiş, ikisi de kabul edilmiş. Bırakan kararda takılan sayımla düşer.
  for (const kabulEdilen of [0, 3, 4]) for (const k of ['kabul', 'sartli_kabul', 'red', 'iptal'] as const) test(`kolun ${String(kabulEdilen)} parçası kabul edilmiş: ${k}`, async () => {
    const { x, kol, once, h } = await kur(kabulEdilen), b = (r: Record<string, number>) => [r['B serbest'] ?? 0, r['B karar_bekliyor'] ?? 0, r['B red'] ?? 0];
    const a = (r: Record<string, number>) => [r['A serbest'] ?? 0, r['A sartli'] ?? 0, r['A karar_bekliyor'] ?? 0, r['A red'] ?? 0];
    const ara = await t.hal(x), saglam = Math.min(kabulEdilen, 2);
    assert.deepEqual([a(ara), b(ara)], [[saglam, 0, 2, 7 - saglam], [6, 2, 0]], JSON.stringify(ara));
    if (k === 'iptal') {
      const c = await t.istek('operator', 'POST', `/uretim-emirleri/${String(kol)}/hatali-kayitlari/${String(h.kayit)}/iptal`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    } else await t.kararVer(h, k);
    const son = await t.hal(x);
    assert.deepEqual(b(son), k === 'red' ? [6, 0, 2] : k === 'iptal' ? [8, 0, 0] : [6, 0, 0], JSON.stringify(son));
    if (k === 'iptal') assert.deepEqual(await t.satirlar(x.ikinci), once, 'takılan kendi lotuna döner');
    assert.deepEqual(a(son), k === 'kabul' ? [saglam + 2, 0, 0, 7 - saglam] : k === 'sartli_kabul' ? [saglam, 2, 0, 7 - saglam] : k === 'red' ? [saglam, 0, 0, 9 - saglam] : [kabulEdilen, 0, 0, 9 - kabulEdilen], JSON.stringify(son));
    // Kolun kendi lotu varken üst işin lotundaki kırmızıdan ayrılan parça kolun lotuna döner; üst işin lotunda yalnız kendi beş parçası kalır.
    if (kabulEdilen > 0) assert.deepEqual((await t.satirlar(x.ham)).filter((r) => r.lot?.includes('-', 3) !== true).map((r) => [r.kalite, r.m]), [['red', 25]]);
    await t.defterTutar(x);
  });
});
