import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import Fastify from 'fastify';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Db, Veritabani } from './db.ts';
import { okumaHacimleri, okumaHacminiKur, okumaHacminiSifirla } from './okuma-hacmi.ts';
import { TOPLU_INDIRME, topluIslemAsimlariniBosalt, topluIslemiKur, topluIslemiSifirla } from './toplu-islem.ts';
import { ikiliCevap, uc, uclariKaydet } from './uc.ts';
import type { Kimlik, Uc } from './uc.ts';
import { hataYonetiminiKur } from './uygulama.ts';

// 4119 dilim 4 (karar A ve eki 5): uç katmanı kişinin indirdiği dosyayı ve başarılı okumasını çekirdeğin sayacına verir.
const okuyan: Kimlik = async () => ({ id: 2, ad: 'okuyan', islemler: ['kisiler.oku'] });

function kur(uclar: readonly Uc[]): FastifyInstance {
  const db: Db = { sorgu: async <T>(): Promise<T[]> => [], tek: async <T>(): Promise<T | null> => null };
  const sar = async <T>(is: (db: Db) => Promise<T>): Promise<T> => is(db);
  const vt: Veritabani = { ...db, tx: sar, okumaTx: sar, kapat: async () => undefined };
  const app = Fastify();
  hataYonetiminiKur(app);
  uclariKaydet(app, uclar, { vt, kimlik: okuyan, modul: 'deneme' });
  return app;
}

const dosya = (yol: string): Uc => uc({
  yontem: 'GET', yol, yetki: 'kisiler.oku', cevap: ikiliCevap,
  isle: () => ({ tur: 'application/pdf', ad: 'orn.pdf', boyut: 3, akis: async function* () { yield Buffer.from('ORN'); } }),
});
const okuma = uc({ yontem: 'GET', yol: '/liste', yetki: 'kisiler.oku', cevap: z.object({ n: z.number() }), isle: () => ({ n: 1 }) });
const yazma = uc({ yontem: 'POST', yol: '/liste/ekle', yetki: 'kisiler.oku', cevap: z.object({ n: z.number() }), isle: () => ({ n: 1 }) });
const ret = uc({ yontem: 'GET', yol: '/yasak', yetki: 'guvenlik.yonet', cevap: z.object({ n: z.number() }), isle: () => ({ n: 1 }) });

afterEach(() => { topluIslemiSifirla(); okumaHacminiSifirla(); });

test('dosya indirmesi sayılır: eşiği aşan kişiye engel kipinde de yalnız kayıt; ön izleme karesi ve küçük resim sayılmaz', async () => {
  topluIslemiKur('engelle', null);
  const app = kur([dosya('/belgeler/:id/dosya'), dosya('/cizimler/:id/onizleme/:kare'), dosya('/cizimler/kucuk-resim/:id/:kare')]);
  for (let i = 0; i < TOPLU_INDIRME.esik + 5; i += 1) {
    assert.equal((await app.inject({ method: 'GET', url: `/api/cizimler/${String(i)}/onizleme/1` })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: `/api/cizimler/kucuk-resim/${String(i)}/1` })).statusCode, 200);
  }
  assert.deepEqual(topluIslemAsimlariniBosalt(), []);
  for (let i = 0; i < TOPLU_INDIRME.esik + 1; i += 1) {
    assert.equal((await app.inject({ method: 'GET', url: `/api/belgeler/${String(i)}/dosya` })).statusCode, 200);
  }
  assert.deepEqual(topluIslemAsimlariniBosalt().map((a) => [a.tur, a.kip, a.kisiId, a.sayi]), [['indirme', 'kaydet', 2, TOPLU_INDIRME.esik + 1]]);
  // İndirme durdurulmaz.
  assert.equal((await app.inject({ method: 'GET', url: '/api/belgeler/x/dosya' })).statusCode, 200);
});

test('okuma hacmi: kişinin başarılı okuması sayılır, reddedilen ve yazma sayılmaz; kapalıyken sayılmaz', async () => {
  const app = kur([okuma, ret, yazma]);
  assert.equal((await app.inject({ method: 'GET', url: '/api/liste' })).statusCode, 200);
  assert.deepEqual(okumaHacimleri(), []);
  okumaHacminiKur(true);
  for (let i = 0; i < 3; i += 1) assert.equal((await app.inject({ method: 'GET', url: '/api/liste' })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/api/yasak' })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/liste/ekle', payload: {} })).statusCode, 200);
  assert.deepEqual(okumaHacimleri(), [{ kisiId: 2, sayi: 3 }]);
});
