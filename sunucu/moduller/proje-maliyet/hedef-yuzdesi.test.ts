import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { HedefYuzdesiCevabi } from '#paylasilan/sozlesme/proje-maliyet.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { harcananMaliyet, hedefYuzdesi } from './kurallar.ts';
import type { MaliyetKaydi } from './kurallar.ts';
import { projeHedefYuzdesi, projeMaliyeti } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const SIMDI = Date.parse('2026-10-19T09:00:00Z');
const ISLEM = 'projeler.maliyet-yuzdesi-oku';

describe('4947 madde 25 a: hedef yüzdesi kuralı (PM-57)', () => {
  type Girdi = Parameters<typeof hedefYuzdesi>[0];
  const temel: Girdi = { emirVar: true, gizli: false, butce: 1000, butceKuruYok: false, plan: null, harcanan: 450 };
  test('T26 aşağı yuvarlanır; aşım kuruşla bile bildirilir, tam hedefte bildirilmez', () => {
    assert.deepEqual(hedefYuzdesi(temel), { yuzde: 45, asildi: false, neden: null });
    assert.equal(hedefYuzdesi({ ...temel, harcanan: 999.99 }).yuzde, 99);
    // 29/100 kayan noktada 28,999…: aşağı yuvarlama bir eksik göstermez.
    assert.equal(hedefYuzdesi({ ...temel, butce: 100, harcanan: 29 }).yuzde, 29);
    assert.deepEqual(hedefYuzdesi({ ...temel, harcanan: 1000 }), { yuzde: 100, asildi: false, neden: null });
    assert.deepEqual(hedefYuzdesi({ ...temel, harcanan: 1000.01 }), { yuzde: 100, asildi: true, neden: null });
    assert.deepEqual(hedefYuzdesi({ ...temel, harcanan: 1349 }), { yuzde: 134, asildi: true, neden: null });
    // Talaş değeri gerçekleşeni eksiye düşürebilir; eksi yüzde yazılmaz.
    assert.equal(hedefYuzdesi({ ...temel, harcanan: -5 }).yuzde, 0);
  });
  test('K9, T27 boş kalma nedenleri: bütçe varken planın eksiği engellemez, bütçe yokken plan tam olmalı; hedef 0 boş', () => {
    const neden = (ek: Partial<Girdi>) => {
      const y = hedefYuzdesi({ ...temel, ...ek });
      assert.deepEqual([y.yuzde, y.asildi], [null, false]);
      return y.neden;
    };
    assert.equal(neden({ emirVar: false }), 'emir_yok');
    assert.equal(neden({ butce: null, butceKuruYok: true, plan: 500 }), 'kur_yok');
    assert.equal(neden({ gizli: true }), 'gizli');
    assert.equal(neden({ butce: null }), 'plan_eksik');
    assert.equal(neden({ butce: 0 }), 'hedef_yok');
    assert.equal(neden({ butce: null, plan: 0 }), 'hedef_yok');
    assert.equal(neden({ harcanan: null }), 'gerceklesen_eksik');
    assert.equal(hedefYuzdesi({ ...temel, butce: null, plan: 900 }).yuzde, 50);
  });
  test('harcanan bütün kalemlerin gerçekleşenidir: planı bilinmeyen işçilik de sayılır, gerçekleşeni bilinmeyen kalem toplamı boş bırakır', () => {
    const kayit = (gercek: MaliyetKaydi['gercek']): MaliyetKaydi => ({
      isEmri: null, ucretler: {}, bitti: false, adet: 10, saglam: null, planTarihi: null, gercekTarihi: null, plan: { iscilik: null }, gercek,
    });
    assert.equal(harcananMaliyet([]), null);
    assert.equal(harcananMaliyet([kayit({ isleme: 100, iscilik: 40 }), kayit({ malzeme: 60 })]), 200);
    assert.equal(harcananMaliyet([kayit({ isleme: 100 }), kayit({ fason: null })]), null);
  });
});

