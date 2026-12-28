import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';

// 5401: son adımın ürünü, giren parçanın hâline göre bölünerek girer. Adetler [serbest, bekleyen, red].
describe('5401 son adımda ürünün girişi, izlenen rota (gerçek PostgreSQL)', () => {
  const { ac, adimaBasla, adimaSay, alindi, denge, ekle, gecir, girisleri, gonder, istasyon, karisik, kararVer, kart, lotun, makineEkle, o, statu, urunu, ustEmir, uyariyla, yer } = gecenKararOrtami('stok_gecen_urun');

  test('G5b: 3 sağlam 2 bekleyen parçadan 5 ürün: 3\'ü serbest, 2\'si bekler; OP 10 kararı 2\'yi bulur', async () => {
    for (const [ne, sonuc, op10] of [['ret', [3, 0, 2], [0, 0, 2]], ['onay', [5, 0, 0], [2, 0, 0]]] as const) {
      const e = await karisik();
      await adimaSay(e, 20, 5);
      assert.deepEqual(await girisleri(e), [['serbest', 3, ''], ['karar_bekliyor', 2, 'önceki adımın kararını bekler']]);
      assert.deepEqual(await urunu(e), [3, 2, 0]);
      assert.equal(await kararVer(e, 10, ne), ne === 'ret' ? '2 adet sonraki adıma geçmişti; orada kırmızıya alındı.' : '');
      assert.deepEqual([await urunu(e), await lotun(e.parti)], [sonuc, op10], ne);
    }
    await denge();
  });
  test('G5c: karar sayımdan önce verilmişse reddedilen parçadan çıkan ürün kırmızı, sağlamdan çıkan serbest girer', async () => {
    const e = await karisik();
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 20, 5);
    assert.deepEqual(await girisleri(e), [['serbest', 3, ''], ['red', 2, '']]);
    await denge();
  });
  test('son adım da ilk parça isterse ürünün hepsi onun kararını bekler; reddedilmiş parçadan çıkan baştan kırmızıdır', async () => {
    const e = await karisik();
    await adimaSay(e, 20, 5, true);
    assert.deepEqual(await girisleri(e), [['karar_bekliyor', 5, '']]);
    assert.equal(await kararVer(e, 20, 'onay'), '2 adet başka adımın kararını da bekliyor (OP 10); o karar verilince serbest olur.');
    assert.deepEqual(await urunu(e), [3, 2, 0]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await urunu(e), [3, 0, 2]);
    const s = await karisik();
    await kararVer(s, 10, 'ret');
    await adimaSay(s, 20, 5, true);
    assert.deepEqual(await girisleri(s), [['karar_bekliyor', 3, ''], ['red', 2, 'kararını bekler']]);
    await kararVer(s, 20, 'onay');
    assert.deepEqual(await urunu(s), [3, 0, 2]);
    await denge();
  });
  test('sayı azaltılınca önce kararını almış giriş geri alınır; hâlâ bekleyen giriş sonraki kararını bulur', async () => {
    for (const [ne, sonuc] of [['onay', [4, 0, 0]], ['ret', [0, 0, 4]]] as const) {
      const e = await ac({ adimlar: 2 }), parti = async (n: number): Promise<void> => { await adimaSay(e, 10, n, true); await gecir(e, n, 'karar_bekliyor'); await adimaSay(e, 20, n); };
      await parti(3);
      await kararVer(e, 10, 'onay');
      await parti(4);
      await adimaSay(e, 20, -3);
      assert.deepEqual([await urunu(e), await girisleri(e)], [[0, 4, 0], [['karar_bekliyor', 4, 'önceki adımın kararını bekler']]]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await urunu(e), sonuc, ne);
    }
    await denge();
  });
  test('G26: bekler giren ürün üst emre ancak onaylanınca ayrılır, reddedilen ayrılmaz', async () => {
    for (const [ne, sonuc, ayrilmis] of [['onay', [3, 0, 0], 2], ['ret', [1, 0, 2], 1]] as const) {
      const op30 = await istasyon('talasli'), e = await ac({ adimlar: 4, op30, opler: [10, 20, 30] }), ayrilan = await ustEmir(e, 2);
      await adimaSay(e, 10, 1);
      await adimaSay(e, 10, 4, true);
      await gecir(e, 1);
      await gecir(e, 4, 'karar_bekliyor');
      await adimaSay(e, 20, 5);
      for (const [adet, kaliteDurumu] of [[1, 'serbest'], [4, 'karar_bekliyor']] as const) {
        await alindi(await gonder({ ...e, ist: yer.freze }, adet, { statuId: statu.get(20)!, hedef: { istasyonId: op30.id }, kaliteDurumu }), adet);
      }
      await adimaSay(e, 30, 5);
      // OP 40, OP 20 sürerken başlar; makineleri ayrıdır.
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 40', [e.id, await makineEkle(yer.freze.id)]);
      await adimaBasla(e, 40);
      await adimaSay(e, 40, 3);
      assert.deepEqual([await urunu(e), await ayrilan()], [[1, 2, 0], 1]);
      await kararVer(e, 10, ne);
      assert.deepEqual([await urunu(e), await ayrilan()], [sonuc, ayrilmis], ne);
    }
    await denge();
  });
  test('ara adımın çıktısı ayrı kartsa (yarı mamul) karar parçayı o kartta ve üründe bulur; sayısı azaltılan bugünkü hâliyle döner', async () => {
    const ara = await kart('hammadde');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.opNo === 20 ? ara : null));
    try {
      for (const [ne, araki, sonra, donen] of [['onay', [2, 0, 0], [3, 0, 0], [5, 0, 0]], ['ret', [1, 0, 1], [2, 0, 1], [3, 0, 2]]] as const) {
        const op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30] });
        // Emrin lotlarında: ara kart, son adımın ürünü.
        const cikanlar = async (): Promise<number[][]> => {
          const l = await o().vt.sorgu<{ ara: boolean; q: string; m: number }>('SELECT b.malzeme_id = $2 AS ara, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 GROUP BY 1, 2', [e.id, ara]);
          return [true, false].map((x) => ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((y) => y.ara === x && y.q === q)?.m ?? 0));
        };
        await adimaSay(e, 10, 3);
        await adimaSay(e, 10, 4, true);
        await gecir(e, 3);
        await gecir(e, 2, 'karar_bekliyor');
        await adimaSay(e, 20, 5);
        assert.deepEqual(await cikanlar(), [[3, 2, 0], [0, 0, 0]]);
        for (const [adet, kaliteDurumu] of [[2, 'serbest'], [1, 'karar_bekliyor']] as const) {
          const parti = await ekle('SELECT parti_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3 AND miktar > 0', [ara, yer.freze.konum, kaliteDurumu]);
          await alindi(await gonder({ ...e, ist: yer.freze, parti }, adet, { malzemeId: ara, statuId: null, uretimEmriId: undefined, hedef: { istasyonId: op30.id }, kaliteDurumu }), adet);
        }
        await adimaSay(e, 30, 3);
        assert.deepEqual(await cikanlar(), [[1, 1, 0], [2, 1, 0]]);
        await kararVer(e, 10, ne);
        assert.deepEqual(await cikanlar(), [araki, sonra], ne);
        await adimaSay(e, 30, -3);
        assert.deepEqual(await cikanlar(), [donen, [0, 0, 0]], `${ne}: azaltılınca`);
      }
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
    await denge();
  });
  test('sayana kaç adedin önceki adımın kararını beklediği, kaçının orada reddedildiği söylenir; ara adımda da, son adımda da', async () => {
    for (const rota of [{ adimlar: 2 }, {}] as const) {
      const bekleyen = await karisik(rota), reddedilen = await karisik(rota);
      await kararVer(reddedilen, 10, 'ret');
      assert.deepEqual(await uyariyla(async () => [await adimaSay(bekleyen, 20, 5), await adimaSay(reddedilen, 20, 5)]),
        ['2 adet önceki adımın kararını bekliyor.', '2 adet önceki adımda reddedildi, kırmızı girdi.']);
      assert.equal(await adimaSay(await karisik(rota), 20, 5), null, 'uyarı kapalıyken söylenmez');
    }
    await denge();
  });
});
