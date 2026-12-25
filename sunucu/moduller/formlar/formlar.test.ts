// Şablon ve kayıt akışı gerçek PostgreSQL ve gerçek girişle: taslak, kaydet, yayınla, arşivle; kayıt aç ve doldur; veritabanı kilitleri.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris, uclarinYetkisiniDene } from '#cekirdek/test-yetki.ts';
import type { BeklenenYetkiler } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { FORMLAR_ISLEMLERI } from '#paylasilan/islemler/formlar.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uclar } from './uclar.ts';

// 4016 (Soru Merkezi, 30.11): okuma formlar.oku; tasarım formlar.sablon-yaz, bölüm, önek ve Ortak Dosyalar formlar.ayar-yaz (4886).
const BEKLENEN: BeklenenYetkiler = {
  'GET /formlar/sablonlar': 'formlar.oku',
  'GET /formlar/ara': 'formlar.oku',
  'GET /formlar/sablonlar/:id': 'formlar.oku',
  'POST /formlar/sablonlar/:id/kayit-ac': 'formlar.doldur',
  'GET /formlar/kayitlar': 'formlar.oku',
  'GET /formlar/kayitlar/:id': 'formlar.oku',
  'POST /formlar/kayitlar/:id/kaydet': 'formlar.doldur',
  'GET /formlar/kayitlar/:id/secim-ara': 'formlar.doldur',
  'POST /formlar/kayitlar/:id/onaya-gonder': 'formlar.doldur',
  'POST /formlar/kayitlar/:id/ek-ekle': 'formlar.doldur',
  'POST /formlar/kayitlar/:id/ekler/:oge/:ozet/kaldir': 'formlar.doldur',
  'GET /formlar/kayitlar/:id/ekler/:oge/:ozet/dosya': 'formlar.oku',
  'POST /formlar/kayitlar/:id/onayla': 'formlar.onayla',
  'POST /formlar/kayitlar/:id/geri-gonder': 'formlar.onayla',
  'GET /formlar/tasarim': 'formlar.sablon-yaz',
  'GET /formlar/tasarim/:id': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/ekle': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/al': 'formlar.sablon-yaz',
  'GET /formlar/tasarim/roller': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/:id/kaydet': 'formlar.sablon-yaz',
  'GET /formlar/tasarim/:id/revizyonlar/:revId': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/:id/revizyonlar/:revId/ortak-dosya': 'formlar.ayar-yaz',
  'GET /formlar/tasarim/temel-sablonlar': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/:id/yayinla': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/:id/arsivle': 'formlar.sablon-yaz',
  // 4102: bölüm listesi okunur; bölümü ve öneki yönetici yazar.
  'GET /formlar/kategoriler': 'formlar.oku',
  'POST /formlar/tasarim/kategoriler/ekle': 'formlar.ayar-yaz',
  'POST /formlar/tasarim/kategoriler/:id/kaydet': 'formlar.ayar-yaz',
  'GET /formlar/tasarim/siradaki-no': 'formlar.sablon-yaz',
  'GET /formlar/tasarim/ayar': 'formlar.sablon-yaz',
  'POST /formlar/tasarim/ayar': 'formlar.ayar-yaz',
};

