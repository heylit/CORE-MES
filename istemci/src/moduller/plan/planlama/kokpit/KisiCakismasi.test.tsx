import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { KokpitModeli } from './kurallar.ts';
import type { KisiCakismasi as Cakisma } from './kisi-cakismasi.ts';
import { KisiCakismasi } from './KisiCakismasi.tsx';

// 5291 b: çipteki sayı listedeki satır sayısıdır; satır işi planda gösterir; Kokpit kilitliyken (tur, bölme önizlemesi) açılmaz.
afterEach(cleanup);
const m = {
  isler: { a: { id: 'a', job: 'E1', ad: 'Torna', m: 'T1' }, b: { id: 'b', job: 'E2', ad: 'Freze', m: 'T2' } },
  emirler: [{ id: 'E1', no: 'UE-1' }, { id: 'E2', no: 'UE-2' }], tezgahlar: [{ id: 'T1', kod: 'ORN-T1' }, { id: 'T2', kod: 'ORN-T2' }],
} as unknown as KokpitModeli;
const x: Cakisma = { isler: ['a', 'b'], kisiler: ['ORN Ali'], eksik: 0, araliklar: [{ S: 9, C: 11 }] };
const ciz = (l: Cakisma[], kilitli = false) => {
  const goster = vi.fn();
  render(<KisiCakismasi l={l} m={m} zaman={(t) => `19.10 Pzt ${String(t).padStart(2, '0')}:00`} emirKisa={(no) => no} kilitli={kilitli} goster={goster} />);
  return goster;
};

describe('KisiCakismasi (5291)', () => {
  it('çakışma yoksa çip yok', () => {
    ciz([]);
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('sayı satır sayısıdır; satırda saat, işler ve kişi yazar, basınca iş planda gösterilir ve liste kapanır', () => {
    const goster = ciz([x, { ...x, isler: ['a', 'silinmis'], araliklar: [{ S: 12, C: 13 }] }]);
    const cip = screen.getByRole('button', { name: /Aynı kişi iki işte.*2$/ });
    fireEvent.click(cip);
    const satirlar = screen.getAllByRole('menuitem');
    expect(satirlar).toHaveLength(2);
    expect(satirlar[0]!.textContent).toBe('19.10 Pzt 09:00–11:00ORN-T1 (UE-1 Torna) ve ORN-T2 (UE-2 Freze)İkisine de o saatte yalnız ORN Ali bakabiliyor');
    fireEvent.click(satirlar[0]!);
    expect(goster.mock.calls).toEqual([['E2', 'b']]);
    expect(screen.queryByRole('menuitem')).toBeNull();
  });
  it('Kokpit kilitliyken açılmaz', () => {
    ciz([x], true);
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  });
});
