import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Ayrinti, Uyari } from '#paylasilan/sozlesme/saglik.ts';
import { gorunenUstEylemler } from '../../ortak/rota/ust-eylemler.ts';
import { ustEylemler } from './ust-eylem.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
const eylem = ustEylemler[0]!;
const Isaret = eylem.isaret!;
const Adres = () => { const a = useLocation(); return <output>{`${a.pathname}${a.search}`}</output>; };

function kur(uyarilar: Uyari[], islemler: Islem[] = ['sayfa.guvenlik', 'saglik.ayrinti-oku']) {
  const istekler: string[] = [];
  const ayrinti = { veritabaniGecikmeMs: 3, sonGoc: null, commit: null, calismaSuresiSn: 60, ortam: 'test', isler: [], uyarilar } satisfies Ayrinti;
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    istekler.push(adres);
    return json(adres === '/api/oturum' ? { kullanici: { id: 1, ad: 'Deneme Yönetici', islemler } satisfies Kullanici } : ayrinti);
  }));
  return istekler;
}

function ac(adres: string, icerik: (istek: number) => React.ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const agac = (istek: number) => <QueryClientProvider client={istemci}><MemoryRouter initialEntries={[adres]}>{icerik(istek)}<Adres /></MemoryRouter></QueryClientProvider>;
  const { rerender } = render(agac(0));
  return (istek: number) => { rerender(agac(istek)); };
}

describe('Hesap menüsünde Sistem Merkezi', () => {
  it('sayfayı görebilene görünür, çubukta yer tutmaz', () => {
    expect(gorunenUstEylemler(ustEylemler, ['sayfa.terminal'])).toEqual([]);
    expect(gorunenUstEylemler(ustEylemler, ['sayfa.guvenlik'])).toHaveLength(1);
    expect(eylem.yer).toBe('hesap');
    expect(eylem.hesapMaddesi).toEqual({ baslik: 'Sistem Merkezi', simge: 'lock' });
  });

  it('menüden seçilince Sistem Merkezi açılır', () => {
    const yeniden = ac('/siparisler', (istek) => <eylem.dugme acmaIstegi={istek} />);
    expect(screen.getByRole('status').textContent).toBe('/siparisler');
    yeniden(1);
    expect(screen.getByRole('status').textContent).toBe('/sistem');
  });

  it('gönderilmiş bildirimin ?sistem= bağlantısı kaydın yeni yerine gider (K8)', async () => {
    ac('/ayarlar?sistem=kapanmalar&kayit=12', () => <eylem.dugme />);
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe('/sistem/bakim/kapanmalar?kayit=12'); });
  });

  it('uyarı varsa kişi düğmesinin işareti çizilir, yoksa çizilmez', async () => {
    kur([{ tur: 'yedek', ileti: 'Son yedek 30 saat önce alındı.' }]);
    ac('/', () => <Isaret />);
    expect(await screen.findByRole('img', { name: 'Sistem Merkezi, 1 uyarı' })).toBeTruthy();
    cleanup();
    const istekler = kur([]);
    ac('/', () => <Isaret />);
    await waitFor(() => { expect(istekler).toContain('/api/saglik/ayrinti'); });
    await new Promise((r) => { setTimeout(r, 0); });
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('sayfayı görüp sağlık ayrıntısını okuyamayan için istek atılmaz', async () => {
    const istekler = kur([{ tur: 'yedek', ileti: 'x' }], ['sayfa.guvenlik']);
    ac('/', () => <Isaret />);
    await waitFor(() => { expect(istekler).toContain('/api/oturum'); });
    await new Promise((r) => { setTimeout(r, 0); });
    expect(istekler).not.toContain('/api/saglik/ayrinti');
  });
});
