import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ORNEK_DURUM } from './fikstur.ts';
import { ORNEK_DURUS, ORNEK_SAYIM } from './fikstur-deneme.ts';
import { MakineTerminali, ORNEK_TERMINAL_NOTU } from './MakineTerminali.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function ac(sayim = ORNEK_SAYIM(), adres = '/tezgah-baglantisi/terminal?tezgah=ORN-T01') {
  const istekler: { yontem: string; adres: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => {
    istekler.push({ yontem: s?.method ?? 'GET', adres: a });
    if (a.includes('/deneme/sayim')) return json(200, sayim);
    if (a.includes('/deneme/durus')) return json(200, ORNEK_DURUS());
    if (a.endsWith('/tezgah-baglantisi/durum')) return json(200, ORNEK_DURUM());
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici><MakineTerminali /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istekler;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Örnek makine terminali (kart 4286)', () => {
  it('eşlenmiş tezgâhın süren işini, tezgâh sayımını, operatör sayısını ve farkı gösterir; not görünür', async () => {
    ac();
    const is = await screen.findByLabelText('Aktif iş');
    expect(within(is).getByText('ORN-IE-1044 · OP 30')).toBeTruthy();
    expect(within(is).getByText('Tezgâh sayımı')).toBeTruthy();
    expect(within(is).getByText('Operatör sağlam')).toBeTruthy();
    expect(within(is).getByText('+1')).toBeTruthy();
    expect(screen.getByText(ORNEK_TERMINAL_NOTU)).toBeTruthy();
    expect(await screen.findByText('O1204', { exact: false })).toBeTruthy();
  });

  it('operatör düğmeleri pasif ve ekran yalnız GET ister (hiçbir şey yazmaz)', async () => {
    const istekler = ac();
    await screen.findByLabelText('Aktif iş');
    const grup = screen.getByRole('group', { name: 'Operatör düğmeleri (örnek)' });
    const dugmeler = within(grup).getAllByRole('button') as HTMLButtonElement[];
    expect(dugmeler).toHaveLength(4);
    expect(dugmeler.every((d) => d.disabled)).toBe(true);
    expect(istekler.every((i) => i.yontem === 'GET')).toBe(true);
  });

  it('bugünkü duruşlar sınıfıyla, en yenisi üstte listelenir', async () => {
    ac();
    const bolme = await screen.findByLabelText('Duruşlar');
    const satirlar = await within(bolme).findAllByRole('listitem');
    expect(within(satirlar[0]!).getByText('Neden sorulacak')).toBeTruthy();
    expect(within(bolme).getByText('Arıza')).toBeTruthy();
  });

  it('süren iş yoksa uydurmaz, "iş yok" der', async () => {
    const s = ORNEK_SAYIM();
    s.makineler[0]!.isler = s.makineler[0]!.isler.filter((i) => i.bitis !== null);
    ac(s);
    expect(await screen.findByText(/terminalde açılmış iş yok/)).toBeTruthy();
    expect(screen.queryByText('Tezgâh sayımı')).toBeNull();
  });

  it('tezgâh seçilmeden pano açılır; karta basınca terminal, "Panoya dön" ile pano', async () => {
    const s = ORNEK_SAYIM();
    s.makineler.push({ ...s.makineler[0]!, cihazAdi: 'ORN-T05', makine: { id: 5, kod: 'ORN-M-005', ad: 'ORN torna 2' }, isler: [] });
    ac(s, '/tezgah-baglantisi/terminal');
    const kart = await screen.findByRole('button', { name: /ORN-T05/ });
    expect(screen.getByRole('button', { name: /ORN-T01/ })).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
    expect(await screen.findByText('1 duruşun nedeni sorulacak')).toBeTruthy();
    fireEvent.click(kart);
    expect(await screen.findByText(/terminalde açılmış iş yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Panoya dön' }));
    expect(await screen.findByRole('button', { name: /ORN-T05/ })).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
  });

  it('eşlenmiş tezgâh yoksa Eşleme bölümüne yönlendirir', async () => {
    const s = ORNEK_SAYIM();
    s.makineler = s.makineler.map((m) => ({ ...m, makine: null }));
    ac(s);
    expect(await screen.findByText(/Makineyle eşlenmiş tezgâh yok/)).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
  });
});
