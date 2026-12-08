import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { TezgahBaglantisiDurumCevabi, TezgahDurumu } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ORNEK_DURUM } from './fikstur.ts';
import { ORNEK_DURUS, ORNEK_SAYIM } from './fikstur-deneme.ts';
import { MakineTerminali, ORNEK_TERMINAL_NOTU } from './MakineTerminali.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Kurulum { sayim?: ReturnType<typeof ORNEK_SAYIM>; adres?: string; durum?: TezgahBaglantisiDurumCevabi; durusHata?: boolean; sayimHataSayisi?: number }
function ac({ sayim = ORNEK_SAYIM(), adres = '/tezgah-baglantisi/terminal?tezgah=ORN-T01', durum = ORNEK_DURUM(), durusHata = false, sayimHataSayisi = 0 }: Kurulum = {}) {
  const istekler: { yontem: string; adres: string }[] = [];
  let sayimHatasi = sayimHataSayisi;
  const hata = () => json(500, { kod: 'SUNUCU', mesaj: 'ORN sunucu hatası' } satisfies HataGovdesi);
  vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => {
    istekler.push({ yontem: s?.method ?? 'GET', adres: a });
    if (a.includes('/deneme/sayim')) { if (sayimHatasi > 0) { sayimHatasi -= 1; return hata(); } return json(200, sayim); }
    if (a.includes('/deneme/durus')) return durusHata ? hata() : json(200, ORNEK_DURUS());
    if (a.endsWith('/tezgah-baglantisi/durum')) return json(200, durum);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici><MakineTerminali /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istekler;
}
const durumRengi = () => document.querySelector('.tc-terminal')?.getAttribute('data-durum');

// Süreler ve sıra fikstürdeki sabit anlardan gelir; ekran "şimdi"ye göre hesap yapmaz, saat yine de sabitlenir.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T09:00:00Z')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
    ac({ sayim: s });
    expect(await screen.findByText(/terminalde açılmış iş yok/)).toBeTruthy();
    expect(screen.queryByText('Tezgâh sayımı')).toBeNull();
  });

  it('tezgâh seçilmeden pano açılır; karta basınca terminal, "Panoya dön" ile pano', async () => {
    const s = ORNEK_SAYIM();
    s.makineler.push({ ...s.makineler[0]!, cihazAdi: 'ORN-T05', makine: { id: 5, kod: 'ORN-M-005', ad: 'ORN torna 2' }, isler: [] });
    ac({ sayim: s, adres: '/tezgah-baglantisi/terminal' });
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

  it('panoda anlık değeri olmayan tezgâh renksiz ve "Bilinmiyor", süren işi yoksa "İş yok" yazar', async () => {
    const s = ORNEK_SAYIM();
    s.makineler.push({ ...s.makineler[0]!, cihazAdi: 'ORN-T77', makine: { id: 7, kod: 'ORN-M-007', ad: 'ORN okunmayan' }, isler: [] });
    ac({ sayim: s, adres: '/tezgah-baglantisi/terminal' });
    const kart = await screen.findByRole('button', { name: /ORN-T77/ });
    expect(kart.getAttribute('data-durum')).toBe('sirada');
    expect(within(kart).getByText('Bilinmiyor')).toBeTruthy();
    expect(within(kart).getByText('İş yok')).toBeTruthy();
    const dolu = await screen.findByRole('button', { name: /ORN-T01/ });
    await vi.waitFor(() => { expect(dolu.getAttribute('data-durum')).toBe('calisiyor'); });
    expect(within(dolu).queryByText('İş yok')).toBeNull();
  });

  it('eşlenmiş tezgâh yoksa Eşleme bölümüne yönlendirir', async () => {
    const s = ORNEK_SAYIM();
    s.makineler = s.makineler.map((m) => ({ ...m, makine: null }));
    ac({ sayim: s });
    expect(await screen.findByText(/Makineyle eşlenmiş tezgâh yok/)).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
  });
  it('hurda alt satırda yazar; fark operatör sağlamıyla hesaplanmış değerdir', async () => {
    const s = ORNEK_SAYIM();
    Object.assign(s.makineler[0]!.isler[2]!, { hurda: 3, saglam: 9, farkAdet: 3 });
    ac({ sayim: s });
    const is = await screen.findByLabelText('Aktif iş');
    expect(within(is).getByText(/hurda 3/)).toBeTruthy();
    expect(within(is).getByText('9')).toBeTruthy();
    expect(within(is).getByText('+3')).toBeTruthy();
  });

  it('sayaç geri gittiyse "sayaç sıfırlandı" yazar, gitmediyse yazmaz', async () => {
    ac();
    expect(within(await screen.findByLabelText('Aktif iş')).getByText(/sayaç sıfırlandı/)).toBeTruthy();
    cleanup();
    const s = ORNEK_SAYIM();
    s.makineler[0]!.isler[2]!.sayacGeriGitti = false;
    ac({ sayim: s });
    expect(within(await screen.findByLabelText('Aktif iş')).queryByText(/sayaç sıfırlandı/)).toBeNull();
  });

  it('tezgâhın anlık değeri yoksa uydurmaz ve durum rengi verilmez', async () => {
    const d = ORNEK_DURUM();
    d.tezgahlar = [];
    ac({ durum: d });
    expect(await screen.findByText('Tezgâhın anlık değeri yok.')).toBeTruthy();
    expect(durumRengi()).toBe('sirada');
  });

  it.each([['calisiyor', 'calisiyor'], ['bekliyor', 'durakli'], ['alarm', 'durdu'], ['baglanti-yok', 'sirada']] as [TezgahDurumu, string][])(
    'tezgâh durumu %s terminal rengini %s yapar', async (hal, renk) => {
      const d = ORNEK_DURUM();
      d.tezgahlar[0]!.durum = hal;
      ac({ durum: d });
      await screen.findByLabelText('Aktif iş');
      await vi.waitFor(() => { expect(durumRengi()).toBe(renk); });
    });

  it('duruş hesabı alınamazsa "Duruş hesabı yok" der', async () => {
    ac({ durusHata: true });
    expect(await within(await screen.findByLabelText('Duruşlar')).findByText('Duruş hesabı yok.')).toBeTruthy();
  });

  it('sayım alınamazsa hata kutusu çıkar; Yeniden dene yeniden ister ve terminal açılır', async () => {
    const istekler = ac({ sayimHataSayisi: 1 });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByLabelText('Aktif iş')).toBeTruthy();
    expect(istekler.filter((i) => i.adres.includes('/deneme/sayim'))).toHaveLength(2);
  });
});
