import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5596: rework'te yine hatalı çıkıp hurda olan parça fasona gitmez, kalanın hepsi gider ve döner. Veriler uydurmadır.
const ADIMLAR: DalAdimi[] = [{ op: 100, ham: '5', oncul: [] }, { op: 200, oncul: [100] }, { op: 300, oncul: [200] }, { op: 400, oncul: [300] }];
describe('5596 rework adımında yine hatalı parça ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_rework_yeniden_fason');
  t.kanaliAyarla('ret');
  const ayir = async (emir: number, adet: number, karar: 'rework' | 'hurda'): Promise<number> => {
    await t.makineVer(emir);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), emir));
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(emir)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN', ncrKimlik: null }));
    return h.govde.hedefEmir.id;
  };
  for (const op of [100, 200]) test(`OP ${String(op)}'de ayrılan 2 parça hurda, sonraki operasyon fasonda: 7 parça gider, geride malzeme kalmaz`, async () => {
    const x = await t.isKur({ adimlar: ADIMLAR, fasonOp: 300 });
    if (op === 200) await t.say(x.k.id, 9, 0, 100);
    const kol = await ayir(x.k.id, 2, 'rework');
    await ayir(kol, 2, 'hurda');
    // Ayrılan partiden sonra asıl iş başlamış durur.
    if (op === 100) {
      await t.sayimYaz(x.k.id, 1);
      await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, 'onay'));
    }
    await t.sayimYaz(x.k.id, op === 100 ? 6 : 7); await t.bitir(x.k.id);
    if (op === 100) await t.say(x.k.id, 7, 0, 200);
    assert.equal(await t.toplam(x.k.ham), 35);
    assert.equal(await t.gidis(x, 7), 0);
    assert.deepEqual((await t.firmada(x)).map((r) => r[1]), [35]);
    await t.donusYazildi(x, 7);
    assert.deepEqual([await t.tamamla(x), await t.firmada(x)], [200, []]);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 7, 0, 400);
    await t.denkMi(x.k);
  });
});
