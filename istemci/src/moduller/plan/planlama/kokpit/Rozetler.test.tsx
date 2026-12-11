import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GerideRozeti, HazirlikRozeti } from './Rozetler.tsx';

afterEach(() => { cleanup(); });

// Kokpit'in örnek planında rozetleri çıkaran sayım ve hazırlık verisi yoktur; rozetler kendi başına sınanır.
describe('Kokpit süzgeç rozetleri', () => {
  it('geride rozeti adedi ve iş sayısını yazar, basılı hâli aria-pressed ile söyler, basınca değiştirir', () => {
    const degistir = vi.fn();
    render(<GerideRozeti adet={12} isSayisi={3} basili={false} kapali={false} degistir={degistir} />);
    const d = screen.getByRole('button', { name: '12 adet geride, 3 süren iş sayımda plana göre geride' });
    expect(d.getAttribute('aria-pressed')).toBe('false');
    expect(d.hasAttribute('data-geride')).toBe(true);
    expect(d.textContent).toBe('12gerideadet geride · 3 iş');
    fireEvent.click(d);
    expect(degistir).toHaveBeenCalledTimes(1);
    cleanup();
    render(<GerideRozeti adet={0} isSayisi={0} basili kapali degistir={degistir} />);
    const b = screen.getByRole('button');
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(b.hasAttribute('data-geride')).toBe(false);
    expect((b as HTMLButtonElement).disabled).toBe(true);
  });

  it('hazırlıksız rozeti ufku ve iş sayısını tanımında yazar, basılı hâli aria-pressed ile söyler', () => {
    const degistir = vi.fn();
    render(<HazirlikRozeti isSayisi={2} basili={false} kapali={false} degistir={degistir} />);
    const d = screen.getByRole('button', { name: /^2 iş hazırlıksız: .*önümüzdeki 24 açık saatte başlayacak/ });
    expect(d.getAttribute('aria-pressed')).toBe('false');
    expect(d.getAttribute('title')).toBe(d.getAttribute('aria-label'));
    fireEvent.click(d);
    expect(degistir).toHaveBeenCalledTimes(1);
    cleanup();
    render(<HazirlikRozeti isSayisi={0} basili kapali={false} degistir={degistir} />);
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('true');
  });
});
