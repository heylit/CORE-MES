import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { LogodakiSatir } from '#paylasilan/sozlesme/logo.ts';
import { LogodakiSatirBilgisi } from './LogodakiSatir.tsx';

afterEach(cleanup);
const satir = (ek: Partial<LogodakiSatir> = {}): LogodakiSatir =>
  ({ satirId: 1, kod: 'ORN-1', miktar: '10', sevkEdilen: '4', kapali: false, iptal: false, onay: 'sevk-edilebilir', ...ek });
const metin = (s: LogodakiSatir | null, coreSevk: number | null, iadeYerine?: number) => {
  const { container } = render(<LogodakiSatirBilgisi satir={s} coreSevk={coreSevk} {...(iadeYerine === undefined ? {} : { iadeYerine })} />);
  const m = container.textContent;
  cleanup();
  return m;
};

describe('Kalemin Logo\'daki sevki (4635 D3)', () => {
  it('fark yalnız iki sayı ayrıyken yazılır; CORE sevki ölçülmüyorsa ve satır iptalse yazılmaz', () => {
    expect(metin(satir(), 4)).toBe('Logo\'da 4');
    expect(metin(satir({ sevkEdilen: '4.000' }), 4)).toBe('Logo\'da 4');
    expect(metin(satir(), 2)).toBe('Logo\'da 4Farklı');
    expect(metin(satir(), null)).toBe('Logo\'da 4');
    expect(metin(satir({ iptal: true }), 2)).toBe('Logo\'da 4İptal');
  });
  it('5818: iadenin yerine giden adet farkı açıklıyorsa fark yazılmaz', () => {
    expect([metin(satir(), 6, 2), metin(satir(), 4, 2), metin(satir(), 5, 2)]).toEqual(['Logo\'da 4', 'Logo\'da 4', 'Logo\'da 4Farklı']);
  });
  it('satırın hali; Logo satırı ya da onayı bilinmiyorsa öyle yazar', () => {
    expect(metin(satir({ kapali: true }), 4)).toBe('Logo\'da 4Kapandı');
    expect(metin(satir({ onay: 'oneri' }), 4)).toBe('Logo\'da 4Öneri');
    expect(metin(satir({ onay: 'sevk-edilemez' }), 4)).toBe('Logo\'da 4Sevk edilemez');
    expect(metin(satir({ onay: null }), 4)).toBe('Logo\'da 4Onayı bilinmiyor');
    expect(metin(null, 4)).toBe('Logo\'da bilinmiyor');
  });
});
