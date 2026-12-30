import { describe, expect, test } from 'vitest';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { calismayaUygula, hareketleriUygula, iyimserKatman, tumPlanDiziliyor } from './iyimser.ts';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';
import type { Hareket } from './yazma-sirasi.ts';

const is = (id: string, m: string, S: number, C: number, ek: Partial<KokpitIsi> = {}): KokpitIsi => ({ id, job: id.split('.')[0]!, ad: id, m, S, C, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
const model = (...l: KokpitIsi[]): KokpitModeli => ({ isler: Object.fromEntries(l.map((x) => [x.id, x])), emirler: [...new Set(l.map((x) => x.job))].map((id): Partial<KokpitEmri> => ({ id, bitis: 50 })) }) as unknown as KokpitModeli;
const UC = model(is('A.10', 'T1', 8, 10), is('B.10', 'T1', 10, 14), is('C.10', 'T1', 14, 16), is('D.10', 'T2', 8, 11));
const tasi = (isId: string, tezgah: string, baslangic: number, katman?: Hareket['katman']): Hareket => ({ komut: { tur: 'tasi', isId, tezgah, baslangic }, ad: isId, katman });
const birak = (isId: string, tezgah: string, komsu: string | null, once: boolean, baslangic = 0): Hareket =>
  ({ komut: { tur: 'istasyon-sira', isId, tezgah, sira: [], isler: [] } as unknown as Hareket['komut'], ad: isId, yer: (komsu === null ? { tezgah, komsu, baslangic } : { tezgah, komsu, once }) });
const sira = (m: KokpitModeli, t: string): string[] => Object.values(m.isler).filter((x) => x.m === t).sort((a, b) => a.S - b.S).map((x) => x.id);

describe('saati hesaplanmamış taşıma yeni yerinde çizilir (5518)', () => {
  test('hareket yoksa model aynen döner', () => { expect(hareketleriUygula(UC, []).m).toBe(UC); });
  test('taşınan iş yeni yerinde ve sabit; saati okunmaz, ötekilerinki okunur; asıl model bozulmaz', () => {
    const { m, saatsiz } = hareketleriUygula(UC, [tasi('A.10', 'T2', 20)]);
    expect(m.isler['A.10']).toMatchObject({ m: 'T2', kilitli: true });
    expect(m.isler['A.10']!.S).toBeCloseTo(20, 4); expect(m.isler['A.10']!.C).toBeCloseTo(22, 4);
    expect([m.isler['A.10']!.S, m.isler['A.10']!.C, m.emirler[0]!.bitis!].every((t) => saatsiz.has(t))).toBe(true);
    expect([20, 22, m.isler['B.10']!.S, m.isler['B.10']!.C, m.emirler[1]!.bitis!].some((t) => saatsiz.has(t))).toBe(false);
    expect(UC.isler['A.10']).toMatchObject({ m: 'T1', S: 8 });
  });
  test('önizleme alınmışsa itilen iş de yeni yerinde ve saatsiz; modelde olmayan iş eklenmez', () => {
    const k = iyimserKatman([{ isId: 'A.10', tezgah: 'T1', S: 12, C: 14 }, { isId: 'B.10', tezgah: 'T1', S: 14, C: 18 }, { isId: 'YOK', tezgah: 'T1', S: 1, C: 2 }]);
    const { m, saatsiz } = hareketleriUygula(UC, [tasi('A.10', 'T1', 12, k)]);
    expect(m.isler['B.10']!.S).toBeCloseTo(14, 4);
    expect(saatsiz.has(m.isler['B.10']!.S)).toBe(true);
    expect(m.isler['YOK']).toBeUndefined();
    expect(iyimserKatman([])).toBeNull();
  });
  test('işin önüne ve ardına bırakılan iş kuyrukta oraya oturur; ikinci taşıma birincinin sonucuna göredir', () => {
    expect(sira(hareketleriUygula(UC, [birak('D.10', 'T1', 'B.10', true)]).m, 'T1')).toEqual(['A.10', 'D.10', 'B.10', 'C.10']);
    expect(sira(hareketleriUygula(UC, [birak('D.10', 'T1', 'C.10', false)]).m, 'T1')).toEqual(['A.10', 'B.10', 'C.10', 'D.10']);
    expect(sira(hareketleriUygula(UC, [birak('D.10', 'T1', 'A.10', true)]).m, 'T1')).toEqual(['D.10', 'A.10', 'B.10', 'C.10']);
    expect(sira(hareketleriUygula(UC, [birak('D.10', 'T1', null, true, 12)]).m, 'T1')).toEqual(['A.10', 'B.10', 'D.10', 'C.10']);
    expect(sira(hareketleriUygula(UC, [birak('D.10', 'T1', 'A.10', true), birak('C.10', 'T1', 'D.10', true)]).m, 'T1')).toEqual(['C.10', 'D.10', 'A.10', 'B.10']);
    expect(sira(hareketleriUygula(UC, [tasi('D.10', 'T1', 30), birak('A.10', 'T1', 'D.10', false)]).m, 'T1')).toEqual(['B.10', 'C.10', 'D.10', 'A.10']);
  });
  test('üstüne gelinen işler sıralarını koruyup arkaya kayar, çubuklar üst üste binmez; yeri sabit iş oynamaz ve atlanır', () => {
    const y = (m: KokpitModeli) => Object.values(m.isler).filter((x) => x.m === 'T1').sort((a, b) => a.S - b.S).map((x) => [x.id, Math.round(x.S * 100) / 100, Math.round(x.C * 100) / 100]);
    const g = hareketleriUygula(UC, [birak('D.10', 'T1', 'B.10', true)]);
    expect(y(g.m)).toEqual([['A.10', 8, 10], ['D.10', 10, 13], ['B.10', 13, 17], ['C.10', 17, 19]]);
    expect(['B.10', 'C.10'].every((id) => g.saatsiz.has(g.m.isler[id]!.S))).toBe(true);
    const sabit = model(is('A.10', 'T1', 8, 10), is('B.10', 'T1', 10, 14), is('K.10', 'T1', 14, 16, { kilitli: true }), is('D.10', 'T2', 8, 11));
    expect(y(hareketleriUygula(sabit, [birak('D.10', 'T1', 'B.10', true)]).m)).toEqual([['A.10', 8, 10], ['D.10', 10, 13], ['K.10', 14, 16], ['B.10', 16, 20]]);
    // Boşluğa sığan iş kimseyi itmez.
    expect(y(hareketleriUygula(UC, [tasi('D.10', 'T1', 20)]).m).slice(0, 3)).toEqual([['A.10', 8, 10], ['B.10', 10, 14], ['C.10', 14, 16]]);
  });
  test('emir sırasında o emrin başlamamış işleri saatsizdir', () => {
    const m0 = model(is('A.10', 'T1', 1, 2, { basladi: true }), is('A.20', 'T1', 3, 4), is('B.10', 'T1', 5, 6));
    const { m, saatsiz } = hareketleriUygula(m0, [{ komut: { tur: 'sira', sira: ['A'], isler: ['A'] }, ad: 'A', emirler: ['A'] }]);
    expect(['A.10', 'A.20', 'B.10'].map((id) => saatsiz.has(m.isler[id]!.S))).toEqual([false, true, false]);
  });
  test('elle sıralar bekleyen komutla görünür: iş eski istasyonun sırasından çıkar, kaldırılan sıra kalkar', () => {
    const c = { w: { sira: ['A'], istSira: { T1: ['A.10', 'B.10'], T2: ['D.10'] } } } as unknown as PlanlamaCalismasi;
    const h = (komut: unknown): Hareket => ({ komut: komut as Hareket['komut'], ad: '' });
    expect(calismayaUygula(c, [])).toBe(c);
    expect(calismayaUygula(c, [h({ tur: 'istasyon-sira', isId: 'A.10', tezgah: 'T2', sira: ['A.10', 'D.10'] }), h({ tur: 'sira', sira: ['B'], isler: [] })]).w)
      .toEqual({ sira: ['B'], istSira: { T1: ['B.10'], T2: ['A.10', 'D.10'] } });
    expect(calismayaUygula(c, [h({ tur: 'istasyon-sira-kaldir', tezgahlar: ['T1'] })]).w).toEqual({ sira: ['A'], istSira: { T2: ['D.10'] } });
  });
  test("'*' bütün plan notunu açar", () => { expect([tumPlanDiziliyor(['*', '6']), tumPlanDiziliyor(['6'])]).toEqual([true, false]); });
});
