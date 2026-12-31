import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { defterFarklariCevabi, type LotSayaclari } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { lotSayaclari, lotSayaclariIsi, lotSayaclariniUnut, yazilamayanSayimCozucusuKaydet } from './lot-sayaclari.ts';
import { lotSayaciOrtami, ozet } from './lot-sayaclari-ortak.test.ts';

// 5522: her sayaç, gerçek sayımın yazdığı kayıt üzerinde; programın artık yazmadığı hâller kayda elle yazılır. Veriler uydurmadır.
describe('5522 lot takibi sayaçları (gerçek PostgreSQL)', () => {
  const t = lotSayaciOrtami('stok_lot_sayaclari'), { o, istek, lotluIs, lotsuzIs, sayaclar, hesapla } = t;
  const sahip = () => o().sahip;
  const tetiksiz = (sql: string, p: unknown[]): Promise<void> => sahip().tx(async (db) => {
    for (const t of ['stok_hareketi_degismez', 'stok_hareketi_fisli']) await db.sorgu(`ALTER TABLE stok_hareketi DISABLE TRIGGER ${t}`);
    await db.sorgu(sql, p);
    await db.sorgu('SET CONSTRAINTS ALL IMMEDIATE');
    for (const t of ['stok_hareketi_degismez', 'stok_hareketi_fisli']) await db.sorgu(`ALTER TABLE stok_hareketi ENABLE TRIGGER ${t}`);
  });
  // İşin ürün kartına yazılan son girişi.
  const giris = (x: Dizi, ek: string): Promise<void> => tetiksiz(
    `UPDATE stok_hareketi SET ${ek} WHERE id = (SELECT max(id) FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1))`, [x.id]);
  const lotluSatir = (x: Dizi, ek: string): Promise<unknown> => sahip().sorgu(`UPDATE stok_bakiye SET ${ek} WHERE malzeme_id = $1 AND miktar > 0 AND parti_id IS NOT NULL AND konum_id = $2`, [x.ham, x.konum]);
  const biten = async (): Promise<Dizi> => { const x = await lotluIs(); await t.kalaniSay(x.id, 9); return x; };
  afterEach(() => { yazilamayanSayimCozucusuKaydet(null); });

  test('hammaddesi lotsuz verilen iş tek iş ve "hammadde" nedeniyle; geri alınan hareket sayılmaz, işareti olmayan iş hiçbir sayaca girmez', async () => {
    const x = await lotsuzIs(), eski = await t.kur();
    await t.say(eski.id, 9);
    assert.deepEqual([(await hesapla(eski.id)).bakilan, await sayaclar(eski.id)], [0, {}]);
    const ilk = await hesapla(x.id);
    assert.deepEqual([ilk.lotsuz.is, ilk.lotsuz.nedenler.map((n) => [n.neden, n.is, n.hareket === ilk.lotsuz.sayi])], [1, [['hammadde', 1, true]]]);
    assert.deepEqual(ilk.lotsuz.isler.map((i) => i.emirId), [x.id]);
    // Sonraki sayımların lotsuzluğu ilk verişin sonucudur: neden değişmez, hareket artar.
    await t.kalaniSay(x.id, 9);
    const son = await hesapla(x.id);
    assert.deepEqual([son.lotsuz.is, son.lotsuz.nedenler.map((n) => n.neden), son.lotsuz.sayi > ilk.lotsuz.sayi, son.tutmayan.sayi], [1, ['hammadde'], true, 0]);
    const h = (await sahip().tek<{ id: number }>("SELECT min(id)::int AS id FROM stok_hareketi WHERE uretim_emri_id = $1 AND is_emri_id IS NOT NULL AND tur = 'cikis'", [x.id]))?.id
      ?? (await sahip().tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'giris'", [x.id]))!.id;
    await tetiksiz(`INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu, geri_alinan_id, kisi_id)
      SELECT 'geri_alma', malzeme_id, miktar, hedef_konum_id, kaynak_konum_id, hedef_statu_id, kaynak_statu_id, hedef_kalite_durumu, kaynak_kalite_durumu, id, kisi_id FROM stok_hareketi WHERE id = $1`, [h]);
    assert.equal((await hesapla(x.id)).lotsuz.sayi, son.lotsuz.sayi - 1);
  });

  test('ürüne fazla, eksik ve serbest giren şartlı parça; şartlının fazlası hata sayılmaz', async () => {
    const x = await biten();
    assert.deepEqual(await sayaclar(x.id), {});
    await giris(x, 'miktar = miktar + 1');
    assert.deepEqual(await sayaclar(x.id), { tutmayan: { sayi: 1, is: 1, fazla: 1 } });
    await giris(x, 'miktar = miktar - 2');
    assert.deepEqual(await sayaclar(x.id), { tutmayan: { sayi: 1, is: 1, eksik: 1 } });

    const y = await lotluIs(), [a] = await t.hataliylaBitir(y.id, 7, 2);
    await t.karar(a!, 'sartli_kabul');
    await t.kalaniSay(a!.kol, 2);
    await t.kalaniSay(y.id, 9);
    assert.deepEqual((await hesapla(y.id)).tutmayan.sayi, 0);
    const urun = '(SELECT malzeme_no FROM uretim_emri WHERE id = $1)';
    await tetiksiz(`UPDATE stok_hareketi SET hedef_kalite_durumu = 'serbest' WHERE uretim_emri_id IN ($1, $2) AND malzeme_id = ${urun}`, [y.id, a!.kol]);
    assert.deepEqual(await sayaclar(y.id), { tutmayan: { sayi: 1, is: 1, sartliEksik: 1 } });
  });

  test('sayılmadan kalan parça hata değildir; bitmemiş iş ürün hesabına girmez', async () => {
    const x = await lotluIs();
    await t.say(x.id, 9, 0, 10);
    assert.deepEqual([(await hesapla(x.id)).biten, await sayaclar(x.id)], [0, {}]);
    await t.kalaniSay(x.id, 7);
    const s = await hesapla(x.id);
    assert.deepEqual([s.biten, ozet(s)], [1, { kalan: { sayi: 2, is: 1 } }]);
  });

  test('karar bekleyen ve reddedilen satır lotlu ve lotsuz; şartlı ve serbest sayılmaz. Lotlu eksi ve yan yana artı eksi', async () => {
    const x = await lotluIs();
    for (const [kalite, sayi] of [['sartli', 0], ['karar_bekliyor', 1], ['red', 1], ['serbest', 0]] as const) {
      await lotluSatir(x, `kalite_durumu = '${kalite}'`);
      assert.deepEqual(await sayaclar(x.id), sayi === 0 ? {} : { tutansiz: { sayi, is: 1, lotlu: 1 } }, kalite);
    }
    // Aynı yerde lotsuz eksi: işin oraya lotsuz yazdığı hareket yoksa başkasınındır.
    await sahip().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', -5, now()), ($1, $2, 'red', 3, now())", [x.ham, x.konum]);
    assert.deepEqual(await sayaclar(x.id), {});
    for (const [yon, kalite, miktar] of [['kaynak', 'serbest', 5], ['hedef', 'red', 3]] as const) await tetiksiz(
      `INSERT INTO stok_hareketi (tur, malzeme_id, miktar, ${yon}_konum_id, ${yon}_kalite_durumu, uretim_emri_id, kisi_id, cikis_nedeni, giris_kaynagi)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [yon === 'kaynak' ? 'cikis' : 'giris', x.ham, miktar, x.konum, kalite, x.id, t.yonetici(), yon === 'kaynak' ? 'fire' : null, yon === 'hedef' ? 'uretim' : null]);
    const { lotsuz, ...oteki } = await sayaclar(x.id);
    assert.deepEqual(oteki, { yanYana: { sayi: 1, is: 1 }, tutansiz: { sayi: 1, is: 1, lotsuz: 1 } });
    assert.deepEqual(lotsuz, { sayi: 2, is: 1, nedenler: [{ neden: 'oteki', is: 1, hareket: 2 }], otekiler: [{ baslik: 'Açıklaması yok', is: 1 }], otekiCok: true });
    await lotluSatir(x, 'miktar = -4');
    const s = await hesapla(x.id);
    assert.deepEqual([s.eksi.sayi, s.yanYana.sayi], [1, 1]);
    assert.notEqual(s.eksi.enEski, null);
  });

  test('dağıtılan işin lotu kendinindir; eskiden bölünmüş işte lot üst işte duruyorsa sayılır; hatalı parçanın kolu bölünme sayılmaz. İşareti yalnız üstünde olan kol da sayılır', async () => {
    const x = await lotluIs(), y = await lotluIs();
    await t.hataliylaBitir(y.id, 7, 2);
    assert.deepEqual((await hesapla(y.id)).ustLot.sayi, 0);
    const [kol] = await t.dagit(x.id, [5, 4]);
    assert.equal((await sayaclar(x.id)).ustLot, undefined);
    // 5500'den önce bölünmüş iş: partilerin lotu üst işin numarasındadır.
    await sahip().sorgu('UPDATE stok_refakat_partisi SET uretim_emri_id = $1, sira = sira + 100 * uretim_emri_id WHERE uretim_emri_id IN (SELECT id FROM uretim_emri WHERE ust_emir_id = $1)', [x.id]);
    assert.deepEqual((await sayaclar(x.id)).ustLot, { sayi: 2, is: 1, hammadde: 2 });
    // SmartES'in reddettiği sayım, stokta izi olmasa da kolun işine yazılır.
    const adim = async (e: number): Promise<number> => (await sahip().tek<{ id: number }>('SELECT min(id) AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e]))!.id;
    const kolAdimi = await adim(kol!), eski = await adim((await t.kur()).id);
    assert.equal((await hesapla(x.id)).yazilamayan, null);
    yazilamayanSayimCozucusuKaydet(async () => [{ isEmriId: kolAdimi, neden: 'diger' }, { isEmriId: kolAdimi, neden: 'emir-kapali' }, { isEmriId: kolAdimi, neden: 'diger' }, { isEmriId: eski, neden: 'diger' }]);
    assert.deepEqual((await sayaclar(x.id)).yazilamayan, { sayi: 3, is: 1, nedenler: [{ neden: 'diger', sayi: 2 }, { neden: 'emir-kapali', sayi: 1 }] });
  });

  test('programın lot seçtiği sayım denetim izinden; kararı lota yazılmamış kayıt iki hâlde', async () => {
    const x = await lotluIs(), eski = await t.kur();
    for (const [e, gun, aday] of [[x.id, 0, 3], [x.id, 5, 2], [x.id, 31, 9], [eski.id, 0, 9]] as const) await sahip().sorgu(
      `INSERT INTO denetim_kaydi (zaman, yontem, yol, govde) VALUES (now() - make_interval(days => $1), 'POST', '/stok/uretim-lotlari/sayim-lotu', $2)`, [gun, JSON.stringify({ uretimEmriId: e, adaylar: Array.from({ length: aday }, (_, i) => `L${String(i)}`) })]);
    assert.deepEqual(await sayaclar(x.id, eski.id), { lotSecilen: { sayi: 2, is: 1, sonGun: 1, enCokAday: 3 } });

    const y = await lotluIs(), [a] = await t.hataliylaBitir(y.id, 7, 2);
    assert.deepEqual((await hesapla(y.id)).lotsuzKarar.sayi, 0, 'karar daha verilmedi');
    await sahip().sorgu("UPDATE uretim_emirleri_hatali_kaydi SET karar = 'kabul', karar_zamani = now(), karar_kisi_id = $2, rework_is_emri_id = NULL, tekrar_is_emri_id = NULL WHERE id = $1", [a!.kayit, t.yonetici()]);
    assert.deepEqual((await sayaclar(y.id)).lotsuzKarar, { sayi: 1, is: 1, kararsizLot: 1 });
    await sahip().sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL WHERE hatali_kaydi_id = $1', [a!.kayit]);
    assert.deepEqual((await sayaclar(y.id)).lotsuzKarar, { sayi: 1, is: 1, kayitsizLot: 1 });
  });

  test('uç: ayar kapalı, hesap yok, güncel ve eski hesap ayrı görünür; yetkisiz okuyamaz, hesap kayıt yazmaz', async () => {
    const ayar = (deger: boolean) => sahip().sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.gece-is-karsilastirmasi', $1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), t.yonetici()]);
    const uc = async (): Promise<LotSayaclari | null | undefined> => { const c = await istek('yonetici', 'GET', '/stok/defter-farklari'); assert.equal(c.durum, 200, JSON.stringify(c.govde)); return defterFarklariCevabi.parse(c.govde).lotSayaclari; };
    lotSayaclariniUnut();
    assert.equal(await uc(), null, 'ayar kapalı doğar');
    assert.notEqual(await lotSayaclariIsi(o().vt), undefined, 'kapalıyken tur bekler');
    await ayar(true);
    assert.deepEqual(await uc(), { zaman: null, guncel: false, sayaclar: null }, 'hesap yokken sıfır uydurulmaz');
    const x = await lotsuzIs();
    const once = await sahip().tek('SELECT (SELECT count(*) FROM stok_hareketi) AS h, (SELECT count(*) FROM denetim_kaydi) AS d');
    assert.equal(await lotSayaclariIsi(o().vt), undefined);
    assert.deepEqual(await sahip().tek('SELECT (SELECT count(*) FROM stok_hareketi) AS h, (SELECT count(*) FROM denetim_kaydi) AS d'), once);
    const ilk = (await uc())!;
    assert.deepEqual([ilk.guncel, ilk.sayaclar?.lotsuz.isler.some((i) => i.emirId === x.id)], [true, true]);
    assert.equal((await istek('planlama', 'GET', '/stok/defter-farklari')).durum, 403);
    // Aynı gece yeniden sayılmaz; yarıda kalan gecede eski sayı eski diye kalır.
    await lotSayaclariIsi(o().vt);
    assert.equal((await uc())!.zaman, ilk.zaman);
    await sahip().sorgu('ALTER TABLE uretim_sayimi RENAME TO uretim_sayimi_yok');
    try { await assert.rejects(lotSayaclariIsi(o().vt, 2 - 24)); } finally { await sahip().sorgu('ALTER TABLE uretim_sayimi_yok RENAME TO uretim_sayimi'); }
    const eski = await o().vt.okumaTx((db) => lotSayaclari(db, 2 - 24));
    assert.deepEqual([eski?.guncel, eski?.zaman], [false, ilk.zaman]);
    await ayar(false);
    assert.equal(await uc(), null, 'kapatılınca bellekteki sayı gösterilmez');
  });
});
