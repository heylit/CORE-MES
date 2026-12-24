import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TeslimPerformansiCevabi } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4324 D1: müşteri siparişi teslim performansı ucu. Fiili sevk depo çıkışıdır (sevkiyat_bekleyen.depo_zamani); ürün çıkışı emrin takvim
// satırına, bağsız çıkış en erken açık satıra (FIFO) yazılır. Kayıtlar doğrudan yazılır (akışlar kendi modüllerinde sınanır); tarihler
// sabit, rapor günü sorgudadır (saat okunmaz). Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('siparisler teslim performansı (4324 D1, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let operator = '';
  // Okuyup yazamayan (Test 4324 D4a): yazma ucunun yetkisi okumaya düşerse 403 testi bunu yakalar.
  let okuyucu = '';
  let yoneticiId = 0;
  let mamulNo = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const oku = (cerez: string, q: string) => app.inject({ method: 'GET', url: `/api/siparisler/teslim-performansi?${q}`, headers: { cookie: cerez } });
  const yaz = (cerez: string, govde: unknown) =>
    app.inject({ method: 'POST', url: '/api/siparisler/teslim-performansi/kok-neden', payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  async function performans(q: string): Promise<TeslimPerformansiCevabi> {
    const r = await oku(yonetici, q);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  }
  const firma = (ad: string) => tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, yoneticiId]);
  async function siparis(firmaId: number, termin: string, durum = 'onayli'): Promise<number> {
    sayac += 1;
    return tek(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onay_zamani, onaylayan_id, iptal_nedeni)
                VALUES ($1, $2, $3, '2027-01-01', $4, 20, $5::int, CASE WHEN $2 IN ('onayli', 'kapandi') THEN '2027-01-01T09:00:00+03:00'::timestamptz END,
                        CASE WHEN $2 IN ('onayli', 'kapandi') THEN $5::int END, CASE WHEN $2 = 'iptal' THEN 'ORN-iptal' END) RETURNING id`, [`ORN-TP-${String(sayac).padStart(3, '0')}`, durum, firmaId, termin, yoneticiId]);
  }
  const kalem = (siparisId: number, sira: number, miktar: string) =>
    tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, $2, $3, $4, 5) RETURNING id', [siparisId, sira, mamulNo, miktar]);
  const takvim = (satirId: number, sira: number, adet: string, termin: string) =>
    tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satirId, sira, adet, termin]);
  const emir = (satirId: number, takvimId: number | null) => tek(
    `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, siparis_takvim_id)
     VALUES ($1, 'P', 'Deneme', 60, $2, $3, $4, $5) RETURNING id`, [`ORN-TP-E${String(++sayac)}`, yoneticiId, mamulNo, satirId, takvimId]);
  // Depo çıkışı yapılmış (ya da yapılmamış: zaman null) ürün ve sipariş kalemi kayıtları.
  // Kısmi sevkte parça kök kaydın altındadır (sevkiyat_bekleyen_urun_tek: emir başına tek kök).
  const urunCikisi = (emirId: number, adet: string, zaman: string | null, ust: number | null = null) => tek(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id, ust_bekleyen_id)
     VALUES ('urun', 'gidis', $1, $2, $3, '2027-01-01T08:00:00+03:00', 'biz', $4, CASE WHEN $4::timestamptz IS NULL THEN NULL ELSE $5::int END, $6) RETURNING id`,
    [emirId, mamulNo, adet, zaman, yoneticiId, ust]);
  const kalemCikisi = (satirId: number, firmaId: number, takvimId: number | null, adet: string, zaman: string) => o().sahip.sorgu(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, satis_siparis_satiri_id, satis_takvim_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id)
     VALUES ('siparis', 'gidis', $1, $2, $3, $4, $5, '2027-01-01T08:00:00+03:00', 'biz', $6, $7)`,
    [satirId, takvimId, firmaId, mamulNo, adet, zaman, yoneticiId]);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_teslim_performansi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme performans', kullaniciAdi: 'tp-1', parola: PAROLA }));
    const g = async (k: string) => String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
    yonetici = await g('tp-1');
    await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme performans operator', kullaniciAdi: 'tp-op', parola: PAROLA });
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
    });
    operator = await g('tp-op');
    await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme performans okuyucu', kullaniciAdi: 'tp-ok', parola: PAROLA });
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'kalite'");
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
    });
    okuyucu = await g('tp-ok');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-TP-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-tp-1', 'mamul', 'ORN-TP-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-tp-1', com: { ad: 'ORN-Performans mamul' } }), yoneticiId]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('ölçü birimi takvim satırı; ürün çıkışı emrin satırına, bağsız çıkış en erken açık satıra (FIFO); fiili gün SON çıkış; geri alınan çıkış sayılmaz', async () => {
    const f = await firma('ORN-Musteri TP-1');
    const s = await siparis(f, '2027-01-20');
    const k = await kalem(s, 1, '90');
    const t1 = await takvim(k, 1, '30', '2027-01-10');
    const t2 = await takvim(k, 2, '60', '2027-01-20');
    // Emir 1. satıra bağlı: geç çıkan 30 o satırındır; geri alınan çıkış (depo zamanı boş) sayılmaz. Bağsız 50 + 10 dolu 1. satırı atlar; 2. satırın fiili günü son çıkıştır.
    const e = await emir(k, t1);
    const kok = await urunCikisi(e, '30', '2027-01-12T10:00:00+03:00');
    await urunCikisi(e, '30', null, kok);
    await kalemCikisi(k, f, null, '50', '2027-01-08T10:00:00+03:00');
    await kalemCikisi(k, f, null, '10', '2027-01-19T10:00:00+03:00');
    // Bağsız çıkış en erken açık satıra gider (FIFO); ikinci satır teslimsiz, termini gelmedi.
    const k2 = await kalem(s, 2, '20');
    const u1 = await takvim(k2, 1, '10', '2027-01-15');
    const u2 = await takvim(k2, 2, '10', '2027-01-25');
    await kalemCikisi(k2, f, null, '10', '2027-01-14T10:00:00+03:00');
    const c = await performans(`baslangic=2027-01-01&bitis=2027-01-31&rapor=2027-01-25&firmaId=${String(f)}`);
    assert.deepEqual(c.satirlar.map((x) => [x.anahtar, x.kalemSira, x.takvimSira, x.miktar, x.termin, x.fiiliGun, x.teslimEdilen, x.sapmaGun, x.otd, x.inFull, x.otif]), [
      [`takvim:${String(t1)}`, 1, 1, '30', '2027-01-10', '2027-01-12', '30', 2, 'hayir', 'evet', 'hayir'],
      [`takvim:${String(t2)}`, 1, 2, '60', '2027-01-20', '2027-01-19', '60', -1, 'evet', 'evet', 'evet'],
      [`takvim:${String(u1)}`, 2, 1, '10', '2027-01-15', '2027-01-14', '10', -1, 'evet', 'evet', 'evet'],
      [`takvim:${String(u2)}`, 2, 2, '10', '2027-01-25', null, '0', null, 'beklemede', 'beklemede', 'beklemede'],
    ]);
    assert.deepEqual([c.satirlar[0]?.belgeNo.startsWith('ORN-TP-'), c.satirlar[0]?.firma.ad, c.satirlar[0]?.malzeme.ad], [true, 'ORN-Musteri TP-1', 'ORN-Performans mamul']);
    assert.deepEqual([c.ozet.otd.evet, c.ozet.otd.payda, c.ozet.otif.evet, c.ozet.degerlendirilen, c.ozet.beklemede], [2, 3, 2, 3, 1]);
  });

  test('takvimsiz kalem tek birimdir (kalem termini); teslimsiz ve termini geçmiş Hayır, sapma = rapor - termin; termini gelmemiş Beklemede, oranlara girmez', async () => {
    const f = await firma('ORN-Musteri TP-2');
    const s = await siparis(f, '2027-02-10');
    await kalem(s, 1, '10');
    const s2 = await siparis(f, '2027-02-28');
    await kalem(s2, 1, '5');
    const c = await performans(`baslangic=2027-02-01&bitis=2027-02-28&rapor=2027-02-15&firmaId=${String(f)}`);
    assert.deepEqual(c.satirlar.map((x) => [x.takvimSira, x.termin, x.fiiliGun, x.teslimEdilen, x.sapmaGun, x.otd, x.inFull, x.otif]), [
      [null, '2027-02-10', null, '0', 5, 'hayir', 'hayir', 'hayir'],
      [null, '2027-02-28', null, '0', null, 'beklemede', 'beklemede', 'beklemede'],
    ]);
    assert.deepEqual([c.ozet.degerlendirilen, c.ozet.beklemede, c.ozet.otd.oran], [1, 1, 0]);
  });

  test('4935 (SIP-9 a): termini gelmemiş kısmi sevk "sürüyor"dur ve orana girmez; ertesi gün 4324 tarifiyle ölçülür', async () => {
    const f = await firma('ORN-Musteri TP-2b');
    const s = await siparis(f, '2027-02-20');
    await kalemCikisi(await kalem(s, 1, '10'), f, null, '4', '2027-02-10T10:00:00+03:00');
    const oku = async (rapor: string) => {
      const c = await performans(`baslangic=2027-02-01&bitis=2027-02-28&rapor=${rapor}&firmaId=${String(f)}`);
      return [c.satirlar.map((x) => [x.fiiliGun, x.teslimEdilen, x.sapmaGun, x.otd, x.inFull, x.otif, x.suruyor]), c.ozet.degerlendirilen, c.ozet.beklemede, c.ozet.otif.oran];
    };
    assert.deepEqual(await oku('2027-02-20'), [[['2027-02-10', '4', null, 'beklemede', 'beklemede', 'beklemede', true]], 0, 1, null]);
    assert.deepEqual(await oku('2027-02-21'), [[['2027-02-10', '4', -10, 'evet', 'hayir', 'hayir', false]], 1, 0, 0]);
  });

  test('dönem, firma ve durum süzgeci: taslak ve iptal sipariş, dönem dışı termin ve başka firma gelmez; satır yoksa oran null (0 değil)', async () => {
    const f = await firma('ORN-Musteri TP-3');
    const baska = await firma('ORN-Musteri TP-4');
    await kalem(await siparis(f, '2027-03-10', 'taslak'), 1, '1');
    await kalem(await siparis(f, '2027-03-10', 'iptal'), 1, '1');
    await kalem(await siparis(f, '2027-04-10'), 1, '1');
    await kalem(await siparis(baska, '2027-03-10'), 1, '1');
    const bos = await performans(`baslangic=2027-03-01&bitis=2027-03-31&rapor=2027-03-15&firmaId=${String(f)}`);
    assert.deepEqual([bos.satirlar.length, bos.ozet.otd.oran, bos.ozet.inFull.oran, bos.ozet.otif.oran, bos.ozet.degerlendirilen], [0, null, null, null, 0]);
    const kapandi = await siparis(f, '2027-03-12', 'kapandi');
    await kalem(kapandi, 1, '1');
    assert.equal((await performans(`baslangic=2027-03-01&bitis=2027-03-31&rapor=2027-03-15&firmaId=${String(f)}`)).satirlar.length, 1);
  });

  test('takvimli kalemde dönem dışındaki satır gelmez; kalem dönemde bir satırıyla görünür', async () => {
    const f = await firma('ORN-Musteri TP-5');
    const k = await kalem(await siparis(f, '2027-06-20'), 1, '20');
    await takvim(k, 1, '10', '2027-05-28');
    await takvim(k, 2, '10', '2027-06-05');
    const c = await performans(`baslangic=2027-06-01&bitis=2027-06-30&rapor=2027-06-02&firmaId=${String(f)}`);
    assert.deepEqual(c.satirlar.map((x) => [x.takvimSira, x.termin]), [[2, '2027-06-05']]);
  });

  test('kural 2: erken sınır ayarı boşken erken sevk zamanında; ayarı aşan erken sevk OTD Hayır, sınırdaki Evet (4324 D1c)', async () => {
    const f = await firma('ORN-Musteri TP-6');
    const k = await kalem(await siparis(f, '2027-07-15'), 1, '10');
    await kalemCikisi(k, f, null, '10', '2027-07-05T10:00:00+03:00');
    const otd = async () => (await performans(`baslangic=2027-07-01&bitis=2027-07-31&rapor=2027-07-20&firmaId=${String(f)}`)).satirlar.map((x) => [x.otd, x.sapmaGun]);
    const ayar = (deger: string) => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('siparisler.teslim-erken-sinir-gun', $1::jsonb, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [deger, yoneticiId]);
    assert.deepEqual(await otd(), [['evet', -10]]);
    await ayar('9');
    assert.deepEqual(await otd(), [['hayir', -10]]);
    await ayar('10');
    assert.deepEqual(await otd(), [['evet', -10]]);
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'siparisler.teslim-erken-sinir-gun'");
  });

  test('kural 4 (D4): kök neden yazılır, değişir, kaldırılır; Pareto yalnız OTIF Hayır satırlardan; termin değişince işaret; Diğer açıklama ister', async () => {
    const f = await firma('ORN-Musteri TP-7');
    const s = await siparis(f, '2027-08-10');
    const k1 = await kalem(s, 1, '10');
    const k2 = await kalem(s, 2, '20');
    const t1 = await takvim(k2, 1, '10', '2027-08-05');
    const t2 = await takvim(k2, 2, '10', '2027-08-25');
    const q = `baslangic=2027-08-01&bitis=2027-08-31&rapor=2027-08-20&firmaId=${String(f)}`;
    const ok = async (govde: unknown) => { const r = await yaz(yonetici, govde); assert.equal(r.statusCode, 200, r.body); return r.json() as unknown; };
    assert.deepEqual(await ok({ anahtar: `kalem:${String(k1)}`, kod: 'malzeme' }), { kokNeden: { kod: 'malzeme', aciklama: null, terminDegisti: false } });
    await ok({ anahtar: `takvim:${String(t1)}`, kod: 'fason' });
    await ok({ anahtar: `takvim:${String(t1)}`, kod: 'malzeme' });
    // Beklemede satırın kök nedeni kaydedilir ama Pareto'ya girmez.
    await ok({ anahtar: `takvim:${String(t2)}`, kod: 'kapasite' });
    let c = await performans(q);
    assert.deepEqual(c.satirlar.map((x) => [x.anahtar, x.otif, x.kokNeden?.kod ?? null]), [
      [`kalem:${String(k1)}`, 'hayir', 'malzeme'], [`takvim:${String(t1)}`, 'hayir', 'malzeme'], [`takvim:${String(t2)}`, 'beklemede', 'kapasite'],
    ]);
    assert.deepEqual(c.pareto, { nedenler: [{ kod: 'malzeme', sayi: 2 }], secilmedi: 0 });
    // Kaldırma ve termin değişikliği.
    assert.deepEqual(await ok({ anahtar: `kalem:${String(k1)}`, kod: null }), { kokNeden: null });
    await o().sahip.sorgu("UPDATE siparisler_teslim_takvimi SET termin = '2027-08-06' WHERE id = $1", [t1]);
    c = await performans(q);
    assert.deepEqual(c.pareto, { nedenler: [{ kod: 'malzeme', sayi: 1 }], secilmedi: 1 });
    assert.equal(c.satirlar.find((x) => x.anahtar === `takvim:${String(t1)}`)?.kokNeden?.terminDegisti, true);
    // Diğer açıklamasız 400, açıklamalı yazılır; bilinmeyen kod 400; bilinmeyen ya da ölçülmeyen (taslak) satır 404; yazamayan 403.
    assert.equal((await yaz(yonetici, { anahtar: `kalem:${String(k1)}`, kod: 'diger' })).statusCode, 400);
    assert.equal((await ok({ anahtar: `kalem:${String(k1)}`, kod: 'diger', aciklama: 'ORN-açıklama' }) as { kokNeden: { aciklama: string } }).kokNeden.aciklama, 'ORN-açıklama');
    assert.equal((await yaz(yonetici, { anahtar: `kalem:${String(k1)}`, kod: 'uydurma' })).statusCode, 400);
    assert.equal((await yaz(yonetici, { anahtar: 'kalem:999999', kod: 'malzeme' })).statusCode, 404);
    // Takvimli kalemin ölçü birimi takvim satırıdır: kalem anahtarı okunmayan (yetim) kayıt yazmaz (Risk bilgi notu).
    assert.equal((await yaz(yonetici, { anahtar: `kalem:${String(k2)}`, kod: 'malzeme' })).statusCode, 404);
    assert.equal((await yaz(yonetici, { anahtar: 'siparis:1', kod: 'malzeme' })).statusCode, 404);
    const taslak = await kalem(await siparis(f, '2027-08-10', 'taslak'), 1, '1');
    assert.equal((await yaz(yonetici, { anahtar: `kalem:${String(taslak)}`, kod: 'malzeme' })).statusCode, 404);
    assert.equal((await yaz(operator, { anahtar: `kalem:${String(k1)}`, kod: 'malzeme' })).statusCode, 403);
    const kayitlar = async () => (await o().sahip.sorgu<{ kod: string }>('SELECT kod FROM siparisler_teslim_kok_neden ORDER BY kod')).map((x) => x.kod);
    const once = await kayitlar();
    assert.equal((await oku(okuyucu, 'baslangic=2020-01-01&bitis=2020-01-31')).statusCode, 200);
    assert.equal((await yaz(okuyucu, { anahtar: `kalem:${String(k1)}`, kod: 'malzeme' })).statusCode, 403);
    assert.deepEqual(await kayitlar(), once);
    assert.deepEqual(c.satirlar.filter((x) => x.kokNeden !== null && x.kokNeden.kod === 'diger'), []);
  });

  test('siparis okuma yetkisi olmayan 403; geçersiz dönem 400', async () => {
    const r = await oku(operator, 'baslangic=2027-01-01&bitis=2027-01-31');
    assert.equal(r.statusCode, 403, r.body);
    const ters = await oku(yonetici, 'baslangic=2027-02-01&bitis=2027-01-01');
    assert.equal(ters.statusCode, 400, ters.body);
  });
});
