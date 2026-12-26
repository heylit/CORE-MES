import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { SURE_KOVALARI_MS } from '#cekirdek/istek-olcumu.ts';
import { hizFarki, hizSatirlari, ucAnligi, ucFarki, ucOlcusu, yaklasikYuzdelik } from './kurallar.ts';

const DILIM = SURE_KOVALARI_MS.length + 1;
const dilimler = (yerler: Record<number, number>): number[] => Array.from({ length: DILIM }, (_, i) => yerler[i] ?? 0);
const sayac = (yol: string | null, sinif: '2xx' | '4xx' | '5xx', sayi: number, toplamMs: number, kova: number, yontem = 'GET') => ({ yontem, yol, sinif, sayi, toplamMs, kovalar: dilimler({ [kova]: sayi }) });

describe('performans kuralları (5110 D5)', () => {
  test('sınıf sayaçları uç başına birleşir; eşleşmeyen adres, ekran dosyası ve HEAD ölçülmez', () => {
    const a = ucAnligi(
      [sayac('/api/stok/:id', '2xx', 3, 90, 1), sayac('/api/stok/:id', '5xx', 1, 400, 4), sayac(null, '4xx', 9, 9, 0), sayac('/*', '2xx', 9, 9, 0), sayac('/api/stok/:id', '2xx', 9, 9, 0, 'HEAD')],
      [{ yontem: 'GET', yol: '/api/stok/:id', toplamSorgu: 8 }, { yontem: 'GET', yol: null, toplamSorgu: 99 }],
    );
    assert.deepEqual(a, [{ yontem: 'GET', yol: '/stok/:id', istek: 4, toplamMs: 490, dilimler: dilimler({ 1: 3, 4: 1 }), hata: 1, sorgu: 8 }]);
  });

  test('fark yalnız arada istek alan uçlardır', () => {
    const once = ucAnligi([sayac('/api/a', '2xx', 3, 90, 1), sayac('/api/b', '2xx', 1, 5, 0)], []);
    const sonra = ucAnligi([sayac('/api/a', '2xx', 5, 150, 1), sayac('/api/b', '2xx', 1, 5, 0), sayac('/api/c', '2xx', 1, 7, 0)], []);
    assert.deepEqual(ucFarki(once, sonra).map((u) => [u.yol, u.istek, u.toplamMs, u.dilimler[1]]), [['/a', 2, 60, 2], ['/c', 1, 7, 0]]);
    assert.deepEqual(ucFarki(sonra, sonra), []);
  });

  test('yüzdelik dilim sayılarından okunur; ölçü yoksa null, sınırsız dilimde bilinen alt sınır yazılır', () => {
    assert.equal(yaklasikYuzdelik(dilimler({}), 0.95), null);
    // 100 isteğin 95. isteği 100-250 ms diliminin sonundadır.
    assert.equal(yaklasikYuzdelik(dilimler({ 0: 90, 3: 5, 6: 5 }), 0.95), 250);
    assert.equal(yaklasikYuzdelik(dilimler({ 3: 100 }), 0.5), 175);
    assert.equal(yaklasikYuzdelik(dilimler({ [DILIM - 1]: 4 }), 0.95), 60_000);
  });

  test('T18: ekranda 30, uçta 100 ölçü, %50 ve 200 ms sınırlarının iki yanı', () => {
    const o = (sureMs: number | null, sayi = 30, ortalamaMs: number | null = null) => ({ sayi, sureMs, ortalamaMs });
    assert.equal(hizFarki(o(600), o(400)), 'yavas');
    assert.equal(hizFarki(o(599), o(400)), 'ayni', '%50 altında');
    assert.equal(hizFarki(o(399), o(200)), 'ayni', '200 ms altında');
    assert.equal(hizFarki(o(400), o(200)), 'yavas');
    assert.equal(hizFarki(o(600, 29), o(400)), 'az');
    assert.equal(hizFarki(o(600), o(400, 29)), 'az');
    assert.equal(hizFarki(o(600, 99, 60), o(400, 100, 40)), 'az', 'uçta yüz istek aranır');
    assert.equal(hizFarki(o(600, 100, 60), o(400, 100, 40)), 'yavas');
    assert.equal(hizFarki(o(400), o(600)), 'hizli');
    assert.equal(hizFarki(o(600), null), 'yeni');
    assert.equal(hizFarki(o(600), o(null, 0)), 'yeni');
  });

  test('dilim sınırını azıcık geçen uç yavaşladı sayılmaz: ortalama da artmalıdır', () => {
    const t = (sureMs: number, dilim: number) => ucOlcusu({ istek: 100, toplamMs: 100 * sureMs, dilimler: dilimler({ [dilim]: 100 }), hata: 0, sorgu: 250 });
    const [once, sonra] = [t(240, 3), t(260, 4)];
    assert.ok((sonra.sureMs ?? 0) - (once.sureMs ?? 0) >= 200, 'yüzdelik iki kat görünür');
    assert.equal(hizFarki(sonra, once), 'ayni');
    assert.equal(hizFarki(t(480, 4), once), 'yavas');
    assert.equal(once.sorguIstekBasina, 2.5);
  });

  test('yavaşlayan üstte, sonra en çok bekleten; önceki sürümde olmayan kendi satırıyla', () => {
    const olcu = (sureMs: number, sayi = 40) => ({ sayi, sureMs, ortalamaMs: null, sorguIstekBasina: null, hata: 0, terk: 0 });
    const s = hizSatirlari(
      [{ yontem: null, yol: '/a', olcu: olcu(2000) }, { yontem: null, yol: '/b', olcu: olcu(700) }, { yontem: null, yol: '/c', olcu: olcu(3000) }],
      [{ yontem: null, yol: '/a', olcu: olcu(1900) }, { yontem: null, yol: '/b', olcu: olcu(300) }, { yontem: null, yol: '/kalkan', olcu: olcu(1) }],
    );
    assert.deepEqual(s.map((x) => [x.yol, x.fark]), [['/b', 'yavas'], ['/c', 'yeni'], ['/a', 'ayni']]);
  });
});
