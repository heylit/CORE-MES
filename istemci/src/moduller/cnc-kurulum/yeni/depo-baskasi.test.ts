import { expect, it, vi } from 'vitest';
import { baskasindanAl, durumKur, save, state } from './depo.ts';

it('4957: başkasının değiştirdiği alan ekrana gelir, kişinin arada elle değiştirdiği alan kalır; kayda yazılmaz', () => {
  const yaz = vi.fn();
  durumKur(JSON.stringify({ inv: { T1: { qty: 1 }, T2: { qty: 2 } }, mo: { m1: { rpm: 5 } } }), yaz);
  state.inv['T1'] = { qty: 9 };
  baskasindanAl([
    { alan: ['inv', 'T1'], eski: { qty: 1 }, deger: { qty: 4 } }, { alan: ['inv', 'T2'], eski: { qty: 2 }, deger: { qty: 7 } }, { alan: ['mo', 'm1'], eski: { rpm: 5 }, deger: undefined },
  ]);
  expect([state.inv['T1'], state.inv['T2'], state.mo]).toEqual([{ qty: 9 }, { qty: 7 }, {}]);
  expect(yaz).not.toHaveBeenCalled();
  save();
  expect(yaz).toHaveBeenCalledTimes(1);
});
