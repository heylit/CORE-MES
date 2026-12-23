import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-lot-dagilimi.ts';
import { gonderilen, sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

// Düzeltmeden önce lotlar 6 ve 4; sonra sağlam ve kullanılan hammadde testin yazdığı gibidir.
const sunucu = (sonra: { a: number; b: number; hamA?: number; hamB?: number }): Sahte => ({
  bakiye: (k) => (gonderilen(k, '"scrap"') === 0 ? [{ partiId: 900, statuId: 61, adet: 6 }, { partiId: 901, statuId: 61, adet: 4 }]
    : [{ partiId: 900, statuId: 61, adet: sonra.a }, { partiId: 901, statuId: 61, adet: sonra.b },
      { partiId: 900, statuId: null, adet: sonra.hamA ?? 0 }, { partiId: 901, statuId: null, adet: sonra.hamB ?? 0 }].filter((x) => x.adet !== 0)),
});

describe('Y7: düzeltme iki lota dağılır', () => {
  it('iki lotun hammaddesi de aynı kalırsa geçer', async () => {
    const s = await sahteKos(senaryo, sunucu({ a: 5, b: 0 }));
    assert.deepEqual(s.dusen, []);
    const farklar = s.cagrilar.filter((c) => c.yol.endsWith('/counts/ekle')).map((c) => (c.govde as { satirlar: Record<string, unknown>[] }).satirlar[0]).map((x) => [x?.['kind'], x?.['delta'], x?.['refakatPartisiId']]);
    assert.deepEqual(farklar, [['good', 10, 70], ['good', -5, 70], ['scrap', 5, 70]], 'üçü de okutulan ilk lotun kartıyla gider');
  });
  // 4770 Risk R2'nin ölçülen hâli: hurdanın tamamı A'ya yazılır, B'nin hammaddesi geri gelir.
  it('hurdanın tamamı bir lota yazılırsa toplam doğru olsa da düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ a: 5, b: 0, hamA: -4, hamB: 4 }))).dusen.join(), /hamA -4, hamB 4, saglam 5, eksi 1/);
  });
});
