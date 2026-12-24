import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { PERFORMANS_ANAHTARI, performansOku, performansiSifirla } from '../veri/gorunum.ts';
import { Kabuk } from './Kabuk.tsx';

const izlenen = vi.hoisted(() => ({ tetik: null as (() => void) | null }));
vi.mock('../veri/takilma.ts', async (asil) => ({
  ...await asil<object>(),
  takilmaIzle: (tetik: () => void) => { izlenen.tetik = tetik; return () => { izlenen.tetik = null; }; },
}));

const NOT = 'Cihaz yavaşladı; bu oturumda hareketler sadeleşti.';

function takil() {
  render(
    <MemoryRouter initialEntries={['/stok']}>
      <Kabuk sayfalar={SAYFALAR} kullaniciAdi="Deneme Kişi" cikis={() => undefined} islemler={[]}><p>icerik</p></Kabuk>
    </MemoryRouter>,
  );
  expect(screen.queryByText(NOT)).toBeNull();
  act(() => { izlenen.tetik?.(); });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PERFORMANS_ANAHTARI, 'kapali');
  performansiSifirla();
  vi.stubGlobal('matchMedia', (sorgu: string) => ({ matches: false, media: sorgu, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => { vi.unstubAllGlobals(); performansiSifirla(); });

describe('sadeleşme notu (kart 4995)', () => {
  it('takılınca sade kipe geçer ve notu gösterir; yenilenen sayfada yine sadeleşir ama notu tekrarlamaz', () => {
    takil();
    expect(performansOku()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tamam' }));
    expect(screen.queryByText(NOT)).toBeNull();

    cleanup();
    performansiSifirla();
    takil();
    expect(performansOku()).toBe(true);
    expect(screen.queryByText(NOT)).toBeNull();
  });
});
