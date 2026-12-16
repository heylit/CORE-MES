import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useFirmaLogoSecimi, type LogoCariSecenegi } from './firma-logo-yuvasi.tsx';

// 4515 D4: yuva kurulmamışken (testte, başka giriş noktasında) firma araması yalnız CORE'dadır: Logo satırı, ileti ve pencere yoktur.
const SECENEK: LogoCariSecenegi = { logoKayitNo: 1, kod: '120.ORN.01', ad: 'ORN Firma', kaynak: null };
afterEach(() => { cleanup(); });

describe('firma Logo yuvası kurulmamış', () => {
  it('boş liste, ileti yok, aranmıyor; al çağrılsa da pencere çizilmez', () => {
    let son: ReturnType<typeof useFirmaLogoSecimi> | undefined;
    const alindiSonra = vi.fn();
    function Deneme() {
      son = useFirmaLogoSecimi('ORN firma', { tur: 'musteri', alindiSonra });
      return <div data-testid="pencere">{son.pencere}</div>;
    }
    const { getByTestId } = render(<Deneme />);
    expect(son?.secenekler).toEqual([]);
    expect(son?.ileti).toBeNull();
    expect(son?.araniyor).toBe(false);
    act(() => { son?.al(SECENEK); });
    expect(getByTestId('pencere').childElementCount).toBe(0);
    expect(son?.pencere).toBeFalsy();
    expect(alindiSonra).not.toHaveBeenCalled();
  });
});
