import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  araliktaMi, ayirmaAdaylari, type AyirmaDurumu, ayirmaHesabi, ayirmaKarariIhlali, type AyirmaOlcumu, lotlaraGoreKes, lotToplamlari, type SayimSatiri, supheliAralik,
} from './kurallar.ts';

const saat = (s: number, dk = 0): string => `2026-12-01T${String(s).padStart(2, '0')}:${String(dk).padStart(2, '0')}:00.000Z`;
const olcum = (id: number, zaman: string, ek: Partial<AyirmaOlcumu> = {}): AyirmaOlcumu => ({ id, balonId: 1, isEmriId: 10, makineId: 5, zaman, sonuc: 'uygun', yanlisYazim: false, ...ek });
const sayim = (zaman: string, adet: number, ek: Partial<SayimSatiri> = {}): SayimSatiri => ({ zaman, adet, makineId: 5, refakatPartisiId: null, gecmis: false, ...ek });
const adet = (l: readonly { adet: number }[]): number => l.reduce((t, x) => t + x.adet, 0);
const HEP = { bas: null, son: null };
const bul = (l: readonly SayimSatiri[], bas: string | null = null, denmis: { zaman: string; adet: number }[] = []) => ayirmaAdaylari(l, 5, { bas, son: null }, denmis);
const YOK = { yolda: 0, fasonda: 0, numunede: 0, sevkte: 0, lotta: 0 };
const durum = (ek: Partial<AyirmaDurumu>): AyirmaDurumu => ({ aday: 8, gecmis: 0, ilerlememis: 100, ayrilan: 8, stok: YOK, ...ek });

