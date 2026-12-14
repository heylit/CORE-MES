import { describe, expect, it } from 'vitest';
import { listeKopyasi, paketiYerineKoy, sonOkumaSayaci } from './liste.ts';

describe('4244 E1 paketiYerineKoy', () => {
  const p = (id: string, updatedAt: number, no = id) => ({ id, updatedAt, no });
  it('aynı kimliği yerine koyar, yeni kimliği ekler; son değişen üstte', () => {
    const l = [p('b', 3), p('a', 2), p('c', 1)];
    expect(paketiYerineKoy(l, p('c', 9, 'yeni')).map((x) => `${x.id}:${x.no}`)).toEqual(['c:yeni', 'b:b', 'a:a']);
    expect(paketiYerineKoy(l, p('d', 0)).map((x) => x.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(l.map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('4244 E1 sonOkumaSayaci (Arayüz notu)', () => {
  it('yalnız en son başlayan okuma geçerlidir; önce başlayan geç dönse de yazmaz', () => {
    const s = sonOkumaSayaci();
    const a = s.baslat(), b = s.baslat();
    expect(s.gecerli(a)).toBe(false);
    expect(s.gecerli(b)).toBe(true);
    expect(s.gecerli(s.baslat())).toBe(true);
    expect(s.gecerli(b)).toBe(false);
  });
});

describe('4488 listeKopyasi', () => {
  it('hazır çizim verisini bırakır, öteki alanlar ve dosyalar aynı kalır; asıl paket değişmez', () => {
    const files = [{ name: 'ORN-1.pdf' }];
    const n = { id: 'a', updatedAt: 1, files, derived: { k: new Float32Array(3) } };
    const k = listeKopyasi(n);
    expect('derived' in k).toBe(false);
    expect(k.files).toBe(files);
    expect('derived' in n).toBe(true);
    const yok: { id: string; derived?: unknown } = { id: 'b' };
    expect(listeKopyasi(yok)).toBe(yok);
  });
});
