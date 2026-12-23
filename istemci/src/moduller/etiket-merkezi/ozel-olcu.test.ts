import { describe, expect, it } from 'vitest';
import { olcuCoz, olcuYazisi } from './ozel-olcu.ts';

describe('ozel-olcu', () => {
  it('virgül ondalıktır; sınır ve tek ondalık denetlenir', () => {
    expect(olcuCoz('62,5', '40')).toEqual({ olcu: { genislik: 62.5, yukseklik: 40 } });
    expect(olcuCoz('10', '300').olcu).toEqual({ genislik: 10, yukseklik: 300 });
    expect(olcuCoz('9,9', '40').enHatasi).toBe('En 10 ile 110 mm arasında olur.');
    expect(olcuCoz('110,1', '40').enHatasi).toBe('En 10 ile 110 mm arasında olur.');
    expect(olcuCoz('50', '301').boyHatasi).toBe('Boy 10 ile 300 mm arasında olur.');
    expect(olcuCoz('50,25', '40').enHatasi).toBe('En en çok bir ondalıkla yazılır.');
    expect(olcuCoz('', 'x')).toEqual({ olcu: null, enHatasi: 'En mm olarak yazılır.', boyHatasi: 'Boy mm olarak yazılır.' });
  });

  it('ölçü yazısı virgüllüdür', () => {
    expect(olcuYazisi({ genislik: 62.5, yukseklik: 40 })).toBe('62,5x40 mm');
  });
});