describe('4947 madde 25 a: hedef yüzdesi ucu (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  let projeId = 0;
  let isEmriId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sorgu = (sql: string, d: unknown[] = []) => ortam!.sahip.sorgu(sql, d);
  const tek = async (sql: string, d: unknown[] = []): Promise<number> => (await ortam!.sahip.tek<{ id: number }>(sql, d))!.id;

  async function girisYap(rolKodu: string | null): Promise<string> {
    const kullaniciAdi = `hy-${(sayac += 1)}`;
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu === null) { yoneticiId = yeni; return; }
      const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yon!.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const yol = (): string => `/proje-maliyet/${projeId}/hedef-yuzdesi`;
  const kisi = (islemler: string[]): Kullanici => ({ id: yoneticiId, ad: 'Deneme', islemler } as unknown as Kullanici);
  const hesap = (an = SIMDI): Promise<HedefYuzdesiCevabi> => vt().tx((db) => projeHedefYuzdesi(db, kisi([ISLEM, 'projeler.oku']), projeId, an));
  const maliyet = () => vt().tx((db) => projeMaliyeti(db, kisi(['finans.maliyet-oku']), projeId, SIMDI));

  before(async () => {
    ortam = await testVeritabaniKur('hedef_yuzdesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await girisYap(null);
    projeId = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('HY.1', 'Deneme', $1) RETURNING id", [yoneticiId]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('emirsiz projede yüzde uydurulmaz', async () => {
    assert.deepEqual(await hesap(), { yuzde: null, asildi: false, neden: 'emir_yok' });
  });

  test('K9 eksik gerçekleşende boş, hepsi bilinince bütçenin yüzdesi; üretim dışı masraf da harcanandır; gizli ayda boş', async () => {
    await sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HY-', 0) ON CONFLICT (onek) DO NOTHING");
    const malzemeNo = (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hy-1', 'mamul', 'HY-', 1, 'aktif', '{"id":"hy-1","com":{"ad":"Deneme mamul"}}', $1, $1) RETURNING no`, [yoneticiId]))!.no;
    const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('HYM', 'Deneme Merkezi') RETURNING id");
    const istasyon = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('HYI', 'Deneme istasyon', $1, true) RETURNING id", [merkez]);
    const emir = await tek(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no, proje_id) VALUES ('ORN-HY', 'Deneme', 10, $1, $2, 'planli', $3, $4) RETURNING id`,
      [istasyon, yoneticiId, malzemeNo, projeId]);
    isEmriId = await tek(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, birim_sure_dk, ayar_suresi_dk)
       SELECT $1, 1, 10, id, 'Deneme işleme', $2, 6, 30 FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1 RETURNING id`, [emir, istasyon]);
    // Bitmiş iş: gerçekleşeni defterden okunur, planında işçilik bilinmez.
    await sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = '2026-10-19T06:00:00Z', bitis = '2026-10-19T08:00:00Z', saglam_adet = 10 WHERE id = $1", [isEmriId]);
    await sorgu(
      `INSERT INTO proje_maliyet_defteri (proje_id, is_emri_id, plan, gercek, ucretler, adet, saglam, bitis)
       VALUES ($1, $2, '{"isleme": 700, "iscilik": null}', '{"isleme": 600, "iscilik": 150}', '{}', 10, 10, '2026-10-19T08:00:00Z')`, [projeId, isEmriId]);
    await sorgu("UPDATE projeler_proje SET butce_tutari = 2000, butce_para_birimi = 'TRY' WHERE id = $1", [projeId]);
    // Faiz girilmemiş: finansmanın gerçekleşeni bilinmez.
    assert.deepEqual(await hesap(), { yuzde: null, asildi: false, neden: 'gerceklesen_eksik' });
    await sorgu("INSERT INTO finans_faiz (para_birimi, gecerlilik_baslangic, aylik_yuzde, olusturan_id) VALUES ('TRY', '2026-01-01', 3, $1)", [yoneticiId]);
    // 750 / 2000 = 37,5; Maliyet ekranının gerçekleşeni planı bilinmeyen işçiliği saymaz, yüzde sayar.
    assert.deepEqual(await hesap(), { yuzde: 37, asildi: false, neden: null });
    assert.equal((await maliyet()).gerceklesen, 600);
    // Bütçe yoksa hedef plandır; işçilik planı bilinmediği için boş.
    await sorgu('UPDATE projeler_proje SET butce_tutari = NULL, butce_para_birimi = NULL WHERE id = $1', [projeId]);
    assert.equal((await hesap()).neden, 'plan_eksik');
    await sorgu("UPDATE projeler_proje SET butce_tutari = 2000, butce_para_birimi = 'USD' WHERE id = $1", [projeId]);
    assert.equal((await hesap()).neden, 'kur_yok');
    await sorgu("UPDATE projeler_proje SET butce_tutari = 2000, butce_para_birimi = 'TRY' WHERE id = $1", [projeId]);
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Nakliye', 'tedarikci', $1) RETURNING id", [yoneticiId]);
    const belge = await tek(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, olusturan_id)
       VALUES ('gider', 'fatura', 'lojistik', $2, '2026-10-15', '2026-10-15', 'TRY', 1, 1300, 0, $1) RETURNING id`, [yoneticiId, firma]);
    await sorgu('INSERT INTO proje_maliyet_masraf (proje_id, finans_belge_id, kisi_id) VALUES ($1, $2, $3)', [projeId, belge, yoneticiId]);
    assert.deepEqual(await hesap(), { yuzde: 102, asildi: true, neden: null });
    await sorgu('UPDATE projeler_proje SET butce_tutari = 5000 WHERE id = $1', [projeId]);
  });

  test('K1, T28, T29 planlama müdürü ve planlama proje yüzdeyi görür; cevapta tutar, hedef ve kalem adı yoktur', async () => {
    for (const rol of ['planlama_muduru', 'planlama_proje']) {
      const c = await oku(await girisYap(rol), yol());
      assert.equal(c.statusCode, 200, `${rol}: ${c.body}`);
      assert.deepEqual(Object.keys(c.json<object>()).sort(), ['asildi', 'neden', 'yuzde']);
      // Sunucunun günü ilerledikçe finansman büyür; yüzde yalnız doludur.
      assert.equal(typeof c.json<HedefYuzdesiCevabi>().yuzde, 'number', c.body);
    }
  });

  test('K2 maliyetin kendisi planlamaya kapalı kalır; yetkisiz rol yüzdeyi de görmez; projeyi göremeyene yüzde verilmez; olmayan proje 404', async () => {
    const planlama = await girisYap('planlama_muduru');
    assert.equal((await oku(planlama, `/proje-maliyet/${projeId}`)).statusCode, 403);
    assert.equal((await oku(planlama, '/proje-maliyet/999999/hedef-yuzdesi')).statusCode, 404);
    for (const rol of ['operator', 'kalite', 'satin_alma', 'muhasebe_finans']) assert.equal((await oku(await girisYap(rol), yol())).statusCode, 403, rol);
    assert.equal((await app.inject({ method: 'GET', url: `/api${yol()}` })).statusCode, 401);
    await assert.rejects(vt().tx((db) => projeHedefYuzdesi(db, kisi([ISLEM]), projeId, SIMDI)), /projeleri görebilen/);
  });

  test('K3 genel gideri gizli orandan gelen projede yüzde boş kalır', async () => {
    const istasyon = await tek('SELECT istasyon_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]);
    const emir = await tek('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]);
    await sorgu('INSERT INTO finans_istasyon_maliyet (istasyon_id, saat_maliyeti, guncelleyen_id) VALUES ($1, 600, $2)', [istasyon, yoneticiId]);
    await sorgu(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, birim_sure_dk, ayar_suresi_dk)
       SELECT $1, 2, 20, id, 'Deneme ikinci', $2, 6, 30 FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1`, [emir, istasyon]);
    await sorgu(
      `INSERT INTO finans_genel_gider_orani (gecerlilik_baslangic, aylik_genel_gider, aylik_makine_saati, amortisman_dahil, olusturan_id, kaynak, donem_baslangic,
         donem_bitis, kira, amortisman, diger, projesiz_satin_alma, elle_ek, personel_gizli)
       VALUES ('2026-10-01', 150000, 1000, true, $1, 'belge', '2026-09-01', '2026-09-30', 50000, 10000, 20000, 0, 0, true)`, [yoneticiId]);
    assert.deepEqual(await hesap(), { yuzde: null, asildi: false, neden: 'gizli' });
  });
});
