import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { durumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { emirProjeleri, kaynakOku, planlamaKaynagi, siparisBaglari } from './planlama-servis.ts';

// 4361: Kokpit plan sırasının Sipariş adedi ve Proje sütunlarının kaynağı. Sipariş adedi kalemin miktarıdır (bölünmüş kalemde her emre
// aynı kalem miktarı, toplanmaz) ve yalnız siparişi okuyana gelir; proje emri okuyana gelir, emir dilimini okuyamayana null. Veriler uydurmadır.
describe('plan kaynak okuması: plan sırası bilgileri (gerçek PostgreSQL, 4361)', () => {
  const { yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  before(() => { ({ ortam, yoneticiId } = durum()); });
  const kisi = (ek: readonly Islem[], emir = true): Kullanici => ({
    id: yoneticiId, ad: 'deneme', islemler: [...new Set<Islem>([...(emir ? Object.values(KAYNAK_OKUMA).flat() : []), ...ek])],
  });
  const emirAc = async (): Promise<{ id: number; malzemeNo: number }> => {
    const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-05-10');
    return ortam!.sahip.tx(async (db) => {
      const e = (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [b!]))!;
      return { id: e.id, malzemeNo: e.malzeme_no };
    });
  };

  test('bölünmüş kalemde her emre kalemin miktarı gelir (toplanmaz); siparişi okuyamayana null', async () => {
    const bir = await emirAc(), iki = await emirAc();
    await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri 4361', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const sp = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-4361', 'onayli', $1, current_date, current_date + 30, 'TRY', 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 25, 100) RETURNING id', [sp, bir.malzemeNo]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = ANY($2::int[])', [satir, [bir.id, iki.id]]);
    });
    const gorur = await ortam!.vt.tx((db) => siparisBaglari(db, kisi(['siparisler.oku']), [bir.id, iki.id]));
    assert.equal(gorur?.[String(bir.id)]?.miktar, '25.000');
    assert.equal(gorur?.[String(iki.id)]?.miktar, '25.000');
    const gormez = await ortam!.vt.tx((db) => siparisBaglari(db, kisi([]), [bir.id, iki.id]));
    assert.equal(gormez?.[String(bir.id)]?.miktar, null);
  });

  test('emrin projesi kod ve adıyla; projesiz emir listede yok; emir okumayana null; kaynak cevabında var, motor ekinde yok', async () => {
    const projeli = await emirAc(), projesiz = await emirAc();
    await ortam!.sahip.tx(async (db) => {
      const p = (await db.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.4361', 'ORN proje 4361', $1) RETURNING id", [yoneticiId]))!.id;
      await db.sorgu('UPDATE uretim_emri SET proje_id = $1 WHERE id = $2', [p, projeli.id]);
      // Test ortamı emri deneme projesine açar; projesiz emir için bağ kaldırılır.
      await db.sorgu('UPDATE uretim_emri SET proje_id = NULL WHERE id = $1', [projesiz.id]);
    });
    const l = await ortam!.vt.tx((db) => emirProjeleri(db, [projeli.id, projesiz.id]));
    assert.deepEqual(l?.[String(projeli.id)], { kod: 'ORN.4361', ad: 'ORN proje 4361' });
    assert.equal(l?.[String(projesiz.id)], undefined);
    assert.equal(await ortam!.vt.tx((db) => emirProjeleri(db, null)), null);

    const cevap = await ortam!.vt.tx((db) => planlamaKaynagi(db, kisi([])));
    assert.deepEqual(cevap.emirProjeleri?.[String(projeli.id)], { kod: 'ORN.4361', ad: 'ORN proje 4361' });
    const ek = (await ortam!.vt.tx((db) => kaynakOku(db, kisi([])))).ek;
    assert.equal(JSON.stringify(ek).includes('ORN proje 4361'), false);
    const emirsiz = await ortam!.vt.tx((db) => planlamaKaynagi(db, kisi([], false)));
    assert.equal(emirsiz.emirProjeleri ?? null, null);
  });

  test('5312: rota bekleyen emrin işareti kaynak cevabında var, motor ekinde yok; emir okumayana null', async () => {
    const bekleyen = await emirAc(), oteki = await emirAc();
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET rota_bekliyor = true, durum = 'taslak', kaynak_rota_revizyonu_id = NULL, istasyon_id = NULL WHERE id = $1", [bekleyen.id]);
    const cevap = durumCevabi.parse(await ortam!.vt.tx((db) => planlamaKaynagi(db, kisi([]))));
    assert.deepEqual([cevap.emirIsaretleri?.[String(bekleyen.id)], cevap.emirIsaretleri?.[String(oteki.id)]], [{ rotaBekliyor: true }, undefined]);
    const ek = (await ortam!.vt.tx((db) => kaynakOku(db, kisi([])))).ek;
    assert.equal(JSON.stringify(ek).includes('emirIsaretleri'), false);
    assert.equal((await ortam!.vt.tx((db) => planlamaKaynagi(db, kisi([], false)))).emirIsaretleri, null);
  });
});
