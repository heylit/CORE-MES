import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { sunucuTestMi } from './cihaz-gorunumu.ts';
import { acilmamaNedeni, gorunenAlandaMi, olc } from './olcum.ts';

// Ölçünün kendisi örnek sayfalarla, telefon benzetiminde sınanır: kör ölçü bütün turu sessizce yeşil gösterir.
// Tarayıcı ve openssl istediği için birim testlerle değil, her turdan önce koşar.
let sayfa: Page;
test.beforeEach(async ({ browser }) => {
  sayfa = await (await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })).newPage();
});
test.afterEach(async () => { await sayfa.context().close(); });

const ciz = (govde: string) => sayfa.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}button{height:48px;width:120px}</style>${govde}`);
const TEMIZ = { tasma: 0, ustUste: [], asili: [], seritAltinda: 0, kucuk: 0 };

test('düzgün sayfa temizdir; sayfanın, ana içeriğin ve açık pencerenin taşması ayrı ayrı yakalanır', async () => {
  await ciz('<main class="tc-kabuk-icerik"><button>Kaydet</button></main>');
  assert.deepEqual(await olc(sayfa), TEMIZ);
  await ciz('<div style="width:500px;height:10px"></div>');
  assert.equal((await olc(sayfa)).tasma, 140);
  await ciz('<main class="tc-kabuk-icerik" style="overflow:auto"><div style="width:450px;height:10px"></div></main>');
  assert.equal((await olc(sayfa)).tasma, 90);
  await ciz('<div role="dialog" style="position:fixed;inset:0"><div class="tc-pencere-govde" style="overflow:auto"><div style="width:600px;height:10px"></div></div></div>');
  assert.equal((await olc(sayfa)).tasma, 240);
});

test('üst üste düğme, asılı düğme ve küçük hedef yakalanır; görünmeyen ve geçici olan sayılmaz', async () => {
  const ust = (ek: string) => `<main class="tc-kabuk-icerik"><button>Bir</button><div ${ek}><button style="position:relative;top:-24px">İki</button></div></main>`;
  await ciz(ust(''));
  assert.deepEqual((await olc(sayfa)).ustUste, ['Bir x İki']);
  await ciz(ust('role="status"'));
  assert.deepEqual((await olc(sayfa)).ustUste, []);
  await ciz(ust('style="opacity:0"'));
  assert.deepEqual((await olc(sayfa)).ustUste, []);
  const pencere = (alt: number) => `<div role="dialog" style="position:fixed;inset:0;overflow:auto"><div style="height:560px"></div><input aria-label="Miktar" style="height:120px;width:300px"><div style="position:fixed;left:0;right:0;bottom:${String(alt)}px"><button>Kabul et</button></div></div>`;
  await ciz(pencere(40));
  assert.deepEqual((await olc(sayfa)).asili, ['Kabul et > Miktar']);
  await ciz(pencere(0));
  assert.deepEqual((await olc(sayfa)).asili, []);
  await ciz('<button style="height:20px">Küçük</button>');
  assert.equal((await olc(sayfa)).kucuk, 1);
});

test('widget şeridi yalnız kaydırınca da altından çıkmayan alanda kusurdur; öteki sabit düğmede kaydırmaya bakılmaz', async () => {
  const serit = (sinif: string) => `<div class="${sinif}" style="position:fixed;left:16px;bottom:16px"><button>Şeridi taşı</button><button>Aç</button></div>`;
  const alan = '<input aria-label="Miktar" style="display:block;height:48px;width:300px">';
  const bos = (boy: number) => `<div style="height:${String(boy)}px"></div>`;
  const ana = (ic: string, kayar: boolean) => `<main class="tc-kabuk-icerik" style="height:740px;overflow:${kayar ? 'auto' : 'hidden'}">${ic}</main>`;
  const olculen = async (govde: string) => { await ciz(govde); const o = await olc(sayfa); return o.seritAltinda === 0 ? o.asili : [...o.asili, o.seritAltinda]; };
  // Alan her durumda açılışta şeridin altındadır (676-724).
  assert.deepEqual(await olculen(ana(bos(676) + alan + bos(400), true) + serit('tc-wg-serit')), [1], 'sayfa kayar, alan çıkar');
  assert.deepEqual(await olculen(ana(bos(676) + alan, false) + serit('tc-wg-serit')), ['Widget şeridi > Miktar'], 'sayfa kaymaz');
  assert.deepEqual(await olculen(ana(bos(676) + alan + bos(20), true) + serit('tc-wg-serit')), ['Widget şeridi > Miktar'], 'alan sayfanın sonunda, şeride yer bırakılmamış');
  const yapiskan = '<div style="position:sticky;bottom:16px"><button>Kaydet</button></div>';
  assert.deepEqual(await olculen(ana(bos(1100) + yapiskan + bos(400), true) + serit('tc-wg-serit')), ['Widget şeridi > Kaydet'], 'alta yapışan düğme kaydırınca da yerinde kalır');
  const kutu = (son: number) => ana(`<div id="kutu" style="height:740px;overflow:auto">${bos(676)}${alan}${bos(son)}</div>`, false) + serit('tc-wg-serit');
  assert.deepEqual(await olculen(kutu(400)), [1], 'yalnız içteki kap kayar');
  assert.deepEqual(await olculen(kutu(20)), ['Widget şeridi > Miktar'], 'içteki kabın sonunda yer yok');
  const gizli = `<div style="height:740px;overflow:hidden">${bos(676)}${alan}${bos(400)}</div>`;
  assert.deepEqual(await olculen(ana(bos(676) + alan + bos(400), false) + serit('tc-wg-serit')), ['Widget şeridi > Miktar'], 'ana alan taşanı gizler, kişi kaydıramaz');
  assert.deepEqual(await olculen(ana(gizli, true) + serit('tc-wg-serit')), ['Widget şeridi > Miktar'], 'iç kutu taşanı gizler');
  assert.deepEqual(await olculen(`<style>body{height:740px;overflow:hidden}</style>${bos(676)}${alan}${bos(400)}${serit('tc-wg-serit')}`), ['Widget şeridi > Miktar'], 'gövde taşanı gizler');
  assert.deepEqual(await olculen(`${bos(676)}${alan}${bos(400)}${serit('tc-wg-serit')}`), [1], 'gövde kayar');
  await ciz(kutu(400));
  await sayfa.evaluate(() => { document.querySelector('#kutu')!.scrollTop = 8; });
  await olc(sayfa);
  assert.equal(await sayfa.evaluate(() => document.querySelector('#kutu')!.scrollTop), 8, 'ölçüm sayfayı bulduğu yerde bırakır');
  assert.deepEqual(await olculen(ana(bos(676) + alan + bos(400), true) + serit('baska')), ['Şeridi taşı > Miktar', 'Aç > Miktar'], 'öteki sabit düğme');
});

test('yapışık sütunun altına kayan düğme yalnız kap kaymıyorsa üst üste sayılır', async () => {
  const tablo = (en: number) => `<main class="tc-kabuk-icerik"><div style="overflow:auto;width:300px"><div style="display:flex;width:${String(en)}px"><button style="flex:none;margin-left:120px">Birim</button><div style="position:sticky;right:0;margin-left:-60px"><button>İşlemler</button></div></div></div></main>`;
  await ciz(tablo(300));
  assert.deepEqual((await olc(sayfa)).ustUste, ['Birim x İşlemler']);
  await ciz(tablo(500));
  assert.deepEqual((await olc(sayfa)).ustUste, []);
});

test('kaydırmadan görünen ve örtülmeyen öğe görünür sayılır', async () => {
  await ciz('<b id="a">5</b><div style="height:900px"></div><b id="b">6</b>');
  assert.deepEqual([await gorunenAlandaMi(sayfa, '#a'), await gorunenAlandaMi(sayfa, '#b'), await gorunenAlandaMi(sayfa, '#yok')], [true, false, false]);
  await ciz('<b id="a">5</b><div style="position:fixed;inset:0;background:#fff"></div>');
  assert.equal(await gorunenAlandaMi(sayfa, '#a'), false);
});

test('yetki yok, sayfa yok, hata kutusu ve boş içerik açılmış sayılmaz', async () => {
  const ana = (ic: string) => ciz(`<main class="tc-kabuk-icerik">${ic}</main>`);
  for (const [ic, neden] of [['<h2>Yetkiniz yok</h2>', /Yetkiniz yok/], ['<h2>Sayfa bulunamadı</h2>', /Sayfa bulunamadı/], ['<h2>Stok</h2><div class="tc-durum-hata">Veri alınamadı</div>', /Veri alınamadı/], ['', /boş/]] as const) {
    await ana(ic);
    assert.match(await acilmamaNedeni(sayfa) ?? '', neden);
  }
  await ciz('<p>giriş</p>');
  assert.match(await acilmamaNedeni(sayfa) ?? '', /çizilmedi/);
  await ana('<h2>Stok</h2><p>Henüz kayıt yok</p>');
  assert.equal(await acilmamaNedeni(sayfa), null);
});

test('uygulama HTTPS konuşuyorsa kapı yalnız verilen sertifikaya güvenir', async () => {
  const klasor = mkdtempSync(join(tmpdir(), 'cihaz-'));
  const uret = (ad: string): { key: Buffer; cert: Buffer } => {
    const [key, cert] = [join(klasor, `${ad}.key`), join(klasor, `${ad}.crt`)];
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', `/CN=${ad}`, '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
    return { key: readFileSync(key), cert: readFileSync(cert) };
  };
  const [kendi, baska] = [uret('kendi'), uret('baska')];
  const uygulama = createServer(kendi, (_i, c) => { c.end(JSON.stringify({ ortam: 'test' })); });
  const port = await new Promise<number>((c) => { uygulama.listen(0, '127.0.0.1', () => { c((uygulama.address() as AddressInfo).port); }); });
  try {
    await sunucuTestMi({ port, sertifika: kendi.cert }, new Map());
    await assert.rejects(sunucuTestMi({ port, sertifika: baska.cert }, new Map()), /certificate/);
    await assert.rejects(sunucuTestMi({ port }, new Map()));
  } finally {
    uygulama.close();
    rmSync(klasor, { recursive: true });
  }
});
