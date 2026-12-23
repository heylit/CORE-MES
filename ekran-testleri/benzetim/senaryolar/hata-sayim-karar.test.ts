import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-sayim-karar.ts';
import { reddet, sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (karar: (sira: number) => number, ek: Partial<Sahte> = {}): Sahte => ({ yuruyen: true, ...ek, yanit: (c, n) => (c.yol.endsWith('/karar') && karar(n) !== 200 ? reddet(karar(n), 'Kayıt meşgul, yeniden deneyin.') : undefined) });

describe('Z15: sayım ile karar', () => {
  it('ikisi de yazılırsa geçer', async () => { assert.deepEqual((await sahteKos(senaryo, sunucu(() => 200))).dusen, []); });
  it('meşgul cevabında aynı istek yinelenir', async () => {
    const s = await sahteKos(senaryo, sunucu((n) => (n === 1 ? 409 : 200)));
    assert.deepEqual(s.dusen, []);
    const kararlar = s.cagrilar.filter((c) => c.yol.endsWith('/karar'));
    assert.equal(kararlar.length, 2);
    assert.deepEqual(kararlar[0]?.govde, kararlar[1]?.govde);
  });
  it('sunucu hatası ya da kaybolan sayım düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu(() => 500))).dusen.join(), /^sayım ile kalite kararı aynı anda/);
    assert.match((await sahteKos(senaryo, sunucu(() => 200, { is: () => ({ 10: { sayim: { saglam: 4, hurda: 0, hatali: 1 } } }) }))).dusen.join(), /5 sağlam, 1 hurda: saglam 4/);
  });
});
