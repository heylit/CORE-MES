import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { mesaiDisiGirisiniDenetle, mesaiDisiGirisleriniBosalt, mesaiDisiGirisleriniGeriKoy, mesaiDisiniKur, mesaiDisiniSifirla } from './mesai-disi.ts';

// Tesis saati Europe/Istanbul (UTC+3): 20:00Z tesiste 23:00, 06:00Z tesiste 09:00.
const GECE = Date.UTC(2026, 11, 2, 20, 0);
const GUNDUZ = Date.UTC(2026, 11, 2, 6, 0);
const PENCERE = { baslangicDk: 7 * 60, bitisDk: 19 * 60 };
const ozet = () => mesaiDisiGirisleriniBosalt().map((g) => [g.kip, g.kisiId]);

afterEach(() => { mesaiDisiniSifirla(); });

test('kapalı kip saymaz ve durdurmaz', () => {
  mesaiDisiniKur({ kip: 'kapali', pencere: PENCERE, muafKisiler: [] });
  assert.equal(mesaiDisiGirisiniDenetle(7, GECE), false);
  assert.deepEqual(ozet(), []);
});

test('yalnız kaydet: pencere dışı giriş kayda geçer, durdurulmaz; pencere içi kayda geçmez (tesis saatiyle)', () => {
  mesaiDisiniKur({ kip: 'kaydet', pencere: PENCERE, muafKisiler: [] });
  assert.equal(mesaiDisiGirisiniDenetle(7, GUNDUZ), false);
  assert.equal(mesaiDisiGirisiniDenetle(7, GECE), false);
  assert.deepEqual(ozet(), [['kaydet', 7]]);
});

test('engelle: pencere dışı giriş reddedilir ve kayda geçer; muaf kişi geçer ve sayılmaz', () => {
  mesaiDisiniKur({ kip: 'engelle', pencere: PENCERE, muafKisiler: [8] });
  assert.equal(mesaiDisiGirisiniDenetle(7, GECE), true);
  assert.equal(mesaiDisiGirisiniDenetle(8, GECE), false);
  assert.deepEqual(ozet(), [['engelle', 7]]);
});

test('gece yarısını geçen pencere: 23:00 mesai içidir', () => {
  mesaiDisiniKur({ kip: 'engelle', pencere: { baslangicDk: 22 * 60, bitisDk: 6 * 60 }, muafKisiler: [] });
  assert.equal(mesaiDisiGirisiniDenetle(7, GECE), false);
  assert.equal(mesaiDisiGirisiniDenetle(7, GUNDUZ), true);
});

test('kapalıya alınca tampon boşalır; tur düşünce boşaltılan giriş geri döner', () => {
  mesaiDisiniKur({ kip: 'kaydet', pencere: PENCERE, muafKisiler: [] });
  mesaiDisiGirisiniDenetle(7, GECE);
  const girisler = mesaiDisiGirisleriniBosalt();
  mesaiDisiGirisleriniGeriKoy(girisler);
  assert.deepEqual(ozet(), [['kaydet', 7]]);
  mesaiDisiGirisiniDenetle(7, GECE);
  mesaiDisiniKur({ kip: 'kapali', pencere: null, muafKisiler: [] });
  assert.deepEqual(ozet(), []);
});
