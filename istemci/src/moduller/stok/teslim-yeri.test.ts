import { describe, expect, it } from 'vitest';
import type { Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { banaCikan, teslimAlIstasyonu } from './teslim-yeri.ts';

const uc = (istasyonId: number | null) => ({ konumId: 1, kod: 'K', ad: null, istasyonId });
const teslim = (hedefIstasyonId: number | null) => ({ hedef: uc(hedefIstasyonId) }) as unknown as Teslim;
const kutu = (o: Partial<TeslimKutusuCevabi>): TeslimKutusuCevabi => ({
  gelenler: [], gonderdiklerim: [], isteklerim: [], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [], harita: null, zemin: null,
  istasyonlar: [{ id: 1, kod: 'F1', ad: 'Freze 1' }, { id: 2, kod: 'T1', ad: 'Torna 1' }], buradakiIstasyonId: null, ...o,
});

describe('teslimAlIstasyonu (Akış A provası D2)', () => {
  it('istasyon bilinmiyorsa ilk istasyon yerine son seçileni, o da yoksa gelen teslimin istasyonunu açar; 3085: ilk istasyon kendiliğinden seçilmez', () => {
    expect(teslimAlIstasyonu(kutu({}), null, 2)).toBe(2);
    expect(teslimAlIstasyonu(kutu({ gelenler: [teslim(null), teslim(2)] }), null, null)).toBe(2);
    expect(teslimAlIstasyonu(kutu({}), null, null)).toBeNull();
    expect(teslimAlIstasyonu(kutu({ istasyonlar: [{ id: 3, kod: 'F3', ad: 'Freze 3' }] }), null, null)).toBe(3);
  });
  it('terminalden gelen odak ve kişinin bulunduğu istasyon önce gelir; kapsam dışı son seçim kullanılmaz', () => {
    expect(teslimAlIstasyonu(kutu({ buradakiIstasyonId: 1 }), 2, 2)).toBe(2);
    expect(teslimAlIstasyonu(kutu({ buradakiIstasyonId: 1 }), null, 2)).toBe(1);
    expect(teslimAlIstasyonu(kutu({}), null, 9)).toBeNull();
  });
  it('4653: terminalde açık istasyon odaktan sonra, kişinin bulunduğu istasyondan ve son seçimden önce gelir; kapsam dışıysa atlanır', () => {
    expect(teslimAlIstasyonu(kutu({ buradakiIstasyonId: 1 }), null, 1, 'T1')).toBe(2);
    expect(teslimAlIstasyonu(kutu({ buradakiIstasyonId: 1 }), 1, null, 'T1')).toBe(1);
    expect(teslimAlIstasyonu(kutu({ buradakiIstasyonId: 1 }), null, 2, 'X9')).toBe(1);
    expect(teslimAlIstasyonu(kutu({}), null, null, 'X9')).toBeNull();
  });
});

describe('başkasının teslimi (5350)', () => {
  const baskasinin = (hedefIstasyonId: number) => ({ ...teslim(hedefIstasyonId), baskasinin: true as const });
  it('panel başkasına gelen teslimin istasyonunda açılmaz; benimki varsa onunkinde açılır', () => {
    expect(teslimAlIstasyonu(kutu({ gelenler: [baskasinin(1)] }), null, null)).toBeNull();
    expect(teslimAlIstasyonu(kutu({ gelenler: [baskasinin(1), teslim(2)] }), null, null)).toBe(2);
  });
  it('yalnız konum olarak seçilen istasyonda çıkar; işaretsiz teslim konumdan bağımsız çıkar', () => {
    expect([null, 1, 2].map((i) => banaCikan(baskasinin(1), i))).toEqual([false, true, false]);
    expect([null, 1, 2].map((i) => banaCikan(teslim(1), i))).toEqual([true, true, true]);
  });
});
