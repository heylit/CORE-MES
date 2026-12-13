import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import type * as DosyaAktarimi from '../../../ortak/veri/dosya-aktarimi.ts';
import { SartnameEki } from './SartnameEki.tsx';

// 4441 (referans 2b): Formlar > Sipariş emri altında şartname PDF'i. Seçince yüklenir ve bağlanır; bağlıysa ad, sayfa ve Kaldır;
// sunucunun reddi (okunamayan PDF) iletisiyle görünür. Dosya yükleme sahtedir; veri uydurmadır (ORN-).
const OZET = 'c'.repeat(64);
vi.mock('../../../ortak/veri/dosya-aktarimi.ts', async (asil) => ({
  ...(await asil<typeof DosyaAktarimi>()),
  dosyaYukle: () => Promise.resolve('c'.repeat(64)),
}));
const DOSYA = { ozet: OZET, ad: 'ORN Genel Şartname.pdf', boyut: 120_000, zaman: '2026-12-13T10:00:00Z', sayfa: 5 };
const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum, headers: { 'content-type': 'application/json' } });
const ciz = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><SartnameEki /></BildirimSaglayici></QueryClientProvider>);
// jsdom'un File'ında arrayBuffer yok: tarayıcıdaki gibi içerik verilir.
const pdf = () => Object.assign(new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'ORN Genel Şartname.pdf', { type: 'application/pdf' }),
  { arrayBuffer: () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sipariş Emri şartname eki (4441)', () => {
  it('yüklü değilse not; PDF seçilince yüklenir ve adıyla bağlanır; bağlıyken ad, sayfa, açma bağlantısı ve Kaldır', async () => {
    const gonderilen: [string, unknown][] = [];
    const kimlikler: (string | undefined)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') {
        gonderilen.push([adres, JSON.parse(String(ayar.body ?? '{}'))]);
        kimlikler.push((ayar.headers as Record<string, string> | undefined)?.['istek-kimligi']);
        return json({ dosya: adres.endsWith('/kaldir') ? null : DOSYA });
      }
      return json({ dosya: null });
    }));
    ciz();
    expect(await screen.findByText('Şartname yüklü değil; Sipariş Emri tek başına basılır.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Şartname PDF'i seç"), { target: { files: [pdf()] } });
    const bag = await screen.findByRole('link', { name: 'ORN Genel Şartname.pdf' });
    expect(bag.getAttribute('href')).toBe(`/api/satin-alma-siparis-emri-sartnamesi/${OZET}/dosya`);
    expect(screen.getByText(/^5 sayfa, /)).toBeTruthy();
    expect(gonderilen[0]).toEqual(['/api/satin-alma-siparis-emri-sartnamesi/bagla', { ozet: OZET, dosyaAdi: 'ORN Genel Şartname.pdf' }]);
    // Bağlama ucu tekrar korumalı: istek kimliği olmadan sunucu reddeder (gerçek ön izlemede yakalandı).
    expect(kimlikler[0]).toMatch(/^[0-9a-f-]{36}$/);
    fireEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    await screen.findByText('Şartname yüklü değil; Sipariş Emri tek başına basılır.');
    expect(gonderilen[1]?.[0]).toBe(`/api/satin-alma-siparis-emri-sartnamesi/${OZET}/kaldir`);
  });

  it('sunucu PDF\'i reddederse ileti görünür, bağlı dosya değişmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, ayar?: RequestInit) => (ayar?.method === 'POST'
      ? json({ kod: 'GECERSIZ', mesaj: "Şartname PDF'i okunamadı (şifreli ya da bozuk olabilir); şifresiz bir PDF seçin." }, 422)
      : json({ dosya: DOSYA }))));
    ciz();
    await screen.findByRole('link', { name: 'ORN Genel Şartname.pdf' });
    fireEvent.change(screen.getByLabelText("Yeni şartname PDF'i seç"), { target: { files: [pdf()] } });
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('okunamadı'); });
    expect(screen.getByRole('link', { name: 'ORN Genel Şartname.pdf' })).toBeTruthy();
  });
});
