import { describe, expect, it } from 'vitest';
import { yururluktekiRevizyonId } from './OperasyonSartnameleri.tsx';

// Sunucu rota/sorgular.ts yururluktekiRevizyonId yalnız standart rotaya bakar; şartname de aynı revizyondan okunur.
describe('şartname revizyonu (4209)', () => {
  const rev = (id: number, rotaId: number, durum: 'yururlukte' | 'taslak') => ({ id, rotaId, durum });
  it('standart rotanın yürürlükteki revizyonu seçilir, öteki rotanınki değil', () => {
    expect(yururluktekiRevizyonId({ rotalar: [{ id: 3, standart: false }, { id: 4, standart: true }], revizyonlar: [rev(30, 3, 'yururlukte'), rev(31, 4, 'yururlukte'), rev(32, 4, 'taslak')] } as never)).toBe(31);
  });
  it('standart rota yoksa başka rotanın yürürlükteki revizyonu seçilmez', () => {
    expect(yururluktekiRevizyonId({ rotalar: [{ id: 3, standart: false }], revizyonlar: [rev(30, 3, 'yururlukte')] } as never)).toBeNull();
  });
  it('standart rotada yürürlükte revizyon yoksa null', () => {
    expect(yururluktekiRevizyonId({ rotalar: [{ id: 4, standart: true }], revizyonlar: [rev(32, 4, 'taslak')] } as never)).toBeNull();
  });
});
