import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { farkiIzle, girenAsimiBul, KALICI_FARK_MS, useGirenSiniri, type GirenOkumasi } from './giren-siniri.ts';

const okuma = (ek: Partial<GirenOkumasi> = {}): GirenOkumasi => ({ giren: 8, sayilan: 6, kesin: true, iyi: 3, hatali: 0, an: 0, yolda: 3, ...ek });
const BIR = { iyi: 1, hatali: 0 };
const sayilan = (k: GirenOkumasi, iyi: number, hatali: number | null, ek = BIR) => girenAsimiBul({ ...k, giren: 0 }, iyi, hatali, ek)?.sayilan;

describe('girenAsimiBul', () => {
  it('okumada yolda olan sayım ekrana gelince ikinci kez eklenmez; ondan fazlası eklenir', () => {
    expect(girenAsimiBul(okuma(), 6, 0, BIR)).toBeNull();
    expect([sayilan(okuma(), 3, 0), sayilan(okuma(), 5, 0), sayilan(okuma(), 6, 0), sayilan(okuma(), 7, 0)]).toEqual([7, 7, 7, 8]);
    expect(girenAsimiBul(okuma(), 8, 0, BIR)).toEqual({ giren: 8, sayilan: 9, kesin: true });
  });
  it('yolda sayım yoksa ekrana gelen her parça eklenir', () => {
    expect(sayilan(okuma({ sayilan: 3, yolda: 0 }), 6, 0)).toBe(7);
  });
  it('bu ekranda girilen yoldakinin yerine sayılmaz; ikisi birlikte gelince yalnız yoldaki düşer', () => {
    expect(girenAsimiBul({ ...okuma(), giren: 0 }, 5, 0, BIR, 2)?.sayilan).toBe(9);
    expect(girenAsimiBul({ ...okuma(), giren: 0 }, 8, 0, BIR, 2)?.sayilan).toBe(9);
    expect(girenAsimiBul({ ...okuma(), giren: 0 }, 5, 0, BIR, -1)?.sayilan).toBe(6);
    expect(girenAsimiBul({ ...okuma({ burada: 4 }), giren: 0 }, 4, 0, BIR, 5)?.sayilan).toBe(8);
  });
  it('yoldaki parça hatalı olarak da gelebilir', () => {
    expect(sayilan(okuma({ sayilan: 5, yolda: 2 }), 4, 1)).toBe(6);
  });
  it('geri alınan parça yolda sayım varken de düşer', () => {
    expect(sayilan(okuma(), 2, 0)).toBe(6);
  });
});

describe('farkiIzle', () => {
  const BOS = { kalici: 0, fark: 0, ilk: 0 };
  it('yeni fark yoldadır; süre dolana kadar değişmezse kalıcıdır, kapanırsa biter', () => {
    const bir = farkiIzle(BOS, 3, 1000);
    expect(bir.yolda).toBe(3);
    const iki = farkiIzle(bir.iz, 3, 1000 + KALICI_FARK_MS - 1);
    expect(iki.yolda).toBe(3);
    expect(farkiIzle(iki.iz, 3, 1000 + KALICI_FARK_MS)).toEqual({ iz: { kalici: 3, fark: 3, ilk: 1000 }, yolda: 0 });
    expect(farkiIzle(iki.iz, 0, 5000)).toEqual({ iz: { kalici: 0, fark: 0, ilk: 5000 }, yolda: 0 });
  });
  it('büyüyen farkın süresi baştan başlar', () => {
    const bir = farkiIzle(BOS, 1, 0);
    expect(farkiIzle(bir.iz, 2, KALICI_FARK_MS).yolda).toBe(2);
  });
  it('ekranın sayısı adımın tamamı değilse ilk fark kalıcıdır, yalnız artışı yoldadır', () => {
    const bir = farkiIzle({ kalici: null, fark: 0, ilk: 0 }, 12, 0);
    expect(bir.yolda).toBe(0);
    expect(farkiIzle(bir.iz, 14, 3000).yolda).toBe(2);
  });
  it('kalıcı fark azalınca yeni değeri esastır', () => {
    expect(farkiIzle({ kalici: 5, fark: 5, ilk: 0 }, 2, 3000)).toEqual({ iz: { kalici: 2, fark: 2, ilk: 3000 }, yolda: 0 });
  });
});

