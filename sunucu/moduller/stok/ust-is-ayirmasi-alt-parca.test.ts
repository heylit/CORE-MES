// 5629 ile 5551: alt işin parçası üst işin partisine geçmişken de ayırma onu izler; lot akışı açık ve kapalı aynıdır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { altParcaOrtami, type Cift } from './alt-parca-ortak.test.ts';
import { partiKaliteDurumuYap } from './servis/hareket.ts';
import { bekleyenEmirler } from './servis/rezerve.ts';

describe('5629 üst işin partisine geçmiş alt parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = altParcaOrtami('stok_ust_alt_parca');
  // Üst işe ayrılan ve onun beklediği.
  const hal = async (c: Cift): Promise<[number, number]> => [
    (await t.hal(c)).ayrilan, Number((await t.tx((db) => bekleyenEmirler(db, c.alt.urun, new Set([c.ust.is.id])))).find((x) => x.uretimEmriId === c.ust.is.id)?.bekleyen ?? 0n) / 1000,
  ];
  const cevir = async (c: Cift, y: { partiId: number; konumId: number }, miktar: number, kaliteDurumu: KaliteDurumu, hedef: KaliteDurumu): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: y.partiId, hedef, aciklama: 'ORN karar', satirlar: [{ konumId: y.konumId, statuId: null, kaliteDurumu, miktar: String(miktar) }] }));
  };
  for (const lotlu of [false, true]) {
    const ad = lotlu ? 'akış açık' : 'akış kapalı';
    test(`${ad}: dördü verilmişken kalan ikisi kırmızıya alınıp kabul edilince üst iş tamamlanır`, async () => {
      for (const kabul of ['serbest', 'sartli'] as const) {
        const c = await t.kur(lotlu), depoda = { partiId: c.alt.parti, konumId: c.alt.konum };
        await t.ver(c, 4);
        const y = (await t.sql<{ konumId: number }>("SELECT konum_id::int AS \"konumId\" FROM stok_bakiye WHERE parti_id = $1 AND miktar = 2 AND kalite_durumu = 'serbest'", [c.alt.parti]))[0]!;
        await cevir(c, { ...depoda, ...y }, 2, 'serbest', 'red');
        assert.deepEqual(await hal(c), [4, 2], kabul);
        await cevir(c, { ...depoda, ...y }, 2, 'red', kabul);
        assert.deepEqual(await hal(c), [6, 0], kabul);
      }
    });
    test(`${ad}: üst işin istasyonunda kırmızıya alınan ayrılı kalır, kabulde fazladan ayrılmaz`, async () => {
      const c = await t.kur(lotlu, { uretilen: 6, adet: 9 });
      await t.ver(c);
      const y = { partiId: lotlu ? (await t.ustLotlari(c))[0]!.parti : c.alt.parti, konumId: c.ust.yer.konum }, once = await hal(c);
      await cevir(c, y, 2, 'serbest', 'red');
      assert.deepEqual(await hal(c), once);
      await cevir(c, y, 2, 'red', 'serbest');
      assert.deepEqual([once, await hal(c)], [[6, 3], [6, 3]]);
    });
    test(`${ad}: verilen parçanın uygunsuzluğunda istasyondaki kırmızı söylenir`, async () => {
      const c = await t.kur(lotlu);
      await t.ver(c);
      const { emirNo } = (await t.sql<{ emirNo: string }>('SELECT emir_no AS "emirNo" FROM uretim_emri WHERE id = $1', [c.ust.is.id]))[0]!;
      const { metin } = await t.ac(`ORN-5629-A${String(lotlu)}`, { lot: (await t.lot(c.alt.parti)).no });
      assert.match(metin, new RegExp(`6 kırmızı ürün ${emirNo} işinin istasyonunda\\.`));
    });
  }
});
