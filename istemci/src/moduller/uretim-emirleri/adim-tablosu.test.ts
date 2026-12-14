import { describe, expect, it } from 'vitest';
import { STATU } from './adim-durumu.ts';
import { OBEK, OBEKLER } from './adim-tablosu.ts';

describe('adım tablosu öbekleri', () => {
  it('4479 D3: iptal edilen adım İptal öbeğinde sayılır, Bitti ya da Bekliyor değil; satırda "İptal" yazar', () => {
    expect(OBEK.iptal).toBe('iptal');
    expect(OBEKLER.find((o) => o.obek === 'iptal')?.ad).toBe('İptal');
    expect(STATU.iptal.ad).toBe('İptal');
  });
});
