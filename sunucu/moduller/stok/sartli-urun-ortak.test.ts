import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emirDevam } from '../uretim-emirleri/disari.ts';
import { DALLI, DUZ, gecKararOrtami, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5533, 5536: şartlı kabul edilen parça ürüne şartlı, sağlamı serbest girer; sayım azaltılınca kendi kalitesiyle döner. Ölçü: önceki operasyonlarda ve
// üründe duran şartlı toplamı, şartlı kabul edilen adettir. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
export const MALZEMESIZ: Rota = { ad: 'malzemesiz düz', malzemesiz: [], adimlar: [{ op: 10 }, { op: 20 }, { op: 30 }, { op: 40 }] };
export const MALZEMESIZ_ONCULLU: Rota = { ad: 'malzemesiz öncüllü', malzemesiz: [], adimlar: [{ op: 10, oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }, { op: 40, oncul: [30] }] };
const izlenen = (r: Rota): boolean => r === DUZ || r === ONCULLU;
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
  return { urunu, olc, geriAc, sifirla, sartliGelsin };
}
export function sartliUrunDenemeleri(sema: string, lotlu: boolean, izli: boolean, rota: 'düz' | 'öncüllü'): void {
  const t = gecKararOrtami(sema, lotlu), isAc = (r: Rota, kanal: 'ret' | 'terminal') => (izli ? t.isAc(r, kanal) : t.malzemesizAc(r)), { urunu, olc, geriAc, sifirla, sartliGelsin } = araclar(t);
  // Rotalar ayrı dosyalarda koşar; böylece her dosya süre sınırının içinde kalır.
  const rotalar = rota === 'düz' ? [izli ? DUZ : MALZEMESIZ] : [izli ? ONCULLU : MALZEMESIZ_ONCULLU];
  const ayrik = (n: number) => ({ serbest: 9 - n, sartli: n });
  for (const r of rotalar) for (const [kanal, n, yer] of [['terminal', 1, 10], ['ret', 2, 30]] as const) {
    const ad = `${r.ad} rota, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, OP ${String(yer)}'da ${String(n)} şartlı`;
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
