// Reddedilen lottan yapılmış ürünün adedi (5838, saf) ve taşınmış alt parçadan kaçının kararını beklediği.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aradaDuran, type AileSarfi, type AileUrunu, lottanUrun } from './lottan-yapilan-kurallar.ts';
import { tasinaninKararsizi } from './ust-ise-karar-kurallar.ts';

const b = (adet: number): bigint => BigInt(adet) * 1000n;
describe('lottanUrun', () => {
  const sarf = (lottan: number, hepsi: number, g: Partial<AileSarfi> = {}): AileSarfi => ({ malzemeId: 1, halden: true, islenen: null, lottan: b(lottan), hepsi: b(hepsi), ...g });
  const urun = (yapilan: number, duran = yapilan, kullanilabilir = duran): AileUrunu => ({ yapilan: b(yapilan), duran: b(duran), kullanilabilir: b(kullanilabilir) });
  test('adet, kısım ve üst sınır', () => {
    assert.deepEqual(lottanUrun([sarf(6, 6)], urun(6)), { adet: 6, enCok: false, stokta: 6, cikmis: 0 });
    assert.deepEqual(lottanUrun([sarf(4, 10)], urun(10)), { adet: 4, enCok: true, stokta: 10, cikmis: 0 });
    assert.deepEqual(lottanUrun([sarf(6, 6)], urun(3)), { adet: 3, enCok: false, stokta: 3, cikmis: 0 }, 'üründe iki parça');
    assert.equal(lottanUrun([sarf(1, 3)], urun(1))?.adet, 1, 'yarım ürün tam sayılır');
  });
  test('yalnız kullanılabilir ve çıkmış ürün söylenir', () => {
    assert.deepEqual(lottanUrun([sarf(6, 6)], urun(6, 4, 1)), { adet: 3, enCok: false, stokta: 1, cikmis: 2 });
    assert.equal(lottanUrun([sarf(6, 6)], urun(6, 6, 0)), null);
    assert.equal(lottanUrun([sarf(6, 6)], urun(0)), null);
  });
  test('sonradan giren malzemenin oranı girdiği operasyonda sayılandadır; iki malzemede çok olan söylenir', () => {
    assert.equal(lottanUrun([sarf(6, 12, { halden: false, islenen: b(12) })], urun(3))?.adet, 3, 'sayılanın yarısı bu lottan, üçü ürün: üçü de ondan olabilir');
    assert.equal(lottanUrun([sarf(1, 6), sarf(3, 6, { malzemeId: 2 })], urun(6))?.adet, 3);
  });
});

describe('aradaDuran', () => {
  const g = (lottan: number, hepsi: number, duran: number, sonradan: { miktar: bigint; islenen: bigint }[] = [], yapilan = 0): Parameters<typeof aradaDuran>[0] => ({ lottan: b(lottan), hepsi: b(hepsi), duran: b(duran), yapilan: b(yapilan), sonradan });
  for (const [ad, girdi, beklenen] of [
    ['yalnız bu lottan', g(6, 6, 3), { miktar: b(3), enCok: false }],
    ['hepsi ürün olmuş', g(6, 6, 0), null],
    ['başka lottan 4 de alınmış, 10\'un 7\'si arada', g(6, 10, 7), { miktar: b(6), enCok: true }],
    ['başka lottan da alınmış ama hiçbiri bitmemiş', g(6, 10, 10), { miktar: b(6), enCok: false }],
    ['sonraki operasyonda giren: 6 sayılmış, 2\'si ürün', g(6, 6, 0, [{ miktar: b(6), islenen: b(6) }], 2), { miktar: b(4), enCok: true }],
    ['sonraki operasyonda giren, hepsi ürün', g(6, 6, 0, [{ miktar: b(6), islenen: b(6) }], 6), null],
  ] as const) test(ad, () => { assert.deepEqual(aradaDuran(girdi), beklenen); });
});

describe('tasinaninKararsizi', () => {
  const yer = (kullanilabilir: number, bekleyen = 0, red = 0): { kullanilabilir: bigint; bekleyen: bigint; red: bigint } => ({ kullanilabilir: b(kullanilabilir), bekleyen: b(bekleyen), red: b(red) });
  const is = (toplam: number, bekleyen: number, red = 0) => ({ toplam: b(toplam), bekleyen: { enAz: b(bekleyen), enCok: b(bekleyen) }, red: { enAz: b(red), enCok: b(red) } });
  const HIC = yer(0);
  for (const [ad, alinan, hesap, duran, cikan, beklenen] of [
    ['hepsi taşınmış ve bekliyor', 6, is(6, 6), HIC, HIC, 6],
    ['taşınan 3 önceden kabul edilmiş, bekleyen 3 kırmızıya çevrilip fireye çıkmış', 3, is(6, 3), HIC, yer(0, 0, 3), 0],
    ['taşınan 3 önceden reddedilmiş, bekleyen 3 serbeste çevrilip çıkmış', 3, is(6, 3, 3), HIC, yer(3), 0],
    ['taşınan 3 bekliyor, sağlam 1 çıkmış, 2 duruyor', 3, is(6, 3), yer(2), yer(1), 3],
    ['taşınan 3 bekliyor, önce reddedilen 3 hurdaya çıkmış', 3, is(6, 3, 3), HIC, yer(0, 0, 3), 3],
    ['bekleyenin 2\'si duruyor, 1\'i bekler hâlde çıkmış', 6, is(6, 6), yer(0, 2), yer(0, 1), 3],
  ] as const) test(ad, () => { assert.equal(tasinaninKararsizi(b(alinan), hesap, duran, cikan, HIC), b(beklenen)); });
});
