import { describe, expect, it } from 'vitest';
import { sikNedenleriAyir } from './sik-nedenler.ts';

const n = (code: string, l: string, active?: boolean) => ({ code, l, active });
const L = [n('A', 'Çapak'), n('B', 'Ayar'), n('C', 'Dişli'), n('D', 'Boyut'), n('E', 'Ezik'), n('F', 'Fire'), n('P', 'Pasif', false)];
const ayir = (s: [string, number][]) => {
  const b = sikNedenleriAyir(L, s.map(([kod, kayit]) => ({ kod, kayit })));
  return b && { sik: b.sik.map((x) => x.code), diger: b.diger.map((x) => x.code) };
};

describe('sikNedenleriAyir (4870 B10, B19)', () => {
  it('en sık beş neden önde, kalanı bugünkü sırasıyla diğerinde; hiçbiri kaybolmaz', () => {
    expect(ayir([['F', 9], ['A', 1], ['B', 3], ['C', 4], ['D', 5], ['E', 6]])).toEqual({ sik: ['F', 'E', 'D', 'C', 'B'], diger: ['A'] });
  });
  it('eşitlikte Türkçe ad sırası', () => {
    expect(ayir([['A', 2], ['B', 2], ['D', 2], ['C', 2]])?.sik).toEqual(['B', 'D', 'A', 'C']);
  });
  it('pasif ve bilinmeyen kod öne girmez, kayıt adedine de sayılmaz', () => {
    expect(ayir([['P', 90], ['YOK', 90], ['A', 4]])).toBeNull();
    expect(ayir([['P', 90], ['A', 5]])).toEqual({ sik: ['A'], diger: ['B', 'C', 'D', 'E', 'F'] });
  });
  it('okunamayan ya da beşten az kayıtta liste bölünmez; kalan neden yoksa da bölünmez', () => {
    expect(sikNedenleriAyir(L, null)).toBeNull();
    expect(ayir([['A', 4]])).toBeNull();
    expect(sikNedenleriAyir([n('A', 'Çapak')], [{ kod: 'A', kayit: 9 }])).toBeNull();
  });
});
