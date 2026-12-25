import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { kaynakOku } from './planlama-servis.ts';

// 1460 a, 1461 a: emrin geliri sipariş satırındaki payıdır (birim fiyat × emir adedi, plan gününün kuruyla TL); gecikme cezası siparişin
// günlük oranı ve tavanıdır. Sayfada elle girilen gelir ve günlük TL ceza kaynağın değerine yer verir. Veriler uydurmadır.

describe('plan girdisi: sipariş bedeli kaynaktan (1460 a, 1461 a)', () => {
  const KAYIT = {
    version: 7, savedAt: 9,
    items: [{ id: 'U', code: 'U', name: 'Ornek mamul', type: 'mamul', unit: 'adet' }],
    opdefs: [], machines: [], routes: {},
    orders: [
      { id: '7', no: 'UE-7', itemId: 'U', qty: 10, start: '2026-10-19', due: '2026-10-30', priority: 3, status: 'onayli', plan: { id: '7', urun: 'U', adet: 10, gelir: 999, cezaGun: 50 } },
      { id: 'yerel', no: 'Y-1', itemId: 'U', qty: 1, start: '2026-10-19', due: null, priority: 3, status: 'onayli', plan: { id: 'yerel', urun: 'U', adet: 1, gelir: 5 } },
    ],
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 4 },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
  };
  const siparisler = (siparisBedelleri: unknown): Record<string, Record<string, unknown>> => {
    const ek = siparisBedelleri === undefined ? {} : { siparisBedelleri };
    const g = planGirdisi({ calisma, kayit: KAYIT, kaynak: { durum: { wcs: [], stations: [], machines: [], people: [], cal: { shifts: [], holidays: [] } }, ek }, bugun: '2026-10-19' });
    assert.ok(g);
    return Object.fromEntries((g.S as { D: { siparisler: Record<string, unknown>[] } }).D.siparisler.map((s) => [String(s.id), s]));
  };
  const alanlar = (s: Record<string, unknown> | undefined) => [s?.gelir, s?.cezaOran, s?.cezaTavan, s?.cezaGun];

  test('listedeki emrin geliri ve cezası kaynaktandır, elle değer gider; listede olmayan sayfa siparişine dokunulmaz', () => {
    const s = siparisler({ 7: { gelir: 1000, cezaOran: 0.5, cezaTavan: 8 } });
    assert.deepEqual(alanlar(s['7']), [1000, 0.5, 8, null]);
    assert.equal(s.yerel?.gelir, 5);
  });

  test('bilinmeyen değer null kalır (sıfır uydurulmaz); okunamayan (null) ek önceki değeri taşımaz; alanı taşımayan ek dokunmaz', () => {
    assert.deepEqual(alanlar(siparisler({ 7: { gelir: null, cezaOran: 0.5, cezaTavan: null } })['7']), [null, 0.5, null, null]);
    const okunamadi = siparisler(null);
    assert.deepEqual(alanlar(okunamadi['7']), [null, null, null, null]);
    assert.equal(okunamadi.yerel?.gelir, null);
    assert.deepEqual([siparisler(undefined)['7']?.gelir, siparisler(undefined)['7']?.cezaGun], [999, 50]);
  });
});

