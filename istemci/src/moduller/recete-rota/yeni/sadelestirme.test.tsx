import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { rotalar } from '../rotalar.tsx';
import { GIZLI_SEKMELER, sekmeAdresi, sekmeBul, YONLENENLER } from './sekmeler.ts';
import { OKUYAN, ornekDurum, rrAc, sunucuKur } from './test-ortak.tsx';

// 4101-2 (2a, fark a): menüde yalnız dört madde kalır (Şartname ve talimatlar Proses'te, 4099); Stok adresle
// açılır, Malzemeler, Kaynaklar ve Stok asıl sayfalarına, Kapanış onayları Üretim Emirleri'ne, Planlanabilirlik Plan > Veri sağlığı'na (4109 B), Ayarlar Stok ayarlarına
// (4108 a) yönlenir; Operasyonlar İstasyonlar'ı açabilene oraya yönlenir, açamayana (kalite, proses mühendisi) kataloğu burada gösterir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Adres() {
  const { pathname, search } = useLocation();
  return <p data-testid="adres">{pathname + search}</p>;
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
  it('menüde yalnız Ürün ve rotalar, Süreler, Rota şablonları kalır (4287 a: emirler Üretim Emirleri\'nde); Şartname ve talimatlar Proses menüsündedir (4099)', () => {
    type Madde = { anahtar: string; baslik: string; yol: string; bolumler?: readonly unknown[] };
    const maddeler = (kok: string): readonly Madde[] => (IKINCI_MENULER.find((m) => m.kok === kok)?.gruplar ?? []).flatMap((g): readonly Madde[] => g.maddeler);
    expect(maddeler('/recete-rota').map((m) => m.anahtar)).toEqual(['schema', 'sureler', 'rota-sablonlari']);
    expect(maddeler('/proses').find((m) => m.anahtar === 'tanimlar')?.bolumler).toContainEqual(expect.objectContaining({ baslik: 'Şartname ve talimatlar', yol: '/proses/tanimlar/sartnameler' }));
  });

  it('menüden kalkan ve işlevi taşınmayan bölüm adresle açılır', () => {
    expect(GIZLI_SEKMELER.map((s) => s.anahtar)).toEqual(['ops']);
    for (const s of GIZLI_SEKMELER) expect(sekmeBul(s.yol)?.anahtar).toBe(s.anahtar);
  });

  it('Kapanış onayları Üretim Emirleri\'ne yönlenir; iç bağlantı da oraya gider', () => {
    ac('/recete-rota/kapanis');
    expect(screen.getByTestId('adres').textContent).toBe('/uretim-emirleri/kapanis');
    expect(sekmeAdresi('kapanis')).toBe('/uretim-emirleri/kapanis');
    expect(sekmeAdresi('ops')).toBe('/recete-rota/ops');
  });

  it('Malzemeler, Kaynaklar ve Stok asıl sayfalarına yönlenir (4967 RT-1)', () => {
    for (const [anahtar, hedef] of [['items', '/malzemeler'], ['res', '/istasyonlar'], ['stock', '/stok/malzemeler?gorunum=sahipsiz']] as const) {
      ac(`/recete-rota/${anahtar}`);
      expect(screen.getByTestId('adres').textContent).toBe(hedef);
      expect(sekmeAdresi(anahtar)).toBe(hedef);
      expect(sekmeBul(`/recete-rota/${anahtar}`)).toBeUndefined();
      cleanup();
    }
  });

  it('Planlanabilirlik Planlama > Ayarlar ve raporlar\'a yönlenir (4109 B)', () => {
    ac('/recete-rota/planlanabilirlik');
    expect(screen.getByTestId('adres').textContent).toBe('/plan/ayarlar?yer=eksik');
    expect(sekmeAdresi('planlanabilirlik')).toBe('/plan/ayarlar?yer=eksik');
    expect(sekmeBul('/recete-rota/planlanabilirlik')).toBeUndefined();
  });

  it('Ayarlar (statü tanımları) Stok ayarlarına yönlenir (4108 a)', () => {
    ac('/recete-rota/ayarlar');
    expect(screen.getByTestId('adres').textContent).toBe('/stok/ayarlar');
    expect(sekmeAdresi('ayarlar')).toBe('/stok/ayarlar');
    expect(sekmeBul('/recete-rota/ayarlar')).toBeUndefined();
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
