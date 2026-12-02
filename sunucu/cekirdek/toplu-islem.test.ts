import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import {
  TOPLU_INDIRME, TOPLU_SILME, indirmeSay, indirmeSayilirMi, silmeKomutuMu, silmeSay, topluIslemAsimlariniBosalt, topluIslemAsimlariniGeriKoy, topluIslemDurdurmasi, topluIslemDurdurmasiniKaldir, topluIslemEngelleriniKur,
  topluIslemiKur, topluIslemiSifirla,
} from './toplu-islem.ts';

const T0 = 10_000_000;
const DK = 60_000;
const sil = (adet: number, kisiId: number, simdi = T0): void => {
  for (let i = 0; i < adet; i += 1) silmeSay(kisiId, simdi);
};
const ozet = (): Array<[string, number, number, number]> => topluIslemAsimlariniBosalt().map((a) => [a.kip, a.kisiId, a.sayi, a.pencereMs]);

describe('toplu silme sayacı (4119 a kural 5a, eki 4)', () => {
  afterEach(() => { topluIslemiSifirla(); });

  test('silme komutu: DELETE ya da son parçası "sil" ya da "-sil" olan POST; GET ve öbür komutlar değil', () => {
    for (const yol of ['/stok/:id/sil', '/malzeme-arsivi/:kimlik/kalici-sil', '/adimli-emirler/:id/adim-sil']) assert.equal(silmeKomutuMu('POST', yol), true, yol);
    assert.equal(silmeKomutuMu('DELETE', '/x/:id'), true);
    for (const [yontem, yol] of [['GET', '/stok/:id/sil'], ['POST', '/stok/:id/silindi-yap'], ['POST', '/silinenler'], ['PUT', '/x/sil']] as const) {
      assert.equal(silmeKomutuMu(yontem, yol), false, `${yontem} ${yol}`);
    }
  });

  test('kapalı kip saymaz', () => {
    topluIslemiKur('kapali', null);
    sil(TOPLU_SILME.kisa.esik + 5, 7);
    assert.deepEqual(ozet(), []);
  });

  test('kapalıya alınan kural eski sayımı siler: yeniden açılınca sayım sıfırdan başlar', () => {
    topluIslemiKur('kaydet', null);
    sil(TOPLU_SILME.kisa.esik, 7);
    topluIslemiKur('kapali', null);
    topluIslemiKur('kaydet', null);
    sil(TOPLU_SILME.kisa.esik, 7);
    assert.deepEqual(ozet(), []);
  });

  test('yalnız kaydet: eşiği aşan kişi pencerede bir aşım yazar, durdurulmaz', () => {
    topluIslemiKur('kaydet', null);
    sil(TOPLU_SILME.kisa.esik, 7);
    assert.deepEqual(ozet(), []);
    sil(3, 7);
    assert.deepEqual(ozet(), [['kaydet', 7, TOPLU_SILME.kisa.esik + 1, TOPLU_SILME.kisa.pencereMs]]);
    assert.equal(topluIslemDurdurmasi(7, T0), null);
  });

  test('engelle: eşiği aşan kişinin silmesi kodsuz durur, öbür kişi sürer; kod liste kurulunca gelir; kaldırma hemen açar', () => {
    topluIslemiKur('engelle', null);
    sil(TOPLU_SILME.kisa.esik + 1, 7);
    sil(TOPLU_SILME.kisa.esik, 8);
    assert.deepEqual(topluIslemDurdurmasi(7, T0), { kod: null });
    assert.equal(topluIslemDurdurmasi(8, T0), null);
    assert.deepEqual(ozet(), [['engelle', 7, TOPLU_SILME.kisa.esik + 1, TOPLU_SILME.kisa.pencereMs]]);
    topluIslemEngelleriniKur([{ kisiId: 7, bitisMs: T0 + TOPLU_SILME.engelMs, kod: 'G-0001' }]);
    assert.deepEqual(topluIslemDurdurmasi(7, T0 + DK), { kod: 'G-0001' });
    topluIslemDurdurmasiniKaldir(7);
    assert.equal(topluIslemDurdurmasi(7, T0 + DK), null);
  });

  test('tarama turu düşünce boşaltılan aşım tampona döner; durdurma liste kurulurken düşmez (Test1 bilgi notu)', () => {
    topluIslemiKur('engelle', null);
    sil(TOPLU_SILME.kisa.esik + 1, 7);
    const asimlar = topluIslemAsimlariniBosalt();
    topluIslemAsimlariniGeriKoy(asimlar);
    topluIslemEngelleriniKur([]);
    assert.deepEqual(topluIslemDurdurmasi(7, T0), { kod: null });
    assert.deepEqual(ozet(), [['engelle', 7, TOPLU_SILME.kisa.esik + 1, TOPLU_SILME.kisa.pencereMs]]);
  });

  test('engel en çok 24 saat sürer', () => {
    topluIslemiKur('engelle', null);
    sil(TOPLU_SILME.kisa.esik + 1, 7);
    assert.notEqual(topluIslemDurdurmasi(7, T0 + TOPLU_SILME.engelMs - 1), null);
    assert.equal(topluIslemDurdurmasi(7, T0 + TOPLU_SILME.engelMs), null);
  });

  test('son etkin yönetici durdurulmaz; aşımı yalnız kayıt olarak yazılır', () => {
    topluIslemiKur('engelle', 7);
    sil(TOPLU_SILME.kisa.esik + 1, 7);
    assert.equal(topluIslemDurdurmasi(7, T0), null);
    assert.deepEqual(ozet(), [['kaydet', 7, TOPLU_SILME.kisa.esik + 1, TOPLU_SILME.kisa.pencereMs]]);
  });

  test('liste kurulurken henüz yazılmamış durdurma düşmez; yazılmış ama listede olmayan (kaldırılmış) düşer', () => {
    topluIslemiKur('engelle', null);
    sil(TOPLU_SILME.kisa.esik + 1, 7);
    topluIslemAsimlariniBosalt();
    sil(TOPLU_SILME.kisa.esik + 1, 8, T0 + 1);
    topluIslemEngelleriniKur([]);
    assert.equal(topluIslemDurdurmasi(7, T0 + 2), null);
    assert.deepEqual(topluIslemDurdurmasi(8, T0 + 2), { kod: null });
  });

  test('uzun pencere: kısa eşiğin altında yayılan silme 24 saatte ve 7 günde yalnız kaydedilir, engel kipinde de durdurmaz', () => {
    topluIslemiKur('engelle', null);
    // Her 20 dakikada 10 silme: 15 dakikalık pencere eşiğe yaklaşmaz.
    let t = T0;
    let toplam = 0;
    while (toplam <= TOPLU_SILME.uzun[0].esik) {
      sil(10, 7, t);
      toplam += 10;
      t += 20 * DK;
    }
    assert.deepEqual(ozet(), [['kaydet', 7, TOPLU_SILME.uzun[0].esik + 1, TOPLU_SILME.uzun[0].pencereMs]]);
    assert.equal(topluIslemDurdurmasi(7, t), null);
    // Altı gün her gün 50 silme (kısa ve 24 saat eşiğinin altında); yedinci günün ilk silmesi 300'ü geçer.
    topluIslemiSifirla();
    topluIslemiKur('kaydet', null);
    for (let gun = 0; gun < 6; gun += 1) for (let i = 0; i < 50; i += 1) silmeSay(9, T0 + gun * 24 * 60 * DK + i * 20 * DK);
    assert.deepEqual(ozet(), []);
    silmeSay(9, T0 + 6 * 24 * 60 * DK + 23 * 60 * DK);
    assert.deepEqual(ozet(), [['kaydet', 9, TOPLU_SILME.uzun[1].esik + 1, TOPLU_SILME.uzun[1].pencereMs]]);
  });

  test('indirme: kendiliğinden yüklenen, ön izleme, küçük resim, logo ve görsel sayılmaz; öbür dosya sayılır', () => {
    assert.equal(indirmeSayilirMi('/belgeler/:id/dosya', false), true);
    assert.equal(indirmeSayilirMi('/belgeler/:id/dosya', true), false);
    for (const yol of ['/cizimler/:id/onizleme/:kare', '/cizimler/kucuk-resim/:id/:kare', '/kurum-logosu', '/bildirimler/yayinlar/:id/gorsel']) {
      assert.equal(indirmeSayilirMi(yol, false), false, yol);
    }
  });

  test('indirme: 15 dakikada 100\'den çok dosya pencerede bir kayıt; engel kipinde de durdurmaz; pencere dolunca yeniden sayar', () => {
    topluIslemiKur('engelle', null);
    for (let i = 0; i < TOPLU_INDIRME.esik; i += 1) indirmeSay(7, T0);
    assert.deepEqual(ozet(), []);
    for (let i = 0; i < 5; i += 1) indirmeSay(7, T0);
    assert.deepEqual(ozet(), [['kaydet', 7, TOPLU_INDIRME.esik + 1, TOPLU_INDIRME.pencereMs]]);
    assert.equal(topluIslemDurdurmasi(7, T0), null);
    for (let i = 0; i < TOPLU_INDIRME.esik + 1; i += 1) indirmeSay(7, T0 + TOPLU_INDIRME.pencereMs);
    assert.equal(ozet().length, 1);
    topluIslemiKur('kapali', null);
    for (let i = 0; i < TOPLU_INDIRME.esik + 1; i += 1) indirmeSay(8, T0);
    assert.deepEqual(ozet(), []);
  });
});