describe('plan motoru: siparişin gecikme cezası (1461 a)', () => {
  const m = motorYukle();
  // Tek tezgâh, 8 saatlik vardiya, adet başına 1 saat: 10 adet ilk gün bitmez; termin aynı gün 10:00, iş en az 6 saat gecikir.
  const ceza = (s: Record<string, unknown>) => {
    const st = m.stHazirla({
      D: {
        meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V', bas: '08:00', bit: '16:00' }],
        calismaGunleri: { pzt: ['V'], sal: ['V'], car: ['V'], per: ['V'], cum: ['V'] },
        tezgahlar: [{ id: 'T1', grup: 'G', ucret: 0 }], personel: [{ id: 'P1', vardiya: 'V', gruplar: ['G'] }], malzemeler: [],
        urunler: [{ id: 'U', rota: [{ k: '10', ad: 'Torna', tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }] }] }],
        siparisler: [{ id: 'S1', urun: 'U', adet: 10, termin: '2026-01-05 10:00', malzeme: [], ...s }],
      },
      now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, w: { ...m.W0 },
    });
    const e = m.evaluate(m.schedule(st, 'yeni', null), st, null, false) as { J: Record<string, { T: number; p: number }> };
    return e.J.S1!;
  };

  test('ceza tutar × günlük oran × gecikme günüdür; tavan tutarın yüzdesiyle sınırlar; tavan yoksa varsayılan %10 (1500 a)', () => {
    const j = ceza({ gelir: 2400, cezaOran: 1 });
    assert.ok(j.T > 0, `gecikme ${String(j.T)}`);
    assert.ok(Math.abs(j.p - j.T / 24 * 2400 * 0.01) < 1e-6, `${String(j.p)}`);
    assert.ok(Math.abs(ceza({ gelir: 2400, cezaOran: 1000, cezaTavan: 5 }).p - 120) < 1e-6);
    assert.ok(Math.abs(ceza({ gelir: 2400, cezaOran: 1000 }).p - 240) < 1e-6);
    assert.ok(Math.abs(ceza({ gelir: 2400, cezaOran: 1000, cezaTavan: null }).p - 240) < 1e-6);
    assert.ok(Math.abs(ceza({ gelir: 2400, cezaOran: 1000, cezaTavan: 50 }).p - 1200) < 1e-6, 'girilen tavan varsayılandan büyük olabilir');
    // B-2483-10: gelir bilinmezse oran uygulanamaz; ceza bilinmez (null), puan cezası uydurulmaz. Zamanında işin cezası 0'dır.
    const bilinmez = ceza({ gelir: null, cezaOran: 1 });
    assert.ok(bilinmez.T > 0);
    assert.equal(bilinmez.p, null);
    assert.equal(ceza({ gelir: null, cezaOran: null, termin: '2026-01-09 16:00' }).p, 0);
  });
});

