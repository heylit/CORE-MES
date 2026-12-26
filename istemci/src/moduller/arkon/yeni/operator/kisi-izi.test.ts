import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KART_BOSLUGU_MS } from './KisiGuvencesi.tsx';
import { useBaslatmaIzi } from './kisi-izi.ts';

const kur = (acik: boolean, mesgul = () => false) => renderHook(({ a }) => useBaslatmaIzi(a, mesgul), { initialProps: { a: acik } });

describe('5148: kişi izi bir başlatmaya bağlıdır', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('iz yalnız yazıldığı iş için ve süresi içinde sayılır', () => {
    vi.useFakeTimers();
    const { result } = kur(true);
    act(() => { result.current.yazildi('ORN-1'); });
    expect([result.current.gecerli('ORN-1'), result.current.gecerli('ORN-2')]).toEqual([true, false]);
    act(() => { vi.advanceTimersByTime(KART_BOSLUGU_MS); });
    expect(result.current.gecerli('ORN-1')).toBe(false);
  });

  it('soru açıkken ve sorgu sürerken durur; ikisi de bitince silinir', () => {
    vi.useFakeTimers();
    let mesgul = true;
    const { result, rerender } = kur(true, () => mesgul);
    act(() => { result.current.yazildi('ORN-1'); });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current.gecerli('ORN-1')).toBe(true);
    rerender({ a: false });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current.gecerli('ORN-1')).toBe(true);
    mesgul = false;
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current.gecerli('ORN-1')).toBe(false);
  });
});
