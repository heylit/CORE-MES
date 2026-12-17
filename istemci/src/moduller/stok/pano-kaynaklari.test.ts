import { describe, expect, it } from 'vitest';
import type { StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { eksikEmirKalemi } from './pano-kaynaklari.tsx';

const ozet = (eksikEmir: number | null) => ({ eksikEmir }) as unknown as StokOzetiCevabi;

describe('stok rol panosu kaynağı (4594 D2)', () => {
  it('malzemesi eksik emir sayısı emir listesine götüren tek kalemdir', () => {
    const [k] = eksikEmirKalemi(ozet(4));
    expect(k?.baslik).toBe('4 emrin malzemesi stokta yetmiyor');
    expect(k?.yol).toBe('/uretim-emirleri');
  });

  it('sıfır ya da yetkisiz (null) sayıda kalem yok', () => {
    expect(eksikEmirKalemi(ozet(0))).toEqual([]);
    expect(eksikEmirKalemi(ozet(null))).toEqual([]);
  });
});
