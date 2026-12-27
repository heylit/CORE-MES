import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { rotalar } from './rotalar.tsx';

function Adres() {
  const { pathname, search } = useLocation();
  const git = useNavigate();
  return <button type="button" onClick={() => { void git(-1); }}>{`${pathname}${search}`}</button>;
}
const ac = (adres: string) => render(
  <MemoryRouter initialEntries={['/once', adres]}>
    <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}<Route path="*" element={<Adres />} /></Routes>
  </MemoryRouter>,
);
afterEach(cleanup);

// 5369: eski Malzeme 360 adresleri (yer imi, eski bağlantı).
it.each([
  ['/malzeme-izi/9', '/malzemeler?no=9&sekme=stok'],
  ['/malzeme-izi/abc', '/malzemeler?no=abc&sekme=stok'],
  ['/malzeme-izi', '/malzemeler'],
  ['/malzeme-izi?ara=%C3%A7ubuk&sayfa=2', '/malzemeler?ara=%C3%A7ubuk'],
])('%s kartın ya da katalogun adresine gider, geri tuşu ona dönmez', async (eski, yeni) => {
  ac(eski);
  const adres = await screen.findByRole('button');
  expect(adres.textContent).toBe(yeni);
  adres.click();
  expect(await screen.findByText('/once')).toBeTruthy();
});
