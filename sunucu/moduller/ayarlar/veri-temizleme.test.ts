import { dilimleriIsle } from '../stok/disari.ts';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { temizlikAdaylariCevabi, temizlikEtkisiCevabi, temizleCevabi, type TemizlikKoku } from '#paylasilan/sozlesme/ayarlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { TEMIZLIK_EKI_SATIR_BAYTI, sifirlamaSureIletisi, temizlikEkiSatirlari, temizlikYedegiUygunMu, yedekAdi, yedekAdiniCoz } from './kurallar.ts';

// Deneme verisi temizleme (3395 a): yalnız bayraklı yönetici, yalnız işaretli ve kilitsiz kök, bağlı kayıtlarıyla; parola ve
// yakın tarihli yedek sunucuda istenir; değişmez defterin kilidi yalnız işlev içinde açılır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('veri temizleme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let planci = '';
  let ist = 0;
  let firma = 0;
  let kartSira = 0;
  let siparisSira = 0;
  let dizin = '';
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  const istek = (cerez: string | null, yontem: 'GET' | 'POST', url: string, payload?: unknown, baslik: Record<string, string> = {}) =>
    app.inject({ method: yontem, url: `/api${url}`, headers: { ...(cerez === null ? {} : { cookie: cerez }), ...baslik }, payload: payload as object | undefined });
  let istekNo = 0;
  const temizleIstegi = (cerez: string | null, govde: unknown) =>
    istek(cerez, 'POST', '/veri-temizleme/temizle', govde, { 'istek-kimligi': `00000000-0000-4000-8000-${String(++istekNo).padStart(12, '0')}` });

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function emir(x: { ust?: number; malzeme?: number } = {}): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, ust_emir_id, bolunme_sira, malzeme_no) VALUES ('ORN-P', 'ORN deneme', 5, $1, $2, $3, $4, $5) RETURNING id",
      [ist, yoneticiId, x.ust ?? null, x.ust === undefined ? null : 1, x.malzeme ?? null]))!.id;
  }
  async function oncelikDegisimi(emirId: number): Promise<void> {
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_oncelik_degisimi (uretim_emri_id, eski_oncelik, yeni_oncelik, kisi_id, zaman) VALUES ($1, 3, 1, $2, now())', [emirId, yoneticiId]);
  }
  // 4293: son durum notu zinciri (ikinci satır ilkini önceki olarak taşır); kendi tablosuna bağlı satırlar da emirle gider.
  async function sonDurumZinciri(emirId: number): Promise<void> {
    const ilk = (await o().sahip.tek<{ id: number }>("INSERT INTO uretim_emri_son_durum (emir_id, metin, kisi_id) VALUES ($1, 'ORN not', $2) RETURNING id", [emirId, yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO uretim_emri_son_durum (emir_id, onceki_id, metin, kisi_id) VALUES ($1, $2, NULL, $3)', [emirId, ilk, yoneticiId]);
    // 5656: emre elle yazılan durum aynı biçimde zincirdir.
    const statu = (await o().sahip.tek<{ id: number }>("INSERT INTO uretim_emirleri_emir_statusu (emir_id, olay, statu, kisi_id) VALUES ($1, 'yaz', 'malzeme', $2) RETURNING id", [emirId, yoneticiId]))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_emir_statusu (emir_id, onceki_id, olay, kisi_id) VALUES ($1, $2, 'kaldir', $3)", [emirId, statu, yoneticiId]);
  }
  async function malzeme(): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'ORN-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orn-dnm-${kartSira}`, kartSira, JSON.stringify({ id: `orn-dnm-${kartSira}`, com: { ad: `ORN malzeme ${kartSira}` } }), yoneticiId]))!.no;
  }
  async function siparis(): Promise<number> {
    siparisSira += 1;
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 10, 'TRY', 20, $3) RETURNING id`, [`ORN-SP-${siparisSira}`, firma, yoneticiId]))!.id;
  }
  const isaretle = async (secim: TemizlikKoku[], isaretli = true) => {
    const c = await istek(yonetici, 'POST', '/veri-temizleme/isaret', { secim, isaretli });
    assert.equal(c.statusCode, 200, c.body);
  };
  const secimMetni = (secim: TemizlikKoku[]) => secim.map((k) => `${k.tur}:${k.kimlik}`).join(',');
  const etki = async (secim: TemizlikKoku[]) => {
    const c = await istek(yonetici, 'GET', `/veri-temizleme/etki?secim=${secimMetni(secim)}`);
    assert.equal(c.statusCode, 200, c.body);
    return temizlikEtkisiCevabi.parse(c.json());
  };
  // Elle yedek HTTP'de pg_dump koşar; testte tamamlanmış yedek dosyası sunucunun veritabanı adıyla yerleştirilir.
  // Sunucu yedeğin yaşını şimdiye göre sınar (en çok bir saat): ad şimdiki andan kurulur; gün ve saat sonuca girmez.
  // saat-serbest: yedeğin yalnız şimdiye göre yaşı sınanır
  async function yedekKoy(zaman: Date = new Date()): Promise<string> {
    const ad = yedekAdi(String(process.env['TMIV2_PG_DATABASE']), 'elle', zaman);
    await writeFile(path.join(dizin, ad), 'yedek');
    return ad;
  }
  const varMi = async (tablo: string, sutun: string, deger: number): Promise<boolean> =>
    (await o().sahip.tek<{ var: boolean }>(`SELECT EXISTS (SELECT FROM ${tablo} WHERE ${sutun} = $1) AS var`, [deger]))!.var;

  before(async () => {
    dizin = await mkdtemp(path.join(tmpdir(), 'tmiv2-temizlik-'));
    process.env['TMIV2_YEDEK_DIZINI'] = dizin;
    process.env['TMIV2_YEDEK_ANAHTARI'] = Buffer.alloc(32, 7).toString('base64');
    ortam = await testVeritabaniKur('ayarlar_temizlik');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await girisCerezi('yonetici');
    // Bayraksız rol: işlem role elle verilse de temizleyemez.
    const rol = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'planlama_muduru'"))!.id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'ayarlar.veri-temizle') ON CONFLICT DO NOTHING", [rol]);
    await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN Planci', kullaniciAdi: 'planci', parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, id, rol);
      for (const r of kisi.roller) if (r.id !== rol) await rolAl(db, yoneticiId, id, r.id);
    });
    planci = await girisCerezi('planci');
    const s = ortam.sahip;
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNM', 'ORN merkez') RETURNING id"))!.id;
    ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORNI', 'ORN istasyon', $1, true) RETURNING id", [im]))!.id;
    firma = (await s.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => {
    await ortam?.kaldir();
    if (dizin !== '') await rm(dizin, { recursive: true, force: true });
    delete process.env['TMIV2_YEDEK_DIZINI'];
    delete process.env['TMIV2_YEDEK_ANAHTARI'];
  });

  test('yetki: oturumsuz 401; bayraksız kişi işlem rolünde olsa da 403; işlem yerleşik hiçbir rolde yok', async () => {
    const e = await emir();
    for (const [yontem, url, govde] of [
      ['GET', '/veri-temizleme/adaylar?tur=uretim_emri', undefined],
      ['POST', '/veri-temizleme/isaret', { secim: [{ tur: 'uretim_emri', kimlik: e }], isaretli: true }],
      ['GET', `/veri-temizleme/etki?secim=uretim_emri:${e}`, undefined],
    ] as const) {
      assert.equal((await istek(null, yontem, url, govde)).statusCode, 401, url);
      const r = await istek(planci, yontem, url, govde);
      assert.equal(r.statusCode, 403, `${url} ${r.body}`);
    }
    const c = await temizleIstegi(planci, { secim: [{ tur: 'uretim_emri', kimlik: e }], ozet: 'a'.repeat(32), yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 403, c.body);
    assert.equal(await varMi('uretim_emri', 'id', e), true);
    const roller = await o().sahip.sorgu<{ kod: string }>(
      "SELECT r.kod FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE ri.islem = 'ayarlar.veri-temizle' AND r.kod <> 'planlama_muduru'");
    assert.deepEqual(roller, []);
  });

  test('adaylar: türe, işarete ve açan kişiye göre süzülür; işaret konup kaldırılır', async () => {
    const [a, b] = [await emir(), await emir()];
    await isaretle([{ tur: 'uretim_emri', kimlik: a }]);
    const oku = async (sorgu: string) => {
      const c = await istek(yonetici, 'GET', `/veri-temizleme/adaylar?tur=uretim_emri${sorgu}`);
      assert.equal(c.statusCode, 200, c.body);
      return temizlikAdaylariCevabi.parse(c.json());
    };
    const hepsi = await oku('');
    assert.ok(hepsi.adaylar.some((x) => x.kimlik === a && x.isaretli));
    assert.ok(hepsi.adaylar.some((x) => x.kimlik === b && !x.isaretli));
    const isaretli = await oku('&isaret=isaretli');
    assert.ok(isaretli.adaylar.every((x) => x.isaretli));
    assert.ok(isaretli.adaylar.some((x) => x.kimlik === a));
    assert.equal((await oku(`&kisi=${yoneticiId + 1000}`)).toplam, 0);
    assert.equal((await oku('&bitis=2000-01-01')).toplam, 0);
    await isaretle([{ tur: 'uretim_emri', kimlik: a }], false);
    assert.equal((await oku('&isaret=isaretli')).adaylar.some((x) => x.kimlik === a), false);
  });

  test('etki: işaretsiz kök ve gerçek kayda bağlı kök kilitlidir; işaretli kökün bağlı defter satırı sayılır', async () => {
    const isaretsiz = await emir();
    const gercekUst = await emir();
    const alt = await emir({ ust: gercekUst, malzeme: await malzeme() });
    const mlz = await malzeme();
    const gercekEmir = await emir({ malzeme: mlz });
    const temiz = await emir();
    await oncelikDegisimi(temiz);
    await isaretle([{ tur: 'uretim_emri', kimlik: alt }, { tur: 'malzeme', kimlik: mlz }, { tur: 'uretim_emri', kimlik: temiz }]);
    const sonuc = await etki([
      { tur: 'uretim_emri', kimlik: isaretsiz }, { tur: 'uretim_emri', kimlik: alt }, { tur: 'malzeme', kimlik: mlz }, { tur: 'uretim_emri', kimlik: temiz },
    ]);
    const kok = (kimlik: number) => sonuc.kokler.find((k) => k.kimlik === kimlik)!;
    assert.deepEqual(kok(isaretsiz).kilitler, ['Deneme işareti yok']);
    assert.ok(kok(alt).kilitler.some((k) => k.startsWith('İşaretsiz üretim emri')), JSON.stringify(kok(alt)));
    assert.ok(kok(mlz).kilitler.some((k) => k.startsWith('İşaretsiz üretim emri')), JSON.stringify(kok(mlz)));
    assert.deepEqual(kok(temiz).kilitler, []);
    assert.equal(kok(temiz).tablolar['uretim_emirleri_oncelik_degisimi'], 1);
    // Birleşik küme yalnız kilitsiz kökü taşır.
    assert.deepEqual(sonuc.tablolar, kok(temiz).tablolar);
    assert.equal(await varMi('uretim_emri', 'id', gercekEmir), true);
  });

  test('temizlik: parola, onay, yedek ve özet sunucuda istenir; başarıda kök ve defter satırı gider, gerçek kayıt ve sayaç kalır', async () => {
    const gercek = await emir();
    await oncelikDegisimi(gercek);
    const deneme = await emir();
    await oncelikDegisimi(deneme);
    await sonDurumZinciri(deneme);
    await sonDurumZinciri(gercek);
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: deneme }];
    const denemeNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [deneme]))!.no;
    await isaretle(secim);
    const { ozet } = await etki(secim);
    const yedek = await yedekKoy();
    const govde = { secim, ozet, yedekAdi: yedek, onay: 'TEMIZLE', parola: PAROLA };

    assert.equal((await temizleIstegi(yonetici, { ...govde, parola: 'yanlis' })).statusCode, 400);
    assert.equal((await temizleIstegi(yonetici, { ...govde, onay: 'temizle' })).statusCode, 400);
    // saat-serbest: yedek şimdiden iki saat eskidir; yalnız yaşı sınanır
    const eskiYedek = await yedekKoy(new Date(Date.now() - 2 * 60 * 60_000));
    assert.equal((await temizleIstegi(yonetici, { ...govde, yedekAdi: eskiYedek })).statusCode, 409);
    assert.equal((await temizleIstegi(yonetici, { ...govde, ozet: 'b'.repeat(32) })).statusCode, 409);
    assert.equal(await varMi('uretim_emri', 'id', deneme), true, 'reddedilen istek silmedi');

    const c = await temizleIstegi(yonetici, govde);
    assert.equal(c.statusCode, 200, c.body);
    const sonuc = temizleCevabi.parse(c.json());
    assert.equal(sonuc.tablolar['uretim_emri'], 1);
    assert.equal(sonuc.tablolar['uretim_emirleri_oncelik_degisimi'], 1);
    assert.equal(await varMi('uretim_emri', 'id', deneme), false);
    assert.equal(await varMi('uretim_emirleri_oncelik_degisimi', 'uretim_emri_id', deneme), false);
    assert.equal(await varMi('uretim_emri', 'id', gercek), true);
    assert.equal(await varMi('uretim_emirleri_oncelik_degisimi', 'uretim_emri_id', gercek), true);
    assert.equal(await varMi('uretim_emri_son_durum', 'emir_id', deneme), false, '4293: notlu deneme emri silinir, notları da gider');
    assert.equal(await varMi('uretim_emri_son_durum', 'emir_id', gercek), true);
    assert.equal(await varMi('uretim_emirleri_emir_statusu', 'emir_id', deneme), false, '5656: elle durum defteri de emirle gider');
    assert.equal(await varMi('uretim_emirleri_emir_statusu', 'emir_id', gercek), true);
    assert.equal(await varMi('ayarlar_deneme_isareti', 'kimlik', deneme), false);

    // Defter kilidi işlevden sonra yine yerinde: gerçek emrin değişim satırı silinemez.
    await assert.rejects(o().sahip.sorgu('DELETE FROM uretim_emirleri_oncelik_degisimi WHERE uretim_emri_id = $1', [gercek]));
    // Numara sayacı geri sarılmaz.
    assert.ok((await emir()) > deneme);

    const kayit = await o().sahip.tek<{ govde: unknown }>(
      "SELECT govde FROM denetim_kaydi WHERE yol = '/veri-temizleme/temizle' AND kisi_id = $1 ORDER BY id DESC LIMIT 1", [yoneticiId]);
    assert.ok(kayit !== null);
    const metin = JSON.stringify(kayit);
    assert.equal(metin.includes(PAROLA), false, 'parola deftere girmez');
    assert.ok(metin.includes(yedek));
    const ek = JSON.stringify((kayit.govde as { _ek?: unknown })._ek ?? null);
    assert.ok(ek.includes(denemeNo), `denetim ekinde silinen numara: ${ek}`);
  });

  test("Logo'ya gönderilmiş malzeme kilitli, kuyrukta bekleyen kilitli değil; işaretli sipariş ve malzeme temizlenir", async () => {
    const [logolu, mlz, sp] = [await malzeme(), await malzeme(), await siparis()];
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = 'ORN-L1', logo_gonderim_zamani = now() WHERE no = $1", [logolu]);
    const secim: TemizlikKoku[] = [{ tur: 'malzeme', kimlik: logolu }, { tur: 'malzeme', kimlik: mlz }, { tur: 'siparis', kimlik: sp }];
    await isaretle(secim);
    const ilk = await etki(secim);
    assert.deepEqual(ilk.kokler.find((k) => k.kimlik === logolu && k.tur === 'malzeme')!.kilitler, ["Logo'ya gönderildi"]);
    const kilitsiz = secim.slice(1);
    const { ozet } = await etki(kilitsiz);
    const c = await temizleIstegi(yonetici, { secim: kilitsiz, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(await varMi('malzeme_katalog_karti', 'no', mlz), false);
    assert.equal(await varMi('siparisler_siparis', 'id', sp), false);
    assert.equal(await varMi('malzeme_katalog_karti', 'no', logolu), true);
  });

  test('kilitli kök seçimdeyse hiçbir şey silinmez', async () => {
    const gercekUst = await emir();
    const alt = await emir({ ust: gercekUst, malzeme: await malzeme() });
    const temiz = await emir();
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: alt }, { tur: 'uretim_emri', kimlik: temiz }];
    await isaretle(secim);
    const { ozet } = await etki(secim);
    const c = await temizleIstegi(yonetici, { secim, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(await varMi('uretim_emri', 'id', temiz), true);
    assert.equal(await varMi('uretim_emri', 'id', alt), true);
  });

  test("tarihle sıfırlama: sayı önce, işaret geri alınır; Logo'ya gitmiş kayıt da silinir, işaretsize bağlı kök ve sonraki kayıt kalır", async () => {
    const eskiye = (tablo: string, sutun: string, anahtar: string, id: number) =>
      o().sahip.sorgu(`UPDATE ${tablo} SET ${sutun} = '2020-01-05T09:00:00Z' WHERE ${anahtar} = $1`, [id]);
    const [eskiEmir, yeniEmir, eskiSp, logolu, eskiUst] = [await emir(), await emir(), await siparis(), await malzeme(), await emir()];
    const yeniAlt = await emir({ ust: eskiUst, malzeme: await malzeme() });
    await eskiye('uretim_emri', 'acilma', 'id', eskiEmir);
    await eskiye('uretim_emri', 'acilma', 'id', eskiUst);
    await oncelikDegisimi(eskiEmir);
    await eskiye('siparisler_siparis', 'olusturma', 'id', eskiSp);
    await eskiye('malzeme_katalog_karti', 'acilma', 'no', logolu);
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = 'ORN-L2', logo_gonderim_zamani = now() WHERE no = $1", [logolu]);
    await o().sahip.sorgu(
      "INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('malzeme', $1, now(), 'gonderildi', 'ORN-K2'), ('proje', $1, now(), 'gonderildi', 'ORN-P2')", [logolu]);
    const tarih = { bitis: '2020-01-10', turler: ['uretim_emri', 'siparis', 'malzeme'] };
    const sorguMetni = `bitis=${tarih.bitis}&turler=${tarih.turler.join(',')}`;
    const tarihEtkisi = async () => {
      const c = await istek(yonetici, 'GET', `/veri-temizleme/etki?${sorguMetni}`);
      assert.equal(c.statusCode, 200, c.body);
      return temizlikEtkisiCevabi.parse(c.json());
    };
    const sayi = async () => {
      const c = await istek(yonetici, 'GET', `/veri-temizleme/tarih-sayisi?${sorguMetni}`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ toplam: number; isaretli: number }>();
    };
    const tarihleIsaret = async (isaretli: boolean) => {
      const c = await istek(yonetici, 'POST', '/veri-temizleme/isaret-tarihle', { ...tarih, isaretli });
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ degisen: number }>().degisen;
    };

    assert.equal((await istek(planci, 'GET', `/veri-temizleme/tarih-sayisi?${sorguMetni}`)).statusCode, 403);
    assert.equal((await istek(planci, 'POST', '/veri-temizleme/isaret-tarihle', tarih)).statusCode, 403);
    assert.deepEqual(await sayi(), { toplam: 4, isaretli: 0 });
    assert.equal(await tarihleIsaret(true), 4);
    assert.deepEqual(await sayi(), { toplam: 4, isaretli: 4 });
    assert.equal(await tarihleIsaret(false), 4, 'yanlış tarihin işareti geri alınır');
    assert.deepEqual(await sayi(), { toplam: 4, isaretli: 0 });
    assert.equal(await tarihleIsaret(true), 4);
    assert.equal((await istek(yonetici, 'GET', `/veri-temizleme/etki?${sorguMetni}&secim=uretim_emri:${eskiEmir}`)).statusCode, 400);

    const ilk = await tarihEtkisi();
    const kok = (tur: string, kimlik: number) => ilk.kokler.find((k) => k.tur === tur && k.kimlik === kimlik)!;
    assert.deepEqual(ilk.kokler.map((k) => `${k.tur}:${k.kimlik}`).sort(),
      [`malzeme:${logolu}`, `siparis:${eskiSp}`, `uretim_emri:${eskiEmir}`, `uretim_emri:${eskiUst}`].sort());
    assert.deepEqual(kok('malzeme', logolu).kilitler, [], "tarihle yolda Logo'ya gitmiş kayıt kilitli değil");
    assert.ok(kok('uretim_emri', eskiUst).kilitler.some((k) => k.startsWith('İşaretsiz')), JSON.stringify(ilk.kokler));
    const secerek = await etki([{ tur: 'malzeme', kimlik: logolu }]);
    assert.deepEqual(secerek.kokler[0]!.kilitler, ["Logo'ya gönderildi"], 'seçerek yolda kilit kalır');
    const govde = { tarih, ozet: ilk.ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA };
    assert.equal((await temizleIstegi(yonetici, govde)).statusCode, 409, 'işaretsize bağlı kök tarihle de temizlenmez');
    assert.equal((await temizleIstegi(yonetici, { ...govde, secim: [{ tur: 'uretim_emri', kimlik: eskiEmir }] })).statusCode, 400);

    await isaretle([{ tur: 'uretim_emri', kimlik: eskiUst }], false);
    const ikinci = await tarihEtkisi();
    assert.equal(ikinci.kokler.length, 3);
    assert.equal(ikinci.tablolar['uretim_emirleri_oncelik_degisimi'], 1);
    const c = await temizleIstegi(yonetici, { ...govde, ozet: ikinci.ozet });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(await varMi('uretim_emri', 'id', eskiEmir), false);
    assert.equal(await varMi('siparisler_siparis', 'id', eskiSp), false);
    assert.equal(await varMi('malzeme_katalog_karti', 'no', logolu), false);
    assert.equal((await o().sahip.tek<{ var: boolean }>("SELECT EXISTS (SELECT FROM logo_giden WHERE belge_turu = 'malzeme' AND belge_no = $1) AS var", [logolu]))!.var, false);
    assert.equal((await o().sahip.tek<{ var: boolean }>("SELECT EXISTS (SELECT FROM logo_giden WHERE belge_turu = 'proje' AND belge_no = $1) AS var", [logolu]))!.var, true,
      'aynı numaralı başka türün kuyruk satırı kalır');
    await o().sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'proje' AND belge_no = $1", [logolu]);
    for (const id of [yeniEmir, eskiUst, yeniAlt]) assert.equal(await varMi('uretim_emri', 'id', id), true);
    assert.equal((await istek(yonetici, 'GET', `/veri-temizleme/etki?bitis=${tarih.bitis}&turler=uretim_emri`)).statusCode, 409, 'işaretli kayıt kalmadı');
    await o().sahip.sorgu('DELETE FROM uretim_emri WHERE id = ANY($1)', [[yeniAlt, eskiUst]]);
  });

  test('tarihle: gün sınırı tesis saatiyle (23:59:59 dahil, 00:00 değil), tür süzgeci ve kök sınırı', async () => {
    const [son, ertesi, tur] = [await emir(), await emir(), await siparis()];
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2018-06-01T20:59:59Z' WHERE id = $1", [son]);
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2018-06-01T21:00:00Z' WHERE id = $1", [ertesi]);
    await o().sahip.sorgu("UPDATE siparisler_siparis SET olusturma = '2018-05-01T09:00:00Z' WHERE id = $1", [tur]);
    const isaretVar = async (t: string, kimlik: number) =>
      (await o().sahip.tek<{ var: boolean }>('SELECT EXISTS (SELECT FROM ayarlar_deneme_isareti WHERE tur = $1 AND kimlik = $2) AS var', [t, kimlik]))!.var;
    const yalnizSiparis = await istek(yonetici, 'POST', '/veri-temizleme/isaret-tarihle', { bitis: '2018-06-01', turler: ['siparis'] });
    assert.equal(yalnizSiparis.statusCode, 200, yalnizSiparis.body);
    assert.equal(await isaretVar('siparis', tur), true);
    assert.equal(await isaretVar('uretim_emri', son), false, 'seçilmeyen tür işaretlenmez');
    const c = await istek(yonetici, 'POST', '/veri-temizleme/isaret-tarihle', { bitis: '2018-06-01', turler: ['uretim_emri'] });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(await isaretVar('uretim_emri', son), true);
    assert.equal(await isaretVar('uretim_emri', ertesi), false);
    await assert.rejects(
      o().sahip.sorgu("SELECT ayarlar_temizlik_tarih_secimi(ARRAY['uretim_emri','siparis'], '2018-06-01', 1)"), /en çok 1/);
    await isaretle([{ tur: 'uretim_emri', kimlik: son }, { tur: 'siparis', kimlik: tur }], false);
  });

  test('saat dilimi: tarihle işaretleme tesis gününe göre (23:30 dahil, ertesi 00:30 değil)', async () => {
    const [dahil, disari] = [await emir(), await emir()];
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2019-03-10T20:30:00Z' WHERE id = $1", [dahil]);
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2019-03-10T21:30:00Z' WHERE id = $1", [disari]);
    const c = await istek(yonetici, 'POST', '/veri-temizleme/isaret-tarihle', { bitis: '2019-03-10', turler: ['uretim_emri'] });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(await varMi('ayarlar_deneme_isareti', 'kimlik', dahil), true);
    assert.equal(await varMi('ayarlar_deneme_isareti', 'kimlik', disari), false);
    await isaretle([{ tur: 'uretim_emri', kimlik: dahil }], false);
  });

  test('saat dilimi: aday süzgeci tesis gününe göre (23:30 dahil, ertesi 00:30 değil)', async () => {
    const [dahil, disari] = [await emir(), await emir()];
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2019-03-12T20:30:00Z' WHERE id = $1", [dahil]);
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2019-03-12T21:30:00Z' WHERE id = $1", [disari]);
    const c = await istek(yonetici, 'GET', '/veri-temizleme/adaylar?tur=uretim_emri&baslangic=2019-03-12&bitis=2019-03-12');
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(temizlikAdaylariCevabi.parse(c.json()).adaylar.map((a) => a.kimlik), [dahil]);
  });

  test('etki sonradan değişirse eski özetle temizlik 409 ve hiçbir şey silinmez', async () => {
    const e = await emir();
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: e }];
    await isaretle(secim);
    const { ozet } = await etki(secim);
    await oncelikDegisimi(e);
    const c = await temizleIstegi(yonetici, { secim, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(await varMi('uretim_emri', 'id', e), true);
    assert.equal(await varMi('uretim_emirleri_oncelik_degisimi', 'uretim_emri_id', e), true);
  });

  test("yabancı anahtarsız Logo bağı: Logo'ya gitmiş malzeme fişi ya da kart kuyruğu kökü kilitler; gitmemiş fiş emirle silinir", async () => {
    const fis = async (emirId: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_malzeme_fisi (tur, uretim_emri_id) VALUES ('sarf', $1) RETURNING id", [emirId]))!.id;
    const [gitmis, gitmemis, kart] = [await emir(), await emir(), await malzeme()];
    const gitmisFis = await fis(gitmis);
    const gitmemisFis = await fis(gitmemis);
    await o().sahip.sorgu(
      "INSERT INTO logo_malzeme_fisi_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('sarf-fisi', $1, now(), 'gonderildi', 'ORN-F1')", [gitmisFis]);
    await o().sahip.sorgu(
      "INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('malzeme', $1, now(), 'gonderildi', 'ORN-K1')", [kart]);
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: gitmis }, { tur: 'uretim_emri', kimlik: gitmemis }, { tur: 'malzeme', kimlik: kart }];
    await isaretle(secim);
    const sonuc = await etki(secim);
    const kilit = (tur: string, kimlik: number) => sonuc.kokler.find((k) => k.tur === tur && k.kimlik === kimlik)!.kilitler;
    assert.ok(kilit('uretim_emri', gitmis).includes("Logo'ya gönderildi"), JSON.stringify(sonuc.kokler));
    assert.ok(kilit('malzeme', kart).includes("Logo'ya gönderildi"));
    assert.deepEqual(kilit('uretim_emri', gitmemis), []);
    assert.equal(sonuc.kokler.find((k) => k.kimlik === gitmemis)!.tablolar['stok_malzeme_fisi'], 1);
    const temiz: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: gitmemis }];
    const { ozet } = await etki(temiz);
    const c = await temizleIstegi(yonetici, { secim: temiz, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(await varMi('stok_malzeme_fisi', 'id', gitmemisFis), false);
    assert.equal(await varMi('stok_malzeme_fisi', 'id', gitmisFis), true);
  });

  test('bağlantısı boşalacak kayıt ve izin listesinde olmayan silme kuralı kökü kilitler', async () => {
    const [bagli, kurallI] = [await emir(), await emir()];
    await o().sahip.sorgu('CREATE TABLE orn_bag (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, emir_id int REFERENCES uretim_emri ON DELETE SET NULL)');
    await o().sahip.sorgu("CREATE FUNCTION orn_silme_kurali() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN kural'; END $$");
    await o().sahip.sorgu('CREATE TRIGGER orn_kural BEFORE DELETE ON uretim_emirleri_oncelik_degisimi FOR EACH ROW EXECUTE FUNCTION orn_silme_kurali()');
    try {
      await o().sahip.sorgu('INSERT INTO orn_bag (emir_id) VALUES ($1)', [bagli]);
      await oncelikDegisimi(kurallI);
      const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: bagli }, { tur: 'uretim_emri', kimlik: kurallI }];
      await isaretle(secim);
      const sonuc = await etki(secim);
      assert.ok(sonuc.kokler.find((k) => k.kimlik === bagli)!.kilitler.includes('Bağlantısı silinecek kayıt var (orn_bag)'), JSON.stringify(sonuc.kokler));
      assert.ok(sonuc.kokler.find((k) => k.kimlik === kurallI)!.kilitler.includes('Silme kuralı var (orn_silme_kurali)'), JSON.stringify(sonuc.kokler));
    } finally {
      await o().sahip.sorgu('DROP TRIGGER orn_kural ON uretim_emirleri_oncelik_degisimi');
      await o().sahip.sorgu('DROP FUNCTION orn_silme_kurali()');
      await o().sahip.sorgu('DROP TABLE orn_bag');
    }
  });

  test('dış sistem tablosu adıyla kilit: seçerek yolda kök kilitli ve hiçbir şey silinmez, kilit seçime düşürülemez; tarihle yolda silme kurallı bağlı satırla birlikte silinir', async () => {
    const e = await emir();
    await o().sahip.sorgu('CREATE TABLE orn_sevkiyat_bag (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, emir_id int NOT NULL REFERENCES uretim_emri)');
    await o().sahip.sorgu("CREATE FUNCTION orn_sevk_kurali() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN sevk kuralı'; END $$");
    await o().sahip.sorgu('CREATE TRIGGER orn_sevk_kural BEFORE DELETE ON orn_sevkiyat_bag FOR EACH ROW EXECUTE FUNCTION orn_sevk_kurali()');
    try {
      await o().sahip.sorgu('INSERT INTO orn_sevkiyat_bag (emir_id) VALUES ($1)', [e]);
      const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: e }];
      await isaretle(secim);
      const sonuc = await etki(secim);
      assert.deepEqual([...sonuc.kokler[0]!.kilitler].sort(), ['Sevkiyat kaydı var', 'Silme kuralı var (orn_sevk_kurali)'].sort(), JSON.stringify(sonuc.kokler));
      const c = await temizleIstegi(yonetici, { secim, ozet: sonuc.ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
      assert.equal(c.statusCode, 409, c.body);
      assert.equal(await varMi('uretim_emri', 'id', e), true);
      assert.equal(await varMi('orn_sevkiyat_bag', 'emir_id', e), true);
      // Kilit düşürme keyfi seçime uygulanamaz: seçim ve tarih birlikte verilemez, seçimle doğrudan çağrı kilitte durur.
      const secimJson = JSON.stringify(secim);
      await assert.rejects(o().sahip.sorgu("SELECT ayarlar_veri_temizle_kur($1::jsonb, ARRAY['uretim_emri'], '2017-02-01', 10, $2)", [secimJson, sonuc.ozet]), /seçim verilmez/);
      await assert.rejects(o().sahip.sorgu("SELECT ayarlar_temizlik_etkisi_kur($1::jsonb, ARRAY['uretim_emri'], '2017-02-01', 10)", [secimJson]), /seçim verilmez/);
      await assert.rejects(o().sahip.sorgu('SELECT ayarlar_veri_temizle($1::jsonb, $2)', [secimJson, sonuc.ozet]), /Kilitli kayıt temizlenmez/);

      await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2017-02-01T09:00:00Z' WHERE id = $1", [e]);
      const tarih = { bitis: '2017-02-01', turler: ['uretim_emri'] };
      const t = await istek(yonetici, 'GET', `/veri-temizleme/etki?bitis=${tarih.bitis}&turler=uretim_emri`);
      assert.equal(t.statusCode, 200, t.body);
      const tarihEtkisi = temizlikEtkisiCevabi.parse(t.json());
      assert.deepEqual(tarihEtkisi.kokler.map((k) => [k.kimlik, k.kilitler]), [[e, []]]);
      assert.equal(tarihEtkisi.tablolar['orn_sevkiyat_bag'], 1);
      const d = await temizleIstegi(yonetici, { tarih, ozet: tarihEtkisi.ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
      assert.equal(d.statusCode, 200, d.body);
      assert.equal(await varMi('uretim_emri', 'id', e), false);
      assert.equal(await varMi('orn_sevkiyat_bag', 'emir_id', e), false);
      assert.equal((await o().sahip.tek<{ d: string }>("SELECT tgenabled AS d FROM pg_trigger WHERE tgname = 'orn_sevk_kural'"))!.d, 'O', 'kapanan kural sonda açılır');
    } finally {
      await o().sahip.sorgu('DROP TABLE orn_sevkiyat_bag');
      await o().sahip.sorgu('DROP FUNCTION orn_sevk_kurali()');
    }
  });

  test('dış sistem bağları: kaynak ve hedef sütunun türü aynıdır (3409)', async () => {
    const satirlar = await o().sahip.sorgu<{ bag: string; kaynak: string | null; hedef: string | null }>(
      `SELECT b.kaynak || ' -> ' || b.hedef || '.' || b.sutun AS bag, format_type(ka.atttypid, ka.atttypmod) AS kaynak,
              format_type(ha.atttypid, ha.atttypmod) AS hedef
         FROM ayarlar_temizlik_fk_siz_baglar() b
         LEFT JOIN pg_attribute ka ON ka.attrelid = to_regclass(b.kaynak) AND ka.attname = 'belge_no'
         LEFT JOIN pg_attribute ha ON ha.attrelid = to_regclass(b.hedef) AND ha.attname = b.sutun`,
    );
    assert.ok(satirlar.length > 0);
    for (const s of satirlar) {
      assert.notEqual(s.kaynak, null, s.bag);
      assert.equal(s.hedef, s.kaynak, s.bag);
    }
  });

  test("dış sistem bağları: talepli emrin etkisi okunur, Logo'ya gitmiş talep ve karşılama kökü kilitler (3409)", async () => {
    const e = await emir();
    const talep = (await o().sahip.tek<{ id: string; sayi: number }>(
      `INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, uretim_emri_id)
       VALUES (gen_random_uuid(), 2099, (SELECT coalesce(max(sira), 0) + 1 FROM satin_alma_talep WHERE yil = 2099), 'ORN talep', $1, $1, $2)
       RETURNING id, sayi_id AS sayi`, [yoneticiId, e]))!;
    await isaretle([{ tur: 'uretim_emri', kimlik: e }]);
    // Talebin kendi silme kuralı kökü zaten kilitler; burada ölçülen etki okumasının düşmemesi ve Logo kilidinin eklenmesidir.
    assert.ok(!(await etki([{ tur: 'uretim_emri', kimlik: e }])).kokler[0]!.kilitler.includes("Logo'ya gönderildi"), 'talep Logo kuyruğunda değil');
    await o().sahip.sorgu(
      "INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('talep', $1, now(), 'gonderildi', 'ORN-T1')", [talep.sayi]);
    assert.ok((await etki([{ tur: 'uretim_emri', kimlik: e }])).kokler[0]!.kilitler.includes("Logo'ya gönderildi"), "Logo'ya gitmiş talep kilitler");
    await o().sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'talep' AND belge_no = $1", [talep.sayi]);
    await isaretle([{ tur: 'uretim_emri', kimlik: e }], false);
  });

  test('liste gizleme: işaretli emir üretim emri listelerinde görünmez, işaret kalkınca döner', async () => {
    const [acik, kapali] = [await emir({ malzeme: await malzeme() }), await emir({ malzeme: await malzeme() })];
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali]);
    const no = async (id: number) => (await o().sahip.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [id]))!.n;
    const [acikNo, kapaliNo] = [await no(acik), await no(kapali)];
    const listeler = async () => {
      const govde: string[] = [];
      for (const url of ['/uretim-emirleri?kapsam=hepsi', '/uretim-emirleri?bitenGun=1', '/uretim-emirleri/bitenler?sayfa=1', '/adimli-emirler?kapsam=hepsi', '/adimli-emirler/bitenler?sayfa=1']) {
        const c = await istek(yonetici, 'GET', url);
        assert.equal(c.statusCode, 200, `${url} ${c.body}`);
        govde.push(c.body);
      }
      return govde;
    };
    const once = await listeler();
    assert.ok(once[0]!.includes(acikNo) && once[3]!.includes(acikNo), 'işaretsiz açık emir listede');
    assert.ok(once[1]!.includes(kapaliNo) && once[2]!.includes(kapaliNo) && once[4]!.includes(kapaliNo), 'işaretsiz kapalı emir listede');
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: acik }, { tur: 'uretim_emri', kimlik: kapali }];
    await isaretle(secim);
    for (const g of await listeler()) assert.ok(!g.includes(acikNo) && !g.includes(kapaliNo), g.slice(0, 300));
    assert.equal((await istek(yonetici, 'GET', `/uretim-emirleri/${acik}`)).statusCode, 200, 'ayrıntı açılır');
    await isaretle(secim, false);
    const sonra = await listeler();
    assert.ok(sonra[3]!.includes(acikNo) && sonra[4]!.includes(kapaliNo));
  });

  test('liste gizleme: işaretli sipariş sipariş listesinde görünmez ve sayılmaz, işaret kalkınca döner', async () => {
    const sp = await siparis();
    const no = `ORN-SP-${String(siparisSira)}`;
    const liste = async () => {
      const c = await istek(yonetici, 'GET', `/siparisler?ara=${no}`);
      assert.equal(c.statusCode, 200, c.body);
      return c;
    };
    assert.ok((await liste()).body.includes(no));
    await isaretle([{ tur: 'siparis', kimlik: sp }]);
    const gizli = await liste();
    assert.ok(!gizli.body.includes(no), gizli.body);
    assert.equal(gizli.json<{ toplam: number }>().toplam, 0);
    assert.equal((await istek(yonetici, 'GET', `/siparisler/${sp}`)).statusCode, 200, 'ayrıntı açılır');
    await isaretle([{ tur: 'siparis', kimlik: sp }], false);
    assert.ok((await liste()).body.includes(no));
  });

  test('liste gizleme: işaretli malzeme kartı katalogda kayıtsız döner (önbellekten düşer), işaret kalkınca döner', async () => {
    const no = await malzeme();
    // Kart eskidir: değişenler okumasına kendi güncellemesiyle girmez.
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET guncelleme = '2020-01-01T00:00:00Z' WHERE no = $1", [no]);
    assert.equal((await o().sahip.tek<{ g: string }>('SELECT guncelleme::text AS g FROM malzeme_katalog_karti WHERE no = $1', [no]))!.g.slice(0, 4), '2020');
    const kart = async (sonra?: string) => {
      const c = await istek(yonetici, 'GET', `/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500${sonra === undefined ? '' : `&sonra=${encodeURIComponent(sonra)}`}`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ satirlar: { no: number; kayit: unknown }[] }>().satirlar.find((k) => k.no === no);
    };
    assert.notEqual((await kart())?.kayit ?? null, null);
    await isaretle([{ tur: 'malzeme', kimlik: no }]);
    assert.equal((await kart())!.kayit, null, 'tam okumada kayıtsız');
    // saat-serbest: "şu andan sonra değişenler" için şimdiden ileri bir an; gün ve saat sonuca girmez
    assert.equal((await kart(new Date(Date.now() + 3_600_000).toISOString()))!.kayit, null, 'değişenler okumasında da gelir');
    const an = (await istek(yonetici, 'GET', '/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=1')).json<{ an: string }>().an;
    await isaretle([{ tur: 'malzeme', kimlik: no }], false);
    assert.notEqual((await kart(an))?.kayit ?? null, null, 'işaret kalkınca değişenler okuması tam okumaya döner, kart geri gelir');
    assert.notEqual((await kart())?.kayit ?? null, null);
  });

  test('liste gizleme: kalkma anı türe göre tutulur, aynı türde sonraki kaldırma anı günceller', async () => {
    const no = await malzeme();
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET guncelleme = '2020-01-01T00:00:00Z' WHERE no = $1", [no]);
    await o().sahip.sorgu(
      "INSERT INTO ayarlar_deneme_isareti_kalkma (tur, zaman) VALUES ('malzeme', '2020-01-01T00:00:00Z') ON CONFLICT (tur) DO UPDATE SET zaman = excluded.zaman",
    );
    const kalkmaYili = async (tur: string) =>
      (await o().sahip.tek<{ y: string }>("SELECT to_char(zaman, 'YYYY') AS y FROM ayarlar_deneme_isareti_kalkma WHERE tur = $1", [tur]))?.y ?? null;
    const kart = async (sonra: string) => {
      const c = await istek(yonetici, 'GET', `/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500&sonra=${encodeURIComponent(sonra)}`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ satirlar: { no: number; kayit: unknown }[] }>().satirlar.find((k) => k.no === no);
    };
    const sp = await siparis();
    await isaretle([{ tur: 'siparis', kimlik: sp }]);
    await isaretle([{ tur: 'siparis', kimlik: sp }], false);
    assert.equal(await kalkmaYili('malzeme'), '2020', 'başka türün kaldırması malzeme anını değiştirmez');
    const an = (await istek(yonetici, 'GET', '/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=1')).json<{ an: string }>().an;
    assert.equal(await kart(an), undefined, 'sipariş işaretinin kalkması katalogu tam okumaya çevirmez');
    await isaretle([{ tur: 'malzeme', kimlik: no }]);
    await isaretle([{ tur: 'malzeme', kimlik: no }], false);
    assert.notEqual(await kalkmaYili('malzeme'), '2020', 'aynı türde ikinci kaldırma anı günceller');
    assert.notEqual((await kart(an))?.kayit ?? null, null, 'sonradan kalkan işaret kartı geri getirir');
  });

  test('operatör istasyon aramasında işaretli emir çıkmaz, işaret kalkınca döner', async () => {
    const s = o().sahip;
    const rol = (await s.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_arayan', 'ORN Arayan') RETURNING id"))!.id;
    await s.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'uretim-emirleri.ara-istasyon')", [rol]);
    const yoneticiRolu = (await s.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const kisi = await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN Operatör', kullaniciAdi: 'orn-operator', parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol);
      await rolAl(db, yoneticiId, id, yoneticiRolu);
      return id;
    });
    await s.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 100)", [ist, kisi]);
    const operator = await girisCerezi('orn-operator');
    const e = await emir();
    await s.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e]);
    const emirNo = (await s.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [e]))!.n;
    const bulur = async () => {
      const c = await istek(operator, 'GET', `/uretim-emirleri/ara?q=${encodeURIComponent(emirNo)}`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ sonuclar: { anahtar: string; yol: string }[] }>().sonuclar.some((x) => x.yol === `/uretim-terminali?emir=${String(e)}`);
    };
    assert.equal(await bulur(), true, 'istasyon araması kullanılır');
    await isaretle([{ tur: 'uretim_emri', kimlik: e }]);
    assert.equal(await bulur(), false);
    await isaretle([{ tur: 'uretim_emri', kimlik: e }], false);
    assert.equal(await bulur(), true);
  });

  test('seçici ve genel arama: işaretli emir, sipariş ve malzeme kartı aramada çıkmaz, işaret kalkınca döner', async () => {
    const [e, sp, mlz] = [await emir(), await siparis(), await malzeme()];
    const emirNo = (await o().sahip.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [e]))!.n;
    const spNo = `ORN-SP-${String(siparisSira)}`;
    const kod = (await o().sahip.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [mlz]))!.k;
    const bul = async () => {
      const emirAra = await istek(yonetici, 'GET', `/uretim-emirleri/ara?q=${encodeURIComponent(emirNo)}`);
      const secim = await istek(yonetici, 'GET', `/malzemeler/secim-ara?q=${String(mlz)}&pasifler=true`);
      const genelSp = await istek(yonetici, 'GET', `/arama?q=${encodeURIComponent(spNo)}`);
      const genelMlz = await istek(yonetici, 'GET', `/arama?q=${encodeURIComponent(kod)}`);
      for (const c of [emirAra, secim, genelSp, genelMlz]) assert.equal(c.statusCode, 200, c.body);
      return {
        emir: emirAra.json<{ sonuclar: { anahtar: string }[] }>().sonuclar.some((x) => x.anahtar === String(e)),
        secim: secim.json<{ sonuclar: { id: number }[] }>().sonuclar.some((x) => x.id === mlz),
        siparis: genelSp.json<{ sonuclar: { anahtar: string }[] }>().sonuclar.some((x) => x.anahtar === `siparis#${String(sp)}`),
        malzeme: genelMlz.json<{ sonuclar: { anahtar: string }[] }>().sonuclar.some((x) => x.anahtar === `malzeme#${String(mlz)}`),
      };
    };
    assert.deepEqual(await bul(), { emir: true, secim: true, siparis: true, malzeme: true });
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: e }, { tur: 'siparis', kimlik: sp }, { tur: 'malzeme', kimlik: mlz }];
    await isaretle(secim);
    assert.deepEqual(await bul(), { emir: false, secim: false, siparis: false, malzeme: false });
    await isaretle(secim, false);
    assert.deepEqual(await bul(), { emir: true, secim: true, siparis: true, malzeme: true });
  });

  test('özet sayılar: işaretli emir, sipariş ve malzeme kartı özetlerde sayılmaz, işaret kalkınca sayılır', async () => {
    // Her özet alanı ayrı ölçülür: örnek veri her alanı en az birer doldurur, işaretleyince alan tam o kadar azalır.
    const [taslak, planli] = [await emir({ malzeme: await malzeme() }), await emir({ malzeme: await malzeme() })];
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak]);
    const tip = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-OZT', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await o().sahip.sorgu(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id) VALUES ($1, 1, 10, $2, 'ORN-OP10', $3)", [planli, tip, yoneticiId]);
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet) VALUES ($1, $2, $3, 'saglam', 2)", [planli, yoneticiId, ist]);
    const [yaklasan, geciken] = [await siparis(), await siparis()];
    await o().sahip.sorgu(
      `UPDATE siparisler_siparis SET durum = 'onayli', onay_zamani = now(), onaylayan_id = $3, siparis_tarihi = current_date - 2,
              termin = CASE WHEN id = $1 THEN current_date + 1 ELSE current_date - 1 END WHERE id IN ($1, $2)`, [yaklasan, geciken, yoneticiId]);
    const mlz = await malzeme();
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'onayda' WHERE no = $1", [mlz]);
    const yollar = ['/uretim-emirleri/ozet', '/uretim-emirleri/gunluk-uretim?gun=7', '/adimli-emirler/ozet', '/siparisler/ozet', '/siparisler/termin-dagilimi', '/malzemeler/ozet'];
    const oku = async () => Promise.all(yollar.map(async (y) => {
      const c = await istek(yonetici, 'GET', y);
      assert.equal(c.statusCode, 200, `${y} ${c.body}`);
      return c.json<Record<string, unknown>>();
    }));
    type EmirOzeti = { planlanacak: number; acik: number; kuyrugum: number; bugunSaglam: number | null; asamalar: { planlanacak: number; planda: number } };
    type SiparisOzeti = { yaklasanTermin: number; gecikenSiparis: number };
    const alanlar = (c: Record<string, unknown>[]) => {
      const ue = c[0] as unknown as EmirOzeti;
      const sp = c[3] as unknown as SiparisOzeti;
      return {
        planlanacak: ue.planlanacak, acik: ue.acik, kuyrugum: ue.kuyrugum, bugunSaglam: ue.bugunSaglam ?? 0,
        asamaPlanlanacak: ue.asamalar.planlanacak, asamaPlanda: ue.asamalar.planda,
        yaklasanTermin: sp.yaklasanTermin, gecikenSiparis: sp.gecikenSiparis,
      };
    };
    const once = await oku();
    const secim: TemizlikKoku[] = [
      { tur: 'uretim_emri', kimlik: taslak }, { tur: 'uretim_emri', kimlik: planli },
      { tur: 'siparis', kimlik: yaklasan }, { tur: 'siparis', kimlik: geciken }, { tur: 'malzeme', kimlik: mlz },
    ];
    await isaretle(secim);
    const gizli = await oku();
    const [a, g] = [alanlar(once), alanlar(gizli)];
    assert.deepEqual(g, {
      planlanacak: a.planlanacak - 1, acik: a.acik - 1, kuyrugum: a.kuyrugum - 1, bugunSaglam: a.bugunSaglam - 2,
      asamaPlanlanacak: a.asamaPlanlanacak - 1, asamaPlanda: a.asamaPlanda - 1,
      yaklasanTermin: a.yaklasanTermin - 1, gecikenSiparis: a.gecikenSiparis - 1,
    });
    yollar.forEach((y, i) => { assert.notDeepEqual(gizli[i], once[i], `${y} işaretliyi saymamalı`); });
    await isaretle(secim, false);
    assert.deepEqual(await oku(), once);
  });

  test('stok: deneme girişinin bakiyesi düşülür, defter ile bakiye tutar; gerçek stoktan düşen deneme hareketi kilitlidir', async () => {
    const m = await malzeme();
    const konum = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', 'ORN', $1::int FROM stok_depo WHERE kod = 'ANA'
       ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO UPDATE SET ad = stok_konum.ad RETURNING id`, [ist]))!.id;
    const [giren, sarfeden] = [await emir({ malzeme: m }), await emir({ malzeme: m })];
    // Hareket fişsiz yazılamaz (stok_hareketi_fisli): her hareket kendi fişiyle.
    const hareket = (fisTuru: string, h: { tur: string; giris?: string; cikis?: string; kaynak?: number; hedef?: number; miktar: number; emir?: number }) => o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ($1, pg_current_xact_id(), $2) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, giris_kaynagi, cikis_nedeni, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, uretim_emri_id, kisi_id)
               VALUES ($3, $4, $5, $6, $7, $8, $9, $10, $2) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`,
      [fisTuru, yoneticiId, h.tur, h.giris ?? null, h.cikis ?? null, m, h.kaynak ?? null, h.hedef ?? null, h.miktar, h.emir ?? null]);
    await hareket('giris', { tur: 'giris', giris: 'uretim', hedef: konum, miktar: 5, emir: giren });
    await hareket('sayim', { tur: 'sayim_fazla', hedef: konum, miktar: 10 });
    await hareket('cikis', { tur: 'cikis', cikis: 'uretime_sarf', kaynak: konum, miktar: 2, emir: sarfeden });
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 13, now())', [m, konum]);
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: giren }, { tur: 'uretim_emri', kimlik: sarfeden }, { tur: 'malzeme', kimlik: m }];
    await isaretle(secim);
    const sonuc = await etki(secim.slice(0, 2));
    assert.deepEqual(sonuc.kokler.find((k) => k.kimlik === giren)!.kilitler, []);
    assert.ok(sonuc.kokler.find((k) => k.kimlik === sarfeden)!.kilitler.some((x) => x.startsWith('Stok bakiyesi geri alınamaz')), JSON.stringify(sonuc.kokler));

    const temiz: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: giren }];
    const { ozet } = await etki(temiz);
    const c = await temizleIstegi(yonetici, { secim: temiz, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    const denge = await o().sahip.tek<{ bakiye: string; defter: string }>(
      `SELECT (SELECT coalesce(sum(miktar), 0) FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2)::text AS bakiye,
              (SELECT coalesce(sum(CASE WHEN hedef_konum_id = $2 THEN miktar ELSE 0 END) - sum(CASE WHEN kaynak_konum_id = $2 THEN miktar ELSE 0 END), 0)
                 FROM stok_hareketi WHERE malzeme_id = $1)::text AS defter`, [m, konum]);
    assert.equal(Number(denge!.bakiye), 8);
    assert.equal(Number(denge!.defter), 8);
  });

  test('5247: silinen işin yarı mamulüyle parça sahibi kaydı aynı işlemde kapanır; öteki işin stoku durur, kaydı gece yeniden açılır', async () => {
    const { sahip } = o(), m = await malzeme(), [silinen, kalan] = [await emir({ malzeme: m }), await emir({ malzeme: m })];
    const konum = (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'ORN-PAY', 'depo_zemini', 'ORN' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    const statu = (await sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-PAY', 'OP 10', 'orn-pay', '#112233', 'YM') RETURNING id"))!.id;
    for (const [e, miktar] of [[silinen, 5], [kalan, 3]]) await sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $1) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, giris_kaynagi, malzeme_id, hedef_konum_id, hedef_statu_id, hedef_kalite_durumu, miktar, uretim_emri_id, kisi_id) VALUES ('giris', 'uretim', $2, $3, $4, 'serbest', $5, $6, $1) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [yoneticiId, m, konum, statu, miktar, e]);
    await sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, 8, now())', [m, konum, statu]);
    const kayit = async () => [
      await sahip.sorgu('SELECT uretim_emri_id AS emir, miktar::float8 AS m FROM stok_pay WHERE malzeme_id = $1 ORDER BY 1', [m]), await sahip.sorgu('SELECT kapanis_nedeni AS neden FROM stok_pay_acilis WHERE malzeme_id = $1', [m])];
    assert.deepEqual(await kayit(), [[{ emir: silinen, m: 5 }, { emir: kalan, m: 3 }], [{ neden: null }]]);
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: silinen }];
    await isaretle([...secim, { tur: 'malzeme', kimlik: m }]);
    const { ozet, kokler } = await etki(secim);
    assert.deepEqual(kokler.map((k) => k.kilitler), [[]]);
    const c = await temizleIstegi(yonetici, { secim, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(await kayit(), [[{ emir: kalan, m: 3 }], [{ neden: 'silme' }]]);
    assert.equal((await sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1', [m]))!.m, 3);
  });

  test('5563: silinen işin hareketine bağlı tutma kaydı (olay, dönüşüm, işlenen, taşınan, dilim) temizliği durdurmaz, hareketle birlikte gider', async () => {
    const { sahip } = o(), m = await malzeme(), silinen = await emir({ malzeme: m });
    const konum = (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'ORN-TUT', 'depo_zemini', 'ORN' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    const hareket = async (kalite: string): Promise<number> => (await sahip.tek<{ id: number }>(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $1) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, giris_kaynagi, malzeme_id, hedef_konum_id, hedef_kalite_durumu, miktar, uretim_emri_id, kisi_id) VALUES ('giris', 'uretim', $2, $3, $4, 2, $5, $1) RETURNING id),
         s AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       SELECT id FROM h`, [yoneticiId, m, konum, kalite, silinen]))!.id;
    const [a, b] = [await hareket('red'), await hareket('red')];
    await sahip.sorgu("INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id) VALUES ('tut', 'uygunsuzluk', 'orn-tut', $1)", [a]);
    await sahip.sorgu("INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, hukum) VALUES ('kapanis', 'uygunsuzluk', 'orn-tut', $1, 'birakmayan')", [b]);
    await sahip.sorgu('INSERT INTO stok_tutan_donusum (cikis_hareket_id, giris_hareket_id, miktar, urun_miktari) VALUES ($1, $2, 2, 2)', [a, b]);
    await sahip.sorgu('INSERT INTO stok_tutan_islenen (malzeme_id, hareket_id) VALUES ($1, $2)', [m, a]);
    await sahip.sorgu("INSERT INTO stok_tutan_islenen (malzeme_id, olay_id) SELECT $1, id FROM stok_tutan_olayi WHERE kayit = 'orn-tut' AND olay = 'kapanis'", [m]);
    await sahip.sorgu("INSERT INTO stok_tutan_tasinan (cikis_hareket_id, giris_hareket_id, miktar, urun_miktari, tutanlar) VALUES ($1, $2, 2, 2, '[]')", [a, b]);
    await sahip.sorgu("INSERT INTO stok_tutan_dilim (malzeme_id, konum_id, kalite_durumu, miktar) VALUES ($1, $2, 'red', 4)", [m, konum]);
    await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'red', 4, now())", [m, konum]);
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: silinen }];
    await isaretle([...secim, { tur: 'malzeme', kimlik: m }]);
    const { ozet } = await etki(secim);
    const c = await temizleIstegi(yonetici, { secim, ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    const kalan = await sahip.tek<{ n: number }>(
      `SELECT ((SELECT count(*) FROM stok_tutan_olayi WHERE kayit = 'orn-tut') + (SELECT count(*) FROM stok_tutan_donusum WHERE cikis_hareket_id = $1)
             + (SELECT count(*) FROM stok_tutan_islenen WHERE malzeme_id = $2) + (SELECT count(*) FROM stok_tutan_tasinan WHERE cikis_hareket_id = $1))::int AS n`, [a, m]);
    assert.equal(kalan!.n, 0, 'silinen hareketin tutma kaydı kalmaz');
    // Kart durduğu için dilimi de durur; hareketi silindiğinden bakiyeye uymaz ve ilk işlemede "bilinmiyor" olur.
    assert.equal((await o().vt.tx((db) => dilimleriIsle(db, m))).bakiyeyiAsan, 1);
    assert.equal((await sahip.tek<{ b: boolean }>('SELECT bilinmiyor AS b FROM stok_tutan_dilim WHERE malzeme_id = $1', [m]))!.b, true);
  });

  test('uygulama rolü değişmez defter satırını doğrudan silemez ve tetiği kapatamaz', async () => {
    const e = await emir();
    await oncelikDegisimi(e);
    await assert.rejects(o().vt.sorgu('DELETE FROM uretim_emirleri_oncelik_degisimi WHERE uretim_emri_id = $1', [e]));
    await assert.rejects(o().vt.sorgu('ALTER TABLE uretim_emirleri_oncelik_degisimi DISABLE TRIGGER uretim_emirleri_oncelik_degisimi_degismez'));
  });

  test('4620 D5d (Risk koşul 1): hatalı kaydına bağlı -K lotu olan deneme emri temizlenir; -K kaydından önce silinir, gerçek emrin -K\'si kalır', async () => {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-KAR', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    const neden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-KAR', 'ORN neden', 990) RETURNING id"))!.id;
    const kLotlu = async (no: string): Promise<{ emir: number; k: number; kayit: number }> => {
      const e = await emir();
      const adim = async (sira: number) => (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id) VALUES ($1, $2, $3, $4, 'ORN-OP', $5) RETURNING id",
        [e, sira, sira * 10, tip, yoneticiId]))!.id;
      const [a1, a2, a3] = [await adim(1), await adim(2), await adim(3)];
      const kayit = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
         VALUES ($1, $2, $1, $3, $4, $5, 3, $6) RETURNING id`, [e, a1, a2, a3, neden, yoneticiId]))!.id;
      const ul = (await o().sahip.tek<{ id: number }>(
        'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 1, $2, $3, $4, 5) RETURNING id', [e, await malzeme(), yoneticiId, no]))!.id;
      const k = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet, kok_refakat_partisi_id, ek, hatali_kaydi_id)
         SELECT uretim_emri_id, 2, malzeme_id, acan_kisi_id, lot_no || '-K1', 1, id, 'K1', $2 FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [ul, kayit]))!.id;
      return { emir: e, k, kayit };
    };
    const deneme = await kLotlu('UL-2699001');
    // 4877: bir kısmına karar verilmiş kayıt ve bölünen lotun yerine geçen lot da kendi emriyle silinir.
    const bolme = deneme.emir;
    const a4 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id) VALUES ($1, 4, 40, $2, 'ORN-OP', $3) RETURNING id", [bolme, tip, yoneticiId]))!.id;
    const ayrilan = (await o().sahip.tx(async (db) => {
      await db.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET adet = 1, ilk_adet = 3 WHERE id = $1', [deneme.kayit]);
      return db.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id, bolunen_kayit_id)
         SELECT uretim_emri_id, is_emri_id, hedef_emir_id, $2, NULL, hurda_nedeni_id, 2, kisi_id, id FROM uretim_emirleri_hatali_kaydi WHERE id = $1 RETURNING id`, [deneme.kayit, a4]);
    }))!.id;
    await o().sahip.sorgu(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet, kok_refakat_partisi_id, ek, bolunen_refakat_partisi_id)
       SELECT uretim_emri_id, 3, malzeme_id, acan_kisi_id, 'UL-2699001-K2', 1, kok_refakat_partisi_id, 'K2', id FROM stok_refakat_partisi WHERE id = $1`, [deneme.k]);
    const gercek = await kLotlu('UL-2699002');
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: deneme.emir }];
    await isaretle(secim);
    const sonuc = await etki(secim);
    assert.deepEqual(sonuc.kokler.map((k) => k.kilitler), [[]], JSON.stringify(sonuc.kokler));
    const c = await temizleIstegi(yonetici, { secim, ozet: sonuc.ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual([await varMi('stok_refakat_partisi', 'id', deneme.k), await varMi('uretim_emirleri_hatali_kaydi', 'id', deneme.kayit), await varMi('uretim_emirleri_hatali_kaydi', 'id', ayrilan)], [false, false, false]);
    assert.deepEqual([await varMi('stok_refakat_partisi', 'id', gercek.k), await varMi('uretim_emirleri_hatali_kaydi', 'id', gercek.kayit)], [true, true]);
  });

  test('4531: SmartES emir kilidi temizliği kilitlemez; deneme işaretli SmartES emri adımlarıyla silinir, ayna satırı kalır, kilit sonra yerinde', async () => {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-SMT', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    // SmartES emri yalnız senkron işaretiyle açılır (tetik); işaret işlemin sonunda kendiliğinden kalkar.
    const smartesEmri = async (no: string, smartesId: number): Promise<number> => {
      await o().sahip.sorgu(`DO $$ DECLARE e int; BEGIN
        PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no)
          VALUES ('ORN-P', 'ORN SmartES', 5, ${ist}, ${yoneticiId}, 'smartes', '${no}') RETURNING id INTO e;
        INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id, smartes_id)
          VALUES (e, 1, 10, ${tip}, 'ORN-OP10', ${yoneticiId}, ${smartesId});
      END $$`);
      await o().sahip.sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, pasif, bitti, ham, durum, ilk_okuma, son_okuma)
         VALUES ($1, $2, $2, 'ORN-SK', 'TRX10', 5, false, false, '{}', 'alindi', now(), now())`, [smartesId, no]);
      return (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE smartes_no = $1', [no]))!.id;
    };
    const deneme = await smartesEmri('ORN-ST1', 4_531_901);
    const gercek = await smartesEmri('ORN-ST2', 4_531_902);
    const secim: TemizlikKoku[] = [{ tur: 'uretim_emri', kimlik: deneme }];
    await isaretle(secim);
    const sonuc = await etki(secim);
    assert.deepEqual(sonuc.kokler.map((k) => k.kilitler), [[]], JSON.stringify(sonuc.kokler));
    const c = await temizleIstegi(yonetici, { secim, ozet: sonuc.ozet, yedekAdi: await yedekKoy(), onay: 'TEMIZLE', parola: PAROLA });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(await varMi('uretim_emri', 'id', deneme), false);
    assert.equal(await varMi('uretim_emirleri_is_emri', 'uretim_emri_id', deneme), false);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM smartes_is_emri WHERE smartes_id = 4531901'))?.durum, 'alindi');
    // Temizlik dışında kilit yerinde: SmartES emri ve adımı silinemez.
    await assert.rejects(o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [gercek]), /SmartES/);
    await assert.rejects(o().sahip.sorgu('DELETE FROM uretim_emri WHERE id = $1', [gercek]), /SmartES/);
  });
});

test('denetim eki: numaralar türe göre paketlenir, satır sınırı aşılmaz, numara kırpılmaz', () => {
  const kokler = Array.from({ length: 5000 }, (_, i) => ({ tur: i % 2 === 0 ? 'uretim_emri' : 'malzeme', no: `ORN-${String(i).padStart(6, '0')}` }));
  const satirlar = temizlikEkiSatirlari(kokler);
  assert.ok(satirlar.length <= 100);
  for (const s of satirlar) assert.ok(Buffer.byteLength(s.nolar, 'utf8') <= TEMIZLIK_EKI_SATIR_BAYTI);
  assert.equal(satirlar.at(-1)?.tur, 'kalan');
  const tasinan = satirlar.filter((s) => s.tur !== 'kalan').flatMap((s) => s.nolar.split(','));
  assert.equal(tasinan.length + Number(satirlar.at(-1)!.nolar.split(' ')[0]), 5000);
  assert.deepEqual(temizlikEkiSatirlari([{ tur: 'siparis', no: 'ORN-SP-1' }, { tur: 'siparis', no: null }]), [{ tur: 'siparis', nolar: 'ORN-SP-1,?' }]);
});

test('yedek uygunluğu: yoksa, boşsa, eskiyse ya da gelecekteyse uygun değil', () => {
  const simdi = new Date('2026-11-17T12:00:00Z');
  assert.equal(temizlikYedegiUygunMu(undefined, simdi, 30), false);
  assert.equal(temizlikYedegiUygunMu({ zaman: '2026-11-17T11:45:00Z', boyut: 10 }, simdi, 30), true);
  assert.equal(temizlikYedegiUygunMu({ zaman: '2026-11-17T11:45:00Z', boyut: 0 }, simdi, 30), false);
  assert.equal(temizlikYedegiUygunMu({ zaman: '2026-11-17T11:20:00Z', boyut: 10 }, simdi, 30), false);
  assert.equal(temizlikYedegiUygunMu({ zaman: '2026-11-17T12:30:00Z', boyut: 10 }, simdi, 30), false);
  // Ad saniyeye kırpılır: aynı saniyede alınıp hemen kullanılan yedek de uygundur; sınır saniye kadar sıkılaşır, gevşemez.
  const an = new Date('2026-11-17T12:00:00.033Z');
  const yedek = yedekAdiniCoz(yedekAdi('tmiv2', 'elle', an))!;
  assert.equal(temizlikYedegiUygunMu({ zaman: yedek.zaman.toISOString(), boyut: 10 }, an, 30), true);
  assert.equal(temizlikYedegiUygunMu({ zaman: yedek.zaman.toISOString(), boyut: 10 }, new Date(an.getTime() + 30 * 60_000), 30), false);
});

test('sıfırlama süre iletisi: süre aşımı ve kilit ayrı söylenir, "birkaç saniye sonra" demez; başka kod iletisizdir', () => {
  const sure = sifirlamaSureIletisi('57014', 10 * 60_000)!;
  assert.match(sure, /10 dakika/);
  assert.match(sure, /hiçbir veri silinmedi/);
  assert.match(sifirlamaSureIletisi('55P03')!, /kullanıcılar çıktıktan sonra/);
  for (const ileti of [sure, sifirlamaSureIletisi('55P03')!]) assert.doesNotMatch(ileti, /birkaç saniye/);
  assert.equal(sifirlamaSureIletisi('23505'), null);
});
