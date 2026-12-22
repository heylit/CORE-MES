import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBittiYansit } from './disari.ts';
import { urunKalemiFarki } from './kurallar.ts';

// 4695 D3 (Risk K2, K4): yeniden açılıp yeniden biten emrin sevk kalemi ikinci kez yazılmaz, yeni sağlama eşitlenir. Veriler uydurmadır.
test('kural: fark açık kaleme yazılır; açık kalem yoksa yalnız artış yeni kalem olur', () => {
  const k = (id: number, adet: number, acik = true) => ({ id, adet: String(adet), acik });
  const fark = (kalemler: ReturnType<typeof k>[], saglam: string) => { const f = urunKalemiFarki(kalemler, saglam); return [...f.adetler.map((x) => [x.id, x.adet]), ...(f.yeni === null ? [] : [['yeni', f.yeni]])]; };
  assert.deepEqual(fark([k(1, 8)], '8'), []);
  assert.deepEqual(fark([k(1, 8)], '12'), [[1, '12.0000']]);
  assert.deepEqual(fark([k(1, 8)], '7'), [[1, '7.0000']]);
  assert.deepEqual(fark([k(1, 8)], '0'), [[1, null]]);
  assert.deepEqual(fark([k(1, 5, false), k(2, 3)], '12'), [[2, '7.0000']]);
  assert.deepEqual(fark([k(1, 8, false)], '12'), [['yeni', '4.0000']]);
  assert.deepEqual(fark([k(1, 8, false)], '7'), []);
  assert.deepEqual(fark([k(1, 0.1, false), k(2, 0.2, false)], '0.3'), []);
  // İki açık kalem (bölünmüş yük): düşüş sondan başa dağılır.
  assert.deepEqual(fark([k(1, 5), k(2, 3)], '6'), [[2, '1.0000']]);
  assert.deepEqual(fark([k(1, 5), k(2, 3)], '4'), [[2, null], [1, '4.0000']]);
  assert.deepEqual(fark([k(1, 5, false), k(2, 3), k(3, 2)], '4'), [[3, null], [2, null]]);
  assert.deepEqual(fark([k(1, 5), k(2, 3)], '9'), [[1, '6.0000']]);
});

