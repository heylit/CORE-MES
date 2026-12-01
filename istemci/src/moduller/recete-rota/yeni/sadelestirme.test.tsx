import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { rotalar } from '../rotalar.tsx';
import { GIZLI_SEKMELER, sekmeAdresi, sekmeBul, YONLENENLER } from './sekmeler.ts';
import { OKUYAN, ornekDurum, rrAc, sunucuKur } from './test-ortak.tsx';

// 4101-2 (2a, fark a): menüde yalnız dört madde kalır (Şartname ve talimatlar Proses'te, 4099); Stok, Malzemeler, Kaynaklar,
// Planlanabilirlik ve Ayarlar adresle açılır, Kapanış onayları Üretim Emirleri'ne yönlenir; Operasyonlar İstasyonlar'ı açabilene oraya
// yönlenir, açamayana (kalite, proses mühendisi) kataloğu burada gösterir.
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
  it('menüde yalnız Üretim emirleri, Ürün ve rotalar, Süreler, Rota şablonları kalır; Şartname ve talimatlar Proses menüsündedir (4099)', () => {
    type Madde = { anahtar: string; baslik: string; yol: string };
    const maddeler = (kok: string): readonly Madde[] => (IKINCI_MENULER.find((m) => m.kok === kok)?.gruplar ?? []).flatMap((g): readonly Madde[] => g.maddeler);
    expect(maddeler('/recete-rota').map((m) => m.anahtar)).toEqual(['orders', 'schema', 'sureler', 'rota-sablonlari']);
    expect(maddeler('/proses').find((m) => m.anahtar === 'sartnameler')).toMatchObject({ baslik: 'Şartname ve talimatlar', yol: '/proses/sartnameler' });
  });

  it('menüden kalkan ve işlevi taşınmayan altı bölüm adresle açılır', () => {
    expect(GIZLI_SEKMELER.map((s) => s.anahtar)).toEqual(['ops', 'stock', 'items', 'res', 'planlanabilirlik', 'ayarlar']);
    for (const s of GIZLI_SEKMELER) expect(sekmeBul(s.yol)?.anahtar).toBe(s.anahtar);
  });

  it('Kapanış onayları Üretim Emirleri\'ne yönlenir; iç bağlantı da oraya gider', () => {
    ac('/recete-rota/kapanis');
    expect(screen.getByTestId('adres').textContent).toBe('/uretim-emirleri/kapanis');
    expect(sekmeAdresi('kapanis')).toBe('/uretim-emirleri/kapanis');
    expect(sekmeAdresi('ops')).toBe('/recete-rota/ops');
    expect(sekmeAdresi('res')).toBe('/recete-rota/res');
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
