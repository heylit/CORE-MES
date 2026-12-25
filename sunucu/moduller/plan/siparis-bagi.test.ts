import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { kaynakOku, planlamaKaynagi, siparisBaglari } from './planlama-servis.ts';

// 3297-5 a: Kokpit kartlarının sipariş bağı. Aynı siparişin emirleri aynı gruplama anahtarını taşır; sipariş no, müşteri adı ve kalem
// sırası yalnız siparişi okuyabilene gelir. Bağ motorun okuduğu eke girmez. Veriler uydurmadır.
describe('plan kaynak okuması: sipariş bağı (gerçek PostgreSQL, 3297-5 a)', () => {
  const { yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  before(() => { ({ ortam, yoneticiId } = durum()); });
  const kisi = (ek: readonly Islem[], emir = true): Kullanici => ({
    id: yoneticiId, ad: 'deneme', islemler: [...new Set<Islem>([...(emir ? Object.values(KAYNAK_OKUMA).flat() : []), ...ek])],
  });

  test('aynı siparişin iki kalemindeki emirler tek anahtarda; siparişsiz emir listede yok; okuyamayana no, ad ve kalem null; emir yetkisi yoksa null', async () => {
    const emirAc = async (): Promise<{ id: number; malzemeNo: number }> => {
      const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-05-10');
      return ortam!.sahip.tx(async (db) => {
        const e = (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [b!]))!;
        return { id: e.id, malzemeNo: e.malzeme_no };
      });
    };
    const bir = await emirAc(), iki = await emirAc(), bagsiz = await emirAc();
    const siparisId = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 3297', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-3297', 'onayli', $1, current_date, current_date + 30, 'TRY', 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      for (const [sira, e] of [[1, bir], [2, iki]] as const) {
        const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, $2, $3, 10, 100) RETURNING id', [id, sira, e.malzemeNo]))!.id;
        await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, e.id]);
        // 4371 D3: birinci kalemin iki satırlı takvimi partilere dağıtılmadı; ikinci kalemin tek satırlı takvimi işaret değildir.
        const takvim = sira === 1 ? [[4, '2030-05-01'], [6, '2030-05-20']] : [[10, '2030-05-20']];
        for (const [j, [adet, termin]] of takvim.entries()) {
          await db.sorgu('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4)', [satir, j + 1, adet, termin]);
        }
      }
      return String(id);
    });
    // 4361: kalemin miktarı (numeric(14,3) metni) yalnız siparişi okuyana.
    const MIKTAR = '10.000';
    // 4371 D3: takvim işareti emri görene; siparişi okumayan da görür (yetkiye bakmaz, KURGU madde 3).
    const TAKVIM = { ilkTermin: '2030-05-01', ilkAdet: 4, satirSayisi: 2 };
    const oku = (k: Kullanici) => ortam!.vt.tx((db) => siparisBaglari(db, k, [bir.id, iki.id, bagsiz.id]));

    const gorur = await oku(kisi(['siparisler.oku']));
    assert.deepEqual(gorur?.[String(bir.id)], { siparis: siparisId, no: 'SS-2030-3297', musteri: 'Deneme Müşteri 3297', kalem: 1, miktar: MIKTAR, takvim: TAKVIM });
    assert.deepEqual(gorur?.[String(iki.id)], { siparis: siparisId, no: 'SS-2030-3297', musteri: 'Deneme Müşteri 3297', kalem: 2, miktar: MIKTAR, takvim: null });
    assert.equal(gorur?.[String(bagsiz.id)], undefined);

    // Fiyatı gören ama siparişi okuyamayan da adı görmez: ad yalnız siparisler.oku ile.
    const gormez = await oku(kisi(['siparisler.fiyat-oku']));
    assert.deepEqual(gormez?.[String(bir.id)], { siparis: siparisId, no: null, musteri: null, kalem: null, miktar: null, takvim: TAKVIM });
    assert.deepEqual(gormez?.[String(iki.id)], { siparis: siparisId, no: null, musteri: null, kalem: null, miktar: null, takvim: null });

    assert.equal(await oku(kisi(['siparisler.oku'], false)), null);
    assert.equal(await ortam!.vt.tx((db) => siparisBaglari(db, kisi(['siparisler.oku']), null)), null);
  });

  test('5121: kalan adımı yalnız fason (firmalı, firmasız), bütün adımları biten, kapanan ve iptal emir de siparişine bağlı gelir', async () => {
    const ac = async (): Promise<{ emir: number; malzemeNo: number; tezgah: number; son: number }> => {
      const [tezgah, son] = (await isEmirleriAc([yeniAdim(), yeniAdim({ ad: 'Deneme ikinci' })], 10, '2030-05-10')) as [number, number];
      const e = (await ortam!.sahip.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [tezgah]))!;
      return { emir: e.id, malzemeNo: e.malzeme_no, tezgah, son };
    };
    const [firmali, firmasiz, bitik, biten, iptal] = [await ac(), await ac(), await ac(), await ac(), await ac()];
    const hepsi = [firmali, firmasiz, bitik, biten, iptal];
    const siparis = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri 5121', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-5121', 'onayli', $1, current_date, current_date + 30, 'TRY', 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      for (const [j, x] of hepsi.entries()) {
        const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, $2, $3, 10, 100) RETURNING id', [id, j + 1, x.malzemeNo]))!.id;
        for (const [k, [adet, termin]] of ([[4, '2030-05-01'], [6, '2030-05-20']] as const).entries()) {
          await db.sorgu('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4)', [satir, k + 1, adet, termin]);
        }
        await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, x.emir]);
      }
      const tamam = "durum = 'tamam', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 10";
      await db.sorgu(`UPDATE uretim_emirleri_is_emri SET ${tamam} WHERE id = ANY($1::int[])`, [[firmali.tezgah, firmasiz.tezgah, bitik.tezgah, bitik.son, biten.tezgah, biten.son]]);
      const fason = 'makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 3';
      await db.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, ${fason} WHERE id = $1`, [firmali.son, firma]);
      await db.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, ${fason} WHERE id = $1`, [firmasiz.son]);
      await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now() - interval '2 hours', bitis = now(), saglam_adet = 10 WHERE id = $1", [biten.emir]);
      await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.emir]);
      return String(id);
    });
    const oku = async (k: Kullanici) => (await ortam!.vt.tx((db) => planlamaKaynagi(db, k))).siparisBaglari;
    const gorur = await oku(kisi(['siparisler.oku']));
    assert.deepEqual(hepsi.map((x) => gorur?.[String(x.emir)]?.siparis), hepsi.map(() => siparis));
    assert.deepEqual(hepsi.map((x) => gorur?.[String(x.emir)]?.kalem), [1, 2, 3, 4, 5]);
    assert.deepEqual([biten, iptal].map((x) => gorur?.[String(x.emir)]?.takvim), [null, null], 'kapanan emirde dağıtılacak takvim kalmaz');
    const gormez = await oku(kisi([]));
    const { siparis: anahtar, no, musteri, kalem, miktar } = gormez![String(firmali.emir)]!;
    assert.deepEqual([anahtar, no, musteri, kalem, miktar], [siparis, null, null, null, null]);
    assert.equal(await oku(kisi(['siparisler.oku'], false)), null);
  });

  test('bağ motorun okuduğu eke girmez', async () => {
    const ek = (await ortam!.vt.tx((db) => kaynakOku(db, kisi(['siparisler.oku'])))).ek as Record<string, unknown>;
    assert.equal('siparisBaglari' in ek, false);
    assert.equal(JSON.stringify(ek).includes('Deneme Müşteri 3297'), false);
  });
});
