// 5830: alt parçanın kararı bölünmüş, partilere dağıtılmış, dallı ve iki katlı işte de ürüne geçer; yoldaki parçanın kalitesi değişmez.
// Alt parçanın kararsız kısmı ilk parça kararını bekler ya da reddedilmiştir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { type Cift } from './alt-parca-ortak.test.ts';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

describe('alt parçanın kararı, işin öteki biçimleri', { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami('alt_parca_yollar');
  before(() => t.yeniFreze());
  // Alt işin son `adet` parçası ilk parça kararını bekler.
  const beklet = async (is: Cift['alt']['is'], adet: number): Promise<void> => {
    for (const op of [20, 10]) await t.adimaSay(is, op, -adet);
    await t.adimaSay(is, 10, adet, true);
    await t.adimaSay(is, 20, adet);
  };
  const urunu = (malzemeId: number): Promise<{ kalite: string; adet: number }[]> => t.sql('SELECT kalite_durumu AS kalite, sum(miktar)::float AS adet FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1 ORDER BY 1', [malzemeId]);

  for (const lotlu of [true, false]) for (const ret of [false, true]) {
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}, alt parça ${ret ? 'reddedilmiş' : 'karar bekler'}`, kalite = ret ? 'red' : 'karar_bekliyor';
    const beklenen = (saglam: number, oteki: number): string => `${String(saglam)}/0/${ret ? `0/${String(oteki)}` : `${String(oteki)}/0`} e0 d0`;
    test(`partilere dağıtılmış alt iş: her partinin kararı kendi parçasında (${ad})`, async () => {
      const c = await t.temelKur(lotlu, { partiler: [3, 3] }), p = c.partileri!;
      await beklet(p[0]!.is, 3);
      if (ret) await t.kararVer(p[0]!.is, 10, 'ret');
      await t.basla(c.ust);
      for (const alt of p) await t.adim({ ...c, alt }, 'G');
      for (const o of ['u10+6', 'u20+6', 'u30+6']) { await t.adim(c, o); assert.equal(await t.hal(c), beklenen(3, 3), o); }
      await t.defter();
    });
    test(`bölünmüş üst iş: kol ve üst iş birlikte aynı adedi bulur (${ad})`, async () => {
      const c = await t.temelKur(lotlu, { ayniYer: true }), ust = c.ust.is;
      await beklet(c.alt.is, 4);
      if (ret) await t.adim(c, 'Aret');
      await t.adimaBasla(ust, 10);
      await t.adim(c, 'u10+6');
      await t.bitir(ust.id, await t.isEmriNo(ust.id, 10));
      const kol = { ...ust, id: await t.kolAyir(ust.id, 2, 30, 2, ust.ist) };
      for (const [e, adet] of [[kol, 2], [ust, 4]] as const) {
        await t.kolMakinesi(e.id, 20, ust.ist);
        await t.adimaBasla(e, 20);
        await t.adimaSay(e, 20, adet);
        await t.bitir(e.id, await t.isEmriNo(e.id, 20));
      }
      assert.equal(await t.hal(c), beklenen(2, 4));
      await t.adimaBasla(ust, 30);
      await t.adim(c, 'u30+6');
      assert.equal(await t.hal(c), beklenen(2, 4));
      await t.defter();
    });
    test(`iki katlı montaj: en üst ürün de aynı kararı taşır (${ad})`, async () => {
      const c = await t.kur(lotlu, 1, { ayniYer: true, adet: 6, altTur: 'yarimamul' }), en = await t.ustAc(c.ust.mamul, 6, { yer: c.ust.yer });
      await t.bagla(c.ust.is, en);
      if (ret) await t.adim(c, 'Aret');
      for (const o of ['u10+6', 'u20+6', 'u30+6']) await t.adim(c, o);
      await t.basla(en);
      for (const op of [10, 20, 30]) await t.adimaSay(en.is, op, 6);
      assert.deepEqual(await urunu(en.mamul), [{ kalite, adet: 5 }, { kalite: 'serbest', adet: 1 }]);
      await t.defter();
    });
    test(`dallı üst iş: birleşmeden çıkan ürün kararı taşır (${ad})`, async () => {
      const c = await t.kur(lotlu, 1, { ayniYer: true, dalli: true });
      if (ret) await t.adim(c, 'Aret');
      for (const o of ['u10+6', 'u20+6', 'u30+6']) await t.adim(c, o);
      assert.deepEqual(await urunu(c.ust.mamul), [{ kalite, adet: 5 }, { kalite: 'serbest', adet: 1 }]);
      await t.defter();
    });
    test(`yoldaki parçanın kalitesi değiştirilemez, teslim alınınca serbest girer (${ad})`, async () => {
      const c = await t.temelKur(lotlu);
      await t.basla(c.ust);
      const r = await t.gonder(c, 'serbest', 6, c.ust.is.id, { istasyonId: c.ust.yer.id }), kisi = (await t.kisi('yonetici')).id;
      await assert.rejects(t.tx((db) => partiKaliteDurumuYap(db, kisi, {
        partiId: c.alt.parti, hedef: kalite, aciklama: 'ORN karar', satirlar: [{ konumId: c.alt.konum, statuId: null, kaliteDurumu: 'serbest', miktar: '6' }] })), /bakiye/);
      await t.teslimAl(r, 6);
      for (const o of ['u10+6', 'u20+6', 'u30+6']) await t.adim(c, o);
      assert.equal(await t.hal(c), '6/0/0/0 e0 d0');
      await t.defter();
    });
  }
});
