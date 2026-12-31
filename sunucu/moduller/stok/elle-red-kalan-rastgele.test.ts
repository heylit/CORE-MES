import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { type Adim, elleRedOrtami } from './elle-red-kalan-ortak.test.ts';

describe('5735: elle malzeme verilen işte ret, rastgele dizilerle', { timeout: 280_000 }, () => {
  const { t, eksikler, hali, is, uygula } = elleRedOrtami('stok_elle_red_kalan_r');
  type Dizi = Awaited<ReturnType<typeof t.kur>>;
  let z = 5735;
  const zar = (n: number): number => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return Math.floor((z / 2 ** 32) * n); };
  for (let n = 0; n < 16; n += 1) {
    const elle = 5 * (1 + zar(5)), adimlar: Adim[] = [], acik: number[] = [];
    let kalan = 8, ayirma = 0;
    while (kalan > 0) {
      const m = zar(4);
      if (m === 0 && ayirma < 3) { adimlar.push({ ayir: 1 }); acik.push(ayirma); ayirma += 1; kalan -= 1; }
      else if (m === 1 && acik.length > 0) adimlar.push({ karar: (['red', 'red', 'hurda'] as const)[zar(3)]!, kacinci: acik.splice(zar(acik.length), 1)[0]! });
      else { const a = 1 + zar(Math.min(3, kalan)); adimlar.push({ say: a }); kalan -= a; }
    }
    test(`rastgele ${String(n)}, ikinci operasyonda: ${String(elle)} kg elle`, async () => {
      const x = await is(String(elle));
      t.kanalSec('terminal');
      await t.say(x.id, 9);
      await t.basla(x.id);
      await uygula(x, adimlar);
      assert.deepEqual([eksikler(), (await hali(x)).eksi ?? 0], [[], 0], JSON.stringify(adimlar));
    });
    test(`rastgele ${String(n)}, bölünmüş işin partisinde: ${String(elle)} kg elle`, async () => {
      const x = await is(String(elle)), [p, q] = await t.dagit(x.id, [5, 4]) as [number, number];
      t.kanalSec('terminal');
      await t.basla(q);
      await t.sayimYaz(q, 1);
      await t.basla(p);
      // Partide dört parça kalır: dizinin ona sığan başı.
      const l: Adim[] = [];
      let yer = 4;
      for (const a of adimlar) { const m = 'say' in a ? Math.min(a.say, yer) : 'ayir' in a ? Math.min(a.ayir, yer) : 1; if (m === 0) break; if (!('karar' in a)) yer -= m; l.push('say' in a ? { say: m } : a); }
      await uygula(x, l, p);
      await t.sayimYaz(q, 2);
      assert.deepEqual([eksikler(), (await hali(x)).eksi ?? 0], [[], 0], JSON.stringify(l));
    });
    test(`rastgele ${String(n)}: ${String(elle)} kg elle`, async () => {
      for (const az of [0, 5]) {
        const x = await is(String(elle), String(45 - az));
        t.kanalSec('terminal');
        await t.basla(x.id);
        const uyari: number[] = [];
        for (const [i] of adimlar.entries()) { await uygula(x, adimlar.slice(i, i + 1), x.id, ayrilanlar(x)); uyari.push(...eksikler()); }
        const h = await hali(x);
        if (az === 0) assert.deepEqual([uyari, h.eksi ?? 0, h.ham ?? 0], [[], 0, 0], JSON.stringify(adimlar));
        else assert.ok(uyari.length > 0 || (h.red ?? 0) + (h.karar_bekliyor ?? 0) < 5 * adimlar.filter((a) => 'ayir' in a).length - 5 * adimlar.filter((a) => 'karar' in a && a.karar === 'hurda').length, `azken: ${JSON.stringify([adimlar, h])}`);
      }
    });
  }
  const isinAyrilanlari = new Map<number, Ayrilan[]>();
  const ayrilanlar = (x: Dizi): Ayrilan[] => { const l = isinAyrilanlari.get(x.id) ?? []; isinAyrilanlari.set(x.id, l); return l; };
});
