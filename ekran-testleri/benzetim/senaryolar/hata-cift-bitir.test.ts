import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-cift-bitir.ts';
import { gonderilen, sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (ek: { saglam?: number; ham?: number; ikinci?: number } = {}): Sahte => ({
  is: () => ({ 10: { durum: 'tamam', sayim: { saglam: ek.saglam ?? 10, hurda: 0, hatali: 0 } } }),
  bakiye: () => [{ ist: 0, statuId: 61, adet: 10 }, ...(ek.ham === undefined ? [] : [{ ist: 0, statuId: null, adet: ek.ham }])],
  yanit: (c, _, k) => (ek.ikinci !== undefined && c.yol.endsWith('/events/ekle') && gonderilen(k, '"done"') === 2 && JSON.stringify(c.govde).includes('"done"') ? { durum: ek.ikinci, govde: {} } : undefined),
});

describe('Y1: çift Bitir', () => {
  it('ikinci basış sayıyı değiştirmezse geçer; aynı kayıt sonradan aynı kimlikle gider', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    assert.ok(s.adimlar.some((x) => x.adim === senaryo.sonAdim?.(1)));
    const bitisler = s.cagrilar.filter((c) => JSON.stringify(c.govde ?? null).includes('"done"')).map((c) => (c.govde as { satirlar: { cid: string }[] }).satirlar[0]?.cid);
    assert.equal(bitisler.length, 3);
    assert.equal(new Set(bitisler).size, 2, 'iki basış ayrı kayıttır, üçüncüsü ilkinin tekrarıdır');
    assert.equal(bitisler[2], bitisler[0]);
  });
  it('ikinci basış 409 alırsa geçer, 500 alırsa düşer', async () => {
    assert.deepEqual((await sahteKos(senaryo, sunucu({ ikinci: 409 }))).dusen, []);
    assert.match((await sahteKos(senaryo, sunucu({ ikinci: 500 }))).dusen.join(), /^Bitir: iki basış aynı anda/);
  });
  it('sağlam iki kez yazılırsa ya da hammadde ikinci kez düşerse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ saglam: 20 }))).dusen.join(), /çift basıştan sonra bir bitiş: saglam 20/);
    assert.match((await sahteKos(senaryo, sunucu({ ham: -10 }))).dusen.join(), /ham -10/);
  });
});
