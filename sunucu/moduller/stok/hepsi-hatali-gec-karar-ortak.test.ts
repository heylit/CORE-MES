import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DALLI, DUZ as DORT, gecKararOrtami, ONCULLU as DORT_ONCULLU } from './gec-karar-ortak.test.ts';
import { sayimLotuKendiliginden } from './servis/uretim-lotu.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5501, 5521: bir operasyonda gelen parçaların hepsi iki kayıtla hatalı ayrılır, iş sonra karar alan kayıtla ilerler. Öteki kayda geç gelen
// kabulde de parça önceki operasyonun çıktısından düşer ve kararın kalitesiyle ürün olur. Veriler uydurmadır.
const uc = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.slice(0, 3) });
const DUZ = uc(DORT), ONCULLU = uc(DORT_ONCULLU);
// Denemeler dosya süre sınırına sığsın diye üç kümeye ayrılır; üçü birlikte bütün denemelerdir.
export type HepsiHataliKumesi = 'duz' | 'onculu-kabul' | 'onculu-dalli';
export function hepsiHataliDenemeleri(sema: string, lotlu: boolean, kume: HepsiHataliKumesi): void {
  const t = gecKararOrtami(sema, lotlu);
  const ayir = async (x: Is, op: number, ...adetler: number[]) => {
    for (const a of x.rota.adimlar.filter((q) => q.op < op)) await t.say(x.id, a.op, 9);
    const sonuc = [await t.hataliylaKolsuz(x.id, adetler[0]!)];
    for (const n of adetler.slice(1)) sonuc.push(await t.hatali(x.id, n));
    return sonuc;
  };
  const beklenen = (ikinci: string, gec: string) => {
    const sartli = (ikinci === 'sartli_kabul' ? 6 : 0) + (gec === 'sartli_kabul' ? 3 : 0);
    const toplam = 9 - (gec === 'hurda' ? 3 : 0);
    return { ...(toplam > sartli ? { serbest: toplam - sartli } : {}), ...(sartli > 0 ? { sartli } : {}) };
  };
  for (const r of kume === 'duz' ? [DUZ] : kume === 'onculu-kabul' ? [ONCULLU] : []) for (const op of [10, 20]) for (const ikinci of ['kabul', 'sartli_kabul', 'rework'] as const) for (const gec of ['kabul', 'sartli_kabul'] as const) {
    test(`${r.ad} rota, OP ${String(op)}: 6 parça ${ikinci}, iş biter, 3 parça ${gec}`, async () => {
      const x = await t.isAc(r, gec === 'kabul' ? 'ret' : 'terminal');
      const [a, b] = await ayir(x, op, 3, 6);
      await t.karar(b!, ikinci);
      await t.kalaniSay(x.id, 6);
      await t.urun(x, ikinci === 'sartli_kabul' ? { sartli: 6 } : { serbest: 6 });
      await t.karar(a!, gec);
      await t.kalaniSay(a!.kol, 3);
      await t.bitti(x, beklenen(ikinci, gec));
    });
  }
  for (const r of kume === 'duz' ? [DUZ] : kume === 'onculu-dalli' ? [ONCULLU] : []) {
    for (const gec of ['rework', 'hurda'] as const) test(`${r.ad} rota: 6 parça kabul, iş biter, 3 parça ${gec}`, async () => {
      const x = await t.isAc(r, 'terminal');
      const [a, b] = await ayir(x, 20, 3, 6);
      await t.karar(b!, 'kabul');
      await t.kalaniSay(x.id, 6);
      await t.karar(a!, gec);
      if (gec === 'rework') await t.kalaniSay(a!.kol, 3);
      await t.bitti(x, beklenen('kabul', gec));
    });
    test(`${r.ad} rota: 6 parça hurda, sonra 3 parça şartlı kabul; iş onunla sürer`, async () => {
      const x = await t.isAc(r, 'terminal');
      const [a, b] = await ayir(x, 20, 3, 6);
      await t.karar(b!, 'hurda');
      await t.karar(a!, 'sartli_kabul');
      await t.kalaniSay(x.id, 3);
      await t.bitti(x, { sartli: 3 });
    });
    test(`${r.ad} rota: ana iş son operasyondan önceyken geç kabul; parça ana işe katılır`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await ayir(x, 10, 3, 6);
      await t.karar(b!, 'rework');
      while ((await t.o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no < 30", [x.id]))!.n > 0) await t.say(x.id, undefined, 6);
      await t.karar(a!, 'kabul');
      await t.kalaniSay(a!.kol, 3);
      await t.kalaniSay(x.id, 9);
      await t.bitti(x, { serbest: 9 });
    });
    test(`${r.ad} rota: üç kayıt; ikisi geç kabul`, async () => {
      const x = await t.isAc(r, 'terminal');
      const [a, b, c] = await ayir(x, 20, 2, 3, 4);
      await t.karar(c!, 'rework');
      await t.kalaniSay(x.id, 4);
      await t.karar(a!, 'kabul');
      await t.karar(b!, 'sartli_kabul');
      await t.kalaniSay(a!.kol, 2);
      await t.kalaniSay(b!.kol, 3);
      await t.bitti(x, { serbest: 6, sartli: 3 });
    });
    test(`${r.ad} rota: geç kabul edilen partinin sayımı düzeltilir, ürün aynı adetle gider gelir`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await ayir(x, 10, 3, 6);
      await t.karar(b!, 'kabul');
      await t.kalaniSay(x.id, 6);
      await t.karar(a!, 'kabul');
      await t.kalaniSay(a!.kol, 3);
      await t.duzelt(x, 30, -1, a!.kol);
      await t.urun(x, { serbest: 8 });
    });
  }
  if (kume === 'onculu-dalli') test('dallı rota: bir dalın hepsi hatalı, karar birleşmeden önce', async () => {
    const x = await t.isAc(DALLI, 'ret');
    await t.say(x.id, 10, 9);
    await t.basla(x.id, 25);
    await t.sayimYaz(x.id, 8);
    await t.bitir(x.id);
    const a = await t.hataliylaKolsuz(x.id, 2), b = await t.hatali(x.id, 7);
    await t.karar(b, 'rework');
    await t.karar(a, 'kabul');
    while ((await t.o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no < 30", [x.id]))!.n > 0) await t.say(x.id, undefined, 7);
    await t.kalaniSay(x.id, 9);
    // Kabul edilen ve yeniden işlenen parça ayrı lotlardadır; kartsız sayım lotunu düz rotadaki gibi kendisi seçer ve söyler (5604).
    assert.deepEqual([...new Set(t.uyarilar.splice(0).map((u) => u.replace(/UL-\d+/, 'UL')))], lotlu ? [sayimLotuKendiliginden('UL-A')] : []);
    await t.bitti(x, { serbest: 9 });
    assert.equal(await t.toplam(x.ikinci), 0);
  });
}
