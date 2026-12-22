import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { firmaHaritasiCevabi, haritaFirmasi, type FirmaHaritasiCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { haritaFirmalari } from './disari.ts';
import * as sorgular from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

// 4707: Türkiye haritasının firmaları. Firmalar ve koordinatlar uydurmadır.
describe('firma haritası (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return ortam; };
  const oku = (kim: string | null) => app.inject({ method: 'GET', url: '/api/musteri-tedarikci/harita', headers: kim === null ? {} : { cookie: cerezler.get(kim) ?? '' } });
  const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const firma = (ad: string, ek: { tur?: string; il?: string | null; ulke?: string; enlem?: number; boylam?: number; aktif?: boolean } = {}): Promise<number> => tek(
    `INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, il, ilce, ulke_kodu, enlem, boylam, aktif, adres, telefon, e_posta)
     VALUES ($1, $2, $3, $4, 'Deneme ilçe', $5, $6, $7, $8, 'ORN Açık adres', '000', 'orn@ornek.invalid') RETURNING id`,
    [ad, ek.tur ?? 'musteri', yoneticiId, ek.il === undefined ? 'Ankara' : ek.il, ek.ulke ?? 'TR', ek.enlem ?? null, ek.boylam ?? null, ek.aktif ?? true]);
  const adres = (firmaId: number, tur: string, ad: string, enlem: number | null) => o().sahip.sorgu(
    'INSERT INTO musteri_tedarikci_adres (firma_id, tur, ad, enlem, boylam, olusturan_id) VALUES ($1, $2, $3, $4, $5, $6)', [firmaId, tur, ad, enlem, enlem === null ? null : 30, yoneticiId]);

  async function kisi(ad: string, islemler: string[]): Promise<void> {
    const rol = await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]);
    const yoneticiRolu = await tek("SELECT id FROM rol WHERE kod = 'yonetici'", []);
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol);
      await rolAl(db, yoneticiId, id, yoneticiRolu);
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('mtharita');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisi('okuyan', ['musteri-tedarikci.oku']);
    await kisi('okumayan', ['sayfa.stok']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetki: oturumsuz 401, firma okumayan 403', async () => {
    assert.deepEqual([(await oku(null)).statusCode, (await oku('okumayan')).statusCode], [401, 403]);
  });

  test('aktif firmalar yeriyle: merkez, yoksa ilk koordinatlı adres (fatura, teslim, şube), yoksa null; açık adres ve telefon gitmez', async () => {
    const [merkez, adresli, konumsuz, yurtDisi, pasif] = [
      await firma('ORN A merkez', { enlem: 39.1, boylam: 32.1 }), await firma('ORN B adresli', { tur: 'ikisi' }), await firma('ORN C konumsuz', { il: '  ' }),
      await firma('ORN D yurt dışı', { ulke: 'DE' }), await firma('ORN E pasif', { aktif: false })];
    await adres(merkez, 'fatura', 'Fatura', 40);
    await adres(adresli, 'fatura', 'Fatura', null);
    await adres(adresli, 'sube', 'A şube', 38);
    await adres(adresli, 'teslim', 'Teslim', 37);
    const c = await oku('okuyan');
    assert.equal(c.statusCode, 200, c.body);
    const govde = firmaHaritasiCevabi.parse(c.json<FirmaHaritasiCevabi>());
    assert.deepEqual(govde, { toplam: 4, firmalar: [
      { id: merkez, ad: 'ORN A merkez', tur: 'musteri', fason: false, il: 'Ankara', ilce: 'Deneme ilçe', yurtDisi: false, enlem: 39.1, boylam: 32.1 },
      { id: adresli, ad: 'ORN B adresli', tur: 'ikisi', fason: false, il: 'Ankara', ilce: 'Deneme ilçe', yurtDisi: false, enlem: 37, boylam: 30 },
      { id: konumsuz, ad: 'ORN C konumsuz', tur: 'musteri', fason: false, il: null, ilce: 'Deneme ilçe', yurtDisi: false, enlem: null, boylam: null },
      { id: yurtDisi, ad: 'ORN D yurt dışı', tur: 'musteri', fason: false, il: 'Ankara', ilce: 'Deneme ilçe', yurtDisi: true, enlem: null, boylam: null },
    ] });
    // Başka modül kimlikle okur: pasif firma da döner, olmayan kimlik haritada yoktur.
    const kimlikle = await o().vt.tx((db) => haritaFirmalari(db, [pasif, merkez, merkez, 2147483647]));
    assert.deepEqual([...kimlikle.keys()], [merkez, pasif]);
    const sinirli = await o().vt.tx((db) => sorgular.haritaFirmalari(db, null, 1));
    assert.deepEqual(sinirli.map((f) => [f.id, f.toplam]), [[merkez, 4]], 'sınır aşılınca toplam bütün firmaları söyler');
  });

  test('alan listesi kapalı: açık adres, telefon, e-posta ve vergi no reddedilir', () => {
    const f = { id: 1, ad: 'ORN', tur: 'musteri', fason: false, il: null, ilce: null, yurtDisi: false, enlem: null, boylam: null };
    assert.equal(haritaFirmasi.safeParse(f).success, true);
    for (const alan of ['adres', 'telefon', 'ePosta', 'vergiNo']) assert.equal(haritaFirmasi.safeParse({ ...f, [alan]: 'x' }).success, false, alan);
  });
});
