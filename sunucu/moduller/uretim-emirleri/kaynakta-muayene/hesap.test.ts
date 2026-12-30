import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { muayeneHesabi, type MuayeneOlayi } from './kurallar.ts';

// 5526 (kabul 31): firmadaki parçanın muayene hesabı olayların sırasıyla yürür.
const an = (n: number): string => `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`;
const gidis = (n: number, adet: number): MuayeneOlayi => ({ tur: 'gidis', zaman: an(n), adet });
const karar = (n: number, saglam: number, red: number): MuayeneOlayi => ({ tur: 'karar', zaman: an(n), saglam, red });
const serbest = (n: number, adet: number, tur: 'kabul' | 'yeniden' = 'kabul'): MuayeneOlayi => ({ tur, zaman: an(n), adet });
const donus = (n: number, adet: number, hasar = 0, ret: number | null = null): MuayeneOlayi => ({ tur: 'donus', zaman: an(n), adet, ret, hasar });
const hesap = (tanimli: boolean, ...o: MuayeneOlayi[]) => { const { eksik, ...h } = muayeneHesabi(o, tanimli); return eksik === 0 ? h : { ...h, eksik }; };

describe('kaynağında muayene: firmadaki parçanın hesabı (5526)', () => {
  for (const tanimli of [false, true]) {
    const ad = tanimli ? 'yeni düzen' : 'eski düzen';
    test(`${ad}: hasar muayeneden önce ya da sonra olabilir, bekleyen sırayla bulunur`, () => {
      assert.equal(hesap(tanimli, gidis(1, 3), karar(2, 2, 0), donus(3, 2, 1), gidis(4, 1), karar(5, 1, 0)).bekleyen, 0);
      assert.equal(hesap(tanimli, gidis(1, 3), karar(2, 2, 0), donus(3, 2, 1), gidis(4, 1)).bekleyen, 1);
      assert.equal(hesap(tanimli, gidis(1, 5), karar(2, 3, 0), donus(3, 3, 1), karar(4, 0, 1)).bekleyen, 0);
      assert.equal(hesap(tanimli, gidis(1, 5), karar(2, 3, 0), donus(3, 3, 1)).bekleyen, 1);
    });
    test(`${ad}: onaylanıp hasarlanan parça sonraki kısmın muayenesini eksiltmez`, () => {
      assert.deepEqual(hesap(tanimli, gidis(1, 5), karar(2, 5, 0), donus(3, 4, 1), gidis(4, 8)), { bekleyen: 8, onayli: 0, ret: 0 });
    });
    test(`${ad}: saati karardan önce yazılmış dönüş hesabı bozmaz`, () => {
      assert.deepEqual(hesap(tanimli, gidis(1, 5), donus(2, 3, 2), karar(3, 3, 2), gidis(4, 4)).bekleyen, 4);
    });
    test(`${ad}: gidiş azaltılıp yeniden gönderilince verilmiş karar yeni gidenin yerine sayılır`, () => {
      const o = [gidis(1, 5), karar(2, 5, 0), gidis(3, -2)];
      assert.deepEqual(hesap(tanimli, ...o), { bekleyen: 0, onayli: 5, ret: 0, eksik: 2 });
      assert.equal(hesap(tanimli, ...o, gidis(4, 2)).bekleyen, 0);
      assert.equal(hesap(tanimli, ...o, gidis(4, 3)).bekleyen, 1);
    });
  }
  test('hasar: eski düzende önce retten, yeni düzende önce kabul edilenden düşer', () => {
    const o = [gidis(1, 5), karar(2, 3, 2), donus(3, 0, 2)];
    assert.deepEqual(hesap(false, ...o), { bekleyen: 0, onayli: 3, ret: 0 });
    assert.deepEqual(hesap(true, ...o), { bekleyen: 0, onayli: 1, ret: 2 });
  });
  test('ret ayrı döner; "kullan" kararıyla serbest kalan ret kabul edilene geçer', () => {
    assert.deepEqual(hesap(true, gidis(1, 5), karar(2, 3, 2), donus(3, 4, 0, 1)), { bekleyen: 0, onayli: 0, ret: 1 });
    assert.deepEqual(hesap(true, gidis(1, 5), karar(2, 3, 2), serbest(3, 2), donus(4, 5, 0, 0)), { bekleyen: 0, onayli: 0, ret: 0 });
    assert.deepEqual(hesap(true, gidis(1, 5), karar(2, 3, 2), serbest(3, 2, 'yeniden')), { bekleyen: 2, onayli: 3, ret: 0 });
    assert.deepEqual(hesap(true, gidis(1, 5), karar(2, 3, 2), donus(3, 5)), { bekleyen: 0, onayli: 0, ret: 0 });
  });
});
