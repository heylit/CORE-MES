import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { Material, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import { Malzemeler } from './Malzemeler.tsx';
import { Tedarikciler } from './Tedarikciler.tsx';

// 3906 b: merkezin eski HTML tabloları (Malzemeler, Tedarikçiler) Malzeme Kataloğu ızgarasında.
const malzeme = (id: string, code: string, name: string, category: string): Material =>
  ({ id, code, name, category, unit: 'kg', spec: '', aliases: [], notes: '', createdAt: 0 }) as Material;
const tedarikci = (id: string, name: string, status: Supplier['status'], rating: number | null): Supplier =>
  ({ id, name, categories: ['Hammadde'], contact: '', phone: '', email: '', city: 'ORN-Şehir', taxNo: '', status, rating, notes: '', evals: [], createdAt: 0 }) as Supplier;

let adres = '';
function Adres() { adres = useLocation().search; return null; }
function ciz(ekran: ReactNode, ilkAdres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  return render(<QueryClientProvider client={istemci}><MemoryRouter initialEntries={[ilkAdres]}><Adres />{ekran}</MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main><div id="gres" hidden></div>';
  tabloTercihleriniSifirla();
  setFiyatKilidi(false);
  S.requests = {};
  S.materials = { m1: malzeme('m1', 'ORN-001', 'ORN çubuk', 'Çelik'), m2: malzeme('m2', 'ORN-002', 'ORN levha', 'Alüminyum') };
  S.suppliers = { t1: tedarikci('t1', 'ORN Tedarik A', 'approved', 4), t2: tedarikci('t2', 'ORN Tedarik B', 'suspended', null) };
  S.settings = { ...DEFAULT_SETTINGS };
  V.page = 'materials'; V.id = null; V.mcat = '';
  bump();
});
afterEach(() => { cleanup(); setFiyatKilidi(false); });

describe('Malzemeler ızgarası', () => {
  it('satırlar tabloda; kategori çipi merkezin görünüm durumunu, arama adresi değiştirir; satır malzeme sayfasını açar', () => {
    ciz(<Malzemeler />);
    const tablo = screen.getByRole('table', { name: 'Malzemeler' });
    expect(within(tablo).getByText('ORN çubuk')).toBeTruthy();
    expect(within(tablo).getByText('ORN levha')).toBeTruthy();
    // Sütun başı menüsü (3881 ızgarası); sütun süzgeci bu menüdedir, ayrı düğme yoktur (4133).
    expect(within(tablo).getByRole('button', { name: 'Malzeme sütunu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Süzgeç satırı/ })).toBeNull();

    fireEvent.click(within(screen.getByRole('group', { name: 'Kategori' })).getByRole('button', { name: 'Çelik' }));
    expect(V.mcat).toBe('Çelik');
    cleanup();
    ciz(<Malzemeler />);
    const suzulen = screen.getByRole('table', { name: 'Malzemeler' });
    expect(within(suzulen).getByText('ORN çubuk')).toBeTruthy();
    expect(within(suzulen).queryByText('ORN levha')).toBeNull();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme ara' }), { target: { value: 'ORN-001' } });
    expect(adres).toBe('?ara=ORN-001');
    fireEvent.click(within(suzulen).getByText('ORN çubuk'));
    expect(V.page).toBe('material');
    expect(V.id).toBe('m1');
  });

  it('fiyatı görmeyen okuyucuda fiyat sütunları çizilmez, kilit notu çıkar', () => {
    setFiyatKilidi(true);
    ciz(<Malzemeler />);
    const basliklar = within(screen.getByRole('table', { name: 'Malzemeler' })).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.some((b) => b.includes('Son alış'))).toBe(false);
    expect(basliklar.some((b) => b.includes('İlk alışa göre'))).toBe(false);
    expect(basliklar.some((b) => b.includes('Teklif veren'))).toBe(true);
    expect(screen.getByText(/Fiyat sütunları/)).toBeTruthy();
  });
});

describe('Tedarikçiler ızgarası', () => {
  it('fiyatı görmeyen okuyucuda Harcama sütunu çizilmez, kilit notu çıkar', () => {
    V.page = 'suppliers';
    setFiyatKilidi(true);
    ciz(<Tedarikciler />);
    const basliklar = within(screen.getByRole('table', { name: 'Tedarikçiler' })).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.some((b) => b.includes('Harcama'))).toBe(false);
    expect(basliklar.some((b) => b.includes('Kalite onayı'))).toBe(true);
    expect(screen.getByText(/Harcama sütunu/)).toBeTruthy();
    cleanup();
    setFiyatKilidi(false);
    ciz(<Tedarikciler />);
    expect(within(screen.getByRole('table', { name: 'Tedarikçiler' })).getAllByRole('columnheader').some((h) => (h.textContent ?? '').includes('Harcama'))).toBe(true);
  });

  it('kalite onayı rozet, puan yıldızla; arama süzer, satır tedarikçi sayfasını açar', () => {
    V.page = 'suppliers';
    ciz(<Tedarikciler />);
    const tablo = screen.getByRole('table', { name: 'Tedarikçiler' });
    expect(within(tablo).getByText('Onaylı')).toBeTruthy();
    expect(within(tablo).getByText('Askıda')).toBeTruthy();
    expect(within(tablo).getByLabelText('puanınız 4 / 5')).toBeTruthy();
    expect(within(tablo).getAllByText('puan yok').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Tedarikçi ara' }), { target: { value: 'Tedarik B' } });
    expect(adres).toBe('?ara=Tedarik+B');
    cleanup();
    ciz(<Tedarikciler />, `/${adres}`);
    const suzulen = screen.getByRole('table', { name: 'Tedarikçiler' });
    expect(within(suzulen).queryByText('ORN Tedarik A')).toBeNull();
    fireEvent.click(within(suzulen).getByText('ORN Tedarik B'));
    expect(V.page).toBe('supplier');
    expect(V.id).toBe('t2');
  });
});
