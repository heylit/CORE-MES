import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { elleninYeri, girisinKusuru, urunHedefi, yetisilecekRed } from './urun-hesabi-kurallar.ts';

const b = (n: number): bigint => BigInt(n) * 1000n;
const hedef = (hepsi: number, bekleyen: number, red: number) => ({ hepsi: b(hepsi), bekleyen: b(bekleyen), red: b(red) });

describe('5494 ürünün kırmızısı ve bekleyeni (saf)', () => {
  test('hedef sayılanın hepsidir; stoğa giriş sınırlıysa yalnız yansıyanın, önce reddedilmişi', () => {
    const sayilan = [{ hal: 'serbest', adet: 5, fazla: false }, { hal: 'bekleyen', adet: 2, fazla: false }, { hal: 'red', adet: 3, fazla: false }] as const;
    assert.deepEqual(urunHedefi(sayilan, null), hedef(10, 2, 3));
    assert.deepEqual(urunHedefi(sayilan, b(4)), hedef(4, 1, 3));
    assert.deepEqual(urunHedefi([], null), hedef(0, 0, 0));
  });
  test('giriş yalnız eksik kalan reddi ve bekleyeni alır; sayılandan çoğunu almaz, sıfırdan aza inmez', () => {
    for (const [fark, h, yazilmisRed, bekleyenDuran, red, bekleyen] of [
      [10, hedef(10, 0, 4), 0, 0, 4, 0], [10, hedef(20, 3, 4), 4, 1, 0, 2], [3, hedef(20, 5, 8), 1, 0, 3, 0], [5, hedef(20, 5, 8), 5, 0, 3, 2], [5, hedef(20, 1, 2), 6, 4, 0, 0],
    ] as const) assert.deepEqual(girisinKusuru(b(fark), h, { yazilmisRed: b(yazilmisRed), bekleyenDuran: b(bekleyenDuran) }), { red: b(red), bekleyen: b(bekleyen) });
  });
  test('elle sonuca bağlanan ya beklemenin ya reddin yerine geçer, ikisinin birden değil', () => {
    const hedef = (bekleyen: bigint) => ({ hepsi: 7n, red: 6n, bekleyen });
    assert.deepEqual(elleninYeri({ red: 1n, bekleyen: 1n }, hedef(1n), 0n), { red: 0n, bekleyen: 1n });
    assert.deepEqual(elleninYeri({ red: 2n, bekleyen: 3n }, hedef(4n), 3n), { red: 1n, bekleyen: 1n });
    assert.deepEqual(elleninYeri({ red: 2n, bekleyen: 0n }, hedef(0n), 1n), { red: 2n, bekleyen: 0n });
    // Kırmızıdan beklere dönen (eksi), yazılmış redden düşer.
    assert.deepEqual(elleninYeri({ red: -2n, bekleyen: 0n }, hedef(2n), 2n), { red: -2n, bekleyen: 0n });
  });
  test('geç gelen red serbestten alınır; yetmeyenin yoldaki kadarı ayrıca bildirilir', () => {
    for (const [red, yazilmisRed, serbest, yolda, cevrilecek, kalan] of [[4, 0, 10, 5, 4, 0], [4, 1, 2, 5, 2, 1], [4, 1, 0, 1, 0, 1], [4, 4, 10, 5, 0, 0], [2, 4, 10, 5, 0, 0], [4, 0, -3, 0, 0, 0]] as const) {
      assert.deepEqual(yetisilecekRed(hedef(20, 0, red), { yazilmisRed: b(yazilmisRed), serbest: b(serbest), yolda: b(yolda) }), { cevrilecek: b(cevrilecek), yolda: b(kalan) });
    }
  });
});
