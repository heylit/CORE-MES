import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SurenIslerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { SurenIsler } from './SurenIsler.tsx';

const AN = '2026-11-13T10:00:00.000Z';
const satir = (ek: Partial<SurenIslerCevabi['satirlar'][number]>): SurenIslerCevabi['satirlar'][number] => ({
  smartesId: 1, isEmriNo: 'ORN-IE-1', emirId: 7, emirNo: 'ORN-UE-1', opNo: 20, istasyonKodu: 'ORN-IST-1', makineKodu: 'ORN-M01', baslangic: AN, bitis: null, smartesSaglam: 40, coredaGirilen: null, ...ek,
});
function ac(durum: number, govde: unknown) {
  const cagri = vi.fn(async () => new Response(JSON.stringify(govde), { status: durum }));
  vi.stubGlobal('fetch', cagri);
  const kap = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SurenIsler /></QueryClientProvider>);
  return { cagri, kap };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4894 Aktarım açılırken süren işler', () => {
  it('kayıt yoksa kart çizilmez', async () => {
    const { cagri, kap } = ac(200, { toplam: 0, satirlar: [] });
    await waitFor(() => { expect(cagri).toHaveBeenCalled(); });
    expect(kap.container.textContent).toBe('');
  });

  it('girilen adet ve bilinmeyen değer ayrı yazılır; süren ile biten ayrılır; sınır aşılınca toplam görünür', async () => {
    ac(200, { toplam: 250, satirlar: [
      satir({ coredaGirilen: 12 }), satir({ smartesId: 2, emirNo: 'ORN-UE-2', bitis: AN }),
      satir({ smartesId: 3, isEmriNo: 'ORN-IE-3', emirId: null, emirNo: null, opNo: null, smartesSaglam: null }),
    ] });
    const tablo = await screen.findByRole('table', { name: 'Aktarım açılırken süren SmartES işleri' });
    const [bir, iki, uc] = within(tablo).getAllByRole('row').slice(1);
    expect(bir!.textContent).toMatch(/ORN-UE-1 · Op 20.*40.*12.*Sürüyor/);
    expect(iki!.textContent).toMatch(/ORN-UE-2.*Girilmedi.*Bitti · /);
    expect(uc!.textContent).toMatch(/ORN-IE-3/);
    expect(uc!.textContent).not.toMatch(/Girilmedi|\b0\b/);
    expect(screen.getByText('250 işten en yeni 3 tanesi gösteriliyor.')).toBeTruthy();
    expect(screen.getByText(/adetleri ve hurdaları CORE’a kendiliğinden girmez.*“SmartES’e girilmeyecek” seçin/)).toBeTruthy();
  });

  it('liste alınamazsa hata ve yeniden deneme görünür', async () => {
    ac(500, { kod: 'IC_HATA', mesaj: 'ORN hata' });
    expect(await screen.findByRole('button', { name: /Yenile|Yeniden dene|Tekrar/ })).toBeTruthy();
  });
});
