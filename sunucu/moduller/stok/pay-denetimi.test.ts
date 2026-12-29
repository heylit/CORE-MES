import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { elleYazilaniIzle, payFarklari, payKaydiniAc } from '#cekirdek/test-pay.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import * as sorgular from './sorgular.ts';

// 5247: her stok testinin sonunda koşan denetimin kendisi. Testin elle yazdığı kadarını hesaba katar, aynı malzemedeki gerçek farkı yine söyler. Veriler uydurmadır.
describe('parçanın sahibi: testlerin ortak denetimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici = 0, kart = 0, statu = 0, konum = 0, a = 0, b = 0, sira = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam;
  };
  const ekle = async (sql: string, p: readonly unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const giris = (emir: number, miktar: number): Promise<number> => o().vt.tx(async (db) => {
    await db.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, now())', [kart, konum, statu, miktar]);
    return sorgular.hareketYaz(db, {
      tur: 'giris', malzemeId: kart, partiId: null, partiSecimi: null, kaynakKonumId: null, hedefKonumId: konum, miktar: String(miktar), onayliEksi: false, girisKaynagi: 'uretim', cikisNedeni: null,
      uretimEmriId: emir, geriAlinanId: null, kisiId: yonetici, aciklama: null, kaynakStatuId: null, hedefStatuId: statu, kaynakKaliteDurumu: null, hedefKaliteDurumu: 'serbest', isEmriId: null,
    });
  });
  // Denetim bütün malzemelere bakar; önceki testin bıraktığı fark bu testin sonucu değildir.
  const farklar = async (): Promise<string[]> => (await payFarklari(o().sahip)).filter((x) => /^malzeme \d+/.exec(x)![0] === `malzeme ${String(kart)}`)
    .map((x) => x.replace(/^malzeme \d+(, konum \d+, lot -, hâl \d+)?/, 'M'));
  const tetiksiz = (tablo: string, tetik: string, is: (db: Db) => Promise<unknown>): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu(`ALTER TABLE ${tablo} DISABLE TRIGGER ${tetik}`);
    await is(db);
    await db.sorgu(`ALTER TABLE ${tablo} ENABLE TRIGGER ${tetik}`);
  });
  const elleStok = (fark: number): Promise<unknown> => o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + $2 WHERE malzeme_id = $1', [kart, fark]);
  // İzlenmeyen yazma ürünün yanlış yazdığı pay yerine geçer.
  const bozukPay = (fark: number): Promise<void> => tetiksiz('stok_pay', 'test_elle', (db) => db.sorgu('UPDATE stok_pay SET miktar = miktar + $2 WHERE malzeme_id = $1', [kart, fark]));
  const devir = (hareketId: number | null, miktar: number, eski: number, yeni: number, neden: string): Promise<unknown> => o().vt.tx((db) => db.sorgu(
    `INSERT INTO stok_pay_devri (acilis_id, malzeme_id, konum_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, neden, kisi_id, hareket_id)
     VALUES ((SELECT max(id) FROM stok_pay_acilis WHERE malzeme_id = $1), $1, $2, $3, 'serbest', $4, $5, $6, $7, $8, $9)`, [kart, konum, statu, miktar, eski, yeni, neden, yonetici, hareketId]));

  before(async () => {
    ortam = await testVeritabaniKur('stok_pay_denetimi', { elleStok: true });
    const { sahip, vt } = o();
    await elleYazilaniIzle(sahip);
    await payKaydiniAc(vt);
    yonetici = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Denetim Yazan', kullaniciAdi: 'pay-denetimi', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PZ-', 0)");
    const depo = await ekle("INSERT INTO stok_depo (kod, ad) VALUES ($1, 'Deneme depo') RETURNING id", ['PZ']);
    konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'PZ-01', 'depo_zemini', 'Deneme') RETURNING id", [depo]);
    statu = await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('PZD', $1, 'pzd-10', '#112233', 'YM') RETURNING id", ['OP 10']);
  });
  beforeEach(async () => {
    kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'PZ-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`pz-${String(++sira)}`, sira, JSON.stringify({ id: `pz-${String(sira)}`, com: { ad: 'Deneme' } }), yonetici]))!.no;
    const emir = (): Promise<number> => ekle("INSERT INTO uretim_emri (parca_no, parca_ad, malzeme_no, adet, acan_id, durum) VALUES ('PZD', 'Deneme parça', $2, 5, $1, 'planli') RETURNING id", [yonetici, kart]);
    [a, b] = [await emir(), await emir()];
  });
  after(async () => { await ortam?.kaldir(); });

  test('testin elle değiştirdiği stok fark sayılmaz; aynı malzemede yanlış yazılan pay yine söylenir', async () => {
    await giris(a, 5);
    assert.deepEqual(await farklar(), []);
    await elleStok(2);
    assert.deepEqual(await farklar(), []);
    await bozukPay(1);
    assert.deepEqual(await farklar(), ['M, serbest: stok 5.000, payların toplamı 6.000', `M, serbest, iş ${String(a)}: hesaplanan 5.000, yazılı 6.000`]);
  });
  test('açılıştan önce elle yazılan stok açılışa girer, sonra ikinci kez düşülmez', async () => {
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, 2, now())', [kart, konum, statu]);
    await o().vt.tx((db) => db.sorgu('SELECT stok_pay_ac($1, $2::jsonb)', [kart, JSON.stringify([{ konumId: konum, partiId: null, statuId: statu, kaliteDurumu: 'serbest', uretimEmriId: null, miktar: '2' }])]));
    assert.deepEqual(await farklar(), []);
    await bozukPay(-1);
    assert.equal((await farklar()).length, 2);
  });
  test('ilk hareketin açtığı kayıt boş başlar: ondan önce elle yazılan stok hesapta kalır', async () => {
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'karar_bekliyor', 2, now())", [kart, konum, statu]);
    await giris(a, 5);
    assert.deepEqual(await farklar(), []);
    await bozukPay(1);
    assert.equal((await farklar()).length, 2);
  });
  test('elle değiştirilen ve elle eklenen hareket fark sayılmaz', async () => {
    const h = await giris(a, 5);
    await tetiksiz('stok_hareketi', 'stok_hareketi_degismez', (db) => db.sorgu('UPDATE stok_hareketi SET miktar = 3, uretim_emri_id = $2 WHERE id = $1', [h, b]));
    assert.deepEqual(await farklar(), []);
    await tetiksiz('stok_hareketi', 'test_elle', (db) => db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez').then(() => db.sorgu('UPDATE stok_hareketi SET miktar = 4 WHERE id = $1', [h]))
      .then(() => db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez')));
    assert.deepEqual(await farklar(), [`M, serbest, iş ${String(b)}: hesaplanan 1.000, yazılı 0`]);
  });
  test('açık işin parçası başka işe geçerse söylenir; taşınan parçanın sahibine dönmesi vermek değildir', async () => {
    const h = await giris(a, 5);
    await devir(h, 3, a, b, 'alma');
    assert.deepEqual(await farklar(), [`M: açık iş ${String(a)} parçasını başka işe verdi (${String(b)}, neden alma, 3.000)`]);
    await devir(h, 3, b, a, 'tasima');
    assert.equal((await farklar()).filter((x) => x.includes('neden tasima')).length, 0);
    // Alınandan çoğu dönerse vermektir; tek tek küçük olması gizlemez.
    await devir(h, 1, b, a, 'tasima');
    assert.equal((await farklar()).filter((x) => x.includes('neden tasima')).length, 2);
    await devir(null, 1, a, b, 'tasima');
    assert.equal((await farklar()).filter((x) => x.includes('neden tasima')).length, 3);
  });
});
