import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { ISTASYON_BOSTA_MS, dokunmaPaylas, sonDokunma, useBostaCikis } from './bosta-cikis.ts';

afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('istasyonda boşta çıkış (1356 a)', () => {
  it('15 dk dokunulmazsa bir kez çıkar; dokunuş sayacı baştan başlatır', () => {
    vi.useFakeTimers();
    const cikis = vi.fn();
    renderHook(() => { useBostaCikis(true, cikis); });
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS - 1000);
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS - 1000);
    expect(cikis).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS);
    expect(cikis).toHaveBeenCalledTimes(1);
  });

  it('fare kıpırtısı oturumu açık tutmaz', () => {
    vi.useFakeTimers();
    const cikis = vi.fn();
    renderHook(() => { useBostaCikis(true, cikis); });
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS - 1000);
    window.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(1000);
    expect(cikis).toHaveBeenCalledTimes(1);
  });

  it('istasyon dışında ve kaldırılınca hiç çıkmaz', () => {
    vi.useFakeTimers();
    const cikis = vi.fn();
    renderHook(() => { useBostaCikis(false, cikis); });
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS * 2);
    const { unmount } = renderHook(() => { useBostaCikis(true, cikis); });
    unmount();
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS * 2);
    expect(cikis).not.toHaveBeenCalled();
  });

  it('çıkış işlevi değişince sayaç baştan başlamaz, son işlev çağrılır', () => {
    vi.useFakeTimers();
    const ilk = vi.fn();
    const son = vi.fn();
    const { rerender } = renderHook(({ c }) => { useBostaCikis(true, c); }, { initialProps: { c: ilk } });
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS - 1000);
    rerender({ c: son });
    vi.advanceTimersByTime(1000);
    expect(ilk).not.toHaveBeenCalled();
    expect(son).toHaveBeenCalledTimes(1);
  });
});

describe('dokunma pencereler arasında ortaktır (5645)', () => {
  it('basış yazılır, fare kıpırtısı yazılmaz; ileri tarihli kayıt sayılmaz', () => {
    vi.useFakeTimers({ now: new Date('2026-03-02T08:00:00Z') });
    const birak = dokunmaPaylas(window);
    window.dispatchEvent(new Event('pointermove'));
    expect(sonDokunma()).toBe(0);
    window.dispatchEvent(new Event('pointerdown'));
    expect(sonDokunma()).toBe(Date.now());
    birak();
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event('pointerdown'));
    expect(sonDokunma()).toBe(Date.now() - 60_000);
    vi.setSystemTime(new Date('2026-03-01T08:00:00Z'));
    expect(sonDokunma()).toBe(0);
  });

  it('öteki pencerede çalışan kişi çıkarılmaz; süre onun son dokunmasından sayılır', () => {
    vi.useFakeTimers({ now: new Date('2026-03-02T08:00:00Z') });
    const cikis = vi.fn();
    renderHook(() => { useBostaCikis(true, cikis); });
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS / 2);
    localStorage.setItem('tmi.son-dokunma', String(Date.now()));
    vi.advanceTimersByTime(ISTASYON_BOSTA_MS - 1000);
    expect(cikis).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(cikis).toHaveBeenCalledTimes(1);
  });
});

describe('istasyon boşta süresi (2226-3)', () => {
  it('ekran sekiz saat dokunulmazsa çıkar; vardiya sonunu sunucu kapatır', () => {
    expect(ISTASYON_BOSTA_MS).toBe(8 * 60 * 60 * 1000);
  });
});
