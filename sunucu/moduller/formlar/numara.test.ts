// 4102 dilim 1: bölümler, sıradaki form numarası ve şirket öneki gerçek giriş ve gerçek PostgreSQL ile.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
    tasarimci = await cerez(['formlar.sablon-yaz', 'formlar.oku']);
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
  const bilgi = (kategoriId: number, kod = '') => ({ kod, ad: 'ORN-Form', kategoriId, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [] });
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
    const okunan = (await istek(okuyucu, 'GET', '/formlar/kategoriler')).json() as { kategoriler: Bolum[] };
    assert.equal(okunan.kategoriler.find((x) => x.id === b.id)?.sablonSayisi, 1);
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
});
