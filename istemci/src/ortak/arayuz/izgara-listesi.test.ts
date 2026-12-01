import { describe, expect, it } from 'vitest';
import { sutunaGoreSirala } from './izgara-listesi.ts';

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
