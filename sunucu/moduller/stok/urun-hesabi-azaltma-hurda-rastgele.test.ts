// 5611, K12: azaltma, hurda ve geç karar içeren rastgele sıralar. Tohum sabittir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5611 azaltılan ve hurdalı sayım, rastgele (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, halde, urunu, yurut } = urunHesabiOrtami('urun_hesabi_azaltma_h');
  let x = 3585982361;
  const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
  // Ara operasyonda hurda, birden çok parti ve karar. Hurda reddedilen parça olabilir; "daha kırmızıya alındı" diye söylenen parça da kırmızıdır.
  for (const lotlu of [false, true]) test(`K12: hurdalı, çok kararlı sırada karar kalmayınca bekleyen kalmaz, reddedilen serbest olmaz (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
    for (let i = 0; i < 20; i += 1) {
      const olaylar: string[] = [], say = { 10: 0, 20: 0, 30: 0 };
      let bekleyen = 0, red = 0, hurda = 0;
      const ekle = (op: 10 | 20 | 30, n: number, tur = n > 0 ? '+' : ''): void => { say[op] += n; olaylar.push(`${String(op)}${tur}${String(n)}`); };
      const parti = (): void => { bekleyen = 1 + zar(3); ekle(10, bekleyen, '?'); };
      parti();
      for (let k = 0; k < 8; k += 1) {
        const z = zar(9);
        if (z < 2 && bekleyen > 0) {
          const ret = zar(2) === 0;
          olaylar.push(ret ? '10ret' : '10onay');
          if (ret) red += bekleyen;
          bekleyen = 0;
        } else if (z === 2 && bekleyen === 0) parti();
        else if (z === 3 && hurda === 0 && say[20] > say[30]) { hurda = 1; olaylar.push('20h1'); }
        else if (z === 4 && say[30] > 1) ekle(30, -(1 + zar(say[30] - 1)));
        else ekle(z < 7 ? 20 : 30, 1 + zar(4));
      }
      if (bekleyen > 0) olaylar.push('10onay');
      const hepsi = Math.max(say[10], say[20] + hurda, say[30] + hurda);
      for (const [op, n] of [[10, hepsi], [20, hepsi - hurda], [30, hepsi - hurda]] as const) if (say[op] < n) ekle(op, n - say[op]);
      const e = await ac(lotlu ? { lotlu } : {}), ad = olaylar.join(' ');
      const kuskulu = (await yurut(e, ad)).reduce((t, u) => t + Number(/(\d+) (?:ürün|parça) daha kırmızıya alındı/.exec(u)?.[1] ?? 0), 0);
      const [serbest, bekler, kirmizi] = await urunu(e) as [number, number, number];
      assert.deepEqual([(await halde(10))[1], (await halde(20))[1], bekler, serbest + kirmizi], [0, 0, 0, hepsi - hurda], ad);
      assert.ok(kirmizi >= red - hurda && kirmizi <= red + kuskulu, `${ad}: kırmızı ${String(kirmizi)}, reddedilen ${String(red)}, kuşkulu ${String(kuskulu)}`);
    }
  });
});
