// 4102 dilim 1: bölümler, sıradaki form numarası ve şirket öneki gerçek giriş ve gerçek PostgreSQL ile.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import * as servis from './servis.ts';

interface Bolum { id: number; kod: string; ad: string; sablonSayisi: number; surum: number }

describe('formlar bölüm ve numara (gerçek giriş, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let tasarimci = '';
  let okuyucu = '';

  before(async () => {
    ortam = await testVeritabaniKur('frmno');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const cerez = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    tasarimci = await cerez(['formlar.sablon-yaz', 'formlar.ayar-yaz', 'formlar.oku']);
    okuyucu = await cerez(['formlar.oku', 'formlar.doldur']);
  });
  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  const istek = (cerez: string, method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) => {
    const headers = { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    return payload === undefined ? app.inject({ method, url: `/api${url}`, headers }) : app.inject({ method, url: `/api${url}`, headers, payload });
  };
  const bilgi = (kategoriId: number, kod = '') => ({ kod, ad: 'ORN-Form', kategoriId, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] });
  const bolumEkle = async (kod: string, ad: string): Promise<Bolum> => {
    const r = await istek(tasarimci, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod, ad });
    assert.equal(r.statusCode, 200, r.body);
    const b = (r.json() as { kategoriler: Bolum[] }).kategoriler.find((x) => x.ad === ad);
    assert.ok(b);
    return b;
  };

  test('doküman no boşsa bölümün sıradaki numarası verilir; önek ayardan gelir; elle verilen numara korunur', async () => {
    const kal = await bolumEkle('kal', 'ORN-Kalite');
    assert.equal(kal.kod, 'KAL', 'kod büyük harfe çevrilir');
    assert.equal((await istek(tasarimci, 'GET', `/formlar/tasarim/siradaki-no?kategoriId=${kal.id}`)).json().numara, 'KAL.FR.001');

    const ilk = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(kal.id) });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const ilkVeri = ilk.json() as { bilgi: { kod: string; kategoriId: number }; durum: string };
    assert.equal(ilkVeri.bilgi.kod, 'KAL.FR.001');
    assert.equal(ilkVeri.bilgi.kategoriId, kal.id);
    assert.equal(ilkVeri.durum, 'taslak', 'yeni form taslak açılır');

    // Elle verilen başka biçimdeki numara korunur ve sırayı bozmaz.
    const elle = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(kal.id, 'ORN-ESKI-7') });
    assert.equal((elle.json() as { bilgi: { kod: string } }).bilgi.kod, 'ORN-ESKI-7');
    // Aynı biçimde elle verilen yüksek numara sıradakini ileri iter (boşluk doldurulmaz).
    await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(kal.id, 'KAL.FR.009') });
    const sonraki = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(kal.id) });
    assert.equal((sonraki.json() as { bilgi: { kod: string } }).bilgi.kod, 'KAL.FR.010');

    const a = (await istek(tasarimci, 'GET', '/formlar/tasarim/ayar')).json() as { numaraOneki: string | null; surum: number };
    assert.equal(a.numaraOneki, null);
    const yaz = await istek(tasarimci, 'POST', '/formlar/tasarim/ayar', { numaraOneki: 'orn', surum: a.surum });
    assert.equal(yaz.statusCode, 200, yaz.body);
    assert.equal((yaz.json() as { numaraOneki: string }).numaraOneki, 'ORN');
    const onekli = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(kal.id) });
    assert.equal((onekli.json() as { bilgi: { kod: string } }).bilgi.kod, 'ORN.KAL.FR.001', 'önekli numara kendi sırasıyla başlar');
    // Eski sürümle ayar yazılamaz; geçersiz önek reddedilir.
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/ayar', { numaraOneki: 'X', surum: a.surum })).statusCode, 409);
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/ayar', { numaraOneki: 'A.B', surum: a.surum + 1 })).statusCode, 400);
    const bos = await istek(tasarimci, 'POST', '/formlar/tasarim/ayar', { numaraOneki: '', surum: a.surum + 1 });
    assert.equal((bos.json() as { numaraOneki: string | null }).numaraOneki, null, 'boş önek kaldırır');
  });

  test('bölüm kodu ve adı tektir; ad değişince şablonların kategori yazısı da değişir, numara değişmez', async () => {
    const b = await bolumEkle('IKY', 'ORN-İnsan Kaynakları');
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'IKY', ad: 'ORN-Başka' })).statusCode, 409);
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'ZZ', ad: 'ORN-İnsan Kaynakları' })).statusCode, 409);
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'K', ad: 'ORN-Kısa' })).statusCode, 400);
    const harfFarki = await istek(tasarimci, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'ZY', ad: 'ORN-İNSAN KAYNAKLARI' });
    assert.equal(harfFarki.statusCode, 409, 'harf farkı aynı ad sayılır (4045 düzeni)');
    assert.match(harfFarki.body, /Bu bölüm adı zaten var/);

    const s = (await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(b.id) })).json() as { id: number; bilgi: { kod: string } };
    const kaydet = await istek(tasarimci, 'POST', `/formlar/tasarim/kategoriler/${b.id}/kaydet`, { kod: 'İKY', ad: 'ORN-İK', surum: b.surum });
    assert.equal(kaydet.statusCode, 200, kaydet.body);
    const liste = (await istek(tasarimci, 'GET', '/formlar/tasarim')).json() as { sablonlar: { id: number; kod: string; kategori: string; kategoriId: number }[] };
    const satir = liste.sablonlar.find((x) => x.id === s.id);
    assert.equal(satir?.kategori, 'ORN-İK');
    assert.equal(satir?.kod, s.bilgi.kod, 'kod değişse de var olan numara değişmez');
    const denetim = await ortam.vt.tx((db) => db.tek<{ guncelleyen_id: number | null; guncelleme: Date | null }>(
      'SELECT guncelleyen_id, guncelleme FROM formlar_sablon WHERE id = $1', [s.id],
    ));
    assert.ok(denetim?.guncelleyen_id && denetim.guncelleme, 'ad yayılınca değişikliği yapan kişi şablona yazılır');
    const bolumu = async (cerez: string) => ((await istek(cerez, 'GET', '/formlar/kategoriler')).json() as { kategoriler: Bolum[] }).kategoriler.find((x) => x.id === b.id);
    assert.equal((await bolumu(tasarimci))?.sablonSayisi, 1);
    assert.equal(await bolumu(okuyucu), undefined, 'yalnız taslağı olan bölüm doldurana görünmez');
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/kategoriler/${b.id}/kaydet`, { kod: 'IKY', ad: 'ORN-X', surum: b.surum })).statusCode, 409);
  });

  test('olmayan bölümle şablon açılmaz ve kaydedilmez', async () => {
    const r = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(999999) });
    assert.equal(r.statusCode, 400, r.body);
    assert.equal((await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: bilgi(999999, 'ORN-ELLE-1') })).statusCode, 400);
    assert.equal((await istek(tasarimci, 'GET', '/formlar/tasarim/siradaki-no?kategoriId=999999')).statusCode, 404);
  });

  test('aynı bölümde aynı anda açılan iki form ayrı numara alır (ikincisi bölüm kilidini bekler)', async () => {
    const b = await bolumEkle('PYP', 'ORN-Planlama');
    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN-Eşzamanlı', kullaniciAdi: 'frmno-es', parola: 'dogru-parola-1' }));
    const k = { id: kisi } as unknown as Kullanici;
    let birak = (): void => undefined;
    const bekle = new Promise<void>((coz) => { birak = coz; });
    const bekleme = (ms: number) => new Promise((coz) => setTimeout(coz, ms));
    // İlk transaction numarayı alıp açık kalır; ikincisi o sırada başlar.
    const ilk = ortam.vt.tx(async (db) => { const r = await servis.sablonEkle(db, k, { bilgi: bilgi(b.id), kaynak: null } as never); await bekle; return r.bilgi.kod; });
    await bekleme(150);
    const ikinci = ortam.vt.tx(async (db) => (await servis.sablonEkle(db, k, { bilgi: bilgi(b.id), kaynak: null } as never)).bilgi.kod);
    await bekleme(300);
    birak();
    assert.deepEqual([await ilk, await ikinci], ['PYP.FR.001', 'PYP.FR.002']);
  });

  test('son yayınlanan revizyonun PDF\'i Form şablonları > bölüm klasörüne aynı dosyanın yeni sürümü olarak eklenir; bölüm adı klasörü izler (4102-5)', async () => {
    const b = await bolumEkle('KYS', 'ORN-Kalite Sistemi');
    const ac_ = await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...bilgi(b.id), ad: 'ORN-Giriş: kontrol' } });
    const s = ac_.json() as { id: number; surum: number; bilgi: Record<string, unknown> & { kod: string } };
    const icerik = { ogeler: [{ anahtar: 'a', baslik: 'A', tur: 'alan', tip: 'metin' }] };
    const yayinla = async (revNo: string) => {
      const g = (await istek(tasarimci, 'GET', `/formlar/tasarim/${String(s.id)}`)).json() as { surum: number; bilgi: unknown };
      const k = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/kaydet`, { bilgi: g.bilgi, icerik, surum: g.surum });
      const y = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/yayinla`, { revNo, revTarihi: '2026-12-01', ozet: 'ORN-yayın', surum: (k.json() as { surum: number }).surum });
      assert.equal(y.statusCode, 200, y.body);
      return (y.json() as { revizyonlar: { id: number }[] }).revizyonlar[0]?.id ?? 0;
    };
    const yukle = async (cerez: string, metin: string) => {
      const veri = Buffer.from(`%PDF-1.4 ${metin}`);
      const ozet = createHash('sha256').update(veri).digest('hex');
      const r = await app.inject({ method: 'POST', url: `/api/dosyalar/${ozet}/parca`, payload: { sira: 0, toplam: 1, veri: veri.toString('base64') }, headers: { cookie: cerez } });
      assert.equal(r.statusCode, 200, r.body);
      return ozet;
    };
    const ilk = await yayinla('00');
    const ozet1 = await yukle(tasarimci, 'rev00');
    // Aynı istek kimliğiyle yinelenen gönderim ikinci sürüm açmaz.
    const tekKimlik = { cookie: tasarimci, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    const ortakUrl = `/api/formlar/tasarim/${String(s.id)}/revizyonlar/${String(ilk)}/ortak-dosya`;
    const e1 = await app.inject({ method: 'POST', url: ortakUrl, headers: tekKimlik, payload: { ozet: ozet1 } });
    assert.equal(e1.statusCode, 200, e1.body);
    const c1 = e1.json() as { klasorId: number; dosyaAdi: string; surumSirasi: number };
    const tekrar = await app.inject({ method: 'POST', url: ortakUrl, headers: tekKimlik, payload: { ozet: ozet1 } });
    assert.equal(tekrar.statusCode, 200, tekrar.body);
    assert.equal((tekrar.json() as typeof c1).surumSirasi, c1.surumSirasi);
    // Aynı kimlikle başka içerik gönderilemez: uç tekrar korumalıdır, kimlik ikinci bir sürüme dönüşmez.
    const baska = await app.inject({ method: 'POST', url: ortakUrl, headers: tekKimlik, payload: { ozet: await yukle(tasarimci, 'rev00-baska') } });
    assert.notEqual(baska.statusCode, 200, baska.body);
    assert.equal(c1.dosyaAdi, `${s.bilgi.kod} ORN-Giriş- kontrol.pdf`);
    const yer = await ortam.vt.tx((db) => db.tek<{ bolum: string; kok: string; kok_tur: string; tur: string; kaynak_id: number }>(
      `SELECT k.ad AS bolum, u.ad AS kok, u.kaynak_tur AS kok_tur, k.kaynak_tur AS tur, k.kaynak_id FROM ortak_dosyalar_klasor k JOIN ortak_dosyalar_klasor u ON u.id = k.ust_id WHERE k.id = $1`,
      [c1.klasorId],
    ));
    assert.deepEqual(yer, { bolum: 'ORN-Kalite Sistemi', kok: 'Form şablonları', kok_tur: 'form-sablonlari', tur: 'form-bolumu', kaynak_id: b.id });

    // Eski revizyon gönderilmez; yeni revizyon aynı dosyanın ikinci sürümü olur.
    const ikinci = await yayinla('01');
    const ozet2 = await yukle(tasarimci, 'rev01');
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/revizyonlar/${String(ilk)}/ortak-dosya`, { ozet: ozet2 })).statusCode, 422);
    const e2 = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/revizyonlar/${String(ikinci)}/ortak-dosya`, { ozet: ozet2 });
    assert.equal(e2.statusCode, 200, e2.body);
    assert.deepEqual([(e2.json() as typeof c1).klasorId, (e2.json() as typeof c1).surumSirasi], [c1.klasorId, c1.surumSirasi + 1]);
    // Başkasının yüklediği içerik ve yetkisiz kişi reddedilir.
    const yabanci = await yukle(okuyucu, 'baskasi');
    assert.notEqual((await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/revizyonlar/${String(ikinci)}/ortak-dosya`, { ozet: yabanci })).statusCode, 200);
    assert.equal((await istek(okuyucu, 'POST', `/formlar/tasarim/${String(s.id)}/revizyonlar/${String(ikinci)}/ortak-dosya`, { ozet: ozet2 })).statusCode, 403);

    // Hizmete özel form da klasöre gider (Soru Merkezi 18:11Z, b); aynı dosyanın yeni sürümü olur.
    const gizliRev = await (async () => {
      const g2 = (await istek(tasarimci, 'GET', `/formlar/tasarim/${String(s.id)}`)).json() as { surum: number; bilgi: unknown };
      const k = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/kaydet`, { bilgi: g2.bilgi, icerik: { ...icerik, gizlilik: 'hizmete-ozel' }, surum: g2.surum });
      const y = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/yayinla`, { revNo: '02', revTarihi: '2026-12-01', ozet: 'ORN-gizli', surum: (k.json() as { surum: number }).surum });
      return (y.json() as { revizyonlar: { id: number }[] }).revizyonlar[0]?.id ?? 0;
    })();
    const gizli = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/revizyonlar/${String(gizliRev)}/ortak-dosya`, { ozet: await yukle(tasarimci, 'rev02') });
    assert.equal(gizli.statusCode, 200, gizli.body);
    assert.deepEqual([(gizli.json() as typeof c1).klasorId, (gizli.json() as typeof c1).surumSirasi], [c1.klasorId, c1.surumSirasi + 2]);

    // Bölüm adı değişince Ortak Dosyalar'daki klasör adı da değişir.
    const g = (await istek(tasarimci, 'GET', '/formlar/kategoriler')).json() as { kategoriler: Bolum[] };
    const guncel = g.kategoriler.find((x) => x.id === b.id);
    assert.equal((await istek(tasarimci, 'POST', `/formlar/tasarim/kategoriler/${String(b.id)}/kaydet`, { kod: 'KYS', ad: 'ORN-KYS', surum: guncel?.surum })).statusCode, 200);
    const ad = await ortam.vt.tx((db) => db.tek<{ ad: string }>('SELECT ad FROM ortak_dosyalar_klasor WHERE id = $1', [c1.klasorId]));
    assert.equal(ad?.ad, 'ORN-KYS');

    // Bölümü olmayan form Ortak Dosyalar'a eklenmez.
    const bolumsuzRev = await yayinla('03');
    await ortam.vt.tx((db) => db.sorgu('UPDATE formlar_sablon SET kategori_id = NULL WHERE id = $1', [s.id]));
    const bolumsuz = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(s.id)}/revizyonlar/${String(bolumsuzRev)}/ortak-dosya`, { ozet: await yukle(tasarimci, 'rev03') });
    assert.equal(bolumsuz.statusCode, 422, bolumsuz.body);
    assert.match(bolumsuz.body, /bölümü yok/);
  });
});
