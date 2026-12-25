import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5083: ilk adımın parçalarının hepsi art arda hatalı ayrılır, her seferinde tekrar işlenir; malzeme bir kez düşer, sonraki adımlar durmaz.
// Veriler uydurmadır.
export function cokluTekrarDenemeleri(sema: string, adimlar: readonly DalAdimi[] | undefined): void {
  const t = hataliElleOrtami(sema);
  const { kur, verildi, say, denkMi } = t;
  before(() => { t.kanalSec('ret'); });
  for (const elle of [null, '45', '10']) for (const kez of [2, 3]) for (const son of ['rework', 'kabul'] as const) {
    test(`${String(kez)} kez hatalı ayrılır, son karar ${son}, ${elle === null ? 'elle malzeme yok' : `45 kg'ın ${elle} kg'ı elle`}`, async () => {
      const k = await kur(adimlar === undefined ? { adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] } : { adimlar: [...adimlar] });
      if (elle !== null) await verildi(k, elle);
      for (let i = 1; i <= kez; i += 1) {
        await t.makineVer(k.id);
        await t.tx((db) => emirBaslat(db, t.kim('operator'), k.id));
        const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 9 });
        assert.equal(h.durum, 200, JSON.stringify(h.govde));
        const karar = i === kez ? son : 'rework';
        await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN', ncrKimlik: null }));
        if (karar === 'rework') await say(k.id, 9);
      }
      if (son === 'rework') await say(k.id, 9);
      for (let i = 1; i < (adimlar?.length ?? 3); i += 1) await say(k.id, 9);
      await denkMi(k);
    });
  }
}
