import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import {
  ISTEK_SINIRI, istekSay, istekSiniriAdresDurdurulduMu, istekSiniriAsimlariniBosalt, istekSiniriDurdurmaSayisi, istekSiniriDurdurmasiniKaldir,
  istekSiniriKisiDurdurulduMu, istekSiniriniKur, istekSiniriniSifirla,
} from './istek-siniri.ts';

const T0 = 1_000_000;
const say = (adet: number, kisiId: number | null, ip: string | null, simdi = T0): void => {
  for (let i = 0; i < adet; i += 1) istekSay(kisiId, ip, simdi);
};

describe('istek sınırı (4119 a kural 4)', () => {
  afterEach(() => { istekSiniriniSifirla(); });

  test('kapalı kip saymaz', () => {
    istekSiniriniKur('kapali', []);
    say(ISTEK_SINIRI.esik + 5, null, '10.0.0.1');
    assert.deepEqual(istekSiniriAsimlariniBosalt(), []);
  });

  test('yalnız kaydet: eşiği aşan anahtar pencere başına bir aşım yazar, durdurulmaz; yeni pencere baştan sayar', () => {
    istekSiniriniKur('kaydet', []);
    say(ISTEK_SINIRI.esik, null, '10.0.0.1');
    assert.deepEqual(istekSiniriAsimlariniBosalt(), []);
    say(3, null, '10.0.0.1');
    const asimlar = istekSiniriAsimlariniBosalt();
    assert.deepEqual(asimlar.map((a) => [a.kip, a.ip, a.kisiId, a.sayi]), [['kaydet', '10.0.0.1', null, ISTEK_SINIRI.esik + 1]]);
    assert.equal(istekSiniriAdresDurdurulduMu('10.0.0.1', T0), false);
    say(ISTEK_SINIRI.esik, null, '10.0.0.1', T0 + ISTEK_SINIRI.pencereMs);
    assert.deepEqual(istekSiniriAsimlariniBosalt(), []);
  });

  test('engelle: aşan kişi ceza süresince durur, süre bitince geçer; kaldırma hemen açar', () => {
    istekSiniriniKur('engelle', []);
    say(ISTEK_SINIRI.esik + 1, 7, '10.0.0.2');
    assert.equal(istekSiniriKisiDurdurulduMu(7, T0), true);
    assert.equal(istekSiniriKisiDurdurulduMu(8, T0), false);
    // Kişili aşım adresi durdurmaz: aynı adresteki başka kişi etkilenmez.
    assert.equal(istekSiniriAdresDurdurulduMu('10.0.0.2', T0), false);
    assert.equal(istekSiniriKisiDurdurulduMu(7, T0 + ISTEK_SINIRI.cezaMs), false);
    say(ISTEK_SINIRI.esik + 1, null, '10.0.0.3');
    assert.equal(istekSiniriAdresDurdurulduMu('10.0.0.3', T0), true);
    istekSiniriDurdurmasiniKaldir({ kisiId: null, ip: '10.0.0.3' });
    assert.equal(istekSiniriAdresDurdurulduMu('10.0.0.3', T0), false);
  });

  test('anahtar önce kişidir: adres değişse de aynı kişinin sayacı sürer (4119 eki 3)', () => {
    istekSiniriniKur('kaydet', []);
    say(ISTEK_SINIRI.esik / 2, 7, '10.0.0.4');
    say(ISTEK_SINIRI.esik / 2 + 1, 7, '10.0.0.5');
    assert.deepEqual(istekSiniriAsimlariniBosalt().map((a) => a.kisiId), [7]);
  });

  test('kişisiz istekte sunucu ve vekil adresi sayılmaz; kişili istek o adresten de sayılır', () => {
    istekSiniriniKur('engelle', ['127.0.0.1', '10.9.9.9']);
    say(ISTEK_SINIRI.esik + 1, null, '10.9.9.9');
    assert.equal(istekSiniriAdresDurdurulduMu('10.9.9.9', T0), false);
    say(ISTEK_SINIRI.esik + 1, 9, '10.9.9.9');
    assert.equal(istekSiniriKisiDurdurulduMu(9, T0), true);
  });

  test('sabit pencere: dakika dolunca sayaç sıfırlanır; aynı pencerede eşiği aşan yine yazılır', () => {
    istekSiniriniKur('kaydet', []);
    say(ISTEK_SINIRI.esik, null, '10.0.0.7');
    say(1, null, '10.0.0.7', T0 + ISTEK_SINIRI.pencereMs);
    assert.deepEqual(istekSiniriAsimlariniBosalt(), []);
    say(ISTEK_SINIRI.esik, null, '10.0.0.7', T0 + ISTEK_SINIRI.pencereMs);
    assert.deepEqual(istekSiniriAsimlariniBosalt(T0).map((a) => a.sayi), [ISTEK_SINIRI.esik + 1]);
  });

  test('süresi geçen durdurma taramada bellekten silinir', () => {
    istekSiniriniKur('engelle', []);
    say(ISTEK_SINIRI.esik + 1, null, '10.0.0.8');
    istekSiniriAsimlariniBosalt(T0);
    assert.equal(istekSiniriDurdurmaSayisi(), 1);
    istekSiniriAsimlariniBosalt(T0 + ISTEK_SINIRI.cezaMs);
    assert.equal(istekSiniriDurdurmaSayisi(), 0);
  });

  test('kip engelleden çıkınca durdurmalar kalkar', () => {
    istekSiniriniKur('engelle', []);
    say(ISTEK_SINIRI.esik + 1, null, '10.0.0.6');
    istekSiniriniKur('kaydet', []);
    assert.equal(istekSiniriAdresDurdurulduMu('10.0.0.6', T0), false);
  });
});
