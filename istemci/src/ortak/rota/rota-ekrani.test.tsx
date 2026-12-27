import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { ModulRotasi } from './kesif.ts';
import { RotaEkrani } from './rota-ekrani.tsx';

function Ekran() {
  const { pathname, search } = useLocation();
  const [yazi, yaziYaz] = useState('');
  return <><h1>{pathname + search}</h1><input aria-label="Yazı" value={yazi} onChange={(e) => { yaziYaz(e.target.value); }} /></>;
}
function Git({ yol }: { yol: string | number }) {
  const git = useNavigate();
  return <button type="button" onClick={() => { if (typeof yol === 'number') void git(yol); else void git(yol); }}>{`Git ${String(yol)}`}</button>;
}
function ac(rotalar: Omit<ModulRotasi, 'ekran'>[], ilk: string, hedef: string) {
  render(
    <MemoryRouter initialEntries={[ilk]}>
      <Git yol={hedef} /><Git yol={-1} />
      <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<RotaEkrani rota={{ ...r, ekran: Ekran }} />} />)}</Routes>
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('Yazı'), { target: { value: 'ilk' } });
  fireEvent.click(screen.getByRole('button', { name: `Git ${hedef}` }));
  expect(screen.getByRole('heading').textContent).toBe(hedef);
}
const yazi = () => screen.getByLabelText<HTMLInputElement>('Yazı').value;
afterEach(cleanup);

describe('aynı rotada başka adrese geçiş (kart 5290)', () => {
  it('başka kayda geçince de Geri ile dönünce de ekran boş kurulur', () => {
    ac([{ yol: '/a/:id' }], '/a/1', '/a/2');
    expect(yazi()).toBe('');
    fireEvent.change(screen.getByLabelText('Yazı'), { target: { value: 'ikinci' } });
    fireEvent.click(screen.getByRole('button', { name: 'Git -1' }));
    expect(screen.getByRole('heading').textContent).toBe('/a/1');
    expect(yazi()).toBe('');
  });

  it('iki parçalı adreste parçalardan biri değişince yeniden kurulur', () => {
    ac([{ yol: '/a/:id/duzenle/:revizyonId' }], '/a/1/duzenle/12', '/a/11/duzenle/2');
    expect(yazi()).toBe('');
  });

  it('aynı kaydın sekmesi ya da süzgeci değişince yazılan durur', () => {
    ac([{ yol: '/a/:id' }], '/a/1', '/a/1?bolum=sayim');
    expect(yazi()).toBe('ilk');
  });

  it('bölüm gezdiren ekran, bölümü ve açtığı kayıt değişince kurulu kalır', () => {
    const rotalar = [{ yol: '/a' }, { yol: '/a/:gorunum' }, { yol: '/a/:gorunum/:kimlik' }];
    ac(rotalar, '/a', '/a/kisiler');
    expect(yazi()).toBe('ilk');
    cleanup();
    ac(rotalar, '/a/kisiler', '/a/kisiler/5');
    expect(yazi()).toBe('ilk');
  });

  it('listesi yanında duran ekran başka kayda geçince kurulu kalır', () => {
    ac([{ yol: '/a/:id', yanListe: true }], '/a/1', '/a/2');
    expect(yazi()).toBe('ilk');
  });
});
