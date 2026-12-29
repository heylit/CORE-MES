import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAcilisKaydi, useAcilisParcasi } from './acilis-kaydi.ts';

interface Kayit { surum: number; ad: string }
const kur = (ilk: { canli: Kayit | null; acik?: boolean }) =>
  renderHook(({ canli, acik }: { canli: Kayit | null; acik?: boolean }) => useAcilisKaydi(canli, acik === undefined ? {} : { acik }), { initialProps: ilk });

describe('useAcilisKaydi', () => {
  it('kayıt arkada yenilenince kopya açılıştaki haliyle kalır, yeni hali ayrıca söylenir', () => {
    const h = kur({ canli: { surum: 1, ad: 'eski' } });
    expect(h.result.current.yeni).toBeNull();
    h.rerender({ canli: { surum: 2, ad: 'başkası' } });
    expect(h.result.current.kayit).toEqual({ surum: 1, ad: 'eski' });
    expect(h.result.current.yeni).toEqual({ surum: 2, ad: 'başkası' });
  });

  it('aynı sürümün yeniden okunması değişiklik sayılmaz', () => {
    const h = kur({ canli: { surum: 1, ad: 'eski' } });
    h.rerender({ canli: { surum: 1, ad: 'eski' } });
    expect(h.result.current.yeni).toBeNull();
  });

  it('al ile verilen kayıt yeni kopya olur', () => {
    const h = kur({ canli: { surum: 1, ad: 'eski' } });
    const son = { surum: 2, ad: 'başkası' };
    h.rerender({ canli: son });
    act(() => { h.result.current.al(son); });
    expect(h.result.current.kayit).toBe(son);
    expect(h.result.current.yeni).toBeNull();
  });

  it('kapalıyken de duran pencere her açılışta güncel kaydı alır', () => {
    const h = kur({ canli: { surum: 1, ad: 'eski' }, acik: false });
    h.rerender({ canli: { surum: 2, ad: 'başkası' }, acik: false });
    h.rerender({ canli: { surum: 3, ad: 'son' }, acik: true });
    expect(h.result.current.kayit).toEqual({ surum: 3, ad: 'son' });
    h.rerender({ canli: { surum: 4, ad: 'daha son' }, acik: true });
    expect(h.result.current.kayit).toEqual({ surum: 3, ad: 'son' });
  });

  it('yeni kayıtta (null) kopya null kalır', () => {
    const h = kur({ canli: null });
    expect(h.result.current).toMatchObject({ kayit: null, yeni: null });
  });
});

describe('useAcilisParcasi', () => {
  interface Parcali { surum: number; ad: string; not: string }
  const parcaKur = (canli: Parcali, acik = true) =>
    renderHook((o: { canli: Parcali; acik: boolean }) => useAcilisParcasi(o.canli, (k) => k.ad, o.acik), { initialProps: { canli, acik } });
  const ilk = { surum: 1, ad: 'eski', not: '' };

  it('başka yer değişince güncel kayıtla gidilir, değişiklik söylenmez', () => {
    const h = parcaKur(ilk);
    const canli = { ...ilk, surum: 2, not: 'başkası' };
    h.rerender({ canli, acik: true });
    expect(h.result.current).toMatchObject({ kayit: canli, yeni: null });
  });

  it('yazılan parça değişince açılıştaki kayıt kalır; al ile güncele geçilir', () => {
    const h = parcaKur(ilk);
    const canli = { ...ilk, surum: 2, ad: 'başkası' };
    h.rerender({ canli, acik: true });
    expect(h.result.current).toMatchObject({ kayit: ilk, yeni: canli });
    act(() => { h.result.current.al(canli); });
    expect(h.result.current).toMatchObject({ kayit: canli, yeni: null });
  });

  it('taslak yokken gelen kayıt sonraki taslağın tabanıdır', () => {
    const h = parcaKur(ilk, false);
    const canli = { ...ilk, surum: 2, ad: 'başkası' };
    h.rerender({ canli, acik: false });
    h.rerender({ canli, acik: true });
    expect(h.result.current).toMatchObject({ kayit: canli, yeni: null });
  });
});
