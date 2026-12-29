import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { yenidenSunulanLotuKabulEt } from './disari.ts';
import { emirBirlestiYansit } from './servis.ts';
import { partiKaliteDurumuYap } from './servis/hareket.ts';
import { LOT_REDDI_BASKA_LOT, LOT_REDDI_NCR_LOT } from './servis/lot-reddi.ts';
import { lotReddiOrtami, type Emir } from './lot-reddi-ortak.test.ts';

// 4816: reddedilen lot ayıklanıp yeniden sunulur ve kabul edilir. Veriler uydurmadır (ORN-).
describe('stok: yeniden sunulan lotun kabulü (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { hm, acikNcr, basla, depo, emir, gider, gonder, hatali, ikiEmir, istek, karar, kilitteBulustur, kisiler, o, op20, ret, satirlar, say, yeniHm } = lotReddiOrtami('stok_lot_yeniden');
  const yeniden = async (e: Emir, adet: number, redler: string[] = ['ORN-LOT']): Promise<{ serbest: string; uyari: string | null }> => {
    const isEmriId = await op20(e);
    return o().vt.tx((db) => yenidenSunulanLotuKabulEt(db, { uretimEmriId: e.id, isEmriId, istasyonId: e.kal.id, kisiId: kisiler.get('yonetici')!, adet: String(adet), lotNo: 'ORN-LOT-Y', redler }));
  };

  test('istasyon sepetinde sahipsiz serbest parça, parçası reddedilen emre yazılmaz', async () => {
    const sepet = async (e: Emir) => (await istek<{ satirlar: { malzemeId: number; uretimEmriId: number | null; miktar: string }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.kal.id)}`)).govde.satirlar
      .filter((r) => r.malzemeId === hm()).map((r) => [r.uretimEmriId, Number(r.miktar)]).sort();
    await yeniHm();
    const a = await emir(5);
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar + 4 WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = 'serbest'", [hm(), a.kal.konum]);
    assert.deepEqual(await sepet(a), [[null, 4], [a.id, 5]]);
    await basla(a);
    assert.equal(await ret(a, 5), '5');
    assert.deepEqual(await sepet(a), [[null, 4], [null, 5]]);
  });

  test('4816: ayıklanıp yeniden sunulan lot kabul edilince kalan parça serbesttir ve serbest sayılır; ayrılan kendi kararını bekler', async () => {
    for (const son of [undefined, true] as const) for (const partiVar of [undefined, true] as const) {
      await yeniHm();
      const e = await emir(10, { ...(son ? { son } : {}), ...(partiVar ? { partiVar } : {}) });
      await basla(e);
      assert.equal(await ret(e, 10), '10');
      const kayit = await hatali(e, 2);
      assert.deepEqual(await yeniden(e, 8), { serbest: '8', uyari: null });
      assert.equal(await satirlar(e.kal), 'hm/10/red=2 hm/10/serbest=8');
      assert.deepEqual(await yeniden(e, 8), { serbest: '0', uyari: null }, 'ikinci kez dönecek parça kalmadı, ayrılana dokunulmaz');
      const cikti = son ? 'urun/-' : 'hm/20';
      await say(e, 8);
      assert.equal(await satirlar(e.kal), `hm/10/red=2 ${cikti}/serbest=8`);
      // Ayrılan 2 parça sonradan kabul edilirse o da serbest biter.
      await karar(kayit, 'kabul');
      assert.equal(await satirlar(e.kal), `${cikti}/serbest=10`);
    }
  });

  test('4816: sayılmış parça da reddedilip dönebilir; kısmi adet kısmi döner', async () => {
    await yeniHm();
    const e = await emir(10);
    await basla(e);
    await say(e, 4);
    assert.equal(await ret(e, 10), '10');
    assert.equal(await satirlar(e.kal), 'hm/10/red=6 hm/20/red=4');
    assert.deepEqual(await yeniden(e, 10), { serbest: '10', uyari: null });
    assert.equal(await satirlar(e.kal), 'hm/10/serbest=6 hm/20/serbest=4');
  });

  test('4816: yalnız bu lotun retleri döner: başka nedenle red, başka lotun ve başka emrin reddi, yoldaki parça değişmez', async () => {
    const y = kisiler.get('yonetici')!;
    await yeniHm();
    const e = await emir(10);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: e.parti, hedef: 'red', aciklama: 'ORN ilk parça reddi', enCok: '1', uretimEmriId: e.id }));
    await basla(e);
    assert.equal(await ret(e, 10), '9');
    assert.deepEqual(await yeniden(e, 10, ['ORN-BASKA']), { serbest: '0', uyari: null }, 'başka lotun ret numarası');
    assert.deepEqual(await yeniden(e, 10, ['ORN-LO']), { serbest: '0', uyari: null }, 'numaranın başı tutması yetmez');
    assert.deepEqual(await yeniden(e, 10), { serbest: '9', uyari: LOT_REDDI_BASKA_LOT }, 'kırmızı kalan söylenir');
    assert.equal(await satirlar(e.kal), 'hm/10/red=1 hm/10/serbest=9');
    const [a, b] = await ikiEmir(true, [10, 5]);
    assert.deepEqual([await ret(a, 10, { lotNo: 'ORN-A' }), await ret(b, 5, { lotNo: 'ORN-B' })], ['10', '5']);
    assert.deepEqual(await yeniden(a, 10, ['ORN-A']), { serbest: '10', uyari: null });
    assert.equal(await satirlar(a.kal), 'hm/10/red=5 hm/10/serbest=10');
    await yeniHm();
    const g = await emir(10);
    await gider(g, 3);
    assert.equal(await ret(g, 10), '7');
    assert.deepEqual(await yeniden(g, 10), { serbest: '7', uyari: null });
  });

  test('4816: art arda ret: kabul bütün önceki retlerin parçasını döndürür; dönen parça yeniden reddedilebilir', async () => {
    await yeniHm();
    const e = await emir(10);
    await basla(e);
    assert.equal(await ret(e, 10, { lotNo: 'ORN-1' }), '10');
    assert.equal(await ret(e, 10, { lotNo: 'ORN-2' }), '0', 'parça zaten red');
    assert.deepEqual(await yeniden(e, 10, ['ORN-1', 'ORN-2']), { serbest: '10', uyari: null });
    assert.equal(await ret(e, 10, { lotNo: 'ORN-3' }), '10');
    assert.deepEqual(await yeniden(e, 10, ['ORN-3']), { serbest: '10', uyari: null });
    assert.equal(await satirlar(e.kal), 'hm/10/serbest=10');
  });

  test('4816: üste katılmış kolun parçası da döner; açık uygunsuzluğu olan lot red kalır ve söylenir', async () => {
    await yeniHm();
    const ust = await emir(5);
    const kol = await emir(3, { ist: ust.ist, kal: ust.kal });
    await o().sahip.sorgu(
      "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 20, birlestigi_emir_id = $2 WHERE id = $1", [kol.id, ust.id]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol.id, hedefEmirId: ust.id, kisiId: kisiler.get('yonetici')! }));
    assert.equal(await ret(ust, 8), '8');
    assert.deepEqual(await yeniden(ust, 8), { serbest: '8', uyari: null });
    await yeniHm();
    const f = await emir(10);
    assert.equal(await ret(f, 10), '10');
    acikNcr.add(f.parti);
    assert.deepEqual(await yeniden(f, 10), { serbest: '0', uyari: LOT_REDDI_NCR_LOT });
    assert.equal(await satirlar(f.kal), 'hm/10/red=10');
  });

  test('4816: reddedilen lottan ayrılan parça karar beklerken ana emir kalan serbest parçasının tamamını gönderir', async () => {
    await yeniHm();
    const x = await emir(20);
    const z = await emir(3);
    await basla(x);
    assert.equal(await ret(x, 10), '10');
    await hatali(x, 4);
    assert.equal((await gonder(x, 11, x.kal, depo)).durum, 400);
    await gider(x, 10);
    await gider(z, 3);
  });

  test('4816: iki emrin aynı satırdaki kabulü birbirini bozmaz', async () => {
    const [a, b] = await ikiEmir(true, [10, 5]);
    assert.deepEqual([await ret(a, 10, { lotNo: 'ORN-A' }), await ret(b, 5, { lotNo: 'ORN-B' })], ['10', '5']);
    const s = await kilitteBulustur<unknown>(() => yeniden(a, 10, ['ORN-A']), () => yeniden(b, 5, ['ORN-B']));
    assert.deepEqual(s, ['tamam', 'tamam']);
    assert.equal(await satirlar(a.kal), 'hm/10/serbest=15');
  });
});
