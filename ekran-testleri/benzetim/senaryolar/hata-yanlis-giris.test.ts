import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-yanlis-giris.ts';
import { gonderilen, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (ek: Partial<Sahte> & { giren?: number } = {}): Sahte => ({ yuruyen: true, yanit: (c) => (c.yol.endsWith('/giren-siniri') ? tamam({ giren: ek.giren ?? 10, sayilan: 10, kesin: true }) : undefined), ...ek });

describe('Z10: yanlış giriş ve düzeltme', () => {
  it('8den 5e düzeltilip 9da bitirilen iş 10a tamamlanırsa geçer', async () => { assert.deepEqual((await sahteKos(senaryo, sunucu())).dusen, []); });
  it('düzeltme hammaddeyi geri vermezse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ bakiye: () => [{ statuId: null, adet: -3 }] }))).dusen.join(), /düzeltmeden sonra 5.*ham 2/);
  });
  it('11. parçanın sınırı yanlışsa ya da devam edince sayaç sıfırlanırsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ giren: 11 }))).dusen.join(), /gerekçe sınırı: giren 11/);
    const s = await sahteKos(senaryo, sunucu({ is: (k): Record<number, Record<string, unknown>> => (gonderilen(k, '"done"') === 2 ? { 10: { sayim: { saglam: 1, hurda: 0, hatali: 0 } } } : {}) }));
    assert.match(s.dusen.join(), /10 parça, malzeme bir kez: saglam 1/);
  });
});
