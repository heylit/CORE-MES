import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TeslimPerformansiCevabi, TeslimPerformansiSatiri } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4324 D2: tedarikçi teslim performansı ucu. Ölçü birimi satın alma sipariş satırıdır; termin satırın günü, yoksa siparişin; fiili gün mal
// kabul günü (tesis günü). Kayıtlar doğrudan yazılır (mal kabul akışı stokta sınanır); tarihler sabit, rapor günü sorgudadır. Veriler ORN-.
const PAROLA = 'dogru-parola-1';

describe('satin-alma teslim performansı (4324 D2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let operator = '';
  // Okuyup yazamayan (Test 4324 D4a): yazma ucunun yetkisi okumaya düşerse 403 testi bunu yakalar.
  let okuyucu = '';
  let kisiId = 0;
  let kartNo = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string, q: string) => app.inject({ method: 'GET', url: `/api/satin-alma/teslim-performansi?${q}`, headers: { cookie: cerez } });
  const yaz = (cerez: string, govde: unknown) =>
    app.inject({ method: 'POST', url: '/api/satin-alma/teslim-performansi/kok-neden', payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  async function performans(q: string): Promise<TeslimPerformansiCevabi> {
    const r = await oku(yonetici, q);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  }
  async function tedarikci(ad: string): Promise<number> {
    const id = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, aktif, olusturan_id) VALUES ($1, 'tedarikci', true, $2) RETURNING id", [ad, kisiId]))!.id;
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [id]);
    return id;
  }
  // Tek teklifli sipariş; satırlar [miktar, kendi termini, kataloglu mu]. Dönen: talep kimliği ve satır kimlikleri sırayla.
  async function siparis(firmaId: number, baslikTermini: string, satirlar: [string, string | null, boolean][], durum = 'siparis_verildi') {
    const s = o().sahip;
    const [t, tk] = [randomUUID(), randomUUID()];
    sayac += 1;
    await s.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni)
                   VALUES ($1, 2099, $2, 'ORN-talep', $3, $3, $4, $5)`, [t, 90100 + sayac, kisiId, durum, durum === 'iptal' ? 'ORN-iptal' : '']);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, tedarikci_adi, para_birimi, teklif_tarihi, termin_gun) VALUES ($1, $2, $3, 'ORN-Teklif adı', 'TRY', '2026-11-01', 7)", [t, tk, firmaId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', '2026-11-02')", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, beklenen_teslim) VALUES ($1, $2, $3, $4)', [t, tk, `ORN-SA-${String(sayac)}`, baslikTermini]);
    const idler: number[] = [];
    for (const [i, [miktar, termin, kataloglu]] of satirlar.entries()) {
      const k = randomUUID();
      const katalog = kataloglu ? randomUUID() : null;
      if (katalog !== null) await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, kartNo]);
      await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id, miktar, birim) VALUES ($1, $2, $3, 'ORN-Kalem', $4, $5, 'adet')", [t, k, i + 1, katalog, miktar]);
      idler.push((await s.tek<{ id: number }>(
        "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, beklenen_teslim) VALUES ($1, $2, $3, $4, 'adet', $5) RETURNING id",
        [t, tk, k, miktar, termin]))!.id);
    }
    return { talep: t, satirlar: idler };
  }
  let mal = 900000;
  const kabul = (satirId: number, miktar: string, zaman: string) => o().sahip.sorgu(
    'INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id, stok_miktar, zaman) VALUES ($1, $2, $3, $4, $3, $5)',
    [satirId, ++mal, miktar, kisiId, zaman]);

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_teslim_performansi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme performans', kullaniciAdi: 'sa-tp-1', parola: PAROLA }));
    const g = async (k: string) => String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
    yonetici = await g('sa-tp-1');
    await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme performans operator', kullaniciAdi: 'sa-tp-op', parola: PAROLA });
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, kisiId, yeni, rol?.id ?? 0);
      await rolAl(db, kisiId, yeni, yon?.id ?? 0);
    });
    operator = await g('sa-tp-op');
    await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme performans okuyucu', kullaniciAdi: 'sa-tp-ok', parola: PAROLA });
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, kisiId, yeni, rol?.id ?? 0);
      await rolAl(db, kisiId, yeni, yon?.id ?? 0);
    });
    okuyucu = await g('sa-tp-ok');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SATP-', 0) ON CONFLICT (onek) DO NOTHING");
    kartNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-satp-1', 'hammadde', 'ORN-SATP-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-satp-1', com: { ad: 'ORN-Çubuk' } }), kisiId]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('satır termini, yoksa başlık; mal kabul tesis günü; eksi düzeltme net teslimi düşürür, fiili günü taşımaz; teslimsiz geçmiş Hayır', async () => {
    const a = await tedarikci('ORN-Tedarikçi A');
    const b = await tedarikci('ORN-Tedarikçi B');
    const s1 = await siparis(a, '2026-12-04', [['10', '2026-12-05', true], ['10', null, true], ['10', '2026-12-08', false], ['5', '2026-12-09', true], ['5', '2026-12-20', true]]);
    const [s1a, s1b, s1c] = s1.satirlar as [number, number, number];
    await kabul(s1a, '6', '2026-12-03T10:00:00+03:00');
    await kabul(s1a, '4', '2026-12-05T16:00:00+03:00');
    // Başlık termini 04.12; kabul UTC'de 04.12 ama tesis gününde 05.12: geç.
    await kabul(s1b, '10', '2026-12-04T22:30:00Z');
    await kabul(s1c, '10', '2026-12-07T09:00:00+03:00');
    await kabul(s1c, '-3', '2026-12-09T09:00:00+03:00');
    // Ölçülmeyenler: iptal talep, dönem dışı termin; B'nin satırı firma süzgecinde düşer.
    await siparis(a, '2026-12-05', [['10', null, true]], 'iptal');
    await siparis(a, '2027-01-05', [['10', null, true]]);
    const s3 = await siparis(b, '2026-12-06', [['4', null, true]]);
    await kabul(s3.satirlar[0]!, '4', '2026-12-06T10:00:00+03:00');

    const c = await performans(`baslangic=2026-12-01&bitis=2026-12-31&rapor=2026-12-10&firmaId=${String(a)}`);
    const ozet = (x: TeslimPerformansiSatiri) => [x.kalemSira, x.termin, x.fiiliGun, x.teslimEdilen, x.sapmaGun, x.otd, x.inFull, x.otif];
    assert.deepEqual(c.satirlar.map(ozet), [
      [2, '2026-12-04', '2026-12-05', '10', 1, 'hayir', 'evet', 'hayir'],
      [1, '2026-12-05', '2026-12-05', '10', 0, 'evet', 'evet', 'evet'],
      [3, '2026-12-08', '2026-12-07', '7', -1, 'evet', 'hayir', 'hayir'],
      [4, '2026-12-09', null, '0', 1, 'hayir', 'hayir', 'hayir'],
      [5, '2026-12-20', null, '0', null, 'beklemede', 'beklemede', 'beklemede'],
    ]);
    assert.deepEqual(c.ozet, {
      otd: { evet: 2, payda: 4, oran: 0.5 }, inFull: { evet: 2, payda: 4, oran: 0.5 }, otif: { evet: 1, payda: 4, oran: 0.25 }, degerlendirilen: 4, beklemede: 1,
    });
    // 4935 (SIP-9 a), ortak kural: rapor 08.12 iken 3. satırın (10'un 7'si geldi, termin 08.12) süresi dolmadı; sürüyor, orana girmez.
    const once = await performans(`baslangic=2026-12-01&bitis=2026-12-31&rapor=2026-12-08&firmaId=${String(a)}`);
    assert.deepEqual(once.satirlar.map((x) => [x.kalemSira, x.otif, x.suruyor]), [[2, 'hayir', false], [1, 'evet', false], [3, 'beklemede', true], [4, 'beklemede', false], [5, 'beklemede', false]]);
    assert.deepEqual([once.ozet.otif, once.ozet.beklemede], [{ evet: 1, payda: 2, oran: 0.5 }, 3]);
    const ilk = c.satirlar[1]!;
    assert.equal(ilk.belgeId, s1.talep);
    assert.equal(ilk.belgeNo, 'ORN-SA-1');
    assert.equal(ilk.miktar, '10');
    assert.deepEqual(ilk.firma, { id: a, ad: 'ORN-Tedarikçi A' });
    assert.equal(ilk.malzeme.no, kartNo);
    // Kataloğu olmayan kalem: kart yok, ad kalemin adı.
    assert.deepEqual(c.satirlar[2]!.malzeme, { no: null, kod: null, ad: 'ORN-Kalem' });
    // Süzgeçsiz: B'nin satırı da gelir; dönem dışı ve iptal yine yok.
    const hepsi = await performans('baslangic=2026-12-01&bitis=2026-12-31&rapor=2026-12-10');
    assert.equal(hepsi.satirlar.length, 6);
    assert.deepEqual(hepsi.satirlar.filter((x) => x.firma.id === b).map(ozet), [[1, '2026-12-06', '2026-12-06', '4', 0, 'evet', 'evet', 'evet']]);
  });

  test('kural 2: erken sınır ayarı boşken erken kabul zamanında; ayarı aşan erken kabul OTD Hayır, sınırdaki Evet (4324 D1c)', async () => {
    const f = await tedarikci('ORN-Tedarikçi C');
    const s = await siparis(f, '2026-12-15', [['10', null, true]]);
    await kabul(s.satirlar[0]!, '10', '2026-12-05T10:00:00+03:00');
    const otd = async () => (await performans(`baslangic=2026-12-01&bitis=2026-12-31&rapor=2026-12-20&firmaId=${String(f)}`)).satirlar.map((x) => [x.otd, x.sapmaGun]);
    const ayar = (deger: string) => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.teslim-erken-sinir-gun', $1::jsonb, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [deger, kisiId]);
    assert.deepEqual(await otd(), [['evet', -10]]);
    await ayar('9');
    assert.deepEqual(await otd(), [['hayir', -10]]);
    await ayar('10');
    assert.deepEqual(await otd(), [['evet', -10]]);
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'satin-alma.teslim-erken-sinir-gun'");
  });

  test('kural 4 (D4): tedarikçi satırına kök neden; Pareto yalnız OTIF Hayır; termin değişince işaret; iptal talep 404; yazamayan 403', async () => {
    const f = await tedarikci('ORN-Tedarikçi D');
    const s = await siparis(f, '2026-12-05', [['10', null, true], ['10', '2026-12-06', true], ['10', '2026-12-28', true]]);
    const [a, b, c] = s.satirlar as [number, number, number];
    const ok = async (govde: unknown) => { const r = await yaz(yonetici, govde); assert.equal(r.statusCode, 200, r.body); return r.json() as unknown; };
    await ok({ anahtar: `satir:${String(a)}`, kod: 'kalite' });
    await ok({ anahtar: `satir:${String(c)}`, kod: 'malzeme' });
    const q = `baslangic=2026-12-01&bitis=2026-12-31&rapor=2026-12-10&firmaId=${String(f)}`;
    let r = await performans(q);
    assert.deepEqual(r.satirlar.map((x) => [x.otif, x.kokNeden?.kod ?? null]), [['hayir', 'kalite'], ['hayir', null], ['beklemede', 'malzeme']]);
    assert.deepEqual(r.pareto, { nedenler: [{ kod: 'kalite', sayi: 1 }], secilmedi: 1 });
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET beklenen_teslim = '2026-12-04' WHERE talep_id = $1", [s.talep]);
    r = await performans(q);
    assert.equal(r.satirlar[0]?.kokNeden?.terminDegisti, true);
    assert.deepEqual(await ok({ anahtar: `satir:${String(b)}`, kod: null }), { kokNeden: null });
    assert.deepEqual(await ok({ anahtar: `satir:${String(a)}`, kod: null }), { kokNeden: null });
    assert.deepEqual((await performans(q)).pareto, { nedenler: [], secilmedi: 2 });
    const iptal = await siparis(f, '2026-12-05', [['1', null, true]], 'iptal');
    assert.equal((await yaz(yonetici, { anahtar: `satir:${String(iptal.satirlar[0]!)}`, kod: 'kalite' })).statusCode, 404);
    assert.equal((await yaz(yonetici, { anahtar: `kalem:${String(a)}`, kod: 'kalite' })).statusCode, 404);
    assert.equal((await yaz(yonetici, { anahtar: `satir:${String(a)}`, kod: 'diger' })).statusCode, 400);
    assert.equal((await yaz(operator, { anahtar: `satir:${String(a)}`, kod: 'kalite' })).statusCode, 403);
    const kayitlar = async () => (await o().sahip.sorgu<{ kod: string }>('SELECT kod FROM satin_alma_teslim_kok_neden ORDER BY kod')).map((x) => x.kod);
    const once = await kayitlar();
    assert.equal((await oku(okuyucu, 'baslangic=2020-01-01&bitis=2020-01-31')).statusCode, 200);
    assert.equal((await yaz(okuyucu, { anahtar: `satir:${String(a)}`, kod: 'kalite' })).statusCode, 403);
    assert.deepEqual(await kayitlar(), once);
  });

  test('satın almayı okumayan 403; ters dönem 400', async () => {
    assert.equal((await oku(operator, 'baslangic=2026-12-01&bitis=2026-12-31')).statusCode, 403);
    assert.equal((await oku(yonetici, 'baslangic=2026-12-31&bitis=2026-12-01')).statusCode, 400);
  });
});
