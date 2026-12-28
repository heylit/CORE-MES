import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5432: fasona önce serbest, sonra şartlı parça gider. Uygunsuz ve kararını bekleyen parça hammaddesi rotada yazılı işte (girdili) hiç gitmez,
// yazılı olmayanda (girdisiz) ancak ikisi de yetmeyince gider (4800 K2). Veriler uydurmadır (ORN-).
type Adet = Partial<Record<KaliteDurumu, number>>;
describe('fasona giden parçanın kalitesi (gerçek PostgreSQL)', { timeout: 200_000 }, () => {
  const { o, istek, olur, uretilen, cevir, firma, gidis, gonder, duzelt, yerde, istasyonda, denge, oda, rafaKoy, donus } = sartliFasonOrtami('stok_fason_gonderim_kalitesi');
  const adet = (e: Emir, a: Adet): Adet => Object.fromEntries(Object.entries(a).map(([k, n]) => [k, n / e.birim]));
  const yerler = async (e: Emir, f: number): Promise<{ istasyon: Adet; firma: Adet }> => ({ istasyon: adet(e, await istasyonda(e)), firma: adet(e, await yerde(e, { firma: f }, e.parti)) });

  for (const rota of ['girdisiz', 'girdili'] as const) {
    const kur = async (serbest: number, sartli = 0, diger: Partial<Record<'karar_bekliyor' | 'red', number>> = {}): Promise<{ e: Emir; f: number }> => {
      const f = await firma();
      return { e: await uretilen({ firma: f, rota }, serbest, sartli, diger), f };
    };
    for (const kalite of ['red', 'karar_bekliyor'] as const) {
      test(`sağlam yeterken ${kalite} gitmez: ${rota}`, async () => {
        const { e, f } = await kur(7, 0, { [kalite]: 3 });
        assert.equal((await gonder(e, 2))[0], 0);
        assert.deepEqual(await yerler(e, f), { istasyon: { serbest: 5, [kalite]: 3 }, firma: { serbest: 2 } });
        assert.equal((await gonder(e, 5))[0], 0);
        assert.deepEqual(await yerler(e, f), { istasyon: { [kalite]: 3 }, firma: { serbest: 7 } });
        assert.equal((await gonder(e, 2))[0], rota === 'girdili' ? 2 : 0);
        assert.deepEqual(await yerler(e, f), rota === 'girdili' ? { istasyon: { [kalite]: 3 }, firma: { serbest: 7 } } : { istasyon: { [kalite]: 1 }, firma: { serbest: 7, [kalite]: 2 } });
        await denge();
      });
      test(`${kalite} parça kararla serbest kalınca öteki sağlam gibi gider: ${rota}`, async () => {
        const { e, f } = await kur(2, 0, { [kalite]: 4 });
        await cevir(e, e.ist.konum, kalite, 'serbest', 3);
        assert.equal((await gonder(e, 5))[0], 0);
        assert.deepEqual(await yerler(e, f), { istasyon: { [kalite]: 1 }, firma: { serbest: 5 } });
        await denge();
      });
    }
    test(`önce serbest, sonra şartlı: ${rota}`, async () => {
      const { e, f } = await kur(5, 3, { red: 1, karar_bekliyor: 1 });
      assert.equal((await gonder(e, 6))[0], 0);
      assert.deepEqual(await yerler(e, f), { istasyon: { sartli: 2, red: 1, karar_bekliyor: 1 }, firma: { serbest: 5, sartli: 1 } });
      await denge();
    });
    test(`şartlı, istasyona daha önce girmiş kırmızıdan önce gider: ${rota}`, async () => {
      const { e, f } = await kur(8, 0, { red: 2 });
      await cevir(e, e.ist.konum, 'serbest', 'sartli', 3);
      await o().sahip.sorgu("UPDATE stok_bakiye SET ilk_giris = ilk_giris - interval '1 day' WHERE parti_id = $1 AND kalite_durumu = 'red'", [e.parti]);
      assert.equal((await gonder(e, 7))[0], 0);
      assert.deepEqual(await yerler(e, f), { istasyon: { sartli: 1, red: 2 }, firma: { serbest: 5, sartli: 2 } });
      await denge();
    });
    test(`istasyon ve depo: serbest iki yerden de şartlıdan önce gider: ${rota}`, async () => {
      const { e, f } = await kur(4, 4, { red: 2 });
      const raf = await oda();
      await rafaKoy(e, raf, 2, 'serbest');
      await rafaKoy(e, raf, 2, 'sartli');
      await gonder(e, 5);
      assert.deepEqual(adet(e, await yerde(e, { firma: f }, e.parti)), { serbest: 4, sartli: 1 });
      assert.deepEqual([adet(e, await istasyonda(e)), adet(e, await yerde(e, { konum: raf }, e.parti))], [{ sartli: 1, red: 2 }, { sartli: 2 }]);
      await denge();
    });
    test(`aynı anda iki gönderim: sağlam bitmeden kırmızı gitmez: ${rota}`, async () => {
      const { e, f } = await kur(8, 0, { red: 2 });
      const c = await Promise.all([gidis(e, 4), gidis(e, 4)]);
      assert.deepEqual(c.map((x) => [x.durum, x.govde.tasinamayan]), [[200, 0], [200, 0]]);
      assert.deepEqual(await yerler(e, f), { istasyon: { red: 2 }, firma: { serbest: 8 } });
      await denge();
    });
    test(`fazla yazılan gidiş düzeltilince parça geldiği kaliteyle istasyona döner: ${rota}`, async () => {
      const { e, f } = await kur(5, 2, { red: 3 });
      const [, hareket] = await gonder(e, 7);
      await olur(duzelt(e, hareket, 4));
      const y = await yerler(e, f);
      assert.equal(y.istasyon.red, 3);
      assert.deepEqual([(y.istasyon.serbest ?? 0) + (y.firma.serbest ?? 0), (y.istasyon.sartli ?? 0) + (y.firma.sartli ?? 0), (y.firma.serbest ?? 0) + (y.firma.sartli ?? 0)], [5, 2, 4]);
      await denge();
    });
  }
  test('kırmızı, depodaki şartlıdan da sonra gider; parça parça gönderimde de sıra aynıdır', async () => {
    for (const gidisler of [[7], [2, 5]]) {
      const f = await firma();
      const e = await uretilen({ firma: f, rota: 'girdisiz' }, 5, 2, { red: 3 });
      const raf = await oda();
      await rafaKoy(e, raf, 2, 'sartli');
      for (const n of gidisler) assert.equal((await gonder(e, n))[0], 0);
      assert.deepEqual(await yerler(e, f), { istasyon: { red: 3 }, firma: { serbest: 5, sartli: 2 } });
      assert.equal((await gonder(e, 1))[0], 0);
      assert.deepEqual(await yerler(e, f), { istasyon: { red: 2 }, firma: { serbest: 5, sartli: 2, red: 1 } });
    }
    await denge();
  });
  // İkinci fasona giden parça mal kabulden çıkar.
  for (const rota of ['girdisiz', 'girdili'] as const) for (const kalite of ['red', 'karar_bekliyor', 'sartli'] as const) {
    test(`mal kabulden ikinci fasona önce serbest gider, ${kalite} arkada kalır: ${rota}`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await uretilen({ firma: f, ikinciFirma: f2, rota, model: 'rota' }, 10, 0);
      await gonder(e, 10);
      await olur(donus(e, 10));
      const yer = (await o().vt.tek<{ konum: number; statu: number | null; parti: number; malzeme: number }>(
        `SELECT b.konum_id AS konum, b.statu_id AS statu, b.parti_id::int AS parti, b.malzeme_id AS malzeme FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
          WHERE k.tur = 'kabul' AND b.miktar > 0 AND b.malzeme_id = $1 ORDER BY b.ilk_giris DESC LIMIT 1`, [e.malzeme]))!;
      const kabuldeki: Emir = { ...e, statu: yer.statu, parti: yer.parti };
      await cevir(kabuldeki, yer.konum, 'serbest', kalite, 3);
      assert.equal((await gonder(e, 2, {}, e.op30))[0], 0);
      assert.deepEqual(adet(e, await yerde(e, { firma: f2 })), { serbest: 2 });
      assert.equal((await gonder(e, 8, {}, e.op30))[0], kalite === 'sartli' ? 0 : 3);
      assert.deepEqual(adet(e, await yerde(e, { firma: f2 })), kalite === 'sartli' ? { serbest: 7, sartli: 3 } : { serbest: 7 });
      await denge();
    });
  }
  test('karar bekleyenle giden parçanın dönüşü: hepsi kalitesiyle karantinaya girer, istasyonda parça kalmaz', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota: 'girdisiz', model: 'karantina' }, 7, 0, { red: 3 });
    assert.equal((await gonder(e, 10))[0], 0);
    await olur(donus(e, 10));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'karantina' }, e.parti), await istasyonda(e)], [{}, { karar_bekliyor: 7, red: 3 }, {}]);
    await denge();
  });
  test('uygunsuzluk kaydıyla ayrılan parça gitmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 10, 0);
    const { lot, emir } = (await o().vt.tek<{ lot: string; emir: string }>('SELECT p.lot_no AS lot, e.emir_no AS emir FROM stok_parti p, uretim_emri e WHERE p.id = $1 AND e.id = $2', [e.parti, e.id]))!;
    const no = `ORN-${randomUUID().slice(0, 8)}`;
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${no}/yaz`, { govde: { no, durum: 'Açık', lot, emir, miktar: 3 }, surum: null }));
    assert.deepEqual(await istasyonda(e), { serbest: 7, red: 3 });
    assert.equal((await gonder(e, 2))[0], 0);
    assert.deepEqual(await yerler(e, f), { istasyon: { serbest: 5, red: 3 }, firma: { serbest: 2 } });
    await denge();
  });
  test('partilere bölünen iş: partinin gönderimi sağlam dururken üst işin lotundaki kırmızıyı almaz', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 7, 0, { red: 3 });
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 4 }, { adet: 6 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const op20 = async (id: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]))!.id;
    const partiler = await Promise.all(c.govde.altEmirIdleri.map(async (id): Promise<Emir> => ({ ...e, id, op20: await op20(id) })));
    assert.deepEqual([(await gidis(partiler[0]!, 4)).govde.tasinamayan, await yerler(e, f)], [0, { istasyon: { serbest: 3, red: 3 }, firma: { serbest: 4 } }]);
    assert.deepEqual([(await gidis(partiler[1]!, 3)).govde.tasinamayan, await yerler(e, f)], [0, { istasyon: { red: 3 }, firma: { serbest: 7 } }]);
    await denge();
  });
  test('partilere bölünen iş: üst işin lotundaki şartlı, istasyona daha önce girmiş kırmızıdan önce gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 3, { red: 3 });
    await o().sahip.sorgu("UPDATE stok_bakiye SET ilk_giris = ilk_giris - interval '1 day' WHERE parti_id = $1 AND kalite_durumu = 'red'", [e.parti]);
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const id = c.govde.altEmirIdleri[0]!;
    const op20 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]))!.id;
    assert.equal((await gidis({ ...e, id, op20 }, 6)).govde.tasinamayan, 0);
    assert.deepEqual(await yerler(e, f), { istasyon: { sartli: 1, red: 3 }, firma: { serbest: 4, sartli: 2 } });
    await denge();
  });
  // En sonda: onaylı eksi satır bırakır, `denge` bundan sonra çağrılmaz.
  for (const rota of ['girdisiz', 'girdili'] as const) test(`onaylı fazla gönderimde fazlası eksiye yazılır, girdisizde kırmızı eksiden önce gider: ${rota}`, async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota }, 5, 0, { red: 3 });
    const [tasinamayan] = await gonder(e, 10, { engelOnayi: true });
    const giden = adet(e, await yerde(e, { firma: f }));
    assert.deepEqual([tasinamayan, giden, (await istasyonda(e)).red ?? 0], rota === 'girdili' ? [3, { serbest: 7 }, 3 * e.birim] : [0, { serbest: 7, red: 3 }, 0]);
    assert.equal((await istasyonda(e)).serbest, -2 * e.birim);
  });
});
