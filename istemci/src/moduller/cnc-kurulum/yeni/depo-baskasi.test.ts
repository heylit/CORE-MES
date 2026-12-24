import { expect, it, vi } from 'vitest';
import { baskasindanAl, durumKur, save, state } from './depo.ts';

it('4957: başkasının değiştirdiği alan ekrana gelir, kişinin arada elle değiştirdiği alan kalır; kayda yazılmaz', () => {
  const yaz = vi.fn();
  durumKur(JSON.stringify({ inv: { T1: { qty: 1 }, T2: { qty: 2 } }, mo: { m1: { rpm: 5 }, m2: { rpm: 1 } } }), yaz);
  (state.mo as Record<string, unknown>)['m2'] = { rpm: 9 };
  const kalkan = baskasindanAl([
    { alan: ['mo', 'm2'], eski: { rpm: 1 }, deger: { rpm: 4 } }, { alan: ['inv', 'T2'], eski: { qty: 2 }, deger: { qty: 7 } }, { alan: ['mo', 'm1'], eski: { rpm: 5 }, deger: undefined },
  ]);
  expect(kalkan).toEqual([]);
  expect([state.inv['T2'], state.mo]).toEqual([{ qty: 7 }, { m2: { rpm: 9 } }]);
  expect(yaz).not.toHaveBeenCalled();
  save();
  expect(yaz).toHaveBeenCalledTimes(1);
});
