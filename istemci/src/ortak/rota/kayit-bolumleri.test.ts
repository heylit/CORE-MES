import { describe, expect, it } from 'vitest';
import { kayitBolumleriTopla, type KayitBolumu } from './kayit-bolumleri.tsx';

const b = (anahtar: string, sira: number, ek: Partial<KayitBolumu> = {}): { kayitBolumu: KayitBolumu } =>
  ({ kayitBolumu: { anahtar, sira, islem: 'formlar.oku', bolum: () => null, ...ek } });

describe('Kayıt bölümleri', () => {
  it('sırasıyla toplanır; eksik, biçimsiz, bilinmeyen işlemli ve yinelenen bölüm dosyasını söyleyerek düşer', () => {
    expect(kayitBolumleriTopla({ a: b('iki', 2), b: b('bir', 1) }).map((x) => x.anahtar)).toEqual(['bir', 'iki']);
    expect(() => kayitBolumleriTopla({ 'x.tsx': {} })).toThrow(/vermiyor.*x\.tsx/);
    expect(() => kayitBolumleriTopla({ 'x.tsx': b('Büyük Ad', 1) })).toThrow(/biçime uymuyor.*x\.tsx/);
    expect(() => kayitBolumleriTopla({ 'x.tsx': b('a', 1, { islem: 'yok.yok' as KayitBolumu['islem'] }) })).toThrow(/kayıtlı değil.*x\.tsx/);
    expect(() => kayitBolumleriTopla({ 'x.tsx': b('a', 1), 'y.tsx': b('a', 2) })).toThrow(/x\.tsx, y\.tsx/);
  });
});
