import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ornekCalisma } from '../motor/ornek.ts';
import { PersonelUyarisi } from './PersonelUyarisi.tsx';
import type { TaslakYazici } from './taslak.ts';

// 4302: kısayol Kokpit kilitliyken (tur, bölme önizlemesi, plan dizilirken) basılmaz; taslak yazarken de basılmaz.
afterEach(cleanup);
const taslak = (mesgul: boolean) => ({ mesgul, yaz: vi.fn(() => Promise.resolve(true)) }) as unknown as TaslakYazici;
const ciz = (kilitli: boolean, mesgul: boolean) => render(<PersonelUyarisi c={{ ...ornekCalisma(), kapali: ['personel'] }} taslak={taslak(mesgul)} kilitli={kilitli} bildir={vi.fn()} />);

describe('PersonelUyarisi kısayol kilidi (4302)', () => {
  it('serbestken açık', () => {
    ciz(false, false);
    expect((screen.getByRole('button', { name: 'Kısıtı aç' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('Kokpit kilitliyken kapalı', () => {
    ciz(true, false);
    expect((screen.getByRole('button', { name: 'Kısıtı aç' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('taslak yazarken kapalı', () => {
    ciz(false, true);
    expect((screen.getByRole('button', { name: 'Kısıtı aç' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
