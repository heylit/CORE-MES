import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { rotalar } from '../rotalar.tsx';
import { OPERATOR, sunucuKur } from './test-ortak.tsx';

// 5633: terminal açıkken kişi kaydının (/arkon/ben) yenilenmesi düşerse ne olur.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

type Cevap = 'sunucu' | 'kopuk' | number;
const hata = (durum: number) => new Response(JSON.stringify({ kod: 'DENEME', mesaj: `Deneme ${String(durum)}` }), { status: durum, headers: { 'Content-Type': 'application/json' } });

async function terminalAc() {
  sunucuKur(OPERATOR);
  const sunucu = globalThis.fetch;
  const ben = { cevap: 'sunucu' as Cevap, istek: 0 };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    if (!new URL(adres, 'http://tmi.yerel').pathname.endsWith('/arkon/ben')) return sunucu(adres, ayar);
    ben.istek += 1;
    if (ben.cevap === 'kopuk') throw new TypeError('Failed to fetch');
    return ben.cevap === 'sunucu' ? sunucu(adres, ayar) : hata(ben.cevap);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/uretim-terminali']}>
      <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  await screen.findByRole('region', { name: 'Üretim Terminali' }, { timeout: 10000 });
  const yenile = async (cevap: Cevap) => {
    ben.cevap = cevap;
    await act(async () => { await istemci.invalidateQueries({ queryKey: anahtarlar.ben }); });
  };
  return { istemci, ben, yenile };
}
const terminal = () => screen.queryByRole('region', { name: 'Üretim Terminali' });

describe('Terminal açıkken kişi kaydının yenilenmesi', () => {
  it('kopuklukta, yoğunlukta ve sunucu hatasında ekran kalır; bağlantı gelince kayıt yeniden sorulur, ret gelirse ekran kapanır', async () => {
    const { istemci, ben, yenile } = await terminalAc();
    const acik = terminal();
    for (const c of ['kopuk', 429, 500, 503] as const) {
      await yenile(c);
      expect(istemci.getQueryState(anahtarlar.ben)?.status).toBe('error');
      // Ekran yeniden kurulmaz: operatörün yazdığı yarım kalan sayı yerinde durur.
      expect(terminal()).toBe(acik);
    }
    const once = ben.istek;
    await yenile('sunucu');
    expect(ben.istek).toBe(once + 1);
    expect(istemci.getQueryState(anahtarlar.ben)?.status).toBe('success');
    expect(terminal()).toBe(acik);
    await yenile(403);
    await waitFor(() => { expect(terminal()).toBeNull(); });
  }, 20000);

  it('oturum bitince (401) ekran kapanır', async () => {
    const { yenile } = await terminalAc();
    await yenile(401);
    await waitFor(() => { expect(terminal()).toBeNull(); });
  }, 20000);

  for (const [ret, sonra] of [[403, 'kopuk'], [403, 503], [401, 'kopuk']] as const) it(`${String(ret)} ile kapanan ekran sonraki deneme düşünce (${String(sonra)}) açılmaz; yeni kayıtla açılır`, async () => {
    const { yenile } = await terminalAc();
    await yenile(ret);
    await waitFor(() => { expect(terminal()).toBeNull(); });
    await yenile(sonra);
    // Açılmaya başlayan ekran hata kutusunu hemen kaldırır, bölümü ise geç çizer: kutunun ret iletisiyle durduğuna bakılır.
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(screen.getByText(`Deneme ${String(ret)}`)).toBeTruthy();
    expect(terminal()).toBeNull();
    await yenile('sunucu');
    await waitFor(() => { expect(terminal()).not.toBeNull(); });
  }, 20000);

  it('ortak tablette kişi değişince eski kişinin kaydıyla açık kalmaz', async () => {
    const { istemci, yenile } = await terminalAc();
    // Yeni kişi oturumda, onun kaydı bağlantı koptuğu için gelmedi.
    act(() => { istemci.setQueryData(ortakAnahtarlar.oturum, { ...OPERATOR.kullanici, id: 77, ad: 'Deneme Sonraki' }); });
    await yenile('kopuk');
    await waitFor(() => { expect(terminal()).toBeNull(); });
  }, 20000);
});
