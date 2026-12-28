import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { Page, Response } from '@playwright/test';
import { EskimisSenaryo, IstekGitmedi, SayiHatasi, sonCevap, sunucuHatasiYaz, tutarOku } from './ekran.ts';
import { gosterimSatiri } from './gosterim-raporcusu.ts';
import { HazirlikHatasi } from './istemci.ts';
import { hatayiYorumla } from './sahne.ts';
import { KISA_TUR } from './senaryolar/liste.ts';
import { sayfadakiAdet } from './terminal.ts';
import { senaryoSec, sinirli } from './tur.ts';

describe('tıklama: hatanın yorumu', () => {
  it('yalnız yanlış sayı "düştü"dür ve beklenenle geleni taşır', () => {
    assert.deepEqual(hatayiYorumla(new SayiHatasi('Sunucuda OP 15', '1', '0')), { sonuc: 'dustu', beklenen: '1', gelen: '0', ileti: 'Sunucuda OP 15' });
  });

  it('bulunamayan düğme, gitmeyen istek ve kurulamayan hazırlık "düştü" sayılmaz, nedenini yazar', () => {
    const oku = (h: unknown): [string, string] => { const k = hatayiYorumla(h); return [k.sonuc, k.ileti]; };
    assert.deepEqual(oku(new EskimisSenaryo('"Bitir" ekranda yok')), ['denenmedi', 'senaryo eskimiş: "Bitir" ekranda yok']);
    assert.deepEqual(oku(new IstekGitmedi('"Bitir" sunucuya istek göndermedi')), ['denenmedi', 'senaryo eskimiş: "Bitir" sunucuya istek göndermedi']);
    assert.deepEqual(oku(new HazirlikHatasi('emir açılmadı')), ['denenmedi', 'hazırlık kurulamadı: emir açılmadı']);
    assert.deepEqual(oku(new TypeError('x')), ['denenmedi', 'senaryo koşamadı: x']);
  });
});

describe('tıklama: malzeme sayfasındaki adet', () => {
  it('eksi, ondalık ve binlik okunur; okunamayan sayı null döner, eksik alan senaryoyu eskitir', () => {
    assert.deepEqual([sayfadakiAdet('Gitti 3\nBurada 1.250', 'Burada'), sayfadakiAdet('burada -12,5 / 60 kg', 'burada')], [1250, -12.5]);
    assert.equal(sayfadakiAdet('Gitti 3\nBurada —', 'Burada'), null);
    assert.throws(() => sayfadakiAdet('Gitti 3', 'Burada'), EskimisSenaryo);
  });
});

describe('tıklama: tutar', () => {
  it('kuruşun yazılmaması fark sayılmaz; okunamayan tutar senaryoyu eskitir', () => {
    assert.deepEqual([tutarOku('t', '1.200'), tutarOku('t', '1.200,00'), tutarOku('t', '99,5')], [1200, 1200, 99.5]);
    assert.throws(() => tutarOku('t', undefined), EskimisSenaryo);
  });
});

describe('tıklama: tur', () => {
  it('kısa tur altı senaryodur; adlar ve adımlar tekildir', () => {
    assert.deepEqual(KISA_TUR.map((s) => s.ad), ['Ö1', 'Ö2', 'Z1', 'Z5', 'Z6', 'Z8']);
    for (const s of KISA_TUR) assert.equal(new Set(s.adimlar).size, s.adimlar.length, s.ad);
  });

  it('süzgeç boşsa hepsi, doluysa yalnız istenenler; bilinmeyen ad sessizce atlanmaz', () => {
    assert.equal(senaryoSec(KISA_TUR, ' ').length, KISA_TUR.length);
    assert.deepEqual(senaryoSec(KISA_TUR, 'z6, Ö1').map((s) => s.ad), ['Ö1', 'Z6']);
    assert.throws(() => senaryoSec(KISA_TUR, 'z6,z99'), /z99/);
  });

  it('süresi dolan iş false döner, hata yutulmaz', async () => {
    assert.equal(await sinirli(new Promise(() => undefined), 10), false);
    assert.equal(await sinirli(Promise.resolve(), 1_000), true);
    await assert.rejects(sinirli(Promise.reject(new Error('patladı')), 1_000), /patladı/);
  });
});