describe('plan kaynak okuması: sipariş bedeli (gerçek PostgreSQL, 1460 a, 1461 a)', () => {
  const { yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  before(() => { ({ ortam, yoneticiId } = durum()); });
  const okuyucu = (fiyat: boolean): Kullanici => ({
    id: yoneticiId, ad: 'deneme',
    islemler: [...new Set<Islem>([...Object.values(KAYNAK_OKUMA).flat(), ...(fiyat ? ['siparisler.fiyat-oku' as const] : [])])],
  });

  test('emrin payı TL ve siparişin ceza oranı gelir; kuru olmayan döviz satırda gelir null; fiyatı görmeyene değerler null', async () => {
    const emirKimligi = async (paraBirimi: string, no: string): Promise<string> => {
      const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-04-10');
      return ortam!.sahip.tx(async (db) => {
        const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Müşteri ${no}`, yoneticiId]))!.id;
        const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, gecikme_ceza_orani, ceza_tavani_orani, olusturan_id, onaylayan_id, onay_zamani)
          VALUES ($1, 'onayli', $2, current_date, current_date + 30, $3, 20, 0.5, 8, $4, $4, now()) RETURNING id`, [no, firma, paraBirimi, yoneticiId]))!.id;
        const emir = (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [b!]))!;
        // Satır 20 adet × 100; emir 10 adet: emrin payı 1000.
        const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 20, 100) RETURNING id', [id, emir.malzeme_no]))!.id;
        await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, emir.id]);
        return String(emir.id);
      });
    };
    const tl = await emirKimligi('TRY', 'SS-2030-1460');
    const eur = await emirKimligi('EUR', 'SS-2030-1461');
    const bedeller = async (fiyat: boolean) =>
      ((await ortam!.vt.tx((db) => kaynakOku(db, okuyucu(fiyat)))).ek as { siparisBedelleri: Record<string, unknown> | null }).siparisBedelleri;
    const gorur = await bedeller(true);
    assert.deepEqual(gorur?.[tl], { gelir: 1000, cezaOran: 0.5, cezaTavan: 8 });
    assert.deepEqual(gorur?.[eur], { gelir: null, cezaOran: 0.5, cezaTavan: 8 });
    const gormez = await bedeller(false);
    assert.deepEqual(gormez?.[tl], { gelir: null, cezaOran: null, cezaTavan: null });
  });
  test('4370 D2 (PM-36a, kart a 11.12): kalemi aşan emirlerde gelir en ilerideki emirden; fazla emir gelir taşımaz, toplam kalem tutarı', async () => {
    // Satır 10 adet × 100; aynı satıra iki emir 10 + 10. İkisi planlıyken önce açılan 1000, sonraki 0; sonraki başlayınca yer değişir.
    const [a, b] = [(await isEmirleriAc([yeniAdim()], 10, '2030-04-10'))[0]!, (await isEmirleriAc([yeniAdim()], 10, '2030-04-10'))[0]!];
    const [ea, eb] = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 4370P', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-4370', 'onayli', $1, current_date, current_date + 30, 'TRY', 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const emir = async (isEmriId: number) => (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [isEmriId]))!;
      const [x, y] = [await emir(a), await emir(b)];
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 100) RETURNING id', [id, x.malzeme_no]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = ANY($2::int[])', [satir, [x.id, y.id]]);
      return [String(x.id), String(y.id)];
    });
    const gelirler = async () => {
      const g = ((await ortam!.vt.tx((db) => kaynakOku(db, okuyucu(true)))).ek as { siparisBedelleri: Record<string, { gelir: number | null }> | null }).siparisBedelleri;
      return [g?.[ea]?.gelir, g?.[eb]?.gelir];
    };
    assert.deepEqual(await gelirler(), [1000, 0]);
    await ortam!.sahip.tx((db) => db.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [Number(eb)]));
    assert.deepEqual(await gelirler(), [0, 1000]);
  });
  test('5146: telafi ve rework siparişten ikinci kez gelir almaz; telafi yalnız biten kaynağın eksiğini taşır, toplam kalem tutarını aşmaz', async () => {
    // Satır 10 adet × 100; kaynak 10, telafi 3, rework 2 adet aynı satırda.
    const acilan = [(await isEmirleriAc([yeniAdim()], 10, '2030-04-10'))[0]!, (await isEmirleriAc([yeniAdim()], 3, '2030-04-10'))[0]!, (await isEmirleriAc([yeniAdim()], 2, '2030-04-10'))[0]!];
    const [kaynak, telafi, rework] = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 5146', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const siparis = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, gecikme_ceza_orani, ceza_tavani_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-5146', 'onayli', $1, current_date, current_date + 30, 'TRY', 20, 0.5, 8, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const emirler: { id: number; malzeme_no: number }[] = [];
      for (const i of acilan) emirler.push((await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [i]))!);
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 100) RETURNING id', [siparis, emirler[0]!.malzeme_no]))!.id;
      const [k, t, r] = emirler.map((e) => e.id) as [number, number, number];
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = ANY($2::int[])', [satir, [k, t, r]]);
      await db.sorgu("UPDATE uretim_emri SET emir_turu = 'telafi', telafi_kaynak_emir_id = $2 WHERE id = $1", [t, k]);
      await db.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE id = $1", [r]);
      return [k, t, r] as const;
    });
    const gelirler = async () => {
      const g = ((await ortam!.vt.tx((db) => kaynakOku(db, okuyucu(true)))).ek as { siparisBedelleri: Record<string, { gelir: number | null; cezaOran: number | null }> }).siparisBedelleri;
      assert.equal(g[String(telafi)]?.cezaOran, 0.5);
      return [kaynak, telafi, rework].map((id) => g[String(id)]?.gelir);
    };
    assert.deepEqual(await gelirler(), [1000, 0, 0], 'kaynak açık: gelir kaynakta');
    // Alt parça kolu (adedi parça, mamulü üst emrin adedinde) da ayrıca gelir almaz.
    const { emir_turu: tur } = (await ortam!.sahip.tek<{ emir_turu: string }>('SELECT emir_turu FROM uretim_emri WHERE id = $1', [kaynak]))!;
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET emir_turu = $3, ust_emir_id = $2, bolunme_sira = 1, parca_emir_id = $2, parca_carpani = 2 WHERE id = $1', [rework, kaynak, tur]);
    // Kalemde boş yer varken de: 20'lik kalemin 10'u kaynaktadır, kolun adedi kalanı doldurmaz.
    const satirMiktari = (m: number) => ortam!.sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = $2 WHERE id = (SELECT siparis_satiri_id FROM uretim_emri WHERE id = $1)', [kaynak, m]);
    await satirMiktari(20);
    assert.deepEqual(await gelirler(), [1000, 0, 0], 'alt parça kolu');
    await satirMiktari(10);
    // Kaynak 8 sağlamla biter ve plandan düşer: eksik 2 adedin geliri telafidedir (telafi 3 adet, fazlası gelir taşımaz).
    await ortam!.sahip.tx(async (db) => {
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 8 WHERE id = $1", [acilan[0]]);
      await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now() - interval '2 hours', bitis = now(), saglam_adet = 8 WHERE id = $1", [kaynak]);
    });
    assert.deepEqual(await gelirler(), [undefined, 200, 0]);
  });
  test('5143: kalan adımı yalnız fason olan emrin tutarı ve cezası da güncel siparişten; kapanan emir listeden düşer', async () => {
    const [tezgah, fason] = (await isEmirleriAc([yeniAdim(), yeniAdim({ ad: 'Deneme ikinci' })], 10, '2030-04-10')) as [number, number];
    const { emir, satir } = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 5143', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const siparis = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, gecikme_ceza_orani, ceza_tavani_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-5143', 'onayli', $1, current_date, current_date + 30, 'TRY', 20, 0.5, 8, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const e = (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [tezgah]))!;
      const s = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 100) RETURNING id', [siparis, e.malzeme_no]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [s, e.id]);
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 3 WHERE id = $1", [fason, firma]);
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 10 WHERE id = $1", [tezgah]);
      return { emir: String(e.id), satir: s };
    });
    const bedel = async (fiyat = true) =>
      ((await ortam!.vt.tx((db) => kaynakOku(db, okuyucu(fiyat)))).ek as { siparisBedelleri: Record<string, unknown> }).siparisBedelleri[emir];
    assert.deepEqual(await bedel(), { gelir: 1000, cezaOran: 0.5, cezaTavan: 8 });
    await ortam!.sahip.tx((db) => db.sorgu('UPDATE siparisler_siparis_satiri SET birim_fiyat = 200 WHERE id = $1', [satir]));
    assert.deepEqual(await bedel(), { gelir: 2000, cezaOran: 0.5, cezaTavan: 8 });
    assert.deepEqual(await bedel(false), { gelir: null, cezaOran: null, cezaTavan: null });
    // Emir koşulu: taslak plana girer; partilere dağıtılmış üst kayıt girmez.
    const { durum } = (await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [Number(emir)]))!;
    for (const [ayar, geri, gelir] of [["durum = 'taslak'", `durum = '${durum}'`, 2000], ['ust_kayit = true', 'ust_kayit = false', undefined]] as const) {
      await ortam!.sahip.sorgu(`UPDATE uretim_emri SET ${ayar} WHERE id = $1`, [Number(emir)]);
      assert.equal((await bedel() as { gelir: number } | undefined)?.gelir, gelir, ayar);
      await ortam!.sahip.sorgu(`UPDATE uretim_emri SET ${geri} WHERE id = $1`, [Number(emir)]);
    }
    await ortam!.sahip.tx((db) => db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [Number(emir)]));
    assert.equal(await bedel(), undefined);
  });
});
