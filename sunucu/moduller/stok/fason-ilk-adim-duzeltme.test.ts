import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FasonMalzemeKalemi, Hareket } from '#paylasilan/sozlesme/stok.ts';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';
import { DUSULECEK_YOK, DUZELTILECEK_DEGIL, MALZEME_ZATEN_DUZELDI } from './servis/fason-malzemesi-duzelt.ts';

// 5464: dönüşte yanlış verilen malzeme cevabının iki yönde düzeltilmesi (kural 7i) ve gidişi sıfıra inen operasyon (kural 10).
describe('ilk operasyonu fason iş: düzeltmeler', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_duzeltme');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  type Cevap = { mesaj?: string; hareketIdler?: number[]; ayrinti?: { fasonMalzemesi?: FasonMalzemeKalemi[] } };
  const satirlar = async (x: Is): Promise<Hareket[]> => {
    const c = await t.istek<{ satirlar: Hareket[] }>('yonetici', 'GET', `/stok/hareketler?uretimEmriId=${String(x.k.id)}&sayfaBoyu=200`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.satirlar;
  };
  const duzeltilecek = async (x: Is): Promise<[string, string, number][]> => (await satirlar(x)).flatMap((h) => (h.fasonMalzemesi === undefined ? [] : [[h.fasonMalzemesi.eylem, h.fasonMalzemesi.kalan, h.id] as [string, string, number]]));
  const bitir = async (x: Is): Promise<void> => { assert.equal(await t.tamamla(x), 200); await t.bitirKalani(x, 9); };
  const duzelt = (id: number, govde: object = {}, kim: Parameters<typeof t.istek>[0] = 'yonetici') => t.istek<Cevap>(kim, 'POST', `/stok/hareketler/${String(id)}/fason-malzemesi`, govde);
  const sonradanDus = async (id: number): Promise<number[]> => {
    const soru = await duzelt(id);
    assert.equal(soru.durum, 409, JSON.stringify(soru.govde));
    const [k] = soru.govde.ayrinti!.fasonMalzemesi!;
    const c = await duzelt(id, { malzemeler: t.cevapla(k!.malzemeler, 'dussun') });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler!;
  };

  for (const once of [true, false]) {
    test(`"zaten düşüldü" yanlıştı, ${once ? 'iş bitmeden' : 'iş bittikten sonra'}: malzeme bir kez düşer`, async () => {
      const x = await t.isKur({ fasonOp: 10, stok: '45' });
      await t.gidis(x, 9);
      await t.don(x, 9, 'dusuldu');
      if (!once) await bitir(x);
      const [[eylem, kalan, id] = ['', '', 0], ...baska] = await duzeltilecek(x);
      assert.deepEqual([eylem, kalan, baska], ['dus', '45', []]);
      await sonradanDus(id);
      assert.deepEqual([await duzeltilecek(x), (await duzelt(id)).govde.mesaj], [[], MALZEME_ZATEN_DUZELDI]);
      if (once) await bitir(x);
      await t.denkMi(x.k);
      assert.equal(await t.urunAdedi(x), 9);
    });
    test(`"düşsün" yanlıştı, ${once ? 'iş bitmeden' : 'iş bittikten sonra'}: malzeme düştüğü yere ve lota döner`, async () => {
      const x = await t.isKur({ fasonOp: 10, stok: '45' });
      const once45 = await t.ozetle(x, x.k.ham);
      await t.gidis(x, 9);
      await t.don(x, 9, 'dussun');
      if (!once) await bitir(x);
      const l = await duzeltilecek(x);
      assert.deepEqual(l.map(([e, k]) => [e, k]), [['geri_koy', '45']]);
      const c = await duzelt(l[0]![2]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await duzeltilecek(x), (await duzelt(l[0]![2])).durum], [[], 409]);
      if (once) await bitir(x);
      assert.deepEqual(await t.ozetle(x, x.k.ham), once45);
      assert.deepEqual([await t.urunAdedi(x), await t.ayrilan(x)], [9, 0]);
    });
  }
  test('lotu bu arada uygunsuzluğa alınmış malzeme geri konunca uygunsuzluğa katılır, kapanışında bırakılabilir (5488)', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0' });
    const lot = await t.lotKoy(x, '60');
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun');
    const no = (await t.o().sahip.tek<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [lot]))!.no;
    const kayit = await t.istek('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/ncr-fid-1/yaz', { govde: { no: 'ORN-FID-1', durum: 'Açık', lot: no, emir: '' }, surum: null });
    assert.equal(kayit.durum, 200, JSON.stringify(kayit.govde));
    // Dönen parça da bu lottadır: 15 kalan, 45 parçanın malzemesi.
    const sorulan = async (): Promise<number[]> => (await t.istek<{ partiler: { redMiktar: string }[] }>('yonetici', 'GET', '/kalite-merkezi/ncr/ncr-fid-1/karantina-partileri')).govde.partiler.map((p) => Number(p.redMiktar));
    assert.deepEqual(await sorulan(), [60]);
    const c = await duzelt((await duzeltilecek(x))[0]![2]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.ok((c.govde as { uyari?: string }).uyari?.includes('45 kg ORN-FID-1 uygunsuzluğuna katıldı') === true, JSON.stringify(c.govde));
    assert.deepEqual(await sorulan(), [105]);
  });
  test('sonraki dönüş düzeltmeden etkilenmez: 3 "zaten düşüldü", düzeltme 15, 6 "düşsün" 30', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    await t.don(x, 3, 'dusuldu');
    await sonradanDus((await duzeltilecek(x))[0]![2]);
    assert.deepEqual(t.kisaca(await t.sorulur(x, 6)).map((m) => m[0]), ['30']);
    await t.don(x, 6, 'dussun');
    await bitir(x);
    await t.denkMi(x.k);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('stokta 30 varken 30 düşer, kalan 15 mal gelince düşer; düzeltme geri alınınca yeniden düzeltilir', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0' });
    await t.gidis(x, 9);
    await t.don(x, 9);
    const id = (await duzeltilecek(x))[0]![2];
    assert.equal((await duzelt(id)).govde.mesaj, DUSULECEK_YOK);
    const raf = await t.konumAc('ORN-RAF-1', 'raf_gozu');
    await t.koy(x.k.ham, raf, '30');
    const [cikis] = await sonradanDus(id);
    assert.deepEqual((await duzeltilecek(x)).map(([, k]) => k), ['15']);
    assert.equal((await t.istek('yonetici', 'POST', `/stok/hareketler/${String(cikis)}/geri-al`, {})).durum, 200);
    assert.deepEqual((await duzeltilecek(x)).map(([, k]) => k), ['45']);
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 100 WHERE malzeme_id = $1 AND konum_id = $2", [x.k.ham, raf]);
    await sonradanDus(id);
    assert.deepEqual((await t.ozetle(x, x.k.ham)).filter(([k]) => k === 'ORN-RAF-1'), [['ORN-RAF-1', 'serbest', 55]]);
  });
  test('yetkisi olmayan düzeltemez; başka hareket düzeltilmez; aynı anda iki istekten biri yazılır', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    await t.don(x, 9, 'dussun');
    const id = (await duzeltilecek(x))[0]![2];
    assert.equal((await duzelt(id, {}, 'operator')).durum, 403);
    const baska = (await satirlar(x)).find((h) => h.fasonMalzemesi === undefined)!.id;
    assert.equal((await duzelt(baska)).govde.mesaj, DUZELTILECEK_DEGIL);
    assert.deepEqual((await Promise.all([duzelt(id), duzelt(id)])).map((c) => c.durum).sort(), [200, 409]);
    assert.equal(await t.toplam(x.k.ham), 90);
  });

  const op = async (x: Is) => (await t.o().sahip.tek<{ d: string; b: string | null; s: number }>(
    'SELECT i.durum AS d, i.baslama::text AS b, e.surum AS s FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1', [x.isEmriId]))!;
  const emir = async (x: Is, uc: string, govde: object) => t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/${uc}`, { surum: (await op(x)).s, ...govde });
  for (const fasonOp of [10, 20]) {
    test(`OP ${String(fasonOp)} fason: iki gidişten biri sıfırlanınca başlamış kalır, ikisi de sıfırlanınca içeri alınır${fasonOp === 10 ? ', önüne adım girer, emir iptal edilir' : ''}`, async () => {
      const x = await t.isKur({ fasonOp, stok: '45' });
      if (fasonOp === 20) await t.say(x.k.id, 9, 0, 10);
      const gidisler = [];
      for (const n of [4, 5]) {
        await t.gidis(x, n);
        gidisler.push((await t.o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1', [x.isEmriId]))!.id);
      }
      const sifirla = async (id: number) => {
        const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(x.isEmriId)}/fason-gidis/${String(id)}/duzelt`, { dogruAdet: 0, hedefKonumId: x.k.konum, gerekce: 'Deneme düzeltme' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      };
      await sifirla(gidisler[0]!);
      assert.equal((await op(x)).d, 'calisiyor');
      const icerde = { opNo: fasonOp, yer: 'ic', firmaId: null, terminGun: null };
      assert.equal((await emir(x, 'uretim-yeri', icerde)).durum, 409);
      await sifirla(gidisler[1]!);
      assert.deepEqual([(await op(x)).d, (await op(x)).b], ['bekliyor', null]);
      const c = await emir(x, 'uretim-yeri', icerde);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      if (fasonOp === 20) return;
      const tip = (await t.o().sahip.tek<{ id: number }>('SELECT operasyon_tipi_id AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND operasyon_tipi_id IS NOT NULL LIMIT 1', [x.k.id]))!.id;
      const ek = await emir(x, 'ek-adim', { oncekiOpNo: null, opNo: 5, tur: 'ek', ad: 'Deneme hazırlık', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null });
      assert.equal(ek.durum, 200, JSON.stringify(ek.govde));
      const iptal = await emir(x, 'iptal', {});
      assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
      assert.equal(await t.toplam(x.k.ham), 45);
    });
  }
});
