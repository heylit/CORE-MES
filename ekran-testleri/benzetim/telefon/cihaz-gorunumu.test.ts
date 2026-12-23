import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createGizli } from 'node:https';
import type { AddressInfo, Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gorunumuAc, sunucuTestMi } from './cihaz-gorunumu.ts';
import { CIHAZLAR } from './cihazlar.ts';
import { adres, cerezleriIsle, cevapBasliklari, istekBasliklari, istekKabulMu, kapiAc } from './kapi.ts';
import { gorunumSayfasi } from './sayfa.ts';

const dinle = (s: Pick<Server, 'listen' | 'address'>): Promise<number> => new Promise((c) => { s.listen(0, '127.0.0.1', () => { c((s.address() as AddressInfo).port); }); });

test('çerez kapıda tutulur: yenisi üstüne yazar, silinen çıkar', () => {
  const kap = new Map([['oturum', 'eski']]);
  cerezleriIsle(kap, ['oturum=a=b; HttpOnly; Path=/', 'gecici=1']);
  assert.deepEqual([...kap], [['oturum', 'a=b'], ['gecici', '1']]);
  cerezleriIsle(kap, ['oturum=; Max-Age=0', 'gecici=1; Max-Age=0']);
  assert.equal(kap.size, 0);
});

test('istek uygulamanın kendi adresinden geliyormuş gibi iletilir; tarayıcının çerezi geçmez', () => {
  const b = istekBasliklari({ host: '127.0.0.1:4201', origin: adres(4201), referer: `${adres(4201)}/stok`, cookie: 'baska=1' }, new Map([['oturum', 'x']]), { port: 4101 });
  assert.deepEqual({ ...b }, { host: '127.0.0.1:4101', origin: adres(4101), referer: `${adres(4101)}/`, cookie: 'oturum=x' });
  assert.equal(istekBasliklari({ cookie: 'baska=1' }, new Map(), { port: 4101 })['cookie'], undefined);
});

test('cevapta oturum çerezi tarayıcıya verilmez; çerçeve izni yalnız görünüm sayfasına açılır, öteki kurallar kalır', () => {
  const b = cevapBasliklari({ 'set-cookie': ['oturum=x'], 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" }, 4200);
  assert.equal(b['set-cookie'], undefined);
  assert.equal(b['content-security-policy'], "default-src 'self'; frame-ancestors http://127.0.0.1:4200");
});

test('reddedilen: başka sitenin ve başka adın isteği oturumu kullanamaz', () => {
  const host = '127.0.0.1:4201';
  assert.equal(istekKabulMu({ host, 'sec-fetch-site': 'same-origin', origin: adres(4201) }, 4201), true);
  assert.equal(istekKabulMu({ host, 'sec-fetch-site': 'same-site', 'sec-fetch-dest': 'iframe' }, 4201), true);
  assert.equal(istekKabulMu({ host: 'kotu.example:4201' }, 4201), false);
  assert.equal(istekKabulMu({ host, origin: 'http://kotu.example' }, 4201), false);
  assert.equal(istekKabulMu({ host, 'sec-fetch-site': 'cross-site' }, 4201), false);
  assert.equal(istekKabulMu({ host, 'sec-fetch-site': 'same-site', 'sec-fetch-dest': 'empty' }, 4201), false);
});

test('iki kapı iki kişidir: aynı sunucuya her biri kendi oturumuyla gider', async (t) => {
  const uygulama = createServer((i, c) => { c.end(i.headers.cookie ?? 'yok'); });
  const hedef = { port: await dinle(uygulama) };
  t.after(() => { uygulama.close(); });
  const oku = async (cerez: string): Promise<string> => {
    const bos = createServer();
    const port = await dinle(bos);
    await new Promise((c) => { bos.close(c); });
    const kapi = kapiAc({ port, hedef, anaPort: 4200, cerezler: new Map([['oturum', cerez]]) });
    await new Promise<void>((c) => { kapi.listen(port, '127.0.0.1', () => { c(); }); });
    t.after(() => { kapi.close(); });
    return await (await fetch(adres(port))).text();
  };
  assert.equal(await oku('operator'), 'oturum=operator');
  assert.equal(await oku('depo'), 'oturum=depo');
});

test('reddedilen: canlı, geliştirme ya da ortamı okunamayan sunucuda açılmaz', async (t) => {
  await assert.rejects(gorunumuAc({ TMIV2_ORTAM: 'canli' }), /canlı olmayan/);
  await assert.rejects(gorunumuAc({ TMIV2_ORTAM: 'gelistirme' }), /TMIV2_ORTAM=test/);
  await assert.rejects(gorunumuAc({ TMIV2_ORTAM: 'test', TMIV2_PG_HOST: '192.0.2.1' }), /bu makinedeki veritabanı/);
  let cevap: unknown = { ortam: 'canli' };
  const sunucu = createServer((_i, c) => { c.statusCode = cevap === null ? 403 : 200; c.end(JSON.stringify(cevap)); });
  const hedef = { port: await dinle(sunucu) };
  t.after(() => { sunucu.close(); });
  await assert.rejects(sunucuTestMi(hedef, new Map()), /ortamı: canli/);
  cevap = null;
  await assert.rejects(sunucuTestMi(hedef, new Map()), /okunamadı/);
  cevap = { ortam: 'test' };
  await sunucuTestMi(hedef, new Map());
});

test('uygulama HTTPS konuşuyorsa kapı yalnız verilen sertifikaya güvenir', async (t) => {
  const klasor = mkdtempSync(join(tmpdir(), 'cihaz-'));
  t.after(() => { rmSync(klasor, { recursive: true }); });
  const uret = (ad: string): { key: Buffer; cert: Buffer } => {
    const [key, cert] = [join(klasor, `${ad}.key`), join(klasor, `${ad}.crt`)];
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', `/CN=${ad}`, '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
    return { key: readFileSync(key), cert: readFileSync(cert) };
  };
  const [kendi, baska] = [uret('kendi'), uret('baska')];
  const uygulama = createGizli(kendi, (_i, c) => { c.end(JSON.stringify({ ortam: 'test' })); });
  t.after(() => { uygulama.close(); });
  const port = await dinle(uygulama);
  await sunucuTestMi({ port, sertifika: kendi.cert }, new Map());
  await assert.rejects(sunucuTestMi({ port, sertifika: baska.cert }, new Map()), /certificate/);
  await assert.rejects(sunucuTestMi({ port }, new Map()));
});

test('sayfa her cihazı kendi kapısı ve boyuyla, dış kaynak olmadan çizer', () => {
  const s = gorunumSayfasi(CIHAZLAR.map((cihaz, n) => ({ cihaz, port: 4201 + n })));
  for (const [n, c] of CIHAZLAR.entries()) assert.ok(s.includes(`width="${String(c.en)}" height="${String(c.boy)}" src="${adres(4201 + n)}${c.yol}"`), c.ad);
  assert.equal(/(?:src|href)="(?!http:\/\/127\.0\.0\.1:)/.test(s), false);
  assert.ok(gorunumSayfasi([{ cihaz: { ...CIHAZLAR[0]!, ad: '<b>' }, port: 1 }]).includes('&#60;b&#62;'));
});
