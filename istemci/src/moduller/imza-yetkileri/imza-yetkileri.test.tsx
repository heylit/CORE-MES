import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ImzaRevizyonu, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { SAYFALAR, sayfaGorunurMu } from '#paylasilan/sayfalar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { IKINCI_MENU_TANIMLARI, adresMaddesiKapaliMi, ikinciMenuyuSuz, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';
import { ImzaYetkileri } from './ImzaYetkileri.tsx';
import { rotalar } from './rotalar.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const revizyon = (ek: Partial<ImzaRevizyonu> = {}): ImzaRevizyonu => ({
  id: 1, no: 3, belgeNo: 'ORN-BLG-1', belgeAdi: 'ORN belge', belgeSahibi: null, durum: 'yayinda', kurulKararNo: 'ORN-KRR-7', yururluk: '2026-02-01',
  degisiklikNotu: null, yayimZamani: '2026-01-20T10:00:00+03:00', surum: 1, kurallar: [], isler: [], ...ek,
});

function kur(oge: React.ReactNode, cevap: ImzaYetkileriCevabi | null, yol = '/onaylar/imza-yetkileri') {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres === '/api/imza-yetkileri') return cevap === null ? json(500, { kod: 'IC_HATA', mesaj: 'ORN hata' }) : json(200, cevap);
    return json(404, {});
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[yol]}>
      <Routes><Route path={yol} element={oge} /><Route path="/onaylar/imza-yetkileri" element={<ImzaYetkileri />} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('İmza yetkileri sayfası (4674 D1)', () => {
  it('yürürlükte revizyon yoksa bunu yazar, sayı ya da boş tablo uydurmaz; düzenlemeyene taslaktan söz etmez', async () => {
    kur(<ImzaYetkileri />, { yururlukte: null });
    expect(await screen.findByText('Yürürlükte imza yetkileri yok')).toBeTruthy();
    expect(screen.queryByText(/Yürürlüğe girmemiş/)).toBeNull();
  });

  it('düzenleyene bekleyen revizyon olduğu söylenir', async () => {
    kur(<ImzaYetkileri />, { yururlukte: null, duzenleme: { taslak: null, bekleyen: revizyon({ kurulKararNo: null, yururluk: null }) } });
    expect(await screen.findByText(/Yürürlüğe girmemiş bir revizyon var/)).toBeTruthy();
    expect(screen.getByText('Yürürlükte imza yetkileri yok')).toBeTruthy();
  });

  it('yürürlükteki revizyonun kimliği görünür; okuma hatasında yeniden denenir', async () => {
    kur(<ImzaYetkileri />, { yururlukte: revizyon() });
    expect(await screen.findByText('ORN-BLG-1, revizyon 3, 01.02.2026, kurul kararı ORN-KRR-7. Bu sayfa yalnız bilgi verir, onayı durdurmaz.')).toBeTruthy();
    cleanup();
    kur(<ImzaYetkileri />, null);
    expect(await screen.findByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
  });
});

describe('Onaylar ve Vekaletler içindeki yeri (4674 T7, K1)', () => {
  const tanim = IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/onaylar')!;
  const onaylar = SAYFALAR.find((s) => s.yol === '/onaylar')!;
  const maddeler = (islemler: readonly string[]) => menuMaddeleri(ikinciMenuyuSuz(tanim, islemler)!).map((m) => m.anahtar);

  // Hangi rolün hangi işlemi taşıdığını sunucu testi göçten ölçer (imza-yetkileri.test.ts T7).
  it('yalnız imza yetkileri işlemi olan sayfada tek madde görür, ötekileri adresle de açamaz; onay sayfası olan dördünü görür', () => {
    const dar = ['sayfa.imza-yetkileri', 'sayfa.bildirim-merkezi'];
    const genis = [...dar, 'sayfa.onaylar'];
    expect([dar, genis].map((i) => sayfaGorunurMu(onaylar, i))).toEqual([true, true]);
    expect(maddeler(dar)).toEqual(['imza-yetkileri']);
    expect(maddeler(genis)).toEqual(['bekleyen', 'gecmis', 'vekaletler', 'imza-yetkileri']);
    for (const yol of ['/onaylar/gecmis', '/onaylar/vekaletler']) {
      expect(adresMaddesiKapaliMi(IKINCI_MENU_TANIMLARI, yol, dar), yol).toBe(true);
      expect(adresMaddesiKapaliMi(IKINCI_MENU_TANIMLARI, yol, genis), yol).toBe(false);
    }
    expect(adresMaddesiKapaliMi(IKINCI_MENU_TANIMLARI, '/onaylar/imza-yetkileri', dar)).toBe(false);
  });

  it('kısa adres menü maddesine yönlenir', async () => {
    const Kisa = rotalar.find((r) => r.yol === '/imza-yetkileri')!.ekran;
    kur(<Kisa />, { yururlukte: null }, '/imza-yetkileri');
    expect(await screen.findByText('Yürürlükte imza yetkileri yok')).toBeTruthy();
  });
});
