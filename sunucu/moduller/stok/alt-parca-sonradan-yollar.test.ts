// 5834: alt parçaya sonradan verilen karar partilere dağıtılmış ve iki katlı işte, kalitenin elle çevirdiği üründe. Üst iş parçayı kararını
// beklerken saymıştır, karar en son verilir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Cift } from './alt-parca-ortak.test.ts';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

describe('alt parçaya sonradan verilen karar, işin öteki biçimleri', { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami('alt_parca_sonradan_yol');
  before(() => t.yeniFreze());
  const beklet = async (is: Cift['alt']['is'], adet: number): Promise<void> => {
    for (const op of [20, 10]) await t.adimaSay(is, op, -adet);
    await t.adimaSay(is, 10, adet, true);
    await t.adimaSay(is, 20, adet);
  };
  const urunu = (malzemeId: number): Promise<{ kalite: string; adet: number }[]> => t.sql('SELECT kalite_durumu AS kalite, sum(miktar)::float AS adet FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1', [malzemeId]);
  const elle = async (malzemeId: number, kaynak: 'karar_bekliyor' | 'red', hedef: 'serbest', adet: number): Promise<void> => {
    const kisi = (await t.kisi('yonetici')).id, [y] = await t.sql<{ p: number; k: number }>('SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = $2 AND miktar >= $3 ORDER BY id LIMIT 1', [malzemeId, kaynak, adet]);
    await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: y!.p, hedef, aciklama: 'ORN elle', satirlar: [{ konumId: y!.k, statuId: null, kaliteDurumu: kaynak, miktar: String(adet) }] }));
  };
  const say6 = async (c: Cift): Promise<void> => { for (const o of ['u10+6', 'u20+6', 'u30+6']) await t.adim(c, o); };

  for (const lotlu of [true, false]) for (const karar of ['onay', 'ret'] as const) {
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}, ${karar}`;
    const sonuc = (saglam: number, oteki: number): string => (karar === 'ret' ? `${String(saglam)}/0/0/${String(oteki)}` : `${String(saglam + oteki)}/0/0/0`);
    const hali = async (c: Cift): Promise<string> => (await t.hal(c)).split(' ')[0]!;

    for (const g of [[], ['G']]) test(`K8 kalitenin elle serbest bıraktığı 2 ürüne karar işlemez (${ad}, ${g.length > 0 ? 'taşınmış' : 'taşınmamış'})`, async () => {
      const c = await t.kur(lotlu, 0);
      for (const o of [...g, 'u10+6', 'u20+6', 'u30+6']) await t.adim(c, o);
      await elle(c.ust.mamul, 'karar_bekliyor', 'serbest', 2);
      await t.adim(c, `A${karar}`);
      assert.equal(await hali(c), sonuc(2, 4));
      await t.defter();
    });
    test(`K9 iki katlı montaj: karar en üst ürüne ulaşır (${ad})`, async () => {
      const c = await t.kur(lotlu, 1, { ayniYer: true, adet: 6, altTur: 'yarimamul' }), en = await t.ustAc(c.ust.mamul, 6, { yer: c.ust.yer });
      await t.bagla(c.ust.is, en);
      await say6(c);
      await t.basla(en);
      for (const op of [10, 20, 30]) await t.adimaSay(en.is, op, 6);
      await t.adim(c, `A${karar}`);
      assert.deepEqual(await urunu(en.mamul), karar === 'ret' ? [{ kalite: 'red', adet: 5 }, { kalite: 'serbest', adet: 1 }] : [{ kalite: 'serbest', adet: 6 }]);
      await t.defter();
    });
    test(`K9 onayla serbest kalan ürün en üst işe ayrılır (${ad})`, async () => {
      const c = await t.kur(lotlu, 1, { ayniYer: true, adet: 6, altTur: 'yarimamul' }), en = await t.ustAc(c.ust.mamul, 6, { yer: c.ust.yer });
      await t.bagla(c.ust.is, en);
      const ayrilan = async (): Promise<number> => (await t.sql<{ adet: number }>('SELECT COALESCE(sum(miktar), 0)::float AS adet FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [en.is.id, c.ust.mamul]))[0]!.adet;
      await say6(c);
      assert.equal(await ayrilan(), 1);
      await t.adim(c, `A${karar}`);
      assert.equal(await ayrilan(), karar === 'ret' ? 1 : 6);
      await t.defter();
    });
    test(`K10 partilere dağıtılmış alt iş: yalnız kararı verilen partinin parçası (${ad})`, async () => {
      const c = await t.temelKur(lotlu, { partiler: [3, 3] }), p = c.partileri!;
      await beklet(p[0]!.is, 3);
      await t.basla(c.ust);
      for (const alt of p) await t.adim({ ...c, alt }, 'G');
      await say6(c);
      assert.equal(await hali(c), '3/0/3/0');
      await t.kararVer(p[0]!.is, 10, karar);
      assert.equal(await hali(c), sonuc(3, 3));
      await t.defter();
    });
    test(`K21 iki parti iki ayrı karar: adet adet (${ad})`, async () => {
      const c = await t.temelKur(lotlu, { partiler: [4, 2] }), p = c.partileri!;
      await beklet(p[0]!.is, 4);
      await beklet(p[1]!.is, 2);
      await t.basla(c.ust);
      for (const alt of p) await t.adim({ ...c, alt }, 'G');
      await say6(c);
      await t.kararVer(p[0]!.is, 10, karar);
      await t.kararVer(p[1]!.is, 10, karar === 'ret' ? 'onay' : 'ret');
      assert.equal(await hali(c), karar === 'ret' ? '2/0/0/4' : '4/0/0/2');
      await t.defter();
    });
  }
});
