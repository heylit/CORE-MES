import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KARARLAR } from './bolunen-karar-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

describe('5500: parti katıldıktan sonra hatalı ayrılan parça', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_katilma_hatali');
  // Katıldıktan sonra hatalı parça, kartı okutulan lottan ayrılır.
  for (const [r, op] of [[DUZ, 40], [ONCULLU, 30]] as const) for (const kimin of ['ana', 'kol'] as const) for (const k of KARARLAR) {
    test(`${r.ad} rota, katılma operasyonunda ${kimin === 'ana' ? 'ana işin' : 'partinin'} kartıyla bir hatalı: ${k}, öteki lot değişmez`, async () => {
      const x = await t.isAc(r, 'terminal');
      await t.say(x, x.id, 10, 9);
      const kol = await t.kolAyir(x, x.id, 2, 4, op);
      const ara = [20, 30].filter((o) => o < op);
      await t.sirayla(x, kol, ara, 4);
      await t.sirayla(x, x.id, ara, 5);
      const kart = { ana: await t.lotIdsi(x.id), kol: await t.lotIdsi(kol) }, oteki = kimin === 'ana' ? 'kol' : 'ana';
      const tam = { ana: 5, kol: 4 };
      await t.olay(x, 'başlatma', () => t.kartlaBasla(x.id, op, kart[oteki]));
      if (tam[oteki] > 1) await t.olay(x, 'öteki kart', () => t.kartlaSay(x.id, tam[oteki] - 1, kart[oteki]));
      await t.olay(x, 'kartla', () => t.kartlaSay(x.id, tam[kimin] - 1, kart[kimin]));
      const h = await t.olay(x, 'hatalı', () => t.hataliKartla(x.id, 1, kart[kimin]));
      await t.olay(x, 'bitiş', () => t.bitir(x.id));
      const bekleyen = Object.entries(await t.tablo(x)).filter(([ad]) => ad.includes('karar_bekliyor'));
      assert.deepEqual(bekleyen.map(([ad, n]) => [ad.split(' ')[0], n]), [[kimin, 1]]);
      await t.olay(x, k, () => t.karar(h, k), k === 'hurda' ? 8 : 9);
      const sonra = await t.tablo(x), cikti = op === 40 ? 'ürün' : 'OP30';
      const say = (is: string): number => Object.entries(sonra).filter(([ad]) => ad.startsWith(`${is} ${cikti}`)).reduce((n, [, m]) => n + m, 0);
      assert.equal(say(oteki), tam[oteki], JSON.stringify(sonra));
      assert.ok(say(kimin) >= tam[kimin] - 1, JSON.stringify(sonra));
    });
  }
});
