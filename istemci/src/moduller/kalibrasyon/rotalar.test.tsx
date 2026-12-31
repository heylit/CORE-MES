import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SAYFALAR, menudeGorunur, sayfaGorunurMu } from '#paylasilan/sayfalar.ts';
import { IKINCI_MENU_TANIMLARI, adresMaddesiKapaliMi, ikinciMenuyuSuz, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';
import { rotalar } from './rotalar.tsx';

afterEach(cleanup);

function Yer() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

describe('5679: ölçü aletleri menüde ve ayrı sayfada değil, Kalite Merkezi içinde', () => {
  it.each([
    ['/kalibrasyon', '/kalite-merkezi/cihazlar'],
    ['/kalibrasyon?alet=12&form=kalibrasyon', '/kalite-merkezi/cihazlar?alet=12&form=kalibrasyon'],
    ['/kalibrasyon?yeni=1', '/kalite-merkezi/cihazlar?yeni=1'],
    ['/kalibrasyon/turler?yeni=1', '/kalite-merkezi/alet-turleri?yeni=1'],
  ])('eski adres %s aynı yeri açar', (eski, yeni) => {
    render(
      <MemoryRouter initialEntries={[eski]}>
        <Routes>
          {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          <Route path="*" element={<Yer />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('status').textContent).toBe(yeni);
  });

  it('ana menüde ve kendi ikinci menüsünde yoktur', () => {
    expect(SAYFALAR.filter(menudeGorunur).map((s) => s.yol)).not.toContain('/kalibrasyon');
    expect(IKINCI_MENU_TANIMLARI.map((t) => t.kok)).not.toContain('/kalibrasyon');
  });

  it("ölçü aletlerini gören, Kalite Merkezi'ni görmeyen kişi erişimini yitirmez, fazlasını da açamaz", () => {
    const islemler = ['sayfa.kalibrasyon'];
    const km = SAYFALAR.find((s) => s.yol === '/kalite-merkezi')!;
    expect(sayfaGorunurMu(km, islemler)).toBe(true);
    const menu = ikinciMenuyuSuz(IKINCI_MENU_TANIMLARI.find((t) => t.kok === '/kalite-merkezi')!, islemler)!;
    expect(menuMaddeleri(menu).map((m) => m.yol)).toEqual(['/kalite-merkezi/cihazlar', '/kalite-merkezi/alet-turleri']);
    expect(adresMaddesiKapaliMi(IKINCI_MENU_TANIMLARI, '/kalite-merkezi/cihazlar', islemler)).toBe(false);
    expect(adresMaddesiKapaliMi(IKINCI_MENU_TANIMLARI, '/kalite-merkezi/uygunsuzluklar', islemler)).toBe(true);
  });
});
