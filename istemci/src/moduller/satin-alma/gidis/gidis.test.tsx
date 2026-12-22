// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GIDIS_GECIKTI, GidisSatiri, gidisGeciktiMi } from './gidis.tsx';

afterEach(() => vi.useRealTimers());

describe('fason gidişi gösterimi (3709)', () => {
  it('bugün tesis günüdür: UTC gece yarısından sonra İstanbul günü ileridedir', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2099-01-10T21:30:00Z'));
    expect(gidisGeciktiMi('2099-01-10', false)).toBe(true);
    expect(gidisGeciktiMi('2099-01-11', false)).toBe(false);
    expect(gidisGeciktiMi('2099-01-10', true)).toBe(false);
    expect(gidisGeciktiMi(null, false)).toBe(false);
  });
  it('plan gidişi: "Gidiş: tarih (plan)", rozet yok; geçmişse gidiş gecikti rozeti', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2099-01-01T09:00:00Z'));
    const { rerender } = render(<GidisSatiri gidis="2099-01-03" />);
    expect(screen.getByText('Gidiş: 03.01.2099 (plan)')).toBeTruthy();
    expect(screen.queryByText(GIDIS_GECIKTI)).toBeNull();
    vi.setSystemTime(new Date('2099-01-20T09:00:00Z'));
    rerender(<GidisSatiri gidis="2099-01-04" />);
    expect(screen.getByText(GIDIS_GECIKTI)).toBeTruthy();
  });
  it('4702: planda olmayan adımda satır kaybolmaz, tarih türetilmez', () => {
    render(<GidisSatiri gidis={null} />);
    expect(screen.getByText('Gidiş: planda yok')).toBeTruthy();
  });
});
