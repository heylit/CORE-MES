import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { talimatOkumaDurumlari, talimatOkunduYaz, talimatOkunmamisMi } from './disari.ts';

// Talimat okuma defteri (3968 a): iş emri başına kişi onayı, sürüm değişince yeniden sorulur, defter değişmez.
let ortam: TestVeritabani | undefined;
const o = (): TestVeritabani => {
  if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
  return ortam;
};

describe('Talimat okuma defteri (3968)', () => {
  let ali = 0;
  let veli = 0;
  let urun = 0;
  let operasyonId = 0;
  before(async () => {
    ortam = await testVeritabaniKur('rota_talimat_okuma');
    ali = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Ali', kullaniciAdi: 'ali', parola: 'dogru-parola-1' }));
    veli = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Veli', kullaniciAdi: 'veli', parola: 'dogru-parola-1' }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TO-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('to-dnm-1', 'mamul', 'TO-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'to-dnm-1', com: { ad: 'Deneme mamul' } }), ali],
    ))!.no;
    const rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urun, ali]))!.id;
    operasyonId = (await ortam.sahip.tek<{ id: number }>(
      'INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2) RETURNING id', [urun, rev]))!.id;
    for (const surum of [1, 2]) {
      await ortam.sahip.sorgu(
        "INSERT INTO rota_talimati (malzeme_id, op_no, operasyon_id, surum, metin, yazan_kisi_id) VALUES ($1, 10, $2, $3, 'Deneme talimat', $4)",
        [urun, operasyonId, surum, ali]);
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('kişi bazlı onay: başkasının okuması saymaz; ikinci onay yeni satır açmaz; yeni sürüm yeniden sorar; künye OP numarasıyla da çözülür', async () => {
    const v1 = { malzemeNo: urun, opNo: 10, operasyonId, surum: 1 };
    const v2 = { ...v1, surum: 2 };
    assert.equal(await o().vt.tx((db) => talimatOkunmamisMi(db, ali, 501, v1)), true);
    await o().vt.tx((db) => talimatOkunduYaz(db, ali, { isEmriId: 501, talimat: v1 }));
    await o().vt.tx((db) => talimatOkunduYaz(db, ali, { isEmriId: 501, talimat: v1 }));
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM rota_talimat_okuma'))!.n, 1, 'ikinci onay yeni satır açmaz');
    assert.equal(await o().vt.tx((db) => talimatOkunmamisMi(db, ali, 501, v1)), false);
    assert.equal(await o().vt.tx((db) => talimatOkunmamisMi(db, veli, 501, v1)), true, 'başkasının okuması saymaz');
    assert.equal(await o().vt.tx((db) => talimatOkunmamisMi(db, ali, 502, v1)), true, 'başka iş emrinde yeniden sorulur');
    assert.equal(await o().vt.tx((db) => talimatOkunmamisMi(db, ali, 501, v2)), true, 'yeni sürüm yeniden sorulur');
    assert.equal(await o().vt.tx((db) => talimatOkunmamisMi(db, ali, 501, { ...v1, operasyonId: null })), false, 'operasyon kimliksiz künye OP numarasıyla');
  });

  test('durumlar: talimatsız iş emri haritada yok, okunmamış tamam değil, ilk okuma kişi ve anla; çözülemeyen künye yazılamaz; defter değişmez', async () => {
    const v1 = { malzemeNo: urun, opNo: 10, operasyonId, surum: 1 };
    await o().vt.tx((db) => talimatOkunduYaz(db, veli, { isEmriId: 501, talimat: v1 }));
    const d = await o().vt.tx((db) => talimatOkumaDurumlari(db, [
      { isEmriId: 501, talimat: v1 }, { isEmriId: 503, talimat: v1 }, { isEmriId: 504, talimat: null }, { isEmriId: 505, talimat: { ...v1, surum: 9 } },
    ]));
    assert.deepEqual([...d.keys()].sort(), [501, 503, 505]);
    assert.equal(d.get(501)?.tamam, true);
    assert.equal(d.get(501)?.kisiId, ali, 'ilk okuyan');
    assert.match(d.get(501)?.an ?? '', /^\d{4}-\d\d-\d\dT/);
    assert.deepEqual(d.get(503), { tamam: false, kisiId: null, an: null });
    assert.deepEqual(d.get(505), { tamam: false, kisiId: null, an: null }, 'rotada olmayan sürüm okunmuş sayılmaz');
    await assert.rejects(o().vt.tx((db) => talimatOkunduYaz(db, ali, { isEmriId: 506, talimat: { ...v1, surum: 9 } })), /talimat sürümü rotada bulunamadı/);
    await assert.rejects(o().vt.tx((db) => db.sorgu('DELETE FROM rota_talimat_okuma')), 'defter silinmez');
    await assert.rejects(o().vt.tx((db) => db.sorgu('UPDATE rota_talimat_okuma SET kisi_id = kisi_id')), 'defter değişmez');
  });
});
