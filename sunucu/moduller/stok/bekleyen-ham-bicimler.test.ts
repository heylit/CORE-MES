// 5787: ham maddesi karar beklerken onaylanan ilk parça, işin öteki biçimlerinde de serbest ürün vermez: bölünmüş iş, dallı rota, aynı lottan iki iş, iki lot.
// Sonuç üründe [serbest, karar bekleyen, kırmızı]. Çıkış yolu ürünün lotuna açılıp "Olduğu gibi kullan" ile kapatılan uygunsuzluktur. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { altParcaOrtami, type UstIs } from './alt-parca-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Yer } from './karar-eksisi-ortak.test.ts';

describe('ham maddesi bekleyen işin biçimleri', { timeout: 280_000 }, () => {
  const t = altParcaOrtami('stok_ham_bicimler');
  before(() => t.yeniFreze());
  const urunu = async (malzemeId: number): Promise<number[]> => {
    const l = await t.sql<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar <> 0 GROUP BY 1', [malzemeId]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  // İstasyona önce `saglam` kadar kararı verilmiş, sonra 20 birim karar bekleyen ham madde girer.
  const hazirla = async (lotlu: boolean, saglam = 0): Promise<{ hm: number; yer: Yer }> => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    const yer = await t.istasyon('talasli'), hm = await t.kart('hammadde'), kisi = (await t.kisi('yonetici')).id;
    for (const miktar of [saglam, 20]) if (miktar > 0) await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: String(miktar), konumId: yer.konum }] }));
    const [p] = await t.sql<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
    await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: p!.id, hedef: 'karar_bekliyor', aciklama: 'ORN', satirlar: [{ konumId: yer.konum, statuId: null, kaliteDurumu: 'serbest', miktar: '20' }] }));
    return { hm, yer };
  };
  const ilkOperasyon = async ({ is }: UstIs, karar: 'onay' | 'ret' = 'onay'): Promise<void> => {
    await t.adimaBasla(is, 10);
    await t.adimaSay(is, 10, 2, true);
    await t.kararVer(is, 10, karar);
    await t.adimaSay(is, 10, 5);
  };
  const bitir = async ({ is }: UstIs, adet = 7): Promise<void> => { for (const op of [20, 30]) { await t.adimaBasla(is, op); await t.adimaSay(is, op, adet); } };

  for (const lotlu of [true, false]) {
    const akis = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    test(`bölünmüş iş (${akis})`, async () => {
      const { hm, yer } = await hazirla(lotlu), u = await t.ustAc(hm, 7, { yer });
      await ilkOperasyon(u);
      await t.bitir(u.is.id, await t.isEmriNo(u.is.id, 10));
      const kol = { ...u.is, id: await t.kolAyir(u.is.id, 3, 30, 2, yer) };
      for (const [e, adet] of [[kol, 3], [u.is, 4]] as const) {
        await t.kolMakinesi(e.id, 20, yer);
        await t.adimaBasla(e, 20);
        await t.adimaSay(e, 20, adet);
        await t.bitir(e.id, await t.isEmriNo(e.id, 20));
      }
      await t.adimaBasla(u.is, 30);
      await t.adimaSay(u.is, 30, 7);
      assert.deepEqual(await urunu(u.mamul), [0, 7, 0]);
      await t.defter();
    });
    test(`dallı rota (${akis})`, async () => {
      const { hm, yer } = await hazirla(lotlu), u = await t.ustAc(hm, 7, { yer, dalli: true });
      await ilkOperasyon(u);
      await bitir(u);
      assert.deepEqual(await urunu(u.mamul), [0, 7, 0]);
      await t.defter();
    });
    test(`aynı lottan iki iş (${akis})`, async () => {
      const { hm, yer } = await hazirla(lotlu), u = await t.ustAc(hm, 7, { yer }), v = await t.ustAc(hm, 7, { yer });
      for (const x of [u, v]) await ilkOperasyon(x);
      for (const x of [v, u]) await bitir(x);
      assert.deepEqual([await urunu(u.mamul), await urunu(v.mamul)], [[0, 7, 0], [0, 7, 0]]);
      await t.defter();
    });
    for (const [karar, beklenen] of [['onay', [4, 3, 0]], ['ret', [2, 3, 2]]] as const) test(`iki lot, biri kararlı, ilk parça ${karar} (${akis})`, async () => {
      const { hm, yer } = await hazirla(lotlu, 4), u = await t.ustAc(hm, 7, { yer });
      await ilkOperasyon(u, karar);
      await bitir(u);
      assert.deepEqual(await urunu(u.mamul), beklenen);
      await t.defter();
    });
    test(`ürünün lotuna açılan uygunsuzluk "Olduğu gibi kullan" ile kapanınca ürün açılır, reddedilen ilk parça kırmızı kalır (${akis})`, async () => {
      const { hm, yer } = await hazirla(lotlu), u = await t.ustAc(hm, 7, { yer });
      await ilkOperasyon(u, 'ret');
      await bitir(u);
      const [l] = await t.sql<{ no: string }>('SELECT p.lot_no AS no FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0 WHERE p.malzeme_id = $1', [u.mamul]), no = `ORN-${String(u.is.id)}`;
      const acilan = await t.kaydet(no, { lot: l!.no });
      assert.equal(acilan.durum, 200, acilan.metin);
      const kapanan = await t.kapat(no, { lot: l!.no }, acilan.surum!, 'Olduğu gibi kullan (müşteri onaylı)');
      assert.equal(kapanan.durum, 200, kapanan.metin);
      assert.deepEqual(await urunu(u.mamul), [5, 0, 2]);
      await t.defter();
    });
  }
});
