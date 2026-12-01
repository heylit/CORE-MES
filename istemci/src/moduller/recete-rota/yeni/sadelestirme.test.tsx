import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { rotalar } from '../rotalar.tsx';
import { GIZLI_SEKMELER, sekmeAdresi, sekmeBul, YONLENENLER } from './sekmeler.ts';
import { OKUYAN, ornekDurum, rrAc, sunucuKur } from './test-ortak.tsx';

// 4101-2 (2a, fark a): menüde yalnız beş madde kalır; Stok, Malzemeler, Kaynaklar ve Ayarlar adresle açılır, Kapanış onayları
// Üretim Emirleri'ne, Planlanabilirlik Plan > Veri sağlığı'na (4109 B) yönlenir; Operasyonlar İstasyonlar'ı açabilene oraya yönlenir,
// açamayana (kalite, proses mühendisi) kataloğu burada gösterir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
    expect(GIZLI_SEKMELER.map((s) => s.anahtar)).toEqual(['ops', 'stock', 'items', 'res', 'ayarlar']);
    for (const s of GIZLI_SEKMELER) expect(sekmeBul(s.yol)?.anahtar).toBe(s.anahtar);
  });

  it('Kapanış onayları Üretim Emirleri\'ne yönlenir; iç bağlantı da oraya gider', () => {
    ac('/recete-rota/kapanis');
    expect(screen.getByTestId('adres').textContent).toBe('/uretim-emirleri/kapanis');
    expect(sekmeAdresi('kapanis')).toBe('/uretim-emirleri/kapanis');
    expect(sekmeAdresi('ops')).toBe('/recete-rota/ops');
    expect(sekmeAdresi('res')).toBe('/recete-rota/res');
  });

  it('Planlanabilirlik Plan > Veri sağlığı\'na yönlenir (4109 B)', () => {
    ac('/recete-rota/planlanabilirlik');
    expect(screen.getByTestId('adres').textContent).toBe('/plan/veri-sagligi');
    expect(sekmeAdresi('planlanabilirlik')).toBe('/plan/veri-sagligi');
    expect(sekmeBul('/recete-rota/planlanabilirlik')).toBeUndefined();
  });

  it('Operasyonlar: İstasyonlar sayfası açılabilen kişi Operasyon tipleri\'ne gider, açılamayan kataloğu burada görür (Risk 4101 R1)', async () => {
    const istasyoncu = { ...OKUYAN, islemler: [...OKUYAN.islemler, 'sayfa.istasyonlar' as const] };
    sunucuKur(istasyoncu, { durum: ornekDurum() });
    rrAc('/recete-rota/ops');
    await screen.findByText('Başka sayfa');
    cleanup();
    sunucuKur(OKUYAN, { durum: ornekDurum() });
    rrAc('/recete-rota/ops');
    const bolge = await screen.findByRole('region', { name: 'Operasyonlar' });
    await waitFor(() => { expect(bolge.querySelector('[data-parca="R1"]')).not.toBeNull(); });
    expect(screen.queryByText('Başka sayfa')).toBeNull();
  });
});
