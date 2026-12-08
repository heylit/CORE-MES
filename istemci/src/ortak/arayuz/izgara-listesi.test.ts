import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Sutun } from './Tablo.tsx';
import { sutunaGoreSirala, useIzgaraListesi } from './izgara-listesi.ts';

describe('4070 sutunaGoreSirala', () => {
  const l = [{ a: 'b', n: 2 }, { a: null, n: null }, { a: 'Ç', n: 10 }, { a: 'c', n: 1 }, { a: 'a', n: 2 }];
  it('sayıyı sayı olarak, metni Türkçe sırayla dizer; boş yöne bakılmaksızın sonda kalır', () => {
    expect(sutunaGoreSirala(l, (x) => x.n, 'artan').map((x) => x.n)).toEqual([1, 2, 2, 10, null]);
    expect(sutunaGoreSirala(l, (x) => x.n, 'azalan').map((x) => x.n)).toEqual([10, 2, 2, 1, null]);
    expect(sutunaGoreSirala(l, (x) => x.a, 'artan').map((x) => x.a)).toEqual(['a', 'b', 'c', 'Ç', null]);
  });
  it('eşit değerde ilk sıra korunur; metindeki sayılar sayı gibi dizilir', () => {
    expect(sutunaGoreSirala(l, (x) => x.n, 'artan').filter((x) => x.n === 2).map((x) => x.a)).toEqual(['b', 'a']);
    expect(sutunaGoreSirala(['UE-10', 'UE-9', 'UE-100'], (x) => x, 'artan')).toEqual(['UE-9', 'UE-10', 'UE-100']);
  });
});

describe('4284 sütun süzgeç metni', () => {
  interface S { id: number; termin: string | null }
  const satirlar: S[] = [{ id: 1, termin: '2026-12-15' }, { id: 2, termin: null }, { id: 3, termin: '2026-12-16' }];
  const gun = (iso: string) => iso.split('-').reverse().join('.');
  const sutunlar: Sutun<S>[] = [
    { anahtar: 'id', baslik: 'No', hucre: (r) => r.id },
    { anahtar: 'termin', baslik: 'Termin', csv: (r) => r.termin, suzgecMetni: (r) => (r.termin === null ? null : gun(r.termin)), hucre: (r) => r.termin },
  ];
  it('süzgeç sütunun süzgeç metnine uygulanır, CSV değerine değil', () => {
    const { result } = renderHook(() => useIzgaraListesi({ anahtar: 't-4284', sutunlar, satirlar }));
    act(() => { result.current.izgara.suzgec?.degistir('termin', '15.12'); });
    expect(result.current.satirlar.map((r) => r.id)).toEqual([1]);
    act(() => { result.current.izgara.suzgec?.degistir('termin', '2026-12'); });
    expect(result.current.satirlar).toEqual([]);
  });
});
