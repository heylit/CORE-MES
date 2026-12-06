import { describe, expect, it } from 'vitest';
import { paketiYerineKoy } from './liste.ts';

describe('4244 E1 paketiYerineKoy', () => {
  const p = (id: string, updatedAt: number, no = id) => ({ id, updatedAt, no });
  it('aynı kimliği yerine koyar, yeni kimliği ekler; son değişen üstte', () => {
    const l = [p('b', 3), p('a', 2), p('c', 1)];
    expect(paketiYerineKoy(l, p('c', 9, 'yeni')).map((x) => `${x.id}:${x.no}`)).toEqual(['c:yeni', 'b:b', 'a:a']);
    expect(paketiYerineKoy(l, p('d', 0)).map((x) => x.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(l.map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });
});
