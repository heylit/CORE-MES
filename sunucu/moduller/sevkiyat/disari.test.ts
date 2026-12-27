import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { idariAracinSevkiyatGunleri, koliKalemleri, takvimKayitlari } from './disari.ts';

describe('sevkiyat disari (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  before(async () => { ortam = await testVeritabaniKur('sevkiyat_disari'); });
  after(async () => { await ortam?.kaldir(); });

  test('891 takvim: günü aralıktaki işler sınırlar dahil gelir; iptal ve aralık dışı gelmez; alımda alış noktası, firma adıyla', async () => {
    const kisiId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sevk-disari', parola: 'dogru-parola-1' }));
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Alıcı', 'musteri', $1) RETURNING id", [kisiId]))!.id;
    const musteri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Alıcı Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    const tedarikci = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Tedarik Noktası', 'tedarikci', 39.96, 32.76) RETURNING id"))!.id;
    const is = async (tarih: string, tur: 'teslimat' | 'alim', nokta: number, iptal = false) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, alis_noktasi_id, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, belge_no, iptal_edildi)
       VALUES ($1, $1, $2, $3, $4, 10, 1, 'DNM-1', $5) RETURNING id`,
      [tarih, tur, tur === 'alim' ? nokta : null, tur === 'teslimat' ? nokta : null, iptal ? new Date() : null]))!.id;
    const ilk = await is('2031-03-01', 'teslimat', musteri);
    const alim = await is('2031-03-31', 'alim', tedarikci);
    await is('2031-04-01', 'teslimat', musteri);
    await is('2031-03-15', 'teslimat', musteri, true);

    assert.deepEqual(await o().vt.tx((db) => takvimKayitlari(db, '2031-03-01', '2031-03-31')), [
      { kaynak: 'sevk', kimlik: String(ilk), tarih: '2031-03-01', no: 'DNM-1', baslik: 'Teslimat DNM-1', ilgili: 'Deneme Alıcı', durum: 'Havuzda', bitti: false },
      { kaynak: 'sevk', kimlik: String(alim), tarih: '2031-03-31', no: 'DNM-1', baslik: 'Alım DNM-1', ilgili: 'Tedarik Noktası', durum: 'Havuzda', bitti: false },
    ]);
  });

  test('1525 koli: müşteriye giden elle kalem işin belge no, tarih ve firma adıyla gelir; geliş, kaldırılmış ve iptal işin kalemi gelmez', async () => {
    const kisiId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sevk-koli', parola: 'dogru-parola-1' }));
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Koli Alıcı', 'musteri', $1) RETURNING id", [kisiId]))!.id;
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Koli Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    const is = async (iptal: boolean) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, belge_no, iptal_edildi)
       VALUES ('2031-05-02', '2031-05-02', 'teslimat', $1, 10, 1, 'KOLI-1', $2) RETURNING id`, [nokta, iptal ? new Date() : null]))!.id;
    const kalem = async (yon: 'gidis' | 'gelis', isId: number | null, kaldirildi = false) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, aciklama, elle_turu, adet, is_id, kaldirildi, kaldiran_kisi_id)
       VALUES ('elle', $1, $2, 'Deneme gönderi', 'numune', 24, $3, CASE WHEN $4 THEN now() END, CASE WHEN $4 THEN $5::int END) RETURNING id`,
      [yon, firmaId, isId, kaldirildi, kisiId]))!.id;
    const giden = await kalem('gidis', await is(false));
    const gelen = await kalem('gelis', null);
    const kaldirilan = await kalem('gidis', null, true);
    const iptalde = await kalem('gidis', await is(true));

    const sonuc = await o().vt.tx((db) => koliKalemleri(db, [giden, gelen, kaldirilan, iptalde, 2147483006]));
    assert.equal(sonuc.length, 1);
    assert.deepEqual({ ...sonuc[0], isId: null }, {
      kalemId: giden, isId: null, belgeNo: 'KOLI-1', tarih: '2031-05-02', firmaId, uretimEmriId: null, malzemeNo: null, adet: '24.0000', aciklama: 'Deneme gönderi', firmaAdi: 'Deneme Koli Alıcı',
      kaynak: 'elle', musteriSiparisNo: null,
    });
    assert.deepEqual(await o().vt.tx((db) => koliKalemleri(db, [])), []);
  });

  test('5276 İdari İşler aracının onaylı günleri: iki uç dahil, araç onaylı ya da eski düzende gün onaylı; taslak, dönmüş, geçmiş ve bağsız araç gelmez', async () => {
    const tek = async (sql: string, p: unknown[]) => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    const kisiId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sevk-idari', parola: 'dogru-parola-1' }));
    const nokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('ORN Nokta', 'diger', 39.95, 32.75) RETURNING id", []);
    const idari = (plaka: string) => tek("INSERT INTO idari_isler_arac (plaka, tur, sahiplik, olusturan_kisi_id) VALUES ($1, 'kamyonet', 'sirket', $2) RETURNING id", [plaka, kisiId]);
    const arac = (ad: string, idariAracId: number | null) => tek(
      `INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis, idari_arac_id)
       VALUES ($1, 'kamyonet', 1000, 4, '08:00', '18:00', $2) RETURNING id`, [ad, idariAracId]);
    const i1 = await idari('00 ORN 11'), i2 = await idari('00 ORN 12'), bagsiz = await idari('00 ORN 13');
    const k1 = await arac('ORN Araç 11', i1), k2 = await arac('ORN Araç 12', i2), k3 = await arac('ORN Araç 13', null);
    const planAc = async (tarih: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_plani WHERE tarih = $1', [tarih]))?.id
      ?? await tek("INSERT INTO sevkiyat_plani (tarih, amac) VALUES ($1, 'sure') RETURNING id", [tarih]);
    const sefer = async (tarih: string, aracId: number, seferNo = 1): Promise<{ plan: number; isId: number }> => {
      const plan = await planAc(tarih);
      const isId = await tek(
        `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi)
         VALUES ($1, $1, 'teslimat', $2, 10, 1) RETURNING id`, [tarih, nokta]);
      await o().sahip.sorgu('INSERT INTO sevkiyat_plan_araci (plan_id, arac_id, sefer_no, sofor_kisi_id) VALUES ($1, $2, $3, $4)', [plan, aracId, seferNo, kisiId]);
      await o().sahip.sorgu('INSERT INTO sevkiyat_plan_duragi (plan_id, arac_id, sefer_no, sira, tarih, is_id, alis) VALUES ($1, $2, $3, 1, $4, $5, false)', [plan, aracId, seferNo, tarih, isId]);
      return { plan, isId };
    };
    const onayla = (plan: number, aracId: number, seferNo = 1) =>
      o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET onaylandi = now(), onaylayan_kisi_id = $4 WHERE plan_id = $1 AND arac_id = $2 AND sefer_no = $3', [plan, aracId, seferNo, kisiId]);
    const cikar = (plan: number, aracId: number) =>
      o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET yola_cikis = now(), yola_cikaran_kisi_id = $3 WHERE plan_id = $1 AND arac_id = $2', [plan, aracId, kisiId]);
    const sonuc = (isId: number, deger: string) => o().sahip.sorgu('UPDATE sevkiyat_plan_duragi SET sonuc = $2, sonuc_zamani = now() WHERE is_id = $1', [isId, deger]);
    const gunler = (idariAracId: number, bas: string, bit: string) => o().vt.tx((db) => idariAracinSevkiyatGunleri(db, idariAracId, bas, bit));

    const ilk = await sefer('2031-06-10', k1), eski = await sefer('2031-06-12', k1), yolda = await sefer('2031-06-13', k1), taslak = await sefer('2031-06-11', k1);
    assert.deepEqual(await gunler(i1, '2031-06-10', '2031-06-13'), []);
    await onayla(ilk.plan, k1);
    await o().sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE id = $1', [eski.plan]);
    await onayla(yolda.plan, k1); await cikar(yolda.plan, k1);
    assert.deepEqual(await gunler(i1, '2031-06-10', '2031-06-13'), ['2031-06-10', '2031-06-12', '2031-06-13']);
    assert.deepEqual(await gunler(i1, '2031-06-11', '2031-06-12'), ['2031-06-12']);
    assert.deepEqual(await gunler(i1, '2031-06-11', '2031-06-11'), []);

    // Aynı gün onaylanan başka araç bu aracı saydırmaz; onayı kalkan gün düşer.
    await onayla((await sefer('2031-06-11', k2)).plan, k2); await onayla((await sefer('2031-06-11', k3)).plan, k3);
    assert.deepEqual([await gunler(i1, '2031-06-11', '2031-06-11'), await gunler(i2, '2031-06-11', '2031-06-11'), await gunler(bagsiz, '2031-06-01', '2031-06-30')], [[], ['2031-06-11'], []]);
    await onayla(taslak.plan, k1);
    assert.deepEqual(await gunler(i1, '2031-06-11', '2031-06-11'), ['2031-06-11']);
    await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET onaylandi = NULL, onaylayan_kisi_id = NULL WHERE plan_id = $1 AND arac_id = $2', [taslak.plan, k1]);
    assert.deepEqual(await gunler(i1, '2031-06-11', '2031-06-11'), []);

    // Bütün işlerinin sonucu girilen araç dönmüştür; aynı gün onaylanan ikinci sefer günü geri getirir.
    await sonuc(yolda.isId, 'yapilamadi');
    assert.deepEqual(await gunler(i1, '2031-06-13', '2031-06-13'), []);
    const ikinci = await sefer('2031-06-13', k1, 2);
    assert.deepEqual(await gunler(i1, '2031-06-13', '2031-06-13'), []);
    await onayla(ikinci.plan, k1, 2);
    assert.deepEqual(await gunler(i1, '2031-06-13', '2031-06-13'), ['2031-06-13']);

    const { dun, bugun } = (await o().sahip.tek<{ dun: string; bugun: string }>('SELECT current_date - 1 AS dun, current_date AS bugun'))!;
    await onayla((await sefer(dun, k1)).plan, k1); await onayla((await sefer(bugun, k1)).plan, k1);
    assert.deepEqual(await gunler(i1, dun, bugun), [bugun]);
  });
});
