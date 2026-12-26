import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { SURE_KOVALARI_MS } from '#cekirdek/istek-olcumu.ts';
import { acilmayanSayfalar, hizFarki, hizSatirlari, kayitSuresi, ucAnligi, ucFarki, ucOlcusu, yaklasikYuzdelik } from './kurallar.ts';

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

describe('hiç açılmayan sayfalar (5203)', () => {
  const sayfa = (yol: string, ana = false) => ({ yol, ad: yol, yer: 'Orn', ana });
  const gunOnce = (gun: number): Date => new Date(SIMDI.getTime() - gun * 86_400_000);
  const SIMDI = new Date('2026-06-15T09:00:00Z');

  test('ayrıntısı açılan sayfa açılmış sayılır; altı açılan ama kendisi açılmayan işaretlenir; bilinmeyen adres bir şey değiştirmez', () => {
    const liste = [sayfa('/a', true), sayfa('/a/x'), sayfa('/a/x/y'), sayfa('/ab', true), sayfa('/c', true)];
    const kalan = (...acilan: string[]) => acilmayanSayfalar(liste, acilan).map((s) => [s.yol, s.altAcik]);
    assert.deepEqual(kalan('/a/:id', '/c'), [['/a/x', false], ['/a/x/y', false], ['/ab', false]]);
    assert.deepEqual(kalan('/a/x/y'), [['/a', true], ['/a/x', true], ['/ab', false], ['/c', false]]);
    assert.deepEqual(kalan('/ab/:id/duzenle'), [['/a', false], ['/a/x', false], ['/a/x/y', false], ['/c', false]]);
    assert.equal(kalan('bilinmeyen ekran', '/', '/yok').length, 5);
  });

  test('90 gün dolmadan süre tamam sayılmaz; dolduktan sonra tatilde açılış olmaması süreyi geri almaz', () => {
    const k = (tablo: number, ilk: number) => kayitSuresi({ tabloAcildi: gunOnce(tablo), ilk: gunOnce(ilk) }, SIMDI, 90);
    assert.deepEqual(k(0, 0), { gun: 0, hedefGun: 90, tamam: false });
    assert.deepEqual(k(89.9, 89.9), { gun: 89, hedefGun: 90, tamam: false });
    assert.deepEqual(k(90, 89.9), { gun: 90, hedefGun: 90, tamam: true });
    assert.equal(k(200, 80).tamam, true);
    // Sıfırdan başlanmış: tablo eski, kayıt yeni.
    assert.deepEqual(k(200, 5), { gun: 5, hedefGun: 90, tamam: false });
  });
});
