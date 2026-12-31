import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emirDevam, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { DALLI, DUZ, gecKararOrtami, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5533, 5536: şartlı kabul edilen parça ürüne şartlı, sağlamı serbest girer; sayım azaltılınca kendi kalitesiyle döner. Ölçü: önceki operasyonlarda ve
// üründe duran şartlı toplamı, şartlı kabul edilen adettir. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
export const MALZEMESIZ: Rota = { ad: 'malzemesiz düz', malzemesiz: [], adimlar: [{ op: 10 }, { op: 20 }, { op: 30 }, { op: 40 }] };
export const MALZEMESIZ_ONCULLU: Rota = { ad: 'malzemesiz öncüllü', malzemesiz: [], adimlar: [{ op: 10, oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }, { op: 40, oncul: [30] }] };
const izlenen = (r: Rota): boolean => r === DUZ || r === ONCULLU;
const ayrik = (n: number) => ({ serbest: 9 - n, sartli: n });
const KANALLAR = [['terminal', 1, 10], ['ret', 2, 30]] as const;
const kanalAdi = (r: Rota, kanal: 'ret' | 'terminal', n: number, yer: number): string => `${r.ad} rota, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, OP ${String(yer)}'da ${String(n)} şartlı`;
type Ortam = ReturnType<typeof gecKararOrtami>;
function araclar(t: Ortam) {
  const satirlar = async (x: Is) => await t.durum(x) as { kart: string; hal: string | null; kalite: string; m: number }[];
  const urunu = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await satirlar(x)).filter((s) => s.kart === 'ürün').map((s) => [s.kalite, s.m]));
  // Ara operasyonda parça ham maddenin kiloyla ölçülen hâlidir: adet başına 5.
  const olc = async (x: Is, sartli: number, ne = ''): Promise<void> => {
    const l = await satirlar(x);
    if (x.rota.adimlar.some((a) => a.ham !== undefined)) assert.equal(l.reduce((n, s) => (s.kalite !== 'sartli' ? n : n + (s.kart === 'ürün' ? s.m : s.m / 5)), 0), sartli, `${ne} ${JSON.stringify(l)}`);
    assert.deepEqual(l.filter((s) => s.m < 0), [], ne);
  };
  const adimi = async (x: Is, op: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!.id;
  const geriAc = async (x: Is, op: number): Promise<void> => {
    const ie = await adimi(x, op), c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/is-emirleri/${String(ie)}/bitisi-geri-al`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.yolla((db) => emirDevam(db, t.kim('operator'), x.id, undefined, undefined, ie));
  };
  const sifirla = async (x: Is, op: number): Promise<void> => {
    for (const k of await t.o().sahip.sorgu<{ id: number }>("SELECT id FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' AND adet > 0 ORDER BY id", [await adimi(x, op)])) {
      const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/elle-duzeltme`, { sayimId: k.id, adet: 0, hurdaNedeniId: null, neden: 'ORN düzeltme' });
      if (c.durum !== 200) assert.match(JSON.stringify(c.govde), /düzeltil/i);
    }
  };
  // n parça verilen operasyonda ayrılıp şartlı kabul edilir; iş son operasyondan önceye kadar ilerler.
  const sartliGelsin = async (x: Is, n: number, yer: number): Promise<void> => {
    for (const op of [10, 20, 30].filter((o) => o < yer)) await t.say(x.id, op, 9);
    const [h] = await t.hataliylaBitir(x.id, 9 - n, n);
    await t.karar(h!, 'sartli_kabul');
    for (const op of [20, 30].filter((o) => o > yer)) await t.say(x.id, op, 9);
  };
  return { satirlar, urunu, olc, geriAc, sifirla, sartliGelsin };
}
export function sartliUrunDenemeleri(sema: string, lotlu: boolean, izli: boolean, rota: 'düz' | 'öncüllü'): void {
  const t = gecKararOrtami(sema, lotlu), isAc = (r: Rota, kanal: 'ret' | 'terminal') => (izli ? t.isAc(r, kanal) : t.malzemesizAc(r)), { urunu, olc, geriAc, sifirla, sartliGelsin } = araclar(t);
  // Rotalar ayrı dosyalarda koşar; böylece her dosya süre sınırının içinde kalır.
  const rotalar = rota === 'düz' ? [izli ? DUZ : MALZEMESIZ] : [izli ? ONCULLU : MALZEMESIZ_ONCULLU];
  for (const r of rotalar) for (const [kanal, n, yer] of KANALLAR) {
    const ad = kanalAdi(r, kanal, n, yer);
    for (const [duzen, sayimlar] of [['tek sayım', [8]], ['tek tek', [1, 1, 1, 1, 1, 1, 1, 1]], ['5 + 4', [4, 4]]] as const) test(`${ad}, son operasyonda ${duzen}: ürünün yalnız o kadarı şartlı`, async () => {
      const x = await isAc(r, kanal);
      await sartliGelsin(x, n, yer);
      await t.basla(x.id, 40);
      for (const s of sayimlar) { await t.sayimYaz(x.id, s); await olc(x, n); }
      await t.bitir(x.id);
      await t.bitti(x, ayrik(n));
    });
    test(`${ad}: son operasyonun sayımı azaltılır, sıfırlanır, yeniden sayılır`, async () => {
      const x = await isAc(r, kanal);
      await sartliGelsin(x, n, yer);
      await t.say(x.id, 40, 9);
      await t.duzelt(x, 40, -1);
      await olc(x, n, '1 azaldı');
      assert.deepEqual(await urunu(x), { serbest: 8 - n, sartli: n });
      await geriAc(x, 40);
      await t.sayimYaz(x.id, 1);
      await olc(x, n, '1 arttı');
      assert.deepEqual(await urunu(x), ayrik(n));
      await t.sayimYaz(x.id, -4);
      await olc(x, n, '4 azaldı');
      await t.sayimYaz(x.id, 4);
      await olc(x, n, '4 arttı');
      await t.sayimYaz(x.id, -9);
      assert.deepEqual(await urunu(x), {});
      await olc(x, izlenen(r) ? n : 0, 'hepsi');
      await t.sayimYaz(x.id, 5);
      await olc(x, n, '5 sayıldı');
      await t.sayimYaz(x.id, 4);
      await t.bitir(x.id);
      await t.bitti(x, ayrik(n));
    });
    test(`${ad}: sayımlar Düzelt ile tek tek sıfırlanır ve yeniden sayılır`, async () => {
      const x = await isAc(r, kanal);
      await sartliGelsin(x, n, yer);
      await t.say(x.id, 40, 9);
      await sifirla(x, 40);
      await geriAc(x, 40);
      assert.deepEqual(await urunu(x), {});
      await t.sayimYaz(x.id, 9);
      await t.bitir(x.id);
      await t.bitti(x, ayrik(n));
    });
    for (const [k, beklenen] of [['kabul', ayrik(n)], ['sartli_kabul', { serbest: 6, sartli: 3 }], ['hurda', { serbest: 6 }], ['rework', ayrik(n)]] as const) test(`${ad}, son operasyonda 3 hatalı, ${k}`, async () => {
      const x = await isAc(r, kanal);
      await sartliGelsin(x, n, yer);
      const [h] = await t.hataliylaBitir(x.id, 6, 3);
      await t.karar(h!, k);
      if (k === 'rework') await t.kalaniSay(h!.kol, 3);
      const u = await urunu(x);
      // Hatalı ayrılanın içinde şartlının olup olmadığını izlenen rotada stok söyler; izlenmeyende sağlam
      // önce sayılır, karar bekleyen üçü şartlıyı karşılar.
      if (izlenen(r) && k === 'sartli_kabul') assert.ok(u['sartli']! >= 3 && u['sartli']! <= 3 + n && u['serbest']! + u['sartli']! === 9, JSON.stringify(u));
      else if (izlenen(r) && k === 'hurda') assert.ok((u['sartli'] ?? 0) <= n && u['serbest']! + (u['sartli'] ?? 0) === 6, JSON.stringify(u));
      else assert.deepEqual(u, beklenen);
      if (k === 'rework' || k === 'kabul') await olc(x, n);
    });
  }
  for (const r of rotalar) {
    test(`${r.ad} rota: şartlı kabul iki operasyonda verilir, iş bitince verilen karar da ürüne şartlı girer`, async () => {
      const x = await isAc(r, 'terminal');
      const [a] = await t.hataliylaBitir(x.id, 8, 1);
      await t.karar(a!, 'sartli_kabul');
      const [b] = await t.hataliylaBitir(x.id, 8, 1);
      await t.kalaniSay(x.id, 8);
      const once = (await urunu(x))['sartli'] ?? 0;
      await t.karar(b!, 'sartli_kabul');
      await t.kalaniSay(b!.kol, 1);
      const u = await urunu(x);
      assert.equal(u['serbest']! + u['sartli']!, 9);
      assert.ok(u['sartli']! >= 1 && u['sartli']! <= 2 && u['sartli']! >= once, JSON.stringify(u));
      if (!izlenen(r)) assert.equal(u['sartli'], 2);
    });
    test(`${r.ad} rota: şartlı parçanın partisi "Ayrı ilerler" ile kendisi biter`, async () => {
      const x = await isAc(r, 'terminal');
      const [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.kalaniSay(x.id, 7);
      await t.karar(a!, 'sartli_kabul');
      await t.kalaniSay(a!.kol, 2);
      await t.bitti(x, { serbest: 7, sartli: 2 });
    });
    test(`${r.ad} rota: partilere dağıtılmış işte bir partinin şartlısı ötekine geçmez`, async () => {
      const x = await isAc(r, 'terminal');
      const [a, b] = await t.dagit(x.id, [5, 4]) as [number, number];
      const [h] = await t.hataliylaBitir(a, 3, 2);
      await t.karar(h!, 'sartli_kabul');
      await t.kalaniSay(b, 4);
      assert.deepEqual(await urunu(x), { serbest: 4 });
      await t.kalaniSay(a, 5);
      // Lot akışı açıkken partinin malzemesi ana işin lotunda kalır (5500); burada yalnız ürünün kalitesi ölçülür.
      if (lotlu && izli) { t.uyarilar.splice(0); assert.deepEqual(await urunu(x), { serbest: 7, sartli: 2 }); }
      else await t.bitti(x, { serbest: 7, sartli: 2 });
    });
  }
  if (izli && rota === 'düz') for (const [ad, dallar, sartli] of [['tek dalda', [10], 1], ['iki dalda', [10, 25], 2]] as const) test(`dallı rota, ${ad} 1 şartlı: ${String(sartli)} ürün şartlı`, async () => {
    const x = await isAc(DALLI, 'terminal');
    for (const op of [10, 25] as const) {
      if (!dallar.some((d) => d === op)) { await t.say(x.id, op, 9); continue; }
      await t.basla(x.id, op);
      await t.sayimYaz(x.id, 7);
      const h = await t.hatali(x.id, 1);
      await t.bitir(x.id);
      await t.karar(h, 'sartli_kabul');
    }
    await t.say(x.id, 20, 9);
    await t.say(x.id, 30, 9);
    assert.deepEqual(await urunu(x), { serbest: 9 - sartli, sartli });
  });
}
// 5733: şartlı ile sağlam parça birlikte hatalı ayrılır. Yalnız lot akışı açıkken ve malzemesi izlenen rotada ölçülür; ayrı dosyalarda koşar, süre sınırı aşılmasın.
export function karisikAyrilanDenemeleri(sema: string, rota: 'düz' | 'öncüllü'): void {
  const t = gecKararOrtami(sema, true), isAc = (r: Rota, kanal: 'ret' | 'terminal') => t.isAc(r, kanal), { satirlar, urunu, sartliGelsin } = araclar(t), r = rota === 'düz' ? DUZ : ONCULLU;
  for (const [kanal, n, yer] of KANALLAR) {
    const ad = kanalAdi(r, kanal, n, yer);
    // 5733: ayrılan üç parça şartlı ile sağlamın karışımıdır; pay ikisinden de alınır, her biri kendi kalitesiyle döner.
    const karisikAyrilan = async (): Promise<{ x: Is; kayit: number }> => {
      const x = await isAc(r, kanal);
      await sartliGelsin(x, n, yer);
      const [h] = await t.hataliylaBitir(x.id, 6, 3);
      return { x, kayit: h!.kayit };
    };
    const kararVer = (kayit: number, karar: 'kabul' | 'red', kismi: { adet?: number; beklenenAdet?: number } = {}) =>
      t.yolla((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar, not: 'ORN not', ncrKimlik: null, ...kismi }));
    const onceki = async (x: Is): Promise<unknown> => (await satirlar(x)).filter((s) => s.kart !== 'ürün').map((s) => [s.kalite, s.m]);
    test(`${ad}, son operasyonda 3 hatalı, reddedilir: üçü de kırmızıdır`, async () => {
      const { x, kayit } = await karisikAyrilan();
      assert.deepEqual(await onceki(x), [['karar_bekliyor', 15]]);
      await kararVer(kayit, 'red');
      assert.deepEqual([await urunu(x), await onceki(x)], [{ serbest: 6 }, [['red', 15]]]);
    });
    for (const ilk of ['kabul', 'red'] as const) test(`${ad}, son operasyonda 3 hatalı, önce birine ${ilk}, kalana öteki karar: şart yitmez`, async () => {
      const { x, kayit } = await karisikAyrilan();
      await kararVer(kayit, ilk, { adet: 1, beklenenAdet: 3 });
      await kararVer(kayit, ilk === 'kabul' ? 'red' : 'kabul', { beklenenAdet: 2 });
      const kabul = ilk === 'kabul' ? 1 : 2, sartli = Math.min(n, kabul), serbest = 6 + kabul - sartli;
      assert.deepEqual([await urunu(x), await onceki(x)], [{ serbest, sartli }, [['red', (3 - kabul) * 5]]]);
    });
  }
  // 5733: 9 parçanın 2'si şartlıdır; karar parça parça verilir, iki kayıt ayrı karara bağlanır ya da kayıt geri alınır.
  type Kararlar = readonly (readonly [kayit: number, karar: 'kabul' | 'sartli_kabul' | 'red' | 'hurda' | 'rework', kismi?: { adet?: number; beklenenAdet: number }])[];
  const KARISIK: readonly (readonly [ad: string, saglam: number, ayrilan: readonly number[], kararlar: Kararlar, urun: Record<string, number>, kalan: Record<string, number>])[] = [
    ['ikisi şartlı, ikisi kabul', 5, [4], [[0, 'sartli_kabul', { adet: 2, beklenenAdet: 4 }], [0, 'kabul', { beklenenAdet: 2 }]], { serbest: 7, sartli: 2 }, {}],
    ['biri hurda, üçü kabul', 5, [4], [[0, 'hurda', { adet: 1, beklenenAdet: 4 }], [0, 'kabul', { beklenenAdet: 3 }]], { serbest: 7, sartli: 1 }, {}],
    ['biri yeniden işlenir, üçü reddedilir', 5, [4], [[0, 'rework', { adet: 1, beklenenAdet: 4 }], [0, 'red', { beklenenAdet: 3 }]], { serbest: 5 }, { sartli: 5, red: 15 }],
    ['iki kayıt: ilki ret, karışığı kabul', 3, [3, 3], [[0, 'red'], [1, 'kabul']], { serbest: 4, sartli: 2 }, { red: 15 }],
    ['iki kayıt: karışığı ret, ilki kabul', 3, [3, 3], [[1, 'red'], [0, 'kabul']], { serbest: 6 }, { red: 15 }],
  ];
  const ikiSartli = async (r: Rota): Promise<Is> => {
    const x = await isAc(r, 'terminal');
    await sartliGelsin(x, 2, 20);
    return x;
  };
  const duran = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await satirlar(x)).filter((s) => s.kart !== 'ürün').map((s) => [s.kalite, s.m]));
  for (const [ad, saglam, ayrilan, kararlar, urun, kalan] of KARISIK) test(`${r.ad} rota, 2 şartlı, karışık ayrılan: ${ad}`, async () => {
    const x = await ikiSartli(r), kayitlar = await t.hataliylaBitir(x.id, saglam, ...ayrilan);
    for (const [i, karar, kismi] of kararlar) await t.yolla((db) => hataliKarariVer(db, t.kim('yonetici'), kayitlar[i]!.kayit, { karar, not: 'ORN not', ncrKimlik: null, ...kismi }));
    assert.deepEqual([await urunu(x), await duran(x)], [urun, kalan]);
  });
  test(`${r.ad} rota, 2 şartlı, karışık ayrılan kayıt geri alınır: her parça kendi kalitesiyle döner`, async () => {
    const x = await ikiSartli(r);
    await t.basla(x.id, 40);
    await t.sayimYaz(x.id, 4);
    const h = await t.hatali(x.id, 4);
    assert.deepEqual(await duran(x), { karar_bekliyor: 20 });
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali-kayitlari/${String(h.kayit)}/iptal`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await duran(x), { serbest: 10, sartli: 10 });
  });
  for (const k of ['red', 'kabul', 'sartli_kabul'] as const) {
    const tam = { red: { serbest: 6 }, kabul: { serbest: 8, sartli: 1 }, sartli_kabul: { serbest: 6, sartli: 3 } }[k];
    const kirmizi = async (x: Is): Promise<number> => (await satirlar(x)).reduce((n, s) => n + (s.kalite === 'red' ? s.m : 0), 0);
    const kararVer = (kayit: number) => t.yolla((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
    test(`${r.ad} rota: ara operasyonda şartlı ile sağlam birlikte ayrılır, ${k}`, async () => {
      const x = await isAc(r, 'terminal');
      const [a] = await t.hataliylaBitir(x.id, 8, 1);
      await t.karar(a!, 'sartli_kabul');
      const [h] = await t.hataliylaBitir(x.id, 6, 3);
      await kararVer(h!.kayit);
      assert.equal(await kirmizi(x), k === 'red' ? 15 : 0);
      await t.kalaniSay(x.id, k === 'red' ? 6 : 9);
      assert.deepEqual([await urunu(x), await kirmizi(x)], [tam, k === 'red' ? 15 : 0]);
    });
    test(`${r.ad} rota: dağıtılmış işin partisinde şartlı ile sağlam birlikte ayrılır, ${k}`, async () => {
      const x = await isAc(r, 'terminal');
      const [a] = await t.hataliylaBitir(x.id, 5, 4);
      await t.karar(a!, 'sartli_kabul');
      const [p, q] = await t.dagit(x.id, [8, 1]) as [number, number];
      const [h] = await t.hataliylaBitir(p, 1, 7);
      await kararVer(h!.kayit);
      await t.kalaniSay(q, 1);
      await t.kalaniSay(p, k === 'red' ? 1 : 8);
      assert.deepEqual([await urunu(x), await kirmizi(x)], [{ red: { serbest: 1, sartli: 1 }, kabul: { serbest: 5, sartli: 4 }, sartli_kabul: { serbest: 1, sartli: 8 } }[k], k === 'red' ? 35 : 0]);
    });
  }
}
