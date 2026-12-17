import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AyarlarCevabi, DosyalarCevabi, Klasor, KlasorlerCevabi, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { FIYAT_GOREN_ISLEMLER } from '../satin-alma/disari.ts';
import { satinAlmaTalebiArsivle, satinAlmaTalebineDosyaEkle } from './disari.ts';
import { baskaKokAdiDolu } from './sorgular.ts';
import { KAYIT_ILETILERI, SATIN_ALMA_DUZEYLERI, adAnahtari, SATIN_ALMA_FIYAT_ISLEMLERI, sistemDosyaAdi } from './kurallar.ts';

// 4517 a (ADR 0030 eki): satın alma belgeleri "Satın alma" sistem klasöründe. Sentetik veri: ORN- adlar uydurmadır. Satın almanın ucu
// yerine işlev doğrudan çağrılır (yetki o uçtadır).
const PAROLA = 'dogru-parola-1';
interface Oturum { cerez: string; id: number }
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(600)]);
const T1 = { id: randomUUID(), no: 'ST-2026-901' };
const T2 = { id: randomUUID(), no: 'ST-2026-902' };

describe('satın alma klasörü (4517; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let satinAlma: Oturum;
  let mudur: Oturum;
  let depo: Oturum;
  let planlama: Oturum;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))?.id ?? 0;
  async function girisYap(rolKodu: string): Promise<Oturum> {
    const kullaniciAdi = `sak-${(sayac += 1)}`;
    const r = await rolId(rolKodu);
    const yon = await rolId('yonetici');
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, yeni, r);
      await rolAl(db, yonetici.id, yeni, yon);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (o: Oturum, yol: string, govde: unknown = {}): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: o.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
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
  const ekle = async (o: Oturum, t: { id: string; no: string }, ad: string, ozet?: string) => {
    const oz = ozet ?? await icerikGonder(o);
    const k = await kisi(o);
    return { ozet: oz, sonuc: await vt().tx((db) => satinAlmaTalebineDosyaEkle(db, k, t, { ad, ozet: oz }, () => undefined)) };
  };
  const talepKlasoru = (anahtar: string) => vt().tek<{ id: number; ad: string; ust_id: number; ozel_yetki: boolean; arsiv: boolean }>(
    "SELECT id, ad, ust_id, ozel_yetki, arsiv FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'satin-alma-talebi' AND kaynak_anahtar = $1", [anahtar],
  );
  const kok = () => vt().tek<{ id: number; ad: string; ozel_yetki: boolean }>(
    "SELECT id, ad, ozel_yetki FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'satin-alma-kok'",
  );
  const surumSayisi = async (klasorId: number): Promise<number> => (await vt().tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM ortak_dosyalar_surum s JOIN ortak_dosyalar_dosya d ON d.id = s.dosya_id WHERE d.klasor_id = $1', [klasorId],
  ))?.n ?? 0;

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_satin_alma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const ilkId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sak-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sak-yonetici', parola: PAROLA } });
    yonetici = { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id: ilkId };
    satinAlma = await girisYap('satin_alma');
    mudur = await girisYap('mudur');
    depo = await girisYap('depo');
    planlama = await girisYap('planlama_proje');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('SA-1 göç: talep kaynağı yalnız anahtarla, kök kimliksiz; iki talep klasörü tekil dizine takılmaz, aynı talep takılır', async () => {
    const ekleSatir = (tur: string, kaynakId: number | null, anahtar: string | null, ad: string) => vt().sorgu(
      `INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_id, kaynak_anahtar)
       VALUES (NULL, $4, lower($4), true, $1, $2, $3, $5)`, [yonetici.id, tur, kaynakId, ad, anahtar],
    );
    await assert.rejects(ekleSatir('satin-alma-talebi', 5, null, 'ORN g1'), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekleSatir('satin-alma-talebi', null, null, 'ORN g2'), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekleSatir('satin-alma-kok', null, randomUUID(), 'ORN g3'), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekleSatir('siparis', 3, randomUUID(), 'ORN g4'), /ortak_dosyalar_klasor_kaynak_butun/);
    const a = randomUUID();
    await vt().tx(async (db) => {
      await db.sorgu(`INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_anahtar)
        VALUES (NULL, 'ORN g5', 'orn g5', true, $1, 'satin-alma-talebi', $2), (NULL, 'ORN g6', 'orn g6', true, $1, 'satin-alma-talebi', $3)`,
      [yonetici.id, a, randomUUID()]);
      await assert.rejects(db.sorgu(`INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_anahtar)
        VALUES (NULL, 'ORN g7', 'orn g7', true, $1, 'satin-alma-talebi', $2)`, [yonetici.id, a]), /ortak_dosyalar_klasor_kaynak_tekil/);
      throw new Error('geri al');
    }).catch((h: unknown) => { if (!(h instanceof Error) || h.message !== 'geri al') throw h; });
    const acilamayan = (tur: string, id: number | null, anahtar: string | null) => vt().sorgu(
      `INSERT INTO ortak_dosyalar_acilamayan (kaynak_tur, kaynak_id, kaynak_anahtar, neden, zincir, kisi_id) VALUES ($1, $2, $3, 'x', '{}', $4)`,
      [tur, id, anahtar, yonetici.id],
    );
    await assert.rejects(acilamayan('satin-alma-talebi', 1, null), /ortak_dosyalar_acilamayan_kaynak_butun/);
    await assert.rejects(acilamayan('siparis', null, randomUUID()), /ortak_dosyalar_acilamayan_kaynak_butun/);
  });

  test('SA-0 kökte kişinin açtığı "Satın alma" klasörü varken kök açılmaz, birleştirilmez: yazma reddedilir, çağıranın işi sürer, açılamayan satırı', async () => {
    const elle = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: null, ad: 'SATIN ALMA' });
    assert.equal(elle.statusCode, 200, elle.body);
    const T0 = { id: randomUUID(), no: 'ST-2026-900' };
    const { sonuc } = await ekle(satinAlma, T0, 'Proforma - ORN Tedarikçi Z.pdf');
    assert.deepEqual(sonuc, { tamam: false, neden: KAYIT_ILETILERI.satinAlmaKokAdiDolu });
    assert.equal(await kok(), null);
    assert.ok(await vt().tek("SELECT 1 FROM ortak_dosyalar_acilamayan WHERE kaynak_tur = 'satin-alma-talebi' AND kaynak_anahtar = $1", [T0.id]));
    await vt().sorgu("UPDATE ortak_dosyalar_klasor SET ad = 'Eski satın alma', ad_anahtari = 'eski satın alma' WHERE id = $1", [elle.json<Klasor>().id]);
    await vt().sorgu("DELETE FROM ortak_dosyalar_acilamayan WHERE kaynak_anahtar = $1", [T0.id]);
  });

  test('SA-2b aynı talebe aynı anda iki belge: tek talep klasörü, iki dosya', async () => {
    const T4 = { id: randomUUID(), no: 'ST-2026-904' };
    const [o1, o2] = [await icerikGonder(satinAlma), await icerikGonder(satinAlma)];
    const k = await kisi(satinAlma);
    const sonuclar = await Promise.all([
      vt().tx((db) => satinAlmaTalebineDosyaEkle(db, k, T4, { ad: 'Proforma - ORN P1.pdf', ozet: o1 }, () => undefined)),
      vt().tx((db) => satinAlmaTalebineDosyaEkle(db, k, T4, { ad: 'Proforma - ORN P2.pdf', ozet: o2 }, () => undefined)),
    ]);
    assert.ok(sonuclar.every((x) => x.tamam), JSON.stringify(sonuclar));
    const t = await talepKlasoru(T4.id);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM ortak_dosyalar_klasor WHERE kaynak_anahtar = $1", [T4.id]))?.n, 1);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM ortak_dosyalar_dosya WHERE klasor_id = $1', [t?.id ?? 0]))?.n, 2);
  });

  // SA-2b yarışı (CI'da bir kez): kökü ilk okumada görmeyen ikinci istek, öteki işlem kökü yazınca ad denetiminde kökün kendisine takılıp
  // "ad dolu" ile reddediliyordu. Ad denetimi sistem kökünü saymaz; yarış tekil dizine düşer ve yeniden okunur.
  test('SA-2c ad denetimi sistem kökünün kendisini saymaz, kişi klasörünü sayar', async () => {
    const anahtar = adAnahtari('Satın alma');
    assert.ok(await kok());
    assert.equal(await vt().tx((db) => baskaKokAdiDolu(db, anahtar, 'satin-alma-kok')), null);
    assert.ok(await vt().tx((db) => baskaKokAdiDolu(db, anahtar, 'baska-tur')));
  });

  test('SA-2 ilk belgede kök ve talep klasörü açılır; kök satırı yalnız satın alma rollerine; ikinci belge aynı klasöre', async () => {
    const { sonuc } = await ekle(satinAlma, T1, 'Teklif Talep Formu - ORN Tedarikçi A.pdf');
    const k = await kok();
    const t = await talepKlasoru(T1.id);
    assert.ok(k && t && sonuc.tamam);
    assert.equal(k.ad, 'Satın alma');
    assert.equal(k.ozel_yetki, true);
    assert.deepEqual([t.ad, t.ust_id, t.ozel_yetki], ['ST-2026-901', k.id, false]);
    assert.equal(sonuc.klasorId, t.id);
    const y = (await oku(yonetici, `/ortak-dosyalar/klasorler/${k.id}/yetki`)).json<YetkiCevabi>();
    const kodlar = new Map((await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.id, r.kod]));
    assert.deepEqual(Object.fromEntries(y.satirlar.map((s) => [kodlar.get(s.rolId), s.duzey])), SATIN_ALMA_DUZEYLERI);
    await ekle(satinAlma, T1, 'Proforma - ORN Tedarikçi A - fiyat.pdf');
    await ekle(satinAlma, T2, 'Sipariş Emri - S-ORN-1 - ORN Tedarikçi B.pdf');
    assert.equal((await vt().tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'satin-alma-kok' OR kaynak_anahtar = ANY($1::uuid[])", [[T1.id, T2.id]]))?.n, 3);
  });

  test('SA-3 aynı ad ve aynı içerik yeni sürüm açmaz; içerik değişince aynı dosyanın yeni sürümü', async () => {
    const t = await talepKlasoru(T1.id);
    const once = await surumSayisi(t?.id ?? 0);
    const { ozet } = await ekle(satinAlma, T1, 'Sipariş Emri - S-ORN-2 - ORN Tedarikçi A.pdf');
    await ekle(satinAlma, T1, 'Sipariş Emri - S-ORN-2 - ORN Tedarikçi A.pdf', ozet);
    assert.equal(await surumSayisi(t?.id ?? 0), once + 1);
    await ekle(satinAlma, T1, 'Sipariş Emri - S-ORN-2 - ORN Tedarikçi A.pdf');
    assert.equal(await surumSayisi(t?.id ?? 0), once + 2);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM ortak_dosyalar_dosya WHERE klasor_id = $1', [t?.id ?? 0]))?.n, 3);
  });

  test('SA-4 kitle: satın alma yönetir, fiyat gören müdür görür; depo ve planlama görmez, doğrudan adres 404', async () => {
    const t = await talepKlasoru(T1.id);
    const yol = `/ortak-dosyalar/klasorler/${t?.id ?? 0}/dosyalar`;
    for (const [o, beklenen] of [[satinAlma, 'yonetir'], [mudur, 'gorur'], [yonetici, 'yonetir']] as const) {
      const c = await oku(o, yol);
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json<DosyalarCevabi>().klasor.duzey, beklenen);
    }
    for (const o of [depo, planlama]) {
      assert.equal((await oku(o, yol)).statusCode, 404);
      assert.ok(!(await klasorler(o)).some((k) => k.kaynak?.tur === 'satin-alma-kok' || k.kaynak?.tur === 'satin-alma-talebi'));
    }
  });

  test('SA-5 satıra depo eklense de fiyat hakkı yoksa görmez; hakkı sonradan alınan kişi artık görmez', async () => {
    const k = await kok();
    await vt().sorgu("INSERT INTO ortak_dosyalar_yetki (klasor_id, rol_id, duzey) VALUES ($1, $2, 'ekler')", [k?.id ?? 0, await rolId('depo')]);
    const t = await talepKlasoru(T1.id);
    const yol = `/ortak-dosyalar/klasorler/${t?.id ?? 0}/dosyalar`;
    assert.equal((await oku(depo, yol)).statusCode, 404);
    const sonra = await girisYap('satin_alma');
    assert.equal((await oku(sonra, yol)).statusCode, 200);
    const sa = await rolId('satin_alma');
    const dp = await rolId('depo');
    await vt().tx(async (db) => { await rolAta(db, yonetici.id, sonra.id, dp); await rolAl(db, yonetici.id, sonra.id, sa); });
    const o = sonra;
    assert.equal((await oku(o, yol)).statusCode, 404);
  });

  test('SA-6 yazma kural reddinde satın alma kaydı sürer: ara noktaya dönülür, açılamayan satırı yazılır; yeniden dene tamamlar', async () => {
    const elle = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: (await kok())?.id ?? 0, ad: 'ST-2026-903' });
    assert.equal(elle.statusCode, 200, elle.body);
    const T3 = { id: randomUUID(), no: 'ST-2026-903' };
    const ozet = await icerikGonder(satinAlma);
    const k = await kisi(satinAlma);
    const sonuc = await vt().tx(async (db) => {
      const s = await satinAlmaTalebineDosyaEkle(db, k, T3, { ad: 'Proforma - ORN Tedarikçi C.pdf', ozet }, () => undefined);
      await db.sorgu("INSERT INTO ortak_dosyalar_sablon (hedef, sira, ad, ad_anahtari) VALUES ('proje', 97, 'SA6 iz', 'sa6 iz')");
      return s;
    });
    assert.equal(sonuc.tamam, false);
    assert.ok(await vt().tek('SELECT 1 FROM ortak_dosyalar_sablon WHERE sira = 97'), 'çağıranın yazısı kalmalı');
    assert.equal(await talepKlasoru(T3.id), null);
    const a = (await oku(yonetici, '/ortak-dosyalar/ayarlar')).json<AyarlarCevabi>();
    const satir = a.acilamayan.find((x) => x.tur === 'satin-alma-talebi' && x.id === T3.id);
    assert.equal(satir?.etiket, 'Satın alma ST-2026-903');
    await vt().sorgu("UPDATE ortak_dosyalar_klasor SET ad = 'Eski 903', ad_anahtari = 'eski 903' WHERE id = $1", [elle.json<Klasor>().id]);
    const dene = await gonder(yonetici, `/ortak-dosyalar/ayarlar/acilamayan/satin-alma-talebi/${T3.id}/yeniden-dene`);
    assert.equal(dene.statusCode, 200, dene.body);
    assert.ok(!dene.json<AyarlarCevabi>().acilamayan.some((x) => x.id === T3.id));
    const t = await talepKlasoru(T3.id);
    assert.equal(await surumSayisi(t?.id ?? 0), 1);
    assert.equal((await gonder(depo, `/ortak-dosyalar/ayarlar/acilamayan/satin-alma-talebi/${T3.id}/yeniden-dene`)).statusCode, 403);
  });

  test('SA-7 talep iptali klasörü arşive kaldırır, geri açılınca döner; klasörsüz talep için bir şey yapmaz', async () => {
    const t = await talepKlasoru(T2.id);
    await vt().tx((db) => satinAlmaTalebiArsivle(db, yonetici.id, T2.id, true));
    assert.equal((await talepKlasoru(T2.id))?.arsiv, true);
    assert.equal((await oku(satinAlma, `/ortak-dosyalar/klasorler/${t?.id ?? 0}/dosyalar`)).statusCode, 404);
    await vt().tx((db) => satinAlmaTalebiArsivle(db, yonetici.id, T2.id, false));
    assert.equal((await talepKlasoru(T2.id))?.arsiv, false);
    await vt().tx((db) => satinAlmaTalebiArsivle(db, yonetici.id, randomUUID(), true));
  });

  test('SA-9 kitlenin işlem listesi satın almanın fiyat gören işlemleriyle aynıdır', () => {
    assert.deepEqual([...SATIN_ALMA_FIYAT_ISLEMLERI].sort(), [...FIYAT_GOREN_ISLEMLER].sort());
  });

  test('SA-8 dosya adı: yol ayırıcısı tireye döner; uzun ad uzantı korunarak 120 karaktere kısalır', () => {
    assert.equal(sistemDosyaAdi('Proforma - ORN A/B - teklif.pdf', 'Belge'), 'Proforma - ORN A-B - teklif.pdf');
    const uzun = sistemDosyaAdi(`Proforma - ${'x'.repeat(200)}.pdf`, 'Belge');
    assert.equal([...uzun].length, 120);
    assert.ok(uzun.endsWith('.pdf'));
  });
});
