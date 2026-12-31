import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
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

// 5783: montajdan önceki son alt parçanın son işinden sonra gelen iş montajdır, numarası (10) o işinkinden (2020) küçüktür.
for (const lotlu of [true, false]) describe(`son alt parçanın son işi, lot akışı ${lotlu ? 'açık' : 'kapalı'} (5783)`, { timeout: 280_000 }, () => {
  const t = katmanliOrtam(`stok_katman_s_${lotlu ? 'a' : 'k'}`, lotlu);
  const adimlar = async (e: number) => (await t.o().sahip.sorgu<{ a: string }>("SELECT concat_ws('/', op_no, durum, dugum) AS a FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira", [e])).map((x) => x.a);
  for (const k of ['kabul', 'hurda', 'rework'] as const) test(`bütün parça hatalı ayrılır: ${k}`, async () => {
    const x = await t.katmanKur();
    if (lotlu) await t.ver(x, x.id, 9); else { await t.koy(x, x.id, x.ham[0], 9); await t.koy(x, x.id, x.ham[1], 18); }
    await t.say(x.id, 9, 0, 1010); await t.say(x.id, 9, 0, 1020); await t.say(x.id, 18, 0, 2010);
    const once = await adimlar(x.id);
    await t.makineVer(x.id);
    const is = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 2020', [x.id]))!.id;
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id, undefined, undefined, is));
    const h = await t.hatali(x.id, 18);
    assert.equal(h.kolAcildi, false);
    assert.deepEqual(await adimlar(x.id), [...once.slice(0, 3), '2020/tamam/0.2', '2025/bekliyor/0.2', '2026/bekliyor/0.2', '2027/bekliyor/0.2', ...once.slice(4)]);
    await assert.rejects(t.tx((db) => emirBaslat(db, t.kim('operator'), x.id)), 'karar verilmeden sıradaki iş başlamaz');
    await t.karar(h, k);
    if (k === 'hurda') {
      assert.deepEqual(await t.hal(x), { urun: [], alt1: [`${String(x.id)}/serbest:9`], alt2: [], ham1: [], ham2: [] });
      await assert.rejects(t.say(x.id, 9, 0, 10), /Emir durdu/);
    } else {
      if (k === 'rework') for (const op of [2026, 2027]) await t.say(x.id, 18, 0, op);
      await t.say(x.id, 9, 0, 10); await t.say(x.id, 9, 0, 20);
      assert.deepEqual(await t.hal(x), { urun: [`${String(x.id)}/serbest:9`], alt1: [], alt2: [], ham1: [], ham2: [] });
    }
    assert.deepEqual([await t.eksi(x), t.uyarilar.splice(0)], [0, []]);
  });
  test('eski kontrol kurallı emirde fasonsa giriş kalite kontrolü arkasına konur', async () => {
    const firma = (await t.o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason', 'tedarikci', $1, true) RETURNING id", [t.yonetici()]))!.id;
    testAcilisKontrolModeli('eski');
    const x = await t.katmanKur(9, false, 'yarimamul', firma).finally(() => { testAcilisKontrolModeli('karantina'); });
    assert.deepEqual((await adimlar(x.id)).slice(3, 6), ['2020/bekliyor/0.2', '2025/bekliyor/0.2', '10/bekliyor/0']);
  });
});
