import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DosyalarCevabi, Klasor, KlasorlerCevabi, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { formBolumuAdiniEsitle, formBolumuKlasoru, formBolumuneDosyaEkle, kisininSecebildigiKlasorler } from './disari.ts';
import { FORM_SABLONLARI_DUZEYLERI, KAYIT_ILETILERI } from './kurallar.ts';

// 4102-5 b (ADR 0030 eki): "Form şablonları" sistem klasörü. Sentetik veri: ORN- adlar uydurmadır. Formlar'ın ucu yerine işlevler
// doğrudan çağrılır (yetki o uçtadır). KURAL-TEST.md FS numaraları.
const PAROLA = 'dogru-parola-1';
interface Oturum { cerez: string; id: number }
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(600)]);

describe('form şablonları klasörü (4102-5; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let kalite: Oturum;
  let depo: Oturum;
  let operator: Oturum;
  let vardiya: Oturum;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisYap(rolKodu: string): Promise<Oturum> {
    const kullaniciAdi = `form-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const r = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yonetici.id, yeni, r?.id ?? 0);
      await rolAl(db, yonetici.id, yeni, yon?.id ?? 0);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (o: Oturum, yol: string, govde: unknown = {}, yontem: 'POST' | 'PUT' = 'POST'): Promise<LightMyRequestResponse> =>
    app.inject({ method: yontem, url: `/api${yol}`, payload: govde as object, headers: { cookie: o.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const oku = (o: Oturum, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: o.cerez } });
  const klasorler = async (o: Oturum): Promise<Klasor[]> => (await oku(o, '/ortak-dosyalar/klasorler')).json<KlasorlerCevabi>().klasorler;
  async function icerikGonder(o: Oturum): Promise<string> {
    const icerik = pdf();
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const c = await app.inject({
      method: 'POST', url: `/api/dosyalar/${ozet}/parca`, payload: { sira: 0, toplam: 1, veri: icerik.toString('base64') }, headers: { cookie: o.cerez },
    });
    assert.equal(c.statusCode, 200, c.body);
    return ozet;
  }
  const kisi = async (o: Oturum): Promise<Kullanici> => {
    const k = await vt().tx((db) => kullaniciYukle(db, o.id));
    assert.ok(k);
    return k;
  };
  // Formlar'ın ucu yayında bunu çağırır: kök ve bölüm klasörü yoksa açılır, PDF bölüm klasörüne eklenir.
  const ekle = async (o: Oturum, bolum: { bolumId: number; ad: string }, ad: string) => {
    const ozet = await icerikGonder(o);
    const k = await kisi(o);
    return vt().tx((db) => formBolumuneDosyaEkle(db, k, bolum, { ad, ozet }, () => undefined));
  };
  const kaynakli = (tur: string, id: number | null) =>
    vt().tek<{ id: number; ad: string; ust_id: number | null; ozel_yetki: boolean }>(
      'SELECT id, ad, ust_id, ozel_yetki FROM ortak_dosyalar_klasor WHERE kaynak_tur = $1 AND COALESCE(kaynak_id, 0) = COALESCE($2::int, 0)', [tur, id],
    );

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_form');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const ilkId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'form-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'form-yonetici', parola: PAROLA } });
    yonetici = { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id: ilkId };
    kalite = await girisYap('kalite');
    depo = await girisYap('depo');
    operator = await girisYap('operator');
    vardiya = await girisYap('vardiya_sorumlusu');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('FS-1 göç: kök kaynağı kimliksiz, bölüm kaynağı kimlikli olmalı', async () => {
    const ekle = (tur: string, kaynakId: number | null) => vt().sorgu(
      `INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_id)
       VALUES (NULL, 'ORN x', 'orn x', true, $1, $2, $3)`, [yonetici.id, tur, kaynakId],
    );
    await assert.rejects(ekle('form-sablonlari', 5), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekle('form-bolumu', null), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekle('form-baska', 5), /ortak_dosyalar_klasor_kaynak_(tur_degeri|butun)/);
  });

  test('FS-2 üst düzeyde aynı adlı kişi klasörü varken kök açılmaz, birleştirilmez; ad değişince açılır', async () => {
    const elle = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: null, ad: 'FORM ŞABLONLARI' });
    assert.equal(elle.statusCode, 200, elle.body);
    await assert.rejects(vt().tx((db) => formBolumuKlasoru(db, yonetici.id, { bolumId: 41, ad: 'ORN Kalite' })), { message: KAYIT_ILETILERI.formKokAdiDolu });
    assert.equal(await kaynakli('form-sablonlari', null), null);
    await vt().sorgu("UPDATE ortak_dosyalar_klasor SET ad = 'Eski formlar', ad_anahtari = 'eski formlar' WHERE id = $1", [elle.json<Klasor>().id]);
  });

  test('FS-3 ilk yayında kök ve bölüm açılır; kök satırı yalnız kalite yönetir; ikinci yayın aynı adla yeni sürüm', async () => {
    const ilk = await ekle(kalite, { bolumId: 41, ad: 'ORN Kalite / Muayene' }, 'ORN-KF-001 Giriş muayene r1.pdf');
    const kok = await kaynakli('form-sablonlari', null);
    const bolum = await kaynakli('form-bolumu', 41);
    assert.ok(kok && bolum);
    assert.equal(kok.ad, 'Form şablonları');
    assert.equal(kok.ust_id, null);
    assert.equal(kok.ozel_yetki, true);
    assert.equal(bolum.ust_id, kok.id);
    assert.equal(bolum.ozel_yetki, false);
    assert.equal(bolum.ad, 'ORN Kalite - Muayene');
    assert.equal(ilk.klasorId, bolum.id);
    assert.equal(ilk.surumSirasi, 1);
    const y = (await oku(yonetici, `/ortak-dosyalar/klasorler/${kok.id}/yetki`)).json<YetkiCevabi>();
    const kodlar = new Map((await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.id, r.kod]));
    assert.deepEqual(Object.fromEntries(y.satirlar.map((s) => [kodlar.get(s.rolId), s.duzey])), FORM_SABLONLARI_DUZEYLERI);
    const ikinci = await ekle(yonetici, { bolumId: 41, ad: 'ORN Kalite / Muayene' }, 'orn-kf-001 giriş muayene R1.pdf');
    assert.deepEqual([ikinci.dosyaId, ikinci.surumSirasi], [ilk.dosyaId, 2]);
    assert.equal(await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM ortak_dosyalar_klasor WHERE kaynak_tur IN ('form-sablonlari', 'form-bolumu')")
      .then((r) => r?.n), 2);
  });

  test('FS-4 kitle (karar b): satırı olmayan rol görür ama ekleyemez; kalite ekler ve yönetir; yönetici yönetir', async () => {
    const bolum = await kaynakli('form-bolumu', 41);
    const yol = `/ortak-dosyalar/klasorler/${bolum?.id ?? 0}/dosyalar`;
    for (const [o, beklenen] of [[vardiya, 'gorur'], [depo, 'gorur'], [kalite, 'yonetir'], [yonetici, 'yonetir']] as const) {
      const c = await oku(o, yol);
      assert.equal(c.statusCode, 200, c.body);
      const d = c.json<DosyalarCevabi>();
      assert.equal(d.klasor.duzey, beklenen);
      assert.equal(d.dosyalar.length, 1);
    }
    assert.ok((await klasorler(vardiya)).some((k) => k.kaynak?.tur === 'form-sablonlari'));
    // 5357: sayfa işlemi olmayan rol klasörü de görmez.
    assert.equal((await oku(operator, yol)).statusCode, 403);
    const ozet = await icerikGonder(vardiya);
    assert.equal((await gonder(vardiya, `/ortak-dosyalar/klasorler/${bolum?.id ?? 0}/yukle`, { ad: 'ORN-elle.pdf', ozet })).statusCode, 403);
    const kOzet = await icerikGonder(kalite);
    assert.equal((await gonder(kalite, `/ortak-dosyalar/klasorler/${bolum?.id ?? 0}/yukle`, { ad: 'ORN-kalite-ek.pdf', ozet: kOzet })).statusCode, 200);
  });

  test('FS-5 görme tabanı kuraldandır: kalite satırı silinse de kalite görür (yönetemez); satırla yükseltilen rol yükselir', async () => {
    const kok = await kaynakli('form-sablonlari', null);
    const bolum = await kaynakli('form-bolumu', 41);
    const yol = `/ortak-dosyalar/klasorler/${bolum?.id ?? 0}/dosyalar`;
    const depoRol = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'depo'");
    await vt().sorgu('DELETE FROM ortak_dosyalar_yetki WHERE klasor_id = $1', [kok?.id ?? 0]);
    await vt().sorgu("INSERT INTO ortak_dosyalar_yetki (klasor_id, rol_id, duzey) VALUES ($1, $2, 'ekler')", [kok?.id ?? 0, depoRol?.id ?? 0]);
    assert.equal((await oku(kalite, yol)).json<DosyalarCevabi>().klasor.duzey, 'gorur');
    assert.equal((await oku(depo, yol)).json<DosyalarCevabi>().klasor.duzey, 'ekler');
    assert.equal((await oku(vardiya, yol)).json<DosyalarCevabi>().klasor.duzey, 'gorur');
  });

  test('FS-6 sistem yüklemesi düzeye takılmaz ama içerik çağıranın olmalı: başkasının gönderdiği özet reddedilir, hiçbir şey kalmaz', async () => {
    const ozet = await icerikGonder(depo);
    const k = await kisi(operator);
    await assert.rejects(vt().tx((db) => formBolumuneDosyaEkle(db, k, { bolumId: 42, ad: 'ORN Üretim' }, { ad: 'ORN-UF-002.pdf', ozet }, () => undefined)));
    assert.equal(await kaynakli('form-bolumu', 42), null);
    // Ekleme düzeyi olmayan operatör kendi içeriğiyle sistem yoluyla ekler (yetki çağıran ucundadır).
    const s = await ekle(operator, { bolumId: 42, ad: 'ORN Üretim' }, 'ORN-UF-002.pdf');
    assert.equal(s.surumSirasi, 1);
  });

  test('FS-7 bölüm adı değişince klasör izler; çakışmada bölümün kaydı durmaz, sonuç bildirilir; klasörsüz bölüm bildirilir', async () => {
    assert.deepEqual(await vt().tx((db) => formBolumuAdiniEsitle(db, { bolumId: 41, ad: 'ORN Kalite Kontrol' })),
      { tamam: true, klasorId: (await kaynakli('form-bolumu', 41))?.id });
    assert.equal((await kaynakli('form-bolumu', 41))?.ad, 'ORN Kalite Kontrol');
    const s = await vt().tx(async (db) => {
      const sonuc = await formBolumuAdiniEsitle(db, { bolumId: 41, ad: 'ORN Üretim' });
      await db.sorgu("INSERT INTO ortak_dosyalar_sablon (hedef, sira, ad, ad_anahtari) VALUES ('proje', 98, 'FS7 iz', 'fs7 iz')");
      return sonuc;
    });
    assert.deepEqual(s, { tamam: false, neden: KAYIT_ILETILERI.adCakisti });
    assert.ok(await vt().tek('SELECT 1 FROM ortak_dosyalar_sablon WHERE sira = 98'));
    assert.equal((await kaynakli('form-bolumu', 41))?.ad, 'ORN Kalite Kontrol');
    assert.deepEqual(await vt().tx((db) => formBolumuAdiniEsitle(db, { bolumId: 999, ad: 'ORN Yok' })), { tamam: false, neden: KAYIT_ILETILERI.formKlasoruYok });
  });

  test('FS-9 seçicide form ağacı dar değildir: satırı olmayan rol de gördüğü için "talebi gören herkes görür" uyarısı çıkmaz', async () => {
    const kok = await kaynakli('form-sablonlari', null);
    const bolum = await kaynakli('form-bolumu', 41);
    const k = await kisi(vardiya);
    const liste = await vt().tx((db) => kisininSecebildigiKlasorler(db, k));
    assert.ok(liste);
    const dar = new Map(liste.map((x) => [x.id, x.dar]));
    assert.equal(dar.get(kok?.id ?? 0), false);
    assert.equal(dar.get(bolum?.id ?? 0), false);
  });
});
