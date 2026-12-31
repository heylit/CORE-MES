// 5719: ham maddesi eksik gelmiş dağıtılmış işte parti, reddettiği parçanın payını bir kez almış sayılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

describe('partinin kendi lotundan ayırıp reddettiği parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_kol_red_payi', { lotlu: true });
  const partininHami = async (emirId: number, malzemeId: number): Promise<number> => Number((await t.o().sahip.sorgu<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND r.uretim_emri_id = $2`, [malzemeId, emirId]))[0]!.m);
  // 9 parça, parça başına 5 kg; depodan önce 30, sonra 15 kg gelir. 5 parçalık partinin payı 25 kg'dır, 16,7'sini ilk gelenden almıştır.
  for (const karar of ['red', 'hurda'] as const) test(`${karar}: sonra gelen malzemeden eksiğinin hepsini alır`, async () => {
    const k = await t.kur({ stok: '30' }), [parti] = await t.dagit(k.id, [5, 4]);
    await t.basla(parti!);
    await t.karar(await t.hatali(parti!, 1), karar);
    const ayrilan = await partininHami(parti!, k.ham);
    await t.lotluVer(k.id, k.ham, '15');
    assert.equal((await partininHami(parti!, k.ham) - ayrilan).toFixed(1), '8.3');
    await t.sayimYaz(parti!, 3);
  });
  // 5725: kararı beklenen ve yeniden işlenen parça partinin adedinde yoktur ama payını almıştır; partinin toplamı yine 25 kg'dır.
  const hamlari = async (malzemeId: number): Promise<Record<string, string>> => Object.fromEntries((await t.o().sahip.sorgu<{ e: number; m: string }>(
    `SELECT r.uretim_emri_id AS e, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 GROUP BY 1`, [malzemeId])).map((x) => [String(x.e), Number(x.m).toFixed(1)]));
  type Durum = readonly [string, { adet: number; rework?: true; geri?: 'once' | 'sonra'; karar?: 'red' | 'kabul' | 'hurda'; gelen?: readonly string[] }];
  for (const [ad, d] of [
    ['karar bekler', { adet: 1 }],
    ['iki parça karar bekler, malzeme iki kerede gelir', { adet: 2, gelen: ['7', '8'] }],
    ['karar bekler, sonra reddedilir', { adet: 1, karar: 'red' }],
    ['karar bekler, sonra kabul edilir', { adet: 1, karar: 'kabul' }],
    ['karar bekler, sonra hurda olur', { adet: 1, karar: 'hurda' }],
    ['yeniden işlenir', { adet: 2, rework: true }],
    ['yeniden işlenip malzemeden önce döner', { adet: 1, rework: true, geri: 'once' }],
    ['yeniden işlenip malzemeden sonra döner', { adet: 1, rework: true, geri: 'sonra' }],
  ] satisfies Durum[] as readonly Durum[]) test(`${ad}: parti payının tamamını alır, kalanını sayar`, async () => {
    const k = await t.kur({ stok: '30' }), [parti, oteki] = await t.dagit(k.id, [5, 4]);
    await t.basla(parti!);
    const h = await t.hatali(parti!, d.adet);
    if (d.rework === true) await t.karar(h, 'rework');
    if (d.geri === 'once') await t.kalaniSay(h.kol, d.adet);
    for (const miktar of d.gelen ?? ['15']) await t.lotluVer(k.id, k.ham, miktar);
    if (d.geri === 'sonra') await t.kalaniSay(h.kol, d.adet);
    if (d.karar !== undefined) await t.karar(h, d.karar);
    assert.equal((await hamlari(k.ham))[String(oteki)], '20.0');
    await t.sayimYaz(parti!, 4 - d.adet);
    await t.say(oteki!, 4);
    assert.deepEqual((await t.o().sahip.sorgu(
      "SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND (miktar < 0 OR statu_id IS NULL AND kalite_durumu = 'serbest' AND miktar > 0 AND $2)", [k.ham, d.rework !== true || d.geri !== undefined])), []);
  });
  // Son operasyonda ayrılan parçanın kolu partiye katılmadan biter, partinin adedi eksik kalır.
  for (const karar of ['red', 'kabul', 'hurda', 'rework'] as const) test(`son operasyonda ayrılıp sonuçlanan parça (${karar}): parti payının tamamını alır`, async () => {
    const k = await t.kur({ stok: '30', adimlar: [{ op: 10, oncul: [], ham: '5' }] }), [parti, oteki] = await t.dagit(k.id, [5, 4]);
    await t.basla(parti!);
    const h = await t.hatali(parti!, 1);
    await t.karar(h, karar);
    if (karar === 'rework') await t.kalaniSay(h.kol, 1);
    await t.lotluVer(k.id, k.ham, '15');
    assert.equal((await hamlari(k.ham))[String(oteki)], '20.0');
    await t.sayimYaz(parti!, 3);
  });
  // İhtiyaçtan fazlası partilere adetleriyle bölünür: 5 ve 4 parça, 45 kg fazladan 25 ve 20 kg.
  test('fazla gelen malzemede de ayrılan parça partinin adedinde sayılır', async () => {
    const k = await t.kur({ stok: '45' }), [parti, oteki] = await t.dagit(k.id, [5, 4]);
    await t.basla(parti!);
    await t.hatali(parti!, 2);
    await t.lotluVer(k.id, k.ham, '45');
    assert.equal((await hamlari(k.ham))[String(oteki)], '40.0');
  });
  test('bir üründen üç parça çıkan operasyonda da parti payının tamamını alır', async () => {
    const k = await t.kur({ stok: '30', adimlar: [{ op: 10, oncul: [], carpan: 3, ham: '5' }, { op: 20, oncul: [10], carpan: 3 }, { op: 30, oncul: [20] }] }), [parti, oteki] = await t.dagit(k.id, [5, 4]);
    await t.basla(parti!);
    await t.hatali(parti!, 1);
    await t.lotluVer(k.id, k.ham, '15');
    assert.equal((await hamlari(k.ham))[String(oteki)], '20.0');
  });
});
