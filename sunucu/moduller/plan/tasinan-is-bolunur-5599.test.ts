import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isler, kokpit, tasi, URET } from './kokpit-taslagi-ortak.test.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';

// 5599: gerçek motorla, veritabanı olmadan. Veriler uydurmadır.
describe('plan: taşınan iş sonra elle bölünür (5599)', () => {
  test('ilk pay başka tezgâha düşünce eski taşıma satırı hata yazmaz, Uygula yazılır; işin tezgâhı kalkarsa hata durur', async () => {
    let say = 0, kalkan = 0;
    for (let tohum = 7110; tohum < 7118; tohum++) {
      const k = await kokpit(tohum), r = rastgele(tohum), ne = `tohum ${String(tohum)}`;
      const x = isler(k.gorunum()).find((y) => URET['elle-bol'](k.gorunum(), y, r, []) !== null);
      if (x === undefined || typeof k.yaz(tasi(x, x.S + 6)) !== 'object') continue;
      await k.diz();
      // Bölünmeden önce: taşınan işin tezgâhı kullanımdan kalkarsa satır bugünkü gibi hata yazar.
      const c = k.ortak(), D = c.D;
      k.ortakYaz({ ...c, D: { ...D, tezgahlar: D.tezgahlar.filter((t) => t.id !== x.m) } });
      if (k.hatalar().some((h) => h.includes('artık kullanımda değil ya da bu adıma uygun değil'))) kalkan++;
      k.ortakYaz(c); assert.deepEqual(k.hatalar(), [], ne);
      const bol = URET['elle-bol'](k.gorunum(), k.gorunum().plan.ops[x.id]!, r, []);
      if (bol?.tur !== 'elle-bol' || bol.paylar[0]!.tezgah === x.m || typeof k.yaz(bol) !== 'object') continue;
      await k.diz(); say++;
      assert.deepEqual(k.hatalar(), [], ne); assert.equal(k.uygula().durum, 'yaz', ne);
      assert.deepEqual(k.gorunum().elleBol![x.id]!.map((p) => p.m), bol.paylar.map((p) => p.tezgah), ne);
    }
    assert.ok(say >= 2, `bölünen: ${String(say)}`); assert.ok(kalkan >= 2, `tezgâhı kalkan: ${String(kalkan)}`);
  });
});
