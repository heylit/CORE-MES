import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5735: 9 parçalık işin (parça başına 5 kg) malzemesinin bir kısmı elle verilmiştir. Reddedilen parçanın adedi işe geri döner, malzemesi hatalı
// lotunda kalır; elle verilen onun yerine saklanmaz, kalanın sayımı durmaz. Gerçek eksik yine söylenir. Veriler uydurmadır.
type Karar = 'kabul' | 'hurda' | 'red' | 'rework';
export type Adim = { say: number } | { ayir: number } | { karar: Karar; kacinci: number } | { elle: string };
export const IKI: Adim[] = [{ ayir: 1 }, { ayir: 1 }];
export function elleRedOrtami(sema: string) {
  const t = hataliElleOrtami(sema, { lotlu: true });
  type Dizi = Awaited<ReturnType<typeof t.kur>>;
  const eksikler = (): number[] => t.uyarilar.splice(0).flatMap((u) => { const m = /istasyonda (\S+) eksik/.exec(u); return m === null ? [] : [Number(m[1])]; });
  const hali = async (x: Dizi): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ k: string; m: number }>(
    `SELECT CASE WHEN miktar < 0 THEN 'eksi' WHEN statu_id IS NULL AND kalite_durumu = 'serbest' THEN 'ham' WHEN statu_id IS NULL THEN kalite_durumu ELSE 'islenen' END AS k, sum(miktar)::float8 AS m
       FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1`, [x.ham])).map((s) => [s.k, s.m]));
  const is = async (elle: string, stok = '45'): Promise<Dizi> => {
    t.kanalSec('ret');
    const x = await t.kur({ stok });
    if (elle !== '0') await t.verildi(x, elle);
    t.uyarilar.splice(0);
    return x;
  };
  const uygula = async (x: Dizi, adimlar: readonly Adim[], emir = x.id, ayrilan: Ayrilan[] = []): Promise<Ayrilan[]> => {
    for (const a of adimlar) {
      if ('say' in a) await t.sayimYaz(emir, a.say);
      else if ('ayir' in a) ayrilan.push(await t.hatali(emir, a.ayir));
      else if ('elle' in a) await t.verildi(x, a.elle);
      else await t.karar(ayrilan[a.kacinci]!, a.karar);
    }
    return ayrilan;
  };
  return { t, eksikler, hali, is, uygula };
}
// Dizilerin yarısı: sırası tek (1) ya da çift (0) olanlar. Üretilen diziler iki dosyada da aynıdır.
export function rastgeleDiziler({ t, eksikler, hali, is, uygula }: ReturnType<typeof elleRedOrtami>, tekMi: 0 | 1): void {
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
    if (n % 2 !== tekMi) continue;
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
}