describe('sınır dışı ölçümde ayırma kuralları (4877 D3c)', () => {
  test('aralık aynı adımın, makinenin ve balonun önceki son ile sonraki ilk uygun ölçümü arasıdır', () => {
    const tetik = olcum(9, saat(12), { balonId: 2, sonuc: 'sinir-disi' });
    const olcumler = [
      olcum(1, saat(8), { balonId: 2 }), olcum(2, saat(10)), olcum(3, saat(11), { balonId: 2, makineId: 6 }), olcum(4, saat(11), { balonId: 2, isEmriId: 11 }), tetik,
      olcum(10, saat(13)), olcum(11, saat(15), { balonId: 2 }), olcum(12, saat(14), { balonId: 2 }),
    ];
    assert.deepEqual(supheliAralik(olcumler, tetik), { bas: saat(8), son: saat(14) });
    assert.deepEqual(supheliAralik(olcumler.slice(1, 6), tetik), HEP);
  });

  test('yanlış yazım ve sınır dışı ölçüm uygun sayılmaz; aynı andaki ölçümlerde yazılış sırası geçerlidir', () => {
    const tetik = olcum(5, saat(12), { sonuc: 'sinir-disi' });
    assert.deepEqual(supheliAralik([olcum(1, saat(7)), olcum(2, saat(9), { yanlisYazim: true }), olcum(3, saat(10), { sonuc: 'sinir-disi' }), tetik], tetik), { bas: saat(7), son: null });
    assert.deepEqual(supheliAralik([olcum(4, saat(12)), tetik], tetik), { bas: saat(12), son: null });
    assert.deepEqual(supheliAralik([tetik, olcum(6, saat(12))], tetik), { bas: null, son: saat(12) });
  });

  test('aralığın uçları içeridedir', () => {
    const a = { bas: saat(10), son: saat(12) };
    assert.deepEqual([saat(9, 59), saat(10), saat(11), saat(12), saat(12, 1)].map((z) => araliktaMi(a, z)), [false, true, true, true, false]);
    assert.equal(araliktaMi(HEP, saat(1)), true);
  });

  test('ölçümle aynı andaki toplu sayım bütünüyle adaydır; başka makinenin sayımı girmez, eksi düzeltme düşer', () => {
    const l = [sayim(saat(8), 10), sayim(saat(10), 6), sayim(saat(11), 5), sayim(saat(11), -1), sayim(saat(11), 7, { makineId: 6 }), sayim(saat(11), 2, { makineId: null })];
    assert.deepEqual([bul(l, saat(9, 30)), bul(l, saat(10)), bul(l)].map((a) => adet(a.satirlar)), [10, 10, 20]);
    assert.deepEqual(bul(l, saat(10)).satirlar.map((s) => [s.zaman, s.adet]), [[saat(11), 5], [saat(10), 5]], 'en yeni sayım önce');
    assert.equal(bul(l).adimSaglami, 29);
    assert.deepEqual([bul([]), bul([sayim(saat(10), -3)])].map((a) => [a.satirlar, a.adimSaglami]), [[[], 0], [[], 0]]);
  });

  test('sağlam denen parça yeniden aday olmaz; başka andaki sayımdan düşmez', () => {
    const l = [sayim(saat(10), 8), sayim(saat(11), 3)];
    assert.equal(adet(bul(l, saat(9), [{ zaman: saat(10), adet: 8 }]).satirlar), 3);
    assert.equal(adet(bul(l, saat(9), [{ zaman: saat(10), adet: 5 }, { zaman: saat(10), adet: 1 }]).satirlar), 5);
    assert.equal(adet(bul(l, saat(10, 30), [{ zaman: saat(10), adet: 8 }]).satirlar), 3);
    assert.equal(adet(bul([sayim(saat(10), 2), sayim(saat(11), 3)], saat(9), [{ zaman: saat(10), adet: 8 }]).satirlar), 3);
  });

  test('lotun adayı lotun adımdaki sağlamını aşmaz', () => {
    const l = [sayim(saat(10), 6, { refakatPartisiId: 1 }), sayim(saat(11), 4, { refakatPartisiId: 2 }), sayim(saat(12), -5, { refakatPartisiId: 1, makineId: 6 })];
    assert.deepEqual(bul(l).satirlar.map((s) => [s.refakatPartisiId, s.adet]), [[2, 4], [1, 1]]);
    assert.deepEqual(lotToplamlari([...bul(l).satirlar, sayim(saat(9), 2, { refakatPartisiId: 2 })]), [{ refakatPartisiId: 2, adet: 6 }, { refakatPartisiId: 1, adet: 1 }]);
  });

  test('geçmiş girişi ayrılmaz; aralık baştan başlıyorsa ayrılamayan parça olarak söylenir', () => {
    const l = [sayim(saat(9), 7, { gecmis: true, makineId: null }), sayim(saat(10), 4)];
    assert.deepEqual([bul(l), bul(l, saat(8))].map((a) => [adet(a.satirlar), a.gecmis]), [[4, 7], [4, 0]]);
    assert.deepEqual(ayirmaHesabi(durum({ aday: 4, gecmis: 7, ayrilan: 4 })), { gereken: 11, ayrilan: 4, kalan: [{ yer: 'gecmis', adet: 7 }] });
  });

  test('sayım satırları stoğun lot başına verdiği adet kadar kesilir', () => {
    const l = [sayim(saat(12), 3), sayim(saat(11), 4, { refakatPartisiId: 1 }), sayim(saat(10), 5)];
    assert.deepEqual(lotlaraGoreKes(l, [{ refakatPartisiId: null, adet: 6 }]).map((s) => [s.zaman, s.adet]), [[saat(12), 3], [saat(10), 3]]);
    assert.deepEqual(lotlaraGoreKes(l, []), []);
  });

  test('ayrılamayan parça yeriyle söylenir; ayrılan ile kalanın toplamı her zaman gerekendir', () => {
    assert.deepEqual(ayirmaHesabi(durum({})), { gereken: 8, ayrilan: 8, kalan: [] });
    assert.deepEqual(ayirmaHesabi(durum({ aday: 20, ilerlememis: 5, ayrilan: 5 })).kalan, [{ yer: 'sonraki-adim', adet: 15 }]);
    assert.deepEqual(ayirmaHesabi(durum({ ilerlememis: 5, ayrilan: 2, stok: { ...YOK, yolda: 1, fasonda: 1, lotta: 1 } })).kalan, [
      { yer: 'sonraki-adim', adet: 3 }, { yer: 'yolda', adet: 1 }, { yer: 'fasonda', adet: 1 }, { yer: 'lotta', adet: 1 },
    ]);
    assert.deepEqual(ayirmaHesabi(durum({ ayrilan: 4, stok: { ...YOK, sevkte: 1, numunede: 1 } })).kalan, [{ yer: 'numunede', adet: 1 }, { yer: 'sevkte', adet: 1 }, { yer: 'bulunamadi', adet: 2 }]);
    for (const aday of [0, 1, 7, 30]) {
      for (const ilerlememis of [-2, 0, 3, 40]) {
        for (const yolda of [0, 4, 120]) {
          const h = ayirmaHesabi(durum({ aday, ilerlememis, ayrilan: Math.max(0, Math.min(aday, ilerlememis)), stok: { ...YOK, yolda } }));
          assert.equal(adet(h.kalan) + h.ayrilan, h.gereken, JSON.stringify({ aday, ilerlememis, yolda }));
        }
      }
    }
  });

  test('karar açık adedi aşamaz', () => {
    assert.equal(ayirmaKarariIhlali(8, 8), null);
    assert.equal(ayirmaKarariIhlali(8, 9), 'Karar bekleyen 8 adet var; 9 adede karar verilemez.');
    for (const n of [0, -1, 1.5]) assert.match(ayirmaKarariIhlali(8, n) ?? '', /tam sayı/);
  });
});
