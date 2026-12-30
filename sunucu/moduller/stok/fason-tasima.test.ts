import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { FasonTasiCevabi, FasonTasimaCevabi, IslerCevabi, IstasyonSepetiCevabi, KonumAyrintiCevabi, OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { UrunSevkSatiri } from '../sevkiyat/disari.ts';
import { urunSevkiYansit } from './disari.ts';
import { type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';
import { rezerveyiAsmasin } from './servis/rezerve.ts';
import { teslimEtiketleri } from './servis/teslim-etiketi.ts';

// 5031: fasona gidecek parça sevkiyat alanına, depo ve operatör aynı komutla taşır. Veriler uydurmadır (ORN-).
describe('fasona gidecek parçayı sevkiyat alanına taşıma (gerçek PostgreSQL)', () => {
  const { d, o, ekle, istek, kisiler, uretilen, istasyon, firma, gonder, yerde, istasyonda, denge, oda, rafaKoy } = sartliFasonOrtami('stok_fason_tasima');
  let n = 0;
  let salon: number | null = null;
  const salonAc = async (): Promise<number> => salon ??= await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-TSM', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [kisiler.get('yonetici')!]);
  const ciz = async (konumId: number): Promise<number> => {
    const alanId = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [await salonAc()]);
    await o().sahip.sorgu('UPDATE stok_konum SET atolye_alan_id = $2 WHERE id = $1', [konumId, alanId]);
    return alanId;
  };
  // Alan haritadan silinince konumun bağı kalkar, stoğu varsa konum açık kalır.
  const sil = (konumId: number) => o().sahip.sorgu('DELETE FROM atolye_alan WHERE id = (SELECT atolye_alan_id FROM stok_konum WHERE id = $1)', [konumId]);
  const cizilmemis = (): Promise<number> => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-TSM-' || $1::int, 'sevkiyat' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [n += 1]);
  const alanAc = async (): Promise<number> => { const id = await cizilmemis(); await ciz(id); return id; };
  const oku = async (e: Emir, kim = 'yonetici'): Promise<FasonTasimaCevabi> => {
    const c = await istek<FasonTasimaCevabi>(kim, 'GET', `/stok/fason-adimlari/${String(e.op20)}/tasima`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const tasi = (e: Emir, hedefKonumId: number, adet: number, gorulenKalan: number, kim = 'yonetici', ek: object = {}) =>
    istek<{ teslimler: { id: number; miktar: string; durum: string }[] }>(kim, 'POST', `/stok/fason-adimlari/${String(e.op20)}/alana-tasi`, {
      kaynakKonumId: e.ist.konum, malzemeId: e.malzeme, statuId: e.statu, hedefKonumId, adet, gorulenKalan, kaynakKimligi: randomUUID(), ...ek,
    });
  // Operatörün götürdüğünü depo teslim alır.
  const goturulupAlinan = async (e: Emir, hedefKonumId: number, adet: number, gorulenKalan: number) => {
    const c = await istek<FasonTasiCevabi>('operator', 'POST', `/stok/fason-adimlari/${String(e.op20)}/alana-tasi`, {
      kaynakKonumId: e.ist.konum, malzemeId: e.malzeme, statuId: e.statu, hedefKonumId, adet, gorulenKalan, kaynakKimligi: randomUUID(),
    });
    assert.deepEqual([c.durum, c.govde.teslimler], [200, []], JSON.stringify(c.govde));
    return istek<{ teslimler: { id: number; miktar: string; durum: string }[] }>('alan', 'POST', `/stok/fason-devirleri/${String(c.govde.birakmaId)}/teslim-al`, { alinan: adet, gorulenKalan: adet, neden: null, okutuldu: true, hedefKonumId, kaynakKimligi: randomUUID() });
  };
  const kalanlar = async (e: Emir): Promise<[number[], number]> => { const c = await oku(e); return [c.kaynaklar.map((k) => k.kalan), c.alanda]; };
  const sevk = (e: Emir, adet: number) => {
    const s: UrunSevkSatiri = { isId: 710000 + (n += 1), uretimEmriId: e.id, adet: `${String(adet)}.0000`, firmaId: null };
    return o().vt.tx((db) => urunSevkiYansit(db, { onceki: 'planlandi', yeni: 'tamamlandi', kisiId: kisiler.get('yonetici')!, satirlar: [s] }));
  };
  // Alan ekranının "Fasona gidecek" bölümü: satır, adet, adım ve kapalı mı.
  const bolum = async (konumId: number): Promise<{ fasona: unknown[]; bakiye: number }> => {
    const c = await istek<KonumAyrintiCevabi>('yonetici', 'GET', `/stok/konumlar/${String(konumId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { fasona: (c.govde.fasonlar ?? []).map((f) => [Number(f.miktar), f.opNo, f.firmaAd !== null, f.kapali]), bakiye: c.govde.bakiyeler.reduce((t, b) => t + Number(b.miktar), 0) };
  };
  const sirali = (l: readonly unknown[]): unknown[] => [...l].sort((a, b) => Number((a as unknown[])[0]) - Number((b as unknown[])[0]));
  // Depo işlerindeki satırın yeri ve düğmeleri.
  const depoIsi = async (e: Emir): Promise<unknown[]> => {
    const c = await istek<IslerCevabi>('yonetici', 'GET', '/stok/isler');
    const s = c.govde.satirlar.find((x) => x.anahtar === `fasona:${String(e.op20)}`);
    return [s?.miktar, s?.nereden, s?.eylemler.map((y) => y.anahtar)];
  };
  // Alandaki parçanın hâli, istasyondaki satırınkiyle aynı mı.
  const alanda = async (e: Emir, konumId: number): Promise<unknown[]> => o().vt.sorgu(
    'SELECT statu_id AS statu, parti_id AS parti, kalite_durumu AS kalite, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 ORDER BY id', [e.malzeme, konumId]);
  async function turlu(tur: 'girdili' | 'girdisiz' | 'yarimamul', firmaId: number, adet: number): Promise<Emir> {
    if (tur !== 'yarimamul') return uretilen({ firma: firmaId, rota: tur }, adet, 0);
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun && g.opNo === 10 ? d.ym : null));
    const e = await uretilen({ firma: firmaId, gkksiz: true }, adet, 0);
    return { ...e, malzeme: d.ym, statu: null, birim: 1, parti: await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, d.ym]) };
  }

  for (const tur of ['girdili', 'girdisiz', 'yarimamul'] as const) {
    test(`madde 2 (${tur}): operatörün götürdüğü 3 teslim alınır, 4'ü depo taşır; parça hâliyle alana geçer, istasyon boşalır, gönderim alandan alır`, async () => {
      const [f, alan] = [await firma(), await alanAc()];
      try {
        const e = await turlu(tur, f, 7);
        const ilk = await oku(e, 'operator');
        assert.deepEqual(ilk.kaynaklar, [{ konumId: e.ist.konum, istasyonId: e.ist.id, ad: ilk.kaynaklar[0]?.ad, malzemeId: e.malzeme, statuId: e.statu, dallar: [], kalan: 7, birakilabilir: 7, alinir: true }]);
        assert.deepEqual([ilk.opNo, ilk.alanda, ilk.alanlar.some((a) => a.konumId === alan)], [20, 0, true]);
        const c = await goturulupAlinan(e, alan, 3, 7);
        assert.deepEqual([c.durum, c.govde.teslimler?.map((t) => t.durum)], [200, ['teslim']], JSON.stringify(c.govde));
        const [etiket] = await o().vt.okumaTx((db) => teslimEtiketleri(db, c.govde.teslimler.map((t) => t.id)));
        assert.deepEqual(etiket?.hedef, { ad: 'Adım 2', opNo: 20, depo: false, sevk: false, fason: true, firma: (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [f]))!.ad });
        assert.deepEqual(await kalanlar(e), [[4], 3]);
        assert.deepEqual(await bolum(alan), { fasona: [[3 * e.birim, 20, true, false]], bakiye: 3 * e.birim });
        const [adet, yer, dugmeler] = await depoIsi(e);
        assert.deepEqual([adet, dugmeler], ['7', ['fasona-gonder', 'alana-al']], 'taşınan parça ikinci kez gidecek sayılmaz');
        assert.match(String(yer), /ORN-TSM-\d+ 3/);
        assert.equal((await tasi(e, alan, 4, 4)).durum, 200);
        assert.deepEqual([await kalanlar(e), await istasyonda(e)], [[[], 7], {}]);
        assert.deepEqual(await alanda(e, alan), [{ statu: e.statu, parti: e.parti, kalite: 'serbest', m: 7 * e.birim }]);
        assert.deepEqual((await depoIsi(e))[2], ['fasona-gonder'], 'hepsi alandayken alma düğmesi kalkar');
        assert.equal((await gonder(e, 7))[0], 0);
        assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { firma: f })], [{}, { serbest: 7 * e.birim }]);
        assert.deepEqual(await kalanlar(e), [[], 0]);
        await denge();
      } finally { adimCiktisiCozucusuKaydet(async () => null); }
    });
  }

  test('madde 18, 19: ekranın gördüğü adet değiştiyse istenen kalana sığsa da reddedilir ve kalan söylenir', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    assert.equal((await tasi(e, alan, 3, 7, 'alan')).durum, 200);
    const eski = await tasi(e, alan, 3, 7);
    assert.equal(eski.durum, 409);
    assert.match(eski.govde.mesaj ?? '', /şimdi 4 adet var, ekranınızda 7/);
    assert.equal((await tasi(e, alan, 5, 4)).durum, 400);
    assert.deepEqual(await kalanlar(e), [[4], 3], 'reddedilen taşıma bir şey yazmaz');
    await denge();
  });

  test('madde 17: aynı anda iki kişi 7 taşırsa yalnız biri yazılır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const c = await Promise.all([tasi(e, alan, 7, 7, 'alan'), tasi(e, alan, 7, 7)]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], JSON.stringify(c.map((x) => x.govde)));
    assert.deepEqual([await kalanlar(e), await yerde(e, { konum: alan })], [[[], 7], { serbest: 17.5 }]);
    await denge();
  });

  test('madde 15: aynı istek ikinci kez gelirse aynı kayıt döner, parça iki kez taşınmaz', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const kaynakKimligi = randomUUID();
    const [ilk, ikinci] = [await tasi(e, alan, 3, 7, 'yonetici', { kaynakKimligi }), await tasi(e, alan, 3, 7, 'yonetici', { kaynakKimligi })];
    assert.deepEqual([ilk.durum, ikinci.durum], [200, 200], JSON.stringify(ikinci.govde));
    assert.deepEqual(ikinci.govde.teslimler.map((t) => t.id), ilk.govde.teslimler.map((t) => t.id));
    assert.deepEqual(await kalanlar(e), [[4], 3]);
  });

  test('madde 1: istasyon sepeti fason adımını, çıkış alanının çizili olup olmadığını ve çizili sevkiyat alanlarını söyler; operatörün o adımla götürdüğü alınınca satır kalkar', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const adim = async () => {
      const c = await istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.ist.id)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const satirlar = c.govde.satirlar.filter((x) => x.uretimEmriId === e.id && x.koken === 'uretim');
      // Terminal penceresi satırın yerini kaynak listesinde bu üçüyle bulur.
      const yerler = (await oku(e, 'operator')).kaynaklar.map((k) => [k.istasyonId, k.malzemeId, k.statuId]);
      assert.deepEqual(yerler, satirlar.map((x) => [c.govde.istasyon.id, x.malzemeId, x.statuId]));
      return satirlar.map((x) => [x.sonrakiYok, x.sonrakiAdim]);
    };
    const { adim: beklenenAd, alanlar } = await oku(e);
    const beklenen = (cikisAlani: boolean) => [['fason', { opNo: 20, ad: beklenenAd, fason: { isEmriId: e.op20, cikisAlani, alanlar } }]];
    assert.deepEqual(await adim(), beklenen(false));
    const salon = await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-S' || $1::int, 'ORN Salon', 20, 20, 2, $2) RETURNING id", [n += 1, kisiler.get('yonetici')!]);
    const ciz = (yon: 'giris' | 'cikis') => o().sahip.sorgu('INSERT INTO atolye_istasyon_alani (istasyon_id, yon, salon_id, x, z, genislik, derinlik) VALUES ($1, $2, $3, 1, 1, 2, 2)', [e.ist.id, yon, salon]);
    await ciz('giris');
    assert.deepEqual(await adim(), beklenen(false), 'giriş alanı çıkış sayılmaz');
    await ciz('cikis');
    assert.deepEqual(await adim(), beklenen(true));
    assert.equal((await goturulupAlinan(e, alan, 7, 7)).durum, 200);
    assert.deepEqual(await adim(), []);
  });

  test('iki lottan gelen parça tek istekle taşınır; her lot kendi kaydıyla gider', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma(), ikiLot: true }, 7, 0);
    const c = await goturulupAlinan(e, alan, 7, 7);
    assert.deepEqual([c.durum, c.govde.teslimler?.map((t) => Number(t.miktar))], [200, [5, 12.5]], JSON.stringify(c.govde));
    assert.deepEqual(await kalanlar(e), [[], 7]);
    await denge();
  });

  test('ortak lotta sahipsiz duran parça, firmaya gitmemiş adedi aşırmaz', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 12.5 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [e.malzeme, e.ist.konum, e.statu]);
    assert.deepEqual(await kalanlar(e), [[7], 0]);
    assert.equal((await tasi(e, alan, 3, 7)).durum, 200);
    assert.deepEqual(await kalanlar(e), [[4], 3]);
    assert.equal((await tasi(e, alan, 4, 4)).durum, 200);
    assert.deepEqual([await kalanlar(e), await istasyonda(e)], [[[], 7], { serbest: 12.5 }]);
  });

  test('madde 12, 16: karar bekleyen ve red taşınmaz; raftaki parçayı yalnız depo taşır', async () => {
    const [alan, raf] = [await alanAc(), await oda()];
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 5, 1, { karar_bekliyor: 1, red: 1 });
    await rafaKoy(e, raf, 2, 'serbest');
    const k = (await oku(e, 'operator')).kaynaklar.map((x) => [x.konumId, x.kalan, x.alinir]);
    assert.deepEqual(k, [[e.ist.konum, 4, true], [raf, 2, false]]);
    assert.equal((await tasi(e, alan, 2, 2, 'operator', { kaynakKonumId: raf })).durum, 403);
    assert.equal((await tasi(e, alan, 2, 2, 'yonetici', { kaynakKonumId: raf })).durum, 200);
    assert.equal((await goturulupAlinan(e, alan, 4, 4)).durum, 200);
    assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e)], [{ serbest: 5, sartli: 1 }, { karar_bekliyor: 1, red: 1 }]);
    await denge();
  });

  test('madde 11: hedef yalnız sevkiyat alanıdır; fasonda beklemeyen adım ve parçanın olmadığı yer reddedilir', async () => {
    const [alan, raf] = [await alanAc(), await oda()];
    const e = await uretilen({ firma: await firma() }, 7, 0);
    assert.equal((await tasi(e, raf, 7, 7)).durum, 400);
    assert.equal((await tasi(e, alan, 1, 1, 'yonetici', { kaynakKonumId: raf })).durum, 409);
    assert.equal((await istek('yonetici', 'GET', `/stok/fason-adimlari/${String(e.op30)}/tasima`)).durum, 404);
    assert.deepEqual(await kalanlar(e), [[7], 0]);
  });

  for (const nasil of ['içeriye alınırsa', 'rotadan silinirse'] as const) {
    test(`madde 25: fason adımı ${nasil} alandaki bitmemiş parça müşteriye çıkmaz; depo istasyona geri taşır`, async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
      assert.equal((await tasi(e, alan, 5, 7)).durum, 200);
      if (nasil === 'içeriye alınırsa') {
        const ic = await istasyon('talasli');
        await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, makine_id = $2, istasyon_id = $3, ayar_suresi_dk = 0, birim_sure_dk = 1, termin_gun = NULL WHERE id = $1', [e.op20, ic.makine, ic.id]);
      } else await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      assert.equal((await istek('yonetici', 'GET', `/stok/fason-adimlari/${String(e.op20)}/tasima`)).durum, 404);
      assert.deepEqual((await bolum(alan)).fasona, [[5, null, false, true]]);
      await assert.rejects(sevk(e, 3), /fasona gidecek/);
      assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e)], [{ serbest: 5 }, { serbest: 2 }]);
      const geri = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: e.malzeme, miktar: '5', statuId: e.statu, partiId: e.parti, kaynak: { konumId: alan }, hedef: { konumId: e.ist.konum }, uretimEmriId: e.id, birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
      assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e)], [{}, { serbest: 7 }]);
      await denge();
    });
  }
  test('kapsam: kişinin iş merkezi dışındaki istasyondan alınamaz, ekran da öyle gösterir', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const baska = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNT4', 'ORN') RETURNING id");
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator'), baska]);
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kisiler.get('operator')]);
    try {
      assert.deepEqual((await oku(e, 'operator')).kaynaklar.map((k) => [k.kalan, k.alinir]), [[7, false]]);
      assert.equal((await tasi(e, alan, 3, 7, 'operator')).durum, 403);
      assert.deepEqual((await oku(e)).kaynaklar.map((k) => k.alinir), [true]);
    } finally { await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [kisiler.get('operator')]); }
    await denge();
  });
  for (const nasil of ['içeriye', 'silinir'] as const) test('ortak lotta fasonu kalkan ' + nasil, async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    assert.equal((await tasi(e, alan, 5, 7)).durum, 200);
    if (nasil === 'içeriye') { const ic = await istasyon('talasli');
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, makine_id = $2, istasyon_id = $3, ayar_suresi_dk = 0, birim_sure_dk = 1, termin_gun = NULL WHERE id = $1', [e.op20, ic.makine, ic.id]);
    } else await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
    assert.deepEqual((await bolum(alan)).fasona, [[5 * e.birim, null, false, true]]);
    const geri = await istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: e.malzeme, miktar: String(2 * e.birim), statuId: e.statu, partiId: e.parti, kaynak: { konumId: alan }, hedef: { konumId: e.ist.konum }, uretimEmriId: e.id, birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual((await bolum(alan)).fasona, [[3 * e.birim, null, false, true]]);
    await denge();
  });
  // 5415 D11: canlıda, taşındıktan sonra bölünen ya da partilere dağıtılan işin açık fason parçası "Fasonu kalktı" diye görünüyordu.
  for (const rota of ['girdili', 'girdisiz'] as const) for (const nasil of ['dağıtılırsa', 'bölünürse'] as const) {
    test(`${rota} rotada parça alandayken iş ${nasil} fason işleri açık görünür; Depo işleri aynı alanı yazar, ikisi de alandan gider, adımı kalkanın parçası geri alınır`, async () => {
      const [f, alan] = [await firma(), await alanAc()];
      const e = await uretilen({ firma: f, rota, model: 'rota' }, 7, 0);
      assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
      const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
      const c = nasil === 'dağıtılırsa'
        ? await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 3 }, { adet: 4 }] })
        : await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const isler = 'altEmirIdleri' in c.govde ? c.govde.altEmirIdleri : [e.id, (c.govde as { altEmirId: number }).altEmirId];
      const [uclu, dortlu] = await Promise.all(isler.map(async (id) => ({ ...e, id, op20: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]) })));
      assert.deepEqual(sirali((await bolum(alan)).fasona), [[3 * e.birim, 20, true, false], [4 * e.birim, 20, true, false]]);
      const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [alan]))!.kod;
      assert.deepEqual([(await depoIsi(uclu!)).slice(0, 2), (await depoIsi(dortlu!)).slice(0, 2)], [['3', `${kod} 3`], ['4', `${kod} 4`]]);
      assert.equal((await gonder(uclu!, 3))[0], 0);
      assert.deepEqual((await bolum(alan)).fasona, [[4 * e.birim, 20, true, false]]);
      await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [dortlu!.op20]);
      assert.deepEqual((await bolum(alan)).fasona, [[4 * e.birim, null, false, true]], 'açık fason işi kalmayınca geri alınacak görünür');
      if (rota === 'girdisiz') await assert.rejects(sevk(e, 1), /fasona gidecek/, 'yarım parça müşteriye çıkmaz');
      await denge();
    });
  }
  // Dağıtılmış partinin üst kaydı üretmez: iptalde parça başka işe dönmez. Ortak lotta (girdili) sahipsiz kalan, süren partininmiş gibi yazılmaz.
  for (const rota of ['girdili', 'girdisiz'] as const) test(`${rota} rotada dağıtılan partilerden biri iptal edilince yalnız onun parçası geri alınır; öteki gidince de öyle kalır`, async () => {
    const [f, alan] = [await firma(), await alanAc()];
    const e = await uretilen({ firma: f, rota, model: 'rota' }, 7, 0);
    assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
    const surumu = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 3 }, { adet: 4 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [uc, dort] = c.govde.altEmirIdleri as [number, number];
    const iptal = await istek('yonetici', 'POST', `/adimli-emirler/${String(dort)}/iptal`, { surum: await surumu(dort) });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.deepEqual(sirali((await bolum(alan)).fasona), [[3 * e.birim, 20, true, false], [4 * e.birim, null, false, true]]);
    const kapali = (await istek<KonumAyrintiCevabi>('yonetici', 'GET', `/stok/konumlar/${String(alan)}`)).govde.fasonlar!.filter((x) => x.kapali).map((x) => x.emirNo);
    assert.deepEqual(kapali, [(await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [dort]))!.no], 'iptal edilen partinin adıyla');
    if (rota === 'girdisiz') await assert.rejects(sevk(e, 1), /fasona gidecek/, 'yarım parça müşteriye çıkmaz');
    const uclu = { ...e, id: uc, op20: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [uc]) };
    assert.equal((await depoIsi(uclu))[0], '3');
    assert.equal((await gonder(uclu, 3))[0], 0);
    assert.deepEqual((await bolum(alan)).fasona, [[4 * e.birim, null, false, true]]);
    if (rota === 'girdisiz') await assert.rejects(sevk(e, 1), /fasona gidecek/);
    await denge();
  });
  for (const nasil of ['dağıtılan', 'bölünen'] as const) test(`${nasil} işin partisi, biri fasondayken arşive alınınca alanda kalan parçası müşteriye çıkmaz`, async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz', model: 'rota' }, 7, 0);
    assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
    const surumu = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    const c = nasil === 'dağıtılan'
      ? await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 3 }, { adet: 4 }] })
      : await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surumu(e.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const id = 'altEmirIdleri' in c.govde ? c.govde.altEmirIdleri[1]! : (c.govde as { altEmirId: number }).altEmirId;
    const kol = { ...e, id, op20: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]) };
    assert.equal((await gonder(kol, 1))[0], 0);
    const arsiv = await istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/arsive-al`, { surum: await surumu(id), onay: true });
    assert.equal(arsiv.durum, 200, JSON.stringify(arsiv.govde));
    assert.deepEqual(sirali((await bolum(alan)).fasona), nasil === 'dağıtılan' ? [[3, 20, true, false], [3, null, false, true]] : [[6, 20, true, false]]);
    await assert.rejects(sevk(e, 1), /fasona gidecek/);
  });
  // Adımı kalkan iş yokken fazla kalan parça (adet azaltıldı) "fasonu kalktı" sayılmaz; dağıtılmış üst kaydın kapanan adımı da kalkmış değildir.
  test('dağıtılan işte adedi azaltılan partinin fazlası geri alınacak görünmez', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
    assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 3 }, { adet: 4 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 2 WHERE id = $1', [c.govde.altEmirIdleri[1]]);
    assert.deepEqual(sirali((await bolum(alan)).fasona), [[2, 20, true, false], [3, 20, true, false]]);
  });
  test('fason kalemi araca atanınca alandaki parça açık fason işine gidecek görünmeyi sürdürür', async () => {
    const [f, alan] = [await firma(), await alanAc()];
    const e = await uretilen({ firma: f }, 7, 0);
    assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
    const olur = async (yol: string, govde: object): Promise<unknown> => { const c = await istek('yonetici', 'POST', yol, govde); assert.ok(c.durum === 200 || c.durum === 201, `${yol} ${JSON.stringify(c.govde)}`); return c.govde; };
    await olur('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(e.op20)}`], tasima: 'biz' });
    const kalem = await ekle("SELECT id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND is_emri_id = $1 AND kaldirildi IS NULL", [e.op20]);
    const nokta = await ekle("INSERT INTO sevkiyat_noktasi (firma_id, ad, tur, enlem, boylam) VALUES ($1, 'ORN nokta', 'tedarikci', 40, 29) RETURNING id", [f]);
    const { gun } = (await o().sahip.tek<{ gun: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS gun"))!;
    await olur(`/sevkiyat/bekleyenler/${String(kalem)}/ise-cevir`, {
      tarih: gun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.notEqual((await o().sahip.tek<{ is: number | null }>('SELECT is_id AS is FROM sevkiyat_bekleyen WHERE id = $1', [kalem]))!.is, null);
    assert.deepEqual((await bolum(alan)).fasona, [[7 * e.birim, 20, true, false]]);
  });
  test('bölünen iki fasonlu işte kolun ilk fasonu kalkınca yalnız onun parçası geri alınır; kol iptal edilince parça ana işin açık fasonundadır', async () => {
    const alan = await alanAc();
    const bol = async (e: Emir): Promise<{ id: number; op20: number }> => {
      const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
      const c = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 40, surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { id: c.govde.altEmirId, op20: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.govde.altEmirId]) };
    };
    // Girdisiz rotada iki fasonun parçası aynı hâldedir: kolun ikinci fasonu açık diye ilki kalkmamış sayılmaz.
    const e = await uretilen({ firma: await firma(), ikinciFirma: await firma(), rota: 'girdisiz', gkksiz: true }, 7, 0);
    assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
    await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [(await bol(e)).op20]);
    assert.deepEqual((await bolum(alan)).fasona, [[3, 20, true, false], [4, null, false, true]]);
    await assert.rejects(sevk(e, 1), /fasona gidecek/);
    const alan2 = await alanAc();
    const e2 = await uretilen({ firma: await firma(), ikinciFirma: await firma(), rota: 'girdisiz', gkksiz: true }, 7, 0);
    assert.equal((await tasi(e2, alan2, 7, 7)).durum, 200);
    const kol = await bol(e2);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [kol.id]))!;
    const iptal = await istek('yonetici', 'POST', `/adimli-emirler/${String(kol.id)}/iptal`, { surum });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.deepEqual((await bolum(alan2)).fasona, [[7, 20, true, false]]);
  });
  test('partinin adına taşınan parça işi seçilmeden alandan çıkınca notu kalmaz', async () => {
    const [a, b] = [await alanAc(), await oda()];
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz', model: 'rota' }, 7, 0);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 3 }, { adet: 4 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = { ...e, id: c.govde.altEmirIdleri[1]!, op20: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.govde.altEmirIdleri[1]!]) };
    const k = (await oku(kol)).kaynaklar[0]!;
    assert.equal((await tasi(kol, a, 4, k.kalan)).durum, 200);
    await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [kol.op20]);
    assert.deepEqual((await bolum(a)).fasona, [[4, null, false, true]]);
    const elle = async (kaynakKonumId: number, hedefKonumId: number): Promise<void> => {
      const t = await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: e.malzeme, miktar: '4', partiId: e.parti, kaynakKonumId, hedefKonumId });
      assert.ok(t.durum === 200 || t.durum === 201, JSON.stringify(t.govde));
    };
    await elle(a, b);
    await elle(b, a);
    assert.deepEqual((await bolum(a)).fasona, [], 'elle konan parça fason için taşınmış sayılmaz');
  });
  test('iki alan: alandan alana geçen kapalı parça iki kez sayılmaz', async () => {
    const [a, b, uc] = [await alanAc(), await alanAc(), await alanAc()];
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
    assert.equal((await tasi(e, a, 5, 7)).durum, 200);
    const g = await istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: e.malzeme, miktar: '5', statuId: e.statu, partiId: e.parti, kaynak: { konumId: a }, hedef: { konumId: b }, uretimEmriId: e.id, birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
    assert.deepEqual([await bolum(a), await bolum(b)], [{ fasona: [], bakiye: 0 }, { fasona: [[5, null, false, true]], bakiye: 5 }]);
    const elle = await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: e.malzeme, miktar: '5', partiId: e.parti, kaynakKonumId: b, hedefKonumId: uc });
    assert.ok(elle.durum === 200 || elle.durum === 201, JSON.stringify(elle.govde));
    assert.deepEqual(await bolum(uc), { fasona: [[5, null, false, true]], bakiye: 5 }, 'emirsiz geçen parçanın işi lotundan okunur');
    await assert.rejects(sevk(e, 3), /fasona gidecek/);
  });

  // Depo taşıması ve emri seçilmemiş teslim hareketi emirsiz yazar; parçanın işi lotundan okunur.
  for (const yol of ['emirli teslim', 'emirsiz teslim', 'taşıma'] as const) {
    test(`elle öteki alana geçip istasyona geri alınan parça sayılmaz; sonra konan ürün müşteriye çıkar (${yol})`, async () => {
      const [a, b] = [await alanAc(), await alanAc()];
      const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
      const elle = async (kaynak: number, hedef: number): Promise<void> => {
        const c = yol === 'taşıma'
          ? await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: e.malzeme, miktar: '5', partiId: e.parti, kaynakKonumId: kaynak, hedefKonumId: hedef })
          : await istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: e.malzeme, miktar: '5', statuId: e.statu, partiId: e.parti, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, ...(yol === 'emirli teslim' ? { uretimEmriId: e.id } : {}), birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
        assert.ok(c.durum === 200 || c.durum === 201, JSON.stringify(c.govde));
      };
      assert.equal((await tasi(e, a, 5, 7)).durum, 200);
      await elle(a, b);
      await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      await assert.rejects(sevk(e, 3), /fasona gidecek/);
      await elle(b, e.ist.konum);
      await elle(e.ist.konum, b);
      assert.deepEqual(await bolum(b), { fasona: [], bakiye: 5 });
      await sevk(e, 3);
      assert.equal((await bolum(b)).bakiye, 2);
    });
  }

  // 5415: haritada çizili olmayan (eski depodan kalan) sevkiyat alanı hedef olmaz; içindeki parça bulunur ve çizili alana taşınır.
  describe('çizili olmayan sevkiyat alanı', () => {
    // Taşınmış parça, alanın çizimi silinince çizili olmayan alanda kalır.
    async function eskiAlanda(e: Emir, adet: number, kalan: number): Promise<number> {
      const eski = await alanAc();
      const c = await tasi(e, eski, adet, kalan);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await sil(eski);
      return eski;
    }
    for (const tur of ['girdili', 'girdisiz', 'yarimamul'] as const) {
      test(`(${tur}) içindeki 4 ile istasyondaki 3 iki ayrı kaynaktır; depo işinden çizili alana taşınır, fasona gider`, async () => {
        const [f, alan] = [await firma(), await alanAc()];
        try {
          const e = await turlu(tur, f, 7);
          const eski = await eskiAlanda(e, 4, 7);
          const ilk = await oku(e);
          assert.deepEqual(ilk.kaynaklar.map((k) => [k.konumId, k.kalan]).sort((a, b) => a[1]! - b[1]!), [[e.ist.konum, 3], [eski, 4]]);
          assert.match(ilk.kaynaklar.find((k) => k.konumId === eski)?.ad ?? '', /haritada çizili değil/);
          assert.deepEqual([ilk.alanda, ilk.alanlar.some((a) => a.konumId === eski), ilk.alanlar.some((a) => a.konumId === alan)], [0, false, true]);
          const ucu = await tasi(e, alan, 3, 3);
          assert.equal(ucu.durum, 200, JSON.stringify(ucu.govde));
          assert.deepEqual((await depoIsi(e))[2], ['fasona-gonder', 'alana-al'], 'yalnız eski alanda parça kalınca da alınabilir');
          const eskiden = await tasi(e, alan, 4, 4, 'yonetici', { kaynakKonumId: eski });
          assert.equal(eskiden.durum, 200, JSON.stringify(eskiden.govde));
          assert.deepEqual([await kalanlar(e), await alanda(e, eski)], [[[], 7], []]);
          assert.deepEqual((await depoIsi(e))[2], ['fasona-gonder']);
          assert.equal((await gonder(e, 7))[0], 0);
          assert.deepEqual(await yerde(e, { firma: f }), { serbest: 7 * e.birim });
          await denge();
        } finally { adimCiktisiCozucusuKaydet(async () => null); }
      });
    }
    test('içinden doğrudan fasona gönderilir', async () => {
      const f = await firma();
      const e = await uretilen({ firma: f }, 7, 0);
      const eski = await eskiAlanda(e, 7, 7);
      assert.equal((await gonder(e, 7))[0], 0);
      assert.deepEqual([await alanda(e, eski), await yerde(e, { firma: f })], [[], { serbest: 7 * e.birim }]);
      await denge();
    });
    test('çizili alana geçen parça, fason işi kalkınca bir kez sayılır', async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma() }, 7, 0);
      const eski = await eskiAlanda(e, 7, 7);
      assert.equal((await tasi(e, alan, 7, 7, 'yonetici', { kaynakKonumId: eski })).durum, 200);
      // Ortak lotta başka işin payı alanda durur; geri alınacak sayılmamalı.
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar * 2 WHERE malzeme_id = $1 AND konum_id = $2', [e.malzeme, alan]);
      await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      assert.deepEqual((await bolum(alan)).fasona, [[7 * e.birim, null, false, true]]);
    });
    test('5415 kabul 23: çizili olmayan alandaki parçanın kartı çizili alana almayı verir; alınınca emir, lot ve operasyon durumu aynıdır', async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma() }, 7, 0);
      const kart = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, parti_id) VALUES ($1, 1, $2, $3, $4) RETURNING id', [e.id, e.malzeme, kisiler.get('yonetici'), e.parti]);
      const eski = await eskiAlanda(e, 7, 7);
      const okut = async (): Promise<unknown[]> => {
        const { govde: c } = await istek<OkutCozCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/kod-coz?kod=RP%3A${String(kart)}`);
        assert.ok(c.tur === 'malzeme', JSON.stringify(c));
        return [c.refakat?.uretimEmriId, c.yerler.filter((y) => y.statuId !== null).map((y) => [y.konumId, y.partiId, y.statuId, Number(y.miktar), y.siradaki?.adimlar[0]?.isEmriId]), c.fasonIsleri?.map((i) => [i.isEmriId, i.miktar, i.eylemler.map((y) => y.anahtar)])];
      };
      const beklenen = (konum: number, eylemler: string[]): unknown[] => [e.id, [[konum, e.parti, e.statu, 7 * e.birim, e.op20]], [[e.op20, '7', eylemler]]];
      assert.deepEqual(await okut(), beklenen(eski, ['fasona-gonder', 'alana-al']));
      assert.equal((await tasi(e, alan, 7, 7, 'yonetici', { kaynakKonumId: eski })).durum, 200);
      assert.deepEqual(await okut(), beklenen(alan, ['fasona-gonder']));
    });
    // Alana fason notu olmadan konan parça ilk kez çizili alana geçerken sayılır; notlu girmiş kısmı ikinci kez sayılmaz.
    const notsuz = async (e: Emir, kaynak: number, hedef: number, adet: number): Promise<void> => {
      const c = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: e.statu, partiId: e.parti, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, uretimEmriId: e.id, birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    for (const tur of ['girdisiz', 'yarimamul'] as const) {
      test(`(${tur}) elle konmuş parça çizili alana fason için taşınıp fason işi kalkınca müşteriye çıkmaz, geri alınacak görünür`, async () => {
        const [f, alan, eski] = [await firma(), await alanAc(), await cizilmemis()];
        try {
          const e = await turlu(tur, f, 7);
          await notsuz(e, e.ist.konum, eski, 7);
          assert.equal((await tasi(e, alan, 7, 7, 'yonetici', { kaynakKonumId: eski })).durum, 200);
          await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
          assert.deepEqual((await bolum(alan)).fasona, [[7 * e.birim, null, false, true]]);
          if (tur === 'girdisiz') await assert.rejects(sevk(e, 3), /fasona gidecek/);
        } finally { adimCiktisiCozucusuKaydet(async () => null); }
      });
    }
    test('fason için 4, elle 3 konmuş alandan hepsi çizili alana geçer, 2 istasyona döner: geri alınacak 5', async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
      const eski = await eskiAlanda(e, 4, 7);
      await notsuz(e, e.ist.konum, eski, 3);
      assert.equal((await tasi(e, alan, 7, 7, 'yonetici', { kaynakKonumId: eski })).durum, 200);
      await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar * 2 WHERE malzeme_id = $1 AND konum_id = $2', [e.malzeme, alan]);
      assert.deepEqual((await bolum(alan)).fasona, [[7, null, false, true]]);
      await notsuz(e, alan, e.ist.konum, 2);
      assert.deepEqual((await bolum(alan)).fasona, [[5, null, false, true]]);
    });
    test('elle konan 7 çizili alana geçtikten sonra eski yere fason için gelen 3, önceki 7 parçanın kaydını silmez', async () => {
      const [alan, eski] = [await alanAc(), await cizilmemis()];
      const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 10, 0);
      await notsuz(e, e.ist.konum, eski, 7);
      assert.equal((await tasi(e, alan, 7, 7, 'yonetici', { kaynakKonumId: eski })).durum, 200);
      await ciz(eski);
      assert.equal((await tasi(e, eski, 3, 3)).durum, 200);
      await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      assert.deepEqual([(await bolum(alan)).fasona, (await bolum(eski)).fasona], [[[7, null, false, true]], [[3, null, false, true]]]);
      await assert.rejects(sevk(e, 3), /fasona gidecek/);
    });
    test('elle konup istasyona dönen parça, sonra fason için gelen parçanın kaydını silmez', async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
      await notsuz(e, e.ist.konum, alan, 5);
      await notsuz(e, alan, e.ist.konum, 5);
      assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
      await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      assert.deepEqual((await bolum(alan)).fasona, [[7, null, false, true]]);
      await assert.rejects(sevk(e, 3), /fasona gidecek/);
    });
    test('serbest stok başka işe ayrılmışken alandaki parça yalnız kendi lotunun işiyle ya da ona katılan kolun lotuyla yer değiştirir', async () => {
      const [alan, raf, f] = [await alanAc(), await oda(), await firma()];
      const [e, oteki, bekleyen] = [await uretilen({ firma: f, rota: 'girdisiz' }, 7, 0), await uretilen({ firma: f, rota: 'girdisiz' }, 1, 0), await uretilen({ firma: f, rota: 'girdisiz' }, 1, 0)];
      assert.equal((await tasi(e, alan, 7, 7)).durum, 200);
      const denetle = (emirId: number, konumId: number): Promise<string> => o().vt.tx((db) => rezerveyiAsmasin(db, e.malzeme, null, emirId, 7000n, { yerDegistirir: { konumId, partiId: e.parti, kalite: 'serbest', hedefKonumId: konumId, kisiId: 1 } }))
        .then(() => 'geçer', (h: Error) => (/başka emirlere ayrılmamış/.test(h.message) ? 'ayrılmış' : h.message));
      await o().sahip.sorgu(`INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 100000)
        ON CONFLICT (malzeme_id, (coalesce(statu_id, 0)), uretim_emri_id) DO UPDATE SET miktar = 100000`, [e.malzeme, bekleyen.id]);
      try {
        assert.deepEqual([await denetle(e.id, alan), await denetle(e.id, raf), await denetle(oteki.id, alan)], ['geçer', 'ayrılmış', 'ayrılmış']);
        await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [e.id, oteki.id]);
        assert.deepEqual([await denetle(oteki.id, alan), await denetle(oteki.id, raf)], ['geçer', 'ayrılmış']);
      } finally { await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [bekleyen.id]); }
    });
    test('pencere açıkken alan silinirse taşıma nedeniyle reddedilir; yazılmış isteğin yinelenmesi ilk sonucu döner', async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma() }, 7, 0);
      const kaynakKimligi = randomUUID();
      const ilk = await tasi(e, alan, 3, 7, 'operator', { kaynakKimligi });
      assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
      await sil(alan);
      const red = await tasi(e, alan, 4, 4, 'operator');
      assert.deepEqual([red.durum, /çizili değil/.test(red.govde.mesaj ?? '')], [400, true], JSON.stringify(red.govde));
      const yine = await tasi(e, alan, 3, 7, 'operator', { kaynakKimligi });
      assert.deepEqual([yine.durum, yine.govde.teslimler.map((t) => t.id)], [200, ilk.govde.teslimler.map((t) => t.id)]);
    });
    test('hiç çizili alan yoksa seçenek ve "Sevkiyat alanına al" çıkmaz; yer, ad ve kare haritadan gelir', async () => {
      const e = await uretilen({ firma: await firma() }, 7, 0);
      await o().sahip.sorgu("DELETE FROM atolye_alan WHERE tur = 'sevkiyat'");
      assert.deepEqual([(await oku(e)).alanlar, (await depoIsi(e))[2]], [[], ['fasona-gonder']]);
      const alan = await cizilmemis();
      await o().sahip.sorgu("UPDATE stok_konum SET ad = 'Sevkiyat alanı' WHERE id = $1", [alan]);
      const alanId = await ciz(alan);
      const kod = `ORN-TSM-${String(n)}`;
      assert.deepEqual((await oku(e, 'operator')).alanlar, [{ konumId: alan, alanId, ad: 'Sevkiyat alanı', kod, yer: 'ORN-TSM A2-C2' }]);
      await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [alan]);
      assert.deepEqual((await oku(e)).alanlar, [], 'kapatılmış alan sunulmaz');
    });
  });
});
