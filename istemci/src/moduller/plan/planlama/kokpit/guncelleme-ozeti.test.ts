import { describe, expect, test } from 'vitest';
import type { BekleyenDegisiklik } from '../tipler.ts';
import { BUTUN_ISLER, guncellemeOzeti, yeniEmirSonucu, yeniEmirleri } from './guncelleme-ozeti.ts';

// 4402: Planı güncelle'nin basmadan önceki özeti ve sonucundaki yeni emir sayımı. Veriler uydurmadır.
const satir = (id: string, ne: string, isler: string[]): BekleyenDegisiklik => ({ id, ne, ayrinti: '', kim: '', t: 0, isler, geri: null });
const plan = { ops: { 'O1.10': { job: 'O1' }, 'O2.10': { job: 'O2' } }, fail: ['O3.10'], J: { O1: {}, O2: {}, O3: {} } };
const emirler = ['O1', 'O2', 'O3', 'O4', 'O5'].map((id) => ({ id }));

describe('4402: Planı güncelle özeti', () => {
  test('yeni emir: kayıtlı planın hesabında (J) ve planında olmayan emir; yerleşemeyen eski emir yeni değil', () => {
    expect([...yeniEmirleri(plan, emirler)]).toEqual(['O4', 'O5']);
    expect([...yeniEmirleri({ ops: plan.ops, fail: ['O3.10'] }, emirler)]).toEqual(['O4', 'O5']);
    expect([...yeniEmirleri(null, emirler)]).toEqual([]);
  });

  test('yeni emir ve saati yeniden hesaplanacak emir sayılır, neden satırın adıdır, sıra korunur', () => {
    const yeni = new Set(['O4', 'O5']);
    expect(guncellemeOzeti([satir('dis-5', 'Başka sayfada değişti: Siparişler', ['O4', 'O5']), satir('a', 'Adet değişti', ['O1', 'O2', 'O3'])], yeni))
      .toBe('2 yeni emir yerleşecek · 3 emrin saatleri yeniden hesaplanacak (Adet değişti) · sıra korunur');
    expect(guncellemeOzeti([satir('dis-5', 'Başka sayfada değişti: Siparişler', ['O4'])], yeni)).toBe('1 yeni emir yerleşecek · sıra korunur');
    expect(guncellemeOzeti([satir('a', 'Adet değişti', ['O1']), satir('b', 'Bitiş girildi', ['O2']), satir('c', 'Süre değişti', ['O3'])], new Set()))
      .toBe('3 emrin saatleri yeniden hesaplanacak (Adet değişti, Bitiş girildi +1) · sıra korunur');
  });

  test("bütün işler ('*'): açık metin; yeni emirler önde sayılır", () => {
    expect(guncellemeOzeti([satir('dis-6', 'Başka sayfada değişti: Tezgâhlar, Siparişler', ['*'])], new Set(['O4']))).toBe(`1 yeni emir yerleşecek · ${BUTUN_ISLER}`);
    expect(guncellemeOzeti([satir('dis-6', 'Rota', ['*']), satir('a', 'Adet değişti', ['O1'])], new Set())).toBe(BUTUN_ISLER);
  });

  test('sonuç: bütün adımları planda olan yeni emir yerleşti, plansız kalan yerleşemedi; eski emir sayılmaz', () => {
    expect(yeniEmirSonucu(new Set(['O4', 'O5']), { emirler: [{ id: 'O1', durum: 'plansiz' }, { id: 'O4', durum: 'iyi' }, { id: 'O5', durum: 'plansiz' }] }))
      .toEqual({ yerlesti: 1, yerlesemedi: 1 });
  });
});
