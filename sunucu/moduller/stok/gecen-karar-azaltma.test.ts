import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';

// 5401: sayısı ya da hurdası azaltılan adımdan geri dönen parça, önceki adımın kararı o ilerideyken verilmişse o kararla döner. Adetler [serbest, bekleyen, red].
describe('5401 azaltılan sayımın parçası bugünkü kararıyla döner, izlenen rota (gerçek PostgreSQL)', () => {
  const { ac, adimaSay, alindi, denge, gecir, girisleri, gonder, hurdaSay, istasyon, karisik, kararVer, lotun, o, statu, urunu, yer, yerdeki } = gecenKararOrtami('stok_gecen_azaltma');

  test('karar verilmeden azaltılan: önce serbest ürün düşer, dönen parça yazıldığı hâldedir', async () => {
    const e = await karisik();
    await adimaSay(e, 20, 5);
    await adimaSay(e, 20, -2);
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[2, 2, 0], [1, 2, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[2, 0, 2], [1, 0, 2]]);
    await denge();
  });
  test('karar beklerken geçmiş parça onaydan sonra serbest, retten sonra kırmızı döner', async () => {
    for (const [ne, op10] of [['onay', [7, 0, 0]], ['ret', [3, 0, 4]]] as const) {
      const e = await karisik();
      await adimaSay(e, 20, 5);
      await kararVer(e, 10, ne);
      await adimaSay(e, 20, -5);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [op10, [0, 0, 0]], ne);
    }
    await denge();
  });
  test('dönen parçanın kararı kalitenin hareketidir, sayımın öteki hareketleri sayımın kalır', async () => {
    const GERI = ['geri_alma', 'terminal'], KALITE = ['transfer', 'kalite'], DONUS = ['transfer', 'terminal'];
    // Ara adımda parça OP 20'nin de kararını beklerken OP 10 onaylanır: onay parçada görünmez, dönünce yazılır.
    for (const [adimlar, bekler, beklenen] of [[2, false, [GERI, GERI, GERI, KALITE, GERI]], [4, true, [DONUS, DONUS, KALITE]]] as const) {
      const e = await karisik({ adimlar });
      await adimaSay(e, 20, 5, bekler);
      await kararVer(e, 10, 'onay');
      const son = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_hareketi'))!.id;
      await adimaSay(e, 20, -5, bekler);
      const yazilan = await o().vt.sorgu<{ tur: string; akis: string | null }>(
        'SELECT h.tur, f.akis FROM stok_hareketi h JOIN stok_hareket_fisi_satiri s ON s.hareket_id = h.id JOIN stok_hareket_fisi f ON f.id = s.fis_id WHERE h.id > $1 ORDER BY h.id', [son]);
      assert.deepEqual(yazilan.map((h) => [h.tur, h.akis]), beklenen, `${String(adimlar)} adımlı`);
    }
  });
  test('kararı sonra verilen: bütünüyle azaltılan parça bekler döner, önceki adımın kararı hepsine işler', async () => {
    const e = await karisik();
    await adimaSay(e, 20, 5);
    await adimaSay(e, 20, -5);
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[3, 4, 0], [0, 0, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await lotun(e.parti), [3, 0, 4]);
    await denge();
  });
  test('kısmen azaltılan bekleyen giriş neyi beklediğini korur', async () => {
    const e = await karisik();
    await adimaSay(e, 20, 5);
    await adimaSay(e, 20, -4);
    assert.deepEqual(await girisleri(e), [['karar_bekliyor', 1, 'önceki adımın kararını bekler']]);
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[3, 3, 0], [0, 1, 0]]);
    await kararVer(e, 10, 'onay');
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[6, 0, 0], [1, 0, 0]]);
    await denge();
  });
  test('kendi kararını bekleyen son adımın sayımı azaltılınca önceki adımın verdiği karar geçerlidir', async () => {
    for (const [ne, op10] of [['onay', [7, 0, 0]], ['ret', [3, 0, 4]], [null, [3, 4, 0]]] as const) {
      const e = await karisik();
      await adimaSay(e, 20, 5, true);
      if (ne !== null) await kararVer(e, 10, ne);
      await adimaSay(e, 20, -5, true);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [op10, [0, 0, 0]], String(ne));
    }
    await denge();
  });
  test('ara adımda da: kendi kararını beklerken azaltılan sayımın parçası önceki adımda karar beklemeye dönmez', async () => {
    for (const [ne, op10] of [['onay', [7, 0, 0]], ['ret', [3, 0, 4]], [null, [3, 4, 0]]] as const) {
      const e = await karisik({ adimlar: 4 });
      await adimaSay(e, 20, 5, true);
      if (ne !== null) await kararVer(e, 10, ne);
      await adimaSay(e, 20, -5, true);
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [op10, [0, 0, 0]], String(ne));
    }
    await denge();
  });
  test('hurda düzeltilince parça bugünkü kararıyla geri gelir', async () => {
    for (const [ne, op10] of [['onay', [7, 0, 0]], ['ret', [3, 0, 4]], [null, [3, 4, 0]]] as const) {
      const e = await karisik();
      await adimaSay(e, 20, 3);
      await hurdaSay(e, 20, 2);
      if (ne !== null) await kararVer(e, 10, ne);
      await hurdaSay(e, 20, -2);
      await adimaSay(e, 20, -3);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [op10, [0, 0, 0]], String(ne));
    }
    await denge();
  });
  // Sayım hesabı önce sağlam parçanın ilerlediğini varsayar; istasyonda yalnız bekleyen duruyorsa ilerleyen odur, bunu stok bilir.
  const yalnizBekleyeniGecir = async (adimlar: 2 | 4 = 2): Promise<Awaited<ReturnType<typeof ac>>> => {
    const e = await ac({ adimlar });
    await adimaSay(e, 10, 1);
    await adimaSay(e, 10, 1, true);
    await gecir(e, 1, 'karar_bekliyor');
    return e;
  };
  test('sağlam parça geride kalmışken ilerleyen bekleyen parça, sayımı azaltılınca kendi kararıyla döner', async () => {
    for (const [ne, op10] of [['onay', [2, 0, 0]], ['ret', [1, 0, 1]], [null, [1, 1, 0]]] as const) {
      const e = await yalnizBekleyeniGecir();
      await adimaSay(e, 20, 1);
      if (ne !== null) await kararVer(e, 10, ne);
      await adimaSay(e, 20, -1);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [op10, [0, 0, 0]], String(ne));
    }
    await denge();
  });
  test('sağlam parça geride kalmışken ilerleyen, ara adımda kendi kararını da bekleyen parça azaltılınca önceki adımın kararıyla döner', async () => {
    for (const [ne, op10] of [['onay', [2, 0, 0]], ['ret', [1, 0, 1]], [null, [1, 1, 0]]] as const) {
      const e = await yalnizBekleyeniGecir(4);
      await adimaSay(e, 20, 1, true);
      if (ne !== null) await kararVer(e, 10, ne);
      await adimaSay(e, 20, -1, true);
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [op10, [0, 0, 0]], String(ne));
    }
    await denge();
  });
  test('sağlam parça geride kalmışken hurdaya çıkan bekleyen parça, hurdası düzeltilince kendi kararıyla döner', async () => {
    for (const [ne, op10] of [['onay', [2, 0, 0]], ['ret', [1, 0, 1]], [null, [1, 1, 0]]] as const) {
      const e = await yalnizBekleyeniGecir();
      await hurdaSay(e, 20, 1);
      if (ne !== null) await kararVer(e, 10, ne);
      await hurdaSay(e, 20, -1);
      assert.deepEqual(await lotun(e.parti), op10, String(ne));
    }
    await denge();
  });
  test('son adımın onayından bekler kalan sağlam ürünü, hurda düzeltilince ortaya çıkarsa son karar çözer', async () => {
    for (const [ne, op10, urun] of [['onay', [1, 0, 0], [2, 0, 0]], ['ret', [0, 0, 1], [0, 0, 2]]] as const) {
      const e = await ac({ op30: await istasyon('talasli'), opler: [10, 20, 30] });
      await adimaSay(e, 10, 1);
      await adimaSay(e, 10, 2, true);
      await gecir(e, 2, 'karar_bekliyor');
      await hurdaSay(e, 20, 1);
      await gecir(e, 1);
      await adimaSay(e, 20, 2);
      // Yanlış girilip geri alınan sayım, eski sürümün tek kalitedeki girişi sanılmaz.
      await adimaSay(e, 30, 2, true);
      await adimaSay(e, 30, -2, true);
      await adimaSay(e, 30, 2, true);
      // Hurdaya çıkanın sağlam mı bekleyen mi olduğunu sayım bilmez.
      assert.match(await kararVer(e, 30, 'onay'), /^2 adet başka adımın kararını da bekliyor \(OP 10\)/);
      await hurdaSay(e, 20, -1);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 1, 0], [0, 2, 0]]);
      const uyari = await kararVer(e, 10, ne);
      assert.deepEqual([await lotun(e.parti), await urunu(e)], [op10, urun], ne);
      assert.equal(uyari.includes('1 adet ürün daha kırmızıya alındı: reddedilen o olabilir'), ne === 'ret', uyari);
    }
    await denge();
  });
  test('iki adımın reddi: azaltılan iki üründen reddedilmişi kırmızı, sağlamı serbest döner', async () => {
    const op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30] });
    const sonaGonder = async (adet: number, kaliteDurumu: 'serbest' | 'karar_bekliyor'): Promise<void> =>
      alindi(await gonder({ ...e, ist: yer.freze }, adet, { statuId: statu.get(20)!, hedef: { istasyonId: op30.id }, kaliteDurumu }), adet);
    await adimaSay(e, 10, 4);
    await adimaSay(e, 10, 2, true);
    await gecir(e, 4);
    await gecir(e, 2, 'karar_bekliyor');
    await adimaSay(e, 20, 6);
    await sonaGonder(1, 'serbest');
    await sonaGonder(1, 'karar_bekliyor');
    await adimaSay(e, 30, 2);
    await kararVer(e, 10, 'ret');
    assert.deepEqual([await lotun(e.parti, 20), await urunu(e)], [[3, 0, 1], [1, 0, 1]]);
    await sonaGonder(3, 'serbest');
    await adimaSay(e, 30, 3, true);
    await kararVer(e, 30, 'ret');
    assert.deepEqual([await lotun(e.parti, 20), await urunu(e)], [[0, 0, 1], [1, 0, 4]]);
    await adimaSay(e, 30, -2);
    assert.deepEqual([await lotun(e.parti, 20), await urunu(e)], [[1, 0, 2], [0, 0, 3]]);
    await denge();
  });
  test('iki karar açıkken, bekleyen parçanın biri ilerlemişse azaltılan bekleyen sayım yerinde bekleyeni geri alır, serbest parçaya dokunmaz', async () => {
    // Teslim kaydı yok: sonraki adımların girdisi lotsuz eksiden düşer. OP 20'nin bekleyen dördünden biri OP 30'da sayılmıştır.
    for (const sira of [[[10, 'ret'], [20, 'onay']], [[20, 'onay'], [10, 'ret']]] as const) {
      const op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30] });
      const yerler = [e.ist.konum, yer.freze.konum, op30.konum];
      const hali = async () => [await yerdeki(yerler, 10), await yerdeki(yerler, 20), await urunu(e)];
      for (const [op, adet, bekler] of [[10, 4], [20, 3], [20, 1, true], [30, 4], [10, 3, true], [20, 3, true]] as const) await adimaSay(e, op, adet, bekler === true);
      await adimaSay(e, 20, -1, true);
      assert.deepEqual(await hali(), [[0, 1, 0], [0, 2, 0], [3, 1, 0]], 'azaltınca');
      for (const [op, ne] of sira) await kararVer(e, op, ne);
      assert.deepEqual(await hali(), [[0, 0, 1], [0, 0, 2], [4, 0, 0]], JSON.stringify(sira));
    }
    await denge();
  });
  test('reddedilmişken ilerlemiş parça, son adımın reddi bütün ürünü kırmızıya aldıktan sonra da reddedilmiş döner', async () => {
    const e = await ac({ adimlar: 2 });
    await adimaSay(e, 10, 3, true);
    await kararVer(e, 10, 'ret');
    await gecir(e, 3, 'red');
    await adimaSay(e, 20, 3);
    await adimaSay(e, 10, 4);
    await gecir(e, 4);
    await adimaSay(e, 20, 4, true);
    await kararVer(e, 20, 'ret');
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 0, 0], [0, 0, 7]]);
    // Azaltılan, adımın sağlam saydığıdır: OP 10'un reddettikleri.
    await adimaSay(e, 20, -2);
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 0, 2], [0, 0, 5]]);
    await denge();
  });
  test('biri sağlam biri bekleyen iki hurdadan biri geri alınınca dönen bekleyendir, kararı onu bulur', async () => {
    const e = await yalnizBekleyeniGecir();
    await adimaSay(e, 10, 1);
    await hurdaSay(e, 20, 1);
    await gecir(e, 1);
    await hurdaSay(e, 20, 1);
    assert.deepEqual(await lotun(e.parti), [1, 0, 0]);
    await hurdaSay(e, 20, -1);
    assert.deepEqual(await lotun(e.parti), [1, 1, 0]);
    assert.doesNotMatch(await kararVer(e, 10, 'ret'), /bulunamadı/);
    assert.deepEqual(await lotun(e.parti), [1, 0, 1]);
    await denge();
  });
  test('reddedilenlerin hepsi yerinde bulunmuşken düzeltilen hurdanın parçası serbest döner, karar beklemez', async () => {
    for (const once of [true, false]) {
      const e = await ac();
      await adimaSay(e, 10, 4);
      await adimaSay(e, 10, 4, true);
      await gecir(e, 4);
      await adimaSay(e, 20, 8, true);
      await adimaSay(e, 20, -2, true);
      await hurdaSay(e, 20, 1);
      await kararVer(e, 10, 'ret');
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 0, 1], [0, 3, 3]]);
      if (once) await hurdaSay(e, 20, -1);
      await kararVer(e, 20, 'onay');
      if (!once) await hurdaSay(e, 20, -1);
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[1, 0, 1], [3, 0, 3]], once ? 'OP 20 kararından önce' : 'sonra');
    }
    await denge();
  });
  test('adımın saydığından hurdaya çıkmış bekleyen parça, sayı azaltılınca yerine kendi kararıyla konur', async () => {
    for (const [ne, once, sonra] of [['onay', [4, 0, 0], [3, 0, 0]], ['ret', [0, 0, 4], [0, 0, 3]], [null, [0, 4, 0], [0, 3, 0]]] as const) {
      const e = await ac();
      await adimaSay(e, 10, 4, true);
      await gecir(e, 4, 'karar_bekliyor');
      await adimaSay(e, 20, 4);
      await hurdaSay(e, 20, 1);
      if (ne !== null) await kararVer(e, 10, ne);
      assert.deepEqual(await lotun(e.parti, 20), once, String(ne));
      await adimaSay(e, 20, -1);
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 0, 0], sonra], String(ne));
    }
    await denge();
  });
  test('ara adımın sağlamı azaltılınca, adımda kendi kararını bekleyen de varken, önceki adımın kararını bekleyen parça serbest dönmez', async () => {
    const e = await ac({ adimlar: 4 });
    await adimaSay(e, 10, 2, true);
    await gecir(e, 2, 'karar_bekliyor');
    await adimaSay(e, 20, 2);
    await adimaSay(e, 10, 1);
    await gecir(e, 1);
    await adimaSay(e, 20, 1, true);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 0, 0], [0, 3, 0]]);
    await adimaSay(e, 20, -1);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 1, 0], [0, 2, 0]]);
    await kararVer(e, 10, 'onay');
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[1, 0, 0], [1, 1, 0]]);
    await denge();
  });
});
