import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HazirlikBaglami } from './hazirlik.ts';
import { EmirBolmeBaglantilari } from './PlanSirasi.tsx';

// 4669: plan kokpitinde emrin adımları altında Böl ve kısmi fason bağlantıları; işlem emir sayfasında yapılır. Veriler uydurmadır.
const ciz = (islemler: readonly string[], id = '12') => render(
  <MemoryRouter>
    <HazirlikBaglami.Provider value={{ harita: null, acabilir: (i) => islemler.includes(i) }}>
      <EmirBolmeBaglantilari e={{ id }} />
    </HazirlikBaglami.Provider>
  </MemoryRouter>,
);
const adres = (ad: RegExp): string | null => screen.queryByRole('link', { name: ad })?.getAttribute('href') ?? null;
const SAYFA = 'sayfa.uretim-emirleri';
afterEach(cleanup);

describe('4669 plandan emir bölme ve kısmi fason', () => {
  it('bölme yetkisinde Böl emrin bölme işlemini, kısmi fason yetkisinde adımlar sekmesini açar', () => {
    ciz([SAYFA, 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason', 'uretim-emirleri.duzenle']);
    expect(adres(/Emri böl/)).toBe('/uretim-emirleri/12?sekme=adimlar&islem=bol');
    expect(adres(/fasona ayır/)).toBe('/uretim-emirleri/12?sekme=adimlar');
  });

  it('kısmi fason: plan canlıya alma tek başına yeter; fason yalnız ya da düzenlemesiz kişide yok; sayfayı açamayana hiç bağlantı yok', () => {
    for (const [islemler, bol, fason] of [
      [[SAYFA, 'plan.canliya-al', 'uretim-emirleri.duzenle'], false, true],
      [[SAYFA, 'uretim-emirleri.fason', 'uretim-emirleri.duzenle'], false, false],
      [[SAYFA, 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason'], true, false],
      [[SAYFA, 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.duzenle'], true, false],
      [['uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason', 'uretim-emirleri.duzenle'], false, false],
    ] as const) {
      ciz(islemler);
      expect([adres(/Emri böl/) !== null, adres(/fasona ayır/) !== null], islemler.join('+')).toEqual([bol, fason]);
      cleanup();
    }
  });

  it('emir kimliği çözülemeyen işte bağlantı yok', () => {
    const { container } = ciz([SAYFA, 'uretim-emirleri.bol-birlestir'], 'ORN-yok');
    expect(container.textContent).toBe('');
  });
});
