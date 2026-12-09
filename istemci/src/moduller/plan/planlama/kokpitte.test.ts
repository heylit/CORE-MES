import { describe, expect, it, vi } from 'vitest';
import { kokpitteGoster } from './kokpitte.ts';

describe('kokpitteGoster (4246)', () => {
  it('sipariş verilirse onu seçer, sonra Kokpit\'e gider; verilmezse seçimi değiştirmez', () => {
    const sec = vi.fn(); const git = vi.fn();
    kokpitteGoster({ sec, git }, 'S1');
    expect(sec).toHaveBeenCalledWith({ siparis: 'S1', adim: null });
    expect(git).toHaveBeenCalledWith('kokpit');
    expect(sec.mock.invocationCallOrder[0]).toBeLessThan(git.mock.invocationCallOrder[0] ?? 0);
    sec.mockClear(); git.mockClear();
    kokpitteGoster({ sec, git });
    expect(sec).not.toHaveBeenCalled();
    expect(git).toHaveBeenCalledWith('kokpit');
  });
});
