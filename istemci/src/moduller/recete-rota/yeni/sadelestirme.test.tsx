import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { rotalar } from '../rotalar.tsx';
import { GIZLI_SEKMELER, sekmeAdresi, sekmeBul, YONLENENLER } from './sekmeler.ts';

// 4101-2 (2a, fark a): menüde yalnız beş madde kalır; Stok, Malzemeler, Kaynaklar, Planlanabilirlik ve Ayarlar adresle açılır,
// Operasyonlar ve Kapanış onayları içeriklerinin bulunduğu sayfaya yönlenir.
afterEach(cleanup);

function Adres() {
  const { pathname } = useLocation();
  return <p data-testid="adres">{pathname}</p>;
}

function ac(adres: string) {
  render(
    <MemoryRouter initialEntries={[adres]}>
      <Routes>
        {rotalar.filter((r) => !r.yol.startsWith('/uretim-emirleri') && Object.keys(YONLENENLER).some((a) => r.yol === `/recete-rota/${a}`))
          .map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
        <Route path="*" element={<Adres />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('4101-2 Reçete ve Rota menüsü sadeleşir', () => {
  it('menüde yalnız Üretim emirleri, Ürün ve rotalar, Süreler, Şartname ve talimatlar, Rota şablonları kalır', () => {
    const rr = IKINCI_MENULER.find((m) => m.kok === '/recete-rota');
    expect(rr?.gruplar.flatMap((g) => g.maddeler).map((m) => m.anahtar)).toEqual(['orders', 'schema', 'sureler', 'sartnameler', 'rota-sablonlari']);
  });

  it('menüden kalkan ve işlevi taşınmayan beş bölüm adresle açılır', () => {
    expect(GIZLI_SEKMELER.map((s) => s.anahtar)).toEqual(['stock', 'items', 'res', 'planlanabilirlik', 'ayarlar']);
    for (const s of GIZLI_SEKMELER) expect(sekmeBul(s.yol)?.anahtar).toBe(s.anahtar);
  });

  it('Operasyonlar İstasyonlar > Operasyon tipleri\'ne, Kapanış onayları Üretim Emirleri\'ne yönlenir; iç bağlantı da oraya gider', () => {
    ac('/recete-rota/ops');
    expect(screen.getByTestId('adres').textContent).toBe('/istasyonlar/operasyon-tipleri');
    cleanup();
    ac('/recete-rota/kapanis');
    expect(screen.getByTestId('adres').textContent).toBe('/uretim-emirleri/kapanis');
    expect(sekmeBul('/recete-rota/ops')).toBeUndefined();
    expect(sekmeAdresi('ops')).toBe('/istasyonlar/operasyon-tipleri');
    expect(sekmeAdresi('res')).toBe('/recete-rota/res');
  });
});
