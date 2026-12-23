import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoHizmetAramaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { LogoHizmetBolumu } from './LogoHizmetBolumu.tsx';

// 4540 (3): hizmet kalemi aramasında Logo hizmet kartları; CORE'da olan seçilir, olmayan adıyla yazılır. Cevaplar sahte (ORN-).
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });

function ciz(cevap: LogoHizmetAramaCevabi | number) {
  const istenen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    istenen.push(adres);
    return typeof cevap === 'number' ? json({ hata: 'yetki' }, cevap) : json(cevap);
  }));
  const sec = vi.fn();
  const yaz = vi.fn();
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sonuc = render(
    <QueryClientProvider client={q}>
      <LogoHizmetBolumu metin="ORN tor" coredakiniSec={sec} adiylaYaz={yaz} kartIsteYolu={(k) => `/yeni?kod=${k.kod}`} />
    </QueryClientProvider>,
  );
  return { istenen, sec, yaz, sonuc };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4540 (3) Logo hizmet kartı araması', () => {
  it('CORE\'da olan seçilir, olmayan adıyla yazılır', async () => {
    const { istenen, sec, yaz } = ciz({
      durum: 'tamam', ileti: null,
      kartlar: [
        { logoKayitNo: 11, kod: 'ORN-HZ-1', ad: 'ORN torna hizmeti', coreda: true },
        { logoKayitNo: 12, kod: 'ORN-HZ-2', ad: 'ORN taşlama hizmeti', coreda: false },
      ],
    });
    expect(await screen.findByText('Logo hizmet kartları', {}, { timeout: 3000 })).toBeTruthy();
    expect(istenen.some((a) => a.includes('/logo/hizmet-ara?q=ORN+tor'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HZ-1 seç' }));
    expect(sec).toHaveBeenCalledWith(expect.objectContaining({ kod: 'ORN-HZ-1' }));
    expect(screen.getByRole('link', { name: 'Yeni kart aç' }).getAttribute('href')).toBe('/yeni?kod=ORN-HZ-2');
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HZ-2 adıyla yaz' }));
    expect(yaz).toHaveBeenCalledWith('ORN taşlama hizmeti');
    expect(screen.queryByRole('button', { name: 'ORN-HZ-2 seç' })).toBeNull();
  });

  it('Logo kapalıysa ya da yetki yoksa bölüm çizilmez', async () => {
    const kapali = ciz({ durum: 'kapali', ileti: null, kartlar: [] });
    await vi.waitFor(() => { expect(kapali.istenen.length).toBe(1); }, { timeout: 3000 });
    await vi.waitFor(() => { expect(kapali.sonuc.container.textContent).toBe(''); });
    cleanup();
    vi.unstubAllGlobals();
    const yasak = ciz(403);
    await vi.waitFor(() => { expect(yasak.istenen.length).toBe(1); }, { timeout: 3000 });
    await vi.waitFor(() => { expect(yasak.sonuc.container.textContent).toBe(''); });
  });

  it('yardımcı eskiyse ileti görünür, tekrar dene çıkmaz', async () => {
    ciz({ durum: 'eski', ileti: 'ORN Logo yardımcısı güncellenmeli.', kartlar: [] });
    expect(await screen.findByText('ORN Logo yardımcısı güncellenmeli.', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tekrar dene' })).toBeNull();
  });
});
