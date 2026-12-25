import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-gec-teslim.ts';
import { sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

describe('Y6: teslim alınmadan sayılan işte kabul edilen hatalı', () => {
  it('eksi kapandıysa geçer; teslim, karardan sonra alınır', async () => {
    const s = await sahteKos(senaryo, { bakiye: () => [{ ist: 1, statuId: 62, adet: 3 }] });
    assert.deepEqual(s.dusen, []);
    const yollar = s.cagrilar.map((c) => c.yol);
    assert.ok(yollar.findLastIndex((y) => y.endsWith('/teslim-al')) > yollar.findIndex((y) => y.endsWith('/karar') && y.includes('/hatali/')));
  });
  // 4862'nin ölçülen hâli: toplam doğru, bir artı ve bir eksi satır kalır.
  it('OP 10 hâlinde +1 ve -1 kalırsa toplam doğru olsa da düşer', async () => {
    const s: Sahte = { bakiye: () => [{ ist: 1, statuId: 62, adet: 3 }, { ist: 1, statuId: 61, adet: 1 }, { ist: 1, statuId: 61, adet: -1 }] };
    assert.match((await sahteKos(senaryo, s)).dusen.join(), /op10Hali 1, op20Hali 3, eksi 1/);
  });
});
