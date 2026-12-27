import { describe, expect, test } from 'vitest';
import { katalogaDonuluyor, katalogDurumunuAl, katalogDurumunuSakla, kartKomsulari } from './donus.ts';

const DURUM = { ara: 'C45', sec: {}, sayfa: 3, siralama: null } as unknown as Parameters<typeof katalogDurumunuSakla>[0];
const hepsi = () => true;

describe('5369 önceki ve sonraki kart', () => {
  test('saklanan sırada gezer; uçlarda komşu yok, listede olmayan kartta ok yok', () => {
    katalogDurumunuSakla(DURUM, ['c', 'a', 'b']);
    expect(kartKomsulari('a', hepsi)).toEqual({ onceki: 'c', sonraki: 'b', sira: 2, toplam: 3 });
    expect(kartKomsulari('c', hepsi)?.onceki).toBeNull();
    expect(kartKomsulari('b', hepsi)?.sonraki).toBeNull();
    expect(kartKomsulari('x', hepsi)).toBeNull();
  });
  test('gezerken silinen kart atlanır', () => {
    katalogDurumunuSakla(DURUM, ['c', 'a', 'b']);
    expect(kartKomsulari('c', (k) => k !== 'a')).toEqual({ onceki: null, sonraki: 'b', sira: 1, toplam: 2 });
  });
  test('kataloga dönüş liste durumunu bir kez verir; gezilen liste ondan etkilenmez', () => {
    katalogDurumunuSakla(DURUM, ['c', 'a']);
    katalogaDonuluyor();
    expect(katalogDurumunuAl()).toEqual(DURUM);
    expect(katalogDurumunuAl()).toBeNull();
    expect(kartKomsulari('a', hepsi)?.onceki).toBe('c');
  });
});
