// 5834: alt parçaya sonradan verilen karar bölünmüş, partilere dağıtılmış, iki katlı, iki alt parçalı ve sevk edilmiş işte. Üst iş parçayı kararını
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
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}, ${karar}`, kalite = karar === 'ret' ? 'red' : 'serbest';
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
    test(`K10 bölünmüş üst iş: kolun ve üst işin payı (${ad})`, async () => {
      const c = await t.temelKur(lotlu, { ayniYer: true }), ust = c.ust.is;
      await beklet(c.alt.is, 4);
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
      await t.adimaBasla(ust, 30);
      await t.adim(c, 'u30+6');
      await t.adim(c, `A${karar}`);
      assert.equal(await hali(c), sonuc(2, 4));
      await t.defter();
    });
    test(`dallı üst iş: birleşmeden çıkan ürün (${ad})`, async () => {
      const c = await t.kur(lotlu, 1, { ayniYer: true, dalli: true });
      await say6(c);
      await t.adim(c, `A${karar}`);
      assert.equal(await hali(c), sonuc(1, 5));
      await t.defter();
    });
    test(`K11 ürünün 2'si çıkmışken karar: kalanı uyar (${ad})`, async () => {
      const c = await t.kur(lotlu, 0);
      await say6(c);
      await elle(c.ust.mamul, 'karar_bekliyor', 'serbest', 2);
      const [y] = await t.sql<{ p: number; k: number }>("SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest' AND miktar > 0", [c.ust.mamul]);
      await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.ust.mamul, konumId: y!.k, partiId: y!.p, miktar: '2', cikisNedeni: 'diger', aciklama: 'ORN sevk' }));
      await t.adim(c, `A${karar}`);
      assert.equal(await hali(c), sonuc(0, 4));
      await t.defter();
    });
    test(`K17 iki alt parça, ikisi de kararsız: biri çözülünce ürün bekler (${ad})`, async () => {
      const c = await t.kur(lotlu, 0), b = await t.altAc(12), bUrun = (await t.sql<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [b.id]))[0]!.m;
      await t.o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.2' WHERE id = $1", [b.id, c.ust.is.id]);
      await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.ust.is.id, bUrun]);
      await t.adimaSay(b, 10, 6, true);
      await t.adimaSay(b, 20, 6);
      await t.adim(c, 'G');
      await t.adim({ ...c, alt: await t.altPartisi(b) }, 'G');
      await say6(c);
      await t.adim(c, 'Aonay');
      assert.deepEqual(await urunu(c.ust.mamul), [{ kalite: 'karar_bekliyor', adet: 6 }]);
      await t.kararVer(b, 10, karar);
      assert.deepEqual(await urunu(c.ust.mamul), [{ kalite, adet: 6 }]);
      await t.defter();
    });
    test(`K24 ürün başına iki alt parça: yarım ürün serbest olmaz (${ad})`, async () => {
      const c = await t.temelKur(lotlu, { adet: 3, uretilen: 6, birim: '2' });
      await beklet(c.alt.is, 3);
      await t.basla(c.ust);
      await t.adim(c, 'G');
      for (const o of ['u10+3', 'u20+3', 'u30+3']) await t.adim(c, o);
      await t.adim(c, `A${karar}`);
      assert.deepEqual(await urunu(c.ust.mamul), karar === 'ret' ? [{ kalite: 'red', adet: 2 }, { kalite: 'serbest', adet: 1 }] : [{ kalite: 'serbest', adet: 3 }]);
      await t.defter();
    });
  }
});
