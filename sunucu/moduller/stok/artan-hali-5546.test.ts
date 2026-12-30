import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ArtanHedefleriCevabi, ArtanParcalarCevabi, IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { adimStatusu } from './servis/adim-plani.ts';
import { artanHedefleri } from './servis/artan-devri.ts';
import { beklenenHaller } from './servis/beklenen-hal.ts';
import { ARAYA, rotaUygulaOrtami, type RotaAdimi, SURE } from './rota-uygula-ortak.test.ts';

const rastgele = (tohum: number) => { let x = tohum; return () => { x = (x * 48271) % 2147483647; return x / 2147483647; }; };

// 5546: bitmiş işten artan parça, onu tam bu hâlde bekleyen açık işe verilir; iki işin rota revizyonu karşılaştırılmaz. Liste ile verme aynı
// cevabı verir. Veriler uydurmadır.
describe('artan parça hâlini bekleyen işe verilir (5546)', { timeout: 280_000 }, () => {
  const t = rotaUygulaOrtami(hataliElleOrtami('artanhal5546'));
  const kapa = async (id: number): Promise<void> => {
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await t.o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, saglam_adet = NULL WHERE id = $1", [id]);
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  };
  const no = async (id: number): Promise<string> => (await t.o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
  const beklemiyor = async (id: number): Promise<string> => `${await no(id)} bu operasyondan çıkan parçayı beklemiyor.`;
  const artani = async (k: Dizi) => (await t.istek<ArtanParcalarCevabi>('yonetici', 'GET', '/stok/artan-parcalar')).govde.satirlar.filter((s) => s.eskiEmirId === k.id);
  type Satir = Awaited<ReturnType<typeof artani>>[number];
  const listede = async (s: Satir, hedef: number): Promise<string | null | undefined> => {
    const c = await t.istek<ArtanHedefleriCevabi>('yonetici', 'GET', `/stok/artan-parcalar/hedefler?eskiEmirId=${s.eskiEmirId}&statuId=${s.statuId}${s.partiId === null ? '' : `&partiId=${s.partiId}`}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.isler.find((x) => x.uretimEmriId === hedef)?.engel;
  };
  const ver = (s: Satir, hedef: number, miktar = s.miktar) => t.istek<{ mesaj?: string; devirId: number }>('yonetici', 'POST', '/stok/artan-parcalar/ver', {
    malzemeId: s.malzemeId, konumId: s.konumId, partiId: s.partiId, statuId: s.statuId, kaliteDurumu: s.kaliteDurumu, eskiEmirId: s.eskiEmirId, uretimEmriId: hedef, miktar,
  });
  // Liste ne diyorsa verme onu yapar.
  const verilmez = async (s: Satir, hedef: number, neden: string): Promise<void> => {
    const c = await ver(s, hedef);
    assert.deepEqual([await listede(s, hedef), c.durum, c.govde.mesaj], [neden, 409, neden]);
  };
  const verilir = async (s: Satir, hedef: number, miktar?: string): Promise<number> => {
    assert.equal(await listede(s, hedef), null);
    const c = await ver(s, hedef, miktar);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.devirId;
  };
  const ayrilan = async (e: number): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id IS NOT NULL', [e]))!.m;
  // Eski rotayla açılan iş OP 10'u sayar, rotası güncellenir ve kapanır; dokuz parçası eski rotanın hâlinde artar.
  const artanli = async () => {
    const k = await t.kur({ stok: '45' });
    const eskiyle = await t.ikinciEmir(k);
    await t.say(k.id, 9, 0, 10);
    await t.guncelle(k, SURE);
    const yeniyle = await t.ikinciEmir(k);
    await kapa(k.id);
    const [s, ...oteki] = await artani(k);
    assert.deepEqual([s?.miktar, oteki.length], ['45', 0], JSON.stringify([s, ...oteki]));
    return { k, eskiyle, yeniyle, s: s! };
  };

  test('K1, K2: eski rotayla açılmış iş alır ve eksisiz biter; yeni rotayla açılmış iş almaz', async () => {
    const { k, eskiyle, yeniyle, s } = await artanli();
    await verilmez(s, yeniyle.id, await beklemiyor(yeniyle.id));
    await verilir(s, eskiyle.id);
    assert.deepEqual([await artani(k), await ayrilan(eskiyle.id)], [[], 45]);
    // OP 10'u kendisi saymadığından OP 20 bitmez, sayılır.
    await t.basla(eskiyle.id, 20);
    await t.sayimYaz(eskiyle.id, 8);
    assert.deepEqual(await t.haller(k.ham), { 'Adım 20/A': 45 });
  });
  test('K3: rotası güncellenmiş hedef, saydığı operasyonun eski hâlindeki parçayı alır', async () => {
    const k = await t.kur({ stok: '65' });
    const hedef = await t.ikinciEmir(k);
    await t.say(hedef.id, 4, 0, 10);
    await t.say(k.id, 9, 0, 10);
    await t.guncelle(k);
    await t.uygula(hedef.id);
    await kapa(k.id);
    const [s] = await artani(k);
    await verilir(s!, hedef.id, '25');
    assert.deepEqual((await artani(k)).map((x) => x.miktar), ['20']);
  });
  test('K9: geri alınan parça eski işin artanına döner', async () => {
    const { k, eskiyle, s } = await artanli();
    const devirId = await verilir(s, eskiyle.id);
    const c = await t.istek('yonetici', 'POST', `/stok/artan-devirleri/${String(devirId)}/geri-al`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await artani(k)).map((x) => x.miktar), await ayrilan(eskiyle.id)], [['45'], 0]);
  });
  test('K5, K15: kolun önündeki adım numarayla değil sırayla bulunur; araya giren adım (OP 40) kolun önündeyse onun parçası beklenir', async () => {
    const k = await t.kur({ stok: '45' });
    const ust = await t.ikinciEmir(k);
    await t.say(k.id, 9, 0, 10);
    await t.guncelle(k, ARAYA);
    await t.uygula(ust.id);
    await t.makineVer(ust.id, true);
    // Üst işin sırası OP 10, OP 40 (araya giren), OP 20, OP 30; kol OP 20'den başlar.
    const kol = await t.kolAyir(ust.id, 3, 4);
    await kapa(k.id);
    const [onlu] = await artani(k);
    await verilmez(onlu!, kol, await beklemiyor(kol));
    assert.equal(await listede(onlu!, ust.id), await beklemiyor(ust.id), 'üst iş OP 10 parçasını artık yeni rotanın hâlinde bekler');
  });
  test('hâlini bildirmeyen eski istemciye iki işin revizyonu karşılaştırılır', async () => {
    const { eskiyle, s } = await artanli();
    const c = await t.istek<ArtanHedefleriCevabi>('yonetici', 'GET', `/stok/artan-parcalar/hedefler?eskiEmirId=${s.eskiEmirId}`);
    assert.equal(c.govde.isler.find((x) => x.uretimEmriId === eskiyle.id)?.engel, 'Rota revizyonu farklı.');
  });

  // Rota güncellenince (D7, D8).
  const KISA: RotaAdimi[] = [{ ad: 'Adım 20', ham: 5 }, { ad: 'Adım 30' }], TEK: RotaAdimi[] = [{ ad: 'Adım 10', ham: 5 }];
  test('K13: parça verilmiş iş OP 10\'u saymadan güncellenir; parça hâlini korur, OP 20 eksisiz sayılır', async () => {
    const { k, eskiyle, s } = await artanli();
    await verilir(s, eskiyle.id);
    assert.equal((await t.uygula(eskiyle.id)).durum, 200);
    assert.deepEqual(await t.adimRevizyonlari(eskiyle.id), { 10: 'A', 20: null, 30: null });
    await t.makineVer(eskiyle.id, true);
    await t.basla(eskiyle.id, 20);
    await t.sayimYaz(eskiyle.id, 8);
    assert.deepEqual([await t.haller(k.ham), await ayrilan(eskiyle.id)], [{ 'Adım 20/B': 45 }, 45]);
  });
  for (const [ad, rota, neden] of [['rotadan çıkarsa', KISA, 'OP 10 bu emirden çıkarılamaz'], ['son adım olursa', TEK, 'OP 10 son adım olamaz']] as const) test(`R7: verilen parçanın operasyonu ${ad} rota uygulanmaz; parça geri alınınca uygulanır`, async () => {
    const { k, eskiyle, s } = await artanli();
    await t.yeniRota(k, rota);
    const devirId = await verilir(s, eskiyle.id);
    const once = [await t.adimRevizyonlari(eskiyle.id), await t.haller(k.ham), await ayrilan(eskiyle.id)];
    const c = await t.uygula(eskiyle.id);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, `OP 10: başka işten bu operasyondan çıkmış parça verildi; ${neden}. Önce verilen parçayı geri alın ya da emri bu rotayla bitirin.`]);
    assert.deepEqual([await t.adimRevizyonlari(eskiyle.id), await t.haller(k.ham), await ayrilan(eskiyle.id)], once);
    assert.equal((await t.istek('yonetici', 'POST', `/stok/artan-devirleri/${String(devirId)}/geri-al`, {})).durum, 200);
    assert.equal((await t.uygula(eskiyle.id)).durum, 200);
  });
  test('K18: hedef arada güncellenmişken geri alınan parça eski işin artanına döner, ayrılan kalmaz', async () => {
    const { k, eskiyle, s } = await artanli();
    const devirId = await verilir(s, eskiyle.id);
    assert.equal((await t.uygula(eskiyle.id)).durum, 200);
    assert.equal((await t.istek('yonetici', 'POST', `/stok/artan-devirleri/${String(devirId)}/geri-al`, {})).durum, 200);
    assert.deepEqual([(await artani(k)).map((x) => x.miktar), await ayrilan(eskiyle.id)], [['45'], 0]);
  });
  const istek = async (s: Satir, e: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>(
    'INSERT INTO stok_artan_istegi (uretim_emri_id, malzeme_id, statu_id, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [e, s.malzemeId, s.statuId, t.yonetici()]))!.id;
  const istekAcik = async (id: number): Promise<boolean> => (await t.o().sahip.tek<{ a: boolean }>('SELECT kapandi IS NULL AS a FROM stok_artan_istegi WHERE id = $1', [id]))!.a;
  test('K8: hedef listesinin sorgu sayısı aday işle artmaz; yazma işlemindeki aynı okuma da', async () => {
    const { k, eskiyle, s } = await artanli();
    const say = (salt: boolean): Promise<[number, number]> => t.tx(async (db) => {
      if (salt) await db.sorgu('SET TRANSACTION READ ONLY');
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      const c = await artanHedefleri(sayan, { eskiEmirId: s.eskiEmirId, statuId: s.statuId });
      return [n, c.isler.length];
    });
    // Yeni işlerin yarı mamul hâlleri ilk soruda açılır.
    const olc = async () => { await say(false); return [await say(true), await say(false)] as const; };
    const ilk = await olc();
    for (let i = 0; i < 4; i += 1) await t.ikinciEmir({ ...k, id: eskiyle.id });
    const son = await olc();
    assert.deepEqual(son.map((x) => x[1]), ilk.map((x) => x[1] + 4));
    assert.deepEqual(son.map((x) => x[0]), ilk.map((x) => x[0]), 'sorgu sayısı');
  });
  // Terminal yalnız verilebilecek parçayı söyler, verilebilecek her parçayı da söyler: rastgele karışık atölye.
  for (const tohum of [1, 2, 3]) test(`K7: terminalin "artan var"ı ile hedef listesi aynıdır, tohum ${String(tohum)}`, async () => {
    const r = rastgele(tohum), k = await t.kur({ stok: '125' });
    // OP 10'u eski rotayla ya da güncellendikten sonra sayan işler. Hiç saymamış işin OP 20'si terminalde görünmez.
    const isler: { id: number; guncel: 'hayir' | 'sayimdan-once' | 'sayimdan-sonra' }[] = [];
    for (const guncel of ['hayir', 'sayimdan-once', 'sayimdan-sonra'] as const) isler.push({ id: (await t.ikinciEmir(k)).id, guncel });
    for (let i = 0; i < 2; i += 1) isler.push({ id: (await t.ikinciEmir(k)).id, guncel: (['hayir', 'sayimdan-once', 'sayimdan-sonra'] as const)[Math.floor(r() * 3)]! });
    await t.say(k.id, 9, 0, 10);
    await t.guncelle(k);
    const guncelle = async (id: number) => { assert.equal((await t.uygula(id)).durum, 200); await t.makineVer(id, true); };
    for (const x of isler.sort(() => r() - 0.5)) {
      if (x.guncel === 'sayimdan-once') await guncelle(x.id);
      await t.say(x.id, 1 + Math.floor(r() * 3), 0, 10);
      if (x.guncel === 'sayimdan-sonra') await guncelle(x.id);
    }
    await kapa(k.id);
    const s = (await artani(k))[0]!;
    const goruldu = new Set<boolean>();
    for (const x of isler) {
      const ist = (await t.o().sahip.tek<{ i: number }>('SELECT istasyon_id AS i FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.id]))!.i;
      const c = await t.istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(ist)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const satir = c.govde.isler.find((y) => y.uretimEmriId === x.id && y.opNo === 20)?.malzemeler.find((m) => m.tasinan);
      assert.ok(satir !== undefined, `terminalde satırı var: ${JSON.stringify(x)}`);
      const listeEngeli = await listede(s, x.id);
      assert.equal(satir.artan != null, listeEngeli === null, `${JSON.stringify(x)}: ${String(listeEngeli)}`);
      assert.equal(listeEngeli === null, x.guncel !== 'sayimdan-once', JSON.stringify(x));
      goruldu.add(listeEngeli === null);
    }
    assert.equal(goruldu.size, 2, 'iki cevap da görülür');
    await verilir(s, isler.find((x) => x.guncel !== 'sayimdan-once')!.id);
  });
  test('K17: rota revizyonu olmayan işe verilmez; liste ve verme aynı cümleyi yazar', async () => {
    const { eskiyle, s } = await artanli();
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await t.o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = $1', [eskiyle.id]);
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    await verilmez(s, eskiyle.id, 'Rota revizyonu bilinmiyor.');
  });
  test('K16: dallı rotada kol kendi dalındaki önceki operasyonun parçasını bekler; numarası daha yakın öteki dalınkini beklemez', async () => {
    const x = await t.kur({ stok: '45', adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'B', oncul: [], ikinci: '2' }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, oncul: [20, 15] }] });
    const kol = await t.kolAyir(x.id, 3, 4);
    const urun = (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.id]))!.m;
    const [haller, onlu, onBesli] = await t.tx(async (db) => {
      const hali = (opNo: number) => adimStatusu!(db, { malzemeNo: urun, opNo, uretimEmriId: x.id });
      return [(await beklenenHaller(db, [kol])).get(kol)!, await hali(10), await hali(15)] as const;
    });
    assert.ok(onlu !== null && onBesli !== null && onlu !== onBesli);
    assert.deepEqual([haller.has(onlu), haller.has(onBesli)], [true, false]);
  });
  test('K14: iş yeni rotayla o parçayı beklemeyince onay isteği kapanır', async () => {
    const { eskiyle, s } = await artanli();
    const id = await istek(s, eskiyle.id);
    assert.equal((await t.uygula(eskiyle.id)).durum, 200);
    assert.equal(await istekAcik(id), false);
    await verilmez(s, eskiyle.id, await beklemiyor(eskiyle.id));
  });
  test('R8: iş güncellenince de aynı parçayı bekliyorsa onay isteği açık kalır', async () => {
    const k = await t.kur({ stok: '65' });
    const hedef = await t.ikinciEmir(k);
    await t.say(hedef.id, 4, 0, 10);
    await t.say(k.id, 9, 0, 10);
    await t.guncelle(k);
    await kapa(k.id);
    const s = (await artani(k))[0]!;
    const id = await istek(s, hedef.id);
    assert.equal((await t.uygula(hedef.id)).durum, 200);
    assert.equal(await istekAcik(id), true);
  });
  for (const guncel of [false, true]) test(`K5: kol, önündeki operasyondan çıkmış parçayı alır (kaynak iş ${guncel ? 'güncellenmiş' : 'güncellenmemiş'})`, async () => {
    const k = await t.kur({ stok: '45' });
    const ust = await t.ikinciEmir(k);
    await t.say(k.id, 9, 0, 10);
    if (guncel) await t.guncelle(k, SURE);
    await t.makineVer(ust.id, true);
    const kol = await t.kolAyir(ust.id, 2, 4);
    await kapa(k.id);
    const [s] = await artani(k);
    await verilir(s!, kol, '20');
    assert.equal(await ayrilan(kol), 20);
  });
});
