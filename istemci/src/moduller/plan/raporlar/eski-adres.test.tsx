import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { rotalar } from '../rotalar.tsx';

// Kalkan rapor ve motor ayarı adresleri (5121): modülün rota listesindeki ekran açılır, varılan adresin tamamı okunur.
afterEach(cleanup);
function Adres() { const l = useLocation(); return <output data-testid="adres">{`${l.pathname}${l.search}${l.hash}`}</output>; }
const git = (adres: string): string | null => {
  const Ekran = rotalar.find((r) => r.yol === adres.split(/[?#]/)[0])!.ekran;
  render(<MemoryRouter initialEntries={[adres]}><Routes><Route path="/plan/ayarlar" element={null} /><Route path="*" element={<Ekran />} /></Routes><Adres /></MemoryRouter>);
  return screen.getByTestId('adres').textContent;
};

describe('eski rapor adresleri', () => {
  it.each([
    ['/plan/veri-sagligi', '/plan/ayarlar?yer=eksik'],
    ['/plan/plan-sagligi', '/plan/ayarlar?yer=saglik'],
    ['/plan/analiz', '/plan/ayarlar?yer=analiz'],
    ['/plan/motor-ayarlari', '/plan/ayarlar?yer=motor'],
    ['/plan/plan-sagligi?x=1&bolum=eski#sapma', '/plan/ayarlar?x=1&yer=saglik#sapma'],
  ])('%s, %s adresine gider', (eski, yeni) => { expect(git(eski)).toBe(yeni); });
});
