import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';

// 5386: işe katılmış kolun kararı, kolun parçasını işin adımlarında, ürününde ve yolda bulur. Adetler [serbest, bekleyen, kırmızı].
describe('5386 katılmış kolun geç kalan kararı (gerçek PostgreSQL)', () => {
  const {
    adimaSay, adimiBitir, alindi, denge, gonder, halleri, istasyon, kararVer, katil, katildigi, katilmis, kolu, o, op10Bitmis, sayimi, statu, urunu, ustEmir, yer, yerdeki, yurut,
  } = kolKarariOrtami('stok_gecen_kol');
  const ikisi = [['onay', 'serbest'], ['ret', 'kırmızı']] as const;
  // 3 parçanın kararı: onayda [3,0,0], rette [0,0,3].
  const cevrilen = (ne: 'onay' | 'ret', serbest: number, adet: number): number[] => (ne === 'onay' ? [serbest + adet, 0, 0] : [serbest, 0, adet]);

  for (const [ne, hal] of ikisi) {
    test(`K2: OP 30 sayılmadan ${ne}: kolun OP 20 de duran 3 parçası ${hal} olur, sayım satırı kolundur`, async () => {
      const { e, kol } = await katilmis();
      assert.deepEqual(await halleri(e), [[17, 3, 0], [0, 0, 0]]);
      assert.equal(await kararVer(kol, 20, ne), '');
      assert.deepEqual(await halleri(e), [cevrilen(ne, 17, 3), [0, 0, 0]]);
      assert.deepEqual([await sayimi(kol, 20), await sayimi(e, 20)], [ne === 'onay' ? [8, 0, 0] : [5, 0, 3], [12, 0, 0]]);
      await denge();
    });
    test(`K3: OP 30 19 saydıktan sonra ${ne}: 1'i OP 20 de, 2'si üründe ${hal} olur`, async () => {
      const { e, kol } = await katilmis();
      await adimaSay(e, 30, 19);
      assert.deepEqual(await halleri(e), [[0, 1, 0], [17, 2, 0]]);
      assert.equal(await kararVer(kol, 20, ne), ne === 'onay' ? '' : '2 adet sonraki adıma geçmişti; orada kırmızıya alındı.');
      assert.deepEqual(await halleri(e), [cevrilen(ne, 0, 1), cevrilen(ne, 17, 2)]);
      await denge();
    });
    test(`K4: OP 30 20'sini saydıktan sonra ${ne}: 3 ürün ${hal} olur`, async () => {
      const { e, kol } = await katilmis();
      await adimaSay(e, 30, 20);
      assert.deepEqual(await urunu(e), [17, 3, 0]);
      await kararVer(kol, 20, ne);
      assert.deepEqual(await urunu(e), cevrilen(ne, 17, 3));
      await denge();
    });
    test(`K5: parça OP 30'un başka istasyonuna teslim edilip 19'u sayıldıktan sonra ${ne}: orada duran 1'i de ${hal} olur`, async () => {
      const op30 = await istasyon('talasli'), { e, kol } = await katilmis({ op30 });
      const gecir = async (adet: number, g: { kaliteDurumu?: 'karar_bekliyor' } = {}) => gonder(e, adet, { statuId: statu.get(20)!, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: op30.id }, ...g });
      await alindi(await gecir(17), 17);
      await alindi(await gecir(3, { kaliteDurumu: 'karar_bekliyor' }), 3);
      await adimaSay(e, 30, 19);
      assert.deepEqual(await halleri(e), [[0, 1, 0], [17, 2, 0]]);
      await kararVer(kol, 20, ne);
      assert.deepEqual(await halleri(e), [cevrilen(ne, 0, 1), cevrilen(ne, 17, 2)]);
      await denge();
    });
    test(`K5: kolun 3 parçası OP 30'un istasyonuna yoldayken ${ne}: teslim alınınca ${hal} gelir`, async () => {
      const op30 = await istasyon('talasli'), { e, kol } = await katilmis({ op30 });
      const t = await gonder(e, 3, { statuId: statu.get(20)!, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: op30.id }, kaliteDurumu: 'karar_bekliyor' });
      await kararVer(kol, 20, ne);
      assert.deepEqual(await halleri(e), [cevrilen(ne, 17, 3), [0, 0, 0]]);
      await alindi({ ...t, surum: t.surum + 1 }, 3);
      assert.deepEqual(await halleri(e), [cevrilen(ne, 17, 3), [0, 0, 0]]);
      await denge();
    });
  }
  test("K23: işte karşılığı olmayan adımı yapmış kolun kararı kendi adımında duranı çevirir, ilerlemiş parçayı bulamadığını söyler", async () => {
    for (const [ne] of ikisi) for (const [sayilan, duran, urun, uyari] of [[0, 3, 0, ''], [19, 1, 17, '2 adet stokta bulunamadı; karar o parçalara işlenmedi.']] as const) {
      const e = await op10Bitmis(), k = await kolu(e, 8), serbest = sayilan === 0 ? 17 : 0, bekleyen = 3 - duran;
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = (SELECT max(t.id) FROM istasyonlar_operasyon_tipi t WHERE t.id <> operasyon_tipi_id) WHERE uretim_emri_id = $1 AND op_no = 20', [k.id]);
      await yurut({ e, k }, 'k20bas k20+5 k20?+3 k20bit e20bas e20+12 e20bit e30bas');
      if (sayilan > 0) await adimaSay(e, 30, sayilan);
      assert.notEqual(await katildigi(k), null);
      assert.deepEqual(await halleri(e), [[serbest, duran, 0], [urun, bekleyen, 0]]);
      assert.equal(await kararVer(k, 20, ne), uyari);
      assert.deepEqual(await halleri(e), [cevrilen(ne, serbest, duran), [urun, bekleyen, 0]]);
      await denge();
    }
  });
  test("K9: işin OP 20'sinde 4, kolun OP 20'sinde 3 parça bekler: her karar kendi satırının adedi kadar işler, sırası sonucu değiştirmez", async () => {
    for (const ilk of ['e', 'k'] as const) {
      const e = await op10Bitmis(), k = await kolu(e, 8), kim = { e, k };
      await yurut(kim, 'k20bas k20+5 k20?+3 k20bit e20bas e20+8 e20?+4 e20bit e30bas e30+20');
      assert.notEqual(await katildigi(k), null);
      assert.deepEqual(await urunu(e), [13, 7, 0]);
      await yurut(kim, ilk === 'e' ? 'e20onay' : 'k20ret');
      assert.deepEqual(await urunu(e), ilk === 'e' ? [17, 3, 0] : [13, 4, 3]);
      await yurut(kim, ilk === 'e' ? 'k20ret' : 'e20onay');
      assert.deepEqual(await urunu(e), [17, 0, 3]);
      await denge();
    }
  });
  test("K10: OP 30'un kararı da beklenirken: kolun parçası iki kararı da almadan serbest kalmaz, reddi hangi sırada gelirse gelsin kırmızı kalır", async () => {
    for (const [sira, haller] of [
      ['e30onay k20ret', [[17, 3, 0], [17, 0, 3]]], ['k20ret e30onay', [[0, 17, 3], [17, 0, 3]]], ['e30ret k20onay', [[0, 0, 20], [0, 0, 20]]],
      ['e30onay k20onay', [[17, 3, 0], [20, 0, 0]]], ['k20onay e30onay', [[0, 20, 0], [20, 0, 0]]],
    ] as const) {
      const { e, kol: k } = await katilmis();
      await adimaSay(e, 30, 20, true);
      assert.deepEqual(await urunu(e), [0, 20, 0]);
      for (const [i, karar] of sira.split(' ').entries()) {
        await yurut({ e, k }, karar);
        assert.deepEqual(await urunu(e), haller[i], `${sira}, ${String(i + 1)}. karar`);
      }
      await denge();
    }
  });
  test('K13: kolun kolu: iç içe katılan kolun kararı parçasını en üstteki işin ürününde bulur', async () => {
    for (const [ne] of ikisi) {
      const e = await op10Bitmis({ adimlar: 4 }), k = await kolu(e, 8, 40), l = await kolu(k, 4), kim = { e, k, l };
      await yurut(kim, 'l20bas l20+1 l20?+3');
      await katil(l, 20);
      await yurut(kim, 'k20bas k20+4 k20bit k30bas k30+8');
      await katil(k, 30);
      assert.deepEqual([await katildigi(l), await katildigi(k)], [k.id, e.id]);
      await yurut(kim, 'e20bas e20+12 e20bit e30bas e30+12 e30bit e40bas e40+19');
      assert.deepEqual(await halleri(e, 30), [[0, 1, 0], [17, 2, 0]]);
      await kararVer(l, 20, ne);
      assert.deepEqual(await halleri(e, 30), [cevrilen(ne, 0, 1), cevrilen(ne, 17, 2)]);
      await denge();
    }
  });
  test("K15: reddedilmiş kol parçası, OP 30'un sayısı geri alınınca OP 20'ye kırmızı döner; yeniden sayılınca ürün yine kırmızıdır", async () => {
    const { e, kol: k } = await katilmis(), kim = { e, k };
    await yurut(kim, 'e30+20 k20ret');
    assert.deepEqual(await halleri(e), [[0, 0, 0], [17, 0, 3]]);
    await yurut(kim, 'e30-20');
    assert.deepEqual(await halleri(e), [[17, 0, 3], [0, 0, 0]]);
    await yurut(kim, 'e30+20');
    assert.deepEqual(await halleri(e), [[0, 0, 0], [17, 0, 3]]);
    await denge();
  });
  test("K15b: karar verilmeden OP 30'un sayısı geri alınınca kolun parçası OP 20'ye bekler döner; ret onu orada bulur", async () => {
    const { e, kol: k } = await katilmis(), kim = { e, k };
    await yurut(kim, 'e30+20 e30-20');
    assert.deepEqual(await halleri(e), [[17, 3, 0], [0, 0, 0]]);
    await yurut(kim, 'k20ret');
    assert.deepEqual(await halleri(e), [[17, 0, 3], [0, 0, 0]]);
    await denge();
  });
  test("K16: OP 30'un hurdası kolun bekleyenini de götürebilir: sayımdan önceki hurda serbestten, sonraki duran bekleyenden düşer", async () => {
    for (const [sira, once, sonra] of [['e30+19 e30!1', [17, 2, 0], [17, 0, 2]], ['e30!1 e30+19', [16, 3, 0], [16, 0, 3]]] as const) {
      const { e, kol: k } = await katilmis(), kim = { e, k };
      await yurut(kim, sira);
      assert.deepEqual(await urunu(e), once, sira);
      await yurut(kim, 'k20ret');
      assert.deepEqual(await halleri(e), [[0, 0, 0], sonra], sira);
      await denge();
    }
  });
  test("K17: OP 30'un istasyonunda teslim almadan sayılınca kolun bekleyeni durduğu yerden alınır, üründe yine bekler; ret onu kırmızı yapar", async () => {
    const op30 = await istasyon('talasli'), { e, kol } = await katilmis({ op30 }), yerler = () => Promise.all([yer.freze.konum, op30.konum].map((k) => yerdeki([k], 20)));
    await adimaSay(e, 30, 20);
    assert.deepEqual([await yerler(), await urunu(e)], [[[17, 0, 0], [-17, 0, 0]], [17, 3, 0]]);
    await kararVer(kol, 20, 'ret');
    assert.deepEqual([await yerler(), await urunu(e)], [[[17, 0, 0], [-17, 0, 0]], [17, 0, 3]]);
    await denge();
  });
  test('K25: kolun onayıyla serbest kalan ürün, işin beslediği üst emre ayrılır', async () => {
    const e = await op10Bitmis({ adimlar: 4 }), k = await kolu(e, 8), kim = { e, k };
    await yurut(kim, 'k20bas k20+5 k20?+3');
    await katil(k, 20);
    const ayrilan = await ustEmir(e, 20);
    await yurut(kim, 'e20bas e20+12 e20bit e30bas e30+20 e30bit e40bas e40+20');
    assert.deepEqual([await urunu(e), await ayrilan()], [[17, 3, 0], 17]);
    await kararVer(k, 20, 'onay');
    assert.deepEqual([await urunu(e), await ayrilan()], [[20, 0, 0], 20]);
    await denge();
  });
  test('K26: iki kol aynı işe katıldı: her kolun kararı yalnız kendi parçasını çevirir', async () => {
    const e = await op10Bitmis(), a = await kolu(e, 6), b = await kolu(e, 6), kim = { e, a, b };
    await yurut(kim, 'a20bas a20+4 a20?+2');
    await katil(a, 20);
    await yurut(kim, 'b20bas b20+3 b20?+3');
    await katil(b, 20);
    await yurut(kim, 'e20bas e20+8 e20bit e30bas e30+20');
    assert.deepEqual(await urunu(e), [15, 5, 0]);
    await yurut(kim, 'a20ret');
    assert.deepEqual(await urunu(e), [15, 3, 2]);
    await yurut(kim, 'b20onay');
    assert.deepEqual(await urunu(e), [18, 0, 2]);
    await adimiBitir(e, 30);
    await denge();
  });
});
