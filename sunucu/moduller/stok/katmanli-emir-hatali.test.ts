import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { katmanliOrtam } from './katmanli-emir-ortak.test.ts';

// 5666 (T5): takvime bölünmüş çok katmanlı emrin partisinde alt parça hatalı ayrılır; kararın üç yolu, ara ve son operasyonda. Öteki parti etkilenmez.
for (const lotlu of [true, false]) describe(`çok katmanlı partide hatalı alt parça, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = katmanliOrtam(`stok_katman_h_${lotlu ? 'a' : 'k'}`, lotlu);
  const { katmanKur: kur, takvimeDagit, ver, koy, hal, eksi } = t;
  for (const [op, k] of [[2010, 'kabul'], [2010, 'hurda'], [2020, 'rework'], [2020, 'hurda']] as const) test(`OP ${String(op)} ayrılan 2 parça: ${k}`, async () => {
    const x = await kur();
    const [a, b] = await takvimeDagit(x, [3, 6]);
    if (lotlu) { await ver(x, a, 3); await ver(x, b, 6); } else { await koy(x, a, x.ham[0], 9); await koy(x, a, x.ham[1], 18); }
    await t.say(a, 3, 0, 1010); await t.say(a, 3, 0, 1020);
    if (op === 2020) await t.say(a, 6, 0, 2010);
    await t.basla(a, op); await t.sayimYaz(a, 3);
    const h = await t.hatali(a, 2);
    await t.bitir(a);
    await t.karar(h, k);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    if (op === 2010) await t.say(a, k === 'hurda' ? 4 : 6, 0, 2020);
    const montaj = k === 'hurda' ? 2 : 3;
    await t.say(a, montaj, 0, 10); await t.say(a, montaj, 0, 20);
    for (const [o, q] of [[1010, 6], [1020, 6], [2010, 12], [2020, 12], [10, 6], [20, 6]] as const) await t.say(b, q, 0, o);
    const s = await hal(x);
    // Hurda edilen parça yüzünden montaja girmeyen eş parça (ALT1) işinde kalır; reddedilen hiçbir yerde montaja girmez.
    assert.deepEqual(s, { urun: [`${String(a)}/serbest:${String(montaj)}`, `${String(b)}/serbest:6`], alt1: k === 'hurda' ? [`${String(a)}/serbest:1`] : [], alt2: [], ham1: [], ham2: [] });
    assert.deepEqual([await eksi(x), t.uyarilar.splice(0)], [0, []]);
  });
});