const BILGI = { kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategoriId: 0, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] };
const ICERIK = { ogeler: [
  { anahtar: 'tedarikci', baslik: 'Tedarikçi', tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
  { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'] },
  { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', tur: 'tablo', sutunlar: [
    { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt', tur: 'alt-tolerans' }, { ad: 'Üst', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
  ] },
] };

describe('formlar (gerçek giriş, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let tasarimci = '';
  let okuyucu = '';
  let ikinci = '';
  let salt = '';
  let onaylayici = '';

  before(async () => {
    ortam = await testVeritabaniKur('formlar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const cerez = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    tasarimci = await cerez(['formlar.sablon-yaz', 'formlar.ayar-yaz', 'formlar.oku']);
    okuyucu = await cerez(['formlar.oku', 'formlar.doldur']);
    ikinci = await cerez(['formlar.oku', 'formlar.doldur']);
    salt = await cerez(['formlar.oku']);
    onaylayici = await cerez(['formlar.oku', 'formlar.onayla']);
    const kat = await app.inject({ method: 'POST', url: '/api/formlar/tasarim/kategoriler/ekle', headers: { cookie: tasarimci, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: { kod: 'KAL', ad: 'Kalite' } });
    assert.equal(kat.statusCode, 200, kat.body);
    BILGI.kategoriId = (kat.json() as { kategoriler: { id: number }[] }).kategoriler[0]?.id ?? 0;
  });

  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  const istek = (cerez: string, method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) => {
    const headers = { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    return payload === undefined ? app.inject({ method, url: `/api${url}`, headers }) : app.inject({ method, url: `/api${url}`, headers, payload });
  };

  test('her uç tablodaki işlemi ister; kimliksiz 401, başka işlem 403, doğru işlem geçer', async () => {
    const sapmalar = await uclarinYetkisiniDene({
      uygulama: app, uclar, beklenen: BEKLENEN, islemler: ['sayfa.formlar', ...FORMLAR_ISLEMLERI],
      cerezAl: rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur }),
    });
    assert.deepEqual(sapmalar, []);
  });

  test('taslak doldurmaya görünmez; yayınlanınca son revizyonla açılır, taslak değişse de revizyon değişmez', async () => {
    const ekle = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: BILGI });
    assert.equal(ekle.statusCode, 200, ekle.body);
    const { id, surum } = ekle.json() as { id: number; surum: number };
    assert.deepEqual((await istek(okuyucu, 'GET', '/formlar/sablonlar')).json(), { sablonlar: [] });
    assert.equal((await istek(okuyucu, 'GET', `/formlar/sablonlar/${id}`)).statusCode, 404);

    // Boş şablon yayınlanmaz.
    const bos = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-11-30', ozet: 'ORN-İlk yayın', surum });
    assert.equal(bos.statusCode, 400, bos.body);

    const kaydet = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi: BILGI, icerik: ICERIK, surum });
    assert.equal(kaydet.statusCode, 200, kaydet.body);
    const s2 = (kaydet.json() as { surum: number }).surum;
    // Eski sürümle yazma çakışır.
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi: BILGI, icerik: ICERIK, surum })).statusCode, 409);

    const yayin = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-11-30', ozet: 'ORN-İlk yayın', surum: s2 });
    assert.equal(yayin.statusCode, 200, yayin.body);
    const yayinlanan = yayin.json() as { durum: string; revizyonlar: { revNo: string }[]; surum: number };
    assert.equal(yayinlanan.durum, 'yayinda');
    assert.deepEqual(yayinlanan.revizyonlar.map((r) => r.revNo), ['01']);

    const liste = (await istek(okuyucu, 'GET', '/formlar/sablonlar')).json() as { sablonlar: { id: number; revNo: string }[] };
    assert.deepEqual(liste.sablonlar.map((s) => [s.id, s.revNo]), [[id, '01']]);

    // Taslak değişir, doldurulan form hâlâ rev 01'in üç öğesiyle açılır.
    const degisen = { ogeler: [...ICERIK.ogeler, { anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'cok-satir' }] };
    const k2 = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi: BILGI, icerik: degisen, surum: yayinlanan.surum });
    assert.equal(k2.statusCode, 200, k2.body);
    const acilan = (await istek(okuyucu, 'GET', `/formlar/sablonlar/${id}`)).json() as { revNo: string; icerik: { ogeler: unknown[] }; kod: string };
    assert.equal(acilan.revNo, '01');
    assert.equal(acilan.kod, 'ORN-FR-021');
    assert.equal(acilan.icerik.ogeler.length, 3);

    // Aynı rev no ikinci kez yayınlanmaz.
    const s3 = (k2.json() as { surum: number }).surum;
    const ayniRev = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-12-01', ozet: 'ORN-İlk yayın', surum: s3 });
    assert.equal(ayniRev.statusCode, 409, ayniRev.body);

    // Arşivlenen şablon doldurmaya kapanır.
    const ars = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/arsivle`, { surum: s3 });
    assert.equal(ars.statusCode, 200, ars.body);
    assert.deepEqual((await istek(okuyucu, 'GET', '/formlar/sablonlar')).json(), { sablonlar: [] });
    assert.equal((await istek(okuyucu, 'GET', `/formlar/sablonlar/${id}`)).statusCode, 422);
  });

  test('aynı doküman no iki şablonda olamaz; ölçüm sütunu eksik şablon yayınlanmaz', async () => {
    const bilgi = { ...BILGI, kod: 'ORN-FR-030' };
    const ilk = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const ikinci = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi });
    assert.equal(ikinci.statusCode, 409, ikinci.body);

    const { id, surum } = ilk.json() as { id: number; surum: number };
    const eksik = { ogeler: [{ anahtar: 'olcum', baslik: 'Ölçüm', tur: 'tablo', sutunlar: [{ ad: 'Ölçülen', tur: 'olculen' }] }] };
    const k = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi, icerik: eksik, surum });
    const y = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '00', revTarihi: '2026-11-30', ozet: 'ORN-İlk yayın', surum: (k.json() as { surum: number }).surum });
    assert.equal(y.statusCode, 400, y.body);
  });

  test('onaylanan kayıt veritabanında da kilitlidir; kişi kendi kaydını onaylayamaz', async () => {
    await ortam.vt.tx(async (db) => {
      const kisi = await db.tek<{ id: number }>('SELECT id FROM kisi ORDER BY id LIMIT 1');
      const k = (kisi as { id: number }).id;
      const s = await db.tek<{ id: number }>(`INSERT INTO formlar_sablon (kod, ad, kategori, olusturan_id) VALUES ('ORN-FR-099', 'ORN', 'Kalite', $1) RETURNING id`, [k]);
      const v = await db.tek<{ id: number }>(
        `INSERT INTO formlar_sablon_surumu (sablon_id, rev_no, rev_tarihi, kod, ad, yon, icerik, yayinlayan_id)
         VALUES ($1, '00', '2026-11-30', 'ORN-FR-099', 'ORN', 'dikey', '{"ogeler":[]}', $2) RETURNING id`, [s?.id, k],
      );
      await db.sorgu(`INSERT INTO formlar_kayit (no, sablon_surumu_id, hazirlayan_id) VALUES ('ORN-K-1', $1, $2)`, [v?.id, k]);
    });
    const kisiler = await ortam.vt.tx((db) => db.sorgu<{ id: number }>('SELECT id FROM kisi ORDER BY id LIMIT 2'));
    const [a, b] = kisiler.map((x) => x.id);
    await assert.rejects(
      ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_kayit SET durum = 'onaylandi', onaylayan_id = hazirlayan_id, onay_zamani = now() WHERE no = 'ORN-K-1'`)),
      /formlar_kayit_kendi_onayi/,
    );
    assert.notEqual(a, b);
    await ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_kayit SET durum = 'onaylandi', onaylayan_id = $1, onay_zamani = now() WHERE no = 'ORN-K-1'`, [b]));
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_kayit SET cevaplar = '{"x":1}' WHERE no = 'ORN-K-1'`)), /Onaylanan form değiştirilemez/);
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`DELETE FROM formlar_kayit WHERE no = 'ORN-K-1'`)), /Onaylanan form değiştirilemez/);
  });
  const yayinda = async (kod: string, icerik: unknown, dolduranRoller: number[] = [], onaylayanRoller: number[] = []) => {
    const bilgi = { ...BILGI, kod, dolduranRoller, onaylayanRoller };
    const e = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi });
    assert.equal(e.statusCode, 200, e.body);
    const { id, surum } = e.json() as { id: number; surum: number };
    const k = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi, icerik, surum });
    assert.equal(k.statusCode, 200, k.body);
    const y = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-11-30', ozet: 'ORN-İlk yayın', surum: (k.json() as { surum: number }).surum });
    assert.equal(y.statusCode, 200, y.body);
    return { id, surum: (y.json() as { surum: number }).surum, bilgi };
  };

  test('kayıt son revizyonla numaralı açılır; hazırlayan taslağı kaydeder, ölçüm sonucu sunucuda hesaplanır', async () => {
    const { id: sablonId } = await yayinda('ORN-FR-040', ICERIK);
    const ac = await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {});
    assert.equal(ac.statusCode, 200, ac.body);
    const kayit = ac.json() as { id: number; no: string; durum: string; surum: number; yazabilir: boolean; sablon: { revNo: string; icerik: { ogeler: unknown[] } } };
    assert.match(kayit.no, /^FK-\d{4}-\d{4}$/);
    assert.equal(kayit.durum, 'taslak');
    assert.equal(kayit.yazabilir, true);
    assert.equal(kayit.sablon.revNo, '01');
    assert.equal(kayit.sablon.icerik.ogeler.length, 3);

    const cevaplar = {
      kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: null }] },
      olcum: { satirlar: [['Çap', '40', '-0,1', '+0,1', '40,04'], ['Boy', '12', '0', '0,2', '12,5']] },
    };
    const yaz = await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar, surum: kayit.surum });
    assert.equal(yaz.statusCode, 200, yaz.body);
    const yazilan = yaz.json() as { surum: number; olcumSonuclari: Record<string, unknown[]>; cevaplar: Record<string, unknown> };
    // Taslakta açıklamasız "uygun değil" kabul edilir; onaya gönderirken istenir.
    assert.deepEqual(yazilan.olcumSonuclari, { olcum: ['KABUL', 'RED'] });
    assert.deepEqual(yazilan.cevaplar['olcum'], cevaplar.olcum);
    // Eski sürüm çakışır; şablonda olmayan öğe ve sütun sayısı tutmayan satır reddedilir.
    assert.equal((await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar, surum: kayit.surum })).statusCode, 409);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar: { yok: { deger: 'x' } }, surum: yazilan.surum })).statusCode, 400);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar: { olcum: { satirlar: [['a']] } }, surum: yazilan.surum })).statusCode, 400);

    // Onaylayabilen okur ama yazamaz; ilgisiz kişiye kayıt yok gibi görünür; yalnız okuyabilen kayıt açamaz.
    const baskasi = (await istek(onaylayici, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { yazabilir: boolean; hazirlayan: { ad: string } };
    assert.equal(baskasi.yazabilir, false);
    assert.equal((await istek(ikinci, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar, surum: yazilan.surum })).statusCode, 404);
    assert.equal((await istek(salt, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).statusCode, 403);

    // Liste şablona göre süzülür; olay defteri açılış ve kaydı tutar.
    const liste = (await istek(onaylayici, 'GET', `/formlar/kayitlar?sablonId=${sablonId}`)).json() as { kayitlar: { no: string; revNo: string; durum: string }[]; dahaVar: boolean };
    assert.deepEqual(liste.kayitlar.map((x) => [x.no, x.revNo, x.durum]), [[kayit.no, '01', 'taslak']]);
    assert.equal(liste.dahaVar, false);
    const olaylar = await ortam.vt.tx((db) => db.sorgu<{ olay: string }>('SELECT olay FROM formlar_kayit_olayi WHERE kayit_id = $1 ORDER BY id', [kayit.id]));
    assert.deepEqual(olaylar.map((o) => o.olay), ['olusturdu', 'kaydetti']);

    // İkinci kayıt ayrı numara alır.
    const ac2 = (await istek(ikinci, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { no: string };
    assert.notEqual(ac2.no, kayit.no);
  });

  test('yeni sürüm yayımlanınca açık taslak kendi sürümüyle doldurulmaya devam eder, yeni kayıt yeni sürümle açılır', async () => {
    const { id, surum } = await yayinda('ORN-FR-200', ICERIK);
    type Kayit = { id: number; surum: number; sablon: { revNo: string; icerik: { ogeler: { anahtar: string }[] } } };
    const acik = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${id}/kayit-ac`, {})).json() as Kayit;
    // Sıra değişir, bir öğe kalkar, birinin adı değişir; kalan öğelerin anahtarı aynıdır.
    const yeni = { ogeler: [ICERIK.ogeler[2], { ...ICERIK.ogeler[1], baslik: 'ORN-Yeni ad' }] };
    const kaydet = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi: { ...BILGI, kod: 'ORN-FR-200' }, icerik: yeni, surum });
    assert.equal(kaydet.statusCode, 200, kaydet.body);
    const yayin = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '02', revTarihi: '2026-12-01', ozet: 'ORN-Sıra değişti', surum: (kaydet.json() as { surum: number }).surum });
    assert.equal(yayin.statusCode, 200, yayin.body);
    const yaz = await istek(okuyucu, 'POST', `/formlar/kayitlar/${acik.id}/kaydet`, { cevaplar: { kontrol: { maddeler: [{ cevap: 'uygun', aciklama: null }] } }, surum: acik.surum });
    assert.equal(yaz.statusCode, 200, yaz.body);
    const anahtarlar = (k: Kayit) => [k.sablon.revNo, ...k.sablon.icerik.ogeler.map((o) => o.anahtar)];
    assert.deepEqual(anahtarlar(yaz.json() as Kayit), ['01', 'tedarikci', 'kontrol', 'olcum']);
    assert.deepEqual(anahtarlar((await istek(okuyucu, 'POST', `/formlar/sablonlar/${id}/kayit-ac`, {})).json() as Kayit), ['02', 'olcum', 'kontrol']);
  });

  test('şablonun dolduran rol listesi işlemi olanı da daraltır; arşivdeki şablon doldurulmaz', async () => {
    const kalite = await ortam.vt.tx((db) => db.tek<{ id: number }>(`SELECT id FROM rol WHERE kod = 'kalite'`));
    const { id, surum } = await yayinda('ORN-FR-041', ICERIK, [(kalite as { id: number }).id]);
    const red = await istek(okuyucu, 'POST', `/formlar/sablonlar/${id}/kayit-ac`, {});
    assert.equal(red.statusCode, 403, red.body);
    assert.match(red.body, /doldurma yetkiniz yok/);
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/arsivle`, { surum })).statusCode, 200);
    const { id: id2, surum: s2 } = await yayinda('ORN-FR-042', ICERIK);
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${id2}/arsivle`, { surum: s2 })).statusCode, 200);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/sablonlar/${id2}/kayit-ac`, {})).statusCode, 422);
  });

  test('kayda bağlı açılan form o kaydı anar, aynı türdeki bağlı alan dolu gelir; liste kayda göre süzülür', async () => {
    const icerik = { ogeler: [
      { anahtar: 'emir', baslik: 'İş emri', tur: 'bagli-alan', kaynak: 'is-emri', zorunlu: true },
      { anahtar: 'tedarikci', baslik: 'Tedarikçi', tur: 'bagli-alan', kaynak: 'firma', zorunlu: false },
      { anahtar: 'dof', baslik: 'Faaliyetler', tur: 'faaliyet-tablosu' },
    ] };
    const { id: sablonId } = await yayinda('ORN-FR-043', icerik);
    const baglam = { tur: 'emir', id: 55, ad: 'ORN-E-0055' };
    const ac = await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, { baglam });
    assert.equal(ac.statusCode, 200, ac.body);
    const kayit = ac.json() as { id: number; surum: number; baglam: unknown; cevaplar: Record<string, unknown> };
    assert.deepEqual(kayit.baglam, baglam);
    assert.deepEqual(kayit.cevaplar, { emir: { bagli: { id: 55, ad: 'ORN-E-0055' } } });
    const bagsiz = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { baglam: unknown; cevaplar: unknown };
    assert.equal(bagsiz.baglam, null);
    assert.deepEqual(bagsiz.cevaplar, {});

    // Seçilen bağlı alan ve faaliyet sorumlusu adıyla saklanır (seçim anındaki kopya).
    const cevaplar = {
      emir: { bagli: { id: 55, ad: 'ORN-E-0055' } },
      tedarikci: { bagli: { id: 9, ad: 'ORN-TED-01 Ornek Tedarikci A' } },
      dof: { faaliyetler: [{ faaliyet: 'ORN-Ambalaj talimatı güncellenecek', sorumluId: 3, sorumluAd: 'ORN-Kalite Teknikeri', termin: '2026-12-15', durum: 'acik' }] },
    };
    const yaz = await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar, surum: kayit.surum });
    assert.equal(yaz.statusCode, 200, yaz.body);
    assert.deepEqual((yaz.json() as { cevaplar: unknown }).cevaplar, cevaplar);

    const liste = (await istek(onaylayici, 'GET', '/formlar/kayitlar?baglamTur=emir&baglamId=55')).json() as { kayitlar: { id: number; baglam: unknown }[] };
    assert.deepEqual(liste.kayitlar.map((x) => [x.id, x.baglam]), [[kayit.id, baglam]]);
    assert.equal((await istek(onaylayici, 'GET', '/formlar/kayitlar?baglamTur=emir&baglamId=56')).json().kayitlar.length, 0);
    // Tür ve kimlik birlikte verilir; tanınmayan tür ve boş ad reddedilir.
    assert.equal((await istek(salt, 'GET', '/formlar/kayitlar?baglamTur=emir')).statusCode, 400);
    // Uygunsuzluğun kimliği metindir; sayıyla ya da iki kimlikle gelen bağ reddedilir.
    const ncr = { tur: 'ncr', kimlik: 'ncr-1a|2', ad: 'NCR-26-0007' };
    const bagli = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, { baglam: ncr })).json() as { id: number; baglam: unknown };
    assert.deepEqual(bagli.baglam, ncr);
    const ncrListesi = async (kimlik: string) => ((await istek(onaylayici, 'GET', `/formlar/kayitlar?${new URLSearchParams({ baglamTur: 'ncr', baglamKimlik: kimlik }).toString()}`)).json() as { kayitlar: { id: number; baglam: unknown }[] }).kayitlar.map((x) => [x.id, x.baglam]);
    assert.deepEqual([await ncrListesi(ncr.kimlik), await ncrListesi('ncr-1a')], [[[bagli.id, ncr]], []]);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, { baglam: { tur: 'ncr', id: 5, ad: 'x' } })).statusCode, 400);
    assert.equal((await istek(salt, 'GET', '/formlar/kayitlar?baglamTur=ncr&baglamId=1&baglamKimlik=a')).statusCode, 400);
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_kayit SET baglam_id = 5 WHERE id = $1`, [bagli.id])), /formlar_kayit_baglam_butun/);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, { baglam: { tur: 'yok', id: 1, ad: 'x' } })).statusCode, 400);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, { baglam: { tur: 'emir', id: 1, ad: ' ' } })).statusCode, 400);
    // Veritabanı yarım bağı reddeder.
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_kayit SET baglam_ad = NULL WHERE id = $1`, [kayit.id])), /formlar_kayit_baglam_butun/);
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_kayit SET baglam_ad = ' ' WHERE id = $1`, [kayit.id])), /formlar_kayit_baglam_ad_dolu/);
  });

  test('ızgara ve basılı satır: yalnız doldurulan hücre yazılır, onaya giden ve onaylanan kayıt aynı değerleri taşır', async () => {
    const icerik = { kagit: 'A3', gizlilik: 'sirket-ozel', ogeler: [
      { anahtar: 'g', baslik: 'ORN-Kontrol', tur: 'izgara', satir: 2, sutun: 3, hucreler: [{ s: 0, k: 0, ks: 2, rol: 'baslik', metin: 'ORN-Ölçü' }, { s: 1, k: 0, rol: 'metin', metin: 'ORN-Delik' }, { s: 1, k: 2, rol: 'bos' }] },
      { anahtar: 't', baslik: 'ORN-Liste', tur: 'tablo', sutunlar: [{ ad: 'Kalem', tur: 'metin' }, { ad: 'Adet', tur: 'sayi' }], sabitSatirlar: [['ORN-Vida', '']] },
    ] };
    const { id: sablonId } = await yayinda('ORN-FR-046', icerik);
    const kayit = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { id: number; surum: number; sablon: { icerik: { kagit: string } } };
    assert.equal(kayit.sablon.icerik.kagit, 'A3');
    const kaydet = (cevaplar: unknown) => istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar, surum: kayit.surum });
    for (const yer of ['0-0', '0-1', '1-0', '1-2', '9-9']) {
      const r = await kaydet({ g: { hucreler: { [yer]: 'x' } } });
      assert.equal(r.statusCode, 400, yer);
      assert.match(r.body, /doldurulmayan hücreye yazılamaz/);
    }
    assert.match((await kaydet({ t: { satirlar: [['ORN-Somun', '4']] } })).body, /basılı satır değiştirilemez/);
    const cevaplar = { g: { hucreler: { '0-2': '12,5', '1-1': 'uygun' } }, t: { satirlar: [['ORN-Vida', '4'], ['ORN-Ek', '1']] } };
    const gonder = await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/onaya-gonder`, { cevaplar, surum: kayit.surum });
    assert.equal(gonder.statusCode, 200, gonder.body);
    const onay = await istek(onaylayici, 'POST', `/formlar/kayitlar/${kayit.id}/onayla`, { surum: (gonder.json() as { surum: number }).surum });
    assert.equal(onay.statusCode, 200, onay.body);
    const son = (await istek(okuyucu, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { cevaplar: unknown; yazabilir: boolean };
    assert.deepEqual(son.cevaplar, cevaplar);
    assert.equal(son.yazabilir, false);
  });

  // 4016-3 b (Soru Merkezi, 01.12): dolduran, kaynağı okuyamasa da kendi açık taslağında şablondaki kaynaktan kod ve adla seçer.
  test('seçim ucu: hazırlayan kaynağı okuyamasa da seçer; başkası, şablonda olmayan öğe ve malzeme reddedilir', async () => {
    await ortam.sahip.sorgu(`INSERT INTO musteri_tedarikci_firma (kod, ad, tur, olusturan_id) VALUES ('ORN-TED-77', 'ORN Secim Tedarikci', 'tedarikci', (SELECT min(id) FROM kisi))`);
    const icerik = { ogeler: [
      { anahtar: 'firma', baslik: 'Tedarikçi', tur: 'bagli-alan', kaynak: 'firma' },
      { anahtar: 'kisi', baslik: 'Kontrol eden', tur: 'bagli-alan', kaynak: 'kisi' },
      { anahtar: 'malzeme', baslik: 'Malzeme', tur: 'bagli-alan', kaynak: 'malzeme' },
      { anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' },
      { anahtar: 'dof', baslik: 'Faaliyetler', tur: 'faaliyet-tablosu' },
    ] };
    const { id: sablonId } = await yayinda('ORN-FR-044', icerik);
    const kayit = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { id: number };
    const ara = (cerez: string, oge: string, q: string) => istek(cerez, 'GET', `/formlar/kayitlar/${kayit.id}/secim-ara?oge=${oge}&q=${encodeURIComponent(q)}`);
    // Okuyucunun kisiler.oku ve musteri-tedarikci.oku işlemi yok; yine de kod ve adla bulur.
    const firma = await ara(okuyucu, 'firma', 'ORN-TED-77');
    assert.equal(firma.statusCode, 200, firma.body);
    const f = (firma.json() as { sonuclar: { id: number; ad: string; aciklama: string | null }[] }).sonuclar;
    assert.equal(f.length, 1);
    assert.equal(f[0]?.ad, 'ORN-TED-77 ORN Secim Tedarikci');
    assert.equal(f[0]?.aciklama, null);
    // Kişide sicil no ve görev (kaynağın açıklaması) dolduranına gitmez; yalnız ad.
    const kisi = (await ara(okuyucu, 'dof', 'Yetki Denemesi')).json() as { sonuclar: { ad: string; aciklama: string | null }[] };
    assert.ok(kisi.sonuclar.length > 0 && kisi.sonuclar.every((x) => x.ad === 'Yetki Denemesi' && x.aciklama === null));
    assert.equal((await ara(okuyucu, 'kisi', 'Yetki')).statusCode, 200);
    // Başkasının taslağı 404; kayıt seçmeyen öğe 400; malzeme sahibinin seçim ucundan 422; kısa sorgu 400.
    assert.equal((await ara(ikinci, 'firma', 'ORN')).statusCode, 404);
    assert.equal((await ara(okuyucu, 'not', 'ORN')).statusCode, 400);
    assert.equal((await ara(okuyucu, 'yok', 'ORN')).statusCode, 400);
    assert.equal((await ara(okuyucu, 'malzeme', 'ORN')).statusCode, 422);
    assert.equal((await ara(okuyucu, 'firma', 'O')).statusCode, 400);
  });

  // 4016-4: onaya gönder, geri gönder, onayla. Hazırlayan gönderir; onaylayan başkasıdır; onaylanan kilitlenir.
  test('onay akışı: eksik form onaya gitmez; geri gönderilen neden ile döner; onaylanan kilitlenir ve olay defterine yazılır', async () => {
    const icerik = { ogeler: [
      { anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin', zorunlu: true },
      { anahtar: 'kontrol', baslik: 'Kontrol', tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'] },
    ] };
    const { id: sablonId } = await yayinda('ORN-FR-050', icerik);
    const kayit = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { id: number; surum: number };
    const yol = (a: string) => `/formlar/kayitlar/${kayit.id}/${a}`;

    // Zorunlu alan boş ve açıklamasız "uygun değil": onaya gitmez, kayıt taslak kalır.
    const eksik = { kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: null }] } };
    const red = await istek(okuyucu, 'POST', yol('onaya-gonder'), { cevaplar: eksik, surum: kayit.surum });
    assert.equal(red.statusCode, 400, red.body);
    assert.equal(((await istek(okuyucu, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { durum: string }).durum, 'taslak');
    // Başkası gönderemez; onaylayıcı taslağı onaylayamaz.
    const tam = { not: { deger: 'ORN-Not' }, kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: 'ORN-Köşe ezik' }] } };
    assert.equal((await istek(ikinci, 'POST', yol('onaya-gonder'), { cevaplar: tam, surum: kayit.surum })).statusCode, 404);
    assert.equal((await istek(onaylayici, 'POST', yol('onayla'), { surum: kayit.surum })).statusCode, 422);

    // Gönderilen cevaplar yazılır; form onay bekler, hazırlayan artık yazamaz, onaylayıcı onaylayabilir.
    const gonder = await istek(okuyucu, 'POST', yol('onaya-gonder'), { cevaplar: tam, surum: kayit.surum });
    assert.equal(gonder.statusCode, 200, gonder.body);
    const g = gonder.json() as { durum: string; surum: number; yazabilir: boolean; onaylayabilir: boolean; cevaplar: unknown };
    assert.deepEqual([g.durum, g.yazabilir, g.onaylayabilir], ['onay-bekliyor', false, false]);
    assert.deepEqual(g.cevaplar, tam);
    assert.equal((await istek(okuyucu, 'POST', yol('kaydet'), { cevaplar: tam, surum: g.surum })).statusCode, 422);
    assert.equal(((await istek(onaylayici, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { onaylayabilir: boolean }).onaylayabilir, true);
    // Neden boş geri gönderilmez; eski sürüm çakışır.
    assert.equal((await istek(onaylayici, 'POST', yol('geri-gonder'), { neden: ' ', surum: g.surum })).statusCode, 400);
    assert.equal((await istek(onaylayici, 'POST', yol('geri-gonder'), { neden: 'ORN-Fotoğraf ekleyin', surum: kayit.surum })).statusCode, 409);

    const geri = await istek(onaylayici, 'POST', yol('geri-gonder'), { neden: 'ORN-Ezik ölçüsünü yazın', surum: g.surum });
    assert.equal(geri.statusCode, 200, geri.body);
    const gg = (await istek(okuyucu, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { durum: string; surum: number; yazabilir: boolean; geriGonderme: { neden: string; kisi: { ad: string } } | null };
    assert.equal(gg.durum, 'geri-gonderildi');
    assert.equal(gg.yazabilir, true);
    assert.equal(gg.geriGonderme?.neden, 'ORN-Ezik ölçüsünü yazın');

    // İkinci geri göndermede formun üstünde son neden görünür (Test1 4016-4 N1).
    const ikinciGonder = (await istek(okuyucu, 'POST', yol('onaya-gonder'), { cevaplar: tam, surum: gg.surum })).json() as { surum: number };
    const ikinciGeri = await istek(onaylayici, 'POST', yol('geri-gonder'), { neden: 'ORN-İkinci neden', surum: ikinciGonder.surum });
    assert.equal(ikinciGeri.statusCode, 200, ikinciGeri.body);
    const gg2 = ikinciGeri.json() as { surum: number; geriGonderme: { neden: string } | null };
    assert.equal(gg2.geriGonderme?.neden, 'ORN-İkinci neden');

    // Hazırlayan düzeltip yeniden gönderir; onaylayıcı onaylar; onaylanan form değişmez, ikinci onay reddedilir.
    const yeniden = (await istek(okuyucu, 'POST', yol('onaya-gonder'), { cevaplar: { ...tam, not: { deger: 'ORN-Ezik 2 mm' } }, surum: gg2.surum })).json() as { surum: number; geriGonderme: unknown };
    assert.equal(yeniden.geriGonderme, null);
    const onay = await istek(onaylayici, 'POST', yol('onayla'), { surum: yeniden.surum });
    assert.equal(onay.statusCode, 200, onay.body);
    const o = onay.json() as { durum: string; surum: number; onaylayan: { ad: string } | null; onayZamani: string | null; onaylayabilir: boolean };
    assert.equal(o.durum, 'onaylandi');
    assert.ok(o.onaylayan !== null && o.onayZamani !== null);
    assert.equal(o.onaylayabilir, false);
    assert.equal((await istek(onaylayici, 'POST', yol('onayla'), { surum: o.surum })).statusCode, 422);
    assert.equal((await istek(okuyucu, 'POST', yol('onaya-gonder'), { cevaplar: tam, surum: o.surum })).statusCode, 422);

    const olaylar = await ortam.vt.tx((db) => db.sorgu<{ olay: string; neden: string | null }>('SELECT olay, neden FROM formlar_kayit_olayi WHERE kayit_id = $1 ORDER BY id', [kayit.id]));
    assert.deepEqual(olaylar.map((x) => [x.olay, x.neden]), [
      ['olusturdu', null], ['onaya-gonderdi', null], ['geri-gonderdi', 'ORN-Ezik ölçüsünü yazın'], ['onaya-gonderdi', null], ['geri-gonderdi', 'ORN-İkinci neden'],
      ['onaya-gonderdi', null], ['onayladi', null],
    ]);
  });

  test('kendi formunu onaylayamaz; şablonun onaylayan rolleri işlemi olanı da daraltır', async () => {
    const kalite = (await ortam.vt.tx((db) => db.tek<{ id: number }>(`SELECT id FROM rol WHERE kod = 'kalite'`))) as { id: number };
    const icerik = { ogeler: [{ anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' }] };
    const { id: sablonId } = await yayinda('ORN-FR-051', icerik, [], [kalite.id]);
    // Hazırlayanın onay işlemi de olsa kendi formunu onaylayamaz.
    const ikisi = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['formlar.oku', 'formlar.doldur', 'formlar.onayla']);
    const kayit = (await istek(ikisi, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { id: number; surum: number };
    const g = (await istek(ikisi, 'POST', `/formlar/kayitlar/${kayit.id}/onaya-gonder`, { cevaplar: {}, surum: kayit.surum })).json() as { surum: number; onaylayabilir: boolean };
    assert.equal(g.onaylayabilir, false);
    const kendi = await istek(ikisi, 'POST', `/formlar/kayitlar/${kayit.id}/onayla`, { surum: g.surum });
    assert.equal(kendi.statusCode, 403, kendi.body);
    assert.match(kendi.body, /Kendi hazırladığınız/);
    // Onaylayıcı kalite rolünde değil: işlemi olsa da liste daraltır; formu göremediği için kayıt yok gibi cevaplanır.
    for (const a of ['onayla', 'geri-gonder']) {
      const red = await istek(onaylayici, 'POST', `/formlar/kayitlar/${kayit.id}/${a}`, { neden: 'ORN', surum: g.surum });
      assert.equal(red.statusCode, 404, red.body);
    }
    // Form herkese açılsa da onay açılmaz: görür, onaylayamaz.
    await ortam.vt.tx((db) => db.sorgu('UPDATE formlar_sablon SET herkes_gorur = true WHERE id = $1', [sablonId]));
    const liste = await istek(onaylayici, 'POST', `/formlar/kayitlar/${kayit.id}/onayla`, { surum: g.surum });
    assert.equal(liste.statusCode, 403, liste.body);
    assert.match(liste.body, /onaylama yetkiniz yok/);
  });

  // Risk 4016-2 N1: dolduran rol listesi kayıt açıldıktan sonra daraltılırsa kayıt, seçim ve onaya gönderme de reddedilir.
  test('kayıt açıldıktan sonra daraltılan dolduran rol listesi kaydetmeyi, seçimi ve onaya göndermeyi de durdurur', async () => {
    const kalite = (await ortam.vt.tx((db) => db.tek<{ id: number }>(`SELECT id FROM rol WHERE kod = 'kalite'`))) as { id: number };
    const icerik = { ogeler: [{ anahtar: 'firma', baslik: 'Tedarikçi', tur: 'bagli-alan', kaynak: 'firma' }] };
    const { id: sablonId, bilgi } = await yayinda('ORN-FR-052', icerik);
    // "Form ekle" listesi de aynı kuralı söyler; doldurma işlemi olmayana form kapalıdır.
    const doldurulur = async (cerez: string) => ((await istek(cerez, 'GET', '/formlar/sablonlar')).json() as { sablonlar: { id: number; doldurulur?: boolean }[] }).sablonlar.find((s) => s.id === sablonId)?.doldurulur;
    assert.deepEqual([await doldurulur(okuyucu), await doldurulur(tasarimci)], [true, false]);
    const kayit = (await istek(okuyucu, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { id: number; surum: number };
    const t = (await istek(tasarimci, 'GET', `/formlar/tasarim/${sablonId}`)).json() as { surum: number };
    const daralt = await istek(tasarimci, 'POST', `/formlar/tasarim/${sablonId}/kaydet`, { bilgi: { ...bilgi, dolduranRoller: [kalite.id] }, icerik, surum: t.surum });
    assert.equal(daralt.statusCode, 200, daralt.body);
    assert.equal(await doldurulur(okuyucu), false);

    const gor = (await istek(okuyucu, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { yazabilir: boolean };
    assert.equal(gor.yazabilir, false);
    for (const r of [
      await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar: {}, surum: kayit.surum }),
      await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/onaya-gonder`, { cevaplar: {}, surum: kayit.surum }),
      await istek(okuyucu, 'GET', `/formlar/kayitlar/${kayit.id}/secim-ara?oge=firma&q=ORN`),
    ]) {
      assert.equal(r.statusCode, 403, r.body);
      assert.match(r.body, /doldurma yetkiniz yok/);
    }
  });

  // 4893: doldurulan formu dolduran, onaylayabilen ve yönetici okur; şablon rol ya da herkes için genişletir.
  describe('doldurulan formu kim okur', () => {
    const NOT = { ogeler: [{ anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' }] };
    const cerez = (islemler: string[]) => rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(islemler);
    const kisiRolu = async (oturum: string): Promise<number> => {
      const { id: sablonId } = await yayinda(`ORN-FR-G${String(sira++)}`, NOT);
      const k = (await istek(oturum, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, {})).json() as { hazirlayan: { id: number } };
      const s = await ortam.vt.tx((db) => db.tek<{ rol_id: number }>('SELECT rol_id FROM kisi_rolu WHERE kisi_id = $1', [k.hazirlayan.id]));
      return (s as { rol_id: number }).rol_id;
    };
    let sira = 1;
    const kayitAc = async (sablonId: number, oturum = okuyucu, govde: Record<string, unknown> = {}) => (await istek(oturum, 'POST', `/formlar/sablonlar/${sablonId}/kayit-ac`, govde)).json() as { id: number; no: string; surum: number };
    const okur = async (oturum: string, kayitId: number, sablonId: number): Promise<[number, boolean]> => {
      const tek = await istek(oturum, 'GET', `/formlar/kayitlar/${kayitId}`);
      const liste = (await istek(oturum, 'GET', `/formlar/kayitlar?sablonId=${sablonId}`)).json() as { kayitlar: { id: number }[] };
      return [tek.statusCode, liste.kayitlar.some((x) => x.id === kayitId)];
    };
    const gorunurluk = async (sablonId: number, ek: { herkesGorur?: boolean; gorenRoller?: number[]; onaylayanRoller?: number[] }) => {
      const t = (await istek(tasarimci, 'GET', `/formlar/tasarim/${sablonId}`)).json() as { bilgi: object; icerik: unknown; surum: number };
      const y = await istek(tasarimci, 'POST', `/formlar/tasarim/${sablonId}/kaydet`, { bilgi: { ...t.bilgi, ...ek }, icerik: t.icerik, surum: t.surum });
      assert.equal(y.statusCode, 200, y.body);
      return (y.json() as { bilgi: { herkesGorur: boolean; gorenRoller: number[] } }).bilgi;
    };

    test('varsayılan kapalı: dolduran ve onaylayabilen okur, ilgisiz kişiye liste boş ve kayıt yoktur; olmayan kayıtla cevap aynıdır', async () => {
      const { id: sablonId } = await yayinda('ORN-FR-060', NOT);
      const kayit = await kayitAc(sablonId);
      assert.deepEqual(await okur(okuyucu, kayit.id, sablonId), [200, true]);
      assert.deepEqual(await okur(onaylayici, kayit.id, sablonId), [200, true]);
      for (const c of [ikinci, salt, tasarimci]) assert.deepEqual(await okur(c, kayit.id, sablonId), [404, false]);
      const gizli = (await istek(ikinci, 'GET', `/formlar/kayitlar/${kayit.id}`)).json() as { ileti?: string };
      const olmayan = (await istek(ikinci, 'GET', '/formlar/kayitlar/2000000000')).json() as { ileti?: string };
      assert.deepEqual(gizli.ileti, olmayan.ileti);
      // Boş form şablonu herkese açık kalır.
      assert.equal((await istek(ikinci, 'GET', `/formlar/sablonlar/${sablonId}`)).statusCode, 200);
    });

    test('yönetici rolündeki kişi her formu okur, onay listesinde ve gören listesinde olmasa da', async () => {
      const kalite = (await ortam.vt.tx((db) => db.tek<{ id: number }>(`SELECT id FROM rol WHERE kod = 'kalite'`))) as { id: number };
      const { id: sablonId } = await yayinda('ORN-FR-061', NOT, [], [kalite.id]);
      const kayit = await kayitAc(sablonId);
      const c = await cerez(['formlar.oku', 'formlar.doldur']);
      assert.deepEqual(await okur(c, kayit.id, sablonId), [404, false]);
      const rol = await kisiRolu(c);
      await ortam.vt.tx((db) => db.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE yonetici ORDER BY id LIMIT 1) WHERE rol_id = $1', [rol]));
      assert.deepEqual(await okur(c, kayit.id, sablonId), [200, true]);
    });

    test('seçilen rol ve Herkes açar, geri alınınca eski kayıt da kapanır; onaylayan seçilince öteki onaylayanlara kapanır', async () => {
      const { id: sablonId } = await yayinda('ORN-FR-062', NOT);
      const kayit = await kayitAc(sablonId);
      const rol = await kisiRolu(ikinci);
      const b = await gorunurluk(sablonId, { gorenRoller: [rol] });
      assert.deepEqual([b.herkesGorur, b.gorenRoller], [false, [rol]]);
      assert.deepEqual(await okur(ikinci, kayit.id, sablonId), [200, true]);
      assert.deepEqual(await okur(salt, kayit.id, sablonId), [404, false]);
      // Görmek yazmak değildir.
      assert.equal((await istek(ikinci, 'POST', `/formlar/kayitlar/${kayit.id}/kaydet`, { cevaplar: {}, surum: kayit.surum })).statusCode, 403);
      await gorunurluk(sablonId, { gorenRoller: [], herkesGorur: true });
      assert.deepEqual(await okur(salt, kayit.id, sablonId), [200, true]);
      await gorunurluk(sablonId, { herkesGorur: false, onaylayanRoller: [rol] });
      for (const c of [salt, ikinci, onaylayici]) assert.deepEqual(await okur(c, kayit.id, sablonId), [404, false]);
      assert.deepEqual(await okur(okuyucu, kayit.id, sablonId), [200, true]);
    });

    test('görme ayarı kopyaya geçmez, yeni revizyonda ve arşivde durur; değişiklik eski ve yeni değerle iz bırakır', async () => {
      const { id: sablonId } = await yayinda('ORN-FR-065', NOT);
      const kayit = await kayitAc(sablonId);
      // Göçten önceki şablon gibi: sütunlar yazılmadan eklenen satır kapalıdır.
      const ham = await ortam.vt.tx((db) => db.tek<{ h: boolean; g: number[] }>(
        `INSERT INTO formlar_sablon (kod, ad, kategori, kategori_id, olusturan_id) SELECT 'ORN-FR-065H', ad, kategori, kategori_id, olusturan_id FROM formlar_sablon WHERE id = $1
         RETURNING herkes_gorur AS h, goren_roller AS g`, [sablonId]));
      assert.deepEqual([ham?.h, ham?.g], [false, []]);

      await gorunurluk(sablonId, { herkesGorur: true });
      const kopya = (await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', {
        bilgi: { ...BILGI, herkesGorur: undefined, gorenRoller: undefined, kod: 'ORN-FR-065K' }, kaynak: { tur: 'sablon', sablonId },
      })).json() as { bilgi: { herkesGorur: boolean; gorenRoller: number[] } };
      assert.deepEqual([kopya.bilgi.herkesGorur, kopya.bilgi.gorenRoller], [false, []]);

      const surum = async () => ((await istek(tasarimci, 'GET', `/formlar/tasarim/${sablonId}`)).json() as { surum: number }).surum;
      const rev = await istek(tasarimci, 'POST', `/formlar/tasarim/${sablonId}/yayinla`, { revNo: '02', revTarihi: '2026-12-23', ozet: 'ORN-İkinci', surum: await surum() });
      assert.equal(rev.statusCode, 200, rev.body);
      assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${sablonId}/arsivle`, { surum: await surum() })).statusCode, 200);
      assert.deepEqual(await okur(ikinci, kayit.id, sablonId), [200, true]);
      await ortam.vt.tx((db) => db.sorgu('UPDATE formlar_sablon SET herkes_gorur = false WHERE id = $1', [sablonId]));
      assert.deepEqual(await okur(ikinci, kayit.id, sablonId), [404, false]);

      const iz = await ortam.sahip.sorgu<{ d: { eski: boolean; yeni: boolean } }>(
        `SELECT alanlar->'herkes_gorur' AS d FROM denetim_degisiklik WHERE tablo = 'formlar_sablon' AND islem = 'guncelle' AND anahtar->>'id' = $1 AND alanlar ? 'herkes_gorur' ORDER BY id`, [String(sablonId)]);
      assert.deepEqual(iz.map((x) => [x.d.eski, x.d.yeni]), [[false, true], [true, false]]);
    });

    test('kendi onayladığını okumaya devam eder; onaylayan listesinden sonra çıkarılsa da', async () => {
      const kalite = (await ortam.vt.tx((db) => db.tek<{ id: number }>(`SELECT id FROM rol WHERE kod = 'kalite'`))) as { id: number };
      const { id: sablonId } = await yayinda('ORN-FR-063', NOT);
      const kayit = await kayitAc(sablonId);
      const baska = await kayitAc(sablonId);
      const g = (await istek(okuyucu, 'POST', `/formlar/kayitlar/${kayit.id}/onaya-gonder`, { cevaplar: {}, surum: kayit.surum })).json() as { surum: number };
      assert.equal((await istek(onaylayici, 'POST', `/formlar/kayitlar/${kayit.id}/onayla`, { surum: g.surum })).statusCode, 200);
      await gorunurluk(sablonId, { onaylayanRoller: [kalite.id] });
      assert.deepEqual(await okur(onaylayici, kayit.id, sablonId), [200, true]);
      assert.deepEqual(await okur(onaylayici, baska.id, sablonId), [404, false]);
    });

    test('kayda bağlı liste de süzülür; okunamayan yüzlerce yeni kayıt okunabilen eskisini 200 sınırından düşürmez', async () => {
      const { id: sablonId } = await yayinda('ORN-FR-064', NOT);
      const benim = await kayitAc(sablonId, ikinci, { baglam: { tur: 'emir', id: 641, ad: 'ORN-E-0641' } });
      const onun = await kayitAc(sablonId, okuyucu, { baglam: { tur: 'emir', id: 641, ad: 'ORN-E-0641' } });
      for (const suzgec of ['durum=taslak&', '', `sablonId=${sablonId}&`]) {
        const c = (await istek(salt, 'GET', `/formlar/kayitlar?${suzgec}baglamTur=emir&baglamId=641`)).json();
        assert.deepEqual(c, { kayitlar: [], dahaVar: false }, 'süzgeç ilgisize sayı vermez');
      }
      const bagli = (await istek(ikinci, 'GET', '/formlar/kayitlar?baglamTur=emir&baglamId=641')).json() as { kayitlar: { id: number }[] };
      assert.deepEqual(bagli.kayitlar.map((x) => x.id), [benim.id]);
      await ortam.vt.tx((db) => db.sorgu(
        `INSERT INTO formlar_kayit (no, sablon_surumu_id, hazirlayan_id, olusturma)
         SELECT 'ORN-S-' || n, k.sablon_surumu_id, k.hazirlayan_id, now() + interval '1 minute' FROM formlar_kayit k, generate_series(1, 205) n WHERE k.id = $1`, [onun.id]));
      const liste = (await istek(ikinci, 'GET', `/formlar/kayitlar?sablonId=${sablonId}`)).json() as { kayitlar: { id: number }[]; dahaVar: boolean };
      assert.deepEqual([liste.kayitlar.map((x) => x.id), liste.dahaVar], [[benim.id], false]);
    });
  });

  test('revizyon ve olay defteri değişmez; revizyon, olay ve kayıt tabloları toptan boşaltılamaz', async () => {
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_sablon_surumu SET rev_no = 'X' WHERE id = (SELECT min(id) FROM formlar_sablon_surumu)`)), /yalnız ekleme/);
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(`DELETE FROM formlar_kayit_olayi WHERE id = (SELECT min(id) FROM formlar_kayit_olayi)`)), /yalnız ekleme/);
    for (const tablo of ['formlar_sablon_surumu', 'formlar_kayit_olayi', 'formlar_kayit']) {
      await assert.rejects(ortam.sahip.sorgu(`TRUNCATE ${tablo} CASCADE`), /yalnız ekleme/, tablo);
    }
    const sayi = await ortam.vt.tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM formlar_kayit_olayi'));
    assert.ok((sayi as { n: number }).n > 0);
  });

  test('gizlilik ve yeni öğe türleri kaydedilir; yayınlanan revizyon gizliliği taslak değişse de korur (4102-2b)', async () => {
    const bilgi = { ...BILGI, kod: 'ORN-FR-090', ad: 'ORN-Gizlilik denemesi' };
    const ekle = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi });
    assert.equal(ekle.statusCode, 200, ekle.body);
    const { id, surum } = ekle.json() as { id: number; surum: number };
    const icerik = { gizlilik: 'hizmete-ozel', ogeler: [
      { anahtar: 'tarih', baslik: 'Tarih', tur: 'alan', tip: 'tarih', yarim: true },
      { anahtar: 'giris', baslik: 'Giriş kontrolü', tur: 'bolum-basligi' },
      { anahtar: 'miktar', baslik: 'Miktar', tur: 'alan', tip: 'sayi' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['ORN-Hazırlayan', 'ORN-Onaylayan'] },
    ] };
    const bosImza = { ...icerik, ogeler: [...icerik.ogeler.slice(0, 3), { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: [] }] };
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi, icerik: bosImza, surum })).statusCode, 400);
    const kaydet = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi, icerik, surum });
    assert.equal(kaydet.statusCode, 200, kaydet.body);
    const okunan = kaydet.json() as { icerik: { gizlilik: string | null; ogeler: { tur: string; yarim?: boolean }[] }; surum: number };
    assert.equal(okunan.icerik.gizlilik, 'hizmete-ozel');
    assert.deepEqual(okunan.icerik.ogeler.map((o) => o.tur), ['alan', 'bolum-basligi', 'alan', 'imza-kutulari']);
    assert.equal(okunan.icerik.ogeler[0]?.yarim, true);
    // 4102-3: özetsiz ya da boş özetle yayın reddedilir; özet revizyonla saklanır.
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-12-01', surum: okunan.surum })).statusCode, 400);
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-12-01', ozet: '  ', surum: okunan.surum })).statusCode, 400);
    const yayin = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/yayinla`, { revNo: '01', revTarihi: '2026-12-01', ozet: ' ORN-Gizlilik ve imza kutuları eklendi ', surum: okunan.surum });
    assert.equal((yayin.json() as { revizyonlar: { ozet: string | null }[] }).revizyonlar[0]?.ozet, 'ORN-Gizlilik ve imza kutuları eklendi');
    // Veritabanı da boş özeti reddeder (uç dışından yazılsa bile).
    const bosOzet = await ortam.vt.tx((db) => db.tek(
      `INSERT INTO formlar_sablon_surumu (sablon_id, rev_no, rev_tarihi, degisiklik_ozeti, kod, ad, yon, icerik, yayinlayan_id)
       SELECT sablon_id, '99', rev_tarihi, ' ', kod, ad, yon, icerik, yayinlayan_id FROM formlar_sablon_surumu WHERE sablon_id = $1 LIMIT 1`, [id],
    )).then(() => 'eklendi', (h: unknown) => String((h as { constraint?: string }).constraint));
    assert.equal(bosOzet, 'formlar_sablon_surumu_ozet_dolu');
    assert.equal(yayin.statusCode, 200, yayin.body);
    const k2 = await istek(tasarimci, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi, icerik: { ...icerik, gizlilik: null }, surum: (yayin.json() as { surum: number }).surum });
    assert.equal(k2.statusCode, 200, k2.body);
    const acilan = (await istek(okuyucu, 'GET', `/formlar/sablonlar/${id}`)).json() as { icerik: { gizlilik: string | null } };
    assert.equal(acilan.icerik.gizlilik, 'hizmete-ozel');
    // 4102-3: eski revizyon kendi içeriğiyle açılır; başka şablonun revizyonu bu yoldan açılmaz, okuyucu açamaz.
    const revId = (yayin.json() as { revizyonlar: { id: number }[] }).revizyonlar[0]?.id ?? 0;
    const eski = await istek(tasarimci, 'GET', `/formlar/tasarim/${id}/revizyonlar/${String(revId)}`);
    assert.equal(eski.statusCode, 200, eski.body);
    const eskiKagit = eski.json() as { revNo: string; icerik: { gizlilik: string | null; ogeler: unknown[] } };
    assert.equal(eskiKagit.revNo, '01');
    assert.equal(eskiKagit.icerik.gizlilik, 'hizmete-ozel');
    assert.equal(eskiKagit.icerik.ogeler.length, 4);
    assert.equal((await istek(tasarimci, 'GET', `/formlar/tasarim/${String(id + 1000)}/revizyonlar/${String(revId)}`)).statusCode, 404);
    assert.equal((await istek(okuyucu, 'GET', `/formlar/tasarim/${id}/revizyonlar/${String(revId)}`)).statusCode, 403);
    // Bölüm başlığı ve imza kutusu cevap almadığı için onaya gitmeyi durdurmaz.
    const ac = await istek(okuyucu, 'POST', `/formlar/sablonlar/${id}/kayit-ac`, {});
    assert.equal(ac.statusCode, 200, ac.body);
    const kayit = ac.json() as { id: number; surum: number; sablon: { icerik: { gizlilik: string | null } } };
    assert.equal(kayit.sablon.icerik.gizlilik, 'hizmete-ozel');
    const gonder = await istek(okuyucu, 'POST', `/formlar/kayitlar/${String(kayit.id)}/onaya-gonder`, { cevaplar: {}, surum: kayit.surum });
    assert.equal(gonder.statusCode, 200, gonder.body);
  });

  test('yeni şablon temel aileden ya da başka şablonun son yayınlanmış revizyonundan başlar; kaynak şablonda görünür (4102-4)', async () => {
    const temel = await istek(tasarimci, 'GET', '/formlar/tasarim/temel-sablonlar');
    assert.equal(temel.statusCode, 200, temel.body);
    const aileler = (temel.json() as { sablonlar: { anahtar: string }[] }).sablonlar.map((s) => s.anahtar);
    assert.equal(aileler.length, 8);
    assert.equal((await istek(okuyucu, 'GET', '/formlar/tasarim/temel-sablonlar')).statusCode, 403);

    const cizelge = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...BILGI, kod: 'ORN-FR-101', ad: 'ORN-Sıcaklık takibi' }, kaynak: { tur: 'temel', anahtar: 'takip-cizelgesi' } });
    assert.equal(cizelge.statusCode, 200, cizelge.body);
    const c = cizelge.json() as { bilgi: { yon: string }; durum: string; icerik: { ogeler: { tur: string }[] }; kaynak: unknown };
    assert.equal(c.durum, 'taslak');
    assert.equal(c.bilgi.yon, 'yatay');
    assert.deepEqual(c.icerik.ogeler.map((o) => o.tur), ['alan', 'bagli-alan', 'tablo']);
    assert.deepEqual(c.kaynak, { tur: 'temel', anahtar: 'takip-cizelgesi', ad: 'Takip çizelgesi' });
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...BILGI, kod: 'ORN-FR-102' }, kaynak: { tur: 'temel', anahtar: 'yok' } })).statusCode, 400);

    // Yayınlanmamış şablondan türetilmez; yayınlanınca son revizyon kopyalanır, sonraki taslak değişikliği alınmaz.
    const kaynakId = (cizelge.json() as { id: number }).id;
    const erken = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...BILGI, kod: 'ORN-FR-103' }, kaynak: { tur: 'sablon', sablonId: kaynakId } });
    assert.equal(erken.statusCode, 400, erken.body);
    const y = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(kaynakId)}/yayinla`, { revNo: '00', revTarihi: '2026-12-01', ozet: 'ORN-İlk yayın', surum: (cizelge.json() as { surum: number }).surum });
    assert.equal(y.statusCode, 200, y.body);
    const ys = y.json() as { surum: number; bilgi: Record<string, unknown> };
    const k2 = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(kaynakId)}/kaydet`, { bilgi: ys.bilgi, icerik: { ogeler: [{ anahtar: 'yeni', baslik: 'Yeni', tur: 'alan', tip: 'metin' }] }, surum: ys.surum });
    assert.equal(k2.statusCode, 200, k2.body);
    const turev = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...BILGI, kod: 'ORN-FR-104', ad: 'ORN-Nem takibi', yon: 'dikey' }, kaynak: { tur: 'sablon', sablonId: kaynakId } });
    assert.equal(turev.statusCode, 200, turev.body);
    const tv = turev.json() as { bilgi: { yon: string; kod: string }; icerik: { ogeler: { anahtar: string }[] }; kaynak: unknown; revizyonlar: unknown[] };
    assert.equal(tv.bilgi.kod, 'ORN-FR-104');
    assert.equal(tv.bilgi.yon, 'yatay');
    assert.deepEqual(tv.icerik.ogeler.map((o) => o.anahtar), ['donem', 'sorumlu', 'cizelge']);
    assert.deepEqual(tv.kaynak, { tur: 'sablon', sablonId: kaynakId, kod: 'ORN-FR-101', ad: 'ORN-Sıcaklık takibi', revNo: '00' });
    assert.deepEqual(tv.revizyonlar, []);
    // Kaynak yeniden yayınlanınca türetme SON yayını (01) alır, ilkini (00) değil.
    const y2 = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(kaynakId)}/yayinla`, { revNo: '01', revTarihi: '2026-12-02', ozet: 'ORN-İkinci yayın', surum: (k2.json() as { surum: number }).surum });
    assert.equal(y2.statusCode, 200, y2.body);
    const turev2 = (await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...BILGI, kod: 'ORN-FR-105' }, kaynak: { tur: 'sablon', sablonId: kaynakId } })).json() as typeof tv;
    assert.deepEqual(turev2.icerik.ogeler.map((o) => o.anahtar), ['yeni']);
    assert.deepEqual(turev2.kaynak, { tur: 'sablon', sablonId: kaynakId, kod: 'ORN-FR-101', ad: 'ORN-Sıcaklık takibi', revNo: '01' });

    // Bir şablonun iki kaynağı olamaz (veritabanı kısıtı).
    const iki = await ortam.vt.tx((db) => db.tek(
      `UPDATE formlar_sablon SET temel = 'tutanak' WHERE turedigi_surum_id IS NOT NULL`,
    )).then(() => 'gecti', (h: unknown) => String((h as { constraint?: string }).constraint));
    assert.equal(iki, 'formlar_sablon_tek_kaynak');
  });
});
