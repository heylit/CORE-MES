import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { AKIS_DUZELT_ACILMADI } from './servis/akis-duzelt.ts';

// 4500 D1 (T1): üretim akışından stok düzeltmesinin uçları ve yetkileri kayıtlı; işlem D3'te açılır. Yetkisiz kişi önce 403 alır.
const PAROLA = 'dogru-parola-1';
interface Cevap { durum: number; govde: { kod?: string; mesaj?: string } }

describe('stok: akıştan düzeltme uçları (4500 D1, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap['govde'] };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_akis_duzelt');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    // Yetkisiz: hiçbir işlemi olmayan rol (yönetici rolü alınır).
    await ortam.sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_bos', 'ORN yetkisiz') ON CONFLICT DO NOTHING");
    const rol = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'orn_bos'"))!.id;
    const yonetici = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    await ortam.vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: 'ORN yetkisiz', kullaniciAdi: 'yetkisiz', parola: PAROLA });
      await rolAta(db, yoneticiId, y, rol);
      await rolAl(db, yoneticiId, y, yonetici);
    });
    await giris('yetkisiz');
  });
  after(async () => { await ortam?.kaldir(); });

  const govde = { eylem: 'geri_al', neden: 'ORN deneme' };
  const uclar: readonly [string, 'GET' | 'POST', string, object | undefined][] = [
    ['yer listesi', 'GET', '/stok/akis-duzelt/yerler?tur=hareket&id=1&eylem=nereye', undefined],
    ['hareket düzeltmesi', 'POST', '/stok/hareketler/1/akis-duzelt', govde],
    ['teslim düzeltmesi', 'POST', '/stok/teslimler/1/akis-duzelt', { eylem: 'geri_cek', neden: 'ORN deneme' }],
  ];
  for (const [ad, yontem, yol, g] of uclar) {
    test(`${ad}: yetkisiz 403, yetkili iskelette 409 (henüz açılmadı)`, async () => {
      const y = await istek('yetkisiz', yontem, yol, g);
      assert.equal(y.durum, 403, JSON.stringify(y.govde));
      const v = await istek('yonetici', yontem, yol, g);
      assert.equal(v.durum, 409, JSON.stringify(v.govde));
      assert.equal(v.govde.mesaj, AKIS_DUZELT_ACILMADI);
    });
  }
  test('gövde şeması: neden boş ve tanımsız eylem 400', async () => {
    assert.equal((await istek('yonetici', 'POST', '/stok/hareketler/1/akis-duzelt', { eylem: 'geri_al', neden: ' ' })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', '/stok/hareketler/1/akis-duzelt', { eylem: 'sil', neden: 'x' })).durum, 400);
  });
});
