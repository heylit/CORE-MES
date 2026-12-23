import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../ik/disari.ts', () => ({ IkDisSayfa: ({ madde, children }: { madde: string; children: ReactNode }) => <><p>gezinme {madde}</p>{children}</> }));
vi.mock('./Vardiya.tsx', () => ({
  IK_VARDIYA_YOLU: '/ik/vardiya', VardiyaEkrani: () => <p>vardiya düzeni</p>, PersonelEkrani: () => null, TakvimEkrani: () => null,
}));
const { rotalar } = await import('./rotalar.tsx');

afterEach(cleanup);

describe('Vardiya rotaları', () => {
  it('vardiya düzeni İK adresinde İK gezinmesiyle, kendi adresinde tek başına açılır (1934 a, 4879 a)', () => {
    const ac = (adres: string) => render(
      <MemoryRouter initialEntries={[adres]}><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes></MemoryRouter>,
    );
    ac('/ik/vardiya');
    expect(screen.getByText('vardiya düzeni')).toBeTruthy();
    expect(screen.getByText('gezinme vardiya')).toBeTruthy();
    cleanup();
    ac('/vardiya');
    expect(screen.getByText('vardiya düzeni')).toBeTruthy();
    expect(screen.queryByText(/gezinme/)).toBeNull();
  });
});
