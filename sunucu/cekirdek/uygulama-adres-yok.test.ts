import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { ISTEK_SINIRI, istekSiniriAsimlariniBosalt, istekSiniriniKapiyaKur, istekSiniriniKur, istekSiniriniSifirla } from './istek-siniri.ts';
import { retOlaylariniBosalt } from './red-kaydi.ts';
import type { Kimlik } from './uc.ts';
import { hataYonetiminiKur } from './uygulama.ts';

// Var olmayan adres (4119 N2 a): kimlik yalnız çerezli istekte çözülür; çözülen kişi ret kaydına ve istek sınırının kişi
// sayacına geçer; çözüm hatası isteği oturumsuz bırakır.
let cagri = 0;
const kimlik: Kimlik = async (istek) => {
  cagri += 1;
  if (istek.headers.cookie === 'tmiv2_oturum=hata') throw new Error('vt yok');
  return istek.headers.cookie === 'tmiv2_oturum=gecerli' ? { id: 5, ad: 'ORN-Kisi', islemler: [] } : null;
};

function kur(): FastifyInstance {
  const app = Fastify();
  istekSiniriniKapiyaKur(app);
  hataYonetiminiKur(app, kimlik);
  return app;
}

const iste = (app: FastifyInstance, url: string, cerez?: string) =>
  app.inject({ method: 'GET', url, remoteAddress: '10.0.0.9', ...(cerez === undefined ? {} : { headers: { cookie: cerez } }) });

afterEach(() => {
  cagri = 0;
  istekSiniriniSifirla();
  retOlaylariniBosalt();
});

test('çerezsiz istek kimlik çözmez, kişisiz yazılır; çözüm hatası 404 ve kişisiz', async () => {
  const app = kur();
  retOlaylariniBosalt();
  assert.equal((await iste(app, '/api/yok-1')).statusCode, 404);
  assert.equal(cagri, 0);
  assert.equal((await iste(app, '/api/yok-2', 'tmiv2_oturum=hata')).statusCode, 404);
  assert.equal(cagri, 1);
  assert.deepEqual(retOlaylariniBosalt().olaylar.map((o) => [o.neden, o.kisiId, o.yol]), [['adres-yok', null, '/yok-1'], ['adres-yok', null, '/yok-2']]);
  await app.close();
});

test('oturumlu kişinin 404\'ü kişisiyle yazılır ve istek sınırında kişi anahtarıyla sayılır', async () => {
  istekSiniriniKur('kaydet', []);
  const app = kur();
  retOlaylariniBosalt();
  for (let i = 0; i <= ISTEK_SINIRI.esik; i += 1) await iste(app, `/api/eski-${String(i % 3)}`, 'tmiv2_oturum=gecerli');
  assert.deepEqual(retOlaylariniBosalt().olaylar.slice(0, 1).map((o) => [o.neden, o.kisiId]), [['adres-yok', 5]]);
  assert.deepEqual(istekSiniriAsimlariniBosalt().map((a) => [a.kip, a.kisiId, a.ip]), [['kaydet', 5, '10.0.0.9']]);
  await app.close();
});
