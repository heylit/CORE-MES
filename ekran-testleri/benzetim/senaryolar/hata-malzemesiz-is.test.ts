import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-malzemesiz-is.ts';
import { gonderilen, sahteKos } from '../hata/sahte-sunucu.ts';

describe('Z11: malzemesiz iş', () => {
  it('B kendi eksisine düşer, malzemesi gelince kapanırsa geçer', async () => { assert.deepEqual((await sahteKos(senaryo, { yuruyen: true })).dusen, []); });
  // 925eabb73'te ölçülen hâl: B'nin 3 parçası A'nın lotundan düşer, eksi oluşmaz.
  it("B, A'nın malzemesini harcarsa düşer", async () => {
    const s = await sahteKos(senaryo, { yuruyen: true, bakiye: (k) => (gonderilen(k, '"good"') > 0 ? [{ partiId: 900, statuId: null, adet: -3 }, { partiId: null, statuId: null, adet: 3 }] : []) });
    assert.match(s.dusen.join(), /A'nın malzemesi durur: lotA 1/);
  });
  it('malzeme gelince eksi kapanmazsa düşer', async () => {
    const s = await sahteKos(senaryo, { yuruyen: true, bakiye: (k) => (k.cagrilar.filter((c) => c.yol.endsWith('/teslimler/gonder')).length === 2 ? [{ partiId: null, statuId: null, adet: -3 }] : []) });
    assert.match(s.dusen.join(), /gelince eksi kapanır: lotA 4, eksi -3/);
  });
});
