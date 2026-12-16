import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesKoduCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { smartesKodlari, smartesKodu, smartesKoduBosaYaz, smartesKodundanKart, smartesKoduYaz } from './disari.ts';
import { smartesKoduKirp } from './kurallar.ts';
import { tamGovde } from './test-kart.ts';
import { surumlu } from './test-surum.ts';

const PAROLA = 'dogru-parola-1';

test('4530: SmartES kodu kırpılır; boş null; uzun ve denetim karakterli kod reddedilir', () => {
  assert.deepEqual(smartesKoduKirp(' 123880 '), { kod: '123880' });
  assert.deepEqual(smartesKoduKirp('   '), { kod: null });
  assert.deepEqual(smartesKoduKirp(null), { kod: null });
  assert.ok('hata' in smartesKoduKirp('x'.repeat(65)));
  assert.ok('hata' in smartesKoduKirp('A\tB'));
});

describe('4530: malzeme kartında SmartES kodu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  let sayac = 0;
  const govde = (kimlik: string, durum: string, surum: number | null) => ({
    kayit: { id: kimlik, tur: 'sarf', com: { kod: 'SF-SMK-00001', ad: `ORN Takım ${kimlik}`, birim: 'adet' }, g: { kat: 'takim' }, onay: { durum } },
    ozet: { benzersiz_anahtar: `sarf|smk|${kimlik}`, mukerrer_gerekcesi: null },
    surum,
  });
  const kaydet = async (kimlik: string, durum: string, surum: number | null) => {
    const url = `/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
    return app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: yonetici }, payload: (await surumlu(vt(), url, tamGovde(url, govde(kimlik, durum, surum)))) as object });
  };
  async function kartAc(): Promise<{ kimlik: string; no: number }> {
    const kimlik = `smk${String(++sayac)}`;
    const c = await kaydet(kimlik, 'aktif', null);
    assert.equal(c.statusCode, 200, c.body);
    return { kimlik, no: (await vt().tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no };
  }
  const oku = async (kimlik: string, cerez = yonetici) => app.inject({ method: 'GET', url: `/api/malzeme-katalogu-kartlari/${kimlik}/smartes-kodu`, headers: { cookie: cerez } });
  const yaz = async (kimlik: string, smartesKodu: string | null, cerez = yonetici) => {
    const surum = (await vt().tek<{ surum: number }>('SELECT surum FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.surum;
    return app.inject({ method: 'POST', url: `/api/malzeme-katalogu-kartlari/${kimlik}/smartes-kodu`, headers: { cookie: cerez }, payload: { smartesKodu, surum } });
  };
  const kodu = async (kimlik: string) => (await vt().tek<{ k: string | null }>('SELECT smartes_kodu AS k FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.k;

  async function islemliKisi(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi.replaceAll('-', '_')}`]);
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      for (const r of kisi.roller) if (r.id !== rol?.id) await rolAl(db, yoneticiId, yeni, r.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }

  before(async () => {
    ortam = await testVeritabaniKur('malzemesmarteskodu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme SMK', kullaniciAdi: 'smk-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'smk-yonetici', parola: PAROLA } });
    yonetici = String(c.headers['set-cookie']).split(';')[0] ?? '';
    const a = await app.inject({ method: 'POST', url: '/api/malzeme-katalogu-ayarlari/genel/kaydet', headers: { cookie: yonetici }, payload: (await surumlu(vt(), '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } })) as object });
    assert.equal(a.statusCode, 200, a.body);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('boş karta yazılır (kırpılır), izde kim; aynı kod başka etkin kartta 409 ve ileti öteki kartı adlandırır; boşaltma null', async () => {
    const a = await kartAc();
    const b = await kartAc();
    const c = await yaz(a.kimlik, ' ORN-123880 ');
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((c.json() as SmartesKoduCevabi).smartesKodu, 'ORN-123880');
    assert.equal(await kodu(a.kimlik), 'ORN-123880');
    const iz = await vt().tek<{ kisi: number | null }>(
      `SELECT kisi_id AS kisi FROM denetim_degisiklik WHERE tablo = 'malzeme_katalog_karti' AND anahtar = jsonb_build_object('kimlik', $1::text)
          AND alanlar -> 'smartes_kodu' ->> 'yeni' = 'ORN-123880'`, [a.kimlik]);
    assert.equal(iz?.kisi, yoneticiId);
    const r = await yaz(b.kimlik, 'orn-123880');
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /SF-SMK-\d+ ORN Takım smk1/);
    assert.equal(await kodu(b.kimlik), null);
    assert.equal(((await oku(a.kimlik)).json() as SmartesKoduCevabi).smartesKodu, 'ORN-123880');
    const bos = await yaz(a.kimlik, '  ');
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal(await kodu(a.kimlik), null);
  });

  test('pasif karttaki kod yeni karta yazılır; pasif kart yeniden etkinleşirken kod başkadaysa 409 (öteki kart iletide)', async () => {
    const a = await kartAc();
    const b = await kartAc();
    assert.equal((await yaz(a.kimlik, 'ORN-777')).statusCode, 200);
    await vt().sorgu(`UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE kimlik = $1`, [a.kimlik]);
    assert.equal((await yaz(b.kimlik, 'ORN-777')).statusCode, 200);
    const surum = (await vt().tek<{ surum: number }>('SELECT surum FROM malzeme_katalog_karti WHERE kimlik = $1', [a.kimlik]))!.surum;
    const r = await kaydet(a.kimlik, 'aktif', surum);
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /SmartES kodu ORN-777 başka kartta/);
    // Dizin de tutar: denetimi aşan yazma reddedilir.
    await assert.rejects(vt().sorgu(`UPDATE malzeme_katalog_karti SET onay_durumu = 'aktif' WHERE kimlik = $1`, [a.kimlik]),
      (e: { constraint?: string }) => e.constraint === 'malzeme_katalog_karti_smartes_kodu_tek');
    await assert.rejects(vt().sorgu(`UPDATE malzeme_katalog_karti SET smartes_kodu = ' x' WHERE kimlik = $1`, [b.kimlik]),
      (e: { constraint?: string }) => e.constraint === 'malzeme_katalog_karti_smartes_kodu_bicim');
  });

  test('dışarı: koddan kart (yalnız etkin), kart koddan; otomatik yazma çakışmada hata, eski sürüm 409; yetkisiz 403', async () => {
    const a = await kartAc();
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: a.no }, 'ORN-555 ', null));
    assert.equal(await vt().tx((db) => smartesKodu(db, a.no)), 'ORN-555');
    assert.equal((await vt().tx((db) => smartesKodundanKart(db, ' orn-555')))?.malzemeId, a.no);
    assert.equal(await vt().tx((db) => smartesKodundanKart(db, 'ORN-YOK')), null);
    const b = await kartAc();
    await assert.rejects(vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: b.no }, 'ORN-555', null)), (e: { kod?: string }) => e.kod === 'CAKISMA');
    await assert.rejects(vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: b.no }, 'ORN-556', 99)), (e: { kod?: string }) => e.kod === 'CAKISMA');
    await vt().sorgu(`UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = $1`, [a.no]);
    assert.equal(await vt().tx((db) => smartesKodundanKart(db, 'ORN-555')), null);
    const okuyan = await islemliKisi('smk-okuyan', ['sayfa.malzemeler']);
    assert.equal((await oku(b.kimlik, okuyan)).statusCode, 200);
    assert.equal((await yaz(b.kimlik, 'ORN-1', okuyan)).statusCode, 403);
  });

  test('4531: toplu kod okuma; kodu boş karta otomatik yazma: dolu kod ezilmez, başka etkin kartın kodu yazılmaz, yazan kişi değişmez', async () => {
    const [a, b, c] = [await kartAc(), await kartAc(), await kartAc()];
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: a.no }, 'ORN-801', null));
    const kodlar = await vt().tx((db) => smartesKodlari(db, [a.no, b.no, a.no, 999999]));
    assert.deepEqual([...kodlar], [[a.no, 'ORN-801']]);
    assert.equal((await vt().tx((db) => smartesKodlari(db, []))).size, 0);
    const kisi = async (no: number) => (await vt().tek<{ guncelleyen_kisi_id: number; surum: number }>('SELECT guncelleyen_kisi_id, surum FROM malzeme_katalog_karti WHERE no = $1', [no]))!;
    const once = await kisi(b.no);
    assert.equal(await vt().tx((db) => smartesKoduBosaYaz(db, b.no, ' ORN-802 ')), 'yazildi');
    assert.equal(await vt().tx((db) => smartesKodu(db, b.no)), 'ORN-802');
    assert.deepEqual(await kisi(b.no), { guncelleyen_kisi_id: once.guncelleyen_kisi_id, surum: once.surum + 1 });
    assert.equal(await vt().tx((db) => smartesKoduBosaYaz(db, a.no, 'ORN-899')), 'dolu');
    assert.equal(await vt().tx((db) => smartesKodu(db, a.no)), 'ORN-801');
    assert.equal(await vt().tx((db) => smartesKoduBosaYaz(db, c.no, 'orn-801')), 'cakisma');
    assert.equal(await vt().tx((db) => smartesKodu(db, c.no)), null);
    assert.equal(await vt().tx((db) => smartesKoduBosaYaz(db, c.no, '   ')), 'gecersiz');
    assert.equal(await vt().tx((db) => smartesKoduBosaYaz(db, 999999, 'ORN-803')), 'gecersiz');
  });
});