describe('tıklama: ekranın yeniden sorduğu istek', () => {
  const cevap = (durum: number, kimlik?: string): Response => ({
    status: () => durum, url: () => 'http://127.0.0.1/api/orn/1/karar', request: () => ({ method: () => 'POST', headers: () => (kimlik === undefined ? {} : { 'istek-kimligi': kimlik }) }),
  }) as unknown as Response;
  // Sayfaya sırayla gelen cevaplar; tükenince süre dolmuş sayılır.
  const sayfa = (...gelenler: Response[]): Pick<Page, 'waitForResponse'> => ({
    waitForResponse: (uyar: unknown) => {
      for (let x = gelenler.shift(); x !== undefined; x = gelenler.shift()) if ((uyar as (c: Response) => boolean)(x)) return Promise.resolve(x);
      return Promise.reject(new Error('süre doldu'));
    },
  });

  it('meşgul cevabından sonra aynı kimlikle gelen son cevap sayılır; başka isteğin cevabı sayılmaz', async () => {
    const son = cevap(200, 'a');
    assert.equal(await sonCevap('Karar', sayfa(cevap(200, 'b'), cevap(503, 'a'), son), cevap(503, 'a')), son);
    const red = cevap(409, 'a');
    assert.equal(await sonCevap('Karar', sayfa(red), cevap(503, 'a')), red);
  });

  it('ekran yeniden sormazsa 503 kalır; kimliksiz 503 ve öteki cevaplar hiç beklemez', async () => {
    const son = cevap(503, 'a'), kimliksiz = cevap(503), hata = cevap(500, 'a');
    assert.equal(await sonCevap('Karar', sayfa(), son), son);
    assert.equal(await sonCevap('Karar', sayfa(cevap(200)), kimliksiz), kimliksiz);
    assert.equal(await sonCevap('Karar', sayfa(cevap(200, 'a')), hata), hata);
  });

  it('sonuçlanan meşgul cevabı ekran hatası sayılmaz; sonuçlanmayan, kimliksiz ve 500 sayılır', () => {
    const topla = (...c: Response[]): number => { const h: string[] = []; for (const x of c) sunucuHatasiYaz(h, x); return h.length; };
    assert.equal(topla(cevap(503, 'a'), cevap(503, 'a'), cevap(200, 'a')), 0);
    assert.equal(topla(cevap(503, 'a'), cevap(200, 'b')), 1);
    assert.equal(topla(cevap(503), cevap(200)), 1);
    assert.equal(topla(cevap(500, 'a'), cevap(200, 'a')), 1);
  });
});

describe('tıklama: gösterimin rapor satırı', () => {
  const adim = (title: string, hata?: string, duration = 5) => ({ title, category: 'test.step', duration, ...(hata === undefined ? {} : { error: { message: hata } }) });
  const satir = (steps: ReturnType<typeof adim>[], ileti: string, status: 'failed' | 'timedOut' = 'failed') => gosterimSatiri('planlama', { status, duration: 10.4, steps, error: { message: ileti } });

  it('düşen adımı, bekleneni ve geleni yazar; renk kodu ve çağrı dökümü girmez', () => {
    const ileti = '\u001b[31mError: "Kur" adımının hedefi\n\nexpect(locator).toHaveCount(expected) failed\n\nLocator:  getByRole(\'button\')\nExpected: \u001b[32m1\u001b[39m\nReceived: \u001b[31m0\u001b[39m\nTimeout:  10000ms\n\nCall log:\n  - waiting for x';
    const s = satir([adim('Seç'), adim('Kur', ileti)], ileti);
    assert.deepEqual([s.senaryo, s.adim, s.sonuc, s.beklenen, s.gelen, s.sureMs], ['Gösterim: planlama', 'Kur', 'dustu', '1', '0', 10]);
    assert.equal(s.ileti, 'adımın hedefi expect(locator).toHaveCount(expected) failed Locator:  getByRole(\'button\')');
  });

  it('örtülen düğmede örteni başa yazar', () => {
    const ileti = 'TimeoutError: locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for x\n    - <div class="a"></div> intercepts pointer events';
    assert.equal(satir([adim('Kur', ileti)], ileti).ileti, '- <div class="a"></div> intercepts pointer events TimeoutError: locator.click: Timeout 10000ms exceeded.');
  });

  it('süre dolunca süren adımı yazar; adımların önündeki ve ardındaki hata adıma yüklenmez', () => {
    assert.equal(satir([adim('Seç'), adim('Kur', undefined, -1)], 'Test timeout of 180000ms exceeded.', 'timedOut').adim, 'Kur');
    assert.equal(satir([], 'x').adim, 'hazırlık');
    assert.equal(satir([adim('Seç')], 'x').adim, 'son denetim');
  });
});
