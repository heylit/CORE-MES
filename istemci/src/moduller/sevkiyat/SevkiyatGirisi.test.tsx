// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DigerSayfalar } from './DigerSayfalar.tsx';
import { rotalar } from './rotalar.tsx';

// Hangi adresin hangi sayfayı açtığı ölçülür; sayfaların içi kendi testlerindedir.
vi.mock('./SevkiyatIsleri.tsx', () => ({ SevkiyatIsleri: () => <p>EKRAN işler</p> }));
vi.mock('./SevkiyatPlani.tsx', () => ({ SevkiyatPlani: () => <p>EKRAN hafta</p> }));
vi.mock('./TekRota.tsx', () => ({ TekRota: () => <p>EKRAN rota hesabı</p> }));
vi.mock('./Noktalar.tsx', () => ({ Noktalar: () => <p>EKRAN noktalar</p> }));
vi.mock('./Araclar.tsx', () => ({ Araclar: () => <p>EKRAN araçlar</p> }));
vi.mock('./KontrolMaddeleri.tsx', () => ({ KontrolMaddeleri: () => <p>EKRAN kontrol listesi</p> }));
vi.mock('./Yukleme.tsx', () => ({ Yukleme: () => <p>EKRAN yükleme</p> }));

afterEach(cleanup);
const Adres = () => <output>{useLocation().pathname + useLocation().search}</output>;
const ac = (adres: string) => render(<MemoryRouter initialEntries={[adres]}><Adres /><Routes>
  {rotalar.map((r) => <Route key={r.yol} path={r.yol} Component={r.ekran} />)}
  <Route path="/menu" element={<DigerSayfalar />} />
</Routes></MemoryRouter>);

describe('Sevkiyat adresleri (5104)', () => {
  it.each([
    // [açılan adres, görünen sayfa, adres çubuğunda kalan]
    ['/sevkiyat', 'işler', '/sevkiyat/tum-isler'],
    ['/sevkiyat?gun=geciken', 'işler', '/sevkiyat/tum-isler?gun=geciken'],
    ['/sevkiyat/tum-isler?ara=ORN-1', 'işler', '/sevkiyat/tum-isler?ara=ORN-1'],
    ['/sevkiyat/tum-isler?kontrol=eksik', 'işler', '/sevkiyat/tum-isler?kontrol=eksik'],
    ['/sevkiyat/hafta', 'hafta', '/sevkiyat/hafta'],
    ['/sevkiyat?tarih=2030-05-02&is=7', 'hafta', '/sevkiyat/hafta?tarih=2030-05-02&is=7'],
    ['/sevkiyat?is=7', 'hafta', '/sevkiyat/hafta?is=7'],
    ['/sevkiyat?gorunum=gun', 'hafta', '/sevkiyat/hafta?gorunum=gun'],
    ['/sevkiyat?yeni=1', 'hafta', '/sevkiyat/hafta?yeni=1'],
    ['/sevkiyat?adim=hazirla', 'hafta', '/sevkiyat/hafta?adim=hazirla'],
    ['/sevkiyat/tek-rota', 'rota hesabı', '/sevkiyat/tek-rota'],
    ['/sevkiyat/noktalar?arama=ORN', 'noktalar', '/sevkiyat/noktalar?arama=ORN'],
    ['/sevkiyat/araclar', 'araçlar', '/sevkiyat/araclar'],
    ['/sevkiyat/kontrol-listesi', 'kontrol listesi', '/sevkiyat/kontrol-listesi'],
    ['/sevkiyat/yukleme', 'yükleme', '/sevkiyat/yukleme'],
  ])('%s → %s', (adres, sayfa, kalan) => {
    ac(adres);
    expect(screen.getByText(/^EKRAN/).textContent).toBe(`EKRAN ${sayfa}`);
    expect(screen.getByRole('status').textContent).toBe(kalan);
  });

  it('açık olan sayfa "Diğer" menüsünde yoktur', () => {
    render(<MemoryRouter initialEntries={['/sevkiyat/araclar']}><DigerSayfalar /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer sevkiyat sayfaları' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Rota hesapla', 'Noktalar', 'Kontrol listesi']);
  });

  it('şeritten kalkan her sayfa "Diğer" menüsünden açılır', () => {
    ac('/menu');
    fireEvent.click(screen.getByRole('button', { name: 'Diğer sevkiyat sayfaları' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Rota hesapla', 'Noktalar', 'Araçlar', 'Kontrol listesi']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Noktalar' }));
    expect(screen.getByText('EKRAN noktalar')).toBeTruthy();
  });
});