describe('useGirenSiniri', () => {
  let core = { giren: 8, sayilan: 0, kesin: true };
  let okunan = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    okunan = 0;
    vi.stubGlobal('fetch', async () => { okunan += 1; return new Response(JSON.stringify(core), { status: 200 }); });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  const ilerle = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const GIRDI = { emirId: 72, isEmriId: 720, anahtar: 'a', etkin: true, iyi: 3, hatali: 0 as number | null, bekleyen: () => 0, tumAdim: true };
  const ac = (ek: Partial<typeof GIRDI> = {}) => renderHook((g: typeof GIRDI) => useGirenSiniri(g), { initialProps: { ...GIRDI, ...ek } });

  it('öteki terminalin sayımı okumadan sonra ekrana gelince soru çıkmaz; durulunca CORE yeniden okunur', async () => {
    core = { giren: 8, sayilan: 6, kesin: true };
    const h = ac();
    await ilerle(10);
    expect(h.result.current.asim({ iyi: 2, hatali: 0 })).toBeNull();
    h.rerender({ ...GIRDI, iyi: 6 });
    expect(h.result.current.asim({ iyi: 2, hatali: 0 })).toBeNull();
    expect(h.result.current.asim({ iyi: 3, hatali: 0 })).toEqual({ giren: 8, sayilan: 9, kesin: true });
    await ilerle(3100);
    h.rerender({ ...GIRDI, iyi: 8 });
    expect(h.result.current.asim(BIR)?.sayilan).toBe(9);
  });

  it('ileti hiç gelmezse fark kalıcı sayılır: burada girilen her parça yine eklenir, okuma yinelenmez', async () => {
    core = { giren: 8, sayilan: 6, kesin: true };
    const h = ac();
    await ilerle(KALICI_FARK_MS + 3100);
    const n = okunan;
    expect(n).toBeGreaterThan(3);
    await ilerle(9000);
    expect(okunan).toBe(n);
    h.rerender({ ...GIRDI, iyi: 5 });
    expect(h.result.current.asim(BIR)?.sayilan).toBe(9);
  });

  it('bölünmüş işin payında öteki payların sayımı yolda sayılmaz', async () => {
    core = { giren: 20, sayilan: 15, kesin: true };
    const h = ac({ tumAdim: false });
    await ilerle(10);
    h.rerender({ ...GIRDI, tumAdim: false, iyi: 8 });
    expect(h.result.current.asim(BIR)?.sayilan).toBe(21);
  });

  it('iş değişince önceki işin farkı kalmaz', async () => {
    core = { giren: 20, sayilan: 15, kesin: true };
    const h = ac({ tumAdim: false });
    await ilerle(10);
    core = { giren: 20, sayilan: 15, kesin: true };
    h.rerender({ ...GIRDI, anahtar: 'b', isEmriId: 721, iyi: 10 });
    await ilerle(10);
    h.rerender({ ...GIRDI, anahtar: 'b', isEmriId: 721, iyi: 15 });
    expect(h.result.current.asim({ iyi: 5, hatali: 0 })).toBeNull();
  });

  it('okumadan önce bu ekranda girilenler taban alınır: yoldaki parça gelince toplama katılmaz', async () => {
    core = { giren: 8, sayilan: 6, kesin: true };
    let burada = 3;
    const g = { ...GIRDI, burada: () => burada };
    const h = renderHook((x: typeof g) => useGirenSiniri(x), { initialProps: g });
    await ilerle(10);
    h.rerender({ ...g, iyi: 6 });
    expect(h.result.current.asim({ iyi: 2, hatali: 0 })).toBeNull();
    burada = 4;
    h.rerender({ ...g, iyi: 7 });
    expect(h.result.current.asim({ iyi: 2, hatali: 0 })?.sayilan).toBe(9);
  });

  it('ekrandaki hatalı parça fark sayılmaz: durulan iş yeniden okunmaz', async () => {
    core = { giren: 8, sayilan: 5, kesin: true };
    ac({ hatali: 2 });
    await ilerle(9000);
    expect(okunan).toBe(1);
  });
});
