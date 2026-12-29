import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';

describe('5500: bölünen işin lotu da bölünür', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_lot');
  const OPLAR = [10, 20, 30, 40] as const;
  const sonrasi = (op: number): readonly number[] => OPLAR.filter((o) => o > op);
  const haller = [[DUZ, 'ret'], [ONCULLU, 'terminal']] as const;

  for (const [r, kanal] of haller) for (const sayilan of [0, 10, 20] as const) {
    const an = sayilan === 0 ? 'malzemesi verilmiş' : `OP ${String(sayilan)} sayılmış`;
    test(`${r.ad} rota, ${an}, partilere dağıtılır: her parti kendi lotunu alır, ürün 5 ve 4`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
      const hal = sayilan === 0 ? 'ham' : `OP${String(sayilan)}`;
      assert.deepEqual(await t.tablo(x), { [`p1 ${hal}`]: 5, [`p2 ${hal}`]: 4 });
      assert.deepEqual((await t.satirlar(x)).map((y) => y.lot), ['A', 'B']);
      for (const op of sonrasi(sayilan)) { await t.say(x, p1, op, 5); await t.say(x, p2, op, 4); }
      assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
    });
    test(`${r.ad} rota, ${an}, parti yeniden dağıtılır: parça üç partinin lotunda`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
      const [q1, q2] = await t.dagit(x, p1, [3, 2], 'q') as [number, number];
      for (const [e, n] of [[q2, 2], [p2, 4], [q1, 3]] as const) await t.sirayla(x, e, sonrasi(sayilan), n);
      assert.deepEqual(await t.tablo(x), { 'q1 ürün': 3, 'q2 ürün': 2, 'p2 ürün': 4 });
    });
    test(`${r.ad} rota, ${an}, kol ayrılır ve son operasyonda katılır: kolun parçası kendi lotunda`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const kol = await t.kolAyir(x, x.id, sayilan / 10 + 1, 4, 40);
      const hal = sayilan === 0 ? 'ham' : `OP${String(sayilan)}`;
      assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
      await t.sirayla(x, kol, sonrasi(sayilan).filter((o) => o < 40), 4);
      await t.sirayla(x, x.id, sonrasi(sayilan).filter((o) => o < 40), 5);
      assert.deepEqual(await t.tablo(x), { 'ana OP30': 5, 'kol OP30': 4 });
    });
    test(`${r.ad} rota, ${an}, ayrılan kol iptal edilir: parçası ana işin lotuna döner`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const kol = await t.kolAyir(x, x.id, sayilan / 10 + 1, 4, 40);
      await t.olay(x, 'iptal', () => t.iptal(kol));
      assert.deepEqual(await t.tablo(x), { [`ana ${sayilan === 0 ? 'ham' : `OP${String(sayilan)}`}`]: 9 });
      await t.sirayla(x, x.id, sonrasi(sayilan), 9);
      assert.deepEqual(await t.tablo(x), { 'ana ürün': 9 });
    });
  }
  test('düz rota, kol ayrı ilerler: iki iş kendi lotuyla biter', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, null);
    await t.sirayla(x, kol, [20, 30, 40], 4);
    await t.sirayla(x, x.id, [20, 30, 40], 5);
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 5, 'kol ürün': 4 });
  });

  for (const [r, kanal] of haller) {
    test(`${r.ad} rota: parça bölmeden sonra üretilirse kolun payı ana iş operasyonu bitirince ayrılır`, async () => {
      const x = await t.isAc(r, kanal);
      const kol = await t.kolAyir(x, x.id, 2, 4, 40);
      assert.deepEqual(await t.tablo(x), { 'ana ham': 9 });
      await t.olay(x, 'ana 7 sayar', async () => { await t.basla(x.id, 10); await t.sayimYaz(x.id, 6); });
      assert.deepEqual(await t.tablo(x), { 'ana ham': 2, 'ana OP10': 7 });
      await t.olay(x, 'ana bitirir', async () => { await t.sayimYaz(x.id, 2); await t.bitir(x.id); });
      assert.deepEqual(await t.tablo(x), { 'ana OP10': 5, 'kol OP10': 4 });
      await t.sirayla(x, kol, [20, 30], 4);
      await t.sirayla(x, x.id, [20, 30], 5);
      assert.deepEqual(await t.tablo(x), { 'ana OP30': 5, 'kol OP30': 4 });
    });
    test(`${r.ad} rota, malzeme yoldayken dağıtılır: pay teslim alınınca ayrılır`, async () => {
      const x = await t.isAc(r, kanal);
      const g = await t.gonder(x, 9, [x.id]);
      const p = await t.dagit(x, x.id, [5, 4]) as [number, number];
      assert.deepEqual(await t.tablo(x), { 'ana ham': 9 });
      await g.tasi([x.id, ...p]);
      await t.olay(x, 'teslim alma', () => g.al());
      assert.deepEqual(await t.tablo(x), { 'p1 ham': 5, 'p2 ham': 4 });
      await t.sirayla(x, p[0], OPLAR, 5);
      await t.sirayla(x, p[1], OPLAR, 4);
      assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
    });
    test(`${r.ad} rota, OP 10 sayılmış, parça iki teslimle yoldayken dağıtılır: her teslim geldikçe payını ayırır`, async () => {
      const x = await t.isAc(r, kanal);
      await t.say(x, x.id, 10, 9);
      const g = await t.gonder(x, 6, [x.id]), g2 = await t.gonder(x, 3, [x.id]);
      const p = await t.dagit(x, x.id, [5, 4]) as [number, number];
      await g.tasi([x.id, ...p]);
      await t.olay(x, 'ilk teslim', () => g.al());
      const ara = await t.tablo(x);
      assert.equal((ara['p1 OP10'] ?? 0) + (ara['p2 OP10'] ?? 0), 6, JSON.stringify(ara));
      await t.olay(x, 'ikinci teslim', () => g2.al());
      assert.deepEqual(await t.tablo(x), { 'p1 OP10': 5, 'p2 OP10': 4 });
    });
  }
  test('bölünen lot yerinden kıpırdamadı: konuma geliş anı ana lotunkidir', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await t.say(x, x.id, 10, 9);
    const gelisler = async (): Promise<string[]> => (await t.s().sorgu<{ g: string }>('SELECT konuma_gelis::text AS g FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.ham])).map((y) => y.g);
    const [once] = await gelisler();
    await t.dagit(x, x.id, [5, 4]);
    assert.deepEqual(await gelisler(), [once, once]);
  });
  test('bölmeden sonra ana işin sayımı azaltılmaz: ret, parçanın partilere ayrıldığını söyler', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    await t.dagit(x, x.id, [5, 4]);
    await assert.rejects(t.duzelt(x, 10, -2), /9 parça partilere ayrıldı; bu lotta düşülebilecek 0 parça var/);
    await t.denetle(x);
  });
  test('elde kalan ana iş kartı: sayım partinin lotuna yazılır, uyarı partinin kartını söyler; başka işin kartı reddedilir', async () => {
    const x = await t.isAc(DUZ, 'terminal'), y = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kart = await t.lotIdsi(x.id), anaNo = await t.lotNo(x.id);
    const [p1] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    await t.basla(p1, 20);
    await assert.rejects(t.kartlaSay(p1, 1, await t.lotIdsi(y.id)), /başka bir emrin/);
    const uyari = await t.kartlaSay(p1, 4, kart);
    assert.ok(uyari.includes(`${anaNo} kartı ana işin`) && uyari.includes(await t.lotNo(p1)), uyari);
    await t.denetle(x);
    assert.equal((await t.tablo(x))['p1 OP20'], 5);
  });
  // Yoldaki teslim partinin lotuyla yazılmıştır: iptalde lot kapanmaz, parça alınınca ana lota döner.
  for (const r of [DUZ, ONCULLU]) for (const nasil of ['iptal edilir', 'geri katılır'] as const) test(`${r.ad} rota, kolun parçası yoldayken kol ${nasil}: teslim alınır, parça ana işin lotuna döner`, async () => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, 40);
    const g = await t.gonder(x, 4, [kol], { lotunIsi: kol });
    await t.olay(x, nasil, () => (nasil === 'iptal edilir' ? t.iptal(kol) : t.geriKat(x.id, kol)));
    await t.olay(x, 'alma', () => g.al());
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 9 });
  });
});
