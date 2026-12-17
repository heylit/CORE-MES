import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { logoCanliAramaCozucusu } from './disari.ts';
import { tamGovde } from './test-kart.ts';

// 4463 (kart a, 14.12 05:17Z): seçicilerde Logo araması seçiciyi kullanan herkese; cevapta yalnız kod, ad, birim seti ve CORE durumu.
// CORE durumu her istekte okunur. Logo cevabı sahte çözücüden gelir (önbellek ve sınır logo modülünün testindedir). Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('4463 seçicinin Logo araması: yetki ve anlık CORE durumu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  const logoKartlari = [{ logoKayitNo: 61, kod: 'ORN-SEC-1', ad: 'ORN Secici', aciklama2: null, aciklama3: null, kartTuru: 10, birimSeti: '06', aktif: true }];
  let sonuc: 'tamam' | 'mesgul' = 'tamam';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (yontem: 'GET' | 'POST', yol: string, c = cerez, govde?: unknown) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: c, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const rollu = async (ad: string, islemler: readonly string[]): Promise<string> => {
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: `lsc-${ad}`, parola: PAROLA }));
    await vt().sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [`lsc_${ad}`]);
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [`lsc_${ad}`, i]);
    await vt().sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $1) WHERE kisi_id = $2', [`lsc_${ad}`, id]);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `lsc-${ad}`, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  };

  before(async () => {
    ortam = await testVeritabaniKur('logosecici');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Secici', kullaniciAdi: 'lsc-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'lsc-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    logoCanliAramaCozucusu(async () => (sonuc === 'tamam' ? { tur: 'tamam', veri: logoKartlari } : { tur: 'mesgul', ileti: 'Logo meşgul' }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T4 seçici kullanıcısı (malzemeler.yaz yok) arar; seçici yetkisi olmayan 403; CORE\'a almak ve eklemek yalnız malzemeler.yaz', async () => {
    const talepci = await rollu('talepci', ['satin-alma.talep-ac']);
    const yabanci = await rollu('yabanci', ['sayfa.logo-gecisi']);
    const c = await istek('GET', '/malzeme-secici-logo?q=ORN-SEC', talepci);
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json() as LogoSeciciAramaCevabi;
    assert.deepEqual(Object.keys(g.kartlar[0]!).sort(), ['ad', 'aktif', 'birimSeti', 'durum', 'kartTuru', 'kartTuruAdi', 'kod', 'koduUyar', 'logoKayitNo', 'tmi'], 'fiyat, cari, stok yok');
    // 4540 (5): malzeme cinsi Logo kart türünün adıyla gelir.
    assert.equal(g.kartlar[0]?.kartTuruAdi, 'Hammadde');
    assert.equal((await istek('GET', '/malzeme-secici-logo?q=ORN-SEC', yabanci)).statusCode, 403);
    assert.equal((await istek('GET', '/malzeme-secici-logo?q=OR', talepci)).statusCode, 400, 'üç karakterden kısa');
    assert.equal((await istek('POST', '/logo-gecisi/malzeme-ekle', talepci, { kartlar: [61] })).statusCode, 403);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/61/al', talepci, { tur: 'hammadde', birim: 'kg', onek: null })).statusCode, 403);
  });

  test('T5 CORE durumu her istekte okunur: aynı Logo cevabında aynı kodlu kart açılınca "Aynı kod var"; meşgul cevabı olduğu gibi', async () => {
    const ilk = (await istek('GET', '/malzeme-secici-logo?q=ORN-SEC')).json() as LogoSeciciAramaCevabi;
    assert.deepEqual([ilk.durum, ilk.kartlar[0]?.durum, ilk.kartlar[0]?.tmi], ['tamam', 'yeni', null]);
    const url = '/malzeme-katalogu-kartlari/lsc1/kaydet';
    const govde = {
      kayit: { id: 'lsc1', tur: 'hammadde', fam: 'metal', com: { kod: 'HM-ORN-00001', ad: 'TMI lsc1', birim: 'kg' }, onay: { durum: 'taslak' } },
      ozet: { benzersiz_anahtar: 'hammadde|metal|lsc1', mukerrer_gerekcesi: null }, surum: null,
    };
    const k = await istek('POST', url, cerez, tamGovde(url, govde));
    assert.equal(k.statusCode, 200, `${k.body}`);
    const stokKodu = (k.json() as { stok_kodu: string }).stok_kodu;
    logoKartlari[0] = { ...logoKartlari[0]!, kod: stokKodu };
    const ikinci = (await istek('GET', '/malzeme-secici-logo?q=ORN-SEC')).json() as LogoSeciciAramaCevabi;
    assert.deepEqual([ikinci.kartlar[0]?.durum, ikinci.kartlar[0]?.tmi?.stokKodu, ikinci.kartlar[0]?.tmi?.onayDurumu], ['bagsiz', stokKodu, 'taslak']);
    sonuc = 'mesgul';
    try {
      assert.deepEqual((await istek('GET', '/malzeme-secici-logo?q=ORN-SEC')).json(), { durum: 'mesgul', ileti: 'Logo meşgul', kartlar: [] });
    } finally {
      sonuc = 'tamam';
    }
  });
});
