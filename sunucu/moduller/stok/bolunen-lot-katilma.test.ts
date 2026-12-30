import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';

// Üstüne katılan kolun adedi ana işe geçer, lotu geçmez: her lotun kartı ayrı okutulur, ürünü kendi lotuna girer (ADR 0036).
describe('5500: ana işe katılan partinin lotu ayrı kalır', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_katilma');
  const haller = [[DUZ, 40], [ONCULLU, 30]] as const;
  type X = Awaited<ReturnType<typeof t.isAc>>;
  // OP 10'u 9 sayılmış işten 4 parça ayrılır, op'ta katılmak üzere önüne gelir; ana iş de önüne gelir.
  const onunde = async (r: typeof DUZ, op: number): Promise<{ x: X; kol: number; ana: number; parti: number }> => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, op);
    const ara = [20, 30].filter((o) => o < op);
    await t.sirayla(x, kol, ara, 4);
    // Önde bekleyen partinin lotu ana işin daha önceki sayımında aday değildir: kart istenmez.
    await t.sirayla(x, x.id, ara, 5);
    return { x, kol, ana: await t.lotIdsi(x.id), parti: await t.lotIdsi(kol) };
  };
  // Listedeki ilk kart ilk parçayı da sayar.
  const kartli = async (x: X, op: number, sayimlar: readonly (readonly [number, number])[]): Promise<string[]> => {
    const uyarilar: string[] = [];
    await t.olay(x, 'başlatma', () => t.kartlaBasla(x.id, op, sayimlar.find(([adet]) => adet > 0)![1]));
    for (const [adet, kart] of sayimlar) uyarilar.push(await t.olay(x, `kartla ${String(adet)}`, () => t.kartlaSay(x.id, adet, kart)));
    return uyarilar;
  };
  const SON: Record<string, number> = { 'ana ürün': 5, 'kol ürün': 4 };

  for (const [r, op] of haller) {
    test(`${r.ad} rota, OP ${String(op)}'ta katılır, iki kart okutulur: ürün 5 ve 4`, async () => {
      const { x, ana, parti } = await onunde(r, op);
      for (const o of [30, 40].filter((y) => y >= op)) { await kartli(x, o, [[4, ana], [4, parti]]); await t.olay(x, 'bitiş', () => t.bitir(x.id).catch(() => undefined)); }
      assert.deepEqual(await t.tablo(x), SON);
    });
    test(`${r.ad} rota, OP ${String(op)}'ta katılır, tek kartla 9 sayılır: sayım durmaz, uyarı öteki kartı söyler`, async () => {
      const { x, kol, ana } = await onunde(r, op);
      const [uyari] = await kartli(x, op, [[8, ana]]);
      assert.ok(uyari!.includes(`4 parça ${await t.lotNo(kol)} lotundan sayıldı`), uyari);
      const hal = op === 40 ? 'ürün' : 'OP30';
      assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
    });
    test(`${r.ad} rota, OP ${String(op)}'ta katılır: fazla sayılan azaltılır, yeniden sayılır, yine 5 ve 4`, async () => {
      const { x, ana, parti } = await onunde(r, op);
      await kartli(x, op, [[4, parti], [-3, parti], [3, parti], [4, ana]]);
      const hal = op === 40 ? 'ürün' : 'OP30';
      assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
    });
  }
  test('iki parti aynı operasyonda katılır: üç kart, üç ürün lotu', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const k1 = await t.kolAyir(x, x.id, 2, 4, 40, 'k1'), k2 = await t.kolAyir(x, x.id, 2, 2, 40, 'k2');
    for (const [e, n] of [[k1, 4], [k2, 2], [x.id, 3]] as const) await t.sirayla(x, e, [20, 30], n);
    await kartli(x, 40, [[2, await t.lotIdsi(x.id)], [4, await t.lotIdsi(k1)], [2, await t.lotIdsi(k2)]]);
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 3, 'k1 ürün': 4, 'k2 ürün': 2 });
  });
  test('kartsız sayım birden çok lot varken kart ister', async () => {
    const { x } = await onunde(DUZ, 40);
    await t.basla(x.id, 40).catch(() => undefined);
    await assert.rejects(t.sayimYaz(x.id, 3), /malzeme kartını okutarak yapın/);
  });
  test('parti adedi değişmeden ana işe geri katılır: parçası ana lota döner, yeniden 6 ve 3 dağıtılır', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, 40);
    await t.olay(x, 'geri katma', () => t.geriKat(x.id, kol));
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 9 });
    const [p1, p2] = await t.dagit(x, x.id, [6, 3]) as [number, number];
    await t.sirayla(x, p1, [20, 30, 40], 6);
    await t.sirayla(x, p2, [20, 30, 40], 3);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 6, 'p2 ürün': 3 });
  });
  for (const karar of ['kabul', 'sartli_kabul', 'rework', 'hurda'] as const) test(`katıldıktan sonra partinin kartıyla ayrılan hatalı parça, ${karar}: parça partinin lotunda kalır`, async () => {
    const { x, kol, ana, parti } = await onunde(DUZ, 40);
    await kartli(x, 40, [[4, ana], [3, parti]]);
    const h = await t.olay(x, 'hatalı', () => t.hataliKartla(x.id, 1, parti));
    const kalan = karar === 'hurda' ? 8 : 9;
    await t.olay(x, 'karar', () => t.karar(h, karar), kalan);
    if (karar === 'rework') await t.olay(x, 'rework', () => t.kalaniSay(h.kol, 1));
    assert.equal((await t.tablo(x))['ana ürün'], 5);
    const partinin = Object.entries(await t.tablo(x)).filter(([k]) => !k.startsWith('ana')).reduce((n, [, a]) => n + a, 0);
    assert.equal(partinin, kalan - 5);
    assert.ok(kol > 0);
  });
  test('katılma operasyonunda partinin kartıyla ayrılan parça şartlı kabul edilir, işin bir operasyonu daha var: parça partinin lotunda kalır, iş biter', async () => {
    const { x, ana, parti } = await onunde(DUZ, 30);
    await kartli(x, 30, [[4, ana], [3, parti]]);
    const h = await t.olay(x, 'hatalı', () => t.hataliKartla(x.id, 1, parti));
    await t.olay(x, 'karar', () => t.karar(h, 'sartli_kabul'));
    assert.deepEqual(await t.tablo(x), { 'ana OP30': 5, 'kol OP30': 3, 'kol OP30 sartli': 1 });
    await t.olay(x, 'bitiş', () => t.bitir(x.id).catch(() => undefined));
    await kartli(x, 40, [[4, ana], [4, parti]]);
    const son = await t.tablo(x);
    assert.deepEqual([son['ana ürün'], Object.entries(son).filter(([k]) => k.startsWith('kol ürün')).reduce((n, [, a]) => n + a, 0)], [5, 4], JSON.stringify(son));
  });
  // Parti son operasyonunu bitirmeden katılmış sayılmaz; akışlı bağda ana iş bu arada yalnız kendi parçasını sayar.
  test('akışlı bağda partinin yarısı gelmişken: ana iş kendi 5 parçasını sayar, partinin kartı katılınca geçer', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, 40);
    await t.say(x, kol, 20, 4);
    await t.sirayla(x, x.id, [20, 30], 5);
    const ana = await t.lotIdsi(x.id), parti = await t.lotIdsi(kol);
    await t.s().sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 40", [x.id]);
    await t.kartlaBasla(kol, 30, parti);
    await t.kartlaSay(kol, 1, parti);
    await t.olay(x, 'başlatma', () => t.kartlaBasla(x.id, 40, ana));
    await assert.rejects(t.kartlaSay(x.id, 1, parti), /başka bir emrin/);
    await t.olay(x, 'ana', () => t.kartlaSay(x.id, 4, ana));
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 5, 'kol OP20': 2, 'kol OP30': 2 });
    await t.olay(x, 'parti biter', async () => { await t.kartlaSay(kol, 2, parti); await t.bitir(kol); });
    await t.olay(x, 'parti kartı', () => t.kartlaSay(x.id, 4, parti));
    assert.deepEqual(await t.tablo(x), SON);
  });
});