describe('4695 yeniden biten emrin sevk kalemi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let kisiId = 0;
  let istasyonId = 0;
  let sayac = 0;
  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_yeniden_biten');
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    const im = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('YBE', 'Deneme Merkezi') RETURNING id"))!.id;
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('YBEI', 'Deneme İstasyonu', $1) RETURNING id", [im]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  const emirAc = async (): Promise<number> => {
    sayac += 1;
    return (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, durum, istasyon_id, acan_id) VALUES ($1, 'ORN-P', 'ORN parça', 12, 'planli', $2, $3) RETURNING id`,
      [`ORN-YBE-${String(sayac)}`, istasyonId, kisiId]))!.id;
  };
  const bitti = (uretimEmriId: number, saglamAdet: number) => ortam.vt.tx((db) => emirBittiYansit(db, { uretimEmriId, saglamAdet, kisiId }));
  const kalemler = (e: number) => ortam.sahip.sorgu<{ id: number; adet: number | null; ust: number | null; kaldirildi: boolean }>(
    `SELECT id, adet::float8 AS adet, ust_bekleyen_id AS ust, kaldirildi IS NOT NULL AS kaldirildi FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 ORDER BY id`, [e]);
  const isAc = async (iptal: boolean) => (await ortam.sahip.tek<{ id: number }>(
    `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, durum, iptal_edildi)
     VALUES ('2031-06-01', '2031-06-01', 'teslimat', (SELECT id FROM sevkiyat_noktasi WHERE ad = 'ORN Nokta'), 10, 1, 'havuzda', $1) RETURNING id`,
    [iptal ? '2031-06-01T10:00:00+03:00' : null]))!.id;

  test('bekleyen kalem aynı kimlikle 8 > 12 olur; aynı adetle bitiş değiştirmez, eksilen adet düşer', async () => {
    const e = await emirAc();
    await bitti(e, 8);
    const [ilk] = await kalemler(e);
    await bitti(e, 12);
    assert.deepEqual(await kalemler(e), [{ ...ilk, adet: 12 }]);
    await bitti(e, 12);
    await bitti(e, 11);
    assert.deepEqual(await kalemler(e), [{ ...ilk, adet: 11 }]);
  });

  test('ilk adet işe çevrildiyse yalnız fark yeni kalem olur; işi iptal edilen kaydın yükü iki kez sayılmaz', async () => {
    await ortam.sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, adres) VALUES ('ORN Nokta', 'musteri', 39.9, 32.75, 'ORN Cad. 1')");
    const e = await emirAc();
    await bitti(e, 8);
    const kok = (await kalemler(e))[0]!;
    await ortam.sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [kok.id, await isAc(false)]);
    await bitti(e, 12);
    assert.deepEqual((await kalemler(e)).map((k) => [k.adet, k.ust]), [[8, null], [4, kok.id]]);
    await bitti(e, 12);
    assert.equal((await kalemler(e)).length, 2);

    const i = await emirAc();
    await bitti(i, 8);
    const ik = (await kalemler(i))[0]!;
    await ortam.sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [ik.id, await isAc(true)]);
    await ortam.sahip.sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, ust_bekleyen_id) SELECT kaynak, yon, uretim_emri_id, adet, id FROM sevkiyat_bekleyen WHERE id = $1`, [ik.id]);
    await bitti(i, 12);
    assert.deepEqual((await kalemler(i)).map((k) => k.adet), [8, 12]);
  });

  test('kaldırılmış kalem geri gelmez, yalnız artış yazılır; sağlam sıfırsa bekleyen kalem kalkar; ilk bitişte sıfır sağlam kalem açmaz', async () => {
    const e = await emirAc();
    await bitti(e, 8);
    await ortam.sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE uretim_emri_id = $1', [e, kisiId]);
    await bitti(e, 8);
    assert.equal((await kalemler(e)).length, 1);
    await bitti(e, 10);
    assert.deepEqual((await kalemler(e)).map((k) => [k.adet, k.kaldirildi]), [[8, true], [2, false]]);

    const s = await emirAc();
    await bitti(s, 0);
    assert.deepEqual(await kalemler(s), []);
    await bitti(s, 8);
    await bitti(s, 0);
    assert.deepEqual((await kalemler(s)).map((k) => k.kaldirildi), [true]);
  });

  test('emir bitmeden çıkmış kalem: sıfır sağlamda adedi boş kalır, sağlam girilince yazılır; yeniden bitişte yalnız artış bekler', async () => {
    const e = await emirAc();
    const { id } = (await ortam.sahip.tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, serbest_zamani, tasima, depo_zamani, depo_kisi_id) VALUES ('urun', 'gidis', $1, now(), 'biz', now(), $2) RETURNING id", [e, kisiId]))!;
    const ozet = async () => (await kalemler(e)).map((k) => [k.id === id, k.adet]);
    await bitti(e, 0);
    assert.deepEqual(await ozet(), [[true, null]]);
    await bitti(e, 8);
    assert.deepEqual(await ozet(), [[true, 8]]);
    await bitti(e, 12);
    await bitti(e, 11);
    assert.deepEqual(await ozet(), [[true, 8], [false, 3]]);
  });

  test('iki açık kalemden fazla düşüş ikisine dağılır', async () => {
    const e = await emirAc();
    await bitti(e, 12);
    const kok = (await kalemler(e))[0]!;
    await ortam.sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 8 WHERE id = $1', [kok.id]);
    await ortam.sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, ust_bekleyen_id) VALUES ('urun', 'gidis', $1, 4, $2)", [e, kok.id]);
    await bitti(e, 5);
    assert.deepEqual((await kalemler(e)).map((k) => [k.adet, k.kaldirildi]), [[5, false], [4, true]]);
  });

  test('bitmeden planlanmış kalem adedini ve gününü bitişte alır, sıfır sağlamda bekler', async () => {
    const e = await emirAc();
    await ortam.sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id) VALUES ('urun', 'gidis', $1)", [e]);
    await bitti(e, 0);
    assert.deepEqual((await kalemler(e)).map((k) => [k.adet, k.kaldirildi]), [[null, false]]);
    await bitti(e, 8);
    await bitti(e, 12);
    assert.deepEqual((await kalemler(e)).map((k) => k.adet), [12]);
  });
});
