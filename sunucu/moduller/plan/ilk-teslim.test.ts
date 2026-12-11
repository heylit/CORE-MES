import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4371 madde 2: iki satırlı teslim takvimi partilere dağıtılmamış emrin son adımı ilk satırı termininin gün sonundan sonra çıkarıyorsa
// adımın yerleşiminde uyarı; ilk satır yetişiyorsa uyarı yok. Emrin dizilişi değişmez. Veriler uydurmadır.
describe('plan: dağıtılmamış takvimde ilk teslim uyarısı (gerçek PostgreSQL, 4371 D3)', () => {
  const { c, tamam, yeniAdim, isEmirleriAc, planOku, taslaktaOner, yer, durum } = planTestOrtami();
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let sayac = 0;
  before(() => { ({ ortam, yoneticiId } = durum()); });

  // 10 adetlik tek adımlı emir (adım 60 dk/adet), 10 adetlik kaleme bağlı; takvim 4 (ilk termin) + 6 (2030-06-30).
  const emirKur = async (ilkTermin: string): Promise<{ isEmriId: number; emirId: number; ilkSatir: number }> => {
    sayac += 1;
    const [g] = await isEmirleriAc([yeniAdim({ ayarSuresiDk: 0, birimSureDk: 60 })], 10, '2030-06-30');
    return ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Müşteri 4371-${String(sayac)}`, yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ($1, 'onayli', $2, '2020-01-01', '2030-06-30', 20, $3, $3, now()) RETURNING id`, [`SS-2030-4371-${String(sayac)}`, firma, yoneticiId]))!.id;
      const e = (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [g!]))!;
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 5) RETURNING id', [id, e.malzeme_no]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, e.id]);
      const ilk = (await db.tek<{ id: number }>('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 1, 4, $2) RETURNING id', [satir, ilkTermin]))!.id;
      await db.sorgu("INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 2, 6, '2030-06-30')", [satir]);
      return { isEmriId: g!, emirId: e.id, ilkSatir: ilk };
    });
  };
  const ilkTeslimUyarisi = (u: readonly string[]) => u.filter((x) => /: ilk teslim \(.*\) geç kalıyor; takvimi dağıtın$/.test(x));

  test('ilk satır (4 adet) geçmiş terminde: son adımda uyarı; termini ileri alınınca uyarı kalkar, emrin yeri değişmez', async () => {
    const { isEmriId: g, ilkSatir } = await emirKur('2020-01-10');
    const p = await taslaktaOner(c.yonetici);
    try {
      const once = yer(p, g);
      assert.deepEqual(ilkTeslimUyarisi(once.uyarilar).map((u) => u.replace(/^.*?: /, '')), ['ilk teslim (10.01.2020, 4) geç kalıyor; takvimi dağıtın'], JSON.stringify(once.uyarilar));
      await ortam!.sahip.sorgu("UPDATE siparisler_teslim_takvimi SET termin = '2030-06-01' WHERE id = $1", [ilkSatir]);
      const sonra = yer(await planOku(p.taslak!.id, c.yonetici), g);
      assert.deepEqual(ilkTeslimUyarisi(sonra.uyarilar), [], JSON.stringify(sonra.uyarilar));
      assert.deepEqual([sonra.baslangic, sonra.bitis, sonra.kaynak], [once.baslangic, once.bitis, once.kaynak]);
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  });

  test('Test bakışı: ilk termin son adımın bittiği gün ise uyarı yok (termin günün sonudur, tesis saati); bir gün önceyse var', async () => {
    const { isEmriId: g, ilkSatir } = await emirKur('2030-06-01');
    const p = await taslaktaOner(c.yonetici);
    try {
      const bitisGunu = tesisGunu(Date.parse(yer(p, g).bitis!));
      await ortam!.sahip.sorgu('UPDATE siparisler_teslim_takvimi SET termin = $2 WHERE id = $1', [ilkSatir, bitisGunu]);
      const ayniGun = yer(await planOku(p.taslak!.id, c.yonetici), g);
      assert.deepEqual(ilkTeslimUyarisi(ayniGun.uyarilar), [], `${bitisGunu} ${String(ayniGun.bitis)}`);
      await ortam!.sahip.sorgu("UPDATE siparisler_teslim_takvimi SET termin = termin - 1 WHERE id = $1", [ilkSatir]);
      assert.equal(ilkTeslimUyarisi(yer(await planOku(p.taslak!.id, c.yonetici), g).uyarilar).length, 1);
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  });

  test('Test bakışı: çalışan son adımda işlenmiş adet ilk satırı (4) karşılıyorsa termin geçmiş olsa da uyarı yok; karşılamıyorsa var', async () => {
    const { isEmriId: g, emirId } = await emirKur('2020-01-10');
    await ortam!.sahip.tx(async (db) => {
      const ie = (await db.tek<{ istasyon_id: number; makine_id: number }>('SELECT istasyon_id, makine_id FROM uretim_emirleri_is_emri WHERE id = $1', [g]))!;
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '1 hour' WHERE id = $1", [g]);
      await db.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now() - interval '1 hour', now() + interval '9 hours', $3)", [g, ie.makine_id, yoneticiId]);
      await db.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman) VALUES ($1, $2, $3, $4, 'saglam', 3, now())", [emirId, g, yoneticiId, ie.istasyon_id]);
    });
    try {
      const uc = yer(await planOku(), g);
      assert.equal(ilkTeslimUyarisi(uc.uyarilar).length, 1, `3 < 4: ${JSON.stringify(uc.uyarilar)}`);
      await ortam!.sahip.tx(async (db) => {
        const ie = (await db.tek<{ istasyon_id: number }>('SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1', [g]))!;
        await db.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman) VALUES ($1, $2, $3, $4, 'saglam', 2, now())", [emirId, g, yoneticiId, ie.istasyon_id]);
      });
      const bes = yer(await planOku(), g);
      assert.deepEqual(ilkTeslimUyarisi(bes.uyarilar), [], `5 >= 4: ${JSON.stringify(bes.uyarilar)}`);
    } finally {
      await ortam!.sahip.tx(async (db) => {
        await db.sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [g]);
        await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [g]);
      });
    }
  });
});
