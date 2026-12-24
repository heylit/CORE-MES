import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { KokSayfasi } from './SatinAlma.tsx';

// 4417 T7: "Bugün" kalktı; kök adres kişiyi işinin sayfasına götürür, adresteki talep ve bölüm korunur. Merkez açılmaz (açılış isteği yok).
function Konum() {
  const k = useLocation();
  return <output aria-label="Konum">{`${k.pathname}${k.search}`}</output>;
}
function ac(islemler: string[], adres = '/satin-alma') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(['oturum'], { id: 7, ad: 'Deneme Kişi', islemler });
  render(
    <QueryClientProvider client={istemci}>
      <MemoryRouter initialEntries={[adres]}>
        <Routes><Route path="/satin-alma" element={<KokSayfasi />} /><Route path="*" element={<Konum />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByRole('status', { name: 'Konum' }).then((e) => e.textContent);
}
afterEach(cleanup);

describe('4417 T7: Satın Alma kök adresi', () => {
  it('satın almacı (yaz), yazan onaylayan ve talep açan Talepler\'e; yazmayan onaylayan Onaylar\'a; talep açamayan okuyan (muhasebe, 4921) Siparişler\'e gider', async () => {
    const yollar: Record<string, string[]> = {
      yazan: ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz'],
      ikisi: ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz', 'satin-alma.onayla'],
      okuyan: ['sayfa.satin-alma', 'satin-alma.oku'],
      talepAcan: ['sayfa.taleplerim', 'satin-alma.talep-ac'],
      onaylayan: ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.onayla'],
    };
    const sonuc: Record<string, string | null> = {};
    for (const [ad, islemler] of Object.entries(yollar)) { sonuc[ad] = await ac(islemler); cleanup(); }
    expect(sonuc).toEqual({
      yazan: '/satin-alma/talepler', ikisi: '/satin-alma/talepler', okuyan: '/satin-alma/siparisler', talepAcan: '/satin-alma/talepler', onaylayan: '/satin-alma/onaylar',
    });
  });

  it('eski Bugün bağlantısının talep ve bölümü korunur', async () => {
    for (const islemler of [['satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz'], ['satin-alma.oku']]) {
      expect(await ac(islemler, '/satin-alma?talep=t1&bolum=order')).toBe('/satin-alma/talepler?talep=t1&bolum=order');
      cleanup();
    }
  });
});
