import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { VeriSagligiCevabi } from '#paylasilan/sozlesme/plan.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { VeriSagligi } from '../VeriSagligi.tsx';
import { ornekEmirler, ornekRotalar } from './ornek.ts';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
// Bölüm tembel yüklenir; ilk dönüştürme bekleme süresini aşmasın diye önceden ithal edilir.
beforeAll(async () => { await import('./index.tsx'); });

// 4109 B: planlanamayan emirler Plan > Veri sağlığı sayfasının bölümüdür. Bölüm planlamayı okuyana da açıktır; düzeltme düğmesi yalnız
// o sayfayı açabilene çıkar, açamayana sayfanın adı yazılır.
const RAPOR: VeriSagligiCevabi = { calismaVar: true, malzemeKesildi: false, kategoriler: [] };
const PLANCI = ['plan.planlama-oku'];
const RR_VARDIYA = ['plan.planlama-oku', 'sayfa.recete-rota', 'sayfa.vardiya'];

function Adres() {
  const { pathname, search } = useLocation();
  return <p data-testid="adres">{`${pathname}${search}`}</p>;
}

function ac(islemler: readonly string[], emir: () => Promise<unknown> = () => Promise.resolve(ornekEmirler())) {
  const get = vi.spyOn(api, 'get').mockImplementation((yol: string) => {
    if (yol === '/oturum') return Promise.resolve({ kullanici: { islemler } }) as never;
    if (yol === '/plan/veri-sagligi') return Promise.resolve(RAPOR) as never;
    if (yol === '/plan/planlanabilirlik') return emir() as never;
    if (yol === '/plan/planlanabilirlik/rotalar') return Promise.resolve(ornekRotalar()) as never;
    return Promise.reject(new Error(`beklenmeyen ${yol}`)) as never;
  });
  render(
    <MemoryRouter initialEntries={['/plan/veri-sagligi']}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Routes>
          <Route path="/plan/veri-sagligi" element={<VeriSagligi />} />
          <Route path="*" element={<Adres />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return get;
}

describe('Planlanamayan emirler (2779, 4109 B)', () => {
  it('Veri sağlığı sayfasının altında bölüm olarak açılır; özet neden türlerini sayar, kart listeyi süzer', async () => {
    const get = ac(PLANCI);
    const bolum = await screen.findByRole('region', { name: 'Planlanamayan emirler' });
    expect(screen.getByRole('heading', { name: 'Veri sağlığı' })).toBeTruthy();
    // Bölüm, isteği atan efekt koşmadan çizilir; yüklü CI'da efekt sonraki tura kalır.
    await waitFor(() => { expect(get).toHaveBeenCalledWith('/plan/planlanabilirlik'); });
    const ozet = await within(bolum).findByRole('group', { name: 'Neden türüne göre' });
    expect(within(ozet).getAllByRole('button').map((k) => k.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Ufukta yer yok')]));
    expect(within(ozet).queryByText('Önceki adımı bekliyor')).toBeNull();
    expect(within(bolum).getByText('UE-0102')).toBeTruthy();
    fireEvent.click(within(ozet).getByRole('button', { name: /Ufukta yer yok/ }));
    expect(within(bolum).queryByText('UE-0102')).toBeNull();
    expect(within(bolum).getByText('UE-0101')).toBeTruthy();
    fireEvent.click(within(ozet).getByRole('button', { name: /Ufukta yer yok/ }));
    expect(within(bolum).getByText('UE-0102')).toBeTruthy();
  });

  it('emir açılınca kök adımın kontrolleri, zincir tek satır ve düzeltme düğmesi görünür; düğme sayfayı açar', async () => {
    ac(RR_VARDIYA);
    fireEvent.click(await screen.findByText('UE-0101'));
    const panel = screen.getByRole('region', { name: 'UE-0101 adımları' });
    expect(within(panel).getByText('OP 30, 40, 50: OP 20 düzelince yerleşir')).toBeTruthy();
    expect(within(panel).getByText('Adımın süresi kalan ufku aşıyor.')).toBeTruthy();
    expect(within(panel).getByText('yaklaşık')).toBeTruthy();
    expect(within(panel).getAllByRole('img', { name: 'Eksik' })).toHaveLength(2);
    fireEvent.click(await within(panel).findByRole('button', { name: /Vardiya başına personel/ }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/vardiya/personel'); });
  });

  it('açılan adım paneli görünüme kaydırılır, kapanınca listeye dönülür (Arayüz 2)', async () => {
    const kaydir = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: kaydir, configurable: true, writable: true });
    try {
      ac(PLANCI);
      fireEvent.click(await screen.findByText('UE-0101'));
      const panel = screen.getByRole('region', { name: 'UE-0101 adımları' });
      await waitFor(() => { expect(kaydir.mock.contexts).toContain(panel); });
      expect(kaydir).toHaveBeenLastCalledWith({ block: 'start' });
      fireEvent.click(within(panel).getByRole('button', { name: 'Kapat' }));
      await waitFor(() => { expect(kaydir).toHaveBeenLastCalledWith({ block: 'nearest' }); });
      fireEvent.click(screen.getByRole('tab', { name: /Ürün ve rotalar/ }));
      fireEvent.click(await screen.findByText('MM-0002'));
      const rota = screen.getByRole('region', { name: 'MM-0002 rotası' });
      await waitFor(() => { expect(kaydir.mock.contexts).toContain(rota); });
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('Reçete ve Rota\'daki düzeltme yeri o bölümün adresini açar', async () => {
    ac(RR_VARDIYA);
    fireEvent.click(await screen.findByText('UE-0102'));
    fireEvent.click(await within(screen.getByRole('region', { name: 'UE-0102 adımları' })).findByRole('button', { name: /Süreler/ }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/recete-rota/sureler'); });
  });

  it('sayfayı açma yetkisi yoksa düğme yerine sayfanın adı yazılır (Reçete ve Rota ve Vardiya görmeyen planlamacı)', async () => {
    ac(PLANCI);
    fireEvent.click(await screen.findByText('UE-0101'));
    const panel = screen.getByRole('region', { name: 'UE-0101 adımları' });
    expect(within(panel).queryByRole('button', { name: /Vardiya başına personel/ })).toBeNull();
    expect(within(panel).getByText('Vardiya başına personel')).toBeTruthy();
    cleanup();
    ac(PLANCI);
    fireEvent.click(await screen.findByText('UE-0102'));
    const panel2 = screen.getByRole('region', { name: 'UE-0102 adımları' });
    expect(within(panel2).queryByRole('button', { name: /Süreler/ })).toBeNull();
    expect(within(panel2).getByText('Süreler')).toBeTruthy();
  });

  it('rota görünümü yalnız eksikli ürünü listeler ve açık emir etkisini yazar', async () => {
    ac(PLANCI);
    fireEvent.click(await screen.findByRole('tab', { name: /Ürün ve rotalar/ }));
    fireEvent.click(await screen.findByText('MM-0002'));
    expect(screen.queryByText('MM-0003')).toBeNull();
    expect(screen.getByText('Buradaki eksik bu ürünün 3 açık emrini etkiler.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Tümü/ }));
    expect(screen.getByText('MM-0003')).toBeTruthy();
  });

  it('cevap okunamazsa hata kutusu çıkar, sıfır uydurulmaz', async () => {
    ac(PLANCI, () => Promise.reject(new Error('Sunucu hatası.')));
    const bolum = await screen.findByRole('region', { name: 'Planlanamayan emirler' });
    expect(await within(bolum).findByRole('alert')).toBeTruthy();
    expect(within(bolum).queryByRole('group', { name: 'Neden türüne göre' })).toBeNull();
  });

  it('uçların işlemlerinden hiçbiri yoksa bölüm çizilmez, uç çağrılmaz', async () => {
    const get = ac(['plan.oku']);
    await screen.findByRole('status');
    await waitFor(() => { expect(get).toHaveBeenCalledWith('/oturum'); });
    expect(screen.queryByRole('region', { name: 'Planlanamayan emirler' })).toBeNull();
    expect(get).not.toHaveBeenCalledWith('/plan/planlanabilirlik');
  });
});
