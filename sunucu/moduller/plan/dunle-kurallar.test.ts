import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { andakiYer, canliyaAlmaEtkisi } from './dunle-kurallar.ts';
import type { CanliGecmisSatiri, CanliHamYer } from './sorgular.ts';

// 4236 K4: seçilen andaki onaylı yer ve canlıya almaların etkisi. Zamanlar uydurmadır; canlıya alma anları T1 < T2, seçilen an A < T1.
const A = '2026-12-05T14:00:00+00:00', T1 = '2026-12-06T05:12:00.123456+00:00', T2 = '2026-12-06T07:40:00.5+00:00', ESKI = '2026-12-04T10:00:00+00:00';
const ms = (s: string) => Date.parse(s);
const yer = (makineId: number, bas: string, bit: string, yazma: string): CanliHamYer => ({ makineId, kisiId: null, baslangic: bas, bitis: bit, yazma });
const gecmis = (isEmriId: number, zaman: string, y: CanliHamYer, islem: 'silme' | 'degisme' = 'silme'): CanliGecmisSatiri => ({ isEmriId, zaman, islem, yer: y });
const Y1 = yer(1, '2026-12-07T06:00:00Z', '2026-12-07T12:00:00Z', ESKI);
const Y1_KAYDI = yer(1, '2026-12-07T07:30:00Z', '2026-12-07T13:30:00Z', T1);
const Y1_AYNI = yer(1, '2026-12-07T07:30:00Z', '2026-12-07T13:30:00Z', T2);

describe('dünle karşılaştır: seçilen andaki yer', () => {
  test('andan sonraki ilk geçmiş satırı, o andan önce yazılmışsa o andaki yerdir', () => {
    assert.deepEqual(andakiYer([gecmis(7, T1, Y1), gecmis(7, T2, Y1_KAYDI)], Y1_AYNI, ms(A)), Y1);
  });
  test('andan sonra geçmiş yoksa bugünkü satır; o da andan sonra yazıldıysa iş o anda planda değildi', () => {
    assert.deepEqual(andakiYer([], Y1, ms(A)), Y1);
    assert.equal(andakiYer([], Y1_KAYDI, ms(A)), null);
    assert.equal(andakiYer([gecmis(7, T2, Y1_KAYDI)], Y1_AYNI, ms(A)), null);
  });
  test('kalkmış iş: geçmiş satırı o andaki yerdir, bugünkü satır yok', () => {
    assert.deepEqual(andakiYer([gecmis(7, T1, Y1)], null, ms(A)), Y1);
  });
});

describe('dünle karşılaştır: canlıya almanın etkisi', () => {
  test('yeri değişen iş o canlıya almaya, yeri aynı kalan işe yazılmaz', () => {
    const e = canliyaAlmaEtkisi([gecmis(7, T1, Y1), gecmis(7, T2, Y1_KAYDI)], new Map([[7, Y1_AYNI]]));
    assert.deepEqual([...(e.get(T1) ?? [])], [7]);
    assert.equal(e.get(T2), undefined, 'T2 aynı yeri yeniden yazdı');
  });
  test('kalkan iş (aynı anda yeniden yazılmadı) etkilenir; plana giren iş girdiği canlıya almaya yazılır', () => {
    const e = canliyaAlmaEtkisi([gecmis(7, T1, Y1)], new Map([[8, yer(2, '2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', T2)]]));
    assert.deepEqual([...(e.get(T1) ?? [])], [7]);
    assert.deepEqual([...(e.get(T2) ?? [])], [8]);
  });
  test('yerinde güncelleme (yazma anı değişmez) kalkma sayılmaz; yalnız yer değiştiyse etkiler', () => {
    const yerinde = { ...Y1, baslangic: '2026-12-07T06:30:00Z' };
    const e = canliyaAlmaEtkisi([gecmis(7, T1, Y1, 'degisme')], new Map([[7, yerinde]]));
    assert.deepEqual([...(e.get(T1) ?? [])], [7]);
    const e2 = canliyaAlmaEtkisi([gecmis(7, T1, Y1, 'degisme')], new Map([[7, Y1]]));
    assert.equal(e2.get(T1), undefined, 'yalnız kilit gibi işaret değişti');
  });
  test('kaynak değişimi saat aynı olsa da etkiler', () => {
    const e = canliyaAlmaEtkisi([gecmis(7, T1, Y1)], new Map([[7, { ...Y1, makineId: 2, yazma: T1 }]]));
    assert.deepEqual([...(e.get(T1) ?? [])], [7]);
  });

  // Test bakışı 1: yalnız kişisi ya da yalnız bitişi değişen iş de yer değiştirmiş sayılır.
  test('yalnız kişi ya da yalnız bitiş değişince iş o canlıya almaya yazılır', () => {
    const kisili = { ...Y1, kisiId: 5 };
    const kisisi = { ...Y1, kisiId: 6, yazma: T1 };
    const uzun = { ...Y1, bitis: '2026-12-07T14:00:00Z', yazma: T1 };
    assert.deepEqual([...canliyaAlmaEtkisi([gecmis(8, T1, kisili)], new Map([[8, kisisi]])).get(T1) ?? []], [8]);
    assert.deepEqual([...canliyaAlmaEtkisi([gecmis(9, T1, Y1)], new Map([[9, uzun]])).get(T1) ?? []], [9]);
  });
  // Test bakışı 2: silinip sonraki bir canlıya almada aynı yere geri yazılan iş, silindiği canlıya almada "kalktı" sayılır.
  test('silinip sonra aynı yere geri yazılan iş: silindiği canlıya almada kalktı, geri yazıldığında girdi', () => {
    const geri = { ...Y1, yazma: T2 };
    const e = canliyaAlmaEtkisi([gecmis(10, T1, Y1)], new Map([[10, geri]]));
    assert.deepEqual([...e.get(T1) ?? []], [10]);
    assert.deepEqual([...e.get(T2) ?? []], [10]);
  });
});

