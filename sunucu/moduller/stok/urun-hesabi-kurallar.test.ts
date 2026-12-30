import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { elleCevrilen, elleninYeri, girisinKusuru, urunHedefi, yetisilecekRed } from './urun-hesabi-kurallar.ts';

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
  test('5610: elle çevrilenin yerini sonraki kararlar söyler', () => {
    const elle = (zaman: number, cikan: number, kirmizi = cikan) => ({ zaman: BigInt(zaman), cikan: b(cikan), kirmizi: b(kirmizi), onay: false });
    const hareketliOnay = (zaman: number) => ({ ...elle(zaman, 0), onay: true });
    const verilen = (zaman: number, ret: number, onay: number, bitti = true) => ({ zaman: BigInt(zaman), ret: b(ret), onay, bitti });
    for (const [ad, cevrilenler, kararlar, bekleyen, red] of [
      ['karar yok', [elle(1, 3)], [], 3, 3],
      ['karardan sonra çevrilen', [elle(9, 3)], [verilen(5, 0, 3)], 3, 3],
      ['aynı anda', [elle(5, 3)], [verilen(5, 0, 3)], 0, 0],
      ['onay', [elle(1, 3)], [verilen(5, 0, 3)], 0, 0],
      ['ret, sonra onay', [elle(1, 3)], [verilen(5, 3, 0), verilen(9, 0, 2)], 0, 3],
      ['retten fazlası sınırda düşer', [elle(1, 5)], [verilen(5, 3, 0)], 0, 3],
      ['retten fazlası bekleyen sürerken durur', [elle(1, 5)], [verilen(5, 3, 0, false)], 2, 5],
      ['bekleyen sürerken hareketsiz onay', [elle(1, 5)], [verilen(5, 0, 2, false), verilen(9, 3, 0)], 0, 3],
      ['bekleyen sürerken hareketli onay', [elle(1, 5), hareketliOnay(4)], [verilen(5, 0, 2, false), verilen(9, 3, 0)], 0, 0],
      ['önceki onayın hareketi sonrakinin sayılmaz', [hareketliOnay(1), elle(3, 5)], [verilen(2, 0, 1, false), verilen(5, 0, 2, false), verilen(9, 3, 0)], 0, 3],
      ['ne onay ne ret, bekleyen bitti', [elle(1, 4)], [verilen(5, 0, 0)], 0, 0],
      ['kabul edilen', [elle(1, 3, 0)], [], 3, 0],
      ['kırmızıya alınıp kabul edilen', [elle(1, 3), elle(2, 0, -3)], [verilen(5, 3, 0)], 0, 0],
      ['ret yerine geçtikten sonra kabul edilen', [elle(1, 3), elle(7, 0, -3)], [verilen(5, 3, 0)], 0, 3],
      ['yazılmış retten yeniden beklere alınan', [elle(7, -2)], [verilen(5, 4, 0)], 0, -2],
    ] as const) assert.deepEqual(elleCevrilen(cevrilenler, kararlar), { bekleyen: b(bekleyen), red: b(red) }, ad);
  });
});
