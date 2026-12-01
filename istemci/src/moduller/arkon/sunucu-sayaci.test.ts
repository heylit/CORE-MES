import { describe, expect, it } from 'vitest';
import type { Pkg, Result } from './yeni/hazirlik/tipler.ts';
import { oncekiVardiyadaBitti, paketleriBirlestir, sunucuSaglami } from './yeni/operator/kurallar.ts';

// 3894: terminal sayacı açılışta sunucunun saydığı sağlamdan (`tmi.saglam`) aşağıda kalmaz. Yerel sonuç gecikmeli yazılır; sayfa erken
// kapanınca ya da cihaz değişince eksik kalır. Emir, istasyon ve sayılar uydurmadır (ORN-).
const P = (id: string, saglam: unknown): Pkg => ({
  id, no: 'ORN-UE-1', opType: 'cnc', st: {}, partNo: 'ORN-P-1', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'ORN-IST',
  target: 10, cycle: 1, due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'published', version: 1,
  dirty: false, createdAt: 1, updatedAt: 1, by: 'ORN', publishedAt: 1, tmi: { emirId: 1, isEmriId: 1, opNo: 10, ...(saglam === undefined ? {} : { saglam }) },
} as Pkg);
const R = (id: string, good: number): Result => ({ id, no: 'ORN-UE-1', state: 'running', good, scrap: 0, meas: {}, pins: [], at: 1 });
const iyi = (l: ReturnType<typeof paketleriBirlestir>, id: string) => l.find((x) => x.pkg?.id === id)?.good;

describe('3894 sunucu sayacı', () => {
  it('alan: yalnız negatif olmayan tam sayı; yoksa null', () => {
    expect(sunucuSaglami(P('a', 9))).toBe(9);
    expect(sunucuSaglami(P('a', 0))).toBe(0);
    for (const v of [undefined, -1, 1.5, '9', null]) expect(sunucuSaglami(P('a', v))).toBeNull();
  });

  it('yerel sonuç sunucudan azsa sunucu, çoksa yerel geçer; sonuç yoksa sunucu', () => {
    const paketler = [P('a', 2), P('b', 2), P('c', 9), P('d', undefined)];
    const l = paketleriBirlestir([], paketler, { a: R('a', 1), b: R('b', 3), d: R('d', 4) }, 'ORN-IST', null);
    expect([iyi(l, 'a'), iyi(l, 'b'), iyi(l, 'c'), iyi(l, 'd')]).toEqual([2, 3, 9, 4]);
  });

  it('açık işte yenilemede sayaç sunucuyla değişmez; önizlemede sunucu sayısı yazılmaz', () => {
    const ilk = paketleriBirlestir([], [P('a', 2)], { a: R('a', 2) }, 'ORN-IST', null);
    const sonra = paketleriBirlestir(ilk.map((x) => ({ ...x, good: 5 })), [P('a', 3)], { a: R('a', 2) }, 'ORN-IST', null);
    expect(iyi(sonra, 'a')).toBe(5);
    expect(iyi(paketleriBirlestir([], [P('a', 7)], null, 'ORN-IST', 'a'), 'a')).toBe(0);
  });
});

// 4059 a: biten iş vardiya bitene kadar listede görünür, vardiya değişince kalkar (kayıt silinmez).
describe('4059 biten işler vardiya sonunda listeden kalkar', () => {
  const B = (id: string, at: number): Result => ({ ...R(id, 5), state: 'done', at });
  const VARDIYA_BASI = 1_000_000;
  it('bu vardiyada biten görünür; önceki vardiyada biten ve sonucu olmayan biten kalkar; açık iş hep görünür', () => {
    const paketler = [P('a', undefined), P('b', undefined), P('c', undefined)];
    const l = paketleriBirlestir([], paketler, { a: B('a', VARDIYA_BASI + 5), b: B('b', VARDIYA_BASI - 5), c: { ...R('c', 1), at: 1 } }, 'ORN-IST', null, VARDIYA_BASI);
    expect(l.map((x) => [x.pkg?.id, x.state]).sort()).toEqual([['a', 'done'], ['c', 'running']]);
    expect(oncekiVardiyadaBitti({ state: 'done' }, undefined, VARDIYA_BASI)).toBe(true);
    expect(oncekiVardiyadaBitti({ state: 'running' }, undefined, VARDIYA_BASI)).toBe(false);
    // Sınır: tam vardiya başında biten bu vardiyanındır.
    expect(oncekiVardiyadaBitti({ state: 'done' }, { at: VARDIYA_BASI }, VARDIYA_BASI)).toBe(false);
    expect(oncekiVardiyadaBitti({ state: 'done' }, { at: VARDIYA_BASI - 1 }, VARDIYA_BASI)).toBe(true);
  });
  it('vardiya başı verilmezse ve önizlemede biten iş süzülmez', () => {
    const rs = { b: B('b', VARDIYA_BASI - 5) };
    expect(paketleriBirlestir([], [P('b', undefined)], rs, 'ORN-IST', null).map((x) => x.state)).toEqual(['done']);
    expect(paketleriBirlestir([], [P('b', undefined)], rs, 'ORN-IST', 'b', VARDIYA_BASI)).toHaveLength(1);
  });
});
