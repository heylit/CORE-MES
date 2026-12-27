import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { LogoKodKontrolCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 5370: toplu malzeme eklemede yazılan ERP kodu Logo'da var mı; yalnız yerel aynalar okunur.
describe('toplu eklemede Logo kodu denetimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let yazan = '';
  let okuyan = '';
  const giris = async (ad: string, islemler: string[] | null): Promise<string> => {
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA }));
    if (islemler) {
      await ortam.vt.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [ad]);
      await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT rol.id, i FROM rol, unnest($2::text[]) i WHERE kod = $1', [ad, islemler]);
      await ortam.vt.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $1) WHERE kisi_id = $2', [ad, id]);
    }
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  const sor = (kodlar: string[], cerez = yazan) => app.inject({ method: 'POST', url: '/api/malzeme-logo-kartlari/kod-kontrol', headers: { cookie: cerez }, payload: { kodlar } });
  const cevap = async (kodlar: string[]): Promise<LogoKodKontrolCevabi> => { const c = await sor(kodlar); assert.equal(c.statusCode, 200, c.body); return c.json(); };
  const okundu = (gunOnce: number) => ortam.sahip.sorgu("INSERT INTO logo_liste_okuma (liste, son_okuma, sayi) VALUES ('malzeme', now() - make_interval(days => $1), 1) ON CONFLICT (liste) DO UPDATE SET son_okuma = EXCLUDED.son_okuma", [gunOnce]);

  before(async () => {
    ortam = await testVeritabaniKur('logokodkontrol');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yazan = await giris('lkkyazan', null);
    okuyan = await giris('lkkokuyan', ['sayfa.malzemeler']);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('ayna hiç okunmadıysa "bakılamadı"; okunduysa bulunan kod adıyla gelir, bulunmayan gelmez', async () => {
    assert.deepEqual(await cevap(['ORN-1']), { bakildi: false, kartlar: [] });
    await ortam.sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, ad, aktif, son_okuma) VALUES (7, 'ORN.10 A', 'ORN çelik', true, now())");
    await ortam.sahip.sorgu("INSERT INTO logo_malzeme_kodu (kod, son_okuma) VALUES ('ORN.10 A', now()), ('ORN-LİSTE', now())");
    await okundu(0);
    // Boşluk ve harf büyüklüğü fark etmez; yalnız kod listesinde duran kodun adı yoktur.
    // Kartların sırası veritabanının harf sırasına bağlıdır, ekran da sıraya bakmaz: burada sabitlenir.
    const { bakildi, kartlar } = await cevap(['orn.10a', 'orn-liste', 'ORN-YOK']);
    assert.deepEqual({ bakildi, kartlar: kartlar.sort((a, b) => (a.istenen < b.istenen ? -1 : 1)) }, {
      bakildi: true, kartlar: [{ istenen: 'orn-liste', kod: 'ORN-LİSTE', ad: null }, { istenen: 'orn.10a', kod: 'ORN.10 A', ad: 'ORN çelik' }],
    });
  });

  test('eski aynada bulunan yine söylenir ama "bakıldı" denmez', async () => {
    await okundu(8);
    assert.deepEqual(await cevap(['ORN-LİSTE', 'ORN-YOK']), { bakildi: false, kartlar: [{ istenen: 'ORN-LİSTE', kod: 'ORN-LİSTE', ad: null }] });
  });

  test('yazma yetkisi olmayan soramaz; boş ve 201 kodluk istek reddedilir', async () => {
    assert.equal((await sor(['ORN-1'], okuyan)).statusCode, 403);
    assert.deepEqual([(await sor([])).statusCode, (await sor(Array.from({ length: 201 }, (_, i) => `ORN-${String(i)}`))).statusCode], [400, 400]);
  });
});
