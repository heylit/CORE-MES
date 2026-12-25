import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5072: adet başına miktarı üç haneye sığmayan malzemede (1,6666 kg; 5 kg / 3 parça) bölünen her iş kendi toplamını yukarı yuvarlar. Stok işin
// ihtiyacı kadarsa son sayım 0,001 kg eksik diye durmaz, eksi yazılmaz, uyarı çıkmaz.
const ADET = 9;
const DAL: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5', carpan: 3 }, { op: 20, dal: 'A', oncul: [10], carpan: 3 },
  { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] },
];
describe('5072 bölünmüş işte yuvarlama eksiği (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_yuvarlama_eksigi');
  const { kanalSec, kur, dagit, kalaniSay, karar, hataliylaBitir, say, sayimYaz, basla, bitir, denkMi, verildi, stok, toplam } = t;
  before(() => { kanalSec('ret'); });

  for (const kanal of ['ret', 'terminal'] as const) for (const bol of [[2, 2, 5], [1, 1, 1, 6], [4, 5]]) test(`${bol.join(' + ')} partiye dağıtılır (${kanal})`, async () => {
    kanalSec(kanal);
    try {
      const x = await kur({ birAdet: '1.6666', stok: '15' });
      const p = await dagit(x.id, bol);
      for (const [i, e] of p.entries()) await kalaniSay(e, bol[i]!);
      await denkMi(x);
    } finally { kanalSec('ret'); }
  });
  for (const k of ['kabul', 'rework'] as const) for (const n of [1, 2, 4]) test(`${String(n)} hatalı parça kola ayrılır, ${k}`, async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    const [h] = await hataliylaBitir(x.id, ADET - n, n) as [Ayrilan];
    await karar(h, k);
    if (k === 'rework') await kalaniSay(h.kol, n);
    await kalaniSay(x.id, ADET);
    await denkMi(x);
  });
  for (const k of ['kabul', 'rework'] as const) for (const n of [1, 10]) test(`dallı işte 27 parçanın ${String(n)} tanesi, ${k}`, async () => {
    const x = await kur({ adimlar: DAL });
    const [h] = await hataliylaBitir(x.id, 27 - n, n) as [Ayrilan];
    await karar(h, k);
    if (k === 'rework') await kalaniSay(h.kol, n);
    await say(x.id, 27, 0, 20); await say(x.id, ADET, 0, 40); await say(x.id, ADET, 0, 60);
    await denkMi(x); await denkMi(x, 0, x.ikinci);
  });
  test('iki ayrı kolda kabul: 5 sağlam, 2 ve 2 hatalı', async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    const kollar = await hataliylaBitir(x.id, 5, 2, 2);
    for (const h of kollar) await karar(h, 'kabul');
    await kalaniSay(x.id, ADET);
    await denkMi(x);
  });
  // Elle verilenin karşıladığı kısım gerçek eksik sanılmaz.
  for (const elle of ['5', '15']) for (const bol of [[2, 2, 5], Array.from({ length: ADET }, () => 1)]) test(`hammaddenin ${elle} kg'ı elle verilmiş, ${bol.join(' + ')} parti`, async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    await verildi(x, elle);
    const p = await dagit(x.id, bol);
    for (const op of [10, 20, 30]) for (const [i, e] of p.entries()) await say(e, bol[i]!, 0, op);
    await denkMi(x);
  });
  for (const kanal of ['ret', 'terminal'] as const) test(`5095 ilk adım bölünmeden sayılır, son partinin bir parçası ikinci adımda hurda (${kanal})`, async () => {
    kanalSec(kanal);
    try {
      const x = await kur({ birAdet: '1.6666', stok: '15' });
      await say(x.id, ADET);
      const p = await dagit(x.id, [2, 2, 5]);
      for (const [i, e] of p.entries()) await say(e, [2, 2, 4][i]!, i === 2 ? 1 : 0, 20);
      for (const [i, e] of p.entries()) await say(e, [2, 2, 4][i]!, 0, 30);
      await denkMi(x);
    } finally { kanalSec('ret'); }
  });
  for (const bol of [[2, 2, 5], [4, 5], [1, 1, 1, 6]]) test(`5095 ${bol.join(' + ')} parti, sonuncunun iki parçası ikinci adımda hurda`, async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    const p = await dagit(x.id, bol);
    const kalan = bol.map((n, i) => (i === bol.length - 1 ? n - 2 : n));
    for (const [i, e] of p.entries()) await say(e, bol[i]!, 0, 10);
    for (const [i, e] of p.entries()) await say(e, kalan[i]!, bol[i]! - kalan[i]!, 20);
    for (const [i, e] of p.entries()) await say(e, kalan[i]!, 0, 30);
    await denkMi(x);
  });
  test('hammaddenin 5 kg\'ı elle verilmiş, son partinin bir parçası ikinci adımda hurda', async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    await verildi(x, '5');
    const p = await dagit(x.id, [2, 2, 5]);
    for (const [i, e] of p.entries()) await say(e, [2, 2, 5][i]!, 0, 10);
    for (const [i, e] of p.entries()) await say(e, [2, 2, 4][i]!, i === 2 ? 1 : 0, 20);
    for (const [i, e] of p.entries()) await say(e, [2, 2, 4][i]!, 0, 30);
    await denkMi(x);
  });
  test('5 kg elle verilmiş, 0,001 kg gerçek eksik görünür', async () => {
    const x = await kur({ birAdet: '1.6666', stok: '14.999' });
    await verildi(x, '5');
    const p = await dagit(x.id, [2, 2, 5]);
    await assert.rejects(async () => { for (const [i, e] of p.entries()) await say(e, [2, 2, 5][i]!, 0, 10); }, /eksik/);
  });
  test('hurda ayrı yuvarlanır: bölünmemiş işte 7 sağlam 2 hurda, dağıtılmış işte her partide 1 hurda', async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    await say(x.id, 7, 2);
    assert.equal((await stok(x.ham)).null, undefined);
    await kalaniSay(x.id, 7);
    await denkMi(x);
    const y = await kur({ birAdet: '1.6666', stok: '15' });
    for (const [i, e] of (await dagit(y.id, [2, 2, 5])).entries()) { const n = [2, 2, 5][i]! - 1; await say(e, n, 1); await kalaniSay(e, n); }
    await denkMi(y);
  });
  test('hatalı parçanın hurda kararı en son yazılır: yuvarlama kadar eksik eksiye yazılmaz, gerçek eksik yazılır', async () => {
    for (const depo of ['15', '14.999']) {
      const x = await kur({ birAdet: '1.6666', stok: depo });
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, 'hurda');
      // Kalite kararı eksikte durmaz, eksiyi yazar: gerçek eksik (ayrı yuvarlanan 15,001 - 14,999) görünür kalır.
      assert.equal((await stok(x.ham)).null, depo === '15' ? undefined : -0.002);
      if (depo === '15') { await kalaniSay(x.id, 7); await denkMi(x); }
    }
    // 5 + 2 + 2 parça ayrı yuvarlanınca 15,001 kg; üç ayrı parçada 1,667 x 3 + 10,000 = 15,001 kg.
    for (const kollar of [[2, 2], [1, 1, 1]]) {
      const x = await kur({ birAdet: '1.6666', stok: '15' });
      const saglam = ADET - kollar.reduce((a, b) => a + b, 0);
      for (const h of await hataliylaBitir(x.id, saglam, ...kollar)) await karar(h, 'hurda');
      await kalaniSay(x.id, saglam); await denkMi(x);
    }
  });
  test('son partinin sayımı azaltılır ve yeniden sayılır: stok aynı yere döner', async () => {
    const x = await kur({ birAdet: '1.6666', stok: '15' });
    const [a, b, c] = await dagit(x.id, [2, 2, 5]) as [number, number, number];
    await say(a, 2); await say(b, 2);
    await basla(c); await sayimYaz(c, 4);
    const once = await stok(x.ham);
    await sayimYaz(c, -3); await sayimYaz(c, 3);
    assert.deepEqual(await stok(x.ham), once);
    await bitir(c);
    for (const [e, n] of [[a, 2], [b, 2], [c, 5]] as const) await kalaniSay(e, n);
    await denkMi(x);
  });

  test('gerçek eksik 0,001 kg da olsa durdurur; parti sayısı payı büyütmez', async () => {
    const eksik = async (g: { birAdet: string; stok: string }, bol: number[] | null): Promise<void> => {
      const x = await kur(g);
      const p = bol === null ? [x.id] : await dagit(x.id, bol);
      await assert.rejects(async () => { for (const [i, e] of p.entries()) await kalaniSay(e, bol?.[i] ?? ADET); }, /eksik/);
      assert.ok(await toplam(x.ham) >= 0);
    };
    for (const bol of [[2, 2, 5], [1, 1, 1, 6], null]) await eksik({ birAdet: '1.6666', stok: '14.999' }, bol);
    await eksik({ birAdet: '5', stok: '44.999' }, [2, 2, 5]);
  });
});
