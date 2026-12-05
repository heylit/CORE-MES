import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gizli } from '#paylasilan/gizli.ts';
import type { Db, Veritabani } from './db.ts';
import { cakisma, kapsamDisi, mesgul, onayGerekli, UygulamaHatasi } from './hata.ts';
import { uc, uclariKaydet } from './uc.ts';
import type { RetGirdisi, RetYaz, Uc } from './uc.ts';
import { hataYonetiminiKur } from './uygulama.ts';

// Ret kancası (4218 madde 2 a): reddedilen yazma komutu geri alınır, ret ayrı transaction'da kancaya gider.
const yazilanlar: string[] = [];
const kayitliDb = (etiket: string): Db => ({
  sorgu: async <T>(sql: string): Promise<T[]> => { yazilanlar.push(`${etiket}:${sql}`); return []; },
  tek: async <T>(): Promise<T | null> => null,
});
let txSayisi = 0;
const vt: Veritabani = {
  ...kayitliDb('dis'),
  tx: (is) => { txSayisi += 1; return is(kayitliDb(`tx${txSayisi}`)); },
  okumaTx: (is) => is(kayitliDb('okuma')),
  kapat: async () => undefined,
};

function kur(uclar: readonly Uc[], retYaz: RetYaz | undefined): FastifyInstance {
  const app = Fastify();
  hataYonetiminiKur(app);
  uclariKaydet(app, uclar, {
    vt, modul: 'uretim-emirleri', kimlik: async () => ({ id: 7, ad: 'deneme', islemler: [] }), ...(retYaz === undefined ? {} : { retYaz }),
  });
  return app;
}

const hatalar: Record<string, () => UygulamaHatasi> = {
  cakisma: () => cakisma('Adım başlamadan bitirilemez.'),
  kapsam: () => kapsamDisi(),
  onay: () => onayGerekli('Emin misiniz?'),
  mesgul: () => mesgul(),
  kalir: () => new UygulamaHatasi('GECERSIZ', 'Hatalı deneme sayıldı.', { yazilarKalir: true, alan: 'pin' }),
};

// Benzersizlik kısıtının ham PostgreSQL hatası: cevaba ve kayda hata yöneticisiyle aynı çeviriyle girer.
const tekilIhlali = (): Error => Object.assign(new pg.DatabaseError('duplicate key value violates unique constraint', 0, 'error'), {
  code: '23505', constraint: 'deneme_tekil', table: 'deneme',
});

const komut = uc({
  yontem: 'POST', yol: '/adimli-emirler/:id/bitir', yetki: 'oturum', sahiplik: 'yok',
  parametre: z.object({ id: z.coerce.number<number>().int() }),
  govde: z.object({ hata: z.string(), pin: gizli(z.string()), isEmriId: z.number().int() }),
  cevap: z.object({ tamam: z.boolean() }),
  isle: async ({ db, govde }) => {
    await db.sorgu('INSERT INTO deneme_yazisi DEFAULT VALUES');
    const hata = hatalar[govde.hata];
    if (hata !== undefined) throw hata();
    if (govde.hata === 'kisit') throw tekilIhlali();
    return { tamam: true };
  },
});

const okuma = uc({
  yontem: 'GET', yol: '/adimli-emirler/:id', yetki: 'oturum', sahiplik: 'yok',
  parametre: z.object({ id: z.coerce.number<number>().int() }), cevap: z.object({ tamam: z.boolean() }),
  isle: () => { throw cakisma('Okuma reddi.'); },
});

const gonder = (app: FastifyInstance, hata: string) => app.inject({
  method: 'POST', url: '/api/adimli-emirler/12/bitir', payload: { hata, pin: '1234', isEmriId: 34 },
});

test('reddedilen yazma komutu kancaya kişi, modül, yol kalıbı, kod ve gizlisi maskeli gövdeyle ayrı transaction\'da gider', async () => {
  const girdiler: RetGirdisi[] = [];
  const app = kur([komut], async (db, girdi) => { girdiler.push(girdi); await db.sorgu('INSERT INTO ret'); });
  yazilanlar.length = 0;
  const cevap = await gonder(app, 'cakisma');
  assert.equal(cevap.statusCode, 409);
  assert.equal(cevap.json().mesaj, 'Adım başlamadan bitirilemez.');
  assert.deepEqual(girdiler, [{
    kisiId: 7, modul: 'uretim-emirleri', yontem: 'POST', yol: '/adimli-emirler/:id/bitir', kod: 'CAKISMA',
    ileti: 'Adım başlamadan bitirilemez.', alan: null, parametre: { id: 12 }, govde: { hata: 'cakisma', pin: '[gizli]', isEmriId: 34 },
  }]);
  // Komutun yazısı ve ret ayrı transaction'lardadır: ret, geri alınan transaction'a yazılmaz.
  const komutTx = yazilanlar.find((s) => s.endsWith('deneme_yazisi DEFAULT VALUES'))?.split(':')[0];
  const retTx = yazilanlar.find((s) => s.endsWith('INSERT INTO ret'))?.split(':')[0];
  assert.ok(komutTx !== undefined && retTx !== undefined && komutTx !== retTx, yazilanlar.join('\n'));
});

test('yazıları kalan ret ve işleyicinin kapsam reddi de yazılır; alan taşınır', async () => {
  const girdiler: RetGirdisi[] = [];
  const app = kur([komut], async (_db, girdi) => { girdiler.push(girdi); });
  assert.equal((await gonder(app, 'kalir')).statusCode, 422);
  assert.equal((await gonder(app, 'kapsam')).statusCode, 403);
  assert.deepEqual(girdiler.map((g) => [g.kod, g.alan]), [['GECERSIZ', 'pin'], ['YETKI_YOK', null]]);
});

test('veritabanı kısıtının reddi cevaptaki çeviriyle yazılır', async () => {
  const girdiler: RetGirdisi[] = [];
  const app = kur([komut], async (_db, girdi) => { girdiler.push(girdi); });
  const cevap = await gonder(app, 'kisit');
  assert.equal(cevap.statusCode, 409);
  assert.deepEqual(girdiler.map((g) => [g.kod, g.ileti]), [['CAKISMA', cevap.json().mesaj]]);
});

test('onay sorusu, doluluk, başarılı komut ve okuma reddi kancaya gitmez', async () => {
  const girdiler: RetGirdisi[] = [];
  const app = kur([komut, okuma], async (_db, girdi) => { girdiler.push(girdi); });
  assert.equal((await gonder(app, 'onay')).statusCode, 409);
  assert.equal((await gonder(app, 'mesgul')).statusCode, 503);
  assert.equal((await gonder(app, 'yok')).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/api/adimli-emirler/12' })).statusCode, 409);
  assert.deepEqual(girdiler, []);
});

test('ret kaydı yazılamasa da kişi asıl reddi alır', async () => {
  const app = kur([komut], async () => { throw new Error('tablo yok'); });
  const cevap = await gonder(app, 'cakisma');
  assert.equal(cevap.statusCode, 409);
  assert.equal(cevap.json().mesaj, 'Adım başlamadan bitirilemez.');
});

test('kancasız kurulumda ret eskisi gibi döner', async () => {
  const app = kur([komut], undefined);
  assert.equal((await gonder(app, 'cakisma')).statusCode, 409);
});
