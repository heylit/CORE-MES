import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-ara-adim.ts';
import { sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

describe('Z14: araya operasyon', () => {
  it('üç operasyonda 4 sağlam, istasyonda parça yoksa geçer; OP 15 10 ile 20 arasına eklenir', async () => {
    const s = await sahteKos(senaryo, { yuruyen: true, toplam: () => 4, yanit: sonHal(0) });
    assert.deepEqual(s.dusen, []);
    assert.deepEqual(s.cagrilar.filter((c) => c.yol.endsWith('/ek-adim')).map((c) => [c.govde?.['oncekiOpNo'], c.govde?.['opNo']]), [[10, 15]]);
  });
  // 4743'ün hatası: tornada 4 parça kalır, frezede 4 eksi oluşur; toplam yine sıfırdır.
  it('toplam sıfır olsa da eksi kalırsa düşer', async () => {
    assert.match((await sahteKos(senaryo, { yuruyen: true, toplam: () => 4, yanit: sonHal(4) })).dusen.join(), /istasyonda 0, eksi 1/);
  });
});
// Son operasyon bitince parça depodadır; hammadde kartında istasyon satırı kalmaz ya da artı ve eksi olarak kalır.
function sonHal(kalan: number): NonNullable<Sahte['yanit']> {
  return (c, _, k) => {
    const bitti = k.cagrilar.filter((x) => JSON.stringify(x.govde ?? null).includes('"done"')).length === 3;
    if (!bitti || c.yontem !== 'GET' || !/\/malzemeler\/\d+$/.test(c.yol)) return undefined;
    return { durum: 200, govde: { satir: { toplam: '4' }, bakiyeler: kalan === 0 ? [] : [{ miktar: String(kalan * 2.5) }, { miktar: String(-kalan * 2.5) }] } };
  };
}
